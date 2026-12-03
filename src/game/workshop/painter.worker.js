// The workshop's painter: runs the real map generator (mapgen/, our generator's code as it was at the competition's end) on a commission and sends back, for
// each attempt, the grid as each stage left it, through generate()'s `trace`, which only reads and changes nothing
// generated. Plain JavaScript, as the generator is: the messages' types are in `commission.ts`.
import { GenFail, generate, spawnFields } from './mapgen/generate.mjs';

/** Stages sent even when they change nothing on the grid: they are beats of their own. */
const KEEP = new Set(['spec', 'mirror', 'evaluate']);

/** The spec's fields the workshop shows or reads a failure by. */
const SPEC_KEYS = ['width', 'height', 'symmetry', 'picks', 'terrain', 'holes', 'bushes', 'design', 'post_spawn', 'winding', 'shape', 'altar_mode', 'need_access', 'min_reach'];

/**
 * Failures the easel doesn't show: checks on what the generator itself just placed, which on the sign read as though
 * it could simply have placed otherwise: spawns too close (the spawn's position is rolled, then its straight-line gap
 * checked; or the gate's walking floor), too many camps and too few or too many gems. A failure the terrain causes
 * (too little ground, an intent broken, no room) is the point of the checks and stays.
 */
const setAside = (message, spec) => {
  if (/^spawns too close \(/.test(message) || /^[\d.]+ camps per 100 tiles$/.test(message) || /^(only )?\d+ gems per side$/.test(message)) return true;
  const m = message.match(/^spawns (\d+) apart$/);
  return !!m && +m[1] < (spec.spawn_min ?? 0);
};

/** The grid as it stands: its tiles, every camp (both sides), and both spawns' rectangles. */
function snapshot(g) {
  const camps = g.allCamps().map(c => [c.type, c.x, c.y]);
  let spawns = null;
  if (g.spawn) {
    const s = g.spawn, [ax, ay] = g.mirrorXY(s.x, s.y), [bx, by] = g.mirrorXY(s.x + s.w - 1, s.y + s.h - 1);
    spawns = [[s.x, s.y, s.w, s.h], [Math.min(ax, bx), Math.min(ay, by), s.w, s.h]];
  }
  return { t: g.t.slice(), camps, spawns };
}

const same = (a, b) => {
  if (!a || !b || a.t.length !== b.t.length || a.camps.length !== b.camps.length || JSON.stringify(a.spawns) !== JSON.stringify(b.spawns)) return false;
  for (let i = 0; i < a.t.length; i++) if (a.t[i] !== b.t[i]) return false;
  return a.camps.every((c, k) => c[0] === b.camps[k][0] && c[1] === b.camps[k][1] && c[2] === b.camps[k][2]);
};

/**
 * Whether the easel shows a map of this size well (sketch.ts's `easelFits`, from the box the room sends): its canvas at
 * least `long` pixels on its longer side, a tile a whole number of pixels (1 to 4), and no more than `aspect` to 1.
 */
const fits = (box, w, h) => {
  const k = Math.max(1, Math.min(4, Math.floor(Math.min((box.w - 2) / w, (box.h - 2) / h))));
  return Math.max(w, h) * k >= box.long && Math.max(w, h) / Math.min(w, h) <= box.aspect;
};

/** One run of the generator on a seed: every attempt, stage by stage, and whether a map was accepted. */
function paint(preset, seed, overrides) {
  const tries = [];
  let cur = null, stage = null, last = null;
  /** The stage that just ended, as the grid now stands. */
  const close = (g, failed) => {
    if (!g) return;
    const s = snapshot(g);
    if (failed || KEEP.has(stage) || !same(s, last)) cur.frames.push({ stage, ...s });
    last = s;
  };
  const trace = (st, info) => {
    if (st === 'spec') {
      cur = { attempt: info.attempt, spec: Object.fromEntries(SPEC_KEYS.filter(k => info.spec[k] !== undefined).map(k => [k, info.spec[k]])), frames: [] };
      tries.push(cur);
      stage = 'spec'; last = null;
      return;
    }
    if (st === 'fail') {
      close(info.g, true);
      cur.fail = { stage, message: info.message };
      if (setAside(info.message, info.spec)) cur.aside = true;
      // The early reach check fails with no number in its message: the same measure, for the sign.
      if (stage === 'reach' && info.g) {
        const d = spawnFields(info.g, null, 0, 'A').dA;
        cur.fail.reach = Math.round(1000 * d.reduce((n, v) => n + (v >= 0), 0) / info.g.t.length) / 1000;
      }
      return;
    }
    if (st === 'done') {
      close(info.g, false);
      const m = info.g.meta.metrics;
      cur.done = { picks: info.g.picks, gems: m.gems_side, altars: m.altars, spawnDist: m.spawn_dist };
      return;
    }
    close(info.g, false);
    stage = st;
  };
  try { generate(preset, seed, overrides, 40, trace); return { tries, result: 'accepted' }; } catch (err) {
    if (!(err instanceof GenFail)) throw err;
    return { tries, result: 'abandoned' };
  }
}

/**
 * A commission: the generator run on the seed. The easel shows only maps it shows well (`fits`): a seed whose kept
 * map doesn't fit is passed over for the next (`passed` counts them), and of a seed's failed attempts only those that
 * fit and aren't set aside (`setAside`) are shown; an abandoned seed none of whose attempts would show is passed over
 * too.
 */
self.onmessage = e => {
  const { id, preset, overrides, box } = e.data, t0 = performance.now();
  const shows = t => !t.aside && fits(box, t.spec.width, t.spec.height);
  let seed = e.data.seed, passed = 0, run;
  try {
    for (;;) {
      run = paint(preset, seed, overrides);
      const final = run.tries[run.tries.length - 1];
      const shown = run.result === 'accepted' ? shows(final) : run.tries.some(shows);
      if (shown || passed >= 50) break;
      passed++;
      seed = 1 + ((seed * 48271) % 999999);
    }
  } catch (err) { self.postMessage({ id, error: String(err?.stack ?? err) }); return; }
  const tries = run.tries.filter(shows);
  // Past the cap, a seed kept on a map the easel doesn't show is shown as abandoned: its accepted map never appears.
  const result = run.result === 'accepted' && !shows(run.tries[run.tries.length - 1]) ? 'abandoned' : run.result;
  const buffers = tries.flatMap(t => t.frames.map(f => f.t.buffer));
  self.postMessage({ id, preset, seed, overrides, result, tries, passed, hidden: run.tries.length - tries.length, ms: performance.now() - t0 }, buffers);
};
