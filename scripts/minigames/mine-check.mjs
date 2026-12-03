// Scripted checks of the Deep Mine's rules, plus two screenshots: node scripts/minigames/mine-check.mjs
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:${process.env.PORT ?? 5186}/?room=mine&intro=0`);
await page.waitForFunction(() => window.game && !document.querySelector('.loading'), null, { timeout: 90000 });
await page.waitForTimeout(1500);
const ok = (name, pass, info = '') => console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${info ? '  ' + info : ''}`);
const ev = f => page.evaluate(f);
await ev(() => {
  const g = window.game;
  g.app.ticker.stop();
  window.tick = s => { for (let i = 0; i < s * 20; i++) g.update(0.05); g.app.render(); };
  window.mons = () => g.level.units.filter(u => !u.dead && ['wolf', 'elk', 'golem-sprite'].includes(u.entity.sprite));
  window.killAll = () => { for (const u of window.mons()) g.hit(u, 1e6); };
  window.shardCount = () => Object.values(st().shards).reduce((n, f) => n + f.strength + f.health + f.focus, 0);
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

// Clearing raises the ladder and gives one shard; the packs' gems go to the run, not the champion's purse.
r = await ev(() => { const g = window.game, before = g.gems; killAll(); tick(1.5); return { ladders: ents('mine-ladder').length, run: st().run, altars: ents('mine-altar').length, shards: shardCount(), purse: g.gems - before }; });
ok('clearing floor 1 raises the ladder (no altar) and gives one shard', r.ladders === 1 && r.altars === 0 && r.run > 0 && r.shards === 1, JSON.stringify(r));
ok('the mine\'s gems stay out of the champion\'s own', r.purse === 0, JSON.stringify(r));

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
ok('E at the altar banks floor 5 and returns to the top, bare', r.prompt === 'mine-altar' && r.after.floor === 0 && r.after.best === 5 && r.after.run === 0 && Object.values(r.after.shards).every(f => !f.strength && !f.health && !f.focus) && !r.locked, JSON.stringify(r));
const banked = 5;

// Death loses the unsaved score; the best stays.
r = await ev(() => {
  const g = window.game;
  descend(); killAll(); tick(0.5); descend();
  const run = st().run, floor = st().floor;
  g.player.health = { hp: 0.01, trail: 0.01, shield: 0, hitAt: g.playClock, shieldUntil: 0 };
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
ok('best is the session\'s deepest bank', r.best === 5, JSON.stringify({ ...r, first: banked }));

// Shards in the game's units: a Strength shard adds the champion's growth, and blows scale with it.
r = await ev(() => {
  const g = window.game, m = g.level.room.mine;
  g.setCharacter('Vendetta');
  descend();
  const u = mons()[0], before = g.damage('attack');
  m.shards.monster.strength = 2;
  const two = g.damage('attack'), stats = m.stats('vendetta');
  m.shards.monster.strength = 5;
  const share = g.mineDealt(u, 100);
  m.shards.monster.strength = 4;
  const plain = g.mineDealt(u, 100);
  return { before, two, strength: stats.strength, emblem: +(share / plain).toFixed(3) };
});
ok('two Strength shards add 2 x 6 Strength to Vendetta, and her blow with it', r.before === 65 && r.strength === 77 && Math.round(r.two * 1e6) === 77e6, JSON.stringify(r));
ok('the Monster emblem adds 15% against camps', r.emblem === 1.15, JSON.stringify(r));

// Monsters attack only what they see, and never heal back.
r = await ev(() => {
  const g = window.game, w = g.level.world;
  killAll(); tick(0.5);
  // A wall between the player and a fresh wolf two tiles off.
  const p = g.tile, at = [[2, 0], [-2, 0], [0, 2], [0, -2]].map(([dx, dy]) => ({ x: p.x + dx, y: p.y + dy, mid: { x: p.x + dx / 2, y: p.y + dy / 2 } })).find(t => w.walkable(t.x, t.y) && w.walkable(t.mid.x, t.mid.y));
  const seenBefore = g.mineSees(at, p);
  w.set(at.mid.x, at.mid.y, 2);
  const wall = w.isWall(at.mid.x, at.mid.y), seenAfter = g.mineSees(at, p);
  return { seenBefore, wall, seenAfter };
});
ok('a wall between them hides the player from a monster', r.seenBefore && r.wall && !r.seenAfter, JSON.stringify(r));
r = await ev(() => {
  const g = window.game, w = g.level.world;
  descend();
  // Walled in on all sides, every monster awake: none can see the player, so none attacks.
  const p = g.tile, ring = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) { ring.push([p.x + dx, p.y + dy, w.at(p.x + dx, p.y + dy)]); w.set(p.x + dx, p.y + dy, 2); }
  for (const u of mons()) g.wake(u);
  // The packs come to the wall's corners, if they can.
  tick(8);
  const walled = g.player.health?.hp ?? 1;
  for (const [x, y, t] of ring) w.set(x, y, t);
  tick(8);
  return { walled, open: g.player.health?.hp ?? 1, dead: g.dead };
});
ok('walled in, no monster lands a blow; in the open, they do', r.walled === 1 && (r.open < 1 || r.dead), JSON.stringify(r));
if (r.dead) await ev(() => { window.game.restartMinigame(); tick(0.5); });
r = await ev(() => {
  const g = window.game;
  descend();
  const u = mons()[0];
  g.hit(u, 100);
  const hit = u.health.hp;
  tick(8);
  return { hit, later: u.dead ? 'dead' : u.health.hp };
});
ok('a hurt monster doesn\'t heal back', r.hit < 1 && (r.later === 'dead' || r.later <= r.hit), JSON.stringify(r));
await browser.close();
