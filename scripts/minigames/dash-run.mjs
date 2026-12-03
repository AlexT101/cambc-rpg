// Drives the Dash Gauntlet through window.game: checks the rules, then plays the solver's keyed route for a level
// (dash-design.mjs writes .tmp/route-<level>.json) with machine-fast inputs and reports the clock and the win overlay.
// node scripts/minigames/dash-run.mjs [LEVEL] (1-based, default 1; PORT, default 5181; DELAY ms before each hit and
// dash, to play at a human pace). Level 1 also checks the rules: the forced champion, the spent dash, a break readying
// it, a wall blocking a dash, a cluster regrowing, R, a fall and the game-over overlay, and the exit tile.
import { readFileSync } from 'fs';
import { chromium } from 'playwright-core';

const LEVEL = Number(process.argv[2] ?? 1);
const route = JSON.parse(readFileSync(`.tmp/route-${LEVEL}.json`, 'utf8'));
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
page.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text()); });
await page.goto(`http://localhost:${process.env.PORT ?? 5181}/?room=dash&intro=0`);
await page.waitForFunction(() => window.game && !document.querySelector('.loading') && window.game.level?.name === 'dash', null, { timeout: 90000 });
await page.waitForTimeout(1500);

const out = await page.evaluate(async ({ route, LEVEL, DELAY }) => { const log = []; try {
  const g = window.game, { abilitiesFor } = await import('/src/game/abilities.ts');
  const kit = abilitiesFor('vendetta'), attack = kit.find(a => a.id === 'attack'), dash = kit.find(a => a.id === 'dash');
  const reset = kit.find(k => k.id === 'vendetta-0');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const idle = async () => { while (g.move || g.travel) await wait(4); };
  const room = () => g.level.room;
  const status = () => ({ ...room().gauntlet.status });
  const band = () => room().gauntlet.bands[status().level];
  // Level coordinates to the world's and back.
  const T = (x, y) => ({ x, y: y + band() });
  const here = () => ({ x: g.tile.x, y: g.tile.y - band() });
  const cluster = (x, y) => g.level.units.find(u => u.entity?.x === x && u.entity?.y === y + band());
  const check = (name, ok, extra = '') => log.push(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`);
  const overlay = () => document.querySelector('.mg-overlay')?.innerText.replace(/\s+/g, ' ').trim() ?? '';
  const press = async k => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k })); window.dispatchEvent(new KeyboardEvent('keyup', { key: k })); await wait(50); };
  const step = async (x, y) => {
    await idle();
    const t = here(), keys = [];
    if (x > t.x) keys.push('d'); if (x < t.x) keys.push('a'); if (y > t.y) keys.push('s'); if (y < t.y) keys.push('w');
    for (const k of keys) g.keys.add(k);
    while (g.tile.x === T(t.x, t.y).x && g.tile.y === T(t.x, t.y).y) await wait(2);
    g.keys.clear();
    const n = here();
    if (n.x !== x || n.y !== y) throw new Error(`walked to ${n.x},${n.y}, not ${x},${y}`);
  };
  const hit = async (x, y) => {
    await idle(); await wait(DELAY);
    const c = cluster(x, y);
    while (c.dead) await wait(10); // a cluster broken again waits out its regrowth
    if (g.playClock < (g.readyAt.get('attack') ?? 0) && !g.cast(reset, g.tile)) while (g.playClock < g.readyAt.get('attack')) await wait(2);
    if (!g.cast(attack, T(x, y))) throw new Error(`hit ${x},${y} failed`);
    while (!c.dead) await wait(2);
  };
  const level = async n => { g.arcade.level = n - 1; g.arcade.api.restart(); await wait(100); };

  if (LEVEL === 1) {
    await level(1);
    check('champion forced', g.character === 'Vendetta', g.character);
    check('dash spent on entry', g.readyAt.get('dash') === Infinity);
    check('dash fails while spent', !g.cast(dash, T(here().x + 2, here().y)));
    check('timer waits on the pad', status().state === 'ready');
    check('nothing at stake on the pad', !room().minigame.atStake());
    await step(3, 4); await idle(); await wait(30);
    check('timer starts off the pad', status().state === 'running' && room().minigame.atStake());
    await step(4, 3); await step(5, 2);
    const c0 = cluster(5, 1);
    await hit(5, 1);
    check('one hit breaks it, readying the dash', !!c0.dead && !g.readyAt.has('dash'));
    check('no gems paid', g.gems === 0, `gems=${g.gems}`);
    await step(6, 2); await step(7, 2); await step(8, 2); await idle();
    check('dash lands where aimed, over the hole', g.cast(dash, T(10, 3)) && here().x === 10 && here().y === 3, JSON.stringify(here()));
    check('dash spent again, no cooldown', g.readyAt.get('dash') === Infinity);
    await idle();
    await step(11, 3); await step(12, 3);
    const c1 = cluster(11, 4);
    await hit(11, 4);
    check('wall blocks the straight dash', !g.cast(dash, T(14, 3)) && here().x === 12, JSON.stringify(here()));
    await idle(); await step(12, 4); await idle();
    check('keyed dash round the wall', g.cast(dash, T(14, 4)) && here().x === 14, JSON.stringify(here()));
    const broke = g.playClock;
    while (c0.dead) await wait(20);
    check('cluster regrows', !!c1, `after about ${(g.playClock - broke).toFixed(2)} s more`);
    await press('r');
    check('R: back on the pad, clock reset', here().x === 2 && here().y === 4 && status().state === 'ready' && status().time === 0);
    check('R: clusters whole, dash spent', g.level.units.every(u => !u.dead) && g.readyAt.get('dash') === Infinity);
    // A fall: off the pad, break the start island's cluster, dash into the hole east of it.
    await step(3, 3); await step(4, 2); await hit(5, 1); await step(5, 2); await step(6, 2); await step(7, 2); await step(8, 2); await idle();
    check('dash aimed at a hole is taken', g.cast(dash, T(10, 1)) && here().x === 10 && here().y === 1 && g.sinking !== null);
    await idle(); await wait(200);
    check('a fallen player is held', room().minigame.held() === true && status().state === 'fell');
    await wait(1300);
    check('game-over overlay', /Fell!/i.test(overlay()) && /Restart/i.test(overlay()), overlay());
    document.querySelector('.mg-overlay .mg-btn')?.click(); await wait(100);
    check('Restart: on the pad, standing', here().x === 2 && here().y === 4 && g.sinking === null && g.player.sprite.alpha === 1 && !overlay());
  } else await level(LEVEL);

  // --- The solver's route, machine-fast
  check(`level ${LEVEL} laid out`, status().level === LEVEL - 1 && status().state === 'ready', JSON.stringify(here()));
  for (const a of route) {
    const [kind, rest] = a.split(' ');
    if (kind === 'walk') { const [x, y] = rest.split(',').map(Number); await step(x, y); }
    else if (kind === 'hit') { const [x, y] = rest.split(',').map(Number); await hit(x, y); }
    else {
      const [, to] = rest.split('->'), [x, y] = to.split(',').map(Number);
      await idle(); await wait(DELAY);
      if (!g.cast(dash, T(x, y)) || here().x !== x || here().y !== y) throw new Error(`dash ${a} landed ${JSON.stringify(here())}`);
    }
  }
  await idle(); await wait(50);
  const s = status();
  check('finish stops the clock', s.state === 'done', `time ${s.time.toFixed(2)} best ${s.best.toFixed(2)}`);
  await wait(1400);
  const won = overlay();
  check('win overlay', new RegExp(`Level ${LEVEL} Complete`, 'i').test(won) && /Time/i.test(won), won);
  return { log }; } catch (e) { return { log: [...log, 'ERROR ' + e.message] }; }
}, { route, LEVEL, DELAY: Number(process.env.DELAY ?? 0) });
console.log(out.log.join('\n'));
const failed = out.log.some(l => !l.startsWith('PASS'));
await page.screenshot({ path: `.shots/dash-finish-${LEVEL}.png` });

// The exit tile: on the pad nothing is at stake, so stepping on it leaves for the arcade at once.
if (LEVEL === 1 && !failed) {
  const exit = await page.evaluate(async () => {
    const g = window.game, wait = ms => new Promise(r => setTimeout(r, ms));
    document.querySelector('.mg-overlay .mg-btn:nth-child(2)')?.click(); // Replay
    await wait(200);
    while (g.move) await wait(4);
    g.keys.add('w'); for (let i = 0; i < 500 && g.tile.y !== 3 + g.level.room.gauntlet.bands[0]; i++) await wait(2); g.keys.clear();
    while (g.move) await wait(4);
    g.keys.add('a'); await wait(600); g.keys.clear();
    for (let i = 0; i < 100 && g.level.name !== 'arcade'; i++) await wait(50);
    return { level: g.level.name, tile: g.tile, overlay: document.querySelector('.mg-overlay')?.innerText ?? '' };
  });
  console.log(`${exit.level === 'arcade' ? 'PASS' : 'FAIL'} exit tile leaves for the arcade ${JSON.stringify(exit)}`);
}
await browser.close();
