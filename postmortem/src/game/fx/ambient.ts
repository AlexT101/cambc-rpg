import { Container, type Sprite, type Texture } from 'pixi.js';
import { B } from '../foliage';
import { valueNoise } from '../noise';
import { AUTUMN, BARREN, LAVENDER, MEADOW, RIFT, SLATE, SNOW, type Theme } from '../themes';
import type { FxFrame, FxHost, FxModule } from './index';
import { pixelTexture, PX, setPixel, snap, stepped } from './pixel';
import { packTextures } from '../sheet';
import { cut, SpritePool } from './pool';

type Kind = 'firefly' | 'pollen' | 'dust' | 'leaf' | 'snow' | 'petal' | 'drizzle';
const KINDS: Kind[] = ['firefly', 'pollen', 'dust', 'leaf', 'snow', 'petal', 'drizzle'];
/** How fast each falls, in tiles a second. */
const FALL: Record<Kind, number> = { firefly: 0, pollen: 0, dust: 0, leaf: 0.5, petal: 0.4, snow: 0.7, drizzle: 9 };

interface Spec {
  /** Spawns per tile of view per second. */
  rate: number;
  life: [number, number];
  /** Only over land. */
  land?: boolean;
  textures: Texture[];
  /** Blend additively, as a light. */
  glow?: boolean;
  /** Weather: falls in front of the fog too, as it is in the air between the eye and the ground. */
  weather?: boolean;
}

/** What drifts over each theme: its own palette's colours, so nothing reads as a different place. */
const THEME_KINDS = new Map<Theme, Kind[]>([
  [MEADOW, ['firefly', 'pollen']], [RIFT, ['firefly', 'pollen']], [BARREN, ['dust']], [AUTUMN, ['leaf']],
  [SNOW, ['snow']], [LAVENDER, ['petal', 'firefly']], [SLATE, ['drizzle']],
]);

interface Mote { kind: Kind; s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number; seed: number; frames: Texture[] }

/** A one- or two-pixel speck or a leaf in three turns (flat, tilted, edge-on). */
function specks(colors: number[]): Texture[] { return colors.map(c => pixelTexture(1, 1, img => setPixel(img, 0, 0, c))); }
function leaves(colors: number[]): Texture[][] {
  return colors.map(c => [
    pixelTexture(2, 1, img => { setPixel(img, 0, 0, c); setPixel(img, 1, 0, c); }),
    pixelTexture(2, 2, img => { setPixel(img, 0, 0, c); setPixel(img, 1, 1, c); }),
    pixelTexture(1, 2, img => { setPixel(img, 0, 0, c); setPixel(img, 0, 1, c); }),
    pixelTexture(2, 2, img => { setPixel(img, 1, 0, c); setPixel(img, 0, 1, c); }),
  ]);
}

/**
 * Ambient life suited to each island's theme, on the art's pixel grid: fireflies and pollen over the meadow, dust
 * blown across the barren island, leaves in autumn, snow, lilac petals, a fine drizzle over slate. The wind that
 * carries them is the grass's: its gusts roll across the island at the same pace and place.
 */
export function ambient(host: FxHost): FxModule {
  const layer = new Container(), weather = new Container();
  host.layers.over.addChild(layer);
  host.layers.top.addChild(weather);
  // A lit core in a small diamond of its own light (blended additively).
  const firefly = pixelTexture(5, 5, img => {
    for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) {
      const d = Math.abs(x - 2) + Math.abs(y - 2);
      if (d === 0) setPixel(img, x, y, 0xfff6c8);
      else if (d === 1) setPixel(img, x, y, 0xb59c3c);
      else if (d === 2) setPixel(img, x, y, 0x3e3412);
    }
  });
  // Autumn's reds and its dark shade read against its orange grass.
  let leafSets = leaves([AUTUMN.bushTintMin, AUTUMN.palette.shade, AUTUMN.palette.flowerA, 0x9c2a1c, AUTUMN.palette.highlight]);
  let petalSets = leaves([0xecd3ef, 0xdab7de, LAVENDER.bushTintMax]);
  const drop = pixelTexture(1, 4, img => { setPixel(img, 0, 0, 0x7191ae, 140); setPixel(img, 0, 1, 0xb2cce3, 200); setPixel(img, 0, 2, 0xe2ecf5, 230); setPixel(img, 0, 3, 0xf4f8fb, 255); });
  const flake2 = pixelTexture(2, 2, img => { for (let i = 0; i < 4; i++) setPixel(img, i & 1, i >> 1, 0xffffff, i === 0 ? 255 : 150); });
  const specs: Record<Kind, Spec> = {
    firefly: { rate: 0.01, life: [4, 8], land: true, textures: [firefly], glow: true },
    pollen: { rate: 0.012, life: [5, 9], textures: specks([0xe6e8b8, 0xd9cc8c, 0xc9d6a0]) },
    dust: { rate: 0.022, life: [3, 6], textures: specks([0xe7d295, 0xf1e3b0, 0x9b8058]) },
    leaf: { rate: 0.022, life: [5, 8], textures: [], weather: true },
    snow: { rate: 0.075, life: [5, 8], textures: [...specks([0xffffff, 0xeef3f8, 0xdfe8f0]), flake2, flake2], weather: true },
    petal: { rate: 0.01, life: [5, 8], textures: [], weather: true },
    drizzle: { rate: 0.1, life: [0.8, 1.2], textures: [drop], weather: true },
  };
  // Every mote's textures on one sheet, so the motes batch together and a leaf turning never rebuilds its layer.
  {
    const all = Object.values(specs), [l, p, ...t] = packTextures([leafSets, petalSets, ...all.map(a => a.textures)]);
    leafSets = l as Texture[][];
    petalSets = p as Texture[][];
    all.forEach((a, i) => { a.textures = t[i] as Texture[]; });
  }
  const motes: Mote[] = [];
  // Every texture is on the one sheet, so a pool needs only its own layer and blend.
  const pools = { lit: new SpritePool(layer, 'add'), low: new SpritePool(layer), weather: new SpritePool(weather) };
  const poolOf = (spec: Spec) => (spec.weather ? pools.weather : spec.glow ? pools.lit : pools.low);
  const carry = new Map<Kind, number>();

  /** The grass's gust (see Foliage.update): 1 in calm air, up to 3.2 in a gust. */
  const gust = (x: number, y: number, t: number) => 1 + 2.2 * Math.pow(Math.max(0, Math.sin(t * 0.55 - (x + y * 0.6) / (B * 9))), 4);

  const spawn = (kind: Kind, f: FxFrame) => {
    const v = f.view, spec = specs[kind];
    // Falling things start above the view, so they drift into it rather than appear.
    const falls = kind === 'leaf' || kind === 'snow' || kind === 'petal' || kind === 'drizzle';
    const x = v.x0 + Math.random() * (v.x1 - v.x0), y = v.y0 - (falls ? B * 2 : 0) + Math.random() * (v.y1 - v.y0);
    const island = host.world.islandAt(x / B, y / B);
    if (!island || !THEME_KINDS.get(island.theme)?.includes(kind)) return;
    if (spec.land && !host.world.isLand(Math.floor(x / B), Math.floor(y / B))) return;
    const frames = kind === 'leaf' ? leafSets[Math.floor(Math.random() * leafSets.length)]
      : kind === 'petal' ? petalSets[Math.floor(Math.random() * petalSets.length)]
      : [spec.textures[Math.floor(Math.random() * spec.textures.length)]];
    const s = poolOf(spec).take(frames[0]);
    s.anchor.set(0.5);
    s.scale.set(PX);
    s.alpha = 0;
    const a = spec.life[0], b = spec.life[1];
    motes.push({ kind, s, x, y, vx: kind === 'drizzle' ? -1.2 * B : 0, vy: FALL[kind] * B, age: 0, life: a + Math.random() * (b - a), seed: Math.random() * 100, frames });
  };

  return {
    update(f: FxFrame) {
      const v = f.view, area = ((v.x1 - v.x0) * (v.y1 - v.y0)) / (B * B), t = f.time;
      for (const kind of KINDS) {
        const want = specs[kind].rate * area * f.dt + (carry.get(kind) ?? 0);
        const n = Math.floor(want);
        carry.set(kind, want - n);
        for (let i = 0; i < n; i++) spawn(kind, f);
      }
      for (let i = motes.length - 1; i >= 0; i--) {
        const m = motes[i];
        m.age += f.dt;
        const g = gust(m.x, m.y, t), k = m.seed;
        let alpha = 1;
        switch (m.kind) {
          case 'firefly': {
            // Wanders on slow noise and blinks: a few seconds lit, then dark.
            m.x += (valueNoise(t * 0.4, k, 3) - 0.5) * B * 0.9 * f.dt;
            m.y += (valueNoise(t * 0.4, k + 50, 4) - 0.5) * B * 0.7 * f.dt;
            const cycle = (m.age * 0.45 + k) % 1;
            alpha = cycle < 0.6 ? stepped(Math.sin((cycle / 0.6) * Math.PI) * 1.4, 3) : 0;
            break;
          }
          case 'pollen':
          case 'dust': {
            const wind = m.kind === 'dust' ? 0.5 : 0.18;
            m.x += (wind * g + (valueNoise(t * 0.7, k, 5) - 0.5) * 0.3) * B * f.dt;
            m.y += ((valueNoise(t * 0.6, k + 9, 6) - 0.55) * 0.25) * B * f.dt;
            alpha = (m.kind === 'dust' ? 0.75 : 0.6) * Math.min(1, m.age * 2, (m.life - m.age) * 2);
            break;
          }
          case 'leaf':
          case 'petal':
          case 'snow': {
            // A pendulum sway on the way down, pushed along by the gusts.
            const sway = Math.sin(m.age * (m.kind === 'snow' ? 1.6 : 2.4) + k);
            m.x += (sway * (m.kind === 'snow' ? 0.25 : 0.6) + 0.15 * g) * B * f.dt;
            m.y += m.vy * (m.kind === 'snow' ? 1 : 0.7 + 0.3 * Math.abs(sway)) * f.dt;
            if (m.frames.length > 1) m.s.texture = m.frames[Math.floor((sway + 1) * 1.99) % m.frames.length];
            alpha = Math.min(1, m.age * 3, (m.life - m.age) * 2);
            break;
          }
          case 'drizzle':
            m.x += m.vx * f.dt;
            m.y += m.vy * f.dt;
            alpha = 0.55 * Math.min(1, (m.life - m.age) * 6);
            break;
        }
        m.s.position.set(snap(m.x), snap(m.y));
        m.s.alpha = stepped(alpha, 3);
        if (m.age >= m.life || m.x < v.x0 - B * 3 || m.x > v.x1 + B * 3 || m.y > v.y1 + B * 3) { poolOf(specs[m.kind]).give(m.s); cut(motes, i); }
      }
      pools.lit.tick(f.dt);
      pools.low.tick(f.dt);
      pools.weather.tick(f.dt);
    },
  };
}
