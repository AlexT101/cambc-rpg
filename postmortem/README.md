# Pantheon postmortem

Pantheon finished 1st of 831 at Cambridge Battlecode Autumn 2026. This is our postmortem: an interactive website built as a small open-world retro RPG on the game's own art (Pixi v8 + React + Vite).

The `postmortem` branch stays local: don't push it.

## The idea

The site is an explorable game, not an article. You walk Prism, the champion at the core of our winning strategy, across floating islands over a dark void. The postmortem's content lives in the world as NPCs, places and boss fights.

- **Bosses** are rival teams, themed loosely: a fish-themed boss for Intercontinental Fish, say. Another is Mite, who beat us 10–11 in the upper bracket before we beat them 12–9 and 14–7 in the reset grand final.
- **Boss reveals:** bosses wait in the fog. Revealing one plays a short cutscene (1920×1080 splash art, a draft-style reveal), then the fight.
- **Faithful in look, loose in rules:** sprites, attacks and abilities match the game, but there are no replayed routes, respawn timers or turn-by-turn stepping.
- **World:** above ground only, islands of different sizes, up to about 200×200 tiles. The camera shows about 11 tiles top to bottom, with fog of war over what is unexplored.
- **Finals maps:** the 63 grand-finals maps are `maps/06*`. Decoding `.map26a` needs the engine WASM (`tools/mapgen/wasm.mjs`).

## Guidelines

### Content

- The team is Pantheon; "prism best fih" was our end-of-season name. Keep internal bot names out of anything public.
- No generic gamification, and nothing the reference postmortems already did (DIET CODE's race to 1000 gems; Claudus Maximus's map quiz and six-moment replay). Tie every idea to something only we have.
- No instruction text on screen. The ability bar's key labels are the only exception.

### Look

Polished retro: hand-drawn-quality pixel art, pixel-stepped edges, a dark void background.

The visualiser's visuals are the base: theme palettes, ground, bushes, sprites and spell animations. Don't replace them; augmenting them is welcome (lighting, ambient life, detail, contrast within a palette).

- Cliff moss is dark and subtle; cliff stone has no near-white greys.
- Coast edges are crisp, not blurry.
- Ground is pixel art on the same grid as sprites and cliffs, not soft.
- Over the void, snow must not look pink and light effects stay faint.

### Motion

Motion must be fluid. Pixel-stepped shapes are fine, but stepped timing reads as lag: breathing in whole-pixel jumps of half the body, or a title iris opening in 9 steps, both looked wrong.

### Optimisations

Optimisations must leave rendering identical; verify with pixel-diffed screenshots.

### Assets

- The organisers allow their assets in postmortems.
- Our teammate's ultra-secret-pantheon-tech is ours to use, but its `sfx/` files are Riot Games'. Carry Riot's fan-content notice or use other sounds.

## Running it

```sh
npm install
npm run extract   # copies the visualiser's art, shaders and splash art from the local cambc install
npm run dev       # http://localhost:5173
npm run bake      # with dev running: pre-bakes every island's ground into public/baked/
```

Rerun `npm run bake` after terrain changes.

### URL options

| Option | Effect |
| --- | --- |
| `?fog=0` | Fog off. |
| `?at=x,y` | Start tile (see [The world](#the-world)). |
| `?seed=N` | World seed. |
| `?rebake` | Bakes the ground live instead of loading the baked images. |
| `?res=50` | Ground bake resolution. |
| `?theme=a,b,...` | Repaints the islands in order and rebakes live, for previews. |
| `?ui=1.5` | UI scale override. |
| `?fx=...` | Effects (see [Effects](#effects)). |

### Screenshots

`node scripts/shot.mjs "?at=82,78" PREFIX STEPS...` takes headless screenshots on installed Chrome. `PORT=N` points it, and `bake.mjs`, at another dev port.

| Step | Does |
| --- | --- |
| `w`, `d`, `w+d` | Hold a key, then shot. |
| `press:e` | Press, then shot. |
| `eval:<js>` | Prints the result. |
| `click:X,Y`, `rclick:X,Y`, `hover:X,Y` | Act at viewport pixels, no shot. |
| `wait:MS`, `shot` | Wait; take a shot now. |

`window.game` is exposed for `eval:`, e.g. `eval:game.setCharacter('Willow')`. Private fields are reachable too (`game.readyAt`, `game.units`, `game.camera`, `game.foliage`).

To click a camp, its screen centre is `camera.position + (u.x, u.y − 0.4·B) × camera.scale`.

### Bakes

- Bake keys include `BAKE_VERSION` in `ground.ts` (now 6) and the island seams.
- Bump `BAKE_VERSION` when the cut changes, rebake, and delete the stale images; the bake script doesn't.
- Bakes are lossless WebP, because lossy compression smeared the flat palette.

## The world

169×94 tiles. Content placed before the north and west islands existed moved by (+46, +32) when they were added.

| Place | Theme | `?at=` |
| --- | --- | --- |
| Start island, by Tavi | meadow | 82,78 |
| East bridge | meadow → barren | 106,64 |
| East island | barren | 141,62 |
| North bridge | meadow → snow | 77,31 |
| North island | snow | 66,19 (crevasse), 100,18 (watchtower) |
| West bridge | meadow → autumn | 42,60 |
| West island | autumn | 20,40 (north), 20,78 (elk pen) |

A wolf camp sits at (91,73), (92,73) and (91,74), near the start. Stand at 89,73 to test ranged attacks and at 90,73 for melee.

- **Islands:** a `World` holds islands (a rectangle plus a `Theme`) and `World.seams`. Each seam runs along x or y across a land bridge, where one theme gives way to the next in ragged clumps. Each island bakes its own ground image.
- **Noise:** generation, cliffs, foliage and fog sample noise relative to `World.origin` (the start island's corner), so shifting the world changes nothing.
- **Cliff plants:** a theme whose shade or dirtMoss is paler than the stone (snow) uses its bush-root green for cliff vines and moss.

## Controls

| Key | Does |
| --- | --- |
| WASD | Walk. One step per 200 ms (`STEP_MS`), one hop per step; diagonal steps take 1.3× as long. |
| Click | Basic attack. |
| R-Click, Q, E | The champion's kit (below). |
| Space | Dash, for kits without one; advances dialogue. |
| E, Enter | Talk, when an NPC is in reach (E talks rather than casting Issac's Reset). |
| Tab, Click | Advance dialogue. Clicks during dialogue never reach the game. |
| C | Champion select. |
| F | Toggle fog. |
| + / − | Zoom, from 0.4× to 1.6× (`MAX_ZOOM`). |

Only the ability bar labels its keys on screen.

## Combat

Code: `abilities.ts`, `spells.ts`, `effects.ts`, `Game.ts`.

**Basic attack:** every champion has the visualiser's basic attack, one per round (0.75 s).

- Melee champions lunge (`MELEE_RAM`), range 1.
- Ranged champions fire their own shot, range 3: Prism a lightning bolt with crystal sparks, Stellar stars, Cassi a purple blast, Tavi an arrow, Vesper Vale a feather, Willow gold wisps.

**Kits** fill R-Click, then Q, then E, attacking or signature spell first.

| Champion | R-Click | Q | E |
| --- | --- | --- | --- |
| Prism | Barrage | Prism Beam | |
| Stellar | Star Shower | Stellar Beam | |
| Ryth | Sky Beams | Attack Reset | |
| Marcella | Slash | Attack Reset | |
| Ren | Slash | Dash | |
| Tavi | Sleep Arrow | Attack Reset | |
| Willow | Heal (on herself) | Attack Reset | |
| Varg | Attack Reset | Shield | |
| Heart of Ruin | Dash slam | Shield | |
| Vesper Vale, Vendetta | Attack Reset | Dash | |
| Cassi | Blue Blast | Stun Wave | Issac's Reset |

**Targeting:**

- Mouse casts on units (Click attacks, R-Click unit spells) need the click within `CLICK_LEEWAY` (half a tile) of a camp's sprite. Between overlapping sprites, the one centred nearest wins.
- Keyed unit casts (Q, E) take the camp nearest the pointer.
- Either way the camp must be in range and in sight. With no target the cast fails and spends no cooldown.

**Rules ported:**

- Stuns hold the visualiser's star orbit for 2.25 s.
- Attack Reset readies a spent attack. Unlike the game, it doesn't fail while the attack is unspent, so it never seems to do nothing.
- Marcella's reset makes her next attack stun.
- Varg's attacks splash the camps within 1 of the target.

**Health** (`health.ts`): the visualiser's health bar, over any camp or champion below full health, with its damage trail, heal fill-in and shield segment.

- Each hit takes an eighth of a camp's health. A camp left alone for 5 s heals back to full.
- A camp at 0 fades out and frees its tile, then returns at full health once its tile has been out of sight for 10 s (`CAMP_RESPAWN`).
- Nothing hurts the player, so its bar shows only after `eval:game.hurtPlayer(0.5)`.
- Willow's Heal restores 60% of her health, Varg's Shield 25% and Heart of Ruin's 12%, from the game's base Focus and health. A shield lasts 5 rounds (3.75 s) and absorbs damage first.
- Shield casts show a bubble (ours, not the visualiser's): it swells in with a ripple, shimmers while the shield lasts, and fades at expiry.

## HUD

Code: `ui.ts`, `App.tsx`, `styles.css`.

- **Scaling:** `UI_SCALE` (default 1, `?ui=` overrides) scales all the DOM UI through `--px`. Ability icons snap to whole 16 px cells.
- **Champion menu:** caps its scale to fit the viewport.
- **Ability bar:** shrinks as a whole with CSS zoom when too wide for the window. The attack slot uses the action bar's attack icon (atlas row 0, column 3).
- **Cooldown cover:** flat `rgba(58,60,66,0.76)`, no gold edge.
- **Title card:** "PRESS ANY KEY" (or the loading status) under the name. Any key opens a smooth ease-in iris onto the island.

## Effects

Code: `src/game/fx/`, `fx-ui.tsx`, `fx.css`. Each effect is its own module and flag. A plain URL runs all but the opt-in `deep` and `title`.

- `?fx=none` turns all off.
- `?fx=-grade` drops one.
- `?fx=glow,impact` picks some.
- `?fx=all,title` adds the title card; `?fx=all,deep` the far islets.

| Flag | Effect |
| --- | --- |
| `deep` | Far islets in the void. Opt-in. |
| `debris` | Grit falling off coasts now and then (one fall every 0.75–2.75 s). |
| `ambient` | Per-theme motes and weather. |
| `birds` | Flock shadows every 16–30 s. |
| `dust` | Dash puffs. |
| `rustle` | Bushes shiver when walked through. |
| `glow` | Banded light pools. The altar's adds the ground's own colours, so it lightens each in its hue. |
| `glints` | Twinkles on gems and gold. |
| `impact` | Barrage shockwave and camera kick. |
| `idle` | Camps face the player. |
| `shafts` | Sunbeams, at a fifth strength over the void (`OVER_VOID`). |
| `fogedge` | Stepped, dithered fog edge. |
| `grade` | A custom shader. Near-neutral pixels get contrast only, so snow stays white. |
| `frames` | Pixel-art UI panels. |
| `title` | Opening card. Opt-in. |

Stars, vignette and footstep dust were tried and removed.

## Open issues

- **Title card iris edge:** the circle's edge is smooth, not pixel-stepped. Its motion must stay smooth.

## Development notes

- Vite allows one dev server per checkout, so parallel work needs separate git worktrees (`git worktree add -b pm-NAME ../NAME postmortem`) on separate ports.
- Stopped background Vite servers can survive: kill the PID holding the port (`netstat -ano | grep :PORT`).
- Branch switches can leave a server serving stale code: restart it with `--force`.
- Experiments stay on their own branch until they've been reviewed.
