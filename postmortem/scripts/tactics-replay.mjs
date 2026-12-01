// Replays the Tactics Table solver's lines on the board by clicking it, with the dev server running:
//   LINE=.tmp/line.json node scripts/tactics-solve.ts && PORT=5185 node scripts/tactics-replay.mjs .tmp/line.json
// Prints each turn's health and the result; screenshots go to .shots/.
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const lines = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:${process.env.PORT ?? 5185}/?room=tactics`);
await page.waitForFunction(() => window.game && !document.querySelector('.loading'), null, { timeout: 90000 });
await page.waitForTimeout(1500);
await page.keyboard.down('w'); await page.waitForTimeout(900); await page.keyboard.up('w');
await page.waitForTimeout(400);
await page.keyboard.press('e');
await page.waitForTimeout(1500);
const T = 'game.level.room.tactics';
const status = () => page.evaluate(`${T}.status()`);
const screen = async (w) => page.evaluate(([x, y]) => { const c = game.camera; return { x: c.position.x + x * c.scale.x, y: c.position.y + y * c.scale.y }; }, [w.x, w.y]);
const clickWorld = async (w) => { const p = await screen(w); await page.mouse.move(p.x, p.y); await page.mouse.click(p.x, p.y); await page.waitForTimeout(250); };
const cell = async (x, y) => clickWorld(await page.evaluate(([x, y]) => game.level.room.tactics.cell(x, y), [x, y]));
const button = async (id) => clickWorld(await page.evaluate(id => game.level.room.tactics.button(id), id));
const waitMine = async () => { for (let i = 0; i < 200; i++) { const s = await status(); if (s.over || (s.mine && !s.busy)) return s; await page.waitForTimeout(150); } throw new Error('stuck'); };
console.log('engaged:', await page.evaluate(`${T}.engaged()`));
for (const [name, line] of Object.entries(lines)) {
  await button('restart');
  for (const [k, acts] of line.entries()) {
    let s = await waitMine();
    if (s.over) break;
    for (const a of acts) {
      s = await status();
      if (a.t === 'walk') await cell(a.x, a.y);
      else if (a.t === 'atk') await cell(s.pos[a.u].x, s.pos[a.u].y);
      else {
        await button(`ab${a.slot}`);
        if (a.u !== undefined) await cell(s.pos[a.u].x, s.pos[a.u].y);
        else if (a.x !== undefined) await cell(a.x, a.y);
      }
    }
    s = await status();
    console.log(`${name} turn ${k + 1} (${s.actor}) hp`, s.hp.join(' '));
    if (k === 0 && name === 'win') await page.screenshot({ path: `.shots/replay-${name}-turn1.png` });
    if (!s.over) await button('end');
  }
  const s = await waitMine();
  console.log(name, '=>', s.over, 'round', s.round, 'hp', s.hp.join(' '));
  await page.waitForTimeout(800);
  await page.screenshot({ path: `.shots/replay-${name}.png` });
}
await browser.close();
