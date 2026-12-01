# Pantheon postmortem

Pantheon finished 1st of 831 at Cambridge Battlecode Autumn 2026. Our postmortem is a small open-world retro RPG built on the game's own art (Pixi v8 + React + Vite).

**Release:** the site will be released through a Vercel deployment at some point. Until then the `postmortem` branch stays local: don't push it.

## The idea

The site is a game you explore, not an article. You walk Prism, the champion at the core of our winning strategy, across floating islands over a dark void, and the postmortem lives in the world as NPCs, places and boss fights.

- **Bosses** are rival teams from the finals, themed loosely:
  - **Mite** (2nd), in the coliseum. They beat us 10–11 in the upper semifinal; we beat them 12–9 in the grand final and 14–7 in its reset.
  - **Intercontinental Fish** (3rd), the fish-themed one, in a thicket on the west crescent.
  - **BattleCats** (5th–6th), in the cave where their Prism banks her gems.
- **Boss reveals:** coming close to a boss the first time plays a short draft-style cutscene (1920×1080 splash art), then the fight.
- **Finals maps:** the 63 grand-finals maps are `maps/06*`. Decoding `.map26a` needs the engine WASM (`tools/mapgen/wasm.mjs`).

## Principles

**A retro game first.** Everything is learned by playing: no instruction text on screen, except the ability bar's key labels, the signpost by the spawn, which names the keys nothing else shows (WASD, T, C, E), and the map table's three guides, each gone once its tool is used. Content is tied to something only we have: no generic gamification, and nothing the reference postmortems already did (DIET CODE's race to 1000 gems, Claudus Maximus's map quiz and six-moment replay).

**Keyboard and mouse only.** Touch and mobile play are not supported, and won't be: that is decided, not pending. A touch-only device gets a looping tour of the islands instead ([Touch devices](#touch-devices)).

**Faithful in look, loose in rules.** Sprites, attacks and abilities match the game. Its rules bend wherever playing it exactly would feel wrong: no replayed routes, turn-by-turn stepping or real damage numbers.

**Pixel art throughout.** The visualiser's art is the base: theme palettes, ground, bushes, sprites and spell animations. Augment it (light, ambient life, detail, contrast within a palette); don't replace it. Anything new sits on the same art-pixel grid with crisp, pixel-stepped edges, and effects stay subtle, especially over the void.

**Pixel art in code** (`pixelart.ts`, `rooms/props.ts`) does what pixel artists do by hand, so it needs no cleanup:

- Lines one pixel per column or row (`pxDist`, `onStroke`); outlines as a filled shape's edge, never a ring tested by distance; curves sampled a quarter pixel inside, so they don't end in nubs.
- Symmetric shapes painted on one half and mirrored (`Mirror`, `Raster.mirrorX`), or folded for a pattern with a handedness; counts round a ring a multiple of 4 (`ringCount`), so every axis meets a mark the same way.
- Odd-width props anchor on their middle pixel, even ones between their middle two (`placeX`, `middle`); sprites on whole art pixels.
- Whole ramp steps for tone, shading rounded separately so a pattern's steps don't jitter; no detail smaller than it can be drawn (merge specks with `despeckle`, drop details from narrow bays).
- `node scripts/art.mjs [OUT] [NAME:PIECE,X,Y,W,H,ZOOM ...]` (`PORT=N`) renders every painted piece through `artaudit.ts` with its orphan pixels marked and zoomed crops, and prints the checks: asymmetry, line doubles and gaps should be 0; orphans few.

**Fluid motion.** Shapes may be pixel-stepped; timing may not, as stepped timing reads as lag. Move sprites smoothly, and ease fades and swells rather than counting through a few frames.

**Optimisations change nothing on screen.** Verify them with pixel-diffed screenshots.

**Naming and assets.**

- The team is Pantheon ("prism best fih" was our end-of-season name). Internal bot names stay out of anything public, but for the garage's heads, which name our five main bots (aphelios, hyperion, astraeus, ocean, charybdis). Teammates appear by username only.
- The organisers allow their assets in postmortems.
- Our teammate's ultra-secret-pantheon-tech is ours to use, except its `sfx/` files: they're Riot Games', so leave them out, and the site needs no Riot fan-content notice.

## Running it

```sh
npm install
npm run extract   # copies the visualiser's art, shaders and splash art from the local cambc install
npm run dev       # http://localhost:5173
npm run bake      # with dev running: pre-bakes every island's ground into public/baked/
npm run build     # release build (dev features off) into dist/
```

Code paths below are under `src/game/`, except `App.tsx`, `ui.ts`, `arena-ui.tsx`, `fx-ui.tsx`, `dev.ts` and the CSS, in `src/`.

URL options (all but `?fx=` and `?ui=` are [dev features](#dev-features)):

| URL option | Effect |
| --- | --- |
| `?at=x,y` | Start tile (see [The world](#the-world)). |
| `?room=coliseum` | Start in a room, at its door: `coliseum`, `museum`, `cave`, `warroom`, `lab`, `arena`, `workshop`, `mechanic` (the garage), `hall` (the hall of banners, which has no teleport). |
| `?fight=ID` | In the fight pit, deal this fight first (ids in `arena/moments.json`). |
| `?fog=0` | Fog off. |
| `?boss=0` | No boss outdoors (Fish's crew). |
| `?seed=N` | World seed. |
| `?fx=...` | Effects (see [Effects](#effects)). |
| `?theme=a,b,...` | Repaints the islands in order, baking live, for previews. |
| `?rebake`, `?res=50` | Bake the ground live, at a given resolution. |
| `?ui=1.5` | UI scale. |

**Bakes.** Rerun `npm run bake` after terrain changes. Bake keys include the island seams and `BAKE_VERSION` in `ground.ts`: bump it when the cut changes, rebake, and delete the stale images by hand. Bakes are lossless WebP; lossy compression smears the flat palette.

**Screenshots.** `node scripts/shot.mjs "?at=82,78" PREFIX STEPS...` drives installed Chrome headlessly (`PORT=N` for another dev port, here and in `bake.mjs`; `MOBILE=390x844` emulates a touch-only phone of that viewport; `VIEW=1600x900` sets a desktop viewport other than 1440 by 900).

| Step | Does |
| --- | --- |
| `w`, `d`, `w+d` | Hold keys, then shot. |
| `press:e` | Press, then shot. |
| `click:X,Y`, `rclick:X,Y`, `hover:X,Y` | Act at viewport pixels. |
| `wait:MS`, `shot` | Wait; shot now. |
| `eval:<js>` | Print the result. |

**Performance.** Each takes scenes as `name|query|steps`, or `@scripts/perf-scenes.txt` (the islands, two fights and every room), with `PORT=N`; the steps are split at each `;`, so an `eval:` there holds none:

- `node scripts/detshot.mjs OUT @scripts/perf-scenes.txt` takes deterministic screenshots: `Math.random` seeded, timers on a fake clock, Pixi's ticker stepped at exactly 1/60 s and CSS transitions off, so two runs of one build match pixel for pixel but for a rare level of 1 on a few dozen pixels (`VIEW=1600x900` another viewport, `DPR=2` a high-density screen). Take a baseline from a worktree of the commit before (its own port), then `node scripts/pixdiff.mjs BASE OUT [DIFFS]` counts the pixels that differ.
- `node scripts/prof.mjs OUT SCENES` samples the CPU while walking (`THROTTLE=4` slows it, `SECS=8`), printing frame times, idle share and the top functions; `STRUCT=1` adds how often each render group's draw order was rebuilt and what changed it, by caller (a sprite's or Graphics' change its pipe couldn't apply in place included).
- `node scripts/glcount.mjs SCENES` counts WebGL calls a frame: draws, texture binds and uploads (their bytes by format), framebuffer switches.
- Toggling `visible` or `renderable`, adding or removing a child, redrawing a (batched) Graphics, or giving a sprite a texture from another source than its batch's rebuilds its whole render group's draw order on the next render, the outdoor sorted layer's thousands of blades included. So hide by alpha; pack an animation's frames on one sheet (`packTextures`, `sheet.ts`; the blades are all on one); and give what churns a render group of its own, as the effect layers, the shadows, warnings and health bars have, and of the buildings the lab and the cave mouth (the rest batch with the blades).
- A `zIndex` that leaves a child where it already sits among its sorted siblings rebuilds nothing (`zorder.ts`, patched on every container). A `mover` (a unit, a spell's sprite) may also keep its place past `fixed` siblings (the blades) clear of it, its true depth waiting aside until they would overlap (`settleDepths`, at the end of each update), so walking down through open grass rebuilds only where the order would show.

`window.game` is exposed for `eval:` in dev builds, private fields included:

- **Anywhere:** `game.setCharacter('Willow')`, `game.hurtPlayer(0.5)` (never kills), `game.units`, `game.camera`, `game.switchLevel({ level: 'coliseum', x: 20, y: 12 })` (no iris; any tile, walkable or not), `game.teleport('fish')` (no menu; ids in `TELEPORTS`, `teleport.ts`), `game.revealed.add('coliseum')` to skip its reveal, `game.strays.cats` (each `state`: asleep, startled, bolting, gone), `game.ward` (its `state`: waiting, showing, talking, returning, placed). A camp's screen centre is `camera.position + (u.x, u.y − 0.4·B) × camera.scale`.
- **Rooms:** `game.level.room.night(true)` (or `night(true, true)`, at once) and `game.level.room.trophy()` in the coliseum or the cave (its memento); `game.level.room.lights(false)` in the cave (its art unlit, as painted). Outdoors, `game.fishMemento(); game.prize.at = game.time` raises Fish's at once.
- **Fights:** `game.level.boss` (its `state`, `ready` cooldowns; BattleCats' `bag`, `banking`, `mining`), `game.hitFoe(u, damage, stun)` on a boss body's unit (`u.foe`), `game.hurtBody(game.player, 5, u.foe)` (kills), `game.wake(u)` for a camp.
- **Fight pit:** `game.level.room.use(game.level.world.entities[0])` opens the book from anywhere (a session's first call only marks Vendetta's greeting as given and returns false: call it again); `game.roomAct('blue')` (or `'red'`, `'next'`, `'leave'`) acts on it.

## The world

Code: `world.ts`.

210×122 tiles of islands over the void: a hub with landmarks, an island in each direction with its own feature, and loops rather than dead ends. Each island is a rectangle with its own `name`, `Theme` and baked ground; `World.seams` mark the land bridges between them, where one theme gives way to the next in ragged clumps. Generation, cliffs, foliage and fog sample noise relative to `World.origin` (the heartland's corner), so adding land to the north or west reshapes nothing already there. `?theme=` takes the islands in the order heartland, east, north, west, shoals.

- **Start islet:** off the heartland's south coast on a short neck. The spawn's 3x3 tiles (the visualiser's decal, `World.spawn`); two standing stones where the path leaves; Tavi on the neck three tiles north of the west stone, facing the path, under an amber arrow until E is first pressed on her (`marker.ts`: any entity with `marker` gets one). West of the spawn the signpost (`rooms/signpost.ts`), oak planks reading "KEYS", "WASD to move", "T to teleport", "C for champs" and "E to interact" in a pixel font drawn for it. East of it, across from the signpost, the credits' altar (`rooms/tome.ts`, 51 by 56 at the characters' 40 a tile): an altar of the signpost's oak, a thick plank top over a framed, panelled front on a moulded plinth, a crimson runner edged in gilt laid along the top and hanging down the front to a tasselled point, a gem embroidered on it, and on it a tome lying open in our blue with gilt corners, a red initial and lines of text on its leaves, a gilt ribbon from its gutter. Every 5 to 11 s a breath of wind lifts the right page's far corner (up to 2 pixels) and swings the ribbon's tail a pixel east and back past rest, eased over 2.4 s (nine frames on one sheet); the runner and its tassel, heavier, hang still. E at it ("Credits") shows the credits (`Credits` in `App.tsx`).
- **The ward** (`ward.ts`): in the middle of the neck four rows past Tavi (90,101), under an amber arrow, drawn as the visualiser draws one (an orb in our blue under pale wings beating every 0.45 s, a slow bob over its shadow) at 2.5 times the characters' art scale. The visualiser's orb is a white glow in four rings of rising alpha; tinted our blue, which leaves its outer rings see-through; ours is solid and shaded as a ball lit from the north-west, in whole steps of a ramp round that blue: a darker outline, a pale-blue highlight up to the west. E at it ("Ward") sends it to the meadow south-east of the museum (84,89), where the corner of its 13x13 sight just takes in the museum and the row behind it, under its roof. The world waits and the HUD steps aside. It rises, flies there over the fog, wings quickening, with the camera following and leading it by as much as its easing trails, and settles as the view eases out with it (1.1 s) to 15 tiles across its shorter side, centred on the ward's tile (`WARD_VIEW`). Then the fog clears outward from it over 2.4 s, quick at first and slowing (shadowcast as the player's sight, walls blocking). Once it has cleared and nothing else holds the screen, it says that wards see a 13x13 square and never expire, and that this one has found the museum. Closing that eases the view back to the player (1.1 s). It keeps watch there for the session, blocking its tile, its sight counted as the player's; E reads its lines again.
- **Heartland** (meadow): the altar in its broken ring among ruins to the west, a grove of dense bush hiding a gem clearing to the north-west, and to the east a chasm ringing an inner isle with the 3x3 coliseum in a colonnade. One causeway crosses the chasm from the north, kept by a golem; on the south, where you first meet it, only a fallen bridge's abutments face each other.
- **The brain in a vat** (`rooms/brainvat.ts`, its plaque's words in `rooms/brainvat-plaque.ts`): out of the way in the open meadow north of the causeway's head (116,45, 2x2, placed last in `generateWorld` so nothing before it moves), found only once the chasm is crossed. Seen nearly from the front (`TILT` 0.26): a riveted steel base on a foot, a panel on its front (a screen with the brain's waves sweeping, two brass knobs, a green, two amber and a red lamp), a bronze collar, then a glass column with a domed top, filled to the dome's crown with pale aqua liquid, lit from a lamp in its floor; a spark gap's brass horns on porcelain over the dome. Inside, a machine in a brain's shape, all steel (a smooth shell, the temporal lobe and a ribbed cerebellum as parts of their own, panel seams, rivets), a brass gear turning in its crown, bobs three pixels on five wires to sockets in the vat's floor, its seams' nodes lighting in turn. Bubbles rise from a bubbler and off the brain and run up under the dome to an air pocket at its crown. Every 6 to 14 s an arc climbs the horns and breaks at their tips in sparks and a flash, the lamps and nodes surging; a loose plug on the base spits now and then. Six cables leave the base's sockets and snake off west, south and east over the ground, under the blades; over its last 10 pixels each sinks flush (its contact shade going, the soil's dark coming up in it) and goes under into a hole of its own, dark earth heaped on its far side and lit toward the sun, the cable over its near rim. E reads its plaque: how this world and our bot were made with AI.
- **North glacier** (snow): two lobes split by a crevasse with a bridge's stumps, a watchtower with the painter's workshop on open ice west of it, and an ice floe out on a spit with a gem cache.
- **West crescent** (autumn): curled round a cove, with a rampart along its spine and an elk pen. In the cove, on a spit, an isle of thicket round a clearing where Fish's crew waits (`World.landmarks.fish`).
- **East mesa** (barren): the monolith in a square walled court with a gate in each side, a ruined hall of pillars, and sinkholes pocking the south.
- **The strays** (`strays.ts`, their art in `strays-art.ts`): three cats asleep round the cave mouth, where BattleCats bank their gems (placed last in `generateWorld`, each a tile or two clear of where the cave's door prompts): a ginger tabby west of it, a black cat on the shore north-west of it, a grey tabby south-east of it. Each is the workshop's sleeping cat (`cat`, `studio-props.ts`, now in a `Coat`), breathing at its own phase and flicking its tail now and then; E at one ("Pet Cat") pets it as the workshop's cat is petted: eyes open, a slow blink, a purr, two swishes and three hearts (`heart`, shared with the workshop). A fight within 7 tiles of one (any cast of the player's outdoors, or a camp woken) startles it: its eyes open with a jump, it gives up its tile and prompt, startles the others within 5, and bolts by the shortest walk (no corners cut past what stands) to the cave's doorstep in bounds of two tiles, gathered at take-off and landing and stretched in the air (two frames drawn from shapes, outlined at the silhouette's edge, far limbs a step darker), then one last bound into the arch, fading and darkening into its dark. Once its spot has been out of the player's sight for 10 s (as a camp's tile before it returns; always, from a room), it is back there asleep. Every coat's frames and the heart are on one sheet; the hearts wait at alpha 0.
- **Shoals** (slate): five islets strung on thin spits, from the heartland's south-east point up to the mesa and out to a walled lighthouse round a gem cache, with the garage on the middle islet.

| Place | Theme | `?at=` |
| --- | --- | --- |
| Start islet, the spawn (Tavi at 88,105) | meadow | 90,115 |
| The ward, on the neck; its spot by the museum | meadow | 90,102; 85,89 |
| The coliseum's door | meadow | 118,68 |
| The museum's door, in the meadow south of the altar | meadow | 80,87 |
| The brain in a vat, north of the causeway's head | meadow | 117,47 |
| The war room's door, in the south-east meadow between the chasm and the coast | meadow | 124,86 |
| The chasm's south rim, at the fallen bridge | meadow | 118,76 |
| The causeway's head | meadow | 117,53 |
| The grove's clearing; the altar | meadow | 70,54; 79,71 |
| East mesa, the court's south gate | barren | 178,68 |
| The cave's mouth, on the mesa's north shore; the strays round it | barren | 182,52; 178,51 |
| The fight pit's cellar hatch, in the mesa's ruined hall | barren | 162,54 |
| North glacier | snow | 74,8 (crevasse), 109,19 (watchtower), 139,12 (floe) |
| The workshop's door, on the glacier west of the watchtower | snow | 100,17 |
| West crescent | autumn | 24,40 (north), 24,90 (elk pen), 22,66 (by Fish's crew) |
| The lab's door, in the west crescent's north lobe | autumn | 22,39 |
| Shoals, the lighthouse | slate | 196,112 |
| The garage's door, on the shoals' middle islet | slate | 184,114 |
| Bridges east, north, west; spits to the shoals | | 150,63; 85,40; 53,69; 147,98 and 173,85 |

A wolf camp just over the start's neck sits at (100,86), (101,86) and (100,87): stand at 98,86 to test ranged attacks, 99,86 for melee.

## Rooms

Code: `rooms/`, `iris.ts`, `Game.ts`.

- **Levels:** the islands and each room are separate levels, each with its own `World`, layers, units and sight; only the player's is shown and updated. A room has no land link to anything. An entity's `door` names the room it opens into (E within a tile of its footprint); stepping onto one of the room's `World.exits` leads back out of that door, or to the exit's own `to`. Changing level closes a pixel-stepped iris on the player, swaps levels while the view is dark (building a room on first entry) and opens it again.
- **Sight and light:** rooms have no fog. Only the cave limits sight (`RoomScene.sight`): it is shadowcast as outdoors, so pillars and rubble block targeting. The museum, the war room and the coliseum by day are lit throughout; the cave, the lab, the hall of banners, the fight pit and the coliseum at night are dark, lit through `rooms/night.ts`: a light map one texel per art pixel multiplied over the room, so light falls on the art's grid, in a cool slate ambient, with each room's fires and lamps pooling light in it. In a room only the `grade` effect runs.
- **Camera:** holds over the room's middle but keeps the player clear of the view's edges, unless the room sets the view by where the player stands (`RoomScene.view`, the hall of banners).
- **Painting:** interiors at the ground's 25 px a tile, buildings outdoors at the characters' 40, both as solids or heightfields in the game's projection, lit by the islands' sun (or a key light) with cast shadows. Near walls are cut low, as a game's cutaway (the coliseum, the cave, the war room, the fight pit), and anything the player can walk behind draws over the player. Outdoors, a building's ground shadow is traced along a shorter, more upright ray than the sun that lights its faces, and drawn lighter (`GROUND_SHADOW`, `rooms/amphitheatre.ts`); the signpost's and Fish's memento's are shorter, lean more north and are fainter still (`SOFT_SHADOW`), so the signpost's planks don't cast a slab.

**The coliseum** (`rooms/coliseum.ts`; `rooms/amphitheatre.ts` paints it and its 3x3 building on the heartland's inner isle).

- **Plan:** a heightfield of rings round an elliptical floor (podium, stepped tiers, an arcaded outer wall, a plaza, the cliff under it), drawn column by column from the front; curved walls lit panel by panel. The south half's structures are an overlay drawn over anything on the floor behind them. A floor of grey marble inlaid with slate (a Greek key, a guilloche, a sixteen-point star), worn and hairline-cracked; stands and walls of travertine, warmer and darker, so the two read apart. Braziers and torches round the rim (dark by day), a gated loge to the north, statues and banners in the gallery.
- **Night** (`room.night`), for the bracket reset: the floor is the lit stage under the rim's fires, with a soft light from above on its middle, and the stands sit in the ambient (its blue kept near its green: violet under orange firelight sums to pink). Each fighter throws one soft shadow away from where its light comes from as a whole (long beside a rim fire, short and faint in the middle), eased so steps don't swing it; their colours are lifted a little so they read. Spells lay faint light in their own hue; warnings stay painted on the floor, drawn firmer, never glowing. Night falls over 2.6 s as the torches catch in a sweep from the loge round both sides, and lifts over 3 s as they go out.
- **Trophy** (`rooms/trophy.ts`): once Mite is beaten, a gold cast of Prism on a stone plinth drops onto the floor's middle when the victory banner clears: its shadow gathers, the camera frames it, a thud and a ring of dust. A shine runs over it now and then; its plaque is read with E.
- **North gate:** a portcullis under the loge shuts a passage north (its bars a sprite of their own, masked to the opening). Once Mite is beaten and the trophy has settled (`Trophy.settledAt`), the camera eases to the gate, the bars rise over 1.9 s with grit, a shake and a roar, warm light spills out, and an amber arrow (`marker.ts`, pointing up) bobs at its foot until the player walks through into the hall of banners. The arch is lower than a champion, so the iris starts closing as the step into it begins and the step goes only a third of the way in (`Exit.reach`), before the head would rise over the loge. Mite stays beaten for the session, so the gate stays open; it is the hall's only way in.
- **Spectators:** the roster's people, a fifth of seats empty, no two of a kind side by side or one behind the other; the near stands' front row stays clear. They breathe, hop now and then, cheer arrivals and casts, and do a wave every 15 s or so.
- **Exit:** a passage south through the stands.

**The museum** (`rooms/museum.ts`; `rooms/gallery.ts` paints it), entered from a 5x3 temple front in the meadow south of the altar.

- **Building:** a travertine hall behind a marble portico of four columns (`MUSEUM` on its blue frieze, the gem in its pediment), each screen pixel cast as a ray into the solids. It rises a tile above its footprint, so only the row behind it is hidden.
- **Plan:** a foyer (Willow sitting on the desk, under an amber arrow until she is first spoken to: the room's `use` dismisses it and declines, so the game shows her lines) and a pillared doorway north into the hall, symmetric about a runner up the nave to a dais; the doorway's wall draws over whoever walks under it.
- **Exhibits:** eight on two rows of plinths, and three on the dais behind ropes (the altar, floating, between Prism and Vesper Vale recast in bronze, by their tones' ranks so the two match). Each is the game's own art, under glass for items, with a plaque read with E; Willow introduces them. Their lines are our season's measured results, sourced in `research/`.
- **Light:** three shafts of daylight with dust turning in them; glow pools under the gems, gold and altar; glints on the crystals.
- **Exit:** the foyer's south door.

**The cave** (`rooms/cave.ts`; `rooms/cavern.ts` paints it), where BattleCats bank their gems, entered from a crag on the mesa's north shore.

- **Mouth:** a four-tier crag of the coast cliffs' rock, each face lit flat by its facing, its strata running on round every tier; a black arch in its south face between two glinting gem clusters.
- **Plan:** a chamber of blobs (an apse to the north with the altar between two torches, alcoves and bays round it) and a tunnel down from the mouth, keeping the largest connected floor. Five stalagmites stand on the floor as walls; eight gem clusters and three of gold at the walls' feet.
- **Painting:** a heightfield of cliffs rising to a roof that fades to black. The rock is warped Voronoi plates whose beds lie at constant height, so they wrap round the bays and step at the plates' seams; iron-stained seeps run down the faces. The floor's tone follows its use: packed paths from the tunnel to the altar and the clusters, loose earth and bedrock off them, mud cracks under the shaft, flagstones in the apse, pools, pebbles and scree. Floor and rock are despeckled twice, so no lone pixel remains but the veins' glints. Gem crystals and gold nuggets are painted into the faces; stalagmites are painted by hand.
- **Light:** the wash from the torches, a shaft of daylight onto the floor's middle (a banded beam with dust), the day at the tunnel's foot, the altar's violet and every gem and nugget in the walls; over it each fire's pool, each standing cluster's (out while it's broken) and Prism's glow, fuller as her bag fills. Drips ripple the pools; the fighters' shadows run from the torches.
- **Rock:** falling rock gathers a shadow on its tile, drops in its last fifth of a second, throws dust, and lies as rubble (a wall: it blocks walking and sight) for 12 s before it crumbles. A quake shakes grit from the roof.
- **Memento** (`rooms/mementos.ts`): after the win the shaft swells and, when the banner clears, a black-stone cat with gem eyes and a gem at its throat (BattleCats, their Prism's bank) drops into it on a basalt plinth (`MEMENTO`, tile 20,14): the camera eases onto it, the beam dims as the cat blocks it, then a thud, a quake and dust. A sheen runs over it and its gems glint; its plaque is read with E.
- **Exit:** the tunnel's foot.

**The war room** (`rooms/warroom.ts`; `rooms/chamber.ts` paints it; the table's model in `table/`), a demo of our bot's draft, entered from a 4x3 keep in the meadow south-east of the altar.

- **Building:** a crenellated stone hall with a tower rising from its back, a studded door, firelit slits, blue banners and our shield over the door, a blue pennant on the tower.
- **Plan:** a sandstone hall. On the north wall, over a dais: blue panelling (so the bronze reads against it), a sign in the frame of a chart reading "PANTHEON DRAFT" in gilt on our blue between gilt rules (`sign`), banners and two torches. The map table stands in the middle on a red rug, a rack of rolled maps to the west, a drafting stand to the east with Stellar beside it. The table, rack, stand and the cut-away south wall draw over whoever walks behind them.
- **Light:** the torches and the table's candles pool warm light, breathing by eased noise; a high window's two shafts fall across the table, dimmed while it is in use; glints on the tray's pieces and the stand's plates.
- **The table:** an amber arrow (pointing up) bobs under its front edge until the player first steps up to it. E at it eases the view out (`RoomScene.frame`, 1.1 s) over the sign, the statues, the table and the furniture (450 art rows: all of it on a 900-pixel screen down to the tray). There the room has its own mechanics (`RoomScene.use`, `pointer`, `leave`; `Game` routes the pointer to it): clicks edit, no attacks, the ability bar hides, and what the pointer is over is named in a box in the corner. E, Enter, Escape, a walking key (which then walks) or the Exit Map Table button in the opposite corner (`RoomScene.leaveLabel`) steps back.
- **Guides:** at the table, an amber arrow (`markerArt`, 15 wide) and a word in the marker's amber outlined in its brown (`guideLabel`, the signpost's letters) at each tool, on the room's art grid: "SELECT A MAP" over the rack, "CONFIGURE" over the stand, and "EDIT TOOLS" under the tray, its arrow pointing up beside the word (there is room under the tray for only one row on a 900-pixel screen). The arrows bob and the words hold still. They fade in and out as the player steps up and back, and each goes for the session on that tool's first use: a scroll clicked; a piece taken or a stroke on the map; a plate clicked, lit or not.
- **Editing:** the map lies on the baize as a miniature in the visualiser's look (`table/mini.ts`; camps and altars as miniatures for each cell size in `table/icons.ts`, clusters in four variants so a field of them doesn't read as a lattice), spawns ringed blue and red, at 10 down to 5 whole art pixels a tile. The tray holds the pieces (wall, hole, bush, altar, wolf, elk, golem, gem and gold clusters, monolith, our spawn, the rubber, a clean sheet): click one, then click or drag on the map; right-drag erases. Every stroke lands on its mirror tile too, and the hovered tile's mirror is marked. Camps replace terrain and the reverse; the spawn piece moves our spawn (theirs mirrors it), refused where the two would touch. A clean sheet or a new size lays the map on meadow ground. The stand's brass plates, lettered in the UI's Silkscreen at 16 world pixels (2 a pixel of its grid where the table is framed) on whole world pixels rather than on the art grid, set the symmetry (HOR, VER, ROT; re-mirrored from our half), the size (square blank sheets of 32, 36, 40, 48 and 56, at 9 down to 5 art pixels a tile, so each fills the table to within 8 pixels; contents kept where they fit; a narrower map is a square with rows of holes) and the picks (3 to 5).
- **Presets:** the rack's nine rolled maps, tagged in their island's grass: grand-finals maps (Minefield, Marshland, Pinball, Dominoes, Spiderweb, Crystal Cave, Frying Pan, Sinkholes), and Pinball with its gem clusters turned to gold, where the draft leaves Prism out. A map unrolls down the table, and its scroll's cubby glows, with a gilt rim round the scroll's end (`scrollRim`), while the table holds that map as laid. Any edit puts it out (a stroke, the rubber, a clean sheet, a plate that changes something; a plate already lit changes nothing). Clicking a scroll always lays its map out afresh, undoing edits; on the lit one the statues stay.
- **Statues:** a marble plinth on the dais for each pick, each champion recast in bronze (the museum's `bronzed`), Cassi with Issac at her side. Their order isn't pick order, which the bot's picks don't depend on, but whatever churns least (`lineup`): a champion still in the team keeps its place among the others, a newcomer takes a leaving one's place, and any left over join at the east end. A re-draft (0.12 s after an edit stops, at once on release) matches statues by champion (`setTeam`): a staying statue is carried on its plinth to its new place, turning (eased, like a turntable) when it crosses the dais's middle, as each half faces the middle. A leaving one crumbles into dust and a newcomer is cast up from its feet with a band of molten bronze, one after another, west to east. A leaving statue's plinth takes a newcomer between the same kept neighbours (`pairUp`: as many pairs as fit, then the least travel), so no plinth slides through another; otherwise it sinks into the dais, pushed aside if a staying plinth would come within half a step, and a newcomer without one gets a plinth risen once those sliding past have cleared its place. An edit mid-animation re-matches what is on the dais: a crumbling or sinking statue still wanted grows back, and a plinth waiting for a champion keeps it. Hovering a statue names why the bot picked its champion (or, while recast, the one to come); E at the dais reads the whole team.
- **Why** (`table/why.ts`): a team's score in the bot's model is its members' bias and linear terms (weight times the feature's z on this map) plus its pairs' synergies. A pick's reasons are the two map features (one per family; a squared or paired feature credited to those it's built from) that raise its score most against the average champion's, on a map where the feature is not typical (|z| ≥ 0.35), said as the map's high or low side; "Strong on most maps" when its bias beats them, and the teammate it pairs with when that synergy matters. Where Prism sits out, the features that pushed her down.
- **The draft, in the browser:** `table/draft.wasm` is the bot's own draft, its map features (`draft/map_features.cc`) and fitted model (`draft/draft_model.h`, the draft lab's on about a million self-play games, 92 features), compiled to WebAssembly with cambc's own wasi-sdk and the bot's flags through a small shim (`scripts/draft/shim.cc`). `table/draft.ts` loads it and fills its input; a draft takes about a millisecond. Where the bot's measure throws (the spawns joined by no walk, dash or crystal), it drafts as the bot falls back: its fixed tables, with its Tavi rule on three picks. The model has no counter terms (`draft_model::counters` off), so the enemy's picks never change the team, and the features are measured from team A's side of a symmetric map: both sides draft the same team, and the table needs no assumption about the enemy's.
- **Rebuilding:** `node scripts/build-draft.mjs [--bot DIR]` rebuilds the WASM from a bot's directory (by default our main bot's, under `../bots/`; it finds cambc's wasi-sdk in its install, or `WASI_SDK`). `node scripts/extract-maps.mjs` re-extracts the presets from `maps/` into `table/presets.json` with the engine's own map builder (`tools/mapgen/wasm.mjs`), each in the theme its file paints.
- **Verified:** `node scripts/verify-draft.mjs [--edited N] [--generated N] [--split N] [--seed S]` plays the bot through the draft only in the engine (`cambc run-batch --rounds 0 --release`, on a copy of our bot it makes under `bots/`) on every grand-finals map, mapgen maps, maps edited as the table edits them (random strokes of every piece, every size, symmetry and pick count) and maps split by walls (the fallback), reads both sides' picks from the replays and compares. On 289 maps (63 finals, 36 mapgen, 150 edited, 40 split; 33 of them on the fallback tables, two with Tavi), all agree on both sides: 578 of 578 drafts, 2,450 of 2,450 picks, in order.
- **Exit:** the door south, down the runner.

**The lab** (`rooms/lab.ts`; `rooms/laboratory.ts` paints it, `rooms/apparatus.ts` its props and machine, `rooms/labhouse.ts` its house; the changes in `lab/changes.ts`), where a machine tries changes we tested on our bot, entered from a 4x3 house in the west crescent's north lobe (placed last there, so nothing laid out before it moves).

- **Building:** a run-down stone hall under a steep slate roof, a round ivied tower at its west end, a riveted tank with a glowing sight glass at its east, a flue turret venting green fumes behind the roof, a window lit pink, one boarded, and the door ajar on pink light. The rod on the tower's cone crackles now and then.
- **Plan:** a cramped cellar of 13 by 12 tiles: a tiled north wall with pipes, a chalkboard (a plot, no letters) between shelves, a bench of glassware, a grimy chequered floor. The machine stands on a hazard-striped deck in the middle between a zinc-topped table and a Tesla coil; crates, barrels and cylinders fill the rest, leaving a lane from the door, a strip before the machine and a gap round each side. Symmetric about the machine but for its props and wear.
- **Light:** always night: two hanging lamps (one guttering), the vat's pink glow, every lit liquid's small pool, the coil's flashes, a spirit burner, and a dangling torn cable that sways and spits a spark now and then.
- **The machine:** a riveted cabinet with a gauge between two lamps, a firebox, a lever and the glass vat of the gems' essence on top under two electrodes; west of the vat a boiler carrying the gears, a dial, a sight glass, a governor, a whistle and a stack; east a piston, a coiled tube into a flask and a bell jar with an orb; a console of lamps along the top's front. Nothing new stands on the front, so the gauge shows from anywhere but dead centre. At rest it idles: the governor turns, the gears creep, the needle quivers, the fire flickers, the orb pulses, lamps breathe and blink, the stack lets out a wisp. The governor and the lever stand beyond the lamps' reach, so they light themselves a little, to read against the dark wall.
- **The lever** (`leverFrames`, `LEVER`): an iron arm swinging 60° either side of level in the front's plane (the projection draws the front square on, so an arm turning out of it would fold onto its boss halfway), worked out pointing down and mirrored up; a frame per pixel of the knob's travel, each sized to the whole swing. A run throws it on a smoothstep (0.3 s, from wherever it stands), and it eases back as the machine settles. `artaudit.ts` checks every frame's lines (no doubles or gaps) and that none cuts the knob.
- **The gears** (`gearFrames`, `meshed`): a bronze one of 12 teeth and a brass one of 8, sharing one tooth pitch, their axles a sum of pitch radii apart, starting with a tooth of one in a gap of the other. Every frame advances both by the same fraction of a tooth (12 frames a tooth), so they turn opposite ways at the inverse ratio of their teeth and stay engaged; a gear's frames cover its whole symmetry, so the loop has no seam. Teeth are squarer than a real gear's, so a 3-pixel tooth keeps a flat top; each hole is one 5-pixel stamp on whole pixels, so it keeps its shape at every angle. They turn at most once a second (a fifth of a tooth a frame at 60 Hz) lest the teeth seem to run backward. `artaudit.ts`'s `gear mesh` counts pixels both cover, frame by frame (0).
- **A run:** E at the machine throws its lever: gears turn, the piston pumps, the vat boils, the essence runs down into the flask, arcs jump, the dial climbs into the red, and the gauge's needle swings toward the result while the view leans in (1.9 s, eased). A change that won finishes clean: the green lamp holds, the console's lamps all hold, a flash, white steam. One that didn't sputters: the needle rises then sags, the red lamp flickers, the flask clouds over murky and drains, the fire flares and dies, black smoke, sparks and a jolt. Then a card (gilt for a success, scorched and cracked for a dud) gives the change's title, its win rate and what it was measured against, a meter from 30% to 70% filled from even toward the rate, a plain-words description and a stamp (Success or Dud); E, Space, Enter, Tab, Escape or a click closes it. Changes come from a shuffled bag, so none repeats until all have shown, and never twice in a row.
- **Changes:** `lab/changes.ts`, twelve wins and losses, each with a source comment (`research/CHANGES.md` or `research/EXPERIMENTS.md`), its win rate quoted exactly; above 50% counts as a success.
- **Exit:** the gap in the low south wall.

**The hall of banners** (`rooms/hall.ts`; `rooms/hallart.ts` paints it, `rooms/banners.ts` the banners, `hall/teams.ts` the results, `hall/lion.ts` the competition's lion), the finals' sixteen teams under the competition's standard, reached only through the coliseum's north gate after Mite is beaten.

- **Plan:** a long travertine hall of 19 by 41 tiles: piers every two tiles down both walls, a marble floor, a terracotta runner up the nave, a two-step dais across the north end, and in the north wall a dark arched niche with a plain panel either side.
- **The standard:** in the niche, under the strongest light, the competition's own banner: gules, the Cambridge Battlecode lion (passant guardant) in pale gold, gilt border, fringe and tassels. The lion is the logo's polygons (from the competition's favicon) rasterised onto the art grid at 67 pixels across; flat, in one tone across the cloth's folds and with no outline, so its one- and two-pixel gaps stay open and it reads whole.
- **Banners:** in placing order from the north wall down the nave. Ours (west, at the standard's right hand) and 2nd's flank the standard flat on the wall's panels, the same size and glow, told apart by their metals (gold for ours, silver for 2nd's, their rods and plaques too). The rest alternate west and east down the side walls, 3rd by the dais to 13th–16th by the door, each from a rod over a plinth with a plaque, as tall as its bay allows and nearly square, as a banner of arms. The better the placing, the larger and richer: a swallowtail, then a point, then a straight foot; a border, a finial, a fringe and tassels; silver for 2nd, bronze for 3rd, gold for 4th and ours. The arms (`banners.ts`): a division, colour and metal from the site's palette, from a hash of the team's name, stepped until no two teams share a division and colour and no two with the same charge share a division; the charge is the champion the team drafted most in the finals (`teams.ts` says how). They sway in a slow draught, each cloth row its own sprite, eased sub-pixel offsets growing toward the foot; those flat on the wall least.
- **Plaques:** E at a plinth gives the team's name, placing and series against us, if any. Shared placings show as shared (5th–6th, 9th–12th, 13th–16th); within one, teams go by the round that knocked them out, then by seed. The standard's names the competition: "Cambridge Battlecode Autumn 2026", "831 teams; 16 in the finals." Ours is read from in front of our plinth, a diagonal step from 3rd's.
- **Light:** a torch on the pier by each side banner; a line of fires flanking the runner, from braziers by the door through bronze torchères to two great braziers on the dais, so the floor runs from pools of firelight to dim slabs; a shaft onto the dais's foot with motes in it. Each banner has a glow of its own, the standard's the strongest.
- **Camera** (`RoomScene.view`): the view's centre and zoom are a smooth function of where the player stands, eased at the rate the camera follows the player (the zoom's last half-pixel landing at once). Down the nave it follows, easing to a stop short of the door. Over the last 12 tiles to the dais's foot it lifts by one smoothstep: the feet ease from the view's middle toward its foot as it widens a little (to 0.92×), until the whole north wall shows over the player. Every edge of the view moves the way the player does, so walking moves it one way only, and stopping stops it, with no overshoot.
- **Exit:** the south door, back to the coliseum's north gate.

**The fight pit** (`rooms/arena.ts`; `rooms/pit.ts` paints it; the fights in `arena/`), where fights from our tournament games are replayed for a crowd that bets on them, entered down a cellar stair from a hatch in the mesa's ruined hall.

- **Hatch:** flat on the ground between the hall's pillars: a stone kerb round a stairwell going down north, a warm glow breathing up, and the iron grate thrown back flat beside it. Nothing stands up from it, so it is easy to walk past.
- **Plan:** a heightfield drawn as the coliseum is: the pit's floor sunk a tile below a walkway round its rim, behind battered fieldstone walls, with shallow tiers on three sides against a brick back wall with three bricked-up arches. Toward the near side the side stands are cut off and the near wall is cut low, so nothing stands between the near rail and the fight. Chain link on three sides of the rim, a low barrier and pipe rail on the near one. The walkable tiles are wherever the walkway's top shows (`walkway`); the crowd sits along the treads (`seats`). Six worn arrows grooved into the near walk's paving point from the stair's head to the bookie (`ETCHED`, `arrowGroove`).
- **Set:** each fight's 16x12-tile map window is built on the pit's floor in the visualiser's look (`arena/stage.ts`: ground bake, cliffs, walls, foliage, camps, altars), drained toward grey so the fighters read over it, inside a riveted iron frame.
- **Light:** lanterns on poles and wall hooks along the walk (six on the near wall's coping, lighting it without standing on it), two on the bookie's counter, so her corner draws the eye, and three spots over the pit throwing squarish pools on the set, with banded beams and dust. Between fights the spots go down while the set is struck and the next put up; the first set takes a few seconds to bake.
- **The book:** Vendetta keeps it behind a crate counter by the east rail, a slate beside her chalked with the session's bets, under an amber arrow (`RoomContext.marker`; in a room it hangs over the room's light, so the dark doesn't dim it) that fades on the first E. That first E, once a session, she greets the player in the NPC dialogue ("So you found the fight arena, huh? Place your bets and enjoy the show.", the counter's `lines`: the room's `use` declines it, the game shows them, and closing them calls `RoomScene.talked`, which opens the book); every later E opens the book at once. The view eases out over the pit (`RoomScene.frame`) and shows the fight card (`arena-ui.tsx`): each side's fighters beside the pit (champion, health, Strength, Focus, gems, emblems, spells and cooldowns) and a bet under each. A/D or the arrows choose; E, Enter or Space bets; Escape or the Exit Arena button in the bottom-right corner (from card to result) steps back. The fight plays, then the result: the bet won or lost, the winner, a summary, the stage, opponent and map, and the bets won so far. Walking away mid-fight calls it off and hands the stake back.
- **Playback** (`arena/bout.ts`): a round every 0.6 s (0.28 s when nothing happens), each fighter's actions in turn across it, settling to the extract's state at its end. Steps hop tile to tile; attacks and casts play the champions' own effects (`abilities.ts`) and the camps' attacks; hits flash and shake, stuns orbit, shields bubble, a kill sinks the body in dust and sends its gems to the killer. Health bars in team colours, no damage numbers. The crowd cheers a bet, and a roar runs out from the pit at a kill and at the result.
- **Fights:** `arena/moments.json`, extracted from our games in the International qualifiers and the Finals by `scripts/arena/` (see `arena/MOMENTS.md`), typed in `arena/types.ts`; `arena/placeholder.json` stands in if it is missing. A shuffled deck deals each once before any repeats (`arena/data.ts`). A fight is a run of skirmishes no more than 10 rounds apart (up to 75 rounds, ending before anyone in it respawns) that ends with one side wiped out and the other standing; one that wins the game runs on to the winning tribute if that stays on the set. Every fighter starts on the set and every blow and death lands on it; fighters may step off but must spend 90% of their rounds on it, and an effect off the set is not drawn. The deck favours many fighters, kills on both sides, winners pressed hard or outnumbered, and fighters on the set throughout, whichever side wins; stomps, lulls of more than 5 rounds and time off the set count against a fight, and anything under the score floor is left out. Each summary is one sentence: the sides, who fell, and at most one thing more.
- **Exit:** the stair at the near wall's west end.

**The painter's workshop** (`rooms/workshop.ts`; `rooms/studio.ts` paints the room, the easel and the wall pieces, `rooms/studio-props.ts` the furniture, plants and cat, `rooms/studio-light.ts` bakes the light, `rooms/studio-dressing.ts` places it all and keeps it alive, `rooms/studiohouse.ts` the house; the painter in `workshop/`), where our map generator paints maps live on an easel, entered from a 4x3 house on the glacier west of the watchtower (placed last there, so nothing laid out before it moves).

- **Building** (`rooms/studiohouse.ts`, solids lit by the islands' sun as the lab's house is): a half-timbered studio on a stone plinth, its oak frame casting a pixel's shadow on the plaster; a steep slate roof to the south in staggered courses, snow drifted on its lower courses and capping its ridge, icicles along the eave; a snowy dormer lit from the loft on its west; a stubby brick chimney through it over the fireplace inside, a corbelled cap and two pots; a long north slope glazed for the north light (its panes seen over the ridge, snow in their corners); a deep-set window lit by the fire (curtains and the sill's plants against the glow) over a snowy sill and a window box of evergreen; a blue door under a little hood, a lantern by it; logs stacked under the palette hung out for a sign; a potted fir by the door; snow banked along the plinth. Its motion: smoke from both pots, the window flickering with the fire and its light on the snow, the lantern's glow, now and then a drop from an icicle.
- **Plan:** a small studio of 23 by 14 tiles (a floor of 15 by 6), plaster over sage beadboard between oak posts, honey boards worn pale along the walks from the door, and to the south a low band of light oak planks, the house's outside wood, kept light over the dim. A nine-pane window to the north-west with a curtain tied back and one loose, the brick fireplace to the north-east. The easel stands on a kilim (its corner kicked over) under the sign; the three lecterns stand in a row before it, three tiles apart. Placed as a room lived in, each piece against something: the paint table under the window with succulents on the sill and a monstera leaning into the light; canvases stacked against the west wall and the north; a fern on a stand in the south-west corner; a taboret by the easel; a shelf of books with pothos trailing from it and sketches pegged on a sagging line; a wing chair on a braided rug by the fire, a side table with a lamp, books and tea at its elbow; candles and ivy on the mantel, logs and irons by the hearth; a snake plant in the south-east corner; a spider plant and a fern hung from the beams; a ginger cat asleep on the boards in the sun. The strip of rug before the easel is kept clear of standing, so no tile reaches both the easel and a book.
- **Light** (`studio-light.ts`): baked per pixel into the night overlay. A low sun traced through the window's panes lays a patch on the floor barred by their glazing, its edges a dithered penumbra, and throws each prop's shadow along it; three shafts, one per pane column, fall from the window to the patch. The roof's glazed north slope, out of sight overhead, lets the same sun in fainter: a band of its panes laid across the front floor, barred by the rafters and a glazing bar, a faint shaft down to each along the window's slant (hidden behind whatever stands nearer, the sign and canvases cut from them each frame), and a soft fill from above that lifts the ambient. Warm pools at the fire, the lamp and the candles fall off to a cool blue-grey ambient, deepest under the low walls and in the corners. Props are lit as solids: a voxel renderer (`studio-props.ts`'s `render`) keeps each pixel's height and facing, so tops, fronts and rounds take the light by its direction, and leaves let the sun through.
- **Life:** whole pixels and eased timing throughout. The hung plants sway in the window's draught, their light and their shadows on the floor swaying with them; dust turns in the shafts, the roof's as well as the window's, seen only where the sun catches it; snow drifts past the glass; the sky's strength breathes slowly; the fire flickers through eight frames and spits embers up the flue; the candles and the lamp breathe; steam curls off the tea; the cat breathes every 3.4 s and flicks its tail every 5 to 14; E at the cat ("Pet Cat") wakes it a moment (as it does the strays outdoors): it opens its eyes, blinks slow, purrs (its flank fluttering a pixel), swishes its tail twice and sends up three hearts, then dozes off (the books' prompts win where a tile reaches both); the loose curtain's hem stirs. The player's shadow falls from the fire, the lamp, and the sun when in it.
- **The books:** three lecterns, each a pattern book open on a family as our suites draw it (`workshop/commission.ts`): Paradigms (`PARADIGM_PLAN`'s twelve layouts in equal shares, calibration 3), Ladder (`LADDER_V4_PLAN`'s generated entries at their counts, its mutated ladder maps left out as the browser has no ladder files) and Designed (the stress plan's eleven designed scenarios at their counts, calibration 2). An amber arrow bobs over each book until its first commission. E at a book commissions that family: a preset by its weight, a seed as large as a suite's. E at the easel commissions the last family again (before any, the Ladder) unless one is still painting. At the easel, "Draw Again" at the bottom left (opposite "Exit Easel", in its style) commissions the last family afresh as its book would, cutting short one still painting.
- **The painter** (`workshop/painter.worker.js`): a worker runs `tools/mapgen/generate.mjs`'s `generate` on the commission with its `trace` (it only reads; with and without it, 450 of 450 maps across the families come out identical, and `ladder-v4` rebuilt at seed 2026 matches `maps/generated/ladder-v4` byte for byte). For each of the generator's attempts it sends the grid as each stage left it (stages that change nothing are dropped but for spec, mirror and evaluate), the attempt's spec, and how it failed or what it kept.
- **The easel:** one painting at a time. A canvas is set on from just above and settles on the ledge while the clamp slides to its top; after each stage the canvas shows the generator's grid exactly as that stage left it. Only the reveal order is ours (`workshop/sketch.ts`): the primer washed down to ground, walls in strokes, holes opening from their middles, bushes stippled, the carve running out from the spawn, camps by group, the mirror's half scraped back and repainted from the axis out, a scan for the evaluation, and how long each stage takes. Square cells, a tile a whole 1 to 4 pixels, so every map keeps its proportions; the palette is one of five, their grounds the visualiser's themes'.
- **Screening:** the canvas is at most 160 by 136 art pixels. A map shows only if it comes out at least 84 pixels on its long side and no more than 1.8 to 1; a seed whose kept map doesn't is passed over for the next, and of a seed's failed attempts only those that fit are shown. Failures on what the generator itself just placed are set aside too (`setAside` in the worker): spawns too close, too many camps, too few or too many gems, which on the sign read as though it could simply have placed otherwise; an abandoned seed none of whose attempts would show is passed over. Measured over 300 seeds a family, the share of kept maps passed over: Ladder 13% (11% the largest, at a pixel a tile; 1% too long), Paradigms 14% (11%; 3%), Designed 27% (all the largest).
- **The sign** (`workshop/board.ts`, `workshop/fonts.ts`): a dot-matrix board of 117 by 26 over the easel, its words wiped on by a hot leading column. At rest it reads "CUSTOM MAP / GENERATOR"; while painting, the stage and the spec's word for it in amber; on a rejection the generator's reason in red with its numbers (the early reach check's share computed by the same measure, as its message has none); on acceptance the size and picks in green. No seed or attempt number is shown.
- **A run:** a rejected canvas shudders once, holds its reason (2.2 s) and is scraped off and lifted aside, and the next attempt is set on. From a seed's third shown attempt, failures play at 6 times speed (from the seventh, 16) and hold their reason 0.55 s; the kept one plays in full. A seed all of whose 40 attempts fail reads "ALL 40 TRIES FAILED / NEW SEED" and a fresh seed of the same family follows. An accepted map gets a rosette pinned to its corner (lit in full by its own silhouette, past the canvas's edge too) and glints round its edge, and stays on the easel until the next commission. Till the first, the ladder map from the wall waits there.
- **View:** at the easel the view eases into a frame of the sign, the canvas and the easel's feet at a whole number of screen pixels an art pixel; it pushes in a moment as the mirror paints, on a rejection and, furthest, on acceptance, settling part way back while the accepted map stays.
- **Plaques** (sources in a comment over `PLAQUES`), each under what it shows: a ladder map and a look-alike (the pair in gilt either side of the easel: `00reverse-spiral` and `ladder-v4`'s `gen-ladder-202600027`, both 30 by 30 and rotational, decoded by `scripts/extract-workshop.mjs` into `workshop/exhibits.json`; the classifier's AUC); why paint maps (the fresh-map gate's four changes, charted ladder against fresh; the Paradigms and Designed books' purpose); calibration (the ladder's long sides charted by band, picks by area).
- **Config:** `vite.config.ts` lets the dev server read `../tools/mapgen` (`server.fs.allow`) and stops it watching `.tmp/` and `.shots/`; the worker is an ES module.
- **Exit:** the door in the low south wall.

**The garage** (`rooms/mechanic.ts`; `rooms/garage.ts` paints the room and its walls, `rooms/garage-props.ts` the furniture, machines and clutter, `rooms/garage-heads.ts` the heads, `rooms/garage-light.ts` bakes the light, `rooms/garagehouse.ts` the house), where our bots were built and run, at five past three in the morning, entered from a 4x3 shed on the shoals' middle islet (its yard kept clear of scrub, the elk moved east of it).

- **Building** (solids lit by the islands' sun as the lab's house is): a shed of galvanised corrugated iron, its ribs catching the light, under a shallow gable of rust-red sheet with a lit skylight in its south slope; rust weeping from under the eave and from its nails; a roll-up door raised a third on warm lamplight, its light spilling on the concrete apron; a window to the west lit green by the terminals; a guyed lattice mast in red and white at its east end, its red lamp easing on and off; an oil drum and a stack of tyres by the walls.
- **Plan:** a small workshop of 17 by 13 tiles (a floor of 13 by 6), block walls painted a tired green to the waist under a yellow stripe, chipped, a steel I-beam along the top, a sealed concrete floor cut into slabs, worn along the walks. Along the north wall, west to east, each piece against it: the radio desk in the corner under its QSL cards, the coax up the corner; the workbench under a pegboard of tools (each outlined in marker, the ones in use missing), the five heads standing in a row on its top under two lamps on the wall; the terminals' steel desk, four CRTs on desktop cases under a shelf of manuals and the cable tray their cables rise to, a clock and a calendar (November, the days crossed off to the 29th, ringed); the server cabinet in the corner, the cables running into its side. In the middle, under the strongest lamp, the engine on its stand, a shop crane over it, a rubber mat before the bench. The tool chest, drums and a jerrycan in the west; the office chair on a carpet offcut before the terminals; the fridge (a pizza box and cans on it), the bin, tyres and boxes down the east. Every blocked tile has a prop on it.
- **Light** (`garage-light.ts`): always night, baked per pixel into the night overlay with each piece lit as a solid where it stands. The key is a green enamel pendant over the engine, warm and humming (a fast flicker never quite still), a dithered cone of light under it with dust turning in it and a moth circling it; a dimmer one over the terminals stutters now and then. Over the heads, two dark steel trapezoid fixtures on the wall shine a warm yellow down onto them, a faint fan of their light down the wall. Against a cool ambient: the four screens' green pools, the radio's amber dial, the rack's lamps, the gold head's eyes and the night's blue at the door.
- **Life:** the screens run their own programs (a log scrolling, a win rate climbing, a game's blips chasing round a little map, code being typed, the cursor blinking), a terminal waking as it is read; the rack's lamps blink; the radio's meter rides the band's noise, the TX lamp lit in bursts of traffic; the clock's second hand ticks; steam rises off a mug; now and then a drop of oil falls from the sump into the pan.
- **The pieces,** each read with E from the tile directly in front of it, so no tile reaches two (a label is set only on the piece whose tile the player stands on, `ctx.refresh` each step): the engine (our fast runner) from the ring round it, which turns over and runs a few seconds once read, its pulleys spinning and exhaust lit by the lamp puffing from its flanks; the server (our EC2 box); the radio (how we scrimmed and pulled replays); each terminal (Terminal 1 to 4, west to east) gives one teammate's username: alext, osteo, skyenxt, herbertthebird; each head on the bench is one of our main bots, labelled by version (V1: Aphelios to V5: Charybdis), plainer to dearer: aphelios (a tin can), hyperion (a primer-red box), astraeus (a brass dome), ocean (chrome with a cyan visor), charybdis (gold with gem eyes on velvet under a glass dome). The text's sources are in a comment over it.
- **View:** the whole room, as the workshop's (`RoomScene.view`).
- **Exit:** the door in the low south wall.

## Controls

| Key | Does |
| --- | --- |
| WASD | Walk: one hop per 200 ms step, diagonals 1.3× slower. |
| Click | Basic attack. |
| R-Click, Q, E | The champion's kit. |
| Space | Dash, for kits without one. |
| E, Enter | Talk to an NPC or go through a door in reach; this takes E over Issac's Reset. At the war room's table, step up to it. |
| Space, Tab, Click | Advance dialogue. |
| C | Champion select. |
| T | Teleport (see [Teleport](#teleport)). |
| F | Dev: fog off and on. |
| P | Dev: freezes bosses (their clock, moves, attacks and warnings); hits still land, and a knockout resolves once unfrozen. |
| + / − | Zoom, 0.4× to 1.6×. |

At the war room's table:

| Input | Does |
| --- | --- |
| Click | A piece on the tray: take it. On the map: lay it (and on the mirror tile). A rolled map: lay it out. A plate: symmetry, size, picks. |
| Drag | Paint a line of the piece in hand. |
| R-Click, R-Drag | Erase. |
| Hover | Names a piece, map, plate, or why a statue's champion was picked. |
| E, Enter, Esc | Step back from the table; WASD steps back and walks. |
| Exit Map Table | The button in the bottom-right corner: steps back from the table. |

## Teleport

Code: `teleport.ts`, `Game.ts` (`teleport`, `destination`, `updateBeaming`), `App.tsx` (`TeleportMenu`), `styles.css`.

T opens a column of places under two headings, each place boxed as a champion card's name: Explore (Spawn, Museum, War Room, Laboratory, Fight Pit, Workshop, Garage) and Boss Fights (Mite, Intercontinental Fish, BattleCats). W/S or the arrows move; E, Enter, Space or a click goes; T, Escape or a click outside closes. The world waits behind it. It opens from any level, the war room's table included, but not over dialogue, a reveal or the death screen, or while changing level.

- **Places,** all outdoors: Spawn on the spawn's middle tile; Museum, War Room, Laboratory, Fight Pit (its hatch), Workshop, Garage, Mite (the coliseum) and BattleCats (the cave) on the tile in front of the door (`World.doorstep`), where walking out lands; Intercontinental Fish on the shortest walk in from the spawn, at the tile nearest the crew from which every tile within two still leaves it asleep (`fishApproach`; 21,64), facing the clearing, so arriving doesn't wake it and three steps on do.
- **The beam** (`Beam`), after the visualiser's recall and its channel rings (`readiness`). Going (0.36 s): a column of the team's blue round a pale core opens on the champion, the rings run up it, and the body rises, thins and stretches upward as it fades into the light. Once a step under way has landed, the view cuts to the place, where the column comes down (0.42 s), the body drops in out of it, and the column narrows away. The fog opens at once round the landing and eases open beyond it. Each of the player's bodies has its own beam. Out of view (framed on the war room's table) it skips the going.
- **Fights:** while beaming, bosses and camps hold and nothing lands on the player. A fight left behind waits again, fresh, as one walked away from does, and the view drops its fight framing at the cut.

## Combat

Code: `abilities.ts`, `spells.ts`, `effects.ts`, `health.ts`, `champions.ts`, `death.ts`, `combat/`, `Game.ts`.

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
- **Ported rules:** stuns last 2.25 s, Varg's attacks splash the camps around the target, and Attack Reset always readies the attack (in the game it fails while the attack is unspent).
- **Health:** the visualiser's health bar shows over anything below full. Each hit takes an eighth of a camp's health; anything left unhurt for 5 s heals to full. A camp at 0 fades out and frees its tile, and returns asleep once that tile has been out of sight for 10 s.
- **Heal and shield** scale from the game's base stats: Willow heals 60% of her health, Varg shields 25% and Heart of Ruin 12%. A shield lasts 3.75 s, absorbs damage first, and shows as a bubble round the caster (ours; the visualiser shows shields only on the bar).
- **Warnings** (`combat/telegraph.ts`, ours): heavy blows are laid on the ground first, the struck tiles outlined in red on the art-pixel grid and filling in from their middles over the windup, then flashing as they land on whoever still stands there. A dash leaves the champion untouchable for 0.25 s. Stunning or killing the caster first calls its warnings off.
- **Camps fight back,** as in the game: damage or a stun wakes the camp's group (the camps cardinally connected to it). Once a round, each awake monster hits the nearest champion in its range (wolf 3, elk and golem 4, monolith 5; the player wins ties with Issac) with the visualiser's camp attack: wolves' lightning, elks' missiles, golems' rock, the monolith's beam. A monster with nobody in range for 2 rounds running falls asleep; a stunned one holds its attack. A hit takes the monster's Strength over the champion's base health (a wolf takes 20/700 of Prism).
- **Heavy camps' attacks are dodgeable:** a golem's rock is warned on the champion's tile (0.6 s) and a monolith's beam on the whole line through it to the end of its range (0.7 s); wolves' and elks' land at once.
- **Being hit:** the champion flinches red, as monsters do, and the camera kicks a little.
- **Gem carry,** Prism's strategy: a camp group cleared pays out its gems (the game's: wolf 4, elk 15, golem 36, gem cluster 7, monolith 200) and gold (wolf 40, elk 90, golem 160, gold cluster 20, monolith 300; Vesper Vale's +33%), flying to the champion as pink diamonds and gold squares, counted above the ability bar's right end. Each carried gem is +1.5 Focus to Prism's spells, as her passive: they hit camps that much harder (on top of the eighth) and bosses too. Dying loses the gems but not the gold, as in the game. Gold buys nothing. There is no tribute and no race to 1000.
- **Death** (`death.ts`): a champion at 0 falls (Cassi and Issac together) and the world pauses behind a death screen: the champion and its killer facing each other in the dark, each under a pixel-stepped spotlight that switches on in turn, then "Ryth was eviscerated by a golem.", the verb a different one each death, and a pulsing "Try again". Any key respawns the champion where the game started (`?at=` included), from any room or fight, at full health with every ability ready and every monster asleep.

## Bosses

Code: `combat/` (`boss.ts` the framework, `mite.ts`, `fish.ts`, `battlecats.ts`, `damage.ts`, `visuals.ts`), `Game.ts` (`makeBoss`, `arenaFor`, `updateBoss`, `updateFoes`), `App.tsx`.

A boss is a rival team's champions, scripted: its bodies (`Foe`s) are drawn and targeted as camps are, and its script moves them and lays warnings through its level's `Arena`. Each is built from what our replay studies found the team doing (`research/EXPERIMENTS.md`).

- **Waking:** coming close plays its reveal once (a band sweeping across the dark with a slanted panel of splash art for each of the team's picks, sliding in one after another, and the team's name), then the fight; retries skip it.
- **Damage:** a player's blow deals its game damage (Strength, or the spell's multiple of Focus, `damage.ts`) over the body's health in the same units; a boss's blow is a share of a 1000-health champion, scaled by the champion's base health. Stuns on a boss last 1 s, call off what it was winding up, and leave it immune for 4 s.
- **During a fight:** the boss bar shows across the top; every body wears its health bar, full or not (red for the boss's, blue for the player's, as the visualiser marks teams, so a boss body of the player's own champion still reads as the enemy); the champion doesn't heal back; and the camera eases out (to 0.62×) to frame the player and the nearest boss body. A fight with no boss body in sight for 5 s is off, and a fresh boss waits again; in a room only leaving ends it. Moments are written large for 3 s; a win, in gold between two rules, for 6.
- **Dying** to a boss respawns at the start, as any death does; the boss waits again, fresh.

**Mite** (the coliseum), as its Vesper Vale, keeping to the floor (`RoomScene.arena`), never the passage:

- keeps at range 3–4 and shoots a warned feather every 1.15 s at the player's body with the lowest health; fans feathers along 3–5 lines; dashes aside and resets for two quick shots;
- gold appears on the floor every 11 s: each Mite reaches is a Greed stack (+25% damage, a gold tint, more fan lines, up to 3); a player who breaks it first heals 15%;
- below 40% health it dashes away and recalls (a clock ring at its feet, 5 rounds): any damage cancels it and stuns it, otherwise it returns at full health; once a life;
- two lives: the first knockout is a bracket reset, fought at night by torchlight, after which its crew's Ryth in the loge drops stunning Sky Beams on the player every 5.5 s; the win brings the day back and the trophy down. A fresh fight starts by day.

**Intercontinental Fish** (the clearing in the thicket on the west crescent's cove isle), as Cassi & Issac with Heart of Ruin:

- Cassi waits in the bushes, unseen unless a body of the player's is next to her or in her patch, or walks into her (then 2.5 s); area spells hit her anyway. She fires warned blue blasts, and a stun wave along a line that does no damage; found, she slips off to another patch;
- Issac chases, charges along a warned line, and strikes twice; Heart of Ruin shields once hurt, slams down (3×3, stunning) on whoever hits the pair or is stunned, and hits harder as its health falls;
- one pick, two bodies: when Cassi or Issac falls, both do. The fight is won only once both picks are down, the pair and Heart of Ruin; each falls once, the other fights on alone, and the boss bar shows their health together with a diamond for each pick standing. The crew chases no further than 18 tiles from its ground;
- the win raises a memento (`rooms/mementos.ts`) on the crew's ground once the banner clears: a bronze pair of carp (one pick, two bodies) leaping toward each other from a wave, on the trophy's travertine plinth; bronze, as Fish placed third. The earth heaves and the thicket shivers, it rises through a ring of torn soil, leaves and clods, and lands with dust; a shine runs over it now and then. Its plaque is read with E. It stays for the session.

**BattleCats** (the cave), as Prism, Heart of Ruin and Marcella, the fixed draft and Prism bank our reverse-engineering found (`research/EXPERIMENTS.md`, 2026-11-12):

- Prism mines the gem clusters (a 3-round channel, 7 gems each into her bag) and keeps every gem: each is +1.5 Focus, so her spells hit harder and her glow grows. Her bag shows under the boss bar as seven pink pips, one a cluster. Once it covers the goal (49), "Full bag": she walks to the altar and banks, a channel of 2 s per 10 gems. Damage doesn't stop it; a stun does (then she waits 4 s), and if it completes BattleCats win: the player is outbanked. Killing her spills her bag to the player. Breaking a cluster first takes its gems (and heals a little; gold clusters heal more and pay gold); clusters grow back after 30 s.
- Prism's basic bolt goes to the lowest health, her spells to the nearest body: a warned 3×3 Barrage, and a stunning Beam down a warned line that needs a clear line of sight, so pillars and rubble are cover.
- Heart of Ruin keeps by Prism and slams (warned 3×3, stunning) whoever comes near her; each slam brings down 3–5 warned rocks round its landing after the stun has worn off, and, once hurt, one where its target stood. Rock hits anyone below, its own side too: a rock on Prism stuns her and stops a bank. It shields once hurt and hits harder as its health falls; when it falls the roof comes down round it.
- Marcella waits on dark tiles (light under `DARK`), unseen but for her eyes, unless a body of the player's is next to her. About three rounds after the player starts hitting a cluster or Prism, she dashes in along a warned line and slashes, then her reset blow stuns (warned on the tile), and she slips back into the dark; alone, she comes every 5 s. She is immune to stuns.
- All three must fall, each once; the bar shows their health together and a diamond for each standing. The win calls the room's memento.

## Touch devices

Code: `ui.ts` (`TOUCH_ONLY`), `App.tsx` (`AwayScreen`), `Game.ts` (`startShowcase`), `tour.ts`.

**Not supported, by decision.** The game needs a keyboard and mouse, and there are no plans for touch or mobile controls. A device with only a touch screen (`(hover: none) and (pointer: coarse)`; a tablet with a trackpad plays) gets a backdrop instead: the islands without fog, paused, no input, the camera panning at 0.33 tiles a second round a loop through the heartland's landmarks (the altar and the buildings, in order round their centre), 13 tiles across the screen's shorter side. The world renders on whole pixels as everywhere, and a CSS transform carries the canvas the remaining fraction, so the slow pan glides rather than steps. Over it, dimmed, one panel in the teleport menu's boxes asks the player to visit on a computer, with a button that shares the link (the share sheet, or the clipboard where there is none). No HUD, menus or title card.

## HUD

Code: `ui.ts`, `App.tsx`, `styles.css`. All DOM UI scales through `--px` (`UI_SCALE`, or `?ui=`); ability icons snap to whole 16 px cells, and the ability bar and champion menu shrink to fit the window. The title card (opt-in, `?fx=all,title`) opens onto the island on any key, with a pixel-stepped iris that eases out.

**Ability bar** (`Abilities`, `Game.updateAbilityBar`): shown outdoors and in a boss's room (the coliseum, the cave); away in the rooms where nothing fights, and on the start islet until the player first leaves it past Tavi (the land joined to the spawn from her row south), after which it stays for the session. Only the bar and the purse over it go: the abilities still cast. Through the iris or a teleport's beam it keeps what it had until the level has changed behind it, and comes back once the view is open, popping in as the champion menu's cards do (`.hotbar.arrive`); it pops in the same way when a cutscene (the ward's flight) gives the HUD back.

**Credits** (`Credits`, `.credits`): E at the altar by the spawn pauses the world behind one panel in the touch screen's boxes: "Credits" between rules, "This postmortem was built by AlexT on behalf of team Pantheon." and "Thank you to the Cambridge Battlecode organizers and Kirby for the game assets and inspiration.", the names in gold, over a button lit as a focused place, "Cambridge Battlecode" and an arrow drawn on Silkscreen's pixel grid, opening https://2026a.battlecode.co.uk/ in a new tab (a click, or Enter). E, Space, Tab, Escape or a click outside the panel closes it; C and T wait until it is closed.

## Effects

Code: `fx/`, `fx-ui.tsx`, `fx.css`. Each effect is its own module and `?fx=` flag. A plain URL runs all but the opt-in `title`; `?fx=none` turns all off, `?fx=-grade` drops one, `?fx=glow,impact` picks some, `?fx=all,title` adds the title card.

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
| `grade` | Colour-grading shader; near-neutral pixels get contrast only. |
| `frames` | Pixel-art UI panels. |
| `title` | Opening card. Opt-in. |

## Dev features

`DEV` in `src/dev.ts` switches the testing features on and off together: the F and P keys, the URL options that skip or change play (`?at=`, `?room=`, `?fight=`, `?fog=0`, `?boss=0`, `?seed=`, `?theme=`, `?rebake`, `?res=`), and `window.game`, which `shot.mjs`, `bake.mjs` and `art.mjs` drive. It follows Vite's mode, on in the dev server and off in `npm run build`, so a release build drops them with nothing to strip by hand; set it to `true` or `false` to override.

## Development notes

- Everything the postmortem work writes stays inside `D:/cambc-autumn`, never in `../`, `/tmp`, `%TEMP%` or the home folder: worktrees go under `.claude/worktrees/`, screenshots under `postmortem/.shots/`, and other scratch files under `postmortem/.tmp/` (all gitignored). For a tool that writes to the system temp folder, point `TMP`, `TEMP` and `TMPDIR` at `postmortem/.tmp/`.
- Vite allows one dev server per checkout: parallel work needs separate worktrees (`git worktree add -b pm-NAME .claude/worktrees/NAME postmortem`, run from the repo root) on separate ports.
- Stopped background Vite servers can survive: kill the PID holding the port (`netstat -ano | grep :PORT`).
- A branch switch can leave a server serving stale code: restart it with `--force`.
- Experiments stay on their own branch until reviewed.
- Pixi is pinned at 8.23.0, as `zorder.ts` leans on its internals (`_zIndex`, the setter on `Container.prototype`, sorting only through `sortChildren`, re-adding a child not setting `sortDirty`): before an upgrade, check that a few children set by `zIndex` still sort as Pixi would.

## Open work

Known, not yet done. Strike an item off when it lands; add one when a change leaves something behind.

**Performance** (measured with `scripts/prof.mjs`, `glcount.mjs` and first-entry timings; see [Running it](#running-it)):

- First entry to the cave (~790 ms), under the iris: `paintCave`'s body (~220 ms, spread through it), its scattered `fbm` calls (a full-grid loop's could move to `fbmGrid`, bit-identical) and `segDist` (~85 ms, where a bound-based skip that is exact might save ~40).
- No automated check that the fog comes back pixel for pixel after a lost WebGL context (checked by eye only: a deterministic version hung inside `detshot.mjs`).
- Pixi's GPU probe (`getTestContext`, ~130 ms) and shader compiles (`generateProgram`, ~70 ms) at load.
- Fights: the outdoor level's draw order rebuilds on about a third of a fight's frames (~22 ms each at 4x throttle), mostly from spells' sprites moving in depth past the blades they overlap, each frame of a flight; making and destroying them per cast adds little (pooling the `Fx` sprites changed neither the count nor the frame times). Only a cheaper rebuild would help, as splitting the sorted layer into render groups by row bands would.
- Each swaying blade's transform and repack is the outdoors' floor (~10–15% at 4x throttle); an `_updateSkew` override would save two of its four trig calls but leans on Pixi's internals.
- Glints add and destroy a sprite every few seconds per source in view, rebuilding the level; the outdoor `over` effects group rebuilds ~15 times a second from ambient and rustle spawns (a small group).
- Each fighter's night lift is a filter: one small offscreen pass apiece.

- The arena's `detshot.mjs` shots differ between two runs of one build (thousands of pixels in its first shot), so they can't check a change there.
