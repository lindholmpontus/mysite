// WarpStreaks.jsx — the jump. A camera-locked tunnel of thin light streaks
// that pour out of the point you are flying at; invisible below jump speed.
// Their brightness and length follow journeyState.warp, so they stretch out
// as the drive spools up and snap back as you drop out beside the next world.
// (The true speed in the jump is tens of thousands of units a second — far
// too fast to draw anything world-anchored — so these run at their own pace.)
/* eslint-disable react-hooks/immutability -- intentional per-frame instance updates */
import React, { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { journeyState } from "./journeyConfig";

const COUNT = 200;
const NEAR = 10; // streaks retire this far behind the camera...
const DEPTH = 190; // ...and are born this far ahead
const dummy = new THREE.Object3D();

// deterministic RNG so the streak layout is render-pure (same trick as Asteroids)
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(1337);

function spawn(p) {
  const ang = rand() * Math.PI * 2;
  const rad = 9 + Math.pow(rand(), 0.7) * 34;
  p.x = Math.cos(ang) * rad;
  p.y = Math.sin(ang) * rad;
  p.len = 6 + rand() * 16;
  p.w = 0.35 + rand() * 0.65;
  return p;
}

const vertex = /* glsl */ `
  varying float vAlong;
  varying float vFade;
  void main() {
    vAlong = position.z + 0.5; // 0 = the end ahead, 1 = the end nearest you
    vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    // fade in out of the distance, and out as it passes the camera
    vFade = smoothstep(${DEPTH.toFixed(1)}, ${(DEPTH * 0.55).toFixed(1)}, -mv.z) * smoothstep(1.0, 9.0, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;
const fragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlong;
  varying float vFade;
  void main() {
    // tapered ends: a streak of light, not a rod
    float taper = smoothstep(0.0, 0.35, vAlong) * (1.0 - smoothstep(0.75, 1.0, vAlong));
    gl_FragColor = vec4(uColor * taper * vFade * uOpacity, 1.0);
  }
`;

export default function WarpStreaks() {
  const { camera } = useThree();
  const groupRef = useRef();
  const instRef = useRef();

  const parts = useMemo(
    () =>
      Array.from({ length: COUNT }, () => {
        const p = spawn({});
        p.z = NEAR - rand() * (DEPTH + NEAR); // scattered along the tunnel
        return p;
      }),
    []
  );

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color("#cfdcff") }, uOpacity: { value: 0 } },
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    []
  );

  // priority -1: after the CameraRig (-2), so the tunnel tracks this frame's camera
  useFrame((_, delta) => {
    const g = groupRef.current;
    const m = instRef.current;
    if (!g || !m) return;

    const warp = journeyState.warp;
    const on = warp > 0.04;
    g.visible = on;
    if (!on) return;

    // lock the tunnel to the camera so streaks exist in view space
    g.position.copy(camera.position);
    g.quaternion.copy(camera.quaternion);

    const dt = Math.min(delta, 1 / 30);
    const v = 260 + 1500 * warp;
    const stretch = 0.35 + warp * warp * 4.2;

    for (let i = 0; i < COUNT; i++) {
      const p = parts[i];
      p.z += v * dt; // camera forward is -Z, so passing streaks move toward +Z
      if (p.z > NEAR) {
        spawn(p);
        p.z -= DEPTH + NEAR;
      }
      dummy.position.set(p.x, p.y, p.z);
      dummy.scale.set(p.w, p.w, p.len * stretch);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
    material.uniforms.uOpacity.value = Math.min(1, (warp - 0.04) * 1.6) * 0.34;
  }, -1);

  return (
    <group ref={groupRef} visible={false}>
      <instancedMesh ref={instRef} args={[undefined, material, COUNT]} frustumCulled={false}>
        <boxGeometry args={[0.04, 0.04, 1]} />
      </instancedMesh>
    </group>
  );
}
