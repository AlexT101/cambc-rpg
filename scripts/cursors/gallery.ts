// The cursor gallery (/scripts/cursors/, dev server only): each cursor zoomed with its pixel grid and hotspot, at true
// size over the game's grounds and panels, and its checks; the page uses the cursors, so hovering tries them.
import { CURSORS, audit, deviceScale, installCursor, onRatio, paint, spriteSize, type Look } from '../../src/ui/cursor';

installCursor();

const css = `
:root { --void: #0d0e12; --gold: #c9a86a; --gold-dim: #7d6741; --ink: #ece6d6; }
body { margin: 0; background: var(--void); color: var(--ink); font-family: 'Cormorant Garamond', Georgia, serif; font-size: 18px;
  cursor: var(--cursor-default, default); }
h1, h2 { font-family: 'Silkscreen', ui-monospace, monospace; font-weight: 400; letter-spacing: 0.06em; color: var(--gold); }
h1 { font-size: 22px; margin: 28px 32px 4px; }
h2 { font-size: 15px; margin: 0 0 10px; }
.info { margin: 0 32px 20px; opacity: 0.75; font-family: 'Silkscreen', monospace; font-size: 11px; }
.grid { display: flex; flex-wrap: wrap; gap: 20px; padding: 0 32px 32px; }
.card { border: 1px solid var(--gold-dim); background: rgba(14, 15, 20, 0.92); padding: 16px 18px; }
.zoom { display: block; image-rendering: pixelated; }
.label { font-family: 'Silkscreen', monospace; font-size: 10px; line-height: 1.7; margin-top: 6px; max-width: 340px; }
.strip { display: flex; margin-top: 12px; border: 1px solid #2a2b33; }
.tile { position: relative; width: 56px; height: 56px; }
.tile canvas { position: absolute; left: 14px; top: 12px; image-rendering: pixelated; }
.btn { font-family: 'Silkscreen', monospace; font-size: 13px; letter-spacing: 0.06em; color: var(--gold); background: none;
  border: 1px solid var(--gold); padding: 8px 14px; margin-top: 12px; cursor: var(--cursor-pointer, pointer); }
.target { margin-top: 12px; height: 56px; border: 1px dashed #8a6a3a; display: grid; place-items: center;
  font-family: 'Silkscreen', monospace; font-size: 11px; color: var(--gold-dim); cursor: var(--cursor-attack, crosshair); }
.ok { color: #8fd18b; } .bad { color: #ff7a6b; }
`;
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));

const ZOOM = 14;

/** The sprite at ZOOM screen pixels per art pixel, over a checker, with its grid and a red mark at the hotspot. */
function zoomed(look: Look) {
  const { w, h } = spriteSize(look.sprite), dpr = window.devicePixelRatio || 1, z = Math.round(ZOOM * dpr);
  const c = document.createElement('canvas');
  c.width = (w + 2) * z; c.height = (h + 2) * z;
  c.style.width = `${c.width / dpr}px`; c.style.height = `${c.height / dpr}px`;
  c.className = 'zoom';
  const g = c.getContext('2d')!;
  for (let y = 0; y < h + 2; y++) for (let x = 0; x < w + 2; x++) {
    g.fillStyle = (x + y) % 2 ? '#3a3c46' : '#4a4c57';
    g.fillRect(x * z, y * z, z, z);
  }
  g.drawImage(paint(look, z), z, z);
  g.fillStyle = 'rgba(255,255,255,0.08)';
  for (let x = 0; x <= w; x++) g.fillRect(z + x * z, z, 1, h * z);
  for (let y = 0; y <= h; y++) g.fillRect(z, z + y * z, w * z, 1);
  const hx = z + look.sprite.hot[0] * z, hy = z + look.sprite.hot[1] * z;
  g.fillStyle = '#ff3b30';
  g.fillRect(hx - 3 * dpr, hy - dpr / 2, 6 * dpr, dpr); g.fillRect(hx - dpr / 2, hy - 3 * dpr, dpr, 6 * dpr);
  return c;
}

/** The sprite at the size the cursor shows, painted at whole device pixels as the cursor is. */
function actual(look: Look) {
  const dpr = window.devicePixelRatio || 1, c = paint(look, deviceScale(look.sprite, dpr));
  c.style.width = `${c.width / dpr}px`; c.style.height = `${c.height / dpr}px`;
  return c;
}

const BACKGROUNDS = [
  'background: #0d0e12',
  'background: rgba(14,15,20,0.92); box-shadow: inset 0 0 0 2px #7d6741',
  'background: url(/baked/ground-0259fd68.webp) 30% 40% / 600px',
  'background: url(/baked/ground-ec8d721c.webp) 60% 50% / 600px',
  'background: url(/baked/ground-504d77b2.webp) 50% 50% / 600px',
  'background: #c9a86a',
  'background: #ece6d6',
];

function checks(look: Look) {
  const a = audit(look), { w, h } = spriteSize(look.sprite);
  const bad = a.asymmetry + a.gaps + a.doubled + a.strays + a.specks + a.malformed.length;
  const parts = [`${w}x${h}`, look.sprite.mirror ? `mirror ${a.asymmetry}` : 'no mirror',
    `gaps ${a.gaps}`, `doubled ${a.doubled}`, `strays ${a.strays}`, `specks ${a.specks}`, ...a.malformed];
  return `<div class="${bad ? 'bad' : 'ok'}">${parts.join(' · ')}</div>`;
}

function card(title: string, look: Look, extra = '') {
  const el = document.createElement('section');
  el.className = 'card';
  onRatio(dpr => {
    el.innerHTML = `<h2>${title}</h2>`;
    el.append(zoomed(look));
    el.insertAdjacentHTML('beforeend', `<div class="label">${deviceScale(look.sprite, dpr)} device px per art px at ratio ${dpr}${checks(look)}</div>`);
    const strip = document.createElement('div');
    strip.className = 'strip';
    strip.append(...BACKGROUNDS.map(bg => {
      const t = document.createElement('div');
      t.className = 'tile';
      t.setAttribute('style', bg);
      t.append(actual(look));
      return t;
    }));
    el.append(strip);
    el.insertAdjacentHTML('beforeend', extra);
  });
  return el;
}

document.body.insertAdjacentHTML('beforeend', `<h1>Cursors</h1><div class="info"></div>`);
const info = document.querySelector<HTMLElement>('.info')!;
onRatio(dpr => { info.textContent = `devicePixelRatio ${dpr} · this page uses the cursors: hover the button and the target to try them`; });
const grid = document.createElement('div');
grid.className = 'grid';
grid.append(
  card('Default', CURSORS.default),
  card('Pointer', CURSORS.pointer, '<button class="btn">Hover Me</button>'),
  card('Attack', CURSORS.attack, '<div class="target">a camp in range</div>'),
);
document.body.append(grid);


