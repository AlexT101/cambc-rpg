# Hedge Garden

You're finishing the Hedge Garden, one of the arcade's five minigames: a stealth game as Tavi through a walled garden past patrolling guards, to a gem cache and back out. Read its section in MINIGAMES.md first.

## Your task
1. **The sight overlay, as the user decided.** Draw every tile within each guard's sight radius. Tiles the guard can see are solid. Tiles it can't see, because a wall or bush blocks the shadowcast or because it can't see into a bush, are diagonal stripes. Use the guard's own color, keep it readable where two guards' sight overlaps and over bushes, and put the stripes on the art-pixel grid. This replaces today's gaps, which the user found confusing.
2. **The bug the user reported:** moving within a bush sometimes triggers a guard. First reproduce it with a script (`window.game` exposes the room; see how `scripts/minigames/hedge-check.mjs` drives it), then find the cause, then fix it. Check these leads, but don't take them as conclusions:
   - Hiding takes `BUSH_HIDE` (2 s) standing in one bush cluster. The real game hides a body at once.
   - The shadowcast may count the opaque bush tiles it looks into as seen.
   - Check how cluster membership is worked out as the player moves between bush tiles.

   If the fix changes a rule the player can see (for example, hiding at once), ask the user first.
3. **One new level** (level 2): set `info.levels`, lay it out from `ctx.arcade.level()`, and report the result through `ctx.arcade.win(lines)`. It should play differently from level 1, not just be bigger.
4. **The rough edges** in MINIGAMES.md, where the fix is clear:
   - A guard doesn't catch an unalerted player standing next to it.
   - Searches never step into bushes, and guards overlap.
   - The sprites are small at the fixed zoom.
   - The chase color reads as brown over the green.
5. **The card's text:** a pass over `info.intro`, which the scaffold wrote quickly. It is the only place instructions are allowed.

Keep the flat, simple look; the user likes its arcade feel. Rerun `scripts/minigames/hedge-check.mjs` (with `PORT=5183`) after your changes, and extend it for the new level and the bug.

## Shared context (the same for all six agents)

You're working on the Pantheon postmortem. It is a small open-world retro RPG about how our team, Pantheon, won Cambridge Battlecode Autumn 2026 (1st of 831), built in `postmortem/` of this repo with Pixi v8, React and Vite. Five minigames are being finished for an arcade room inside it. Six agents work on them in parallel, each on its own branch: one per minigame, and one on the arcade room. You are one of them.

**Read first**
- `postmortem/README.md`: what the site is for, its principles (a retro game first, pixel art, no instruction text on screen, how to write the game's words), and how to run and check it.
- `postmortem/MINIGAMES.md`: every game and the user's decisions on it, what each game does now, the shared minigame interface, which files are shared and which belong to each game, this round's branches, worktrees and ports, and setup. Only the "Direction" notes and the arcade's decisions come from the user. The "What it does now" tables are earlier first guesses, which you may change.
- `AGENTS.md`. Read `cambc-rules.yaml` whenever your work depends on the game's rules.

**Your branch:** `pm-hedge-2`, worktree `.claude/worktrees/hedge-2`, port 5183, `?room=hedge`.
**Your files:** `src/game/rooms/hedge.ts`; `scripts/minigames/hedge-check.mjs`; new files of your own.

**Setup**
- Your base is `pm-arcade` on the private remote `rpg`. Run `git fetch rpg`, then, from the repo root, `git worktree add -b pm-hedge-2 .claude/worktrees/hedge-2 rpg/pm-arcade`.
- In your worktree's `postmortem/`, make `node_modules` a junction to the main checkout's `postmortem/node_modules` (PowerShell: `New-Item -ItemType Junction`), and copy `public/assets` and `public/vendor` in from the main checkout's `postmortem/public/`. Never run `npm install` in a worktree. If the main checkout doesn't have them yet, ask the user (it needs `npm install` and `npm run extract` there once).
- Run the game with `npx vite --port 5183 --strictPort` from your worktree's `postmortem/`, and open `http://localhost:5183/?room=hedge`. The worktrees share one Vite cache through the junction. If startup fails with `EPERM ... rmdir node_modules\.vite\deps`, another agent's server is rebuilding it: wait a few seconds and retry.
- When you're done with a server, kill it by PID (`netstat -ano | grep :5183`, then `taskkill //F //PID <pid> //T`). Closing the shell leaves it running.

**Rules**
- Commit on your branch only. Never merge into `postmortem` or `pm-arcade`. Don't push unless the user asks. If they do, push only your branch, and only to `rpg`, never to `origin`: `origin` is public, and the postmortem stays private.
- Touch only your own files. The shared files are `src/game/minigame/*`, `src/game/rooms/arcade.ts`, `src/game/rooms/index.ts`, `src/game/Game.ts` (outside a game's own section), `src/App.tsx` and `src/game/teleport.ts`. If you need a change in one, stop and ask the user, saying what you need and why. Five other branches will be merged with yours.
- In MINIGAMES.md, edit only your own section, and keep it up to date as things change. Leave the Status table alone.
- Ask the user before settling a design question that MINIGAMES.md and this prompt leave open. Tuning numbers within an agreed design is yours to decide.
- Everything you write stays inside the repo: scratch files in your worktree's `postmortem/.tmp/`, screenshots in `postmortem/.shots/`. For tools that use the system temp folder, point TMP, TEMP and TMPDIR at `postmortem/.tmp/`.
- Words a player reads follow the README's "Writing the game's words". The team is Pantheon. Our internal bot names stay out of anything a player reads (except on the garage's robot heads), and teammates appear by username only. Ideas should be specific to our team and the game, not generic gamification. Instruction text on screen is allowed only on the cabinets' cards.
- Every game keeps a flat, simple arcade look. Build HUDs and overlays from the HUD kit (`src/game/minigame/hud.ts`), so the games line up.
- Levels and results go through the arcade (MINIGAMES.md, "The scaffold"): `info.levels` says how many levels a game has, `ctx.arcade.level()` is the level to lay out, and `ctx.arcade.win(lines)` marks it won and shows the win overlay with Next Level, Replay and Exit. Put a game's result (time, steps, medal) into `win(lines)`, and drop "R to play again" from its own banner.

**Checking your work**
- Typecheck with `npx tsc -b` in `postmortem/`.
- Look at what you made. `node scripts/shot.mjs "?room=hedge" .shots/<prefix> <steps...>` with `PORT=5183` takes screenshots (its steps are in the README). After each change, take a screenshot and zoomed crops of what you touched, and look at them critically, as if someone else made them. Don't assume the code drew what you meant.
- Run your game's checkers (named in MINIGAMES.md). Walk the arcade flow once: T, Arcade, your cabinet, its card, play, a win and a failure, and both overlays.

**When you report back:** say what changed and why, what you checked and how, what still bothers you, the questions you need the user to answer, and your branch's commits.
