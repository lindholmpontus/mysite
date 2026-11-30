// JourneyWorld.jsx — assembles the journey's 3D scene: lights, starfield, sun,
// the six section planets (with their moons) and their far-off points of
// light, the rock field beyond Mars, the ship, the dust and jump streaks that
// make speed visible, the drawn course, the camera rig that flies it all, and
// the tracker that tells the HUD where things are on screen.
/* eslint-disable react-hooks/immutability -- the HUD marks are plain objects, written every frame by design */
import React from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import Starfield from "../scene/Starfield";
import Sun from "../scene/Sun";
import Planet from "../scene/Planet";
import SpaceDust from "../scene/SpaceDust";
import Asteroids from "../scene/Asteroids";
import Rocket from "./Rocket";
import WarpStreaks from "./WarpStreaks";
import SkyMarkers from "./SkyMarkers";
import FlightPath from "./FlightPath";
import CameraRig from "./CameraRig";
import { journeyState, STOPS } from "./journeyConfig";

export default function JourneyWorld({ quality = "high", progress, flightMV, speedMV, warpMV, hud }) {
  return (
    <>
      {/* neutral fill — tinted lights gave the whole scene a blue cast */}
      <ambientLight intensity={0.14} />
      <hemisphereLight args={["#3f3f46", "#000000", 0.12]} />

      <Starfield quality={quality} />
      <Sun />

      {STOPS.map((stop) => stop.planet && <Planet key={stop.id} planet={stop.planet} quality={quality} />)}
      <SkyMarkers />

      {/* the inner edge of the belt, on the way out of Mars orbit */}
      {quality !== "low" && (
        <Asteroids count={quality === "medium" ? 140 : 240} detail={quality === "medium" ? 2 : 3} />
      )}

      {/* near-field dust — the thing that makes speed visible on every leg */}
      {quality !== "low" && <SpaceDust count={quality === "medium" ? 220 : 380} />}

      <Rocket quality={quality} />
      {quality !== "low" && <WarpStreaks />}
      <FlightPath />
      <CameraRig progress={progress} flightMV={flightMV} speedMV={speedMV} warpMV={warpMV} />
      {hud && <HudTracker hud={hud} />}
    </>
  );
}

// HudTracker — every frame, works out where two things are on screen and
// writes them to the HUD's MotionValues (so the DOM overlays track them with
// no React re-renders):
//   - the BODY you are at / arriving at: the outline of its globe, which under
//     a wide lens is an ellipse stretched away from the screen centre
//   - the TARGET you are heading for next: a point, pinned to the screen edge
//     (with a bearing) when it is out of view
const _v = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const EDGE = 0.9; // an off-screen target is pinned this far out (NDC)

function HudTracker({ hud }) {
  const { camera, size } = useThree();

  // priority -1: after the CameraRig (-2), so it measures this frame's view
  useFrame((_, delta) => {
    const st = journeyState;
    const ease = 1 - Math.exp(-7 * delta);
    _fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
    _right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    _up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const f = size.height / 2 / tanV; // focal length in CSS pixels

    // ---- the body: the stop you're parked at, or have just reached (the
    // page switches to it at the same moment, so the ring's label never names
    // the world you left)
    const reached = st.flying && st.leg && st.remaining <= st.leg.arriveAt;
    const bodyStop = STOPS[st.flying ? st.dest : st.stop];
    const planet = bodyStop.planet;
    let bodyAlpha = 0;
    if (planet && (!st.flying || reached)) {
      _v.set(...planet.position).sub(camera.position);
      const z = _v.dot(_fwd);
      const d = _v.length();
      if (z > planet.radius) {
        const x = _v.dot(_right);
        const y = _v.dot(_up);
        const theta = Math.atan2(Math.hypot(x, y), z); // off-axis angle of the centre
        const beta = Math.asin(Math.min(planet.radius / d, 0.99)); // angular radius
        if (theta + beta < 1.45) {
          // outline of a sphere through a pinhole: an ellipse along the radial direction
          const r1 = f * Math.tan(theta - beta);
          const r2 = f * Math.tan(theta + beta);
          const rot = Math.atan2(-y, x); // screen-space direction of the centre (y down)
          const rc = (r1 + r2) / 2;
          hud.body.x.set(size.width / 2 + Math.cos(rot) * rc);
          hud.body.y.set(size.height / 2 + Math.sin(rot) * rc);
          hud.body.a.set((r2 - r1) / 2);
          hud.body.b.set((f * Math.sin(beta)) / Math.sqrt(Math.max(Math.cos(theta) ** 2 - Math.sin(beta) ** 2, 1e-4)));
          hud.body.rot.set(rot);
          bodyAlpha = 1;
        }
      }
    }
    hud.body.alpha.set(THREE.MathUtils.lerp(hud.body.alpha.get(), bodyAlpha, ease));

    // ---- the target: where the next leg goes (parked), or this one (flying)
    const targetStop = STOPS[st.flying ? st.dest : st.stop + 1];
    const target = targetStop?.planet;
    let targetAlpha = 0;
    if (target) {
      _v.set(...target.position).sub(camera.position);
      const z = _v.dot(_fwd);
      let nx = _v.dot(_right) / (Math.abs(z) * tanV * camera.aspect);
      let ny = _v.dot(_up) / (Math.abs(z) * tanV);
      const outside = z <= 0 || Math.abs(nx) > EDGE || Math.abs(ny) > EDGE;
      if (outside) {
        // pin to the edge along its bearing from the screen centre
        if (z <= 0) {
          nx = -nx;
          ny = -ny;
        }
        const m = Math.max(Math.abs(nx), Math.abs(ny), 1e-6);
        const k = z <= 0 ? EDGE / m : Math.min(1, EDGE / m);
        nx *= k;
        ny *= k;
      }
      hud.target.x.set((nx * 0.5 + 0.5) * size.width);
      hud.target.y.set((-ny * 0.5 + 0.5) * size.height);
      hud.target.off.set(outside ? 1 : 0);
      hud.target.bearing.set(Math.atan2(-ny, nx));
      // hands over to the body's own lock-on on the way in; hidden in the jump's glare
      targetAlpha = st.flying ? 1 - THREE.MathUtils.smoothstep(st.arr, 0.45, 0.8) : 1;
    }
    hud.target.alpha.set(THREE.MathUtils.lerp(hud.target.alpha.get(), targetAlpha, ease));

    // ---- journey's end: name everything you can see behind you (entry 0 is
    // the sun, then the planets in route order)
    const atEnd = !st.flying && st.stop === STOPS.length - 1;
    for (let i = 0; i < hud.family.length; i++) {
      const mark = hud.family[i];
      const planet = STOPS[i].planet;
      let on = 0;
      if (atEnd) {
        if (planet) _v.set(...planet.position);
        else _v.set(0, 0, 0);
        _v.sub(camera.position);
        const z = _v.dot(_fwd);
        const nx = _v.dot(_right) / (z * tanV * camera.aspect);
        const ny = _v.dot(_up) / (z * tanV);
        if (z > 0 && Math.abs(nx) < 0.96 && Math.abs(ny) < 0.94) {
          mark.x = (nx * 0.5 + 0.5) * size.width;
          mark.y = (-ny * 0.5 + 0.5) * size.height;
          on = 1;
        }
      }
      mark.alpha += (on - mark.alpha) * (1 - Math.exp(-2.2 * delta));
    }
  }, -1);

  return null;
}
