# The arcade room

You're building the arcade for the postmortem game in `postmortem/`. Before starting, read the README's pixel-art
rules and play through the cave, the coliseum and the fight pit (`?room=cave` etc.): they're the bar. Notice
what makes them feel alive (irregular shapes, light that comes from somewhere, small motion), not just what's
in them.

**Start with the place, not the props.** Decide who uses this room, what time of day it is, where the light
comes from, and what mood it should leave. Spend a few minutes looking at how pixel artists and game artists
build that kind of scene (top-down interiors, cozy or eerie scenes, lighting in pixel art), and note the
techniques you'll use. Every later choice should follow from this. If an object doesn't serve the place, leave
it out.

**Light does most of the work.** One strong key light (a window, a fire, a lamp) with a clear direction beats
an even wash. Let light fall off into darkness and use pools of it to lead the eye to what matters. Contrast
warm light against cool shadow. Props should take light as solid objects (tops lit, faces turned away darker,
shadows cast away from the source), not as flat stickers over a tinted overlay. The existing rooms' light
systems (`rooms/night.ts`, the workshop's `studio-light.ts`) show how.

**Place things the way people leave them.** Furniture goes against walls and into corners, in clusters that
overlap and vary in height, slightly askew, with clear paths worn between them. Avoid rows, even spacing and
objects floating alone mid-floor. Some clutter is good when it's quieter than the focal point; if it competes,
cut it. Wear and use (a rug kicked over, worn boards, a cup left out) say people live here.

**Motion should be small and earned.** Things that would move do: flames, plants in a draught, dust where a
beam catches it, an animal breathing. Keep it in whole pixels with eased timing, tie it to the light where you
can (dust visible only in the sun, swaying plants with swaying shadows), and keep it slow. A room where
everything wiggles is as dead as one where nothing does.

**Every object has to read at game zoom.** Silhouette first: if you can't tell what it is from its outline
and two or three values, redraw it or cut it. Check proportions against the player sprite. Odd-width props
are centred on a pixel.

**Your eyes are the test.** After every change, take a full screenshot (`node scripts/shot.mjs`) and zoomed,
unsmoothed crops of each area you touched (write a small crop-and-upscale script if there isn't one). Look at
them critically, as if someone else made them. List what reads wrong (doubled or clipped parts, things
overlapping walls, props that look like boxes, muddy values, lighting that cuts off), fix the worst first, and
reshoot to confirm each fix. Don't assume code produced what you meant. Expect several rounds, and be willing
to throw out a piece that isn't working rather than patch it.

**Gameplay still works.** Walk the room: blocked tiles match the props, every interactable has its own
standing tile and prompt, nothing hides the player where it shouldn't. Run `node scripts/art.mjs` and compare
its stray-pixel counts with the other rooms. Typecheck, and update the README's section for the room.

When you report back, say what you looked at, what you fixed, and what still bothers you.

## The arcade, specifically
- **What it is:** a room holding five old-school arcade cabinets, one for each minigame (Deep Mine, Hedge Garden, Dash Gauntlet, Mirror Hall, Tactics Table). E at a cabinet opens its card (the game's name and instructions, then Play, or the level buttons). The wiring already works on `pm-arcade`, on a placeholder room; you paint the real one. Read MINIGAMES.md's "The arcade" and "The scaffold" first.
- **It must feel alive and fun.** The cabinets especially: their screens, marquees and glow. The garage (`?room=mechanic`, `rooms/garage*.ts`) has good PC and server screens to learn from.
- **Cabinet screens** needn't show scores. They can relate to their game (a hint of its play in attract mode) or simply look good. Each cabinet should be recognizable as its game.
- **A scoreboard** somewhere in the arcade shows each game and its best (levels completed; the Deep Mine's deepest floor banked). Today it opens a panel on E (`ctx.arcade.scoreboard()`); make it a piece of the room worth walking to. Its numbers come from `ctx.arcade.scores()`.
- **The card panels** are the HUD kit's (`src/game/minigame/hud.ts`), in the games' flat style. That's fine as it is; your work is the room and the building.
- **Where it goes on the map:** you pick the spot. Read the README's "The world" and "Places", find land that is free and reachable on foot, and choose a spot that suits a place people would go to play. Place it last in `generateWorld` so nothing else moves. Paint its building outdoors at 40 px a tile, as the other buildings are, give it a door, and make walking out of the room land at that door. In your report, say where it is and why.
- **The README:** write the arcade's room section, and add the cabinets' cards to the principles as the one place instructions are allowed.

## Shared context (the same for all six agents)

You're working on the Pantheon postmortem. It is a small open-world retro RPG about how our team, Pantheon, won Cambridge Battlecode Autumn 2026 (1st of 831), built in `postmortem/` of this repo with Pixi v8, React and Vite. Five minigames are being finished for an arcade room inside it. Six agents work on them in parallel, each on its own branch: one per minigame, and one on the arcade room. You are one of them.

**Read first**
- `postmortem/README.md`: what the site is for, its principles (a retro game first, pixel art, no instruction text on screen, how to write the game's words), and how to run and check it.
- `postmortem/MINIGAMES.md`: every game and the user's decisions on it, what each game does now, the shared minigame interface, which files are shared and which belong to each game, this round's branches, worktrees and ports, and setup. Only the "Direction" notes and the arcade's decisions come from the user. The "What it does now" tables are earlier first guesses, which you may change.
- `AGENTS.md`. Read `cambc-rules.yaml` whenever your work depends on the game's rules.

**Your branch:** `pm-arcade-room` (worktree `.claude/worktrees/arcade-room` if you need one), port 5187, `?room=arcade`.
**Your files:** `src/game/rooms/arcade-layout.ts`, keeping its exports (`ARCADE`, `layArcade`, `paintArcade`); new files for the room's art and its building; the arcade's placement in `src/game/world.ts` (placed last); the README's arcade section and the principle about instructions; MINIGAMES.md's arcade sections. The arcade needs a door outdoors, which touches shared code (the door entity, and `Game.ts`'s line that says the arcade has no door yet, near `id === 'arcade'`). Make only the smallest change that does it, and list it in your report.

**Setup**
- **Remotes:** the work lives in the private repo `github.com/AlexT101/cambc-rpg`. Run `git remote -v` to see what it's called here: `origin` in a cloud session cloned from it, `rpg` in the main checkout. `github.com/AlexT101/cambc-autumn` is the public repo. Nothing from this work goes there.
- **Your branch:** fetch, then cut `pm-arcade-room` from `pm-arcade` on the private repo's remote: `git fetch <remote>`, then `git switch -c pm-arcade-room <remote>/pm-arcade`.
  - If this checkout is yours alone (a cloud session, or a fresh clone), work in it directly.
  - If you share a checkout with other agents, work in a worktree instead, from the repo root: `git worktree add -b pm-arcade-room .claude/worktrees/arcade-room <remote>/pm-arcade`. In its `postmortem/`, link `node_modules` to the main checkout's (Windows: PowerShell `New-Item -ItemType Junction`; elsewhere `ln -s`), and copy `public/assets` and `public/vendor` in from the main checkout. Never run `npm install` in a worktree.
- **Dependencies:** if `postmortem/node_modules` or `postmortem/public/assets` is missing, run `bash postmortem/scripts/setup-cloud.sh` (Linux). It installs the npm packages and cambc 5.0.1, extracts the visualiser's art into `public/`, and sets up a Chrome that renders WebGL without a GPU, for the screenshot scripts. Each step is skipped once done. If it can't find the art, ask the user.
- **Running the game:** `npx vite --port 5187 --strictPort` from `postmortem/`, then open `http://localhost:5187/?room=arcade`. If several servers share one `node_modules` and startup fails with `EPERM ... rmdir node_modules\.vite\deps`, another server is rebuilding Vite's cache: wait a few seconds and retry.
- **Stopping it:** kill your server by PID when you're done with it; closing the shell leaves it running. On Linux: `kill $(lsof -ti :5187)` (or `fuser -k 5187/tcp`). On Windows: `netstat -ano | grep :5187`, then `taskkill //F //PID <pid> //T`.

**Rules**
- Commit on your branch only. Never merge into `postmortem` or `pm-arcade`. Push only your own branch, and only to the private repo `github.com/AlexT101/cambc-rpg`, never to the public `cambc-autumn`; check `git remote -v` before any push. In a cloud session, pushing your branch there is how your work gets back. Otherwise, push only when the user asks.
- Touch only your own files. The shared files are `src/game/minigame/*`, `src/game/rooms/arcade.ts`, `src/game/rooms/index.ts`, `src/game/Game.ts` (outside a game's own section), `src/App.tsx` and `src/game/teleport.ts`. If you need a change in one, stop and ask the user, saying what you need and why. Five other branches will be merged with yours.
- In MINIGAMES.md, edit only your own section, and keep it up to date as things change. Leave the Status table alone.
- Ask the user before settling a design question that MINIGAMES.md and this prompt leave open. Tuning numbers within an agreed design is yours to decide.
- Everything you write stays inside the repo: scratch files in `postmortem/.tmp/`, screenshots in `postmortem/.shots/`. For tools that use the system temp folder, point TMP, TEMP and TMPDIR at `postmortem/.tmp/`.
- Words a player reads follow the README's "Writing the game's words". The team is Pantheon. Our internal bot names stay out of anything a player reads (except on the garage's robot heads), and teammates appear by username only. Ideas should be specific to our team and the game, not generic gamification. Instruction text on screen is allowed only on the cabinets' cards.
- Every game keeps a flat, simple arcade look. Build HUDs and overlays from the HUD kit (`src/game/minigame/hud.ts`), so the games line up.
- Levels and results go through the arcade (MINIGAMES.md, "The scaffold"): `info.levels` says how many levels a game has, `ctx.arcade.level()` is the level to lay out, and `ctx.arcade.win(lines)` marks it won and shows the win overlay with Next Level, Replay and Exit. Put a game's result (time, steps, medal) into `win(lines)`, and drop "R to play again" from its own banner.

**Checking your work**
- Typecheck with `npx tsc -b` in `postmortem/`.
- Look at what you made. `node scripts/shot.mjs "?room=arcade" .shots/<prefix> <steps...>` with `PORT=5187` takes screenshots (its steps are in the README). After each change, take a screenshot and zoomed crops of what you touched, and look at them critically, as if someone else made them. Don't assume the code drew what you meant.
- Run your game's checkers (named in MINIGAMES.md). Walk the arcade flow once: T, Arcade, your cabinet, its card, play, a win and a failure, and both overlays.

**When you report back:** say what changed and why, what you checked and how, what still bothers you, the questions you need the user to answer, and your branch's commits.
