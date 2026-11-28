import { useEffect, useMemo, useState } from 'react';
import { rng } from './game/noise';

/**
 * The `?fx=title` opening card: the name over the void while the island loads, then any key or click opens an
 * iris onto it. `onOpen` fires as the iris starts, `onDone` once it has opened.
 */
export function TitleCard({ status, onOpen, onDone }: { status: string | null; onOpen: () => void; onDone: () => void }) {
  const [opening, setOpening] = useState(false);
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

  return (
    <div className={`title-card${opening ? ' opening' : ''}`} onAnimationEnd={e => { if (e.animationName === 'fx-iris') onDone(); }}>
      <div className="tc-stars">
        {stars.map((s, i) => <i key={i} style={{ left: s.left, top: s.top, animationDelay: s.delay, animationPlayState: s.twinkle ? 'running' : 'paused' }} />)}
      </div>
      <div className="tc-body">
        <div className="tc-kicker">Cambridge Battlecode · Autumn 2026 · Champions</div>
        <h1 className="tc-name">Pantheon</h1>
        <div className="tc-rule"><i /><b /><i /></div>
        <div className="tc-sub">A postmortem, told on foot</div>
        <div className={`tc-press${ready ? ' ready' : ''}`}>{status ?? 'Press any key'}</div>
      </div>
    </div>
  );
}
