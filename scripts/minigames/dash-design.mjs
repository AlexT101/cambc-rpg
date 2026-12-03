// Checks and solves a Dash Gauntlet course (src/game/rooms/dash-levels.ts): node scripts/minigames/dash-design.mjs [LEVEL]
// (1-based; all levels if left out). For each level it prints the map, then checks:
//   - every walking component has a cluster within reach (or is the goal), so nobody is left without a dash;
//   - the fastest route with keyed dashes only (the held way, exactly 2 tiles, from where that way can't be walked, as
//     holding it would walk) and with the pointer too (any tile within 2), at three speeds of play;
//   - every state reachable without falling can still reach the goal, keyed and with the pointer;
//   - how many of the 8 keyed aims fall into a hole at each dash of the keyed route (the line's risk);
// and writes the keyed route to .tmp/route-<level>.json for dash-run.mjs.
//
// The rules, as the room plays them (`breakables.fall` in Game.dash): a dash goes up to 2 king steps by a path that
// avoids walls and live clusters (a diagonal step checks only the tile stepped onto), and lands exactly on the tile
// aimed at: floor lands, a hole falls (a failure), a wall or cluster fails the cast. A hit breaks an adjacent cluster
// (8 neighbours) and readies the dash; the broken cluster stays down for the dash that follows (it regrows after 3 s).
import { mkdirSync, writeFileSync } from 'fs';
import { DASH_LEVELS, DASH_REGROW as REGROW } from '../../src/game/rooms/dash-levels.ts';

const pick = process.argv[2] ? [Number(process.argv[2]) - 1] : DASH_LEVELS.map((_, i) => i);
let failed = false;
for (const i of pick) {
  const L = DASH_LEVELS[i];
  if (!L) { console.log(`no level ${i + 1}`); process.exit(1); }
  console.log(`\n===== Level ${i + 1}`);
  if (!check(L, i + 1)) failed = true;
}
process.exit(failed ? 1 : 0);

function check(L, n) {
  const g = L.map, H = g.length, W = g[0].length;
  let ok = true;
  const bad = msg => { ok = false; console.log('FAIL ' + msg); };
  if (g.some(r => r.length !== W)) bad('rows differ in width');
  console.log(g.map((r, y) => String(y).padStart(2) + ' |' + r + '|').join('\n'));
  console.log('    ' + Array.from({ length: W }, (_, x) => x % 10).join(''));

  const at = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? g[y][x] : ' ');
  const camps = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ('CK'.includes(at(x, y))) camps.push([x, y]);
  const campId = (x, y) => camps.findIndex(([cx, cy]) => cx === x && cy === y);
  const wall = (x, y) => at(x, y) === '#';
  const hole = (x, y) => ' K'.includes(at(x, y));
  // The exit is floor, but stepping on it leaves: the solver never does.
  const walk = (x, y) => '.SG'.includes(at(x, y));
  const goal = (x, y) => at(x, y) === 'G';
  const near = (x, y) => { const out = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const c = campId(x + dx, y + dy); if (c >= 0) out.push(c); } return out; };
  if (!walk(L.entry.x, L.entry.y) || at(L.entry.x, L.entry.y) !== 'S') bad('entry is not on the start pad');

  // Tiles a dash path reaches in up to 2 king steps, cluster `down` broken.
  function reach(x, y, down) {
    const block = (qx, qy) => qx < 0 || qy < 0 || qx >= W || qy >= H || wall(qx, qy) || ('CK'.includes(at(qx, qy)) && campId(qx, qy) !== down);
    const seen = new Set([`${x},${y}`]); let front = [[x, y]];
    for (let s = 0; s < 2; s++) {
      const next = [];
      for (const [px, py] of front) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const qx = px + dx, qy = py + dy, k = `${qx},${qy}`;
        if (seen.has(k) || block(qx, qy)) continue;
        seen.add(k); next.push([qx, qy]);
      }
      front = next;
    }
    return seen;
  }
  // Where a dash aimed at each tile goes: { land } or { fall }, null where the cast fails. `keyed`: the 8 aims of 2.
  function dashes(x, y, down, keyed) {
    const seen = reach(x, y, down), out = [];
    const aims = [];
    // A held way that can be walked walks instead (the room's `step`: a diagonal doesn't slide along an edge).
    const steps = (qx, qy) => walk(qx, qy) || (down >= 0 && at(qx, qy) === 'C' && campId(qx, qy) === down);
    if (keyed) { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && !steps(x + dx, y + dy)) aims.push([x + 2 * dx, y + 2 * dy]); }
    else for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (dx || dy) aims.push([x + dx, y + dy]);
    for (const [ax, ay] of aims) {
      if (!seen.has(`${ax},${ay}`)) continue;
      if (hole(ax, ay)) out.push({ fall: [ax, ay] });
      else if (walk(ax, ay)) out.push({ land: [ax, ay] });
    }
    return out;
  }

  // Walking components: each needs a cluster in reach of one of its tiles, or the goal.
  const comp = new Map(); const comps = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!walk(x, y) || comp.has(`${x},${y}`)) continue;
    const stack = [[x, y]], tiles = []; comp.set(`${x},${y}`, comps.length);
    while (stack.length) {
      const [px, py] = stack.pop(); tiles.push([px, py]);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const k = `${px + dx},${py + dy}`;
        if (walk(px + dx, py + dy) && !comp.has(k)) { comp.set(k, comps.length); stack.push([px + dx, py + dy]); }
      }
    }
    comps.push(tiles);
  }
  for (const t of comps) if (!t.some(([x, y]) => near(x, y).length) && !t.some(([x, y]) => goal(x, y))) bad(`no cluster in reach of the floor at ${t[0]}`);

  // States: x, y, whether the dash is ready, and the cluster last broken (-1: none), which is still down: a dash path
  // may cross it and a body walk over a floor one, and hitting it again waits out its regrowth.
  const key = (x, y, r, d) => `${x},${y},${r},${d}`;
  const onDown = (x, y, d) => d >= 0 && at(x, y) === 'C' && campId(x, y) === d;
  function moves(x, y, r, d, keyed, HIT = 0.5, DASH = 0.5) {
    const out = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && (walk(x + dx, y + dy) || onDown(x + dx, y + dy, d)))
      out.push({ to: [x + dx, y + dy, r, d], cost: dx && dy ? 0.26 : 0.2, how: `walk ${x + dx},${y + dy}` });
    if (!onDown(x, y, d)) for (const c of near(x, y)) out.push({ to: [x, y, 1, c], cost: HIT + (c === d ? REGROW : 0), how: `hit ${camps[c].join(',')}` });
    if (r) for (const m of dashes(x, y, d, keyed)) if (m.land) out.push({ to: [...m.land, 0, d], cost: DASH, how: `dash ${x},${y}->${m.land.join(',')}` });
    return out;
  }
  const start = [L.entry.x, L.entry.y, 0, -1];

  function solve(keyed, HIT, DASH) {
    const dist = new Map([[key(...start), 0]]), prev = new Map();
    const pq = [[0, ...start]];
    while (pq.length) {
      pq.sort((a, b) => a[0] - b[0]);
      const [t, x, y, r, d] = pq.shift();
      if (t > dist.get(key(x, y, r, d))) continue;
      if (goal(x, y)) {
        const path = []; let k = key(x, y, r, d);
        while (prev.has(k)) { const [p, how] = prev.get(k); path.push(how); k = p; }
        path.reverse();
        return { time: t, path, dashes: path.filter(h => h.startsWith('dash')), steps: path.filter(h => h.startsWith('walk')).length };
      }
      for (const m of moves(x, y, r, d, keyed, HIT, DASH)) {
        const k = key(...m.to), nt = t + m.cost;
        if (nt < (dist.get(k) ?? Infinity)) { dist.set(k, nt); prev.set(k, [key(x, y, r, d), m.how]); pq.push([nt, ...m.to]); }
      }
    }
    return null;
  }
  for (const keyed of [true, false]) {
    for (const [h, d] of [[0.25, 0.25], [0.5, 0.5], [0.8, 0.8]]) {
      const s = solve(keyed, h, d);
      if (!s) { bad(`no route ${keyed ? 'keyed' : 'with the pointer'}`); break; }
      console.log(`${keyed ? 'keyed  ' : 'pointer'} HIT ${h} DASH ${d}: ${s.time.toFixed(2)} s, ${s.dashes.length} dashes, ${s.steps} steps`);
      if (keyed && h === 0.5) {
        mkdirSync('.tmp', { recursive: true });
        writeFileSync(`.tmp/route-${n}.json`, JSON.stringify(s.path));
        // The risk of each dash on the route: of the 8 keyed aims from its take-off, how many fall.
        let d0 = -1;
        const risk = [];
        for (const how of s.path) {
          if (how.startsWith('hit')) d0 = campId(...how.split(' ')[1].split(',').map(Number));
          if (!how.startsWith('dash')) continue;
          const [x, y] = how.split(' ')[1].split('->')[0].split(',').map(Number);
          risk.push(`${how.split(' ')[1]} (${dashes(x, y, d0, true).filter(m => m.fall).length} of 8 fall)`);
        }
        console.log('  ' + risk.join('\n  '));
      }
    }
  }

  // Every state reachable without falling can still reach the goal.
  for (const keyed of [true, false]) {
    const seen = new Set([key(...start)]), order = [], adj = new Map(), stack = [start];
    while (stack.length) {
      const s = stack.pop(); order.push(s);
      const out = moves(...s, keyed).map(m => m.to);
      adj.set(key(...s), out.map(o => key(...o)));
      for (const o of out) if (!seen.has(key(...o))) { seen.add(key(...o)); stack.push(o); }
    }
    const rev = new Map();
    for (const [k, out] of adj) for (const o of out) (rev.get(o) ?? rev.set(o, []).get(o)).push(k);
    const good = new Set(order.filter(([x, y]) => goal(x, y)).map(s => key(...s))), q = [...good];
    while (q.length) for (const p of rev.get(q.pop()) ?? []) if (!good.has(p)) { good.add(p); q.push(p); }
    const stuck = order.filter(s => !good.has(key(...s)));
    console.log(`${keyed ? 'keyed  ' : 'pointer'} states ${order.length}, stuck ${stuck.length}`, stuck.slice(0, 5).map(s => s.join(',')).join(' '));
    if (stuck.length) bad(`stuck states ${keyed ? 'keyed' : 'with the pointer'}`);
  }
  return ok;
}
