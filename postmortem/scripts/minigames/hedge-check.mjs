// Scripted checks of the Hedge Garden: node scripts/minigames/hedge-check.mjs [scenario...] (PORT=5183)
import { chromium } from 'playwright-core';

const only = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:${process.env.PORT ?? 5183}/?room=hedge`);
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
  };
});

const run = async (name, body) => {
  if (only.length && !only.includes(name)) return;
  console.log(`\n=== ${name}`);
  const result = await page.evaluate(body);
  const log = await page.evaluate(() => window.bot.log.splice(0));
  for (const l of log) console.log('  ', l);
  console.log('RESULT', name, JSON.stringify(result));
};

// 1. Spotted with the grace, chased and caught, then everything reset with the cache back.
await run('catch', async () => {
  const b = window.bot;
  b.restart();
  await b.sleep(0.5);
  b.place(28, 8);
  await b.walk(28, 9);
  const taken = b.h().taken, gateOpen = b.g.level.world.at(7, 16) !== 2;
  let graceSeen = false;
  const r = await b.until(gs => { if (gs[2].meter > 0 && gs[2].meter < 1) graceSeen = true; return false; }, 25);
  await b.sleep(0.3);
  const during = b.h().phase;
  await b.sleep(1.6);
  const overlay = document.querySelector('.mg-overlay')?.innerText;
  b.restart();
  await b.sleep(0.2);
  const h = b.h(), gs = h.guards();
  return { overlay, taken, gateOpen, graceSeen, end: r, during, after: h.phase, takenAfter: h.taken, gateShut: b.g.level.world.at(7, 16) === 2, player: b.g.tile, guardsHome: gs.map(q => `${q.x},${q.y}`).join(' '), attempts: h.attempts };
});

// 2. Spotted by the cache, escaping down the bush run.
await run('escape', async () => {
  const b = window.bot;
  b.restart();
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
  b.restart();
  await b.sleep(0.5);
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
  return { steps, phase: h.phase, time: h.clock.toFixed(1), spotted: h.spotted, banner: document.querySelector('.mg-banner')?.innerText };
});

await page.screenshot({ path: '.shots/hedge-check-end.png' });
await browser.close();
