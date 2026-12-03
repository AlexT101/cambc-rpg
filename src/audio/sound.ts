/**
 * The game's sound on Web Audio: one-shots for its events, an ambient bed per place, and music. Not retro: recorded
 * and designed sounds, cut from Kenney's CC0 packs and the Sonniss GDC bundles, and CC0 music, by `scripts/sfx.mjs`
 * into `sfx/` (the picks; the other candidates go to `sfx-candidates/`, read in dev only), whose names are
 * `<event>__<candidate>__<n>.ogg`. An event plays one variation of its picked candidate, chosen at random (never the
 * one just played), its pitch and level wandering a little so repeats don't sound stamped.
 *
 * The mix: every file is levelled alike by loudness (a one-shot's loudest moment at -14 LUFS, a bed's whole at -26,
 * music's at -24), and `MIX` sets each event's place on a ladder under the biggest impacts: spells about 5 dB under,
 * basic attacks and monsters about 10, footsteps and UI 12 to 18, music about 20, beds 22 to 25. Sounds run through
 * buses (`BUSES`) into one limiter with headroom, so stacked hits never clip; the biggest impacts (`duck`) dip the beds,
 * music and small sounds for a moment, which is what makes them land. Beds lose their lows (left for impacts) and
 * their top (where insects and birds sit, 2–8 kHz, the band hearing is keenest in). A sound far off is quieter and
 * duller; one too far away isn't played.
 *
 * Browsers start audio only after the page is touched, so the context is made on the first key or press. Sounds are
 * decoded then, the picked candidate of each one-shot event at once and each bed as it's first wanted; a play asked
 * for before its sound has decoded is dropped, not played late. Beds loop by crossfading a copy over their own end,
 * so no file needs a seamless cut, and crossfade into one another between places. Music streams through a media
 * element, loaded only when a place first wants it, and rests a while between plays. A hidden tab suspends it all.
 *
 * Muting is the player's (Escape's Sound and Music buttons), each kept under its own key, as the title card's flag
 * is: Clear Progress doesn't clear them. Under automation there's no sound at all (but for `?sfx=on` in dev), and the
 * sound's own random numbers keep `Math.random`, which `detshot.mjs` seeds, untouched.
 */
import { DEV } from '../dev';

// Each a file of its own (`no-inline`): Vite would otherwise inline every one under 4 KB into the main bundle. `sfx/`
// holds only the picks; the other candidates are in `sfx-candidates/` (gitignored; cut by sfx.mjs), outside src/, read in dev for the audition panel
// and never in a build (`import.meta.env.DEV` is false there, so the bundler drops the glob and its files).
const FILES = {
  ...import.meta.glob<string>('./sfx/*.ogg', { query: '?url&no-inline', import: 'default', eager: true }),
  ...(import.meta.env.DEV ? Object.fromEntries(Object.keys(import.meta.glob('/sfx-candidates/*.ogg')).map(p => [p, p])) : {}),
};

/** event -> candidate -> variations' URLs, in the order the files sort. */
const BANK = new Map<string, Map<string, string[]>>();
for (const [path, url] of Object.entries(FILES).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))) {
  const [event, cand] = path.slice(path.lastIndexOf('/') + 1, -'.ogg'.length).split('__');
  const cands = BANK.get(event) ?? BANK.set(event, new Map()).get(event)!;
  (cands.get(cand) ?? cands.set(cand, []).get(cand)!).push(url);
}

/**
 * Dev only: extra audition-panel entries that play a candidate's own files at a fraction of the event's gain, to compare
 * levels by ear (event -> entry -> [candidate, scale]). Settling one means its candidate in `PICKS` and the scaled gain
 * in `MIX`.
 */
const LAB_LEVELS: Record<string, Record<string, [string, number]>> = {};
if (import.meta.env.DEV) for (const [event, entries] of Object.entries(LAB_LEVELS)) {
  const cands = BANK.get(event);
  for (const [entry, [cand]] of Object.entries(entries)) { const urls = cands?.get(cand); if (urls) cands!.set(entry, urls); }
}

/**
 * Events whose pick is settled (by ear): the audition panel doesn't list them, and a pick kept from an earlier audition
 * doesn't override theirs. Their other candidates stay in scripts/sfx.mjs, to cut into sfx-candidates/ and audition again in dev.
 */
const SETTLED = new Set(['menu-open', 'menu-close', 'dash', 'step-grass', 'step-leaves', 'step-bush', 'step-stone', 'engine-run', 'door', 'bow-shot', 'attack-reset', 'vesper-feather', 'stellar-beam', 'stellar-stars', 'prism-barrage-hit', 'prism-barrage-cast', 'prism-beam', 'prism-beam-hit', 'sky-beams', 'step-floor', 'stellar-shower-hit', 'stellar-shower', 'prism-bolt', 'cluster-gem', 'cluster-gold', 'hit-magic', 'hit-arrow', 'slash', 'hit-punch', 'hit-blade', 'hit-claw', 'ruin-slam', 'lab-pass', 'lab-run', 'lab-fail', 'talk', 'talk-open', 'talk-open-champ', 'teleport-out', 'teleport-in', 'champ-swap', 'loot-gem', 'loot-gold', 'stun', 'hurt', 'ward-launch', 'game-win', 'gold-appear', 'gold-taken', 'tribute-give', 'tribute-burst', 'willow-wisps', 'monster-attack', 'monster-death', 'monster-slam', 'monster-wake', 'shield-up', 'step-snow', 'heal', 'shield-pop', 'victory', 'rock-fall', 'cave-rumble', 'mine-pick',
  'cassi-blast', 'cassi-blue-blast', 'cassi-blue-hit', 'cassi-stun-wave', 'amb-meadow', 'amb-autumn', 'amb-snow', 'amb-barren', 'amb-slate', 'amb-coliseum', 'amb-museum', 'amb-cave', 'amb-fire', 'amb-hum', 'amb-hall', 'amb-night', 'amb-ether', 'music-meadow', 'music-autumn', 'music-snow', 'music-mesa', 'music-cave', 'music-rooms', 'sleep-arrow-hit', 'death', 'game-lose', 'body-fall', 'reveal', 'respawn', 'recall-end', 'recall-start']);

/** The candidate each event plays until the audition panel (`lab.ts`, dev only) picks another; 'off' is silence. */
const PICKS: Record<string, string> = {
  // Beds: each island's, then the rooms' (Game.ts's ROOM_BEDS says which room plays which).
  'amb-meadow': 'forest-edge', 'amb-autumn': 'coast', 'amb-snow': 'winter-wind', 'amb-barren': 'desert-wind', 'amb-slate': 'lapping',
  'amb-coliseum': 'crowd', 'amb-museum': 'dream-drone', 'amb-cave': 'eerie-cave', 'amb-fire': 'woodstove', 'amb-hum': 'buzz',
  'amb-hall': 'spellbound', 'amb-night': 'crickets', 'amb-ether': 'eternity-phrase',
  'step-grass': 'kenney', 'step-leaves': 'kenney', 'step-snow': 'kenney', 'step-stone': 'concrete', 'step-floor': 'concrete', 'step-bush': 'bamboo-swish',
  'prism-bolt': 'glass-medium', 'prism-barrage-cast': 'epic-whoosh', 'prism-barrage-hit': 'crash-ice-rock',
  'prism-beam': 'off', 'prism-beam-hit': 'ice-impact',
  'monster-wake': 'dumais-call', 'monster-attack': 'bite', 'monster-death': 'dumais-death', 'monster-slam': 'falling-rocks',
  door: 'kenney-open', 'menu-open': 'click', 'menu-close': 'book-close',
  // The other champions' kits.
  'hit-blade': 'axe-flesh', 'hit-punch': 'deep-punch', 'hit-claw': 'leather-smack', 'hit-magic': 'creation', 'hit-arrow': 'splat',
  'bow-shot': 'bow', 'vesper-feather': 'high-swing', 'stellar-stars': 'shimmer', 'willow-wisps': 'air-whistle', 'cassi-blast': 'spell-whoosh',
  'cassi-blue-blast': 'water-cast', 'cassi-blue-hit': 'water-impact', 'cassi-stun-wave': 'electric-surge', 'sleep-arrow-hit': 'bell-ding',
  'stellar-shower': 'epic-whoosh', 'stellar-shower-hit': 'crash-glass-rock', 'stellar-beam': 'power-up', 'sky-beams': 'surge',
  slash: 'blade-scrape', 'attack-reset': 'unsheathe', dash: 'airy', 'ruin-slam': 'rocks', heal: 'harp-short',
  'shield-up': 'force-field-2', 'shield-pop': 'bottle-pop', stun: 'chime', 'cluster-gem': 'kenney-glass', 'cluster-gold': 'kenney-coins',
  hurt: 'deep-punch', 'body-fall': 'concrete',
  // The player's moments and the bosses' extras.
  reveal: 'dragon-reveal', victory: 'discovery', death: 'braam-creepy', 'game-win': 'success', 'game-lose': 'kenney-error', respawn: 'dispell',
  'teleport-out': 'air-move', 'teleport-in': 'off', 'champ-swap': 'dispell', 'loot-gem': 'kenney-glass', 'loot-gold': 'coins-handling',
  'tribute-give': 'magic-light', 'tribute-burst': 'power-up', 'ward-launch': 'air-swirl', talk: 'off', 'talk-open': 'pop', 'talk-open-champ': 'balafon',
  'gold-appear': 'coins-fall', 'gold-taken': 'many-coins', 'recall-start': 'riser', 'recall-end': 'air-move',
  'mine-pick': 'kenney-mining', 'rock-fall': 'falling-rocks', 'cave-rumble': 'mine-shaft',
  // The rooms' machines.
  'lab-run': 'arc-power-up', 'lab-pass': 'chime-levelup', 'lab-fail': 'steampunk-alarm', 'engine-run': 'engine-2',
  // Music, by place (Game.ts's tune says which).
  'music-meadow': 'bluebonnet', 'music-autumn': 'catmint', 'music-snow': 'first-snow', 'music-mesa': 'un-desert',
  'music-cave': 'daydream', 'music-rooms': 'first-light',
};

/**
 * Each event's level on the ladder (the files are levelled alike, so this is where it sits in the mix), how far its
 * pitch and level wander (fractions), a fixed shift of its pitch (`rate`, a playback rate), how many may sound at once (a play past that cuts the oldest short), its bus
 * (by default by its name, `busOf`), whether it ducks the rest (`duck`: the biggest impacts), and for a bed, a
 * low-pass on top of the beds' own EQ (Hz).
 */
interface Mix { gain: number; pitch: number; level: number; voices: number; rate?: number; lowpass?: number; bus?: Bus; duck?: boolean }
const MIX: Record<string, Partial<Mix>> = {
  // Beds, about 23 dB under the biggest impacts and 10 under the steps; the hum and the night's insects lower still.
  'amb-meadow': { gain: 0.04, lowpass: 3500 },
  'amb-autumn': { gain: 0.2, lowpass: 6000 },
  'amb-snow': { gain: 0.18, lowpass: 6000 },
  'amb-barren': { gain: 0.2, lowpass: 6000 },
  'amb-slate': { gain: 0.2, lowpass: 6000 },
  'amb-coliseum': { gain: 0.18, lowpass: 3000 },
  'amb-museum': { gain: 0.16 },
  'amb-cave': { gain: 0.22 },
  'amb-fire': { gain: 0.28 },
  'amb-hum': { gain: 0.12, lowpass: 1500 },
  'amb-hall': { gain: 0.16 },
  'amb-night': { gain: 0.12, lowpass: 4000 },
  'amb-ether': { gain: 0.14 },
  // Music, about 20 dB under a one-shot's loudest.
  'music-meadow': { gain: 0.3 }, 'music-autumn': { gain: 0.3 }, 'music-snow': { gain: 0.3 },
  'music-mesa': { gain: 0.28 }, 'music-cave': { gain: 0.28 }, 'music-rooms': { gain: 0.26 },
  // Steps, every 260 ms: quiet and even, 16–18 dB under the biggest impacts, wandering a little.
  'step-grass': { gain: 0.12, pitch: 0.04, level: 0.16, voices: 2 },
  'step-leaves': { gain: 0.12, pitch: 0.04, level: 0.16, voices: 2 },
  'step-snow': { gain: 0.12, pitch: 0.04, level: 0.16, voices: 2 },
  'step-stone': { gain: 0.1, pitch: 0.04, level: 0.16, voices: 2 },
  'step-floor': { gain: 0.1, pitch: 0.04, level: 0.16, voices: 2 },
  // Brushing through a bush, over the step: a swish well under it (chosen by ear at 40% of 0.1), wandering more.
  'step-bush': { gain: 0.04, pitch: 0.06, level: 0.2, voices: 2 },
  // The biggest impacts: full level, ducking the rest. Barrage's landing is the loudest crash in the game.
  'prism-barrage-hit': { gain: 0.75, pitch: 0.03, duck: true },
  'ruin-slam': { gain: 0.7, pitch: 0.03, voices: 2, duck: true },
  'stellar-shower-hit': { gain: 0.5, pitch: 0.03, voices: 2, duck: true },
  'sky-beams': { gain: 0.45, pitch: 0.03, voices: 2, duck: true },
  'monster-slam': { gain: 0.42, pitch: 0.04, voices: 2, duck: true },
  // Spells, about 5 dB under; their casts a little less.
  'prism-beam': { gain: 0.4, pitch: 0.03 },
  'prism-beam-hit': { gain: 0.4, pitch: 0.03 },
  'stellar-beam': { gain: 0.4, pitch: 0.03, voices: 2 },
  'cassi-blue-hit': { gain: 0.36, pitch: 0.03, voices: 2 },
  slash: { gain: 0.32, pitch: 0.05, voices: 2 },
  'sleep-arrow-hit': { gain: 0.3, pitch: 0.03, voices: 2 },
  heal: { gain: 0.28, pitch: 0.02, voices: 1 },
  'shield-up': { gain: 0.34, pitch: 0.03, voices: 2 },
  'prism-barrage-cast': { gain: 0.32, pitch: 0.03 },
  'stellar-shower': { gain: 0.28, pitch: 0.03, voices: 2 },
  'cassi-blue-blast': { gain: 0.28, pitch: 0.03, voices: 2 },
  'cassi-stun-wave': { gain: 0.26, pitch: 0.03, voices: 2 },
  'monster-death': { gain: 0.34, pitch: 0.05, voices: 2 },
  'monster-wake': { gain: 0.32, pitch: 0.05, voices: 2 },
  // Basic attacks and the monsters', about 10 dB under; the shots' launches less.
  'prism-bolt': { gain: 0.27, pitch: 0.06 },
  'hit-blade': { gain: 0.24, pitch: 0.06, voices: 3 },
  'hit-punch': { gain: 0.24, pitch: 0.06, voices: 3 },
  'hit-claw': { gain: 0.27, pitch: 0.06, voices: 3 },
  'hit-magic': { gain: 0.18, pitch: 0.06, voices: 3 },
  'hit-arrow': { gain: 0.22, pitch: 0.06, voices: 3 },
  'monster-attack': { gain: 0.23, pitch: 0.07, voices: 2 },
  'bow-shot': { gain: 0.18, pitch: 0.05, voices: 2 },
  'vesper-feather': { gain: 0.18, pitch: 0.05, voices: 3 },
  'stellar-stars': { gain: 0.16, pitch: 0.05, voices: 2 },
  'willow-wisps': { gain: 0.15, pitch: 0.05, voices: 2 },
  'cassi-blast': { gain: 0.15, pitch: 0.05, voices: 2 },
  'attack-reset': { gain: 0.2, pitch: 0.04, voices: 2, bus: 'sfx' },
  dash: { gain: 0.24, pitch: 0.06, voices: 3, bus: 'sfx' },
  'shield-pop': { gain: 0.22, pitch: 0.05, voices: 2 },
  'body-fall': { gain: 0.3, pitch: 0.05, voices: 2 },
  // Shared and frequent: kept low.
  stun: { gain: 0.14, pitch: 0.04, voices: 2 },
  'cluster-gem': { gain: 0.2, pitch: 0.08, voices: 3 },
  'cluster-gold': { gain: 0.2, pitch: 0.06, voices: 3 },
  // Lower and quieter than hit-punch, which plays the same punch on what the player lands.
  hurt: { gain: 0.16, pitch: 0.06, rate: 0.88, voices: 2 },
  // Stings, on the ui bus so nothing ducks them: a boss's reveal and defeat, the player's death, a minigame's result.
  reveal: { gain: 0.5, pitch: 0, level: 0, voices: 1, bus: 'ui' },
  victory: { gain: 0.4, pitch: 0, level: 0, voices: 1, bus: 'ui' },
  death: { gain: 0.36, pitch: 0, level: 0, voices: 1, bus: 'ui' },
  'game-win': { gain: 0.3, pitch: 0, level: 0, voices: 1, bus: 'ui' },
  'game-lose': { gain: 0.3, pitch: 0, level: 0, voices: 1, bus: 'ui' },
  // The player's own moments, about spells' level or under.
  // As champ-swap, whose sound it shares.
  respawn: { gain: 0.2, pitch: 0.04, voices: 1 },
  'teleport-out': { gain: 0.26, pitch: 0.03, voices: 1 },
  'teleport-in': { gain: 0.24, pitch: 0.03, voices: 1 },
  'champ-swap': { gain: 0.2, pitch: 0.04, voices: 1 },
  'tribute-give': { gain: 0.2, pitch: 0.03, voices: 1 },
  'tribute-burst': { gain: 0.36, pitch: 0.02, voices: 1 },
  'ward-launch': { gain: 0.22, pitch: 0.03, voices: 1 },
  // Loot comes in a spray of bits: each tiny, stacking into a shimmer.
  'loot-gem': { gain: 0.09, pitch: 0.1, voices: 4 },
  'loot-gold': { gain: 0.11, pitch: 0.08, voices: 3 },
  // The bosses' extras.
  'gold-appear': { gain: 0.24, pitch: 0.03, voices: 1 },
  'gold-taken': { gain: 0.3, pitch: 0.03, voices: 1 },
  'recall-start': { gain: 0.22, pitch: 0.02, voices: 1 },
  // As teleport-out, whose sound it shares.
  'recall-end': { gain: 0.26, pitch: 0.03, voices: 1 },
  'mine-pick': { gain: 0.18, pitch: 0.06, voices: 2 },
  'rock-fall': { gain: 0.32, pitch: 0.06, voices: 4 },
  'cave-rumble': { gain: 0.3, pitch: 0.04, voices: 1 },
  // The rooms' machines: the lab's run and its result, the garage's engine.
  'lab-run': { gain: 0.28, pitch: 0.03, voices: 1 },
  'lab-pass': { gain: 0.26, pitch: 0.02, voices: 1 },
  'lab-fail': { gain: 0.3, pitch: 0.03, voices: 1 },
  'engine-run': { gain: 0.32, pitch: 0.03, voices: 1 },
  // UI and doors, about 12 dB under; a line of dialogue's pluck lower.
  talk: { gain: 0.14, pitch: 0.05, voices: 1, bus: 'ui' },
  'talk-open': { gain: 0.14, pitch: 0.05, voices: 1, bus: 'ui' },
  'talk-open-champ': { gain: 0.14, pitch: 0.05, voices: 1, bus: 'ui' },
  door: { gain: 0.3, pitch: 0.03, voices: 1, bus: 'ui' },
  'menu-open': { gain: 0.26, pitch: 0.02, voices: 1 },
  'menu-close': { gain: 0.22, pitch: 0.02, voices: 1 },
};
const mixOf = (event: string): Mix => ({ gain: 0.3, pitch: 0.04, level: 0.12, voices: 4, ...MIX[event] });

/**
 * The buses: `sfx` the spells and the like, `small` what comes often (steps, basic attacks, the monsters' blows,
 * hits), each ducked a little under the biggest impacts; `amb` the beds and `music`, ducked more; `ui` the menus,
 * never ducked. Each event's is `MIX`'s, or by its name.
 */
type Bus = 'sfx' | 'small' | 'amb' | 'music' | 'ui';
const SMALL = /^(step-|hit-|loot-|mine-pick$|prism-bolt$|monster-attack$|hurt$|cluster-|bow-shot$|vesper-feather$|stellar-stars$|willow-wisps$|cassi-blast$|stun$)/;
const busOf = (event: string): Bus => MIX[event]?.bus
  ?? (event.startsWith('amb-') ? 'amb' : event.startsWith('music-') ? 'music' : event.startsWith('menu-') || event.startsWith('ui-') ? 'ui' : SMALL.test(event) ? 'small' : 'sfx');
/** How far each bus dips under a big impact, in dB: in 30 ms, held 250 ms, back over about a second. */
const DUCK: Partial<Record<Bus, number>> = { amb: -8, music: -5, small: -3 };
const DUCK_IN = 0.03, DUCK_HOLD = 0.25, DUCK_BACK = 0.35;
/** The music bus in a fight: a little down, eased over 1.5 s. */
const COMBAT_MUSIC = 0.67, COMBAT_EASE = 0.5;

/**
 * The master: a gain with headroom into a limiter (fast, hard, at -3 dBFS), so only stacked big hits touch it. The
 * compressor node adds its own make-up gain, about +1.7 dB at these settings, which the master's gain allows for.
 */
const MASTER = 0.58;
const LIMITER = { threshold: -3, knee: 0, ratio: 20, attack: 0.002, release: 0.2 };
/** The beds' EQ: lows left for impacts; the top shelved down, and a dip where insects and birds sing loudest. */
const BED_EQ = { highpass: 130, shelf: { hz: 3500, db: -9 }, dip: { hz: 4500, db: -6, q: 1.5 } };
/** Distance in tiles past which a sound grows duller (18 kHz down to about 3.5 kHz at 15), and past which it isn't played. */
const NEAR = 2, FAR = 15, CULL = 18;
/** A second play of one event within this many seconds is halved, so two at once don't flam and stack +6 dB. */
const FLAM = 0.04;
/** Voices at once over every event; past it, the small bus's plays are dropped. */
const MAX_VOICES = 24;

/** Seconds a bed's copies overlap at its loop, and a change of bed takes; music's crossfade, and its rest between plays. */
const LOOP_FADE = 3, BED_FADE = 1.5, MUSIC_FADE = 4, MUSIC_REST = [40, 75];
const MUTED_KEY = 'pantheon-postmortem:muted', MUSIC_KEY = 'pantheon-postmortem:music-muted', PICKS_KEY = 'pantheon-postmortem:sfx-picks';

export interface PlayOptions {
  /** Where it sounds from, in tiles from the listener (the player): quieter and duller with distance, panned by x. */
  dx?: number; dy?: number;
  /** A pitch (playback rate) on top of the event's own wander: a wolf's growl higher than a golem's. */
  rate?: number;
  /** The sound lab's: past the solo gates, so it's heard with the game silenced. */
  lab?: boolean;
  /** A level on top of the event's own. */
  gain?: number;
}

interface Bed { event: string; out: GainNode; copies: { src: AudioBufferSourceNode; fade: GainNode }[]; next: number; buffer: AudioBuffer | null }
interface Tune { event: string; el: HTMLAudioElement; out: GainNode; rest: number | null; teardown: number | null }

/** xorshift32, seeded off the clock: the sound's own dice, leaving `Math.random`'s sequence to the game. */
let seed = (Date.now() ^ 0x9e3779b9) >>> 0 || 1;
function random() {
  seed ^= seed << 13; seed >>>= 0;
  seed ^= seed >>> 17;
  seed ^= seed << 5; seed >>>= 0;
  return seed / 4294967296;
}

class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private buses = {} as Record<Bus, GainNode>;
  /** The sound lab's solo: each bus's gate to the master (0 shuts the game's sounds off), and the previews' own way past them. */
  private gates = {} as Record<Bus, GainNode>;
  private labOut!: GainNode;
  private solo = false;
  /** Stops the lab's last preview. */
  private unpreview: (() => void) | null = null;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private decoded = new Map<string, AudioBuffer>();
  private last = new Map<string, string>();
  /** Each event's sounds still playing, oldest first, and when each began. */
  private voices = new Map<string, { src: AudioBufferSourceNode; g: GainNode; at: number }[]>();
  private playing = 0;
  private bed: Bed | null = null;
  private wanted: string | null = null;
  private tune: Tune | null = null;
  private tuneWanted: string | null = null;
  /** Tunes fading out, revived if their place is wanted again before they've gone; and where each track was left. */
  private fadingTunes: Tune[] = [];
  private left = new Map<string, number>();
  /** A play the browser refused (no gesture yet for that element): the next key or press tries again. */
  private refused = false;
  private preloaded = false;
  private fighting = false;
  private picks: Record<string, string> = { ...PICKS };
  /** Off under automation, but for `?sfx=on` (or the panel's `lab`) in dev. */
  readonly enabled = typeof AudioContext !== 'undefined'
    && (!navigator.webdriver || (DEV && ['on', 'lab'].includes(new URLSearchParams(location.search).get('sfx') ?? '')));
  muted = false;
  musicMuted = false;

  constructor() {
    if (!this.enabled) return;
    try {
      this.muted = localStorage.getItem(MUTED_KEY) === '1';
      this.musicMuted = localStorage.getItem(MUSIC_KEY) === '1';
    } catch { /* storage blocked: unmuted */ }
    if (DEV) try { Object.assign(this.picks, JSON.parse(localStorage.getItem(PICKS_KEY) ?? '{}')); } catch { /* none kept */ }
    for (const e of SETTLED) this.picks[e] = PICKS[e];
    // Kept for good: a browser may refuse a later music element's play without a gesture of its own (iOS Safari).
    const unlock = () => { if (this.ctx?.state !== 'running' || this.refused) this.start(); };
    for (const k of ['pointerdown', 'keydown']) window.addEventListener(k, unlock, true);
    document.addEventListener('visibilitychange', () => this.resume());
  }

  private start() {
    if (!this.ctx) {
      const c = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
      const limiter = c.createDynamicsCompressor();
      for (const [k, v] of Object.entries(LIMITER)) (limiter[k as keyof typeof LIMITER] as AudioParam).value = v;
      this.master = c.createGain();
      this.master.gain.value = this.muted ? 0 : MASTER;
      this.master.connect(limiter).connect(c.destination);
      for (const b of ['sfx', 'small', 'amb', 'music', 'ui'] as Bus[]) {
        const g = c.createGain(), gate = c.createGain();
        g.connect(gate).connect(this.master);
        this.buses[b] = g;
        this.gates[b] = gate;
      }
      this.labOut = c.createGain();
      this.labOut.connect(this.master);
      this.gate(0);
      this.buses.music.gain.value = this.musicLevel();
      this.preload();
      // The bed and music the game asked for before there was sound.
      this.switchBed();
      this.switchTune();
    }
    this.resume();
  }

  /** Every one-shot's pick decoded, once: not while muted, so a muted visit downloads nothing. */
  private preload() {
    if (this.preloaded || this.muted || !this.ctx) return;
    this.preloaded = true;
    for (const event of BANK.keys()) if (!/^(amb|music)-/.test(event)) for (const url of this.urls(event)) void this.load(url);
  }

  /** Running while the tab shows and the sound is on; suspended otherwise, so a hidden tab costs nothing. */
  private resume() {
    const c = this.ctx;
    if (!c) return;
    const off = document.hidden || this.muted;
    if (off) void c.suspend();
    else void c.resume();
    const t = this.tune;
    this.refused = false;
    if (t && t.rest === null) {
      if (off) t.el.pause();
      else void t.el.play().catch(() => { if (this.tune === t) this.refused = true; });
    }
  }

  /** A `LAB_LEVELS` entry's fraction of the event's gain, when one is picked (dev); 1 otherwise. */
  private labScale(event: string) {
    return LAB_LEVELS[event]?.[this.picks[event] ?? '']?.[1] ?? 1;
  }

  private urls(event: string): string[] {
    return BANK.get(event)?.get(this.picks[event] ?? '') ?? [];
  }

  private load(url: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(url);
    if (!p) {
      const ctx = this.ctx!;
      p = fetch(url).then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b)).then(
        buf => { this.decoded.set(url, buf); return buf; },
        e => { console.warn('sound: failed to load', url, e); return null; },
      );
      this.buffers.set(url, p);
    }
    return p;
  }

  /** Plays one variation of `event`'s picked candidate now, if it has decoded. */
  play(event: string, o: PlayOptions = {}) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const urls = this.urls(event), mix = mixOf(event), bus = busOf(event);
    if (!urls.length) return;
    const d = Math.hypot(o.dx ?? 0, o.dy ?? 0);
    if (d > CULL) return;
    if (this.playing >= MAX_VOICES && bus === 'small') return;
    // Never the variation just played, where there's another.
    const prev = this.last.get(event);
    const pool = urls.length > 1 ? urls.filter(u => u !== prev) : urls;
    const url = pool[Math.floor(random() * pool.length)];
    const buf = this.decoded.get(url);
    if (!buf) { void this.load(url); return; }
    this.last.set(event, url);

    const now = c.currentTime, playing = this.voices.get(event) ?? this.voices.set(event, []).get(event)!;
    // Stacking: one landing on another's heels is halved; several fresh at once share their level.
    const fresh = playing.filter(v => now - v.at < 0.25).length;
    const stack = (playing.length && now - playing[playing.length - 1].at < FLAM ? 0.5 : 1) / Math.sqrt(1 + fresh);
    const src = c.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = (o.rate ?? 1) * (mix.rate ?? 1) * (1 + (random() * 2 - 1) * mix.pitch);
    const g = c.createGain();
    g.gain.value = mix.gain * this.labScale(event) * (o.gain ?? 1) * stack * (1 - random() * mix.level) / (1 + Math.max(0, d - NEAR) / 4);
    let node: AudioNode = src.connect(g);
    // Far off, duller: the air takes the top first.
    if (d > NEAR + 0.5) {
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 18000 * (3500 / 18000) ** Math.min(1, (d - NEAR) / (FAR - NEAR));
      node = node.connect(lp);
    }
    if (o.dx) {
      const pan = c.createStereoPanner();
      pan.pan.value = Math.max(-0.6, Math.min(0.6, o.dx / 10));
      node = node.connect(pan);
    }
    node.connect(o.lab ? this.labOut : this.buses[bus]);
    // Past the event's voices, the oldest is cut short, faded over 30 ms so it doesn't click: dropping the new one
    // instead would skip beats of a steady rhythm such as the steps.
    while (playing.length >= mix.voices) {
      const old = playing.shift()!;
      old.g.gain.cancelScheduledValues(now);
      old.g.gain.setValueAtTime(old.g.gain.value, now);
      old.g.gain.linearRampToValueAtTime(0, now + 0.03);
      old.src.stop(now + 0.035);
    }
    const voice = { src, g, at: now };
    playing.push(voice);
    this.playing++;
    src.onended = () => { const i = playing.indexOf(voice); if (i >= 0) playing.splice(i, 1); this.playing--; g.disconnect(); };
    src.start();
    if (mix.duck) this.duck();
  }

  /** Cuts an event's sounds still playing short, faded over 80 ms: a channel broken off. */
  stop(event: string) {
    const c = this.ctx;
    if (!c) return;
    const now = c.currentTime;
    for (const v of this.voices.get(event) ?? []) {
      v.g.gain.cancelScheduledValues(now);
      v.g.gain.setValueAtTime(v.g.gain.value, now);
      v.g.gain.linearRampToValueAtTime(0, now + 0.08);
      v.src.stop(now + 0.09);
    }
  }

  /** A big impact: the beds, music and small sounds dip under it for a moment and come back. */
  private duck() {
    const c = this.ctx!, now = c.currentTime;
    for (const [bus, db] of Object.entries(DUCK) as [Bus, number][]) {
      const g = this.buses[bus].gain, base = bus === 'music' ? this.musicLevel() : 1;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(base * 10 ** (db / 20), now + DUCK_IN);
      g.setValueAtTime(base * 10 ** (db / 20), now + DUCK_IN + DUCK_HOLD);
      g.setTargetAtTime(base, now + DUCK_IN + DUCK_HOLD, DUCK_BACK);
    }
  }

  /** The bed to play: idempotent, so the game can say it every frame. `null` for none. */
  ambience(event: string | null) {
    if (event === this.wanted) return;
    this.wanted = event;
    this.switchBed();
  }

  private switchBed() {
    // None while muted: nothing to fetch for a bed no one hears.
    const c = this.ctx, event = this.muted ? null : this.wanted;
    if (!c) return;
    const old = this.bed;
    if (old && old.event === event) return;
    if (old) {
      const now = c.currentTime;
      old.out.gain.cancelScheduledValues(now);
      old.out.gain.setValueAtTime(old.out.gain.value, now);
      old.out.gain.linearRampToValueAtTime(0, now + BED_FADE);
      for (const k of old.copies) k.src.stop(now + BED_FADE + 0.05);
      setTimeout(() => old.out.disconnect(), (BED_FADE + 0.2) * 1000);
      this.bed = null;
    }
    const url = event ? this.urls(event)[0] : undefined;
    if (!event || !url) return;
    const out = this.bedChain(event, this.buses.amb);
    const bed: Bed = { event, out, copies: [], next: 0, buffer: null };
    this.bed = bed;
    void this.load(url).then(buf => {
      if (this.bed !== bed || !buf) return;
      bed.buffer = buf;
      this.copy(bed, c.currentTime, BED_FADE);
    });
  }

  /** A bed's way to `dest`: its level, the beds' EQ, then its own low-pass if it has one. Returns the way in. */
  private bedChain(event: string, dest: AudioNode) {
    const c = this.ctx!, out = c.createGain(), mix = mixOf(event);
    out.gain.value = mix.gain * this.labScale(event);
    const filter = (type: BiquadFilterType, hz: number, gain = 0, q = 0.707) => {
      const f = c.createBiquadFilter();
      Object.assign(f, { type });
      f.frequency.value = hz; f.gain.value = gain; f.Q.value = q;
      return f;
    };
    let node: AudioNode = out
      .connect(filter('highpass', BED_EQ.highpass))
      .connect(filter('highshelf', BED_EQ.shelf.hz, BED_EQ.shelf.db))
      .connect(filter('peaking', BED_EQ.dip.hz, BED_EQ.dip.db, BED_EQ.dip.q));
    if (mix.lowpass) node = node.connect(filter('lowpass', mix.lowpass));
    node.connect(dest);
    return out;
  }

  /** One copy of a bed from its start at `at`, fading in over `fade`; the next is laid `LOOP_FADE` before its end. */
  private copy(bed: Bed, at: number, fade: number) {
    const c = this.ctx!, buf = bed.buffer!;
    const src = c.createBufferSource(), g = c.createGain();
    src.buffer = buf;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(1, at + fade);
    const end = at + buf.duration, overlap = Math.min(LOOP_FADE, buf.duration / 4);
    g.gain.setValueAtTime(1, end - overlap);
    g.gain.linearRampToValueAtTime(0, end);
    src.connect(g).connect(bed.out);
    src.start(at);
    const k = { src, fade: g };
    bed.copies.push(k);
    src.onended = () => { g.disconnect(); bed.copies.splice(bed.copies.indexOf(k), 1); };
    bed.next = end - overlap;
  }

  /** The music to play: idempotent, as `ambience` is. `null` fades it out. */
  music(event: string | null) {
    if (event === this.tuneWanted) return;
    this.tuneWanted = event;
    this.switchTune();
  }

  /** A fight on or off: the music eases down a little in one. */
  combat(on: boolean) {
    if (on === this.fighting) return;
    this.fighting = on;
    const c = this.ctx;
    if (!c) return;
    const g = this.buses.music.gain;
    g.cancelScheduledValues(c.currentTime);
    g.setValueAtTime(g.value, c.currentTime);
    g.setTargetAtTime(this.musicLevel(), c.currentTime, COMBAT_EASE);
  }

  private musicLevel() { return this.fighting ? COMBAT_MUSIC : 1; }

  /** Fades a tune's level to `to` over `fade` seconds from now. */
  private fadeTune(t: Tune, to: number, fade: number) {
    const g = t.out.gain, now = this.ctx!.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(to, now + fade);
  }

  /**
   * The music the place wants, none while muted (so a muted visit fetches none). A tune left fades out, and if its
   * place is wanted back before it has gone, it comes back up where it is; one gone resumes later where it was left,
   * so a walk in and out of a door doesn't start the island's track over.
   */
  private switchTune(fade = MUSIC_FADE) {
    const c = this.ctx, event = this.muted || this.musicMuted ? null : this.tuneWanted;
    if (!c) return;
    const old = this.tune;
    if (old && old.event === event) return;
    if (old) {
      this.fadeTune(old, 0, fade);
      old.teardown = window.setTimeout(() => {
        this.fadingTunes.splice(this.fadingTunes.indexOf(old), 1);
        if (old.rest !== null) clearTimeout(old.rest);
        // Resting between plays, it starts over next time.
        this.left.set(old.event, old.rest !== null || old.el.ended ? 0 : old.el.currentTime);
        old.el.pause(); old.el.removeAttribute('src'); old.el.load(); old.out.disconnect();
      }, (fade + 0.2) * 1000);
      this.fadingTunes.push(old);
      this.tune = null;
    }
    const url = event ? this.urls(event)[0] : undefined;
    if (!event || !url) return;
    const back = this.fadingTunes.find(t => t.event === event);
    if (back) {
      clearTimeout(back.teardown!);
      back.teardown = null;
      this.fadingTunes.splice(this.fadingTunes.indexOf(back), 1);
      this.fadeTune(back, mixOf(event).gain, fade);
      this.tune = back;
      this.resume();
      return;
    }
    // Streamed, not decoded: minutes of music would be tens of megabytes as samples. A media fragment starts it where
    // it was left.
    const at = this.left.get(event) ?? 0;
    const el = new Audio(at > 1 ? `${url}#t=${at.toFixed(1)}` : url);
    el.preload = 'auto';
    const out = c.createGain();
    out.gain.setValueAtTime(0, c.currentTime);
    out.gain.linearRampToValueAtTime(mixOf(event).gain, c.currentTime + fade);
    c.createMediaElementSource(el).connect(out).connect(this.buses.music);
    const tune: Tune = { event, el, out, rest: null, teardown: null };
    // At its end, a rest before it plays again: a track with no clean loop shouldn't be heard looping.
    el.onended = () => {
      if (tune.rest !== null) return;
      tune.rest = window.setTimeout(() => {
        // Rested: from the start, now if it's still the place's, or when it's revived.
        tune.rest = null;
        el.currentTime = 0;
        if (this.tune === tune) this.resume();
      }, (MUSIC_REST[0] + random() * (MUSIC_REST[1] - MUSIC_REST[0])) * 1000);
    };
    this.tune = tune;
    this.resume();
  }

  /** Each frame: lays a bed's next copy a little ahead of when it starts. */
  update() {
    const c = this.ctx, bed = this.bed;
    if (!c || !bed?.buffer || c.state !== 'running') return;
    if (c.currentTime > bed.next - 0.5) this.copy(bed, Math.max(bed.next, c.currentTime), Math.min(LOOP_FADE, bed.buffer.duration / 4));
  }

  /** Sound off or on: faded over 80 ms rather than cut, so it doesn't click, and the context suspended once silent. */
  setMuted(muted: boolean) {
    this.muted = muted;
    try { localStorage.setItem(MUTED_KEY, muted ? '1' : '0'); } catch { /* not kept */ }
    const c = this.ctx;
    if (!c) return;
    if (!muted) this.resume();
    const g = this.master.gain, now = c.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(muted ? 0 : MASTER, now + 0.08);
    if (muted) setTimeout(() => this.resume(), 120);
    this.preload();
    this.switchBed();
    this.switchTune(0.4);
  }

  /** Music off or on, faded over 0.4 s. */
  setMusicMuted(muted: boolean) {
    this.musicMuted = muted;
    try { localStorage.setItem(MUSIC_KEY, muted ? '1' : '0'); } catch { /* not kept */ }
    this.switchTune(0.4);
  }

  // ------------------------------------------------------------------ the audition panel's (dev)

  /** Every event, its candidates, and the one picked. */
  catalogue(): { event: string; candidates: string[]; pick: string }[] {
    return [...BANK].filter(([event]) => !SETTLED.has(event)).map(([event, cands]) => ({ event, candidates: [...cands.keys()], pick: this.picks[event] ?? 'off' }));
  }

  choose(event: string, cand: string) {
    this.picks[event] = cand;
    if (DEV) try { localStorage.setItem(PICKS_KEY, JSON.stringify(this.picks)); } catch { /* not kept */ }
    if (this.ctx && !/^(amb|music)-/.test(event)) for (const url of this.urls(event)) void this.load(url);
    if (this.bed?.event === event) { const w = this.wanted; this.bed.event = ''; this.wanted = null; this.ambience(w); }
    if (this.tune?.event === event) { const w = this.tuneWanted; this.tune.event = ''; this.tuneWanted = null; this.music(w); }
  }

  picked() { return { ...this.picks }; }

  /** Plays an event's pick once, loading it first if need be; a bed or music takes over as the place's. */
  async preview(event: string) {
    this.start();
    const c = this.ctx!;
    // One at a time: the one previewed before is cut off.
    this.unpreview?.();
    this.unpreview = null;
    const kind = event.startsWith('music-') ? 'music' : event.startsWith('amb-') ? 'amb' : 'one-shot';
    if (kind === 'one-shot') {
      await Promise.all(this.urls(event).map(u => this.load(u)));
      this.play(event, { lab: true });
      this.unpreview = () => this.stop(event);
      return;
    }
    // Not soloed, a bed or music takes over as the place's, to be heard with the game.
    if (!this.solo) { if (kind === 'music') this.music(event); else this.ambience(event); return; }
    // Soloed, it plays on its own past the gates, until the next preview or solo's end.
    const url = this.urls(event)[0];
    if (!url) return;
    const out = c.createGain();
    out.connect(this.labOut);
    const fadeOut = () => {
      const now = c.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setValueAtTime(out.gain.value, now);
      out.gain.linearRampToValueAtTime(0, now + 0.15);
    };
    if (kind === 'music') {
      const el = new Audio(url);
      c.createMediaElementSource(el).connect(out);
      out.gain.value = mixOf(event).gain;
      void el.play().catch(() => {});
      this.unpreview = () => { fadeOut(); setTimeout(() => { el.pause(); el.removeAttribute('src'); el.load(); out.disconnect(); }, 200); };
    } else {
      const unpreview = () => { fadeOut(); setTimeout(() => out.disconnect(), 200); };
      this.unpreview = unpreview;
      const buf = await this.load(url);
      if (!buf || this.unpreview !== unpreview) return;
      const src = c.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(this.bedChain(event, out));
      src.start();
      this.unpreview = () => { unpreview(); src.stop(c.currentTime + 0.2); };
    }
  }

  /** Solo on: every sound of the game's (its one-shots, beds and music) goes silent; only the lab's previews are heard. */
  setSolo(on: boolean) {
    this.solo = on;
    if (!on) { this.unpreview?.(); this.unpreview = null; }
    this.gate();
  }

  isSolo() { return this.solo; }

  private gate(ramp = 0.08) {
    const c = this.ctx;
    if (!c) return;
    const now = c.currentTime;
    for (const g of Object.values(this.gates)) {
      const open = !this.solo;
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.linearRampToValueAtTime(open ? 1 : 0, now + ramp);
    }
  }
}

export const sound = new Sound();
if (DEV) (window as unknown as { sound: Sound }).sound = sound;
