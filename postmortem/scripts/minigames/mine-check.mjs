// Scripted checks of the Deep Mine's rules, plus two screenshots: node scripts/minigames/mine-check.mjs
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:${process.env.PORT ?? 5186}/?room=mine`);
await page.waitForFunction(() => window.game && !document.querySelector('.loading'), null, { timeout: 90000 });
await page.waitForTimeout(1500);
const ok = (name, pass, info = '') => console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${info ? '  ' + info : ''}`);
const ev = f => page.evaluate(f);
await ev(() => {
  const g = window.game;
  g.app.ticker.stop();
  window.tick = s => { for (let i = 0; i < s * 20; i++) g.update(0.05); g.app.render(); };
  window.mons = () => g.level.units.filter(u => !u.dead && ['wolf', 'elk', 'golem-sprite'].includes(u.entity.sprite));
  window.killAll = () => { for (const u of window.mons()) g.hit(u, 0, 100); };
  window.ents = s => g.level.world.entities.filter(e => e.sprite === s);
  window.st = () => g.level.room.mine.status;
  window.descend = () => { g.mineDescend(); window.tick(1.6); };
});

// The top has a ladder; taking it lays floor 1.
let r = await ev(() => ({ floor: st().floor, ladders: ents('mine-ladder').length, mons: mons().length }));
ok('top: floor 0 with a ladder and no monsters', r.floor === 0 && r.ladders === 1 && r.mons === 0, JSON.stringify(r));
r = await ev(() => { descend(); return { floor: st().floor, ladders: ents('mine-ladder').length, mons: mons().length, locked: !window.game.canChooseChampion }; });
ok('ladder: floor 1 laid, monsters in, no ladder yet, champion locked', r.floor === 1 && r.ladders === 0 && r.mons > 0 && r.locked, JSON.stringify(r));

// Monsters wake near and walk toward the player.
r = await ev(() => {
  const g = window.game, m = mons()[0], e = m.entity, d0 = Math.max(Math.abs(e.x - g.tile.x), Math.abs(e.y - g.tile.y));
  g.wake(m); tick(3);
  const d1 = Math.max(Math.abs(e.x - g.tile.x), Math.abs(e.y - g.tile.y));
  return { d0, d1, awake: !!m.awake };
});
ok('a woken monster walks toward the player', r.d1 < r.d0, JSON.stringify(r));
await ev(() => tick(1.5));
await page.screenshot({ path: '.shots/mine-combat.png' });

// Clearing raises the ladder; the run's score is the gems the packs paid.
r = await ev(() => { killAll(); tick(0.5); return { ladders: ents('mine-ladder').length, run: st().run, altars: ents('mine-altar').length }; });
ok('clearing floor 1 raises the ladder (no altar)', r.ladders === 1 && r.altars === 0 && r.run > 0, JSON.stringify(r));

// Deeper floors are harder.
const depth = await ev(() => {
  const g = window.game, out = [];
  for (let n = 2; n <= 15; n++) {
    descend();
    const ms = mons();
    out.push({ n: st().floor, count: ms.length, hp: +ms[0].tough.hp.toFixed(2), dmg: +ms[0].tough.dmg.toFixed(2), kinds: [...new Set(ms.map(u => u.entity.sprite))].join('/') });
    if (n === 5) { killAll(); tick(0.5); window.at5 = { ladders: ents('mine-ladder').length, altars: ents('mine-altar').length, run: st().run }; return out; }
    killAll(); tick(0.5);
  }
  return out;
});
for (const d of depth) console.log('  floor', JSON.stringify(d));
ok('descending makes floors harder', depth.every((d, i) => i === 0 || (d.hp > depth[i - 1].hp && d.dmg > depth[i - 1].dmg)) && depth.at(-1).count >= depth[0].count);
r = await ev(() => window.at5);
ok('clearing floor 5 raises both the ladder and the altar', r.ladders === 1 && r.altars === 1, JSON.stringify(r));
// Walk up to the altar for the shot.
await ev(() => {
  const g = window.game, a = ents('mine-altar')[0];
  const spot = [[-1, 0], [1, 0], [0, 1], [0, -1], [-1, 1], [1, 1]].map(([dx, dy]) => ({ x: a.x + dx, y: a.y + dy })).find(p => g.level.world.walkable(p.x, p.y));
  g.carry(g.player, spot); g.tile = spot; g.updatePrompt(); tick(0.6);
});
await page.waitForTimeout(300);
await page.screenshot({ path: '.shots/mine-floor5-cleared.png' });

// The altar banks the run and goes back to the top.
r = await ev(() => {
  const g = window.game, before = st().run, prompt = g.prompt?.sprite;
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' })); tick(1.6);
  return { prompt, before, after: st(), locked: !g.canChooseChampion, hp: g.player.health?.hp ?? 1 };
});
ok('E at the altar banks the score into best and returns to the top', r.prompt === 'mine-altar' && r.after.floor === 0 && r.after.best === r.before && r.after.run === 0 && !r.locked, JSON.stringify(r));
const banked = r.before;

// Death loses the unsaved score; the best stays.
r = await ev(() => {
  const g = window.game;
  descend(); killAll(); tick(0.5); descend();
  const run = st().run, floor = st().floor;
  g.player.health = { hp: 0.01, trail: 0.01, shield: 0, hitAt: g.time, shieldUntil: 0 };
  g.die('wolf', 'wolf');
  const died = g.dead, overlay = document.querySelector('.mg-overlay')?.innerText ?? '';
  g.restartMinigame(); tick(0.5);
  return { run, floor, died, overlay, after: st(), hp: g.player.health?.hp ?? 1 };
});
ok('death loses the run and goes back to the top; best kept', r.died && r.run > 0 && r.after.floor === 0 && r.after.run === 0 && r.after.best === banked && /Died on Floor 2/i.test(r.overlay), JSON.stringify(r));

// A smaller banked run doesn't lower the best; a larger one raises it.
r = await ev(() => {
  const g = window.game;
  for (let n = 1; n <= 5; n++) { descend(); killAll(); tick(0.5); }
  const run = st().run; g.mineBank(); tick(1.6);
  return { run, best: st().best };
});
ok('best is the session\'s highest bank', r.best === Math.max(banked, r.run), JSON.stringify({ ...r, first: banked }));
await browser.close();
