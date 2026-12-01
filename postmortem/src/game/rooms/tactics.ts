import { Container, Graphics, Sprite, Text } from 'pixi.js';
import { B } from '../foliage';
import { Banner } from '../minigame/hud';
import type { MinigameInfo } from '../minigame/types';
import { Tile, World, type Entity } from '../world';
import type { MinigameFrame, RoomContext, RoomScene } from './index';
import { PUZZLE } from '../tactics/puzzle';
import {
  abilityText, actor, aiTurn, apply, describe, dist, endTurn, legal, makeBoard, range, spec, start, SPECS,
  ABILITY_RANGE, type Action, type Ev, type State,
} from '../tactics/rules';

/**
 * The Tactics Table (an MVP, placeholder art): a turn-based puzzle on a tabletop board under the game's rules
 * (`tactics/rules.ts`), the one puzzle in `tactics/puzzle.ts`. E at the table steps up to it; then the board takes the
 * pointer. Click one of ours to see its reach; on its turn, click a green tile to walk, a red foe to attack, an
 * ability's button (then its target), and End Turn. Undo takes back this turn's actions; Restart starts again.
 * Hovering a piece names its stats. The enemy's turns play out one action at a time. A win shows the arcade's
 * banner; a loss, its game-over overlay. Restart (the button, or the overlay's) is the arcade's restart.
 */

/** The cabinet's card. */
export const info: MinigameInfo = {
  id: 'tactics',
  title: 'Tactics Table',
  intro: [
    "A turn-based puzzle under the game's rules. Step up to the table and press E.",
    'Click one of ours to see its reach, then walk, attack or cast, and end the turn.',
    'Beat all of theirs within the rounds you have.',
  ],
};

const b = makeBoard(PUZZLE);
/** The room, in tiles. */
const W = 19, H = 14;
/** The board's cell, in world pixels, and its top-left corner. */
const C = B;
const OX = 3 * B, OY = 2.5 * B;
/** The side panel, right of the board. */
const PX0 = OX + b.w * C + 0.5 * B, PW = 5.5 * B;
const TABLE = { x0: OX - 0.6 * B, y0: OY - 0.8 * B, x1: PX0 + PW + 0.4 * B, y1: OY + b.h * C + 0.6 * B };
const FRAME: MinigameFrame = {
  show: { x0: TABLE.x0 - 0.3 * B, y0: TABLE.y0 - 0.3 * B, x1: TABLE.x1 + 0.3 * B, y1: TABLE.y1 + 0.5 * B },
  fill: { x0: TABLE.x0 - 0.8 * B, y0: TABLE.y0 - 0.8 * B, x1: TABLE.x1 + 0.8 * B, y1: TABLE.y1 + 1.2 * B },
};
/** Seconds between the enemy's actions as they play out. */
const BEAT = 0.5;
const OURS = 0x4aa3ff, THEIRS = 0xff5a4a;

export function tacticsWorld(): World {
  const w = new World(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) w.set(x, y, x === 0 || y === 0 || x === W - 1 || y === H - 1 ? Tile.Wall : Tile.Ground);
  for (let x = 8; x < 11; x++) w.set(x, H - 1, Tile.Ground);
  w.exits.push({ x0: 8, y0: H - 1, width: 3, height: 1 });
  // The table's footprint: whole tiles under it.
  const tx0 = Math.floor(TABLE.x0 / B), ty0 = Math.floor(TABLE.y0 / B), tx1 = Math.ceil(TABLE.x1 / B), ty1 = Math.ceil(TABLE.y1 / B);
  w.add({ sprite: 'tactics-table', x: tx0, y: ty0, w: tx1 - tx0, h: ty1 - ty0, label: 'Tactics Table', lines: ['A board, set for a fight.'] });
  w.start = { x: 9, y: H - 2 };
  return w;
}

const label = (size: number, fill = 0xf2eefc) => new Text({ text: '', resolution: 3, style: { fontFamily: 'Silkscreen', fontSize: size, fill, stroke: { color: 0x14101c, width: 3 } } });

interface Button { id: string; x: number; y: number; w: number; h: number; g: Graphics; t: Text; on: boolean }
interface Piece { c: Container; s: Sprite; hp: Text; badge: Text; x: number; y: number; flash: number; alpha: number }

export function buildTactics(ctx: RoomContext): RoomScene {
  // ------------------------------------------------ the room and the table
  const floor = new Graphics();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const wall = ctx.world.isWall(x, y);
    floor.rect(x * B, y * B, B, B).fill(wall ? 0x2c2836 : (x + y) % 2 ? 0x4a4458 : 0x443e52);
  }
  floor.rect(TABLE.x0 + 6, TABLE.y0 + 10, TABLE.x1 - TABLE.x0, TABLE.y1 - TABLE.y0).fill({ color: 0x000000, alpha: 0.3 });
  floor.rect(TABLE.x0, TABLE.y0, TABLE.x1 - TABLE.x0, TABLE.y1 - TABLE.y0).fill(0x6b4a2e);
  floor.rect(TABLE.x0 + 6, TABLE.y0 + 6, TABLE.x1 - TABLE.x0 - 12, TABLE.y1 - TABLE.y0 - 12).fill(0x7d5835);
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const c = b.rows[y][x], px = OX + x * C, py = OY + y * C;
    if (c === '#') { floor.rect(px, py, C, C).fill(0x3a3448); floor.rect(px, py, C, C * 0.3).fill(0x5a5270); }
    else if (c === 'O') { floor.rect(px, py, C, C).fill(0x9a95a8); floor.rect(px + 3, py + 3, C - 6, C - 6).fill(0x07050c); }
    else floor.rect(px, py, C, C).fill((x + y) % 2 ? 0xb9b4c6 : 0xaea9bc);
  }
  floor.rect(PX0, OY, PW, b.h * C).fill({ color: 0x1c1826, alpha: 0.85 });
  ctx.ground.addChild(floor);

  const marks = new Graphics(), pieces = new Container(), fx = new Container(), panel = new Container();
  ctx.over.addChild(marks, pieces, fx, panel);

  // ------------------------------------------------ the pieces
  const scale = (C / 40) * 0.95;
  const centre = (x: number, y: number) => ({ x: OX + (x + 0.5) * C, y: OY + (y + 0.5) * C });
  const bodies: Piece[] = b.puzzle.units.map(u => {
    const sp = SPECS[u.k], f = ctx.atlases.sprite('characters', sp.sprite, 0), c = new Container(), s = new Sprite(f.texture);
    s.anchor.set(f.anchorX / f.width, f.anchorY / f.height);
    // The big ones (Varg) down to about a cell and a half tall.
    const k = Math.min(scale, (1.5 * C) / f.anchorY);
    s.scale.set(u.team ? -k : k, k);
    s.y = 0.28 * C;
    const ring = new Graphics().ellipse(0, 0.28 * C, 0.36 * C, 0.14 * C).fill({ color: u.team ? THEIRS : OURS, alpha: 0.55 });
    const hp = label(11), badge = label(10, 0xffe27a);
    hp.anchor.set(0.5, 0); hp.y = 0.3 * C;
    badge.anchor.set(0.5, 1); badge.y = -0.42 * C;
    c.addChild(ring, s, hp, badge);
    pieces.addChild(c);
    const p = centre(u.x, u.y);
    return { c, s, hp, badge, x: p.x, y: p.y, flash: 0, alpha: 1 };
  });

  // ------------------------------------------------ the panel
  const title = label(15), turnText = label(12, 0xffe27a), logText = label(9, 0xd8d2e8);
  title.position.set(PX0 + 12, OY + 10);
  turnText.position.set(PX0 + 12, OY + 32);
  logText.position.set(PX0 + 12, OY + 4 * C - 6);
  logText.style.wordWrap = true;
  logText.style.wordWrapWidth = PW - 24;
  logText.style.lineHeight = 13;
  panel.addChild(title, turnText, logText);
  const buttons: Button[] = [];
  const button = (id: string, x: number, y: number, w: number, h: number) => {
    const g = new Graphics(), t = label(11);
    t.anchor.set(0.5);
    t.position.set(x + w / 2, y + h / 2);
    panel.addChild(g, t);
    const bt: Button = { id, x, y, w, h, g, t, on: false };
    buttons.push(bt);
    return bt;
  };
  const bw = (PW - 36) / 2, row = (k: number) => OY + 58 + k * 40;
  const ab0 = button('ab0', PX0 + 12, row(0), bw, 30), ab1 = button('ab1', PX0 + 24 + bw, row(0), bw, 30);
  const endB = button('end', PX0 + 12, row(1), PW - 24, 30);
  const undoB = button('undo', PX0 + 12, row(2), bw, 30), restartB = button('restart', PX0 + 24 + bw, row(2), bw, 30);
  undoB.t.text = 'Undo'; restartB.t.text = 'Restart'; endB.t.text = 'End Turn';
  const banner = new Banner();
  /** The result has gone to the arcade (once a run). */
  let reported = false;

  // ------------------------------------------------ play
  let s: State = start(b), undo: State[] = [], sel = -1, aim: 0 | 1 | null = null, hoverTile: { x: number; y: number } | null = null;
  let log: string[] = [];
  /** The enemy's turn playing out: its actions left, and when the next lands. */
  let playing: { acts: Action[]; at: number; from: State } | null = null, engaged = false, hoverBtn = '';
  const mine = () => !s.over && !playing && s.units[actor(b, s)].team === 0;

  const say = (line: string) => { log.push(line); if (log.length > 7) log = log.slice(-7); };
  const events = (ev: Ev[]) => {
    for (const e of ev) {
      if (e.t === 'hit') { bodies[e.u].flash = 1; float(e.u, `-${Math.round(e.dmg + e.absorbed)}`, e.absorbed && !e.dmg ? 0x8fd0ff : 0xff6a5a); }
      else if (e.t === 'stun') float(e.u, 'STUN', 0xffe27a);
      else if (e.t === 'lost') { float(e.u, 'STUNNED', 0xffe27a); say(`${SPECS[s.units[e.u].k].name} loses a turn`); }
      else if (e.t === 'shield') float(e.u, `+${Math.round(e.amt)} SHIELD`, 0x8fd0ff);
      else if (e.t === 'heal') float(e.u, `+${Math.round(e.amt)}`, 0x7dff9a);
      else if (e.t === 'die') say(`${SPECS[s.units[e.u].k].name} dies`);
    }
  };
  const floats: { t: Text; age: number }[] = [];
  const float = (u: number, text: string, color: number) => {
    const t = label(13, color), p = bodies[u];
    t.text = text;
    t.anchor.set(0.5, 1);
    t.position.set(p.x, p.y - 0.5 * C - floats.filter(f => f.age < 0.3).length * 12);
    fx.addChild(t);
    floats.push({ t, age: 0 });
  };

  /** The turn passes: on to the next champion, and the enemy's turn starts playing out. */
  const next = (st: State) => {
    if (!st.over) { s = endTurn(b, st); events(s.ev); }
    undo = [];
    aim = null;
    if (!s.over && s.units[actor(b, s)].team === 1) {
      const t = aiTurn(b, s);
      playing = { acts: [...t.acts], at: ctx.time() + BEAT, from: s };
      if (!t.acts.length) say(describe(b, s, []));
    } else if (!s.over) sel = actor(b, s);
    show();
  };
  const act = (a: Action) => {
    if (!mine()) return false;
    const ok = legal(b, s).some(l => JSON.stringify(l) === JSON.stringify(a));
    if (!ok) return false;
    undo.push(s);
    s = apply(b, s, a);
    events(s.ev);
    say(describe(b, undo[undo.length - 1], [a]));
    aim = null;
    if (s.over) next(s);
    show();
    return true;
  };
  const end = () => { if (mine()) { say(`${SPECS[s.units[actor(b, s)].k].name} ends the turn`); next(s); } };
  const restart = () => {
    s = start(b); undo = []; aim = null; playing = null; log = []; reported = false;
    for (const f of floats) f.t.destroy();
    floats.length = 0;
    sel = actor(b, s);
    for (const [i, u] of s.units.entries()) { const p = centre(u.x, u.y); bodies[i].x = p.x; bodies[i].y = p.y; bodies[i].alpha = 1; }
    show();
  };
  const takeBack = () => {
    const prev = undo.pop();
    if (!prev || !mine()) return;
    s = prev; aim = null;
    say('(undone)');
    show();
  };

  // ------------------------------------------------ drawing
  const cellAt = (wx: number, wy: number) => {
    const x = Math.floor((wx - OX) / C), y = Math.floor((wy - OY) / C);
    return x >= 0 && y >= 0 && x < b.w && y < b.h ? { x, y } : null;
  };
  const unitAt = (x: number, y: number) => s.units.findIndex(u => !u.dead && u.x === x && u.y === y);
  const fillCell = (x: number, y: number, color: number, alpha: number) => marks.rect(OX + x * C + 2, OY + y * C + 2, C - 4, C - 4).fill({ color, alpha });
  const ringCell = (x: number, y: number, color: number, w = 3) => marks.rect(OX + x * C + 2, OY + y * C + 2, C - 4, C - 4).stroke({ color, width: w });
  const within = (u: { x: number; y: number }, r: number, f: (x: number, y: number) => void) => {
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (Math.max(Math.abs(x - u.x), Math.abs(y - u.y)) <= r && b.rows[y][x] !== '#') f(x, y);
  };

  function show() {
    marks.clear();
    const me = s.over ? -1 : actor(b, s), acting = mine();
    const L = acting ? legal(b, s) : [];
    // The selected piece's reach: where it can walk and what it can hit.
    const u = sel >= 0 && !s.units[sel].dead && !s.over ? s.units[sel] : null;
    if (u && aim === null) {
      within(u, ABILITY_RANGE, (x, y) => fillCell(x, y, 0xffa040, 0.08));
      within(u, range(u), (x, y) => fillCell(x, y, 0xff3030, 0.16));
      if (sel === me && acting) {
        for (const a of L) if (a.t === 'walk') fillCell(a.x, a.y, 0x30ff70, 0.38);
        for (const a of L) if (a.t === 'atk') ringCell(s.units[a.u].x, s.units[a.u].y, 0xff3030, 4);
      } else {
        // Not its turn (or a foe's): where it could walk, faintly.
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && b.rows[u.y + dy]?.[u.x + dx] === '.' && unitAt(u.x + dx, u.y + dy) < 0) fillCell(u.x + dx, u.y + dy, 0x30ff70, 0.18);
      }
    }
    // Aiming an ability: its targets.
    if (acting && aim !== null) {
      const ab = spec(s.units[me]).abilities[aim];
      within(s.units[me], ABILITY_RANGE, (x, y) => fillCell(x, y, 0xffa040, 0.12));
      for (const a of L) if (a.t === 'cast' && a.slot === aim) {
        if (a.u !== undefined) ringCell(s.units[a.u].x, s.units[a.u].y, 0xffa040, 4);
        else if (ab.t === 'dash') fillCell(a.x!, a.y!, 0x40a0ff, 0.45);
      }
      if (ab.t === 'ground' && hoverTile && dist(hoverTile, s.units[me]) <= ABILITY_RANGE)
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const x = hoverTile.x + dx, y = hoverTile.y + dy; if (x >= 0 && y >= 0 && x < b.w && y < b.h) fillCell(x, y, 0xffa040, 0.4); }
    }
    if (me >= 0) ringCell(s.units[me].x, s.units[me].y, 0xffe27a, 3);
    if (sel >= 0 && sel !== me && !s.units[sel].dead) ringCell(s.units[sel].x, s.units[sel].y, 0xffffff, 2);

    // Pieces.
    s.units.forEach((v, i) => {
      const p = bodies[i];
      p.hp.text = v.dead ? '' : `${Math.ceil(v.hp)}${v.sh > 0 ? `+${Math.round(v.sh)}` : ''}`;
      p.hp.style.fill = v.team ? 0xffb0a8 : 0xb0d8ff;
      p.badge.text = v.dead ? '' : v.stun ? 'STUNNED' : '';
    });

    // Panel.
    title.text = s.over === 'win' ? 'VICTORY' : s.over === 'lose' ? 'DEFEAT' : `ROUND ${s.round} OF ${b.puzzle.rounds}`;
    turnText.text = s.over ? (s.over === 'win' ? 'All foes down' : s.round > b.puzzle.rounds ? 'Out of rounds' : 'All of ours down') : `${SPECS[s.units[me].k].name.toUpperCase()}'S TURN${s.units[me].team ? '' : ' (YOURS)'}`;
    const k = me >= 0 ? s.units[me] : null;
    [ab0, ab1].forEach((bt, slot) => {
      const ok = acting && L.some(a => a.t === 'cast' && a.slot === slot);
      bt.t.text = k && k.team === 0 ? SPECS[k.k].labels[slot] + (k.cd[slot] > 0 ? ' (used)' : '') : '-';
      paintButton(bt, ok, aim === slot);
    });
    paintButton(endB, acting, false);
    paintButton(undoB, acting && undo.length > 0, false);
    paintButton(restartB, true, false);
    logText.text = log.join('\n');
    banner.set(s.over === 'win' ? 'VICTORY' : null);
    if (s.over && !reported) {
      reported = true;
      if (s.over === 'win') ctx.arcade.win(1);
      else ctx.arcade.fail('Defeat', turnText.text);
    }
  }
  function paintButton(bt: Button, on: boolean, lit: boolean) {
    bt.on = on;
    bt.g.clear();
    bt.g.rect(bt.x, bt.y, bt.w, bt.h).fill(lit ? 0xb07a20 : on ? (hoverBtn === bt.id ? 0x4a5a8a : 0x34405f) : 0x2a2632);
    bt.g.rect(bt.x, bt.y, bt.w, bt.h).stroke({ color: on ? 0x9ab0e8 : 0x4a4458, width: 2 });
    bt.t.alpha = on ? 1 : 0.45;
  }

  /** What the pointer is over, named in the corner. */
  const describeUnit = (i: number) => {
    const u = s.units[i], sp = SPECS[u.k];
    const abil = sp.labels.map((l, slot) => `${l}${u.cd[slot] ? ' (used)' : ''}`).join(', ');
    return `${sp.name}${u.team ? ' (foe)' : ''}: ${Math.ceil(u.hp)}/${u.max} HP${u.sh ? ` +${Math.round(u.sh)} shield` : ''} · Str ${sp.strength} · Focus ${sp.focus} · ${sp.ranged ? 'ranged 3' : 'melee 1'} · ${abil}${sp.passive ? ` · ${sp.passive}` : ''}${u.stun ? ' · STUNNED' : ''}`;
  };
  const hover = (wx: number, wy: number) => {
    hoverTile = cellAt(wx, wy);
    const bt = buttons.find(bt => wx >= bt.x && wx < bt.x + bt.w && wy >= bt.y && wy < bt.y + bt.h);
    hoverBtn = bt?.id ?? '';
    let text: string | null = null;
    if (bt && (bt.id === 'ab0' || bt.id === 'ab1') && !s.over) {
      const k = s.units[actor(b, s)], slot = bt.id === 'ab0' ? 0 : 1;
      if (k.team === 0) text = `${SPECS[k.k].labels[slot]}: ${abilityText(k.k, slot)}`;
    } else if (hoverTile) {
      const i = unitAt(hoverTile.x, hoverTile.y);
      if (i >= 0) text = describeUnit(i);
      else if (b.rows[hoverTile.y][hoverTile.x] === 'O') text = 'Hole: no walking; a dash may cross it';
    }
    ctx.hint(text);
    show();
  };
  const press = (wx: number, wy: number, button: number) => {
    if (button === 2) { aim = null; show(); return; }
    const bt = buttons.find(bt => wx >= bt.x && wx < bt.x + bt.w && wy >= bt.y && wy < bt.y + bt.h);
    if (bt) {
      if (bt.id === 'restart') return ctx.arcade.restart();
      if (!bt.on) return;
      if (bt.id === 'end') return end();
      if (bt.id === 'undo') return takeBack();
      const slot = bt.id === 'ab0' ? 0 : 1, me = actor(b, s), ab = spec(s.units[me]).abilities[slot];
      // Self-cast abilities go at once; the rest wait for a target.
      if (ab.t === 'reset' || ab.t === 'shield') { act({ t: 'cast', slot }); return; }
      aim = aim === slot ? null : slot;
      show();
      return;
    }
    const c = cellAt(wx, wy);
    if (!c) return;
    const i = unitAt(c.x, c.y);
    if (mine()) {
      const me = actor(b, s), L = legal(b, s);
      if (aim !== null) {
        const a = L.find(a => a.t === 'cast' && a.slot === aim && (a.u !== undefined ? a.u === i : spec(s.units[me]).abilities[aim!].t === 'ground' ? false : a.x === c.x && a.y === c.y));
        const ab = spec(s.units[me]).abilities[aim];
        if (a) { act(a); return; }
        if (ab.t === 'ground' && dist(c, s.units[me]) <= ABILITY_RANGE) { act({ t: 'cast', slot: aim, x: c.x, y: c.y }) || groundAny(aim, c); return; }
        aim = null; show();
        return;
      }
      if (sel === me) {
        if (i >= 0 && s.units[i].team === 1 && L.some(a => a.t === 'atk' && a.u === i)) { act({ t: 'atk', u: i }); return; }
        if (i < 0 && L.some(a => a.t === 'walk' && a.x === c.x && a.y === c.y)) { act({ t: 'walk', x: c.x, y: c.y }); return; }
      }
    }
    sel = i >= 0 ? i : mine() ? actor(b, s) : -1;
    show();
  };
  /** A ground spell may go on any tile in range: the engine offers one tile per set of foes hit, so apply it directly. */
  const groundAny = (slot: 0 | 1, c: { x: number; y: number }) => {
    if (!mine()) return;
    undo.push(s);
    s = apply(b, s, { t: 'cast', slot, x: c.x, y: c.y });
    events(s.ev);
    say(describe(b, undo[undo.length - 1], [{ t: 'cast', slot, x: c.x, y: c.y }]));
    aim = null;
    if (s.over) next(s);
    show();
  };
  restart();

  const scene: RoomScene & { tactics: unknown } = {
    entry: { x: 9, y: H - 2, facing: 1 },
    camera: {
      hold: { x0: (W / 2) * B, y0: (H / 2) * B, x1: (W / 2) * B, y1: (H / 2) * B },
      margin: 2 * B,
      bounds: { x0: -B, y0: -B, x1: (W + 1) * B, y1: (H + 1) * B },
    },
    minigame: {
      combat: false,
      start() { restart(); },
      stop() { banner.set(null); },
    },
    use(e: Entity) {
      if (e.sprite !== 'tactics-table') return false;
      engaged = true;
      ctx.engage(true);
      show();
      return true;
    },
    pointer(kind, x, y, button) {
      if (!engaged) return;
      if (kind === 'down') { press(x, y, button); hover(x, y); }
      else if (kind === 'move') hover(x, y);
    },
    leave() {
      if (!engaged) return;
      engaged = false;
      ctx.engage(false);
    },
    leaveLabel: 'Leave Table',
    frame: () => (engaged ? FRAME : null),
    update({ dt }) {
      // The enemy's turn: an action a beat.
      if (playing && ctx.time() >= playing.at) {
        const a = playing.acts.shift();
        if (a) {
          const from = s;
          s = apply(b, s, a);
          say(describe(b, from, [a]));
          events(s.ev);
          playing.at = ctx.time() + BEAT;
          show();
        }
        if (!a || s.over) { playing = null; next(s); }
      }
      for (const [i, u] of s.units.entries()) {
        const p = bodies[i], to = centre(u.x, u.y), k = 1 - Math.exp(-dt * 12);
        p.x += (to.x - p.x) * k; p.y += (to.y - p.y) * k;
        p.alpha += ((u.dead ? 0 : 1) - p.alpha) * (1 - Math.exp(-dt * 5));
        p.flash = Math.max(0, p.flash - dt * 3);
        p.c.position.set(p.x, p.y);
        p.c.alpha = p.alpha;
        p.s.tint = p.flash > 0.5 ? 0xff7070 : 0xffffff;
      }
      for (const f of floats) { f.age += dt; f.t.y -= dt * 30; f.t.alpha = Math.max(0, 1 - f.age / 1.2); }
      while (floats.length && floats[0].age > 1.2) floats.shift()!.t.destroy();
    },
    /** Dev hooks: act, end the turn, restart, and read the game. */
    tactics: {
      act: (a: Action) => act(a),
      end,
      restart,
      engaged: () => engaged,
      status: () => ({ over: s.over, round: s.round, actor: s.over ? null : SPECS[s.units[actor(b, s)].k].name, mine: mine(), busy: !!playing, hp: s.units.map(u => (u.dead ? 0 : Math.ceil(u.hp))), pos: s.units.map(u => ({ x: u.x, y: u.y })) }),
      /** A piece's screen-independent centre, in world pixels: for clicking it in a test. */
      cell: (x: number, y: number) => centre(x, y),
      button: (id: string) => { const bt = buttons.find(bt => bt.id === id)!; return { x: bt.x + bt.w / 2, y: bt.y + bt.h / 2 }; },
    },
  };
  return scene;
}
