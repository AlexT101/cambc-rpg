import { Container, Graphics, Sprite, Text } from 'pixi.js';
import { ROW } from '../abilities';
import { B } from '../foliage';
import { Banner } from '../../ui/minigame-hud';
import type { MinigameInfo } from '../minigame/types';
import { PUZZLES } from '../tactics/puzzle';
import {
  abilityText, actor, aiTurn, apply, dist, endTurn, legal, makeBoard, orderOf, range, spec, start, SPECS,
  ABILITY_RANGE, type Action, type Board, type Ev, type State,
} from '../tactics/rules';
import { TacticsHud, type Act, type Card, type Chip, type View } from '../../ui/tactics-hud';
import { Tile, World } from '../world';
import type { MinigameFrame, RoomContext, RoomScene } from './index';
import { keyOf } from '../../keys';

/**
 * The Tactics Table: a turn-based puzzle under the game's rules (`tactics/rules.ts`), one puzzle a level
 * (`tactics/puzzle.ts`). The room is the board: the player is at it from the start, its body hidden under it, and the
 * board takes the pointer. The HUD (`ui/tactics-hud.ts`) shows the turns left, the turn order, the acting champion's
 * actions, the card of the piece under the pointer and a log.
 *
 * On one of our turns, a click on a green tile walks and a click on a ringed foe attacks; an action's button (or its
 * key) picks walk, attack or a spell, then its target. Hovering a target shows the health it would leave. Reset is
 * the arcade's restart. The enemy's turns play out one action a beat, chosen by `aiTurn`.
 */

/** The cabinet's card (`blurb`) and the rules shown on coming in. */
export const info: MinigameInfo = {
  id: 'tactics',
  title: 'Tactics Table',
  blurb: 'Win small fights in turns with our champions, using their stats and spells from the game.',
  rules: [
    'Defeat every enemy before the turns run out.',
  ],
  levels: PUZZLES.length,
};

/** The room, in tiles: every board is centred on one point, the hidden body's tile under its middle. */
const W = 27, H = 21;
const MID = { x: 13, y: 10 };
const C = B;
/** Seconds between the enemy's actions as they play out. */
const BEAT = 0.55;
/** Ours and theirs in the Combat Arena's blue and red, the accent the HUD's gold; the board's own green and orange for walks and spells. */
const OURS = 0x7fb2ff, THEIRS = 0xff8f8a, GOLD = 0xc9a86a, GREEN = 0x6dff8e, ORANGE = 0xffa040;
/** A preview's loss of health, red enough to read against the pieces' pink and blue. */
const LOSS = 0xff4a42;
/** Black: the floor round the board, as round every room. */
const BACK = 0x000000;

export function tacticsWorld(): World {
  const w = new World(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) w.set(x, y, Tile.Wall);
  w.set(MID.x, MID.y, Tile.Ground);
  w.start = { ...MID };
  return w;
}

const label = (size: number, fill = 0xf4f5fa) => new Text({ text: '', resolution: 3, style: { fontFamily: 'Silkscreen', fontSize: size, fill, stroke: { color: 0x0d0f17, width: 4 } } });

interface Piece { c: Container; s: Sprite; ring: Graphics; hp: Text; dh: Text; x: number; y: number; flash: number; alpha: number }
type Mode = null | 'walk' | 'atk' | 0 | 1;

export function buildTactics(ctx: RoomContext): RoomScene {
  const backdrop = new Graphics().rect(-4 * B, -4 * B, (W + 8) * B, (H + 8) * B).fill(BACK);
  ctx.ground.addChild(backdrop);
  // Over the sprites, so the board hides the player's body under it.
  const boardG = new Graphics(), marks = new Graphics(), pieces = new Container(), labels = new Container(), fx = new Container();
  pieces.sortableChildren = true;
  ctx.over.addChild(boardG, marks, pieces, labels, fx);
  const hud = new TacticsHud(ctx.atlases, id => press(id), id => { hoverAct = id; show(); });
  const banner = new Banner();

  // ------------------------------------------------ the level
  let b: Board = makeBoard(PUZZLES[0]), OX = 0, OY = 0, frame: MinigameFrame | null = null, bodies: Piece[] = [];
  let s: State = start(b), mode: Mode = null, hoverTile: { x: number; y: number } | null = null, hoverAct: string | null = null;
  let log: string[] = [], playing: { acts: Action[]; at: number } | null = null, reported = false, touched = false;
  let active = false, engaged = false;
  const mine = () => !s.over && !playing && s.units[actor(b, s)].team === 0;
  const centre = (x: number, y: number) => ({ x: OX + (x + 0.5) * C, y: OY + (y + 0.5) * C });

  function layout(n: number) {
    b = makeBoard(PUZZLES[Math.min(n, PUZZLES.length - 1)]);
    OX = (MID.x + 0.5) * B - (b.w * C) / 2;
    OY = (MID.y + 0.5) * B - (b.h * C) / 2;
    // The board, the HUD's strips above and below it, and room at the sides for the card and the log.
    const x0 = OX - 3.6 * C, x1 = OX + b.w * C + 3.6 * C, y0 = OY - 1.5 * C, y1 = OY + b.h * C + 1.6 * C;
    frame = { show: { x0, y0, x1, y1 }, fill: { x0: x0 - 0.5 * C, y0: y0 - 0.5 * C, x1: x1 + 0.5 * C, y1: y1 + 0.5 * C } };

    boardG.clear();
    boardG.rect(OX - 8, OY - 8, b.w * C + 16, b.h * C + 16).fill(0xe9ecf5);
    boardG.rect(OX + b.w * C + 8, OY + 4, 8, b.h * C + 12).fill(0x000000);
    boardG.rect(OX + 4, OY + b.h * C + 8, b.w * C + 12, 8).fill(0x000000);
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
      const t = b.rows[y][x], px = OX + x * C, py = OY + y * C;
      // A wall: a raised block, its lit top over a darker front, standing out from the floor.
      if (t === '#') {
        boardG.rect(px, py, C, C).fill(0x14171f);
        boardG.rect(px + 3, py + 3, C - 6, C * 0.62).fill(0x8a93ad);
        boardG.rect(px + 3, py + 3 + C * 0.62, C - 6, C * 0.38 - 6).fill(0x4a5169);
      }
      else if (t === 'O') { boardG.rect(px, py, C, C).fill(0x161a26); boardG.rect(px + 4, py + 4, C - 8, C - 8).fill(0x05060a); }
      else boardG.rect(px, py, C, C).fill((x + y) % 2 ? 0x3a4157 : 0x343a4f);
    }

    for (const p of bodies) { p.c.destroy({ children: true }); p.hp.destroy(); p.dh.destroy(); }
    const base = (C / 40) * 0.95;
    bodies = b.puzzle.units.map(u => {
      const sp = SPECS[u.k], f = ctx.atlases.sprite('characters', sp.sprite, 0), c = new Container(), sprite = new Sprite(f.texture);
      sprite.anchor.set(f.anchorX / f.width, f.anchorY / f.height);
      // The big ones (Varg) down to about a cell: no wider than one, and no taller than a cell and a third.
      const k = Math.min(base, (1.3 * C) / f.anchorY, (1.05 * C) / f.width);
      sprite.scale.set(u.team ? -k : k, k);
      sprite.y = 0.3 * C;
      const ring = new Graphics().ellipse(0, 0.3 * C, 0.34 * C, 0.12 * C).fill({ color: u.team ? THEIRS : OURS, alpha: 0.6 });
      const hp = label(13);
      hp.anchor.set(0.5, 0);
      // What the hovered action would change it by, small and raised at its top right, like an exponent.
      const dh = label(10);
      dh.anchor.set(0, 0.45);
      c.addChild(ring, sprite);
      labels.addChild(hp, dh);
      pieces.addChild(c);
      const p = centre(u.x, u.y);
      return { c, s: sprite, ring, hp, dh, x: p.x, y: p.y, flash: 0, alpha: 1 };
    });
  }

  // ------------------------------------------------ play
  const name = (i: number) => SPECS[s.units[i].k].name;
  const say = (line: string) => { log.push(line); if (log.length > 8) log = log.slice(-8); };
  const floats: { t: Text; age: number }[] = [];
  const float = (u: number, text: string, color: number) => {
    const t = label(15, color), p = bodies[u];
    t.text = text;
    t.anchor.set(0.5, 1);
    t.position.set(p.x, p.y - 0.55 * C - floats.filter(f => f.age < 0.3).length * 15);
    fx.addChild(t);
    floats.push({ t, age: 0 });
  };
  /** What an action did, in a line for the log, and the floats over the pieces. */
  const narrate = (from: State, a: Action | null, ev: Ev[]) => {
    const me = actor(b, from), u = from.units[me];
    let dealt = 0;
    for (const e of ev) {
      if (e.t === 'hit') { bodies[e.u].flash = 1; dealt += e.dmg + e.absorbed; float(e.u, `-${Math.round(e.dmg + e.absorbed)}`, e.absorbed && !e.dmg ? 0x8fd0ff : 0xff6a5a); }
      else if (e.t === 'stun') float(e.u, 'STUN', GOLD);
      else if (e.t === 'shield') float(e.u, `+${Math.round(e.amt)} SHIELD`, 0x8fd0ff);
      else if (e.t === 'heal') float(e.u, `+${Math.round(e.amt)}`, GREEN);
    }
    const falls = ev.filter(e => e.t === 'die').map(e => name(e.u));
    const tail = (dealt ? ` for ${Math.round(dealt)}` : '') + (falls.length ? `. ${falls.join(' and ')} ${falls.length > 1 ? 'fall' : 'falls'}` : '');
    if (!a) return;
    if (a.t === 'walk') say(`${SPECS[u.k].name} walks`);
    else if (a.t === 'atk') say(`${SPECS[u.k].name} hits ${SPECS[from.units[a.u].k].name}${tail}`);
    else {
      const ab = SPECS[u.k].labels[a.slot], on = a.u !== undefined ? ` on ${SPECS[from.units[a.u].k].name}` : '';
      say(`${SPECS[u.k].name}: ${ab}${on}${tail}`);
    }
  };
  /** A turn starts: one lost to a stun is told. */
  const begun = (ev: Ev[]) => { for (const e of ev) if (e.t === 'lost') { float(e.u, 'STUNNED', GOLD); say(`${name(e.u)} is stunned and loses the turn`); } };

  /** The turn passes: on to the next champion, and the enemy's turn starts playing out. */
  const next = () => {
    if (!s.over) { s = endTurn(b, s); begun(s.ev); }
    mode = null;
    if (!s.over && s.units[actor(b, s)].team === 1) {
      const t = aiTurn(b, s);
      playing = { acts: [...t.acts], at: ctx.playTime() + BEAT };
      if (!t.acts.length) say(`${name(actor(b, s))} waits`);
    }
    show();
  };
  const act = (a: Action, force = false) => {
    if (!mine()) return false;
    if (!force && !legal(b, s).some(l => JSON.stringify(l) === JSON.stringify(a))) return false;
    const from = s;
    s = apply(b, s, a);
    touched = true;
    narrate(from, a, s.ev);
    mode = null;
    // A champion killed on its own turn (by Ren's thorns) can do no more: its turn ends.
    if (s.over || s.units[actor(b, s)].dead) next();
    show();
    return true;
  };
  const end = () => { if (mine()) { touched = true; next(); } };
  const restart = () => {
    layout(ctx.arcade.level());
    s = start(b); begun(s.ev);
    mode = null; playing = null; log = []; reported = false; touched = false;
    for (const f of floats) f.t.destroy();
    floats.length = 0;
    for (const [i, u] of s.units.entries()) { const p = centre(u.x, u.y); Object.assign(bodies[i], { x: p.x, y: p.y, alpha: u.dead ? 0 : 1 }); }
    banner.set(null);
    // The enemy may move first.
    if (s.units[actor(b, s)].team === 1) { const t = aiTurn(b, s); playing = { acts: [...t.acts], at: ctx.playTime() + BEAT }; }
    show();
  };

  // ------------------------------------------------ what a click or a key does
  const cellAt = (wx: number, wy: number) => {
    const x = Math.floor((wx - OX) / C), y = Math.floor((wy - OY) / C);
    return x >= 0 && y >= 0 && x < b.w && y < b.h ? { x, y } : null;
  };
  const unitAt = (x: number, y: number) => s.units.findIndex(u => !u.dead && u.x === x && u.y === y);
  const castable = (slot: 0 | 1) => legal(b, s).some(a => a.t === 'cast' && a.slot === slot);

  /** The action a click on this tile would take now, in the current mode; `force` for a ground spell's free tile. */
  function intent(c: { x: number; y: number } | null): { a: Action; force: boolean } | null {
    if (!c || !mine()) return null;
    const L = legal(b, s), i = unitAt(c.x, c.y), me = actor(b, s);
    const find = (f: (a: Action) => boolean) => { const a = L.find(f); return a ? { a, force: false } : null; };
    const walk = () => find(a => a.t === 'walk' && a.x === c.x && a.y === c.y);
    const atk = () => (i >= 0 ? find(a => a.t === 'atk' && a.u === i) : null);
    if (mode === null) return atk() ?? walk();
    if (mode === 'walk') return walk();
    if (mode === 'atk') return atk();
    const ab = spec(s.units[me]).abilities[mode], slot = mode;
    if (ab.t === 'ground') return castable(slot) && dist(c, s.units[me]) <= ABILITY_RANGE ? { a: { t: 'cast', slot, x: c.x, y: c.y }, force: true } : null;
    if (ab.t === 'dash') return find(a => a.t === 'cast' && a.slot === slot && a.x === c.x && a.y === c.y);
    return i >= 0 ? find(a => a.t === 'cast' && a.slot === slot && a.u === i) : null;
  }

  function press(id: string) {
    if (id === 'reset') return ctx.arcade.restart();
    if (id === 'end') return end();
    if (!mine()) return;
    const want: Mode = id === 'walk' ? 'walk' : id === 'atk' ? 'atk' : id === 'ab0' ? 0 : id === 'ab1' ? 1 : null;
    if (want === null) return;
    if (want === 0 || want === 1) {
      const ab = spec(s.units[actor(b, s)]).abilities[want];
      if (!castable(want)) return;
      // Self-cast spells go at once; the rest wait for a target.
      if (ab.t === 'reset' || ab.t === 'shield') { act({ t: 'cast', slot: want }); return; }
    }
    mode = mode === want ? null : want;
    show();
  }

  const onKey = (e: KeyboardEvent) => {
    // Not under the iris coming in or going out, nor under an overlay (the rules show once the iris has opened).
    if (!active || ctx.busy() || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.mg-overlay')) return;
    const k = keyOf(e);
    if (k === 'escape') {
      // Escape lets go of an aimed action first; else it asks to leave, as in every game.
      if (mode !== null) { mode = null; show(); }
      else if (!e.repeat) ctx.arcade.leave();
      e.stopPropagation();
      return;
    }
    if (e.repeat) return;
    const id = ({ '1': 'walk', '2': 'atk', '3': 'ab0', '4': 'ab1', ' ': 'end', r: 'reset' } as Record<string, string>)[k];
    if (id) { e.preventDefault(); press(id); }
  };

  // ------------------------------------------------ drawing
  const fillCell = (x: number, y: number, color: number, alpha: number) => marks.rect(OX + x * C + 3, OY + y * C + 3, C - 6, C - 6).fill({ color, alpha });
  const ringCell = (x: number, y: number, color: number, w = 4) => marks.rect(OX + x * C + 3, OY + y * C + 3, C - 6, C - 6).stroke({ color, width: w, alignment: 1 });
  const within = (u: { x: number; y: number }, r: number, f: (x: number, y: number) => void) => {
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (Math.max(Math.abs(x - u.x), Math.abs(y - u.y)) <= r && b.rows[y][x] !== '#') f(x, y);
  };

  function show() {
    marks.clear();
    const me = s.over ? -1 : actor(b, s), acting = mine(), L = acting ? legal(b, s) : [];
    const hovered = hoverTile ? unitAt(hoverTile.x, hoverTile.y) : -1;
    const want = intent(hoverTile);
    // The foe under the pointer: the tiles its basic attack reaches, with a step for a melee one.
    if (hovered >= 0 && s.units[hovered].team === 1 && mode === null) {
      const u = s.units[hovered];
      within(u, range(u) + (spec(u).ranged ? 0 : 1), (x, y) => fillCell(x, y, THEIRS, 0.12));
    }
    if (acting) {
      const u = s.units[me];
      if (mode === null || mode === 'walk') for (const a of L) if (a.t === 'walk') fillCell(a.x, a.y, GREEN, mode === 'walk' ? 0.4 : 0.22);
      if (mode === 'atk') within(u, range(u), (x, y) => fillCell(x, y, THEIRS, 0.14));
      if (mode === null || mode === 'atk') for (const a of L) if (a.t === 'atk') ringCell(s.units[a.u].x, s.units[a.u].y, THEIRS);
      if (mode === 0 || mode === 1) {
        const ab = spec(u).abilities[mode];
        within(u, ab.t === 'dash' ? 2 : ABILITY_RANGE, (x, y) => fillCell(x, y, ORANGE, 0.1));
        for (const a of L) if (a.t === 'cast' && a.slot === mode) {
          if (a.u !== undefined) ringCell(s.units[a.u].x, s.units[a.u].y, ab.t === 'heal' ? GREEN : ORANGE);
          else if (ab.t === 'dash') fillCell(a.x!, a.y!, OURS, 0.4);
        }
        if (ab.t === 'ground' && want) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const x = hoverTile!.x + dx, y = hoverTile!.y + dy;
          if (x >= 0 && y >= 0 && x < b.w && y < b.h) fillCell(x, y, ORANGE, 0.42);
        }
      }
      if (want && hoverTile) ringCell(hoverTile.x, hoverTile.y, 0xffffff, 2);
    }
    if (me >= 0) ringCell(s.units[me].x, s.units[me].y, GOLD, 4);

    // Pieces: health, and what the hovered action would leave.
    const after = want ? apply(b, s, want.a) : null;
    s.units.forEach((v, i) => {
      const p = bodies[i], w = after?.units[i];
      const now = `${Math.ceil(v.hp)}${v.sh > 0 ? `+${Math.round(v.sh)}` : ''}`;
      p.hp.text = v.dead ? '' : now;
      // The change counts health and shield together, as the label shows them.
      const d = w && !v.dead ? Math.ceil(w.hp) + Math.round(w.sh) - Math.ceil(v.hp) - Math.round(v.sh) : 0;
      p.dh.text = w?.dead && !v.dead ? 'KO' : d ? `${d > 0 ? '+' : ''}${d}` : '';
      p.dh.style.fill = d > 0 && !w?.dead ? GREEN : LOSS;
      p.hp.style.fill = v.team ? 0xffb0b8 : 0xb8ecff;
      // Health with a shield can run wider than its cell: shrunk to fit, so neighbours' labels don't run together.
      p.hp.scale.set(1);
      p.hp.scale.set(Math.min(1, (0.96 * C) / p.hp.width));
    });

    hud.set(view(hovered));
    banner.set(s.over === 'win' ? 'VICTORY' : null);
    if (s.over && !reported && !playing) {
      reported = true;
      const left = b.puzzle.rounds - s.round;
      if (s.over === 'win') ctx.arcade.win([left > 0 ? `Won with ${left} ${left === 1 ? 'turn' : 'turns'} to spare.` : 'Won on the last turn.']);
      else ctx.arcade.fail('Defeat', s.round > b.puzzle.rounds ? 'Out of turns.' : 'All our champions fell.');
    }
  }

  function view(hovered: number): View {
    const me = s.over ? -1 : actor(b, s), round = Math.min(s.round, b.puzzle.rounds), left = b.puzzle.rounds - round + 1;
    // A stun costs the champion's next turn: this round's if it is still to come, else the next round's.
    const cur = orderOf(b, s.round), stunAt = (i: number) => (cur.indexOf(i) > s.slot ? 'todo' : 'next');
    const chip = (i: number, state: Chip['state']): Chip =>
      ({ sprite: SPECS[s.units[i].k].sprite, team: s.units[i].team, state, dead: s.units[i].dead, stunned: s.units[i].stun && stunAt(i) === state });
    const order = s.over ? [] : cur.map((i, k) => chip(i, k < s.slot ? 'done' : k === s.slot ? 'now' : 'todo'));
    const next = s.over || s.round >= b.puzzle.rounds ? [] : orderOf(b, s.round + 1).map(i => chip(i, 'next'));
    const u = me >= 0 ? s.units[me] : null, sp = u && spec(u), acting = mine();
    const acts: Act[] = [];
    if (u && sp && u.team === 0) {
      const L = acting ? legal(b, s) : [];
      const state = (id: Mode, ok: boolean, used = false): Act['state'] => (used ? 'used' : !ok ? 'off' : mode === id ? 'armed' : 'on');
      acts.push({ id: 'walk', icon: { row: 0, column: 2 }, label: 'Walk', key: '1', state: state('walk', L.some(a => a.t === 'walk')) });
      acts.push({ id: 'atk', icon: { row: 0, column: 3 }, label: 'Attack', key: '2', state: state('atk', L.some(a => a.t === 'atk')) });
      ([0, 1] as const).forEach(slot => acts.push({
        id: `ab${slot}`, icon: { row: ROW[sp.sprite] ?? 0, column: slot + 1 }, label: sp.labels[slot], key: String(slot + 3),
        state: state(slot, L.some(a => a.t === 'cast' && a.slot === slot), u.cd[slot] > 0),
      }));
    }
    return {
      title: b.puzzle.name,
      turns: s.over ? (s.over === 'win' ? 'Victory' : 'Defeat') : left === 1 ? 'Last turn' : `${left} turns left`,
      last: s.over === 'lose' || (!s.over && left === 1),
      order, next,
      who: u && sp ? { sprite: sp.sprite, name: sp.name, team: u.team, hp: u.hp, max: u.max, sh: u.sh } : null,
      acts,
      end: acting,
      card: hovered >= 0 ? card(hovered) : hoverAct && me >= 0 ? card(me) : null,
      log,
    };
  }

  function card(i: number): Card {
    const u = s.units[i], sp = SPECS[u.k];
    return {
      sprite: sp.sprite, name: sp.name, team: u.team, hp: u.hp, max: u.max, sh: u.sh,
      stats: `Str ${sp.strength}  Focus ${sp.focus}  ${sp.ranged ? 'Ranged 3' : 'Melee 1'}`,
      abilities: ([0, 1] as const).map(slot => ({
        icon: { row: ROW[sp.sprite] ?? 0, column: slot + 1 }, label: sp.labels[slot] + (u.cd[slot] > 0 ? ' (used)' : ''),
        text: abilityText(u.k, slot), used: u.cd[slot] > 0,
      })),
      passive: sp.passive,
      status: u.stun ? 'Stunned: loses the next turn' : undefined,
    };
  }

  // ------------------------------------------------ the scene
  layout(0);
  const scene: RoomScene & { tactics: unknown } = {
    entry: { x: MID.x, y: MID.y, facing: 1 },
    camera: {
      hold: { x0: (MID.x + 0.5) * B, y0: (MID.y + 0.5) * B, x1: (MID.x + 0.5) * B, y1: (MID.y + 0.5) * B },
      margin: 2 * B,
      bounds: { x0: -4 * B, y0: -4 * B, x1: (W + 4) * B, y1: (H + 4) * B },
    },
    minigame: {
      combat: false,
      // The board plays with its own champions: the player's own is beside the point.
      canChoose: () => false,
      start() {
        active = true;
        window.addEventListener('keydown', onKey, true);
        hud.show(true);
        restart();
        return { x: MID.x, y: MID.y, facing: 1 };
      },
      stop() {
        active = false;
        window.removeEventListener('keydown', onKey, true);
        hud.show(false);
        banner.set(null);
        ctx.hint(null);
      },
      held: () => true,
      atStake: () => touched && !s.over,
    },
    pointer(kind, x, y, button) {
      if (kind === 'move' || kind === 'down') hoverTile = cellAt(x, y);
      if (kind === 'down') {
        if (button === 2) mode = null;
        else if (button === 0) {
          const w = intent(hoverTile);
          if (w) act(w.a, w.force);
          // A click on nothing it can act on lets go of an aimed action.
          else if (mode !== null) mode = null;
        }
      }
      show();
    },
    // E, Enter or a walking key at the board: Game steps back from it, and the board takes the player again next frame.
    leave() {
      if (!engaged) return;
      engaged = false;
      ctx.engage(false);
    },
    frame: () => frame,
    update({ dt }) {
      if (active && !engaged) { engaged = true; ctx.engage(true); }
      // The enemy's turn: an action a beat. An enemy moving first waits out the iris, so its first action comes after the rules.
      if (playing && ctx.busy()) playing.at = Math.max(playing.at, ctx.playTime() + BEAT);
      if (playing && ctx.playTime() >= playing.at) {
        const a = playing.acts.shift();
        if (a) {
          const from = s;
          s = apply(b, s, a);
          narrate(from, a, s.ev);
          playing.at = ctx.playTime() + BEAT;
        }
        if (!a || s.over || s.units[actor(b, s)].dead) { playing = null; next(); }
        else show();
      }
      for (const [i, u] of s.units.entries()) {
        const p = bodies[i], to = centre(u.x, u.y), k = 1 - Math.exp(-dt * 12);
        p.x += (to.x - p.x) * k; p.y += (to.y - p.y) * k;
        p.alpha += ((u.dead ? 0 : 1) - p.alpha) * (1 - Math.exp(-dt * 5));
        p.flash = Math.max(0, p.flash - dt * 3);
        p.c.position.set(p.x, p.y);
        p.c.zIndex = p.y;
        p.c.alpha = p.alpha;
        p.hp.position.set(p.x, p.y + 0.3 * C);
        p.dh.position.set(p.x + p.hp.width / 2 + 1, p.y + 0.3 * C);
        p.s.tint = p.flash > 0.5 ? 0xff7070 : 0xffffff;
      }
      for (const f of floats) { f.age += dt; f.t.y -= dt * 30; f.t.alpha = Math.max(0, 1 - f.age / 1.2); }
      while (floats.length && floats[0].age > 1.2) floats.shift()!.t.destroy();
    },
    /** Dev hooks: act, end the turn, restart, and read the game. */
    tactics: {
      act: (a: Action) => act(a, a.t === 'cast' && a.x !== undefined),
      press,
      end,
      restart: () => ctx.arcade.restart(),
      engaged: () => engaged,
      status: () => ({ over: s.over, round: s.round, actor: s.over ? null : name(actor(b, s)), mine: mine(), busy: !!playing, hp: s.units.map(u => (u.dead ? 0 : Math.ceil(u.hp))), pos: s.units.map(u => ({ x: u.x, y: u.y })) }),
      /** A cell's centre, in world pixels: for clicking it in a test. */
      cell: (x: number, y: number) => centre(x, y),
    },
  };
  return scene;
}
