// Outro.jsx — journey's end, drifting in deep space. First a beat to look:
// the view turns back toward the sun and the worlds you visited, under just
// the "Mission complete" title. Then (after a few seconds, or as soon as you
// scroll) the full recovered dossier comes up over it — every fragment
// (section) laid out at once, each materializing in its planet's accent.
// Contact details live inside the Contact fragment, so there's no separate
// CV/contact block here.
import React, { memo, useEffect, useState } from "react";
import { motion as Motion, useTransform, useMotionValueEvent } from "framer-motion";
import { DWELLS, STOPS } from "../journey/journeyConfig";
import { PLANETS } from "../scene/planets.config";
import { SECTIONS } from "../sections/sections";

// each card materializes in reading order (custom = its index), whichever
// column it sits in
const cardV = {
  hidden: { opacity: 0, y: 26 },
  show: (i) => ({
    opacity: [0, 1, 0.6, 1],
    y: 0,
    transition: { duration: 0.55, times: [0, 0.5, 0.65, 1], delay: 0.15 + i * 0.08 },
  }),
};

const LOOK_BACK_MS = 4200; // the look back gets this long before the dossier comes up on its own

// memo: its props are stable (a MotionValue and a callback), so the page's
// own re-renders — one lands just as the ship arrives at each planet — skip
// this whole tree
export default memo(function Outro({ progress, onReturn }) {
  const { t0 } = DWELLS[STOPS.length - 1];
  const opacity = useTransform(progress, [t0 - 0.01, t0 + 0.015], [0, 1]);
  const pointerEvents = useTransform(progress, (v) => (v > t0 - 0.004 ? "auto" : "none"));

  // arrived: the ship has reached deep space (the title shows). open: the
  // dossier is up. Both reset if you leave, so a second visit plays again.
  const [arrived, setArrived] = useState(false);
  const [open, setOpen] = useState(false);
  useMotionValueEvent(progress, "change", (v) => {
    const here = v > t0 - 0.004;
    if (here !== arrived) setArrived(here);
    if (!here && open) setOpen(false);
  });
  useEffect(() => {
    if (!arrived || open) return;
    const show = () => setOpen(true);
    const id = setTimeout(show, LOOK_BACK_MS);
    // any scroll / swipe / key asks for it sooner
    window.addEventListener("wheel", show, { passive: true });
    window.addEventListener("touchmove", show, { passive: true });
    window.addEventListener("keydown", show);
    return () => {
      clearTimeout(id);
      window.removeEventListener("wheel", show);
      window.removeEventListener("touchmove", show);
      window.removeEventListener("keydown", show);
    };
  }, [arrived, open]);

  return (
    <Motion.div style={{ opacity, pointerEvents }} className="fixed inset-0 z-20">
      {/* darken so the dossier reads cleanly over the starfield — only once
          the dossier is up: the look back needs the sky */}
      <Motion.div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{ background: "linear-gradient(180deg, rgba(2,3,10,0.72), rgba(2,3,10,0.9) 60%, rgba(2,3,10,0.96))" }}
        initial={false}
        animate={{ opacity: open ? 1 : 0 }}
        transition={{ duration: 0.9, ease: "easeOut" }}
      />

      <div
        data-journey-scroll
        className={`relative h-full overscroll-contain custom-scrollbar ${open ? "overflow-y-auto" : "overflow-hidden"}`}
      >
        <div className="mx-auto max-w-5xl px-5 sm:px-10 lg:px-16 py-16 sm:py-20">
          {/* header */}
          <header className="text-center mb-10 sm:mb-14">
            <p className="font-mono text-[10px] sm:text-xs tracking-[0.4em] text-white/45 uppercase">
              ◈ 6 / 6 fragments recovered · records restored
            </p>
            <h2 className="font-display uppercase text-3xl sm:text-5xl tracking-[0.14em] mt-4 text-white [text-shadow:0_0_44px_rgba(125,170,255,0.45)]">
              Mission complete
            </h2>
            <p className="max-w-md mx-auto font-light text-sm text-white/55 mt-4 leading-relaxed">
              {open
                ? "Here's the whole dossier you pieced back together — every fragment, in one place."
                : "That bright star is where you started."}
            </p>
          </header>

          {/* every fragment at once — a masonry of recovered dossiers. Two
              independent columns (even fragments left, odd right) so a tall
              card never pushes its row-mate's successor down: in a plain 2-col
              grid, rows align, and Contact sat far below Skills because
              Projects is so much taller. On narrow screens the column wrappers
              dissolve (display: contents) into one column in reading order. */}
          <Motion.div
            initial="hidden"
            animate={open ? "show" : "hidden"}
            className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5 items-start"
          >
            {[0, 1].map((col) => (
              <div key={col} className="contents lg:flex lg:flex-col lg:gap-5">
                {PLANETS.map((planet, i) => i % 2 === col && (
                  <FragmentCard key={planet.id} planet={planet} index={i} />
                ))}
              </div>
            ))}
          </Motion.div>

          {/* back to the start */}
          <div
            className="text-center mt-10 sm:mt-12 transition-opacity duration-700"
            style={{ opacity: open ? 1 : 0 }}
          >
            <button
              onClick={() => onReturn?.()}
              className="font-mono text-[10px] tracking-[0.3em] uppercase text-white/40 hover:text-white transition-colors duration-200 cursor-pointer"
            >
              ↑ Return to launch
            </button>
            {/* end credits — the planet + Milky Way maps are CC BY 4.0 and need attribution */}
            <p className="font-mono text-[9px] tracking-[0.2em] uppercase text-white/25 mt-6">
              Planet & sky textures:{" "}
              <a
                href="https://www.solarsystemscope.com/textures/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-white/20 hover:text-white/60 transition-colors"
              >
                Solar System Scope
              </a>{" "}
              (based on NASA imagery) ·{" "}
              <a
                href="https://creativecommons.org/licenses/by/4.0/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-white/20 hover:text-white/60 transition-colors"
              >
                CC BY 4.0
              </a>{" "}
              · modified
            </p>
          </div>
        </div>
      </div>
    </Motion.div>
  );
});

// one recovered fragment: a section's content framed in its planet's accent.
// `order` only matters on narrow screens, where the column wrappers dissolve
// and every card is a direct item of the one-column grid.
function FragmentCard({ planet, index }) {
  const { title, Component } = SECTIONS[planet.section];
  const accent = planet.accent;
  return (
    <Motion.div
      custom={index}
      variants={cardV}
      // no backdrop blur: the cards sit on the outro's ~90% black overlay, so it
      // blurred nothing visible — but six of them cost a real hitch to raster
      // as the dossier faded in at the end of the last flight
      className="relative rounded-2xl border bg-[#050810]/85 overflow-hidden"
      style={{ order: index, borderColor: `${accent}55`, boxShadow: `0 0 40px ${accent}1f` }}
    >
      <span aria-hidden="true" className="holo-lines pointer-events-none absolute inset-0 opacity-40" />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-px"
        style={{ background: accent, boxShadow: `0 0 12px ${accent}` }}
      />
      <header className="relative px-5 pt-4 pb-3 border-b" style={{ borderColor: `${accent}26` }}>
        <p
          className="font-mono text-[9px] tracking-[0.3em] uppercase"
          style={{ color: accent, textShadow: `0 0 10px ${accent}` }}
        >
          ◈ Fragment {String(index + 1).padStart(2, "0")} / 06
        </p>
        <h3 className="font-display uppercase text-base sm:text-lg tracking-[0.12em] mt-1.5 text-white">
          {title}
        </h3>
      </header>
      <div className="relative px-5 py-5">
        <Component accent={accent} />
      </div>
    </Motion.div>
  );
}
