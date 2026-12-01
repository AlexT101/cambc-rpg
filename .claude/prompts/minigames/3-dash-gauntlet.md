# Dash Gauntlet

You're finishing the Dash Gauntlet, one of the arcade's five minigames: a time trial as Vendetta over islands and holes, where the dash comes back only by breaking a gem cluster (break, dash, break, dash). Read its section in MINIGAMES.md first.

## Your task
1. **One new level** (level 2): set `info.levels`, lay it out from `ctx.arcade.level()`, and report the time and medal through `ctx.arcade.win(lines)`. It should ask for something level 1 doesn't, not just more of the same. Check it with `scripts/minigames/dash-design.mjs`, which solves the course and checks that every reachable state can still reach the goal (extend it to take a level), and play the solved route through the room with `scripts/minigames/dash-run.mjs` (`PORT=5181`).
2. **The rough edges** in MINIGAMES.md:
   - The risky line may be too forgiving with keyboard aim.
   - The strip carries "R RESTART" instruction text.
   - The fixed 0.75× view can clip the top and bottom rows.
   - There's no exit tile.
3. **The card's text:** a pass over `info.intro`, which the scaffold wrote quickly. It is the only place instructions are allowed.

## Ask the user before deciding
- The gauntlet has no way to fail, so its game-over overlay never shows. Whether it should be able to fail (falling into a hole, a time limit, or nothing) is open.

## Shared context (the same for all six agents)

You're working on the Pantheon postmortem. It is a small open-world retro RPG about how our team, Pantheon, won Cambridge Battlecode Autumn 2026 (1st of 831), built in `postmortem/` of this repo with Pixi v8, React and Vite. Five minigames are being finished for an arcade room inside it. Six agents work on them in parallel, each on its own branch: one per minigame, and one on the arcade room. You are one of them.

**Read first**
- `postmortem/README.md`: what the site is for, its principles (a retro game first, pixel art, no instruction text on screen, how to write the game's words), and how to run and check it.
- `postmortem/MINIGAMES.md`: every game and the user's decisions on it, what each game does now, the shared minigame interface, which files are shared and which belong to each game, this round's branches, worktrees and ports, and setup. Only the "Direction" notes and the arcade's decisions come from the user. The "What it does now" tables are earlier first guesses, which you may change.
- `AGENTS.md`. Read `cambc-rules.yaml` whenever your work depends on the game's rules.

**Your branch:** `pm-dash-2`, worktree `.claude/worktrees/dash-2`, port 5181, `?room=dash`.
**Your files:** `src/game/rooms/dash.ts`; `scripts/minigames/dash-*.mjs`; new files of your own.

**Setup**
- Your base is `pm-arcade` on the private remote `rpg`. Run `git fetch rpg`, then, from the repo root, `git worktree add -b pm-dash-2 .claude/worktrees/dash-2 rpg/pm-arcade`.
- In your worktree's `postmortem/`, make `node_modules` a junction to the main checkout's `postmortem/node_modules` (PowerShell: `New-Item -ItemType Junction`), and copy `public/assets` and `public/vendor` in from the main checkout's `postmortem/public/`. Never run `npm install` in a worktree. If the main checkout doesn't have them yet, ask the user (it needs `npm install` and `npm run extract` there once).
- Run the game with `npx vite --port 5181 --strictPort` from your worktree's `postmortem/`, and open `http://localhost:5181/?room=dash`. The worktrees share one Vite cache through the junction. If startup fails with `EPERM ... rmdir node_modules\.vite\deps`, another agent's server is rebuilding it: wait a few seconds and retry.
- When you're done with a server, kill it by PID (`netstat -ano | grep :5181`, then `taskkill //F //PID <pid> //T`). Closing the shell leaves it running.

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
- Look at what you made. `node scripts/shot.mjs "?room=dash" .shots/<prefix> <steps...>` with `PORT=5181` takes screenshots (its steps are in the README). After each change, take a screenshot and zoomed crops of what you touched, and look at them critically, as if someone else made them. Don't assume the code drew what you meant.
- Run your game's checkers (named in MINIGAMES.md). Walk the arcade flow once: T, Arcade, your cabinet, its card, play, a win and a failure, and both overlays.

**When you report back:** say what changed and why, what you checked and how, what still bothers you, the questions you need the user to answer, and your branch's commits.
