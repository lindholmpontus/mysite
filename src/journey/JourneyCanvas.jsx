// JourneyCanvas.jsx — the R3F <Canvas> host for the journey: camera defaults,
// Suspense, and quality-gated post FX (the jump's lens smear, bloom, tone
// mapping). The canvas never takes pointer events — the page scroll IS the
// input.
import React, { Suspense, memo } from "react";
import { Canvas } from "@react-three/fiber";
import { Preload } from "@react-three/drei";
import { EffectComposer, Bloom, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import JourneyWorld from "./JourneyWorld";
import WarpLens from "./WarpLens";
import { CAM_FOV, isSoftwareRenderer } from "./journeyConfig";

function JourneyCanvasInner({ quality = "high", progress, flightMV, speedMV, warpMV, hud }) {
  // 1.75 cap: indistinguishable from 2 on a moving scene, but meaningfully
  // cheaper on 4K displays — smoothness means never dropping below 60
  // software rendering: 0.75x resolution (~half the pixels) — softer, but
  // it keeps the flight moving instead of a slideshow
  const dpr = isSoftwareRenderer() ? 0.75 : quality === "high" ? [1, 1.75] : [1, 1.5];

  return (
    <Canvas
      dpr={dpr}
      // far: the next planet is ~30,000 units off and must still draw (as a
      // point of light); depth precision is set by `near`, not `far`
      camera={{ position: [0, 5, 62], fov: CAM_FOV, near: 0.5, far: 600000 }}
      gl={{ antialias: quality !== "low", powerPreference: "high-performance", stencil: false }}
      style={{ position: "absolute", inset: 0, background: "#000000", pointerEvents: "none" }}
    >
      <Suspense fallback={null}>
        <JourneyWorld
          quality={quality}
          progress={progress}
          flightMV={flightMV}
          speedMV={speedMV}
          warpMV={warpMV}
          hud={hud}
        />
        {/* compile every shader and upload every texture while the boot screen
            still covers the scene — including hidden objects (warp streaks),
            which would otherwise compile mid-flight on the first departure */}
        <Preload all />
      </Suspense>

      {quality === "high" && (
        <EffectComposer multisampling={0}>
          {/* the jump: the frame smears outward from the vanishing point.
              First, so the bloom lands on top of the smeared stars */}
          <WarpLens />
          {/* high threshold: only true emissives (sun, engines, streaks) bloom —
              a lower one lets the star field sum into a hazy veil */}
          <Bloom intensity={0.8} luminanceThreshold={0.95} luminanceSmoothing={0.2} />
          {/* the composer bypasses the renderer's tone mapping; without this
              pass the whole scene renders lifted and washed-out */}
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
    </Canvas>
  );
}

// Memoized so HUD-driven re-renders of the parent never reach the canvas tree
// (its props are all stable: MotionValues and the hud object).
const JourneyCanvas = memo(JourneyCanvasInner);
export default JourneyCanvas;
