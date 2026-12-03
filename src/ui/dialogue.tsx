import { useEffect, useMemo, useState } from 'react';
import { splashArt } from '../game/champions';
import { succeeded, type Change } from '../game/lab/changes';
import { rng } from '../game/noise';
import type { Entity } from '../game/world';
import { sound } from '../audio/sound';
import { keyOf } from '../keys';
import { UI_SCALE } from './index';

/**
 * What E opens at a speaker, a sign or a plaque: the dialogue box, its lines typed out a page at a time beside the
 * speaker's portrait; and the lab's card for a change its machine tested, closed as a dialogue is.
 */

/** Splash art per speaker: where the face sits in the 1920x1080 image (fractions) and how far to zoom. */
const PORTRAITS: Record<string, { src: string; x: number; y: number; zoom: number }> = {
  Tavi: { src: splashArt('tavi'), x: 0.7, y: 0.3, zoom: 3.4 },
  Altar: { src: splashArt('prism'), x: 0.27, y: 0.2, zoom: 2.4 },
  "Champions' Trophy": { src: splashArt('prism'), x: 0.3, y: 0.24, zoom: 1.9 },
  'Prism Statue': { src: splashArt('prism'), x: 0.3, y: 0.24, zoom: 1.9 },
  'Vesper Vale Statue': { src: splashArt('vesper_vale'), x: 0.41, y: 0.26, zoom: 2.6 },
  Willow: { src: splashArt('willow'), x: 0.52, y: 0.3, zoom: 3 },
  Vendetta: { src: splashArt('vendetta'), x: 0.53, y: 0.26, zoom: 3 },
};
const PORTRAIT_SIZE = 112 * UI_SCALE;
/** The characters who talk (not signs, plaques or statues): their dialogue opens with its own sound. */
const SPEAKERS = new Set(['Tavi', 'Willow', 'Stellar', 'Ryth', 'Vendetta']);

function Portrait({ src, x, y, zoom }: (typeof PORTRAITS)[string]) {
  const h = PORTRAIT_SIZE * zoom, w = (h * 16) / 9;
  return (
    <div className="portrait">
      <img src={src} alt="" style={{ width: w, height: h, left: PORTRAIT_SIZE / 2 - x * w, top: PORTRAIT_SIZE / 2 - y * h }} />
    </div>
  );
}

function useTypewriter(text: string, speed = 28) {
  // Keyed by the text, so a new line starts from nothing on its first render.
  const [state, setState] = useState({ text, count: 0 });
  const count = state.text === text ? state.count : 0;
  const done = count >= text.length;
  useEffect(() => {
    if (done) return;
    const id = setTimeout(() => setState({ text, count: count + 1 }), speed);
    return () => clearTimeout(id);
  }, [text, count, done, speed]);
  return { shown: text.slice(0, count), done, finish: () => setState({ text, count: text.length }) };
}

export function Dialogue({ entity, onClose }: { entity: Entity; onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const lines = entity.lines ?? [];
  const { shown, done, finish } = useTypewriter(lines[index] ?? '');
  const portrait = PORTRAITS[entity.label ?? ''];
  // Each line as it starts: the first page's sound as the dialogue opens (a character's own), another for each page after.
  useEffect(() => { sound.play(index > 0 ? 'talk' : SPEAKERS.has(entity.label ?? '') ? 'talk-open-champ' : 'talk-open'); }, [index, entity]);

  useEffect(() => {
    const advance = () => {
      if (!done) finish();
      else if (index + 1 < lines.length) setIndex(index + 1);
      else onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (!['e', ' ', 'enter', 'tab', 'escape'].includes(keyOf(e))) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.key === 'Escape') onClose();
      else advance();
    };
    // A left click anywhere advances too; no click reaches the game while the dialogue is up.
    const onPointer = (e: PointerEvent) => {
      e.stopPropagation();
      if (e.button !== 0) return;
      e.preventDefault();
      advance();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointer, true);
    };
  }, [done, finish, index, lines.length, onClose]);

  return (
    <div className="dialogue">
      {portrait && <Portrait {...portrait} />}
      <div className="speech">
        <div className="speaker">{entity.label}</div>
        <p>{shown}</p>
        {done && <span className="next">{index + 1 < lines.length ? '▼' : '■'}</span>}
      </div>
    </div>
  );
}

/** The win rates at the ends of the lab card's meter, as at the machine's gauge's stops. */
const METER = [30, 70];

/**
 * A crack across a card's corner as pixels (an SVG path of unit squares in a 160 by 90 grid): a line from the top
 * edge wandering down and west, a pixel a step, with a fork, so it reads as broken pixel art at any size.
 */
function crackPath(seed: number): string {
  const r = rng(seed + 17), cells = new Set<string>();
  const walk = (x: number, y: number, n: number, fork: boolean) => {
    for (let i = 0; i < n && y < 90 && x >= 0; i++) {
      cells.add(`${x},${y}`);
      const k = r();
      if (k < 0.45) x--; else if (k < 0.8) { x--; y++; } else y++;
      if (fork && i === Math.floor(n * 0.45)) walk(x, y, Math.floor(n * 0.4), false);
    }
  };
  walk(148, 0, 70, true);
  walk(5, 89, 12, false);
  return [...cells].map(c => { const [x, y] = c.split(',').map(Number); return `M${x} ${y}h1v1h-1z`; }).join('');
}

/**
 * A change the lab's machine tested, on a card: its name, its win rate on a meter either side of even, and what it
 * was. One that won is clean and gilt-framed; one that lost comes out scorched and cracked. Closed as a dialogue is.
 */
export function LabCard({ change, onClose }: { change: Change; onClose: () => void }) {
  const pass = succeeded(change);
  const crack = useMemo(() => crackPath(change.title.length), [change.title]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!['e', ' ', 'enter', 'tab', 'escape'].includes(keyOf(e))) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) onClose();
    };
    const onPointer = (e: PointerEvent) => {
      e.stopPropagation();
      if (e.button !== 0) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointer, true);
    };
  }, [onClose]);
  // The meter's fill runs from even (its middle) to the rate, clamped at its ends.
  const at = (v: number) => Math.max(0, Math.min(1, (v - METER[0]) / (METER[1] - METER[0]))) * 100;
  const lo = Math.min(at(50), at(change.rate)), hi = Math.max(at(50), at(change.rate));
  return (
    <div className="lab-menu">
      <div className={`lab-card ${pass ? 'pass' : 'fail'}`}>
        {!pass && <svg className="lab-crack" viewBox="0 0 160 90" shapeRendering="crispEdges" aria-hidden><path className="lab-crack-lip" d={crack} transform="translate(1 1)" /><path d={crack} /></svg>}
        <div className="tp-head">{pass ? 'Shipped' : 'Scrapped'}</div>
        <h2 className="lab-title">{change.title}</h2>
        <div className="lab-rate">
          <span className="lab-num">{change.rate.toFixed(1)}%</span>
          <span className="lab-vs">win rate {change.vs}{change.games ? `, ${change.games.toLocaleString('en-GB')} games` : ''}</span>
        </div>
        <div className="lab-meter">
          <span className="lab-fill" style={{ left: `${lo}%`, width: `${hi - lo}%` }} />
          <span className="lab-even" />
        </div>
        <div className="lab-scale"><span>{METER[0]}%</span><span>50%</span><span>{METER[1]}%</span></div>
        <p className="lab-text">{change.text}</p>
        <div className="lab-stamp">{pass ? 'Success' : 'Dud'}</div>
      </div>
    </div>
  );
}
