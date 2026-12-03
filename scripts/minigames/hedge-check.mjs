// Scripted checks of the Hedge Garden: node scripts/minigames/hedge-check.mjs [scenario...] (PORT=5183)
// Scenarios (all by default): catch, escape, full (level 1's whole run), bush (moving inside a bush beside a guard: the
// reported bug), probe (a chaser steps into the bush it saw Tavi enter), adjacent (an unalerted guard catches), ward
// (a ward on a bush sees into it and sends its guard), full2 (level 2's whole run), full3, full4 and full5 (levels 3 to
// 5's whole runs), naive (each of levels 3 to 5 played straight to the gems and back, which should be spotted).
import { chromium } from 'playwright-core';

const only = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:${process.env.PORT ?? 5183}/?room=hedge&intro=0`);
await page.waitForFunction(() => window.game && !document.querySelector('.loading') && window.game.level?.room?.hedge, null, { timeout: 90000 });
await page.waitForTimeout(1500);

// The bot: walks king-step BFS paths by holding keys, waits on conditions, logs what happens.
await page.evaluate(() => {
  const g = window.game;
  const room = () => g.level.room, h = () => room().hedge;
  const world = () => g.level.world;
  const keysFor = (dx, dy) => [dx > 0 ? 'd' : dx < 0 ? 'a' : null, dy > 0 ? 's' : dy < 0 ? 'w' : null].filter(Boolean);
  const path = (from, to) => {
    const W = world().width, key = p => p.y * W + p.x, prev = new Map([[key(from), -1]]), q = [from];
    for (let i = 0; i < q.length; i++) {
      const p = q[i];
      if (p.x === to.x && p.y === to.y) { const out = []; let k = key(p); while (k !== key(from)) { out.unshift({ x: k % W, y: Math.floor(k / W) }); k = prev.get(k); } return out; }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const n = { x: p.x + dx, y: p.y + dy };
        if (prev.has(key(n)) || !world().walkable(n.x, n.y)) continue;
        prev.set(key(n), key(p)); q.push(n);
      }
    }
    return null;
  };
  const log = [];
  let watch = null;
  const frame = () => new Promise(r => requestAnimationFrame(r));
  const sample = () => {
    const s = h(), gs = s.guards();
    if (new Set(gs.map(q => `${q.x},${q.y}`)).size < gs.length) window.bot.overlaps++;
    if (s.cluster) for (const q of gs) for (const [from, sight] of [[q.eye ?? q, q.sight], ...(q.ward ? [[q.ward, q.ward.sight]] : [])]) {
      const own = s.cluster(from.x, from.y);
      for (const i of sight) { const x = i % 30, y = Math.floor(i / 30); if (world().isBush(x, y) && s.cluster(x, y) !== own) window.bot.peeks.add(`${x},${y}`); }
    }
    const line = `${s.phase} t=${s.clock.toFixed(1)} p=${g.tile.x},${g.tile.y} spotted=${s.spotted} hidden=${s.hidden()} ` + gs.map((q, i) => `G${i + 1}(${q.x},${q.y} ${q.state} ${q.meter.toFixed(2)})`).join(' ');
    const sig = `${s.phase} ${s.spotted} ${s.hidden()} ${s.taken} ` + gs.map(q => q.state).join(' ');
    if (sig !== watch) { watch = sig; log.push(line); }
  };
  window.bot = {
    log, h, g,
    async walk(x, y, timeout = 20) {
      const t0 = performance.now();
      while (g.tile.x !== x || g.tile.y !== y) {
        const ph = h().phase;
        if (ph === 'caught' || ph === 'won') { g.keys.clear(); return ph; }
        const p = path(g.tile, { x, y });
        if (!p) { g.keys.clear(); return 'nopath'; }
        g.keys.clear();
        for (const k of keysFor(p[0].x - g.tile.x, p[0].y - g.tile.y)) g.keys.add(k);
        await frame(); sample();
        if (performance.now() - t0 > timeout * 1000) { g.keys.clear(); return 'timeout'; }
      }
      g.keys.clear();
      return 'ok';
    },
    async until(fn, timeout = 30) {
      const t0 = performance.now();
      while (!fn(h().guards(), h(), g)) {
        await frame(); sample();
        const ph = h().phase;
        if (ph === 'caught') return 'caught';
        if (performance.now() - t0 > timeout * 1000) return 'timeout';
      }
      return 'ok';
    },
    async sleep(s) { const t0 = performance.now(); while (performance.now() - t0 < s * 1000) { await frame(); sample(); } },
    place(x, y) { g.switchLevel({ level: 'hedge', x, y }); },
    restart() { g.restartMinigame(); },
    // Plays level n (from 0) from its start, as the card's level buttons do.
    level(n) { g.arcade.level = n; g.restartMinigame(); },
    // Stands guard i still on (x, y), watching.
    freeze(i, x, y) { Object.assign(h().raw[i], { tile: { x, y }, from: { x, y }, eye: { x: -1, y: -1 }, t: 1, route: [{ x, y, wait: 1e9 }], leg: 0, waitUntil: 0, state: 'patrol', meter: 0 }); },
    overlaps: 0,
    // Bush tiles any guard or ward has seen outside its own bush, since the last reset.
    peeks: new Set(),
  };
});

const run = async (name, body, arg) => {
  if (only.length && !only.includes(name)) return;
  console.log(`\n=== ${name}`);
  const result = await page.evaluate(body, arg);
  const log = await page.evaluate(() => window.bot.log.splice(0));
  for (const l of log) console.log('  ', l);
  console.log('RESULT', name, JSON.stringify(result));
};

// 1. Spotted with the grace, chased and caught, then everything reset with the cache back.
await run('catch', async () => {
  const b = window.bot;
  b.level(0);
  await b.sleep(0.5);
  b.place(28, 8);
  await b.walk(28, 9);
  const taken = b.h().taken, gateOpen = b.g.level.world.at(7, 16) !== 2;
  let graceSeen = false;
  const r = await b.until(gs => { if (gs[2].meter > 0 && gs[2].meter < 1) graceSeen = true; return false; }, 25);
  await b.sleep(0.3);
  const during = b.h().phase;
  // The game-over overlay, after the caught beat (in game time, which a slow headless browser runs slow).
  const t0 = performance.now();
  while (!document.querySelector('.mg-overlay') && performance.now() - t0 < 8000) await b.sleep(0.1);
  const overlay = document.querySelector('.mg-overlay')?.innerText ?? 'none';
  b.restart();
  await b.sleep(0.2);
  const h = b.h(), gs = h.guards();
  return { overlay, taken, gateOpen, graceSeen, end: r, during, after: h.phase, takenAfter: h.taken, gateShut: b.g.level.world.at(7, 16) === 2, player: b.g.tile, guardsHome: gs.map(q => `${q.x},${q.y}`).join(' '), attempts: h.attempts };
});

// 2. Spotted by the cache, escaping down the bush run.
await run('escape', async () => {
  const b = window.bot;
  b.level(0);
  await b.sleep(0.5);
  b.place(28, 9);
  const r = await b.until(gs => gs[2].state === 'chase', 20);
  const spotted = b.h().spotted, chaser = b.h().guards()[2];
  const w = await b.walk(28, 14);
  const after = b.h().guards()[2];
  const states = new Set();
  const r2 = await b.until(gs => { states.add(gs[2].state); return gs[2].state === 'patrol' && states.has('search'); }, 20);
  return { spottedAt: r, spotted, chaserAt: `${chaser.x},${chaser.y}`, chaserWhenInBush: `${after.x},${after.y} ${after.state}`, walk: w, end: r2, states: [...states], phase: b.h().phase };
});

// 3. The whole run: in through the west lawn and the north strip, the cache, out by the bush run and the south strip.
await run('full', async () => {
  const b = window.bot;
  b.level(0);
  await b.sleep(0.5);
  b.overlaps = 0; b.peeks.clear();
  const steps = [];
  const step = async (label, p) => { const r = await p; steps.push(`${label}:${r}`); if (r !== 'ok') throw new Error(`${label}:${r}`); };
  try {
    // West: G1 north, then to the first bush; hide; wait for it to come and go back north.
    await step('wait G1 north', b.until(gs => gs[0].y <= 4));
    await step('bush 1', b.walk(1, 13));
    await step('wait G1 at top', b.until(gs => gs[0].y <= 3 && b.h().hidden()));
    await step('bush 2', b.walk(1, 9));
    await step('wait G1 south', b.until(gs => gs[0].y >= 12 && b.h().hidden(), 40));
    await step('north', b.walk(1, 7));
    await step('to the gap', b.walk(9, 1));
    // North strip: wait for G2 to head down the corridor.
    await step('wait hidden', b.until(() => b.h().hidden()));
    await step('wait G2 south', b.until(gs => gs[1].y >= 7 && gs[1].leg === 1, 40));
    await step('cross north', b.walk(21, 2));
    await step('east bush', b.walk(24, 2));
    await step('wait hidden', b.until(() => b.h().hidden()));
    // East: G3 turning north up its west side.
    await step('wait G3 west', b.until(gs => gs[2].x === 22 && gs[2].y >= 11 && gs[2].leg === 0, 40));
    await step('cache', b.walk(28, 9));
    await step('bush run', b.walk(28, 15));
    await step('south east bush', b.walk(23, 18));
    await step('wait hidden', b.until(() => b.h().hidden()));
    // South strip: G4 at its west end, then into the bush; let it pass; then west to the gate.
    await step('wait G4 west', b.until(gs => gs[3].x <= 10, 40));
    await step('south bush', b.walk(17, 18));
    await step('wait hidden', b.until(() => b.h().hidden()));
    await step('wait G4 east', b.until(gs => gs[3].x >= 19, 40));
    await step('gate', b.walk(6, 17));
    await step('wait G1 north', b.until(gs => gs[0].y <= 8, 40));
    await step('home', b.walk(2, 17));
    await b.sleep(0.3);
  } catch (e) { steps.push('FAIL ' + e.message); }
  const h = b.h();
  return { steps, phase: h.phase, time: h.clock.toFixed(1), spotted: h.spotted, banner: document.querySelector('.mg-banner')?.innerText, overlaps: b.overlaps, peeks: [...b.peeks].join(' ') || 'none' };
});

// 4. The reported bug: moving about inside a bush while a guard watches it. G1 stands at (4,9), beside the bush at
// (1-2, 9-10); Tavi steps into its far column and walks round it, onto the column facing G1. A guard never sees into a
// bush from outside it, so nothing should notice her.
await run('bush', async () => {
  const b = window.bot;
  b.level(0);
  await b.sleep(0.3);
  b.place(1, 9);
  b.freeze(0, 4, 9);
  await b.sleep(0.3);
  b.peeks.clear();
  let meter = 0;
  const track = () => { meter = Math.max(meter, b.h().guards()[0].meter); };
  const walks = [];
  for (const [x, y] of [[2, 9], [2, 10], [1, 10], [1, 9], [2, 9], [2, 10]]) { walks.push(await b.walk(x, y)); track(); await b.sleep(0.15); track(); }
  await b.sleep(1); track();
  const h = b.h();
  return { walks: walks.join(' '), phase: h.phase, spotted: h.spotted, g1: h.guards()[0].state, meter: +meter.toFixed(2), hidden: h.hidden(), peeks: [...b.peeks].join(' ') || 'none' };
});

// 5. Seen stepping into a bush: the chaser searches where it last saw Tavi, then steps into that bush, where it sees
// the whole bush, and catches her.
await run('probe', async () => {
  const b = window.bot;
  b.level(0);
  await b.sleep(0.3);
  b.place(15, 17);
  b.freeze(3, 11, 17);
  const r = await b.until(gs => gs[3].state === 'chase', 5);
  const w1 = await b.walk(16, 18), w2 = await b.walk(17, 18);
  const states = new Set();
  const r2 = await b.until(gs => { states.add(gs[3].state); return false; }, 8);
  return { chased: r, walks: `${w1} ${w2}`, end: r2, states: [...states].join(' '), phase: b.h().phase };
});

// 6. A guard that hasn't noticed Tavi catches her all the same when she stands next to it in its sight.
await run('adjacent', async () => {
  const b = window.bot;
  b.level(0);
  await b.sleep(0.3);
  b.freeze(3, 11, 17);
  await b.sleep(0.2);
  const before = b.h().guards()[3].state;
  b.place(12, 16);
  const t0 = performance.now();
  const r = await b.until(() => false, 1);
  return { before, end: r, after: ((performance.now() - t0) / 1000).toFixed(2) + ' s', phase: b.h().phase, spotted: b.h().spotted };
});

// 7. Level 2: a ward on a bush sees that bush, and its guard comes for Tavi from across the garden.
await run('ward', async () => {
  const b = window.bot;
  b.level(1);
  await b.sleep(0.3);
  const lv = b.h().level, far = b.h().guards()[1];
  b.place(3, 8);
  const r = await b.until(gs => gs[1].state === 'chase', 5);
  const q = b.h().guards()[1];
  const seer = q.seer;
  const end = await b.until(() => false, 8);
  return { level: lv, guardWas: `${far.x},${far.y}`, chased: r, seer, spotted: b.h().spotted, end };
});

// 8. Level 2's whole run: west under the south ward's bar behind its guard, up the lane behind the west hedge, along
// the north band bush to bush behind its guard, the cache, then down the east column and out through the gate.
await run('full2', async () => {
  const b = window.bot;
  b.level(1);
  await b.sleep(0.5);
  b.overlaps = 0; b.peeks.clear();
  const steps = [];
  const step = async (label, p) => { const r = await p; steps.push(`${label}:${r}`); if (r !== 'ok') throw new Error(`${label}:${r}`); };
  let wardMoved = false;
  try {
    // South band: G1 (index 0) walking west past the bar; follow it under the bar, then up the gap at x 9 as it turns.
    await step('wait G1 east', b.until(gs => gs[0].leg === 2, 40));
    await step('wait G1 west', b.until(gs => gs[0].leg === 0 && gs[0].x <= 14, 40));
    await step('east of the ward', b.walk(20, 17));
    // Trailing it six tiles back, out of its square.
    const trail = async () => {
      while (b.g.tile.x > 10) {
        const r = await b.until(gs => b.g.tile.x - gs[0].x > 6, 10);
        if (r !== 'ok') return r;
        const w = await b.walk(b.g.tile.x - 1, 17);
        if (w !== 'ok') return w;
      }
      return 'ok';
    };
    await step('under the bar', trail());
    await step('turn bush', b.walk(9, 14));
    await step('wait G1 back east', b.until(gs => gs[0].leg === 1 && gs[0].x >= 9, 40));
    await step('up by the ward', b.walk(9, 12));
    await step('the lane', b.walk(1, 11));
    await step('lane top', b.walk(1, 3));
    // North band: G2 (index 1) heading east; bush to bush behind it.
    await step('wait G2 east', b.until(gs => gs[1].leg === 1 && gs[1].x >= 15, 40));
    await step('first bush', b.walk(9, 2));
    await step('wait G2 far', b.until(gs => gs[1].x >= 21, 40));
    await step('second bush', b.walk(17, 1));
    await step('wait G2 back west', b.until(gs => gs[1].leg === 0 && gs[1].x <= 12, 40));
    await step('cache', b.walk(27, 2));
    // Out: down the east column into its bush before the ward lands, then through the gate with G1 away west.
    await step('east bush', b.walk(27, 8));
    await step('wait ward', b.until(gs => (wardMoved = gs[1].ward.x === 25 && gs[1].ward.y === 4), 30));
    await step('wait G1 west', b.until(gs => gs[0].leg === 0 && gs[0].x <= 14, 40));
    await step('home', b.walk(27, 17));
    await b.sleep(0.3);
  } catch (e) { steps.push('FAIL ' + e.message); }
  const h = b.h();
  return { steps, phase: h.phase, time: h.clock.toFixed(1), spotted: h.spotted, wardMoved, overlaps: b.overlaps, peeks: [...b.peeks].join(' ') || 'none' };
});

// The levels' runs share a body: each step a walk or a wait, failing on anything but 'ok'.
const play = async (name, level, plan) => run(name, async ({ level, plan }) => {
  const b = window.bot;
  b.level(level);
  await b.sleep(0.5);
  b.overlaps = 0; b.peeks.clear();
  const steps = [];
  try {
    for (const [label, op, ...args] of plan) {
      const r = op === 'walk' ? await b.walk(...args) : await b.until(new Function('gs', 'h', 'g', `return ${args[0]}`), args[1] ?? 40);
      steps.push(`${label}:${r}`);
      if (r !== 'ok') throw new Error(`${label}:${r}`);
    }
    await b.sleep(0.3);
  } catch (e) { steps.push('FAIL ' + e.message); }
  const h = b.h();
  return { steps, phase: h.phase, time: h.clock.toFixed(1), spotted: h.spotted, overlaps: b.overlaps, peeks: [...b.peeks].join(' ') || 'none' };
}, { level, plan });

// 9. Level 3, the ring: up to the north alcove before the yellow guard comes along the north corridor, east behind it,
// the gems, then into a south alcove while it comes back along the south corridor, and west behind it to the pad.
await play('full3', 2, [
  ['north alcove', 'walk', 8, 3],
  ['wait yellow west', 'until', 'gs[0].eye.x <= 3'],
  ['cache', 'walk', 22, 9],
  ['south alcove', 'walk', 20, 16],
  ['wait yellow east', 'until', 'gs[0].eye.x >= 25'],
  ['home', 'walk', 4, 10],
]);

// 10. Level 4, the hedge walk: behind the gardener into the north notch, out once it has gone back to the west end, to
// the bush at the hedge's corner, the gems while the sentry is south, then behind the gardener into the south notch,
// and out once it is at the east end.
await play('full4', 3, [
  ['wait gardener east', 'until', 'gs[0].leg === 1 && gs[0].x >= 17'],
  ['north notch', 'walk', 13, 7],
  ['wait gardener west end', 'until', 'gs[0].eye.x <= 7'],
  ['hedge end', 'walk', 22, 9],
  ['corner bush', 'walk', 23, 8],
  ['wait sentry south', 'until', 'gs[1].leg === 1 && gs[1].eye.y >= 13'],
  ['cache', 'walk', 27, 3],
  ['corner bush again', 'walk', 23, 7],
  ['wait gardener west', 'until', 'gs[0].leg === 0 && gs[0].x <= 10'],
  ['into the hedge', 'walk', 22, 9],
  ['south notch', 'walk', 16, 12],
  ['wait gardener east end', 'until', 'gs[0].eye.x >= 21'],
  ['home', 'walk', 2, 10],
]);

// 11. Level 5, the vault: round the vault's north side while the warden walks its south side, into the vault as it
// goes up the west side, the gems, out through the east gate while it goes west to ward the way in, down the east
// corridor, into a south alcove while the yellow guard passes, and west round the ring to the pad.
await play('full5', 4, [
  ['wait warden east', 'until', 'gs[0].leg === 2'],
  ['north west', 'walk', 8, 6],
  ['north side', 'walk', 12, 5],
  ['wait warden south', 'until', 'gs[0].leg === 3 && gs[0].eye.x <= 15'],
  ['north east', 'walk', 17, 7],
  ['cache', 'walk', 14, 9],
  ['gate', 'walk', 26, 10],
  ['east corridor', 'walk', 27, 16],
  ['wait yellow south', 'until', 'gs[1].leg === 3 && gs[1].x >= 6'],
  ['south alcove', 'walk', 20, 16],
  ['wait yellow east', 'until', 'gs[1].eye.x >= 25'],
  ['home', 'walk', 4, 10],
]);

// 12. Levels 3 to 5 played naively, straight to the gems and back: each should be spotted.
await run('naive', async () => {
  const b = window.bot, out = {};
  for (const [level, cache, home] of [[2, [22, 9], [4, 10]], [3, [27, 3], [2, 10]], [4, [14, 9], [4, 10]]]) {
    b.level(level);
    await b.sleep(0.5);
    let r = await b.walk(...cache);
    if (r === 'ok') r = await b.walk(...home);
    out[level + 1] = { walk: r, spotted: b.h().spotted, phase: b.h().phase, time: b.h().clock.toFixed(1) };
  }
  return out;
});

await page.screenshot({ path: '.shots/hedge-check-end.png' });
await browser.close();
