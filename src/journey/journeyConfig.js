// journeyConfig.js — the journey's stops as the page sees them (labels,
// accents, scroll windows), the shared per-frame flight state, and the
// device/quality helpers.
//
// The geometry lives elsewhere: layout.js places the bodies and frames each
// parking orbit, flight.js flies the legs between them (run
// scripts/verify-route.mjs after changing either).
//
// Progress (0..1) is carved into alternating DWELL windows (parked at a stop,
// content panel visible) and TRAVEL windows (flying a leg). Nothing scrolls
// natively — the page steps through stops — but every overlay keys off this
// one number.
import * as THREE from "three";
import { PLANETS } from "../scene/planets.config";
import { STOP_IDS } from "./layout";

export { CAM_FOV, CAM_FOV_PORTRAIT } from "./layout";

// ---- camera ----
export const FOV_KICK = 16; // extra field of view at full jump speed
export const SCAN_MS = 1100; // planet-scan duration before the hologram materializes

// ---- scroll weights (relative sizes of each scroll window) ----
const HERO_DWELL = 5;
const PLANET_DWELL = 8;
const OUTRO_DWELL = 7;
const TRAVEL = 6;

// ---- shared per-frame state (written by CameraRig, read by the ship, the
// effects, the HUD and the audio) ----
export const journeyState = {
  speed: 0, // world units / s
  warp: 0, // 0..1: how deep into the jump (0 below ~300 u/s, 1 above ~15,000)
  thrust: 0, // 0..1: accelerating
  brake: 0, // 0..1: decelerating
  turn: 0, // signed yaw rate of the flight path (rad/s, + = turning left)
  bank: 0, // camera roll (rad)
  flying: false,
  stop: 0, // the stop the ship is parked at, or last left
  dest: 0, // the stop the ship is heading for (= stop while parked)
  remaining: 0, // world units still to fly on this leg
  legLength: 1, // length of the current leg
  dep: 0, // 0..1 through the turn-out of the current leg
  arr: 0, // 0..1 through the arrival framing of the current leg
  dir: new THREE.Vector3(0, 0, -1), // the ship's direction of travel
  shipPos: new THREE.Vector3(),
  shipQuat: new THREE.Quaternion(),
  leg: null, // the leg being flown (flight.js), for the trajectory line
  legS: 0, // distance flown along it
  snapTo: null,
  pointer: { x: 0, y: 0 }, // mouse position, -1..1 (0,0 = centre)
};

export function requestSnap(t) {
  journeyState.snapTo = t;
}

/* ------------------------------------------------------------------ */
/* Stops                                                               */
/* ------------------------------------------------------------------ */

const planetStop = (p) => ({
  id: p.id,
  kind: "planet",
  label: p.name,
  planet: p,
  accent: p.accent,
  side: p.side,
  dwell: PLANET_DWELL,
});

export const STOPS = [
  { id: "hero", kind: "hero", label: "Launch", accent: "#8fb7ff", dwell: HERO_DWELL },
  ...PLANETS.map(planetStop),
  { id: "outro", kind: "outro", label: "Deep Space", accent: "#9fc1ff", dwell: OUTRO_DWELL },
];

if (import.meta.env?.DEV && STOPS.some((s, i) => s.id !== STOP_IDS[i])) {
  console.error("journeyConfig: STOPS and layout.js disagree on the route order");
}

const N = STOPS.length;

/* ------------------------------------------------------------------ */
/* Scroll windows                                                      */
/* ------------------------------------------------------------------ */

export const DWELLS = (() => {
  const totalW = STOPS.reduce((s, st) => s + st.dwell, 0) + TRAVEL * (N - 1);
  let acc = 0;
  return STOPS.map((st, i) => {
    const t0 = acc / totalW;
    acc += st.dwell;
    const t1 = acc / totalW;
    if (i < N - 1) acc += TRAVEL;
    return { t0, t1 };
  });
})();

export function scrollTargetFor(index) {
  const d = DWELLS[index];
  return (d.t0 + d.t1) / 2;
}

export function phaseAt(t) {
  t = THREE.MathUtils.clamp(t, 0, 1);
  for (let i = 0; i < N; i++) {
    const d = DWELLS[i];
    if (t < d.t0) {
      const prev = DWELLS[i - 1];
      return { index: i - 1, phase: "travel", p: (t - prev.t1) / (d.t0 - prev.t1) };
    }
    if (t <= d.t1) {
      return { index: i, phase: "dwell", p: d.t1 > d.t0 ? (t - d.t0) / (d.t1 - d.t0) : 0 };
    }
  }
  return { index: N - 1, phase: "dwell", p: 1 };
}

// where the HUD's progress value sits for a ship `frac` of the way through a
// leg: strictly inside the travel window (so the page reads "travel" from the
// first frame of a flight to the last)
export function travelProgress(from, frac) {
  const a = DWELLS[from].t1;
  const b = DWELLS[from + 1].t0;
  const eps = (b - a) * 1e-3;
  return a + eps + (b - a - 2 * eps) * THREE.MathUtils.clamp(frac, 0, 1);
}

// the stop whose dwell centre is nearest a progress value (rail teleports and
// scroll targets are dwell centres)
export function stopForProgress(t) {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < N; i++) {
    const d = Math.abs(scrollTargetFor(i) - t);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Environment helpers                                                 */
/* ------------------------------------------------------------------ */

// WebGL running on the CPU — the browser's hardware acceleration is off (or
// there's no usable GPU: VMs, remote desktops). The full scene runs at ~3 fps
// there, so it gets the low tier at reduced resolution plus a hint to turn
// acceleration on.
let softwareGL = null;
export function isSoftwareRenderer() {
  if (softwareGL !== null) return softwareGL;
  softwareGL = false;
  if (typeof document === "undefined") return softwareGL;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    const renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "";
    softwareGL = /swiftshader|llvmpipe|softpipe|basic render|software/i.test(renderer);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    /* no WebGL2: hasWebGL() already routes to the 2D summary */
  }
  return softwareGL;
}

export function detectQuality() {
  if (typeof window === "undefined") return "high";
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const coarse = window.matchMedia?.("(pointer: coarse)").matches;
  const smallMem = navigator.deviceMemory && navigator.deviceMemory <= 4;
  if (reduced || isSoftwareRenderer()) return "low";
  if (coarse || smallMem || window.innerWidth < 820) return "medium";
  return "high";
}

export function prefersReducedMotion() {
  if (typeof window === "undefined") return false;
  return !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export function hasWebGL() {
  if (typeof window === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}
