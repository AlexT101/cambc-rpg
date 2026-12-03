import './minigame-hud.css';
import { keyOf } from '../keys';

/**
 * The minigames' HUD kit, in the islands' own HUD style (`minigame-hud.css`): the status strip, the result banner, and the
 * overlays that hold the game (a cabinet's card, a game's rules, game over, a win, "Exit Minigame?", the scoreboard).
 * Plain DOM over the canvas, so a game needs nothing from React. Text is HTML: colour a part with `ink`.
 */

/**
 * The kit's palette, for `ink`, from the islands' HUD (styles.css): its ink and gold, the Combat Arena's blue and red
 * team colours, the lab's green, the gems' pink. The medals' gold is the lab's bright number gold, so it reads apart
 * from the accent.
 */
export const INK = {
  text: '#ece6d6', dim: '#7d6741', gold: '#c9a86a', red: '#ff8f8a', green: '#a9c98f', cyan: '#7fb2ff', pink: '#ff9df2',
  orange: '#e0a060', medal: '#f3d272', silver: '#cfd6de', bronze: '#c0804e',
} as const;

/** `text` in a colour of the palette (or any CSS colour). */
export const ink = (text: string | number, color: string) => `<span style="color:${color}">${text}</span>`;

function element(cls: string): HTMLDivElement {
  const el = document.createElement('div');
  el.className = cls;
  el.style.display = 'none';
  document.body.appendChild(el);
  return el;
}

/** The status strip, top middle: a few short lines, redrawn only when they change. */
export class Strip {
  private el = element('mg-panel mg-strip');
  private shown = '';
  set(lines: string[]) {
    const html = lines.join('\n');
    if (html !== this.shown) { this.el.innerHTML = html; this.shown = html; }
  }
  show(on: boolean) { this.el.style.display = on ? 'block' : 'none'; }
}

/** The result banner over the middle (a win, a moment): the game goes on under it. `null` hides it. */
export class Banner {
  private el = element('mg-banner');
  private shown = '';
  set(title: string | null, lines: string[] = [], color: string = INK.text) {
    const html = title === null ? '' : `${ink(title, color)}${lines.length ? `<span class="mg-sub">${lines.join('\n')}</span>` : ''}`;
    if (html === this.shown) return;
    this.shown = html;
    this.el.innerHTML = html;
    this.el.style.display = html ? 'flex' : 'none';
  }
}

/** A padlock on a 7 by 8 pixel grid, in the text's colour: a locked level in the card's dropdown. */
const LOCK = '<svg class="mg-lock" viewBox="0 0 7 8" shape-rendering="crispEdges" aria-label="Locked"><path fill="currentColor" ' +
  'd="M2 0h3v1h1v3h1v4h-7v-4h1v-3h1zM2 1v3h3v-3zM3 5v2h1v-2z"/></svg>';

/** An X on a 7 by 7 pixel grid, in the text's colour: the card's close button. */
const CROSS = '<svg viewBox="0 0 7 7" shape-rendering="crispEdges"><path fill="currentColor" ' +
  'd="M0 0h2v1h1v1h1v-1h1v-1h2v2h-1v1h-1v1h1v1h1v2h-2v-1h-1v-1h-1v1h-1v1h-2v-2h1v-1h1v-1h-1v-1h-1z"/></svg>';

/** A `disabled` button shows dimmed and can't be focused or pressed. */
export interface OverlayButton { label: string; run(): void; disabled?: boolean }
/**
 * A dropdown before the buttons (a cabinet's level): `value` is the option chosen, kept up to date as the player
 * changes it, for a button to read. A `disabled` option shows dimmed with a padlock and can't be chosen (a locked
 * level); a `done` one carries a gold diamond (a level won).
 */
export interface OverlayChoice { options: { label: string; disabled?: boolean; done?: boolean }[]; value: number }
export interface OverlaySpec {
  title: string;
  /** Small, in gold, over the title: the level, or what kind of screen it is. */
  kicker?: string;
  /** The title in red: a failure. */
  fail?: boolean;
  /** Lines under the title (HTML), in the serif. */
  lines?: string[];
  /** The lines are a game's rules: one to a row, each under a diamond, and the shade lighter so the map shows. */
  rules?: boolean;
  /** A two-column table under them: a name and its number (the scoreboard). */
  rows?: [string, string][];
  choice?: OverlayChoice;
  /** The first enabled one (or `focus`) is focused, and taken by E, Enter or Space. */
  buttons: OverlayButton[];
  focus?: number;
  /** Escape (and a click outside the panel). */
  cancel?(): void;
  /** A close button in the panel's top right corner, which cancels (a cabinet's card). */
  closeable?: boolean;
}

/**
 * An overlay that holds the screen: a panel with a title, lines, a dropdown and buttons. Every key stops at it while
 * it is up. Left and right (A, D, Tab) move between the dropdown and the buttons, and up and down (W, S) do too, except
 * on the dropdown, where they step through its options. E, Enter or Space presses the focused button, or opens the
 * dropdown, whose list then takes up, down and E, and Escape closes it. Escape otherwise cancels. The caller pauses
 * the game under it.
 */
export function overlay(spec: OverlaySpec): { close(): void } {
  const back = document.createElement('div');
  back.className = spec.rules ? 'mg-overlay clear' : 'mg-overlay';
  const box = document.createElement('div');
  box.className = 'mg-panel';
  const add = (cls: string, html?: string, tag = 'div') => {
    const el = document.createElement(tag);
    el.className = cls;
    if (html !== undefined) el.innerHTML = html;
    box.appendChild(el);
    return el;
  };
  if (spec.closeable) {
    const x = add('mg-close', CROSS, 'button');
    x.setAttribute('aria-label', 'Close');
    x.onclick = e => { e.stopPropagation(); cancel(); };
  }
  if (spec.kicker) add('mg-kicker').textContent = spec.kicker;
  add(spec.fail ? 'mg-title fail' : 'mg-title').textContent = spec.title;
  if (spec.lines?.length) add(spec.rules ? 'mg-lines rules' : 'mg-lines', spec.lines.map(l => `<p>${l}</p>`).join(''));
  if (spec.rows?.length) {
    const table = add('mg-table', undefined, 'table') as HTMLTableElement;
    for (const [a, b] of spec.rows) {
      const tr = table.insertRow();
      tr.insertCell().textContent = a;
      tr.insertCell().textContent = b;
    }
  }
  const row = add('mg-buttons');
  back.appendChild(box);

  // The focusable controls, in order: the dropdown, if any, then the buttons.
  const choice = spec.choice;
  type Control = { el: HTMLElement; disabled: boolean; press(): void };
  const controls: Control[] = [];
  let open = true, listOpen = false, hover = 0;
  let pick: HTMLButtonElement | null = null, list: HTMLDivElement | null = null, options: HTMLButtonElement[] = [];

  const showValue = () => {
    if (!pick || !choice) return;
    pick.innerHTML = `<span>${choice.options[choice.value].label}</span><span class="mg-caret">▼</span>`;
  };
  const setHover = (i: number) => { hover = i; options.forEach((el, k) => el.classList.toggle('focused', k === i)); };
  const openList = (on: boolean) => {
    if (!list) return;
    listOpen = on;
    list.style.display = on ? 'flex' : 'none';
    setHover(on ? choice!.value : -1);
  };
  const choose = (i: number) => {
    if (!choice || choice.options[i]?.disabled) return;
    choice.value = i;
    showValue();
    openList(false);
  };
  /** The next option `d` away that can be chosen, from `i`, not wrapping. */
  const stepOption = (i: number, d: number) => {
    for (let k = i + d; k >= 0 && k < choice!.options.length; k += d) if (!choice!.options[k].disabled) return k;
    return i;
  };

  if (choice) {
    const wrap = document.createElement('div');
    wrap.className = 'mg-select';
    pick = document.createElement('button');
    pick.className = 'mg-btn';
    showValue();
    list = document.createElement('div');
    list.className = 'mg-options';
    list.style.display = 'none';
    options = choice.options.map((o, i) => {
      const el = document.createElement('button');
      el.className = o.disabled ? 'mg-option disabled' : 'mg-option';
      el.innerHTML = `${o.disabled ? LOCK : ''}<span>${o.label}</span>${o.done ? '<span class="mg-done"></span>' : ''}`;
      el.onmouseenter = () => { if (!o.disabled) setHover(i); };
      el.onclick = e => { e.stopPropagation(); choose(i); };
      list!.appendChild(el);
      return el;
    });
    wrap.append(pick, list);
    row.appendChild(wrap);
    const c: Control = { el: pick, disabled: false, press: () => openList(!listOpen) };
    pick.onmouseenter = () => setFocus(controls.indexOf(c));
    pick.onclick = e => { e.stopPropagation(); setFocus(controls.indexOf(c)); c.press(); };
    controls.push(c);
  }
  for (const b of spec.buttons) {
    const el = document.createElement('button');
    el.className = b.disabled ? 'mg-btn disabled' : 'mg-btn';
    el.textContent = b.label;
    el.disabled = !!b.disabled;
    const c: Control = { el, disabled: !!b.disabled, press: () => { close(); b.run(); } };
    el.onmouseenter = () => { if (!b.disabled) setFocus(controls.indexOf(c)); };
    el.onclick = e => { e.stopPropagation(); if (open && !b.disabled) c.press(); };
    row.appendChild(el);
    controls.push(c);
  }

  // The focused control, or -1 for none (a click on the panel's empty space clears it).
  let focus = 0;
  const setFocus = (i: number) => { focus = i; controls.forEach((c, k) => c.el.classList.toggle('focused', k === i)); };
  const enabled = controls.map((c, i) => c.disabled ? -1 : i).filter(i => i >= 0);
  // `spec.focus` counts the buttons only; with a dropdown, the first button (Play) is focused, so E plays at once.
  const offset = choice ? 1 : 0, want = (spec.focus ?? 0) + offset;
  const initial = controls[want] && !controls[want].disabled ? want : enabled[0] ?? 0;
  setFocus(initial);
  /** The next enabled control `d` steps away (wrapping); with none focused, the first one focused again. */
  const step = (d: number) => {
    if (focus < 0) { setFocus(initial); return; }
    const k = enabled.indexOf(focus);
    if (enabled.length) setFocus(enabled[(k + d + enabled.length) % enabled.length]);
  };

  const close = () => {
    if (!open) return;
    open = false;
    window.removeEventListener('keydown', onKey, true);
    back.remove();
  };
  const cancel = () => { if (!open || !spec.cancel) return; close(); spec.cancel(); };
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // Every key stops here, so none reaches the game while the overlay is up.
    e.stopPropagation();
    const k = keyOf(e);
    if (['tab', ' ', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k)) e.preventDefault();
    const up = ['arrowup', 'w'].includes(k), down = ['arrowdown', 's'].includes(k), go = ['e', 'enter', ' '].includes(k);
    if (listOpen) {
      if (up || down) setHover(stepOption(hover, up ? -1 : 1));
      else if (go && !e.repeat) choose(hover);
      else if (k === 'escape' || ['arrowleft', 'arrowright', 'a', 'd', 'tab'].includes(k)) openList(false);
      return;
    }
    if (choice && focus === 0 && (up || down)) { choose(stepOption(choice.value, up ? -1 : 1)); return; }
    if (e.repeat) return;
    if (['arrowleft', 'a'].includes(k) || up) step(-1);
    else if (['arrowright', 'd', 'tab'].includes(k) || down) step(1);
    // With nothing focused, E presses the first focused control (Play, Start).
    else if (go) { const c = controls[focus < 0 ? initial : focus]; if (open && c && !c.disabled) c.press(); }
    else if (k === 'escape') cancel();
  };
  // A press on the panel off every control closes the list and clears the focus; one off the dropdown closes its list.
  box.onpointerdown = e => {
    const t = e.target as Node;
    if (listOpen && !pick!.parentElement!.contains(t)) openList(false);
    if (!controls.some(c => c.el.contains(t)) && !list?.contains(t)) setFocus(-1);
  };
  // Outside the panel: an open list closes and the focus clears; otherwise the overlay is cancelled.
  back.onpointerdown = e => {
    e.stopPropagation();
    if (e.target !== back || e.button !== 0) return;
    if (listOpen) { openList(false); setFocus(-1); } else cancel();
  };
  window.addEventListener('keydown', onKey, true);
  document.body.appendChild(back);
  return { close };
}
