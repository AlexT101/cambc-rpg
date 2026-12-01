import './hud.css';

/**
 * The minigames' HUD kit, in one flat arcade style (`hud.css`): the status strip, the result banner, and the overlays
 * that hold the game (game over, "Exit minigame?", a cabinet's card, the scoreboard). Plain DOM over the canvas,
 * so a game needs nothing from React. Text is HTML: colour a part with `ink`.
 */

/** The kit's palette, for `ink`. */
export const INK = {
  text: '#f4f5fa', dim: '#8a90a0', gold: '#ffd23f', red: '#ff4d5e', green: '#6dff8e', cyan: '#5fd8ff', pink: '#ff9df2',
  orange: '#ffa040', silver: '#cfd6de', bronze: '#d08a4e',
} as const;

/** `text` in a colour of the palette (or any CSS colour). */
export const ink = (text: string | number, color: string) => `<span style="color:${color}">${text}</span>`;

function panel(cls: string): HTMLDivElement {
  const el = document.createElement('div');
  el.className = `mg-panel ${cls}`;
  el.style.display = 'none';
  document.body.appendChild(el);
  return el;
}

/** The status strip, top middle: a few short lines, redrawn only when they change. */
export class Strip {
  private el = panel('mg-strip');
  private shown = '';
  set(lines: string[]) {
    const html = lines.join('\n');
    if (html !== this.shown) { this.el.innerHTML = html; this.shown = html; }
  }
  show(on: boolean) { this.el.style.display = on ? 'block' : 'none'; }
}

/** The result banner over the middle (a win, a moment): the game goes on under it. `null` hides it. */
export class Banner {
  private el = panel('mg-banner');
  private shown = '';
  set(title: string | null, lines: string[] = [], color: string = INK.gold) {
    const html = title === null ? '' : `${ink(title, color)}${lines.length ? `\n<span class="mg-sub">${lines.join('\n')}</span>` : ''}`;
    if (html === this.shown) return;
    this.shown = html;
    this.el.innerHTML = html;
    this.el.style.display = html ? 'block' : 'none';
  }
}

/** A `disabled` button shows dimmed and can't be focused or pressed (a locked level). */
export interface OverlayButton { label: string; run(): void; disabled?: boolean }
export interface OverlaySpec {
  title: string;
  /** The title in red: a failure. */
  fail?: boolean;
  /** Lines under the title (HTML). */
  lines?: string[];
  /** A two-column table under them: a name and its number (the scoreboard). */
  rows?: [string, string][];
  /** The first enabled one (or `focus`) is focused, and taken by E, Enter or Space. */
  buttons: OverlayButton[];
  focus?: number;
  /** Escape (and a click outside the panel). */
  cancel?(): void;
}

/**
 * An overlay that holds the screen: a panel with a title, lines and buttons. Every key stops at it while it is up;
 * the arrows, WASD and Tab move between its buttons, E, Enter or Space presses the focused one, Escape cancels.
 * The caller pauses the game under it.
 */
export function overlay(spec: OverlaySpec): { close(): void } {
  const back = document.createElement('div');
  back.className = 'mg-overlay';
  const box = document.createElement('div');
  box.className = 'mg-panel';
  const title = document.createElement('div');
  title.className = spec.fail ? 'mg-title fail' : 'mg-title';
  title.textContent = spec.title;
  box.appendChild(title);
  if (spec.lines?.length) {
    const lines = document.createElement('div');
    lines.className = 'mg-lines';
    lines.innerHTML = spec.lines.map(l => `<p>${l}</p>`).join('');
    box.appendChild(lines);
  }
  if (spec.rows?.length) {
    const table = document.createElement('table');
    table.className = 'mg-table';
    for (const [a, b] of spec.rows) {
      const tr = table.insertRow();
      tr.insertCell().textContent = a;
      tr.insertCell().textContent = b;
    }
    box.appendChild(table);
  }
  const row = document.createElement('div');
  row.className = 'mg-buttons';
  let focus = 0, open = true;
  const buttons = spec.buttons.map((b, i) => {
    const el = document.createElement('button');
    el.className = b.disabled ? 'mg-btn disabled' : 'mg-btn';
    el.textContent = b.label;
    el.disabled = !!b.disabled;
    el.onmouseenter = () => { if (!b.disabled) setFocus(i); };
    el.onclick = e => { e.stopPropagation(); press(i); };
    row.appendChild(el);
    return el;
  });
  box.appendChild(row);
  back.appendChild(box);
  const setFocus = (i: number) => { focus = i; buttons.forEach((el, k) => el.classList.toggle('focused', k === i)); };
  const enabled = spec.buttons.map((b, i) => b.disabled ? -1 : i).filter(i => i >= 0);
  setFocus(spec.focus !== undefined && !spec.buttons[spec.focus]?.disabled ? spec.focus : enabled[0] ?? 0);
  /** The next enabled button `d` steps away (wrapping). */
  const step = (d: number) => {
    const k = enabled.indexOf(focus);
    if (enabled.length) setFocus(enabled[(k + d + enabled.length) % enabled.length]);
  };

  const close = () => {
    if (!open) return;
    open = false;
    window.removeEventListener('keydown', onKey, true);
    back.remove();
  };
  const press = (i: number) => { if (!open || spec.buttons[i].disabled) return; close(); spec.buttons[i].run(); };
  const cancel = () => { if (!open || !spec.cancel) return; close(); spec.cancel(); };
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // Every key stops here, so none reaches the game while the overlay is up.
    e.stopPropagation();
    const k = e.key.toLowerCase();
    if (['tab', ' ', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k)) e.preventDefault();
    if (e.repeat) return;
    if (['arrowleft', 'arrowup', 'a', 'w'].includes(k)) step(-1);
    else if (['arrowright', 'arrowdown', 'd', 's', 'tab'].includes(k)) step(1);
    else if (['e', 'enter', ' '].includes(k)) press(focus);
    else if (k === 'escape') cancel();
  };
  back.onpointerdown = e => { e.stopPropagation(); if (e.target === back && e.button === 0) cancel(); };
  window.addEventListener('keydown', onKey, true);
  document.body.appendChild(back);
  return { close };
}
