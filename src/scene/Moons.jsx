// Moons.jsx — a planet's moons: small worlds on circular orbits in its
// equatorial plane. They give a parked view something that MOVES against the
// globe — a moon crossing Jupiter's face with its shadow running ahead of it,
// Earth's Moon hanging beyond the limb — and something for the eye to judge
// the planet's size by.
//
// Their surfaces are procedural (mottled two-tone rock, darker "seas", no
// texture downloads): at the size they appear, that is all that would show.
// Each is lit by the sun and goes dark when it passes into its planet's shadow.
/* eslint-disable react-hooks/immutability -- per-frame transform / uniform updates */
import React, { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { SUN_LIGHT } from "./planets.config";

const vertex = /* glsl */ `
  varying vec3 vDir; // direction from the moon's centre, in its own frame
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vDir = normalize(position);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vPosW = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragment = /* glsl */ `
  uniform vec3 uLight; // highland colour
  uniform vec3 uDark; // lowland ("sea") colour
  uniform float uScale;
  uniform float uSeas;
  uniform vec3 uSunPos;
  uniform vec3 uSunColor;
  uniform float uShade; // 1 in sunlight, 0 inside the planet's shadow
  varying vec3 vDir;
  varying vec3 vNormalW;
  varying vec3 vPosW;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }
  float fbm(vec3 p) {
    float a = 0.5;
    float s = 0.0;
    for (int i = 0; i < 4; i++) {
      s += a * noise(p);
      p = p * 2.07 + 5.3;
      a *= 0.5;
    }
    return s;
  }

  void main() {
    float seas = smoothstep(0.46, 0.58, fbm(vDir * uScale + 3.1)) * uSeas;
    float grain = fbm(vDir * uScale * 5.0);
    vec3 albedo = mix(uLight, uDark, seas) * (0.78 + 0.44 * grain);

    vec3 N = normalize(vNormalW);
    vec3 L = normalize(uSunPos - vPosW);
    // rocky, airless: a hard terminator with a slightly flattened disc
    float lit = pow(max(dot(N, L), 0.0), 0.8);
    gl_FragColor = vec4(albedo * (lit * uShade * uSunColor + 0.01), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const _local = new THREE.Vector3();
const _toSun = new THREE.Vector3();
const _q = new THREE.Quaternion();
const AXIS_X = new THREE.Vector3(1, 0, 0);

// planet: the planets.config entry (position, radius, quaternion, moons);
// surface: the planet's own surface material — the moon flagged `shadow`
// reports its position there, and the planet draws its shadow.
export default function Moons({ planet, surface, quality = "high" }) {
  const refs = useRef([]);

  const moons = useMemo(() => {
    const sun = new THREE.Color(SUN_LIGHT.color).multiplyScalar(SUN_LIGHT.intensity / Math.PI);
    const tilt = new THREE.Quaternion().fromArray(planet.quaternion);
    return planet.moons.map((m) => ({
      ...m,
      // its orbital plane: the planet's equator, tipped by `incl`
      frame: tilt.clone().multiply(_q.setFromAxisAngle(AXIS_X, m.incl ?? 0)),
      material: new THREE.ShaderMaterial({
        uniforms: {
          uLight: { value: new THREE.Color(m.look.light) },
          uDark: { value: new THREE.Color(m.look.dark) },
          uScale: { value: m.look.scale ?? 2.4 },
          uSeas: { value: m.look.seas ?? 0.6 },
          uSunPos: { value: new THREE.Vector3(0, 0, 0) },
          uSunColor: { value: sun },
          uShade: { value: 1 },
        },
        vertexShader: vertex,
        fragmentShader: fragment,
      }),
    }));
  }, [planet]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const [px, py, pz] = planet.position;
    _toSun.set(-px, -py, -pz).normalize(); // the sun is at the origin
    for (let i = 0; i < moons.length; i++) {
      const m = moons[i];
      const mesh = refs.current[i];
      if (!mesh) continue;
      const a = m.phase + (t / m.period) * Math.PI * 2;
      const d = m.distance * planet.radius;
      _local.set(Math.cos(a) * d, 0, Math.sin(a) * d).applyQuaternion(m.frame);
      mesh.position.set(px + _local.x, py + _local.y, pz + _local.z);
      mesh.rotation.y = a; // tidally locked: the same face to the planet

      // in the planet's shadow? (behind it as seen from the sun, within its radius of the axis)
      const along = _local.dot(_toSun);
      const off = Math.sqrt(Math.max(_local.lengthSq() - along * along, 0));
      m.material.uniforms.uShade.value =
        along < 0 ? THREE.MathUtils.smoothstep(off, planet.radius * 0.94, planet.radius * 1.06) : 1;

      if (m.shadow && surface.uniforms.uMoon)
        surface.uniforms.uMoon.value.set(mesh.position.x, mesh.position.y, mesh.position.z, m.radius * planet.radius);
    }
  });

  const seg = quality === "high" ? 40 : 24;
  return moons.map((m, i) => (
    <mesh key={m.id} ref={(o) => (refs.current[i] = o)} material={m.material}>
      <sphereGeometry args={[m.radius * planet.radius, seg, seg / 2]} />
    </mesh>
  ));
}
