# Pantheon postmortem

Pantheon finished 1st of 831 at Cambridge Battlecode Autumn 2026. Our postmortem is a small open-world retro RPG built on the game's own art (Pixi v8, React and Vite).

**Release:** the site is hosted on Vercel at https://cambc.alext.app/, built from the `prod` branch of this repo's remote, `origin` (the private `cambc-rpg`), with the repo's root as the root directory. Work goes on `main`, and pushing it to `prod` (`git push origin main:prod`) releases it. `vercel.json` lets browsers cache `/assets/` and `/baked/` for good, since every name there changes with its content: Vite hashes what it builds and imports (the visualiser's art is in `src/visualiser/`, imported rather than served from `public/`, for this reason), and a bake's name is its key. So anything a page asks for by a fixed name belongs in `public/` outside those two folders, which keep the default caching.

This file covers what the code can't tell you quickly: what the site is for, how to write for it, how to run and check it, where things live, and the rules that are decisions rather than accidents. How each piece looks and moves is described in the comment at the top of its file; read that before changing it.

## The idea

The site is a game you explore, not an article. You walk Prism, the champion at the core of our winning strategy, across floating islands over a dark void, and the postmortem lives in the world as NPCs, exhibits, rooms and boss fights.

- **Bosses** are rival teams from the finals, themed loosely:
  - **Mite** (2nd), in the coliseum. They beat us 11–10 in the upper semifinal; we beat them 12–9 in the grand final and 14–7 in its reset.
  - **Intercontinental Fish** (3rd), in a thicket on the west crescent.
  - **BattleCats** (5th–6th), in the cave where their Prism mines her gems.
- **Boss reveals:** coming close to a boss the first time plays a short draft-style cutscene with the team's splash art, then the fight.
- **Finals maps:** the 63 grand-finals maps are `references/maps/06*`. Decoding `.map26a` needs the engine's map builder (`scripts/engine/wasm.mjs`).

## Principles

**A retro game first.** Everything is learned by playing: no instruction text on screen, except the ability bar's key labels, the signpost by the spawn (which names the keys nothing else shows: WASD, T, C, E; on a layout that prints other letters there, it points to Escape's Controls page instead), the map table's three guides, each gone once its tool is used, the Escape menu's Controls page, which shows only when asked for, and each arcade game's rules, shown as it starts, which keep only its goal and what playing won't teach. Content is tied to something only we have: no generic gamification, and nothing the reference postmortems already did (DIET CODE's race to 1000 gems, Claudus Maximus's map quiz and six-moment replay).

**Keyboard and mouse only.** Touch and mobile play are not supported, and won't be: that is decided, not pending. A touch-only device gets a looping tour of the islands instead ([Touch devices](#touch-devices)).

**Faithful in look, loose in rules.** Sprites, attacks and abilities match the game. Its rules bend wherever playing it exactly would feel wrong: no replayed routes, turn-by-turn stepping or real damage numbers.

**Layouts aren't landmarks.** The islands are made of the game's own tiles: ground, wall, hole, bush and camps. `world.ts` names some wall patterns after what inspired them: the watchtower (a square of wall with a fallen corner), the lighthouse, the rampart, the walled court, the ruined hall, the elk pen, the colonnade, the fallen bridge. To a player these are just walls, and nobody would recognize them as those things. Use the names to find code, never in anything a player reads, and don't build on them as if a player knew them. The landmarks a player can recognize are the painted buildings and props: the coliseum, museum, war room, lab, workshop, garage, cave mouth, the Combat Arena's hatch, the brain in a vat, the koi pond, the Core, the arcade, the altar, the signpost, the credits tome, the ward and the bosses' mementos.

**Pixel art throughout.** The visualiser's art is the base: theme palettes, ground, bushes, sprites and spell animations. Augment it (light, ambient life, detail, contrast within a palette); don't replace it. Anything new sits on the same art-pixel grid with crisp, pixel-stepped edges, and effects stay subtle, especially over the void.

**Pixel art in code** (`pixelart.ts`, `rooms/props.ts`) does what pixel artists do by hand, so it needs no cleanup:

- Lines one pixel per column or row (`pxDist`, `onStroke`); outlines as a filled shape's edge, never a ring tested by distance; curves sampled a quarter pixel inside, so they don't end in nubs.
- Symmetric shapes painted on one half and mirrored (`Mirror`, `Raster.mirrorX`), or folded for a pattern with a handedness; counts around a ring a multiple of 4 (`ringCount`), so every axis meets a mark the same way.
- Odd-width props anchor on their middle pixel, even ones between their middle two (`placeX`, `middle`); sprites on whole art pixels.
- Whole ramp steps for tone, shading rounded separately so a pattern's steps don't jitter; no detail smaller than it can be drawn (merge specks with `despeckle`, drop details from narrow bays).
- `node scripts/art/art.mjs [OUT] [NAME:PIECE,X,Y,W,H,ZOOM ...]` (`PORT=N`) renders every painted piece through `scripts/art/audit.ts`, with its orphan pixels marked and zoomed crops, and prints the checks: asymmetry, doubled lines and gaps should be 0; orphans few.

**Fluid motion.** Shapes may be pixel-stepped; timing may not, as stepped timing reads as lag. Move sprites smoothly, and ease fades and swells rather than counting through a few frames.

**Optimizations change nothing on screen.** Verify them with pixel-diffed screenshots ([Checking performance](#checking-performance)).

**Naming and assets.**

- The team is Pantheon ("prism best fih" was our end-of-season name). Internal bot names stay out of anything public, except on the garage's heads, which name our five main bots (aphelios, hyperion, astraeus, ocean, charybdis). Teammates appear by username only.
- The organizers allow their assets in postmortems.
- The tab's icon (`public/icon.svg`) is our website's, from pantheonofducks.com.
- The link preview (`public/og.png`, 1200 by 630, in `index.html`'s `og:` tags) is made by `npm run og` (see [Running it](#running-it)): the title card's name, POSTMORTEM and rule, centred, over the coliseum's island in its ring of chasm. The tags point at the deployed address, `https://cambc.alext.app/`.
- `index.html` also sets `theme-color` to the void's `#0d0e12`, and with JavaScript off shows one line on the void instead of a blank page (its styles inline, so it doesn't depend on `styles.css`, which in dev arrives through the script).
- Our teammate's ultra-secret-pantheon-tech is ours to use, except its `sfx/` files: they're Riot Games', so leave them out, and the site needs no Riot fan-content notice.

## Writing the game's words

Players are other competitors. They know the game well, many of them better than any agent writing the text, and they will notice a number that can't be right or a claim that flatters us. Every plaque, NPC line, lab card and banner should hold up when one of them asks "is that really what happened?" Being credible matters more than sounding good. A December 2026 review of all the text found a dozen claims that were wrong, overstated or out of date, and as many sentences no reader could parse. What follows is what that review taught.

**Start from what the game already says.** [GAME-TEXT.md](GAME-TEXT.md) holds every word the game shows (`node scripts/text/text.mjs` regenerates it from the running game). Read the rooms near what you're writing. Note what they already call things: a gem deposit is a *tribute*, the fight room is the *Combat Arena*. Name only what a player can see and recognize ([Layouts aren't landmarks](#principles)). Note which facts are already told somewhere: each fact should have one home. A lab card can cover the same change as an exhibit, but it should say something different about it, not repeat the same sentence and number.

**The voice.** Plaques and exhibits speak as the team: "we", "our bot", short plain sentences, one point per page, a number where it carries the point. NPCs can have personality (Heart of Ruin's dialogue is the model), but what they say still has to be specific to us; a generic RPG greeting adds nothing. Use American spelling and plain idiom. Title Case for buttons, menus and inspect labels; sentence case for dialogue and results. Write it so it reads as people telling you what they found. Avoid the tics of generated prose: a tidy closing line built on a contrast ("The machines did the typing, and the games did the judging"), sentences in threes, punchy fragments. Where a page wants a closing line, a plain statement of the result is stronger.

**Don't garble.** Research notes are written for us, and compressing them sentence by sentence produces text only their author can read. Signs you've done it:

- **Jargon from our repo:** "the gate", "macro", "Calibration 2", "a Ladder suite", "points" (say "points of win rate"), "SPSA", "AUC", "p < 0.01". Explain each in plain words, or say what it means instead.
- **Packed clauses:** several facts joined by semicolons and colons ("the altars' make-ups, the camp groups'"). One fact per sentence.
- **Idioms that don't travel:** "turned half round" meant "rotational symmetry".
- **Templates:** generated sentences that call a champion "it", or repeat the same words for every case.

Test: would a strong competitor who has never seen our repo understand every sentence on first reading? If not, rewrite it from what it means, not from the note's wording.

**Check every claim against its source, and record the source.** Each string with a fact gets a comment saying where the fact comes from: the CHANGES entry, EXPERIMENTS section, file or commit, with the number quoted. Facts that are the team's own account (things we know but never wrote down) say so in the comment. Then check:

- **Is it still true?** Research is a log written over weeks, often by one agent at a time. A later entry may revise, revert, rescope or reinterpret an earlier one: the "stale data" lesson on the Prism Statue was reversed by the next experiment, and two "scrapped" lab cards had in fact shipped. Search CHANGES for the feature after the entry you're citing, use `git log -S`, and for anything said in the present tense ("we do X"), confirm the final bot ([references/finals/src](../references/finals/src)) does it. If it changed, say it in the past tense or say what replaced it.
- **What exactly does the number measure?** Against which bot or stand-in, at what fuel, over how many games, on which maps, and for which build? Ocean's 69.0% was a build from five days after it went live. "A fifth of the maps" was 20 of 130, a count, not a percent. The fresh-map gate scores 50 plus a paired difference against the reference, which is not a head-to-head win rate, so don't show it as one.
- **Scope words** ("only", "every", "always", "never", "all", "the") are where overstatement hides. "Mite used crystals to hop walls" happened on one map. "We only attack a Monolith when..." was one added trigger among several. Check each one against the source.
- **Causes:** give the source's own explanation, or none. Don't add a plausible reason the source doesn't give.
- **Things the game can't do:** check rules claims against [cambc-rules.yaml](../references/cambc-rules.yaml). For example, champions can't hand gems to each other.

**Get an independent check.** Once the text is drafted, have a fresh agent check the claims against the sources, giving it the files and sources but not your conclusions. Spot-check what it reports before you change anything: a checker can be wrong too. Most of the errors the December review found were facts the original writer had sourced, but from an older entry than the one that settled them.

**Generated text.** Some sentences are built by code, not written: the fight summaries (`scripts/arena/summary.mjs`, with per-fight overrides in `scripts/arena/summaries.json`), the draft's reasons (`table/why.ts`) and the painter's sign. Fix the generator or add an override, rebuild (`node scripts/arena/build.mjs` for the fights), and confirm only the words changed.

**Finish by reading the whole thing.** Regenerate GAME-TEXT.md, read the diff, then read every changed page as a player meets it. Mistakes show up in context that a line-by-line edit misses: a fact told twice, two names for one room, a sentence that contradicts the one next to it.

## References

This repo grew out of our competition repo (the public `cambc-autumn`), whose history, squashed, is its root commit, `f6f5e91`. `references/` keeps what the game's words are checked against and what the scripts read from it:

- `cambc-rules.yaml`: the game's rules, checked against the engine (cambc 5.0.1).
- `CHANGES.md` and `EXPERIMENTS.md`: our research logs, kept as they were.
- `finals/`: our final submission's source (the competition repo's `bots/finals`); `build-draft.mjs` compiles the map table's draft from it.
- `maps/`: every ladder map and the workshop's ladder-v4 look-alike, for `extract-maps.mjs`, `extract-workshop.mjs` and the arena's scripts.
- `core.png`: the picture the Core on the glacier is painted after.
- `replays/`: what the arena's scripts (`scripts/arena/`) read of our Finals and International qualifiers replays, as the competition repo's replay extractor left them: our 399 games' events and per-round state, every game's metadata, and each tournament's bracket (113 MB; the raw replays aren't kept).

The research logs and many source comments name the competition repo's other files (`research/notes/…`, `tools/…`, `bots/…`): read them from the root commit (`git show f6f5e91:research/notes/RUNNER.md`), or check it all out with `git worktree add .claude/worktrees/autumn f6f5e91`.

## Running it

```sh
npm install
npm run extract   # refreshes the visualiser's art and ground baker in src/visualiser/ from the local cambc install (committed, so a build needs no cambc install; the splash art is src/splash/*.webp)
npm run dev       # http://localhost:5173
npm run bake      # with dev running: pre-bakes into public/baked/ each island's ground that has no image yet (`npm run bake -- --force`: every island's)
node scripts/bake/bakecheck.mjs   # no browser needed: the bakes match the drawing code, every island has one, none is stale
npm run og        # with dev running: remakes the link preview, public/og.png
npm run build     # release build (dev features off) into dist/
```

Code paths below are under `src/game/`, except `App.tsx`, `main.tsx`, `dev.ts`, `fatal.ts`, `keys.ts`, `audio/` and `ui/` (`index.ts`, `styles.css`, `cursor.ts`, `hud.tsx`, `menus.tsx`, `pause.tsx`, `dialogue.tsx`, `screens.tsx`, `arena-ui.tsx`, `fx-ui.tsx`, `fx.css`, `minigame-hud.ts` and `.css`, `tactics-hud.ts` and `.css`), which are in `src/`.

| URL option | Effect |
| --- | --- |
| `?at=x,y` | Start tile (see [Places](#places)). |
| `?room=coliseum` | Start in a room, at its door: `coliseum`, `museum`, `cave`, `warroom`, `lab`, `arena` (the Combat Arena), `workshop`, `mechanic` (the garage), `hall` (the hall of banners, which has no teleport). |
| `?fight=ID` | In the Combat Arena, deal this fight first (ids in `arena/moments.json`). |
| `?fog=0` | Fog off. |
| `?boss=0` | No boss outdoors (Fish's crew). |
| `?seed=N` | World seed. |
| `?theme=a,b,...` | Repaints the islands in order, baking live, for previews. |
| `?rebake`, `?res=50` | Bake the ground live, at a given resolution. |
| `?fx=...` | Effects (see [Effects](#effects)). |
| `?ui=1.5` | UI scale. |
| `?save=0`, `?save=1` | Progress not kept and not read; kept under automation, which otherwise keeps none (see [Progress](#progress)). |
| `?sfx=lab`, `?sfx=on` | The sound audition panel, while any event is unsettled; sound under automation, which otherwise has none (see [Sound](#sound)). |

All but `?fx=` and `?ui=` are dev features: `DEV` in `src/dev.ts` turns them on together with the F and P keys and `window.game`. It follows Vite's mode (on in the dev server, off in `npm run build`), so a release build drops them with nothing to strip by hand; set it to `true` or `false` to override.

**Bakes.** Rerun `npm run bake` after terrain changes. Bake keys include the island seams and `BAKE_VERSION` in `ground.ts`: bump it whenever anything but the key's own inputs changes a bake's pixels (the cut, the worker, the colour snapping), rebake, and delete the stale images by hand (the bake lists them). This matters on the live site: `vercel.json` caches `/baked/` for a year by name, so an image changed under an old key stays stale for returning visitors. To catch a missed bump, the bake records a hash of the drawing code (`ground.ts`, `landmask.ts`, `blur.ts`, `noise.ts`, the worker, the `World` methods they call, the encoding in `Game.ts`; comments aside) at its `BAKE_VERSION` in `scripts/bake/bake-sources.json`, and, by key, a hash of each island's board and cut, which read land the key doesn't see (the coast smoothed over tiles past the island's rectangle, `World.islandAt` weighing every island's area). `node scripts/bake/bakecheck.mjs` fails when either differs from that record at the same version, when an island has no bake, on a stale image, and on an image named in `src/` (the cursors gallery's) that isn't a current bake; `npm run bake` refuses to run on such a change. A change that draws nothing new (the loader, a refactor) is recorded with `node scripts/bake/bakecheck.mjs --record`. Bakes are lossless WebP; lossy compression smears the flat palette. Chrome writes them with an sRGB colour profile, which the bake drops and the loader ignores (`colorSpaceConversion: 'none'`), so a colour-managed browser doesn't shift them off the sprites. A bake's colours also differ slightly from one machine's GPU to another's, so the bake writes only islands with no image yet; `--force` rewrites every island's under its old name, which only a deliberate fix should. Where a bake won't load, the island is painted live, and where that can't run either (no WebGL2 in a worker), it is plain grass cut to the same coast, so the game still plays; the bake fails rather than save one.

**Screenshots.** `node scripts/shots/shot.mjs "?at=82,78" PREFIX STEPS...` drives installed Chrome headlessly (`PORT=N` for another dev port, here and in `bake.mjs`; `VIEW=1600x900` for a viewport other than 1440 by 900; `MOBILE=390x844` to emulate a touch-only phone). The root README's pictures, in `docs/screenshots/`, were taken by `scripts/shots/readme/` (`readme-shots.mjs` for the scenes, `close-shots.mjs` and `sharp-shots.mjs` for the close-ups, `contact.mjs` for contact sheets to pick from), into `.shots/readme/`.

| Step | Does |
| --- | --- |
| `w`, `d`, `w+d` | Hold keys, then take a shot. |
| `press:e` | Press, then take a shot. |
| `click:X,Y`, `rclick:X,Y`, `hover:X,Y` | Act at viewport pixels. |
| `wait:MS`, `shot` | Wait; take a shot now. |
| `eval:<js>` | Print the result. |

**All the game's text.** `node scripts/text/text.mjs [OUT]` writes every word the game shows into [GAME-TEXT.md](GAME-TEXT.md), grouped by island and room. It starts its own dev server (or uses `PORT=N`), loads the game in installed Chrome, runs `scripts/text/collect.ts` in the page and reads each React panel off the DOM. Then it parses `src/` and lists, in the section each file belongs to, every other string that looks like words (fight banners, hover hints, the sign's failure lines), so text written inline isn't missed. `JSON=path` also saves the raw data.

**Debug hooks.** `window.game` is exposed for `eval:` in dev builds, private fields included:

- **Anywhere:** `game.setCharacter('Willow')`, `game.hurtPlayer(0.5)` (never kills), `game.switchLevel({ level: 'coliseum', x: 20, y: 12 })` (no iris; any tile), `game.teleport('fish')` (no menu; ids in `teleport.ts`), `game.revealed.add('coliseum')` to skip a reveal, `game.strays.cats`, `game.ward`. A camp's screen center is `camera.position + (u.x, u.y − 0.4·B) × camera.scale`.
- **Rooms:** `game.level.room.night(true)` (or `night(true, true)` at once) and `game.level.room.trophy()` in the coliseum or the cave; `game.level.room.lights(false)` in the cave. Outdoors, `game.fishMemento(); game.prize.at = game.time` raises Fish's memento at once.
- **Fights:** `game.level.boss` (its `state` and `ready` cooldowns; BattleCats' `bag`, `mining`), `game.hitFoe(u, damage, stun)` on a boss body's unit (`u.foe`), `game.hurtBody(game.player, 5, u.foe)` (kills), `game.wake(u)` for a camp.
- **Combat Arena:** `game.level.room.use(game.level.world.entities[0])` opens the book from anywhere (a session's first call only marks Vendetta's greeting as given and returns false: call it again); `game.roomAct('blue')` (or `'red'`, `'next'`, `'leave'`) acts on it.

### Checking performance

Each tool takes scenes as `name|query|steps`, or `@scripts/perf/perf-scenes.txt` (the islands, two fights and every room), with `PORT=N`. Steps are split at each `;`, so an `eval:` in a scene can't contain one.

- `node scripts/shots/detshot.mjs OUT @scripts/perf/perf-scenes.txt` takes deterministic screenshots (`Math.random` seeded, timers on a fake clock, Pixi's ticker stepped at exactly 1/60 s, CSS transitions off), so two runs of one build match pixel for pixel, apart from a rare off-by-one level on a few dozen pixels (`VIEW=`, `DPR=2`). Take a baseline from a worktree of the previous commit on its own port, then `node scripts/shots/pixdiff.mjs BASE OUT [DIFFS]` counts the pixels that differ.
- `node scripts/perf/prof.mjs OUT SCENES` samples the CPU while walking (`THROTTLE=4`, `SECS=8`) and prints frame times, idle share and the top functions; `STRUCT=1` adds how often each render group's draw order was rebuilt and what caused it, and `PRE=JS` runs a script in the page before sampling (a runtime patch to compare against). It and `glcount.mjs` take detshot's scene files as they are, skipping `shot` and waiting out `run:MS`.
- `node scripts/perf/glcount.mjs SCENES` counts WebGL calls a frame: draws, texture binds and uploads, framebuffer switches.
- `?runcheck` (dev server; `scripts/perf/runcheck.ts`, which main.tsx loads before play) compares the outdoor level's batches, attribute and index words and each static quad's in-place offsets with a stock rebuild of the same frame, after every rebuild and every third update in place, into `window.__runcheck` (read it with a scene's last `eval:JSON.stringify(window.__runcheck)`); `?runcheck=stock` checks Pixi against itself. Run it over the outdoor scenes, and with `CHROME_ARGS=--disable-webgl2`, after changing `runs.ts` or what goes in the outdoor layer.
- `node scripts/perf/programs.mjs` records the shader programs Pixi links at load, and the batch programs it links on then entering the lab, into `src/game/programs.json`, which `prewarm.ts` links ahead of Pixi. Rerun it after changing a shader or upgrading Pixi: a stale capture only loses the saving (about 0.4 s of a first visit's load). The batch programs (the graphics pipe's, the swaying default batch's and the dark rooms' lifted fighters', `lift.ts`, which sample as many textures as the device batches: often 16, 32 on most desktop NVIDIA and AMD cards) are kept by name and attributes only: `prewarm.ts` reads their sources from the programs Pixi will draw with on this device. A new batch program needs an entry in its `batchPrograms` to be linked ahead (and in `AFTER_LOAD` if Pixi first draws with it only after the load, so it queues behind the load's programs). Give each program its own name: Pixi adds `-2` to a name used before, so the shader's source, and with it the capture, would depend on which was made first.

What costs frames in Pixi here:

- Toggling `visible` or `renderable`, adding or removing a child, redrawing a batched Graphics (even a `clear()` of one already empty), or giving a sprite a texture from another source than its batch's rebuilds its whole render group's draw order on the next render, including the outdoor layer's thousands of grass blades. So hide by alpha, pack an animation's frames on one sheet (`packTextures`, `sheet.ts`), and give what churns a render group of its own, as the effect layers, shadows, warnings, health bars, each cluster's sparkles and the museum's recall clock (in the room's sorted layer at its depth) have. The effects' particles (motes, smoke, embers, bits of leaf and rock, flashes) are reused rather than made and destroyed (`SpritePool`, `fx/pool.ts`): a spent one waits at alpha 0 in its layer (the dash's dust, in the sorted layer, out of it), in a pool of one blend and, where it can be, one texture source; half the spares unused for a second are trimmed. The war room's dust waits in a layer of its own at its depth, as a pooled sprite's zIndex reset and set again would move it twice among the sorted ones; and the museum's and the war room's glints are one sprite a glinter, made at build and shown by alpha.
- The outdoor sorted layer holds only the 4-tile chunks the view reaches (`Foliage.cull`): the blades, and the walls (`Foliage.hold`), so a rebuild collects what is near rather than the whole world's. Chunks leaving the view are taken out in one pass over the layer (`removeMany`, `zorder.ts`), as Pixi's `removeChild` searches and splices the layer's thousands once per child; each chunk's blades are kept sorted by zIndex, so those coming in sort as runs.
- A rebuild of the outdoor layer collects its blades and walls in runs (`runs.ts`): each span of consecutive static pieces drawing from one texture source goes to the default batcher as one element, whose packing copies each quad's words as last packed, kept while the quads' change ticks, the wall's and the layer's hold. A quad's batchable is set only when Pixi next reads it, to update it in place or check its texture, from where its run put it. Units, effects and a piece that changed are collected as Pixi would, and the pieces stay the layer's sorted children, so the GPU gets the same bytes. At 4x throttle a rebuild of the outdoor group fell from 6.5 ms to 4.85 by the wolves and from 6.7 to 4.8 at Fish; packing every run's quads afresh instead was slower than Pixi's own collect (9 ms), as the cost is reading each sprite's scattered fields, not the calls.
- An outdoor building out of view hands its body's and shadow's children aside (`Game.cullBuildings`), so Pixi neither walks nor draws them; its update still runs, so it comes back as it would have been. Hiding by `visible` wouldn't do: Pixi still updates a hidden render group's transforms and buffers every frame. For the same reason a level not shown, outdoors or a room, is taken out of the tree (`Game.showLevel`) rather than hidden.
- The grass sways on the GPU (`sway.ts`, WebGL2): each blade's quad is packed once, upright, with its id in the batch's round-pixels field, and the batch shader leans it about its root from its parameters in a float texture and the time in a uniform. Only the blades within the player's reach, or rustled or shaken, are swayed on the CPU, until they settle. Swaying every blade in view on the CPU (a skew, so a new transform and a repacked quad each) cost, at 4x throttle, the median frame 1.6 ms walking the grove (5.75 to 4.15), 2.1 by the wolves (5.5 to 3.35) and 0.9 standing in the west (5.3 to 4.45). Flipped pixels are edge ties, 1–25 a frame, as the shader's 32-bit floats round where the CPU's 64-bit ones did. A bush blade is handed back only once its alpha is 1 again (below 1 by any amount, it packs as 254 of 255). The parameters' texture sits on the first unit past every batch's textures (Pixi's `maxBatchableTextures`: 16 on some GPUs, 32 on most desktop NVIDIA and AMD cards and SwiftShader); on a fixed unit 16, a batch of more than 16 textures took it over and the blades read zeros, sliding whole fields of grass sideways with the gusts. After a lost context Pixi resets its record of what each unit holds only for units 0–15, so `attachRenderer` (`pixi-internals.ts`) clears the whole record (not with `resetState`, which would also have the next batch bind an empty texture over the blades' unit for a frame).
- Pixi's events are off (`eventFeatures`, the stage's `eventMode`): the game listens on the canvas itself, and Pixi would otherwise hit-test the whole stage on every pointer move (0.4–1.4 ms outdoors, 0.2 in a room).
- A `mask` is a stencil: each frame Pixi draws the mask's shape into it and again to clear it, over all it covers, even while the masked container is empty. The coast's is 8,662 rects (35k vertices), so a coast mask cost 0.4–0.8 ms of GPU a frame at DPR 2 on a Radeon 890M. The ground needs none (its texture is cut to the coast), the clouds and the sunbeams clip to the land by a texture of it (`landsheet.ts`; on WebGL1 they keep the stencil), and the birds' masked layer is drawn only while a flock flies. A `LandSheet` sends its quad to the GPU only when it changes, and on WebGL2 the sunbeams are one sheet whose `split` draws what a sheet on the land and a fainter one everywhere drew, each pass's rounding kept (0.04–0.22 ms of GPU less at DPR 2).
- Blended fill costs per pixel: the stage's backdrop (the void and its glow, four screens of blended ellipses as a Graphics) is drawn once into a render texture and shown as one sprite, drawn again on resize and after a lost context.
- Keep a texture's sides within 4096, the most some older GPUs allow, or what it draws is lost there: the wall shadows' world-sized raster is cut into pieces around the shadow (`blurredRects`, 34 of them, 6.4 MB where the whole took 66 MB), and the cliffs' into the 64-texel cells holding cliff, packed on one 1024-square sheet (`rasterPieces`, 554 pieces, 4 MB where the whole took 67 MB). Many static pieces want a render group of their own (the cliffs' is one), or every rebuild of the level collects them.
- Every render group breaks the batch it sits in, empty or not: one per glint source would add 27 draws a frame at the shoals and 38 in the grove. Group what churns, but few.
- A pass of its own (`renderer.render` into a texture, as the fog's mask and its edge's cells are drawn) costs about 0.05–0.15 ms of CPU each; worth it where it replaces work per pixel or a CPU loop. A filter is such a pass, its framebuffer switched and cleared, every frame: each fighter's night lift was one, and is now drawn in the body's own batch while the body is untinted at full alpha (`lift.ts`), taking a dark room's framebuffer switches a frame from 6 to 4 in the hall and from 7.3 to 4 in the coliseum at night.
- A `zIndex` that leaves a child where it already sits among its sorted siblings rebuilds nothing (`zorder.ts`, patched on every container), but one set to a value and then back moves it twice: set it once (the museum's recall rings rebuilt its draw order every frame they showed). A moving unit or spell may keep its place past fixed siblings (the blades) until they would overlap (`settleDepths`), so walking through grass rebuilds only where the order would show.

## How it fits together

- **Levels:** the islands and each room are separate levels, each with its own `World`, layers, units and sight; only the player's is shown and updated. An entity's `door` names the room it opens into (E within a tile of its footprint); stepping onto one of the room's `World.exits` leads back out of that door. Changing level closes a pixel-stepped iris on the player (`iris.ts`), swaps levels while the view is dark (building a room on first entry) and opens it again.
- **Rooms** (`rooms/`, `RoomScene` in `rooms/index.ts`): a room can take over E (`use`), the pointer and leaving, set its own camera (`view`, `frame`), declare a fight floor (`arena`) and limit sight (`sight`; only the cave does, so pillars and rubble block targeting). A room's first E can show NPC lines before its own mechanics start: `use` declines it, the game shows the lines, and closing them, by Escape as well, calls `talked` (the war room's table and the Combat Arena's book work this way: the E that met the lines asked for the table or book, so it opens as they close).
- **Light:** rooms have no fog. The cave, lab, hall of banners, Combat Arena, workshop, garage and the coliseum at night are dark, lit through `rooms/night.ts`: a light map one texel per art pixel multiplied over the room, so light falls on the art's grid. A room asks for it with `ctx.light` (`RoomContext.light`), which adds its layers to the room's `over` and, unless the room says otherwise (the coliseum by day), draws its spells over the dark; each frame night falls or lifts before the room's update, and the light map is drawn after it, from what the room's `frame` gives (the bodies, the fires that throw their shadows, the wash's strength, the light from overhead), with every lamp's pool and every piece where the update left it. The rooms painted as solids from the front (the arcade, the lab, the workshop and the garage; all but the lab bake their light with `rooms/light-bake.ts`) light each fighter all over as the floor at its feet (`Night.lightFightersAtFeet`, `ctx.light`'s default; the cave, the hall, the Combat Arena and the coliseum, painted as heightfields with the fights out on open floor, ask for `fighters: 'map'`, the light map under each of a body's pixels): there the light map under a body standing against a bench or a machine is that solid's face, shaded or in its own shadow, which covered a champion's head in the dark. The body takes all the light on that floor (the lamps' and screens' pools, the studio's sun, the spells), read on the GPU from the light before the shadows, which those rooms render on its own first: the body's own footing would dim it all over. There a fighter's shadow dims a spell's light as it does a lamp's. Light a room's upright faces give themselves (the workshop's sign and canvases) goes in as `Night.face`, not a lamp, so it isn't taken for the floor's. Whatever the room draws in front of a body (a crane, a table edge) is cut back out of its patch, so it keeps its own light, as it stands that frame. A fighter's shadow falls only on what stands behind its body: the shadows are drawn on their own, each at its body's depth, and the sorted layer's pieces over them are cut out of them, each at its own depth, so a piece takes away only the shadows of the bodies behind it (a tool chest, a crate, a low south wall or the near stands stay unshadowed by a champion behind them, as a banner on the wall behind a champion still takes its shadow). In the rooms lit by the map each fighter is cut from its own shadow too, so it isn't dimmed by the shadow it stands in front of. The baked rooms keep, where a piece stands behind a part of the room lifted out to draw in front of it (the low south wall), the room's own surface in the bake (`Lifted`, `light-bake.ts`), so a drum by the wall doesn't light the wall's top as its own foot. In a room only the `grade` effect runs.
- **Painting:** interiors at 25 px a tile, buildings outdoors at the characters' 40, both modeled as solids or heightfields in the game's projection and lit by the islands' sun or a key light. Near walls are cut low, as a game's cutaway, and anything the player can walk behind draws over the player.
- **Placing:** anything added to an island late is placed last in `generateWorld`, so nothing laid out before it moves; keep it that way, or every `?at=`, bake and screenshot shifts.
- **Progress** (`save.ts`): see [Progress](#progress).
- **Prompts:** E acts on what is in reach. Where a tile reaches two things, the one added later wins; rooms with many pieces (the garage, the workshop) give each a tile of its own instead.

## The world

Code: `world.ts`. 210×122 tiles of islands over the void: the heartland in the middle and an island in each direction. Each island is a rectangle with its own theme and baked ground; `World.seams` mark the land bridges, where one theme gives way to the next. Generation, cliffs, foliage and fog sample noise relative to `World.origin` (the heartland's corner), so adding land to the north or west reshapes nothing already there. `?theme=` takes the islands in the order heartland, east, north, west, shoals.

What a player finds on each (wall patterns in quotes are `world.ts`'s names; see [Layouts aren't landmarks](#principles)):

- **Start islet** (meadow), off the heartland's south coast on a short neck: the spawn, Tavi, the signpost naming the keys (`rooms/signpost.ts`), the credits tome on its altar (`rooms/tome.ts`), and the ward on the neck (`ward.ts`). E at the ward flies it to the meadow by the museum, where its sight clears the fog over the museum; it keeps watch there from then on, across visits ([Progress](#progress)). An amber arrow (`marker.ts`) hangs over Tavi and the ward until each is first used.
- **Heartland** (meadow): the altar where gems are tributed, in a broken ring of wall to the west, with the museum south of it; a grove of dense bush around a gem clearing to the north-west; the war room in the south-east meadow; the arcade at the crossroads in the middle, between the altar's ring and the chasm's west rim (`rooms/arcadehouse.ts`; placed last). To the east a chasm rings an inner isle with the coliseum, reached only by a causeway from the north, kept by a golem ("the fallen bridge" on the south side is two stubs of wall). North of the causeway's head stands the brain in a vat (`rooms/brainvat.ts`; its words in `brainvat-plaque.ts`), found only once the chasm is crossed. Off the south coast, the dash islet (`dashIslet`): one tile of void all around it, so only a dash reaches it, and Heart of Ruin waits there.
- **North glacier** (snow): two lobes split by a crevasse, the painter's workshop on open ice, and a gem cache out on a spit ("the floe"). "The watchtower" is a square of wall on the east lobe. East of it stands the Core (`rooms/core.ts`, painted after `references/core.png`; placed last), an easter egg on the land farthest from the spawn on foot (121 steps); E reads its one line.
- **West crescent** (autumn): curled around a cove, with the lab in its north lobe and Fish's crew in a thicket on an isle in the cove (`World.landmarks.fish`). "The rampart" is a broken line of wall along its spine; "the elk pen", an elk walled in to the south. North of where the spit from Fish's isle lands, between the cove's cliff and the rampart's bend, a koi pond (`pondshape.ts` lays it out, `rooms/pond.ts` and `pond-art.ts` paint it; placed last): its water tiles stay ground but the pond's entity stands on them, so they block walking and dashing, and the bake is untouched; its shore keeps a tile or more from anything standing, so there is shore all round and nothing stands in the water. Its water, its stones (`pond-stones.ts`: at and in the water, under it and scattered on the ground round it, those on land small or flat decals so the player never seems to walk through one), koi, ripples, drifting leaves and glints are one shader on a mesh in the shadows' layer, drawn only while in view, fed each frame from a small simulation (eight koi, from a kohaku a tile long down, gliding, resting and rising to kiss the surface, each at a slowly drifting depth that the water veils it by, everything on the surface drawn over them); its reeds are sprites in the sorted layer (`Building.props`). A step along the shore rings the water; standing still at it a moment calls the nearest koi over, and they surface facing the player. Out of view, it doesn't update.
- **East mesa** (barren): the Monolith in a walled square with a gate on each side ("the court"); the Combat Arena's hatch among pillars of wall ("the ruined hall"); sinkholes in the south; the cave's mouth on the north shore, with three sleeping cats around it (`strays.ts`: E pets one; a fight nearby sends them bolting into the cave).
- **Shoals** (slate): five islets on thin spits from the heartland's south-east point to the mesa, the garage on the middle one, and a gem cache walled in at the far end ("the lighthouse").
- **Camps:** the generator's, and fourteen more groups strewn over every island (`STREWN`), each a group of its own and clear of every door and prompt.

### Places

| Place | Theme | `?at=` |
| --- | --- | --- |
| The spawn (Tavi at 88,105) | meadow | 90,115 |
| The ward on the neck; its spot by the museum | meadow | 90,102; 85,89 |
| The coliseum's door | meadow | 118,68 |
| The museum's door | meadow | 80,87 |
| The brain in a vat | meadow | 117,47 |
| The war room's door | meadow | 124,86 |
| The arcade's door | meadow | 101,66 |
| The chasm's south rim | meadow | 118,76 |
| The causeway's head | meadow | 117,53 |
| The grove's clearing; the altar | meadow | 70,54; 79,71 |
| The shore facing the dash islet; Heart of Ruin on it | meadow | 104,91; 104,95 |
| The mesa's walled square, south gate | barren | 178,68 |
| The cave's mouth; the cats around it | barren | 182,52; 178,51 |
| The Combat Arena's hatch | barren | 162,54 |
| North glacier: the crevasse; the east lobe; the gem cache | snow | 74,8; 109,19; 139,12 |
| The workshop's door | snow | 100,17 |
| The Core | snow | 118,18 |
| West crescent: north; south; by Fish's crew | autumn | 24,40; 24,90; 22,66 |
| The lab's door | autumn | 22,39 |
| The koi pond: south shore; west shore | autumn | 30,62; 23,59 |
| The shoals' far gem cache | slate | 196,112 |
| The garage's door | slate | 184,114 |
| Bridges east, north, west; spits to the shoals | | 150,63; 85,40; 53,69; 147,98 and 173,85 |

A wolf camp just past the start's neck sits at (100,86), (101,86) and (100,87): stand at 98,86 to test ranged attacks, 99,86 for melee.

## Rooms

Each room's file names the files that paint it; its header comment describes it.

**The coliseum** (`rooms/coliseum.ts`; `rooms/amphitheatre.ts` paints it and its building): Mite's fight. Its second life, the bracket reset, is fought at night by torchlight (`room.night`). When Mite is beaten, a gold Prism trophy drops onto the floor (`rooms/trophy.ts`); once it settles, the portcullis in the north wall rises, the only way into the hall of banners. Mite stays beaten, across visits too ([Progress](#progress)), so the gate stays open.

**The museum** (`rooms/museum.ts`; `rooms/gallery.ts` paints it): two rows of six exhibits and three on the dais (the altar between bronze statues of Prism and Vesper Vale), each an object from the game, or ours, with a plaque read with E. Willow, at the desk in the foyer, introduces them. The plaques' sources are in the comment over `EXHIBITS`.

**The cave** (`rooms/cave.ts`; `rooms/cavern.ts` paints it): BattleCats' fight, around their altar. The only room that limits sight; falling rock lies as rubble, which blocks walking and sight, for 12 s. The win raises a memento (`rooms/mementos.ts`).

**The war room** (`rooms/warroom.ts`; `rooms/chamber.ts` paints it; the table in `table/`): a working demo of our bot's draft.

- **The table:** the first E gives the table's lines (`TABLE_LINES`); after that, E steps up to it, the view frames the table, and the room takes the pointer: clicks edit, no attacks, and what the pointer is over is named in a corner. Guides ("SELECT A MAP", "CONFIGURE", "EDIT TOOLS") show at each tool until its first use.
- **Editing:** the tray's pieces are painted onto the map, every stroke landing on its mirror tile too; right-drag erases. The stand's plates set symmetry, size (32 to 56) and picks (3 to 5). The rack holds eight grand-finals maps and Pinball with its gem clusters turned to gold, where the draft leaves Prism out.
- **Statues:** a bronze statue on the dais for each pick. On a re-draft, staying statues slide to their new places, leaving ones crumble and newcomers are cast in their place, ordered to move as little as possible (`lineup`, `pairUp`), not in pick order, which the bot's picks don't depend on. Hovering one names why its champion was picked; E at the dais reads the whole team.
- **Why** (`table/why.ts`): a team's score in the model is its members' bias and linear terms (weight times the feature's z on this map) plus its pairs' synergies. A pick's reasons are the two map features that raise its score most against the average champion's, where the feature is not typical (|z| ≥ 0.35), said as the map's high or low side; "Strong on most maps" when its bias beats them; and the teammate it pairs with when that synergy matters. Where Prism sits out, the features that pushed her down.
- **The draft in the browser:** `table/draft.wasm` is the bot's own draft code (its map features, `draft/map_features.cc`, and fitted model, `draft/draft_model.h`) compiled to WebAssembly with cambc's wasi-sdk and the bot's flags through a small shim (`scripts/draft/shim.cc`); a draft takes about a millisecond. Where the spawns aren't connected, it falls back as the bot does, to its fixed tables. The model has no counter terms, and the features are measured from one side of a symmetric map, so both sides draft the same team. (The final bot also had a replay book that forced recorded picks on matching maps; the table leaves it out.)
- **Rebuilding:** `node scripts/draft/build-draft.mjs [--bot DIR]` rebuilds the WASM from a bot's directory (by default our final submission's, `references/finals/`; it finds cambc's wasi-sdk in its install, or `WASI_SDK`). `node scripts/extract/extract-maps.mjs` re-extracts the rack's maps into `table/presets.json` with the engine's own map builder.
- **Verified:** a script, since retired (`scripts/verify-draft.mjs`, last in commit 14a7394, as it needed the whole bot tree and the cambc CLI), drafted in the real engine (`cambc run-batch --rounds 0`) on every grand-finals map, generated maps, maps edited as the table edits them and maps split by walls, and compared both sides' picks with the browser's. On 289 maps (63 finals, 36 generated, 150 edited, 40 split), all 578 drafts and 2,450 picks agreed, in order.

**The lab** (`rooms/lab.ts`; `rooms/laboratory.ts` paints it, `rooms/apparatus.ts` the machine): E throws the machine's lever, and it runs one of our tested changes, finishing clean for a success or sputtering for a dud, then shows a card: title, win rate on a meter from 30% to 70%, what it was measured against, a description and a stamp. The cards are in `lab/changes.ts`, each with its source; over 50% counts as a success. A shuffled bag shows every card once before any repeats, and never one twice in a row.

**The hall of banners** (`rooms/hall.ts`; `rooms/hallart.ts` paints it, `rooms/banners.ts` the banners, `hall/teams.ts` the results): the finals' sixteen teams under the competition's own standard, reached only through the coliseum's north gate. Banners run in placing order from the north wall, ours and 2nd's flanking the standard; the better the placing, the larger and richer the banner. Each team's arms come from a hash of its name, with the champion it drafted most in the finals as the charge. A banner's plaque gives the team's placing, its finals seed and the ladder rating that set it (`tournament.json`'s `seedingRating`), and its series against us. The camera's center and zoom are a function of where the player stands (`RoomScene.view`), lifting to show the whole north wall near the dais.

**The Combat Arena** (`rooms/arena.ts`; `rooms/pit.ts` paints it; the fights in `arena/`): real fights from our tournament games, replayed on a model of their map for a crowd that bets on them. Entered by a hatch in the east mesa.

- **The book:** Vendetta's first E greets the player; after that E opens the fight card (`ui/arena-ui.tsx`): each side's fighters with their stats and a bet on each side. The fight plays, then the result: bet won or lost, the winner, a one-sentence summary, the stage, opponent and map, and the bets won so far. Walking away mid-fight calls it off and refunds the bet; once the fight has played out, its result stands.
- **Playback** (`arena/bout.ts`): a round every 0.6 s (0.28 s when nothing happens), each fighter's recorded actions in turn, with the champions' own effects; no damage numbers.
- **Fights:** `arena/moments.json`, extracted from our International qualifiers and Finals replays by `node scripts/arena/build.mjs` (see [MOMENTS.md](MOMENTS.md)). A fight is a run of skirmishes no more than 10 rounds apart (up to 75 rounds, ending before anyone respawns) that ends with one side wiped out. Every fighter starts on the 16×12-tile set and spends 90% of its rounds on it. The deck favors many fighters, kills on both sides and winners pressed hard or outnumbered; stomps, lulls of more than 5 rounds and time off the set count against a fight. Summaries come from `scripts/arena/summary.mjs`, overridden per fight by `scripts/arena/summaries.json`.

**The painter's workshop** (`rooms/workshop.ts`; `rooms/studio*.ts` paint it; the painter in `workshop/`): our map generator painting maps live on an easel.

- **The books:** three lecterns, each a family as our test suites drew it (`workshop/commission.ts`): Paradigms (twelve layouts unlike the ladder's), Ladder (the ladder-like maps, without the mutated real ladder maps, as the browser doesn't have them) and Designed (eleven scenarios that each test one thing). E at a book starts a map of that family; E at the easel, or "Draw Again", repeats the last family.
- **The painter** (`workshop/painter.worker.js`): a worker runs `workshop/mapgen/generate.mjs`'s `generate` (our map generator, as it was at the competition's end) with its `trace`, sending the grid as each stage leaves it, the attempt's spec, and why it failed or what it kept. The trace only reads: with and without it, 450 of 450 maps across the families come out identical, and `ladder-v4` rebuilt at seed 2026 matched the competition repo's `maps/generated/ladder-v4` byte for byte. Only the order of the reveal is ours (`workshop/sketch.ts`).
- **Screening:** the canvas fits at most 160 by 136 art pixels, so a map shows only if it is at least 84 pixels on its long side and no longer than 1.8 to 1. Failures that would look arbitrary on the sign (spawns too close, too many camps, too few or too many gems) are set aside. Over 300 seeds a family, the share of kept maps passed over: Ladder 13%, Paradigms 14%, Designed 27% (all of them too large).
- **The sign** (`workshop/board.ts`): the stage while painting (amber), the generator's reason on a rejection (red) and the size and picks on acceptance (green). A seed whose 40 attempts all fail reads "ALL 40 TRIES FAILED / NEW SEED".
- **Plaques:** sources in the comment over `PLAQUES`; the maps on the wall are decoded by `scripts/extract/extract-workshop.mjs` into `workshop/exhibits.json`.
- **Config:** `vite.config.ts` stops the dev server watching `.tmp/` and `.shots/`.

**The garage** (`rooms/mechanic.ts`; `rooms/garage*.ts` paint it): where our bots were built and run, at night. Each piece reads from the tile in front of it, so no tile reaches two: the engine (our fast runner), the server (our EC2 box), the radio (scrims and replays), four terminals (one teammate's username each) and five robot heads, our main bots by version (V1: Aphelios to V5: Charybdis), plainer to fancier. The text's sources are in the comment over it.

**The arcade** (`rooms/arcade.ts` wires it; `rooms/arcade-layout.ts` lays it out and lights it, `rooms/arcade-art.ts` paints the hall, `rooms/arcade-props.ts` the cabinets and the desk, `rooms/arcade-screens.ts` the screens, `rooms/light-bake.ts` bakes the light, as the garage's and the workshop's; `rooms/arcadehouse.ts` paints its house outside): the minigames' room, open late with its lights on, lit by a neon temple over the high-score board, two neon tubes and the cabinets' own screens. Its house stands at the crossroads in the middle of the heartland, between the altar's ring and the chasm's west rim, its door on the path that forks there. It is the room turned out, in the room's own paint and tubes: the hall's indigo panels under a black sign band, the hall's two tubes, pink over cyan, along the whole front, and the room's neon temple, the same sign, on a chrome-framed board on the roof with bulbs chasing round it. ARCADE in pink neon over a window with three of the cabinets lit in it, cyan tubes up two chrome pilasters either side of glass doors under a canopy of bulbs, Ryth's desk and a machine seen through the doors, a lit poster of the gem, a pink tube along the plinth, and skylights glowing violet in the roof. The temple's middle column stutters as it does inside, and the D of ARCADE drops out now and then.

- **The floor:** a small hall, 13 tiles by 3, everything against the north wall so the floor is clear. In the west, over the door, the attendant's desk with Ryth behind it, the scoreboard over them and the neon temple over that. To the east, our five machines in a row, a tile and a half apart: the Deep Mine, the Hedge Garden, the Dash Gauntlet, the Mirror Hall and the Tactics Table. The floor is new tile, a quiet checker of two violets, and shows each machine and the desk again, faintly, as polished tile does. The door is a wide opening in the low south wall between chrome posts. The whole hall is in view at once.
- **Our cabinets:** all one make and one height, each in its game's colours with a marquee of its game's mark and a screen playing its game (`PAINTERS`; the Hedge Garden's and the Mirror Hall's fixed maps shown in the middle of the glass, their own wall round them), whose light falls on the floor in front of it. E at a cabinet opens its card (`minigame/arcade.ts`): the game's name over one sentence, and a level dropdown (on the first level not yet won) beside Play. In the game, its rules show over the whole map, then the view eases in to play (`Game.survey`); "Exit Minigame" sits in the bottom right corner, "Rules" (the rules again) and "Restart" in the bottom left. Leaving a game lands on the tile in front of its cabinet. MINIGAMES.md has the rest.
- **The desk and Ryth:** a prize counter: a lacquered top with a chrome edge and a bell, a cyan tube under its lip, a lit case of gems in its front. Ryth stands behind it, an arrow over her until she is first spoken to; E at the desk's middle shows her greeting (`ATTENDANT`).
- **The scoreboard:** a board framed in bulbs over the desk, under the neon: each game's mark and its count from `ctx.arcade.scores()`, repainted three times a second, a count above zero lit white. E at either end of the desk opens the scoreboard overlay.
- **Light:** the neon is the key: the sign warm gold from high in the west, the tubes pink and cyan from the top of the wall over the machines, so the cabinets' tops catch the colour and their fronts turn away, over a cool ambient bright enough that the room reads as lit. The screens, marquees, the desk's tube and case, and the coin slots light themselves, each with a small pool. The machines are lit as solids where they stand (`light-bake.ts`, as the garage's are), and the player's shadow falls from every one of those lights, as they light the room, not the sign alone (`rooms/night.ts`). The glass (tubes, screens, marquees, board) and the lamps' own light draw over the shadows, so a shadow never dims a light. The player is lit all over as the floor at its feet (`Night.lightFightersAtFeet`), not as the machine or desk behind it: its body goes over a copy of the light map four times finer, on its own breathing mesh, so the edge falls on the body's.
- **Motion:** the screens at ten frames a second, the neon's hum, one of its columns stuttering now and then, the board's bulbs chasing, Ryth breathing. Outside, the frieze's bulbs chase and the gem in the pediment drops out for a moment now and then.
- **Tiles:** the floor's first row is the one the machines and the desk stand on, so the player walks right up to them, feet just in front of their bases; each piece is read from that row, from the wall's row behind it, which is blocked. A machine over a tile's middle is read from that tile, one over a tile's edge from both tiles, so tiles 7 to 13 each read one machine. The desk's middle tile reads Ryth and its ends the board.

## Controls

| Key | Does |
| --- | --- |
| WASD | Walk: a tile per 200 ms, a diagonal per 260 ms; the hop (and its footstep) keeps one 260 ms beat either way, so a straight walk glides a little ahead of its hops. |
| Click | Basic attack. |
| R-Click, Q, E | The champion's kit. |
| E, Enter | Talk to an NPC, read an exhibit or go through a door in reach (this takes E over Issac's Reset); at the war room's table, step up to it. |
| E, Space, Enter, Tab, Click | Advance dialogue; Escape closes it. |
| C | Champion select. |
| T | Teleport. |
| Escape | The menu, where nothing else takes Escape (see [HUD](#hud)). |
| + / − | Zoom, 0.6× to 1.6×. Zoomed in, a room that sets its own view (`RoomScene.view`) keeps the player on screen and stays inside its bounds; zoomed out, its view is as at 1×, so the void past its walls can show (the hall's edges keep moving one way as the player walks). |
| F | Dev: fog off and on. |
| P | Dev: freeze bosses; golems and monoliths skip their warned attacks while frozen, as their warnings would never land (hits still land, and a knockout resolves at once). |

Letter and digit keys are read by where they sit, not what they print (`src/keys.ts`'s `keyOf`, which every key handler goes through), so WASD and Q fall in the same places on AZERTY, QWERTZ, Dvorak or a Cyrillic layout, and the Tactics Table's 1–5 work where the number row types symbols. Zoom reads the printed + and −. Where the browser can read the layout (Chromium's `navigator.keyboard.getLayoutMap`), the ability bar and the Dash Gauntlet's rules name a key as the keyboard prints it (Q is A on AZERTY); the signpost, whose painted letters can't follow the layout, names WASD, T, C and E only where the keyboard prints those letters there (or the browser can't say), and otherwise reads "Esc for controls" (`rooms/signpost.ts`'s `OTHER_LINES`).

At the war room's table: click a tray piece to take it, then click or drag on the map to lay it (and its mirror); right-click or right-drag erases; click a rolled map to lay it out, or a plate to set symmetry, size or picks; hover names a piece, map, plate or statue; E, Enter, Escape, a walking key or the Exit Map Table button steps back.

## Teleport

Code: `teleport.ts`, `Game.ts` (`teleport`, `destination`, `updateBeaming`), `ui/menus.tsx` (`TeleportMenu`).

T opens a list of places under two headings: Explore (Spawn, Museum, War Room, Laboratory, Combat Arena, Workshop, Garage, Arcade) and Boss Fights (Mite, Intercontinental Fish, BattleCats). W/S or the arrows move; E, Enter, Space or a click goes; T, Escape or a click outside closes. It opens from any level, but not over dialogue, a reveal or the death screen, or while changing level.

- **Places,** all outdoors: the spawn's middle tile; for a room or a boss in one, the tile in front of its door (`World.doorstep`), where walking out lands; for Intercontinental Fish, the tile on the walk in from the spawn nearest the crew that still leaves it asleep (`fishApproach`), so arriving doesn't start the fight and three steps on do.
- **The beam** (`Beam`), after the visualiser's recall: the champion rises into a column of light, the view cuts to the place, and the champion drops in. While beaming, bosses and camps hold and nothing lands on the player; a fight left behind resets.

## Combat

Code: `abilities.ts`, `spells.ts`, `effects.ts`, `health.ts`, `champions.ts`, `death.ts`, `tribute.ts`, `combat/`, `Game.ts`.

Every champion has the visualiser's basic attack, one per round (0.75 s): melee champions lunge at range 1, ranged ones fire their own shot at range 3. Kits fill R-Click, then Q, then E, the attacking or signature spell first.

| Champion | R-Click | Q | E |
| --- | --- | --- | --- |
| Prism | Barrage | Prism Beam | |
| Stellar | Star Shower | Stellar Beam | |
| Ryth | Sky Beams | Attack Reset | |
| Marcella | Slash | Attack Reset (next attack stuns) | |
| Ren | Slash | Dash | |
| Tavi | Sleep Arrow | Attack Reset | |
| Willow | Heal (herself) | Attack Reset | |
| Varg | Attack Reset | Shield | |
| Heart of Ruin | Dash slam | Shield | |
| Vesper Vale, Vendetta | Attack Reset | Dash | |
| Cassi | Blue Blast | Stun Wave | Issac's Reset |

- **Targeting:** clicks take a camp whose sprite is within half a tile of the pointer; keyed casts take the camp nearest it. The camp must be in range and in sight, or the cast fails without spending its cooldown.
- **Ported rules:** stuns last 2.25 s, Varg's attacks splash the camps around the target, and Attack Reset always readies the attack (in the game it fails while the attack is unspent). Stuns don't stack: one landing on a stunned champion is wasted. Ren's passive deals 0.2x his Focus back to whatever strikes him, bosses and camps included (on a camp, as that share of one of his blows), even as he falls. Vendetta's readies both her abilities when she kills a camp or a boss body.
- **Health:** each hit takes an eighth of a camp's health; anything left unhurt for 5 s heals to full. A camp at 0 frees its tile and returns asleep once that tile has been out of sight for 10 s; a group cleared returns together, once each of its tiles has, so it pays out once a clear.
- **Heal and shield** scale from the game's base stats: Willow heals 60% of her health, Varg shields 25% and Heart of Ruin 12%. A shield lasts 3.75 s, absorbs damage first, and shows as a bubble (ours; the visualiser shows shields only on the bar).
- **Warnings** (`combat/telegraph.ts`, ours): heavy blows are marked on the ground first, the struck tiles outlined in red and filling in over the windup, then land on whoever still stands there. A dash leaves the champion untouchable for 0.25 s. Stunning or killing the caster first calls its warnings off. A unit spell's warning (Prism's beam, Marcella's slash, Cassi's blast and stun wave) follows its target's tile, drawn as an outline only, until 0.4 s before it strikes, then locks and fills: in the game a unit spell takes its unit wherever it goes, so here only a step in that last moment dodges it. Cassi & Issac's second body, Issac, steps off a warning 0.35 s after it is laid (a unit spell's, after it locks), and doesn't follow the player onto one.
- **Camps fight back,** as in the game: damage or a stun wakes the camp's group. Once a round, each awake monster hits the nearest champion in its range (wolf 3, elk and golem 4, monolith 5) with the visualiser's camp attack; one with nobody in range for 2 rounds falls asleep. A hit takes the monster's Strength over the champion's base health. A golem's rock and a monolith's beam are warned and can be dodged; wolves' and elks' attacks land at once.
- **Gems and gold:** a camp group cleared pays out the game's gems (wolf 4, elk 15, golem 36, gem cluster 7, monolith 200) and gold (wolf 40, elk 90, golem 160, gold cluster 20, monolith 300; Vesper Vale +33%). Each carried gem is +1.5 Focus to Prism's spells, as her passive. Dying outdoors or in a boss's room loses the gems but not the gold (dying in a minigame keeps them). Gold buys nothing, and there is no race to 1000.
- **Tribute** (`tribute.ts`): E at the heartland's altar while carrying gems (its prompt reads "Tribute") gives them all, with Prism's Focus going with them; after the first, the altar's lines end with the total given so far.
- **Death** (`death.ts`): the world pauses behind a death screen naming the killer, with a different verb each death. Any key respawns the champion at the start (`?at=` included), from any room or fight, at full health, with every ability ready and every monster asleep.

## Bosses

Code: `combat/` (`boss.ts` the framework, `mite.ts`, `fish.ts`, `battlecats.ts`, `damage.ts`), `Game.ts` (`makeBoss`, `arenaFor`, `updateBoss`, `updateFoes`).

A boss is a rival team's champions, scripted: its bodies (`Foe`s) are drawn and targeted as camps are, and its script moves them and lays warnings through its level's `Arena`. Each is built from what our replay studies found the team doing (`references/EXPERIMENTS.md`).

- **Waking:** coming close plays its reveal once, then the fight; retries skip the reveal.
- **Damage:** a player's blow deals its game damage (Strength, or the spell's multiple of Focus) over the body's health in the same units; a boss's blow is a share of a 1000-health champion, scaled by the champion's base health and 30% harder than its script's figure (`BOSS_DAMAGE`). Stuns on a boss last 1 s, cancel what it was winding up, and leave it immune for 4 s. A boss lays a stunning attack on a stunned champion only if it lands inside that stun (where its stun is wasted); otherwise it waits until the champion can move, so no stun follows another without its whole warning (ours).
- **During a fight:** the boss bar shows across the top, every body wears its health bar (red for the boss's, blue for the player's), the champion doesn't heal back, and the camera eases out to frame the player and the nearest boss body. A fight with no boss body in sight for 5 s is off, and the boss resets; in a room only leaving ends it. Dying respawns at the start, and the boss resets.
- **Kits and sight** follow the game: a boss body dashes only if its champion has a dash, its basic attacks reach 3 (ranged) or 1 (melee) and its spells 4, and it targets only bodies it sees. A body that has stood 2 s in one bush cluster can't be seen from outside it, the player's and the boss's alike (in the game it hides at once; the 2 s let a body be seen going in). Area blows already laid still land. Camps see into bushes, as in the game. Ours: the stun immunity above, and the warnings.
- **Balance** (ours): each fight is tuned to be won with any of the twelve champions by a player who steps off what they see in time and casts on cooldown, and lost by one who reacts late or stands in the open; no champion's stats were changed for it. Before scaling, a boss's melee blow is 0.04–0.065 of a 1000-health champion, a basic shot 0.035–0.08, a spell 0.07–0.13; a squishy champion (Stellar 650, Cassi 600) takes about twice what a 1200-health one does, as in the game.

**Mite** (the coliseum), as its Vesper Vale, on the floor only:

- 1400 health a life; keeps at range 3 and shoots a warned feather every 1.15 s at the player's body with the lowest health; fans feathers along 3–5 lines (ours); dashes aside and resets for two quick shots, and with a melee champion at its side, dashes away first;
- gold appears on the floor every 11 s: each one Mite reaches is a Greed stack (+25% damage, more fan lines, up to 3); a player who breaks it first heals 15%;
- below 40% health it falls back and recalls (5 rounds): any damage cancels it, otherwise it returns at full health; once a life;
- two lives: the first knockout is the bracket reset, at night, after which its crew's Ryth joins: it chases, strikes (with an attack reset every 8 rounds), and plants to drop stunning Sky Beams within 4. Ryth can be brought down; the win is Mite's knockout. A fresh fight starts by day.

**Intercontinental Fish** (the thicket on the west crescent's cove isle), as Cassi & Issac with Heart of Ruin:

- Cassi waits in the bushes, hidden once she has stood 2 s in one cluster. Her basic attack, a warned purple blast on the lowest-health body within 3, comes every 1.4 rounds; within 4 she casts a blue blast on one body every 8 rounds, and a stun wave that does no damage every 8 s. She keeps the fight within her reach through her own cluster, to a tile 3–4 from her target, and after 2.5 s with it out of reach crosses to another cluster's bushes. Found, she moves to another cluster; with no one in sight she moves up on where the crew last saw a body. The crew share where they last saw a body: with none in sight, Issac and Heart of Ruin go there and probe the tile, which finds a body still on it;
- Issac chases at about the player's pace and strikes, twice with his attack reset every 8 rounds; within 3 his dash path shows as a pale tell for 0.45 s (it does no damage), then he dashes in beside wherever the player stands by then and his blow lands on that tile 0.42 s later, warned in red. Heart of Ruin shields once hurt, slams down (3×3, stunning) on whoever hits the pair or is stunned, at most once every 6.5 s, and hits harder as its health falls; with no one in sight, it slams down where the crew last saw a body, if that is 1–3 away, as the game's slam hits unseen bodies (and, like every stun, not onto a body still stunned);
- one pick, two bodies: when Cassi or Issac falls, both do. The fight is won once the pair and Heart of Ruin are both down. The crew chases no further than 18 tiles from its ground: a body pulled to that edge walks home for 3 s before it chases again, though it still strikes, or slams, a body beside it;
- the win raises a memento on the crew's ground (`rooms/mementos.ts`), which stays, across visits too ([Progress](#progress)).

**BattleCats** (the cave), as Prism, Heart of Ruin and Marcella, the fixed draft and Prism strategy our replay study found:

- Prism mines the gem clusters (a 6-round channel, as a capture pays out 6 rounds after it starts; 7 gems each) and keeps every gem: each is +1.5 Focus, so her spells hit harder. Her bag shows under the boss bar, a pink gem a cluster, and has no limit, as carried gems have none in the game: the longer she is left to mine, the harder she hits. She never tributes it (in the game a win takes 1000 gems). A stun stops her mining; killing her spills her bag to the player. Breaking a cluster first takes its gems; clusters grow back after 30 s. Mining is contested as a capture is: a body of the player's beside the cluster loses her the count, and she turns on it. She starts no mining with a body within 3 of her, and passes over clusters with one within 3, so pressing her keeps her bag small.
- Prism's basic bolt (range 3) goes to the lowest health, her spells (range 4) to the nearest body: a warned 3×3 Barrage, and a stunning Beam on one body (a unit spell's warning) that needs a clear line of sight, so pillars and rubble are cover. Low, she walks back to Heart of Ruin once (she has no dash).
- Heart of Ruin keeps by Prism and slams (warned 3×3, stunning) whoever comes near her; each slam brings down warned rocks around it, which hit anyone below, its own side too (a rock on Prism stuns her, which stops her mining; on the player's bodies a rock only hurts). It shields once hurt; when it falls, the roof comes down around it.
- Marcella keeps by the altar and answers whoever comes within 4. About three rounds after the player starts hitting a cluster or Prism, or as soon as she is hit, she goes after the nearest body until 5 s pass without another such blow. She has the game's kit: she walks, a little slower than the player; her slash hits one body within 4 (a unit spell's warning), her feet planted; up close her attack reset adds a second, stunning blow, each every 8 rounds. She is immune to stuns, so she can be outrun but not held.
- All three must fall; the win raises the cave's memento.

## Touch devices

Code: `ui/index.ts` (`TOUCH_ONLY`), `ui/screens.tsx` (`AwayScreen`), `Game.ts` (`startShowcase`), `tour.ts`.

Not supported, by decision. A device with only a touch screen (`(hover: none) and (pointer: coarse)`; a tablet with a trackpad plays) gets the islands without fog, paused, the camera panning slowly around the heartland's landmarks, under one panel asking the player to visit on a computer, with a button that shares the link. No HUD, menus or title card.

## Without WebGL

Code: `ui/index.ts` (`NO_WEBGL`), `ui/screens.tsx` (`NoWebGL`), `main.tsx`.

The game needs WebGL: the fog, the grass's sway, the land sheet, the outdoor runs and the night lift are WebGL shaders and Pixi internals. Where the browser can't give it WebGL (turned off, or a GPU it blocks), Pixi would fall back to WebGPU, which skips those shaders and draws the world without fog or its lights, or to its canvas renderer, which fails to start. So the page checks first, with Pixi's own `isWebGLSupported` (whose result Pixi's init reuses), and shows one panel in the touch screen's style instead, naming WebGL and hardware acceleration. WebGL1 still plays (see [Development notes](#development-notes)).

## Cursors

Code: `ui/cursor.ts`, `ui/styles.css` (`--cursor-default`, `--cursor-pointer`, `.stage.attack`), `Game.ts` (`updateCursor`); `/scripts/cursors/` on the dev server (`scripts/cursors/gallery.ts`) shows each cursor zoomed with its hotspot, at true size over the grounds, and its checks.

Three pixel cursors in the UI's gold: a dart everywhere, a hand over buttons, and a sword over a monster or a boss body that a left click would attack (the camp `targetAt` picks, so in range and in sight; not over gem or gold clusters, nor while play is held or in an arcade game without combat). `?cursor=none` keeps the system's.

- **Painted for the screen:** each sprite is rows of characters, painted at a whole number of device pixels per art pixel (about 2 CSS pixels) and given in an `image-set()` at exactly `devicePixelRatio`, so the browser shows it unscaled; repainted when the ratio changes. A fixed 2x image would blur at 125% and 150%.
- **At most 13 art pixels a side:** Chrome and Firefox drop a cursor over 32 CSS pixels wherever it crosses the window's edge; 13 keeps 3 device pixels per art pixel at 125%.
- **Checked:** the gallery's audit (mirror, gaps in the outline, doubled lines, strays, specks) should read 0 for every cursor, but for one speck on the sword: the shaded corner of its pommel, kept on purpose. The dart and sword are mirrored across the diagonal, so nothing leans.

## HUD

Code: `ui/index.ts`, `App.tsx` (what the game reports, and the C, T and Escape keys), `ui/hud.tsx`, `ui/menus.tsx`, `ui/pause.tsx`, `ui/dialogue.tsx`, `ui/styles.css`. All DOM UI scales through `--px` (`UI_SCALE`, or `?ui=`); ability icons snap to whole 16 px cells, and the ability bar and champion menu shrink to fit the window. The title card shows on a visitor's first visit only (`localStorage` remembers it was opened) and never under automation; `?fx=all,title` forces it, `?fx=-title` drops it.

- **Ability bar** (`Abilities`, `Game.updateAbilityBar`): shown outdoors and in a boss's room; hidden in the other rooms, and on the start islet until the player first walks out past Tavi. Only the bar and the purse over it hide: the abilities still cast. The purse also hides in an arcade minigame, which keeps its own count (the Deep Mine's gems) or none.
- **Minigames** (`ui/minigame-hud.ts`, `minigame-hud.css`): the arcade games' strip, banner and overlays are in this HUD's style: its panel and gold, never a yellow of their own.
- **Menu** (`PauseMenu`): Escape opens it wherever nothing else takes Escape, so not over another panel or a dialogue, at a room's table, in a minigame (where Escape steps back or asks to leave) or mid-change of level. It pauses the world, under the title card's PANTHEON and POSTMORTEM and its rule (the title card's own classes, the name smaller and the rule given more room), with buttons boxed as the teleport menu's places: Resume, Controls (the keys, as `keyName` prints them, on a panel as the credits'), Champions and Teleport (the menu gives way to C's or T's menu, which closes back to the world; Champions does nothing where C couldn't open its menu), a faint line under them, then Fullscreen (Exit Fullscreen once in, the menu staying open; only where the page may go full screen; full screen, Chromium's keyboard lock keeps Escape for the menu, held to leave, while elsewhere Escape leaves full screen), Credits (the tome's own `Credits`, over the menu's backdrop) and Clear Progress (a panel as the Controls page's asking "Are you sure? This cannot be undone.", with Cancel, focused first, and Clear side by side; A/D, the arrows or Tab move between them; Clear empties the save and reloads the page). Sound and Music (only where there is sound) are toggles side by side on one row, gold when on and grey behind a dashed line when off; A/D or the arrows move along the row, W/S or the arrows between rows. In a window under 650 px tall the name shrinks, under 570 px it goes, leaving the buttons; under about 460 px the menu, or its page, scrolls, keeping the focused button in view. A page goes back to the menu by Escape or a click outside, the Controls page by E too; the menu closes by Resume, Escape or a click outside.
- **Error screen** (`ErrorScreen`): see [Errors](#errors).
- **Fonts:** Silkscreen and Cormorant Garamond (500, 600) are served from the site (`@fontsource`, imported in `main.tsx`), not from Google Fonts.
- **Credits** (`Credits`): E at the tome by the spawn opens a panel with two buttons stacked, to the competition's site and to our repo (`CREDIT_LINKS`), one lit: a walk key, an arrow or Tab moves the light, and Enter or a click opens its page in a new tab. Its words are in GAME-TEXT.md.

## Progress

Play is kept across visits in `localStorage` (`save.ts`, one JSON object under `pantheon-postmortem:save`), so a refresh carries on where it stopped. Each owner reads its part as it is built and writes it as it changes; what changes every step (the fog, the player's tile) is read off the game as the save is written. Writes are batched and made at once as the page is hidden or left, which a refresh always does.

- **Game:** the champion picked (not one a minigame lent), gems carried, gold, gems given at the altar, the fog explored outdoors, where the player last stood outdoors (in a room, the door it went in by; dead, the spawn), whether the ability bar has been earned (`pastStart`), each boss beaten (`beaten`: a beaten boss's level is built with no boss and its prize standing, `RoomScene.won` in a room, Fish's memento outdoors), each boss's reveal seen, the ward sent off, and the arrows dismissed (`arrows`: Tavi's and the ward's outdoors, and a room's that `ctx.marker` names with an id).
- **Rooms** (`ctx.saved`, keys prefixed by the room): the Combat Arena's greeting and its tally of settled bets, the war room's table lines and its three guides, and each arcade game's best (the Hedge Garden's and Dash Gauntlet's times, the Mirror Hall's steps, the Deep Mine's floor). The arcade's levels won and the scoreboard's counts are the `Arcade`'s own (`arcade.won`, `arcade.best`).
- **Not kept:** anything mid-way (a fight, a minigame run, a bet not settled, a dialogue), the Combat Arena's deck, and the title card's flag, which is its own key (it isn't cleared with progress). Two tabs open at once each write their own copy as they are hidden, so the last one hidden wins (a Clear in one is undone when the other is next hidden).

Escape's Clear Progress empties it. It is off under automation (`navigator.webdriver`), so scripts' page loads don't carry state; in dev, `?save=1` turns it on there and `?save=0` off anywhere, and a world other than the islands' own (`?seed=`) keeps none. Bump `VERSION` in `save.ts` when a change would make an old save wrong (the islands' layout moving, a key's meaning changing): older saves are dropped.

## Errors

Code: `fatal.ts`, `ui/screens.tsx` (`ErrorScreen`), `main.tsx`, `Game.ts` (a lost context).

The error screen shows only for an error play can't go on from: start-up failing (`Game.start` rejected), the frames stopping (a throw in any of Pixi's ticker listeners leaves it requesting no next frame: after an uncaught error, the game's frame count, `watchFrames`, stood still for at least 600 ms while the browser drew 3 frames of its own since the latest error; a slow frame still counts, as the count goes up as a frame starts, and a browser drawing nothing, a hidden tab or a paused debugger, proves nothing, so the check waits on), React's tree coming down (a render's throw no boundary catches, main.tsx's `onUncaughtError`), or a lost WebGL context the browser doesn't give back within 5 s of the page being shown (a browser may give a hidden tab's back only once it is shown). While the context is lost the world is paused and the ticker stopped, nothing drawn or resized (a shader compiled meanwhile would throw), under a notice (none on a touch screen, which shows no HUD); it all resumes as the context comes back. An effect that fails to load or build is left out, logged, rather than failing the start (`createFx`). Nor does an island's ground that can neither load nor be painted live, drawn as plain grass instead (`ground.ts`), or a wall shadow whose canvas the browser won't give, left out (`terrain.ts`). Every other error (an input handler's, a timer's, a promise nobody waits on) is only logged by the browser, as the world still runs, and so is one from another origin's script (an extension's).

It stops the world (`Game.halt`, the ticker stopped) under the menu's backdrop, above everything, the title card included, in a React root of its own, so it shows when App's tree is gone. Its panel is the Clear Progress page's: **An Error Occurred**, Restart (focused first; reloads, carrying on from what was kept) and Clear Progress (the menu's question, then empties the save and reloads). From then on `fatal.ts`'s window listeners, the first in the capture phase as it is imported first, stop every key, press and wheel before anything else sees it, keys going to the screen alone; the browser's own keys (reload, F11) still work.

## Effects

Code: `fx/`, `ui/fx-ui.tsx`, `ui/fx.css`. Each effect is its own module and `?fx=` flag. A plain URL runs them all (the title card only once per browser); `?fx=none` turns all off, `?fx=-grade` drops one, `?fx=glow,impact` picks some, `?fx=all,title` shows the title card even if it has been seen.

| Flag | Effect |
| --- | --- |
| `debris` | Grit falling off the coasts now and then. |
| `ambient` | Per-theme motes and weather. |
| `birds` | Flock shadows passing over. |
| `dust` | Dash puffs. |
| `rustle` | Bushes shiver when walked through. |
| `glow` | Banded light pools; the altar's lightens the ground in its own hue. |
| `glints` | Twinkles on gems and gold. |
| `impact` | Barrage shockwave and camera kick. |
| `idle` | Camps turn to face the player. |
| `shafts` | Sunbeams, much fainter over the void. |
| `fogedge` | Stepped, dithered fog edge. |
| `grade` | Color-grading shader; near-neutral pixels get contrast only. |
| `frames` | Pixel-art UI panels. |
| `title` | Opening card. Opt-in. |

## Sound

Code: `src/audio/sound.ts` (the player, the mix, the music, each event's level in `MIX`), `scripts/sound/sfx.mjs` (the cuts), `Game.ts` (`sfx`, `ground`, `MONSTER_PITCH`, the beds' and music's tables, `updateEffects`'s effect sounds), `effects.ts` and `spells.ts` (each effect's `sound`, `VOICES`), the bosses through `Arena.sound`, `arcade.ts` (a minigame's result), and `App.tsx` and `ui/` (the menus' sounds, a dialogue line's in `dialogue.tsx`, the Sound and Music buttons in `pause.tsx`). The review sheet, every event with its pick, backups, sources and licences, is [SOUNDS.md](SOUNDS.md).

- **Not retro:** recorded and designed sounds, no chiptune, though the art is pixel art; Kenney's NES jingles are left out.
- **Sources:** cut from Kenney's packs, OpenGameArt and Freesound (CC0), one Pixabay sound, the Sonniss GDC bundles and CC0 music, collected outside the repo (`D:/cambc-sfx`, or `SFX_SRC`; every download's page and licence in its `SOURCES.md`), by `node scripts/sound/sfx.mjs [PREFIX,PREFIX...]`: each event's pick into `src/audio/sfx/`, imported so Vite hashes them, and the other candidates into `sfx-candidates/`, outside `src/` and gitignored, which only the dev server reads (for the lab) and no build includes. `scripts/sound/sonniss/` indexes the bundles' zips and takes files from them. Sonniss allows them in a finished game without credit but not redistributed as sound effects, so the site ships only the excerpts the game plays. [SOUNDS.md](SOUNDS.md) says how to add a sound and what the sounds should be.
- **Cuts:** a one-shot trimmed in `sfx.mjs` (`dur`) rings on past its cut until its source dies away (`ring`, up to its own length again) and fades over its last 30%, so nothing stops mid-note; `hard: true` keeps a cut where it is (Barrage's whoosh ending on its crash, the recall's channel, a take of a file of several), and `fade` sets a fade-out by hand.
- **Levelling:** `sfx.mjs` levels every file alike by loudness (EBU R128): a one-shot's loudest 400 ms at -14 LUFS, a bed's whole at -26, music's at -24, true peaks under -1 dBTP. Levels in the mix are then `MIX`'s alone, on a ladder under the biggest impacts (Barrage's crash, the Heart of Ruin's slam, Stellar's shower, Ryth's beams): spells about 5 dB under, basic attacks and monsters about 10, steps and UI 12 to 18, music about 20, beds 22 to 25.
- **Mix:** five buses (`sfx`, `small` for what comes often, `amb`, `music`, `ui`) into a master with headroom and a limiter. The biggest impacts (`duck`) dip the beds 8 dB, the music 5 and the small sounds 3 for a moment. Beds are high-passed at 130 Hz and shelved and dipped from 3.5 kHz, where insects and birds sing, so they never lead. A sound far off is duller as well as quieter, and past 18 tiles isn't played; one event twice within 40 ms is halved, several at once share their level, and past 24 voices the small sounds drop.
- **Champions:** an effect carries its own sounds (cast, hit as it lands, end), so the player's kit and a boss's play alike, a boss's a little under. A champion's voice pitches only the sounds its kit shares (`VOICES`).
- **Beds and music:** a bed by island theme outdoors (switching once a new theme has held 1.2 s) and by room inside. Music by island or room, streamed and crossfaded, a track left and come back to resuming where it was, resting 40 to 75 s between plays; none in the coliseum, arena, garage or a boss fight, and a little lower while monsters are awake.
- **Audition:** every pick was chosen by ear and is settled (`SETTLED` in `sound.ts`, which overrides a pick a browser kept). `?sfx=lab` (dev; `scripts/sound/lab.ts`) shows a panel of the unsettled events' candidates, and nothing while there are none: take an event out of `SETTLED` to audition it again, and after changing a pick, `node scripts/sound/sfx.mjs --sort` moves the files to match. A pick plays at once (cutting off the one before) and is kept in the browser; Solo silences the game while you listen; Copy Picks gives the JSON for `PICKS`. `node scripts/sound/sounds-md.mjs` rewrites SOUNDS.md's tables.
- **Muting:** Escape's Sound toggle mutes all of it, its Music toggle the music alone, each kept in the browser; muted, nothing is fetched. Under automation there's no sound, but for `?sfx=on` in dev.

## Development notes

- Everything the postmortem work writes stays inside `D:/cambc-autumn`, never in `../`, `/tmp`, `%TEMP%` or the home folder: worktrees go under `.claude/worktrees/`, screenshots under `.shots/`, and other scratch files under `.tmp/` (all gitignored). For a tool that writes to the system temp folder, point `TMP`, `TEMP` and `TMPDIR` at `.tmp/`.
- Vite allows one dev server per checkout: parallel work needs separate worktrees (`git worktree add -b pm-NAME .claude/worktrees/NAME main`, run from the repo root) on separate ports.
- Stopped background Vite servers can survive: kill the PID holding the port (`netstat -ano | grep :PORT`).
- A branch switch can leave a server serving stale code: restart it with `--force`.
- Experiments stay on their own branch until reviewed.
- The fog's mask has two makers that must agree: under WebGL2, two GPU passes (`fog.ts`'s `GpuMask`) that reproduce Chrome's canvas blur byte for byte (Skia's 4-bit bilinear upsample, then sigma 6.6 as three boxes, rounded per axis as Skia rounds); under WebGL1, the 2D canvas itself (or, where the canvas can't blur, `blur.ts`'s JavaScript blur). A change to the blur or the fray changes both, checked against each other (`--disable-webgl2` for the canvas). Likewise the fog's edge is shaded per art cell into a float texture under WebGL2 with float render targets (`EXT_color_buffer_float`) and per device pixel otherwise or zoomed far out (`fx/fogedge.ts`), one `shade()` for both.
- Nothing whose shape must match across browsers is blurred with the 2D canvas's `filter`: Safari went years without it, and has drawn it sharp on a canvas outside the document, so the coast cut live there fell out of line with the baked grounds' (black wedges of void between the ground and blocky cliffs). The land mask (`landmask.ts`) blurs in JavaScript (`blur.ts`, Skia's three boxes: byte for byte with Chromium where the box width is even, a level lower on about one pixel in a thousand where it is odd), the same in every browser; the wall shadows and WebGL1's fog keep the canvas's blur where `canvasBlurWorks()` says it works and fall back to `blur.ts` where not.
- Pixi is pinned at exactly 8.23.0 in `package.json`, as the game reaches past its public API. `pixi-internals.ts` is the index for an upgrade: every patch of a Pixi prototype is installed through its `patchPixi` (by `zorder.ts`, `runs.ts`, `sway.ts` and `lift.ts`, each at its module's load, before Pixi makes a batcher or a batchable, as some fields are set as Pixi makes each), the private fields read outside those four go through its accessors (but `landsheet.ts`'s `_tileTransform` and `rooms/night.ts`'s blend table), the texture units' reset after a lost context is there, and `RELIED_ON` lists, by file, everything else (`runs.ts`'s overrides on the layer itself and, for `?runcheck`, on the render group system; `fog.ts`'s unpack alignment); on any other Pixi, a dev build warns once in the console with all of it. `zorder.ts` relies on Pixi's internals (`_zIndex`, the setter on `Container.prototype`, sorting only through `sortChildren`, re-adding a child not setting `sortDirty`): before an upgrade, check that a few children set by `zIndex` still sort as Pixi would. `runs.ts` relies on more: `collectRenderables` calling `collectRenderablesSimple`; a sprite's collect being a blend push, `addRenderable` and a pop, which emit nothing between two normal sprites; `Batcher.break` packing an element that isn't a quad by `packAttributes` and `packIndex` and then setting its `_batch`; the `BatchableSprite` fields `_attributeStart`, `_indexStart`, `_batcher`, `_textureId` and `_batch`, which only `SpritePipe`'s `updateRenderable` and `validateRenderable` read; and the change ticks `_didContainerChangeTick` and `_didViewChangeTick`, bumped by every change a packed quad shows. Before an upgrade, check these, and run `?runcheck` over the outdoor scenes. After one, rerun `scripts/perf/programs.mjs`: the prewarm's capture is keyed by Pixi's version and skipped on any other.

## Open work

Known, not yet done. Strike an item off when it lands; add one when a change leaves something behind.

**Performance** (measured with `scripts/perf/prof.mjs`, `glcount.mjs` and first-entry timings):

- First entry to the cave (~700 ms) and the coliseum (~650 ms), under the iris. The cave's full-grid noise already comes from `fbmGrid` (its sparse samples still call `fbm`) and its distances skip by bounds, for only a few percent; what's left is spread: `paintCave`'s own loops (~230 ms), much of it `Math.hypot` (a square root instead changes the last bit), the noise grids (~95 ms) and `despeckle` (~70 ms; a typed stack might save a fifth). The coliseum's is `paintAmphitheatre`'s own (~170 ms), spread the same way.
- No automated check that the fog comes back pixel for pixel after a lost WebGL context: a deterministic version hung inside `detshot.mjs`. A one-off probe (lose and restore the context outdoors, read the mask back) found the GPU mask's bytes identical after a restore.
- Pixi's GPU probe (`getTestContext`, ~130 ms) at load. The shader links that blocked ~0.5 s of a first visit's load now run ahead of Pixi (`prewarm.ts`), leaving ~70 ms. Pixi links a program whose source isn't GLSL ES 3.0 twice, the second time with its attributes bound, so our own shaders (the koi pond's, the fog's, the land sheet's, the grade's) written as GLSL ES 3.0 would link once; the WebGL1 fallback would need the old sources kept.
- Fights: the outdoor level's draw order rebuilds on about a third of a fight's frames, and these rebuilds are the fights' long frames: by the wolves at 4x throttle nearly every frame over 18 ms spends 7–16 ms of it in that rebuild (about 1.9 ms each unthrottled, its ~1,700 sprites' `collectRenderables`, `_getGpuSprite`, `packQuadAttributes` and the batch's `break`). Almost all of them come from an effect's sprite set in depth (`Fx.draw`) and placed past a sibling (`zorder.ts`'s `place`). The sibling is rarely a blade the sprite overlaps (12 of about 370 refusals to lag). It is mostly another effect's sprite, which has no `fixed` box: a barrage's crystals, sparks and rubble pass one another. Letting a mover lag past another mover, lagging or not, whose box is clear now, checked each frame as for the blades, drew the same order wherever two overlap but cut the rebuilds only from 224 to 182 over the scene. What's left is effects truly overlapping one another, so the rebuilds can't be skipped, only made cheaper. The blades and walls are now collected in runs (see [Checking performance](#checking-performance)), which cut a rebuild by about a quarter (6.5 to 4.85 ms by the wolves at 4x throttle), though the p99 frame stayed at 24 ms; what it still costs is reading each piece's change ticks (about 1,600 objects scattered in memory) and Pixi's own collect of the units and effects. Giving the walls a `fixed` box, so movers lag past them too, changed no scene's rebuild count. Pooling the spell sprites changed neither the count nor the frame times. Culling the off-view walls and grouping the sparkles made each rebuild cheaper (by the wolves at 4x throttle, frame work fell from 17 to 10–12 ms mean, p99 from 51–58 to 27–32 ms). Splitting the sorted layer into render groups by row bands doesn't help: tried as a runtime patch (bands of 4, 8 or 16 rows, each a sorted render group, a child moved to another band as its zIndex crossed into it), it drew the same pixels but raised the median frame's work at 4x throttle at every band width, idle by 0.4–1.1 ms, by the wolves by 0.4–0.8 and walking the grove by 0.1–0.3, while a walk's p99 fell (30 to 19 ms at 4 rows). A rebuild collects one band rather than the layer, but each band breaks the batch and is walked every frame, which costs more on all the frames that rebuild nothing.
- The GPU sway rides on Pixi's internals: the batch's round-pixels field (`_roundPixels`, `_gpuData`), `DefaultBatcher.prototype.shader`, and a batch syncing its shader's uniforms only on first bind. Check `sway.ts` after a Pixi upgrade, with `detshot.mjs`: blades drawn upright everywhere mean the shader isn't used. The fighters' lift (`lift.ts`) rides on `BatchableMesh`'s and `BatchableSprite`'s `batcherName`, `GlBatchAdaptor.prototype.start` and that same first-bind sync; with it broken, the bodies in a dark room draw unlifted or through Pixi's default batch.
- Glints add and destroy a sprite every few seconds per source in view, rebuilding the level. Switching glints off altogether changed work at 4x throttle by less than the noise, and a render group per source costs more draws than it saves (above), so they stay. (The outdoor level's ~15 rebuilds a second standing idle were the brain in a vat's bubbles, sparks and frames, now a render group of its own, as each room's particle layers are.)
- A fighter's night lift (`lift.ts`) is drawn in its own batch, by a batcher whose shader is Pixi's batch shader with the lift after it, only while the body and all over it are untinted at full alpha; while it is tinted (a hit's flash, a boss's tint) or fading (hidden, dying), it is still a filter, one small offscreen pass apiece, as the filter's texture rounds a tinted colour into 8 bits as the GPU does (a Radeon under ANGLE rounds 0.5–0.6 of a step down), which no shader can match on every GPU. Each switch between the two rebuilds the room's draw order, twice a hit.
- The birds' layer still clips to the coast by a stencil while a flock flies (a few seconds every 16–30 s); a sprite shader reading the land's texture, as `landsheet.ts` does, would clip it without one.

**Sound** (details in [SOUNDS.md](SOUNDS.md)):

- Before release, drop the unpicked candidates from `sfx.mjs` and rerun it (32 MB of the folder's 42), the Sonniss ones above all: Sonniss's licence doesn't allow redistributing its sounds as sound effects, and every file in the folder ships in the build.
- Safari may not play Ogg Opus: switch the container to WebM (one codec, the same files' size) or add an AAC set, then check on an iPhone and a Mac.
- No purr for the cat, no bird or insect spots over the beds, no sounds for most room interactions (the lab's machine and the garage's engine have theirs) or the Combat Arena's replays.

**Checks:**

- The Combat Arena's `detshot.mjs` shots differ between two runs of one build (thousands of pixels in its first shot), so they can't check a change there.
- In a fight's first shot, the ability bar's slot just used can differ by a few pixels at its corners between two runs of one build (the DOM's compositing, not the canvas): hide the bar to check the canvas there.
- At DPR 2, now and then one shot of a run comes out a level off: the whole screen by 1, or an 8x8 block by 2–3. Rerun the scene before believing it.
- At zooms that aren't whole (0.73, 1.17, 1.6), a device pixel whose centre falls exactly on a texel's or an art pixel's edge lands on whichever side the GPU's arithmetic breaks the tie to, so any change to how a quad is cut up or clipped (a stencil for a texture's alpha, one sprite for several) flips a few such pixels, at full contrast but on the edge itself: look at them up close before calling them a regression.
