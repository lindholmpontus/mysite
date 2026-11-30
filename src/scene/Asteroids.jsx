// Asteroids.jsx — the inner edge of the belt, strung along the way out of
// Mars orbit: a few distinct procedural rocks (lumpy, cratered, elongated),
// instanced into a slowly tumbling field. From Mars they are debris drifting
// in the middle distance; leave for Jupiter and the burn takes you straight
// through them, rocks whipping past on every side, before the jump.
//
// The rocks are scattered around the NOMINAL Mars -> Jupiter path (dense near
// the start, where the ship is still slow enough to see them). The real path
// depends on when you leave, so each frame any rock that would come too near
// the camera or the ship is nudged aside — nothing is ever flown through.
// Deterministic layout; one draw call per rock shape.
 
import React, { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { STOPS_L, STOP_IDS } from "../journey/layout";
import { buildLeg, legPoint, legTangent } from "../journey/flight";
import { journeyState } from "../journey/journeyConfig";

const SHAPES = 4;
const FROM = STOP_IDS.indexOf("career"); // the field lies on the leg that leaves Mars
const REACH = 1700; // how far along the path the field runs (world units)
const SLEEP_BEYOND = 6000; // further from Mars than this, the field isn't drawn at all
const CAMERA_CLEAR = 11; // no rock surface nearer the camera than this...
const SHIP_CLEAR = 4.5; // ...or the ship than this

function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomUnit(rand) {
  const z = rand() * 2 - 1;
  const a = rand() * Math.PI * 2;
  const r = Math.sqrt(1 - z * z);
  return new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), z);
}

// a rock: a sphere pushed around by a few broad "lumps" (random waves over the
// surface), then pocked with craters — a bowl and a raised rim. Rock albedo
// varies with height, and crater floors are darker.
function rockGeometry(rand, detail) {
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, detail));
  const lumps = Array.from({ length: 6 }, () => ({
    dir: randomUnit(rand),
    freq: 0.9 + rand() * 1.6,
    amp: 0.05 + rand() * 0.1,
    phase: rand() * Math.PI * 2,
  }));
  const craters = Array.from({ length: 3 + Math.floor(rand() * 4) }, () => ({
    c: randomUnit(rand),
    r: 0.22 + rand() * 0.38,
    depth: 0.05 + rand() * 0.07,
  }));
  const p = g.attributes.position;
  const color = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let h = 1;
    for (const l of lumps) h += l.amp * Math.sin(v.dot(l.dir) * l.freq * Math.PI + l.phase);
    let floor = 0;
    for (const k of craters) {
      const a = v.angleTo(k.c) / k.r;
      if (a < 1) {
        h -= k.depth * (1 - a * a);
        floor = Math.max(floor, 1 - a);
      } else if (a < 1.35) {
        h += k.depth * 0.3 * Math.sin(((a - 1) / 0.35) * Math.PI);
      }
    }
    p.setXYZ(i, v.x * h, v.y * h, v.z * h);
    const shade = THREE.MathUtils.clamp(0.72 + (h - 1) * 1.6 - floor * 0.28, 0.35, 1.1);
    color[i * 3] = color[i * 3 + 1] = color[i * 3 + 2] = shade;
  }
  g.setAttribute("color", new THREE.BufferAttribute(color, 3));
  g.computeVertexNormals();
  return g;
}

const _cam = new THREE.Vector3();
const _ship = new THREE.Vector3();
const _d = new THREE.Vector3();

// push `p` out of a sphere of radius `clear` around `c` (both in the field's frame)
function clearOf(p, c, clear) {
  _d.copy(p).sub(c);
  const dist = _d.length();
  if (dist < clear && dist > 1e-4) p.copy(c).addScaledVector(_d, clear / dist);
}

export default function Asteroids({ count = 240, detail = 3 }) {
  const groupRef = useRef();
  const meshRefs = useRef([]);

  const { origin, geometries, material, fields } = useMemo(() => {
    const rand = mulberry32(42);
    const geometries = Array.from({ length: SHAPES }, () => rockGeometry(rand, detail));
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });

    // the nominal way out: Mars orbit (mid-drift) -> Jupiter
    const from = STOPS_L[FROM];
    const leg = buildLeg(from, from.theta0 + from.driftMax / 2, 0, STOPS_L[FROM + 1]);
    const origin = from.center.clone(); // rocks are placed relative to Mars (small numbers)

    // instances, dealt round-robin to the rock shapes
    const fields = Array.from({ length: SHAPES }, () => []);
    const tint = new THREE.Color();
    const at = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const n1 = new THREE.Vector3();
    const n2 = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      // crowd the start of the path; spread out (and get bigger) further off it
      const s = 25 + REACH * Math.pow(rand(), 1.8);
      const side = 15 + (120 + s * 0.22) * Math.pow(rand(), 1.4);
      const ang = rand() * Math.PI * 2;
      legPoint(leg, s, at);
      legTangent(leg, s, tan);
      n1.crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();
      n2.crossVectors(tan, n1);
      at.addScaledVector(n1, Math.cos(ang) * side).addScaledVector(n2, Math.sin(ang) * side * 0.55);
      const size = (0.5 + Math.pow(rand(), 2.4) * 6) * (0.55 + side / 170);
      // dark: real asteroids reflect ~5-25% of light — carbonaceous
      // grey-black to dusty grey-brown stony rock
      tint.setHSL(0.07 + rand() * 0.04, 0.05 + rand() * 0.1, 0.11 + rand() * 0.11);
      fields[i % SHAPES].push({
        position: at.clone().sub(origin),
        rotation: new THREE.Euler(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI),
        scale: new THREE.Vector3(size * (0.8 + rand() * 0.6), size * (0.65 + rand() * 0.4), size * (0.8 + rand() * 0.5)),
        size,
        spin: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.25),
        color: tint.clone(),
      });
    }
    return { origin, geometries, material, fields };
  }, [count, detail]);

  useEffect(
    () => () => {
      geometries.forEach((g) => g.dispose());
      material.dispose();
    },
    [geometries, material]
  );

  // colours once; matrices every frame (each rock tumbles on its own axis)
  useEffect(() => {
    fields.forEach((field, s) => {
      const mesh = meshRefs.current[s];
      if (!mesh) return;
      field.forEach((rock, i) => mesh.setColorAt(i, rock.color));
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  }, [fields]);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  // priority -1: after the CameraRig (-2), so rocks are cleared off this frame's path
  useFrame((state) => {
    const group = groupRef.current;
    if (!group) return;
    _cam.copy(state.camera.position).sub(origin);
    group.visible = _cam.lengthSq() < SLEEP_BEYOND * SLEEP_BEYOND;
    if (!group.visible) return;
    _ship.copy(journeyState.shipPos).sub(origin);
    const t = state.clock.elapsedTime;
    fields.forEach((field, s) => {
      const mesh = meshRefs.current[s];
      if (!mesh) return;
      field.forEach((rock, i) => {
        dummy.position.copy(rock.position);
        clearOf(dummy.position, _cam, CAMERA_CLEAR + rock.size);
        clearOf(dummy.position, _ship, SHIP_CLEAR + rock.size);
        dummy.rotation.set(
          rock.rotation.x + rock.spin.x * t,
          rock.rotation.y + rock.spin.y * t,
          rock.rotation.z + rock.spin.z * t
        );
        dummy.scale.copy(rock.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    });
  }, -1);

  return (
    <group ref={groupRef} position={origin}>
      {fields.map((field, s) => (
        <instancedMesh
          key={s}
          ref={(m) => (meshRefs.current[s] = m)}
          args={[geometries[s], material, field.length]}
          frustumCulled={false}
        />
      ))}
    </group>
  );
}
