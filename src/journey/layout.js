// layout.js — where everything is, and how each stop is framed.
//
// The route is a spiral out from the sun. Each leg leaves a planet heading
// mostly outward and a little counter-clockwise (seen from above), so the sun
// ends up behind and to the LEFT of the ship for the whole journey: every
// planet is lit from the side, and its night side faces the way you are
// going. The planets are tens of thousands of units apart — from one, the
// next is a point of light.
//
// At a stop the camera does not hover: it rides a parking orbit around the
// body (counter-clockwise seen from above, so the body is on the ship's
// left), composed so the body sits on the left of the frame, the ship rides
// in the gap beside it, and the next destination shows just right of centre.
//
// PURE module (three only — no Vite imports): scripts/verify-route.mjs
// imports this real geometry instead of mirroring constants.
import * as THREE from "three";

export const DEG = Math.PI / 180;
export const UP = new THREE.Vector3(0, 1, 0);

// base vertical field of view. A fairly long lens: a globe near the edge of a
// wide one is stretched into an egg, and nothing gives a render away faster.
// (The view opens up in flight — see FOV_KICK.)
export const CAM_FOV = 50;
// portrait (phones): a taller view, so a body fits whole above the info sheet
export const CAM_FOV_PORTRAIT = 70;
export const PORTRAIT_ASPECT = 0.85; // narrower than this = portrait framing

// the wide-screen half-width the layout itself is designed around (the
// planets' positions must not depend on the window)
const DESIGN_TAN_H = Math.tan((CAM_FOV / 2) * DEG) * (16 / 9);
// where the next destination sits in a parked view: this far right of centre
const TARGET_RIGHT = 11 * DEG;

export const SUN_RADIUS = 300;

// The sky's orientation: where the Milky Way's core is (Starfield.jsx turns
// the sky sphere by these). The route below is aimed so that every parked
// view — and every leg — looks toward it.
export const GALAXY = { yaw: 0.32, pitch: 0.1, tilt: 0.55 };
export const GALACTIC_CORE = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(GALAXY.pitch, GALAXY.yaw, 0));

// One entry per stop, in route order.
//   radius — the body's size (world units)
//   leg    — distance flown from the previous stop
//   elev   — how far above the body's equator the parking orbit rides (deg)
//   theta0 — where on the orbit the ship settles, measured from the sunward
//            direction: this is the phase angle you arrive at (0 = full disc,
//            90 = half lit)
//   drift  — how far the ship drifts along its orbit while you read (deg)
//   L / P  — landscape / portrait framing: `size` = the body's apparent
//            diameter as a fraction of screen height, `x`,`y` = where its
//            centre sits (NDC, -1..1), `ship` = the ship's [x, y, distance]
const STOP_DEFS = [
  {
    id: "hero",
    kind: "sun",
    radius: SUN_RADIUS,
    elev: 3,
    theta0: 62,
    drift: 9,
    L: { size: 1.7, x: -1.02, y: -0.02, ship: [0.12, -0.3, 15] },
    P: { size: 0.62, x: -0.25, y: 0.86, ship: [0.12, 0.1, 15] },
  },
  {
    id: "about",
    kind: "planet",
    radius: 51,
    leg: 30000,
    elev: 7,
    theta0: 66,
    drift: 26,
    L: { size: 0.74, x: -0.47, y: 0.02, ship: [0.1, -0.36, 14.5] },
    P: { size: 0.36, x: 0, y: 0.52, ship: [0.2, 0.2, 15] },
  },
  {
    id: "career",
    kind: "planet",
    radius: 43,
    leg: 24000,
    elev: -6,
    theta0: 70,
    drift: 26,
    L: { size: 0.68, x: -0.47, y: 0.04, ship: [0.1, -0.36, 14.5] },
    P: { size: 0.34, x: 0, y: 0.52, ship: [0.2, 0.2, 15] },
  },
  {
    id: "projects",
    kind: "planet",
    radius: 78,
    leg: 27000,
    elev: 5,
    theta0: 62,
    drift: 24,
    L: { size: 1.08, x: -0.6, y: 0.02, ship: [0.1, -0.36, 14.5] },
    P: { size: 0.44, x: 0, y: 0.5, ship: [0.2, 0.2, 15] },
  },
  {
    id: "skills",
    kind: "planet",
    radius: 63,
    leg: 26000,
    elev: 16,
    theta0: 64,
    drift: 24,
    L: { size: 0.54, x: -0.44, y: 0.02, ship: [0.14, -0.38, 14.5] },
    P: { size: 0.2, x: 0, y: 0.54, ship: [0.2, 0.2, 15] },
  },
  {
    id: "hobbies",
    kind: "planet",
    radius: 51,
    leg: 27000,
    elev: 8,
    theta0: 68,
    drift: 26,
    L: { size: 0.64, x: -0.46, y: 0.03, ship: [0.1, -0.36, 14.5] },
    P: { size: 0.34, x: 0, y: 0.52, ship: [0.2, 0.2, 15] },
  },
  {
    id: "contact",
    kind: "planet",
    radius: 49,
    leg: 28000,
    elev: -5,
    theta0: 72,
    drift: 26,
    L: { size: 0.7, x: -0.47, y: 0.03, ship: [0.1, -0.36, 14.5] },
    P: { size: 0.34, x: 0, y: 0.52, ship: [0.2, 0.2, 15] },
  },
  {
    // journey's end: no body — the ship coasts in deep space and the view
    // turns back toward the sun and everything you visited
    id: "outro",
    kind: "deep",
    leg: 9000,
    drift: 0,
    L: { x: -0.3, y: 0.3, ship: [0.34, -0.3, 15] },
    P: { x: -0.12, y: 0.34, ship: [0.22, -0.04, 15] },
  },
];

// The sun's own frame is arbitrary (nothing lights the sun): this one angle
// turns the whole spiral, i.e. picks which part of the sky sits behind each
// stop. Set so the galactic core is in view, behind the ship, from Earth to
// Neptune (scripts/verify-route.mjs prints where it lands in each view).
const ROUTE_YAW = -148 * DEG;
const SUN_FRAME_S = new THREE.Vector3(Math.cos(ROUTE_YAW), 0, -Math.sin(ROUTE_YAW));

const DRIFT_TAU = 34; // s — the orbital drift eases out over this long
const DEEP_DRIFT_R = 90; // a "radius" so the deep-space stop can use the same drift math

// camera distance from a body's centre so its disc spans `size` of the screen height
function rhoFor(radius, size, fovDeg) {
  const beta = Math.atan(size * Math.tan((fovDeg / 2) * DEG));
  return radius / Math.sin(beta);
}

function makeStop(def, index, mode, center, sDir, deepDir) {
  const f = def[mode];
  const stop = {
    index,
    id: def.id,
    kind: def.kind,
    center: center.clone(),
    radius: def.radius ?? 0,
    s: sDir.clone(),
    t: new THREE.Vector3().crossVectors(UP, sDir).normalize(),
    elev: (def.elev ?? 0) * DEG,
    theta0: (def.theta0 ?? 0) * DEG,
    driftMax: (def.drift ?? 0) * DEG,
    driftTau: DRIFT_TAU,
    x: f.x,
    y: f.y,
    shipNdc: f.ship,
    look: def.kind === "deep" ? new THREE.Vector3(0, 0, 0) : center.clone(),
    dir: deepDir ? deepDir.clone() : null, // deep stop: the way the ship is coasting
  };
  if (def.kind === "deep") {
    stop.rho = DEEP_DRIFT_R;
    stop.pos = (theta, out) => out.copy(stop.center).addScaledVector(stop.dir, DEEP_DRIFT_R * (theta - stop.theta0));
    stop.tangent = (theta, out) => out.copy(stop.dir);
  } else {
    stop.rho = rhoFor(def.radius, f.size, mode === "P" ? CAM_FOV_PORTRAIT : CAM_FOV);
    const ce = Math.cos(stop.elev);
    const se = Math.sin(stop.elev);
    stop.pos = (theta, out) =>
      out
        .copy(stop.center)
        .addScaledVector(stop.s, stop.rho * ce * Math.cos(theta))
        .addScaledVector(stop.t, stop.rho * ce * Math.sin(theta))
        .addScaledVector(UP, stop.rho * se);
    stop.tangent = (theta, out) =>
      out.set(0, 0, 0).addScaledVector(stop.s, -Math.sin(theta)).addScaledVector(stop.t, Math.cos(theta));
  }
  // the speed the ship is drifting along its orbit as it settles (u/s)
  stop.driftSpeed = stop.rho * (stop.driftMax / DRIFT_TAU);
  return stop;
}

// orbit angle `t` seconds after settling: an eased drift of `driftMax`
export function driftAngle(stop, t) {
  return stop.theta0 + stop.driftMax * (1 - Math.exp(-t / stop.driftTau));
}

/* ---- lay the bodies out (using the landscape design framing) ---- */

const centers = [new THREE.Vector3(0, 0, 0)];
const frames = [SUN_FRAME_S.clone()];
let deepDir = null;
{
  const cam = new THREE.Vector3();
  let prev = makeStop(STOP_DEFS[0], 0, "L", centers[0], frames[0]);
  for (let i = 1; i < STOP_DEFS.length; i++) {
    const def = STOP_DEFS[i];
    prev.pos(prev.theta0, cam);
    // the view looks at the body turned `ax` to its right; the next stop sits
    // TARGET_RIGHT further right still
    const ax = Math.atan(-prev.x * DESIGN_TAN_H);
    const ang = prev.theta0 + Math.PI - ax - TARGET_RIGHT;
    const dir = new THREE.Vector3()
      .addScaledVector(prev.s, Math.cos(ang))
      .addScaledVector(prev.t, Math.sin(ang));
    const c = cam.clone().addScaledVector(dir, def.leg);
    if (def.kind === "deep") {
      c.y = 260; // climb a little out of the plane for the look back
      deepDir = c.clone().sub(cam).normalize();
      centers.push(c);
      frames.push(dir.clone().multiplyScalar(-1));
      break;
    }
    c.y = 0;
    centers.push(c);
    const s = c.clone().multiplyScalar(-1).setY(0).normalize(); // toward the sun
    frames.push(s);
    prev = makeStop(def, i, "L", c, s);
  }
}

function buildStops(mode) {
  return STOP_DEFS.map((def, i) =>
    makeStop(def, i, mode, centers[i], frames[i], def.kind === "deep" ? deepDir : null)
  );
}

// stop geometry for wide screens and for portrait phones (different camera
// distances; the bodies themselves are in the same places)
export const STOPS_L = buildStops("L");
export const STOPS_P = buildStops("P");
export const stopsFor = (portrait) => (portrait ? STOPS_P : STOPS_L);

export const STOP_IDS = STOP_DEFS.map((d) => d.id);

// world positions + radii of the bodies, by stop id (the sun is "hero")
export const BODY = Object.fromEntries(
  STOP_DEFS.filter((d) => d.kind !== "deep").map((d, i) => [d.id, { center: centers[i], radius: d.radius }])
);

/* ---- view composition ---- */

const _m = new THREE.Matrix4();
const _qa = new THREE.Quaternion();
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);

// Orientation for a camera at `eye` that puts `target` `ax` radians LEFT of
// and `ay` radians ABOVE the view axis (horizon level).
export function composeView(eye, target, ax, ay, out) {
  _m.lookAt(eye, target, UP);
  out.setFromRotationMatrix(_m);
  out.multiply(_qa.setFromAxisAngle(AXIS_Y, -ax)); // turn right: the target slides left
  out.multiply(_qa.setFromAxisAngle(AXIS_X, -ay)); // pitch down: the target slides up
  return out;
}

// The lens for the current window: half-angle tangents at the BASE field of
// view (framing must not breathe with the speed FOV kick).
export function makeLens(aspect) {
  const portrait = aspect < PORTRAIT_ASPECT;
  const tanV = Math.tan(((portrait ? CAM_FOV_PORTRAIT : CAM_FOV) / 2) * DEG);
  return { portrait, tanV, tanH: tanV * aspect, fov: portrait ? CAM_FOV_PORTRAIT : CAM_FOV };
}

// a stop's parked view offsets for a lens: [ax, ay]
export function stopOffsets(stop, lens, out) {
  out.ay = Math.atan(stop.y * lens.tanV);
  out.ax = Math.atan(-stop.x * lens.tanH * Math.cos(out.ay));
  return out;
}

// camera-space position for something that should sit at NDC (x, y), `dist` away
export function slotFor(ndc, lens, out) {
  return out.set(ndc[0] * lens.tanH * ndc[2], ndc[1] * lens.tanV * ndc[2], -ndc[2]);
}
