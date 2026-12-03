import { useEffect, useMemo, useRef, useState } from 'react';
import { rng } from '../game/noise';

/** The iris: how long it takes to open, and its pixel as a share of the screen's height (the game's art pixel). */
const IRIS_SECONDS = 0.9, IRIS_PIXEL = 1 / 275;

/** CSS's `ease-out`, cubic-bezier(0, 0, 0.58, 1), at time t: its curve's x solved for t by bisection. */
function easeOut(t: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) {
    const s = (lo + hi) / 2, x = 3 * (1 - s) * s * s * 0.58 + s ** 3;
    if (x < t) lo = s; else hi = s;
  }
  const s = (lo + hi) / 2;
  return 3 * (1 - s) * s * s + s ** 3;
}

/**
 * The card's clip with a pixel-stepped circular hole of `r` CSS pixels centred at (cx, cy): one rect per row of
 * `p`-sized cells, each as wide as the cells whose centres fall inside the circle. Rows share their edges exactly.
 */
function irisPath(w: number, h: number, cx: number, cy: number, r: number, p: number): string {
  let d = `M0 0H${w}V${h}H0Z`;
  const n = r / p;
  for (let j = -Math.ceil(n); j < Math.ceil(n); j++) {
    const half = Math.floor(Math.sqrt(Math.max(0, n * n - (j + 0.5) ** 2)) + 0.5);
    if (half > 0) d += `M${cx - half * p} ${cy + j * p}H${cx + half * p}V${cy + (j + 1) * p}H${cx - half * p}Z`;
  }
  return `path(evenodd, "${d}")`;
}

/** The localStorage key set once the title card has been opened, so it isn't shown again. */
const TITLE_SEEN = 'pantheon-postmortem:title-seen';

/** Whether this browser has opened the title card before (false if storage is blocked, so it shows). */
export function titleSeen(): boolean {
  try { return localStorage.getItem(TITLE_SEEN) === '1'; } catch { return false; }
}

export function markTitleSeen(): void {
  try { localStorage.setItem(TITLE_SEEN, '1'); } catch { /* storage blocked: it shows again next visit */ }
}

/**
 * The opening card: the name over the void while the island loads, then any key or click opens an
 * iris onto it. `onOpen` fires as the iris starts, `onDone` once it has opened.
 */
export function TitleCard({ status, onOpen, onDone }: { status: string | null; onOpen: () => void; onDone: () => void }) {
  const [opening, setOpening] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  // The latest callback, so a re-render while it opens doesn't restart the iris.
  const done = useRef(onDone);
  done.current = onDone;
  const ready = !status;
  // A fixed scatter of stars, a few of them twinkling out of step.
  const stars = useMemo(() => {
    const r = rng(11);
    return Array.from({ length: 70 }, () => ({ left: `${r() * 100}%`, top: `${r() * 100}%`, delay: `${-r() * 3}s`, twinkle: r() < 0.3 }));
  }, []);

  useEffect(() => {
    if (!ready || opening) return;
    const open = (e: Event) => {
      // Every key stops here, so the one that opens the card doesn't also walk or open a menu.
      e.stopPropagation();
      e.preventDefault();
      setOpening(true);
      onOpen();
    };
    window.addEventListener('keydown', open, true);
    window.addEventListener('pointerdown', open, true);
    return () => {
      window.removeEventListener('keydown', open, true);
      window.removeEventListener('pointerdown', open, true);
    };
  }, [ready, opening, onOpen]);

  // The hole's edge steps in whole pixels while its radius grows every frame, so it opens smoothly.
  useEffect(() => {
    if (!opening) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const el = card.current;
      if (!el) return;
      const t = Math.min(1, (now - start) / 1000 / IRIS_SECONDS), w = el.clientWidth, h = el.clientHeight;
      // Centred on a cell's corner, so the hole is symmetric; it ends past the farthest corner of the screen.
      const p = Math.max(1, Math.round(h * IRIS_PIXEL)), cx = Math.round(w / 2 / p) * p, cy = Math.round((h * 0.52) / p) * p;
      const far = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy)) + 2 * p;
      el.style.clipPath = irisPath(w, h, cx, cy, far * easeOut(t), p);
      if (t < 1) frame = requestAnimationFrame(tick);
      else done.current();
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [opening]);

  return (
    <div className="title-card" ref={card}>
      <div className="tc-stars">
        {stars.map((s, i) => <i key={i} style={{ left: s.left, top: s.top, animationDelay: s.delay, animationPlayState: s.twinkle ? 'running' : 'paused' }} />)}
      </div>
      <div className="tc-body">
        <div className="tc-kicker">Cambridge Battlecode · Autumn 2026 · Champions</div>
        <h1 className="tc-name">Pantheon</h1>
        <div className="tc-tag">Postmortem</div>
        <div className="tc-rule"><i /><b /><i /></div>
        <div className="tc-sub">{status ?? 'PRESS ANY KEY'}</div>
      </div>
    </div>
  );
}
