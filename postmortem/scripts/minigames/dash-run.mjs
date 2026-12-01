// Drives the Dash Gauntlet through window.game: checks the rules, then runs the solver's route (route.json) with
// machine-fast inputs and reports the clock. node scripts/minigames/dash-run.mjs (PORT 5181).
import { readFileSync } from 'fs';
import { chromium } from 'playwright-core';

const OFF = 6; // design.mjs's rows above the room's
const route = JSON.parse(readFileSync('.tmp/route.json', 'utf8'));
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
page.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text()); });
await page.goto(`http://localhost:${process.env.PORT ?? 5181}/?room=dash`);
await page.waitForFunction(() => window.game && !document.querySelector('.loading') && window.game.level?.name === 'dash', null, { timeout: 90000 });
await page.waitForTimeout(1500);

const out = await page.evaluate(async ({ route, OFF, DELAY }) => { const log = []; try {
  const g = window.game, { abilitiesFor } = await import('/src/game/abilities.ts');
  const kit = abilitiesFor('vendetta'), attack = kit.find(a => a.id === 'attack'), dash = kit.find(a => a.id === 'dash');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const idle = async () => { while (g.move || g.travel) await wait(4); };
  const status = () => ({ ...g.level.room.gauntlet.status });
  const cluster = (x, y) => g.level.units.find(u => u.entity?.x === x && u.entity?.y === y);
  const check = (name, ok, extra = '') => log.push(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`);
  const step = async (x, y) => {
    await idle();
    const t = g.tile, keys = [];
    if (x > t.x) keys.push('d'); if (x < t.x) keys.push('a'); if (y > t.y) keys.push('s'); if (y < t.y) keys.push('w');
    for (const k of keys) g.keys.add(k);
    while (g.tile.x === t.x && g.tile.y === t.y) await wait(2);
    g.keys.clear();
    if (g.tile.x !== x || g.tile.y !== y) throw new Error(`walked to ${g.tile.x},${g.tile.y}, not ${x},${y}`);
  };

  // --- Rules
  check('champion forced', g.character === 'Vendetta', g.character);
  check('dash spent on entry', g.readyAt.get('dash') === Infinity);
  check('dash fails while spent', !g.cast(dash, { x: g.tile.x + 2, y: g.tile.y }));
  check('timer waits on the pad', status().state === 'ready');
  await step(3, 4); await idle(); await wait(30);
  check('timer starts off the pad', status().state === 'running');
  await step(4, 3); await step(5, 2); await idle();
  const c0 = cluster(5, 1);
  check('attack a cluster', g.cast(attack, { x: 5, y: 1 }));
  await wait(250);
  check('one hit breaks it', !!c0.dead);
  check('break readies the dash', !g.readyAt.has('dash'));
  check('no gems paid', g.gems === 0, `gems=${g.gems}`);
  await step(6, 2); await step(7, 2); await step(8, 2);
  await idle();
  check('dash crosses the hole', g.cast(dash, { x: 10, y: 3 }) && g.tile.x === 10 && g.tile.y === 3, `${g.tile.x},${g.tile.y}`);
  check('dash spent again, no cooldown', g.readyAt.get('dash') === Infinity);
  await idle();
  // The wall: straight east from the middle of I1 fails, the corner gets round it.
  await step(11, 3); await step(12, 3); await idle();
  const c1 = cluster(11, 4);
  g.cast(attack, { x: 11, y: 4 }); await wait(250);
  check('second break', !!c1.dead && !g.readyAt.has('dash'));
  check('wall blocks the straight dash', !g.cast(dash, { x: 14, y: 3 }) || g.tile.x < 13, `${g.tile.x},${g.tile.y}`);
  await idle();
  await step(12, 4); await idle();
  check('dash round the wall', g.cast(dash, { x: 14, y: 4 }) && g.tile.x === 14, `${g.tile.x},${g.tile.y}`);
  const broke = c0.dead.at;
  while (c0.dead) await wait(20);
  check('cluster regrows', true, `after ${(g.time - broke).toFixed(2)} s`);
  // Restart
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }));
  window.dispatchEvent(new KeyboardEvent('keyup', { key: 'r' }));
  await wait(50);
  check('restart: back on the pad', g.tile.x === 2 && g.tile.y === 4 && status().state === 'ready' && status().time === 0);
  check('restart: clusters whole, dash spent', g.level.units.every(u => !u.dead) && g.readyAt.get('dash') === Infinity);

  // --- The solver's route, machine-fast
  let resets = 0;
  for (const a of route) {
    const [kind, rest] = a.split(' ');
    if (kind === 'walk') { const [x, y] = rest.split(',').map(Number); await step(x, y - OFF); }
    else if (kind === 'hit') {
      const [x, y] = rest.split(',').map(Number);
      await idle(); await wait(DELAY);
      if (g.time < (g.readyAt.get('attack') ?? 0)) { resets++; if (!g.cast(kit.find(k => k.id === 'vendetta-0'), g.tile)) while (g.time < g.readyAt.get('attack')) await wait(2); }
      if (!g.cast(attack, { x, y: y - OFF })) throw new Error('hit failed ' + a);
      while (!cluster(x, y - OFF).dead) await wait(2);
    } else {
      const [, to] = rest.split('->'), [x, y] = to.split(',').map(Number);
      await idle(); await wait(DELAY);
      if (!g.cast(dash, { x, y: y - OFF }) || g.tile.x !== x || g.tile.y !== y - OFF) throw new Error(`dash ${a} landed ${g.tile.x},${g.tile.y}`);
    }
  }
  await idle(); await wait(50);
  const s = status();
  check('finish stops the clock', s.state === 'done', `time ${s.time.toFixed(2)} best ${s.best.toFixed(2)} resets used ${resets}`);
  const hud = [...document.body.children].find(d => d.textContent?.includes('BEST'))?.innerText;
  return { log, hud }; } catch (e) { return { log: [...log, 'ERROR ' + e.message], hud: '' }; }
}, { route, OFF, DELAY: Number(process.env.DELAY ?? 0) });
console.log(out.log.join('\n'));
console.log(out.hud);
await page.screenshot({ path: '.shots/dash-finish.png' });
await browser.close();
