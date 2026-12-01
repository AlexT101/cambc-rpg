// Scripted Deep Mine runs: node scripts/minigames/mine-bot.mjs [runs] [champion] [bankAt] (PORT, default 5186).
// Runs the game's update by hand at 20 steps a game second, with a bot that walks to the nearest monster until it is
// in range and in sight, attacks with everything ready, steps off warned tiles, and takes the ladder; with bankAt > 0
// it banks at the first altar at or past that floor. Each run ends in a death or a bank, then restarts at the top
// (the arcade's Restart after a death), shards and all gone. It prints each run, then the survival curve: how many
// runs cleared each floor, and from each altar the share that went on to clear the next. That share is what pushing
// on risks, so for banking to stay a real choice it should sit well between 0 and 1. TUNE='{"dmg":[0.4,0.04]}' tries
// other values of the mine's MINE for the session.
import { chromium } from 'playwright-core';

const [runs = '10', champ = 'Prism', bankAt = '0'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
page.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text()); });
await page.goto(`http://localhost:${process.env.PORT ?? 5186}/?room=mine&intro=0`);
await page.waitForFunction(() => window.game && !document.querySelector('.loading'), null, { timeout: 90000 });
await page.waitForTimeout(1500);
const out = await page.evaluate(async ({ runs, champ, bankAt, tune }) => {
  const { abilitiesFor } = await import('/src/game/abilities.ts');

  const { computeFov } = await import('/src/game/fov.ts');
  const g = window.game;
  g.app.ticker.stop();
  g.setCharacter(champ);
  // The room's own MINE: a fresh import of mine.ts can be another copy of the module after an edit.
  Object.assign(g.level.room.mine.tune, tune);
  const MON = new Set(['wolf', 'elk', 'golem-sprite']), CAMP = new Set([...MON, 'gem-cluster', 'gold-cluster']);
  const log = [];
  const fresh = () => ({ deepest: 0, floors: [], t0: g.time });
  let run = fresh(), stall = 0;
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
  /** Whether `a` and `b` see each other: walls block sight (the game's shadowcast, as the mine uses). */
  const sees = (a, b) => {
    const w = g.level.world;
    let ok = false;
    computeFov(a.x, a.y, cheb(a, b), (x, y) => !w.inBounds(x, y) || w.isWall(x, y), (x, y) => { if (x === b.x && y === b.y) ok = true; });
    return ok;
  };
  const end = how => {
    const mine = g.level.room.mine;
    const shards = Object.values(mine.status.shards ?? {}).reduce((n, f) => n + f.strength + f.health + f.focus, 0);
    log.push({ ...run, ...how, shards, gems: mine.status.run, time: Math.round(g.time - run.t0) });
    run = fresh();
  };
  for (let step = 0; log.length < runs && step < 20 * 60 * 60 * 4; step++) {
    g.update(0.05);
    const mine = g.level.room?.mine;
    if (g.dead) {
      end({ died: mine.floor });
      g.restartMinigame();
      continue;
    }
    if (g.travel || g.beaming) { g.keys.clear(); continue; }
    if (mine.floor > run.deepest) { run.deepest = mine.floor; run.floors.push({ floor: mine.floor, hp: +(g.player.health?.hp ?? 1).toFixed(2) }); }
    const hp = g.player.health?.hp ?? 1;
    const warned = new Set(g.level.telegraphs.list.flatMap(l => l.t.tiles.map(p => `${p.x},${p.y}`)));
    const safe = p => !warned.has(`${p.x},${p.y}`);
    // The floor's camps, nearest first: its monsters, and the clusters, which pay and can stand in the way.
    const mons = g.level.units.filter(u => !u.dead && CAMP.has(u.entity.sprite));
    const sig = mine.floor + ':' + mons.length;
    if (sig !== run.sig) { run.sig = sig; run.since = g.time; }
    else if (g.time - run.since > 120) {
      const w = g.level.world, rows = [];
      for (let y = 0; y < w.height; y++) { let r = ''; for (let x = 0; x < w.width; x++) { const m = mons.find(u => u.entity.x === x && u.entity.y === y); r += g.tile.x === x && g.tile.y === y ? '@' : m ? m.entity.sprite[0] : w.entityAt(x, y) >= 0 ? 'E' : '.# '[[1, 2, 0].indexOf(w.at(x, y))] ?? '?'; } rows.push(r); }
      log.push({ end: true, stuckDump: rows, mons: mons.map(u => ({ s: u.entity.sprite, x: u.entity.x, y: u.entity.y, awake: !!u.awake, hp: u.health?.hp })), tile: g.tile, floors: [] });
      return log;
    }
    const abilities = abilitiesFor(g.sprite);
    if (mons.length) {
      mons.sort((a, b) => cheb(a.entity, g.tile) - cheb(b.entity, g.tile));
      const attack = abilities.find(a => a.kind === 'attack');
      const reachOf = t => p => cheb(p, t) <= attack.range && sees(p, t);
      // The nearest it can reach: one walled in by its pack waits.
      const t = (mons.find(m => reachOf(m.entity)(g.tile) || bfsStep(g.tile, reachOf(m.entity))) ?? mons[0]).entity;
      const d = cheb(t, g.tile);
      for (const a of abilities) {
        if (g.playClock < (g.readyAt.get(a.id) ?? 0) || a.kind === 'dash') continue;
        if (a.kind === 'self') { if (hp < 0.7 || a.resets) g.trigger(a, g.tile); continue; }
        if (d <= a.range) g.trigger(a, { x: t.x, y: t.y });
      }
      // To a tile in range and in sight of it, and off a warned one, as near in reach as can be.
      const reach = reachOf(t);
      if (reach(g.tile) && safe(g.tile)) g.keys.clear();
      else {
        const s = bfsStep(g.tile, p => reach(p) && safe(p)) ?? (safe(g.tile) ? null : bfsStep(g.tile, safe));
        if (s) press(s.x - g.tile.x, s.y - g.tile.y); else goNear(t, 1);
      }
      continue;
    }
    if (!safe(g.tile)) { const s = bfsStep(g.tile, safe); if (s) { press(s.x - g.tile.x, s.y - g.tile.y); continue; } }
    // Cleared: the altar from bankAt on, else the ladder.
    const ents = g.level.world.entities;
    const altar = ents.find(e => e.sprite === 'mine-altar'), ladder = ents.find(e => e.sprite === 'mine-ladder');
    const goal = altar && +bankAt && mine.floor >= +bankAt ? altar : ladder;
    if (!goal) { if (++stall > 400) { stall = 0; log.push({ ...run, stuck: mine.floor }); } continue; }
    if (cheb(goal, g.tile) <= 1) {
      g.keys.clear();
      if (goal === altar) { end({ banked: mine.floor }); g.mineBank(); }
      else g.mineDescend();
    } else goNear(goal, 1);
  }
  log.push({ end: true, floor: g.level.room?.mine?.floor, level: g.level.name, dead: g.dead, time: g.time, floors: [] });
  return log;
}, { runs: +runs, champ, bankAt, tune: JSON.parse(process.env.TUNE ?? '{}') });
await browser.close();

for (const r of out) console.log(r.end ? JSON.stringify(r) : JSON.stringify({ died: r.died, banked: r.banked, stuck: r.stuck, shards: r.shards, gems: r.gems, time: r.time, hpOnArrival: r.floors.map(f => `${f.floor}:${f.hp}`).join(' ') }));
const done = out.filter(r => !r.end && (r.died != null || r.banked != null));
// Floors cleared: a death on floor n cleared n - 1; a bank on floor n cleared n.
const cleared = done.map(r => (r.banked != null ? r.banked : r.died - 1));
const top = Math.max(0, ...cleared);
console.log(`${champ}, ${done.length} runs${+bankAt ? `, banking from floor ${bankAt}` : ', never banking'}`);
console.log('cleared floor:', Array.from({ length: top }, (_, k) => `${k + 1}:${cleared.filter(c => c >= k + 1).length}`).join(' '));
for (let a = 5; a < top + 5; a += 5) {
  const at = cleared.filter(c => c >= a).length, on = cleared.filter(c => c >= a + 5).length, banked = done.filter(r => r.banked === a).length;
  if (at) console.log(`from the altar on ${a}: ${at - banked} pushed on, ${on} cleared ${a + 5} (${(on / Math.max(1, at - banked)).toFixed(2)})`);
}
const deaths = done.filter(r => r.died != null).map(r => r.died).sort((a, b) => a - b);
console.log('deaths at floors:', deaths.join(','), ' median', deaths[Math.floor(deaths.length / 2)]);
