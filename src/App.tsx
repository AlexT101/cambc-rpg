import { type CSSProperties, Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArenaPanelView } from './ui/arena-ui';
import { TitleCard, markTitleSeen, titleSeen } from './ui/fx-ui';
import { rng } from './game/noise';
import { ABILITY_ATLAS, COOLDOWN_STEPS, type AbilityState } from './game/abilities';
import { Game, type Death } from './game/Game';
import { CHAMPIONS, splashArt, type Champion } from './game/champions';
import { fxNamed, parseFx } from './game/fx';
import { TELEPORTS } from './game/teleport';
import { succeeded, type Change } from './game/lab/changes';
import type { Entity } from './game/world';
import type { BossBar, Reveal } from './game/combat/boss';
import type { ArenaPanel } from './game/arena/types';
import { ICON_SIZE, TOUCH_ONLY, UI_SCALE } from './ui';
import { keyName, keyOf } from './keys';
import { progress } from './game/save';
import { FATAL_ROOT, fatalKeys } from './fatal';
import { sound } from './audio/sound';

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

const STEPS: Record<string, [number, number]> = {
  arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0], arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
};

function ChampionMenu({ current, onPick, onClose }: { current: string; onPick: (name: string) => void; onClose: () => void }) {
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
function TeleportMenu({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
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

/**
 * One box per ability, styled as the interaction prompt; a grey cover recedes downward in steps over the cooldown.
 * What the champion carries sits over the bar's right end. `arrive` pops it all in as the champion menu's cards
 * pop, once, when it comes back from away or from a cutscene (the ward's flight).
 */
const Abilities = memo(function Abilities({ abilities, gems, gold, arrive, onArrived }: {
  abilities: AbilityState[]; gems: number; gold: number; arrive: boolean; onArrived: () => void;
}) {
  const { src, cell, columns, rows } = ABILITY_ATLAS, k = ICON_SIZE / cell;
  const bar = useRef<HTMLDivElement>(null);
  const names = abilities.map(a => a.name).join();
  // A bar wider than the window (four boxes at a large UI scale) shrinks whole, purse and all, rather than clipping its names.
  useLayoutEffect(() => {
    const el = bar.current!;
    const fit = () => {
      el.style.zoom = '';
      const room = window.innerWidth * 0.96, width = el.getBoundingClientRect().width;
      if (width > room) el.style.zoom = String(room / width);
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [names]);
  return (
    <div className={arrive ? 'hotbar arrive' : 'hotbar'} ref={bar}>
      {(gems > 0 || gold > 0) && <Purse gems={gems} gold={gold} />}
      <div className="abilities" onAnimationEnd={e => { if (e.target === e.currentTarget) onArrived(); }}>
        {abilities.map(a => (
          <div key={a.id} className={a.step ? 'ability cooling' : 'ability'}>
            <kbd>{a.input}</kbd>
            <span className="ability-icon" style={{
              backgroundImage: `url("${src}")`, backgroundSize: `${columns * cell * k}px ${rows * cell * k}px`,
              backgroundPosition: `${-a.icon.column * ICON_SIZE}px ${-a.icon.row * ICON_SIZE}px`,
            }} />
            {a.name}
            {a.step > 0 && <span className="cooldown" style={{ height: `${(a.step / COOLDOWN_STEPS) * 100}%` }} />}
          </div>
        ))}
      </div>
    </div>
  );
});

/** The gem and gold clusters' sprites in the characters atlas (117x1032): 43x42 frames, rows 9 and 10. */
const PURSE_ICONS = { gems: 516, gold: 558 };

/** What the champion carries, boxed as the abilities are: each bumps as it grows, and shows once earned. */
const Purse = memo(function Purse({ gems, gold }: { gems: number; gold: number }) {
  const k = ICON_SIZE / 42;
  const item = (kind: keyof typeof PURSE_ICONS, n: number) => n > 0 && (
    <div key={`${kind}${n}`} className={`purse-item ${kind}`}>
      <span className="purse-icon" style={{
        backgroundSize: `${117 * k}px ${1032 * k}px`, backgroundPosition: `${-0.5 * k}px ${-PURSE_ICONS[kind] * k}px`,
      }} />
      {n}
    </div>
  );
  return <div className="purse">{item('gems', gems)}{item('gold', gold)}</div>;
});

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

function Dialogue({ entity, onClose }: { entity: Entity; onClose: () => void }) {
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
function LabCard({ change, onClose }: { change: Change; onClose: () => void }) {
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
function Credits({ onClose, embedded = false }: { onClose: () => void; embedded?: boolean }) {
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

/** The menu's buttons, in order; Fullscreen only where the page may go full screen, Sound and Music only where there is sound. */
type MenuItem = 'resume' | 'controls' | 'champions' | 'teleport' | 'fullscreen' | 'sound' | 'music' | 'credits' | 'clear';
const MENU: MenuItem[] = [
  'resume', 'controls', 'champions', 'teleport', ...(document.fullscreenEnabled ? ['fullscreen' as const] : []), ...(sound.enabled ? ['sound' as const, 'music' as const] : []), 'credits', 'clear',
];
/** The menu's rows: one button each, but Sound and Music side by side. */
const MENU_ROWS: MenuItem[][] = MENU.reduce<MenuItem[][]>((rows, item) => {
  if (item === 'music' && rows.at(-1)?.[0] === 'sound') rows.at(-1)!.push(item);
  else rows.push([item]);
  return rows;
}, []);
/**
 * The button a step moves the menu's focus to from button `i`: up or down a row (to the column it was in, or the row's
 * last), wrapping; left or right along a row of two, wrapping, and nowhere in a row of one.
 */
function menuStep(i: number, [dx, dy]: [number, number]) {
  const r = MENU_ROWS.findIndex(row => row.includes(MENU[i])), c = MENU_ROWS[r].indexOf(MENU[i]);
  const n = MENU_ROWS.length, row = MENU_ROWS[dy ? (r + dy + n) % n : r];
  return MENU.indexOf(dy ? row[Math.min(c, row.length - 1)] : row[(c + dx + row.length) % row.length]);
}
function menuLabel(item: MenuItem, fullscreen: boolean) {
  switch (item) {
    case 'resume': return 'Resume';
    case 'controls': return 'Controls';
    case 'champions': return 'Champions';
    case 'teleport': return 'Teleport';
    case 'fullscreen': return fullscreen ? 'Exit Fullscreen' : 'Fullscreen';
    case 'sound': return 'Sound';
    case 'music': return 'Music';
    case 'credits': return 'Credits';
    case 'clear': return 'Clear Progress';
  }
}
/** The Clear Progress page's buttons, side by side: Cancel first, and focused, so a stray E or Enter keeps it all. */
const CLEAR = ['Cancel', 'Clear'] as const;

/** Whether the page is full screen, kept up as it goes in or out (by the menu, or the browser's own keys). */
function useFullscreen() {
  const [on, setOn] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    const changed = () => setOn(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  return on;
}

/**
 * Takes the page full screen or back. Full screen, Escape is kept for the menu where the browser allows it (Chromium's
 * keyboard lock: holding Escape leaves full screen instead); elsewhere Escape leaves full screen. A refusal (no user
 * gesture, a frame that may not) changes nothing.
 */
function toggleFullscreen() {
  if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
  const keyboard = (navigator as Navigator & { keyboard?: { lock?: (codes: string[]) => Promise<void> } }).keyboard;
  document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => keyboard?.lock?.(['Escape'])).catch(() => {});
}

/**
 * A question on a panel as the Controls page's, and its buttons side by side, lit as the Back button is: the menu's
 * Clear Progress page, and the error screen. Its owner handles the keys.
 */
function ChoicePanel({ head, text, choices, focus, onFocus, onChoose, wide = false }: {
  head: string; text: string; choices: readonly string[]; focus: number;
  onFocus: (i: number) => void; onChoose: (i: number) => void; wide?: boolean;
}) {
  return (
    <div className={`credits-panel pause-panel pause-confirm${wide ? ' wide' : ''}`} onClick={e => e.stopPropagation()}>
      <div className="tp-head">{head}</div>
      <p className="credits-text">{text}</p>
      <div className="pause-choices">
        {choices.map((label, i) => (
          <button key={label} className={`tp-item${i === focus ? ' focused' : ''}`} onMouseEnter={() => onFocus(i)} onClick={() => onChoose(i)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The Clear Progress page, in the menu and on the error screen. */
function ClearPanel({ focus, onFocus, onChoose }: { focus: number; onFocus: (i: number) => void; onChoose: (i: number) => void }) {
  return <ChoicePanel head="Clear Progress" text="Are you sure? This cannot be undone." choices={CLEAR} focus={focus} onFocus={onFocus} onChoose={onChoose} />;
}

/** Forgets everything kept across visits (`save.ts`) and loads the page afresh. */
function clearAndReload() {
  progress.clear();
  location.reload();
}

/** The menu's Controls page: each row's keys, as this keyboard prints them, and what they do. */
function controls(): [string[], string][] {
  return [
    [['w', 'a', 's', 'd'].map(keyName), 'Move'],
    [['Click'], 'Attack'],
    [['R-Click', keyName('q')], 'Abilities'],
    [[keyName('e')], 'Interact'],
    [[keyName('t')], 'Teleport'],
    [[keyName('c')], 'Champions'],
    [['+', '−'], 'Zoom'],
    [['Esc'], 'Menu'],
  ];
}

/**
 * The menu, opened by Escape: the title card's name over the world, dimmed as the other menus dim it, and a column of
 * buttons boxed as the teleport menu's places. Controls shows the keys on a panel as the credits'; Champions and Teleport
 * close it for the champion and teleport menus, as C and T open them; Fullscreen takes the
 * page full screen or back, the menu staying open; Credits shows the credits as the tome by the spawn does. Clear
 * Progress asks first, on a panel as the Controls page's: Clear forgets everything kept across visits (`save.ts`) and
 * loads the page afresh. Each page goes back to the menu (Escape, a click
 * outside or its button; E too on the Controls page); from the menu, Resume, Escape or a click outside closes it.
 */
function PauseMenu({ onClose, onOpen }: { onClose: () => void; onOpen: (to: 'champions' | 'teleport') => void }) {
  const [view, setView] = useState<'menu' | 'controls' | 'credits' | 'clear'>('menu');
  const [focus, setFocus] = useState(0);
  const [clearFocus, setClearFocus] = useState(0);
  const pressed = useRef(new Set<string>());
  const backdrop = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null);
  // In a window too short for the whole menu, it scrolls to keep the focused button in view; a page opens from its top.
  useLayoutEffect(() => {
    if (view === 'menu') list.current?.querySelector('.tp-item.focused')?.scrollIntoView({ block: 'nearest' });
    else backdrop.current?.scrollTo(0, 0);
  }, [focus, view]);
  const fullscreen = useFullscreen();
  const [muted, setMuted] = useState(sound.muted);
  const [musicMuted, setMusicMuted] = useState(sound.musicMuted);
  const back = useCallback(() => setView('menu'), []);
  // A page opened from the menu (Controls, Credits, Clear Progress) sounds as the menu does, and so does going back.
  const shown = useRef(view);
  useEffect(() => {
    if (view === shown.current) return;
    sound.play(view === 'menu' ? 'menu-close' : 'menu-open');
    shown.current = view;
  }, [view]);
  const choose = useCallback((i: number) => {
    const item = MENU[i];
    if (item === 'resume') onClose();
    else if (item === 'champions' || item === 'teleport') onOpen(item);
    else if (item === 'fullscreen') toggleFullscreen();
    else if (item === 'sound') { sound.setMuted(!sound.muted); setMuted(sound.muted); }
    else if (item === 'music') { sound.setMusicMuted(!sound.musicMuted); setMusicMuted(sound.musicMuted); }
    else if (item === 'clear') { setClearFocus(0); setView('clear'); }
    else setView(item);
  }, [onClose, onOpen]);
  const clear = useCallback((i: number) => {
    if (i === 0) back();
    else clearAndReload();
  }, [back]);

  useEffect(() => {
    if (view === 'credits') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Every key stops here, so none reaches the game while the menu is up; Tab moves no focus behind the menu's own.
      e.stopPropagation();
      const k = keyOf(e);
      if (view === 'controls') {
        if (!['e', ' ', 'enter', 'tab', 'escape'].includes(k)) return;
        e.preventDefault();
        if (!e.repeat) back();
        return;
      }
      if (view === 'clear') {
        const across = STEPS[k]?.[0];
        if (across || k === 'tab') {
          e.preventDefault();
          setClearFocus(i => (i + (across || 1) + CLEAR.length) % CLEAR.length);
          return;
        }
        if (e.repeat) return;
        if (['e', ' ', 'enter'].includes(k)) { e.preventDefault(); clear(clearFocus); }
        else if (k === 'escape') { e.preventDefault(); back(); }
        return;
      }
      const step = STEPS[k];
      if (!e.repeat) pressed.current.add(k);
      if (k === 'tab') e.preventDefault();
      if (step) {
        e.preventDefault();
        // A walk key still held from before the menu opened steps nothing until pressed again.
        if (!pressed.current.has(k)) return;
        setFocus(i => menuStep(i, step));
        return;
      }
      if (e.repeat) return;
      if (['e', ' ', 'enter'].includes(k)) { e.preventDefault(); choose(focus); }
      else if (k === 'escape') { e.preventDefault(); onClose(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [view, focus, clearFocus, back, choose, clear, onClose]);

  return (
    <>
      <div className="pause-menu" ref={backdrop} onClick={view === 'menu' ? onClose : back}>
        {view === 'menu' && (
          <div className="pause-body" onClick={e => e.stopPropagation()}>
            <h1 className="tc-name">Pantheon</h1>
            <div className="tc-tag">Postmortem</div>
            <div className="tc-rule"><i /><b /><i /></div>
            <div className="pause-list" ref={list}>
              {MENU_ROWS.map(row => {
                const buttons = row.map(item => {
                  const i = MENU.indexOf(item);
                  // Sound and Music are toggles: lit when on, faded behind a dashed grey border when off.
                  const on = item === 'sound' ? !muted : item === 'music' ? !musicMuted : undefined;
                  return (
                    <button key={item} className={`tp-item${i === focus ? ' focused' : ''}${on === false ? ' off' : ''}`} aria-pressed={on}
                      onMouseEnter={() => setFocus(i)} onClick={() => choose(i)}>
                      {menuLabel(item, fullscreen)}
                    </button>
                  );
                });
                return (
                  <Fragment key={row[0]}>
                    {row.length > 1 ? <div className="pause-row">{buttons}</div> : buttons}
                    {/* A faint line sets the four ways back into play apart from the settings. */}
                    {row[0] === 'teleport' && <div className="pause-rule" aria-hidden />}
                  </Fragment>
                );
              })}
            </div>
          </div>
        )}
        {view === 'controls' && (
          <div className="credits-panel pause-panel" onClick={e => e.stopPropagation()}>
            <div className="tp-head">Controls</div>
            <div className="pause-keys">
              {controls().map(([keys, does]) => (
                <Fragment key={does}>
                  <span className="pause-key">{keys.map(k => <kbd key={k}>{k}</kbd>)}</span>
                  <span className="pause-does">{does}</span>
                </Fragment>
              ))}
            </div>
            <button className="tp-item focused pause-back" onClick={back}>Back</button>
          </div>
        )}
        {view === 'clear' && <ClearPanel focus={clearFocus} onFocus={setClearFocus} onChoose={clear} />}
      </div>
      {view === 'credits' && <Credits onClose={back} embedded />}
    </>
  );
}

/** The error screen's buttons, side by side: Restart first, and focused. */
const FAILED = ['Restart', 'Clear Progress'] as const;

/**
 * The error screen (`fatal.ts`), over whatever play stopped on, behind the menu's backdrop: a panel as the menu's Clear
 * Progress page, saying something went wrong. Restart loads the page afresh, which carries on from what was kept;
 * Clear Progress asks first, as the menu's does (Cancel comes back here), then empties the save and loads afresh.
 * A/D, the arrows or Tab move between the buttons, E, Space or Enter presses one; on the question, Escape or a click
 * outside comes back. Its keys come through `fatalKeys`, as no other handler sees any once play has failed.
 */
export function ErrorScreen() {
  const [view, setView] = useState<'error' | 'clear'>('error');
  const [focus, setFocus] = useState(0);
  const back = useCallback(() => { setFocus(1); setView('error'); }, []);
  const choose = useCallback((i: number) => {
    if (view === 'clear') { if (i === 0) back(); else clearAndReload(); }
    else if (i === 0) location.reload();
    else { setFocus(0); setView('clear'); }
  }, [view, back]);

  useEffect(() => fatalKeys(e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = keyOf(e), across = STEPS[k]?.[0];
    if (across || k === 'tab') {
      e.preventDefault();
      setFocus(i => (i + (across || 1) + 2) % 2);
      return;
    }
    if (e.repeat) return;
    if (['e', ' ', 'enter'].includes(k)) { e.preventDefault(); choose(focus); }
    else if (k === 'escape' && view === 'clear') { e.preventDefault(); back(); }
  }), [view, focus, choose, back]);

  return (
    <div className={`pause-menu fatal ${FATAL_ROOT}`} onClick={view === 'clear' ? back : undefined}>
      {view === 'error'
        ? <ChoicePanel head="An Error Occurred" text="Something went wrong. Restart to carry on where you left off, or clear your progress if this keeps happening."
            choices={FAILED} focus={focus} onFocus={setFocus} onChoose={choose} wide />
        : <ClearPanel focus={focus} onFocus={setFocus} onChoose={choose} />}
    </div>
  );
}

/** Seconds the reveal holds before the fight, and before a key can skip it. */
const REVEAL_SECONDS = 2.9, REVEAL_SKIP = 0.9;

/** A boss's reveal, draft-style: its picks' splash art, a slanted panel each, sweeping in on a band across the dark, and its name. */
function RevealCard({ reveal, onDone }: { reveal: Reveal; onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const start = performance.now();
    let done = false;
    const finish = () => { if (done) return; done = true; setLeaving(true); setTimeout(onDone, 380); };
    const id = setTimeout(finish, REVEAL_SECONDS * 1000);
    const skip = (e: Event) => {
      e.stopPropagation();
      e.preventDefault();
      // Not a key's auto-repeat: the walking key that brought the player to the boss is usually still held.
      if ((e as KeyboardEvent).repeat) return;
      if (performance.now() - start > REVEAL_SKIP * 1000) finish();
    };
    window.addEventListener('keydown', skip, true);
    window.addEventListener('pointerdown', skip, true);
    return () => { clearTimeout(id); window.removeEventListener('keydown', skip, true); window.removeEventListener('pointerdown', skip, true); };
  }, [onDone]);
  const n = reveal.art.length;
  return (
    <div className={`reveal${leaving ? ' leaving' : ''}`}>
      <div className="reveal-band">
        {reveal.art.map(({ splash, crop: { x, y, zoom } }, i) => {
          // Neighbouring panels share a slanted edge, a gap apart; the outer edges stay square.
          const edge = (at: number) => `calc(${at * 100}% - var(--slant) / 2 + var(--gap) / 2)`;
          const panel = {
            left: i ? edge(i / n) : 0, right: i < n - 1 ? edge(1 - (i + 1) / n) : 0, '--i': i,
            clipPath: `polygon(${i ? 'var(--slant)' : '0'} 0, 100% 0, ${i < n - 1 ? 'calc(100% - var(--slant))' : '100%'} 100%, 0 100%)`,
          } as CSSProperties;
          // In the panel's own units, clamped so the art always covers it, with room for its drift.
          const art = {
            '--w': `max(${zoom} * 100cqw, 104cqw, 100cqh * 16 / 9)`,
            left: `clamp(100cqw - var(--w) * 0.99, 50cqw - ${x} * var(--w), var(--w) * -0.025)`,
            top: `clamp(100cqh - var(--w) * 9 / 16, 50cqh - ${y} * var(--w) * 9 / 16, 0px)`,
          } as CSSProperties;
          return <div key={splash} className="reveal-panel" style={panel}><img src={splash} alt="" style={art} /></div>;
        })}
      </div>
      <div className="reveal-name">
        <span className="reveal-sub">{reveal.subtitle}</span>
        <span className="reveal-title">{reveal.name}</span>
      </div>
    </div>
  );
}

/** The boss's bar across the top: its name, the lives it has left as diamonds, any Greed stacks as gold ones, a bag under it. */
const BossBarView = memo(function BossBarView({ bar }: { bar: BossBar }) {
  const [trail, setTrail] = useState(bar.hp);
  useEffect(() => {
    // The damage trail drains after the health, as the visualiser's bars do.
    if (trail <= bar.hp) { setTrail(bar.hp); return; }
    const id = setTimeout(() => setTrail(t => Math.max(bar.hp, t - 0.02)), 30);
    return () => clearTimeout(id);
  }, [bar.hp, trail]);
  return (
    <div className="boss">
      <div className="boss-head">
        <span className="boss-lives">{Array.from({ length: bar.livesMax }, (_, i) => <i key={i} className={i < bar.lives ? 'on' : ''} />)}</span>
        <span className="boss-name">{bar.name}</span>
        <span className="boss-stacks">{Array.from({ length: bar.stacks }, (_, i) => <i key={i} />)}</span>
      </div>
      <div className="boss-bar">
        <span className="boss-trail" style={{ width: `${trail * 100}%` }} />
        <span className="boss-fill" style={{ width: `${bar.hp * 100}%` }} />
        {bar.shield > 0 && <span className="boss-shield" style={{ left: `${bar.hp * 100}%`, width: `${Math.min(1 - bar.hp, bar.shield) * 100}%` }} />}
      </div>
      {!!bar.bag && (
        <div className="boss-bag">
          {Array.from({ length: bar.bag }, (_, i) => <i key={i} />)}
        </div>
      )}
    </div>
  );
});

/** A moment in a fight, written large for a few seconds: a scoreline and what it meant. */
function Banner({ title, subtitle, victory }: { title: string; subtitle?: string; victory?: boolean }) {
  return (
    <div className={victory ? 'banner victory' : 'banner'}>
      {victory && <div className="banner-rule" />}
      <div className="banner-title">{title}</div>
      {subtitle && <div className="banner-sub">{subtitle}</div>}
      {victory && <div className="banner-rule" />}
    </div>
  );
}

/** Seconds a banner stays up: a victory holds longer. */
const BANNER_SECONDS = 3, VICTORY_SECONDS = 6;

/** Seconds before the death screen's words appear and it takes a key: after both spotlights are on (death.ts). */
const DEATH_READY = 1.3;

/** The words under the death screen's spotlights; any key or click after they appear tries again. */
function DeathScreen({ death, onRetry }: { death: Death; onRetry: () => void }) {
  useEffect(() => {
    const start = performance.now();
    const retry = (e: Event) => {
      // Every key stops here, so the one that retries doesn't also walk or cast.
      e.stopPropagation();
      e.preventDefault();
      if ((e as KeyboardEvent).repeat || performance.now() - start < DEATH_READY * 1000) return;
      onRetry();
    };
    window.addEventListener('keydown', retry, true);
    window.addEventListener('pointerdown', retry, true);
    return () => {
      window.removeEventListener('keydown', retry, true);
      window.removeEventListener('pointerdown', retry, true);
    };
  }, [onRetry]);

  const article = death.proper ? '' : /^[aeiou]/.test(death.monster) ? 'an ' : 'a ';
  return (
    <div className="death" style={{ ['--delay' as string]: `${DEATH_READY}s` }}>
      <p className="death-line">
        <b>{death.champion}</b> {death.plural ? 'were' : 'was'} <em>{death.verb}</em> by {article}<b>{death.monster}</b>.
      </p>
      <div className="death-retry">Try Again</div>
    </div>
  );
}

/** On a touch-only device, over the panning backdrop: the game is for a computer. */
function AwayScreen() {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const url = location.origin + location.pathname;
    try {
      if (navigator.share) await navigator.share({ title: document.title, url });
      else { await navigator.clipboard.writeText(url); setCopied(true); }
    } catch { /* dismissed */ }
  };
  return (
    <div className="away">
      <div className="away-panel">
        <div className="tp-head">Pantheon</div>
        <h1 className="away-title">Play on a Computer</h1>
        <p className="away-text">Our postmortem is an RPG built for keyboard and mouse. Visit on a computer to play our game.</p>
        <button className="tp-item away-share" onClick={share}>{copied ? 'Link Copied' : 'Share Link'}</button>
      </div>
    </div>
  );
}

/** Without WebGL, in place of the game (`NO_WEBGL`): the touch screen's panel over the void. */
export function NoWebGL() {
  return (
    <div className="away">
      <div className="away-panel">
        <div className="tp-head">Pantheon</div>
        <h1 className="away-title">WebGL Is Off</h1>
        <p className="away-text">Our postmortem is an RPG drawn with WebGL, which this browser has turned off or can't run. Turn on hardware acceleration in the browser's settings, or visit in another browser.</p>
      </div>
    </div>
  );
}

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const game = useRef<Game | null>(null);
  const [status, setStatus] = useState<string | null>('Starting…');
  const [prompt, setPrompt] = useState<Entity | null>(null);
  const [talking, setTalking] = useState<Entity | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [abilities, setAbilities] = useState<AbilityState[]>([]);
  const [abilityBar, setAbilityBar] = useState(false);
  /** The ability bar has just come back (from away, or after a cutscene) and pops in: kept until its animation has played, even across the HUD stepping aside. */
  const [arrive, setArrive] = useState(false);
  const [death, setDeath] = useState<Death | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [gems, setGems] = useState(0);
  const [gold, setGold] = useState(0);
  const [bossBar, setBossBar] = useState<BossBar | null>(null);
  const [engaged, setEngaged] = useState(false);
  const [minigame, setMinigame] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [tested, setTested] = useState<Change | null>(null);
  const [credits, setCredits] = useState(false);
  const [menu, setMenu] = useState(false);
  const [cutscene, setCutscene] = useState(false);
  const [panel, setPanel] = useState<ArenaPanel | null>(null);
  const [banner, setBanner] = useState<{ title: string; subtitle?: string; victory?: boolean; n: number } | null>(null);
  useEffect(() => {
    if (!banner) return;
    const id = setTimeout(() => setBanner(b => (b?.n === banner.n ? null : b)), (banner.victory ? VICTORY_SECONDS : BANNER_SECONDS) * 1000);
    return () => clearTimeout(id);
  }, [banner]);
  const fx = useMemo(() => parseFx(), []);
  /**
   * The title card, up until its iris has opened: once per browser, and not under automation (the scripts' fresh
   * profiles would all stop at it), unless `?fx=` names it.
   */
  const [title, setTitle] = useState(() => fx.has('title') && !TOUCH_ONLY && (fxNamed('title') || (!navigator.webdriver && !titleSeen())));

  useEffect(() => {
    if (fx.has('frames')) document.body.classList.add('fx-frames');
  }, [fx]);
  /** The card opened: play goes on behind it from then, as its iris opens, whatever the status does meanwhile. */
  const titleOpened = useRef(false);
  // The world waits behind the card, until it opens. Not again as a status clears while it opens (a lost WebGL
  // context given back): nothing would lift that pause.
  useEffect(() => { if (title && !status && !titleOpened.current) game.current?.setPaused(true, 'title'); }, [title, status]);

  useEffect(() => {
    const g = new Game(host.current!, {
      onStatus: setStatus,
      onPrompt: setPrompt,
      onInteract: e => {
        if (e.credits) { g.setPaused(true, 'credits'); setCredits(true); sound.play('menu-open'); }
        else { g.setPaused(true, 'dialogue'); setTalking(e); }
      },
      onAbilities: setAbilities,
      onAbilityBar: on => { setAbilityBar(on); setArrive(on); },
      onDeath: setDeath,
      onReveal: setReveal,
      onBoss: setBossBar,
      onGems: setGems,
      onGold: setGold,
      onEngaged: setEngaged,
      onHint: setHint,
      onMinigame: setMinigame,
      onPresent: c => { g.setPaused(true, 'lab'); setTested(c); },
      onPanel: setPanel,
      onCutscene: on => { setCutscene(on); if (!on) setArrive(true); },
      onBanner: (title, subtitle, victory) => setBanner(b => ({ title, subtitle, victory, n: (b?.n ?? 0) + 1 })),
    }, { showcase: TOUCH_ONLY });
    game.current = g;
    return () => g.destroy();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (TOUCH_ONLY || keyOf(e) !== 'c' || e.ctrlKey || e.metaKey || e.altKey) return;
      // Kept from the game's own key handler even when it can't open the menu.
      e.stopPropagation();
      // Nor during the ward's cutscene or a change of level, as the teleport menu waits.
      if (e.repeat || menu || talking || tested || credits || choosing || placing || reveal || status || title || death || cutscene || game.current?.changingLevel || game.current?.canChooseChampion === false) return;
      game.current?.setPaused(true, 'champions');
      setChoosing(true);
      sound.play('menu-open');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [menu, talking, tested, credits, choosing, placing, reveal, status, title, death, cutscene]);

  // T opens the teleport menu, wherever the player is, unless something else holds the screen or it is mid-change.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (TOUCH_ONLY || keyOf(e) !== 't' || e.ctrlKey || e.metaKey || e.altKey) return;
      e.stopPropagation();
      const g = game.current;
      if (e.repeat || !g || menu || talking || tested || credits || choosing || placing || reveal || status || title || death || !g.canTeleport) return;
      // In a minigame, T asks to leave it, back to the arcade.
      if (g.inMinigame) { g.leaveMinigame(); return; }
      g.setPaused(true, 'teleport');
      setPlacing(true);
      sound.play('menu-open');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [menu, talking, tested, credits, choosing, placing, reveal, status, title, death]);

  // Escape opens the menu where nothing else takes it: not over another panel or mid-change, and not at a room's
  // table or in a minigame, where it steps back or asks to leave. Otherwise it goes on to the game untouched.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (TOUCH_ONLY || keyOf(e) !== 'escape' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const g = game.current;
      if (!g || menu || talking || tested || credits || choosing || placing || reveal || status || title || death || cutscene || engaged || g.inMinigame || !g.canTeleport) return;
      e.stopPropagation();
      g.setPaused(true, 'menu');
      setMenu(true);
      sound.play('menu-open');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [menu, talking, tested, credits, choosing, placing, reveal, status, title, death, cutscene, engaged]);

  const close = () => {
    setTalking(null);
    game.current?.setPaused(false, 'dialogue');
    if (talking) game.current?.talked(talking);
  };
  const closeCredits = useCallback(() => { setCredits(false); game.current?.setPaused(false, 'credits'); sound.play('menu-close'); }, []);
  const closeTested = useCallback(() => { setTested(null); game.current?.setPaused(false, 'lab'); game.current?.dismissed(); }, []);
  const closePause = useCallback(() => { setMenu(false); game.current?.setPaused(false, 'menu'); sound.play('menu-close'); }, []);
  // The menu's Champions and Teleport buttons: the menu gives way to C's or T's menu, the world paused throughout.
  // Champions does nothing where C couldn't open its menu.
  const openFromPause = useCallback((to: 'champions' | 'teleport') => {
    const g = game.current;
    if (!g || (to === 'champions' && !g.canChooseChampion)) return;
    g.setPaused(true, to);
    setMenu(false);
    g.setPaused(false, 'menu');
    if (to === 'champions') setChoosing(true);
    else setPlacing(true);
    sound.play('menu-open');
  }, []);
  const closeMenu = () => { setChoosing(false); game.current?.setPaused(false, 'champions'); sound.play('menu-close'); };
  const pick = (name: string) => { game.current?.setCharacter(name); closeMenu(); };
  const closePlaces = useCallback(() => { setPlacing(false); game.current?.setPaused(false, 'teleport'); sound.play('menu-close'); }, []);
  // The menu goes at once and the beam starts that frame.
  const place = useCallback((id: string) => { closePlaces(); game.current?.teleport(id); }, [closePlaces]);
  const retry = useCallback(() => { setDeath(null); game.current?.respawn(); }, []);
  const revealed = useCallback(() => { setReveal(null); game.current?.endReveal(); }, []);
  const act = useCallback((a: string) => game.current?.roomAct(a), []);
  const arrived = useCallback(() => setArrive(false), []);
  const hud = !TOUCH_ONLY && !status && !menu && !talking && !tested && !credits && !choosing && !placing && !title && !death && !reveal && !cutscene;

  return (
    <>
      <div ref={host} className="stage" />
      <div className="vignette" />
      {TOUCH_ONLY && <AwayScreen />}
      {status && !title && !TOUCH_ONLY && <div className="loading"><span>{status}</span></div>}
      {prompt && hud && !engaged && <div className="prompt"><kbd>{keyName('e')}</kbd> {prompt.label}</div>}
      {hint && hud && engaged && <div className="prompt low">{hint}</div>}
      {hud && !engaged && abilityBar && (
        // The purse is the islands' gems and gold; an arcade game has its own count (the Deep Mine's) or none, so it hides.
        <Abilities abilities={abilities} gems={minigame ? 0 : gems} gold={minigame ? 0 : gold} arrive={arrive} onArrived={arrived} />
      )}
      {hud && bossBar && <BossBarView bar={bossBar} />}
      {hud && engaged && panel && <ArenaPanelView panel={panel} act={act} />}
      {hud && engaged && game.current?.leaveLabel && (
        <button className="room-leave" onClick={() => game.current?.leaveRoom()}>{game.current.leaveLabel}</button>
      )}
      {hud && engaged && game.current?.againLabel && (
        <button className="room-leave left" onClick={() => game.current?.roomAgain()}>{game.current.againLabel}</button>
      )}
      {/* An arcade minigame's ways out and back to its start, where the map table's are. A click doesn't focus them,
          so Space (the Tactics Table's End Turn) can't press one again. */}
      {hud && minigame && <button className="room-leave" onMouseDown={e => e.preventDefault()} onClick={() => game.current?.leaveMinigame()}>Exit Minigame</button>}
      {hud && minigame && (
        <div className="room-corner">
          <button className="room-leave" onMouseDown={e => e.preventDefault()} onClick={() => game.current?.showMinigameRules()}>Rules</button>
          <button className="room-leave" onMouseDown={e => e.preventDefault()} onClick={() => game.current?.restartMinigameNow()}>Restart</button>
        </div>
      )}
      {hud && banner && <Banner key={banner.n} title={banner.title} subtitle={banner.subtitle} victory={banner.victory} />}
      {reveal && <RevealCard reveal={reveal} onDone={revealed} />}
      {talking && <Dialogue entity={talking} onClose={close} />}
      {credits && <Credits onClose={closeCredits} />}
      {tested && <LabCard key={tested.title} change={tested} onClose={closeTested} />}
      {choosing && <ChampionMenu current={game.current?.character ?? 'Prism'} onPick={pick} onClose={closeMenu} />}
      {placing && <TeleportMenu onPick={place} onClose={closePlaces} />}
      {menu && <PauseMenu onClose={closePause} onOpen={openFromPause} />}
      {death && <DeathScreen death={death} onRetry={retry} />}
      {title && <TitleCard status={status} onOpen={() => { titleOpened.current = true; markTitleSeen(); game.current?.setPaused(false, 'title'); }} onDone={() => setTitle(false)} />}
    </>
  );
}
