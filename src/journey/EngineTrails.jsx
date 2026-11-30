// EngineTrails.jsx — the wake each engine leaves hanging in space for a
// moment: two thin ribbons of light. Because they stay where they were laid,
// they draw the path just flown — a hook as the ship pivots out of orbit, a
// long sweep as it comes round the next planet — which a ship pinned in front
// of the camera would otherwise never show.
//
// The samples are world positions (in doubles — the route spans ~160,000
// units); every frame they are rebuilt, relative to the camera, into a
// camera-facing ribbon that fades and narrows with age. In the jump the ship
// covers thousands of units a frame, so the wake is dropped there.
/* eslint-disable react-hooks/immutability -- per-frame geometry / uniform updates */
import React, { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { journeyState } from "./journeyConfig";

const SAMPLES = 44; // ribbon points per engine (the first is the nozzle itself)
const LIFE = 0.45; // s — a sample fades out over this long...
const REACH = 13; // ...or by the time it is this far behind the nozzle, whichever comes first
const SPACING = 0.22; // world units between samples at low speed
const MAX_STEP = 26; // a frame's travel beyond this breaks the ribbon (the jump)
const WIDTH = 0.05; // ribbon half-width at the nozzle

const vertex = /* glsl */ `
  attribute float aAge; // 0 fresh .. 1 gone
  attribute float aSide; // -1 / +1 across the ribbon
  varying float vAge;
  varying float vSide;
  void main() {
    vAge = aAge;
    vSide = aSide;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const fragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAge;
  varying float vSide;
  void main() {
    float across = 1.0 - vSide * vSide; // soft edges
    float along = pow(1.0 - vAge, 2.2);
    // a touch of white heat at the nozzle, the engine's blue behind it
    vec3 col = mix(uColor, vec3(0.8, 0.88, 1.0), 0.6 * pow(1.0 - vAge, 9.0));
    gl_FragColor = vec4(col * across * along * uOpacity, 1.0);
  }
`;

const _nozzle = new THREE.Vector3();
const _here = new THREE.Vector3();
const _prev = new THREE.Vector3();
const _next = new THREE.Vector3();
const _side = new THREE.Vector3();
const _origin = new THREE.Vector3();

const slot = (t, k) => (((t.head - (k - 1)) % SAMPLES) + SAMPLES) % SAMPLES;

// ribbon point k of a trail: 0 = the nozzle right now, then stored samples, newest first
function ribbonPoint(t, k, out) {
  if (k <= 0) return out.copy(_nozzle);
  const i = slot(t, k) * 3;
  return out.set(t.pos[i], t.pos[i + 1], t.pos[i + 2]);
}

const ENGINES = 2;

// nozzleRefs: ref to an array of the two nozzle-exit objects inside the model
export default function EngineTrails({ nozzleRefs }) {
  const groupRef = useRef();

  const { trails, geometry, material } = useMemo(() => {
    const nozzles = Array.from({ length: ENGINES });
    const trails = nozzles.map(() => ({
      pos: new Float64Array(SAMPLES * 3),
      born: new Float64Array(SAMPLES),
      head: 0, // slot of the newest stored sample
      count: 0, // stored samples in use
    }));
    const verts = nozzles.length * SAMPLES * 2;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
    geometry.setAttribute("aAge", new THREE.BufferAttribute(new Float32Array(verts).fill(1), 1));
    const side = new Float32Array(verts);
    for (let i = 0; i < verts; i++) side[i] = i % 2 ? 1 : -1;
    geometry.setAttribute("aSide", new THREE.BufferAttribute(side, 1));
    // two triangles between each pair of consecutive ribbon points, per engine
    const index = [];
    nozzles.forEach((_, e) => {
      for (let i = 0; i < SAMPLES - 1; i++) {
        const a = (e * SAMPLES + i) * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    });
    geometry.setIndex(index);
    const material = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color("#2f6bff").multiplyScalar(1.6) }, uOpacity: { value: 0 } },
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    return { trails, geometry, material };
  }, []);

  // priority 0: after the ship (-1) has been placed this frame
  useFrame(({ camera, clock }) => {
    const g = groupRef.current;
    if (!g) return;
    const now = clock.elapsedTime;
    const cam = camera.position;
    g.position.copy(cam);

    const pos = geometry.attributes.position.array;
    const age = geometry.attributes.aAge.array;
    // brighter under thrust; thinning out as the burn gathers speed (it is
    // there to draw the turn, not to become a searchlight); gone in the jump
    const { thrust, warp, speed } = journeyState;
    material.uniforms.uOpacity.value =
      (0.4 + thrust * 0.45) *
      (1 - 0.8 * THREE.MathUtils.smoothstep(speed, 120, 520)) *
      (1 - THREE.MathUtils.smoothstep(warp, 0.1, 0.45));

    for (let e = 0; e < trails.length; e++) {
      const t = trails[e];
      const nozzle = nozzleRefs.current[e];
      if (!nozzle) continue;
      nozzle.getWorldPosition(_nozzle);

      // lay a new sample once the nozzle has moved far enough
      const h = t.head * 3;
      const moved = t.count
        ? Math.hypot(_nozzle.x - t.pos[h], _nozzle.y - t.pos[h + 1], _nozzle.z - t.pos[h + 2])
        : Infinity;
      if (moved > MAX_STEP) t.count = 0; // too far in one frame: start a fresh ribbon
      if (moved > SPACING) {
        t.head = (t.head + 1) % SAMPLES;
        t.count = Math.min(t.count + 1, SAMPLES - 1);
        t.pos[t.head * 3] = _nozzle.x;
        t.pos[t.head * 3 + 1] = _nozzle.y;
        t.pos[t.head * 3 + 2] = _nozzle.z;
        t.born[t.head] = now;
      }

      // rebuild the ribbon, camera-relative. Points past the last live sample
      // collapse onto it (zero-area triangles).
      for (let i = 0; i < SAMPLES; i++) {
        const k = Math.min(i, t.count);
        ribbonPoint(t, Math.max(k - 1, 0), _prev);
        ribbonPoint(t, Math.min(k + 1, t.count), _next);
        ribbonPoint(t, k, _here).sub(cam);
        if (i === 0) _origin.copy(_here); // the nozzle, camera-relative
        const a =
          k > 0 ? Math.min(Math.max((now - t.born[slot(t, k)]) / LIFE, _here.distanceTo(_origin) / REACH), 1) : 0;
        // face the camera: offset across both the ribbon's direction and the view
        _side.crossVectors(_next.sub(_prev), _here);
        const len = _side.length();
        if (len > 1e-6) _side.multiplyScalar((WIDTH * (1 - 0.75 * a)) / len);
        else _side.set(0, 0, 0);
        const v = (e * SAMPLES + i) * 6;
        pos[v] = _here.x - _side.x;
        pos[v + 1] = _here.y - _side.y;
        pos[v + 2] = _here.z - _side.z;
        pos[v + 3] = _here.x + _side.x;
        pos[v + 4] = _here.y + _side.y;
        pos[v + 5] = _here.z + _side.z;
        const w = (e * SAMPLES + i) * 2;
        age[w] = age[w + 1] = i <= t.count ? a : 1;
      }
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.aAge.needsUpdate = true;
  });

  return (
    <group ref={groupRef}>
      <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={1} />
    </group>
  );
}
