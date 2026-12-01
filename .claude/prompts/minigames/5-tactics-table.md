# Tactics Table

You're finishing the Tactics Table, one of the arcade's five minigames: a turn-based tactics puzzle where our champions face theirs on a small board, under the game's real rules. Read its section in MINIGAMES.md first, including the user's direction.

## Your task
1. **Rework the room and its controls, as the user directed:**
   - It's a game room like the other four, not a table inside a room: Play from the cabinet puts the player straight at the board.
   - The actions sit in the HUD, and it should look good (HUD kit style; flat and clean).
   - The controls should be more intuitive. No Undo button, only Reset (the arcade's restart).
   - The turn count reads as a budget: "3 turns left" or similar, not "turn 1 / 3".
   - Show action icons, as the ability bar does (`src/App.tsx` draws them from the ability atlas, `ABILITY_ATLAS`).
   - Add a turn-order indicator, so the player knows who moves in what order, with whoever moves now picked out.
2. **The enemy is our bot.** It should be played by our final bot's fight code (`bots/finals/src/combat/`) compiled to WebAssembly, as the war room's `table/draft.wasm` is (`scripts/build-draft.mjs`, `scripts/draft/shim.cc`; cambc's wasi-sdk is in its install). Use the fight code only, not the whole bot. Turn priorities are off, so the order is fixed.
   - Before building everything, find out what the fight code needs from the SDK (`sdk/cpp/cambc.h`) and from the rest of the bot (`model/`, `plan.h` and so on), and how big the shim would be. If it can't be cut loose cleanly, stop and ask the user with what you found.
   - Keep `tactics/rules.ts` as the rules engine. The bot replaces only the enemy's choices.
   - Where the bot's decisions depend on things the board leaves out (vision, gold, items, camps, spawns), say what you assumed.
3. **Settle the exclusive-spells question** in MINIGAMES.md before re-solving: whether a ranged champion may basic-attack and also cast an exclusive spell in one turn. Check it against the engine (cambc 5.0.1), with a probe under `tools/probes/` if needed.
4. **Re-solve "The Twins" against the bot** with `scripts/tactics-solve.ts`, keeping the solver usable (it will call the WASM). Retune it, for example by Vendetta's health, so that it stays hard but winnable and the obvious line loses. Report the solver's numbers.
5. **One new level:** a second puzzle (`info.levels`, `ctx.arcade.level()`), solved and tuned the same way. The engine should take any team sizes.
6. **The rough edges** in MINIGAMES.md: Varg's sprite overflows its cell, and the first E has no intro lines.
7. **The card's text:** a pass over `info.intro`, which the scaffold wrote quickly. It is the only place instructions are allowed.

Health stays shown as numbers here, since a tactics puzzle needs them to plan.

## Shared context (the same for all six agents)

You're working on the Pantheon postmortem. It is a small open-world retro RPG about how our team, Pantheon, won Cambridge Battlecode Autumn 2026 (1st of 831), built in `postmortem/` of this repo with Pixi v8, React and Vite. Five minigames are being finished for an arcade room inside it. Six agents work on them in parallel, each on its own branch: one per minigame, and one on the arcade room. You are one of them.

**Read first**
- `postmortem/README.md`: what the site is for, its principles (a retro game first, pixel art, no instruction text on screen, how to write the game's words), and how to run and check it.
- `postmortem/MINIGAMES.md`: every game and the user's decisions on it, what each game does now, the shared minigame interface, which files are shared and which belong to each game, this round's branches, worktrees and ports, and setup. Only the "Direction" notes and the arcade's decisions come from the user. The "What it does now" tables are earlier first guesses, which you may change.
- `AGENTS.md`. Read `cambc-rules.yaml` whenever your work depends on the game's rules.

**Your branch:** `pm-tactics-2`, worktree `.claude/worktrees/tactics-2`, port 5185, `?room=tactics`.
**Your files:** `src/game/rooms/tactics.ts`; `src/game/tactics/`; `scripts/tactics-*`; the fight WASM and its build script and shim (new files of your own, such as `tactics/fight.wasm`, `scripts/build-fight.mjs`, `scripts/fight/`); probes under `tools/probes/`.

**Setup**
- Your base is `pm-arcade` on the private remote `rpg`. Run `git fetch rpg`, then, from the repo root, `git worktree add -b pm-tactics-2 .claude/worktrees/tactics-2 rpg/pm-arcade`.
- In your worktree's `postmortem/`, make `node_modules` a junction to the main checkout's `postmortem/node_modules` (PowerShell: `New-Item -ItemType Junction`), and copy `public/assets` and `public/vendor` in from the main checkout's `postmortem/public/`. Never run `npm install` in a worktree. If the main checkout doesn't have them yet, ask the user (it needs `npm install` and `npm run extract` there once).
- Run the game with `npx vite --port 5185 --strictPort` from your worktree's `postmortem/`, and open `http://localhost:5185/?room=tactics`. The worktrees share one Vite cache through the junction. If startup fails with `EPERM ... rmdir node_modules\.vite\deps`, another agent's server is rebuilding it: wait a few seconds and retry.
- When you're done with a server, kill it by PID (`netstat -ano | grep :5185`, then `taskkill //F //PID <pid> //T`). Closing the shell leaves it running.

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
- Look at what you made. `node scripts/shot.mjs "?room=tactics" .shots/<prefix> <steps...>` with `PORT=5185` takes screenshots (its steps are in the README). After each change, take a screenshot and zoomed crops of what you touched, and look at them critically, as if someone else made them. Don't assume the code drew what you meant.
- Run your game's checkers (named in MINIGAMES.md). Walk the arcade flow once: T, Arcade, your cabinet, its card, play, a win and a failure, and both overlays.

**When you report back:** say what changed and why, what you checked and how, what still bothers you, the questions you need the user to answer, and your branch's commits.
