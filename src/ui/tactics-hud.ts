import './minigame-hud.css';
import './tactics-hud.css';
import { ABILITY_ATLAS, type IconCell } from '../game/abilities';
import type { Atlases } from '../game/atlas';

/**
 * The Tactics Table's HUD, plain DOM on the minigames' kit (`minigame-hud.css`, `tactics-hud.css`):
 * - top middle, the puzzle's name, the turns left and the turn order: this round's champions in the order they act, the one acting
 *   picked out, those done dimmed, then the next round's after a bar;
 * - bottom middle, the acting champion and its actions (walk, attack, its two spells, each with the ability bar's icon
 *   and its key), End Turn and Reset;
 * - right, the card of the piece under the pointer; left, the log of what happened.
 * The room (`rooms/tactics.ts`) says what to show with `set`; a press comes back through `on`.
 */

export interface Chip { sprite: string; team: 0 | 1; state: 'done' | 'now' | 'todo' | 'next'; dead: boolean; stunned: boolean }
export interface Act { id: string; icon: IconCell; label: string; key: string; state: 'on' | 'off' | 'armed' | 'used' }
export interface Who { sprite: string; name: string; team: 0 | 1; hp: number; max: number; sh: number }
export interface Card extends Who {
  stats: string;
  abilities: { icon: IconCell; label: string; text: string; used: boolean }[];
  passive?: string;
  status?: string;
}
export interface View {
  /** The puzzle's name. */
  title: string;
  turns: string;
  last: boolean;
  order: Chip[];
  next: Chip[];
  who: Who | null;
  acts: Act[];
  end: boolean;
  card: Card | null;
  log: string[];
}

const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const hp = (w: Who) => `${Math.ceil(w.hp)}/${w.max}${w.sh > 0 ? ` +${Math.round(w.sh)}` : ''}`;

/** The ability atlas's cell as a CSS background that fills its box, whatever the box's size. */
export function iconStyle(c: IconCell): string {
  const { src, columns, rows } = ABILITY_ATLAS;
  return `background-image:url('${src}');background-size:${columns * 100}% ${rows * 100}%;background-position:${(c.column / (columns - 1)) * 100}% ${(c.row / (rows - 1)) * 100}%`;
}

/** Each champion's face, cut from the top of its standing sprite's drawn pixels, as a data URL. */
const faces = new Map<string, string>();
export function face(atlases: Atlases, sprite: string): string {
  let url = faces.get(sprite);
  if (url !== undefined) return url;
  url = '';
  try {
    const f = atlases.sprite('characters', sprite, 0), fr = f.texture.frame, img = f.texture.source.resource as CanvasImageSource;
    const c = document.createElement('canvas');
    c.width = fr.width; c.height = fr.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, fr.x, fr.y, fr.width, fr.height, 0, 0, fr.width, fr.height);
    const px = g.getImageData(0, 0, fr.width, fr.height).data;
    let x0 = fr.width, y0 = fr.height, x1 = -1, y1 = -1;
    for (let y = 0; y < fr.height; y++) for (let x = 0; x < fr.width; x++) {
      if (px[(y * fr.width + x) * 4 + 3] < 16) continue;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (x1 >= 0) {
      // A square from the top of the drawn pixels, as wide as the body: a wide one (a cat, a wolf, Varg) whole, a tall
      // one from the head down.
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1, s = Math.max(bw, Math.min(bh, Math.round(bw * 1.2))), cx = (x0 + x1) / 2;
      const top = s > bh ? y0 - Math.round((s - bh) / 2) : y0;
      const out = document.createElement('canvas');
      out.width = out.height = s;
      out.getContext('2d')!.drawImage(c, Math.round(cx - s / 2), top, s, s, 0, 0, s, s);
      url = out.toDataURL();
    }
  } catch {
    // No face: the chip shows its team's colour alone.
  }
  faces.set(sprite, url);
  return url;
}

function panel(cls: string): HTMLDivElement {
  const el = document.createElement('div');
  el.className = `mg-panel ${cls}`;
  el.style.display = 'none';
  document.body.appendChild(el);
  return el;
}

export class TacticsHud {
  private top = panel('tt-top');
  private bar = panel('tt-bar');
  private card = panel('tt-card');
  private log = panel('tt-log');
  private shown = { top: '', bar: '', card: '', log: '' };
  private on = false;

  /** `press` gets an action's id, `end` or `reset`; `hover` an action's id, or null as the pointer leaves it. */
  constructor(private atlases: Atlases, press: (id: string) => void, hover: (id: string | null) => void) {
    this.bar.addEventListener('pointerdown', e => {
      e.stopPropagation();
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
      if (el && !el.classList.contains('tt-off') && e.button === 0) press(el.dataset.id!);
    });
    this.bar.addEventListener('pointerover', e => hover((e.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id ?? null));
    this.bar.addEventListener('pointerleave', () => hover(null));
    this.bar.addEventListener('contextmenu', e => e.preventDefault());
  }

  show(on: boolean) {
    this.on = on;
    for (const el of [this.top, this.bar]) el.style.display = on ? '' : 'none';
    this.card.style.display = on && this.shown.card ? '' : 'none';
    this.log.style.display = on && this.shown.log ? '' : 'none';
  }

  private put(key: keyof TacticsHud['shown'], el: HTMLElement, html: string) {
    if (this.shown[key] === html) return;
    this.shown[key] = html;
    el.innerHTML = html;
    if (key === 'card' || key === 'log') el.style.display = this.on && html ? '' : 'none';
  }

  private face(sprite: string) {
    const url = face(this.atlases, sprite);
    return url ? `background-image:url('${url}')` : '';
  }

  set(v: View) {
    const chip = (c: Chip) => {
      const cls = ['tt-chip', c.team ? 'tt-theirs' : 'tt-ours', `tt-${c.state === 'next' ? 'later' : c.state}`, c.dead ? 'tt-dead' : ''].join(' ');
      return `<div class="${cls}" style="${this.face(c.sprite)}">${c.stunned && !c.dead ? '<span class="tt-mark">Stun</span>' : ''}</div>`;
    };
    this.put('top', this.top,
      `<div class="tt-title">${esc(v.title)}</div><div class="tt-turns${v.last ? ' tt-last' : ''}">${esc(v.turns)}</div>` +
      `<div class="tt-order">${v.order.map(chip).join('')}${v.next.length ? `<div class="tt-sep"></div>${v.next.map(chip).join('')}` : ''}</div>`);

    const who = v.who
      ? `<div class="tt-who ${v.who.team ? 'tt-theirs' : 'tt-ours'}"><div class="tt-face" style="${this.face(v.who.sprite)}"></div>` +
        `<div><div class="tt-name">${esc(v.who.name)}</div><div class="tt-hp">${hp(v.who)}</div></div></div>`
      : '<div class="tt-who"></div>';
    const acts = v.acts.map(a =>
      `<button class="tt-act${a.state === 'on' ? '' : ` tt-${a.state}`}" data-id="${a.id}">` +
      `<span class="tt-key">${esc(a.key)}</span><span class="tt-icon" style="${iconStyle(a.icon)}"></span>${esc(a.label)}</button>`).join('');
    this.put('bar', this.bar,
      `${who}<div class="tt-acts">${acts}</div>` +
      `<button class="tt-btn tt-end${v.end ? '' : ' tt-off'}" data-id="end"><span class="tt-key">Space</span>End Turn</button>` +
      `<button class="tt-btn" data-id="reset"><span class="tt-key">R</span>Reset</button>`);

    const c = v.card;
    this.put('card', this.card, c
      ? `<div class="tt-head"><div class="tt-face" style="${this.face(c.sprite)}"></div><div><div class="tt-name">${esc(c.name)}</div>` +
        `<div>${hp(c)}</div></div></div><div class="tt-stat">${esc(c.stats)}</div>` +
        c.abilities.map(a => `<div class="tt-row${a.used ? ' tt-used' : ''}"><span class="tt-icon" style="${iconStyle(a.icon)}"></span>` +
          `<div><div>${esc(a.label)}</div><div class="tt-stat">${esc(a.text)}</div></div></div>`).join('') +
        (c.passive ? `<div class="tt-passive">${esc(c.passive)}</div>` : '') +
        (c.status ? `<div class="tt-status">${esc(c.status)}</div>` : '')
      : '');
    this.card.className = `mg-panel tt-card ${c ? (c.team ? 'tt-theirs' : 'tt-ours') : ''}`;
    this.put('log', this.log, v.log.length ? v.log.map(l => `<p>${esc(l)}</p>`).join('') : '');
  }

  destroy() { for (const el of [this.top, this.bar, this.card, this.log]) el.remove(); }
}
