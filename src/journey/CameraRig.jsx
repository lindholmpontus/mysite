// CameraRig.jsx — the only thing that moves the camera and the ship. A small
// state machine: PARKED in orbit at a stop (drifting slowly along it), or
// FLYING a leg (flight.js — built at the moment of departure from wherever
// the ship is on its orbit). A new scroll target launches the flight on the
// very next frame; a rail click teleports.
//
// flight.js supplies the base pose: where the camera is, how the view is
// composed, where the ship sits in the frame and which way it is travelling.
// On top of that this adds what makes it feel flown: the ship banks into its
// turns, surges ahead under thrust and settles back while braking, the view
// widens with speed and trembles under the drive, and the mouse nudges the
// ship around the frame. Everything is published to `journeyState` +
// MotionValues for the ship, the effects and the HUD.
/* eslint-disable react-hooks/immutability -- intentional per-frame mutation of camera + shared journey singletons */
import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  journeyState,
  FOV_KICK,
  scrollTargetFor,
  stopForProgress,
  travelProgress,
} from "./journeyConfig";
import { makeLens, stopsFor, UP } from "./layout";
import {
  FLIGHT,
  buildLeg,
  buildLegFrom,
  legAdvance,
  parkedPose,
  flightPose,
  makePose,
  copyPose,
  createSteadyClock,
  smootherstep,
} from "./flight";

const TYPICAL_LEG = 3.3; // s — only used to place the ship on the progress rail
const SHIP_BANK = 0.5; // rad of ship roll per rad/s of turn...
const SHIP_BANK_MAX = 0.72; // ...up to ~41 degrees
const CAM_BANK = 0.07; // the camera rolls a little with it...
const CAM_BANK_MAX = 0.085; // ...never more than ~5 degrees: a banked turn, not a tilting horizon
const STEER = { x: 1.5, y: 0.85, view: 0.035, roll: 0.3 }; // how far the mouse moves the ship / turns the view

// reusable temporaries (no per-frame allocations)
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _cross = new THREE.Vector3();
const ZERO = new THREE.Vector3();
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

const clamp = THREE.MathUtils.clamp;
// the HUD's progress value while parked (launch reads 0: hero fully shown)
const parkedProgress = (stop) => (stop === 0 ? 0 : scrollTargetFor(stop));

export default function CameraRig({ progress, flightMV, speedMV, warpMV }) {
  const { camera, gl, scene } = useThree();
  const steady = useMemo(() => createSteadyClock(), []);
  const sm = useRef(null);
  if (sm.current === null) {
    sm.current = {
      mode: "parked",
      stop: stopForProgress(progress.get()),
      since: 0, // s since settling at this stop
      residual: 0, // distance still to run when the last flight handed over
      leg: null,
      s: 0, // distance flown along the leg
      tFlight: 0,
      start: makePose(),
      pose: makePose(),
      aspect: 0,
      lens: null,
      prevSpeed: 0,
      prevHeading: new THREE.Vector3(),
      hasHeading: false,
      drive: 0, // smoothed signed acceleration, -1..1
      turn: 0, // smoothed yaw rate of the path (rad/s)
      camRoll: 0,
      shipRoll: 0,
      fov: 0,
      lookX: 0,
      lookY: 0,
      frozen: false,
    };
  }

  // the mouse nudges the ship (fine pointers only: a finger is the scroll input)
  useEffect(() => {
    if (!window.matchMedia?.("(pointer: fine)").matches) return;
    const onMove = (e) => {
      journeyState.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      journeyState.pointer.y = 1 - (e.clientY / window.innerHeight) * 2;
    };
    const onLeave = () => {
      journeyState.pointer.x = 0;
      journeyState.pointer.y = 0;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  // dev-only handle for posing the flight from the console (and for the
  // screenshot checks): __flight.park(stop, seconds), __flight.at(fromStop,
  // seconds into the leg), __flight.freeze(bool)
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const s = sm.current;
    const stops = () => stopsFor(s.lens?.portrait);
    window.__flight = {
      state: s,
      shared: journeyState,
      three: { camera, gl, scene },
      freeze: (on = true) => (s.frozen = on),
      park: (stop, since = 0) => {
        Object.assign(s, { mode: "parked", stop, since, residual: 0, leg: null, hasHeading: false });
        progress.set(scrollTargetFor(stop));
      },
      at: (from, seconds) => {
        const st = stops();
        parkedPose(st[from], 0, 0, s.lens, s.start);
        const leg = buildLeg(st[from], s.start.theta, s.start.speed, st[from + 1]);
        let d = 0;
        for (let t = 0; t < seconds; t += 1 / 240) d = legAdvance(leg, d, 1 / 240);
        Object.assign(s, { mode: "flying", stop: from, leg, s: d, tFlight: seconds, hasHeading: false });
        progress.set(scrollTargetFor(from + 1));
      },
    };
    return () => delete window.__flight;
  }, [progress, camera, gl, scene]);

  // priority -2: runs before the ship and the effects (-1), so they always
  // read THIS frame's pose
  useFrame((r3f, delta) => {
    const s = sm.current;
    const dt = clamp(steady(delta), 1e-4, 1 / 30);
    const step = s.frozen ? 0 : dt;
    const time = r3f.clock.elapsedTime;
    if (camera.aspect !== s.aspect) {
      s.aspect = camera.aspect;
      s.lens = makeLens(camera.aspect);
      if (!s.fov) s.fov = s.lens.fov;
    }
    const lens = s.lens;
    const stops = stopsFor(lens.portrait);

    // 0) teleport request (progress-rail click): park there instantly
    if (journeyState.snapTo !== null) {
      s.stop = stopForProgress(journeyState.snapTo);
      journeyState.snapTo = null;
      s.mode = "parked";
      s.leg = null;
      s.residual = 0;
      // deep space: skip the look-back turn, you asked to be there
      s.since = stops[s.stop].kind === "deep" ? 1e3 : 0;
      s.hasHeading = false;
    }

    // 1) launch: the scroll target moved past our stop -> fly the next leg,
    // starting THIS frame (the journey is one-way; backward = teleport)
    const target = stopForProgress(progress.get());
    if (s.mode === "parked" && target > s.stop && !s.frozen) {
      parkedPose(stops[s.stop], s.since, s.residual, lens, s.start);
      s.leg = buildLeg(stops[s.stop], s.start.theta, s.start.speed, stops[s.stop + 1]);
      s.mode = "flying";
      s.s = 0;
      s.tFlight = 0;
    } else if (
      s.mode === "flying" &&
      !s.frozen &&
      target > s.leg.to.index &&
      s.leg.length - s.s <= s.leg.arriveAt
    ) {
      // ...or it moved on while the ship was still settling into orbit at a
      // stop it had reached: don't make them wait for it to park — peel away
      // from right here, at the speed it is doing
      const here = s.leg.to;
      copyPose(s.start, s.pose);
      s.leg = buildLegFrom(s.pose.pos.clone(), s.pose.heading.clone(), here, s.pose.speed, stops[here.index + 1]);
      s.stop = here.index;
      s.s = 0;
      s.tFlight = 0;
    }

    // 2) advance: the flight hands over to the parking orbit a few units out
    if (s.mode === "flying") {
      s.s = legAdvance(s.leg, s.s, step);
      s.tFlight += step;
      const remaining = s.leg.length - s.s;
      if (remaining <= FLIGHT.handover && !s.frozen) {
        s.stop = s.leg.to.index;
        s.mode = "parked";
        s.residual = remaining;
        s.since = 0;
        s.leg = null;
      }
    } else {
      s.since += step;
    }

    // 3) base pose
    const pose = s.pose;
    const leg = s.leg;
    if (leg) flightPose(leg, s.s, s.start, lens, pose);
    else parkedPose(stops[s.stop], s.since, s.residual, lens, pose);
    const v = pose.speed;
    const remaining = leg ? leg.length - s.s : 0;

    // 4) how it is being flown: drive (signed acceleration, scaled so both a
    // burn from rest and an exponential jump read as "full"), and turn rate
    const k = (rate) => 1 - Math.exp(-rate * dt);
    if (step > 0) {
      const accel = (v - s.prevSpeed) / step;
      const drive = leg ? clamp(accel / ((v + 80) * 6), -1, 1) : 0;
      s.drive += (drive - s.drive) * k(9);
      let yaw = 0;
      if (s.hasHeading) {
        _cross.crossVectors(s.prevHeading, pose.heading);
        yaw = Math.asin(clamp(_cross.dot(UP), -1, 1)) / step;
      }
      s.turn += (yaw - s.turn) * k(7);
      s.prevHeading.copy(pose.heading);
      s.hasHeading = true;
    }
    s.prevSpeed = v;
    const thrust = Math.max(0, s.drive);
    const brake = Math.max(0, -s.drive);
    // 0 below ~300 u/s, 1 above ~15,000: how deep into the jump
    const warp = smootherstep((Math.log10(Math.max(v, 1)) - 2.5) / 1.7);

    // 5) the mouse: eased, and let go of entirely at jump speed
    const steer = 1 - warp;
    s.lookX += (journeyState.pointer.x * steer - s.lookX) * k(3.5);
    s.lookY += (journeyState.pointer.y * steer - s.lookY) * k(3.5);

    // 6) the ship: its slot in the frame (from the un-nudged view, so it
    // moves against the scene), plus surge / slide / steering...
    const shipRollTarget = clamp(s.turn * SHIP_BANK, -SHIP_BANK_MAX, SHIP_BANK_MAX) - s.lookX * STEER.roll;
    s.shipRoll += (shipRollTarget - s.shipRoll) * k(4.5);
    _v.copy(pose.slot);
    _v.x += s.lookX * STEER.x - clamp(s.turn * 0.55, -1.3, 1.3);
    _v.y += s.lookY * STEER.y + Math.sin(time * 1.3) * 0.1;
    _v.z += -thrust * 1.5 + brake * 1.1 + warp * 1.4;
    journeyState.shipPos.copy(_v.applyQuaternion(pose.quat).add(pose.pos));
    // ...and its attitude: nose along the direction of travel, banked into
    // the turn, nose up a touch under thrust and down while braking
    _m.lookAt(ZERO, pose.heading, UP);
    journeyState.shipQuat
      .setFromRotationMatrix(_m)
      .multiply(_q.setFromAxisAngle(AXIS_Y, -s.lookX * 0.12))
      .multiply(_q.setFromAxisAngle(AXIS_X, (thrust - brake) * 0.035 + s.lookY * 0.08))
      .multiply(_q.setFromAxisAngle(AXIS_Z, s.shipRoll));

    // 7) the camera: the composed view, turned a little toward the mouse,
    // rolled a little into the turn, trembling under the drive
    const camRollTarget = clamp(s.turn * CAM_BANK, -CAM_BANK_MAX, CAM_BANK_MAX);
    s.camRoll += (camRollTarget - s.camRoll) * k(3);
    const shake = thrust * 0.0026 + warp * 0.0011;
    camera.position.copy(pose.pos);
    camera.quaternion
      .copy(pose.quat)
      .multiply(
        _q.setFromAxisAngle(
          AXIS_Y,
          -s.lookX * STEER.view + shake * (Math.sin(time * 61) + 0.6 * Math.sin(time * 97 + 1.3))
        )
      )
      .multiply(
        _q.setFromAxisAngle(
          AXIS_X,
          s.lookY * STEER.view * 0.7 + shake * (Math.sin(time * 71 + 2.1) + 0.6 * Math.sin(time * 113))
        )
      )
      .multiply(_q.setFromAxisAngle(AXIS_Z, s.camRoll));

    // 8) the lens widens with speed
    const fovTarget = lens.fov + FOV_KICK * warp * (lens.portrait ? 0.6 : 1);
    s.fov += (fovTarget - s.fov) * k(6);
    if (Math.abs(camera.fov - s.fov) > 0.01) {
      camera.fov = s.fov;
      camera.updateProjectionMatrix();
    }

    // 9) publish. A stop counts as REACHED while the ship is still settling
    // the last half-radius into its orbit: the scan can start, and content
    // arrives sooner. flightMV is otherwise the ship's real place in the
    // journey — inside the travel window for the whole flight.
    const reached = leg && remaining <= leg.arriveAt;
    journeyState.speed = v;
    journeyState.warp = warp;
    journeyState.thrust = thrust;
    journeyState.brake = brake;
    journeyState.turn = s.turn;
    journeyState.bank = s.camRoll;
    journeyState.flying = !!leg;
    journeyState.stop = leg ? leg.from.index : s.stop;
    journeyState.dest = leg ? leg.to.index : s.stop;
    journeyState.remaining = remaining;
    journeyState.legLength = leg ? leg.length : 1;
    journeyState.dep = leg ? pose.dep : 0;
    journeyState.arr = leg ? pose.arr : 1;
    journeyState.dir.copy(pose.heading);
    journeyState.leg = leg;
    journeyState.legS = s.s;
    flightMV.set(
      leg && !reached
        ? travelProgress(leg.from.index, s.tFlight / TYPICAL_LEG)
        : parkedProgress(leg ? leg.to.index : s.stop)
    );
    speedMV.set(v);
    warpMV.set(warp);
  }, -2);

  return null;
}
