// Scripted checks of the Mirror Hall through the arcade: node scripts/minigames/mirror-check.mjs [SHOTS] (PORT=5182).
// From the spawn: T, Arcade, E at the hall's cabinet, its card, Level 1 in its dropdown and Play, then the rules' Start. Each level's fewest-step line (the solver's,
// `mirror-rules.ts`) played by held keys to a win and its overlay, Next Level to the next; then a fall and its
// game-over overlay, Restart, Z taking a step back, a win over par, and Exit back to the cabinet, whose card then has
// every level unlocked, and level 1 from it laid out again. The fall, undo and over-par checks run on the last level
// with a hole a straight walk reaches, entered from the card. Screenshots go to SHOTS (default .shots/mirror-check); a failed check exits nonzero.
import { chromium } from 'playwright-core';
import { isHole, mirrorStep, parseLevel, solve, DIRS } from '../../src/game/rooms/mirror-rules.ts';
import { MIRROR_LEVELS } from '../../src/game/rooms/mirror-level.ts';

const out = process.argv[2] ?? '.shots/mirror-check';
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const shot = name => page.screenshot({ path: `${out}-${name}.png` });
const keysFor = ([dx, dy]) => [dy < 0 ? 'w' : dy > 0 ? 's' : '', dx < 0 ? 'a' : dx > 0 ? 'd' : ''].filter(Boolean);

/** The overlay up now: its title, lines and buttons, or null. */
const overlay = () => page.evaluate(() => {
  const o = document.querySelector('.mg-overlay');
  return o && {
    title: o.querySelector('.mg-title')?.textContent, fail: o.querySelector('.mg-title')?.classList.contains('fail'),
    lines: [...o.querySelectorAll('.mg-lines p')].map(p => p.textContent),
    rules: !!o.querySelector('.mg-lines.rules'),
    // The card's level dropdown: the level shown, and every option (a locked one in brackets).
    level: o.querySelector('.mg-select > .mg-btn span')?.textContent ?? null,
    options: [...o.querySelectorAll('.mg-option')].map(b => (b.classList.contains('disabled') ? `(${b.textContent})` : b.textContent)),
    buttons: [...o.querySelectorAll('.mg-buttons > .mg-btn')].map(b => (b.disabled ? `(${b.textContent})` : b.textContent)),
  };
});
const waitOverlay = () => page.waitForFunction(() => document.querySelector('.mg-overlay'), null, { timeout: 8000 });
/** Presses the overlay's button by its label. */
const press = label => page.evaluate(l => [...document.querySelectorAll('.mg-overlay .mg-btn')].find(b => b.textContent === l)?.click(), label);
/** From the card: level n (from 1) picked in its dropdown, Play, then the rules' Start, and play under way. */
async function playLevel(n) {
  await page.evaluate(() => document.querySelector('.mg-select > .mg-btn').click());
  await page.evaluate(i => document.querySelectorAll('.mg-option')[i].click(), n - 1);
  await press('Play');
  await page.waitForFunction(() => document.querySelector('.mg-overlay .mg-lines.rules'), null, { timeout: 15000 });
  const r = await overlay();
  check(r?.title === 'Mirror Hall' && r.buttons.join() === 'Start', `the rules over level ${n}: ${r?.title} / ${r?.buttons.join(' ')}`);
  await press('Start');
  await page.waitForFunction(() => window.game.partner && !document.querySelector('.mg-overlay'), null, { timeout: 15000 });
}
const tiles = () => page.evaluate(() => ({ a: { ...window.game.tile }, b: { ...window.game.partner.tile } }));
/** One step: the keys held all at once until the step starts, then let go, then its end awaited. */
async function step(move) {
  const keys = keysFor(move);
  await page.evaluate(ks => { for (const k of ks) window.game.keys.add(k); }, keys);
  await page.waitForFunction(() => !!window.game.move, null, { timeout: 5000 });
  await page.evaluate(ks => { for (const k of ks) window.game.keys.delete(k); }, keys);
  await page.waitForFunction(() => !window.game.move, null, { timeout: 5000 });
}
async function play(moves) { for (const m of moves) await step(m); }

// ------------------------------------------------------------------ into the arcade, by the T menu
await page.goto(`http://localhost:${process.env.PORT ?? 5182}/`);
await page.waitForFunction(() => window.game && !document.querySelector('.loading'), null, { timeout: 90000 });
await page.waitForTimeout(1500);
await page.keyboard.press('t');
await page.waitForTimeout(400);
const items = await page.evaluate(() => [...document.querySelectorAll('.tp-item')].map(e => e.textContent.trim()));
check(items.includes('Arcade'), 'the T menu lists the Arcade');
await page.evaluate(() => [...document.querySelectorAll('.tp-item')].find(e => e.textContent.trim() === 'Arcade')?.click());
await page.waitForTimeout(4000);
await shot('arcade');
// The T menu lands at the arcade's door outdoors. Inside (no walking), stand on the tile in front of the hall's
// cabinet, found by its sprite in the arcade's world, and press E.
await page.evaluate(() => { const g = window.game; g.switchLevel(g.roomEntry('arcade')()); });
await page.waitForFunction(() => window.game.level.world.entities.some(e => e.sprite === 'arcade-cabinet:mirror'), null, { timeout: 8000 });
const front = await page.evaluate(() => {
  const g = window.game, cab = g.level.world.entities.find(e => e.sprite === 'arcade-cabinet:mirror');
  g.switchLevel({ level: 'arcade', x: cab.x, y: cab.y + 1 });
  return { x: cab.x, y: cab.y + 1 };
});
await page.waitForTimeout(1200);
await page.keyboard.press('e');
await waitOverlay();
let o = await overlay();
check(o?.title === 'Mirror Hall', `E at the cabinet opens its card (${o?.title})`);
check(o?.options.join() === `Level 1,${MIRROR_LEVELS.slice(1).map((_, i) => `(Level ${i + 2})`).join()}` && o.level === 'Level 1' && o.buttons.join() === 'Play',
  `the card's dropdown lists the levels, all but the first locked, on Level 1, beside Play: ${o?.level} [${o?.options.join(' ')}] ${o?.buttons.join(' ')}`);
await shot('card');
await playLevel(1);
await page.waitForTimeout(2500);

// ------------------------------------------------------------------ each level's par line to a win
const levels = MIRROR_LEVELS.map(parseLevel);
for (let n = 0; n < levels.length; n++) {
  const l = levels[n], par = solve(l);
  const at = await tiles();
  check(at.a.x === l.a.x && at.a.y === l.a.y && at.b.x === l.b.x && at.b.y === l.b.y, `level ${n + 1} laid out: the twins on its starts`);
  await shot(`level${n + 1}`);
  await play(par);
  await waitOverlay();
  o = await overlay();
  check(o?.title === `Level ${n + 1} Complete`, `level ${n + 1} won in ${par.length}: "${o?.title}"`);
  check(o?.lines[0] === `Both on their pads in ${par.length} steps` && o?.lines[1] === `On par (${par.length})`, `its result: ${o?.lines.join(' / ')}`);
  await shot(`win${n + 1}`);
  if (n + 1 < levels.length) {
    check(o?.buttons.join() === 'Next Level,Replay,Exit', `its buttons: ${o?.buttons.join(' ')}`);
    await press('Next Level');
    await page.waitForFunction(() => !document.querySelector('.mg-overlay'), null, { timeout: 8000 });
    await page.waitForTimeout(800);
  }
}

// ------------------------------------------------------------------ a level again: a fall, undo, over par
// A careless walk on a level: the first key that, held, drops one of them.
const fallOn = l => {
  for (const d of DIRS) {
    let a = l.a, b = l.b;
    const moves = [];
    for (let i = 0; i < 6; i++) {
      const s = mirrorStep(l, a, b, d[0], d[1]);
      if (!s) break;
      moves.push(d);
      ({ a, b } = s);
      if (isHole(l, a) || isHole(l, b)) return moves;
    }
  }
  return null;
};
// The last level with such a walk (the copy has no holes), from the card.
const n = levels.map((l, i) => (fallOn(l) ? i : -1)).filter(i => i >= 0).pop(), l = levels[n];
await press('Exit');
await page.waitForTimeout(2500);
await page.keyboard.press('e');
await waitOverlay();
await playLevel(n + 1);
await page.waitForTimeout(2500);
const fall = fallOn(l);
check(!!fall, `a straight walk on level ${n + 1} falls (${fall?.map(m => keysFor(m).join('+')).join(' ')})`);
if (fall) {
  await play(fall);
  await page.waitForTimeout(500);
  await shot('falling');
  await waitOverlay();
  o = await overlay();
  check(o?.fail && o.title === 'Fell!' && o.buttons.join() === 'Restart,Exit', `the game-over overlay: ${o?.title} / ${o?.lines.join(' / ')} / ${o?.buttons.join(' ')}`);
  await shot('fell');
  await press('Restart');
  await page.waitForFunction(() => !document.querySelector('.mg-overlay'), null, { timeout: 8000 });
  await page.waitForTimeout(800);
}
// Z: a step taken back stands both where they were.
const before = await tiles(), first = solve(l)[0];
await step(first);
await page.keyboard.press('z');
await page.waitForTimeout(300);
const after = await tiles();
check(JSON.stringify(before) === JSON.stringify(after), 'Z takes the step back');
// Over par: a first move off the par line, then the fewest steps from there.
let detour = null;
for (const d of DIRS) {
  const s = mirrorStep(l, l.a, l.b, d[0], d[1]);
  if (!s || isHole(l, s.a) || isHole(l, s.b)) continue;
  const rest = solve({ ...l, a: s.a, b: s.b });
  if (rest && rest.length + 1 > solve(l).length) { detour = [d, ...rest]; break; }
}
if (detour) {
  await play(detour);
  await waitOverlay();
  o = await overlay();
  const over = detour.length - solve(l).length;
  check(o?.lines[1] === `${over} over par (${solve(l).length})` && o?.lines[2] === `Best ${solve(l).length}`, `a win over par: ${o?.lines.join(' / ')}`);
  await shot('overpar');
}
// Exit lands in front of the cabinet, whose card now has every level unlocked.
await page.keyboard.press('Escape');
await page.waitForTimeout(2500);
const spot = await page.evaluate(() => ({ ...window.game.tile }));
check(spot.x === front.x && spot.y === front.y && !(await page.evaluate(() => window.game.partner)), `left to the arcade in front of the cabinet (${spot.x},${spot.y})`);
await page.keyboard.press('e');
await waitOverlay();
o = await overlay();
check(!o?.options.some(b => b.startsWith('(')) && o?.level === `Level ${levels.length}`, `every level unlocked on the card, and all won, so it starts on the last: ${o?.level} [${o?.options.join(' ')}]`);
await shot('card-after');
// Back to level 1 from the card: its own walls in the room's world again, not the last level's.
await playLevel(1);
await page.waitForTimeout(2500);
const walls = await page.evaluate(() => { const w = window.game.level.world, out = []; for (let y = 0; y < w.height; y++) { let r = ''; for (let x = 0; x < w.width; x++) r += w.isWall(x, y) ? '#' : w.isLand(x, y) ? '.' : 'O'; out.push(r); } return out; });
const want = levels[0].rows.map(r => r.replace(/[aAbB]/g, '.'));
check(JSON.stringify(walls) === JSON.stringify(want), 'level 1 again from the card: its own tiles in the world');
await shot('level1-again');
await browser.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
