# Pantheon postmortem

Pantheon finished 1st of 831 at Cambridge Battlecode Autumn 2026. Our postmortem is a small open-world retro RPG built on the game's own art (Pixi v8 + React + Vite).

The `postmortem` branch stays local: don't push it.

## The idea

The site is a game you explore, not an article. You walk Prism, the champion at the core of our winning strategy, across floating islands over a dark void, and the postmortem lives in the world as NPCs, places and boss fights.

- **Bosses** are rival teams, themed loosely: a fish-themed boss for Intercontinental Fish, say. Another is Mite, who beat us 10–11 in the upper bracket before we beat them 12–9 and 14–7 in the reset grand final.
- **Boss reveals:** bosses wait in the fog. Revealing one plays a short cutscene (1920×1080 splash art, a draft-style reveal), then the fight.
- **Finals maps:** the 63 grand-finals maps are `maps/06*`. Decoding `.map26a` needs the engine WASM (`tools/mapgen/wasm.mjs`).

## Principles

**A retro game first.** Everything is learned by playing: no instruction text on screen (the ability bar's key labels are the one exception). Content is tied to something only we have; no generic gamification, and nothing the reference postmortems already did (DIET CODE's race to 1000 gems, Claudus Maximus's map quiz and six-moment replay).

**Faithful in look, loose in rules.** Sprites, attacks and abilities match the game. Its rules bend wherever playing it exactly would feel wrong: no replayed routes, turn-by-turn stepping or real damage numbers.

**Pixel art throughout.** The visualiser's art is the base: theme palettes, ground, bushes, sprites and spell animations. Augment it (light, ambient life, detail, contrast within a palette); don't replace it. Anything new sits on the same art-pixel grid with crisp, pixel-stepped edges, and effects stay subtle, especially over the void.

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

| URL option | Effect |
| --- | --- |
| `?at=x,y` | Start tile (see [The world](#the-world)). |
| `?room=coliseum` | Start in a room, at its door (see [Rooms](#rooms)). |
| `?fog=0` | Fog off. |
| `?seed=N` | World seed. |
| `?fx=...` | Effects (see [Effects](#effects)). |
| `?theme=a,b,...` | Repaints the islands in order, baking live, for previews. |
| `?rebake`, `?res=50` | Bake the ground live, at a given resolution. |
| `?ui=1.5` | UI scale. |

**Bakes.** Rerun `npm run bake` after terrain changes. Bake keys include the island seams and `BAKE_VERSION` in `ground.ts`: bump it when the cut changes, rebake, and delete the stale images by hand. Bakes are lossless WebP; lossy compression smears the flat palette.

**Screenshots.** `node scripts/shot.mjs "?at=82,78" PREFIX STEPS...` drives installed Chrome headlessly (`PORT=N` for another dev port, here and in `bake.mjs`).

| Step | Does |
| --- | --- |
| `w`, `d`, `w+d` | Hold keys, then shot. |
| `press:e` | Press, then shot. |
| `click:X,Y`, `rclick:X,Y`, `hover:X,Y` | Act at viewport pixels. |
| `wait:MS`, `shot` | Wait; shot now. |
| `eval:<js>` | Print the result. |

`window.game` is exposed for `eval:`, private fields included: `game.setCharacter('Willow')`, `game.hurtPlayer(0.5)` (never kills), `game.units`, `game.camera`, `game.switchLevel({ level: 'coliseum', x: 20, y: 12 })` (no iris; any tile, walkable or not). A camp's screen centre is `camera.position + (u.x, u.y − 0.4·B) × camera.scale`.

## The world

169×94 tiles of islands, each a rectangle with its own `Theme` and baked ground. `World.seams` mark the land bridges, where one theme gives way to the next in ragged clumps. Generation, cliffs, foliage and fog sample noise relative to `World.origin` (the start island's corner), so adding land to the north or west reshapes nothing already there.

| Place | Theme | `?at=` |
| --- | --- | --- |
| Start island, by Tavi | meadow | 82,78 |
| The coliseum's door | meadow | 70,78 |
| East island | barren | 141,62 |
| North island | snow | 66,19 (crevasse), 100,18 (watchtower) |
| West island | autumn | 20,40 (north), 20,78 (elk pen) |
| Bridges east, north, west | | 106,64; 77,31; 42,60 |

A wolf camp near the start sits at (91,73), (92,73) and (91,74): stand at 89,73 to test ranged attacks, 90,73 for melee.

## Rooms

Code: `rooms/`, `iris.ts`, `Game.ts`.

The islands and each room are separate levels, each with its own `World`, layers, units and sight; only the one the player is in is shown and updated. A room has no land link to anything. An entity's `door` names the room it opens into (E within a tile of its footprint), and stepping onto one of the room's `World.exits` leads back out of that door, or to the exit's own `to`. Changing level closes a pixel-stepped iris on the player, swaps levels while the view is dark (a room is built then, on first entry), and opens it again on the far side. Rooms are lit throughout, with no fog. Their camera holds over the room's middle but keeps the player clear of the view's edges. In a room only the `grade` effect runs.

**The coliseum** (`rooms/coliseum.ts`), entered from a 2x2 coliseum west of the start. `rooms/amphitheatre.ts` paints both at their own scales: the room on the ground's 25 px a tile, the building on the characters' 40.

- **Plan:** a heightfield of rings round an elliptical floor (podium, stepped tiers, an arcaded outer wall, a plaza, the cliff under it). It is drawn column by column from the front in the game's projection, lit by the visualiser's sun with cast shadows.
- **Near side:** the near wall is cut low, as a game's cutaway, so the near stands show over it. The south half's structures are a separate overlay, drawn over anything on the floor behind them.
- **Floor:** grey marble inlaid with slate and darker marble, no gold, from the rim in: a kerb, inset slabs, a Greek key, lozenges, staggered rings of slabs, a guilloche and a sixteen-point star, worn with faint dust and hairline cracks. The stands and walls are travertine, warmer and darker than the floor, so the two read apart.
- **Rim and stands:** braziers on the rim, a gated loge to the north, statues and banners in the gallery.
- **Exit:** a passage south through the stands, under an arch, leads back out.
- **Spectators:** the roster's sprites, never on the near stands in front of the floor. They breathe, hop now and then, cheer arrivals and casts, and do a wave every 15 s or so.

## Controls

| Key | Does |
| --- | --- |
| WASD | Walk: one hop per 200 ms step, diagonals 1.3× slower. |
| Click | Basic attack. |
| R-Click, Q, E | The champion's kit. |
| Space | Dash, for kits without one. |
| E, Enter | Talk to an NPC or go through a door in reach; this takes E over Issac's Reset. |
| Space, Tab, Click | Advance dialogue. |
| C | Champion select. |
| F | Fog. |
| + / − | Zoom, 0.4× to 1.6×. |

## Combat

Code: `abilities.ts`, `spells.ts`, `effects.ts`, `health.ts`, `champions.ts`, `death.ts`, `Game.ts`.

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
- **Camps fight back,** as in the game: damage or a stun wakes the camp's group (the camps cardinally connected to it). Once a round, each awake monster hits the nearest champion in its range (wolf 3, elk and golem 4, monolith 5; the player wins ties with Issac) with the visualiser's camp attack: wolves' lightning, elks' missiles, golems' rock, the monolith's beam. A monster with nobody in range for 2 rounds running falls asleep; a stunned one holds its attack. A hit takes the monster's Strength over the champion's base health (a wolf takes 20/700 of Prism).
- **Death** (`death.ts`): a champion at 0 falls (Cassi and Issac together) and the world pauses behind a death screen: the champion and its killer facing each other in the dark, each under a pixel-stepped spotlight that switches on in turn, then "Ryth was eviscerated by a golem.", the verb a different one each death, and a pulsing "Try again". Any key respawns the champion where the game started (`?at=` included), at full health with every ability ready and every monster asleep.
- **Heal and shield** scale from the game's base stats: Willow heals 60% of her health, Varg shields 25% and Heart of Ruin 12%. A shield lasts 3.75 s, absorbs damage first, and shows as a bubble around the caster (ours; the visualiser shows shields only on the bar).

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

## Development notes

- Vite allows one dev server per checkout: parallel work needs separate worktrees (`git worktree add -b pm-NAME ../NAME postmortem`) on separate ports.
- Stopped background Vite servers can survive: kill the PID holding the port (`netstat -ano | grep :PORT`).
- A branch switch can leave a server serving stale code: restart it with `--force`.
- Experiments stay on their own branch until reviewed.
