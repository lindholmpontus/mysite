// Planet.jsx — a spinning globe with a physically-motivated look (see
// planetShaders.js): Minnaert-shaded surface, a ray-marched atmosphere shell,
// and — for Saturn — its rings, each shadowing the other. It carries no label
// of its own; the screen-space lock-on reticle (PlanetReticle) names the
// active world.
/* eslint-disable react-hooks/immutability -- textures are configured once before GPU upload; cloud drift is a per-frame uniform */
import React, { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import * as THREE from "three";
import SaturnRings from "./SaturnRings";
import Moons from "./Moons";
import { textureUrl } from "./planets.config";
import { createSurfaceMaterial, createAtmosphereMaterial } from "./planetShaders";

const CLOUD_DRIFT = 0.0022; // clouds' own circulation, in texture widths/sec

// A ring system given as narrow bands ([radius, width, opacity], in planet
// radii) instead of a texture: drawn into the same 1D radial profile the ring
// shader expects.
function bandsTexture({ inner, outer, bands }) {
  const W = 1024;
  const data = new Uint8Array(W * 4);
  for (let i = 0; i < W; i++) {
    const r = inner + ((i + 0.5) / W) * (outer - inner);
    let a = 0;
    for (const [at, width, opacity] of bands) a = Math.max(a, opacity * Math.exp(-(((r - at) / width) ** 2)));
    data.set([150, 162, 172, Math.round(a * 255)], i * 4); // dark, slightly blue ice-and-dust
  }
  const tex = new THREE.DataTexture(data, W, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
const ORIGIN = [0, 0, 0]; // the sun
const FAR_IN_RADII = 150; // beyond this many radii the disc is under ~5 px: no atmosphere

// sunPos: world position of the light (pass a stable array — the sun sits at
// the origin)
export default function Planet({ planet, quality = "high", sunPos = ORIGIN }) {
  const meshRef = useRef();
  const atmoRef = useRef();
  const gl = useThree((s) => s.gl);

  const urls = useMemo(() => {
    const u = {};
    for (const [key, file] of Object.entries(planet.maps)) u[key] = textureUrl(file, quality);
    if (planet.ring?.texture) u.ring = textureUrl(planet.ring.texture, quality);
    return u;
  }, [planet, quality]);
  const tex = useTexture(urls);

  const { surface, atmosphere, ringInfo } = useMemo(() => {
    // crisp at the limb, where the sphere is seen at grazing angles
    const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
    for (const [key, t] of Object.entries(tex)) {
      t.anisotropy = aniso;
      if (key === "map" || key === "ring" || key === "night") {
        t.colorSpace = THREE.SRGBColorSpace;
      } else {
        // grayscale data (cloud cover, ocean mask): one channel on the GPU
        t.colorSpace = THREE.NoColorSpace;
        t.format = THREE.RedFormat;
      }
    }
    if (tex.clouds) tex.clouds.wrapS = THREE.RepeatWrapping; // they drift past the seam

    const ring = planet.ring && {
      texture: tex.ring ?? bandsTexture(planet.ring),
      sunPos,
      inner: planet.radius * planet.ring.inner,
      outer: planet.radius * planet.ring.outer,
    };

    const a = planet.atmosphere;
    const top = 1 + (a?.scaleHeight ?? 0) * 8; // e^-8: nothing visible beyond
    return {
      surface: createSurfaceMaterial({
        maps: tex,
        limb: planet.limb,
        ring,
        moonShadow: !!planet.moons?.some((m) => m.shadow),
        sunPos,
      }),
      atmosphere: a && {
        top,
        material: createAtmosphereMaterial({
          ...a,
          radius: planet.radius,
          sunPos,
          top,
          steps: quality === "high" ? 12 : quality === "medium" ? 8 : 5,
        }),
      },
      ringInfo: ring,
    };
  }, [tex, planet, quality, gl, sunPos]);

  useFrame(({ camera }, dt) => {
    if (meshRef.current) meshRef.current.rotation.y += dt * planet.spin;
    // from another planet this one is a couple of pixels across: skip the
    // ray-marched shell until there is a limb to see
    if (atmoRef.current) {
      const p = planet.position;
      const c = camera.position;
      const d2 = (c.x - p[0]) ** 2 + (c.y - p[1]) ** 2 + (c.z - p[2]) ** 2;
      atmoRef.current.visible = d2 < (planet.radius * FAR_IN_RADII) ** 2;
    }
    const shift = surface.uniforms.uCloudShift;
    if (shift) shift.value = (shift.value + dt * CLOUD_DRIFT) % 1;
  });

  return (
    <>
      {planet.moons && <Moons planet={planet} surface={surface} quality={quality} />}
      <group position={planet.position}>
        {/* axial tilt, set relative to the parked view (see planets.config) —
            realism, and it keeps Saturn's rings reading as an open ellipse */}
        <group quaternion={planet.quaternion}>
          <mesh ref={meshRef} material={surface}>
            <sphereGeometry args={[planet.radius, 128, 64]} />
          </mesh>

          {/* drawn before other transparents: it dims + hazes what's behind it,
              while the ship, dust and rings layer on top */}
          {atmosphere && (
            <mesh ref={atmoRef} material={atmosphere.material} renderOrder={-1}>
              <sphereGeometry args={[planet.radius * atmosphere.top, 96, 48]} />
            </mesh>
          )}

          {ringInfo && <SaturnRings ring={ringInfo} planetRadius={planet.radius} />}
        </group>
      </group>
    </>
  );
}
