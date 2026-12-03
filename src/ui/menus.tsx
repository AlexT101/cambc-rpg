import { useEffect, useRef, useState } from 'react';
import { CHAMPIONS, splashArt, type Champion } from '../game/champions';
import { TELEPORTS } from '../game/teleport';
import { keyOf } from '../keys';

/**
 * The menus that pause the world: the champion menu (C), the teleport menu (T) and the credits (the tome by the spawn,
 * or the Escape menu's Credits). `STEPS` is every menu's walk keys and arrows.
 */

/** Champion cards: the splash point (fractions of the 1920x1080 art) put at the card's centre, and the art's height in card heights. */
const CROPS: Record<string, { x: number; y: number; zoom: number }> = {
  'Cassi & Issac': { x: 0.56, y: 0.5, zoom: 1.45 },
  Ryth: { x: 0.52, y: 0.33, zoom: 1.7 },
  'Vesper Vale': { x: 0.42, y: 0.33, zoom: 1.7 },
  Prism: { x: 0.27, y: 0.27, zoom: 2 },
  Stellar: { x: 0.6, y: 0.32, zoom: 1.7 },
  Vendetta: { x: 0.53, y: 0.3, zoom: 1.7 },
  Marcella: { x: 0.5, y: 0.37, zoom: 1.8 },
  Tavi: { x: 0.7, y: 0.45, zoom: 1.7 },
  Willow: { x: 0.52, y: 0.42, zoom: 1.6 },
  Ren: { x: 0.56, y: 0.33, zoom: 1.6 },
  Varg: { x: 0.66, y: 0.35, zoom: 1.6 },
  'Heart of Ruin': { x: 0.5, y: 0.47, zoom: 2.3 },
};
/** Card art width over height, as in `.champ-art`. */
const CARD_ASPECT = 4 / 5;

function ChampionArt({ champ }: { champ: Champion }) {
  const { x, y, zoom } = CROPS[champ.name] ?? { x: 0.5, y: 0.4, zoom: 1.5 };
  // In card widths and heights; clamped so the art always covers the card.
  const w = (zoom * 16) / 9 / CARD_ASPECT;
  const left = Math.min(0, Math.max(1 - w, 0.5 - x * w)), top = Math.min(0, Math.max(1 - zoom, 0.5 - y * zoom));
  const pct = (v: number) => `${v * 100}%`;
  return (
    <div className="champ-art">
      <img src={splashArt(champ.splash)} alt="" draggable={false}
        style={{ width: pct(w), height: pct(zoom), left: pct(left), top: pct(top), transformOrigin: `${pct(x)} ${pct(y)}` }} />
    </div>
  );
}

/** The walk keys and the arrows as steps across a menu: [across, down]. */
export const STEPS: Record<string, [number, number]> = {
  arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0], arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
};

export function ChampionMenu({ current, onPick, onClose }: { current: string; onPick: (name: string) => void; onClose: () => void }) {
  const [focus, setFocus] = useState(() => Math.max(0, CHAMPIONS.findIndex(c => c.name === current)));
  const grid = useRef<HTMLDivElement>(null);
  const pressed = useRef(new Set<string>());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Every key stops here, so none reaches the game while the menu is up; Tab moves no focus behind the menu's own.
      e.stopPropagation();
      const k = keyOf(e), step = STEPS[k];
      if (!e.repeat) pressed.current.add(k);
      if (k === 'tab') e.preventDefault();
      if (step) {
        e.preventDefault();
        // A walk key still held from before the menu opened steps nothing until pressed again.
        if (!pressed.current.has(k)) return;
        // The grid's columns follow the window's width (styles.css), so the arrows read them off it.
        const n = CHAMPIONS.length, cols = grid.current ? getComputedStyle(grid.current).gridTemplateColumns.split(' ').length : 6;
        const rows = Math.ceil(n / cols);
        setFocus(i => Math.min(n - 1, ((Math.floor(i / cols) + step[1] + rows) % rows) * cols + ((i % cols) + step[0] + cols) % cols));
        return;
      }
      if (e.repeat) return;
      if (['e', ' ', 'enter'].includes(k)) { e.preventDefault(); onPick(CHAMPIONS[focus].name); }
      else if (k === 'c' || k === 'escape') { e.preventDefault(); onClose(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [focus, onPick, onClose]);

  return (
    <div className="champ-menu" onClick={onClose}>
      <div className="champ-title">Choose Your Champion</div>
      <div className="champ-grid" ref={grid} onClick={e => e.stopPropagation()}>
        {CHAMPIONS.map((c, i) => (
          <button key={c.name} className={`champ${i === focus ? ' focused' : ''}${c.name === current ? ' current' : ''}`}
            onMouseEnter={() => setFocus(i)} onClick={() => onPick(c.name)}>
            <ChampionArt champ={c} />
            <div className="champ-name">{c.name}</div>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The teleport menu's places in order, as the list shows them. */
const PLACES = TELEPORTS.flatMap(s => s.places);

/** A column of places to teleport to under their sections' headings, each boxed as a champion card's name. */
export function TeleportMenu({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
  const [focus, setFocus] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  // In a window too short for the whole column, it scrolls to keep the focused place in view.
  useEffect(() => { list.current?.querySelector('.tp-item.focused')?.scrollIntoView({ block: 'nearest' }); }, [focus]);
  const pressed = useRef(new Set<string>());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Every key stops here, so none reaches the game while the menu is up; Tab moves no focus behind the menu's own.
      e.stopPropagation();
      const k = keyOf(e), step = STEPS[k]?.[1];
      if (!e.repeat) pressed.current.add(k);
      if (k === 'tab') e.preventDefault();
      if (step) {
        e.preventDefault();
        // A walk key still held from before the menu opened steps nothing until pressed again.
        if (!pressed.current.has(k)) return;
        setFocus(i => (i + step + PLACES.length) % PLACES.length);
        return;
      }
      if (e.repeat) return;
      if (['e', ' ', 'enter'].includes(k)) { e.preventDefault(); onPick(PLACES[focus].id); }
      else if (k === 't' || k === 'escape') { e.preventDefault(); onClose(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [focus, onPick, onClose]);

  return (
    <div className="tp-menu" onClick={onClose}>
      <div className="tp-list" ref={list} onClick={e => e.stopPropagation()}>
        {TELEPORTS.map(({ section, places }) => (
          <div key={section} className="tp-section">
            <div className="tp-head">{section}</div>
            {places.map(p => {
              const i = PLACES.indexOf(p);
              return (
                <button key={p.id} className={`tp-item${i === focus ? ' focused' : ''}`} onMouseEnter={() => setFocus(i)} onClick={() => onPick(p.id)}>
                  {p.name}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The credits' buttons, in order: each its words and the page it opens in a new tab. */
const CREDIT_LINKS = [
  ['Cambridge Battlecode', 'https://2026a.battlecode.co.uk/'],
  ['Pantheon Repo', 'https://github.com/AlexT101/cambc-autumn'],
] as const;

/**
 * The credits, read at the tome by the spawn: who made this and whom we thank, and the ways to the competition's site
 * and our repo, one button lit. A walk key, an arrow or Tab moves the light; Enter or a click on a button opens its
 * page in a new tab. E, Space, Escape or a click outside closes it.
 */
export function Credits({ onClose, embedded = false }: { onClose: () => void; embedded?: boolean }) {
  const [focus, setFocus] = useState(0);
  const links = useRef<(HTMLAnchorElement | null)[]>([]);
  const pressed = useRef(new Set<string>());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keyOf(e);
      // Every key stops here, so none reaches the game while the credits are up.
      e.stopPropagation();
      if (!e.repeat) pressed.current.add(k);
      const step = STEPS[k] ? STEPS[k][0] || STEPS[k][1] : k === 'tab' ? (e.shiftKey ? -1 : 1) : 0;
      if (step) {
        e.preventDefault();
        // A walk key still held from before the credits opened steps nothing until pressed again.
        if (!pressed.current.has(k)) return;
        setFocus(i => (i + step + CREDIT_LINKS.length) % CREDIT_LINKS.length);
        return;
      }
      if (!['e', ' ', 'enter', 'escape'].includes(k)) return;
      e.preventDefault();
      if (e.repeat) return;
      if (k === 'enter') links.current[focus]?.click();
      else onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [focus, onClose]);
  return (
    <div className={embedded ? 'credits embedded' : 'credits'} onPointerDown={e => { if (e.target === e.currentTarget && e.button === 0) onClose(); }}>
      <div className="credits-panel">
        <div className="tp-head">Credits</div>
        <p className="credits-text">This postmortem was built by <b>AlexT</b> on behalf of team <b>Pantheon</b>.</p>
        <p className="credits-text">Thank you to the <b>Cambridge Battlecode</b> organizers and <b>Kirby</b> for the game assets and inspiration.</p>
        <div className="credits-links">
          {CREDIT_LINKS.map(([label, href], i) => (
            <a key={href} ref={el => { links.current[i] = el; }} className={`tp-item credits-link${i === focus ? ' focused' : ''}`}
              href={href} target="_blank" rel="noopener noreferrer" onMouseEnter={() => setFocus(i)}>
              {label}
              {/* An arrow on Silkscreen's own grid, as tall as its capitals (5 of its 8 pixels to the em), its strokes a pixel. */}
              <svg className="credits-arrow" viewBox="0 0 7 5" shapeRendering="crispEdges" aria-hidden>
                <path d="M4 0h1v1h-1zM5 1h1v1h-1zM0 2h7v1h-7zM5 3h1v1h-1zM4 4h1v1h-1z" />
              </svg>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
