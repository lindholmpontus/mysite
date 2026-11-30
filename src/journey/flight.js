// flight.js — one leg of the journey: out of a parking orbit, a jump across
// tens of thousands of units, and a swing into orbit around the next body.
//
// THE PATH is built at the moment of departure, from wherever the ship is on
// its orbit:
//   1. the turn-out — a short run along the orbit, then a banked turn onto
//      the course (a rounded corner, so the ship is still going around the
//      body as it leaves);
//   2. the course — dead straight to the next body's "approach fix";
//   3. the hook — a long arc from the fix that ends exactly on the next
//      parking orbit, moving along it. The body swings from dead ahead to
//      abeam, and its lit face from full to gibbous, as you come round.
//
// THE SPEED is a function of where you are, not of time: near either end it
// is tied to the distance from that end (so you leave gently and arrive
// gently, whatever the leg's length), and in between it grows and decays
// exponentially — which is why a body swells at a steady rate as you close
// on it instead of sitting as a dot and then exploding. The flight is
// integrated each frame from that speed field; it has no fixed duration, but
// every leg comes out at about 3.5 s.
//
// PURE module (three only), shared with scripts/verify-route.mjs.
import * as THREE from "three";
import { composeView, stopOffsets, slotFor, driftAngle } from "./layout.js";

export const FLIGHT = {
  depRun: 0.45, // x orbit radius: run along the orbit before turning onto the course
  depOut: 1.7, // x orbit radius: length of the turn-out onto the course
  hookRun: 3.0, // x orbit radius: from the approach fix to the settle point
  hookIn: 6.0, // x orbit radius: where the hook starts, before the fix
  burn: 300, // u/s^2 — the burn out of orbit
  jumpAt: 330, // u — how far out the drive takes over from the burn
  kJump: 8.5, // 1/s — exponential growth of the jump
  kFar: 8, // 1/s — exponential decay on the way in...
  kNear: 3.6, // 1/s — ...easing to this, gentler, rate for the last few radii
  nearSpan: 4, // x orbit radius: where kFar hands over to kNear
  frameFrom: 0.25, // x leg length: remaining distance at which the arrival framing starts to take over
  frameBy: 0.3, // x orbit radius: ...and by which it has fully taken over
  turnBack: 3.2, // s — the look back toward the sun at journey's end
  minStart: 3, // u/s — a leg never starts slower than this (it would never start)
  handover: 2.5, // u — remaining distance at which the parked orbit takes over
  arriveAt: 0.55, // x orbit radius — remaining distance at which the stop counts as reached
  cruiseAy: 0.045, // rad — in flight the destination sits a touch above centre
  cruiseSlot: [0, -0.4, 12.5], // the ship's place in the frame in flight (NDC x, y, distance)
};

const SAMPLES = 96; // arc-length samples per curve

const clamp01 = (x) => Math.min(1, Math.max(0, x));
// smootherstep: C2 ramps, so blends start and end with no kick
export const smootherstep = (x) => {
  x = clamp01(x);
  return x * x * x * (x * (x * 6 - 15) + 10);
};

/* ---- cubic Bezier with an arc-length table ---- */

function makeCurve(p0, p1, p2, p3) {
  const len = new Float64Array(SAMPLES + 1);
  const a = p0.clone();
  const b = new THREE.Vector3();
  for (let i = 1; i <= SAMPLES; i++) {
    bezier(p0, p1, p2, p3, i / SAMPLES, b);
    len[i] = len[i - 1] + a.distanceTo(b);
    a.copy(b);
  }
  return { p0, p1, p2, p3, len, length: len[SAMPLES] };
}

function bezier(p0, p1, p2, p3, t, out) {
  const a = 1 - t;
  return out
    .set(0, 0, 0)
    .addScaledVector(p0, a * a * a)
    .addScaledVector(p1, 3 * a * a * t)
    .addScaledVector(p2, 3 * a * t * t)
    .addScaledVector(p3, t * t * t);
}

function bezierTangent(p0, p1, p2, p3, t, out) {
  const a = 1 - t;
  return out
    .set(0, 0, 0)
    .addScaledVector(p0, -3 * a * a)
    .addScaledVector(p1, 3 * a * a - 6 * a * t)
    .addScaledVector(p2, 6 * a * t - 3 * t * t)
    .addScaledVector(p3, 3 * t * t)
    .normalize();
}

// curve parameter at arc length d
function paramAt(curve, d) {
  const { len } = curve;
  if (d <= 0) return 0;
  if (d >= curve.length) return 1;
  let lo = 0;
  let hi = SAMPLES;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (len[mid] <= d) lo = mid;
    else hi = mid;
  }
  return (lo + (d - len[lo]) / (len[hi] - len[lo] || 1)) / SAMPLES;
}

/* ---- the leg ---- */

// from: the stop being left, `theta` = where on its orbit the ship is, v0 =
// how fast it is drifting; to: the stop being flown to.
export function buildLeg(from, theta, v0, to) {
  return buildLegFrom(from.pos(theta, new THREE.Vector3()), from.tangent(theta, new THREE.Vector3()), from, v0, to);
}

// The same, from any position + direction of travel near `from` — which lets a
// new leg start while the ship is still settling into orbit (a second scroll
// before it has parked), straight from where it is.
export function buildLegFrom(c0, t0, from, v0, to) {
  const c1 = to.pos(to.theta0, new THREE.Vector3());
  const deep = to.kind === "deep";

  // the corner of the turn-out: a short run ahead along the orbit
  const corner = c0.clone().addScaledVector(t0, from.rho * FLIGHT.depRun);
  // the approach fix: where the course is aimed. The hook runs from here to
  // the settle point, arriving along the orbit.
  const t1 = new THREE.Vector3();
  const fix = new THREE.Vector3();
  if (deep) {
    fix.copy(c1);
  } else {
    to.tangent(to.theta0, t1);
    fix.copy(c1).addScaledVector(t1, -to.rho * FLIGHT.hookRun);
  }
  const course = fix.clone().sub(corner).normalize();
  if (deep) {
    t1.copy(course);
    to.dir.copy(course); // the ship keeps coasting this way once it arrives
  }

  const depEnd = corner.clone().addScaledVector(course, from.rho * FLIGHT.depOut);
  const hookStart = fix.clone().addScaledVector(course, -to.rho * FLIGHT.hookIn);

  const out = makeCurve(
    c0,
    c0.clone().lerp(corner, 0.8),
    depEnd.clone().lerp(corner, 0.75),
    depEnd
  );
  const hook = makeCurve(
    hookStart,
    hookStart.clone().lerp(fix, 0.75),
    c1.clone().lerp(fix, deep ? 0.5 : 0.72),
    c1
  );
  const straight = depEnd.distanceTo(hookStart);
  const length = out.length + straight + hook.length;

  return {
    from,
    to,
    out,
    hook,
    course,
    depEnd,
    straight,
    length,
    endTangent: t1,
    // what the flight view centres on: the body ahead, or (heading out to
    // deep space) a point far down the course
    aim: deep ? c1.clone().addScaledVector(course, 1e5) : to.look,
    vStart: Math.max(v0, FLIGHT.minStart),
    vEnd: Math.max(to.driftSpeed, 0.4),
    nearSpan: to.rho * FLIGHT.nearSpan,
    arriveAt: Math.max(to.rho * FLIGHT.arriveAt, 30),
  };
}

// point / unit tangent at distance s along the leg
export function legPoint(leg, s, out) {
  if (s <= leg.out.length) {
    const c = leg.out;
    return bezier(c.p0, c.p1, c.p2, c.p3, paramAt(c, s), out);
  }
  const d = s - leg.out.length;
  if (d < leg.straight) return out.copy(leg.depEnd).addScaledVector(leg.course, d);
  const c = leg.hook;
  return bezier(c.p0, c.p1, c.p2, c.p3, paramAt(c, d - leg.straight), out);
}

export function legTangent(leg, s, out) {
  if (s <= leg.out.length) {
    const c = leg.out;
    return bezierTangent(c.p0, c.p1, c.p2, c.p3, paramAt(c, s), out);
  }
  const d = s - leg.out.length;
  if (d < leg.straight) return out.copy(leg.course);
  const c = leg.hook;
  const t = paramAt(c, d - leg.straight);
  // the curve's own tangent degenerates exactly at its end
  return t > 0.999 ? out.copy(leg.endTangent) : bezierTangent(c.p0, c.p1, c.p2, c.p3, t, out);
}

// the speed field (u/s) at distance s along the leg
export function legSpeed(leg, s) {
  const r = Math.max(leg.length - s, 0);
  const j = FLIGHT.jumpAt;
  const out =
    Math.sqrt(leg.vStart * leg.vStart + 2 * FLIGHT.burn * s) + (FLIGHT.kJump * s * s * s) / (s * s + j * j);
  const back =
    leg.vEnd + FLIGHT.kNear * r + ((FLIGHT.kFar - FLIGHT.kNear) * r * r) / (r + leg.nearSpan);
  // a rounded minimum of the two, so the changeover at top speed has no cusp
  return 1 / Math.sqrt(1 / (out * out) + 1 / (back * back));
}

// advance s by dt along the speed field (two midpoint steps: exponential
// growth/decay at ~10/s stays accurate even on a dropped frame)
export function legAdvance(leg, s, dt) {
  const h = dt / 2;
  for (let i = 0; i < 2; i++) {
    const mid = s + 0.5 * h * legSpeed(leg, s);
    s += h * legSpeed(leg, Math.min(mid, leg.length));
  }
  return Math.min(s, leg.length);
}

// How far the view has let go of the departure framing (0 -> 1 over the
// turn-out) and taken up the arrival framing (0 -> 1 on the way in). Both
// are shaped to run evenly in TIME: the burn is a steady acceleration
// (distance ~ t^2, hence the square root) and the approach decays
// exponentially (so its clock is the logarithm of the distance left).
export function legBlend(leg, s, out) {
  out.dep = smootherstep(Math.sqrt(s / leg.out.length));
  if (leg.to.kind === "deep") {
    out.arr = 0; // the look back happens after arrival (see parkedPose)
    return out;
  }
  const r = Math.max(leg.length - s, 1e-3);
  const r0 = leg.length * FLIGHT.frameFrom;
  const r1 = leg.to.rho * FLIGHT.frameBy;
  out.arr = smootherstep(Math.log(r0 / r) / Math.log(r0 / r1));
  return out;
}

/* ---- poses ---- */

const _off = { ax: 0, ay: 0 };
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _va = new THREE.Vector3();
const _vb = new THREE.Vector3();
const _blend = { dep: 0, arr: 0 };

// Camera + ship pose while parked at `stop`, `t` seconds after settling.
// `residual` = distance still to run when the flight handed over (it decays
// away at the flight's own rate, so the handover has no seam).
export function parkedPose(stop, t, residual, lens, pose) {
  const theta = driftAngle(stop, t) - (residual / stop.rho) * Math.exp(-FLIGHT.kNear * t);
  stop.pos(theta, pose.pos);
  stop.tangent(theta, pose.heading);
  stopOffsets(stop, lens, _off);
  composeView(pose.pos, stop.look, _off.ax, _off.ay, pose.quat);
  slotFor(stop.shipNdc, lens, pose.slot);
  if (stop.kind === "deep") {
    // journey's end: arrive looking ahead, then turn slowly to look back at
    // the sun and everything visited (the ship swings into the foreground)
    const w = smootherstep(t / FLIGHT.turnBack);
    if (w < 1) {
      _va.copy(pose.pos).addScaledVector(pose.heading, 1e5);
      composeView(pose.pos, _va, 0, FLIGHT.cruiseAy, _qa);
      pose.quat.copy(_qa.slerp(pose.quat, w));
      pose.slot.copy(slotFor(FLIGHT.cruiseSlot, lens, _va).lerp(pose.slot, w));
    }
  }
  pose.theta = theta;
  pose.speed =
    stop.rho * ((stop.driftMax / stop.driftTau) * Math.exp(-t / stop.driftTau)) +
    residual * FLIGHT.kNear * Math.exp(-FLIGHT.kNear * t);
  return pose;
}

// Camera + ship pose at distance s along a leg. `start` = the pose the leg
// was launched from (its view and ship slot are held, then released).
export function flightPose(leg, s, start, lens, pose) {
  legPoint(leg, s, pose.pos);
  legTangent(leg, s, pose.heading);
  legBlend(leg, s, _blend);

  // view: from the frozen departure view, to the destination dead ahead, to
  // the arrival framing
  composeView(pose.pos, leg.aim, 0, FLIGHT.cruiseAy, _qa);
  if (_blend.arr > 0) {
    stopOffsets(leg.to, lens, _off);
    composeView(pose.pos, leg.to.look, _off.ax, _off.ay, _qb);
    _qa.slerp(_qb, _blend.arr);
  }
  pose.quat.copy(start.quat).slerp(_qa, _blend.dep);

  // the ship's place in the frame, blended the same way
  slotFor(FLIGHT.cruiseSlot, lens, _va);
  if (_blend.arr > 0) _va.lerp(slotFor(leg.to.shipNdc, lens, _vb), _blend.arr);
  pose.slot.copy(start.slot).lerp(_va, _blend.dep);

  pose.speed = legSpeed(leg, s);
  pose.dep = _blend.dep;
  pose.arr = _blend.arr;
  return pose;
}

export function makePose() {
  return {
    pos: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    slot: new THREE.Vector3(),
    heading: new THREE.Vector3(),
    speed: 0,
    theta: 0,
    dep: 0,
    arr: 0,
  };
}

export function copyPose(to, from) {
  to.pos.copy(from.pos);
  to.quat.copy(from.quat);
  to.slot.copy(from.slot);
  to.heading.copy(from.heading);
  to.speed = from.speed;
  to.theta = from.theta;
  return to;
}

/* ---- frame clock ---- */

// A steady frame clock. performance.now() deltas jitter by ~±1 ms around a
// 4.2 ms (240 Hz) frame with main-thread scheduling, while the display shows
// frames at a fixed cadence — so advancing motion by the raw delta makes each
// shown frame move a slightly different distance (visible micro-judder at
// speed). Quantise instead to whole display periods (the median of recent
// deltas): every shown frame advances the same amount, and a genuinely
// dropped frame still advances two.
export function createSteadyClock(size = 31) {
  const hist = [];
  const sorted = [];
  return (delta) => {
    if (!(delta > 0)) return 0;
    hist.push(delta);
    if (hist.length > size) hist.shift();
    sorted.length = 0;
    for (const d of hist) sorted.push(d);
    sorted.sort((x, y) => x - y);
    const period = sorted[sorted.length >> 1];
    return Math.max(1, Math.round(delta / period)) * period;
  };
}
