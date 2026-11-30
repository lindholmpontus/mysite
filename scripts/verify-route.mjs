// verify-route.mjs — offline check of the journey's geometry and timing. It
// imports the REAL layout and flight model (src/journey/layout.js, flight.js —
// both pure), so there are no mirrored constants to keep in sync. Reports:
//   - where the bodies are, and how each stop is lit and framed
//   - per leg: path lengths, clearance from both bodies, the timeline (burn,
//     top speed, hook, arrival, handover) and the peak view-turn rate
// Each leg is flown twice: leaving the moment you arrive, and leaving after
// the orbital drift has run its course.
// Run: node scripts/verify-route.mjs
import * as THREE from "three";
import {
  STOPS_L,
  STOPS_P,
  DEG,
  makeLens,
  stopOffsets,
  driftAngle,
  SUN_RADIUS,
  GALACTIC_CORE,
} from "../src/journey/layout.js";
import {
  FLIGHT,
  buildLeg,
  legPoint,
  legSpeed,
  legAdvance,
  parkedPose,
  flightPose,
  makePose,
} from "../src/journey/flight.js";

const portrait = process.argv.includes("--portrait");
const STOPS = portrait ? STOPS_P : STOPS_L;
const lens = makeLens(portrait ? 9 / 19.5 : 16 / 9);
const deg = (r) => (r / DEG).toFixed(1);
const pad = (s, n) => String(s).padEnd(n);
const num = (v, n, d = 0) => v.toFixed(d).padStart(n);

console.log(`\n=== ${portrait ? "PORTRAIT" : "LANDSCAPE"} ===\n`);
console.log("bodies:");
for (const s of STOPS) {
  if (s.kind === "deep") {
    console.log(`  ${pad(s.id, 9)} deep space, ${num(s.center.length(), 7)} u from the sun`);
    continue;
  }
  const R = s.center.length();
  const bearing = Math.atan2(-s.center.z, s.center.x) / DEG;
  console.log(
    `  ${pad(s.id, 9)} r ${num(s.radius, 4)}  ${num(R, 7)} u from the sun  bearing ${num(bearing, 6, 1)} deg` +
      `  sun's apparent diameter ${((2 * Math.asin(Math.min(1, SUN_RADIUS / Math.max(R, SUN_RADIUS)))) / DEG).toFixed(2)} deg`
  );
}

console.log("\nparked framing:");
const pose = makePose();
const off = { ax: 0, ay: 0 };
const fwd = new THREE.Vector3();
const right = new THREE.Vector3();
const up = new THREE.Vector3();
const v = new THREE.Vector3();
function screenOf(p, pose) {
  // NDC of world point p for a camera pose
  fwd.set(0, 0, -1).applyQuaternion(pose.quat);
  right.set(1, 0, 0).applyQuaternion(pose.quat);
  up.set(0, 1, 0).applyQuaternion(pose.quat);
  v.copy(p).sub(pose.pos);
  const z = v.dot(fwd);
  return { x: v.dot(right) / z / lens.tanH, y: v.dot(up) / z / lens.tanV, behind: z <= 0, off: Math.acos(z / v.length()) };
}
for (const s of STOPS) {
  parkedPose(s, 0, 0, lens, pose);
  stopOffsets(s, lens, off);
  const next = STOPS[s.index + 1];
  const sunAt = screenOf(new THREE.Vector3(0, 0, 0), pose);
  let line = `  ${pad(s.id, 9)}`;
  if (s.kind !== "deep") {
    const dia = (2 * Math.asin(s.radius / s.rho)) / DEG;
    line +=
      ` orbit ${num(s.rho, 5)} u (${(s.rho / s.radius).toFixed(2)} r)  disc ${dia.toFixed(0)} deg` +
      `  phase ${deg(s.theta0)} -> ${deg(s.theta0 + s.driftMax)}  body ${deg(off.ax)} deg left`;
  }
  if (next && next.kind !== "deep") {
    const n = screenOf(next.center, pose);
    line += `  next at NDC (${n.x.toFixed(2)}, ${n.y.toFixed(2)})`;
  }
  if (s.kind !== "sun")
    line += `  sun ${deg(sunAt.off)} deg off-axis${sunAt.behind ? "" : ` at NDC (${sunAt.x.toFixed(2)}, ${sunAt.y.toFixed(2)})`}`;
  // the Milky Way's core in this view (a direction, so project it from the camera)
  const core = screenOf(pose.pos.clone().add(GALACTIC_CORE), pose);
  line += `  galactic core ${core.behind ? "behind" : `at NDC (${core.x.toFixed(2)}, ${core.y.toFixed(2)})`}`;
  console.log(line);
}

console.log("\nlegs:");
const DT = 1 / 240;
const p = new THREE.Vector3();
const start = makePose();
const prevQ = new THREE.Quaternion();
let worst = Infinity;
for (let i = 0; i < STOPS.length - 1; i++) {
  for (const late of [false, true]) {
    const from = STOPS[i];
    const to = STOPS[i + 1];
    const tPark = late ? 600 : 0;
    parkedPose(from, tPark, 0, lens, start);
    const leg = buildLeg(from, driftAngle(from, tPark), start.speed, to);

    // clearance: closest pass to each body, in body radii
    let clearFrom = Infinity;
    let clearTo = Infinity;
    for (let k = 0; k <= 4000; k++) {
      // dense near both ends, where the bodies are
      const f = k / 4000;
      for (const s of [f * f * 3000, leg.length - f * f * 3000]) {
        if (s < 0 || s > leg.length) continue;
        legPoint(leg, s, p);
        if (from.radius) clearFrom = Math.min(clearFrom, p.distanceTo(from.center) / from.radius);
        if (to.radius) clearTo = Math.min(clearTo, p.distanceTo(to.center) / to.radius);
      }
    }
    worst = Math.min(worst, clearFrom, clearTo);

    // fly it
    let s = 0;
    let t = 0;
    let vMax = 0;
    let tOut = 0;
    let tPeak = 0;
    let tHook = 0;
    let tArrive = 0;
    let turnMax = 0;
    let turnAt = 0;
    flightPose(leg, 0, start, lens, pose);
    prevQ.copy(pose.quat);
    while (leg.length - s > FLIGHT.handover && t < 30) {
      s = legAdvance(leg, s, DT);
      t += DT;
      const sp = legSpeed(leg, s);
      if (sp > vMax) {
        vMax = sp;
        tPeak = t;
      }
      if (!tOut && s >= leg.out.length) tOut = t;
      if (!tHook && s >= leg.length - leg.hook.length) tHook = t;
      if (!tArrive && leg.length - s <= leg.arriveAt) tArrive = t;
      flightPose(leg, s, start, lens, pose);
      const turn = prevQ.angleTo(pose.quat) / DT;
      if (turn > turnMax) {
        turnMax = turn;
        turnAt = t;
      }
      prevQ.copy(pose.quat);
    }
    const turnTotal = from.tangent(driftAngle(from, tPark), new THREE.Vector3()).angleTo(leg.course);
    console.log(
      `  ${pad(from.id, 8)} -> ${pad(to.id, 8)} ${late ? "(late) " : "(early)"}` +
        ` ${num(leg.length, 6)} u  turn-out ${deg(turnTotal).padStart(5)} deg` +
        `  clear ${from.radius ? clearFrom.toFixed(2) : " -- "}r / ${to.radius ? clearTo.toFixed(2) : " -- "}r` +
        `  | burn ${tOut.toFixed(2)}s  top ${num(vMax, 6)} u/s @${tPeak.toFixed(2)}s  hook ${tHook.toFixed(2)}s` +
        `  reached ${tArrive.toFixed(2)}s  settled ${t.toFixed(2)}s` +
        `  | max view turn ${num(turnMax / DEG, 4)} deg/s @${turnAt.toFixed(2)}s`
    );
  }
}
console.log(`\nclosest pass to any body: ${worst.toFixed(2)} radii` + (worst < 1.25 ? "  *** TOO CLOSE ***" : "  OK"));
