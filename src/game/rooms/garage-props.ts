import { hash, valueNoise } from '../noise';
import { Raster } from '../pixelart';
import { BLUE, BRONZE, DARK, GOLD } from './amphitheatre';
import { GEM, GREEN, IRON } from './apparatus';
import { BEIGE, BENCH, CHROME, PHOSPHOR, RED, YELLOW } from './garage';
import { CREST, EAST, FOOT, LIP, WEST, render, shade, type Piece } from './studio-props';

/**
 * The garage's furniture and machines, modelled as solids and drawn in the room's projection (`render`: a top shows as
 * many rows as it is deep, a south face as many as it is tall), so each pixel keeps where it is for the light: the
 * radio's steel desk, the workbench, the terminals' desk with its four monitors, the server cabinet, the engine on its
 * stand, the tool chest, drums, the fridge and a stack of tyres. What moves (the screens, the meter's needle, the
 * rack's lamps) is the room's own, laid over these at the places they export.
 */

type Ramp = readonly number[];
const at = (ramp: Ramp, i: number) => ramp[Math.max(0, Math.min(ramp.length - 1, Math.round(i)))];
/** A steel desk's grey-green enamel. */
export const ENAMEL = [0xbcc6b8, 0xa2ae9f, 0x879584, 0x6e7c6c, 0x566355, 0x3f4a40, 0x2b332d];
/** Rubber and black plastic. */
export const BLACK = [0x5a5a64, 0x45454f, 0x34343d, 0x26262e, 0x1a1a21, 0x111116];

// ---------------------------------------------------------------- desks and benches

/** The radio's desk: a steel office desk, a drawer pedestal on its west, the knee space open under its east. */
export const RADIO_DESK = { w: 84, d: 22, h: 24 };
export function radioDesk(): Piece {
  const { w, d, h } = RADIO_DESK;
  return render({
    w, d, h,
    at: (x, y, z) => {
      if (z >= h - 2) return 0;
      // The pedestal of three drawers, the modesty panel at the back, a leg at the east end.
      if (x < 28 && y >= 1) return 1;
      if (y < 2 && z >= 6) return 2;
      if (x >= w - 3 && (y < 3 || y >= d - 3)) return 2;
      return -1;
    },
    colour: (m, x, y, z, top, e) => {
      if (m === 0) {
        if (top) return e & LIP ? ENAMEL[0] : y < 2 ? ENAMEL[3] : ENAMEL[1];
        return z === h - 1 ? ENAMEL[2] : ENAMEL[4];
      }
      if (m === 1 && !top) {
        // Three drawers, a pull on each; the lowest kicked in a little, a dent.
        const dz = (z - 1) % 7;
        if (z < 1) return ENAMEL[6];
        if (dz === 6) return ENAMEL[5];
        if (dz === 3 && x >= 11 && x <= 16) return CHROME[x === 11 ? 1 : 3];
        if (x === 0) return ENAMEL[2];
        if (x === 27) return ENAMEL[5];
        return z < 8 && x > 18 && x < 23 ? ENAMEL[4] : ENAMEL[3];
      }
      return shade(ENAMEL, 4, top, e);
    },
  });
}

/** The workbench: a thick top of laminated maple on a steel frame, a shelf low between its legs. */
export const WORKBENCH = { w: 122, d: 22, h: 25 };
export function workbench(): Piece {
  const { w, d, h } = WORKBENCH;
  return render({
    w, d, h,
    at: (x, y, z) => {
      if (z >= h - 4) return 0;
      const leg = (x < 3 || x >= w - 3 || (x >= 59 && x < 62)) && (y < 3 || y >= d - 3);
      if (leg) return 1;
      if (z >= 4 && z < 6 && y >= 1) return 2;
      if (z >= h - 7 && y >= d - 2) return 1;
      return -1;
    },
    colour: (m, x, y, z, top, e) => {
      if (m === 0) {
        if (top) {
          if (e & LIP) return BENCH[0];
          // Strips of maple, scorched where the iron's been put down, a ring from a can.
          if (Math.hypot(x - 96, (y - 9) * 1.4) < 3 && Math.hypot(x - 96, (y - 9) * 1.4) > 2) return BENCH[4];
          if (valueNoise(x / 4, y / 3, 41) > 0.82) return BENCH[3];
          return y % 4 === 0 ? BENCH[2] : BENCH[1];
        }
        return z === h - 1 ? BENCH[1] : (x * 7) % 23 < 2 ? BENCH[3] : BENCH[2];
      }
      if (m === 2) return top ? (e & LIP ? IRON[1] : IRON[2]) : IRON[3];
      return shade(IRON, 3, top, e);
    },
  });
}

/** The terminals' desk: a long laminate top on steel legs, a cable tray under its back edge. */
export const TERM_DESK = { w: 98, d: 22, h: 24 };
/** The terminals' desk's linoleum, palest first. */
const LINO = [0x7c877f, 0x5f6a63, 0x4b5550, 0x3a423e];
export function terminalDesk(): Piece {
  const { w, d, h } = TERM_DESK;
  return render({
    w, d, h,
    at: (x, y, z) => {
      if (z >= h - 2) return 0;
      if ((x < 3 || x >= w - 3 || (x >= 48 && x < 50)) && (y < 3 || y >= d - 3)) return 1;
      // The cable tray: cables sag out of it.
      if (y < 4 && z >= h - 6) return 2;
      return -1;
    },
    colour: (m, x, y, z, top, e) => {
      if (m === 0) {
        // A steel office desk's top of grey-green linoleum, a chrome edge band round it, scuffed.
        if (top) return e & LIP ? CHROME[2] : hash(x >> 2, y, 47) < 0.06 ? LINO[2] : LINO[1];
        return z === h - 1 ? CHROME[2] : CHROME[4];
      }
      if (m === 2) return (x % 7 < 2) ? BLUE[3] : BLACK[3];
      return shade(CHROME, 3, top, e);
    },
  });
}

// ---------------------------------------------------------------- what stands on them

/** A CRT monitor in yellowed plastic, its tube's bulk tapering behind: `w` across the bezel, `sh` the screen's height. */
export interface Monitor { piece: Piece; screen: { x: number; y: number; w: number; h: number } }
export function monitor(w: number, h: number, d: number, seed: number): Monitor {
  const piece = render({
    w, d, h,
    at: (x, y, z) => {
      // The bezel's box at the front; the tube's back stepping in behind it.
      const back = d - 1 - y, inset = back < 6 ? 0 : Math.min(Math.floor(w / 2) - 3, Math.floor((back - 5) * 0.7));
      if (x < inset || x >= w - inset) return -1;
      if (back >= 6 && z >= h - 1 - Math.floor((back - 5) * 0.5)) return -1;
      if (z < 2) return back < d - 3 && x > 1 && x < w - 2 ? 1 : -1;
      return 0;
    },
    colour: (m, x, y, z, top, e) => {
      if (m === 1) return BEIGE[4];
      if (top) return e & LIP ? BEIGE[0] : (x + y) % 5 === 0 && y < d - 6 ? BEIGE[3] : BEIGE[1];
      // The bezel: lit along its top, the glass sunk in it (the screen sprite lies over it), a power lamp, a badge.
      if (z === h - 1) return BEIGE[1];
      if (x === 0) return BEIGE[1];
      if (x === w - 1 || z === 2) return BEIGE[4];
      if (z === 3 && x === w - 4) return GREEN[4];
      if (z === 3 && x >= 2 && x <= 5) return BEIGE[3 + (seed % 2)];
      return e & EAST ? BEIGE[4] : BEIGE[2];
    },
  });
  // The glass: a pixel in from the bezel all round, above the chin.
  const r = piece.r, front = r.h - 1;
  const screen = { x: 2, y: front - (h - 3), w: w - 4, h: h - 7 };
  for (let v = 0; v < screen.h; v++) for (let u = 0; u < screen.w; u++) {
    const edge = u === 0 || v === 0 || u === screen.w - 1 || v === screen.h - 1;
    r.set(screen.x + u, screen.y + v, edge ? BEIGE[5] : PHOSPHOR[1]);
  }
  return { piece, screen: { x: screen.x + 1, y: screen.y + 1, w: screen.w - 2, h: screen.h - 2 } };
}

/**
 * A desktop case, lying flat under its monitor as old PCs did: a beige box, its top 10 rows deep, its front 5 high
 * with a floppy drive's slot and its eject button, a badge, the power lamp lit. 23 by 15.
 */
export const CASE = { w: 23, d: 10, h: 5 };
export function desktopCase(seed: number): { r: Raster; led: { x: number; y: number } } {
  const { w, d, h } = CASE, r = new Raster(w, d + h);
  for (let y = 0; y < d; y++) for (let x = 0; x < w; x++) r.set(x, y, y === d - 1 ? BEIGE[0] : x === w - 1 ? BEIGE[3] : (x * 5 + y * 3 + seed) % 17 === 0 ? BEIGE[2] : BEIGE[1]);
  for (let v = 0; v < h; v++) for (let x = 0; x < w; x++) {
    const y = d + v;
    r.set(x, y, v === h - 1 ? BEIGE[5] : x === 0 ? BEIGE[2] : x === w - 1 ? BEIGE[4] : BEIGE[3]);
  }
  // The floppy drive: a slot, its button; the badge; the lamp.
  for (let x = 12; x < 20; x++) r.set(x, d + 1, x === 12 || x === 19 ? BEIGE[4] : DARK[2]);
  r.set(17, d + 2, BEIGE[1]); r.set(18, d + 2, BEIGE[4]);
  for (let x = 3; x < 7; x++) r.set(x, d + 1, seed % 2 ? BLUE[3] : CHROME[3]);
  const led = { x: 3, y: d + 3 };
  r.set(led.x, led.y, 0x7dff9c);
  return { r, led };
}

/** A keyboard, flat on the desk: beige keys in rows over a darker case. 15 by 5. */
export function keyboard(seed: number): Raster {
  const r = new Raster(15, 5);
  for (let y = 0; y < 5; y++) for (let x = 0; x < 15; x++) {
    if (y === 4) { r.set(x, y, BEIGE[4]); continue; }
    const key = (x + (y % 2)) % 2 === 0;
    r.set(x, y, x === 0 || x === 14 ? BEIGE[3] : key ? (hash(x, y, seed) < 0.08 ? BEIGE[3] : BEIGE[0]) : BEIGE[2]);
  }
  // The space bar.
  for (let x = 4; x < 11; x++) r.set(x, 3, BEIGE[1]);
  return r;
}

/** A mug, `ramp` its glaze, a dark ring of coffee showing at its rim. 7 by 7. */
export function mug(ramp: Ramp): Raster {
  const r = new Raster(7, 7);
  for (let y = 0; y < 6; y++) for (let x = 0; x < 5; x++) r.set(x, y, y === 0 ? (x === 0 || x === 4 ? at(ramp, 1) : BRONZE[5]) : x === 0 ? at(ramp, 1) : x === 4 ? at(ramp, 3) : at(ramp, 2));
  for (const [x, y] of [[5, 1], [6, 2], [6, 3], [5, 4]]) r.set(x, y, at(ramp, 3));
  for (let x = 0; x < 5; x++) r.set(x, 6, at(ramp, 4));
  return r;
}

/** A can of energy drink, standing: silver and a stripe of colour. 4 by 7. */
export function can(ramp: Ramp, crushed = false): Raster {
  const r = new Raster(4, crushed ? 4 : 7);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < 4; x++) {
    const band = y >= 2 && y <= 3 + (crushed ? -1 : 1);
    r.set(x, y, y === 0 ? CHROME[x < 2 ? 1 : 3] : band ? at(ramp, x < 2 ? 1 : 3) : CHROME[x === 0 ? 1 : x === 3 ? 4 : 2]);
  }
  if (crushed) r.set(3, 1, -1, 0);
  return r;
}

/**
 * The radio: a transceiver on a linear amplifier, front panels to us, and beside them a speaker. Its parts that light
 * or move are given by place: the meter's window (its needle is the room's), the frequency's digits, the TX lamp.
 */
export interface Radio { r: Raster; meter: { x: number; y: number; w: number; h: number }; digits: { x: number; y: number; w: number }; tx: { x: number; y: number }; glow: { x: number; y: number }[] }
export function radio(): Radio {
  const w = 48, h = 30, r = new Raster(w, h), glow: Radio['glow'] = [];
  /** A box's front and top: `x0`, its width, its top row on screen, its height and depth (the top's rows). */
  const box = (x0: number, bw: number, y0: number, bh: number, dd: number, ramp: Ramp) => {
    for (let v = 0; v < dd; v++) for (let u = 0; u < bw; u++) r.set(x0 + u, y0 + v, v === dd - 1 ? at(ramp, 0) : (u + v) % 4 === 0 ? at(ramp, 2) : at(ramp, 1));
    for (let v = 0; v < bh; v++) for (let u = 0; u < bw; u++) r.set(x0 + u, y0 + dd + v, u === 0 ? at(ramp, 2) : u === bw - 1 || v === bh - 1 ? at(ramp, 5) : at(ramp, 3));
  };
  // The amplifier under, wider: a grey box with its own meter and two big knobs.
  box(0, 34, 15, 13, 3, IRON);
  // Its feet.
  for (const fx of [2, 30]) { r.set(fx, h - 2, DARK[3]); r.set(fx + 1, h - 2, DARK[3]); }
  // The transceiver on top: a black face with a silver rim.
  box(2, 30, 1, 13, 3, BLACK);
  // Its meter: a cream window, a scale along its top.
  const meter = { x: 5, y: 6, w: 9, h: 5 };
  for (let v = 0; v < meter.h; v++) for (let u = 0; u < meter.w; u++) {
    const edge = u === 0 || u === meter.w - 1 || v === 0 || v === meter.h - 1;
    r.set(meter.x + u, meter.y + v, edge ? CHROME[4] : v === 1 && u % 2 === 1 ? (u > 5 ? RED[2] : DARK[1]) : 0xf7e6b8);
    if (!edge) glow.push({ x: meter.x + u, y: meter.y + v });
  }
  // The frequency's digits, amber in a dark window.
  const digits = { x: 16, y: 6, w: 13 };
  for (let u = -1; u <= digits.w; u++) { r.set(digits.x + u, digits.y - 1, DARK[3]); r.set(digits.x + u, digits.y + 2, DARK[3]); }
  for (let u = 0; u < digits.w; u++) for (let v = 0; v < 2; v++) {
    const lit = u % 3 !== 2 && !(v === 1 && u % 3 === 1 && u > 6);
    r.set(digits.x + u, digits.y + v, lit ? GOLD[1] : DARK[2]);
    if (lit) glow.push({ x: digits.x + u, y: digits.y + v });
  }
  // The big tuning knob, small knobs in a row under the display; the TX lamp.
  const knob = (cx: number, cy: number, rr: number) => {
    for (let v = -rr; v <= rr; v++) for (let u = -rr; u <= rr; u++) {
      const dd = Math.hypot(u, v);
      if (dd > rr + 0.3) continue;
      r.set(cx + u, cy + v, dd > rr - 0.8 ? CHROME[4] : u + v < -1 ? CHROME[1] : u + v < 1 ? CHROME[2] : CHROME[3]);
    }
    r.set(cx, cy - rr + 1, DARK[2]);
  };
  knob(22, 11, 2);
  for (const kx of [6, 9, 12, 28]) { r.set(kx, 12, CHROME[2]); r.set(kx + 1, 12, CHROME[4]); }
  const tx = { x: 29, y: 6 };
  r.set(tx.x, tx.y, RED[4]);
  // The amplifier's meter and knobs.
  for (let u = 0; u < 7; u++) for (let v = 0; v < 4; v++) r.set(4 + u, 20 + v, u === 0 || v === 0 || u === 6 || v === 3 ? IRON[5] : 0xe9d9ae);
  for (let u = 1; u < 6; u++) glow.push({ x: 4 + u, y: 21 }, { x: 4 + u, y: 22 });
  knob(17, 23, 3);
  knob(26, 23, 3);
  // The speaker beside: a wooden box, its grille cloth in a weave.
  for (let v = 0; v < 16; v++) for (let u = 0; u < 12; u++) {
    const x = 35 + u, y = 12 + v, e = u === 0 || u === 11 || v === 2 || v === 15;
    if (v < 2) { r.set(x, y, v === 1 ? BENCH[1] : BENCH[2]); continue; }
    r.set(x, y, e ? (u === 11 || v === 15 ? BENCH[5] : BENCH[3]) : (u + v) % 2 ? DARK[1] : DARK[2]);
  }
  return { r, meter, digits, tx, glow };
}

/**
 * The radio's transceiver alone, for the museum: cut from `radio` (its box, 30 by 16), its meter's needle drawn in at
 * rest, a telescopic whip up from its top's east end, 30 by 27. `tx`: its lamp, by place.
 */
export function transceiver(): { r: Raster; tx: { x: number; y: number } } {
  const src = radio(), up = 11, r = new Raster(30, 16 + up);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 30; x++) {
    const c = src.r.get(x + 2, y + 1);
    if (c >= 0) r.set(x, y + up, c);
  }
  const m = src.meter, mx = m.x - 2, my = m.y - 1 + up;
  r.set(mx + 4, my + 3, DARK[1]);
  r.set(mx + 5, my + 2, DARK[1]);
  // The whip: a mount on the top, three sections thinning upward, a ball at its tip.
  r.set(25, up + 1, CHROME[3]); r.set(26, up + 1, CHROME[4]);
  for (let y = 1; y <= up; y++) r.set(25, y, y > 7 ? CHROME[2] : y > 3 ? CHROME[1] : CHROME[0]);
  r.set(25, 0, CHROME[0]);
  return { r, tx: { x: src.tx.x - 2, y: src.tx.y - 1 + up } };
}

/** A desk microphone on its stand, the old lollipop kind: a chrome disc on a stem, a cord. 9 by 18. */
export function microphone(): Raster {
  const r = new Raster(11, 18);
  for (let v = 0; v < 7; v++) for (let u = 0; u < 7; u++) {
    const d = Math.hypot(u - 3, v - 3);
    if (d > 3.4) continue;
    r.set(1 + u, v, d > 2.5 ? CHROME[u + v < 6 ? 2 : 4] : (u + v) % 2 ? CHROME[3] : CHROME[2]);
  }
  for (let y = 7; y < 15; y++) { r.set(3, y, CHROME[1]); r.set(4, y, CHROME[3]); }
  for (let x = 0; x < 9; x++) { r.set(x, 15, CHROME[x < 4 ? 2 : 3]); r.set(x, 16, CHROME[4]); }
  r.set(6, 13, BLACK[1]); r.set(7, 14, BLACK[1]); r.set(8, 15, BLACK[2]); r.set(9, 16, BLACK[2]); r.set(10, 17, BLACK[2]);
  return r;
}

/** Headphones lying on the desk: a black band, two cups, a curly cord. 14 by 7. */
export function headphones(): Raster {
  const r = new Raster(14, 7);
  for (let x = 2; x < 12; x++) r.set(x, x < 4 || x > 9 ? 1 : 0, BLACK[2]);
  for (const cx of [1, 12]) for (let v = 1; v < 6; v++) for (let u = -1; u <= 1; u++) r.set(cx + u, v, u < 0 ? BLACK[1] : u > 0 ? BLACK[4] : BLACK[2]);
  r.set(1, 3, RED[2]);
  return r;
}

/** The logbook open on the desk, a pencil across it. 16 by 7. */
export function logbook(): Raster {
  const r = new Raster(16, 7);
  for (let y = 0; y < 7; y++) for (let x = 0; x < 16; x++) {
    if (y === 6) { r.set(x, y, x === 0 || x === 15 ? -1 : BLUE[4]); continue; }
    const line = y % 2 === 1 && x > 1 && x < 14 && x !== 7 && x !== 8 && hash(x, y, 43) < 0.8;
    r.set(x, y, x === 7 || x === 8 ? 0xd9cfba : line ? BLUE[2] : 0xf6efdc);
  }
  for (let k = 0; k < 9; k++) r.set(9 + Math.floor(k / 2) - 2 + k, 1 + Math.floor(k / 4), k === 8 ? DARK[1] : YELLOW[1]);
  return r;
}

// ---------------------------------------------------------------- the server cabinet

/** The server cabinet in the north-east corner: a full-height black rack, its door open on the machines. */
export const RACK = { w: 32, d: 22, h: 96 };
export interface Rack { piece: Piece; lamps: { x: number; y: number; kind: 'green' | 'amber' | 'blue' }[] }
export function serverRack(): Rack {
  const { w, d, h } = RACK;
  const piece = render({
    w, d, h,
    at: (x, y, z) => {
      if (z < 3) return x >= 1 && x < w - 1 && y >= 1 && y < d - 1 ? 2 : -1;
      // The frame's posts and the machines set a pixel back inside it.
      if (y === d - 1 && x >= 3 && x < w - 3 && z >= 5 && z < h - 5) return -1;
      return 0;
    },
    colour: (m, x, y, z, top, e) => {
      if (m === 2) return BLACK[5];
      if (top) return e & LIP ? BLACK[1] : (x % 4 === 1 && y > 2 && y < d - 3) ? BLACK[4] : BLACK[2];
      if (y === d - 1) return x < 3 ? (x === 0 ? BLACK[1] : BLACK[3]) : z >= h - 5 ? (z === h - 1 ? BLACK[1] : BLACK[3]) : BLACK[4];
      return BLACK[3];
    },
  });
  // The machines in the bay, a pixel back: units of 1, 2 and 4 rows a unit's height, top to bottom.
  const r = piece.r, front = r.h - 1, lamps: Rack['lamps'] = [];
  const bay = { x0: 3, x1: w - 3, top: front - (h - 6), bottom: front - 5 };
  const UNITS: { h: number; kind: 'switch' | 'server' | 'drives' | 'blank' | 'ups' | 'patch' }[] = [
    { h: 4, kind: 'patch' }, { h: 4, kind: 'switch' }, { h: 2, kind: 'blank' },
    { h: 6, kind: 'server' }, { h: 6, kind: 'server' }, { h: 6, kind: 'server' }, { h: 6, kind: 'server' },
    { h: 2, kind: 'blank' }, { h: 12, kind: 'drives' }, { h: 6, kind: 'server' }, { h: 6, kind: 'server' },
    { h: 3, kind: 'blank' }, { h: 14, kind: 'ups' },
  ];
  let y = bay.top + 1;
  const bw = bay.x1 - bay.x0;
  for (const u of UNITS) {
    for (let v = 0; v < u.h && y + v < bay.bottom; v++) for (let k = 0; k < bw; k++) {
      const x = bay.x0 + k, vy = y + v, edge = v === 0;
      let c = edge ? IRON[3] : IRON[4];
      if (u.kind === 'blank') c = v === 0 ? BLACK[2] : BLACK[4];
      else if (u.kind === 'patch') c = v === 0 ? IRON[3] : k % 2 === 0 && v === 2 ? DARK[3] : IRON[5];
      else if (u.kind === 'switch') c = v === 0 ? IRON[2] : v === 2 && k > 1 && k < bw - 2 ? (k % 2 ? DARK[3] : IRON[5]) : IRON[4];
      else if (u.kind === 'server') {
        // A handle each end, vents, drive sleds.
        if (k === 0 || k === bw - 1) c = v > 0 && v < u.h - 1 ? CHROME[3] : IRON[4];
        else if (v === u.h - 1) c = DARK[3];
        else if (k > 2 && k < 15 && v >= 2 && v <= 3) c = k % 3 === 2 ? DARK[2] : IRON[3];
        else c = edge ? IRON[2] : (k + v) % 2 ? IRON[4] : IRON[5];
      } else if (u.kind === 'drives') {
        c = v === 0 ? IRON[2] : k % 4 === 3 ? DARK[3] : v === u.h - 1 ? DARK[3] : k % 4 === 0 ? IRON[3] : IRON[4];
      } else if (u.kind === 'ups') {
        c = v === 0 ? IRON[2] : v < 4 && k > 3 && k < 12 ? (v === 1 ? 0x3b5b46 : PHOSPHOR[2]) : v > 6 && (k + v) % 3 === 0 ? DARK[3] : BLACK[3];
      }
      r.set(x, vy, c);
    }
    // Lamps on the units, given to the room to blink.
    if (u.kind === 'server') {
      lamps.push({ x: bay.x0 + bw - 4, y: y + 2, kind: 'green' }, { x: bay.x0 + bw - 6, y: y + 2, kind: 'amber' });
      for (let k = 0; k < 3; k++) lamps.push({ x: bay.x0 + 3 + k * 4, y: y + 4, kind: 'green' });
    }
    if (u.kind === 'switch') for (let k = 2; k < bw - 2; k += 2) lamps.push({ x: bay.x0 + k, y: y + 1, kind: hash(k, 1, 44) < 0.3 ? 'amber' : 'green' });
    if (u.kind === 'drives') for (let k = 1; k < bw; k += 4) lamps.push({ x: bay.x0 + k + 1, y: y + u.h - 3, kind: 'blue' });
    if (u.kind === 'ups') lamps.push({ x: bay.x0 + 2, y: y + 2, kind: 'green' });
    y += u.h;
  }
  // Patch cords looping out of the patch panel and the switch, down the bay's west side.
  const cord = (x0: number, y0: number, x1: number, y1: number, c: number) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
    for (let s = 0; s <= n; s++) {
      const t = s / n, x = Math.round(x0 + (x1 - x0) * t - Math.sin(t * Math.PI) * 3), yy = Math.round(y0 + (y1 - y0) * t);
      r.set(x, yy, c);
    }
  };
  cord(bay.x0 + 4, bay.top + 3, bay.x0 + 1, bay.top + 16, BLUE[2]);
  cord(bay.x0 + 8, bay.top + 3, bay.x0 + 2, bay.top + 22, YELLOW[2]);
  cord(bay.x0 + 12, bay.top + 7, bay.x0 + 3, bay.top + 26, BLUE[3]);
  // A sticker on the frame's foot: an asset tag.
  for (let k = 0; k < 6; k++) r.set(bay.x0 + 18 + k, front - 3, k === 0 || k === 5 ? CHROME[2] : CHROME[1]);
  return { piece, lamps };
}

// ---------------------------------------------------------------- the engine

/**
 * The engine on its stand: a V8 for a racer, block in our blue, two banks of heads under red crinkle covers splayed
 * out from its valley, a round chrome air cleaner on the intake between them, a cast manifold down each flank, the timing cover and its pulleys to us with the belt round them. The stand: yellow steel, as the crane's, a
 * post at its back, two legs out to the front on casters, a drip pan under it. Width, depth (north to south), height.
 */
export const ENGINE = { w: 60, d: 32, h: 48 };
/** Where the pulleys' hubs are on the front face (x, z), and their radii: the crank, the water pump, the alternator. */
export const PULLEYS = [{ x: 30, z: 15, r: 5 }, { x: 30, z: 27, r: 3.5 }, { x: 44, z: 30, r: 3.5 }];
export function engine(): Piece {
  const { w, d, h } = ENGINE, cx = (w - 1) / 2;
  const Y0 = 6, Y1 = 27;
  /** The block's cross-section, front-on: oil pan, block, the banks splayed out at 45 degrees, the valley. */
  const section = (x: number, z: number): number => {
    const u = Math.abs(x - cx);
    // The sump.
    if (z >= 10 && z < 15 && u < 12) return 3;
    // The block, its skirt.
    if (z >= 15 && z < 27 && u < 15 - Math.max(0, z - 24)) return 0;
    // Each bank: a slab along the line from (11, 25) out to (22, 36), 9 thick across it; its cover on the outer end.
    const along = (u - 7 + (z - 25)) / Math.SQRT2, across = (u - 7 - (z - 25)) / Math.SQRT2;
    if (along >= 0 && along < 15 && Math.abs(across) < 4.6) return along > 10 ? 1 : 0;
    // The intake in the valley.
    if (z >= 25 && z < 33 && u < 7 - Math.max(0, z - 30)) return 2;
    return -1;
  };
  /** The air cleaner: a round chrome pan on the intake, its lid a step proud, a wing nut in the middle. */
  const AIR = { y: 16, r: 9 };
  const cleaner = (x: number, y: number, z: number) => z >= 33 && z < 38 && Math.hypot(x - cx, (y - AIR.y) * 1.15) < AIR.r - (z === 37 ? 1 : 0);
  const pulley = (x: number, z: number) => PULLEYS.findIndex(p => Math.hypot(x - p.x + 0.5, z - p.z + 0.5) < p.r);
  /** The belt round the three pulleys: their outlines' hull, a pixel wide. */
  const belt = (x: number, z: number) => {
    const [a, b, c] = PULLEYS;
    for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
      const dx = q.x - p.x, dz = q.z - p.z, len = Math.hypot(dx, dz), t = ((x + 0.5 - p.x) * dx + (z + 0.5 - p.z) * dz) / (len * len);
      if (t < 0 || t > 1) continue;
      const nx = -dz / len, nz = dx / len, off = (x + 0.5 - p.x) * nx + (z + 0.5 - p.z) * nz, rr = p.r + (q.r - p.r) * t;
      if (Math.abs(Math.abs(off) - rr - 0.6) < 0.6) return true;
    }
    return false;
  };
  /** A manifold down each flank: a cast log along it, and its collector bending down at the front to the floor's pipe. */
  const header = (x: number, y: number, z: number) => {
    const u = Math.abs(x - cx);
    if (y >= 8 && y < 25 && z >= 18 && z < 23 && u >= 18 && u < 22) return true;
    if (y >= 21 && y < 25 && z >= 8 && z < 18 && u >= 19 && u < 22) return true;
    return false;
  };
  return render({
    w, d, h,
    at: (x, y, z) => {
      // The drip pan on the floor, the stand's legs and casters, its post at the back.
      if (z === 0 && x >= 10 && x < w - 10 && y >= 4 && y < d - 1) return 10;
      if (z < 3 && (Math.abs(x - 9) < 1.5 || Math.abs(x - (w - 10)) < 1.5) && y >= 2 && y < d) return z === 0 && y >= d - 3 ? 12 : 11;
      if (z < 22 && Math.abs(x - cx) < 2 && y >= 1 && y < 4) return 11;
      if (z < 3 && y >= 1 && y < 4 && x >= 9 && x < w - 9) return 11;
      if (y >= Y0 && y < Y1) {
        const s = section(x, z);
        if (s >= 0) return s;
        if (header(x, y, z)) return 5;
      }
      if (cleaner(x, y, z)) return 4;
      // The timing cover over the front, and the pulleys standing out from it, the belt round them.
      if (y >= Y1 && y < Y1 + 2 && z >= 11 && z < 34 && Math.abs(x - cx) < 9 - (z > 30 ? (z - 30) * 2 : 0)) return 6;
      if (y >= Y1 + 2 && y < Y1 + 4) {
        if (belt(x, z)) return 8;
        const p = pulley(x, z);
        if (p >= 0) return 7;
      }
      // The alternator, on its bracket on the east.
      if (y >= Y1 - 4 && y < Y1 + 2 && Math.hypot(x - 44.5, z - 30.5) < 4.5) return 9;
      return -1;
    },
    colour: (m, x, y, z, top, e) => {
      switch (m) {
        case 0: {
          // Engine blue; freeze plugs on the block's flank.
          if (!top && (z === 20) && (Math.abs(Math.abs(x - cx) - 9) < 1)) return BLUE[1];
          return shade(BLUE, 3, top, e);
        }
        case 1: {
          // The covers: red crinkle paint, a chrome rib down each.
          const u = Math.abs(x - cx);
          if (top) return Math.abs(u - 19.5) < 1 ? CHROME[1] : e & LIP ? RED[0] : hash(x >> 1, y, 48) < 0.12 ? RED[2] : RED[1];
          return e & CREST ? RED[1] : shade(RED, 2, top, e);
        }
        case 2: return shade(CHROME, 2, top, e);
        case 3: return shade(IRON, 3, top, e);
        case 4: {
          // The cleaner's lid: a polished dome of rings, its rim lit, the wing nut dark in the middle.
          if (top) {
            const d = Math.hypot(x - cx, (y - 16) * 1.15);
            if (d < 1.3) return DARK[2];
            if (d < 2.4) return CHROME[3];
            return z === 37 ? (x < cx ? CHROME[0] : CHROME[1]) : CHROME[2];
          }
          return z === 33 ? CHROME[4] : x < cx - 3 ? CHROME[1] : x < cx + 4 ? CHROME[2] : CHROME[3];
        }
        case 5: return top ? (z % 2 ? BRONZE[2] : BRONZE[1]) : shade(BRONZE, 2, top, e);
        case 6: return top ? CHROME[2] : z === 33 ? CHROME[2] : CHROME[4];
        case 7: {
          const p = PULLEYS[pulley(x, z)], dd = Math.hypot(x - p.x + 0.5, z - p.z + 0.5);
          if (top) return CHROME[2];
          return dd < 1.2 ? CHROME[0] : dd > p.r - 1 ? CHROME[3] : x < p.x ? CHROME[1] : CHROME[2];
        }
        case 8: return top ? BLACK[0] : BLACK[1];
        case 9: return top ? CHROME[1] : (x + z) % 2 ? CHROME[3] : CHROME[4];
        case 10: {
          // The drip pan: a steel tray, its rim catching the light, a pool of oil gathered in the middle under the sump.
          if (!top) return IRON[4];
          if (x === 10 || y === 4) return IRON[1];
          if (x === w - 11 || y === d - 2) return IRON[4];
          const pool = Math.hypot((x - cx) / 9, (y - 17) / 6) + (valueNoise(x / 3, y / 3, 46) - 0.5) * 0.4;
          return pool < 0.7 ? (pool < 0.4 ? DARK[2] : DARK[1]) : IRON[3];
        }
        case 11: return shade(YELLOW, 2, top, e);
        case 12: return BLACK[2];
      }
      return -1;
    },
  });
}

// ---------------------------------------------------------------- against the walls

/** A rolling tool chest in red enamel: drawers under a top box with its lid, chrome pulls, casters. */
export const CHEST = { w: 28, d: 18, h: 42 };
export function toolChest(): Piece {
  const { w, d, h } = CHEST;
  const t = render({
    w, d, h,
    at: (x, y, z) => {
      if (z < 3) return (x < 4 || x >= w - 4) && (y < 4 || y >= d - 4) ? 2 : -1;
      if (z >= 30 && (y < 2 || y >= d - 1)) return z < h - 1 || y < 2 ? 0 : -1;
      if (z === 29) return 1;
      return 0;
    },
    colour: (m, x, y, z, top, e) => {
      if (m === 2) return BLACK[2];
      if (m === 1) return top ? CHROME[1] : CHROME[3];
      if (top) return e & LIP ? RED[0] : y < 2 ? RED[2] : RED[1];
      // Drawers, deeper toward the foot, each with a pull along its top; one left open a crack.
      const bands = [4, 10, 15, 19, 23, 26, 33, 37];
      const b = bands.findIndex((lo, k) => z >= lo && z < (bands[k + 1] ?? 41));
      if (b >= 0 && z === bands[b] + (b < 6 ? (b < 2 ? 4 : 2) : 2) && x > 3 && x < w - 4) return CHROME[x < 6 ? 1 : 2];
      if (bands.includes(z)) return RED[4];
      if (x === 0) return RED[1];
      if (x === w - 1 || z === 3) return RED[4];
      return RED[2];
    },
  });
  return t;
}

/** A steel drum, 55 gallons, its hoops round it, its lid with the bung, `ramp` its paint. */
export function drum(ramp: Ramp, seed: number): Piece {
  const w = 19, d = 15, h = 28, cx = (w - 1) / 2, cy = (d - 1) / 2;
  return render({
    w, d, h,
    at: (x, y) => (Math.hypot((x - cx) / (w / 2), (y - cy) / (d / 2)) <= 1 ? 0 : -1),
    colour: (_m, x, y, z, top, e) => {
      const u = (x - cx) / (w / 2);
      if (top) {
        const rim = Math.hypot((x - cx) / (w / 2), (y - cy) / (d / 2)) > 0.8;
        if (Math.hypot(x - cx - 4, y - cy + 1) < 1.5) return IRON[4];
        return rim ? at(ramp, 1) : at(ramp, 2);
      }
      const hoop = z === 9 || z === 18;
      const rust = valueNoise(x / 2, z / 4, seed) > 0.78;
      const band = u < -0.55 ? 1 : u < 0.2 ? 2 : u < 0.7 ? 3 : 4;
      if (hoop) return at(ramp, band - 1);
      if (rust && z < 12) return BRONZE[3];
      return at(ramp, band + (e & FOOT ? 1 : 0));
    },
  });
}

/** A mini fridge: off-white, a chrome handle, stickers on its door. */
export const FRIDGE = { w: 22, d: 20, h: 30 };
export function fridge(): Piece {
  const { w, d, h } = FRIDGE;
  return render({
    w, d, h,
    at: (x, y, z) => (z < 1 ? (x > 1 && x < w - 2 && y > 1 ? 1 : -1) : 0),
    colour: (m, x, y, z, top, e) => {
      if (m === 1) return DARK[3];
      if (top) return e & LIP ? 0xf4f2ee : y < 3 ? 0xc6c4c0 : 0xe2e0dc;
      if (z === h - 3) return 0xb4b2ae;
      if (x === w - 3 && z > 10 && z < 24) return CHROME[2];
      // Stickers: a blue one, a pink one, our gem.
      if (x >= 4 && x < 8 && z >= 16 && z < 20) return BLUE[2];
      if (x >= 9 && x < 12 && z >= 8 && z < 11) return GEM[3];
      if (Math.abs(x - 6) + Math.abs(z - 9) < 2) return GEM[4];
      return x === 0 ? 0xeeece8 : x === w - 1 ? 0xb4b2ae : 0xd8d6d2;
    },
  });
}

/** A pizza box, closed, a grease stain on its lid; 20 by 6. */
export function pizzaBox(): Raster {
  const r = new Raster(20, 7);
  for (let y = 0; y < 7; y++) for (let x = 0; x < 20; x++) {
    if (y >= 5) { r.set(x, y, x === 19 ? BENCH[4] : BENCH[3]); continue; }
    const grease = Math.hypot(x - 13, (y - 2) * 1.5) < 2.6;
    r.set(x, y, y === 4 ? BENCH[1] : grease ? BENCH[3] : x === 3 && y === 2 ? RED[2] : BENCH[1]);
  }
  return r;
}

/** A stack of three tyres, the top one a little off. */
export function tyres(): Piece {
  const w = 24, d = 18, h = 21, cx = (w - 1) / 2, cy = (d - 1) / 2;
  return render({
    w, d, h,
    at: (x, y, z) => {
      const off = z >= 14 ? 1.5 : 0, rr = Math.hypot((x - cx - off) / (w / 2 - 1), (y - cy) / (d / 2 - 1));
      return rr <= 1 && rr >= (z === 13 ? 0.5 : 0) ? 0 : -1;
    },
    colour: (_m, x, y, z, top, e) => {
      if (top) {
        // The top one still on its wheel: a steel rim, its hub and nuts.
        const off = z >= 14 ? 1.5 : 0, rr = Math.hypot((x - cx - off) / (w / 2 - 1), (y - cy) / (d / 2 - 1));
        if (z === h - 1 && rr < 0.62) return rr < 0.16 ? CHROME[4] : rr < 0.3 ? CHROME[2] : rr > 0.52 ? CHROME[3] : x < cx + off ? CHROME[1] : CHROME[2];
        return rr < 0.62 ? BLACK[5] : rr > 0.9 ? BLACK[0] : BLACK[1];
      }
      // Tread across each tyre's face, the seam between them dark.
      if (z % 7 === 0) return BLACK[4];
      return (x + (z % 7 < 4 ? 0 : 1)) % 3 === 0 ? BLACK[3] : e & EAST ? BLACK[3] : e & WEST ? BLACK[1] : BLACK[2];
    },
  });
}

/** A metal bin, crumpled paper over its rim. */
export function bin(): Piece {
  const w = 14, d = 12, h = 17, cx = (w - 1) / 2, cy = (d - 1) / 2;
  const t = render({
    w, d, h,
    at: (x, y, z) => (Math.hypot((x - cx) / (w / 2), (y - cy) / (d / 2)) <= 1 - (1 - z / h) * 0.12 ? (z === h - 1 ? 1 : 0) : -1),
    colour: (m, x, y, _z, top, e) => {
      if (m === 1 || top) return (x * 3 + y) % 5 < 2 ? 0xf6f3ea : (x + y) % 3 ? 0xdcd7cb : 0xc4bfb3;
      return (x % 3 === 0 ? CHROME[4] : e & EAST ? CHROME[4] : x < cx ? CHROME[2] : CHROME[3]);
    },
  });
  return t;
}

/** A jerrycan, red. */
export function jerrycan(): Piece {
  const w = 12, d = 7, h = 16;
  return render({
    w, d, h,
    at: (x, _y, z) => (z >= h - 3 ? (x >= 2 && x < 9 && (z < h - 1 || x === 2 || x === 8) ? 0 : x >= 9 && x < 11 && z < h - 1 ? 1 : -1) : 0),
    colour: (m, x, _y, z, top, e) => {
      if (m === 1) return CHROME[3];
      if (!top && Math.abs(x - z + 2) < 1 && z > 2 && z < 12) return RED[3];
      if (!top && Math.abs(x + z - 13) < 1 && z > 2 && z < 12) return RED[3];
      return shade(RED, 2, top, e);
    },
  });
}

// ---------------------------------------------------------------- painted

/**
 * The shop crane by the engine: two legs along the floor toward us on casters, a mast, a boom raised over the engine
 * with the ram under it, a chain hanging from the boom's hook. Its mast's foot at (`mast`, h - 1) and the hook's tip at
 * `hook`; the boom reaches `reach` east of the mast. `drop` the chain's length.
 */
export function crane(reach: number, rise: number, drop: number): { r: Raster; mast: number; hook: { x: number; y: number } } {
  const mastH = 54, legRun = 30, w = reach + 14, h = mastH + rise + legRun + 8, r = new Raster(w, h);
  const mast = 5, foot = h - 1 - legRun, top = foot - mastH;
  const steel = (x: number, y: number, k: number) => r.set(x, y, YELLOW[k]);
  // The legs: on the floor they run toward us, which on screen is straight down from the mast's foot; a caster at each end.
  for (let y = foot - 1; y < h - 2; y++) { steel(mast - 4, y, 2); steel(mast - 3, y, 3); steel(mast + 3, y, 2); steel(mast + 4, y, 3); }
  for (let x = mast - 4; x <= mast + 4; x++) { steel(x, foot - 2, 1); steel(x, foot - 1, 3); }
  for (const lx of [mast - 4, mast + 3]) for (const [dx, dy, c] of [[0, 0, BLACK[1]], [1, 0, BLACK[2]], [0, 1, BLACK[3]], [1, 1, BLACK[3]]] as const) r.set(lx + dx, h - 2 + dy, c);
  // The mast: square tube, lit on the west.
  for (let y = top; y < foot - 2; y++) { steel(mast - 1, y, 1); steel(mast, y, 2); steel(mast + 1, y, 3); }
  // The boom from the mast's top, rising toward the engine, a pixel per step along its run.
  const bx1 = mast + reach, by1 = top - rise;
  const n = Math.max(reach, rise);
  for (let s = 0; s <= n; s++) {
    const x = Math.round(mast + (reach * s) / n), y = Math.round(top - (rise * s) / n);
    steel(x, y - 1, 1); steel(x, y, 2); steel(x, y + 1, 4);
  }
  // Its pin at the mast, the ram from low on the mast up to the boom's middle: black, its rod chrome.
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) r.set(mast + dx, top + dy, CHROME[2]);
  const rx0 = mast + 1, ry0 = foot - 18, rx1 = mast + Math.round(reach * 0.45), ry1 = top - Math.round(rise * 0.45) + 2;
  const m = Math.max(Math.abs(rx1 - rx0), Math.abs(ry1 - ry0));
  for (let s = 0; s <= m; s++) {
    const t = s / m, x = Math.round(rx0 + (rx1 - rx0) * t), y = Math.round(ry0 + (ry1 - ry0) * t);
    r.set(x, y, t < 0.55 ? BLACK[2] : CHROME[2]); r.set(x + 1, y, t < 0.55 ? BLACK[3] : CHROME[3]);
  }
  // The pump's handle by the mast.
  for (let k = 0; k < 10; k++) r.set(mast - 2 - Math.floor(k / 2), ry0 - 2 - k, CHROME[3]);
  // The chain from the boom's end: links two pixels long, alternating, a hook at its foot.
  for (let k = 0; k < drop; k++) r.set(bx1, by1 + 2 + k, (k >> 1) % 2 ? CHROME[3] : CHROME[1]);
  const hy = by1 + 2 + drop;
  // The hook: its shank, the bend and the point turned up to the west.
  for (const [dx, dy] of [[0, 0], [0, 1], [0, 2], [0, 3], [-1, 4], [-2, 3]] as const) r.set(bx1 + dx, hy + dy, CHROME[2]);
  return { r, mast, hook: { x: bx1, y: hy + 4 } };
}

/** An office chair rolled back from the desks, turned a little: a black seat and back on a five-star base. */
/** The chair's fabric, palest first. */
const NAVY = [0x66718a, 0x525c74, 0x434b60, 0x343a4c, 0x252a38];
export function officeChair(): Raster {
  const r = new Raster(20, 30);
  // The back, a rounded rectangle, its top lit.
  for (let y = 0; y < 13; y++) for (let x = 4; x < 16; x++) {
    if ((y === 0 || y === 12) && (x === 4 || x === 15)) continue;
    r.set(x, y, y === 0 ? NAVY[0] : x === 4 ? NAVY[1] : x === 15 ? NAVY[3] : y > 9 ? NAVY[3] : NAVY[2]);
  }
  // A tear in it, yellow foam.
  r.set(12, 4, YELLOW[1]); r.set(12, 5, YELLOW[2]); r.set(13, 5, YELLOW[1]);
  for (let y = 13; y < 16; y++) r.set(10, y, CHROME[3]);
  // The seat, seen from above and in front.
  for (let y = 16; y < 22; y++) for (let x = 2; x < 18; x++) {
    if ((y === 16 || y === 21) && (x === 2 || x === 17)) continue;
    r.set(x, y, y < 19 ? (y === 16 ? NAVY[0] : NAVY[1]) : y === 21 ? NAVY[4] : NAVY[2]);
  }
  for (let y = 22; y < 26; y++) { r.set(9, y, CHROME[2]); r.set(10, y, CHROME[4]); }
  // The base's five arms and their castors.
  for (const [x1, y1] of [[1, 27], [5, 29], [15, 29], [19, 27], [10, 28]]) {
    const n = Math.max(Math.abs(x1 - 10), Math.abs(y1 - 26));
    for (let s = 0; s <= n; s++) r.set(Math.round(10 + ((x1 - 10) * s) / n), Math.round(26 + ((y1 - 26) * s) / n), BLACK[2]);
    r.set(x1, y1, BLACK[4]);
  }
  return r;
}

/** A broom leaning on the wall, its bristles splayed. */
export function broom(): Raster {
  const r = new Raster(12, 52);
  for (let k = 0; k < 42; k++) { const x = Math.round(9 - k * 0.12); r.set(x, k, BENCH[k < 2 ? 3 : 2]); r.set(x + 1, k, BENCH[4]); }
  for (let y = 42; y < 52; y++) for (let x = 0; x < 10; x++) {
    const spread = (y - 42) / 10, cxb = 4.5;
    if (Math.abs(x - cxb) > 2 + spread * 3) continue;
    r.set(x, y, y < 44 ? RED[3] : (x + y) % 2 ? YELLOW[3] : YELLOW[2]);
  }
  return r;
}

/** A pendant lamp: a green enamel shade, white inside, its bulb, the cord's grip. Glow: the bulb and the shade's lip. */
export function pendant(): { r: Raster; glow: { x: number; y: number }[]; w: number } {
  // A barn shade of green enamel, 25 across: its cap and cord grip, a dome flaring to a wide rim whose underside
  // the bulb lights, the bulb hanging just under it. The enamel catches a streak of light on its west.
  const w = 25, r = new Raster(w, 15), glow: { x: number; y: number }[] = [], c = 12;
  r.set(c, 0, BLACK[2]); r.set(c, 1, CHROME[3]); r.set(c - 1, 2, CHROME[2]); r.set(c, 2, CHROME[3]); r.set(c + 1, 2, CHROME[4]);
  const HALF = [2, 3, 4, 4, 5, 6, 7, 9, 11, 12];
  HALF.forEach((half, k) => {
    const y = 3 + k;
    for (let x = c - half; x <= c + half; x++) {
      const u = (x - c) / half, rim = k === HALF.length - 1;
      if (rim) { r.set(x, y, x === c - half || x === c + half ? GREEN[2] : Math.abs(x - c) > half - 3 ? 0xffeeb8 : 0xfffcef); glow.push({ x, y }); continue; }
      r.set(x, y, k === 0 ? GREEN[3] : u < -0.55 ? GREEN[3] : u < -0.3 ? GREEN[4] : u < 0.3 ? GREEN[2] : u < 0.75 ? GREEN[1] : GREEN[0]);
    }
  });
  // The bulb under the rim.
  for (const [x, y, k] of [[c - 1, 13, 0xfff4cc], [c, 13, 0xffffff], [c + 1, 13, 0xfff4cc], [c, 14, 0xffe7a0]] as const) { r.set(x, y, k); glow.push({ x, y }); }
  return { r, glow, w };
}

/** Cardboard boxes stacked, one taped, one with its flaps open. */
export function boxes(): Raster {
  const r = new Raster(26, 30);
  const box = (x0: number, y0: number, bw: number, bh: number, dd: number, open: boolean) => {
    for (let v = 0; v < dd; v++) for (let u = 0; u < bw; u++) r.set(x0 + u, y0 + v, open && v < 2 ? BENCH[5] : v === dd - 1 ? BENCH[0] : BENCH[1]);
    for (let v = 0; v < bh; v++) for (let u = 0; u < bw; u++) r.set(x0 + u, y0 + dd + v, u === 0 ? BENCH[1] : u === bw - 1 ? BENCH[4] : v === 3 && u > 2 && u < bw - 3 ? 0xc2b28f : BENCH[2]);
    if (!open) for (let v = 0; v < dd; v++) r.set(x0 + Math.floor(bw / 2), y0 + v, 0xd8c89e);
    if (open) { for (let u = 2; u < 6; u++) r.set(x0 + u - 2, y0 - 1 - Math.floor(u / 2), BENCH[1]); }
  };
  box(0, 14, 26, 10, 6, false);
  box(3, 2, 18, 8, 5, true);
  // Through the open flaps: cable, a coil of it.
  for (let u = 6; u < 16; u++) r.set(3 + u, 3, (u % 3) ? BLUE[3] : BLUE[2]);
  return r;
}

/**
 * A light fixture on the wall, aimed down: a dark steel trapezoid shade, narrow at its top where a short arm holds it
 * out from the wall, open and lit along its wide underside. 19 by 9; the lit underside's pixels in `glow`.
 */
export function fixture(): { r: Raster; glow: { x: number; y: number }[] } {
  const w = 19, r = new Raster(w, 9), glow: { x: number; y: number }[] = [], c = 9;
  // The arm from the wall, its plate.
  for (let x = c - 2; x <= c + 2; x++) r.set(x, 0, x === c - 2 ? CHROME[3] : CHROME[4]);
  r.set(c, 1, CHROME[3]); r.set(c, 2, CHROME[3]);
  // The shade: a trapezoid widening down, lit along its west, its lip a step paler.
  for (let y = 3; y < 8; y++) {
    const half = 4 + (y - 3) + (y > 5 ? 1 : 0);
    for (let x = c - half; x <= c + half; x++) {
      const u = (x - c) / half;
      r.set(x, y, y === 7 ? (Math.abs(u) > 0.9 ? BLACK[0] : BLACK[1]) : u < -0.55 ? BLACK[0] : u < 0.4 ? BLACK[2] : BLACK[3]);
    }
  }
  // Its open underside, the tube's warm light.
  for (let x = c - 7; x <= c + 7; x++) { r.set(x, 8, Math.abs(x - c) > 5 ? 0xffe9a8 : 0xfff6d0); glow.push({ x, y: 8 }); }
  return { r, glow };
}
