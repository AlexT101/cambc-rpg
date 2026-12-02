// Every piece of text the game shows, in one markdown file: node scripts/text.mjs [OUT] (default GAME-TEXT.md).
//
// Starts its own Vite dev server (or uses one already running with PORT=N), loads the game in installed Chrome, and
// runs scripts/text/collect.ts in the page: the outdoor and room entities with their dialogue, the mementos raised
// after each boss, the war room's draft for every map on the rack, the workshop sign's stages, and each React panel
// (credits, menus, lab cards, fight pit results, death screen) rendered once and read off the DOM. The touch-only
// screen is read from a second, phone-sized page. Last, every string literal in src/ that looks like words and isn't
// already in the document is listed with its file, line and code, so text written inline (fight banners, hints, the
// workshop sign's failure lines) is never missed.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { parseAst } from 'rolldown/parseAst';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(ROOT, process.argv[2] ?? 'GAME-TEXT.md');
const rel = p => path.relative(ROOT, p).replaceAll('\\', '/');

// ---------------------------------------------------------------- source scan

/** Files whose strings are never shown to a player. */
const SKIP_FILES = new Set(['src/dev.ts', 'src/main.tsx', 'src/game/artaudit.ts']);
/** Object keys whose string values are names in code, not words on screen. */
const SKIP_KEYS = new Set(['className', 'fontFamily', 'src', 'sprite', 'id', 'kind', 'type', 'key', 'family', 'splash', 'theme', 'source',
  'coat', 'blendMode', 'scaleMode', 'channel', 'format', 'lang', 'door', 'level', 'cursor', 'mode', 'role', 'href', 'target', 'rel',
  'fill', 'stroke', 'color', 'align', 'textBaseline', 'font', 'stage', 'preset', 'reveal', 'show', 'state', 'phase', 'tone', 'dir', 'facing']);
/** Calls whose string arguments are names in code. */
const SKIP_CALL = /(^|\.)(console\.\w+|includes|querySelector(All)?|getContext|createElement|addEventListener|removeEventListener|get|has|startsWith|endsWith|match|split|join|replace|replaceAll|setProperty|sprite|frames|setPaused|matchMedia|toLocaleString|getPropertyValue|fetch|setAttribute|getAttribute|closest|test|indexOf|lastIndexOf|postMessage|emit|on|off|load|lock|Error|TypeError|RangeError|require)$/;
/** Calls whose string arguments are always words on screen, however they look (a death screen's verb, a fight's banner). */
const KEEP_CALL = /(^|\.)(defeat|banner)$/;
/** CSS, transforms, paths and shaders. */
const NOT_WORDS = /\d+px\b|\bcalc\(|\btranslate|\bscale\(|\brgba?\(|var\(--|cqw|cqh|polygon\(|^[a-z-]+\(.*\)$|^\.?\/|^https?:|\.(png|webp|svg|json|wasm)\b|\b(uniform|void main|vec[234]|sampler2D)\b/;
/** Units and CSS words, which don't make a template words on screen. */
const CSS_WORDS = new Set(['px', 'em', 'rem', 'vh', 'vw', 'deg', 'ms', 'url', 'calc', 'var', 'cqw', 'cqh']);

function scanFile(file) {
  const src = fs.readFileSync(file, 'utf8');
  let ast;
  try { ast = parseAst(src, { lang: file.endsWith('x') ? 'tsx' : 'ts' }); } catch (e) { console.warn(`can't parse ${rel(file)}: ${e.message}`); return []; }
  const lineAt = (() => { const starts = [0]; for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1); return off => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (starts[m] <= off) lo = m; else hi = m - 1; } return lo + 1; }; })();
  const lines = src.split(/\r?\n/);
  const squash = s => s.replace(/\s+/g, ' ').trim();
  const calleeName = c => (c ? squash(src.slice(c.start, c.end)) : '');
  const found = new Map();
  let jsx = false;
  const add = (node, t, force) => {
    t = squash(t);
    if (!/[A-Za-z]{2}/.test(t)) return;
    if (!force && (NOT_WORDS.test(t) || /^[a-z0-9_\-.:#?=&%/]+$/.test(t))) return;
    // A template's words are its own text, not its expressions': `${x}px ${y}px` has none, `idle${n}` is a key.
    const own = t.replace(/\{[^}]*\}/g, ' ');
    if (!(own.match(/[A-Za-z]{2,}/g) ?? []).some(w => !CSS_WORDS.has(w))) return;
    if (!force && /^[a-z0-9_\-.:#,|/]+$/.test(t.replace(/\{[^}]*\}/g, ''))) return;
    if (!force && !/\s/.test(t) && !/^[A-Z]/.test(t) && !t.includes('…')) return;
    const line = lineAt(node.start);
    const f = found.get(line) ?? { line, texts: [], jsx: new Set(), code: squash(lines[line - 1]) };
    if (!f.texts.includes(t)) f.texts.push(t);
    // Words inside JSX are often pieces of a sentence the page shows whole.
    if (jsx) f.jsx.add(t);
    found.set(line, f);
  };
  /** Whether a string at the end of this ancestor chain is a name in code rather than words on screen. */
  const codeOnly = chain => {
    const node = chain[chain.length - 1];
    for (let i = chain.length - 2; i >= 0; i--) {
      const p = chain[i], child = chain[i + 1];
      if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration', 'ImportExpression', 'TSLiteralType', 'TSImportType', 'TSEnumMember', 'TSPropertySignature'].includes(p.type)) return true;
      if (p.type === 'TaggedTemplateExpression') return true;
      // `[...] as const`: an enumeration of names in code (heraldic divisions, symmetries).
      if (p.type === 'TSAsExpression' && src.slice(p.typeAnnotation.start, p.typeAnnotation.end) === 'const') return true;
      if (p.type === 'BinaryExpression' && ['==', '===', '!=', '!==', 'in'].includes(p.operator)) return true;
      if (p.type === 'SwitchCase' && p.test === child) return true;
      if ((p.type === 'Property' || p.type === 'PropertyDefinition') && p.key === child) return true;
      if (p.type === 'MemberExpression' && p.property === child) return true;
      if (p.type === 'JSXAttribute') return !['title', 'alt', 'aria-label', 'placeholder', 'head', 'text'].includes(p.name?.name);
      if ((p.type === 'CallExpression' || p.type === 'NewExpression') && p.arguments.includes(child)) {
        const name = calleeName(p.callee);
        if (SKIP_CALL.test(name) || /classList\./.test(name)) return true;
        return KEEP_CALL.test(name) ? 'force' : false;
      }
      if (p.type === 'Property' && p.value === child) {
        const k = p.key?.name ?? p.key?.value;
        if (SKIP_KEYS.has(k)) return true;
        continue;
      }
      // Arrays, objects, conditionals and logic pass a string on to whatever holds them; anything else is its use.
      if (!['ObjectExpression', 'ArrayExpression', 'ConditionalExpression', 'LogicalExpression', 'TemplateLiteral', 'ParenthesizedExpression', 'TSAsExpression', 'TSSatisfiesExpression', 'BinaryExpression', 'SpreadElement', 'JSXExpressionContainer'].includes(p.type)) return false;
      if (p.type === 'BinaryExpression' && p.operator !== '+') return true;
    }
    return node.type === 'Directive';
  };
  const walk = (node, chain) => {
    if (!node || typeof node.type !== 'string') return;
    chain.push(node);
    jsx = chain.some(n => n.type === 'JSXElement' || n.type === 'JSXFragment');
    if (node.type === 'Literal' && typeof node.value === 'string') { const c = codeOnly(chain); if (c !== true) add(node, node.value, c === 'force'); }
    else if (node.type === 'JSXText') add(node, node.value);
    else if (node.type === 'TemplateLiteral') {
      const c = codeOnly(chain);
      if (c !== true) {
        const t = node.quasis.map((q, i) => q.value.cooked + (node.expressions[i] ? `{${squash(src.slice(node.expressions[i].start, node.expressions[i].end))}}` : '')).join('');
        add(node, t, c === 'force');
      }
      chain.pop();
      return;
    }
    for (const k in node) {
      if (k === 'parent') continue;
      const v = node[k];
      if (Array.isArray(v)) v.forEach(c => walk(c, chain));
      else if (v && typeof v === 'object') walk(v, chain);
    }
    chain.pop();
  };
  walk(ast, []);
  return [...found.values()].sort((a, b) => a.line - b.line);
}

function scanSources() {
  const files = [];
  const visit = dir => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, d.name);
      if (d.isDirectory()) visit(p);
      else if (/\.(ts|tsx)$/.test(d.name) && !d.name.endsWith('.d.ts') && !SKIP_FILES.has(rel(p))) files.push(p);
    }
  };
  visit(path.join(ROOT, 'src'));
  return files.sort().map(f => ({ file: rel(f), items: scanFile(f) })).filter(g => g.items.length);
}

// ---------------------------------------------------------------- the game

async function startServer() {
  if (process.env.PORT) return { url: `http://localhost:${process.env.PORT}/`, close: async () => {} };
  const { createServer } = await import('vite');
  const server = await createServer({ root: ROOT, configFile: path.join(ROOT, 'vite.config.ts'), logLevel: 'warn', clearScreen: false, server: { port: 5191, hmr: false } });
  await server.listen();
  return { url: server.resolvedUrls.local[0], close: () => server.close() };
}

async function readGame(url) {
  const browser = await chromium.launch({ channel: 'chrome', args: (process.env.SWIFTSHADER ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=d3d11', '--enable-gpu']).concat(['--ignore-gpu-blocklist']) });
  try {
    // The touch-only screen, on a phone.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    const pp = await phone.newPage();
    await pp.goto(url);
    await pp.waitForSelector('.away-panel', { timeout: 60000 });
    const away = await pp.evaluate(() => {
      const t = s => document.querySelector(s)?.textContent.replace(/\s+/g, ' ').trim() ?? '';
      return { head: t('.away-panel .tp-head'), title: t('.away-title'), text: t('.away-text'), button: t('.away-share') };
    });
    await phone.close();

    // The game, with its title card.
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', e => console.log('[pageerror]', e.message));
    page.on('console', m => { if (m.type() === 'error' && !/GPU stall/.test(m.text())) console.log('[error]', m.text()); });
    await page.goto(`${url}?fx=all,title`);
    const statuses = new Set();
    const t0 = Date.now();
    while (Date.now() - t0 < 180000) {
      const s = await page.evaluate(() => document.querySelector('.tc-sub')?.textContent ?? null);
      if (s) statuses.add(s);
      if (s === 'PRESS ANY KEY' && await page.evaluate(() => !!window.game)) break;
      await page.waitForTimeout(100);
    }
    const title = await page.evaluate(() => {
      const t = s => document.querySelector(s)?.textContent.replace(/\s+/g, ' ').trim() ?? '';
      return { kicker: t('.tc-kicker'), name: t('.tc-name'), tag: t('.tc-tag'), sub: t('.tc-sub') };
    });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('.title-card'), null, { timeout: 30000 });
    await page.waitForTimeout(800);

    const stages = [...fs.readFileSync(path.join(ROOT, 'src/game/workshop/commission.ts'), 'utf8').matchAll(/case '(\w+)'/g)].map(m => m[1]);
    const data = await page.evaluate(async stages => {
      const m = await import('/scripts/text/collect.ts');
      return m.collect(window.game, { stages });
    }, stages);
    return { ...data, away, title: { ...title, statuses: [...statuses] } };
  } finally {
    await browser.close();
  }
}

// ---------------------------------------------------------------- the document

const ISLANDS = { heartland: 'The heartland', east: 'The east island', north: 'The north island', west: 'The west crescent', shoals: 'The shoals' };
const ROOM_ORDER = ['museum', 'warroom', 'lab', 'arena', 'workshop', 'mechanic', 'coliseum', 'hall', 'cave'];
const ROOM_NAMES = { hall: 'Hall of Banners' };
/** Each room's source files (under src/game/), whose leftover strings print with it; the building outside included. */
const ROOM_FILES = {
  museum: ['rooms/museum.ts', 'rooms/gallery.ts'], lab: ['rooms/lab.ts', 'rooms/laboratory.ts', 'rooms/labhouse.ts', 'rooms/apparatus.ts', 'lab/changes.ts'],
  mechanic: ['rooms/mechanic.ts', 'rooms/garage.ts', 'rooms/garagehouse.ts', 'rooms/garage-props.ts', 'rooms/garage-heads.ts', 'rooms/garage-light.ts'],
  coliseum: ['rooms/coliseum.ts', 'rooms/amphitheatre.ts', 'rooms/trophy.ts'], hall: ['rooms/hall.ts', 'rooms/hallart.ts', 'rooms/banners.ts', 'hall/teams.ts', 'hall/lion.ts'],
  cave: ['rooms/cave.ts', 'rooms/cavern.ts', 'rooms/mementos.ts'],
};
/** What a thing is, by its sprite, when its label doesn't say. */
const KIND = {
  exhibit: 'Museum exhibit', plaque: 'Plaque', banner: 'Banner', stray: 'Stray cat', cat: 'Cat', ward: 'Ward', altar: 'Altar',
  tome: 'Tome', signpost: 'Signpost (painted words)', brainvat: 'Brain in a vat', 'fish-memento': 'Monument', 'cat-memento': 'Monument',
  trophy: 'Trophy', 'map-table': 'Map Table', dais: 'Dais (the draft)', easel: 'Easel', apparatus: 'Machine', desk: 'NPC (at the desk)',
  book: 'NPC (at the betting book)', radio: 'Garage bench', server: 'Garage bench', engine: 'Garage bench',
};
/** What E does where the pages alone don't say. */
const NOTES = {
  stray: 'No dialogue: E pets it.', cat: 'No dialogue: E pets it.',
  ward: 'The first E sends it flying to the museum; these pages show when it lands. E reads them again afterwards.',
  altar: 'With gems carried, the prompt reads "Tribute" and E gives them. Once any have been given, one more page is added at the end counting them (see "Other text", Game.ts).',
  'map-table': 'The first E each session shows these pages, then the table opens; later, E opens it at once.',
  dais: 'Before the draft has run it reads "Drafting…". Its real pages are the draft for the map on the table: see "The draft, map by map" below.',
  book: 'The first E shows this greeting; closing it opens the betting book (see "Combat Arena panels" below).',
  easel: 'No dialogue: E paints another map of the last family (see "The map painter\'s sign").',
  apparatus: 'No dialogue: E runs the machine, which shows one lab card (see "Laboratory experiments").',
  tome: 'No dialogue: E opens the credits (see "Credits").',
};
const bookNote = 'No dialogue: E starts the map painter on a map of this family (see "The map painter\'s sign").';

function render(d, scans) {
  const out = [], atoms = new Set();
  const say = (...ls) => out.push(...ls);
  /**
   * A place for source files' leftover strings (see the end): a marker line, swapped for their tables once the whole
   * document is written. `files` null is "Other text", which takes every file no slot claimed.
   */
  const slots = [], claimed = new Set();
  const SLOT = (files, title) => { slots.push({ files, title }); files?.forEach(f => claimed.add(f)); return `\u0000${slots.length - 1}`; };
  const keep = s => { if (s) { atoms.add(s); } return s; };
  const esc = s => String(s).replace(/\|/g, '\\|');
  const cell = s => esc(s).replace(/\n/g, ' ');
  const code = s => '`` ' + s.replace(/`/g, 'ˋ') + ' ``';
  const head = (n, t) => say('', `${'#'.repeat(n)} ${t}`, '');
  const pages = lines => {
    if (!lines?.length) return;
    lines.forEach((l, i) => { keep(l); say(`> **Page ${i + 1}/${lines.length}** · ${l}`); if (i + 1 < lines.length) say('>'); });
  };
  const champs = new Set(d.champions.map(c => c.name));
  const kind = e => e.door ? 'Door' : e.sprite.startsWith('book-') ? 'Book' : e.sprite.startsWith('head-') ? 'Bot head on the shelf' : e.sprite.startsWith('terminal-') ? 'Terminal' : KIND[e.sprite] ?? (champs.has(e.label) ? 'NPC' : 'Object');
  const compass = (dx, dy) => ['east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east'][Math.round((((Math.atan2(-dy, dx) * 180) / Math.PI + 360) % 360) / 45) % 8];
  const centre = e => ({ x: e.x + (e.w - 1) / 2, y: e.y + (e.h - 1) / 2 });

  // Outdoor landmarks, for "N tiles north of the Museum".
  const marks = [{ name: 'the spawn', x: d.outdoor.start.x, y: d.outdoor.start.y }];
  for (const e of d.outdoor.entities) if (e.door || e.sprite === 'altar' || e.sprite === 'brainvat') marks.push({ name: `the ${e.label}`, ...centre(e), e });
  if (d.bosses.fish?.home) marks.push({ name: "Intercontinental Fish's ground", ...d.bosses.fish.home, fish: true });
  /** Where a thing is, from the nearest landmark that isn't itself (`e.fish` for the Fish crew's own ground). */
  const near = (e, p = centre(e)) => {
    let best = null, far = Infinity;
    for (const m of marks) { if (m.e === e || (m.fish && e.fish)) continue; const r = Math.hypot(m.x - p.x, m.y - p.y); if (r < far) { far = r; best = m; } }
    if (!best) return '';
    return far < 1.6 ? `beside ${best.name}` : `${Math.round(far)} tiles ${compass(p.x - best.x, p.y - best.y)} of ${best.name}`;
  };
  const roomPlace = (e, r) => {
    const c = centre(e), ns = c.y < r.height / 3 ? 'north' : c.y < (2 * r.height) / 3 ? 'middle' : 'south', we = c.x < r.width / 3 ? 'west' : c.x < (2 * r.width) / 3 ? '' : 'east';
    return ns === 'middle' ? (we ? `${we} side` : 'middle') : we ? `${ns}-${we}` : `${ns} side`;
  };

  /** One thing the player can inspect: what it is, where, its prompt, its pages. */
  const item = (e, where) => {
    head(4, keep(e.label ?? kind(e)));
    const bits = [`**${kind(e)}**`, where];
    if (e.after) bits.push(`appears once ${e.after}`);
    say(bits.filter(Boolean).join(' · '));
    say('');
    if (e.label) say(`Prompt: **E** ${e.label}${e.marker ? ' (an arrow bobs over it until E is first pressed on it)' : ''}`, '');
    const note = e.sprite.startsWith('book-') ? bookNote : NOTES[e.sprite];
    if (note) say(`*${note}*`, '');
    if (e.lines?.length) { say(`Dialogue, ${e.lines.length} page${e.lines.length > 1 ? 's' : ''}:`, ''); pages(e.lines); }
  };

  // ------------------------------------------------ front matter
  let commit = '';
  try { commit = execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim(); } catch { /* not a checkout */ }
  say('# Pantheon Postmortem: all game text', '',
    `Generated by \`node scripts/text.mjs\` from the running game${commit ? ` at commit \`${commit}\`` : ''}, world seed ${d.seed}. Don't edit by hand: rerun it.`, '',
    '**How to read it.** Each thing the player can inspect has its own heading (its label, as the prompt names it), then what it is and where. ' +
    'Outdoor places are tiles of the island map (x east, y south); room places are tiles of that room. ' +
    'Dialogue is shown page by page: each **Page n/N** is one dialogue box, typed out and advanced with E, Space, Enter, Tab or a click. ' +
    'Text in `{braces}` is filled in by the game (a number, a name, a map\'s value). ' +
    'Last, tables "from the source" list every other string in `src/` that looks like words and isn\'t shown elsewhere here (fight banners, hover hints, the map painter\'s failures), ' +
    'with its file, line and line of code; each sits in the section it belongs to, the rest under [Other text](#other-text).', '',
    '## Contents', '',
    '1. [Opening](#opening)', '2. [Controls and HUD](#controls-and-hud)', '3. [Credits](#credits)', '4. [The islands](#the-islands)', '5. [Rooms](#rooms)',
    '6. [Boss fights](#boss-fights)', '7. [Laboratory experiments](#laboratory-experiments)', '8. [Other text](#other-text)');

  // ------------------------------------------------ opening
  head(2, 'Opening');
  head(3, 'Title card');
  say('*Shown on a first visit (or with `?fx=all,title`): the world waits behind it until a key is pressed.*', '');
  say(`- Kicker: ${keep(d.title.kicker)}`, `- Title: ${keep(d.title.name)}`, `- Under it: ${keep(d.title.tag)}`, `- Under the title, while loading, the loading status; then: ${keep(d.title.sub)}`);
  head(3, 'Loading');
  say('The loading line in the middle of the screen, in order (as seen this run):', '');
  for (const s of d.title.statuses.filter(s => s !== d.title.sub)) say(`- ${keep(s)}`);
  head(3, 'Touch-only devices');
  say('*Instead of the game, over a looping tour of the islands:*', '');
  say(`- Heading: ${keep(d.away.head)}`, `- Title: ${keep(d.away.title)}`, `- Text: ${keep(d.away.text)}`, `- Button: ${keep(d.away.button)} (after copying: see "Other text", App.tsx)`);

  // ------------------------------------------------ HUD
  head(2, 'Controls and HUD');
  head(3, 'Signpost by the spawn');
  say('*Painted on its planks, top to bottom:*', '');
  for (const l of d.signpost) say(`- ${keep(l)}`);
  say('', "*Where the keyboard's letters in those places print otherwise (AZERTY, Dvorak, Cyrillic; Chromium reads the layout), the planks read instead:*", '');
  for (const l of d.signpostOther) say(`- ${keep(l)}`);
  head(3, 'Interaction prompt');
  say('When something is in reach, a box at the bottom reads **E** and its label (each item below gives its prompt). At a minigame the box names what the pointer is over instead.');
  head(3, 'Ability bar');
  say('*Shown once the player has walked out past Tavi; each box shows its key and the ability\'s name. By champion:*', '');
  say('| Champion | Abilities |', '| --- | --- |');
  for (const c of d.champions) say(`| ${keep(c.name)} | ${c.abilities.map(a => `${keep(a.input)}: ${keep(a.name)}`).join(' · ')} |`);
  head(3, 'Champion menu (C)');
  say(`Title: **${keep(d.ui.champMenu.title)}**. Cards: ${d.ui.champMenu.names.map(keep).join(', ')}.`);
  head(3, 'Teleport menu (T)');
  for (const s of d.ui.tpMenu) say(`- **${keep(s.head)}:** ${s.items.map(keep).join(', ')}`);
  head(3, 'Menu (Escape)');
  say(`Heading: **${keep(d.ui.pauseMenu.name)}** over **${keep(d.ui.pauseMenu.tag)}**, as on the title card. Buttons: ${d.ui.pauseMenu.items.map(keep).join(', ')}. Credits shows the credits (see "Credits").`, '');
  say(`**${keep(d.ui.pauseMenu.controls.head)}** (keys as a US keyboard prints them; see README, Controls):`, '');
  say('| Keys | Does |', '| --- | --- |');
  for (const r of d.ui.pauseMenu.controls.rows) say(`| ${r.keys.map(keep).join(' ')} | ${keep(r.does)} |`);
  say('', `Button: **${keep(d.ui.pauseMenu.controls.back)}**`);
  head(3, 'Death screen');
  say(`Example: **${keep(d.ui.death.line)}** Then: **${keep(d.ui.death.retry)}**`, '');
  say(`The verb changes with each death, drawn at random (all ten in a shuffled order before any repeats, never the same twice running): ${d.death.verbs.join(', ')}. Monsters: ${d.death.monsters.map(m => `a ${m}`.replace(/^a ([aeiou])/, 'an $1')).join(', ')}. ` +
    'A boss is named without "a" (e.g. "by Mite"); Cassi & Issac take "were". Bosses can use their own verb (see "Boss fights").');

  // ------------------------------------------------ credits
  head(2, 'Credits');
  say('*E at the tome on its altar, east of the spawn.*', '');
  say(`**${keep(d.ui.credits.head)}**`, '');
  for (const p of d.ui.credits.paragraphs) say(keep(p), '');
  say(`Buttons, stacked: ${d.ui.credits.links.map(l => `**${keep(l.text)}** → ${l.href}`).join('; ')} (a walk key, an arrow or Tab moves the light; Enter or a click opens it in a new tab)`);

  // ------------------------------------------------ islands
  head(2, 'The islands');
  say(`The outdoor map is ${d.outdoor.width}×${d.outdoor.height} tiles. Doors are listed per island; each room has its own section under [Rooms](#rooms).`);
  const byIsland = new Map();
  for (const e of d.outdoor.entities) { const k = e.island ?? 'heartland'; byIsland.set(k, [...(byIsland.get(k) ?? []), e]); }
  for (const isle of d.outdoor.islands.map(i => i.name)) {
    const ents = (byIsland.get(isle) ?? []).sort((a, b) => a.y - b.y || a.x - b.x);
    if (!ents.length) continue;
    head(3, ISLANDS[isle] ?? isle);
    const doors = ents.filter(e => e.door), cats = ents.filter(e => e.sprite === 'stray');
    if (doors.length) {
      say('**Doors:**', '');
      for (const e of doors) say(`- **${keep(e.label)}**, tile (${e.x}, ${e.y}), ${near(e)}: E goes in (see [Rooms](#rooms))`);
    }
    if (cats.length) say('', `**${keep(cats[0].label)}** ×${cats.length}, asleep around ${near(cats[0]).replace(/^.* of /, '')}: no dialogue, E pets one.`);
    for (const e of ents) {
      if (e.door || e.sprite === 'stray') continue;
      if (e.sprite === 'signpost') { head(4, 'Signpost'); say(`**Signpost (painted words)** · tile (${e.x}, ${e.y}), ${near(e)}`, '', 'See [Signpost by the spawn](#signpost-by-the-spawn).'); continue; }
      if (e.credits) { item(e, `tile (${e.x}, ${e.y}), ${near(e)}`); continue; }
      item(e, `tile (${e.x}, ${e.y}), ${near(e)}`);
    }
  }

  // ------------------------------------------------ rooms
  head(2, 'Rooms');
  say('Each room is entered by its door outdoors (the Hall of Banners through the coliseum). Places are tiles of the room, x east and y south from its north-west corner.');
  const doorOf = id => d.outdoor.entities.find(e => e.door === id);
  const tpName = id => d.teleports.flatMap(s => s.places).find(p => p.id === id)?.name;
  const rooms = [...d.rooms].sort((a, b) => (ROOM_ORDER.indexOf(a.id) + 99) % 99 - (ROOM_ORDER.indexOf(b.id) + 99) % 99);
  for (const r of rooms) {
    const door = doorOf(r.id), name = ROOM_NAMES[r.id] ?? door?.label ?? r.id, tp = tpName(r.id);
    head(3, keep(name) + (tp && tp !== name && !['Mite', 'BattleCats'].includes(tp) ? ` (${keep(tp)})` : ''));
    say(door ? `Door: ${ISLANDS[door.island]?.toLowerCase() ?? door.island}, tile (${door.x}, ${door.y}), ${near(door)}. ${r.width}×${r.height} tiles.`
      : r.id === 'hall' ? `Through the gate on the coliseum's far side, which opens once Mite is beaten. ${r.width}×${r.height} tiles.` : '');
    for (const e of [...r.entities].filter(e => e.label || e.lines).sort((a, b) => a.y - b.y || a.x - b.x)) {
      const where = e.readFrom ? `read standing on tile${e.readFrom.length > 1 ? 's' : ''} ${e.readFrom.map(([x, y]) => `(${x}, ${y})`).join(', ')}` : `tile (${e.x}, ${e.y}), ${roomPlace(e, r)}`;
      item(e, where);
    }
    if (r.id === 'warroom') warroom();
    else if (r.id === 'workshop') workshop();
    else if (r.id === 'arena') arena();
    else if (ROOM_FILES[r.id]) say(SLOT(ROOM_FILES[r.id].map(f => `src/game/${f}`), `Other ${name} text (painted words and the like)`));
  }

  function warroom() {
    head(4, 'The draft, map by map');
    say('*The dais\'s pages for each map on the rack (a map you build yourself gets its own). Hovering over a statue shows its line without the number.*', '');
    for (const m of d.drafts) {
      say(`**${keep(m.name)}** · ${m.width}×${m.height}, ${m.symmetry} symmetry, ${m.picks} picks`, '');
      if (m.lines.length) pages(m.lines); else say('*(the draft couldn\'t run on this map)*');
      m.hints.forEach(keep);
      say('');
    }
    head(4, 'How the draft words its reasons');
    say('*Each pick\'s line names up to two things about the map it likes, each in one of two words by which way the map leans; "No Prism:" lines use the same words.*', '');
    say('| Feature | Map leans high | Map leans low |', '| --- | --- | --- |');
    for (const [f, [hi, lo]] of Object.entries(d.says)) say(`| \`${f}\` | ${cell(keep(hi))} | ${cell(keep(lo))} |`);
    say(SLOT(['src/game/rooms/warroom.ts', 'src/game/table/why.ts', 'src/game/table/draft.ts', 'src/game/table/map.ts'], 'Other War Room text (hover hints, guides, painted words)'));
  }

  function workshop() {
    head(4, "The map painter's sign");
    say('*The board over the easel: two lines in amber while a map is painted, red when an attempt fails, green when one is accepted. Words in {braces} are the generator\'s own, in capitals.*', '');
    say('| Stage | Line 1 | Line 2 |', '| --- | --- | --- |');
    for (const s of d.sign.stages) {
      // One row per first line: its second lines as alternatives, "blank" where the spec has no word for it.
      const by = new Map();
      for (const [a, b] of s.lines) by.set(a, [...(by.get(a) ?? []), b]);
      for (const [a, bs] of by) say(`| \`${s.stage}\` | ${cell(keep(a))} | ${bs.map(b => (b ? cell(keep(b)) : '*(blank)*')).join(' or ')} |`);
    }
    say(`| accepted (green) | ${cell(keep(d.sign.accept[0]))} | ${cell(keep(d.sign.accept[1]))} |`);
    say(`| all attempts failed | ${cell(keep(d.sign.abandon[0]))} | ${cell(keep(d.sign.abandon[1]))} |`);
    say('', 'A failed attempt\'s red lines, one per generator message, are in the table from `src/game/workshop/commission.ts` below.');
    say(SLOT(['src/game/rooms/workshop.ts', 'src/game/workshop/commission.ts', 'src/game/workshop/board.ts', 'src/game/workshop/sketch.ts'], 'Other Workshop text (failures, idle sign, buttons)'));
  }

  function arena() {
    head(4, 'Combat Arena panels');
    const u = d.ui;
    say(`- Fight card: a box per side headed **${u.pitCard.teams.map(keep).join('** and **')}**, each fighter with ${u.pitCard.statLabels.map(keep).join(' and ')}; buttons **${u.pitCard.bets.map(keep).join('** and **')}**.`);
    say(`- While the fight plays: **${keep(u.pitWatch.blue)}** or **${keep(u.pitWatch.red)}**.`);
    const won = u.results.find(r => r.won), lost = u.results.find(r => !r.won);
    say(`- Result: **${keep(won.verdict)}** or **${keep(lost.verdict)}**, the winner, the fight's summary and where it was; at the foot a tally (e.g. "${keep(won.tally)}") and **${keep(won.next)}**.`);
    head(4, 'The fights');
    say('*Each fight\'s result panel, in the deck\'s order.*', '');
    for (const r of u.results.filter(r => r.won)) {
      say(`- **${keep(r.winner)}** · ${keep(r.meta)}`, `  > ${keep(r.summary)}`);
    }
    say(SLOT(['src/game/rooms/arena.ts', 'src/arena-ui.tsx', 'src/game/arena/bout.ts', 'src/game/arena/stage.ts'], 'Other Combat Arena text'));
  }

  // ------------------------------------------------ bosses
  head(2, 'Boss fights');
  say('Coming close to a boss the first time plays a reveal card (its picks\' splash art, a subtitle and its name), then the fight. During it a bar across the top names the boss.', '');
  say('Banners in a fight show a big title and a smaller subtitle for a few seconds (a victory longer, between rules). Each boss\'s banners, and any death verb of its own, are in its table from the source.');
  const bossRow = (b, where, file) => {
    if (!b?.name) return;
    head(3, keep(b.name));
    say(`${where}`, '', `- Reveal card: **${keep(b.reveal.name)}**, subtitle "${keep(b.reveal.subtitle)}"`, `- Boss bar: **${keep(b.name)}**`);
    say(SLOT([file], `${b.name}${b.name.endsWith('s') ? "'" : "'s"} banners and messages`));
  };
  const f = d.bosses.fish;
  bossRow(d.bosses.mite, 'In the Coliseum.', 'src/game/combat/mite.ts');
  bossRow(f, f?.home ? `Outdoors, ${ISLANDS[f.island]?.toLowerCase() ?? f.island}, round tile (${f.home.x}, ${f.home.y}), ${near({ fish: true }, f.home)}.` : 'Outdoors.', 'src/game/combat/fish.ts');
  bossRow(d.bosses.battlecats, 'In the Cave.', 'src/game/combat/battlecats.ts');

  // ------------------------------------------------ lab
  head(2, 'Laboratory experiments');
  say('*E at the machine in the Laboratory runs it and shows one card, drawn from this deck. A success comes out clean and gilt-framed, a dud scorched and cracked. Each card: its heading, title, win rate on a meter from ' +
    `${d.ui.lab[0]?.scale.join(' to ')} (even in the middle), what it was measured against, what the change was, and a stamp.*`);
  for (const [label, pass] of [['Successes', true], ['Duds', false]]) {
    const cards = d.ui.lab.filter(c => c.pass === pass);
    head(3, `${label} (${cards.length})`);
    for (const c of cards) {
      head(4, keep(c.title));
      say(`**${keep(c.head)}** · stamp **${keep(c.stamp)}** · **${c.rate}** ${keep(c.vs)}`, '', keep(c.text));
    }
  }

  // ------------------------------------------------ the rest
  head(2, 'Other text');
  say('*Every other string in `src/` that looks like words and isn\'t already above (sections above hold their own files\' leftovers). ' +
    'Each row gives the line, the words (several on one line of code are split by " / "), and that line of code, which says when they show.*');
  say(SLOT(null));

  // The source's leftovers: written into the slots, once the rest of the document is known.
  // Coverage is judged against the game's own strings gathered above (`atoms`), not this document's prose.
  const shown = [...atoms];
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /**
   * Whether the document already shows these words: a short string exactly, a long one as a phrase in something
   * shown, and a template as the whole of something shown, its {expressions} matching anything.
   */
  const covered = (t, piece) => {
    if (atoms.has(t)) return true;
    const runs = t.split(/\{[^}]*\}/);
    if (runs.length > 1) {
      if (!runs.some(s => /[A-Za-z]{2}/.test(s))) return true;
      const body = runs.map(reEsc).join('[\\s\\S]*?'), re = new RegExp(piece ? body : `^${body}$`);
      return shown.some(s => re.test(s));
    }
    // A single word must be shown as it is, unless it is a piece of a JSX sentence.
    if (!piece && !/\s/.test(t)) return false;
    const re = new RegExp(`(^|[^A-Za-z])${reEsc(t)}($|[^A-Za-z])`);
    return shown.some(s => re.test(s));
  };
  const table = (g, level) => {
    // A row is a line of code: shown whole when any of its words are missing above.
    const items = g.items.filter(i => i.texts.some(t => !covered(t, i.jsx.has(t))));
    if (!items.length) return [];
    return ['', `${'#'.repeat(level)} ${g.file}`, '', '| Line | Text | Code |', '| --- | --- | --- |',
      ...items.map(i => `| ${i.line} | ${cell(i.texts.join(' / '))} | ${cell(code(i.code.length > 160 ? i.code.slice(0, 157) + '…' : i.code))} |`)];
  };
  return out.flatMap(l => {
    if (!l.startsWith('\u0000')) return [l];
    const { files, title } = slots[Number(l.slice(1))];
    if (!files) return scans.filter(g => !claimed.has(g.file)).flatMap(g => table(g, 3));
    const body = scans.filter(g => files.includes(g.file)).flatMap(g => table(g, 5));
    return body.length ? ['', `#### ${title}`, '', '*From the source: words not shown elsewhere in this document, by file, line and code.*', ...body] : [];
  }).join('\n') + '\n';
}

// ---------------------------------------------------------------- main

const scans = scanSources();
const server = await startServer();
try {
  console.log('reading the game at', server.url);
  const data = await readGame(server.url);
  if (process.env.JSON) fs.writeFileSync(process.env.JSON, JSON.stringify(data, null, 1));
  fs.writeFileSync(OUT, render(data, scans));
  console.log('wrote', rel(OUT));
} finally {
  await server.close();
}
