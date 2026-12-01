import { Container, Graphics, Sprite, Text } from 'pixi.js';
import { bushCluster, cheb } from '../combat/boss';
import { B } from '../foliage';
import { computeFov } from '../fov';
import { buildWalls, buildWallShadows } from '../terrain';
import { Tile, World } from '../world';
import type { Point, RoomContext, RoomScene } from './index';

/**
 * The Hedge Garden (an MVP for playtesting): sneak past four guards to the gem cache at the far end and back out to the
 * start pad. Each guard walks a fixed route and sees with the game's shadowcast square (walls and bushes block it),
 * drawn on the ground. A body that has stood BUSH_HIDE in one bush cluster can't be seen from outside it. A guard that
 * keeps the player in sight for GRACE spots them and gives chase; out of sight it searches where it last saw them,
 * then goes back to its route. Adjacent while chasing, it catches the player: a beat, then everything starts again.
 * Taking the cache opens the gate by the start and sends the middle guard to the north strip, the way in.
 * Placeholder looks: flat tiles and bushes, the outdoor walls.
 */
const W = 30, H = 20;
const SIGHT = 4;
const GRACE = 0.4;
const BUSH_HIDE = 2;
const PATROL_STEP = 0.42, CHASE_STEP = 0.24, RETURN_STEP = 0.32;
const SEARCH = 3.5;
const CAUGHT_BEAT = 1.4;
const ENTRY = { x: 1, y: 17 };
const CACHE = { x: 28, y: 9 };
const GATE = [{ x: 7, y: 16 }, { x: 7, y: 17 }];
const isStart = (x: number, y: number) => x >= 1 && x <= 2 && y >= 17 && y <= 18;

interface Waypoint { x: number; y: number; wait: number }
const wp = (x: number, y: number, wait = 0): Waypoint => ({ x, y, wait });

/** The guards: a sprite, an overlay colour, a route (looped), and the route it takes once the cache is gone, if any. */
const GUARDS: { sprite: string; color: number; route: Waypoint[]; after?: Waypoint[] }[] = [
  // West: up and down the lawn the bush stepping stones sit on.
  { sprite: 'marcella', color: 0xffd84a, route: [wp(4, 3, 1.2), wp(4, 12, 1.2)] },
  // Middle: down the corridor and back, past the north strip; once the cache is taken, along the north strip.
  { sprite: 'varg', color: 0x6ad1ff, route: [wp(14, 2, 1.0), wp(14, 17, 1.5)], after: [wp(10, 3, 0.8), wp(19, 3, 0.8)] },
  // East: round the block by the cache.
  { sprite: 'ryth', color: 0xff8ad8, route: [wp(22, 6, 1.0), wp(26, 6, 0.4), wp(26, 12, 1.0), wp(22, 12, 0.4)] },
  // South strip: the way back.
  { sprite: 'ren', color: 0xffffff, route: [wp(9, 17, 1.5), wp(19, 16, 1.5)] },
];

function fill(w: World, x0: number, y0: number, x1: number, y1: number, t: Tile) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) w.set(x, y, t);
}

export function hedgeWorld(): World {
  const w = new World(W, H);
  fill(w, 0, 0, W - 1, H - 1, Tile.Ground);
  // The garden's outer hedge.
  fill(w, 0, 0, W - 1, 0, Tile.Wall); fill(w, 0, H - 1, W - 1, H - 1, Tile.Wall);
  fill(w, 0, 0, 0, H - 1, Tile.Wall); fill(w, W - 1, 0, W - 1, H - 1, Tile.Wall);
  // West lawn | middle | east, with gaps: the west one's south gap is the gate.
  fill(w, 7, 1, 7, 18, Tile.Wall); fill(w, 7, 2, 7, 3, Tile.Ground);
  fill(w, 20, 1, 20, 18, Tile.Wall); fill(w, 20, 2, 20, 3, Tile.Ground); fill(w, 20, 16, 20, 17, Tile.Ground);
  // The middle's block, split by a corridor.
  fill(w, 8, 5, 12, 14, Tile.Wall); fill(w, 16, 5, 19, 14, Tile.Wall);
  // The east block the cache's guard circles, and the wall beside the bush run.
  fill(w, 23, 7, 25, 11, Tile.Wall); fill(w, 27, 12, 27, 16, Tile.Wall);
  // Bushes: the west stepping stones, a waiting bush by the north gap, the east run, the south strip's cover.
  for (const y of [5, 9, 13]) fill(w, 1, y, 2, y + 1, Tile.Bush);
  fill(w, 8, 1, 9, 1, Tile.Bush);
  fill(w, 23, 1, 24, 2, Tile.Bush);
  fill(w, 28, 12, 28, 16, Tile.Bush);
  fill(w, 11, 15, 12, 15, Tile.Bush); fill(w, 16, 18, 17, 18, Tile.Bush);
  fill(w, 22, 17, 23, 18, Tile.Bush);
  for (const g of GATE) w.set(g.x, g.y, Tile.Wall);
  w.start = { ...ENTRY };
  return w;
}

/** The level as text, for notes: `#` wall, `"` bush, `=` gate, `S` start and exit, `G` the cache. */
export function hedgeAscii(): string {
  const w = hedgeWorld(), rows: string[] = [];
  for (let y = 0; y < H; y++) {
    let r = '';
    for (let x = 0; x < W; x++) {
      r += GATE.some(g => g.x === x && g.y === y) ? '=' : x === CACHE.x && y === CACHE.y ? 'G' : isStart(x, y) ? 'S'
        : w.isWall(x, y) ? '#' : w.isBush(x, y) ? '"' : '.';
    }
    rows.push(r);
  }
  return rows.join('\n');
}

type State = 'patrol' | 'chase' | 'search' | 'return';
interface Guard {
  def: (typeof GUARDS)[number];
  sprite: Sprite; mark: Text; bar: Graphics;
  tile: Point; from: Point; t: number; dur: number; facing: number;
  route: Waypoint[]; leg: number; waitUntil: number;
  state: State; meter: number; lastSeen: Point | null; searchUntil: number; lookAt: number;
  sight: Set<number>; sees: boolean;
}

export function buildHedge(ctx: RoomContext): RoomScene {
  const { world, atlases } = ctx;
  const key = (p: Point) => p.y * W + p.x;

  // ------------------------------------------------ the garden, flat
  const g = new Graphics();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    g.rect(x * B, y * B, B, B).fill((x + y) % 2 ? 0x5f8a44 : 0x67934a);
    if (isStart(x, y)) g.rect((x + 0.06) * B, (y + 0.06) * B, 0.88 * B, 0.88 * B).fill({ color: 0x4a8fe0, alpha: 0.5 }).stroke({ color: 0x4a8fe0, width: 3 });
  }
  const bushes = new Graphics();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!world.isBush(x, y)) continue;
    bushes.rect(x * B, y * B, B, B).fill(0x2f5a2a);
    for (const [ox, oy, r] of [[0.28, 0.3, 0.26], [0.72, 0.32, 0.24], [0.5, 0.7, 0.3], [0.2, 0.75, 0.2], [0.8, 0.75, 0.2]])
      bushes.circle((x + ox) * B, (y + oy) * B, r * B).fill(0x3d7434);
    bushes.circle((x + 0.45) * B, (y + 0.4) * B, 0.1 * B).fill(0x5a9a46);
  }
  const overlay = new Graphics();
  // The gate: walls in the world while shut, drawn apart so it can open.
  const gate = new Graphics();
  for (const p of GATE) {
    gate.rect(p.x * B, p.y * B, B, B).fill(0x6b4a2a);
    for (let i = 0; i < 4; i++) gate.rect((p.x + 0.1 + i * 0.22) * B, (p.y + 0.05) * B, 0.12 * B, 0.9 * B).fill(0x8a6338);
  }
  // The outdoor walls, but not over the gate.
  const walls = new World(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) walls.set(x, y, world.at(x, y));
  for (const p of GATE) walls.set(p.x, p.y, Tile.Ground);
  ctx.ground.addChild(g, bushes, overlay, gate, buildWallShadows(walls));
  buildWalls(walls, atlases, c => ctx.sorted.addChild(c));

  const gemFrame = atlases.sprite('characters', 'gem-cluster', 0), gem = new Sprite(gemFrame.texture);
  gem.anchor.set(gemFrame.anchorX / gemFrame.width, gemFrame.anchorY / gemFrame.height);
  gem.scale.set(B / 40);
  gem.position.set((CACHE.x + 0.5) * B, (CACHE.y + 0.72) * B);
  gem.zIndex = gem.y;
  ctx.sorted.addChild(gem);

  // ------------------------------------------------ the guards
  const marks = new Container();
  ctx.over.addChild(marks);
  const guards: Guard[] = GUARDS.map(def => {
    const f = atlases.sprite('characters', def.sprite, 0), sprite = new Sprite(f.texture);
    sprite.anchor.set(f.anchorX / f.width, f.anchorY / f.height);
    sprite.scale.set(B / 40);
    ctx.sorted.addChild(sprite);
    const mark = new Text({ text: '!', style: { fontFamily: 'monospace', fontSize: 44, fontWeight: 'bold', fill: 0xffffff, stroke: { color: 0x000000, width: 7 } } });
    mark.anchor.set(0.5, 1);
    const bar = new Graphics();
    marks.addChild(bar, mark);
    const start = { x: def.route[0].x, y: def.route[0].y };
    return {
      def, sprite, mark, bar, tile: { ...start }, from: { ...start }, t: 1, dur: 1, facing: 1, route: def.route, leg: 0, waitUntil: 0,
      state: 'patrol', meter: 0, lastSeen: null, searchUntil: 0, lookAt: 0, sight: new Set(), sees: false,
    };
  });

  // ------------------------------------------------ the HUD
  const hud = document.createElement('div');
  Object.assign(hud.style, {
    position: 'fixed', top: '12px', left: '50%', transform: 'translateX(-50%)', zIndex: '50', pointerEvents: 'none',
    font: '16px var(--pixel, monospace)', color: '#fff', background: 'rgba(10,12,18,0.78)', padding: '8px 14px',
    border: '2px solid #444a58', whiteSpace: 'pre', textAlign: 'center', display: 'none', letterSpacing: '0.06em',
  } as Partial<CSSStyleDeclaration>);
  document.body.appendChild(hud);
  const banner = document.createElement('div');
  Object.assign(banner.style, {
    position: 'fixed', top: '40%', left: '50%', transform: 'translate(-50%,-50%)', zIndex: '50', pointerEvents: 'none',
    font: '28px var(--pixel, monospace)', color: '#fff', background: 'rgba(10,12,18,0.88)', padding: '18px 28px',
    border: '3px solid #c9a24a', whiteSpace: 'pre', textAlign: 'center', display: 'none', letterSpacing: '0.06em', lineHeight: '1.5',
  } as Partial<CSSStyleDeclaration>);
  document.body.appendChild(banner);

  // ------------------------------------------------ the run
  let phase: 'ready' | 'running' | 'caught' | 'won' = 'ready';
  let t0 = 0, clock = 0, spotted = 0, caughtAt = 0, taken = false, attempts = 1, best = Infinity;
  let bush = { cluster: -1, since: 0 };
  let shown = '', shownBanner = '', hiddenNow = false;

  const resetGuards = () => {
    for (const gd of guards) {
      const s = gd.def.route[0];
      Object.assign(gd, { tile: { x: s.x, y: s.y }, from: { x: s.x, y: s.y }, t: 1, route: gd.def.route, leg: 0, waitUntil: 0, state: 'patrol', meter: 0, lastSeen: null, sees: false });
    }
  };
  const setGate = (open: boolean) => {
    for (const p of GATE) world.set(p.x, p.y, open ? Tile.Ground : Tile.Wall);
    gate.alpha = open ? 0.25 : 1;
  };
  const restart = (again: boolean, respawn = true) => {
    phase = 'ready'; clock = 0; spotted = 0; taken = false; gem.visible = true; bush = { cluster: -1, since: 0 };
    if (again) attempts++;
    setGate(false);
    resetGuards();
    if (respawn) ctx.respawn();
  };

  /** A king-step path's first step toward `goal` (to within `within`), over walkable tiles; bushes only if `bushes`. */
  const stepTo = (from: Point, goal: Point, within: number, bushes: boolean): Point | null => {
    if (cheb(from, goal) <= within) return null;
    const prev = new Map<number, number>([[key(from), -1]]), queue = [from];
    for (let i = 0; i < queue.length; i++) {
      const p = queue[i];
      if (cheb(p, goal) <= within) {
        let k = key(p);
        while (prev.get(k) !== key(from)) k = prev.get(k)!;
        return { x: k % W, y: Math.floor(k / W) };
      }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const q = { x: p.x + dx, y: p.y + dy }, kq = key(q);
        if (prev.has(kq) || !world.walkable(q.x, q.y) || (!bushes && world.isBush(q.x, q.y) && !(q.x === goal.x && q.y === goal.y))) continue;
        prev.set(kq, key(p));
        queue.push(q);
      }
    }
    return null;
  };
  const go = (gd: Guard, to: Point, dur: number) => {
    if (to.x !== gd.tile.x) gd.facing = Math.sign(to.x - gd.tile.x);
    gd.from = gd.tile; gd.tile = to; gd.t = 0;
    gd.dur = dur * (to.x !== gd.from.x && to.y !== gd.from.y ? 1.3 : 1);
  };
  /** The route's nearest waypoint, to take up again. */
  const rejoin = (gd: Guard) => {
    let best = 0;
    gd.route.forEach((w, i) => { if (cheb(w, gd.tile) < cheb(gd.route[best], gd.tile)) best = i; });
    gd.leg = best;
  };

  const opaque = (x: number, y: number) => !world.inBounds(x, y) || world.isWall(x, y) || world.isBush(x, y);
  const look = (gd: Guard) => {
    gd.sight.clear();
    computeFov(gd.tile.x, gd.tile.y, SIGHT, opaque, (x, y) => { if (world.inBounds(x, y)) gd.sight.add(y * W + x); });
  };

  const drawOverlay = () => {
    overlay.clear();
    for (const gd of guards) {
      const alarmed = gd.state === 'chase';
      const color = alarmed ? 0xff3030 : gd.state === 'search' ? 0xffa030 : gd.def.color;
      for (const i of gd.sight) {
        const x = i % W, y = Math.floor(i / W);
        if (world.isWall(x, y)) continue;
        overlay.rect(x * B + 2, y * B + 2, B - 4, B - 4).fill({ color, alpha: alarmed ? 0.34 : 0.26 });
      }
    }
  };

  const fmt = (s: number) => s.toFixed(1);
  const drawHud = (hidden: boolean, inBush: boolean, time: number) => {
    const status = phase === 'caught' ? '<span style="color:#ff5050">CAUGHT</span>'
      : hidden ? '<span style="color:#9dff7a">HIDDEN</span>'
      : inBush ? `<span style="color:#c8e0a0">HIDING ${fmt(Math.max(0, BUSH_HIDE - (time - bush.since)))}</span>`
      : guards.some(gd => gd.state === 'chase') ? '<span style="color:#ff5050">SPOTTED!</span>' : '<span style="color:#8a90a0">UNSEEN</span>';
    const html = `GEMS ${taken ? '<span style="color:#ff9df2">TAKEN</span> - GET OUT' : 'AT THE FAR END'}   TIME ${fmt(clock)}   SPOTTED ${spotted}\n${status}   <span style="color:#8a90a0">TRY ${attempts}   R RESTART</span>`;
    if (html !== shown) { hud.innerHTML = html; shown = html; }
    const b = phase === 'won'
      ? `<span style="color:#f2c94c">ESCAPED WITH THE GEMS</span>\nTIME ${fmt(clock)}   SPOTTED ${spotted}\nBEST ${fmt(best)}   TRIES ${attempts}\n<span style="color:#8a90a0">R TO PLAY AGAIN</span>`
      : phase === 'caught' ? '<span style="color:#ff5050">CAUGHT!</span>' : '';
    if (b !== shownBanner) { banner.innerHTML = b; banner.style.display = b ? 'block' : 'none'; shownBanner = b; }
  };

  resetGuards();
  for (const gd of guards) look(gd);

  const scene: RoomScene & { hedge: unknown } = {
    entry: { ...ENTRY, facing: 1 },
    camera: { hold: { x0: 0, y0: 0, x1: W * B, y1: H * B }, margin: 3 * B, bounds: { x0: -B, y0: -B, x1: (W + 1) * B, y1: (H + 1) * B } },
    // The whole garden in view: the guards' sight is the information.
    view: () => ({ x: (W * B) / 2, y: (H * B) / 2 - 0.4 * B, zoom: 0.53 }),
    stealth: {
      champion: 'Tavi',
      held: () => phase === 'caught' || phase === 'won',
      restart: () => restart(true),
    },
    enter(on) {
      hud.style.display = on ? 'block' : 'none';
      if (!on) { banner.style.display = 'none'; shownBanner = ''; } else restart(false, false);
    },
    // For scripted checks: the run and the guards.
    hedge: {
      get phase() { return phase; }, get spotted() { return spotted; }, get taken() { return taken; }, get clock() { return clock; },
      get attempts() { return attempts; },
      raw: guards,
      guards: () => guards.map(gd => ({ x: gd.tile.x, y: gd.tile.y, state: gd.state, meter: gd.meter, sees: gd.sees, moving: gd.t < 1, leg: gd.leg, waiting: gd.waitUntil, sight: [...gd.sight] })),
      hidden: () => hiddenNow,
      ascii: hedgeAscii,
    },
    update({ dt, time }) {
      const p = ctx.playerTile();
      // The bush clock: a step into another cluster, or off bushes, starts it again.
      const cluster = bushCluster(world, p);
      if (cluster !== bush.cluster) bush = { cluster, since: time };
      const hidden = cluster >= 0 && time - bush.since >= BUSH_HIDE;
      hiddenNow = hidden;

      // The beat over, everything starts again; the player's tile is the start's from the next frame.
      if (phase === 'caught' && time - caughtAt >= CAUGHT_BEAT) { restart(true); return; }
      if (phase === 'ready' && !isStart(p.x, p.y)) { phase = 'running'; t0 = time; }
      if (phase === 'running') clock = time - t0;

      // The cache, and with it the gate and the middle guard's new route.
      if (phase === 'running' && !taken && p.x === CACHE.x && p.y === CACHE.y) {
        taken = true; gem.visible = false; setGate(true);
        for (const gd of guards) if (gd.def.after) { gd.route = gd.def.after; if (gd.state === 'patrol') gd.state = 'return'; rejoin(gd); }
      }
      if (phase === 'running' && taken && isStart(p.x, p.y)) { phase = 'won'; best = Math.min(best, clock); }

      const live = phase === 'running' || phase === 'ready';
      for (const gd of guards) {
        // Moving.
        if (gd.t < 1) gd.t = Math.min(1, gd.t + dt / gd.dur);
        if (gd.t >= 1) look(gd);
        // Seeing the player.
        const seen = live && gd.sight.has(key(p)) && (!hidden || bushCluster(world, gd.tile) === cluster);
        gd.sees = seen;
        if (seen) gd.meter = Math.min(1, gd.meter + dt / GRACE);
        else if (gd.state !== 'chase') gd.meter = Math.max(0, gd.meter - dt / 1.2);
        if (seen && gd.meter >= 1) {
          if (gd.state !== 'chase') spotted++;
          gd.state = 'chase';
          gd.lastSeen = { ...p };
        }
        if (seen && gd.state === 'chase' && cheb(gd.tile, p) <= 1 && phase === 'running') { phase = 'caught'; caughtAt = time; }
        if (!live || gd.t < 1) continue;
        // Deciding the next step.
        if (gd.state === 'chase') {
          if (!seen) { gd.state = 'search'; gd.searchUntil = Infinity; }
          else { const s = stepTo(gd.tile, p, 1, true); if (s) go(gd, s, CHASE_STEP); continue; }
        }
        if (gd.state === 'search') {
          const s = gd.lastSeen && gd.searchUntil === Infinity ? stepTo(gd.tile, gd.lastSeen, world.isBush(gd.lastSeen.x, gd.lastSeen.y) ? 1 : 0, false) : null;
          if (s) { go(gd, s, CHASE_STEP * 1.2); continue; }
          if (gd.searchUntil === Infinity) { gd.searchUntil = time + SEARCH; gd.lookAt = time; }
          // Looking round where it lost them.
          if (time >= gd.lookAt) { gd.facing = -gd.facing; gd.lookAt = time + 0.7; }
          if (time < gd.searchUntil) continue;
          gd.state = 'return'; gd.meter = 0; rejoin(gd);
        }
        const w = gd.route[gd.leg];
        const s = stepTo(gd.tile, w, 0, false);
        if (s) { go(gd, s, gd.state === 'return' ? RETURN_STEP : PATROL_STEP); continue; }
        if (gd.state === 'return') { gd.state = 'patrol'; gd.waitUntil = time + w.wait; }
        if (gd.waitUntil === 0) gd.waitUntil = time + w.wait;
        if (time >= gd.waitUntil) { gd.leg = (gd.leg + 1) % gd.route.length; gd.waitUntil = 0; }
      }

      // Drawing the guards, their marks and their sight.
      for (const gd of guards) {
        const e = gd.t, x = gd.from.x + (gd.tile.x - gd.from.x) * e, y = gd.from.y + (gd.tile.y - gd.from.y) * e;
        const hop = Math.sin(Math.PI * e) * B * 0.12 * (e < 1 ? 1 : 0);
        gd.sprite.position.set((x + 0.5) * B, (y + 0.72) * B - hop);
        gd.sprite.scale.x = gd.facing * (B / 40);
        gd.sprite.zIndex = (y + 0.72) * B;
        const head = { x: (x + 0.5) * B, y: (y - 0.55) * B };
        gd.mark.position.set(head.x, head.y);
        gd.bar.clear();
        if (gd.state === 'chase') { gd.mark.text = '!'; gd.mark.style.fill = 0xff3030; gd.mark.alpha = 1; }
        else if (gd.state === 'search') { gd.mark.text = '?'; gd.mark.style.fill = 0xffb040; gd.mark.alpha = 1; }
        else if (gd.meter > 0) {
          gd.mark.text = '!'; gd.mark.style.fill = 0xffe070; gd.mark.alpha = 0.35 + 0.65 * gd.meter;
          // The filling meter beside it.
          const bx = head.x + 16, by = head.y - 4, h = 34;
          gd.bar.rect(bx, by - h, 8, h).fill({ color: 0x000000, alpha: 0.7 });
          gd.bar.rect(bx + 1, by - 1 - (h - 2) * gd.meter, 6, (h - 2) * gd.meter).fill(0xffe070);
        } else gd.mark.alpha = 0;
      }
      drawOverlay();
      drawHud(hidden, cluster >= 0, time);
    },
  };
  return scene;
}
