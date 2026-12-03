// Headless screenshots for checking the renderer: node scripts/shots/shot.mjs [query] [out-prefix] [keys...]
// Each key arg holds that key for ~0.6 s before the next screenshot (e.g. "d" "w+d"). Other steps: "press:KEY",
// "eval:JS", "click:X,Y" and "rclick:X,Y" (screen pixels), "wait:MS" and "shot" (a screenshot now).
import { chromium } from 'playwright-core';

const [query = '', prefix = 'shot', ...moves] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', args: (process.env.SWIFTSHADER ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=d3d11', '--enable-gpu']).concat(['--ignore-gpu-blocklist']) });
// MOBILE=390x844 emulates a touch-only phone of that viewport (at 3x density), where the game shows its backdrop;
// VIEW=1600x900 sets a desktop viewport other than 1440 by 900.
const phone = process.env.MOBILE?.split('x').map(Number);
const page = await browser.newPage(phone
  ? { viewport: { width: phone[0], height: phone[1] }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
  : { viewport: process.env.VIEW ? { width: +process.env.VIEW.split('x')[0], height: +process.env.VIEW.split('x')[1] } : { width: 1440, height: 900 } });
page.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/GPU stall/.test(m.text())) console.log(`[${m.type()}]`, m.text()); });
page.on('requestfailed', r => console.log('[requestfailed]', r.url()));
page.on('response', r => { if (r.status() >= 400) console.log('[http', r.status() + ']', r.url()); });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:${process.env.PORT ?? 5173}/${query}`);
const t0 = Date.now();
try {
  await page.waitForFunction(() => window.game && !document.querySelector('.loading'), null, { timeout: 90000 });
} catch (e) {
  console.log('stuck at:', await page.evaluate(() => document.querySelector('.loading')?.textContent));
  await page.screenshot({ path: `${prefix}-stuck.png` });
  throw e;
}
console.log('loaded in', Date.now() - t0, 'ms');
await page.waitForTimeout(1800);
await page.screenshot({ path: `${prefix}-0.png` });
let i = 1;
for (const move of moves) {
  if (move.startsWith('press:')) {
    await page.keyboard.press(move.slice(6));
    await page.waitForTimeout(1600);
    await page.screenshot({ path: `${prefix}-${i++}.png` });
    continue;
  }
  // click:X,Y / rclick:X,Y / hover:X,Y act at viewport pixels without a screenshot; pair them with wait:MS and shot.
  const click = /^(r?)click:(\d+),(\d+)$/.exec(move);
  if (click) {
    await page.mouse.click(Number(click[2]), Number(click[3]), { button: click[1] ? 'right' : 'left' });
    continue;
  }
  if (move.startsWith('wait:')) { await page.waitForTimeout(Number(move.slice(5))); continue; }
  if (move === 'shot') { await page.screenshot({ path: `${prefix}-${i++}.png` }); continue; }
  if (move.startsWith('hover:')) { await page.mouse.move(...move.slice(6).split(',').map(Number)); continue; }
  if (move.startsWith('eval:')) {
    console.log(await page.evaluate(move.slice(5)));
    continue;
  }
  const keys = move.split('+');
  for (const k of keys) await page.keyboard.down(k);
  await page.waitForTimeout(600);
  for (const k of keys) await page.keyboard.up(k);
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${prefix}-${i++}.png` });
}
await browser.close();
