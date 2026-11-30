// planets.config.js — the six content planets + the sun: what each one looks
// like. WHERE they are (a spiral out from the sun, tens of thousands of units
// apart, in true solar-system order: Earth -> Mars -> Jupiter -> Saturn ->
// Uranus -> Neptune; Mercury and Venus are skipped) and how big they are is
// the route's business — see journey/layout.js, which this file reads.
//
// Textures: true 2:1 equirectangular maps from Solar System Scope (CC BY 4.0,
// https://www.solarsystemscope.com/textures/ — based on NASA mission imagery).
// The high tier gets 4k maps where they exist; medium/low get 2k (a mipmapped
// 4k map is ~45 MB of GPU memory, too much to hand a phone several of).
import * as THREE from "three";
import { BODY, STOPS_L, SUN_RADIUS as LAYOUT_SUN_RADIUS } from "../journey/layout";

const TEX_4K = import.meta.glob("../assets/textures/4k/*", { eager: true, import: "default" });
const TEX_2K = import.meta.glob("../assets/textures/2k/*", { eager: true, import: "default" });

export function textureUrl(file, quality = "high") {
  const lo = TEX_2K[`../assets/textures/2k/${file}`];
  return quality === "high" ? TEX_4K[`../assets/textures/4k/${file}`] ?? lo : lo;
}

// the one light source: the scene's point light AND the planet shaders use it
export const SUN_LIGHT = { color: "#fff0d8", intensity: 3.2 };

export const SUN_RADIUS = LAYOUT_SUN_RADIUS;

export const SUN = {
  id: "sun",
  name: "Sun",
  radius: SUN_RADIUS,
  texture: "sun.jpg",
};

// Each planet: id, the real body it is, label, section id (content), accent
// color, screen side, spin speed, axial tilt, plus its look:
//   glint      — its colour as a point of light, seen from another planet
//   legMkm     — the real distance of the leg that reaches it (million km),
//                for the HUD's distance read-out
//   tilt       — the spin axis as SEEN FROM THE PARKED CAMERA (Euler x, y, z):
//                x tips the north pole toward you, z rolls it to your left
//                (which is also toward the sun). Turned into a world
//                orientation below, since every planet is viewed from a
//                different direction.
//   maps       — texture files (map; Earth adds clouds, an ocean mask and
//                its city lights at night)
//   limb       — Minnaert exponent: < 1 = the flatter disc real photos show
//   atmosphere — vertical optical depth per RGB channel for Rayleigh and haze
//                scattering, and the density scale height (fraction of radius)
//   ring       — ring system, radii in planet radii: a texture file (Saturn)
//                or `bands` — narrow rings drawn procedurally (Uranus)
//   moons      — radius and orbit distance in planet radii, period in seconds
//                (negative = retrograde), `incl` tips the orbit out of the
//                equator; `shadow` = it casts a shadow on the planet; `map` =
//                a surface texture (otherwise the surface is procedural,
//                from `look`)
const PLANET_LOOKS = [
  {
    id: "about",
    body: "Earth",
    glint: "#a9c8ff",
    legMkm: 149.6,
    name: "About Me",
    section: "about",
    maps: { map: "earth.jpg", clouds: "earth_clouds.jpg", ocean: "earth_ocean.jpg", night: "earth_night.jpg" },
    limb: 0.92,
    atmosphere: { rayleigh: [0.05, 0.11, 0.26], haze: [0.02, 0.02, 0.02], scaleHeight: 0.0045 },
    accent: "#5b9dff",
    side: "left",
    spin: 0.12,
    tilt: [0, 0, 0.41],
    moons: [
      {
        // starts beyond the limb, up and to the right: in view as you arrive
        id: "moon",
        radius: 0.27,
        distance: 5.6,
        period: 260,
        phase: 5.38,
        incl: 0.1,
        map: "moon.jpg", // the real thing; its near side is kept turned to Earth
        look: { light: "#a8a6a2", dark: "#5c5a58", scale: 2.2, seas: 0.75 },
      },
    ],
  },
  {
    id: "career",
    body: "Mars",
    glint: "#ffb08a",
    legMkm: 78.3,
    name: "Career & Education",
    section: "career",
    maps: { map: "mars.jpg" },
    limb: 0.72,
    atmosphere: { rayleigh: [0.004, 0.006, 0.012], haze: [0.07, 0.055, 0.04], scaleHeight: 0.006, g: 0.6 },
    accent: "#ff8a5b",
    side: "left",
    spin: 0.14,
    tilt: [0, 0, 0.44],
    moons: [
      {
        id: "phobos",
        radius: 0.045,
        distance: 1.85,
        period: 44,
        phase: 2.2,
        incl: 0.1,
        look: { light: "#8a7f76", dark: "#4d453f", scale: 3.5, seas: 0.5 },
      },
    ],
  },
  {
    id: "projects",
    body: "Jupiter",
    glint: "#f1d6b0",
    legMkm: 550.4,
    name: "Projects",
    section: "projects",
    maps: { map: "jupiter.jpg" },
    limb: 0.85,
    atmosphere: { rayleigh: [0.006, 0.009, 0.014], haze: [0.03, 0.028, 0.024], scaleHeight: 0.004 },
    accent: "#e89a5b",
    side: "left",
    spin: 0.08,
    tilt: [0, 0, 0.05],
    moons: [
      {
        // Io: inside the parking orbit, so it crosses Jupiter's face — and its
        // shadow crosses the cloud tops
        id: "io",
        radius: 0.046,
        distance: 1.6,
        period: 58,
        phase: 5.2,
        shadow: true,
        look: { light: "#e8d27a", dark: "#b0702c", scale: 3.2, seas: 0.8 },
      },
      {
        id: "europa",
        radius: 0.04,
        distance: 3.6,
        period: 140,
        phase: 3.6,
        look: { light: "#e9e4d8", dark: "#a98d72", scale: 4.2, seas: 0.45 },
      },
    ],
  },
  {
    id: "skills",
    body: "Saturn",
    glint: "#f0dfae",
    legMkm: 648.7,
    name: "Skills",
    section: "skills",
    maps: { map: "saturn.jpg" },
    limb: 0.85,
    atmosphere: { rayleigh: [0.006, 0.009, 0.014], haze: [0.035, 0.031, 0.024], scaleHeight: 0.004 },
    accent: "#e8c87a",
    side: "left",
    spin: 0.1,
    // the rings lie in the equatorial plane; this tilt frames them as an open
    // ellipse from the parked camera (lit face toward you)
    tilt: [0.555, 0.047, 0.337],
    ring: { texture: "saturn_ring.png", inner: 1.18, outer: 2.34 },
    moons: [
      {
        id: "titan",
        radius: 0.085,
        distance: 6.2,
        period: 300,
        phase: 3.9,
        look: { light: "#d9a45a", dark: "#b9823f", scale: 1.6, seas: 0.3 },
      },
    ],
  },
  {
    id: "hobbies",
    body: "Uranus",
    glint: "#bdf0f4",
    legMkm: 1443,
    name: "Hobbies",
    section: "hobbies",
    maps: { map: "uranus.jpg" },
    limb: 0.95,
    atmosphere: { rayleigh: [0.02, 0.07, 0.09], haze: [0.02, 0.03, 0.03], scaleHeight: 0.006 },
    accent: "#7adce8",
    side: "left",
    spin: 0.11,
    // on its side, as the real one is: the pole points nearly at the sun, and
    // the rings stand almost upright, opened a little toward the camera
    tilt: [0, 0.6, 1.4],
    // the real ring radii (6/5/4, alpha, beta, eta, gamma, delta, lambda,
    // epsilon), drawn far wider than their true few kilometres
    ring: {
      inner: 1.6,
      outer: 2.05,
      bands: [
        [1.637, 0.004, 0.14],
        [1.652, 0.004, 0.14],
        [1.666, 0.004, 0.16],
        [1.75, 0.005, 0.24],
        [1.786, 0.005, 0.24],
        [1.846, 0.004, 0.16],
        [1.863, 0.005, 0.22],
        [1.89, 0.005, 0.24],
        [1.957, 0.003, 0.12],
        [2.006, 0.011, 0.5],
      ],
    },
  },
  {
    id: "contact",
    body: "Neptune",
    glint: "#9fb4ff",
    legMkm: 1627,
    name: "Contact",
    section: "contact",
    maps: { map: "neptune.jpg" },
    limb: 0.9,
    atmosphere: { rayleigh: [0.015, 0.045, 0.11], haze: [0.015, 0.02, 0.03], scaleHeight: 0.006 },
    accent: "#7a8cff",
    side: "left",
    spin: 0.13,
    tilt: [0, 0, 0.49],
    moons: [
      {
        // Triton: big, tilted and backwards
        id: "triton",
        radius: 0.1,
        distance: 4.9,
        period: -220,
        phase: 0.9,
        incl: 0.5,
        look: { light: "#d8c8c0", dark: "#8f7f84", scale: 2.6, seas: 0.5 },
      },
    ],
  },
];

// place each planet (layout.js) and turn its tilt into a world orientation:
// a frame whose +Z points at the parked camera and +X to the camera's right
const _e = new THREE.Vector3();
export const PLANETS = PLANET_LOOKS.map((look) => {
  const body = BODY[look.id];
  const stop = STOPS_L.find((s) => s.id === look.id);
  stop.pos(stop.theta0, _e).sub(body.center);
  const toCamera = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(_e.x, _e.z));
  const quaternion = toCamera.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...look.tilt)));
  return {
    ...look,
    radius: body.radius,
    position: body.center.toArray(),
    quaternion: quaternion.toArray(),
  };
});

export function getPlanet(id) {
  return PLANETS.find((p) => p.id === id) || null;
}
