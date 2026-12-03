import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { progress } from '../game/save';
import { sound } from '../audio/sound';
import { keyName, keyOf } from '../keys';
import { Credits, STEPS } from './menus';

/**
 * The Escape menu (`PauseMenu`) and its pages, and the question panel it shares with the error screen (`ChoicePanel`,
 * `ClearPanel`, `clearAndReload`).
 */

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
export function ChoicePanel({ head, text, choices, focus, onFocus, onChoose, wide = false }: {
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
export function ClearPanel({ focus, onFocus, onChoose }: { focus: number; onFocus: (i: number) => void; onChoose: (i: number) => void }) {
  return <ChoicePanel head="Clear Progress" text="Are you sure? This cannot be undone." choices={CLEAR} focus={focus} onFocus={onFocus} onChoose={onChoose} />;
}

/** Forgets everything kept across visits (`save.ts`) and loads the page afresh. */
export function clearAndReload() {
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
export function PauseMenu({ onClose, onOpen }: { onClose: () => void; onOpen: (to: 'champions' | 'teleport') => void }) {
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
