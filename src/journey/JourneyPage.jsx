// JourneyPage.jsx — the whole site as one scroll-driven space journey.
//
// Navigation is a DISCRETE, ONE-WAY STEPPER, not native scrolling: each wheel
// notch / swipe / arrow key advances exactly one stop FORWARD — scrolling back
// does not reverse the ship — and only once you've parked (with a cooldown), so
// scroll momentum and buffered events can never carry you past a planet or skip
// its panel. We own `progress` (0..1); the CameraRig damps + speed-caps toward
// it, so a step still flies the ship smoothly to the next planet.
//
// Two progress values:
//   progress — the TARGET stop (where the finger pointed)
//   flightMV — where the SHIP actually is (written by CameraRig, speed-capped)
// All overlays follow flightMV, so content only appears once the rocket arrives.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, useMotionValue, useMotionValueEvent } from "framer-motion";
import JourneyCanvas from "./JourneyCanvas";
import {
  STOPS,
  phaseAt,
  scrollTargetFor,
  requestSnap,
  detectQuality,
  isSoftwareRenderer,
  SCAN_MS,
} from "./journeyConfig";
import Hero from "../ui/Hero";
import StopPanel from "../ui/StopPanel";
import PlanetReticle from "../ui/PlanetReticle";
import FlightHud from "../ui/FlightHud";
import ProgressRail from "../ui/ProgressRail";
import ScrollCue from "../ui/ScrollCue";
import Outro from "../ui/Outro";
import SoundToggle from "../ui/SoundToggle";
import GpuHint from "../ui/GpuHint";
import FragmentMeter from "../ui/FragmentMeter";
import BootScreen from "../ui/BootScreen";
import { playArrival, playDepart, playScan } from "../audio/spaceAudio";
import { predecodePanelImages } from "../data/predecodeImages";

const PLANET_STOPS = STOPS.filter((s) => s.kind === "planet");

// stable MotionValues for the canvas to write and the DOM overlays to follow
function useHud() {
  const body = {
    x: useMotionValue(0),
    y: useMotionValue(0),
    a: useMotionValue(1),
    b: useMotionValue(1),
    rot: useMotionValue(0),
    alpha: useMotionValue(0),
  };
  const target = {
    x: useMotionValue(0),
    y: useMotionValue(0),
    off: useMotionValue(0),
    bearing: useMotionValue(0),
    alpha: useMotionValue(0),
  };
  // journey's end: one mark per body (the sun, then the six planets) —
  // plain numbers, applied by FlightHud's own frame loop
  // eslint-disable-next-line react-hooks/exhaustive-deps -- MotionValues are stable for the component's life
  return useMemo(() => ({ body, target, family: [null, ...PLANET_STOPS].map(() => ({ x: 0, y: 0, alpha: 0 })) }), []);
}
const LAST = STOPS.length - 1;
const clampIdx = (i) => Math.max(0, Math.min(LAST, i));

export default function JourneyPage() {
  const quality = useMemo(() => detectQuality(), []);
  const progress = useMotionValue(0);
  const flightMV = useMotionValue(0);
  const speedMV = useMotionValue(0);
  const warpMV = useMotionValue(0);

  // boot phase: the terminal covers the (mounted, hidden) 3D scene until the
  // user "jacks in" and we reveal space. Journey input is disabled until live.
  // (dev only: ?skipboot jumps straight into the scene)
  const [live, setLive] = useState(
    () => import.meta.env.DEV && new URLSearchParams(window.location.search).has("skipboot")
  );
  const liveRef = useRef(live);
  useEffect(predecodePanelImages, []);
  // CPU-rendered WebGL: tell the CSS to drop per-frame compositor effects
  useEffect(() => {
    if (isSoftwareRenderer()) document.documentElement.dataset.softwareGl = "";
  }, []);
  const goLive = () => {
    liveRef.current = true;
    setLive(true);
  };

  // HUD screen-space tracking (written from inside the canvas every frame):
  // the outline of the world you're at, and the point you're heading for next
  const hud = useHud();

  // coarse stop/phase state, derived from the SHIP's position
  const [active, setActive] = useState(() => phaseAt(0));
  useMotionValueEvent(flightMV, "change", (v) => {
    const next = phaseAt(v);
    setActive((prev) =>
      prev.index === next.index && prev.phase === next.phase ? prev : next
    );
  });

  const targetRef = useRef(0);
  // arrivedRef = the ship is parked at the target stop. Steps are only accepted
  // while arrived AND on a FRESH input gesture (see below). This is the fix for
  // both "saved scrolls" (trackpad momentum is one continuous gesture, so it
  // can't step more than once / can't queue) and the old multi-second "stuck"
  // (no quiet-timer — you can leave the instant you make a fresh scroll).
  const arrivedRef = useRef(true);

  // navigation: fly (capped) to a stop, or teleport (rail / return-to-launch).
  // Both BAIL on a no-op target: clearing arrivedRef without an actual flight
  // would wedge input forever (the ship never moves -> `active` never changes
  // -> nothing ever sets arrivedRef back). This was the "scroll up at launch
  // and you can never launch" bug.
  const flyTo = (i) => {
    const t = clampIdx(i);
    if (t === targetRef.current) return; // already there / already heading there
    playDepart(); // thrust whoosh when we actually move
    targetRef.current = t;
    arrivedRef.current = false; // a new flight: not arrived until we get there
    progress.set(scrollTargetFor(t));
  };
  const teleportTo = (i) => {
    const t = clampIdx(i);
    if (t === targetRef.current && arrivedRef.current) return; // parked here already
    targetRef.current = t;
    arrivedRef.current = false;
    requestSnap(scrollTargetFor(t)); // tells CameraRig to jump, not fly
    progress.set(scrollTargetFor(t));
  };

  // Stable handles for the overlays that never need to re-render with the
  // page (the end-of-journey dossier is a big tree, and a re-render lands at
  // the worst moment: just as the ship arrives, still moving).
  const nav = useRef(null);
  useEffect(() => {
    nav.current = { teleportTo };
  });
  const returnToLaunch = useCallback(() => nav.current.teleportTo(0), []);

  // track arrival from the ship's actual position (for input gating)
  useEffect(() => {
    arrivedRef.current = active.phase === "dwell" && active.index === targetRef.current;
  }, [active]);

  // scan sequence: arrive at a planet -> SCANNING (~1.4s) -> fragment RECOVERED
  const [scan, setScan] = useState({ phase: "idle", index: -1 });
  const [recovered, setRecovered] = useState(() => new Set());
  useEffect(() => {
    const isPlanet = active.phase === "dwell" && STOPS[active.index]?.kind === "planet";
    if (!isPlanet) {
      setScan((s) => (s.phase === "idle" ? s : { phase: "idle", index: -1 }));
      return;
    }
    const idx = active.index;
    setScan({ phase: "scanning", index: idx });
    playScan();
    const id = setTimeout(() => {
      setScan({ phase: "revealed", index: idx });
      setRecovered((prev) => (prev.has(idx) ? prev : new Set(prev).add(idx)));
      playArrival();
    }, SCAN_MS);
    return () => clearTimeout(id);
  }, [active]);

  const planetAccents = useMemo(() => PLANET_STOPS.map((s) => s.accent), []);

  // input → discrete steps. A "gesture" is a run of input events < GAP apart;
  // only a gesture that BEGINS while parked can step, and only once. Trackpad
  // momentum is the tail of the same gesture, so it's inert; you must lift and
  // make a fresh scroll to advance again.
  useEffect(() => {
    const GAP = 160; // ms; a longer pause starts a new gesture
    const io = { lastWheel: 0, accum: 0, stepped: false, valid: false, touchY: 0, touchStepped: false, touchValid: false, lastKey: 0 };
    // ONE-WAY journey: every gesture advances exactly one stop, whichever way
    // it points. Scrolling up (or swiping down, or ArrowUp) still moves you
    // FORWARD — the ship never flies backwards. Revisiting a stop is done with
    // the rail's fast-travel dots, which teleport instead of flying. At the
    // final stop a gesture is a no-op (flyTo bails on a no-op target).
    const step = () => flyTo(targetRef.current + 1);
    const panelScrolls = (target, dy) => {
      const el = target?.closest?.("[data-journey-scroll]");
      if (!el) return false;
      const down = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
      const up = el.scrollTop > 1;
      return (dy > 0 && down) || (dy < 0 && up);
    };

    const onWheel = (e) => {
      if (!liveRef.current) return; // boot screen still up
      if (panelScrolls(e.target, e.deltaY)) return; // let the panel scroll
      e.preventDefault();
      const now = performance.now();
      if (now - io.lastWheel > GAP) {
        // fresh gesture: reset, and capture whether we're parked right now
        io.accum = 0;
        io.stepped = false;
        io.valid = arrivedRef.current;
      }
      io.lastWheel = now;
      if (!io.valid || io.stepped) return;
      io.accum += e.deltaY;
      if (Math.abs(io.accum) >= 24) {
        io.stepped = true;
        step();
      }
    };
    const onTouchStart = (e) => {
      if (!liveRef.current) return;
      io.touchY = e.touches[0].clientY;
      io.touchStepped = false;
      io.touchValid = arrivedRef.current; // only a swipe begun while parked steps
    };
    const onTouchMove = (e) => {
      if (!liveRef.current) return;
      const dy = io.touchY - e.touches[0].clientY; // swipe up = forward
      if (panelScrolls(e.target, dy)) return; // let the panel scroll
      e.preventDefault();
      if (!io.touchValid || io.touchStepped) return;
      if (Math.abs(dy) > 46) {
        io.touchStepped = true;
        step();
      }
    };
    const onTouchEnd = () => {};
    const onKey = (e) => {
      if (!liveRef.current) return; // boot screen still up
      // both directions step FORWARD (see `step`); Home/End still teleport
      const nav = ["ArrowDown", "PageDown", " ", "Spacebar", "ArrowUp", "PageUp"].includes(e.key);
      if (!nav && e.key !== "Home" && e.key !== "End") return;
      e.preventDefault();
      if (e.key === "Home") return teleportTo(0);
      if (e.key === "End") return teleportTo(LAST);
      const now = performance.now();
      if (!arrivedRef.current || now - io.lastKey < 350) return; // key-repeat guard
      io.lastKey = now;
      step();
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeStop = STOPS[active.index];

  return (
    <div className="fixed inset-0 overflow-hidden bg-black text-white">
      {/* 3D space, behind everything */}
      <div className="absolute inset-0 z-0">
        <JourneyCanvas
          quality={quality}
          progress={progress}
          flightMV={flightMV}
          speedMV={speedMV}
          warpMV={warpMV}
          hud={hud}
        />
      </div>

      {/* cinematic vignette + scanlines */}
      <div aria-hidden="true" className="absolute inset-0 z-10 pointer-events-none hud-vignette" />
      <div aria-hidden="true" className="absolute inset-0 z-10 pointer-events-none hud-scanlines" />

      {/* lock-on ring + scan sweep around the world you've arrived at */}
      <PlanetReticle
        body={hud.body}
        accent={activeStop.accent}
        label={activeStop.label}
        scanning={scan.phase === "scanning"}
      />
      {/* next-destination marker + telemetry */}
      {live && <FlightHud hud={hud} />}

      {/* quest progress, top-center */}
      <FragmentMeter recovered={recovered} total={PLANET_STOPS.length} accents={planetAccents} />

      {/* content overlays */}
      <Hero progress={flightMV} />
      {/* the holographic dossier materializes only once the scan completes */}
      <AnimatePresence>
        {scan.phase === "revealed" && (
          <StopPanel
            key={STOPS[scan.index].id}
            stop={STOPS[scan.index]}
            index={scan.index} // STOPS index 1..6 == planet ordinal
            total={PLANET_STOPS.length}
          />
        )}
      </AnimatePresence>
      <Outro progress={flightMV} onReturn={returnToLaunch} />

      {/* cockpit chrome */}
      <ProgressRail progress={flightMV} active={active} onJump={teleportTo} recovered={recovered} />
      <ScrollCue active={active} />
      <SoundToggle />
      {live && <GpuHint />}

      {/* boot terminal — covers the scene until "jack in" reveals space */}
      {!live && <BootScreen onReveal={goLive} />}
    </div>
  );
}
