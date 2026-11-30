// SkyMarkers.jsx — the solar system as seen from far away. From one planet
// the next is ~25,000 units off: its globe is a pixel or two, far too small
// to notice. Like the real thing it shows as a steady point of light,
// brighter the more of its lit face is turned toward you, and that point
// fades out as you close in and the disc itself grows past a few pixels. The
// sun gets the same treatment at scale: out past Mars its disc is tiny, so a
// glare with thin diffraction spikes keeps it the fiercest star in the sky —
// the thing to look back at from deep space.
/* eslint-disable react-hooks/immutability -- per-frame uniform updates */
import React, { useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { PLANETS, SUN_RADIUS } from "../scene/planets.config";
import { journeyState } from "./journeyConfig";

const vertex = /* glsl */ `
  attribute vec3 aColor;
  attribute float aRadius;
  attribute float aSun;
  uniform float uPxPerRad; // device pixels per radian at the view centre
  uniform float uDpr;
  uniform float uWarp;
  varying vec3 vColor;
  varying float vSun;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float dist = length(mv.xyz);
    // pull the marker to the body's near side, or its own globe hides it
    mv.xyz *= max(1.0 - aRadius * 1.02 / dist, 0.0);
    gl_Position = projectionMatrix * mv;

    float discPx = aRadius / dist * uPxPerRad; // the disc's radius on screen
    vSun = aSun;
    if (aSun > 0.5) {
      // glare: there while the disc is small, gone when the sun fills the view
      float size = clamp(discPx * 9.0, 52.0 * uDpr, 300.0 * uDpr);
      float fade = 1.0 - smoothstep(24.0 * uDpr, 90.0 * uDpr, discPx);
      vColor = aColor * fade * (1.0 - 0.6 * uWarp);
      gl_PointSize = fade > 0.0 ? size : 0.0;
    } else {
      // a planet: lit fraction of the disc you can see, (1 + cos phase) / 2
      vec3 toSun = normalize(-(modelMatrix * vec4(position, 1.0)).xyz);
      vec3 toCam = normalize(cameraPosition - (modelMatrix * vec4(position, 1.0)).xyz);
      float lit = 0.5 + 0.5 * dot(toSun, toCam);
      float fade = 1.0 - smoothstep(1.0 * uDpr, 2.6 * uDpr, discPx);
      vColor = aColor * (0.25 + 0.75 * lit) * fade;
      gl_PointSize = fade > 0.0 ? 7.5 * uDpr : 0.0;
    }
  }
`;

const fragment = /* glsl */ `
  varying vec3 vColor;
  varying float vSun;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float a;
    if (vSun > 0.5) {
      // a tight hot core, a soft halo, and four thin spikes
      float core = exp(-r2 * 260.0) * 3.0;
      float halo = exp(-r2 * 14.0) * 0.5 + exp(-r2 * 3.2) * 0.12;
      float spikes = 0.7 * (
        exp(-abs(p.x) * 90.0) * exp(-abs(p.y) * 3.4) +
        exp(-abs(p.y) * 90.0) * exp(-abs(p.x) * 3.4));
      a = (core + halo + spikes) * (1.0 - r2);
    } else {
      a = exp(-r2 * 22.0) * 1.4 + exp(-r2 * 5.0) * 0.16;
    }
    gl_FragColor = vec4(vColor * a, 1.0);
  }
`;

export default function SkyMarkers() {
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);

  const { geometry, material } = useMemo(() => {
    const n = PLANETS.length + 1;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const rad = new Float32Array(n);
    const sun = new Float32Array(n);
    const c = new THREE.Color();
    PLANETS.forEach((p, i) => {
      pos.set(p.position, i * 3);
      c.set(p.glint).toArray(col, i * 3);
      rad[i] = p.radius;
    });
    // the sun, at the origin
    c.setRGB(1.0, 0.86, 0.62).toArray(col, PLANETS.length * 3);
    rad[PLANETS.length] = SUN_RADIUS;
    sun[PLANETS.length] = 1;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    geometry.setAttribute("aRadius", new THREE.BufferAttribute(rad, 1));
    geometry.setAttribute("aSun", new THREE.BufferAttribute(sun, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: { uPxPerRad: { value: 1000 }, uDpr: { value: 1 }, uWarp: { value: 0 } },
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    return { geometry, material };
  }, []);

  useFrame(({ camera }) => {
    material.uniforms.uPxPerRad.value = (size.height * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    material.uniforms.uDpr.value = dpr;
    material.uniforms.uWarp.value = journeyState.warp;
  });

  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={2} />;
}
