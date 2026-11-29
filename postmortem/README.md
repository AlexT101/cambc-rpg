# Pantheon postmortem

Pantheon finished 1st of 831 at Cambridge Battlecode Autumn 2026. Our postmortem is a small open-world retro RPG built on the game's own art (Pixi v8 + React + Vite).

The `postmortem` branch stays local: don't push it.

## The idea

The site is a game you explore, not an article. You walk Prism, the champion at the core of our winning strategy, across floating islands over a dark void, and the postmortem lives in the world as NPCs, places and boss fights.

- **Bosses** are rival teams, themed loosely: a fish-themed boss for Intercontinental Fish, say. Another is Mite, who beat us 10–11 in the upper bracket before we beat them 12–9 and 14–7 in the reset grand final.
- **Boss reveals:** bosses wait in the fog. Revealing one plays a short cutscene (1920×1080 splash art, a draft-style reveal), then the fight.
- **Finals maps:** the 63 grand-finals maps are `maps/06*`. Decoding `.map26a` needs the engine WASM (`tools/mapgen/wasm.mjs`).

## Principles

**A retro game first.** Everything is learned by playing: no instruction text on screen. The exceptions are the ability bar's key labels and the signpost by the spawn, which names the keys nothing else shows (WASD, T, C, E). Content is tied to something only we have; no generic gamification, and nothing the reference postmortems already did (DIET CODE's race to 1000 gems, Claudus Maximus's map quiz and six-moment replay).

**Faithful in look, loose in rules.** Sprites, attacks and abilities match the game. Its rules bend wherever playing it exactly would feel wrong: no replayed routes, turn-by-turn stepping or real damage numbers.

**Pixel art throughout.** The visualiser's art is the base: theme palettes, ground, bushes, sprites and spell animations. Augment it (light, ambient life, detail, contrast within a palette); don't replace it. Anything new sits on the same art-pixel grid with crisp, pixel-stepped edges, and effects stay subtle, especially over the void.

**Pixel art in code** (`pixelart.ts`, `rooms/props.ts`) follows what pixel artists do by hand, so it needs no cleanup:

- Lines one pixel per column or row (`pxDist`, `onStroke`); outlines as a filled shape's edge, never a ring tested by distance; curves sampled a quarter pixel inside, so they don't end in nubs.
- Symmetric shapes painted on one half and mirrored (`Mirror`, `Raster.mirrorX`), or folded for a pattern with a handedness; counts round a ring a multiple of 4 (`ringCount`), so every axis meets a mark the same way.
- Odd-width props anchor on their middle pixel, even ones between their middle two (`placeX`, `middle`); sprites placed on whole art pixels.
- Whole ramp steps for tone, with shading rounded separately so a pattern's steps don't jitter; no detail smaller than it can be drawn (merge specks with `despeckle`, drop details from narrow bays).
- `node scripts/art.mjs [OUT] [NAME:PIECE,X,Y,W,H,ZOOM ...]` (`PORT=N`) renders every painted piece through `artaudit.ts`, writes it out with its orphan pixels marked and zoomed crops, and prints the checks: asymmetry, line doubles and gaps should be 0; orphans few.

**Fluid motion.** Shapes may be pixel-stepped; timing may not. Stepped timing reads as lag: move sprites smoothly, and ease fades and swells rather than counting through a few frames.

**Optimisations change nothing on screen.** Verify them with pixel-diffed screenshots.

**Naming and assets.**

- The team is Pantheon ("prism best fih" was our end-of-season name). Internal bot names stay out of anything public.
- The organisers allow their assets in postmortems.
- Our teammate's ultra-secret-pantheon-tech is ours to use, except its `sfx/` files: they're Riot Games', so leave them out and the site needs no Riot fan-content notice.

## Running it

```sh
npm install
npm run extract   # copies the visualiser's art, shaders and splash art from the local cambc install
npm run dev       # http://localhost:5173
npm run bake      # with dev running: pre-bakes every island's ground into public/baked/
```

URL options (all but `?fx=` and `?ui=` are dev features; see [Dev features](#dev-features)):

| URL option | Effect |
| --- | --- |
| `?at=x,y` | Start tile (see [The world](#the-world)). |
| `?room=coliseum` | Start in a room, at its door (see [Rooms](#rooms)): `coliseum`, `museum`, `cave`, `warroom`, `lab`, `arena`, `hall` (the hall of banners, which has no teleport). |
| `?fight=ID` | In the fight pit, deal this fight first (ids in `arena/moments.json`). |
| `?fog=0` | Fog off. |
| `?boss=0` | No boss outdoors (Fish's crew). |
| `?seed=N` | World seed. |
| `?fx=...` | Effects (see [Effects](#effects)). |
| `?theme=a,b,...` | Repaints the islands in order, baking live, for previews. |
| `?rebake`, `?res=50` | Bake the ground live, at a given resolution. |
| `?ui=1.5` | UI scale. |

**Bakes.** Rerun `npm run bake` after terrain changes. Bake keys include the island seams and `BAKE_VERSION` in `ground.ts`: bump it when the cut changes, rebake, and delete the stale images by hand. Bakes are lossless WebP; lossy compression smears the flat palette.

**Screenshots.** `node scripts/shot.mjs "?at=82,78" PREFIX STEPS...` drives installed Chrome headlessly (`PORT=N` for another dev port, here and in `bake.mjs`; `MOBILE=390x844` emulates a touch-only phone of that viewport).

| Step | Does |
| --- | --- |
| `w`, `d`, `w+d` | Hold keys, then shot. |
| `press:e` | Press, then shot. |
| `click:X,Y`, `rclick:X,Y`, `hover:X,Y` | Act at viewport pixels. |
| `wait:MS`, `shot` | Wait; shot now. |
| `eval:<js>` | Print the result. |

`window.game` is exposed for `eval:` in dev builds, private fields included: `game.level.room.night(true)` (or `night(true, true)`, at once) and `game.level.room.trophy()` in the coliseum or the cave (its memento), `game.fishMemento(); game.prize.at = game.time` outdoors (Fish's, at once), `game.level.room.lights(false)` in the cave (its art unlit, as painted), `game.revealed.add('coliseum')` to skip its reveal, `game.setCharacter('Willow')`, `game.hurtPlayer(0.5)` (never kills), `game.units`, `game.camera`, `game.switchLevel({ level: 'coliseum', x: 20, y: 12 })` (no iris; any tile, walkable or not), `game.teleport('fish')` (a teleport without the menu; ids in `TELEPORTS`, `teleport.ts`). A camp's screen centre is `camera.position + (u.x, u.y − 0.4·B) × camera.scale`. For fights: `game.level.boss` (its `state`, `ready` cooldowns; BattleCats' `bag`, `banking`, `mining`), `game.hitFoe(u, damage, stun)` on a boss body's unit (`u.foe`), `game.hurtBody(game.player, 5, u.foe)` (kills), `game.wake(u)` for a camp. In the fight pit: `game.level.room.use(game.level.world.entities[0])` opens the book from anywhere (the first call of a session only marks Vendetta's greeting as given and returns false: call it again), `game.roomAct('blue')` (or `'red'`, `'next'`, `'leave'`) acts on it.

## The world

Code: `world.ts`.

210×122 tiles of islands over the void, laid out as an open-world map: a hub with landmarks, an island in each direction with its own feature, and loops rather than dead ends. Each island is a rectangle with its own `name`, `Theme` and baked ground. `World.seams` mark the land bridges between islands, where one theme gives way to the next in ragged clumps. Generation, cliffs, foliage and fog sample noise relative to `World.origin` (the heartland's corner), so adding land to the north or west reshapes nothing already there. `?theme=` repaints the islands in the order heartland, east, north, west, shoals.

- **Start islet:** off the heartland's south coast on a short neck, with the spawn's 3x3 tiles (the visualiser's spawn decal, `World.spawn`), Tavi beside them under a bobbing amber arrow that fades once E is first pressed on her (`marker.ts`: any entity with `marker` gets one; a room can raise one pointing up, as at the coliseum's north gate), and two standing stones where the path leaves. Across the spawn from Tavi stands a signpost (`rooms/signpost.ts`): five oak planks on one post, "KEYS" over "WASD to move", "T to teleport", "C for champs" and "E to interact", in a pixel font drawn for it (strokes a pixel wide, caps 7 rows tall), on the characters' 40 px a tile. Its grain is half a ramp step, so a streak between words doesn't read as an underscore. Its shadow is half a building's length, leaning more north and fainter (`SOFT_SHADOW`, as Fish's memento's), so the planks don't cast a slab.
- **Heartland** (meadow): the altar in its broken ring among ruins to the west, a grove of dense bush hiding a gem clearing to the north-west, and to the east a chasm ringing an inner isle. The 3x3 coliseum stands at the isle's middle in a colonnade. One causeway crosses the chasm from the north, kept by a golem; on the south, where you first meet the chasm, only a fallen bridge's abutments face each other across it.
- **North glacier** (snow): two lobes split by a crevasse with a bridge's stumps, a watchtower, and an ice floe out on a spit with a gem cache.
- **West crescent** (autumn): curled round a cove, with a rampart along its spine and an elk pen. In the cove, on a spit, an isle of thicket round a clearing where Fish's crew waits (`World.landmarks.fish`).
- **East mesa** (barren): the monolith in a square walled court with a gate in each side, a ruined hall of pillars, and sinkholes pocking the south.
- **Shoals** (slate): five islets strung on thin spits, from a long spit off the heartland's south-east point up to the mesa, and out to a walled lighthouse round a gem cache.

| Place | Theme | `?at=` |
| --- | --- | --- |
| Start islet, by Tavi | meadow | 90,115 |
| The coliseum's door | meadow | 118,68 |
| The museum's door, in the meadow south of the altar | meadow | 80,87 |
| The war room's door, in the south-east meadow between the chasm and the coast | meadow | 124,86 |
| The chasm's south rim, at the fallen bridge | meadow | 118,76 |
| The causeway's head | meadow | 117,53 |
| The grove's clearing; the altar | meadow | 70,54; 79,71 |
| East mesa, the court's south gate | barren | 178,68 |
| The cave's mouth, on the mesa's north shore | barren | 182,52 |
| The fight pit's cellar hatch, in the mesa's ruined hall | barren | 162,54 |
| North glacier | snow | 74,8 (crevasse), 109,19 (watchtower), 139,12 (floe) |
| West crescent | autumn | 24,40 (north), 24,90 (elk pen), 22,66 (by Fish's crew) |
| The lab's door, in the west crescent's north lobe | autumn | 22,39 |
| Shoals, the lighthouse | slate | 196,112 |
| Bridges east, north, west; spits to the shoals | | 150,63; 85,40; 53,69; 147,98 and 173,85 |

A wolf camp just over the start's neck sits at (100,86), (101,86) and (100,87): stand at 98,86 to test ranged attacks, 99,86 for melee.

## Rooms

Code: `rooms/`, `iris.ts`, `Game.ts`.

The islands and each room are separate levels, each with its own `World`, layers, units and sight; only the one the player is in is shown and updated. A room has no land link to anything. An entity's `door` names the room it opens into (E within a tile of its footprint), and stepping onto one of the room's `World.exits` leads back out of that door, or to the exit's own `to`. Changing level closes a pixel-stepped iris on the player, swaps levels while the view is dark (a room is built then, on first entry), and opens it again on the far side. Rooms have no fog, and all but the cave and the fight pit are lit throughout; in the cave sight is shadowcast as outdoors, so its pillars and rubble block targeting. Their camera holds over the room's middle but keeps the player clear of the view's edges, unless the room sets the view by where the player stands (`RoomScene.view`, the hall of banners). In a room only the `grade` effect runs. Outdoors, each building's shadow on the ground is traced along a shorter, more upright ray than the sun that lights its faces, and drawn lighter (`GROUND_SHADOW`, `rooms/amphitheatre.ts`), halfway to the signpost's and Fish's memento's (`SOFT_SHADOW`).

**The coliseum** (`rooms/coliseum.ts`), entered from the 3x3 coliseum on the heartland's inner isle. `rooms/amphitheatre.ts` paints both at their own scales: the room on the ground's 25 px a tile, the building on the characters' 40.

- **Plan:** a heightfield of rings round an elliptical floor (podium, stepped tiers, an arcaded outer wall, a plaza, the cliff under it). It is drawn column by column from the front in the game's projection, lit by the visualiser's sun with cast shadows. A curved wall is lit panel by panel, one tone between joints; bays turned near edge-on keep only plain dark slots between their piers.
- **Near side:** the near wall is cut low, as a game's cutaway, so the near stands show over it. The south half's structures are a separate overlay, drawn over anything on the floor behind them.
- **Floor:** grey marble inlaid with slate and darker marble, no gold, from the rim in: a kerb, inset slabs, a Greek key, lozenges, staggered rings of slabs, a guilloche and a sixteen-point star. Its wear: a few slabs a step darker, and hairline cracks drawn pale, where the broken edge catches the light, with a step-darker shadow on the side away from the sun, passing under the inlay's lines. The building's small floor has dust in patches instead. The stands and walls are travertine, warmer and darker than the floor, so the two read apart.
- **Rim and stands:** braziers on the rim, their light pooled round their feet, and torches on posts between them; a gated loge to the north; statues, banners and torches in sconces in the gallery, torches on posts along the near wall's top (every torch dark by day); risers laid in staggered blocks.
- **Night** (`rooms/night.ts`), for the bracket reset: a light map one texel per art pixel, multiplied over the room, so light falls on the art's grid. The floor is the lit stage, the stands sit in a cool slate ambient (its blue kept near its green: violet under orange firelight sums to pink). The rim's fires light the floor and the rows round it, a wash baked from each surface's point on the ground (the painter's `lit` map), with a soft paler light from above on the floor's middle; every fire adds a pool that flickers by noise in strength and reach, and a slow draught stirs them all. Each fighter on the floor throws one soft shadow (its silhouette's mass blurred into dithered steps, fading toward its end, running out of the pixel foot shadow every body has, which the light map takes over at night), away from where its light comes from as a whole: long beside a rim fire, short and faint in the middle where the ring balances and the light falls from above. It eases toward where the light puts it, so steps don't swing it, and breathes a little with the flames. Their own colours are lifted a little so they read. Spells draw over the dark and lay faint light in their own hue; smoke and other matter among them is lit as the stone is. Warnings stay painted on the floor, drawn firmer so they read in the dim, never glowing. Night falls over 2.6 s as the torches catch in a sweep from the loge round both sides, the floor brightening as the rim's catch, smoke and the odd ember rising off every fire, and lifts over 3 s as they go out.
- **Trophy** (`rooms/trophy.ts`): once Mite is beaten, a gold cast of Prism (on the floor's art grid, the sprite's shading and inner lines carried into the gold) on a stone plinth drops onto the floor's middle when the victory banner clears, its shadow gathering first and the camera framing it, then a thud and a ring of dust. A shine runs over the gold now and then. Its plaque is read with E.
- **North gate:** under the loge, a portcullis shuts a passage north through the podium (painted with it; its bars are a sprite of their own, masked to the opening). Once Mite is beaten and the trophy has settled (`Trophy.settledAt`), the camera eases to the gate, the bars rise over 1.9 s with grit, a shake and a roar, warm light spills from the passage beyond, and an amber arrow (`marker.ts`, pointing up) bobs at its foot until the player walks through, into the hall of banners. The arch is lower than a champion, so the iris starts closing as the step into it begins and the step goes only a third of the way in (`Exit.reach`), before the head would rise over the loge. Mite stays beaten for the session, so the gate stays open through the day and night reset and any later visit; it is the hall's only way in.
- **Exit:** a passage south through the stands, under an arch, leads back out.
- **Spectators:** the roster's people, a fifth of seats empty, no two of a kind side by side or one behind the other. The near stands' front row stays clear in front of the floor; the rows behind it fill either side of the passage. They breathe, hop now and then, cheer arrivals and casts, and do a wave every 15 s or so.

**The museum** (`rooms/museum.ts`; `rooms/gallery.ts` paints it), entered from a 5x3 temple front in the meadow south of the altar.

- **Building:** at the characters' 40 px a tile, as the coliseum's: a travertine hall with arched windows, a lead roof behind a balustrade and a glazed lantern over the exhibits, fronted by a marble portico of four columns on steps, `MUSEUM` on its blue frieze and the gem in its pediment, the doorway lamplit. Each screen pixel is cast as a ray into the solids, lit by the islands' sun, with its shadow on the ground. It rises a tile above its footprint, so only the row behind it is hidden.
- **Plan:** a foyer (Willow sitting on the desk, a bench, potted trees, two paintings), a pillared doorway north into the hall, a runner up the nave to a dais. Painted as the coliseum is, at 25 px a tile, symmetric about the nave: thin walls with panelled dados, pilasters and a blue field, the doorway's wall drawn over whoever walks under it.
- **Exhibits:** eight on two rows of plinths in the hall, and three on the dais behind ropes either side of the runner (the altar, floating, between Prism and Vesper Vale recast in bronze, by their tones' ranks so the two match). Each is the game's own art, under glass for items, with a plaque read with E; Willow introduces them. Their lines are our season's measured results, sourced in `research/`.
- **Light:** three shafts of daylight from above, flickering slowly with dust turning in them; glow pools under the gems, gold and altar; glints on the crystals.
- **Exit:** the foyer's south door.

**The cave** (`rooms/cave.ts`; `rooms/cavern.ts` paints it), where BattleCats bank their gems, entered from a sandstone outcrop on the mesa's north shore.

- **Mouth:** at the characters' 40 px a tile, as the other buildings: a crag of the coast cliffs' rock (their ramp, a soil band under a lip of the mesa's dry grass, its tops in the colours the barren ground bakes to, mottled as it is) in four tiers, each face lit flat by its facing to the islands' sun (tops lit, west faces mid, east and south dark) and shaded where a taller tier shadows it, in strata (beds at constant height, so they run on round every tier, some a step darker or paler; broken partings a step dark over a step lit; joints down through a bed or two; grit along the grain) with four cracks, despeckled; its cast shadow falls as the other buildings'. A deep arch opens in its south face, black inside, its lip and east jamb lit. Two gem clusters after the visualiser's gem sprite stand either side, glinting now and then.
- **Plan:** a chamber of blobs (an apse to the north with the altar between two torches on posts, alcoves and bays round it), a tunnel down from the mouth, the largest connected floor kept. Five stalagmites stand on the floor as walls; eight gem clusters and three of gold at the walls' feet, where a face rises behind them.
- **Painting:** at the ground's 25 px a tile, as a heightfield in the game's projection: cliffs at the back rising to a roof fading to black, the near walls cut low as a cutaway. The rock is warped Voronoi plates, lit from the west, south and above, seams two steps dark under a plate and one on its east, a lit lip at the top of each face, chipped in places to a notch in shadow. Its beds lie at constant height, 6 px thick, so they wrap round the bays: each plate tilts and shifts them, so they break and step at its seams; a bedding plane is a broken line a step dark over a step lit, some beds a step darker or paler than their plate, and broad reaches of the wall a step apart. Joints run down through several beds; seeps weep down the faces, more over the pools, as a dark wet streak in iron-ochre staining (`RUST`, the rock's values warmed) widening to a damp patch on the floor. The floor's albedo follows its use in half steps (a checker of two tones), the light map carrying most of its value: trodden earth paler and packed smooth along the way from the tunnel to the altar and out to the clusters, dry under the shaft, damp and darker only under the walls and round the pools, every outline ragged at two scales. Off the ways the earth is loose: broad drifts a half step darker (a whole one at their hearts), grit, clods lit on top and scuffs shaded on their north lip, thickest in patches. Bedrock shows through where the earth is thin, mostly toward the walls (`SHALE`, the pebbles' stone half in the earth's hue): banded beds with broken dark partings, a lit north edge and a shadow on the earth under it. Under the shaft the drying earth breaks into a broken net of mud cracks. Large flagstones pave the apse and a few patches, whole slabs lit on their north edge; pools with rims and reflections; pebbles in clusters, scree under the walls; wandering cracks, some forking. Floor and rock are then despeckled (twice, as merged specks can strand a neighbour), so no lone pixel remains but the veins' glints; roots and lichen under the shaft. Gem crystals and gold nuggets are painted into the faces, each with points where it glints. Stalagmites are painted by hand: a column tapering to a blunt tip, ringed with ledges lit on top and shaded under, a shorter spire nearer, on a skirt of flowstone; small ones crowd the walls' feet.
- **Light:** always dark, through the night light map (`rooms/night.ts`) in a cool slate ambient. A wash baked from each surface's point: the torches (posts by the altar, sconces on the bays' faces), a shaft of daylight through a break in the roof onto the floor's middle, the day at the tunnel's foot, the altar's violet, and a little from every gem and nugget in the walls. Over it, each fire's flickering pool, each standing cluster's pink or gold pool (out while it's broken), and Prism's own glow, fuller as her bag fills. The shaft draws as a banded beam with dust turning in it; drips fall into the pools and ripple; the fighters' shadows run from the torches. After the win the shaft swells.
- **Rock:** falling rock gathers a shadow on its tile, drops in its last fifth of a second, throws dust, and lies as rubble (a wall: it blocks walking and sight) for 12 s before it crumbles. A quake shakes grit from the roof.
- **Memento** (`rooms/mementos.ts`): after the win the shaft swells and, when the banner clears, a black-stone cat with gem eyes and a gem at its throat (BattleCats, their Prism's bank) drops into it on a basalt plinth (`MEMENTO`, tile 20,14): the camera eases onto it, the beam dims as the cat blocks the shaft and its shadow gathers, grit falls, then a thud, a quake and dust, and the camera eases back. Lit by the light map like any body, with its own faint gem glow; a sheen runs over it now and then and the gems glint. Its plaque is read with E.
- **Exit:** the tunnel's foot.

**The war room** (`rooms/warroom.ts`; `rooms/chamber.ts` paints it; the table's model in `table/`), a demo of our bot's draft, entered from a 4x3 keep in the meadow south-east of the altar.

- **Building:** at the characters' 40 px a tile, as the museum's front: a crenellated stone hall with a tower rising from its back, a studded door under a round arch, firelit slits, blue banners either side and our shield over the door, a blue pennant on the tower.
- **Plan:** a hall of the keep's sandstone at 25 px a tile, painted as solids in the game's projection and lit by the islands' sun with cast shadows. The north wall: a stone skirting, an oak wainscot of fielded blue panels (so the bronze reads against them), a dado rail, staggered ashlar, a cornice, pilasters standing out of it; on it a chart of the islands, banners and two torches between the pilasters. A dais along it with a lit nosing. The floor is laid in courses of slabs one or two tiles long, a tone each in whole ramp steps, their near edges lit, inside a darker border; worn a step paler round the rug and up from the door. The map table stands in the middle on a red rug: an oak top with a rounded, lit edge, quiet grain, brass corner plates and the baize bed sunk into it (lit far wall, shaded near rims); under it a moulded edge, a panelled apron and four turned legs on brass shoes, the floor showing between them. A rack of rolled maps to the west, a drafting stand to the east with Stellar beside it. The table, rack, stand and the cut-away south wall are lifted out of the painting to draw over whoever walks behind them.
- **Light:** each torch and the candles on the table's far corners pool warm light on the wall, the dais and the map, breathing by eased noise (a slow swell and a quicker waver). A high window's two shafts fall across the table's west half with dust turning in them, dimmed while the table is in use. Glints star now and then on the tray's gem and gold pieces and on the stand's lit plates.
- **The table:** an amber arrow (`marker.ts`, pointing up) bobs under its front edge until the player first steps up to it. E at it eases the view out (`RoomScene.frame`, 1.1 s, whole screen pixels to an art pixel) over the chart, the statues, the table and the furniture (450 art rows: all of it on a 900-pixel screen down to the tray). There the room has its own mechanics (`RoomScene.use`, `pointer`, `leave`; `Game` routes the pointer to it): clicks edit, no attacks, the ability bar hides, and what the pointer is over is named in a box in the corner. E, Enter or Escape steps back; a walking key steps back and walks; so does the Exit Map Table button in the opposite corner (`RoomScene.leaveLabel`), for players who don't think to walk away.
- **Editing:** the map lies on the baize as a miniature in the visualiser's look (`table/mini.ts`: its theme's ground, raised stone walls with a lit lip and coursed face, pits to the void, bush blades, camps and altars as miniatures drawn for each cell size in their sprites' palettes (`table/icons.ts`: gem crystals out of rubble, a heap of gold, the dark monolith with its pink rune, the golem's broad body and fiery core, the wolf low, the elk tall with its antlers, the altar's post under its violet light; clusters in four variants by tile so a field of them doesn't read as a lattice; each closed by a one-pixel dark outline so it stands on the ground), spawns ringed blue and red), at a whole number of art pixels a map tile, 10 down to 5. The tray along the table's front holds the pieces (wall, hole, bush, altar, wolf, elk, golem, gem and gold clusters, monolith, our spawn, the rubber, a clean sheet): click one, then click or drag on the map; right-drag erases. Every stroke lands on its mirror tile too, and the hovered tile's mirror is marked. Camps replace terrain and the reverse; the spawn piece moves our spawn (theirs mirrors it), refused where the two would touch. A clean sheet or a new size lays the map on meadow ground. The stand's brass plates set the symmetry (horizontal, vertical, rotational; the map re-mirrored from our half), the size (five blank sheets from 28x28 to 57x55, the map's contents kept where they fit) and the picks (3 to 5).
- **Presets:** the rack's nine rolled maps, tagged in their island's grass: grand-finals maps (Minefield, Marshland, Pinball, Dominoes, Spiderweb, Crystal Cave, Frying Pan, Sinkholes) and Pinball with its gem clusters turned to gold, where the draft leaves Prism out. A map unrolls down the table and its scroll stays in its cubby, lit while the table holds the map as laid: a warm glow in the cubby and a gilt rim round the scroll's end (`scrollRim`, the end's outline grown a pixel, none under it on the shelf), breathing slowly. Any edit puts it out (a stroke, the rubber, a clean sheet, a plate that changes the symmetry, size or picks; a plate already lit changes nothing). Clicking a scroll always lays its map out afresh, undoing edits: on the lit one it unrolls again and the statues stay.
- **Statues:** a marble plinth on the dais for each pick, each champion recast in bronze (the museum's `bronzed`), Cassi with Issac at her side. Their order isn't pick order, which the bot's picks don't depend on, but whatever churns least (`lineup`): a champion still in the team keeps its place among the others, a newcomer takes the place of one leaving (its plinth recast where it stands), and newcomers left over join at the east end. A re-draft (0.12 s after an edit stops, at once on release) matches statues by champion, not place (`setTeam`): a champion still in the team keeps its statue, carried on its plinth to its new place, turning on it (eased, like a turntable) when it crosses the dais's middle, since each half faces the middle. Only a champion leaving crumbles into dust and only a newcomer is cast up from its feet with a hot band of molten bronze, one after another, west to east. A leaving statue's plinth takes a newcomer between the same kept neighbours (`pairUp`: as many pairs as fit, then the least travel), so no plinth slides through another; otherwise it sinks into the dais, pushed aside if a staying plinth would come within half a step, and a newcomer without one gets a plinth risen once the plinths sliding past have cleared its place. An edit mid-animation re-matches what is on the dais: a crumbling or sinking statue still wanted grows back, and a plinth already waiting for a champion keeps it. Hovering a statue names why the bot picked the champion standing there (or, while it is recast, the one to come), and E at the dais reads the whole team.
- **Why:** `table/why.ts`. A team's score in the bot's model is its members' bias and linear terms (weight times the feature's z on this map) plus its pairs' synergies. A pick's reasons are the two map features (one per family; a squared or paired feature credited to those it's built from) that raise its score most against the average champion's, on a map where the feature is not typical (|z| ≥ 0.35), said as the map's high or low side; "Strong on most maps" when its bias beats them, and the teammate it pairs with when that synergy matters. Where Prism sits out, the features that pushed her down.
- **The draft, in the browser:** `table/draft.wasm` is the bot's own draft, its map features (`draft/map_features.cc`) and fitted model (`draft/draft_model.h`, the draft lab's on about a million self-play games, 92 features), compiled to WebAssembly with cambc's own wasi-sdk and the bot's flags through a small shim (`scripts/draft/shim.cc`). `table/draft.ts` loads it and fills its input; a draft takes about a millisecond. Where the bot's measure throws (the spawns joined by no walk, dash or crystal), it drafts as the bot falls back: its fixed tables, with its Tavi rule on three picks. The model has no counter terms (`draft_model::counters` off), so the enemy's picks never change the team, and the features are measured from team A's side of a symmetric map: both sides draft the same team, and the table needs no assumption about the enemy's.
- **Rebuilding:** `node scripts/build-draft.mjs [--bot DIR]` rebuilds the WASM from a bot's directory (by default our main bot's, under `../bots/`; it finds cambc's wasi-sdk in its install, or `WASI_SDK`). `node scripts/extract-maps.mjs` re-extracts the presets from `maps/` into `table/presets.json` with the engine's own map builder (`tools/mapgen/wasm.mjs`), each in the theme its file paints.
- **Verified:** `node scripts/verify-draft.mjs [--edited N] [--generated N] [--split N] [--seed S]` plays the bot through the draft only in the engine (`cambc run-batch --rounds 0 --release`, on a copy of our bot it makes under `bots/`) on every grand-finals map, mapgen maps, maps edited as the table edits them (random strokes of every piece, every size, symmetry and pick count) and maps split by walls (the fallback), reads both sides' picks from the replays and compares. On 289 maps (63 finals, 36 mapgen, 150 edited, 40 split; 35 of them on the fallback tables, one with Tavi), all 289 agree on both sides: 578 of 578 drafts, 2,460 of 2,460 picks, in order.
- **Exit:** the door south, down the runner.

**The lab** (`rooms/lab.ts`; `rooms/laboratory.ts` paints it, `rooms/apparatus.ts` its props and machine, `rooms/labhouse.ts` its house; the changes in `lab/changes.ts`), where a machine tries changes we tested on our bot, entered from a 4x3 house in the north lobe of the west crescent (placed last there, so nothing laid out before it moves).

- **Building:** at the characters' 40 px a tile, painted as solids in the islands' projection and lit by their sun with cast shadows and a ground shadow, as the keep: a run-down stone hall under a steep slate roof (slates missing, moss, a skylight lit pink), a round tower at its west end with ivy up it, a green porthole and a pink slit under a slate cone, a riveted tank at its east end with a glowing green sight glass and a copper pipe along the front, a slim flue turret rising behind the roof (the tower's stone and slate, its louvred vent glowing green under a small cone with an iron finial, fumes drifting from it; only its top clears the ridge, and as an eave in the projection hides the rows under it as far as it overhangs, the vent is taller than it shows), one window lit pink with a pane broken out, one boarded, a crack from a sill, a barrel by the door, the door ajar on pink light. The rod on the cone's point crackles now and then, arcs running from its ball down to its coils.
- **Plan:** a cramped cellar of 13 by 12 tiles at 25 px a tile, painted as the war room is: a glazed north wall of cracked white tiles to the waist under rough stone, pipes along its top with a valve, a chalkboard (a plot, a dashed even line, scribbles, no letters) between shelves of bottles and jars; one bench the wall's length with glassware (a retort over a spirit burner, flasks, a test-tube rack, specimen jars); a chequered floor, grimy toward the walls, cracked, a few tiles gone, stains, a drain and cables across it. The machine stands on a hazard-striped iron deck at the middle with a zinc-topped table west of it and a Tesla coil east; crates (some two high), barrels, gas cylinders and a carboy fill the rest, leaving a lane from the door, a strip before the machine's front and a gap round each side of it. Symmetric about the machine but for its props and wear.
- **Light:** always night (`rooms/night.ts`): a cold slate ambient, two hanging lamps (one guttering), the vat's pink glow, every lit liquid's small pool, the coil's flashes, a spirit burner's flame, and a dangling torn cable that sways and spits a spark now and then.
- **The machine:** a riveted cabinet on squat legs, a gauge at the middle of its front between two lamps, a firebox door with a grate, a lever and a schematic taped beside it; on its top the glass vat of the gems' essence under two electrodes. West of the vat stands a riveted boiler carrying the gears, a pressure dial and a sight glass on its face, a governor, a whistle and a stack wound with a copper coil on its dome (a collar on its crown takes the hose down the wall); east of it a finned piston, the tube coiling down into a flask, and a bell jar with an orb on a post; along the top's front a console of lamps, a pipe with a valve wheel. Nothing new stands on the front, so the gauge shows wherever the player stands but dead centre. At rest it idles: the governor turns and the gears creep, the dial's needle quivers, bubbles rise in the sight glass and its water bobs, the fire flickers behind the grate, the orb pulses, the console's green lamp breathes and its red one blinks now and then, and the stack lets out a wisp. The governor stands above the lamps' reach, so it lights itself a little, by its own colours, to read against the dark wall.
- **The lever** (`leverFrames`, `LEVER`): an iron arm from a boss in the middle of its slot to a red knob, swinging 60° either side of level in the front's plane (the projection draws the front square on, so an arm turning out of it would fold onto its boss halfway). The arm's line is worked out pointing down and mirrored up, lit along its top; the knob's ball is lit the same at every angle. Each frame is sized to the whole swing, with a frame per pixel of the knob's travel. A run throws it on a smoothstep (0.3 s, from wherever it stands), and it eases back as the machine settles. Far from the lamps, it lights itself a little as the governor does. `artaudit.ts` lays every frame side by side and checks the arm's lines (no doubles or gaps) and that no frame cuts the knob.
- **The gears** (`gearFrames`, `meshed`): a bronze one of 12 teeth with four holes, a brass one of 8 below it, meshing. They share one tooth pitch, set so their axles stand a sum of pitch radii apart, and start with a tooth of one in a gap of the other on the line between them; every frame advances both by the same fraction of a tooth (12 frames a tooth), each its own way, so they turn opposite ways at the inverse ratio of their teeth and stay engaged. A gear's frames cover its whole symmetry (three teeth from hole to hole for the big one), so the loop has no seam. Teeth are squarer than a real gear's, so a 3-pixel tooth keeps a flat top; each hole is one 5-pixel stamp on whole pixels, so it keeps its shape at every angle; edges are lit by how they face the upper west, from the open pixels round them. They overhang the boiler, so the light map lights their whole reach as the machine's body. They turn at most once a second (a fifth of a tooth a frame at 60 Hz) lest the teeth seem to run backward. `artaudit.ts`'s `gear mesh` lays the pair out frame by frame and counts pixels both cover (0).
- **A run:** E at the machine throws its lever: the gears turn, the piston pumps, the vat boils, the essence runs down a coiled tube into a flask, arcs jump between the electrodes, the front lamps blink and the gauge's needle swings toward the result while the view leans in (1.9 s, eased). With them the governor's balls fly out, the boiler's dial climbs into the red, the sight glass boils, the fire roars, the console's lamps chase along their row, the whistle steams and the orb crackles, arcs leaping to its glass. A change that won finishes clean: the green lamp holds, the console's lamps all hold, a flash, a breath of white steam. One that didn't sputters: the needle rises in hope then sags, the red lamp flickers, the console stutters, the flask clouds over murky from the bang (dithered in, shaded as the clear essence is) and drains so, the fire flares at the bang and then dies down with everything else, black smoke from the stack and the firebox door, sparks and a jolt. After either, a card in the dialogue's boxes (gilt for a success, scorched and cracked with a jolt for a dud) gives the change's title, its win rate and what it was measured against, a meter from 30% to 70% filled from even toward the rate, a plain-words description, and a stamp (Success or Dud); E, Space, Enter, Tab, Escape or a click closes it, and the machine settles back. Changes come from a shuffled bag, so none repeats until all have shown, and never twice in a row.
- **Changes:** `lab/changes.ts`, twelve wins and losses, each with a source comment (`research/CHANGES.md` or `research/EXPERIMENTS.md`), its win rate quoted exactly; above 50% counts as a success.
- **Exit:** the gap in the low south wall.

**The hall of banners** (`rooms/hall.ts`; `rooms/hallart.ts` paints it, `rooms/banners.ts` the banners, `hall/teams.ts` the results, `hall/lion.ts` the competition's lion), the finals' sixteen teams under the competition's standard, reached only through the coliseum's north gate after Mite is beaten.

- **Plan:** a long travertine hall, 19 by 41 tiles at 25 px a tile, painted as solids in the game's projection and lit by a key light with cast shadows: piers every two tiles down both walls, a marble floor in two-tile slabs with slate lozenges, a terracotta runner up the nave with a gold border, a two-step dais across the north end. The north wall rises in ashlar between pilasters under a cornice and a blue fret frieze: a dark arched niche in its middle, a plain panel either side.
- **The standard:** the north wall's niche, over the dais and under the strongest light, holds the competition's own banner, not a team's: gules, the Cambridge Battlecode lion (a lion passant guardant) in pale gold, a gilt border, fringe and tassels, on a gilt rod. The lion is the logo's polygons (`hall/lion.ts`, from the competition's favicon), rasterised onto the art grid at 67 pixels across (each pixel lion where half of it is, on a 4 by 4 sample), specks merged; flat, one tone across the cloth's folds and with no outline, so its one- and two-pixel gaps stay open and it reads whole.
- **Banners:** in placing order, from the north wall down the nave. Ours (west, at the standard's right hand) and 2nd's flank the standard flat on the wall's panels, the same size and glow, told apart by their metals: gold for ours, silver for 2nd's, their rods and plaques too. The rest alternate west and east down the side walls from 3rd by the dais to 13th–16th by the door, each from a rod out of the wall over a plinth with a plaque. A side banner is as tall as its bay allows (the plinth of the next one north on its wall, four tiles behind, must clear its top) and broad, nearly square as a banner of arms. The better the placing, the larger and richer: a swallowtail, then a point, then a straight foot; a border, a finial, a fringe and tassels; silver for 2nd, bronze for 3rd, gold for 4th and for ours. The arms (`banners.ts`): a division and a colour and metal from the site's palette, from a hash of the team's name, stepped until no two teams share a division and colour and no two with the same charge share a division; the charge is the champion the team drafted most in the finals (`teams.ts` says how). They sway, each cloth row its own sprite, eased sub-pixel offsets growing toward the foot, stirred by a slow draught; those flat on the wall least.
- **Plaques:** E at a plinth gives the team's name, placing and its series against us, if any. Shared placings are shown as shared (5th–6th, 9th–12th, 13th–16th); within one, teams go by the round that knocked them out, then by seed. The standard's names the competition: "Cambridge Battlecode Autumn 2026", "831 teams; 16 in the finals." In front of our plinth, a diagonal step from 3rd's, E reads ours.
- **Light:** always dark, through the night light map (`rooms/night.ts`) in a cool ambient, its wash baked from each surface's point as in the cave: a torch in a sconce on the pier by each side banner; a line of fires flanking the runner, from two braziers by the door through bronze torchères every two bays (each a brazier's bowl on a knopped shaft over its tripod) to two great braziers on the dais before the niche's pilasters, so the floor runs from pools of firelight to dim slabs between; and a shaft from high above onto the dais's foot with motes turning in it. Each banner has a glow of its own, the standard's the strongest.
- **Camera** (`RoomScene.view`): the room sets the view's centre and zoom as a smooth function of where the player stands, eased by the camera at the rate it follows the player (`Game`, the zoom's last half-pixel landing at once). Down the nave it follows the player, easing to a stop short of the door. Over the last 12 tiles to the dais's foot it lifts, by one smoothstep share of the walk: where the feet sit in the view eases from the middle toward its foot while the view widens a little (to 0.92×), until the whole north wall shows over the player. Every edge of the view moves the way the player does, so walking up or back moves it one way only, and stopping stops it, with no overshoot.
- **Exit:** the south door, back to the coliseum's north gate.

**The fight pit** (`rooms/arena.ts`; `rooms/pit.ts` paints it; the fights in `arena/`), where fights from our tournament games are replayed for a crowd that bets on them, entered down a cellar stair from a hatch in the mesa's ruined hall.

- **Hatch:** at the characters' 40 px a tile, flat on the ground between the hall's pillars, lit by the islands' sun with the ground shadow its low kerb and grate cast: a stone kerb round a stairwell going down north, a warm glow breathing up from below, and the iron grate that covered it (the size of the rebate round the opening) thrown back east on two hinges at the kerb's edge, lying flat in the rest of the bay. Nothing stands up from it, so it is easy to walk past.
- **Plan:** a heightfield at the ground's 25 px a tile, drawn as the coliseum is (column by column from the front, a height of z drawn z higher): the pit's floor sunk a tile below a walkway round its rim, behind battered walls of rough fieldstone (leaning back as they rise, wider down the sides, where only the batter shows the drop), and shallow tiers (rising a quarter of their tread) stepping up from the walkway on three sides, against a brick back wall with three bricked-up arches. Its rings are square, so the stands meet on a mitre at the corners. Toward the near side the side stands are cut off, their section showing with a lit edge under each tread, and the near wall is cut low, so nothing stands between the near rail and the fight. Chain link on the rim's lip on three sides, a low barrier and pipe rail on the near one. The walkable tiles are wherever the walkway's top shows (`walkway`), and the crowd sits along the treads (`seats`). Six arrows are cut into the near walk's paving, one to a slab between its joints, pointing east from the stair's head to the bookie (`ETCHED`, `arrowGroove`): grooves two pixels wide, two ramp steps under the stone round them (one where worn), with a lit lip on their north edge, the side wall facing the lamps; the lip rubbed away in patches, a tail scuffed short, an arm a pixel short, a shaft that jogs a row.
- **Set:** each fight's map window (16x12 tiles) is built on the pit's floor in the visualiser's look (`arena/stage.ts`: its ground bake, cliffs, walls, foliage, camps and altars), drained toward grey so the fighters read over it, inside a riveted iron frame.
- **Light:** always dark, through the night light map (`rooms/night.ts`) in a cool slate ambient: lanterns on poles and wall hooks (six in a row on the near wall's coping, either side of the stair and on to the bookie, light the walk without standing on it), and two on the bookie's counter, so her corner draws the eye, and three spots hung over the pit throwing squarish pools on the set, a little taller than wide, with banded beams and dust over the dark. Between fights the spots go down while the set is struck and the next put up; the first set takes a few seconds to bake.
- **The book:** Vendetta keeps it at a crate counter by the east rail, a slate beside her chalked with the session's bets, under an amber arrow (`marker.ts`, raised with `RoomContext.marker`) that fades on the first E. That first E, once a session, she greets the player in the NPC dialogue ("So you found the fight arena, huh? Place your bets and enjoy the show.", the counter's `lines`: the room's `use` declines it, the game shows them, and closing them calls `RoomScene.talked`, which opens the book); every later E opens the book at once. In a room a down arrow hangs over the room's light, so the dark doesn't dim it. E at the counter eases the view out over the pit (`RoomScene.frame`) and shows the fight card (`arena-ui.tsx`): each side's fighters beside the pit (champion, health, Strength, Focus, gems carried, emblems, spells and their cooldowns) and a bet under each. A/D or the arrows choose, E, Enter or Space bets, Escape or the Exit Arena button in the bottom-right corner (there from card to result) steps back. The fight plays, then the result: the bet won or lost, the winner, a summary, the stage, opponent and map, and the bets won so far. Walking away mid-fight calls it off and hands the stake back.
- **Playback** (`arena/bout.ts`): a round every 0.6 s (0.28 s when nothing happens), each fighter's actions in turn across it, settling to the extract's state at its end. Steps hop tile to tile; attacks and casts play the champions' own effects (`abilities.ts`) and the camps' attacks; hits flash and shake the struck, stuns orbit, shields bubble, a kill sinks the body in dust and sends its gems to the killer. Health bars in team colours, no damage numbers. The crowd cheers a bet, and a roar runs out from the pit at a kill and at the result.
- **Fights:** `arena/moments.json`, extracted from our games in the International qualifiers and the Finals by `scripts/arena/` (see `arena/MOMENTS.md`), typed in `arena/types.ts`; `arena/placeholder.json` stands in if it is missing. A shuffled deck deals each once before any repeats (`arena/data.ts`). A fight is a run of skirmishes no more than 10 rounds apart (up to 75 rounds, ending before anyone in it respawns) that ends with one side wiped out and the other standing; one that wins the game runs on to the winning tribute if that stays on the set. Every fighter starts on the set and every blow and death lands on it; the fighters may step off, but must spend 90% of their rounds on it, and an effect off the set is not drawn. The deck favours many fighters, many kills on both sides, winners pressed hard or outnumbered, and fighters on the set throughout, whichever side wins. Stomps, lulls of more than 5 rounds and fights spent largely off the set count against a fight, and anything under the score floor is left out. Each summary is one sentence: the sides, who fell, and at most one thing more.
- **Exit:** the stair at the near wall's west end.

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

T opens a column of places under two headings set between rules, each place boxed as a champion card's name: Explore (Spawn, Museum, War Room, Laboratory, Fight Pit) and Boss Fights (Mite, Intercontinental Fish, BattleCats). W/S or the arrows move, E, Enter, Space or a click goes, and T, Escape or a click outside closes; the world waits behind it. It opens from any level, the war room's table included, but not over dialogue, a reveal or the death screen, or while changing level.

- **Places,** all outdoors: Spawn on the spawn's middle tile; Museum, War Room, Laboratory, Fight Pit (its hatch), Mite (the coliseum) and BattleCats (the cave) on the tile in front of the door (`World.doorstep`), where walking out of it lands; Intercontinental Fish on the shortest walk in from the spawn, at the tile nearest the crew from which every tile within two still leaves it asleep (`fishApproach`; 21,64), facing the clearing, so arriving doesn't wake it and three steps on do.
- **The beam** (`Beam`), after the visualiser's recall, which lifts a champion 0.35 tile as it fades out and drops it in from as high as it fades in, under its channel rings (its `readiness` sprite, rising off the feet). Going (0.36 s): a column of light, the team's blue round a pale core, opens on the champion, the rings run up it, and the body rises, thins and stretches upward as it fades into the light; then the column's foot lifts away. Once a step under way has landed, the view cuts to the place, where the column comes down (0.42 s), the body drops in out of it, filling out, and the column narrows away. The fog opens at once round the landing and eases open beyond it. Each of the player's bodies has its own beam. Shapes on the characters' art grid, timing eased. Out of view (framed on the war room's table) it skips the going.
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
- **Health:** the visualiser's health bar shows over anything below full health. Each hit takes an eighth of a camp's health; anything left unhurt for 5 s heals to full. A camp at 0 fades out and frees its tile, and returns asleep once that tile has been out of sight for 10 s.
- **Warnings** (`combat/telegraph.ts`, ours): heavy blows are laid on the ground first, the struck tiles outlined in red on the art-pixel grid and filling in from their middles over the windup, then flashing as they land on whoever still stands there. A dash leaves the champion untouchable for 0.25 s. Stunning or killing the caster first calls its warnings off.
- **Camps fight back,** as in the game: damage or a stun wakes the camp's group (the camps cardinally connected to it). Once a round, each awake monster hits the nearest champion in its range (wolf 3, elk and golem 4, monolith 5; the player wins ties with Issac) with the visualiser's camp attack: wolves' lightning, elks' missiles, golems' rock, the monolith's beam. A monster with nobody in range for 2 rounds running falls asleep; a stunned one holds its attack. A hit takes the monster's Strength over the champion's base health (a wolf takes 20/700 of Prism).
- **Heavy camps' attacks are dodgeable:** a golem's rock is warned on the champion's tile (0.6 s) and a monolith's beam on the whole line through it to the end of its range (0.7 s); wolves' and elks' still land at once.
- **Being hit:** the champion flinches red, as monsters do, and the camera kicks a little.
- **Gem carry,** Prism's strategy: a camp group cleared pays out its gems (the game's: wolf 4, elk 15, golem 36, gem cluster 7, monolith 200) and gold (wolf 40, elk 90, golem 160, gold cluster 20, monolith 300; Vesper Vale's +33%), flying to the champion as pink diamonds and gold squares. Both are counted above the ability bar's right end, in boxes like the abilities' with the clusters' sprites as icons. Each carried gem is +1.5 Focus to Prism's spells, as her passive: they hit camps that much harder (on top of the eighth) and bosses too. Dying loses the gems, but not the gold, as in the game. Gold buys nothing. There is no tribute and no race to 1000.
- **Death** (`death.ts`): a champion at 0 falls (Cassi and Issac together) and the world pauses behind a death screen: the champion and its killer facing each other in the dark, each under a pixel-stepped spotlight that switches on in turn, then "Ryth was eviscerated by a golem.", the verb a different one each death, and a pulsing "Try again". Any key respawns the champion where the game started (`?at=` included), from any room or fight, at full health with every ability ready and every monster asleep.
- **Heal and shield** scale from the game's base stats: Willow heals 60% of her health, Varg shields 25% and Heart of Ruin 12%. A shield lasts 3.75 s, absorbs damage first, and shows as a bubble around the caster (ours; the visualiser shows shields only on the bar).

## Bosses

Code: `combat/` (`boss.ts` the framework, `mite.ts`, `fish.ts`, `battlecats.ts`, `damage.ts`, `visuals.ts`), `Game.ts` (`makeBoss`, `arenaFor`, `updateBoss`, `updateFoes`), `App.tsx`.

A boss is a rival team's champions, scripted: its bodies (`Foe`s) are drawn and targeted as camps are, and its script moves them and lays warnings through its level's `Arena`. Each is built from what our replay studies found the team doing (`research/EXPERIMENTS.md`).

- **Waking:** coming close plays its reveal once (a band sweeping across the dark with a slanted panel of splash art for each of the team's picks, sliding in one after another, and the team's name, draft-style), then the fight; retries skip it.
- **Damage:** a player's blow deals its game damage (Strength, or the spell's multiple of Focus, `damage.ts`) over the body's health in the same units; a boss's blow is a share of a 1000-health champion, scaled by the champion's base health. Stuns on a boss last 1 s, call off what it was winding up, and leave it immune for 4 s.
- **During a fight:** the boss bar shows across the top, every body wears its health bar, full or not (red for the boss's, blue for the player's, as the visualiser marks teams, so a boss body of the player's own champion still reads as the enemy), the champion doesn't heal back, and the camera eases out (to 0.62×) to frame both the player and the nearest boss body. A fight with no boss body in sight for 5 s is off, and a fresh boss waits again; in a room only leaving ends it. Moments are written large for 3 s; a win, in gold between two rules, for 6.
- **Dying** to a boss respawns at the start, as any death does; the boss waits again, fresh.

**Mite** (coliseum), as its Vesper Vale, keeping to the floor (`RoomScene.arena`), never the passage:
- keeps at range 3–4 and shoots a warned feather every 1.15 s at the player's body with the lowest health; fans feathers along 3–5 lines; dashes aside and resets for two quick shots;
- gold appears on the floor every 11 s: each Mite reaches is a Greed stack (+25% damage, a gold tint, more fan lines, up to 3); a player who breaks it first heals 15%;
- below 40% health it dashes away and recalls (a clock ring at its feet, 5 rounds): any damage cancels it and stuns it, otherwise it returns at full health; once a life;
- two lives: the first knockout is a bracket reset, fought at night by torchlight, after which its crew's Ryth in the loge drops stunning Sky Beams on the player every 5.5 s; the win brings the day back and the trophy down. A fresh fight starts by day.

**Intercontinental Fish** (the autumn crescent's cove isle, in the clearing in its thicket), as Cassi & Issac with Heart of Ruin:
- Cassi waits in the bushes, unseen unless a body of the player's is next to her or in her patch, or walks into her (then 2.5 s); area spells hit her anyway. She fires warned blue blasts, and a stun wave along a line that does no damage; found, she slips off to another patch;
- Issac chases, charges along a warned line, and strikes twice; Heart of Ruin shields once hurt, slams down (3×3, stunning) on whoever hits the pair or is stunned, and hits harder as its health falls;
- one pick, two bodies: when Cassi or Issac falls both do. The fight is won only once both picks are down, the pair and Heart of Ruin. Each falls once, the other fights on alone, and the boss bar shows their health together and a diamond for each pick standing. The crew chases no further than 18 tiles from its ground.
- the win raises a memento (`rooms/mementos.ts`) on the crew's ground once the banner clears: a bronze pair of carp, one pick and two bodies, leaping toward each other from a wave, on the trophy's travertine plinth (bronze: Fish placed third; its ramp yellower than the autumn ground, olive in shadow, verdigris in the wave's hollows). The earth heaves and the thicket shivers, it rises through a ring of torn soil, leaves and clods, and lands with dust; a shine runs over the bronze now and then. Its plaque is read with E. It stays for the session.

**BattleCats** (the cave), as Prism, Heart of Ruin and Marcella, the fixed draft and Prism bank our reverse-engineering found (`research/EXPERIMENTS.md`, 2026-11-12):
- Prism mines the gem clusters (a 3-round channel, 7 gems each into her bag) and keeps every gem: each is +1.5 Focus, so her spells hit harder and her glow grows. Her bag shows under the boss bar as seven pink pips, one a cluster. Once it covers the goal (49), "Full bag": she walks to the altar and banks, a channel of 2 s per 10 gems. Damage doesn't stop it; a stun does (then she waits 4 s), and if it completes BattleCats win: the player is outbanked. Killing her spills her bag to the player. Breaking a cluster first takes its gems (and heals a little; gold clusters heal more and pay gold); clusters grow back after 30 s.
- Prism's basic bolt goes to the lowest health, her spells to the nearest body: a warned 3×3 Barrage, and a stunning Beam down a warned line that needs a clear line of sight, so pillars and rubble are cover.
- Heart of Ruin keeps by Prism and slams (warned 3×3, stunning) whoever comes near her; each slam brings down 3–5 warned rocks round its landing, after the stun has worn off, and hurt, one where its target stood. Rock hits anyone below, their own side too: a rock on Prism stuns her, and stops a bank. It shields once hurt and hits harder as its health falls; when it falls the roof comes down round it.
- Marcella waits on dark tiles (light under `DARK`), unseen but for her eyes, unless a body of the player's is next to her. About three rounds after the player starts hitting a cluster or Prism, she dashes in along a warned line and slashes, then her reset blow stuns (warned on the tile), and she slips back into the dark; alone, she comes every 5 s. She is immune to stuns.
- All three must fall, each once; the bar shows their health together and a diamond for each standing. The win calls the room's trophy.

## Touch devices

Code: `ui.ts` (`TOUCH_ONLY`), `App.tsx` (`AwayScreen`), `Game.ts` (`startShowcase`), `tour.ts`.

No touch or mobile support: the game needs a keyboard and mouse. A device with only a touch screen (`(hover: none) and (pointer: coarse)`; a tablet with a trackpad plays) gets a backdrop instead: the islands without fog, paused, no input, the camera panning at 0.33 tiles a second round a loop through the heartland's landmarks (the altar and the buildings, in order round their centre), 13 tiles across the screen's shorter side. The world renders on whole pixels as everywhere; the canvas is carried the remaining fraction by a CSS transform, so the slow pan glides rather than stepping. Over it, dimmed, one panel in the teleport menu's boxes asks the player to visit on a computer, with a button that shares the link (the share sheet, or the clipboard where there is none). No HUD, menus or title card.

## HUD

Code: `ui.ts`, `App.tsx`, `styles.css`. All DOM UI scales through `--px` (`UI_SCALE`, or `?ui=`); ability icons snap to whole 16 px cells, and the ability bar and champion menu shrink to fit the window. The title card opens onto the island on any key, with a pixel-stepped iris that eases out.

## Effects

Code: `src/game/fx/`, `fx-ui.tsx`, `fx.css`. Each effect is its own module and `?fx=` flag. A plain URL runs all but the opt-in ones (`deep`, `title`); `?fx=none` turns all off, `?fx=-grade` drops one, `?fx=glow,impact` picks some, `?fx=all,title` adds one.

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
| `deep` | Far islets in the void. Opt-in. |
| `title` | Opening card. Opt-in. |

## Dev features

`DEV` in `src/dev.ts` switches the testing features on and off together: the F and P keys, the URL options that skip or change play (`?at=`, `?room=`, `?fight=`, `?fog=0`, `?boss=0`, `?seed=`, `?theme=`, `?rebake`, `?res=`), and `window.game`, which `shot.mjs`, `bake.mjs` and `art.mjs` drive. It follows Vite's mode, on in the dev server and off in `npm run build`, so a release build drops them with nothing to strip by hand; set it to `true` or `false` to override.

## Development notes

- Vite allows one dev server per checkout: parallel work needs separate worktrees (`git worktree add -b pm-NAME ../NAME postmortem`) on separate ports.
- Stopped background Vite servers can survive: kill the PID holding the port (`netstat -ano | grep :PORT`).
- A branch switch can leave a server serving stale code: restart it with `--force`.
- Experiments stay on their own branch until reviewed.
