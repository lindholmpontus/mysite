// Rocket.jsx — your ship. Where it is and which way it points come from the
// CameraRig (it flies the path's real direction of travel — so parked in orbit
// you see it side-on against the planet, and it swings round to show its
// engines as it leaves). This component places the model, drives the engines
// (the plumes flare under thrust, stretch in the jump and throttle back while
// the retros brake), leaves the engine wakes, and lights the hull with the
// glow of whatever world it is next to — blue off Earth, rust off Mars — on
// top of the sun's own hard light.
import React, { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { journeyState, STOPS } from "./journeyConfig";
import RocketModel from "./RocketModel";
import EngineTrails from "./EngineTrails";

const SHINE = 7.5; // planet-shine strength (x the planet's apparent size x how much of it is lit)

const _toShip = new THREE.Vector3();
const _toSun = new THREE.Vector3();
const _color = new THREE.Color();

export default function Rocket({ quality = "high" }) {
  const groupRef = useRef();
  const modelRef = useRef();
  const exhaustRef = useRef();
  const lightRef = useRef();
  const shineRef = useRef();
  const nozzleRefs = useRef([]);
  const shineTarget = useMemo(() => new THREE.Object3D(), []);

  // priority -1: runs after the CameraRig (-2), so the ship uses THIS frame's
  // pose and can never trail a frame behind the camera
  useFrame((r3f, delta) => {
    const g = groupRef.current;
    if (!g) return;
    const dt = Math.min(delta, 1 / 30);
    const t = r3f.clock.elapsedTime;
    const { warp, thrust, brake } = journeyState;

    g.position.copy(journeyState.shipPos);
    g.quaternion.copy(journeyState.shipQuat);

    // the hull stretches a touch along its axis in the jump — the classic
    // lightspeed cue
    if (modelRef.current) {
      const sBase = 0.85;
      modelRef.current.scale.set(sBase * (1 - warp * 0.04), sBase * (1 - warp * 0.04), sBase * (1 + warp * 0.12));
    }

    // engine plumes (their glow is driven inside RocketModel). Keep the
    // stretch SHORT: the cones are base-anchored, so scale.y is the FULL tail
    // length, and in flight the camera sits only ~11 behind the ship — a long
    // tail reaches the view and blooms into a fat pillar
    if (exhaustRef.current) {
      const flicker = Math.sin(t * 31) * 0.07 + Math.sin(t * 53) * 0.05;
      const target = 0.4 + warp * 1.1 + thrust * 0.75 - brake * 0.3 + flicker * (0.12 + 0.3 * warp);
      exhaustRef.current.scale.y = THREE.MathUtils.lerp(exhaustRef.current.scale.y, target, dt * 10);
    }
    if (lightRef.current) lightRef.current.intensity = 1 + (warp + thrust) * 2.5;

    // planet-shine: light off the nearer of the two worlds this leg joins
    const shine = shineRef.current;
    if (shine) {
      let best = null;
      let bestD2 = Infinity;
      for (const i of [journeyState.stop, journeyState.dest]) {
        const planet = STOPS[i].planet;
        if (!planet) continue;
        const d2 = _toShip.set(...planet.position).distanceToSquared(g.position);
        if (d2 < bestD2) {
          bestD2 = d2;
          best = planet;
        }
      }
      let intensity = 0;
      if (best) {
        shine.position.set(...best.position);
        shineTarget.position.copy(g.position);
        _toShip.copy(g.position).sub(shine.position).normalize();
        _toSun.copy(shine.position).multiplyScalar(-1).normalize();
        const lit = 0.5 + 0.5 * _toShip.dot(_toSun); // how much of the side facing the ship is in daylight
        intensity = Math.min(SHINE * ((best.radius * best.radius) / bestD2) * lit, 1.2);
        shine.color.lerp(_color.set(best.glint), 0.1);
      }
      shine.intensity += (intensity - shine.intensity) * (1 - Math.exp(-6 * dt));
    }
  }, -1);

  return (
    <>
      <group ref={groupRef}>
        <group ref={modelRef}>
          <RocketModel exhaustRef={exhaustRef} lightRef={lightRef} nozzleRefs={nozzleRefs} />
        </group>
      </group>
      <directionalLight ref={shineRef} target={shineTarget} intensity={0} />
      <primitive object={shineTarget} />
      {quality !== "low" && <EngineTrails nozzleRefs={nozzleRefs} />}
    </>
  );
}
