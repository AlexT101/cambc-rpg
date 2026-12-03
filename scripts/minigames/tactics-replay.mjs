// Replays the Tactics Table solver's lines on the board, clicking it and its HUD as a player would, with the dev
// server running:
//   LINE=.tmp/line.json node scripts/minigames/tactics-solve.ts [level] && PORT=5185 node scripts/minigames/tactics-replay.mjs .tmp/line.json [level]
// Prints each of our turns' health and each line's result; screenshots go to .shots/replay-<line>*.png.
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const lines = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const level = Number(process.argv[3] ?? 0);
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:${process.env.PORT ?? 5185}/?room=tactics&intro=0`);
await page.waitForFunction(() => window.game && !document.querySelector('.loading'), null, { timeout: 90000 });
await page.waitForTimeout(2000);
const T = 'game.level.room.tactics';
const status = () => page.evaluate(`${T}.status()`);
const clickWorld = async (w) => {
  const p = await page.evaluate(([x, y]) => { const c = game.camera; return { x: c.position.x + x * c.scale.x, y: c.position.y + y * c.scale.y }; }, [w.x, w.y]);
  await page.mouse.move(p.x, p.y); await page.mouse.click(p.x, p.y); await page.waitForTimeout(200);
};
const cell = async (x, y) => clickWorld(await page.evaluate(([x, y]) => game.level.room.tactics.cell(x, y), [x, y]));
const button = async (id) => { await page.click(`.tt-bar [data-id="${id}"]`); await page.waitForTimeout(200); };
const waitMine = async () => { for (let i = 0; i < 300; i++) { const s = await status(); if (s.over || (s.mine && !s.busy)) return s; await page.waitForTimeout(150); } throw new Error('stuck'); };
console.log('engaged:', await page.evaluate(`${T}.engaged()`));
// To the level by the arcade's own route: its level number, then a restart lays it.
if (level) await page.evaluate(n => { game.arcade.level = n; }, level);
for (const [name, line] of Object.entries(lines)) {
  await page.evaluate(`${T}.restart()`);
  await page.waitForTimeout(600);
  for (const [k, acts] of line.entries()) {
    let s = await waitMine();
    if (s.over) break;
    for (const a of acts) {
      s = await status();
      if (a.t === 'walk') { await button('walk'); await cell(a.x, a.y); }
      else if (a.t === 'atk') { await button('atk'); await cell(s.pos[a.u].x, s.pos[a.u].y); }
      else {
        await button(`ab${a.slot}`);
        if (a.u !== undefined) await cell(s.pos[a.u].x, s.pos[a.u].y);
        else if (a.x !== undefined) await cell(a.x, a.y);
      }
    }
    s = await status();
    console.log(`${name} turn ${k + 1} (${s.actor}) hp`, s.hp.join(' '));
    if (k === 0) await page.screenshot({ path: `.shots/replay-${name}-turn1.png` });
    if (!s.over) await button('end');
  }
  const s = await waitMine();
  console.log(name, '=>', s.over, 'round', s.round, 'hp', s.hp.join(' '));
  await page.waitForTimeout(1600);
  await page.screenshot({ path: `.shots/replay-${name}.png` });
  // The arcade's overlay, if one came up: its Replay (a win) or Restart (a loss), so the next line starts clean.
  await page.evaluate(() => [...document.querySelectorAll('.mg-overlay .mg-btn')].find(b => /^(Replay|Restart)$/i.test(b.textContent))?.click());
  await page.waitForTimeout(500);
}
await browser.close();
