// FlightHud.jsx — the flight instruments.
//   - a marker on the NEXT destination: parked, it names where a scroll will
//     take you (a point of light you would otherwise never pick out of the
//     stars); in flight it is what you are flying at, with the distance
//     running down. When the destination is out of view it pins to the edge
//     of the screen and points the way.
//   - a small telemetry block, top-left: what the ship is doing, how fast,
//     and how far to the next world.
//   - at journey's end, a name on the sun and on every world behind you.
// The numbers change every frame, so they are written straight into the DOM
// from one animation-frame loop instead of through React state.
import React, { memo, useEffect, useRef } from "react";
import { motion as Motion, useTransform } from "framer-motion";
import { journeyState, STOPS } from "../journey/journeyConfig";

const C_KMS = 299792;
const OUTRO_MKM = 2400; // the last leg, out into the dark
const nameOf = (stop) => (stop.planet ? stop.planet.body : stop.kind === "hero" ? "Sun" : "Deep space");
const legKm = (stop) => (stop.planet ? stop.planet.legMkm : OUTRO_MKM) * 1e6;
// the bodies the look-back names: the sun (the launch stop), then the planets
const FAMILY = STOPS.filter((s) => s.kind !== "outro");

function fmtDistance(km) {
  if (km >= 1e9) return `${(km / 1e9).toFixed(2)} B km`;
  if (km >= 1e6) return `${(km / 1e6).toFixed(1)} M km`;
  return `${Math.round(km).toLocaleString("en-US")} km`;
}

// scene speed (units/s) -> a read-out that climbs from orbital km/s, through
// fractions of light speed, to the jump's hundreds of c
function fmtSpeed(v) {
  const kms = 3.2 * v * Math.pow(1 + v / 60, 0.9);
  if (kms >= 0.05 * C_KMS) {
    const c = kms / C_KMS;
    return c < 10 ? `${c.toFixed(2)} c` : `${Math.round(c)} c`;
  }
  return `${kms < 100 ? kms.toFixed(1) : Math.round(kms).toLocaleString("en-US")} km/s`;
}

function phaseText(st) {
  const here = STOPS[st.stop];
  if (!st.flying) {
    if (here.kind === "hero") return "Solar orbit · standing by";
    if (here.kind === "outro") return "Deep space · adrift";
    return `${nameOf(here)} orbit`;
  }
  const dest = STOPS[st.dest];
  if (st.warp > 0.5) return "Jump";
  if (st.dep < 0.98) return "Departure burn";
  if (dest.kind === "outro") return "Coasting out";
  return st.arr > 0.92 ? "Orbit insertion" : `${nameOf(dest)} approach`;
}

export default memo(function FlightHud({ hud }) {
  const nameRef = useRef(null);
  const distRef = useRef(null);
  const phaseRef = useRef(null);
  const velRef = useRef(null);
  const nextRef = useRef(null);
  const familyRefs = useRef([]);

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const set = (ref, text) => {
      if (ref.current && ref.current.textContent !== text) ref.current.textContent = text;
    };
    const tick = (t) => {
      raf = requestAnimationFrame(tick);

      // the look-back labels follow their bodies every frame (only while shown)
      for (let i = 0; i < hud.family.length; i++) {
        const el = familyRefs.current[i];
        const mark = hud.family[i];
        if (!el) continue;
        const shown = mark.alpha > 0.004;
        if (shown) {
          el.style.transform = `translate3d(${mark.x.toFixed(1)}px, ${mark.y.toFixed(1)}px, 0)`;
          el.style.opacity = mark.alpha.toFixed(3);
        } else if (el.style.opacity !== "0") {
          el.style.opacity = "0";
        }
      }

      // the read-outs: ~14 times a second is plenty
      if (t - last < 70) return;
      last = t;
      const st = journeyState;
      const target = STOPS[st.flying ? st.dest : st.stop + 1];
      const km = target ? (st.flying ? (legKm(target) * st.remaining) / st.legLength : legKm(target)) : 0;
      set(phaseRef, phaseText(st));
      set(velRef, fmtSpeed(st.speed));
      set(nextRef, target ? `${nameOf(target)} · ${fmtDistance(km)}` : "—");
      set(nameRef, target ? nameOf(target) : "");
      set(distRef, target ? fmtDistance(km) : "");
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [hud]);

  const { target } = hud;
  // in view: a small ring on the point of light. Out of view: a chevron at
  // the screen edge, turned to point at it
  const ringOpacity = useTransform(target.off, (o) => 1 - o);
  const chevron = useTransform(target.bearing, (b) => `rotate(${b}rad)`);
  // the label sits on the side of the marker that faces the middle of the screen
  const labelShift = useTransform(target.x, (x) =>
    x > (typeof window === "undefined" ? 600 : window.innerWidth) - 190
      ? "translate(calc(-100% - 20px), -50%)"
      : "translate(20px, -50%)"
  );

  return (
    <>
      <Motion.div
        style={{ x: target.x, y: target.y, opacity: target.alpha }}
        className="fixed left-0 top-0 z-[14] pointer-events-none"
        aria-hidden="true"
      >
        <Motion.svg
          style={{ opacity: ringOpacity }}
          width="34"
          height="34"
          viewBox="-17 -17 34 34"
          className="absolute -left-[17px] -top-[17px]"
        >
          <circle r="9" fill="none" stroke="#bcd4ff" strokeOpacity="0.85" strokeWidth="1" strokeDasharray="9.4 4.7" />
          <path d="M-16 0h-4M16 0h4M0 -16v-4M0 16v4" stroke="#bcd4ff" strokeOpacity="0.6" strokeWidth="1" />
        </Motion.svg>
        <Motion.svg
          style={{ opacity: target.off, transform: chevron }}
          width="22"
          height="22"
          viewBox="-11 -11 22 22"
          className="absolute -left-[11px] -top-[11px]"
        >
          <path
            d="M-4 -7l8 7-8 7"
            fill="none"
            stroke="#bcd4ff"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Motion.svg>
        <Motion.div style={{ transform: labelShift }} className="absolute left-0 top-0 whitespace-nowrap">
          <p
            className="font-mono text-[9px] tracking-[0.3em] uppercase text-sky-200/60"
            style={{ textShadow: "0 0 6px #000" }}
          >
            Next
          </p>
          <p
            ref={nameRef}
            className="font-display text-[11px] tracking-[0.18em] uppercase text-white mt-0.5"
            style={{ textShadow: "0 0 10px rgba(125,170,255,0.8), 0 0 4px #000" }}
          />
          <p
            ref={distRef}
            className="font-mono text-[10px] tracking-[0.12em] text-sky-200/80 mt-0.5 tabular-nums"
            style={{ textShadow: "0 0 6px #000" }}
          />
        </Motion.div>
      </Motion.div>

      {/* journey's end: a name on everything behind you. Labels alternate
          above / below their body so neighbours in the line don't collide */}
      <div className="fixed inset-0 z-[14] pointer-events-none overflow-hidden" aria-hidden="true">
        {FAMILY.map((stop, i) => (
          <div
            key={stop.id}
            ref={(el) => (familyRefs.current[i] = el)}
            className="absolute left-0 top-0"
            style={{ opacity: 0 }}
          >
            <span
              className="absolute left-0 w-px bg-white/35"
              style={i % 2 ? { top: 7, height: 16 } : { bottom: 7, height: 16 }}
            />
            <span
              className="absolute left-0 -translate-x-1/2 font-mono text-[9px] tracking-[0.28em] uppercase whitespace-nowrap"
              style={{
                ...(i % 2 ? { top: 26 } : { bottom: 26 }),
                color: stop.planet ? stop.planet.glint : "#ffe2b0",
                textShadow: "0 0 6px #000, 0 0 2px #000",
              }}
            >
              {nameOf(stop)}
            </span>
          </div>
        ))}
      </div>

      {/* telemetry (wide screens: on a phone the top of the screen is the planet) */}
      <div
        className="fixed top-4 left-5 z-30 hidden md:block pointer-events-none select-none font-mono text-[10px] tracking-[0.22em] uppercase"
        aria-hidden="true"
      >
        <p className="text-sky-200/80" style={{ textShadow: "0 0 10px rgba(125,170,255,0.6)" }}>
          ◈ <span ref={phaseRef} />
        </p>
        <p className="mt-2 text-white/40">
          Vel <span ref={velRef} className="text-white/75 tabular-nums ml-2" />
        </p>
        <p className="mt-1 text-white/40">
          Next <span ref={nextRef} className="text-white/75 tabular-nums ml-1" />
        </p>
      </div>
    </>
  );
});
