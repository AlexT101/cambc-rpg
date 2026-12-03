import type { Texture } from 'pixi.js';
import { canvasTexture } from '../pixelart';
import { BRONZE } from '../rooms/amphitheatre';
import { WOOD } from '../rooms/chamber';
import { ledText, type Inked } from './fonts';
import type { Lines } from './commission';

/**
 * The sign over the easel's canvas: a dot-matrix board of two lines in a wooden frame, its lamps amber (a stage, a
 * failure's reason) or green (an acceptance). A line too long for it runs past as a marquee; new words wipe in
 * column by column, as such boards do.
 */

/** Glyph columns the board holds: 18 glyphs of 5 with a pixel between. */
const COLS = 18 * 6 - 1;
const PAD = 2, FRAME = 3;
export const BOARD = { w: COLS + 2 * (PAD + FRAME), h: 2 * 7 + 2 + 2 * PAD + 2 * FRAME };
const ROW = [FRAME + PAD, FRAME + PAD + 9];
/** Art pixels a second a marquee runs; the gap before it comes round again. */
const SCROLL = 16, GAP = 30;
/** Seconds new words take to wipe in. */
const WIPE = 0.32;

export type Tone = 'amber' | 'green' | 'red';
const LIT: Record<Tone, [number, number]> = { amber: [0xffb53d, 0xffe2a2], green: [0x7fe07a, 0xd8ffc8], red: [0xff6a4a, 0xffc4ae] };
const PANEL = 0x1c140e, UNLIT = 0x2c1f15;

export class Board {
  readonly canvas = Object.assign(document.createElement('canvas'), { width: BOARD.w, height: BOARD.h });
  readonly texture: Texture;
  private ctx = this.canvas.getContext('2d')!;
  private img = this.ctx.createImageData(BOARD.w, BOARD.h);
  private text: [Inked, Inked] = [ledText(''), ledText('')];
  private lines: Lines = ['', ''];
  private tone: Tone = 'amber';
  private since = 0;
  private key = '';
  /** A blinking cursor while nothing is commissioned. */
  private idle = true;
  /** What showed before the last change, where it stood, and its colour: the wipe runs over it. */
  private prev: { text: [Inked, Inked]; off: number[]; tone: Tone } | null = null;
  private scrollNow = [0, 0];

  constructor() {
    this.texture = canvasTexture(this.canvas);
    this.render(0);
  }

  /** Shows two lines (the same ones again change nothing). */
  show(lines: Lines, tone: Tone, time: number) {
    if (lines[0] === this.lines[0] && lines[1] === this.lines[1] && tone === this.tone && !this.idle) return;
    this.prev = this.idle ? null : { text: this.text, off: this.text.map((l, r) => this.offset(l, this.scrollNow[r])), tone: this.tone };
    this.lines = lines; this.tone = tone; this.since = time; this.idle = false;
    this.text = [ledText(lines[0]), ledText(lines[1])];
  }

  /** The colour its lamps are lit in. */
  get lit(): Tone { return this.tone; }

  /** Nothing to say: a cursor blinks. */
  rest(time: number) { if (!this.idle) { this.idle = true; this.since = time; this.lines = ['', '']; } }

  update(time: number) {
    const t = time - this.since, idle = this.idle;
    // Redrawn only when what shows moves: the wipe, a marquee's next pixel, the cursor's blink.
    const scroll = this.text.map(l => (l.w > COLS ? Math.floor(t * SCROLL) % (l.w + GAP) : 0));
    const wipe = Math.min(COLS + 1, Math.floor((t / WIPE) * (COLS + 1)));
    const key = idle ? `idle${Math.floor(time * 1.6) % 2}` : `${this.lines.join('|')}${this.tone}${scroll.join(',')}:${wipe}`;
    if (key === this.key) return;
    this.key = key;
    this.render(time, scroll, wipe);
  }

  private offset(l: Inked, scroll: number) { return l.w > COLS ? -scroll : Math.floor((COLS - l.w) / 2); }

  private render(time: number, scroll = [0, 0], wipe = COLS + 1) {
    this.scrollNow = scroll;
    const d = this.img.data, W = BOARD.w, H = BOARD.h;
    const put = (x: number, y: number, c: number) => { const j = (y * W + x) * 4; d[j] = (c >> 16) & 255; d[j + 1] = (c >> 8) & 255; d[j + 2] = c & 255; d[j + 3] = 255; };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      // A wooden frame lit along its top and west, a brass screw at each corner; the panel inside.
      const e = Math.min(x, y, W - 1 - x, H - 1 - y);
      let c = PANEL;
      if (e < FRAME) {
        const lit = y < FRAME && x >= e && x < W - e || x < FRAME && y >= e && y < H - e;
        c = e === 0 ? WOOD[5] : lit ? WOOD[e === 1 ? 1 : 2] : WOOD[e === 1 ? 3 : 4];
        if ((x === 1 || x === W - 2) && (y === 1 || y === H - 2)) c = BRONZE[1];
      } else if (y >= ROW[0] && y < ROW[0] + 7 || y >= ROW[1] && y < ROW[1] + 7) c = UNLIT;
      put(x, y, c);
    }
    const [lit, hot] = LIT[this.tone], x0 = FRAME + PAD;
    if (this.idle) {
      if (Math.floor(time * 1.6) % 2 === 0) for (let y = 0; y < 7; y++) for (let x = 0; x < 5; x++) put(x0 + x, ROW[0] + y, LIT.amber[0]);
    } else {
      // The old words stand ahead of the wipe; a column of lamps lit hot runs along its front.
      if (this.prev && wipe <= COLS) {
        const [plit, phot] = LIT[this.prev.tone];
        this.prev.text.forEach((l, r) => {
          for (const rep of l.w > COLS ? [0, l.w + GAP] : [0]) for (const [px, py] of l.px) {
            const x = px + this.prev!.off[r] + rep;
            if (x < 0 || x >= COLS || x <= wipe) continue;
            put(x0 + x, ROW[r] + py, py === 3 ? phot : plit);
          }
        });
        for (const r of [0, 1]) for (let y = 0; y < 7; y++) if (wipe < COLS) put(x0 + wipe, ROW[r] + y, hot);
      }
      this.text.forEach((l, r) => {
        const off = this.offset(l, scroll[r]);
        for (const rep of l.w > COLS ? [0, l.w + GAP] : [0]) for (const [px, py] of l.px) {
          const x = px + off + rep;
          if (x < 0 || x >= COLS || x >= wipe) continue;
          // The lamps' hearts run hot down their lit middle row.
          put(x0 + x, ROW[r] + py, py === 3 ? hot : lit);
        }
      });
    }
    this.ctx.putImageData(this.img, 0, 0);
    this.texture.source.update();
  }
}
