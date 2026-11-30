// PlanetReticle.jsx — the lock-on drawn around the world you have arrived at:
// a thin ring hugging the whole globe. Half of every planet is in night now,
// invisible against space, so the ring is also what shows you where its dark
// limb really is. While the ship scans (the second or so after arrival) a
// line sweeps the disc and a progress bar fills; then it reads RECOVERED and
// the hologram dossier materializes.
//
// The ring is a unit circle moved / turned / stretched onto the globe's
// outline with one composited transform (the outline is an ellipse under a
// wide lens — see HudTracker), so tracking it costs no layout.
import React from "react";
import { motion as Motion, useTransform, useMotionTemplate } from "framer-motion";
import { SCAN_MS } from "../journey/journeyConfig";

const SCAN_S = SCAN_MS / 1000;
const UNIT = 100; // the ring is drawn at this radius and scaled to fit
const NARROW = 640; // px — below this the planet sits top-centre (phone layout)
const viewportWidth = () => (typeof window === "undefined" ? 1200 : window.innerWidth);

export default function PlanetReticle({ body, accent, label, scanning }) {
  const sx = useTransform(body.a, (a) => Math.max(a, 1) / UNIT);
  const sy = useTransform(body.b, (b) => Math.max(b, 1) / UNIT);
  const fit = useMotionTemplate`translate(${body.x}px, ${body.y}px) rotate(${body.rot}rad) scale(${sx}, ${sy})`;

  // The label rides just outside the limb, up and to the right (wide
  // screens: the planet is on the left, so that is the open side). On a
  // narrow screen the planet fills the width, so the label sits centred
  // across the top of the disc instead.
  const lx = useTransform([body.x, body.a], ([x, a]) => {
    const w = viewportWidth();
    return w < NARROW ? x : Math.min(x + a * 0.74 + 18, w - 16);
  });
  const ly = useTransform([body.y, body.b], ([y, b]) =>
    viewportWidth() < NARROW ? Math.max(y - b + 30, 66) : Math.max(y - b * 0.7 - 6, 64)
  );
  const anchor = useTransform(body.x, () =>
    viewportWidth() < NARROW ? "translate(-50%, -50%)" : "translate(0, -50%)"
  );

  return (
    <Motion.div
      style={{ opacity: body.alpha }}
      className="fixed inset-0 z-[15] pointer-events-none overflow-hidden"
      aria-hidden="true"
    >
      <Motion.div style={{ transform: fit }} className="absolute left-0 top-0 w-0 h-0">
        <svg
          width={UNIT * 2}
          height={UNIT * 2}
          viewBox={`${-UNIT} ${-UNIT} ${UNIT * 2} ${UNIT * 2}`}
          className="absolute overflow-visible"
          style={{ left: -UNIT, top: -UNIT }}
        >
          {/* the limb */}
          <circle
            r={UNIT * 1.012}
            fill="none"
            stroke={accent}
            strokeOpacity="0.5"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
          {/* a broken outer ring: reads as an instrument, not a border */}
          <circle
            r={UNIT * 1.05}
            fill="none"
            stroke={accent}
            strokeOpacity="0.38"
            strokeWidth="1"
            strokeDasharray="2 14"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        {/* scan sweep — one pass across the disc, clipped to it */}
        {scanning && (
          <div
            className="absolute rounded-full overflow-hidden"
            style={{ left: -UNIT, top: -UNIT, width: UNIT * 2, height: UNIT * 2 }}
          >
            <Motion.span
              key="sweep"
              className="absolute inset-x-0 top-0 block"
              style={{
                height: 3,
                background: `linear-gradient(90deg, transparent, ${accent}, transparent)`,
                boxShadow: `0 0 10px ${accent}`,
              }}
              initial={{ y: 0, opacity: 0 }}
              animate={{ y: UNIT * 2, opacity: [0, 1, 1, 0] }}
              transition={{ duration: SCAN_S, ease: "linear" }}
            />
          </div>
        )}
      </Motion.div>

      {/* status tag + progress */}
      <Motion.div style={{ x: lx, y: ly }} className="absolute left-0 top-0">
        <Motion.div style={{ transform: anchor }} className="flex flex-col gap-1.5 whitespace-nowrap">
          <div className="flex items-center gap-2">
            <span
              className="w-1.5 h-1.5 rounded-full animate-pulse"
              style={{ background: accent, boxShadow: `0 0 8px ${accent}` }}
            />
            <span
              className="font-mono text-[10px] tracking-[0.3em] uppercase"
              style={{ color: accent, textShadow: `0 0 12px ${accent}, 0 0 4px #000` }}
            >
              {scanning ? "Recovering" : "Recovered"} · {label}
            </span>
          </div>
          {scanning && (
            <span className="block w-28 h-[2px] rounded-full overflow-hidden bg-white/15 ml-3.5">
              <Motion.span
                className="block h-full origin-left"
                style={{ background: accent }}
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: SCAN_S, ease: "linear" }}
              />
            </span>
          )}
        </Motion.div>
      </Motion.div>
    </Motion.div>
  );
}
