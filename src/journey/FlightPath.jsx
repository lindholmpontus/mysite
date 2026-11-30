// FlightPath.jsx — the course, drawn in space: a thin line from the ship's
// nose along the path it is about to fly, all the way to the next world.
// Parked in orbit it previews the next leg (so you can see where a scroll
// will take you — out around the planet and off toward a point of light);
// in flight it is the rest of the leg ahead, with a pulse running down it.
//
// The path is the CAMERA's, and the camera sits behind the ship — so near the
// ship the line is shifted onto the ship itself, and that shift fades out
// with distance, leaving the far end exactly on the destination.
/* eslint-disable react-hooks/immutability -- per-frame geometry / uniform updates */
import React, { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { journeyState, STOPS } from "./journeyConfig";
import { stopsFor, PORTRAIT_ASPECT } from "./layout";
import { buildLeg, legPoint } from "./flight";

const NEAR_POINTS = 40; // samples over the curved part ahead of the ship
const N = NEAR_POINTS + 2; // + the far end of the straight, + the destination
const LEAD = 3.5; // the line starts this far ahead of the ship
const PREVIEW_EVERY = 0.3; // s between rebuilds of the parked preview (the drift is slow)

const vertex = /* glsl */ `
  attribute float aAlong; // 0 at the ship .. 1 at the destination
  varying float vAlong;
  void main() {
    vAlong = aAlong;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const fragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  varying float vAlong;
  void main() {
    // fades in off the ship's nose, thins toward the destination
    float a = smoothstep(0.0, 0.06, vAlong) * mix(1.0, 0.35, smoothstep(0.1, 1.0, vAlong));
    // a pulse running down the line
    float pulse = smoothstep(0.08, 0.0, abs(fract(vAlong * 1.6 - uTime * 0.55) - 0.5) - 0.02);
    gl_FragColor = vec4(uColor * (a * (0.55 + 0.9 * pulse)) * uOpacity, 1.0);
  }
`;

const _p = new THREE.Vector3();
const _shift = new THREE.Vector3();

export default function FlightPath() {
  const groupRef = useRef();
  const preview = useRef({ leg: null, stop: -1, at: -1, portrait: null });

  const { geometry, material, color } = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    const along = new Float32Array(N);
    for (let i = 0; i < N; i++) along[i] = i < NEAR_POINTS ? (i / (NEAR_POINTS - 1)) * 0.5 : i === NEAR_POINTS ? 0.75 : 1;
    geometry.setAttribute("aAlong", new THREE.BufferAttribute(along, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color("#8fb7ff") }, uOpacity: { value: 0 }, uTime: { value: 0 } },
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    return { geometry, material, color: new THREE.Color() };
  }, []);

  // priority -1: after the CameraRig (-2)
  useFrame(({ camera, clock }, delta) => {
    const g = groupRef.current;
    if (!g) return;
    const st = journeyState;
    const portrait = camera.aspect < PORTRAIT_ASPECT;
    const stops = stopsFor(portrait);

    // which leg: the one being flown, or a preview of the next one
    let leg = st.leg;
    let s0 = st.legS;
    if (!leg) {
      const next = stops[st.stop + 1];
      if (!next) {
        fade(material, 0, delta);
        g.visible = material.uniforms.uOpacity.value > 0.003;
        return;
      }
      const pv = preview.current;
      const now = clock.elapsedTime;
      if (pv.stop !== st.stop || pv.portrait !== portrait || now - pv.at > PREVIEW_EVERY || now < pv.at) {
        // where the ship is on its orbit, from the camera's own position
        const stop = stops[st.stop];
        pv.leg = buildLeg(stop, thetaOf(stop, camera.position), 0, next);
        pv.stop = st.stop;
        pv.portrait = portrait;
        pv.at = now;
      }
      leg = pv.leg;
      s0 = 0;
    }

    // the group rides on the camera: positions are camera-relative (see SpaceDust)
    g.position.copy(camera.position);
    const pos = geometry.attributes.position.array;
    _shift.copy(st.shipPos).sub(camera.position);
    const curved = leg.out.length + 20; // the turn-out, then straight
    const startS = s0 + LEAD;
    const hookS = leg.length - leg.hook.length;
    for (let i = 0; i < N; i++) {
      let s;
      let w; // how much of the camera->ship shift this point takes
      if (i < NEAR_POINTS) {
        const f = i / (NEAR_POINTS - 1);
        // ahead of the ship through the turn-out — or, on the way in, through the hook
        const span = startS < hookS ? Math.max(curved - startS, 60) : leg.length - startS;
        s = Math.min(startS + f * f * span, leg.length);
        w = 1 - f * f * 0.7;
      } else if (i === NEAR_POINTS) {
        s = Math.max(startS, hookS);
        w = 0.15;
      } else {
        s = leg.length;
        w = 0;
      }
      legPoint(leg, s, _p).sub(camera.position).addScaledVector(_shift, w);
      pos[i * 3] = _p.x;
      pos[i * 3 + 1] = _p.y;
      pos[i * 3 + 2] = _p.z;
    }
    geometry.attributes.position.needsUpdate = true;

    // quiet while parked, clear during the burn, gone in the jump and as the
    // destination's own lock-on takes over
    const target = st.flying ? (1 - st.warp) * (1 - st.arr) * 0.9 : 0.4;
    fade(material, target, delta);
    material.uniforms.uTime.value = clock.elapsedTime;
    color.set(STOPS[leg.to.index].accent);
    material.uniforms.uColor.value.lerp(color, 0.1);
    g.visible = material.uniforms.uOpacity.value > 0.003;
  }, -1);

  return (
    <group ref={groupRef} visible={false}>
      <line geometry={geometry} material={material} frustumCulled={false} renderOrder={3} />
    </group>
  );
}

function fade(material, target, delta) {
  const u = material.uniforms.uOpacity;
  u.value += (target - u.value) * (1 - Math.exp(-5 * delta));
}

// the orbit angle a camera position corresponds to (inverse of stop.pos)
function thetaOf(stop, p) {
  if (stop.kind === "deep") return stop.theta0;
  _p.copy(p).sub(stop.center);
  return Math.atan2(_p.dot(stop.t), _p.dot(stop.s));
}
