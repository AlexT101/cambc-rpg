import { Container, GlProgram, Mesh, MeshGeometry, Shader, Sprite, Texture, UniformGroup } from 'pixi.js';
import { B } from '../foliage';
import { rng } from '../noise';
import { canvasTexture, Raster } from '../pixelart';
import { packTextures } from '../sheet';
import type { Entity, Point } from '../world';
import type { ViewRect } from './index';
import { FINS, G, KG, KOI, LEAVES, paintPond, skin, SKIN_H, SKIN_W, TRUNK, type PondPaint } from './pond-art';
import { SHADE } from './pond-stones';

/**
 * The koi pond on the west crescent, by Fish's isle: a quiet place to stop on the way, late in the afternoon.
 *
 * The still art (`pond-art.ts`) is drawn on the ground's grid; over it, one shader draws what moves, each on its own
 * grid and every shape pixel-stepped, its timing smooth: koi gliding under the surface at the characters' grid, rings
 * of ripples where a koi mouths the surface or the player's step meets the shore, maple leaves adrift, caustics
 * wavering over the shelf, the bank's reflection trembling and now and then a glint of the sun. The koi swim in the
 * water, not over it: each at a depth that drifts slowly as it goes, held up by the floor in the shallows. Deeper,
 * the water veils it, greying its colours and taking its outline, its edges breaking up into the water and its rows
 * bent a pixel by the surface; near the surface it shows its full colours, crisp and outlined. In the clear shallows
 * a koi casts a faint, soft shadow almost under it. Everything on the surface (caustics' light, ripples, wavelets,
 * glints, leaves and lily pads) is drawn over the koi, so they pass under it. Reeds stand in the shallows with the
 * sprites, swaying a little.
 *
 * Eight koi, each a variety and a size of its own. They cruise slowly to places in the water, turning lazily and
 * bending into their turns, glide with their tails still, rest sculling with their fins, and now and then rise to
 * the surface and sink back. Stand still by the shore and the nearest few come over and mouth at the surface, as koi
 * do at anyone by their pond, until the player walks off. Everything is drawn from the pond's own seeded draws, so it
 * plays the same in every run and takes nothing from the game's.
 */

/** World pixels to an art pixel: the ground's grid and the characters'. */
const GP = B / G, KP = B / KG;
/** How many koi, ripples and leaves the shader holds. */
const NK = KOI.length, NR = 8, NL = 6;
/** Where along a koi (snout 0, tail 1) it turns about: its position is this point of its spine. */
const PIVOT = 0.36;
/**
 * Seconds after which the shader's clock starts again from 0, so its seconds stay few enough for 32-bit floats: game
 * seconds sent as they are lose their fraction as a session goes on, and the water's waves step. Every rate the shader
 * runs at is a whole number of hundredths of a radian a second, so each wave is back where it was then and the restart
 * shows nowhere.
 */
const CLOCK_WRAP = 200 * Math.PI;

const hex = (c: number) => `vec3(${(((c >> 16) & 255) / 255).toFixed(4)}, ${(((c >> 8) & 255) / 255).toFixed(4)}, ${((c & 255) / 255).toFixed(4)})`;

const VERTEX = `in vec2 aPosition;
out vec2 vWorld;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main(void) {
  vec3 screen = uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0);
  vWorld = aPosition;
  gl_Position = vec4((uProjectionMatrix * screen).xy, 0.0, 1.0);
}`;

const FRAGMENT = `in vec2 vWorld;
out vec4 finalColor;
uniform sampler2D uBase;
uniform sampler2D uInfo;
uniform sampler2D uOver;
uniform sampler2D uSkin;
uniform vec4 uSize;
uniform vec4 uClock;
uniform vec4 uKoiA[${NK}];
uniform vec4 uKoiB[${NK}];
uniform vec4 uKoiC[${NK}];
uniform vec4 uKoiD[${NK}];
uniform vec4 uRipple[${NR}];
uniform vec4 uLeaf[${NL}];

const vec3 SUN = vec3(-0.5913, 0.4730, 0.5913);

float hash2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

/**
 * A koi's trunk's half width at a point along it (snout 0), its widest W: a blunt, rounded head, broadest just
 * behind it, a full body tapering late to the tail's root.
 */
float girth(float u, float W) {
  if (u < 0.22) { float a = (0.22 - u) / 0.22; return W * sqrt(max(0.0, 1.0 - pow(a, 2.6))); }
  if (u < 0.34) return W;
  return W * (1.0 - 0.64 * pow((u - 0.34) / ${(TRUNK - 0.34).toFixed(2)}, 1.7));
}

/** How far the spine stands off its line at a point along it: bent into the turn, and a wave down the rear half. */
float spine(vec4 K, float u, float L) {
  float e = max(u - 0.34, 0.0) / 0.66;
  return L * (K.y * e * e * sin(K.x - 5.0 * u) + K.z * (u - ${PIVOT.toFixed(2)}) * (u - ${PIVOT.toFixed(2)}));
}

/**
 * Where a koi (its uKoiA and uKoiB, and its fins' sweep) covers p (its art pixels): 0 nowhere, 1 trunk, 2 a pectoral
 * fin, 3 the tail; \`at\` is the trunk's place (along 0..1, across -1..1), the fin's (out from its root 0..1, across) or
 * the tail's (out from its root 0..1, across -1..1).
 */
float koiAt(vec4 A, vec4 K, float sweep, vec2 p, out vec2 at) {
  float L = A.w;
  vec2 q = p - A.xy;
  at = vec2(0.0);
  if (L <= 0.0 || dot(q, q) > L * L * 0.62) return 0.0;
  vec2 dir = vec2(cos(A.z), sin(A.z));
  float t = dot(q, dir), b = dot(q, vec2(-dir.y, dir.x));
  float u = ${PIVOT.toFixed(2)} - t / L;
  if (u < 0.0 || u > 1.1) return 0.0;
  float W = 0.16 * L;
  float v = b - spine(K, u, L), w = girth(u, W);
  if (u <= ${TRUNK.toFixed(2)} && abs(v) < w) { at = vec2(u / ${TRUNK.toFixed(2)}, v / w); return 1.0; }
  // The pectoral fins: round paddles from the trunk's sides behind the head, flared out by the sweep.
  float u0 = 0.24, w0 = girth(u0, W), FL = 0.22 * L, FW = 0.1 * L;
  for (int k = 0; k < 2; k++) {
    float side = k == 0 ? -1.0 : 1.0;
    vec2 rel = vec2((u - u0) * L, b - spine(K, u0, L) - side * w0 * 0.8);
    vec2 fd = vec2(cos(sweep), side * sin(sweep));
    float fa = dot(rel, fd), fb = dot(rel, vec2(-fd.y, fd.x));
    float h = fa / FL;
    if (h > 0.0 && h < 1.0 && abs(fb) < FW * pow(h, 0.4) * sqrt(1.0 - h * h)) { at = vec2(h, fb / FW); return 2.0; }
  }
  // The tail: a soft, broad fan from the trunk's root, its end just notched.
  float r0 = ${TRUNK.toFixed(2)} - 0.03;
  if (u > r0) {
    float f = clamp((u - r0) / 0.27, 0.0, 1.0), tw = W * (0.3 + 1.0 * pow(f, 0.45));
    float s = abs(v) / tw;
    if (s < 1.0 && u < r0 + 0.27 - 0.015 * (1.0 - s * s) - 0.07 * pow(s, 4.0)) { at = vec2(f, v / tw); return 3.0; }
  }
  return 0.0;
}

void main(void) {
  vec2 g = floor(vWorld / ${GP.toFixed(4)});
  vec2 guv = (g + 0.5) / uSize.xy;
  vec4 base = texture(uBase, guv);
  // Clear but where a stone on the ground casts its shadow (alpha under a half).
  if (base.a < 0.5) { finalColor = base.a > 0.05 ? vec4(${hex(SHADE)} * base.a, base.a) : vec4(0.0); return; }
  vec3 c = base.rgb;
  vec4 info = texture(uInfo, guv);
  if (info.r > 0.0) {
    float time = uClock.x;
    float flags = floor(info.g * 255.0 + 0.5);
    bool shade = mod(flags, 2.0) > 0.5, mirror = flags > 1.5;
    float depth = (info.r * 255.0 - 1.0) / 254.0 * 60.0;
    // The bank's reflection trembles: a column either way, now and then.
    if (mirror) {
      float wob = floor(sin(time * 1.3 + g.y * 1.9) * 1.3 + 0.5);
      vec2 o = (g + vec2(clamp(wob, -1.0, 1.0), 0.0) + 0.5) / uSize.xy;
      if (texture(uInfo, o).g * 255.0 > 1.5) c = texture(uBase, o).rgb;
    }
    // Caustics wavering over the shelf's floor, and over the koi swimming high enough to catch them.
    float t = time * 0.5;
    float caustic = sin(g.x * 0.55 + t + 2.0 * sin(g.y * 0.38 + t * 0.7)) + sin(g.y * 0.7 - t * 0.8 + 2.0 * sin(g.x * 0.33 - t * 0.6));
    if (!shade && depth > 2.5 && depth < 11.0 && caustic > 1.62) c = mix(c, ${hex(0xb8b27a)}, 0.14);
    vec3 water = c;
    vec2 k = floor(vWorld / ${KP.toFixed(4)}) + 0.5;
    vec2 at;
    // A koi's shadow on the floor where the shallows are clear enough to show it: faint, soft-edged, almost under it.
    if (depth < 16.0) {
      float fade = 0.2 * (1.0 - depth / 16.0);
      for (int i = 0; i < ${NK}; i++) {
        vec2 drop = vec2(0.8, -0.6) * (0.6 + 1.6 * uKoiB[i].w);
        if (koiAt(uKoiA[i], uKoiB[i], uKoiD[i].w, k - drop, at) == 1.0 && (abs(at.y) < 0.6 || mod(k.x + k.y, 2.0) > 0.5)) { c = mix(water, ${hex(0x06141a)}, fade); break; }
      }
    }
    // The surface bends the light from below: a deeper koi's rows shift a pixel either way, now and then.
    float bend = sin(k.y * 0.45 + time * 1.7) + 0.6 * sin(k.y * 0.21 - time * 1.1 + k.x * 0.04);
    // The water's own colour over a koi beneath it: the floor's, and the deep's blue-green.
    vec3 veil = mix(water, ${hex(0x1d4a4c)}, 0.55);
    // The koi, deepest first. A koi near the surface shows its full colours, crisp and outlined; deeper, the water
    // takes its colour and contrast, its outline goes and its edges break up into the water.
    for (int i = 0; i < ${NK}; i++) {
      float dk = uKoiB[i].w;
      vec2 kp = k + vec2(floor(bend * 0.45 * smoothstep(0.25, 0.9, dk) + 0.5), 0.0);
      float part = koiAt(uKoiA[i], uKoiB[i], uKoiD[i].w, kp, at);
      if (part == 0.0) continue;
      bool rim = part == 1.0 ? abs(at.y) > 0.72 : part == 2.0 ? abs(at.y) > 0.55 || at.x > 0.75 : abs(at.y) > 0.7 || at.x > 0.8;
      if (rim && dk > 0.5 && mod(k.x + k.y, 2.0) > 0.5) continue;
      vec4 C = uKoiC[i], D = uKoiD[i];
      vec3 col;
      if (part == 1.0) {
        float sx = (floor(at.x * ${SKIN_W}.0) + 0.5) / ${SKIN_W}.0;
        float sy = (C.w * ${SKIN_H}.0 + floor(clamp(at.y * 0.5 + 0.5, 0.0, 0.999) * ${SKIN_H}.0) + 0.5) / uClock.y;
        vec3 skin = texture(uSkin, vec2(sx, sy)).rgb;
        float dir = uKoiA[i].z;
        vec2 side = vec2(-sin(dir), cos(dir)) * at.y;
        float lam = dot(vec3(side, sqrt(max(0.0, 1.0 - at.y * at.y))), SUN);
        float tone = lam > 0.78 ? (D.z > 0.5 ? 1.25 : 1.1) : lam > 0.42 ? 1.0 : 0.8;
        // Its outline darker all round, the shaded side most, so a koi over another reads as two: only while it is
        // near enough the surface to be seen sharp.
        if (abs(at.y) > 0.8 && dk < 0.45) tone = min(tone, lam < 0.42 ? 0.62 : 0.84);
        col = min(skin * tone, vec3(1.0));
      } else if (part == 2.0) {
        // A black root to the fin, for the varieties that have one (motoguro).
        vec3 fin = D.x > 0.0 && at.x < 0.4 ? ${hex(0x24232a)} : C.rgb;
        col = mix(c, fin, 0.85 - 0.35 * dk);
      } else {
        col = mix(c, C.rgb, 0.9 - 0.3 * at.x - 0.3 * dk);
      }
      // Under the water: its colours greyed and veiled, more the deeper it swims; none at the surface.
      // Its light lost as well as its colour, so a white koi deep down is no brighter than the water's light.
      float lum = dot(col, vec3(0.3, 0.59, 0.11));
      col = mix(col, vec3(lum), 0.45 * dk) * (1.0 - 0.3 * dk);
      c = mix(col, veil, 0.86 * smoothstep(0.04, 1.0, dk));
      // The caustics' light falls on its back too, near the surface, over the shelf where they play.
      if (!shade && caustic > 1.62 && dk < 0.6 && depth < 16.0) c = mix(c, ${hex(0xd8d2a0)}, 0.1);
    }
    // Ripples: a bright crest, a darker trough inside it.
    for (int i = 0; i < ${NR}; i++) {
      vec4 R = uRipple[i];
      if (R.w <= 0.0) continue;
      float d = length((k - R.xy) * vec2(1.0, 1.0 / 0.72));
      if (abs(d - R.z) < 0.55) c = mix(c, ${hex(0xcfe6df)}, R.w * 0.7);
      else if (R.z > 2.5 && abs(d - R.z + 1.3) < 0.5) c = mix(c, c * 0.72, R.w * 0.6);
    }
    // Leaves adrift, on the ground's grid.
    for (int i = 0; i < ${NL}; i++) {
      vec4 F = uLeaf[i];
      if (F.w < 0.0) continue;
      vec2 q = g + 0.5 - F.xy, r = vec2(cos(F.z), sin(F.z));
      float a = dot(q, r), b = dot(q, vec2(-r.y, r.x));
      if ((a * a) / 6.5 + (b * b) / 1.7 < 1.0) {
        vec3 leaf = F.w < 0.5 ? ${hex(LEAVES[0])} : F.w < 1.5 ? ${hex(LEAVES[1])} : F.w < 2.5 ? ${hex(LEAVES[2])} : ${hex(LEAVES[3])};
        c = b > 0.35 ? leaf * 0.78 : leaf;
      }
    }
    // Wavelets: short pale dashes on open water, each swelling and fading on a slow beat of its own.
    if (!shade && !mirror && depth > 7.0) {
      vec2 cell = floor(g / vec2(14.0, 9.0));
      float h = hash2(cell + 19.7);
      vec2 spot = cell * vec2(14.0, 9.0) + floor(vec2(hash2(cell + 1.3) * 9.0, hash2(cell + 5.9) * 8.0));
      // Its rate in whole hundredths as well, one of 18 (see CLOCK_WRAP).
      float beat = sin(time * (0.22 + floor(h * 18.0) * 0.01) + h * 30.0);
      if (h < 0.7 && g.y == spot.y && g.x >= spot.x && g.x < spot.x + 3.0 + floor(h * 4.0)) c = mix(c, ${hex(0x9cc7c0)}, 0.2 * max(beat, 0.0) * max(beat, 0.0));
    }
    // A glint of the sun, now and then, on open water.
    if (!shade && !mirror && depth > 8.0) {
      vec2 cell = floor(g / vec2(19.0, 13.0));
      float h = hash2(cell);
      if (h < 0.22) {
        vec2 spot = cell * vec2(19.0, 13.0) + floor(vec2(hash2(cell + 7.1) * 17.0, hash2(cell + 3.3) * 12.0));
        float glint = pow(max(0.0, sin(time * 0.31 + h * 60.0)), 80.0);
        if (g.y == spot.y && (g.x == spot.x || g.x == spot.x + 1.0)) c = mix(c, ${hex(0xf4f8e8)}, glint * 0.85);
      }
    }
    vec4 over = texture(uOver, k / uSize.zw);
    if (over.a > 0.5) c = over.rgb;
  }
  finalColor = vec4(c, 1.0);
}`;

/** The canvas of an ImageData, as a nearest-sampled texture. */
function imageTexture(img: ImageData): Texture {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d')!.putImageData(img, 0, 0);
  return canvasTexture(c);
}

interface Koi {
  /** Its pivot, in the characters' art pixels from the footprint's corner; heading (radians, y down) and speed (px/s). */
  x: number; y: number; heading: number; speed: number; turn: number;
  length: number; skin: number;
  mode: 'swim' | 'glide' | 'rest' | 'rise' | 'come';
  until: number;
  target: Point;
  /** The tail's wave: phase and amplitude (share of its length). */
  phase: number; amp: number;
  /**
   * 0 at the surface, 1 deep; where it is heading; and how deep it is seen, its depth held up by the floor near the
   * shore, where the water is shallow.
   */
  depth: number; depthTo: number; seen: number;
  fin: number;
  /** When it next mouths the surface, in a rise. */
  kiss: number;
}

interface Ripple { x: number; y: number; t0: number; life: number; size: number; strength: number }
interface Leaf { x: number; y: number; angle: number; spin: number; colour: number }

let painted: { key: string; paint: PondPaint; base: Texture; info: Texture; over: Texture; skin: Texture; reeds: Texture[] } | undefined;

/** The pond: its water drawn on the ground, its reeds sorted with the sprites. */
export function koiPond(e: Entity): { body: Container; shadow: Container; props: Container[]; update(time: number, player: Point, view: ViewRect): void } {
  const pond = e.pond!, { shape } = pond;
  const key = `${shape.x0},${shape.y0},${shape.seed}`;
  if (!painted || painted.key !== key) {
    const paint = paintPond(pond);
    const skins = new Raster(SKIN_W, SKIN_H * NK);
    KOI.forEach((k, n) => skin(k).forEach((c, i) => skins.set(i % SKIN_W, n * SKIN_H + Math.floor(i / SKIN_W), c)));
    const reeds = packTextures(paint.reeds.map(r => r.raster.texture()));
    painted = { key, paint, base: imageTexture(paint.base), info: imageTexture(paint.info), over: imageTexture(paint.over), skin: skins.texture(), reeds };
  }
  const { paint } = painted, W = shape.w * B, H = shape.h * B;
  const ox = shape.x0 * B, oy = shape.y0 * B;

  const uniforms = new UniformGroup({
    uSize: { value: new Float32Array([paint.gw, paint.gh, paint.kw, paint.kh]), type: 'vec4<f32>' },
    uClock: { value: new Float32Array([0, SKIN_H * NK, 0, 0]), type: 'vec4<f32>' },
    uKoiA: { value: new Float32Array(4 * NK), type: 'vec4<f32>', size: NK },
    uKoiB: { value: new Float32Array(4 * NK), type: 'vec4<f32>', size: NK },
    uKoiC: { value: new Float32Array(4 * NK), type: 'vec4<f32>', size: NK },
    uKoiD: { value: new Float32Array(4 * NK), type: 'vec4<f32>', size: NK },
    uRipple: { value: new Float32Array(4 * NR), type: 'vec4<f32>', size: NR },
    uLeaf: { value: new Float32Array(4 * NL).fill(-1), type: 'vec4<f32>', size: NL },
  });
  const shader = new Shader({
    glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'koi-pond', preferredFragmentPrecision: 'highp' }),
    resources: { pondUniforms: uniforms, uBase: painted.base.source, uInfo: painted.info.source, uOver: painted.over.source, uSkin: painted.skin.source },
  });
  const geometry = new MeshGeometry({
    positions: new Float32Array([0, 0, W, 0, W, H, 0, H]), uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  });
  const mesh = new Mesh({ geometry, shader });
  const shadow = new Container();
  shadow.position.set(ox, oy);
  shadow.addChild(mesh);

  // Reeds, each its own sorted piece, rooted on the characters' grid.
  const props = paint.reeds.map((r, n) => {
    const s = new Sprite(painted!.reeds[n]);
    s.anchor.set(r.ax / r.raster.w, (r.raster.h - 1) / r.raster.h);
    s.scale.set(KP);
    s.position.set(ox + r.x * KP, oy + r.y * KP);
    s.zIndex = oy + (r.y + 1) * KP;
    return s;
  });
  const sway = props.map((_, n) => ({ speed: 0.18 + n * 0.05, offset: n * 2.1 }));

  // ---------------------------------------------------------------- the life in it
  const rand = rng(shape.seed * 977 + 11);
  const KW = paint.kw, KH = paint.kh;
  /** Clearance from the water's edge at a point in the characters' art pixels, in those pixels. */
  const clearAt = (x: number, y: number) => {
    const gx = Math.floor((x * G) / KG), gy = Math.floor((y * G) / KG);
    return gx >= 0 && gy >= 0 && gx < paint.gw && gy < paint.gh ? (paint.clear[gy * paint.gw + gx] * KG) / G : 0;
  };
  const open: Point[] = [];
  for (let y = 0; y < KH; y += 4) for (let x = 0; x < KW; x += 4) if (clearAt(x, y) > 12) open.push({ x, y });
  const somewhere = (room: number): Point => {
    for (let n = 0; n < 40; n++) {
      const p = open[Math.floor(rand() * open.length)];
      if (clearAt(p.x, p.y) > room) return { ...p };
    }
    return { ...open[Math.floor(rand() * open.length)] };
  };
  const koi: Koi[] = KOI.map((spec, n) => {
    const at = somewhere(spec.length * 0.5);
    return {
      x: at.x, y: at.y, heading: rand() * Math.PI * 2, speed: 0, turn: 0, length: spec.length, skin: n,
      mode: 'rest', until: rand() * 4, target: somewhere(spec.length * 0.5), phase: rand() * 6.3, amp: 0.02,
      depth: 0.3 + rand() * 0.4, depthTo: 0.3 + rand() * 0.4, seen: 0.3, fin: rand() * 6.3, kiss: 0,
    };
  });
  /** The koi deepest first, for the shader: sorted in place each frame. */
  const order = koi.slice(), deeper = (a: Koi, b: Koi) => b.seen - a.seen;
  const ripples: Ripple[] = [];
  const ripple = (x: number, y: number, time: number, size: number, strength: number) => {
    if (ripples.length >= NR) ripples.shift();
    ripples.push({ x, y, t0: time, life: 2.2 + size * 0.08, size, strength });
  };
  const leaves: Leaf[] = Array.from({ length: 5 }, (_, n) => {
    const p = somewhere(8);
    return { x: (p.x * G) / KG, y: (p.y * G) / KG, angle: rand() * 6.3, spin: (rand() - 0.5) * 0.08, colour: n % LEAVES.length };
  });

  const A = uniforms.uniforms.uKoiA as Float32Array, Bu = uniforms.uniforms.uKoiB as Float32Array;
  const Cu = uniforms.uniforms.uKoiC as Float32Array, D = uniforms.uniforms.uKoiD as Float32Array;
  const Ru = uniforms.uniforms.uRipple as Float32Array, Lu = uniforms.uniforms.uLeaf as Float32Array;
  const clock = uniforms.uniforms.uClock as Float32Array;

  /** The player's last tile and since when it has stood there; the spot koi gather at, while it stands by the water. */
  let last = { x: NaN, y: NaN }, stillSince = 0, feed: Point | null = null, lastTime = -1, nextBug = 4;
  /** The surface point nearest a world point, within `reach` of it (the characters' art pixels from the corner), or null. */
  const nearestWater = (wx: number, wy: number, reach: number, room = 1): Point | null => {
    const px = (wx - ox) / KP, py = (wy - oy) / KP;
    let best: Point | null = null, far = reach;
    for (let y = Math.floor(py - reach); y <= py + reach; y += 2) for (let x = Math.floor(px - reach); x <= px + reach; x += 2) {
      if (clearAt(x, y) < room) continue;
      const d = Math.hypot(x - px, y - py);
      if (d < far) { far = d; best = { x, y }; }
    }
    return best;
  };

  const step = (k: Koi, time: number, dt: number) => {
    const L = k.length;
    if (time >= k.until && k.mode !== 'come') {
      const roll = rand();
      if (k.mode === 'swim') { k.mode = roll < 0.55 ? 'glide' : roll < 0.8 ? 'rest' : 'rise'; }
      else if (k.mode === 'glide') k.mode = roll < 0.7 ? 'swim' : 'rest';
      else k.mode = 'swim';
      k.until = time + (k.mode === 'swim' ? 4 + rand() * 6 : k.mode === 'glide' ? 2 + rand() * 2.5 : k.mode === 'rest' ? 2.5 + rand() * 4 : 5 + rand() * 2);
      if (k.mode === 'swim') { k.target = somewhere(L * 0.45); k.depthTo = 0.2 + rand() * 0.6; }
      if (k.mode === 'rest') k.depthTo = 0.45 + rand() * 0.45;
      if (k.mode === 'rise') { k.depthTo = 0; k.kiss = time + 1.6; }
    }
    const far = Math.hypot(k.target.x - k.x, k.target.y - k.y);
    if (k.mode === 'swim' && far < L * 0.6) k.target = somewhere(L * 0.45);
    // Steering: toward the target (once come, toward the one who called it), away from the shore ahead and from koi
    // close by at its depth. It looks ahead no further than its target, which may lie close to the shore.
    const hx = Math.cos(k.heading), hy = Math.sin(k.heading);
    const arrived = k.mode === 'come' && far < L * 0.6 && feed;
    let want = arrived ? Math.atan2(feed!.y - k.y, feed!.x - k.x) : Math.atan2(k.target.y - k.y, k.target.x - k.x);
    const ahead = Math.min(L * 0.5 + 6, k.mode === 'come' ? far : Infinity), room = L * 0.16 + 3;
    // A koi called over swims straight there while the way is open.
    let straight = k.mode === 'come';
    for (let t = 0.25; straight && t <= 1; t += 0.25) if (clearAt(k.x + (k.target.x - k.x) * t, k.y + (k.target.y - k.y) * t) < L * 0.18 + 1) straight = false;
    if (!arrived && !straight && clearAt(k.x + hx * ahead, k.y + hy * ahead) < room) {
      const l = clearAt(k.x + Math.cos(k.heading - 0.7) * ahead, k.y + Math.sin(k.heading - 0.7) * ahead);
      const r = clearAt(k.x + Math.cos(k.heading + 0.7) * ahead, k.y + Math.sin(k.heading + 0.7) * ahead);
      want = k.heading + (r > l ? 1.2 : -1.2);
      if (k.mode === 'swim') k.target = somewhere(L * 0.45);
    }
    let pushX = 0, pushY = 0;
    for (const o of koi) {
      if (o === k || Math.abs(o.depth - k.depth) > 0.3) continue;
      const dx = k.x - o.x, dy = k.y - o.y, d = Math.hypot(dx, dy), near = (L + o.length) * 0.34;
      if (d > 0 && d < near) { pushX += (dx / d) * (1 - d / near); pushY += (dy / d) * (1 - d / near); }
    }
    if (pushX || pushY) want = Math.atan2(Math.sin(want) + pushY * 1.5, Math.cos(want) + pushX * 1.5);
    const moving = k.mode === 'swim' || (k.mode === 'come' && Math.hypot(k.target.x - k.x, k.target.y - k.y) > L * 0.5);
    let diff = want - k.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const maxTurn = moving ? 0.75 : k.mode === 'glide' ? 0.35 : 0.22;
    const turnTo = Math.max(-maxTurn, Math.min(maxTurn, diff * 1.1));
    k.turn += (turnTo - k.turn) * (1 - Math.exp(-dt * 1.6));
    k.heading += k.turn * dt;
    const speedTo = moving ? 7 + (L - 20) * 0.25 : k.mode === 'glide' ? k.speed * 0.6 : k.mode === 'rise' ? 1.6 : 0.5;
    k.speed += (speedTo - k.speed) * (1 - Math.exp(-dt * (k.mode === 'glide' ? 0.45 : 1.2)));
    const nx = k.x + Math.cos(k.heading) * k.speed * dt, ny = k.y + Math.sin(k.heading) * k.speed * dt;
    // Its body keeps off the shore and the stones; one caught too close may still move away.
    const room2 = clearAt(nx, ny);
    if (room2 > L * 0.18 + 1 || room2 > clearAt(k.x, k.y)) { k.x = nx; k.y = ny; } else k.speed *= 0.5;
    // The tail beats faster the faster it swims and lies still in a glide; the fins scull when it hangs in the water.
    const freq = 0.32 + k.speed * 0.09;
    k.phase += Math.PI * 2 * freq * dt;
    const ampTo = (moving ? 0.07 : k.mode === 'glide' ? 0.018 : 0.03) + Math.min(0.04, Math.abs(k.turn) * 0.05);
    k.amp += (ampTo - k.amp) * (1 - Math.exp(-dt * 1.5));
    k.fin += Math.PI * 2 * (0.5 + (k.speed < 3 ? 0.25 : 0)) * dt;
    // Its depth drifts slowly up and down as it goes, but where it rises to the surface or comes to be fed.
    const drift = k.mode === 'rise' || k.mode === 'come' ? 0 : 0.16 * Math.sin(time * 0.09 * (1 + 0.12 * k.skin) + k.skin * 2.3);
    // Rising to the surface, or coming to be fed, it goes up faster.
    const up = k.mode === 'rise' || k.mode === 'come';
    const goal = up ? k.depthTo : Math.max(0.08, Math.min(0.95, k.depthTo + drift)), rate = up ? 0.2 : 0.12;
    k.depth += Math.max(-rate * dt, Math.min(rate * dt, goal - k.depth));
    // Seen no deeper than the floor lets it be, eased so it doesn't step as it crosses the shallows.
    const seenTo = Math.min(k.depth, Math.max(0.12, Math.min(1, (clearAt(k.x, k.y) - 6) / 30)));
    k.seen += (seenTo - k.seen) * (1 - Math.exp(-dt * 1.5));
    // At the surface, its mouth breaks it: a ring of ripples, again every few seconds while it stays up.
    if ((k.mode === 'rise' || k.mode === 'come') && k.depth < 0.06 && time >= k.kiss) {
      const sx = k.x + Math.cos(k.heading) * PIVOT * L, sy = k.y + Math.sin(k.heading) * PIVOT * L;
      ripple(sx, sy, time, 8 + L * 0.15, 0.9);
      k.kiss = time + (k.mode === 'come' ? 1.8 + rand() * 2.2 : 2.4 + rand() * 2);
    }
  };

  const update = (time: number, player: Point, view: ViewRect) => {
    const dt = lastTime < 0 ? 0 : Math.min(0.1, Math.max(0, time - lastTime));
    lastTime = time;
    // Out of view, the pond rests and isn't drawn: nobody is there to see it.
    const seen = view.x1 > ox && view.x0 < ox + W && view.y1 > oy && view.y0 < oy + H;
    if (shadow.visible !== seen) shadow.visible = seen;
    if (!seen) return;
    clock[0] = time % CLOCK_WRAP;

    // The player by the shore: a step there rings the water; standing still there calls the koi over.
    if (player) {
      const tx = Math.floor(player.x / B), ty = Math.floor(player.y / B);
      if (tx !== last.x || ty !== last.y) {
        if (!Number.isNaN(last.x)) {
          const w = nearestWater(player.x, player.y, KG * 1.1, 5);
          if (w) ripple(w.x, w.y, time, 9, 0.6);
        }
        last.x = tx; last.y = ty; stillSince = time;
        if (feed) { feed = null; for (const k of koi) if (k.mode === 'come') { k.mode = 'swim'; k.until = time + 3 + rand() * 4; k.target = somewhere(k.length * 0.45); k.depthTo = 0.3 + rand() * 0.4; } }
      } else if (!feed && time - stillSince > 1.5) {
        const spot = nearestWater(player.x, player.y, KG * 1.6, 6);
        // Too far from the water to call them: ask again only after as long again.
        if (!spot) stillSince = time;
        else {
          feed = spot;
          // Along the shore from the spot, a koi's length apart, each with room to lie there; out from the shore if not.
          const px = (player.x - ox) / KP, py = (player.y - oy) / KP, out = Math.atan2(spot.y - py, spot.x - px);
          const nearest = [...koi].sort((a, b) => Math.hypot(a.x - spot.x, a.y - spot.y) - Math.hypot(b.x - spot.x, b.y - spot.y)).slice(0, 3);
          nearest.forEach((k, n) => {
            const side = [0, -1, 1][n] * k.length * 0.95;
            let t = { x: spot.x - Math.sin(out) * side, y: spot.y + Math.cos(out) * side };
            for (let i = 0; i < 12 && clearAt(t.x, t.y) < k.length * 0.42; i++) t = { x: t.x + Math.cos(out) * 3, y: t.y + Math.sin(out) * 3 };
            k.mode = 'come'; k.target = t; k.depthTo = 0.35; k.kiss = time + 1 + n * 1.3;
          });
        }
      }
      // Koi that have come lift to the surface once there, facing the shore.
      if (feed) for (const k of koi) if (k.mode === 'come' && Math.hypot(k.target.x - k.x, k.target.y - k.y) < k.length * 0.6) k.depthTo = 0;
    }
    for (const k of koi) step(k, time, dt);
    // Now and then something touches the water, out in the open.
    if (time >= nextBug) {
      const p = somewhere(14);
      ripple(p.x, p.y, time, 4.5, 0.4);
      nextBug = time + 6 + rand() * 9;
    }
    // Leaves drift on a wind that wanders round, slowly; one at the shore stays until the wind turns.
    const wind = 0.9 + Math.sin(time / 71) * 1.6 + Math.sin(time / 23) * 0.4;
    for (const l of leaves) {
      const vx = Math.cos(wind) * 0.45, vy = Math.sin(wind) * 0.3, nx = l.x + vx * dt, ny = l.y + vy * dt;
      if (paint.clear[Math.floor(ny) * paint.gw + Math.floor(nx)] > 2.5) { l.x = nx; l.y = ny; }
      l.angle += l.spin * dt;
    }

    // Deepest first, so the shallower draw over them.
    order.sort(deeper);
    for (let n = 0; n < order.length; n++) {
      const k = order[n], fins = FINS[KOI[k.skin].variety], bend = Math.max(-0.5, Math.min(0.5, (0.5 * k.length * k.turn) / Math.max(k.speed, 5)));
      const c = fins.fin, slow = Math.max(0, 1 - k.speed / 9), i = n * 4;
      A[i] = k.x; A[i + 1] = k.y; A[i + 2] = k.heading; A[i + 3] = k.length;
      Bu[i] = k.phase; Bu[i + 1] = k.amp; Bu[i + 2] = bend; Bu[i + 3] = k.seen;
      Cu[i] = ((c >> 16) & 255) / 255; Cu[i + 1] = ((c >> 8) & 255) / 255; Cu[i + 2] = (c & 255) / 255; Cu[i + 3] = k.skin;
      D[i] = fins.root !== undefined ? 1 : -1; D[i + 1] = 0; D[i + 2] = fins.sheen ? 1 : 0; D[i + 3] = 0.55 + slow * (0.3 + 0.22 * Math.sin(k.fin));
    }
    for (let n = 0; n < NR; n++) {
      const r = ripples[n], p = r ? (time - r.t0) / r.life : 1, i = n * 4;
      if (!r || p >= 1) { Ru[i] = Ru[i + 1] = Ru[i + 2] = Ru[i + 3] = 0; continue; }
      Ru[i] = r.x; Ru[i + 1] = r.y; Ru[i + 2] = r.size * (1 - Math.pow(1 - p, 2.2)); Ru[i + 3] = r.strength * Math.pow(1 - p, 1.4);
    }
    for (let n = 0; n < leaves.length; n++) { const l = leaves[n], i = n * 4; Lu[i] = l.x; Lu[i + 1] = l.y; Lu[i + 2] = l.angle; Lu[i + 3] = l.colour; }
    uniforms.update();
    for (let n = 0; n < sway.length; n++) props[n].skew.x = Math.sin((time + sway[n].offset) * sway[n].speed * Math.PI * 2) * 0.035;
  };

  return { body: new Container(), shadow, props, update };
}
