import { writeFileSync, mkdirSync } from 'fs';
const require_fs = () => ({ writeFileSync });
// Builds the Dash Gauntlet's map from rects, prints it, and checks it: every walk component has a cluster (or is the
// goal), the goal is reachable from every reachable state, and the fastest route's time and dash count.
const W = 50, H = 19;
const g = Array.from({ length: H }, () => Array(W).fill(' '));
const rect = (x0, x1, y0, y1, c = '.') => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g[y][x] = c; };
const at = (x, y, c) => { g[y][x] = c; };

// I0, the start
rect(1, 8, 7, 12); rect(1, 2, 9, 10, 'S'); at(5, 7, 'C');
// I1, then a wall in the gap: straight east is blocked, its corners dash round
rect(10, 12, 8, 10); at(11, 10, 'C'); rect(13, 13, 8, 10, '#');
// I2, the branch
rect(14, 19, 8, 11); at(16, 8, 'C');
// Risky: stepping stones, each with a cluster on a pedestal over the void
if (!process.env.SAFE) { at(21, 9, '.'); at(21, 8, 'K'); }
at(23, 10, '.'); at(23, 11, 'K');
at(25, 9, '.'); at(25, 8, 'K');
at(27, 10, '.'); at(27, 11, 'K');
// Safe: down, along and back up, walls making the walk long
rect(13, 15, 13, 17); rect(16, 21, 14, 17); rect(17, 17, 14, 16, '#'); rect(19, 19, 15, 17, '#'); at(21, 17, 'C');
rect(23, 27, 15, 17); at(23, 17, 'C');
rect(29, 31, 13, 14); at(31, 14, 'C');
// M, the merge
rect(29, 34, 7, 11); at(29, 7, 'C');
// The pads either side of a pedestal cluster: only E lines up the next dash
rect(36, 37, 8, 10); at(36, 11, 'K'); rect(36, 37, 12, 13);
// N, then the goal
rect(39, 44, 13, 17); rect(41, 41, 13, 15, '#'); at(44, 17, 'C');
rect(46, 48, 14, 16, 'G');

const rows = g.map(r => r.join(''));
console.log(rows.map((r, y) => String(y).padStart(2) + ' |' + r + '|').join('\n'));
console.log('    ' + Array.from({ length: W }, (_, x) => x % 10).join(''));

const ground = (x, y) => x >= 0 && y >= 0 && x < W && y < H && '.SGC'.includes(g[y][x]);
const camp = (x, y) => x >= 0 && y >= 0 && x < W && y < H && 'CK'.includes(g[y][x]);
const wall = (x, y) => x < 0 || y < 0 || x >= W || y >= H || g[y][x] === '#';
const walk = (x, y) => ground(x, y) && !camp(x, y);
const goal = (x, y) => g[y]?.[x] === 'G';
const nearCamp = (x, y) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (camp(x + dx, y + dy)) return true; return false; };

// Dash landings from (x,y): 2 king steps, not through walls or camps (all alive but the one just broken: ignored).
function landings(x, y) {
  const seen = new Set([`${x},${y}`]); let front = [[x, y]]; const out = [];
  for (let s = 0; s < 2; s++) {
    const next = [];
    for (const [px, py] of front) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const qx = px + dx, qy = py + dy, k = `${qx},${qy}`;
      if (seen.has(k) || wall(qx, qy) || camp(qx, qy)) continue;
      seen.add(k); next.push([qx, qy]); if (walk(qx, qy)) out.push([qx, qy]);
    }
    front = next;
  }
  return out;
}

// Components
const comp = new Map(); let n = 0; const comps = [];
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  if (!walk(x, y) || comp.has(`${x},${y}`)) continue;
  const stack = [[x, y]], tiles = []; comp.set(`${x},${y}`, n);
  while (stack.length) {
    const [px, py] = stack.pop(); tiles.push([px, py]);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const k = `${px + dx},${py + dy}`;
      if (walk(px + dx, py + dy) && !comp.has(k)) { comp.set(k, n); stack.push([px + dx, py + dy]); }
    }
  }
  comps.push(tiles); n++;
}
for (const [i, t] of comps.entries()) {
  const c = t.some(([x, y]) => nearCamp(x, y)), gl = t.some(([x, y]) => goal(x, y));
  if (!c && !gl) console.log('NO CLUSTER: component', i, t.slice(0, 3));
}

// Dijkstra over (x, y, ready). Times: step 0.2, diagonal 0.26, hit HIT, dash DASH (input + motion).
function solve(HIT, DASH) {
  const key = (x, y, r) => (y * W + x) * 2 + r, dist = new Map(), prev = new Map();
  const start = [2, 10, 0];
  const pq = [[0, ...start]]; dist.set(key(...start), 0);
  let best = null;
  while (pq.length) {
    pq.sort((a, b) => a[0] - b[0]);
    const [d, x, y, r] = pq.shift();
    if (d > dist.get(key(x, y, r))) continue;
    if (goal(x, y)) { best = [d, x, y, r]; break; }
    const push = (nd, nx, ny, nr, how) => {
      const k = key(nx, ny, nr);
      if (nd < (dist.get(k) ?? Infinity)) { dist.set(k, nd); prev.set(k, [key(x, y, r), how]); pq.push([nd, nx, ny, nr]); }
    };
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && walk(x + dx, y + dy)) push(d + (dx && dy ? 0.26 : 0.2), x + dx, y + dy, r, `walk ${x + dx},${y + dy}`);
    if (!r && nearCamp(x, y)) { let c; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (camp(x + dx, y + dy)) c = `${x + dx},${y + dy}`; push(d + HIT, x, y, 1, `hit ${c}`); }
    if (r) for (const [lx, ly] of landings(x, y)) push(d + DASH, lx, ly, 0, `dash ${x},${y}->${lx},${ly}`);
  }
  let k = key(best[1], best[2], best[3]); const path = [];
  while (prev.has(k)) { const [p, how] = prev.get(k); path.push(how); k = p; }
  path.reverse();
  return { time: best[0], dashes: path.filter(h => h.startsWith('dash')), steps: path.filter(h => h.startsWith('walk')).length, path };
}
for (const [h, d] of [[0.25, 0.25], [0.5, 0.5], [0.8, 0.8]]) {
  const s = solve(h, d);
  console.log(`HIT ${h} DASH ${d}: ${s.time.toFixed(2)} s, ${s.dashes.length} dashes, ${s.steps} steps`);
  if (h === 0.5) { console.log(s.dashes.join(' | ')); mkdirSync('.tmp', { recursive: true }); require_fs().writeFileSync('.tmp/route.json', JSON.stringify(s.path)); }
}

// Every reachable state can still reach the goal (clusters regrow, so a hit is always possible next to one).
{
  const key = (x, y, r) => `${x},${y},${r}`, seen = new Set(), order = [], adj = new Map();
  const stack = [[2, 10, 0]]; seen.add(key(2, 10, 0));
  while (stack.length) {
    const [x, y, r] = stack.pop(); order.push([x, y, r]); const out = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && walk(x + dx, y + dy)) out.push([x + dx, y + dy, r]);
    if (!r && nearCamp(x, y)) out.push([x, y, 1]);
    if (r) for (const [lx, ly] of landings(x, y)) out.push([lx, ly, 0]);
    adj.set(key(x, y, r), out.map(s => key(...s)));
    for (const s of out) if (!seen.has(key(...s))) { seen.add(key(...s)); stack.push(s); }
  }
  // Reverse reachability from goal states.
  const rev = new Map();
  for (const [k, out] of adj) for (const o of out) (rev.get(o) ?? rev.set(o, []).get(o)).push(k);
  const good = new Set(order.filter(([x, y]) => goal(x, y)).map(s => key(...s))), q = [...good];
  while (q.length) for (const p of rev.get(q.pop()) ?? []) if (!good.has(p)) { good.add(p); q.push(p); }
  const bad = order.filter(s => !good.has(key(...s)));
  console.log(`states ${order.length}, stuck ${bad.length}`, bad.slice(0, 5));
}
console.log(JSON.stringify(rows, null, 0));
