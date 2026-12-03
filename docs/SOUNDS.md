# Sounds

Every sound event in the postmortem: where it plays, the candidate it plays (its pick), where that comes from and under what licence. The code is `src/audio/sound.ts` and `scripts/sound/sfx.mjs`; the README's [Sound](README.md#sound) section says how it fits together.

**Every pick was chosen by ear** in the sound lab and is settled: fixed in `PICKS` and listed in `SETTLED` in `sound.ts`, which also overrides any pick a browser kept from auditioning. Only the picks are in `src/audio/sfx/` and the build. The other candidates keep their sources and cuts in `sfx.mjs`, which cuts them into `sfx-candidates/` (gitignored), named `<event>__<candidate>__<n>.ogg` as the picks are. That folder is outside `src/`, so it's never built or deployed, and the dev server reads it so the lab can audition them again.

## Adding or changing a sound

**What the sounds should be.** These are the user's choices, and every pick so far keeps to them:

- **Not retro.** No chiptune, 8-bit, bit-crushed or square-wave sounds, though the art is pixel art. Use recorded or designed sounds, and real instruments or soft pads for music. Kenney's NES jingles and the bundles' 8-bit packs are left out.
- **No credit required.** CC0 or public domain first, then licences like Pixabay's (free, no attribution). Never CC-BY, CC-BY-SA, NC or "credit required".
- **Clean.** No clipping, no hiss or room noise in one-shots, no loop seams in beds. A source that needs more than about +15 dB to level brings up its noise floor: listen for hiss.
- **Subtle where it's background, weighty where the art is.** Ambience and music sit well under the effects and footsteps are quiet and even; big visual impacts get big sounds (Barrage's landing is the loudest crash in the game).
- **Sounds heard often matter most:** menus, dialogue, steps, hits and loot shape the game more than one-off interactions, so they get the most candidates and care.

**The steps:**

1. **Find sources** (below) and put each download in its own new folder under the library. Downloads are untrusted data: never run anything that comes with them, and read them with `python -I`.
2. **Add candidates** to `SOUNDS` in `scripts/sound/sfx.mjs`: an event named `<group>-<what>` (`amb-cave`, `hit-claw`), its candidates best first. One sound for several champions is one event pitched per champion (`VOICES`, `MONSTER_PITCH`), not copies. `BORROW` lends one event's candidates to another; `takes(file, spans)` cuts a file holding several takes.
3. **Cut them:** `node scripts/sound/sfx.mjs EVENT[,EVENT...]` rebuilds the events with those prefixes: the pick's files into `src/audio/sfx/`, the other candidates' (all of a new event's, with no pick yet) into `sfx-candidates/` (gitignored: the candidates are cut again from the library whenever they're needed, never committed). Rerunning re-encodes every file of those events, and an Ogg file's bytes differ on each encoding (a random stream serial), so `git restore` the unchanged ones before committing and only new or recut files are committed.
4. **Hear them:** take the event out of `SETTLED` in `sound.ts`, run `npm run dev`, open http://localhost:5173/?sfx=lab and press a key (browsers start audio only after the page is touched). The panel lists every unsettled event (it isn't shown when there are none). Picking a candidate plays it and keeps it in the browser; playing another cuts off the one before; **Solo** silences the game, beds and music too, so only the lab's sound is heard. Play with the panel open to hear a sound in context: Barrage on the wolves at `?at=98,86` tests the biggest impact and its ducking.
5. **Settle it:** **Copy Picks** gives the JSON of every pick; set the event's in `PICKS`, put it back in `SETTLED`, and set its level in `MIX` (below). Then `node scripts/sound/sfx.mjs --sort` moves the new pick's files into `src/audio/sfx/` and the old pick's out to `sfx-candidates/` (renamed, not re-encoded); a build without it would have no files for the new pick. `--sort` needs the new pick's files in `sfx-candidates/`: in a fresh checkout, cut the event first (step 3).
6. **Check and document:** `npx tsc -b`; in headless Chrome with `?sfx=on` (dev), confirm the event fires and its pick decodes (wrap `window.sound.play` to log calls; `window.game` and `window.sound` are exposed in dev); then `node scripts/sound/sounds-md.mjs` rewrites this file's tables, and a new event needs its row in that script's `GROUPS`.

**Cuts** (`sfx.mjs`):

- A one-shot is trimmed of silence at both ends (-48 dB), folded to mono and levelled so its loudest 400 ms sits at -14 LUFS (beds' whole at -26, music's at -24), true peaks under -1 dBTP.
- `start` and `dur` cut a take. A cut left to itself rings on past `dur` until its source dies away (`ring`, up to its own length again) and fades over its last 30%. `hard: true` stops it at `dur`; `fade` sets the fade-out; `curve: 'exp'` makes the fade fall at a steady rate in dB, as a ring dies away, where a straight fade holds and then drops at the end (heal's harp).
- `layers` mixes several sources into one take, each with its own `db`, `hp` (high-pass, Hz), `at` (seconds in), `fade` and `tempo` (faster or slower at the same pitch).
- `MIX` in `sound.ts` sets an event's level (`gain`; ±30% is about ±3 dB), its random pitch and level wander, a fixed pitch shift (`rate`: hurt's 0.88 is two semitones down), its voices and its bus.

**Judging a sound without listening** (for an agent): library names and descriptions; loudness envelopes (`ebur128`, `astats`, or peak per step); spectrograms (`ffmpeg -i f -lavfi showspectrumpic=s=800x300 out.png`): a chiptune square wave is a comb of evenly spaced harmonics, hiss a floor across the top, clipping flat tops in `showwavespic`. Say which picks were judged blind and on what; the user picks by ear.

**Where sounds come from:**

- **The library** is outside the repo, at `D:/cambc-sfx` on the machine that cut these (or `SFX_SRC`): Kenney's packs, OpenGameArt and Freesound downloads, CC0 music, and the files taken from the Sonniss bundles in `sonniss-<year>/<Supplier - Library>/`. Its `SOURCES.md` records every download's page, author, licence and date, and where the bundles' zips are kept. **Keep the zips:** each bundle is several parts of 2–4 GB and slow to download.
- **Sonniss GDC bundles** (2018 to 2026): `python -I scripts/sonniss/index.py ZIP_FOLDER OUT.tsv` lists every file in a folder of the zips without unpacking them, and `scripts/sonniss/extract.py` takes the files a regex matches into the library. Sonniss's own site blocks scripted downloads, so the user downloads the zips by hand.
- **Kenney** (kenney.nl, CC0): direct zips. **OpenGameArt**: CC0 only, checked on each item's page. **Freesound**: the CC0 filter also returns CC-BY and NC sounds, so check each page; full-quality downloads need an account, so the user fetches them. **Pixabay**: its licence needs no credit, but isn't CC0.
- If a site blocks scripted downloads with a bot check or login, don't get past it: list the pages for the user to download.
- **Not:** CC-BY, CC-BY-SA, NC, "free with credit", AI-generated packs with unclear rights, or anything retro.

## Settings to try

All in `src/audio/sound.ts` unless noted.

| What | Where | Now | Try |
|---|---|---|---|
| An event's level | `MIX[event].gain` | spells 0.26–0.4; Barrage's crash 0.75 | ±30% is about ±3 dB |
| How much the big hits duck the rest | `DUCK` | beds -8 dB, music -5, small sounds -3 | -4 to -12 for beds; 0 turns a bus's ducking off |
| Which events duck | `MIX[event].duck` | Barrage hit, Ruin slam, Stellar shower hit, Ryth's sky beams, monster slam | add Prism's beam, or take off the monster slam if fights feel pumpy |
| How dull the beds are | `BED_EQ` and each bed's `lowpass` | shelf -9 dB from 3.5 kHz, a -6 dB dip at 4.5 kHz, outdoor beds low-passed at 6 kHz | shelf -6 if the beds sound muffled, -12 if insects or birds still stand out |
| Overall level | `MASTER` | 0.58 | up to 0.7 if it's quiet on laptops; the limiter catches peaks |
| How far sounds carry | `NEAR`, `FAR`, `CULL` | full until 2 tiles, dullest at 15, silent past 18 | `CULL` 12 for a tidier mix in big fights |
| Music level | `MIX['music-*'].gain` | 0.26–0.3 | 0.2 if it competes with the beds |
| Music in fights | `COMBAT_MUSIC` | 0.67 (-3.5 dB) while monsters are awake | 0 to silence it in camp fights too |
| Rest between music plays | `MUSIC_REST` | 40–75 s | 0 to loop straight away |
| A bed's crossfade between places | `BED_FADE`; `BED_HOLD` in `Game.ts` | 1.5 s; a new island's theme must hold 1.2 s | longer for gentler changes |
| A sound's length | its entry in `SOUNDS` in `sfx.mjs`, then rerun it | trimmed sounds ring on until they die away (`ring`) | `dur` to trim, `hard: true` to stop it there, `fade` and `curve: 'exp'` for its fade-out, a layer's `tempo` to speed it up |
| An event's pitch | `MIX[event].rate` | 1 (hurt 0.88) | 0.94 is a semitone down, 1.06 one up |
| A file's loudness target | `TARGET` in `sfx.mjs`, then rerun it | one-shots -14 LUFS, beds -26, music -24 | prefer `MIX` for one event; `TARGET` moves a whole kind |

## The events

Grouped as the game uses them; `node scripts/sound/sounds-md.mjs` writes these tables. "(layered)" means the pick is mixed from several sources by `sfx.mjs`. Events that come often (footsteps, hits, loot) have several variations, one played at random each time. "Others" counts the candidates not picked, still in `sfx.mjs` to audition.

<!-- events -->

### Prism

| Event | Where it plays | Pick | Pick's source | Licence | Notes | Others |
|---|---|---|---|---|---|---|
| `prism-bolt` | Prism's basic attack landing | glass-medium | Kenney impact-sounds: impactGlass_medium ×5 | CC0 (Kenney) |  | 2 |
| `prism-barrage-cast` | Barrage (Q) thrown | epic-whoosh | CB Sound Design - Whoosh And Push: W_a_P_Epic_Whoosh_8.wav | Sonniss GDC 2023 |  | 2 |
| `prism-barrage-hit` | Barrage landing | crash-ice-rock (layered) | 3maze - IMPACTUS: shatter_ice_001.wav; PMSFX - Shattering Bricks: PM_SB_DESIGNED_IMPACT_48 Impact brick rock dirt gravel designed multi LFE.wav | Sonniss GDC 2019, Sonniss GDC 2020 | the loudest crash in the game; ducks the rest | 10 |
| `prism-beam` | Prism's beam (E) cast | off | — | — | off: the hit carries it | 3 |
| `prism-beam-hit` | the beam's landing | ice-impact | David Dumais Audio - Ice & Frost Magic 1: Magic_Spells_Impact_Ice13.wav | Sonniss GDC 2020 |  | 1 |

### Every champion's kit (player and bosses alike)

| Event | Where it plays | Pick | Pick's source | Licence | Notes | Others |
|---|---|---|---|---|---|---|
| `hit-blade` | a blade's melee blow landing: Marcella, Vendetta | axe-flesh | Justsoundeffects - Melee Weapons: WEAPAxe_Long Two-Handed Axe Flesh Hit_JSE_MW.wav | Sonniss GDC 2024 |  | 3 |
| `hit-punch` | a fist's blow: Ren, Ryth | deep-punch | The Chris Alan - Hand-to-Hand Combat - Body Hits & Vocal Excursions: Hand-to-Hand Combat - Body Hits - Deep Punch 02.wav; PMSFX - Lethal Blow: PM_LB_DESIGNED_PUNCH_SIMPLE_CLEAN_DEEP_48.wav | Sonniss GDC 2018, Sonniss GDC 2020 |  | 3 |
| `hit-claw` | a claw or bite: Varg, Heart of Ruin, Issac | leather-smack | Rock The Speakerbox - Melee: MELEE - CK - FLOG Leather Hit Smack 01.wav | Sonniss GDC 2019 |  | 3 |
| `hit-magic` | a magic shot landing: Stellar's stars, Willow's wisps, Cassi's blast | creation | David Dumais Audio - Spells Magic 1: Magic_Spells_Impact_Creation20.wav | Sonniss GDC 2020 |  | 3 |
| `hit-arrow` | an arrow or feather landing: Tavi, Vesper Vale | splat | Epic Stock Media - Tower Defense Game: WOODImpt_Hit Blood Spill Splat Wood Impact Light Hit Squelch Small Thump 03_ESM_TDG.wav | Sonniss GDC 2026 |  | 3 |
| `bow-shot` | Tavi's shots loosed | bow | 2496SoundEffects - Super Heroes Sound Design: Hawk's Arrow Flies Bow and Arrow shoot 2.wav | Sonniss GDC 2019 |  | 2 |
| `vesper-feather` | Vesper Vale's feathers thrown | high-swing | David Dumais Audio - Weapon Sounds - Weapon Swings: MeleeSwingsPack_96khz_Stereo_HighSwings15.wav | Sonniss GDC 2020 |  | 2 |
| `stellar-stars` | Stellar's basic attack | shimmer | Epic Stock Media - Strange Game Ambient Loops 3: MAGShim_Shimmer Loop Small Bell Metal Taps_ESM_SGA3.wav | Sonniss GDC 2026 |  | 3 |
| `willow-wisps` | Willow's wisps | air-whistle | David Dumais Audio - Air Magic 1: Magic_Spells_CastShort_Air_Whistling04.wav | Sonniss GDC 2020 |  | 2 |
| `cassi-blast` | Cassi's purple blast (and Issac's) | spell-whoosh | CB Sound Design - Whoosh And Push: W_a_P_Spell_Whoosh_19.wav | Sonniss GDC 2023 |  | 7 |
| `cassi-blue-blast` | Cassi's blue blast cast | water-cast | David Dumais Audio - Water Magic 1: Magic_Spells_CastShort_Water_General07.wav | Sonniss GDC 2020 |  | 6 |
| `cassi-blue-hit` | the blue blast landing | water-impact | David Dumais Audio - Water Magic 1: Magic_Spells_Impact_Water_Low23.wav | Sonniss GDC 2020 |  | 8 |
| `cassi-stun-wave` | Cassi's stun wave | electric-surge | Gamemaster Audio - Magic and Spell Sounds: electric_surge_blast_04.wav | Sonniss GDC 2018 |  | 8 |
| `sleep-arrow-hit` | Tavi's sleep arrow landing | bell-ding | OpenGameArt bell-dingschimes: bell_ding1.wav; OpenGameArt bell-dingschimes: bell_ding2.wav | CC0 (OpenGameArt) |  | 12 |
| `stellar-shower` | Stellar's shower cast | epic-whoosh | CB Sound Design - Whoosh And Push: W_a_P_Epic_Whoosh_8.wav | Sonniss GDC 2023 |  | 1 |
| `stellar-shower-hit` | the shower landing | crash-glass-rock (layered) | BluezoneCorp - Broken Glass: Bluezone_BC0274_glass_impact_break_falling_debris_004.wav; PMSFX - Rocky Impacts: PM_RI_Designed_7 Rocks Impact Hit Big LFE Heavy Designed.wav | Sonniss GDC 2023, Sonniss GDC 2020 | ducks the rest | 13 |
| `stellar-beam` | Stellar's beam | power-up | Epic Stock Media - Anime Game: DSGNStngr_Power Up Bright Positive Successful Light Saturation Crash Shimmer 05_ESM_AG.wav | Sonniss GDC 2026 |  | 2 |
| `sky-beams` | Ryth's sky beams landing | surge | Gamemaster Audio - Magic and Spell Sounds: electric_surge_blast_04.wav | Sonniss GDC 2018 | ducks the rest | 3 |
| `slash` | a slash ability (Marcella, Ren) | blade-scrape | David Dumais Audio - Melee Weapons Sound Effects Pack 2: METLFric_SWING SCRAPE Swift Melee Weapon Swing With A Long Blade 14_DDUMAIS_MWP2.wav | Sonniss GDC 2026 |  | 3 |
| `attack-reset` | an attack-reset ability (Varg, Ryth, Tavi, Willow, Vesper, Vendetta, Issac) | unsheathe | Rock The Speakerbox - Hero: HERO - DESIGNED - SWORD Unsheathe.wav | Sonniss GDC 2019 |  | 3 |
| `dash` | any dash (Heart of Ruin, Vesper, Vendetta; bosses' too) | airy | Airborne Sound - Airy Whooshes: Whoosh,Sound Design,Airy,Full,Forceful,Soft.wav | Sonniss GDC 2019 |  | 3 |
| `ruin-slam` | Heart of Ruin's slam | rocks | PMSFX - Rocky Impacts: PM_RI_Designed_19 Rocks Impact Hit Big LFE Heavy Designed.wav | Sonniss GDC 2020 | ducks the rest | 3 |
| `heal` | a heal (Willow) | harp-short | CB Sound Design - Dreamcatcher - The Sound of Dreams & Magic: Harp_Glissando_10b.wav | Sonniss GDC 2023 | the harp cut at 0.7 s, then dying away at a steady 45 dB a second (`curve: 'exp'`) | 19 |
| `shield-up` | a shield raised (Varg, Heart of Ruin) | force-field-2 | Kenney sci-fi-sounds: forceField | CC0 (Kenney) | a little louder than the spells (`MIX` 0.34) | 12 |
| `shield-pop` | the shield running out | bottle-pop | Mechanical Wave - Glass: GLASMisc_Glass Bottle Open_01_MWSFX_GL.wav | Sonniss GDC 2024 |  | 2 |
| `stun` | a stun's stars appearing over anyone | chime | Airborne Sound - Crisis Accents: Impact,Sound Design,Hit,Chime,Resonant Hit,Chime Accent,Tinkle,Fast.wav | Sonniss GDC 2019 |  | 3 |
| `cluster-gem` | a gem cluster struck | kenney-glass | Kenney interface-sounds: glass ×5 | CC0 (Kenney) |  | 2 |
| `cluster-gold` | a gold cluster struck | kenney-coins | Kenney rpg-audio: handleCoins ×2 | CC0 (Kenney) |  | 2 |
| `hurt` | a blow on the player or the partner | deep-punch | The Chris Alan - Hand-to-Hand Combat - Body Hits & Vocal Excursions: Hand-to-Hand Combat - Body Hits - Deep Punch 02.wav | Sonniss GDC 2018 | hit-punch's punch, two semitones lower (`MIX` `rate` 0.88) and quieter, to tell the two apart | 2 |
| `body-fall` | a boss fighter's body falling | concrete | Red Libraries - Bodyfall: RL_bodyfall_Concrete_Generic_Feet_Mid_Mono_Med_Impact_02.wav | Sonniss GDC 2019 |  | 11 |

### Monsters

| Event | Where it plays | Pick | Pick's source | Licence | Notes | Others |
|---|---|---|---|---|---|---|
| `monster-wake` | a camp waking | dumais-call | David Dumais Audio - Monster Sound FX Pack 1: Monster4_Call2.wav; David Dumais Audio - Monster Sound FX Pack 2: MonsterPack2_Monster10_Call09.wav | Sonniss GDC 2020, Sonniss GDC 2023 | pitched per monster (`MONSTER_PITCH`) | 2 |
| `monster-attack` | a monster's blow | bite | Olivier Girardot - Monsters: Monster Bite 3.wav | Sonniss GDC 2018 |  | 3 |
| `monster-death` | a monster dying | dumais-death | David Dumais Audio - Monster Sound FX Pack 1: Monster9_Death10.wav | Sonniss GDC 2020 |  | 2 |
| `monster-slam` | the golem's and monolith's slam | falling-rocks | Articulated Sounds - Magic Elements vol.1: GROUND IMPACT Large, Falling Rocks, Various 04.wav | Sonniss GDC 2019 | ducks the rest | 2 |

### Ambience beds (outdoors by island theme; inside by room)

| Event | Where it plays | Pick | Pick's source | Licence | Notes | Others |
|---|---|---|---|---|---|---|
| `amb-meadow` | the heartland's islands (and any theme not below); the Hedge Garden | forest-edge | Justsoundeffects - Forest Ambiences: AMBForst_Spring Afternoon Edge of Mixed Forest Yellowhammer Eurasian Blackcap Tree Pipit Insects_JSE_FA.wav | Sonniss GDC 2024 |  | 2 |
| `amb-autumn` | the autumn islands | coast | Soundrangers - Nature Ambience: coastal_ambience_01_120_loop.wav | Sonniss GDC 2018 |  | 2 |
| `amb-snow` | the snow islands | winter-wind | Borys Peter - Blowing winds: wind winter open space v2.wav | Sonniss GDC 2019 |  | 1 |
| `amb-barren` | the mesa (barren) islands; the Dash Gauntlet | desert-wind | Soundrangers - Wind: wind_desert_01_60_loop.wav | Sonniss GDC 2018 |  | 1 |
| `amb-slate` | the slate islands | lapping | Soundrangers - Hydrology Streams, Rivers And Lakes: lake_waves_lapping_gentle_02_60_loop.wav | Sonniss GDC 2018 |  | 1 |
| `amb-coliseum` | the coliseum, the Combat Arena | crowd | Rock The Speakerbox - Hero: HERO - CK - CROWD Fight 02.wav | Sonniss GDC 2019 |  | 1 |
| `amb-museum` | the museum | dream-drone | CB Sound Design - Dreamcatcher - The Sound of Dreams & Magic: Dream_Drone_09.wav | Sonniss GDC 2023 |  | 1 |
| `amb-cave` | the cave, the Deep Mine | eerie-cave | Articulated Sounds - Ghosts Return: ATMO EERIE Cave, Water Drips, Emptyness, Howling Interior Wind, Oppressive, LOOP.wav | Sonniss GDC 2019 |  | 1 |
| `amb-fire` | the war room, workshop, Tactics Table | woodstove | UberDuo - The Cabin Audio Playset: FireCracklingInAWoodstove.wav | Sonniss GDC 2018 |  | 2 |
| `amb-hum` | the lab, the arcade | buzz | InMotionAudio - Arc: ELECBuzz_Buzz27_InMotionAudio_Arc.wav | Sonniss GDC 2026 | low-passed at 1.5 kHz | 2 |
| `amb-hall` | the hall | spellbound | Alexander Kopeikin - Emotion and Magic: magic, drone, tension, spellbound, evanescence-002.wav | Sonniss GDC 2026 |  | 2 |
| `amb-night` | the garage (night outside) | crickets | Soundrangers - Nature Ambience: forest_alpine_crickets_01_60_loop.wav | Sonniss GDC 2018 | low-passed at 4 kHz, the lowest bed | 1 |
| `amb-ether` | the Mirror Hall | eternity-phrase | BluezoneCorp - Eternity - Ethereal Ambient: Bluezone_BC0273_eternity_synth_texture_melodic_phrase_004_02.wav | Sonniss GDC 2023 |  | 1 |

### Music (streamed; none in the coliseum, arena, garage or a boss fight)

| Event | Where it plays | Pick | Pick's source | Licence | Notes | Others |
|---|---|---|---|---|---|---|
| `music-meadow` | the heartland's islands, the Hedge Garden | bluebonnet | Kistol, "Bluebonnet in B Major" (OpenGameArt) | CC0 |  | 3 |
| `music-autumn` | the autumn islands | catmint | Kistol, "Catmint in C Major" (OpenGameArt) | CC0 |  | 2 |
| `music-snow` | the snow and slate islands | first-snow | Tsorthan Grove, "First Snow" (OpenGameArt) | CC0 |  | 2 |
| `music-mesa` | the mesa islands, the Dash Gauntlet | un-desert | Komiku, "Un désert" (OpenGameArt) | CC0 |  | 1 |
| `music-cave` | the Deep Mine (the cave itself is a boss fight) | daydream | Tsorthan Grove, "Daydream" (no rain) (OpenGameArt) | CC0 |  | 1 |
| `music-rooms` | every other room with a bed | first-light | Yoiyami, "First Light Particles" (OpenGameArt) | CC0 |  | 1 |

### The player's moments

| Event | Where it plays | Pick | Pick's source | Licence | Notes | Others |
|---|---|---|---|---|---|---|
| `champ-swap` | a champion picked from C's menu, as the old body beams out and the new one in | dispell | Freesound 817464: 817464__qubodup__magic-dispell.wav | CC0 (Freesound) |  | 14 |
| `teleport-out` | beaming out (T's menu) | air-move | OpenGameArt air-woosh-move: air_move.wav | CC0 (OpenGameArt) |  | 14 |
| `teleport-in` | beaming in | off | — | — | off: the beam out carries it | 13 |
| `death` | the player's death (not in a minigame) | braam-creepy | Cinematic Sound Design - Ultra Transitions & Impacts: Transition Braam Slow Dark Creepy.wav | Sonniss GDC 2026 |  | 26 |
| `respawn` | respawning (Retry) | dispell | Freesound 817464: 817464__qubodup__magic-dispell.wav | CC0 (Freesound) | champ-swap's sound, at its level | 3 |
| `loot-gem` | each gem bit reaching the player | kenney-glass | Kenney interface-sounds: glass ×6 | CC0 (Kenney) |  | 1 |
| `loot-gold` | each gold bit reaching the player | coins-handling | CB Sound Design - Essential Sounds Vol.01 Coins: handling_coins_7.wav | Sonniss GDC 2023 |  | 4 |
| `tribute-give` | gems given to the altar | magic-light | Epic Stock Media - Fantasy Game 2 - Sound Kit for Enchanted Realms: MAGAngl_Magic Light Spell Enchantment Potion Effect Tonal Bright 03_ESM_FG2.wav | Sonniss GDC 2026 |  | 1 |
| `tribute-burst` | the altar's crystal bursting | power-up | Epic Stock Media - Anime Game: DSGNStngr_Power Up Bright Positive Successful Light Saturation Crash Shimmer 05_ESM_AG.wav | Sonniss GDC 2026 |  | 1 |
| `ward-launch` | the ward sent off to its post | air-swirl | Articulated Sounds - Magic Elements vol.1: MAGIC AIR Large Whoosh, Swirl, Wind Gust, Foliage 01.wav | Sonniss GDC 2019 |  | 2 |

### Dialogue

| Event | Where it plays | Pick | Pick's source | Licence | Notes | Others |
|---|---|---|---|---|---|---|
| `talk-open-champ` | a dialogue opened with a character (Tavi, Willow, Stellar, Ryth, Vendetta: `SPEAKERS` in ui/dialogue.tsx) | balafon | Scoba Sounds - Scoba Ui Essentials: BALAFON - NOTIF OCT UP.wav | Sonniss GDC 2020 |  | 20 |
| `talk-open` | a dialogue opened with anything else (a sign, plaque, statue, the trophy) | pop | OpenGameArt 3-pop-sounds: pop1.ogg; OpenGameArt 3-pop-sounds: pop2.ogg; OpenGameArt 3-pop-sounds: pop3.ogg | CC0 (OpenGameArt) |  | 20 |
| `talk` | each later page of a dialogue | off | — | — | off: only the opening sounds | 21 |

### The bosses' extras

| Event | Where it plays | Pick | Pick's source | Licence | Notes | Others |
|---|---|---|---|---|---|---|
| `reveal` | a boss's reveal card | dragon-reveal | Orbital Emitter - Cinematic Transitions for Editors Volume 2: 08,DragonReveal - dramatic and recap.wav | Sonniss GDC 2024 | a little louder than the other stings (`MIX` 0.5) | 25 |
| `victory` | a boss beaten (its Victory banner) | discovery | InspectorJ - RPG Orchestral Essentials (Music FX): Discovery_01-03_Organ-A_WET.wav | Sonniss GDC 2023 |  | 3 |
| `gold-appear` | Mite's gold cluster appearing | coins-fall | CB Sound Design - Essential Sounds Vol.01 Coins: falling_coins_rotation_1.wav | Sonniss GDC 2023 |  | 1 |
| `gold-taken` | Mite taking its gold | many-coins | CB Sound Design - Essential Sounds Vol.01 Coins: many_coins_12.wav | Sonniss GDC 2023 |  | 1 |
| `recall-start` | Mite's recall (3.75 s), cut short if it's hit | riser | 344 Audio - Trailer Instruments Designed: Riser 9.wav | Sonniss GDC 2020 | a riser cut to peak as the recall ends; a little quieter (`MIX` 0.22) | 19 |
| `recall-end` | Mite arriving home | air-move | OpenGameArt air-woosh-move: air_move.wav | CC0 (OpenGameArt) | teleport-out's sound, at its level | 2 |
| `mine-pick` | BattleCats' Prism mining a vein, a blow every 0.75 s | kenney-mining | Kenney impact-sounds: impactMining ×5 | CC0 (Kenney) |  | 1 |
| `rock-fall` | each rock falling in the cave | falling-rocks | Articulated Sounds - Magic Elements vol.1: GROUND IMPACT Large, Falling Rocks, Various 04.wav | Sonniss GDC 2019 |  | 2 |
| `cave-rumble` | the cave's roof shaking (a slam, Heart of Ruin falling) | mine-shaft | Rock The Speakerbox - Broken: BROKEN - DESIGNED - MINE SHAFT Wood Metal Stress Very Long 06.wav | Sonniss GDC 2019 |  | 2 |

### Minigames

| Event | Where it plays | Pick | Pick's source | Licence | Notes | Others |
|---|---|---|---|---|---|---|
| `game-win` | a minigame level won | success | Chris Logsdon - Ambient Puzzle SFX Pack: Success 2a.wav | Sonniss GDC 2019 |  | 2 |
| `game-lose` | a minigame lost | kenney-error | Kenney interface-sounds: error | CC0 (Kenney) |  | 19 |

### The rooms' machines

| Event | Where it plays | Pick | Pick's source | Licence | Notes | Others |
|---|---|---|---|---|---|---|
| `lab-run` | the lab's machine started on a change (its run, about 1.5 s) | arc-power-up | InMotionAudio - Arc: ELECArc_ArcPowerUpDesign04_InMotionAudio_Arc.wav | Sonniss GDC 2026 |  | 25 |
| `lab-pass` | a change that won | chime-levelup | OpenGameArt chimey-ui-sounds: Chime_LevelUp.mp3 | CC0 (OpenGameArt) |  | 14 |
| `lab-fail` | a change that didn't (its puff of smoke) | steampunk-alarm | BluezoneCorp - Steampunk Mechanical Sounds: Bluezone_BC0282_steampunk_mechanical_metal_element_alarm_mechanism_001.wav | Sonniss GDC 2023 |  | 15 |
| `engine-run` | the garage's engine turned over after it's read | engine-2 | OpenGameArt engine-sounds2: engine_sound_1.mp3 | CC0 (OpenGameArt) | cut to the run's 3.2 s | 16 |

### Footsteps, doors, menus

| Event | Where it plays | Pick | Pick's source | Licence | Notes | Others |
|---|---|---|---|---|---|---|
| `step-grass` | each hop's landing on grass | kenney | Kenney impact-sounds: footstep_grass ×5 | CC0 (Kenney) |  | 2 |
| `step-leaves` | on the autumn islands | kenney | Kenney impact-sounds: footstep_grass ×5 | CC0 (Kenney) |  | 2 |
| `step-snow` | on snow | kenney | Kenney impact-sounds: footstep_snow ×5 | CC0 (Kenney) |  | 2 |
| `step-stone` | on stone | concrete | Kenney impact-sounds: footstep_concrete ×5 | CC0 (Kenney) |  | 2 |
| `step-floor` | indoors | concrete | Kenney impact-sounds: footstep_concrete ×5 | CC0 (Kenney) |  | 2 |
| `step-bush` | a step into or out of a bush outdoors, over the footstep (the player's, as its blades shiver) | bamboo-swish | Rogue Waves - Druid Magic: SWSH_Dry Bamboo Leaf Swishes 1_RogueWaves_DruidMagic.wav | Sonniss GDC 2023 | quiet (`MIX` 0.04); softer leaving, louder in a dash | 3 |
| `door` | a door used | kenney-open | Kenney rpg-audio: doorOpen ×2 | CC0 (Kenney) |  | 3 |
| `menu-open` | the Escape menu, C's champions and T's teleports opened; a page of the menu (Controls, Credits, Clear Progress); the credits read at the tome | click | OpenGameArt 10-clicks-and-switches: click.1.ogg | CC0 (OpenGameArt) |  | 25 |
| `menu-close` | each of those closed, or a page gone back from | book-close | Freesound 123819: 123819__assrel__cm_samples_book_close.wav | CC0 (Freesound) |  | 19 |

<!-- /events -->

## Sizes

`src/audio/sfx/`, the picks and all the build has, is **13.7 MB** in 148 files. `sfx-candidates/`, the other candidates, came to 28 MB in 727 files when last cut (they were committed until December 2026, last in commit ba7eb24).

| Part | Picks (`src/audio/sfx/`) | Other candidates (`sfx-candidates/`) |
|---|---|---|
| One-shots | 0.8 MB (129 files) | 6.4 MB (699 files) |
| Beds | 4.2 MB (13 beds) | 4.6 MB (18 files) |
| Music | 8.6 MB (6 tracks) | 17.2 MB (10 tracks) |

The browser fetches less than the build holds:

- The picked one-shots (0.8 MB) decode on the first key or press.
- A bed or music track loads only when a place first wants it.
- Music streams through a media element and is never decoded whole.
- Every sound is a file of its own, never inlined into the JavaScript.

## Before release

- **Ship only the picks.** Done: the unpicked candidates (394 of them Sonniss's, whose licence allows its sounds in a finished game without credit but not redistributed as sound effects) go to `sfx-candidates/`, out of the build and the repo. Every file in `src/audio/sfx/` is in the build, where anyone can browse it, so keep it to the picks (`sfx.mjs` and `--sort` do). `sfx-candidates/` must stay out of `src/` and `public/`, and gitignored. The repo must stay private, as its history still holds them. Still to do: recheck each Freesound pick's page for its licence.
- **Safari.** The files are Ogg Opus. Chrome, Edge and Firefox play Ogg Opus. Safari's support is unclear: as far as I can find, Apple's release notes never list Ogg Opus. Safari has played WebM Opus in `<audio>` since 15. A WebKit bug comment says it was consistent in `decodeAudioData` from 17.4 on both macOS and iOS ([WebKit bug 183852](https://bugs.webkit.org/show_bug.cgi?id=183852), [Safari 17.4 notes](https://developer.apple.com/documentation/safari-release-notes/safari-17_4-release-notes)). Not tested here. Two fixes:
  - **Recommended:** change the container from Ogg to WebM in `sfx.mjs` (the `.ogg` extension and its muxer) and in `sound.ts`'s `import.meta.glob`. Every browser that plays WebM Opus would then share one set of files. That's the same codec at the same size, so no second copy.
  - **Fallback:** a second set in AAC (`.m4a`), chosen with `canPlayType`. That roughly doubles the folder.

  Either way, check on a real iPhone and a Mac.
- Sound doesn't affect the game's frames: with sound on, `scripts/perf/prof.mjs` shows the same median frame time as with it off, and `sound.ts` takes about 1% of the main thread at 4× CPU throttle, mostly one-off decoding. With sound off, `scripts/shots/detshot.mjs` shots match the build before sound pixel for pixel.

## Not done

- **A cat's purr.** There's none in the libraries. CC0 searches to pick from:
  - Freesound: https://freesound.org/search/?q=cat+purr&f=license:%22Creative+Commons+0%22
  - Pixabay: https://pixabay.com/sound-effects/search/cat%20purr/
  - Wanted: a close, dry, steady purr, 5–15 s, to loop by the cat at about bed level.
- **Bird and insect spots over the beds.** Separate one-shot calls, placed by tile at random every 8–30 s, over a quieter base bed, rather than birds baked into the loop: the best way to keep a forest from sounding like a loop. Sources:
  - https://freesound.org/search/?q=bird+call+single&f=license:%22Creative+Commons+0%22
  - https://pixabay.com/sound-effects/search/bird%20chirp/
- **Room interactions.** The lab's machine and the garage's engine have sounds. The museum's plaques, the workshop's and the war room's tables, the Tactics Table and the arcade's cabinets have none of their own.
- **The Combat Arena's replays** (`arena/bout.ts`) draw their own effects, which have no sounds.
- **Minigames' own events.** A level won or lost has a sting. Their moves (the Dash Gauntlet's dashes, the Mirror Hall's mirrors, the Deep Mine's floors) use the shared kit sounds where they cast champions' spells, and none otherwise.
- **More music for the cave.** `music-cave` plays in the cave until BattleCats' fight starts, and in the Deep Mine. A lead for more, CC0: Holizna's *Gamer Soundtrack: Caves*, https://freemusicarchive.org/music/holiznacc0/gamer-soundtrack-caves (not downloaded).
- **Whole Sonniss one-shots.** Sonniss's licence forbids redistributing its files as sound effects. Every Sonniss bed is an excerpt, at most 70% of its recording (`BED_SHARE` in `sfx.mjs`). A one-shot, though, is one sound, and some picks are whole files: re-encoded, folded to mono, levelled and trimmed of silence, but whole. Using a sound effect in a game is what the licence is for, so this is likely fine, but it's the user's call; if not, cut each to its attack and body, or swap it for a CC0 one.
- **Sounds while paused.** A pause (the menu, dialogue, a reveal, death) freezes the effects but not their sounds: a cast heard just before a pause lands its hit after it ends.
- **A boss's shared sounds aren't voiced.** A boss's Slash or Attack Reset plays at the shared pitch, not its champion's `VOICES` rate: `Arena.play` doesn't say which foe cast it. Its lunges, dashes and shields are voiced.
- **Stings are mono.** Every one-shot is folded to mono, the reveal and victory stings included. Stereo stings would be wider; they'd need their own branch in `sfx.mjs`'s `cut`.

## Music

All CC0, each licence checked on the track's own page; the full log is `D:/cambc-sfx/SOURCES.md`.

| Track | Artist | Page | Used for |
|---|---|---|---|
| Bluebonnet in B Major | Kistol | https://opengameart.org/content/bluebonnet | `music-meadow` (top) |
| Afternoon Nap | Tsorthan Grove | https://opengameart.org/content/afternoon-nap | `music-meadow` |
| Meadow Thoughts | Écrivain | https://opengameart.org/content/meadow-thoughts | `music-meadow` (128 kbps source) |
| Nocturne Op. 9 No. 2 (Chopin) | Frank Levy, Musopen | https://archive.org/details/musopen-chopin-complete-works-flac | `music-meadow` |
| Catmint in C Major | Kistol | https://opengameart.org/content/catmint | `music-autumn` (top) |
| Barque sur le lac | Komiku | https://opengameart.org/content/barque-sur-le-lac | `music-autumn` |
| Nocturne in E minor Op. 72 (Chopin) | Luke Faulkner, Musopen | (as above) | `music-autumn` |
| First Snow | Tsorthan Grove | https://opengameart.org/content/first-snow-1 | `music-snow` (top), also the slate islands |
| Harmony in the Mists | Tsorthan Grove | https://opengameart.org/content/harmony-in-the-mists | `music-snow` |
| Berceuse Op. 57 (Chopin) | Olga Gurevich, Musopen | (as above) | `music-snow` |
| Un désert | Komiku | https://opengameart.org/content/un-d%C3%A9sert | `music-mesa` (top) |
| Long Winter | Indieteur | https://opengameart.org/content/long-winter | `music-mesa` |
| Daydream (no rain) | Tsorthan Grove | https://opengameart.org/content/daydream-0 | `music-cave` (top) |
| Contemplation | Joth | https://opengameart.org/content/contemplation-0 | `music-cave` (160 kbps source) |
| First Light Particles | Yoiyami | https://opengameart.org/content/first-light-particles-%E2%80%93-cc0-atmospheric-pianoambient-track | `music-rooms` (top) |
| Another August | cynicmusic | https://opengameart.org/content/another-august | `music-rooms` (the page asks for credit; the licence is CC0, so it's optional) |

Each is cut whole: stereo Opus at 56 kbps, levelled to -24 LUFS integrated. Each plays once, then rests 40–75 s before playing again, so no track needs a seamless loop.

## Licences

| Mark | Meaning |
|---|---|
| CC0 (Kenney) | Kenney's packs (kenney.nl), public domain. |
| CC0 | The music above. |
| CC0 (OpenGameArt) | OpenGameArt items licensed CC0 alone, each page checked; logged in `D:/cambc-sfx/SOURCES.md`. |
| CC0 (Freesound) | Freesound sounds marked CC0; recheck each page before release, as Freesound's filter also returns CC-BY and NC. |
| Pixabay licence | Pixabay's own: free, no credit, not to be sold or redistributed on its own. Not CC0. |
| Sonniss GDC YEAR | Sonniss's yearly GDC bundle. Royalty-free in a finished game with no credit. Not to be redistributed as sound effects, nor used to train AI. Ship only the excerpts the game plays. |

No CC-BY, CC-BY-SA, NC or credit-required material is used anywhere.
