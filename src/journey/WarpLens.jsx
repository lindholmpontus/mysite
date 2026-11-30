// WarpLens.jsx — what the jump does to the picture: the whole frame smears
// outward from the point you are flying at, so the real stars and the Milky
// Way stretch into streaks (not just an overlay of fake ones), with the
// colours pulling apart a little toward the edges like a lens under strain.
// The middle of the frame — the ship, and the destination ahead — stays
// sharp. Costs nothing while parked (the shader returns early).
//
// A postprocessing "convolution" effect: it reads the frame at several
// places, so it must be the FIRST effect in the composer (anything before it
// would be lost) — bloom and tone mapping go on top of the smeared image.
import React, { useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Effect, EffectAttribute } from "postprocessing";
import * as THREE from "three";
import { journeyState } from "./journeyConfig";

const TAPS = 9;
const REACH = 0.16; // at full jump, the edge of the frame smears this far (fraction of its distance from the centre)

const fragment = /* glsl */ `
  uniform float uStrength;
  uniform vec2 uCenter;

  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    if (uStrength < 0.0005) {
      outputColor = inputColor;
      return;
    }
    vec2 dir = uv - uCenter;
    float r = length(dir * vec2(aspect, 1.0));
    // nothing in the middle, growing toward the edge
    float amount = uStrength * smoothstep(0.1, 0.8, r);
    // each pixel starts its taps at a different offset: a star smears into a
    // continuous (slightly grainy) streak instead of a row of copies
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec3 acc = vec3(0.0);
    float total = 0.0;
    for (int i = 0; i < ${TAPS}; i++) {
      float t = (float(i) + jitter) / ${TAPS.toFixed(1)};
      float w = 1.0 - 0.55 * t;
      vec2 o = dir * amount * t;
      // red is dragged furthest, blue least
      acc.r += texture2D(inputBuffer, uv - o * 1.14).r * w;
      acc.g += texture2D(inputBuffer, uv - o).g * w;
      acc.b += texture2D(inputBuffer, uv - o * 0.86).b * w;
      total += w;
    }
    outputColor = vec4(acc / total, inputColor.a);
  }
`;

class WarpLensEffect extends Effect {
  constructor() {
    super("WarpLensEffect", fragment, {
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map([
        ["uStrength", new THREE.Uniform(0)],
        ["uCenter", new THREE.Uniform(new THREE.Vector2(0.5, 0.5))],
      ]),
    });
  }
}

const _p = new THREE.Vector3();

export default function WarpLens() {
  const camera = useThree((s) => s.camera);
  const effect = useMemo(() => new WarpLensEffect(), []);

  useFrame(() => {
    const warp = journeyState.warp;
    effect.uniforms.get("uStrength").value = warp * warp * REACH;
    if (warp > 0.01) {
      // the vanishing point: where the direction of travel meets the screen
      _p.copy(camera.position).addScaledVector(journeyState.dir, 1000).project(camera);
      const c = effect.uniforms.get("uCenter").value;
      if (_p.z < 1) c.set(THREE.MathUtils.clamp(_p.x * 0.5 + 0.5, 0.2, 0.8), THREE.MathUtils.clamp(_p.y * 0.5 + 0.5, 0.2, 0.8));
    }
  });

  return <primitive object={effect} dispose={null} />;
}
