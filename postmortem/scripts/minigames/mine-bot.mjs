// Scripted Deep Mine runs: node scripts/minigames/mine-bot.mjs [runs] [champion] [bankAt]. Predates the arcade scaffold: it calls g.respawn(), which is gone, so adapt it before use.
// Runs the game's update by hand at 20 steps a game second, with a bot that walks to the nearest monster, attacks
// with everything ready, steps off warned tiles, and takes the ladder (or banks at the altar on floor bankAt).
import { chromium } from 'playwright-core';

const [runs = '10', champ = 'Prism', bankAt = '0'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
page.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text()); });
await page.goto(`http://localhost:5186/?room=mine`);
await page.waitForFunction(() => window.game && !document.querySelector('.loading'), null, { timeout: 90000 });
await page.waitForTimeout(1500);
const out = await page.evaluate(async ({ runs, champ, bankAt }) => {
  const { abilitiesFor } = await import('/src/game/abilities.ts');
  const g = window.game;
  g.app.ticker.stop();
  g.setCharacter(champ);
  const MON = new Set(['wolf', 'elk', 'golem-sprite']);
  const log = [];
  let run = { deepest: 0, floors: [] }, t0 = g.time, stall = 0;
  const bfsStep = (from, goalOk) => {
    const w = g.level.world, W = w.width, prev = new Map(), q = [from], key = p => p.y * W + p.x;
    prev.set(key(from), null);
    for (let i = 0; i < q.length; i++) {
      const p = q[i];
      if (i > 0 && goalOk(p)) { let c = p; while (prev.get(key(c)) && key(prev.get(key(c))) !== key(from)) c = prev.get(key(c)); return c; }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const n = { x: p.x + dx, y: p.y + dy };
        if (prev.has(key(n))) continue;
        if (!w.walkable(n.x, n.y)) continue;
        prev.set(key(n), p);
        q.push(n);
      }
    }
    return null;
  };
  const press = (dx, dy) => {
    g.keys.clear();
    if (dx > 0) g.keys.add('d'); if (dx < 0) g.keys.add('a'); if (dy > 0) g.keys.add('s'); if (dy < 0) g.keys.add('w');
  };
  const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  const goNear = (target, within) => {
    const s = bfsStep(g.tile, p => cheb(p, target) <= within);
    if (s) press(s.x - g.tile.x, s.y - g.tile.y); else g.keys.clear();
  };
  for (let step = 0; log.length < runs && step < 20 * 60 * 60 * 2; step++) {
    g.update(0.05);
    const mine = g.level.room?.mine;
    if (g.dead) {
      run.died = mine.floor; run.time = Math.round(g.time - t0); log.push(run);
      g.respawn(); run = { deepest: 0, floors: [] }; t0 = g.time; continue;
    }
    if (g.travel || g.beaming) { g.keys.clear(); continue; }
    if (mine.floor > run.deepest) { run.deepest = mine.floor; run.floors.push({ floor: mine.floor, hp: +(g.player.health?.hp ?? 1).toFixed(2) }); }
    const hp = g.player.health?.hp ?? 1;
    // Off warned tiles first.
    const warned = new Set(g.level.telegraphs.list.flatMap(l => l.t.tiles.map(p => `${p.x},${p.y}`)));
    if (warned.has(`${g.tile.x},${g.tile.y}`)) {
      const s = bfsStep(g.tile, p => !warned.has(`${p.x},${p.y}`));
      if (s) { press(s.x - g.tile.x, s.y - g.tile.y); continue; }
    }
    const mons = g.level.units.filter(u => !u.dead && MON.has(u.entity.sprite));
    const sig = mine.floor + ':' + mons.length;
    if (sig !== run.sig) { run.sig = sig; run.since = g.time; }
    else if (g.time - run.since > 90) {
      const w = g.level.world, rows = [];
      for (let y = 0; y < w.height; y++) { let r = ''; for (let x = 0; x < w.width; x++) { const m = mons.find(u => u.entity.x === x && u.entity.y === y); r += g.tile.x === x && g.tile.y === y ? '@' : m ? m.entity.sprite[0] : w.entityAt(x, y) >= 0 ? 'E' : '.# '[[1, 2, 0].indexOf(w.at(x, y))] ?? '?'; } rows.push(r); }
      log.push({ end: true, stuckDump: rows, mons: mons.map(u => ({ s: u.entity.sprite, x: u.entity.x, y: u.entity.y, awake: !!u.awake, hp: u.health?.hp })), tile: g.tile, keys: [...g.keys], move: g.move, floors: [] });
      return log;
    }
    const abilities = abilitiesFor(g.sprite);
    if (mons.length) {
      mons.sort((a, b) => cheb(a.entity, g.tile) - cheb(b.entity, g.tile));
      const t = mons[0].entity, attack = abilities.find(a => a.kind === 'attack');
      const d = cheb(t, g.tile);
      for (const a of abilities) {
        if (g.time < (g.readyAt.get(a.id) ?? 0) || a.kind === 'dash') continue;
        if (a.kind === 'self') { if (hp < 0.7 || a.resets) g.trigger(a, g.tile); continue; }
        if (d <= a.range) g.trigger(a, { x: t.x, y: t.y });
      }
      if (d > attack.range) goNear(t, attack.range); else g.keys.clear();
      continue;
    }
    // Cleared: the altar on bankAt, else the ladder.
    const ents = g.level.world.entities;
    const altar = ents.find(e => e.sprite === 'mine-altar'), ladder = ents.find(e => e.sprite === 'mine-ladder');
    const goal = altar && +bankAt && mine.floor >= +bankAt ? altar : ladder;
    if (!goal) { if (++stall > 400) { stall = 0; log.push({ ...run, stuck: mine.floor }); } continue; }
    if (cheb(goal, g.tile) <= 1) {
      g.keys.clear();
      if (goal === altar) { run.banked = mine.status.run; run.died = null; run.time = Math.round(g.time - t0); log.push(run); run = { deepest: 0, floors: [] }; t0 = g.time; g.mineBank(); }
      else g.mineDescend();
    } else goNear(goal, 1);
  }
  log.push({ end: true, floor: g.level.room?.mine?.floor, level: g.level.name, dead: g.dead, pauses: [...g.pauses], time: g.time, floors: [] });
  return log;
}, { runs: +runs, champ, bankAt });
for (const r of out) console.log(r.end ? JSON.stringify(r) : JSON.stringify({ died: r.died, banked: r.banked, stuck: r.stuck, time: r.time, hpOnArrival: r.floors.map(f => `${f.floor}:${f.hp}`).join(' ') }));
const deaths = out.filter(r => r.died != null).map(r => r.died);
console.log('deaths at floors:', deaths.sort((a, b) => a - b).join(','), ' median', deaths[Math.floor(deaths.length / 2)]);
await browser.close();
