// Cuts the game's sounds out of the sound libraries collected outside the repo (SFX_SRC, by default D:/cambc-sfx),
// as Opus: each event's pick (PICKS in src/audio/sound.ts) into src/audio/sfx/, so Vite hashes and serves it, and its
// other candidates into sfx-candidates/ (gitignored), to audition (in dev only) and never built, shipped or committed.
// Run: node scripts/sound/sfx.mjs [PREFIX,PREFIX...]; `--sort` cuts nothing, only moves the files already cut between the two
// folders to match PICKS (after a pick changes), so nothing is re-encoded.
//
// Each output is `<event>__<candidate>__<n>.ogg`: a game event (src/audio/sound.ts plays it), one candidate sound for
// it (the dev audition panel, ?sfx=lab, switches between them) and its variations, one picked at random each play.
// One-shots are cut to one take, faded, made mono and levelled so their loudest moment sits at -14 LUFS (true peaks
// held under -1 dBTP); ambience stays stereo, levelled on its integrated loudness to -26 LUFS, and is looped by the
// player's crossfade, so it needs no seamless cut. Music is whole tracks, stereo, levelled to -24 LUFS integrated.
// MIX in sound.ts then sets each event's place in the mix.
//
// Licences: Kenney's packs are CC0. The Sonniss GDC bundles allow use in a finished game without credit, but not
// redistribution as sound effects: ship only the trimmed excerpts the game plays, never whole files or libraries.
// The music is CC0: OpenGameArt's tracks, and Musopen's recordings of Chopin (on the Internet Archive).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SRC = process.env.SFX_SRC ?? 'D:/cambc-sfx';
const OUT = resolve(import.meta.dirname, '../../src/audio/sfx');
/** The candidates not picked: outside src/, so the build never sees them; sound.ts reads them in dev for the lab. */
const SPARE = resolve(import.meta.dirname, '../../sfx-candidates');
/** Each event's pick, read from sound.ts's PICKS ('off', or an event without one, keeps every candidate in SPARE). */
const PICKS = (() => {
  const ts = readFileSync(resolve(import.meta.dirname, '../../src/audio/sound.ts'), 'utf8'), at = ts.indexOf('const PICKS');
  return Object.fromEntries([...ts.slice(at, ts.indexOf('};', at)).matchAll(/'?([\w-]+)'?: '([\w-]+)'/g)].map(m => [m[1], m[2]]));
})();
const TMP = resolve(import.meta.dirname, '../../.tmp/sfx');
const only = process.argv.slice(2).find(a => !a.startsWith('--'))?.split(',');
const wanted = name => !only || only.some(p => name.startsWith(p));

const K = (pack, name) => `kenney/${pack}/Audio/${name}.ogg`;
const kenney = (pack, stem, n = 5) => Array.from({ length: n }, (_, i) => ({ file: K(pack, `${stem}_${String(i).padStart(3, '0')}`) }));
const S = (year, lib, name) => ({ file: `sonniss-${year}/${lib}/${name}` });
const SA = (year, lib, name) => ({ file: `sonniss-${year}/ambience/${lib}/${name}` });
/** Kenney's packs downloaded since the first (kenney-dl/<pack>/Audio/...). */
const KD = (pack, name) => ({ file: `kenney-dl/${pack}/Audio/${name}.ogg` });
/** Music (music/<site>/<track>/<file>): CC0, each checked on its own page (D:/cambc-sfx/SOURCES.md). */
const OGA = (track, name) => ({ file: `music/opengameart/${track}/${name}` });
/** A CC0 sound from OpenGameArt (each item's page in D:/cambc-sfx/SOURCES.md). */
const O = (item, name) => ({ file: `oga/${item}/${name}` });
/** A CC0 sound from Freesound, or one under Pixabay's licence (no credit needed); pages in D:/cambc-sfx/SOURCES.md. */
const FS = name => ({ file: `freesound/${name}` });
const PX = name => ({ file: `pixabay/${name}` });
const CHOPIN = track => ({ file: `music/archive-musopen-chopin/${track}/${track}.flac` });
/** Variations cut from one file holding several takes: each [start, end] in seconds, as silencedetect found them. */
const takes = (t, spans) => spans.map(([a, b]) => ({ ...t, start: Math.max(0, a - 0.02), dur: b - a + 0.06, hard: true }));

// Sources used more than once.
const DD_SLASH = S(2023, 'David Dumais Audio - Melee Weapons Sound Effects Pack 1', 'SWSH_Sword Slash Impact V2 Assorted 18_DDUMAIS_NONE.wav');
const BELLS = S(2023, 'CB Sound Design - Dreamcatcher - The Sound of Dreams & Magic', 'Enchanting_Bells_4.wav');
const HARP = S(2023, 'CB Sound Design - Dreamcatcher - The Sound of Dreams & Magic', 'Harp_Glissando_10b.wav');
const CHIME = S(2019, 'Airborne Sound - Crisis Accents', 'Impact,Sound Design,Hit,Chime,Resonant Hit,Chime Accent,Tinkle,Fast.wav');
const SHIMMER = SA(2026, 'Epic Stock Media - Strange Game Ambient Loops 3', 'MAGShim_Shimmer Loop Small Bell Metal Taps_ESM_SGA3.wav');
const POWER_UP = S(2026, 'Epic Stock Media - Anime Game', 'DSGNStngr_Power Up Bright Positive Successful Light Saturation Crash Shimmer 05_ESM_AG.wav');
const KNIFE_SWING = S(2018, 'Gamemaster Audio - Punch and Combat Sounds', 'whoosh_weapon_knife_swing_04.wav');
const ROPE_WHOOSH = S(2019, 'Rock The Speakerbox - Melee', 'MELEE - CK - ROPE WHOOSH Fast Light 01.wav');
const ROPE_TAKES = [[0, 0.36], [1.56, 1.82], [3.05, 3.42], [4.62, 4.9], [6.14, 6.35]];
const SPELL_WHOOSH = S(2023, 'CB Sound Design - Whoosh And Push', 'W_a_P_Spell_Whoosh_19.wav');
const ELEC_IMPACT = S(2020, 'David Dumais Audio - Electricity Magic 1', 'Magic_Spells_Impact_Electricity25.wav');
const ROCKS_19 = S(2020, 'PMSFX - Rocky Impacts', 'PM_RI_Designed_19 Rocks Impact Hit Big LFE Heavy Designed.wav');
const FLESH = S(2020, 'PMSFX - Bullet Bys &Impacts', 'PM_BBI_Bullet_Impact_Hit_Body_Flesh_25.wav');
const SPLAT = S(2026, 'Epic Stock Media - Tower Defense Game', 'WOODImpt_Hit Blood Spill Splat Wood Impact Light Hit Squelch Small Thump 03_ESM_TDG.wav');
const TRANSFORM = S(2020, 'David Dumais Audio - Magic Sound FX Pack 1', 'Magic_Transformation03.wav');
// Kenney's jingles that fall (their last note under their first, by an autocorrelation pitch estimate), for a death
// or a minigame lost: pizzicato, sax and steel drum, never the NES ones.
const JINGLE = (kind, n) => KD('music-jingles', `${kind} jingles/jingles_${kind === 'Pizzicato' ? 'PIZZI' : kind.toUpperCase()}${n}`);
const FALLING = {
  'pizzicato-fall': [JINGLE('Pizzicato', '01')],
  'pizzicato-fall-2': [JINGLE('Pizzicato', '14')],
  'pizzicato-drop': [JINGLE('Pizzicato', '15')],
  'sax-fall': [JINGLE('Sax', '01')],
  'sax-sigh': [JINGLE('Sax', '07')],
  'steel-fall': [JINGLE('Steel', '01')],
  'steel-fall-2': [JINGLE('Steel', '14')],
};
// Darker stings for a death: trailer downers (a hit falling in pitch), booms, sub drops, braams and a tolled bell.
const DOWNER = n => S(2020, 'Federico Soler Fernandez - Effective Trailer Downers', `Downer ${n}.wav`);
const BOOM = n => S(2019, 'Federico Soler Fernández - Effective Trailer Booms', `Boom ${n}.wav`);
const LOW_BOOM = S(2020, '344 Audio - Conspiracy Theory', 'Low Boom 3.wav');
const OMINOUS = {
  'downer-013': [{ ...DOWNER('013'), dur: 4.5, hard: true, fade: 1.5, curve: 'exp' }],
  'downer-049': [{ ...DOWNER('049'), dur: 4.5, hard: true, fade: 1.5, curve: 'exp' }],
  'downer-087': [DOWNER('087')],
  'downer-111': [DOWNER('111')],
  'sub-drop': [{ ...S(2020, '344 Audio - Trailer Instruments Designed', 'Sub Drop 2.wav'), dur: 3.5, hard: true, fade: 1.5, curve: 'exp' }],
  'low-boom': [LOW_BOOM],
  'boom-005': [BOOM('005')],
  'boom-036': [BOOM('036')],
  'deep-thud': [{ ...S(2019, 'Baxter Audio - IMPACT', '10 Hit Deep Thud.wav'), dur: 3 }],
  'kenney-low-boom': [KD('sci-fi-sounds', 'lowFrequency_explosion_000')],
  'bell-toll': [{ file: K('impact-sounds', 'impactBell_heavy_000') }],
  'braam-dark': [{ ...S(2020, 'Federico Soler Fernandez - Effective Trailer Braams', 'Braam 035 (G#).wav') }],
  'braam-creepy': [S(2026, 'Cinematic Sound Design - Ultra Transitions & Impacts', 'Transition Braam Slow Dark Creepy.wav')],
  'horror-piano': [{ ...S(2020, 'Async Audio - Trailer Reverses', 'Async Horror Piano.wav'), start: 3.5, dur: 3.5, hard: true, fade: 1.5, curve: 'exp' }],
  'stinger-low': [{ ...S(2018, 'Sir Bedlam Productions - Bedlam Stingers - Cinematic Horror Sound FX', 'Stinger-Low13.wav'), dur: 4 }],
  'stinger-string': [S(2018, 'Sir Bedlam Productions - Bedlam Stingers - Cinematic Horror Sound FX', 'Stinger-String5.wav')],
  'power-down-groan': [S(2018, 'Airborne Sound - Eclectic Whooshes', 'Whoosh,Sound Design,Power Down,Groan,Choppy,Very High.wav')],
};
// Bigger hits for a boss's reveal: braams, cinematic metal and booms.
const REVEAL_MORE = {
  'braam-013': [{ ...S(2020, 'Federico Soler Fernandez - Effective Trailer Braams', 'Braam 013 (B).wav'), dur: 4 }],
  'braams-07': [S(2020, 'Matias Vidal Saavedra -Filmmaker Ultimate Sounds', 'Braams_07.wav')],
  'dystopian-c': [{ ...S(2023, '344 Audio - Intense Trailer Elements', 'DSGNBram_Braam Dystopian C_344 Audio_Intense Trailer Elements.wav'), dur: 4, hard: true, fade: 1.5, curve: 'exp' }],
  'dystopian-bb': [{ ...S(2023, 'MatiasMacSD - Seclusion', 'DSGNBram_Braam Dystopian Bb 001_MMSD.wav'), dur: 4, hard: true, fade: 1.5, curve: 'exp' }],
  'dystopian-e': [{ ...S(2023, 'MatiasMacSD - Seclusion', 'DSGNBram_Braam Dystopian E 006_MMSD.wav'), dur: 4, hard: true, fade: 1.5, curve: 'exp' }],
  'evolving-braam': [{ ...S(2023, 'Justsoundeffects - Transition Whooshes Vol. 1', 'WHSH_Whoosh Evolving Braam_JSE_TW1.wav'), dur: 5, hard: true, fade: 2, curve: 'exp' }],
  'haunted-metal': [{ ...S(2024, 'Jake Fielding - Haunted Metal Vol.1 - Cinematic Hits & Impacts', 'DSGNBoom_Cinematic Metallic Hit, Boom, Trailer, Sub_JF_Haunted Metal Vol 1_02.wav'), start: 0.6, dur: 4 }],
  'haunted-metal-2': [{ ...S(2024, 'Jake Fielding - Haunted Metal Vol.1 - Cinematic Hits & Impacts', 'DSGNBoom_Cinematic Metallic Hit, Boom, Trailer, Sub_JF_Haunted Metal Vol 1_18.wav'), start: 1.2, dur: 4 }],
  'cinematic-hit': [{ ...S(2024, 'Mechanical Wave - Cinematic Feel', 'DSGNBoom_Cinematic Hit_MWSFX_CF 05.wav'), dur: 4 }],
  'geophonic-hit': [{ ...S(2023, '344 Audio - Geophonic Design Vol. 2', 'DSGNBoom_Cinematic Hit 2_344 Audio_Geophonic Design Vol 2.wav'), dur: 4 }],
  'boom-hit': [S(2020, 'Matias Vidal Saavedra -Filmmaker Ultimate Sounds', 'Boom_Hit_01.wav')],
  'cymbal-swell': [{ ...S(2020, 'Soundopolis - Bowed Cymbal HD', 'Cymbal Stinger_Designed_5.1_Fienup_002.wav'), start: 1, dur: 4, hard: true, fade: 1.5, curve: 'exp' }],
  'bell-toll': [{ file: K('impact-sounds', 'impactBell_heavy_000') }],
};
// Mite's recall: a take held 3.75 s, as the channel, from `start`, faded over its last `fade` s.
const CHANNEL = (src, start = 0, fade = 0.6) => [{ ...src, start, dur: 3.75, hard: true, fade }];
const ARCANE = S(2019, 'Sound Spark LLC - Magic Spells, Buffs and Attacks', 'Arcane_Spell_Doppler_Shift_03.wav');

/** event -> candidate -> takes: { file, start?, dur? } in seconds. */
/** Barrage's hit's candidates: its own, and offered for Stellar's shower's hit too. */
const BARRAGE_HIT = {
  'glass-heavy': kenney('impact-sounds', 'impactGlass_heavy'),
  'plate-glass': [{ ...S(2019, 'Airborne Sound - Elements Glass', 'Glass,Plate Glass,Thick,Break,Topple,Schoeps.wav'), dur: 1.25 }],
  'ice-shatter': [{ ...S(2026, 'Epic Stock Media - Tower Defense Game', 'ICEBrk_Skill Freeze Whoosh Break Impact Layered Movement Shatter 03_ESM_TDG.wav'), dur: 2.2 }],
  'shatter-ice': [{ ...S(2019, '3maze - IMPACTUS', 'shatter_ice_001.wav'), dur: 1.11 }],
  'glass-debris': [{ ...S(2023, 'BluezoneCorp - Broken Glass', 'Bluezone_BC0274_glass_impact_break_falling_debris_004.wav'), dur: 1.14 }],
  'glass-break-2': [{ ...S(2023, 'BluezoneCorp - Broken Glass', 'Bluezone_BC0274_glass_impact_break_002.wav'), dur: 0.84 }],
  'bottle-smash': [{ ...S(2019, '3maze - FINAL IMPACT', 'glass_bottle_smash_005.wav'), dur: 1.43 }],
  'ice-crushed': [{ ...S(2026, 'Alexander Kopeikin - 100 kHz Designed Ice', 'ice, block of ice crushed, heavy-015.wav'), dur: 2.2 }],
  'glass-crush': [{ ...S(2019, 'Airborne Sound - Elements Glass', 'Glass,Crush,Debris,Compress,Constant,Heavy,Violent,Uneasy,Neumann.wav'), dur: 2.03 }],
  // Layered: a shatter over a heavy rock impact, for weight.
  'crash-ice-rock': [{ layers: [
    { ...S(2019, '3maze - IMPACTUS', 'shatter_ice_001.wav'), dur: 1.11 },
    { ...S(2020, 'PMSFX - Shattering Bricks', 'PM_SB_DESIGNED_IMPACT_48 Impact brick rock dirt gravel designed multi LFE.wav'), dur: 1.86, db: -5 },
  ] }],
  'crash-glass-rock': [{ layers: [
    { ...S(2023, 'BluezoneCorp - Broken Glass', 'Bluezone_BC0274_glass_impact_break_falling_debris_004.wav'), dur: 1.14, hp: 250 },
    { ...S(2020, 'PMSFX - Rocky Impacts', 'PM_RI_Designed_7 Rocks Impact Hit Big LFE Heavy Designed.wav'), dur: 1.3, db: -5 },
  ] }],
};

const SOUNDS = {
  // --------------------------------------------------------------- ambience (outdoors)
  // Each island's own (Game.bed picks by the island's theme).
  'amb-meadow': {
    'coniferous-noon': [{ ...SA(2024, 'Justsoundeffects - Forest Ambiences', 'BIRDSong_Spring Noon Coniferous Forest Coal Tit Wind_JSE_FA.wav'), start: 3, dur: 55 }],
    'forest-edge': [{ ...SA(2024, 'Justsoundeffects - Forest Ambiences', 'AMBForst_Spring Afternoon Edge of Mixed Forest Yellowhammer Eurasian Blackcap Tree Pipit Insects_JSE_FA.wav'), start: 4, dur: 55 }],
    'inmotion-forest': [{ ...SA(2024, 'InMotionAudio - The Forest', 'AMBForst_Forest04_InMotionAudio_TheForestSamples.wav'), start: 2, dur: 55 }],
  },
  'amb-autumn': {
    'leaves-owls': [{ ...SA(2024, 'Justsoundeffects - Forest Ambiences', 'BIRDPrey_Spring Night Deciduous Forest Many Tawny Owls Wind Leaves Rustling_JSE_FA.wav'), start: 2, dur: 48 }],
    coast: [{ ...SA(2018, 'Soundrangers - Nature Ambience', 'coastal_ambience_01_120_loop.wav'), dur: 55 }],
    stream: [{ ...SA(2018, 'Soundrangers - Hydrology Streams, Rivers And Lakes', 'stream_08_60_loop.wav'), dur: 55 }],
  },
  'amb-snow': {
    'winter-wind': [{ ...SA(2019, 'Borys Peter - Blowing winds', 'wind winter open space v2.wav'), start: 10, dur: 55 }],
    blustery: [SA(2018, 'Soundrangers - Wind', 'wind_blustery_08_loop.wav')],
  },
  'amb-barren': {
    'desert-wind': [{ ...SA(2018, 'Soundrangers - Wind', 'wind_desert_01_60_loop.wav'), dur: 55 }],
    'wind-gusts': [SA(2019, 'Borys Peter - Blowing winds', 'wind blowing mike v1.wav')],
  },
  'amb-slate': {
    lapping: [{ ...SA(2018, 'Soundrangers - Hydrology Streams, Rivers And Lakes', 'lake_waves_lapping_gentle_02_60_loop.wav'), dur: 55 }],
    coast: [{ ...SA(2018, 'Soundrangers - Nature Ambience', 'coastal_ambience_01_120_loop.wav'), start: 60, dur: 55 }],
  },
  // --------------------------------------------------------------- ambience (rooms; minigames borrow these in Game.bed)
  'amb-coliseum': {
    crowd: [{ ...SA(2019, 'Rock The Speakerbox - Hero', 'HERO - CK - CROWD Fight 02.wav') }],
    'crowd-movement': [{ ...SA(2019, 'Coll Anderson - The Battle Crowd Collection Add on', 'EFX INT FS House Party Movement Fast 06 C.wav'), start: 0.9, dur: 27 }],
  },
  'amb-museum': {
    'dream-drone': [{ ...SA(2023, 'CB Sound Design - Dreamcatcher - The Sound of Dreams & Magic', 'Dream_Drone_09.wav'), start: 5, dur: 55 }],
    'magical-water': [{ ...SA(2019, 'Sound Ex Machina - Endless Drones', 'Illusion&Mystery - Magical Water.wav') }],
  },
  'amb-cave': {
    'eerie-cave': [{ ...SA(2019, 'Articulated Sounds - Ghosts Return', 'ATMO EERIE Cave, Water Drips, Emptyness, Howling Interior Wind, Oppressive, LOOP.wav'), dur: 60 }],
    drips: [SA(2018, 'Soundrangers - Hydrology Bubbles and Splashes', 'cave_drips_05_30_loop.wav')],
  },
  'amb-fire': {
    woodstove: [SA(2018, 'UberDuo - The Cabin Audio Playset', 'FireCracklingInAWoodstove.wav')],
    'small-fire': [SA(2018, 'The Sound Keeper - Small Fire', 'sm-fire-firewood-small-03-DPAmono.wav')],
    crackling: [SA(2026, 'Epic Stock Media - Synthesized Nature Loops and Sounds', 'FIREBurn_Loop Elements Fire Crackling Crunchy Flame Burn 03_ESM_SNLS.wav')],
  },
  'amb-hum': {
    buzz: [S(2026, 'InMotionAudio - Arc', 'ELECBuzz_Buzz27_InMotionAudio_Arc.wav')],
    'electric-loop': [S(2020, 'David Dumais Audio - Magic Sound FX Pack 1', 'Magic_Bonus_ElectricityLoop33.wav')],
    electricity: [S(2020, 'David Dumais Audio - Electricity Magic 1', 'Magic_Ambience_Electricity01.wav')],
  },
  'amb-hall': {
    spellbound: [{ ...S(2026, 'Alexander Kopeikin - Emotion and Magic', 'magic, drone, tension, spellbound, evanescence-002.wav'), start: 1, dur: 58 }],
    'mystic-forest': [SA(2026, 'Epic Stock Media - Strange Game Ambient Loops 3', 'DSGNSynth_Dark Loop Mystic Forest Tonal Steady Synth_ESM_SGA3.wav')],
    'winter-wind': [{ ...SA(2019, 'Borys Peter - Blowing winds', 'wind winter open space v2.wav'), start: 80, dur: 55 }],
  },
  'amb-night': {
    crickets: [{ ...SA(2018, 'Soundrangers - Nature Ambience', 'forest_alpine_crickets_01_60_loop.wav') }],
    'swamp-night': [{ ...SA(2018, 'Soundrangers - Nature Ambience', 'swamp_ambience_night_05_120_loop.wav'), dur: 55 }],
  },
  'amb-ether': {
    'eternity-phrase': [SA(2023, 'BluezoneCorp - Eternity - Ethereal Ambient', 'Bluezone_BC0273_eternity_synth_texture_melodic_phrase_004_02.wav')],
    'better-world': [SA(2023, 'BluezoneCorp - Better World - Ethereal Ambient Samples', 'Bluezone_BC0276_better_world_synth_texture_melodic_phrase_soft_01_01.wav')],
  },
  // --------------------------------------------------------------- footsteps
  'step-grass': {
    kenney: kenney('impact-sounds', 'footstep_grass'),
    'dry-grass': [
      { ...S(2020, 'PMSFX - STEPS Dry Grass & Shrubs', 'PM_SDGS_113 Footstep Step Dry Grass Shrubs Pine Needles Meadow .wav'), start: 0.17, dur: 0.46 },
      { ...S(2020, 'PMSFX - STEPS Dry Grass & Shrubs', 'PM_SDGS_14 Footstep Step Dry Grass Shrubs Pine Needles Meadow .wav'), dur: 0.6 },
      { ...S(2020, 'PMSFX - STEPS Dry Grass & Shrubs', 'PM_SDGS_186 Footstep Step Dry Grass Shrubs Pine Needles Meadow .wav'), dur: 0.32 },
    ],
    'kenney-dirt': Array.from({ length: 10 }, (_, i) => ({ file: K('rpg-audio', `footstep0${i}`) })),
  },
  // The autumn islands' ground (Game.ts's ground()): it starts on grass's pick, so nothing changes until one is chosen.
  'step-leaves': {
    kenney: kenney('impact-sounds', 'footstep_grass'),
    'leaves-walk': takes(S(2018, 'Sounds Visual - Footsteps on Leaves', 'FX3280 Walking Faster Leaves Foley Foosteps.wav'), [[0.8, 1.23], [1.28, 1.73], [2.01, 2.46], [2.6, 3.0500000000000003], [3.22, 3.6700000000000004], [3.86, 4.31]]),
    'leaves-shuffle': takes(S(2018, 'Sounds Visual - Footsteps on Leaves', 'FX3300 Slow Shuffling 2 Leaves Foley Footsteps.wav'), [[1.42, 1.85], [2.44, 2.84], [4.1, 4.51], [4.99, 5.36], [5.91, 6.36], [7.08, 7.53]]),
  },
  'step-snow': {
    kenney: kenney('impact-sounds', 'footstep_snow'),
    'ice-crunch': [
      S(2018, 'Gamemaster Audio - Footstep and Foley Sounds', 'footstep_ice_crunchy_run_01.wav'),
      S(2018, 'Gamemaster Audio - Footstep and Foley Sounds', 'footstep_ice_crunchy_run_02.wav'),
    ],
    // Sonniss, added for audition: single steps cut from walks.
    'light-snow': takes(S(2018, 'Alexander Fokshtein - Snow Steps', 'Snow Footstep Light Slow.wav'), [[0.09, 0.34], [0.96, 1.38], [2.11, 2.56], [3.08, 3.45], [3.95, 4.4], [4.95, 5.28]]),
  },
  'step-stone': {
    concrete: kenney('impact-sounds', 'footstep_concrete'),
    'kenney-dirt': Array.from({ length: 10 }, (_, i) => ({ file: K('rpg-audio', `footstep0${i}`) })),
    // Sonniss, added for audition:
    'dirt-gravel': [{ ...S(2019, 'PMSFX - STEPS Dirt & Gravel', 'PM_SDNG_Single_Step_Footstep_46.wav'), dur: 0.5 }, { ...S(2019, 'PMSFX - STEPS Dirt & Gravel', 'PM_SDNG_Single_Step_Footstep_19.wav'), dur: 0.5 }],
  },
  'step-floor': {
    concrete: kenney('impact-sounds', 'footstep_concrete'),
    wood: kenney('impact-sounds', 'footstep_wood'),
    carpet: kenney('impact-sounds', 'footstep_carpet'),
  },
  // Pushing into or out of a bush outdoors, over the footstep (Game.ts's fxMove, as fx/rustle.ts shivers its blades).
  'step-bush': {
    // A hand through green leaves and twigs: each gesture's first 0.45 s, from its onset (silencedetect at -40 dB).
    brush: takes({ ...S(2018, 'Articulated Sounds - Rustle Tones', 'RUSTLE Studio performed green leaves twigs brush moves.LR.wav'), fade: 0.2 },
      [[2.18, 2.63], [3.83, 4.28], [15.12, 15.57], [16.91, 17.36], [19.81, 20.26], [23.02, 23.47], [25.78, 26.23], [27.38, 27.83]]),
    // Four quick swishes of dry bamboo leaves, each whole.
    'bamboo-swish': takes(S(2023, 'Rogue Waves - Druid Magic', 'SWSH_Dry Bamboo Leaf Swishes 1_RogueWaves_DruidMagic.wav'), [[0.03, 0.55], [0.95, 1.5], [2.04, 2.58], [2.8, 3.3]]),
    // Dry leaves handled: crunchier, nearer the autumn islands. Slices of one continuous take.
    'leaves-pile': takes({ ...S(2018, 'Soundrangers - Foley Elements Foliage', 'leaves_pile_pick_up_04.wav'), fade: 0.2 }, [[0.4, 0.85], [1.0, 1.45], [1.6, 2.05], [2.2, 2.65]]),
    // A foot dragged through dry grass and shrubs: one take, its drag.
    'grass-drag': [{ ...S(2020, 'PMSFX - STEPS Dry Grass & Shrubs', 'PM_SDGS_213 Footstep Step Dry Grass Skid Drag.wav'), start: 0.2, dur: 0.5, hard: true, fade: 0.2 }],
  },
  // --------------------------------------------------------------- Prism
  // Her basic attack: a crystal bolt, heard as it lands.
  'prism-bolt': {
    'glass-light': kenney('impact-sounds', 'impactGlass_light'),
    'glass-medium': kenney('impact-sounds', 'impactGlass_medium'),
    'glass-break': [{ ...S(2024, 'Mechanical Wave - Glass', 'GLASBrk_Glass Break Hit_04_MWSFX_GL.wav'), dur: 0.95 }],
  },
  // Barrage: crystals lobbed for 650 ms, then shattering on the area.
  'prism-barrage-cast': {
    'crystal-whoosh': [{ ...S(2026, 'Epic Stock Media - Elemental Mutation Whooshes and Impacts', 'GLASMvmt_Whoosh Glass Crystal Fragments Sharp Shards Dry 05_ESM_EMWI.wav'), dur: 0.7, hard: true }],
    'ice-whoosh': [{ ...S(2019, 'Articulated Sounds - Magic Elements vol.1', 'MAGIC ICE Whoosh, Ice Bloc, Debris 01.wav'), dur: 1.0 }],
    // Cut to the crystal whoosh's 0.7 s, so it ends as Barrage's crash lands.
    'epic-whoosh': [{ ...S(2023, 'CB Sound Design - Whoosh And Push', 'W_a_P_Epic_Whoosh_8.wav'), start: 0.35, dur: 0.7, hard: true }],
  },
  'prism-barrage-hit': BARRAGE_HIT,
  // Prism Beam: a unit spell that stuns, landing within a few hundred ms.
  'prism-beam': {
    'light-spell': [{ ...S(2026, 'Epic Stock Media - Fantasy Game 2 - Sound Kit for Enchanted Realms', 'MAGAngl_Magic Light Spell Enchantment Potion Effect Tonal Bright 03_ESM_FG2.wav'), dur: 2.6 }],
    'ice-cast': [S(2020, 'David Dumais Audio - Ice & Frost Magic 1', 'Magic_Spells_CastShort_Ice_General24.wav')],
    'ice-buff': [{ ...S(2019, 'Sound Spark LLC - Magic Spells, Buffs and Attacks', 'Ice_Spell_Ice_Spell_Buff_Positive_02.wav'), dur: 1.12 }],
  },
  'prism-beam-hit': {
    'ice-impact': [{ ...S(2020, 'David Dumais Audio - Ice & Frost Magic 1', 'Magic_Spells_Impact_Ice13.wav'), dur: 2.25 }],
    'glass-heavy': kenney('impact-sounds', 'impactGlass_heavy'),
  },
  // --------------------------------------------------------------- the other champions (spells.ts tags each effect)
  // Melee blows, by what strikes (spells.ts's VOICES pitches each champion's): blades, fists, claws.
  'hit-blade': {
    'dd-slash': [DD_SLASH],
    'axe-flesh': takes(S(2024, 'Justsoundeffects - Melee Weapons', 'WEAPAxe_Long Two-Handed Axe Flesh Hit_JSE_MW.wav'), [[0, 0.69], [2.44, 3.16], [4.84, 5.76], [7.25, 7.87], [9.63, 10.28]]),
    'sword-cuts': takes(S(2026, '344 Audio - Historical Weapons Vol. 2', 'WEAPSwrd_Sword Slide Cuts, Metallic, Impact CM4 2_344 Audio_Medieval Weapons Vol 2.wav'), [[0.15, 0.57], [2.26, 2.67], [4.34, 4.73], [6.35, 6.75], [8.49, 8.94]]),
    'metal-swing': [{ ...S(2026, 'David Dumais Audio - Melee Weapons Sound Effects Pack 2', 'METLImpt_METAL SWING HIT Weapon Swing To Metallic Body Impact And Resonant Tail 01_DDUMAIS_MWP2.wav'), dur: 0.9 }],
  },
  'hit-punch': {
    'body-punch': takes(S(2026, '344 Audio - Cinematic Fight Vol. 1', 'FGHTImpt_4 x Punch, Body 02_344 Audio_Cinematic Fight Vol 1.wav'), [[0.16, 0.46], [1.14, 1.55], [2.18, 2.48], [3.18, 3.55]]),
    'kenney-punch': kenney('impact-sounds', 'impactPunch_medium'),
    'deep-punch': [
      S(2018, 'The Chris Alan - Hand-to-Hand Combat - Body Hits & Vocal Excursions', 'Hand-to-Hand Combat - Body Hits - Deep Punch 02.wav'),
      S(2020, 'PMSFX - Lethal Blow', 'PM_LB_DESIGNED_PUNCH_SIMPLE_CLEAN_DEEP_48.wav'),
    ],
    'kenney-heavy': kenney('impact-sounds', 'impactPunch_heavy'),
  },
  'hit-claw': {
    'heavy-thud': takes(S(2026, 'David Dumais Audio - Melee Weapons Sound Effects Pack 2', 'SWSH_SWING IMPACTS Quick Heavy Weapon Swing To Thud Impact Var 01_DDUMAIS_MWP2.wav'), [[0, 0.95], [3.01, 4.03], [6.06, 6.8], [9.06, 9.96], [12.07, 12.65]]),
    'leather-smack': takes(S(2019, 'Rock The Speakerbox - Melee', 'MELEE - CK - FLOG Leather Hit Smack 01.wav'), [[0, 0.27], [2.78, 2.97], [5.48, 5.67], [8.19, 8.37], [10.87, 11.04]]),
    'tail-hit': [{ ...S(2018, 'Olivier Girardot - Monsters', 'Monster Tail Hit on Chainmail.wav'), dur: 1.0 }],
    flesh: [FLESH, SPLAT],
  },
  // A shot landing: magic (stars, wisps, Cassi's blast), and an arrow or feather.
  'hit-magic': {
    creation: [S(2020, 'David Dumais Audio - Spells Magic 1', 'Magic_Spells_Impact_Creation20.wav')],
    explosion: [S(2020, 'David Dumais Audio - Magic Sound FX Pack 1', 'Magic_Explosion_Short19.wav')],
    'air-impact': [{ ...S(2020, 'David Dumais Audio - Air Magic 1', 'Magic_Spells_Impact_Air24.wav'), dur: 1.1 }],
    chime: [{ ...CHIME, dur: 1.2 }],
  },
  'hit-arrow': {
    splat: [SPLAT],
    spear: takes(S(2026, '344 Audio - Historical Weapons Vol. 2', 'WEAPBlnt_Spear And Stick Impact, Wooden MKH 2_344 Audio_Medieval Weapons Vol 2.wav'), [[0, 0.2], [0.65, 0.85], [1.31, 1.55], [1.98, 2.15]]),
    flesh: [FLESH],
    'kenney-wood': kenney('impact-sounds', 'impactWood_light'),
  },
  // Shots as they leave.
  'bow-shot': {
    bow: [S(2019, '2496SoundEffects - Super Heroes Sound Design', "Hawk's Arrow Flies Bow and Arrow shoot 2.wav")],
    'rope-whoosh': takes(ROPE_WHOOSH, ROPE_TAKES),
    'knife-swing': [KNIFE_SWING],
  },
  'vesper-feather': {
    'high-swing': [S(2020, 'David Dumais Audio - Weapon Sounds - Weapon Swings', 'MeleeSwingsPack_96khz_Stereo_HighSwings15.wav')],
    'knife-swing': [KNIFE_SWING],
    'rope-whoosh': takes(ROPE_WHOOSH, ROPE_TAKES),
  },
  'stellar-stars': {
    shimmer: [{ ...SHIMMER, start: 2, dur: 0.9, hard: true, fade: 0.35 }, { ...SHIMMER, start: 11, dur: 0.9, hard: true, fade: 0.35 }, { ...SHIMMER, start: 23, dur: 0.9, hard: true, fade: 0.35 }],
    chime: [{ ...CHIME, dur: 0.9 }],
    bells: [{ ...BELLS, start: 6.4, dur: 1.0 }, { ...BELLS, start: 12.9, dur: 1.0 }],
    arcane: [{ ...ARCANE, dur: 1.2 }],
  },
  'willow-wisps': {
    'air-whistle': [{ ...S(2020, 'David Dumais Audio - Air Magic 1', 'Magic_Spells_CastShort_Air_Whistling04.wav'), dur: 1.1 }],
    'ghost-whoosh': [{ ...S(2020, 'Fox Audio Post-Production - Ghost Whoosh - Male&Female', 'SFX_Ghost_Whoosh_Female_05.wav'), dur: 1.6 }],
    'spell-whoosh': [SPELL_WHOOSH],
  },
  'cassi-blast': {
    push: [S(2020, 'David Dumais Audio - Spells Magic 1', 'Magic_Spells_CastShort_Push14.wav')],
    'life-tap': [{ ...S(2019, 'Sound Spark LLC - Magic Spells, Buffs and Attacks', 'Dark_Spell_Life_Tap_03.wav'), dur: 1.0 }],
    'neutral-cast': [{ ...S(2018, 'SoundMorph - ELEMENTAL', 'Elemental - Neutral Cast Single_2.wav'), dur: 1.2 }],
  },
  'cassi-blue-blast': {
    'water-cast': [{ ...S(2020, 'David Dumais Audio - Water Magic 1', 'Magic_Spells_CastShort_Water_General07.wav'), dur: 1.4 }],
    'water-blast': [S(2018, 'Gamemaster Audio - Magic and Spell Sounds', 'water_blast_projectile_spell_03.wav')],
    'water-combo': [{ ...S(2020, 'David Dumais Audio - Water Magic 1', 'Magic_Spells_CastLong_Combo_WaterCombo02.wav'), dur: 1.6 }],
  },
  'cassi-blue-hit': {
    'water-impact': [{ ...S(2020, 'David Dumais Audio - Water Magic 1', 'Magic_Spells_Impact_Water_Low23.wav'), dur: 2.15 }],
    'water-explosion': [S(2023, 'David Dumais Audio - Magic Sound FX Pack 2', 'MagicPack2_WaterExplosions_Explosion2-004.wav')],
    'bubble-hit': [S(2026, '344 Audio - Elemental Palette Designed Vol. 1', 'WATRMisc_Water, Liquid Impact, Bubble, Sci Fi, Hit 04_344 Audio_Elemental Palette Designed Vol 1.wav')],
  },
  'cassi-stun-wave': {
    arcane: [ARCANE],
    swirl: [{ ...S(2019, 'Airborne Sound - Eclectic Whooshes 2', 'Whoosh,Sound Design,Swirl,Airy,Diffuse,Medium Slow,2.wav'), start: 1.1, dur: 1.8 }],
    transformation: [{ ...TRANSFORM, dur: 1.5 }],
  },
  // Spells.
  'sleep-arrow-hit': {
    bells: [{ ...BELLS, start: 6.4, dur: 1.8 }],
    harp: [{ ...HARP, dur: 1.8 }],
    'air-charm': [{ ...S(2020, 'David Dumais Audio - Air Magic 1', 'Magic_Spells_CastLong_Air_Charm02.wav'), start: 0.74, dur: 1.8 }],
    'chime-sleep': [O('chimey-ui-sounds', 'Chime_Sleep.mp3')],
    'sparkling-star': [FS('462095__lilmati__sparkling-star-01.wav')],
    'sparkle-flourish': [FS('844398__skyspeira__mysterious-sparkle-flourish.wav')],
    'item-sparkle': [FS('545238__mr_fritz__item-sparkle.wav')],
    'magic-spell-4': [O('magic-spell-sfx', 'magical_4.ogg')],
    'magic-spell-6': [O('magic-spell-sfx', 'magical_6_0.ogg')],
    'bell-10': [S(2018, 'CB_Sounddesign – ACTIVATION UI & HUD Sound Effects Library', 'Bell_10_b.wav')],
    'synth-chimes': [{ ...S(2023, 'BluezoneCorp - Eternity - Ethereal Ambient', 'Bluezone_BC0273_eternity_synth_chimes_texture_001.wav'), start: 0.75, dur: 2, hard: true, fade: 0.9, curve: 'exp' }],
    chime: [CHIME],
    'bell-ding': [O('bell-dingschimes', 'bell_ding1.wav'), O('bell-dingschimes', 'bell_ding2.wav')],
  },
  // Stellar's asteroids: a rush down as cast, then the rain of impacts from the first landing.
  'stellar-shower': {
    'epic-whoosh': [{ ...S(2023, 'CB Sound Design - Whoosh And Push', 'W_a_P_Epic_Whoosh_8.wav'), start: 0.35, dur: 1.0 }],
    'ice-fly-by': [{ ...S(2018, 'L.A. Sounds - Transitions 001', 'Long Ice Fly-by.wav'), dur: 1.0 }],
  },
  'stellar-shower-hit': {
    meteors: [{ ...S(2023, 'David Dumais Audio - Magic Sound FX Pack 2', 'MagicPack2_Earth_MeteorShower003.wav'), start: 5.4, dur: 1.8 }],
    'meteors-late': [{ ...S(2023, 'David Dumais Audio - Magic Sound FX Pack 2', 'MagicPack2_Earth_MeteorShower003.wav'), start: 18.3, dur: 1.8 }],
    'falling-rocks': [{ ...S(2019, 'Articulated Sounds - Magic Elements vol.1', 'GROUND IMPACT Large, Falling Rocks, Various 04.wav'), dur: 1.8 }],
    // Barrage's hit's options too (BARRAGE_HIT), to try for the shower's.
    ...BARRAGE_HIT,
  },
  'stellar-beam': {
    'power-up': [POWER_UP],
    'electric-surge': [{ ...S(2018, 'Gamemaster Audio - Magic and Spell Sounds', 'electric_surge_blast_04.wav'), dur: 1.4 }],
    'light-spell': [{ ...S(2026, 'Epic Stock Media - Fantasy Game 2 - Sound Kit for Enchanted Realms', 'MAGAngl_Magic Light Spell Enchantment Potion Effect Tonal Bright 03_ESM_FG2.wav'), dur: 2.0 }],
  },
  // Ryth's beams down out of the sky, a stun on the area.
  'sky-beams': {
    'electric-impact': [{ ...ELEC_IMPACT, dur: 2.0 }],
    'electric-cast': [{ ...S(2019, 'Rock The Speakerbox - Sorcery', 'SORCERY - DESIGNED - MAGIC ELECTRIC Cast Large.wav'), dur: 2.2 }],
    'electric-tonal': [{ ...S(2026, 'Epic Stock Media - Elemental Mutation Whooshes and Impacts', 'ELECMisc_Impact Electric Tonal Deep Movement Motion Hiss Glitch 01_ESM_EMWI.wav'), dur: 2.0 }],
    surge: [{ ...S(2018, 'Gamemaster Audio - Magic and Spell Sounds', 'electric_surge_blast_04.wav'), dur: 1.5 }],
  },
  // Marcella's and Ren's crescent.
  slash: {
    'sword-slice': [{ ...S(2026, 'Epic Stock Media - Tower Defense Game', 'DSGNStngr_Action Deploy Units Sword Slice Special Move Layered Swish 04_ESM_TDG.wav'), dur: 0.9 }],
    'blade-scrape': [S(2026, 'David Dumais Audio - Melee Weapons Sound Effects Pack 2', 'METLFric_SWING SCRAPE Swift Melee Weapon Swing With A Long Blade 14_DDUMAIS_MWP2.wav')],
    'sword-swish': [{ ...S(2018, 'L.A. Sounds - Transitions 001', 'Sword Slide Swish.wav'), start: 0.28, dur: 0.65 }],
    'large-swing': [S(2023, 'David Dumais Audio - Melee Weapons Sound Effects Pack 1', 'SWSH_Swing 3 Large 03_DDUMAIS_NONE.wav')],
  },
  // Every Attack Reset (and Issac's): a blade's ring as the fists bump.
  'attack-reset': {
    'kenney-draw': [{ file: K('rpg-audio', 'drawKnife1') }, { file: K('rpg-audio', 'drawKnife2') }, { file: K('rpg-audio', 'drawKnife3') }],
    unsheathe: takes(S(2019, 'Rock The Speakerbox - Hero', 'HERO - DESIGNED - SWORD Unsheathe.wav'), [[0.31, 1.82], [3.65, 5.3], [8.73, 10.56]]),
    sheath: [S(2023, 'David Dumais Audio - Melee Weapons Sound Effects Pack 1', 'METLFric_Designed Metal Sword Sheath 04_DDUMAIS_NONE.wav')],
    'metal-click': [{ file: K('rpg-audio', 'metalClick') }, { file: K('rpg-audio', 'metalLatch') }],
  },
  // Every dash, the bosses' too.
  dash: {
    airy: [S(2019, 'Airborne Sound - Airy Whooshes', 'Whoosh,Sound Design,Airy,Full,Forceful,Soft.wav')],
    swoosh: [S(2019, '3maze - Zwoosh', 'swoosh_meta_L_R_006.wav')],
    swing: [S(2020, 'David Dumais Audio - Weapon Sounds - Weapon Swings', 'MeleeSwingsPack_96khz_Stereo_NormalSwings39.wav')],
    'spell-whoosh': [SPELL_WHOOSH],
  },
  // Heart of Ruin's landing: spikes and bolts on every tile around, a heavy crash.
  'ruin-slam': {
    'rock-zap': [{ layers: [{ ...ROCKS_19, dur: 0.96 }, { ...ELEC_IMPACT, dur: 1.4, db: -8 }] }],
    rocks: [ROCKS_19],
    'gore-smash': [S(2026, 'Epic Stock Media - Halloween Game - Haunted House and Horror Audio Scare Kit', 'GORESplt_Gore Designed Transient Heavy Impact Smash 01_ESM_HALG.wav')],
    'trailer-smash': [{ ...S(2019, 'Federico Soler Fernandez - Effective Trailer Hits & Impacts', 'Smash B.wav'), dur: 2.2 }],
  },
  heal: {
    harp: [{ ...HARP, dur: 2.0 }],
    // The harp as it rings out (to 2.8 s, then faded over 1.2 s), its ring dying faster: the same body, then a decay
    // falling steadily in dB, about 60 dB over 0.7 s; or cut at 2 s and gone in about 0.6 s.
    'harp-ring-fast': [{ ...HARP, dur: 4, hard: true, fade: 1.2, curve: 'exp' }],
    'harp-ring-faster': [{ ...HARP, dur: 3, hard: true, fade: 1, curve: 'exp' }],
    // The same harp, shorter: cut sooner, or its run played quicker at the same pitch. It still sounds full where it's
    // cut, so each fades over about half its length rather than stopping.
    // harp-short (picked) dies away from 0.7 s at a steady 45 dB a second, so it ends without a drop.
    'harp-short': [{ ...HARP, dur: 2.9, hard: true, fade: 2.2, curve: 'exp' }],
    'harp-medium': [{ ...HARP, dur: 1.8, hard: true, fade: 1 }],
    'harp-quick': [{ layers: [{ ...HARP, dur: 2.6, hard: true, fade: 1.3, tempo: 1.6 }] }],
    'harp-quicker': [{ layers: [{ ...HARP, dur: 2.6, hard: true, fade: 1.3, tempo: 2 }] }],
    'harp-rising': [{ ...S(2018, 'Sounds Visual - 50 Flat Design Sound Effects', '33 FX3184 Ascending Harp Glissando.wav'), dur: 1.9, hard: true, fade: 0.9 }],
    'ice-buff': [S(2019, 'Sound Spark LLC - Magic Spells, Buffs and Attacks', 'Ice_Spell_Ice_Spell_Buff_Positive_02.wav')],
    'power-up': [POWER_UP],
    'air-charm': [{ ...S(2020, 'David Dumais Audio - Air Magic 1', 'Magic_Spells_CastLong_Air_Charm02.wav'), start: 0.74, dur: 2.2 }],
    'cure-1': [O('cure-magic', 'Cure1.wav')],
    'cure-3': [O('cure-magic', 'Cure3.wav')],
    'cure-5': [O('cure-magic', 'Cure5.wav')],
    'cure-6': [O('cure-magic', 'Cure6.wav')],
    'cure-7': [O('cure-magic', 'Cure7.wav')],
    'health-restore': [O('magic-words-healing-sound-effect', 'health_restore.wav')],
    'magic-light': [{ ...S(2026, 'Epic Stock Media - Fantasy Game 2 - Sound Kit for Enchanted Realms', 'MAGAngl_Magic Light Spell Enchantment Potion Effect Tonal Bright 03_ESM_FG2.wav'), dur: 2.0 }],
    bells: [BELLS],
    transformation: [{ ...TRANSFORM, dur: 1.3 }],
  },
  // Varg's and Heart of Ruin's bubble: up, and popping as it lapses.
  'shield-up': {
    transformation: [{ ...TRANSFORM, dur: 1.3 }],
    'bubble-hit': [S(2026, '344 Audio - Elemental Palette Designed Vol. 1', 'WATRMisc_Water, Liquid Impact, Bubble, Sci Fi, Hit 04_344 Audio_Elemental Palette Designed Vol 1.wav')],
    'glass-shimmer': [{ ...S(2020, 'Articulated Sounds - Magic Elements vol.2', 'MAGIC GENERIC Texture, Shimmer, Processed Glass, Reversed Layer, Disturbing, High.wav'), start: 2, dur: 1.3 }],
    'force-field': [KD('sci-fi-sounds', 'forceField_000')],
    'force-field-2': [KD('sci-fi-sounds', 'forceField_002')],
    'force-field-3': [KD('sci-fi-sounds', 'forceField_004')],
    'shield-hum': [{ ...S(2018, 'SoundMorph - FUTURE WEAPONS 3', 'Future Weapons 3 - Shield_03.wav'), dur: 1.5, hard: true, fade: 0.5 }],
    'electro-magnetic': [S(2019, 'PMSFX - Obscure Frequencies', 'Electro_Magnetic_One_Shots_61.wav')],
    'electro-swell': [S(2019, 'PMSFX - Obscure Frequencies', 'Electro_Magnetic_One_Shots_113.wav')],
    'ice-buff': [S(2019, 'Sound Spark LLC - Magic Spells, Buffs and Attacks', 'Ice_Spell_Ice_Spell_Buff_Positive_02.wav')],
    charge: [S(2018, 'Gamemaster Audio - Magic and Spell Sounds', 'casting_charge_matter_grow_04.wav')],
    'magic-light': [{ ...S(2026, 'Epic Stock Media - Fantasy Game 2 - Sound Kit for Enchanted Realms', 'MAGAngl_Magic Light Spell Enchantment Potion Effect Tonal Bright 03_ESM_FG2.wav'), dur: 1.6 }],
    'power-up': [POWER_UP],
  },
  'shield-pop': {
    'bottle-pop': takes(S(2024, 'Mechanical Wave - Glass', 'GLASMisc_Glass Bottle Open_01_MWSFX_GL.wav'), [[1.3, 1.48], [2.04, 2.43]]),
    bubbles: [{ ...S(2018, 'SoundMorph - ELEMENTAL', 'Elemental - Water Bubbles Big_4.wav'), dur: 0.6 }],
    'glass-small': [S(2023, 'BluezoneCorp - Broken Glass', 'Bluezone_BC0274_glass_impact_break_small_014.wav')],
  },
  // Shared: the stars of a stun, a struck gem or gold cluster, a blow on the player, a boss's body going down.
  stun: {
    chime: [{ ...CHIME, dur: 1.4 }],
    shimmer: [{ ...SHIMMER, start: 2, dur: 1.3, hard: true, fade: 0.5 }, { ...SHIMMER, start: 11, dur: 1.3, hard: true, fade: 0.5 }],
    bells: [{ ...BELLS, start: 2.0, dur: 1.4 }],
    bulbul: [S(2019, '3maze - IMPACTUS', 'key_hit_single_bulbul_011.wav')],
  },
  'cluster-gem': {
    'kenney-glass': Array.from({ length: 5 }, (_, i) => ({ file: K('interface-sounds', `glass_00${i + 1}`) })),
    'glass-small': [S(2023, 'BluezoneCorp - Broken Glass', 'Bluezone_BC0274_glass_impact_break_small_014.wav')],
    'glass-light': kenney('impact-sounds', 'impactGlass_light'),
  },
  'cluster-gold': {
    'kenney-coins': [{ file: K('rpg-audio', 'handleCoins') }, { file: K('rpg-audio', 'handleCoins2') }],
    'handling-coins': [S(2023, 'CB Sound Design - Essential Sounds Vol.01 Coins', 'handling_coins_7.wav')],
    chips: Array.from({ length: 4 }, (_, i) => KD('casino-audio', `chips-collide-${i + 1}`)),
  },
  hurt: {
    'kenney-soft': kenney('impact-sounds', 'impactSoft_heavy'),
    'kenney-punch': kenney('impact-sounds', 'impactPunch_heavy'),
    'deep-punch': [S(2018, 'The Chris Alan - Hand-to-Hand Combat - Body Hits & Vocal Excursions', 'Hand-to-Hand Combat - Body Hits - Deep Punch 02.wav')],
  },
  'body-fall': {
    dirt: [S(2019, 'Red Libraries - Bodyfall', 'RL_bodyfall_Dirt_M4_Close_Stereo_Hard_Impact_10.wav')],
    concrete: [S(2019, 'Red Libraries - Bodyfall', 'RL_bodyfall_Concrete_Generic_Feet_Mid_Mono_Med_Impact_02.wav')],
    'armor-drop': [S(2020, 'SmartSoundFX – Medieval', 'ARMOR Body Drop Chain Leather Short 02.wav')],
    'body-slam': [S(2018, 'The Chris Alan - Hand-to-Hand Combat - Body Hits & Vocal Excursions', 'Hand-to-Hand Combat - Body Hits - Body Slam Floor 08.wav')],
    'wood-soft': [S(2019, 'Red Libraries - Bodyfall', 'RL_bodyfall_Wood_Rustic_M2_Distant_Mono_Soft_Impact_07.wav')],
    'metal-grid': [S(2019, 'Red Libraries - Bodyfall', 'RL_bodyfall_Metal_Grid_M3_Close_Stereo_Hard_Impact_07.wav')],
    'low-thud': [S(2020, 'Shapeforms - Hit & Punch', 'IMPACT_LOW_THUD_10.wav')],
    'deep-thud': [{ ...S(2019, 'Baxter Audio - IMPACT', '10 Hit Deep Thud.wav'), dur: 1.5 }],
    'dirt-collapse': [{ ...S(2018, 'Soundrangers - Foley Elements Rocks, Dirt And Stone', 'dirt_collapse_05.wav'), dur: 2.2 }],
    'kenney-soft': [{ file: K('impact-sounds', 'impactSoft_heavy_000') }, { file: K('impact-sounds', 'impactSoft_heavy_002') }],
    'kenney-plate': [{ file: K('impact-sounds', 'impactPlate_heavy_000') }, { file: K('impact-sounds', 'impactPlate_heavy_002') }],
    'drop-leather': [{ file: K('rpg-audio', 'dropLeather') }],
  },
  // --------------------------------------------------------------- monsters (pitched per kind in sound.ts)
  'monster-wake': {
    'dumais-call': [
      S(2020, 'David Dumais Audio - Monster Sound FX Pack 1', 'Monster4_Call2.wav'),
      S(2023, 'David Dumais Audio - Monster Sound FX Pack 2', 'MonsterPack2_Monster10_Call09.wav'),
    ],
    werewolf: [{ ...S(2026, 'Epic Stock Media - Halloween Game - Haunted House and Horror Audio Scare Kit', 'CREABeast_Creature Werewolf Growl Menacing Monstrous 06_ESM_HALG.wav'), start: 0.19, dur: 2.4 }],
    roar: [S(2023, 'David Dumais Audio - Monster Sound FX Pack 2', 'MonsterPack2_LargeMonster11_Roar03.wav')],
  },
  'monster-attack': {
    bite: [S(2018, 'Olivier Girardot - Monsters', 'Monster Bite 3.wav')],
    'dumais-attack': [S(2023, 'David Dumais Audio - Monster Sound FX Pack 2', 'MonsterPack2_Monster06_Attack13.wav')],
    mouth: [S(2020, 'David Dumais Audio - Monster Sound FX Pack 1', 'Monster11_Mouth2.wav')],
    punch: kenney('impact-sounds', 'impactPunch_medium'),
  },
  'monster-death': {
    'dumais-death': [S(2020, 'David Dumais Audio - Monster Sound FX Pack 1', 'Monster9_Death10.wav')],
    'dumais-death-2': [{ ...S(2023, 'David Dumais Audio - Monster Sound FX Pack 2', 'MonsterPack2_Monster09_Death02.wav'), dur: 3.7 }],
    'twinhead': [S(2018, 'Lukas Tvrdon - 6Monsters', '6Monsters_TwinHead_Death_03.wav')],
  },
  // A golem's rock and a monolith's beam, landing on their warned tiles.
  'monster-slam': {
    'rock-designed': [{ ...S(2020, 'PMSFX - Rocky Impacts', 'PM_RI_Designed_7 Rocks Impact Hit Big LFE Heavy Designed.wav'), dur: 1.3 }],
    'rock-single': [{ ...S(2020, 'PMSFX - Rocky Impacts', 'PM_RI_Source_53 Rocks Impact Hit Single Stone.wav'), dur: 0.86 }],
    'falling-rocks': [{ ...S(2019, 'Articulated Sounds - Magic Elements vol.1', 'GROUND IMPACT Large, Falling Rocks, Various 04.wav'), dur: 3.35 }],
  },
  // --------------------------------------------------------------- music (Game.ts's tune picks by place)
  // Whole tracks, calm and acoustic: piano, harp, strings, guitar. Each plays once, then rests (sound.ts's MUSIC_REST).
  'music-meadow': {
    bluebonnet: [OGA('bluebonnet', 'bluebonnet_in_b_major.wav')],
    'afternoon-nap': [OGA('afternoon-nap', 'afternoon_nap.flac')],
    'meadow-thoughts': [OGA('meadow-thoughts', 'meadow_thoughts.ogg')],
    'nocturne-op9-no2': [CHOPIN('nocturne-op9-no2')],
  },
  'music-snow': {
    'first-snow': [OGA('first-snow-1', 'first_snow.flac')],
    'harmony-in-the-mists': [OGA('harmony-in-the-mists', 'harmony_in_the_mists.flac')],
    berceuse: [CHOPIN('berceuse-op57')],
  },
  'music-autumn': {
    catmint: [OGA('catmint', 'catmint_in_c_major.ogg')],
    'barque-sur-le-lac': [OGA('barque-sur-le-lac', 'Komiku_-_04_-_Barque_sur_le_lac.mp3')],
    'nocturne-e-minor': [CHOPIN('nocturne-e-minor-op72')],
  },
  'music-mesa': {
    'un-desert': [OGA('un-desert', 'Komiku_-_08_-_Un_desert.mp3')],
    'long-winter': [OGA('long-winter', 'long_winter.wav')],
  },
  'music-cave': {
    daydream: [OGA('daydream-0', 'daydream_no_rain.flac')],
    contemplation: [OGA('contemplation-0', 'contemplation.mp3')],
  },
  'music-rooms': {
    'first-light': [OGA('first-light-particles', 'first_light_particles.wav')],
    'another-august': [OGA('another-august', '013_Another_August.mp3')],
  },
  // --------------------------------------------------------------- the player's moments, the bosses' extras
  // Stings: a boss's reveal, a win, a death. Acoustic and orchestral, never chiptune (Kenney's NES jingles are left out).
  reveal: {
    gong: [S(2024, 'Orbital Emitter - Cinematic Transitions for Editors Volume 2', '80,TheGong.wav')],
    'dragon-reveal': [{ ...S(2024, 'Orbital Emitter - Cinematic Transitions for Editors Volume 2', '08,DragonReveal - dramatic and recap.wav'), dur: 3.7 }],
    mystery: [S(2023, 'InspectorJ - RPG Orchestral Essentials (Music FX)', 'Mystery_01-11_Ensemble-Large_WET.wav')],
    braam: [{ ...S(2026, 'Jake Fielding - Cinematic Horn Braams', 'DSGNBram____Cinematic Horn Braam, Epic, Cinematic, Dark, Instrument, Huge-32.wav'), dur: 5 }],
    'braam-2': [{ ...S(2026, 'Jake Fielding - Cinematic Horn Braams', 'DSGNBram____Cinematic Horn Braam, Epic, Cinematic, Dark, Instrument, Huge-67.wav'), dur: 5 }],
    'braam-d': [{ ...S(2020, 'Federico Soler Fernandez - Effective Trailer Braams', 'Braam 004 (D).wav'), dur: 5, hard: true, fade: 2 }],
    'braam-g': [{ ...S(2020, 'Federico Soler Fernandez - Effective Trailer Braams', 'Braam 029 (G).wav'), dur: 4.5, hard: true, fade: 2 }],
    'braam-creepy': [S(2026, 'Cinematic Sound Design - Ultra Transitions & Impacts', 'Transition Braam Slow Dark Creepy.wav')],
    'pot-gong': [{ ...S(2020, 'Eiravaein Works - 48Kilos', 'PotGong,strike,medium,destructive,longfade,C#,inside,flex.wav'), dur: 5, hard: true, fade: 2 }],
    'oga-gong': [O('100-cc0-sfx', 'gong_01.ogg')],
    'oga-gong-2': [O('100-cc0-sfx', 'gong_02.ogg')],
    'transition-mystery': [{ ...S(2019, 'MatiasMacSD - UNSOLVED', 'Transition_Mystery-08.wav'), dur: 4, hard: true, fade: 1.5 }],
    astonishment: [{ ...S(2026, 'Alexander Kopeikin - Emotion and Magic', 'magic, energy flow, astonishment-001.wav'), start: 0.6, dur: 2.5 }],
    ...REVEAL_MORE,
  },
  victory: {
    discovery: [{ ...S(2023, 'InspectorJ - RPG Orchestral Essentials (Music FX)', 'Discovery_01-03_Organ-A_WET.wav'), dur: 6 }],
    success: [S(2019, 'Chris Logsdon - Ambient Puzzle SFX Pack', 'Success 2a.wav')],
    pizzicato: [KD('music-jingles', 'Pizzicato jingles/jingles_PIZZI03'), KD('music-jingles', 'Pizzicato jingles/jingles_PIZZI10')],
    steel: [KD('music-jingles', 'Steel jingles/jingles_STEEL03'), KD('music-jingles', 'Steel jingles/jingles_STEEL10')],
  },
  death: {
    'failure-piano': [S(2023, 'InspectorJ - RPG Orchestral Essentials (Music FX)', 'Failure_05-01_Piano-A_DRY.wav')],
    'failure-ensemble': [S(2023, 'InspectorJ - RPG Orchestral Essentials (Music FX)', 'Failure_01-10_Ensemble-Small_DRY.wav')],
    fail: [S(2019, 'Chris Logsdon - Ambient Puzzle SFX Pack', 'Fail 3a.wav')],
    ...FALLING,
    ...OMINOUS,
  },
  // A minigame's result, smaller than a boss's.
  'game-win': {
    success: [S(2019, 'Chris Logsdon - Ambient Puzzle SFX Pack', 'Success 2a.wav')],
    pizzicato: [KD('music-jingles', 'Pizzicato jingles/jingles_PIZZI03')],
    'power-up': [POWER_UP],
  },
  'game-lose': {
    fail: [S(2019, 'Chris Logsdon - Ambient Puzzle SFX Pack', 'Fail 3a.wav')],
    'failure-ensemble': [S(2023, 'InspectorJ - RPG Orchestral Essentials (Music FX)', 'Failure_01-10_Ensemble-Small_DRY.wav')],
    'failure-piano': [S(2023, 'InspectorJ - RPG Orchestral Essentials (Music FX)', 'Failure_05-01_Piano-A_DRY.wav')],
    'access-denied': [S(2020, 'David Dumais Audio - UI Menu', 'Access_Denied_High_DDM16.wav')],
    'dd-low': [S(2020, 'David Dumais Audio - UI Menu', 'Transitions_Low_DDM16.wav')],
    ...FALLING,
    // Smaller and darker: a power-down, an error, a low boom, a short downer.
    'power-down': [S(2020, 'David Dumais Audio -SCI-FI UI', 'PowerDown_DDM40_Wav.wav')],
    'power-down-2': [S(2020, 'David Dumais Audio - Sci-Fi Systems', 'PowerDown_DDM19.wav')],
    'power-off': [O('machine-shutting-down', 'MachinePowerOff.ogg')],
    'power-down-groan': OMINOUS['power-down-groan'],
    'kenney-error': [{ file: K('interface-sounds', 'error_004') }],
    'low-boom': [LOW_BOOM],
    'boom-036': [BOOM('036')],
    'downer-111': [DOWNER('111')],
  },
  respawn: {
    'ice-buff': [S(2019, 'Sound Spark LLC - Magic Spells, Buffs and Attacks', 'Ice_Spell_Ice_Spell_Buff_Positive_02.wav')],
    astonishment: [{ ...S(2026, 'Alexander Kopeikin - Emotion and Magic', 'magic, energy flow, astonishment-001.wav'), start: 0.6, dur: 2.5 }],
    'tiny-transition': [S(2018, 'SoundBits - Tiny Transitions', 'Tiny-Transition_010.wav')],
    // The champion swap's own sound (champ-swap's dispell).
    dispell: [FS('817464__qubodup__magic-dispell.wav')],
  },
  // The teleport's beam: out in 0.36 s, in over 0.42.
  'teleport-out': {
    rising: [{ ...S(2018, 'L.A. Sounds - Transitions 001', 'Long Rising Whoosh.wav'), fade: 0.12 }],
    'reverse-explosion': [{ ...S(2019, 'Rock The Speakerbox - Sorcery', 'SORCERY - CK - EFFECT Reverse Explosion 02.wav'), start: 4.6, dur: 1.85 }],
    ethereal: [{ ...S(2019, 'Ambisound - Ethereal Breaths', 'Ethereal Breaths - Long Rvb Whooshes.wav'), start: 0.25, dur: 2.25 }],
    // CC0, OpenGameArt and Kenney (added for audition):
    fins: [O('teleport', '172206__fins__teleport.wav')],
    'teleport-spell': [O('teleport-spell', 'teleport.wav')],
    portal: [O('portal-sound/PortalSFX', 'porta.ogg')],
    erase: [O('erase-escape', 'erase_0.wav')],
    'air-move': [O('air-woosh-move', 'air_move.wav')],
    'force-field': [KD('sci-fi-sounds', 'forceField_000')],
    // Freesound (CC0) and Sonniss, added for audition:
    'fs-teleport': [FS('441225__lilmati__teleport.wav')],
    'teleport-rpg': [FS('563542__colorscrimsontears__teleport-rpg.wav')],
    'riser-pop': [FS('761563__stuniverso__magic-riser-and-a-pop.wav')],
    'spawn-whoosh': [FS('422730__grubzyy__s_spawn_whoosh.wav')],
    'mallet-gliss-up': [S(2019, 'InspectorJ - Piano Mallet Strikes and FX', 'Piano_MetalMallet_Gliss_Mid_Asc_Leg_Damp_14.wav')],
    'flutter-riser': [{ ...S(2019, 'L.A. Sounds - Transitions 003', 'Reverse Flutter Riser 01.wav'), start: 3.8 }],
  },
  'teleport-in': {
    'ice-flyby': [S(2018, 'L.A. Sounds - Transitions 001', 'Long Ice Fly-by.wav')],
    'tiny-transition': [S(2019, 'SoundBits - Tiny Transitions 2', 'Tiny-Transitions-2_281.wav')],
    ethereal: [{ ...S(2019, 'Ambisound - Ethereal Breaths', 'Ethereal Breaths - Long Rvb Whooshes.wav'), start: 9.71, dur: 2.46 }],
    // CC0, OpenGameArt and Kenney (added for audition):
    fins: [O('teleport', '172206__fins__teleport.wav')],
    'teleport-spell': [O('teleport-spell', 'teleport.wav')],
    portal: [O('portal-sound/PortalSFX', 'porta.ogg')],
    'air-move': [O('air-woosh-move', 'air_move.wav')],
    'force-field': [KD('sci-fi-sounds', 'forceField_001')],
    // Freesound (CC0) and Sonniss, added for audition:
    'fs-teleport': [FS('441225__lilmati__teleport.wav')],
    'spawn-whoosh': [FS('422730__grubzyy__s_spawn_whoosh.wav')],
    'sparkling-star': [FS('462095__lilmati__sparkling-star-01.wav')],
    'sparkle-flourish': [FS('844398__skyspeira__mysterious-sparkle-flourish.wav')],
    'mallet-gliss-down': [S(2019, 'InspectorJ - Piano Mallet Strikes and FX', 'Piano_MetalMallet_Gliss_VeryHigh_Desc_Leg_6.wav')],
  },
  'champ-swap': {
    flutter: [{ ...S(2018, 'L.A. Sounds - Transitions 001', 'Quick Modulating Flutter.wav'), fade: 0.3 }],
    'tiny-transition': [S(2018, 'SoundBits - Tiny Transitions', 'Tiny-Transition_066.wav')],
    cloth: [{ file: K('rpg-audio', 'cloth2') }, { file: K('rpg-audio', 'cloth3') }],
    // CC0, OpenGameArt (added for audition):
    'magic-spell-1': [O('magic-spell-sfx', 'magical_1_0.ogg')],
    'magic-spell-4': [O('magic-spell-sfx', 'magical_4.ogg')],
    'magic-spell-6': [O('magic-spell-sfx', 'magical_6_0.ogg')],
    cure: [O('cure-magic', 'Cure1.wav'), O('cure-magic', 'Cure2.wav')],
    'time-morph': [O('wind-hit-time-morph', 'qubodup-slomo1.wav')],
    megaswosh: [O('wind-hit-time-morph', 'qubodup-megaswosh1.wav'), O('wind-hit-time-morph', 'qubodup-megaswosh2.wav')],
    // Freesound (CC0) and Sonniss, added for audition:
    'magic-whoosh': [FS('715784__dustywind__magic-whoosh.wav')],
    'item-sparkle': [FS('545238__mr_fritz__item-sparkle.wav')],
    dispell: [FS('817464__qubodup__magic-dispell.wav')],
    'sword-gleam': [S(2019, 'L.A. Sounds - Transition Movement Pack 002', 'Sword Ring Scrape Gleam 02.wav')],
    'power-whoosh': [S(2019, 'L.A. Sounds - Transition Movement Pack 002', 'Power Whoosh Large 05.wav')],
    'vacuum-whoosh': [S(2019, 'L.A. Sounds - Transition Movement Pack 002', 'Whoosh Vacuum Movement Medium.wav')],
  },
  // Each gem or gold bit reaching the player; many come in a spray, so these are small.
  'loot-gem': {
    'kenney-glass': Array.from({ length: 6 }, (_, i) => ({ file: K('interface-sounds', `glass_00${i + 1}`) })),
    'glass-light': kenney('impact-sounds', 'impactGlass_light'),
  },
  'loot-gold': {
    'kenney-coins': [{ file: K('rpg-audio', 'handleCoins') }, { file: K('rpg-audio', 'handleCoins2') }],
    'coins-handling': [S(2023, 'CB Sound Design - Essential Sounds Vol.01 Coins', 'handling_coins_7.wav')],
    'coin-drop': [S(2019, 'Shapeforms - The Mint - Coins and Money', 'Coins_Drop_Carpet_06.wav')],
    // Sonniss, added for audition:
    'gold-on-coins': [{ ...S(2020, 'The Sound Pack Tree - Money', '262703 - Drop Couple of Gold Coins on Coins 03.wav'), dur: 0.6 }],
    'coin-drop-wood': takes(S(2018, 'Effectsworks - COINAGE', 'Coin_Wood_Table_Singles_Drop_Spin_Takes_5.wav'), [[0.41, 0.86], [7.45, 7.9]]),
  },
  // The altar: the gems given, then the crystal's burst.
  'tribute-give': {
    bells: [{ ...BELLS, dur: 2 }],
    'magic-light': [S(2026, 'Epic Stock Media - Fantasy Game 2 - Sound Kit for Enchanted Realms', 'MAGAngl_Magic Light Spell Enchantment Potion Effect Tonal Bright 03_ESM_FG2.wav')],
  },
  'tribute-burst': {
    'power-up': [POWER_UP],
    gong: [S(2024, 'Orbital Emitter - Cinematic Transitions for Editors Volume 2', '80,TheGong.wav')],
  },
  'ward-launch': {
    'air-swirl': [{ ...S(2019, 'Articulated Sounds - Magic Elements vol.1', 'MAGIC AIR Large Whoosh, Swirl, Wind Gust, Foliage 01.wav'), dur: 2 }],
    flutter: [{ ...S(2018, 'L.A. Sounds - Transitions 001', 'Quick Modulating Flutter.wav'), fade: 0.3 }],
    ethereal: [{ ...S(2019, 'Ambisound - Ethereal Breaths', 'Ethereal Breaths - Long Rvb Whooshes.wav'), start: 18.4, dur: 1.95 }],
  },
  // A line of dialogue shown.
  talk: {
    'kenney-pluck': [{ file: K('interface-sounds', 'pluck_001') }, { file: K('interface-sounds', 'pluck_002') }],
    'book-flip': [{ file: K('rpg-audio', 'bookFlip1') }, { file: K('rpg-audio', 'bookFlip2') }, { file: K('rpg-audio', 'bookFlip3') }],
    // CC0, OpenGameArt (added for audition):
    pop: [O('3-pop-sounds/3pops', 'pop1.ogg'), O('3-pop-sounds/3pops', 'pop2.ogg'), O('3-pop-sounds/3pops', 'pop3.ogg')],
    'bubble-pop': [O('bubbles-pop', 'pop.ogg')],
    'chime-confirm': [O('chimey-ui-sounds', 'Chime_Confirm.mp3')],
    'bell-ding': [O('bell-dingschimes', 'bell_ding1.wav'), O('bell-dingschimes', 'bell_ding2.wav'), O('bell-dingschimes', 'bell_ding3.wav')],
    paper: [O('100-cc0-sfx', 'paper_01.ogg'), O('100-cc0-sfx', 'paper_02.ogg'), O('100-cc0-sfx', 'paper_03.ogg')],
    'page-flip': [O('10-book-page-flips', 'book_flip.5.ogg'), O('10-book-page-flips', 'book_flip.6.ogg'), O('10-book-page-flips', 'book_flip.7.ogg')],
    // Freesound (CC0), Pixabay and Sonniss, added for audition:
    'fs-pluck': [FS('244056__crislostaudio__pluck.wav')],
    'pluck-1': [FS('578807__nomiqbomi__pluck-1.mp3')],
    snap: [FS('388958__jackieaz__soft-two-finger-snap.wav')],
    'flip-page': [FS('188485__rofd__flip-page.wav')],
    'page-flipping': [FS('466375__carlerichudon10__page-flipping.wav')],
    'turn-a-page': [PX('creatorshome-turn-a-page-336933.mp3')],
    'book-page': [S(2019, 'PMSFX - Books Alive', 'PM_BA_BOOK_6_14 Book, Paper, Page Turn.wav')],
    // Sonniss, added for audition (a line of dialogue: heard often, so short and soft):
    'balafon': [S(2020, 'Scoba Sounds - Scoba Ui Essentials', 'BALAFON - NOTIF OCT UP.wav')],
    marimba: [S(2019, '3maze - UI FX', 'marimba_tone_007.wav')],
    'scatter-plops': [S(2019, 'L.A. Sounds - Game & UI Interface 001', 'Scatter Plops 04.wav')],
    'triple-click': [S(2019, 'L.A. Sounds - Game & UI Interface 001', 'Triple Click 01.wav')],
    'wood-piece': [{ ...S(2023, 'CB Sound Design - Board Games - Gamedesigners Audio Toolkit 01', 'medium_wooden_pieces_on_cardboard_7.wav'), dur: 0.5 }],
    'dd-low': [S(2020, 'David Dumais Audio - UI Menu', 'Transitions_Low_DDM16.wav')],
  },
  // Mite: its gold cluster appearing and taken, its recall.
  'gold-appear': {
    'coins-fall': [S(2023, 'CB Sound Design - Essential Sounds Vol.01 Coins', 'falling_coins_rotation_1.wav')],
    'coin-slide': [S(2019, 'Shapeforms - The Mint - Coins and Money', 'Coin_Slide_Carpet.wav')],
  },
  'gold-taken': {
    'many-coins': [S(2023, 'CB Sound Design - Essential Sounds Vol.01 Coins', 'many_coins_12.wav')],
    'coin-sack': [S(2019, 'Shapeforms - The Mint - Coins and Money', 'Coins_In_Sack_Held_By_Drawstring_06.wav')],
  },
  // A recall's 3.75 s channel, and the arrival home.
  'recall-start': {
    astral: [{ ...S(2026, 'Alexander Kopeikin - Emotion and Magic', 'magic, energy flow, astral travel-015.wav'), start: 0.43, dur: 3.75, hard: true, fade: 0.6 }],
    charge: [S(2018, 'Gamemaster Audio - Magic and Spell Sounds', 'casting_charge_matter_grow_04.wav')],
    // Each 3.75 s, as the recall: long casts and drones held, or risers cut to peak as it ends.
    'portal-wind': CHANNEL(S(2018, 'Gamemaster Audio - Magic and Spell Sounds', 'dark_portal_wind_effect_04.wav'), 0.25),
    'air-magic': CHANNEL(S(2020, 'David Dumais Audio - Air Magic 1', 'Magic_Ambience_Air19.wav'), 0.5, 0.8),
    'air-charm': CHANNEL(S(2020, 'David Dumais Audio - Air Magic 1', 'Magic_Spells_CastLong_Air_Charm02.wav'), 0.74),
    'electric-cast': CHANNEL(S(2020, 'David Dumais Audio - Electricity Magic 1', 'Magic_Spells_CastLong_Electricity11.wav')),
    'electric-loop': CHANNEL(S(2020, 'David Dumais Audio - Magic Sound FX Pack 1', 'Magic_Bonus_ElectricityLoop33.wav')),
    'dark-cast': CHANNEL(S(2020, 'David Dumais Audio - Spells Magic 1', 'Magic_Spells_CastLong_Combo_Dark02.wav')),
    'water-cast': CHANNEL(S(2020, 'David Dumais Audio - Water Magic 1', 'Magic_Spells_CastLong_Combo_WaterCombo02.wav')),
    spellbound: CHANNEL(S(2026, 'Alexander Kopeikin - Emotion and Magic', 'magic, drone, tension, spellbound, evanescence-002.wav'), 0.6),
    'dream-drone': CHANNEL(S(2023, 'CB Sound Design - Dreamcatcher - The Sound of Dreams & Magic', 'Dream_Drone_09.wav'), 1.5, 0.8),
    'cinenergy': CHANNEL(S(2019, 'PMSFX - Cinenergy', 'PM_CNE_76.wav'), 0.75, 1),
    'cinenergy-2': CHANNEL(S(2019, 'PMSFX - Cinenergy', 'PM_CNE_87.wav'), 1, 1),
    'shepard-rise': CHANNEL(S(2020, 'Sound Spark LLC - Drone Shepard Tones', 'Drone_Tonal_Enigmatic_Saw_Shepard_Tone_Pitch_Rising.wav')),
    'shepard-rise-2': CHANNEL(S(2020, 'Sound Spark LLC - Drone Shepard Tones', 'Drone_Tonal_Two_Toned_Shepard_Tone_Pitch_Rising.wav')),
    'flutter-riser': CHANNEL(S(2019, 'L.A. Sounds - Transitions 003', 'Reverse Flutter Riser 01.wav'), 2.1, 0.2),
    'riser': CHANNEL(S(2020, '344 Audio - Trailer Instruments Designed', 'Riser 9.wav'), 1.1, 0.1),
    'time-bend': CHANNEL(S(2023, '344 Audio - Cymbals From Hell', 'Time Bending Risers 21.wav'), 2.5, 0.15),
    'strings-riser': CHANNEL(S(2024, 'Orbital Emitter - Cinematic Transitions for Editors Volume 2', '112,StringsSectionRiser.wav'), 4, 0.3),
    'synth-riser': CHANNEL(S(2020, 'L.A. Sounds - Transitions 002', 'Riser Reverb Synth Tone 01.wav'), 5.5, 0.3),
  },
  'recall-end': {
    portal: [{ ...S(2018, 'Gamemaster Audio - Magic and Spell Sounds', 'dark_portal_wind_effect_04.wav'), dur: 1.6 }],
    'ice-flyby': [S(2018, 'L.A. Sounds - Transitions 001', 'Long Ice Fly-by.wav')],
    // The teleport's own (teleport-out's air-move): Mite arrives as the player beams.
    'air-move': [O('air-woosh-move', 'air_move.wav')],
  },
  // BattleCats: Prism mining a vein, a slam's rock falling, the cave's roof shaking.
  'mine-pick': {
    'kenney-mining': kenney('impact-sounds', 'impactMining'),
    stone: [S(2020, 'PMSFX - Rocky Impacts', 'PM_RI_Source_53 Rocks Impact Hit Single Stone.wav'), S(2020, 'PMSFX - Rocky Impacts', 'PM_RI_Source_92 Rocks Impact Hit Single Stone.wav')],
  },
  'rock-fall': {
    'falling-rocks': [{ ...S(2019, 'Articulated Sounds - Magic Elements vol.1', 'GROUND IMPACT Large, Falling Rocks, Various 04.wav'), dur: 3.3 }],
    bricks: [S(2020, 'PMSFX - Shattering Bricks', 'PM_SB_SOURCE_16 Impact brick rock dirt gravel single hit.wav'), S(2020, 'PMSFX - Shattering Bricks', 'PM_SB_SOURCE_61 Impact brick rock dirt gravel single hit.wav')],
    stone: [S(2020, 'PMSFX - Rocky Impacts', 'PM_RI_Source_53 Rocks Impact Hit Single Stone.wav')],
  },
  'cave-rumble': {
    'mine-shaft': [{ ...S(2019, 'Rock The Speakerbox - Broken', 'BROKEN - DESIGNED - MINE SHAFT Wood Metal Stress Very Long 06.wav'), dur: 3, hard: true, fade: 1 }],
    sand: [S(2023, 'Eneas Mentzel - Debris & Rubble', 'DESTRCrsh_sand falling on scrapwood  exterior perspective_Eneas Mentzel_Debris & Rubble_06.wav')],
    'braam-creepy': [S(2026, 'Cinematic Sound Design - Ultra Transitions & Impacts', 'Transition Braam Slow Dark Creepy.wav')],
  },
  // --------------------------------------------------------------- rooms' machines
  // The lab's machine run (lab.ts): it works for about 1.5 s, then a clean finish for a change that won, a sputter and a
  // puff of smoke for one that didn't.
  'lab-run': {
    'arc-power-up': [{ ...S(2026, 'InMotionAudio - Arc', 'ELECArc_ArcPowerUpDesign04_InMotionAudio_Arc.wav'), dur: 2.2 }],
    sizzle: [{ ...S(2019, 'Rock The Speakerbox - Sorcery', 'SORCERY - CK - SIZZLE Water On Pan Medium 02.wav'), start: 1, dur: 2, hard: true, fade: 0.6 }],
    // CC0, OpenGameArt (added for audition):
    bubbles: [{ ...O('bubble-sound-effects', 'bubbles-loop1-amp.wav'), dur: 2.2, hard: true, fade: 0.5 }],
    boiling: [{ ...O('30-cc0-sfx-loops', 'water_boiling.ogg'), dur: 2.2, hard: true, fade: 0.5 }],
    pump: [{ ...O('30-cc0-sfx-loops', 'pump_01.ogg'), dur: 2.2, hard: true, fade: 0.5 }],
    machine: [{ ...O('30-cc0-sfx-loops', 'machine_01.ogg'), dur: 2.2, hard: true, fade: 0.5 }],
    generator: [{ ...O('generator-loop', 'loop_generator_1.mp3'), dur: 2.2, hard: true, fade: 0.5 }],
    'vials-rattle': [O('fantasy-accessory-sfx-library/sfx', 'vials-glass-rattle-01.wav'), O('fantasy-accessory-sfx-library/sfx', 'vials-glass-rattle-02.wav')],
    steam: [O('steam-release-sounds', 'steam hisses - Marker #1.wav')],
    // Sonniss and Freesound (CC0), added for audition:
    'gears-crank': [{ ...S(2020, 'Matt Script - Sputter! Glug! Sutter! Chug!', 'Coolspring_Power_Museum_Gas_Engine_slide_click_metal_machine_gear_gears_crank_rhythmic_clack_grind_motion.wav'), dur: 2.2, hard: true, fade: 0.5 }],
    'old-pumping': [{ ...S(2020, 'Matt Script - Sputter! Glug! Sutter! Chug!', 'Coolspring_Power_Museum_4 hp_Fairbanks_Morse_Model T_vertical_circa 1910_running_rhythmic_gears_mechanical_pumping_pressure_release.wav'), start: 1, dur: 2.2, hard: true, fade: 0.5 }],
    'bubble-sequence': [{ ...S(2020, 'Articulated Sounds - Bubbles Water & Aquariums', 'LIQUID BUBBLE Sequence, Medium Force, 04.wav'), dur: 2.2, hard: true, fade: 0.5 }],
    'boiling-pot': [{ ...S(2020, 'Leslie Reid - STRANGE WORLDS 3', 'boiling pot.wav'), start: 10, dur: 2.2, hard: true, fade: 0.5 }],
    fizz: [{ ...S(2019, 'Eiravaein Works - Unfathomed', 'Unfathomed,hydrophone,submerged,smallglass,effervescenttabs,carbonateddrink,pouring,filling,gurgling,fizz,alt.wav'), dur: 2.2, hard: true, fade: 0.5 }],
    'sparkler-pour': [{ ...S(2020, 'Glitchedtones - Pub Foley', 'Drink Pour Sparkler 02.wav'), dur: 2.2, hard: true, fade: 0.5 }],
    'mech-turning-on': [S(2019, 'InspectorJ - UI - Mechanical', 'UI_Mechanical_Turning-On_03_Raw.wav')],
    'fs-bubbles': [{ ...FS('539823__ristooooo1__bubbles-001.wav'), dur: 2.2, hard: true, fade: 0.5 }],
    'fs-boiling': [{ ...FS('411098__kernschall__drippling-bubbles-like-boiling-in-water.wav'), dur: 2.2, hard: true, fade: 0.5 }],
    'potion-bubbles': [FS('540074__magnuswaker__potion-bubbles.wav')],
    brewing: [FS('862160__qubodup__brewing-a-magical-potion-3.flac')],
    'machine-hum': [{ ...FS('324665__kentspublicdomain__electric-machine-engine-large-air-conditioner-hum-noise.wav'), dur: 2.2, hard: true, fade: 0.5 }],
    'lever-chains': [FS('506146__mitchanary__lever_chains14.wav')],
    'steampunk-gears': [S(2023, 'BluezoneCorp - Steampunk Mechanical Sounds', 'Bluezone_BC0282_steampunk_mechanical_gear_chain_element_start_stop_014.wav')],
    'steampunk-mechanism': [S(2023, 'BluezoneCorp - Steampunk Mechanical Sounds', 'Bluezone_BC0282_steampunk_mechanical_mechanism_metal_008.wav')],
    gearwheel: [{ ...S(2023, 'Justsoundeffects - Clocks and Mechanics', 'CLOCKMisc_Wall Clock Handling Gearwheel Spinning_JSE_CM_Stereo.wav'), dur: 2.2, hard: true, fade: 0.5 }],
    'watch-winding': [{ ...S(2023, 'Justsoundeffects - Clocks and Mechanics', 'CLOCKMech_Antique Pocket Watch Winding Mechanism 03_JSE_CM_Stereo.wav'), dur: 2.2, hard: true, fade: 0.5 }],
  },
  'lab-pass': {
    chime: [CHIME],
    'magic-light': [{ ...S(2026, 'Epic Stock Media - Fantasy Game 2 - Sound Kit for Enchanted Realms', 'MAGAngl_Magic Light Spell Enchantment Potion Effect Tonal Bright 03_ESM_FG2.wav'), dur: 2.4 }],
    'kenney-confirm': [{ file: K('interface-sounds', 'confirmation_001') }, { file: K('interface-sounds', 'confirmation_002') }],
    // CC0, OpenGameArt (added for audition):
    uncork: [O('fantasy-accessory-sfx-library/sfx', 'vial-glass-round-uncork-01.wav'), O('fantasy-accessory-sfx-library/sfx', 'vial-glass-round-uncork-02.wav')],
    'bottle-open': [O('liquid-bottle-drink-set/qubodup-bottle-and-drink-sounds', 'bottle-open-01.flac')],
    'chime-levelup': [O('chimey-ui-sounds', 'Chime_LevelUp.mp3')],
    'switch-on': [O('sfx-circuit-breaker', 'switch on.wav')],
    'bubble-plop': [O('40-cc0-water-splash-slime-sfx', 'bubble_01.ogg')],
    // Sonniss and Freesound (CC0), added for audition:
    'mech-confirm': [S(2019, 'InspectorJ - UI - Mechanical', 'UI_Mechanical_Confirm_04_FX.wav')],
    'cork-pop': [S(2018, 'Airborne Sound - Variety 2 Sound Effects', 'Cork,Pop,Strong,Classic.wav')],
    'glass-clink': [FS('104815__thewah__clinking-glass.aiff')],
    'wine-clink': [FS('573157__fleurescence__wine-glass-clink.wav')],
    pour: [{ ...FS('207781__dvideoguy__pouring-liquid.wav'), dur: 2, hard: true, fade: 0.5 }],
    'steampunk-alarm': [{ ...S(2023, 'BluezoneCorp - Steampunk Mechanical Sounds', 'Bluezone_BC0282_steampunk_mechanical_metal_element_alarm_mechanism_001.wav'), dur: 2.5 }],
    'steampunk-click': [S(2023, 'BluezoneCorp - Steampunk Mechanical Sounds', 'Bluezone_BC0282_steampunk_mechanical_mechanism_metal_039_03.wav')],
  },
  'lab-fail': {
    'acid-sizzle': [S(2020, 'Articulated Sounds - Magic Elements vol.2', 'CHEMICAL ACID Sizzle, Burn, Short 02.wav')],
    glitch: [S(2019, 'Sound Spark LLC - Forge Sound Design Toolkit', 'Device_Computation_Glitches_03.wav')],
    'metal-rattle': [S(2024, 'Mechanical Wave - Torturing Metal', 'METLCrsh_Drop Fall Metal Rattle Scrap Debris_06_MWSFX_TM.wav')],
    // CC0, OpenGameArt (added for audition):
    'power-off': [O('machine-shutting-down', 'MachinePowerOff.ogg')],
    buzz: [O('electric-buzz', 'buzz_0.ogg')],
    steam: [O('steam-release-sounds', 'steam hisses - Marker #2.wav')],
    clank: [O('mechanical-sounds', 'clank1.wav')],
    rattle: [O('mechanical-sounds', 'rattle1.wav')],
    'switch-off': [O('sfx-circuit-breaker', 'switch off.wav')],
    splash: [O('40-cc0-water-splash-slime-sfx', 'splash_01.ogg')],
    // Sonniss and Freesound (CC0), added for audition:
    'mech-error': [S(2019, 'InspectorJ - UI - Mechanical', 'UI_Mechanical_Error_11_FX_01.wav')],
    'steam-blast': [{ ...S(2018, 'Airborne Sound - Variety 1 Sound Effects', 'Steam Blast,Tube or Pipe,Distant.wav'), dur: 2.5 }],
    'geyser-steam': [{ ...S(2018, 'Charlie Atanasyan - Geyser sound library by Faunethic', 'GEY Steam release hot with medium pressure and light muddy bubbles.wav'), dur: 2.5, hard: true, fade: 0.8 }],
    'arc-fizzle': [{ ...S(2019, 'Airborne Sound - Electric-Magnetic', 'Accent,Sound Design,Electric,Arc,Buzz,Resonant,Fizzle,Surges,Long.wav'), dur: 2.5 }],
    zap: [FS('136542__joelaudio__electric_zap_001.wav')],
    'steampunk-alarm': [{ ...S(2023, 'BluezoneCorp - Steampunk Mechanical Sounds', 'Bluezone_BC0282_steampunk_mechanical_metal_element_alarm_mechanism_001.wav'), dur: 2.5 }],
  },
  // The garage's engine, turned over after it's read (mechanic.ts): it runs 3.2 s.
  'engine-run': {
    // CC0, OpenGameArt and Kenney. 3.2 s: the run's length.
    engine: [{ ...O('engine-sounds2', 'engine_sound.mp3'), dur: 3.2, hard: true, fade: 0.7 }],
    'engine-2': [{ ...O('engine-sounds2', 'engine_sound_1.mp3'), dur: 3.2, hard: true, fade: 0.7 }],
    // A starter's crank, then the idle from 1.2 s.
    'start-idle': [{ layers: [
      O('car-engine-start-01', 'generic_car_startengine.wav'),
      { ...O('engine-sounds2', 'engine_sound.mp3'), start: 4, dur: 2.2, at: 1.2, db: -3, hard: true, fade: 0.7 },
    ] }],
    'car-start': [O('car-engine-start-01', 'generic_car_startengine.wav'), O('car-engine-start-01', 'generic_car_startengine_1.wav')],
    'start-up': [O('car-engine-start-up-02', 'engine_start_up_01.wav')],
    generator: [{ ...O('generator-loop', 'loop_generator_1.mp3'), dur: 3.2, hard: true, fade: 0.7 }],
    'steam-boiler': [{ ...O('steam-boiler-sound-loop', 'generator_loop.wav'), start: 1, dur: 3.2, hard: true, fade: 0.7 }],
    'kenney-engine': [{ ...KD('sci-fi-sounds', 'engineCircular_000'), dur: 3.2, hard: true, fade: 0.7 }],
    // Sonniss and Freesound (CC0), added for audition; each cut to the run's 3.2 s.
    javelin: [{ ...S(2019, 'Pole Position - AMC Javelin 1968', 'amc_javelin_t12_ext_start_idle_blips_off_XY_RSM191.wav'), start: 1.4, dur: 3.2, hard: true, fade: 0.7 }],
    'snow-engine': [{ ...S(2020, 'Matt Script - Sputter! Glug! Sutter! Chug!', 'Coolspring_Power_Museum_Snow_Engine_600_hp_starting_up_motor_gas_natural.wav'), start: 12.5, dur: 3.2, hard: true, fade: 0.7 }],
    'old-chugging': [{ ...S(2020, 'Matt Script - Sputter! Glug! Sutter! Chug!', 'Coolspring_Power_Museum_Blaisdell 65 Horse Power_compressor_engine_running_exhaust_moving air_back and forth_chug_chugging_01.wav'), start: 1, dur: 3.2, hard: true, fade: 0.7 }],
    'old-pumping': [{ ...S(2020, 'Matt Script - Sputter! Glug! Sutter! Chug!', 'Coolspring_Power_Museum_4 hp_Fairbanks_Morse_Model T_vertical_circa 1910_running_rhythmic_gears_mechanical_pumping_pressure_release.wav'), start: 1, dur: 3.2, hard: true, fade: 0.7 }],
    'outside-start': [FS('401558__giocosound__sfx_car_engine_outside_start.wav')],
    'j2-start': [{ ...FS('371832__iamgiorgio__j2_engine_start.mp3'), dur: 3.2, hard: true, fade: 0.7 }],
    'car-starting': [{ ...FS('479351__grasopt__car-engine-starting.wav'), dur: 3.2, hard: true, fade: 0.7 }],
    'fs-idle': [{ ...FS('818291__microman502__engine-idle.wav'), dur: 3.2, hard: true, fade: 0.7 }],
    'sprint-car': [{ ...S(2023, '344 Audio - Sprint Car Racing', 'Sprint Car, Start, Rev, Idle, Off, Mid RPM.wav'), start: 0.5, dur: 3.2, hard: true, fade: 0.7 }],
  },
  // --------------------------------------------------------------- doors and menu
  door: {
    'kenney-open': [{ file: K('rpg-audio', 'doorOpen_1') }, { file: K('rpg-audio', 'doorOpen_2') }],
    dungeon: [{ ...S(2020, '344 Audio - Practical Doors', 'Dungeon Door Open, Close, Locked.wav'), dur: 1.25 }],
    'big-close': [S(2019, '3maze - Doors', 'door_big_close_001.wav')],
    creak: [{ file: K('rpg-audio', 'creak1') }, { file: K('rpg-audio', 'creak2') }, { file: K('rpg-audio', 'creak3') }],
  },
  'menu-open': {
    cloth: [S(2026, 'Epic Stock Media - Fantasy Game 2 - Sound Kit for Enchanted Realms', 'CLOTHFlp_Action Inventory Open Flip Cloth Canvas Bag Slide Light 02_ESM_FG2.wav')],
    book: [{ file: K('rpg-audio', 'bookOpen') }],
    'kenney-ui': [{ file: K('interface-sounds', 'open_001') }],
    kalimba: [S(2026, 'CB_Sounddesign - Applicable Sounds - Organic UI and Building Games SFX', 'UIMisc_Kalimba 3 Up_CB Sounddesign_APPlicable Sounds.wav')],
    // CC0, OpenGameArt (added for audition):
    map: [O('opening-and-closing-a-map-sounds', 'snd_use_map.wav')],
    'page-flip': [O('10-book-page-flips', 'book_flip.1.ogg'), O('10-book-page-flips', 'book_flip.2.ogg')],
    paper: [O('various-paper-sound-effects/WAV', 'Paper Sound - 1.wav')],
    lockbox: [O('fantasy-accessory-sfx-library/sfx', 'keyhole-lockbox-insert-01.wav')],
    click: [O('10-clicks-and-switches/10 Clicks and Switches', 'click.1.ogg')],
    // Freesound (CC0), Pixabay and Sonniss, added for audition:
    'inventory-open': [FS('568992__fission9__inventory-open.wav')],
    'open-bag': [FS('531499__rickplayer__open-bag-sound.mp3')],
    'cloth-rustle': [FS('19291__martian__foley-cloth-rustle.wav')],
    'page-turn-04': [FS('397551__lilmati__page-turn-04.wav')],
    'turn-a-page': [PX('creatorshome-turn-a-page-336933.mp3')],
    'book-open': [S(2019, 'PMSFX - Books Alive', 'PM_BA_BOOK_0_29 Book, Open, Paper.wav')],
    'bag-clasp': [{ ...S(2018, 'SoundBits - Open & Close 2', 'Bag-Handbag-Clasp_01_01.wav'), dur: 1.2 }],
    'mech-move': [S(2019, 'InspectorJ - UI - Mechanical', 'UI_Mechanical_Move_40.wav')],
    'page-slide': [S(2020, 'SpillAudio - Paper', 'a4_sheet_page_sliding_001.wav')],
    // Sonniss, added for audition (menus are heard often):
    'magazine-page': [{ ...S(2018, '3maze - Books & Magazines', 'turn_page_thick_magazine_002.wav'), dur: 1 }],
    'balafon': [S(2020, 'Scoba Sounds - Scoba Ui Essentials', 'BALAFON - NOTIF OCT UP.wav')],
    wipe: [S(2020, 'Scoba Sounds - Scoba Ui Essentials', 'SS WIPE 3 .wav')],
    'button-press': [S(2020, 'Bart Kamski - Clicks & Switches', 'Button_Press-007.wav')],
    'wood-piece': [{ ...S(2023, 'CB Sound Design - Board Games - Gamedesigners Audio Toolkit 01', 'medium_wooden_pieces_on_cardboard_7.wav'), dur: 0.5 }],
    hovers: [S(2019, 'L.A. Sounds - Game & UI Interface 001', 'Hovers 03.wav')],
    'dd-ui': [S(2020, 'David Dumais Audio - UI Menu', 'Various_UI_DDM13.wav')],
    marimba: [S(2019, '3maze - UI FX', 'marimba_tone_007.wav')],
  },
  'menu-close': {
    cloth: [{ file: K('rpg-audio', 'cloth1') }],
    book: [{ file: K('rpg-audio', 'bookClose') }],
    'kenney-ui': [{ file: K('interface-sounds', 'close_001') }],
    // CC0, OpenGameArt (added for audition):
    map: [O('opening-and-closing-a-map-sounds', 'snd_close_map.wav')],
    'page-flip': [O('10-book-page-flips', 'book_flip.3.ogg'), O('10-book-page-flips', 'book_flip.4.ogg')],
    paper: [O('various-paper-sound-effects/WAV', 'Paper Sound - 2.wav')],
    lockbox: [O('fantasy-accessory-sfx-library/sfx', 'keyhole-lockbox-remove-01.wav')],
    click: [O('10-clicks-and-switches/10 Clicks and Switches', 'click.2.ogg')],
    // Freesound (CC0) and Sonniss, added for audition:
    'inventory-close': [FS('568991__fission9__inventory-close.wav')],
    'book-close': [FS('123819__assrel__cm_samples_book_close.wav')],
    'jacket-rustle': [FS('494797__brandondelehoy__jacketcloth-rustle-9.wav')],
    'fs-page-flip': [FS('442858__qubodup__page-flip.wav')],
    'book-turn': [S(2019, 'PMSFX - Books Alive', 'PM_BA_BOOK_2_6 Book, Paper, Page Turn.wav')],
    latches: [S(2023, '344 Audio - Ultimate Chess SFX', 'Closing Latches 4.wav')],
    // Sonniss, added for audition:
    'shut-book': [S(2018, '3maze - Books & Magazines', 'shut_small_book_002.wav')],
    'book-on-shelf': [S(2018, '3maze - Books & Magazines', 'put_book_on_shelf_013.wav')],
    'pen-cross': [S(2020, 'Scoba Sounds - Scoba Ui Essentials', 'PAPER PEN CROSS OUT 2.wav')],
    'switch-off': [S(2020, 'Bart Kamski - Clicks & Switches', 'Wall_Light_Double_Switch_Off-004.wav')],
    'small-switch': [S(2020, 'Bluezone - Switch And Button Sound Effects', 'Bluezone_BC0268_switch_button_click_small_005.wav')],
    'dd-low': [S(2020, 'David Dumais Audio - UI Menu', 'Transitions_Low_DDM16.wav')],
  },
};

// Options lent from other champions' events (their unchosen ones), to try for Cassi's (and Issac's, whose blast is
// Cassi's purple one): each [the event it's from, its candidate]. A name the event already has is skipped.
const BORROW = {
  'cassi-blast': [['willow-wisps', 'spell-whoosh'], ['willow-wisps', 'ghost-whoosh'], ['sky-beams', 'electric-cast'], ['prism-beam', 'ice-cast'], ['prism-barrage-cast', 'crystal-whoosh']],
  'cassi-blue-blast': [['prism-barrage-cast', 'ice-whoosh'], ['stellar-shower', 'ice-fly-by'], ['willow-wisps', 'spell-whoosh'], ['stellar-beam', 'light-spell']],
  'cassi-blue-hit': [['hit-magic', 'explosion'], ['hit-magic', 'air-impact'], ['hit-magic', 'chime'], ['sky-beams', 'electric-impact'], ['prism-barrage-hit', 'glass-heavy'], ['prism-barrage-hit', 'ice-shatter']],
  'cassi-stun-wave': [['stellar-beam', 'electric-surge'], ['sky-beams', 'electric-tonal'], ['stellar-stars', 'bells'], ['heal', 'air-charm'], ['shield-up', 'glass-shimmer'], ['prism-beam', 'ice-buff']],
};
// A dialogue's first page (talk-open; talk-open-champ when a character speaks) and its later ones (talk): the same options for all, to mix and match.
SOUNDS['talk-open'] = { ...SOUNDS.talk };
SOUNDS['talk-open-champ'] = { ...SOUNDS.talk };

for (const [to, from] of Object.entries(BORROW)) for (const [event, cand] of from) SOUNDS[to][cand] ??= SOUNDS[event][cand];

// --json: the catalogue (event -> candidate -> sources) for SOUNDS.md, nothing cut.
if (process.argv.includes('--json')) { console.log(JSON.stringify(SOUNDS)); process.exit(0); }

// --sort: each file already cut into the folder its pick says, nothing cut.
if (process.argv.includes('--sort')) {
  let moved = 0;
  for (const dir of [OUT, SPARE]) for (const f of existsSync(dir) ? readdirSync(dir) : []) {
    const [event, cand] = f.slice(0, -'.ogg'.length).split('__'), to = PICKS[event] === cand ? OUT : SPARE;
    if (to !== dir && wanted(f)) { mkdirSync(to, { recursive: true }); renameSync(join(dir, f), join(to, f)); moved++; }
  }
  console.log(`${moved} files moved`);
  process.exit(0);
}

const run = args => execFileSync('ffmpeg', ['-hide_banner', '-nostats', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const stderr = args => spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args], { encoding: 'utf8' }).stderr;

/**
 * The cut and fades, before levelling. A one-shot loses the silence before and after it (Kenney's steps are 0.12 s of
 * sound in 0.7 s of file), so it starts as it's played and doesn't hold a voice for nothing; its onset fade is 1 ms,
 * short enough to keep the transient, which is what makes a hit land. `mono` folds a stereo one-shot to one channel:
 * both averaged, or the louder alone where averaging would cancel (`fold`).
 */
function cut(t, ambience, mono = 'aformat=channel_layouts=mono') {
  const f = [];
  if (t.start || t.dur) f.push(`atrim=start=${t.start ?? 0}${t.dur ? `:duration=${t.dur}` : ''}`, 'asetpts=PTS-STARTPTS');
  if (!ambience) {
    f.push(mono);
    const quiet = 'silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.005';
    f.push(quiet, 'areverse', quiet, 'afade=t=in:d=0.02', 'areverse');
  }
  f.push(`afade=t=in:d=${ambience ? 0.004 : 0.001}`);
  // The fade-out: a bed's second; a one-shot's `fade`, or for one cut short, 30% of it (80 ms to 1 s), so a sound
  // still ringing at its cut dies away rather than stops.
  const out = ambience ? (t.dur ? 1 : 0) : t.fade ?? (t.dur ? Math.min(1, Math.max(0.08, t.dur * 0.3)) : 0);
  // `curve: 'exp'`: the fade falls at a steady rate in dB, as a ring dies away, rather than holding and dropping at the end.
  if (out) f.push(`areverse,afade=t=in:d=${out}${t.curve ? `:curve=${t.curve}` : ''},areverse`);
  return f;
}

/** A file's level (RMS, dB) per 60 ms from `a` for `d` seconds, mono. */
function envelope(file, a, d) {
  const out = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-ss', String(a), '-t', String(d), '-i', file, '-af',
    'aformat=channel_layouts=mono,aresample=48000,asetnsamples=n=2880:p=0,astats=metadata=1:reset=1:measure_perchannel=none,ametadata=print:key=lavfi.astats.Overall.RMS_level',
    '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  return [...out.matchAll(/RMS_level=([-\w.]+)/g)].map(m => (/inf|nan/i.test(m[1]) ? -120 : +m[1]));
}

/**
 * A one-shot cut short (`dur`) left to ring: extended past its cut to where its source has died away, 40 dB under its
 * loudest, by up to its own length again (1.5 s at least, 4 s at most); one still sounding there is faded over its
 * last 30%. Not a `hard` cut: one meant to end where it does (a whoosh ending on its impact, a channel's length, a
 * loop's texture), nor a take of a file of several, whose next take follows.
 */
function ring(t) {
  if (!t.dur || t.hard) return t;
  const start = t.start ?? 0, more = Math.min(4, Math.max(1.5, t.dur));
  const env = envelope(join(SRC, t.file), start, t.dur + more), at = Math.round(t.dur / 0.06);
  if (env.length <= at) return t;
  const peak = Math.max(...env.slice(0, at)), quiet = env.findIndex((v, i) => i >= at && v < peak - 40);
  // Still sounding a frame past the cut: let it run on.
  if (env[at] < peak - 40) return t;
  return { ...t, dur: +((quiet < 0 ? env.length : quiet + 1) * 0.06).toFixed(2) };
}

/**
 * How to fold a stereo one-shot to mono. Wide library swings and whooshes can cancel when their channels are averaged,
 * dulling them (comb filtering) though the levelling restores the level: where the average comes out more than 3 dB
 * under the louder channel, that channel alone is kept.
 */
function fold(input, t) {
  const trim = t.start || t.dur ? [`atrim=start=${t.start ?? 0}${t.dur ? `:duration=${t.dur}` : ''}`] : [];
  const out = stderr(['-i', input, '-vn', '-af', [...trim, 'asplit[a][b];[a]pan=mono|c0=0.5*c0+0.5*c1,astats=measure_perchannel=RMS_level:measure_overall=none[m];[b]astats=measure_perchannel=RMS_level:measure_overall=none[s];[m][s]amix=inputs=2'].join(','), '-f', 'null', '-']);
  const levels = [...out.matchAll(/RMS level dB: ([-\d.inf]+)/g)].map(m => (m[1].includes('inf') ? -120 : +m[1]));
  if (levels.length < 3) return 'aformat=channel_layouts=mono';
  const [mid, l, r] = levels;
  if (mid >= Math.max(l, r) - 3) return 'aformat=channel_layouts=mono';
  return `pan=mono|c0=c${l >= r ? 0 : 1}`;
}

/** A layered take mixed down to one file in .tmp (each layer cut, sped up by `tempo`, high-passed at `hp` Hz, set to its `db`, started `at` s in), to cut and level as any other. */
function layer(t, name) {
  mkdirSync(TMP, { recursive: true });
  const out = join(TMP, `${name}.wav`), args = ['-y'];
  t.layers.forEach(l => args.push('-i', join(SRC, l.file)));
  const chains = t.layers.map((l, i) => {
    const trim = l.start || l.dur ? `atrim=start=${l.start ?? 0}${l.dur ? `:duration=${l.dur}` : ''},asetpts=PTS-STARTPTS,` : '';
    // Each layer's onset trimmed of silence, so the transients line up at the start.
    const onset = 'silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.002,';
    const hp = l.hp ? `highpass=f=${l.hp}:poles=2,` : '';
    // `at`: the layer starts that many seconds in (an engine's idle after its start).
    const at = l.at ? `adelay=${Math.round(l.at * 1000)}:all=1,` : '';
    // `fade`: a layer cut where it still sounds fades out over its last `fade` s.
    const fade = l.fade && l.dur ? `afade=t=out:st=${l.dur - l.fade}:d=${l.fade},` : '';
    // `tempo`: played that much faster (or slower) at the same pitch (a harp's run, quicker).
    const tempo = l.tempo ? `atempo=${l.tempo},` : '';
    return `[${i}:a]${trim}aformat=sample_rates=48000:channel_layouts=mono,${onset}${fade}${tempo}${hp}${at}volume=${l.db ?? 0}dB[l${i}]`;
  });
  args.push('-filter_complex', `${chains.join(';')};${t.layers.map((_, i) => `[l${i}]`).join('')}amix=inputs=${t.layers.length}:normalize=0:duration=longest[m]`, '-map', '[m]', out);
  run(args);
  return out;
}

/**
 * Loudness (EBU R128, K-weighted, so a sub-heavy rock isn't turned down for low end that laptop speakers can't play,
 * nor bright glass let through louder than it measures): a one-shot's loudest momentary (400 ms) window, padded so
 * one shorter than the window still measures; a bed's integrated loudness. And the true peak, in dBTP.
 */
function measure(input, filters, ambience) {
  const out = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-v', 'verbose', '-i', input, '-vn', '-af',
    [...filters, ...(ambience ? [] : ['apad=pad_dur=0.45']), 'ebur128=peak=true:framelog=verbose'].join(','), '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 28 }).stderr;
  const summary = out.slice(out.lastIndexOf('Integrated loudness:'));
  const integrated = Number(summary.match(/I:\s+([-\d.]+) LUFS/)?.[1]);
  const peak = Number(summary.match(/Peak:\s+([-\d.inf]+) dBFS/)?.[1]);
  const momentary = Math.max(...[...out.matchAll(/ M:\s*([-\d.]+)/g)].map(m => +m[1]));
  return { loudness: ambience ? integrated : momentary, peak };
}

/**
 * A Sonniss bed as an excerpt, never the whole recording: at most `BED_SHARE` of its source (the licence forbids
 * redistributing its files as sound effects; a loop is crossfaded, so a shorter cut still loops).
 */
const BED_SHARE = 0.7;
const duration = file => +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
function excerpt(t) {
  if (!t.file?.startsWith('sonniss-')) return t;
  const whole = duration(join(SRC, t.file)), start = t.start ?? 0, dur = t.dur ?? whole - start;
  return dur <= BED_SHARE * whole ? t : { ...t, dur: +(BED_SHARE * whole).toFixed(2) };
}

/** Where the levelling puts each kind: a one-shot's loudest moment, a bed's whole (LUFS); and the true-peak ceiling (dBTP). */
const TARGET = { oneShot: -14, bed: -26, music: -24, ceiling: -1 };

mkdirSync(OUT, { recursive: true });
mkdirSync(SPARE, { recursive: true });
// Every source first, so a typo fails before anything is cut.
const missing = Object.entries(SOUNDS).filter(([e]) => wanted(e)).flatMap(([, c]) => Object.values(c).flat().flatMap(t => t.layers ?? [t]))
  .map(t => t.file).filter(f => !existsSync(join(SRC, f)));
if (missing.length) { console.error(['missing sources:', ...new Set(missing)].join('\n  ')); process.exit(1); }
for (const dir of [OUT, SPARE]) for (const f of readdirSync(dir)) if (wanted(f)) rmSync(join(dir, f));
let n = 0;
for (const [event, candidates] of Object.entries(SOUNDS)) {
  if (!wanted(event)) continue;
  const music = event.startsWith('music-'), ambience = music || event.startsWith('amb-');
  for (const [cand, takes] of Object.entries(candidates)) {
    takes.forEach((take, i) => {
      const t = ambience ? (music ? take : excerpt(take)) : take.layers ? { ...take, layers: take.layers.map(ring) } : ring(take);
      const input = t.layers ? layer(t, `${event}__${cand}__${i}`) : join(SRC, t.file);
      const filters = cut(t.layers ? {} : t, ambience, ambience || t.layers ? undefined : fold(input, t));
      const { loudness, peak } = measure(input, filters, ambience);
      const gain = Math.min((music ? TARGET.music : ambience ? TARGET.bed : TARGET.oneShot) - loudness, TARGET.ceiling - peak);
      const out = join(PICKS[event] === cand ? OUT : SPARE, `${event}__${cand}__${i}.ogg`);
      run(['-y', '-i', input, '-af', [...filters, `volume=${gain.toFixed(2)}dB`, 'aresample=48000'].join(','),
        '-vn', '-c:a', 'libopus', '-b:a', music ? '56k' : ambience ? '64k' : '48k', '-vbr', 'on', '-map_metadata', '-1', out]);
      n++;
      console.log(`${event} ${cand} ${i}: ${gain >= 0 ? '+' : ''}${gain.toFixed(1)} dB`);
    });
  }
}
console.log(`${n} files in ${OUT} and ${SPARE}`);
