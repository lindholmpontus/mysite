// Sun.jsx — the star at the centre; also the scene's key light. You launch
// from just above it, so it has to hold up filling half the screen: the
// photosphere is the (soft) texture map for its large structure plus live
// procedural granulation — boiling convection cells, crisp at any distance —
// with limb darkening toward the edge, pushed bright enough to bloom. Around
// it, a corona: a shell shaded by how close each view ray passes to the
// surface, with slow streamers. From the planets it is a small fierce disc;
// SkyMarkers adds the glare that keeps it a star out at Neptune.
/* eslint-disable react-hooks/immutability -- the texture's colour space is set once before GPU upload; uTime is a per-frame uniform */
import React, { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import * as THREE from "three";
import { SUN, SUN_LIGHT, textureUrl } from "./planets.config";

const CORONA_REACH = 2.6; // the corona shell's radius, in sun radii

const NOISE = /* glsl */ `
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
      p = p * 2.03 + 11.7;
      a *= 0.5;
    }
    return s;
  }
`;

const sunVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vDir; // direction from the sun's centre, in its own (spinning) frame
  varying vec3 vNormalV;
  varying vec3 vPosV;
  void main() {
    vUv = uv;
    vDir = normalize(position);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vPosV = mv.xyz;
    vNormalV = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mv;
  }
`;

const sunFragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uBrightness;
  uniform float uTime;
  varying vec2 vUv;
  varying vec3 vDir;
  varying vec3 vNormalV;
  varying vec3 vPosV;
  ${NOISE}
  void main() {
    float mu = max(dot(normalize(vNormalV), normalize(-vPosV)), 0.0);

    // the map carries the big structure (active regions, darker lanes)...
    float base = dot(texture2D(uMap, vUv).rgb, vec3(0.5, 0.4, 0.1));
    // ...granulation on top: convection cells that slowly boil
    float cells = fbm(vDir * 46.0 + vec3(0.0, uTime * 0.05, 0.0));
    float fine = fbm(vDir * 140.0 - vec3(uTime * 0.08, 0.0, 0.0));
    float heat = base * 0.8 + (cells - 0.47) * 0.7 + (fine - 0.47) * 0.4 + 0.12;

    // deep orange in the cool lanes -> yellow-white where it wells up
    vec3 col = mix(vec3(1.0, 0.26, 0.02), vec3(1.0, 0.56, 0.12), smoothstep(0.1, 0.55, heat));
    col = mix(col, vec3(1.0, 0.86, 0.5), smoothstep(0.5, 1.0, heat));
    col *= 0.3 + 1.0 * heat;

    // visible-light limb darkening, I(mu) = 1 - u(1 - mu^a), reddening as it dims
    float limb = 1.0 - 0.56 * (1.0 - pow(mu, 0.5));
    col *= limb * mix(vec3(1.0, 0.72, 0.5), vec3(1.0), limb);

    gl_FragColor = vec4(col * uBrightness, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const coronaVertex = /* glsl */ `
  varying vec3 vRay; // camera -> this point of the shell, world axes
  varying vec3 vCenterRel; // camera -> the sun's centre, world axes
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    mat3 toWorld = transpose(mat3(viewMatrix));
    vRay = toWorld * mv.xyz;
    vCenterRel = toWorld * (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    gl_Position = projectionMatrix * mv;
  }
`;

// Shaded by the view ray's closest approach to the sun's centre (b, in sun
// radii): brightest where a ray just grazes the limb, falling away outward.
const coronaFragment = /* glsl */ `
  uniform float uRadius;
  uniform float uTime;
  uniform float uBrightness;
  varying vec3 vRay;
  varying vec3 vCenterRel;
  ${NOISE}
  void main() {
    vec3 d = normalize(vRay);
    vec3 c = vCenterRel / uRadius;
    float along = dot(c, d);
    vec3 nearest = d * along - c; // closest point on the ray, relative to the centre
    float b = length(nearest);
    if (b < 1.0 && along > 0.0) discard; // the disc itself
    // looking away from the sun (from inside the corona, at launch) the ray
    // only climbs out of it: fade on from the camera's own height
    float h = (along > 0.0 ? b : length(c) - along * 2.0) - 1.0;

    // streamers: brightness varies around the limb and drifts slowly
    vec3 n = nearest / b;
    float rays = fbm(n * 5.0 + vec3(0.0, 0.0, uTime * 0.02));
    float fineRays = fbm(n * 17.0 - vec3(uTime * 0.03, 0.0, 0.0));
    float streak = 0.55 + 0.9 * rays + 0.35 * (fineRays - 0.5);

    float inner = exp(-h * 18.0) * 1.1; // the hot rim hugging the limb
    float outer = exp(-h * 5.5) * 0.3 * streak; // the reach
    float fade = 1.0 - smoothstep(${(CORONA_REACH * 0.62).toFixed(2)}, ${(CORONA_REACH * 0.98).toFixed(2)}, b);

    vec3 col = vec3(1.0, 0.70, 0.36) * inner + vec3(1.0, 0.50, 0.20) * outer;
    gl_FragColor = vec4(col * fade * uBrightness, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// groupRef: move the star from outside; light: include the scene's point
// light; brightness: how far the disc is pushed into the bloom
export default function Sun({ groupRef, light = true, brightness = 1.0 }) {
  const meshRef = useRef();
  const texture = useTexture(textureUrl(SUN.texture));
  const { surface, corona } = useMemo(() => {
    texture.colorSpace = THREE.SRGBColorSpace;
    return {
      surface: new THREE.ShaderMaterial({
        uniforms: { uMap: { value: texture }, uBrightness: { value: brightness }, uTime: { value: 0 } },
        vertexShader: sunVertex,
        fragmentShader: sunFragment,
      }),
      corona: new THREE.ShaderMaterial({
        uniforms: { uRadius: { value: SUN.radius }, uBrightness: { value: brightness }, uTime: { value: 0 } },
        vertexShader: coronaVertex,
        fragmentShader: coronaFragment,
        side: THREE.BackSide, // the launch camera sits INSIDE this shell
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    };
  }, [texture, brightness]);

  useFrame((state, dt) => {
    if (meshRef.current) meshRef.current.rotation.y += dt * 0.012;
    surface.uniforms.uTime.value = corona.uniforms.uTime.value = state.clock.elapsedTime;
  });

  return (
    <group ref={groupRef}>
      <mesh ref={meshRef} material={surface}>
        <sphereGeometry args={[SUN.radius, 96, 64]} />
      </mesh>
      <mesh material={corona} renderOrder={-2}>
        <sphereGeometry args={[SUN.radius * CORONA_REACH, 48, 32]} />
      </mesh>

      {/* the scene's key light: no falloff and no range limit, so the ship is
          lit from the sun's true direction all the way out to deep space */}
      {light && (
        <pointLight
          position={[0, 0, 0]}
          intensity={SUN_LIGHT.intensity}
          decay={0}
          distance={0}
          color={SUN_LIGHT.color}
        />
      )}
    </group>
  );
}
