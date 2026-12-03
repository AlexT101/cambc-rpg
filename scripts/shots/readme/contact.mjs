// Contact sheet: node scripts/shots/readme/contact.mjs OUT.png file1.png file2.png ... (4 across, labelled)
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const [out, ...files] = process.argv.slice(2);
const cells = files.map(f => `<figure><img src="data:image/png;base64,${readFileSync(f).toString('base64')}"><figcaption>${basename(f, '.png')}</figcaption></figure>`).join('');
const html = `<style>body{margin:0;background:#222;display:grid;grid-template-columns:repeat(4,480px);gap:4px;font:16px sans-serif;color:#fff}figure{margin:0}img{width:480px;display:block}figcaption{padding:2px 4px}</style>${cells}`;
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1932, height: 400 } });
await page.setContent(html);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
