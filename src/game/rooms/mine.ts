import { Container, Graphics, Sprite } from 'pixi.js';
import { CHAMPIONS, STATS } from '../champions';
import { B } from '../foliage';
import { buildWalls, buildWallShadows } from '../terrain';
import { INK, ink, Strip } from '../../ui/minigame-hud';
import type { MinePack, MinigameInfo } from '../minigame/types';
import { Tile, World } from '../world';
import type { Point, RoomContext, RoomScene } from './index';

/**
 * The Deep Mine (an MVP for playtesting): a dungeon gone down floor by floor. Each floor is a small generated room of
 * floor, a wall round it, and a few pillars and holes, every floor tile reachable, holding packs of the game's camps,
 * which here wake when the player comes near (or hits them), walk after it (Game.updateMine) and attack only what
 * they can see. Clearing every monster raises the ladder down and gives the champion a random shard of the game's
 * (Monster, Jungle or Power; five alike make the emblem); every ALTAR_EVERY floors an altar rises as well, where E
 * banks the floor into its best (kept across visits) and goes back to the top, the shards gone. Blows are in the game's units:
 * the champion's Strength or Focus, grown by its shards, against the camps' real health, and the camps' Strength
 * against the champion's grown health. Death loses the run: the arcade's game-over overlay, whose Restart goes back
 * to the top, the banked best kept. The scoreboard counts the deepest floor banked. The gems the packs pay are the
 * run's own: Prism's Focus in the mine, never the purse outside. C works only at the top. Placeholder looks: flat
 * tiles, the outdoor walls, a drawn ladder and the islands' altar.
 */
const W = 24, H = 18;
/** The floors' play area, inside a wall ring: about 20 by 14. */
const X0 = 2, Y0 = 2, X1 = 21, Y1 = 15;
/** The top (floor 0): a small room, the door out on its west side, the first ladder east. */
const TOP = { x0: 7, y0: 5, x1: 16, y1: 11 }, TOP_ENTRY = { x: 8, y: 8 }, TOP_EXIT = { x: 6, y: 8 }, TOP_LADDER = { x: 14, y: 8 };

/** The tuning, in one place. */
export const MINE = {
  /** An altar rises with the ladder on every floor this divides. */
  altarEvery: 5,
  /** The share of max health the ladder gives back; nothing else heals in the mine. */
  ladderHeal: 0.35,
  /** Monsters wake with the player this near (Chebyshev tiles), or on being hit. */
  wake: 5,
  /** Seconds a monster takes over a step (the player's is 0.2). */
  step: { wolf: 0.42, elk: 0.55, 'golem-sprite': 0.8 } as Record<string, number>,
  /**
   * Monster health and damage over the camps' own, [on floor 1, more a floor]. A floor's harm to the champion grows
   * about as its monster count squared (more of them, hitting for longer) while shards add linearly, so these grow
   * slowly from a harder start (tuned with mine-bot.mjs; see MINIGAMES.md).
   */
  hp: [0.45, 0.028],
  dmg: [0.46, 0.018],
  /** The points a floor's monsters cost in all, [base, more a floor]. */
  budget: [5, 0.95],
  /** Each monster's points: elks and golems priced by the harm they do (three and six times a wolf's Strength). */
  cost: { wolf: 2, elk: 5, 'golem-sprite': 9 } as Record<string, number>,
  /** The first floor each monster comes on, and how often it's picked once it does. */
  from: { wolf: 1, elk: 4, 'golem-sprite': 7 } as Record<string, number>,
  weight: { wolf: 3, elk: 2, 'golem-sprite': 1.5 } as Record<string, number>,
  /** Chance of a gem or gold cluster or two, as extras. */
  cluster: 0.5,
  /** A champion's blow takes `dealt` x its damage (the game's units) off a camp's real health (times `hp` above). */
  dealt: 4,
  /** A camp's blow takes `taken` x its real Strength (times `dmg` above) off the champion's grown health. */
  taken: 1,
};

/** The camps' real health and Strength (cambc-rules.yaml `camps`). */
const CAMP: Record<string, { health: number; strength: number }> = {
  wolf: { health: 1350, strength: 20 }, elk: { health: 2400, strength: 60 }, 'golem-sprite': { health: 5000, strength: 120 },
  'gem-cluster': { health: 120, strength: 0 }, 'gold-cluster': { health: 120, strength: 0 },
};

type Stat = 'strength' | 'health' | 'focus';
const STAT_LIST: Stat[] = ['strength', 'health', 'focus'];
/**
 * The shards a cleared floor may give, one family's Strength, Health or Focus, each as likely: the families whose
 * emblem means something against camps (cambc-rules.yaml `economy`). Five alike combine into the family's emblem.
 */
const FAMILIES = [
  { id: 'monster', name: 'Monster', emblem: '+15% damage to camps' },
  { id: 'jungle', name: 'Jungle', emblem: '-30% damage from camps' },
  { id: 'power', name: 'Power', emblem: 'stats of 6 shards' },
] as const;
type Family = (typeof FAMILIES)[number]['id'];
/** Each champion's growth per shard (cambc-rules.yaml `champions`: stats are [base, growth per shard]), by sprite. */
const GROWTH: Record<string, Record<Stat, number>> = {
  cassi: { health: 65, strength: 3, focus: 13 }, issac: { health: 80, strength: 3, focus: 10 },
  ryth: { health: 100, strength: 4.5, focus: 10 }, xayah: { health: 100, strength: 5, focus: 10 },
  prism: { health: 65, strength: 2.5, focus: 8 }, stella: { health: 65, strength: 3.5, focus: 8.5 },
  vendetta: { health: 100, strength: 6, focus: 10 }, marcella: { health: 100, strength: 3.5, focus: 10 },
  tavi: { health: 75, strength: 5, focus: 10 }, willow: { health: 50, strength: 3, focus: 5 },
  ren: { health: 100, strength: 5, focus: 9 }, varg: { health: 100, strength: 5, focus: 10 },
  'heart-of-ruin-sprite': { health: 100, strength: 3, focus: 9 },
};
/** Prism's passive: Focus per carried gem. */
const PRISM_GEM_FOCUS = 1.5;

export type { MinePack };

/** The cabinet's card (`blurb`) and the rules shown on coming in. */
export const info: MinigameInfo = {
  id: 'mine',
  title: 'Deep Mine',
  unit: 'floors',
  blurb: 'Take any champion down a mine, one floor of monsters at a time.',
  rules: [
    'Only going down a ladder restores health.',
    'Every fifth floor has an altar that saves how deep you got. It takes you back to the top, and your shards stay behind.',
    'If you die, you lose everything since the last altar.',
  ],
};

const rand = (n: number) => Math.floor(Math.random() * n);
const cheb = (a: Point, b: Point) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** The monsters of floor n: packs by type, the deeper the more and tougher. */
export function floorMonsters(n: number): { sprite: string; size: number }[] {
  const out: { sprite: string; size: number }[] = [];
  let budget = Math.round(MINE.budget[0] + MINE.budget[1] * n);
  for (;;) {
    const kinds = Object.keys(MINE.cost).filter(k => n >= MINE.from[k] && MINE.cost[k] <= budget);
    if (!kinds.length) break;
    let r = Math.random() * kinds.reduce((s, k) => s + MINE.weight[k], 0), kind = kinds[0];
    for (const k of kinds) if ((r -= MINE.weight[k]) < 0) { kind = k; break; }
    const size = 1 + rand(Math.min(3, Math.floor(budget / MINE.cost[kind])));
    out.push({ sprite: kind, size });
    budget -= size * MINE.cost[kind];
  }
  return out;
}

export function mineWorld(): World {
  const w = new World(W, H);
  w.start = { ...TOP_ENTRY };
  return w;
}

export function buildMine(ctx: RoomContext): RoomScene & { mine: unknown } {
  const { world } = ctx;
  const g = new Graphics(), props = new Container();
  props.sortableChildren = true;
  ctx.ground.addChild(g);
  ctx.sorted.addChild(props);
  let walls: Container[] = [], shadow: Container | null = null;
  /** The floor, the run's gems, the deepest floor banked (kept across visits, `save.ts`), and the champion in play (its sprites). */
  const kept = ctx.saved.get<number>('best');
  let floor = 0, run = 0, best = Number.isInteger(kept) && kept! > 0 ? kept! : 0, message: string[] = [], messageUntil = 0, now = 0, bodies: string[] = [];
  const say = (lines: string[], seconds = 4) => { message = lines.map(l => l.toUpperCase()); messageUntil = now + seconds; };

  // ---------------------------------------------------------------- the run's shards
  /** Shards of each family and stat this run, emblems' five included; and the last one given, shown lit a while. */
  type Lit = { family: Family; stat: Stat; until: number };
  let shards = fresh(), last: Lit | null = null;
  function fresh() { return Object.fromEntries(FAMILIES.map(f => [f.id, { strength: 0, health: 0, focus: 0 }])) as Record<Family, Record<Stat, number>>; }
  const emblems = (f: Family) => Math.max(...STAT_LIST.map(s => Math.floor(shards[f][s] / 5)));
  const has = (f: Family) => STAT_LIST.some(s => shards[f][s] >= 5);
  /** Shards' worth of a stat: each loose shard one, each emblem five, or six for Power's. */
  const worth = (s: Stat) => FAMILIES.reduce((n, f) => { const k = shards[f.id][s]; return n + (k % 5) + Math.floor(k / 5) * (f.id === 'power' ? 6 : 5); }, 0);
  const stats = (sprite: string) => {
    const b = STATS[sprite] ?? STATS.prism, gr = GROWTH[sprite] ?? GROWTH.prism;
    const health = b.health + gr.health * worth('health');
    // Ryth's passive: Strength equal to 1% of max health above base health.
    const strength = b.strength + gr.strength * worth('strength') + (sprite === 'ryth' ? 0.01 * (health - b.health) : 0);
    return { health, strength, focus: b.focus + gr.focus * worth('focus') };
  };
  const shardCount = () => FAMILIES.reduce((n, f) => n + STAT_LIST.reduce((m, s) => m + shards[f.id][s], 0), 0);
  /** A random shard of the pool, given: what it was, and whether it made an emblem. */
  const award = () => {
    const f = FAMILIES[rand(FAMILIES.length)], stat = STAT_LIST[rand(STAT_LIST.length)];
    shards[f.id][stat]++;
    last = { family: f.id, stat, until: now + 8 };
    return { f, stat, emblem: shards[f.id][stat] % 5 === 0 };
  };
  const STAT_NAME: Record<Stat, string> = { strength: 'Strength', health: 'Health', focus: 'Focus' };

  const clearWorld = () => {
    world.tiles.fill(Tile.Void);
    world.version++;
    world.occupied.fill(-1);
    world.entities.length = 0;
    world.exits.length = 0;
  };
  const ground = (x: number, y: number) => world.at(x, y) === Tile.Ground;
  /** Whether every ground tile is reachable from `from`. */
  const connected = (from: Point) => {
    let total = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ground(x, y)) total++;
    const seen = new Uint8Array(W * H), stack = [from];
    seen[from.y * W + from.x] = 1;
    let n = 0;
    while (stack.length) {
      const p = stack.pop()!;
      n++;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = p.x + dx, y = p.y + dy;
        if (ground(x, y) && !seen[y * W + x]) { seen[y * W + x] = 1; stack.push({ x, y }); }
      }
    }
    return n === total;
  };
  const ring = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++)
      world.set(x, y, x < x0 || x > x1 || y < y0 || y > y1 ? Tile.Wall : Tile.Ground);
  };

  const draw = () => {
    g.clear();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!ground(x, y) && !world.isWall(x, y)) continue;
      g.rect(x * B, y * B, B, B).fill((x + y) % 2 ? 0x4b4651 : 0x534d5a);
      if (!world.isLand(x, y + 1)) g.rect(x * B, (y + 1) * B, B, 0.4 * B).fill(0x2a2430);
    }
    for (const c of walls) c.destroy({ children: true });
    walls = [];
    shadow?.destroy({ children: true });
    shadow = buildWallShadows(world);
    ctx.ground.addChild(shadow);
    buildWalls(world, ctx.atlases, c => { walls.push(c); ctx.sorted.addChild(c); });
    props.removeChildren().forEach(c => c.destroy({ children: true }));
    for (const e of world.entities) {
      if (e.sprite === 'mine-ladder') {
        // A shaft with a ladder's top over it.
        const p = new Graphics(), x = e.x * B, y = e.y * B;
        p.rect(x + 0.08 * B, y + 0.12 * B, 0.84 * B, 0.8 * B).fill(0x120e16);
        p.rect(x + 0.24 * B, y - 0.25 * B, 0.08 * B, 1.05 * B).fill(0x9a6a3a);
        p.rect(x + 0.68 * B, y - 0.25 * B, 0.08 * B, 1.05 * B).fill(0x9a6a3a);
        for (let k = 0; k < 4; k++) p.rect(x + 0.24 * B, y + (-0.12 + k * 0.24) * B, 0.52 * B, 0.06 * B).fill(0xc08a50);
        p.zIndex = (e.y + 0.1) * B;
        props.addChild(p);
      } else if (e.sprite === 'mine-altar') {
        for (const k of [1, 0]) {
          const f = ctx.atlases.sprite('characters', 'altar', k), s = new Sprite(f.texture);
          s.anchor.set(f.anchorX / f.width, f.anchorY / f.height);
          s.scale.set(B / 40);
          s.position.set((e.x + 0.5) * B, (e.y + 0.72) * B - (k ? 0 : 0.1 * B));
          s.zIndex = (e.y + 0.72) * B - (k ? 0.5 : 0);
          props.addChild(s);
        }
      }
    }
  };

  /** A free ground tile, as near `near` as can be, away from `avoid`. */
  const freeTile = (near: Point, avoid: Point[], gap: number): Point | null => {
    let best: Point | null = null, far = Infinity;
    for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
      if (!world.walkable(x, y) || avoid.some(a => cheb(a, { x, y }) < gap)) continue;
      const d = Math.hypot(x - near.x, y - near.y) + Math.random() * 0.5;
      if (d < far) { far = d; best = { x, y }; }
    }
    return best;
  };

  const layTop = () => {
    clearWorld();
    ring(TOP.x0, TOP.y0, TOP.x1, TOP.y1);
    world.set(TOP_EXIT.x, TOP_EXIT.y, Tile.Ground);
    world.exits.push({ x0: TOP_EXIT.x, y0: TOP_EXIT.y, width: 1, height: 1 });
    world.add({ sprite: 'mine-ladder', x: TOP_LADDER.x, y: TOP_LADDER.y, label: 'Ladder down' });
  };

  const layFloor = (n: number): { entry: Point; packs: MinePack[] } => {
    clearWorld();
    ring(X0, Y0, X1, Y1);
    const entry = { x: X0 + rand(2), y: Y0 + 3 + rand(Y1 - Y0 - 5) };
    // Pillars (walls) and holes (void), each kept only if every floor tile stays reachable and the entry stays clear.
    const pieces = 4 + rand(4) + Math.min(4, Math.floor(n / 3));
    for (let k = 0; k < pieces * 3 && pieces > 0; k++) {
      const hole = Math.random() < 0.4, w = 1 + rand(hole ? 3 : 2), h = 1 + rand(2);
      const x = X0 + 2 + rand(X1 - X0 - 2 - w), y = Y0 + 1 + rand(Y1 - Y0 - 1 - h);
      if (Math.abs(x - entry.x) < 3 && Math.abs(y - entry.y) < 3) continue;
      const before: number[] = [];
      for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) { before.push(world.at(x + dx, y + dy)); world.set(x + dx, y + dy, hole ? Tile.Void : Tile.Wall); }
      if (!connected(entry)) { let i = 0; for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) world.set(x + dx, y + dy, before[i++] as Tile); }
    }
    // The packs, far from the entry, each on tiles joined side to side so it wakes as one.
    const packs: MinePack[] = [], taken: Point[] = [entry];
    const hp = MINE.hp[0] + MINE.hp[1] * (n - 1), dmg = MINE.dmg[0] + MINE.dmg[1] * (n - 1);
    const place = (sprite: string, size: number) => {
      for (let tries = 0; tries < 60; tries++) {
        const a = { x: X0 + rand(X1 - X0 + 1), y: Y0 + rand(Y1 - Y0 + 1) };
        if (!world.walkable(a.x, a.y) || cheb(a, entry) < 8 || taken.some(t => cheb(t, a) < 1)) continue;
        const tiles = [a];
        for (let i = 0; tiles.length < size && i < 20; i++) {
          const from = tiles[rand(tiles.length)], [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]][rand(4)];
          const t = { x: from.x + dx, y: from.y + dy };
          if (world.walkable(t.x, t.y) && cheb(t, entry) >= 7 && !tiles.concat(taken).some(o => o.x === t.x && o.y === t.y)) tiles.push(t);
        }
        taken.push(...tiles);
        packs.push({ sprite, tiles, hp, dmg });
        return;
      }
    };
    for (const p of floorMonsters(n)) place(p.sprite, p.size);
    if (Math.random() < MINE.cluster) for (let k = 1 + rand(2); k > 0; k--) place(Math.random() < 0.6 ? 'gem-cluster' : 'gold-cluster', 1);
    return { entry, packs };
  };

  // ---------------------------------------------------------------- the HUD
  const hud = new Strip();
  /** What the strip was last built from: it is built again only when one of these changes, not every frame. */
  let hudFloor = NaN, hudRun = NaN, hudBest = NaN, hudMessage: string[] | null = null, hudSaying = false;
  const hudLines = () => {
    const where = floor === 0 ? 'THE TOP' : `FLOOR ${floor}`;
    // The altar's floors aren't counted down: the altar shows when it comes.
    const line1 = `${where}   ${ink('GEMS', INK.pink)} ${run}${best ? `   ${ink(`SAVED FLOOR ${best}`, INK.dim)}` : ''}`;
    return now < messageUntil ? [line1, ...message.map(m => ink(m, INK.gold))] : [line1];
  };
  const drawHud = () => {
    const saying = now < messageUntil;
    if (floor !== hudFloor || run !== hudRun || best !== hudBest || message !== hudMessage || saying !== hudSaying) {
      hudFloor = floor; hudRun = run; hudBest = best; hudMessage = message; hudSaying = saying;
      hud.set(hudLines());
    }
    drawKit();
  };

  /** The champion's panel, left: its stats grown by the run's shards, the shards by family, and its emblems. */
  const kit = document.createElement('div');
  kit.className = 'mg-panel mine-kit';
  Object.assign(kit.style, {
    display: 'none', position: 'fixed', left: 'calc(12 * var(--px))', top: 'calc(12 * var(--px))', zIndex: '50', pointerEvents: 'none',
    fontSize: 'calc(12 * var(--px))', padding: 'calc(8 * var(--px)) calc(12 * var(--px))', textAlign: 'left', whiteSpace: 'normal',
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(kit);
  let kitShown = '';
  const num = (v: number) => (Number.isInteger(v) ? `${v}` : v.toFixed(1));
  const cell = (html: string, css = '') => `<td style="padding:0 calc(5 * var(--px));text-align:right;${css}">${html}</td>`;
  /**
   * What the panel was last built from: the champion, the run's gems, every shard count (read afresh, as a scripted
   * check may change one in place) and the shard shown lit. It is built again only when one of these changes.
   */
  let kitBodies: string[] | null = null, kitRun = NaN, kitLast: Lit | null = null, kitLit = false;
  const kitShards: number[] = new Array(FAMILIES.length * STAT_LIST.length).fill(NaN);
  const kitChanged = () => {
    const lit = !!last && now < last.until;
    let changed = bodies !== kitBodies || run !== kitRun || last !== kitLast || lit !== kitLit;
    for (let f = 0, i = 0; f < FAMILIES.length; f++) for (let k = 0; k < STAT_LIST.length; k++, i++) {
      const n = shards[FAMILIES[f].id][STAT_LIST[k]];
      if (n !== kitShards[i]) { kitShards[i] = n; changed = true; }
    }
    kitBodies = bodies; kitRun = run; kitLast = last; kitLit = lit;
    return changed;
  };
  function drawKit() {
    if (!bodies.length || !kitChanged()) return;
    const html = kitHtml();
    if (html !== kitShown) { kit.innerHTML = html; kitShown = html; }
  }
  function kitHtml() {
    const lit = last && now < last.until ? last : null;
    const twins = bodies.length > 1;
    const name = CHAMPIONS.find(c => c.sprite === bodies[0])?.name ?? '';
    const grown = bodies.map(b => {
      const s = stats(b);
      return b === 'prism' ? { ...s, focus: s.focus + PRISM_GEM_FOCUS * run } : s;
    });
    let html = `<div style="color:${INK.gold};margin-bottom:calc(3 * var(--px))">${name.toUpperCase()}</div><table style="border-collapse:collapse">`;
    if (twins) html += `<tr><td></td>${bodies.map(b => cell(ink(b.toUpperCase(), INK.dim)) + cell('')).join('')}</tr>`;
    for (const s of STAT_LIST) {
      html += `<tr><td>${STAT_NAME[s].toUpperCase()}</td>`;
      bodies.forEach((b, i) => {
        const base = (STATS[b] ?? STATS.prism)[s], v = grown[i][s], up = v - base;
        html += cell(num(Math.round(v * 10) / 10)) + cell(up > 1e-9 ? ink(`+${num(Math.round(up * 10) / 10)}`, INK.green) : '', 'text-align:left;padding-left:0');
      });
      html += '</tr>';
    }
    html += `</table><table style="border-collapse:collapse;margin-top:calc(6 * var(--px))"><tr><td>${ink('SHARDS', INK.dim)}</td>${STAT_LIST.map(s => cell(ink(s === 'strength' ? 'STR' : s === 'health' ? 'HP' : 'FOC', INK.dim))).join('')}</tr>`;
    for (const f of FAMILIES) {
      html += `<tr><td>${f.name.toUpperCase()}</td>`;
      for (const s of STAT_LIST) {
        const n = shards[f.id][s], on = lit?.family === f.id && lit.stat === s;
        html += cell(n ? `${n}` : '·', `color:${on ? INK.green : n >= 5 ? INK.gold : n ? INK.text : INK.dim}${on ? ';text-decoration:underline' : ''}`);
      }
      html += '</tr>';
    }
    html += '</table>';
    for (const f of FAMILIES) if (has(f.id)) {
      const k = emblems(f.id);
      html += `<div style="margin-top:calc(4 * var(--px))">${ink(`${f.name.toUpperCase()} EMBLEM${k > 1 ? ` x${k}` : ''}`, INK.gold)}<br>${ink(f.emblem.toUpperCase(), INK.dim)}</div>`;
    }
    return html;
  }

  const altarLabel = () => `Altar: Save Floor ${floor}`;

  return {
    entry: { ...TOP_ENTRY, facing: 1 },
    camera: { hold: { x0: 0, y0: 0, x1: W * B, y1: H * B }, margin: 3 * B, bounds: { x0: -B, y0: -B, x1: (W + 1) * B, y1: (H + 1) * B } },
    view: p => ({ x: (W * B) / 2 + (p.x - (W * B) / 2) * 0.35, y: (H * B) / 2 + (p.y - (H * B) / 2) * 0.35, zoom: 0.72 }),
    // Walls block sight, as outdoors: the player, like the monsters, hits only what it can see.
    sight: true,
    minigame: {
      combat: true,
      canChoose: () => floor === 0,
      // At the top nothing is at stake: the run since the last altar is lost only below it.
      atStake: () => floor > 0,
      overview: () => ({ x0: 0, y0: 0, x1: W * B, y1: H * B }),
      start() { messageUntil = 0; hud.show(true); kit.style.display = 'block'; drawHud(); },
      stop() { hud.show(false); kit.style.display = 'none'; },
      died() {
        if (floor === 0) return;
        const n = shardCount(), lost = [run ? `${run} ${run === 1 ? 'gem' : 'gems'}` : '', n ? `${n} ${n === 1 ? 'shard' : 'shards'}` : ''].filter(Boolean);
        ctx.arcade.fail(`Died on Floor ${floor}`, [lost.length ? `${lost.join(' and ')} lost.` : '', best ? `Floor ${best} is still saved.` : ''].filter(Boolean).join(' '));
      },
      descent: {
        get floor() { return floor; },
        get wake() { return MINE.wake; },
        get step() { return MINE.step; },
        get ladderHeal() { return MINE.ladderHeal; },
        lay(n) {
          floor = n;
          // Each run starts bare: no gems, no shards.
          if (n === 0) { run = 0; shards = fresh(); last = null; layTop(); draw(); return { entry: { ...TOP_ENTRY }, packs: [] }; }
          const plan = layFloor(n);
          draw();
          say([`Floor ${n}`], 1.5);
          return plan;
        },
        clear(player) {
          if (floor === 0) return;
          const got = award();
          const centre = { x: (X0 + X1) / 2, y: (Y0 + Y1) / 2 };
          const ladder = freeTile(centre, [player], 2);
          if (ladder) world.add({ sprite: 'mine-ladder', x: ladder.x, y: ladder.y, label: 'Ladder down' });
          let altar = false;
          if (ladder && floor % MINE.altarEvery === 0) {
            const at = freeTile({ x: ladder.x + 3, y: ladder.y }, [player, ladder], 2);
            if (at) { world.add({ sprite: 'mine-altar', x: at.x, y: at.y, label: altarLabel() }); altar = true; }
          }
          draw();
          const shard = got.emblem ? `${got.f.name} Emblem: ${got.f.emblem}` : `+1 ${got.f.name} ${STAT_NAME[got.stat]} Shard`;
          say(altar ? [shard, `The altar saves Floor ${floor}`] : [shard], altar ? 8 : got.emblem ? 6 : 4);
        },
        loot(gems) { run += gems; },
        bank() {
          best = Math.max(best, floor);
          ctx.saved.set('best', best);
          // The scoreboard's floors: the deepest floor banked at an altar.
          ctx.arcade.progress(best);
          say([`Floor ${floor} saved`], 6);
        },
        play(sprites) { if (sprites.join() !== bodies.join()) { bodies = sprites; drawKit(); } },
        stats,
        dealt: (monster, damage) => (damage * MINE.dealt * (has('monster') ? 1.15 : 1)) / (CAMP[monster]?.health ?? 1350),
        taken: (monster, sprite) => ((CAMP[monster]?.strength ?? 20) * MINE.taken * (has('jungle') ? 0.7 : 1)) / stats(sprite).health,
        get gems() { return run; },
      },
    },
    // For scripted checks: the run.
    mine: {
      get floor() { return floor; },
      get running() { return floor > 0; },
      get status() { return { floor, run, best, shards: JSON.parse(JSON.stringify(shards)) as typeof shards, message: now < messageUntil ? message.join(' / ') : '' }; },
      get shards() { return shards; },
      set shards(v) { shards = v; },
      stats,
      /** The tuning, live: what the bot's TUNE changes. */
      tune: MINE,
    },
    update({ time }) {
      now = time;
      drawHud();
    },
  };
}
