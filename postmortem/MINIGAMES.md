# Minigames

Minigame rooms for the postmortem, each built first as a quick playtest MVP to find out whether it's fun. Five are kept, to be played from cabinets in an arcade room ([The arcade](#the-arcade)). None is merged into `postmortem` yet. Each MVP sits on its own branch, in its own worktree, with placeholder art. All five are merged together on `pm-arcade`, with one shared minigame interface and a stub arcade ([The scaffold](#the-scaffold-pm-arcade)); further work on the games starts from there.

This file records what each game is meant to be, what its MVP does today, and what playtesting has said. The numbers and rules under "The MVP" are the MVP's first guesses, not decisions: tune or replace them as playtesting calls for. Only the points under "Direction" come from the user.

## Status

| Game | Status | Branch | Commit | Worktree | Port | URL |
| --- | --- | --- | --- | --- | --- | --- |
| [Deep Mine](#deep-mine) | Kept; in development | `pm-mine` | `420d18af` | `.claude/worktrees/mine` | 5186 | `?room=mine` |
| [Hedge Garden](#hedge-garden) | Kept; in development | `pm-hedge` | `b7878e64` | `.claude/worktrees/hedge` | 5183 | `?room=hedge` |
| [Dash Gauntlet](#dash-gauntlet) | Kept; in development | `pm-dash` | `875d36aa` | `.claude/worktrees/dash` | 5181 | `?room=dash` |
| [Mirror Hall](#mirror-hall) | Kept; in development | `pm-mirror` | `28b3b361` | `.claude/worktrees/mirror` | 5182 | `?room=mirror` |
| [Tactics Table](#tactics-table) | Kept; in development | `pm-tactics` | `bc22bdbb` | `.claude/worktrees/tactics` | 5185 | `?room=tactics` |
| [The arcade](#the-scaffold-pm-arcade) | Scaffold: the five MVPs merged, the shared interface, a stub room | `pm-arcade` | `9cdd5747` | `.claude/worktrees/arcade` | 5187 | `?room=arcade` |
| [Monster Pit](#monster-pit-scrapped) | **Scrapped** (the Deep Mine was preferred) | `pm-pit` | `f7e49dd8` | `.claude/worktrees/pit` | 5184 | `?room=pit` |

Worktree paths are relative to the repo root. Every MVP branch was cut from `postmortem` and has one commit on top of it; `git show <branch> --stat` lists its files. `pm-arcade` was cut from `postmortem` at `3e1190f8`, merges the five MVP branches, and adds one commit on top. The MVP branches themselves are unchanged.

## The arcade

**Direction (user):**
- All five games are kept and get one agent each.
- **An arcade room** holds five old-school arcade cabinets, one per game. Inspecting a cabinet shows the game's name and instructions up front, then plays it. The room and its cabinets should feel alive and fun; the garage's PCs and server are a reference for screens.
- **Where it goes:** the arcade's agent picks the spot on the map.
- **A scoreboard** somewhere in the arcade shows each game and its best score. The cabinets' screens therefore needn't show scores: they can relate to their game or simply look good.
- **What the scoreboard ranks:** levels completed, for now (the games will have several levels). For the Deep Mine, whose floors are generated, it is the deepest floor banked at an altar.
- **Moving between levels:** a win offers Next Level. The cabinet's card lists the levels, and each is unlocked once the one before is won, so any level reached can be replayed.
- **Dying in a game** shows a game-over overlay with red text and a button to restart. It also keeps an Exit button.
- **Leaving mid-game** shows an "Exit minigame?" overlay with a confirm button, so nobody leaves by accident. Where nothing is at stake (the Deep Mine's top floor), it leaves without asking.
- **T in a game** means "leave to the arcade" (asking mid-game) and never opens the teleport menu.
- **For testing,** the arcade is in the T menu.
- **Look:** every game keeps a flat, simple arcade look rather than the site's painted style (this was first decided for the Hedge Garden).
- **Levels:** one new level for each game for now (the Deep Mine's floors are generated). More levels come after all the games are finished.

**The room (`pm-arcade-room`):** a late-night arcade lit by a neon temple over the high-score board and by its cabinets' screens. The README's [Rooms](README.md#rooms) describes it.
- **Where:** its house stands in the heartland at the head of the path up from the start, east of the museum, its door facing down the path (door at 86,82, doorstep 88,85). It is the first door the walk north comes to, on open ground with no camp near it. Walking out of the room, or the T menu's Arcade, lands at the doorstep.
- **Cabinets:** a small hall with only our five: the Deep Mine, the Hedge Garden and the Dash Gauntlet in a row across the back, the Mirror Hall and the Tactics Table (a cocktail cabinet you sit at) in a row nearer the door, under the gaps, with floor between them all (the user's choice). The scoreboard hangs over the counter on the north wall. Each screen plays a loop of its game: the mine's shaft scrolling past ledges, a guard's sight sweeping the garden, a dash over the void, two mirrored figures stepping, the tactics board's turns.
- **Scoreboard:** over the counter, a board of bulbs showing each game's mark and its count, read from `ctx.arcade.scores()`.

**Still to do:** the cards' intro and instruction lines were written by the scaffold and need a pass (each game's own `info`). The README's "no instruction text" principle now names the cards as an exception.

## The scaffold (`pm-arcade`)

**The shared interface** (`src/game/minigame/types.ts`): a game's room sets `RoomScene.minigame`, and Game and the arcade do the rest the same way for every game.
- **Champion:** `champion` is the champion the game is played as. Leaving gives the one before back. Without it, the player keeps its own.
- **C and combat:** `combat` turns attacks, spells and the ability bar on. C works only where `canChoose()` says; by default, only in a game that forces no champion.
- **Start and restart:** `start(again)` lays the level from its beginning and shows the game's HUD. Game calls it on entry and on every restart, after making the bodies whole and the abilities ready. It may return where the player (and Issac) stand.
- **Failure:** the game calls `ctx.arcade.fail(text, detail)`. Dying in a fight calls it for the game (the mine adds its own words in `died()`). The game-over overlay shows the text in red, with Restart and Exit. The world's death screen and the respawn at the spawn are never used in a game.
- **Leaving:** Escape, an exit tile or T mid-game shows "Exit minigame?" with Exit and Keep Playing, unless the game's `atStake()` says nothing would be lost. After `ctx.arcade.win()`, or from the game-over overlay, the player leaves at once. Leaving lands in the arcade, on the tile in front of the game's cabinet, also when the game was entered by URL.
- **Levels:** `info.levels` says how many levels a game has (1 if unset). `ctx.arcade.level()` is the level to lay out (from 0), read in `start()`. The card lists the levels, locked ones dimmed. Level n unlocks once level n − 1 is won this session.
- **Results:** `ctx.arcade.win(lines)` marks the current level won. After 1.2 s the win overlay shows the lines, with Next Level (if there is one), Replay and Exit. The scoreboard counts each game's levels won this session, in memory. A game without levels (the Deep Mine) reports its own count with `ctx.arcade.progress(n)`.
- **Clock:** while play is held (an overlay, a menu, dialogue), a game's room isn't updated, and the `time` it gets stops too.
- **Keys:** `key(k, repeat)` takes a game's own keys first (R restarts through `ctx.arcade.restart()`; the Mirror Hall's Z undoes).
- **Room-wide mechanics:** three optional fields run in Game, each used by one game: `step`/`landed` (the Mirror Hall's mirrored walking), `breakables` (the Dash Gauntlet's one-hit clusters and spent dash) and `descent` (the Deep Mine's floors and chasing monsters).
- **The card:** each game's room file exports `info` (id, title, intro lines, the scoreboard's unit and the number of levels). `minigame/games.ts` lists them in the cabinets' order.

**The HUD kit** (`src/game/minigame/hud.ts`, `hud.css`): one flat style for every game. One font (Silkscreen), one palette (`INK`), one panel (a dark fill, a light border, a hard shadow). It has the status strip (`Strip`), the result banner (`Banner`) and the overlays (`overlay`), which the arcade uses for the game over, the win, the exit, the cards and the scoreboard. A disabled button (a locked level) is dimmed and skipped. The overlays take every key while up: arrows or WASD move between buttons, E, Enter or Space presses one, Escape cancels. Each game's HTML strip and banners are ported onto it with the same content. The win overlay now comes 1.2 s after each game's own win banner and covers it; each game should move its result (time, steps) into `win(lines)` and drop its banner's "R to play again". The Mirror Hall's step counter and banner, and the Tactics Table's VICTORY banner, were Pixi text and are now the kit's.

**The arcade room:** `?room=arcade`, its door outdoors, and "Arcade" in the T menu under Explore. The games' own T-menu entries are gone.
- Five cabinets in two rows, three and two, and a scoreboard on the north wall, each with the tile south of it to stand on. E at a cabinet opens the game's card (title, instructions, Play, Back). Play goes into the game. E at the scoreboard lists each game and its best levels completed.
- Its door is in the heartland, east of the museum (`world.ts` places it last). The gap in its south wall leads out to that door.
- `rooms/arcade-layout.ts` holds where everything stands (`ARCADE`), the light and the motion; `rooms/arcade-art.ts`, `arcade-props.ts`, `arcade-screens.ts` and `arcade-light.ts` paint it, and `rooms/arcadehouse.ts` paints its house. `rooms/arcade.ts` only wires the cabinets and the scoreboard.

**Shared files, not to change without asking:** `minigame/types.ts`, `minigame/arcade.ts`, `minigame/hud.ts`, `minigame/hud.css`, `minigame/games.ts`, `rooms/arcade.ts`, `rooms/index.ts`, `Game.ts`, `App.tsx` and `teleport.ts`. Exceptions in `Game.ts`: the Deep Mine's section ("a descent") belongs to the mine, and `stepTwins`/`placeTwins` to the Mirror Hall.

**Each game's own files:** the mine's `rooms/mine.ts`; the garden's `rooms/hedge.ts`; the gauntlet's `rooms/dash.ts`; the hall's `rooms/mirror.ts`, `mirror-rules.ts`, `mirror-level.ts` and `scripts/mirror-solve.ts`; the table's `rooms/tactics.ts`, `tactics/` and `scripts/tactics-*`. The arcade's look is `rooms/arcade-layout.ts`.

**Checked on 5187:** each game loads by URL. The whole flow was walked: T, Arcade, E at a cabinet, the card, Play, death, the game-over overlay, Restart, Escape, "Exit minigame?", Exit, back at the cabinet, the scoreboard. The hedge, mine and dash checkers (`scripts/minigames/`) all pass. The Mirror Hall's solution plays to a win with par 18. Both solvers print the same results as before. The tactics replay wins its winning line and loses its greedy line.

## Working on an MVP

- **Running one:** from its worktree's `postmortem/`, run `npx vite --port <port> --strictPort` and open `http://localhost:<port>/<URL>`. Most MVPs are also in the T menu under Explore.
- **Ports:** each worktree has its own port (table above), so several can run at once. Vite allows one dev server per checkout.
- **Starting several:** start them one at a time, waiting for each to print "ready". The worktrees share one `node_modules/.vite` through the junction, and each branch's changed config makes its server rebuild that cache on startup. Five started at once raced on it, and one failed with `EPERM ... rmdir node_modules\.vite\deps`; restarting it alone worked, and the servers already running still loaded their rooms afterwards.
- **Stopping a server:** stopping the shell that started it leaves vite running. Kill the process holding the port: `netstat -ano | grep :<port>`, then `taskkill //F //PID <pid> //T`.
- **Setup:**
  - The main checkout's `postmortem/` needs `npm install` and `npm run extract` once (the extract copies the visualiser's art from the local cambc install into the gitignored `public/assets` and `public/vendor`).
  - Make `node_modules` in each worktree's `postmortem/` a junction to the main checkout's (`New-Item -ItemType Junction` in PowerShell), so don't run `npm install` there.
  - Copy `public/assets` and `public/vendor` into each new worktree from the main checkout.
  - On a Linux machine of its own (a Claude Code cloud session), `bash postmortem/scripts/setup-cloud.sh` does all of it: the npm packages, cambc 5.0.1, the art extracted into `public/`, and a Chrome that renders WebGL without a GPU (a wrapper at `/opt/google/chrome/chrome` adding SwiftShader's flags, since most scripts launch Chrome with Windows GPU flags). Each step is skipped once done.
- **Scratch scripts:** anything scratch goes in the worktree's `postmortem/.tmp/`, which is gitignored, so removing the worktree deletes it. Commit any script worth keeping, under `scripts/`.
- **Merging:** the five MVPs are merged on `pm-arcade`. Their per-game hooks in `Game.ts`, `rooms/index.ts`, `App.tsx` and `teleport.ts` are gone, folded into the shared interface ([The scaffold](#the-scaffold-pm-arcade)). New work on a game should touch only that game's own files. A change a game needs in a shared file is asked for first, so the branches don't conflict again.
- **The next round's branches,** each cut from `pm-arcade` (`git worktree add -b BRANCH .claude/worktrees/NAME pm-arcade`, from the repo root), so the MVP branches stay intact:

  | Work | Branch | Worktree | Port |
  | --- | --- | --- | --- |
  | Deep Mine | `pm-mine-2` | `.claude/worktrees/mine-2` | 5186 |
  | Hedge Garden | `pm-hedge-2` | `.claude/worktrees/hedge-2` | 5183 |
  | Dash Gauntlet | `pm-dash-2` | `.claude/worktrees/dash-2` | 5181 |
  | Mirror Hall | `pm-mirror-2` | `.claude/worktrees/mirror-2` | 5182 |
  | Tactics Table | `pm-tactics-2` | `.claude/worktrees/tactics-2` | 5185 |
  | The arcade room | `pm-arcade-room` | `.claude/worktrees/arcade-room` | 5187 |

- **This file while the branches run in parallel:** each branch edits only its own game's section (the arcade room's: [The arcade](#the-arcade) and the arcade stub's paragraph), so the branches merge cleanly. The Status table is updated when the branches are merged.
- **Checkers:** `scripts/minigames/` holds the MVPs' checkers, adapted to the scaffold, each taking `PORT`: `hedge-check.mjs`, `mine-check.mjs`, `dash-design.mjs` (solves the course and writes `.tmp/route.json`) and `dash-run.mjs` (plays that route). `mine-bot.mjs` predates the scaffold and calls `respawn()`, which is gone, so it needs adapting before use.
- **Art:** the MVPs use placeholder tiles and plain HTML panels and banners, some with instruction text. The site's principles ([README](README.md#principles)) still apply to a finished room, except where a game below is marked to keep a deliberately simple look.

## Deep Mine

A dungeon you go down floor by floor. Each floor has more and tougher monsters than the last. Clearing a floor opens the way down. Every 5 floors, clearing it also raises an altar, which saves the run's score and takes you back to the top. The choice is between cashing in now and pushing on for a bigger score. It isn't about the time banking takes or about banking safely.

**Direction (user):**
- Preferred over the Monster Pit.
- Consider awarding a random shard at the end of each floor, in place of a shop. Your champion then grows as you descend with no buying decisions.
- **Decided:** clearing a floor (every monster on it beaten) awards a random shard. Show the champion's buffs and shards somewhere.

**The MVP** (`rooms/mine.ts`; `Game.ts`'s descent section makes the monsters walk; C works only at the top):

| Part | What it does now |
| --- | --- |
| Top floor | Floor 0, a small fixed room with the first ladder and a doorway back outdoors. |
| Floors | Each is a generated 20×14 room with pillars and holes, every tile reachable. |
| Monsters | The game's camps in packs, spawned away from the arrival point. A pack wakes when you come near or hit one of them, then walks at you and attacks at its real range. Monsters never fall asleep or come back. |
| Scaling | Monster count, mix (wolves first, then elks, then golems), health and damage all rise with depth. Constants are in `MINE` in `rooms/mine.ts`. |
| Ladder | Appears once every monster is dead. E or walking into it goes down and heals a share of health. Nothing else heals in the mine. |
| Altar | Appears beside the ladder on every 5th floor. E banks the run into the session's best and returns you to the top at full health. |
| Score | Gems at the camps' real payouts. |
| Death | Loses the run since the last altar. The game-over overlay reads "Died on Floor N"; Restart goes back to the top, the banked best kept. |
| HUD | The kit's strip, showing floor, run, best and the next altar's floor. |
| Scoreboard | Floors: the deepest floor banked at an altar in the session. |
| Leaving | From the top floor at once; below it, after the exit confirmation. |

**Known rough edges:**
- Monster attacks ignore line of sight, so pillars give no cover.
- Mine gems also go into the champion's normal gem count, so they power Prism and can be tributed outdoors.
- Leaving mid-run drops the run.
- A melee champion against a golem can drag: dodging every rock while the golem heals back.

**Scripts** (`scripts/minigames/`, need the dev server): `mine-bot.mjs [runs] [champion] [bankAt]` runs a test bot (it needs adapting to the scaffold first), and `mine-check.mjs` checks the rules.

## Hedge Garden

A stealth game. Sneak through a walled garden past patrolling guards, take a gem cache at the far end and get back out. Guards see with the game's shadowcast sight: walls and bushes block it, and a body that has stood in a bush cluster for a moment is hidden from outside it.

**Direction (user):**
- **Keep the simple look.** The flat, unrealistic style makes it feel like an arcade game. Consider keeping it that way rather than painting it in the site's usual style.
- **Sight overlay, decided:** draw every tile within a guard's sight radius. Tiles the guard can see are solid; tiles it can't see (blocked by shadowcasting, or a bush it can't see into) are diagonal stripes. This replaces the gaps described below.
- **Bug reported:** moving within a bush sometimes triggers a guard.
- **Bush indicators need work.**
  - The user would like bushes that a guard can't see into marked with a half-filled indicator over them, such as diagonal stripes.
  - Today the sight overlay simply leaves out bushes, and the bushes hidden behind them, wherever other bushes block the view. That gap reads as confusing rather than as "the guard can't see here".

**The MVP** (`rooms/hedge.ts`, on the shared interface):

| Part | What it does now |
| --- | --- |
| Player | Forced to Tavi, with no combat in the room. Leaving gives the previous champion back. |
| Garden | 30×20 tiles with four guards on fixed waypoint routes (sketched in the file). |
| Sight | Shadowcast at radius 4, not the game's 8 (which was never tried), drawn on the ground in each guard's colour. |
| Spotting | 0.4 s in sight fills a "!" and starts a chase. |
| Losing a chase | Out of sight, the guard searches where it last saw the player, then goes back to its route. |
| Catching | A chasing guard that gets adjacent catches the player. After a beat, the game-over overlay reads "Caught!"; Restart resets the whole level. |
| The cache | Taking it opens a gate by the start and moves one guard onto the way you came in, so the way out differs. |
| Win | Back on the start pad with the cache. A banner shows the time and times spotted, then the win overlay. One level completed. |

**Known rough edges:**
- A guard that hasn't noticed the player doesn't catch them, even when adjacent.
- Searches never step into bushes, and guards can overlap.
- The fixed zoom on the whole garden makes sprites small.
- A chasing guard's red overlay reads as brown over the green.

**Script:** `scripts/minigames/hedge-check.mjs [catch|escape|full]`, run with `PORT=5183`.

## Dash Gauntlet

A time trial as Vendetta over floor islands and holes. The dash crosses holes but not walls. In this room it comes back only by breaking a gem cluster, after Vendetta's passive that a kill readies both her abilities. The rhythm is break, dash, break, dash, across the course.

**Direction (user):** kept; one new level.

**The MVP** (`rooms/dash.ts`; `Game.ts` runs its clusters through the interface's `breakables`):

| Part | What it does now |
| --- | --- |
| Course | One 50×13 course, about 10 dashes on the intended route. |
| Clusters | Break in one hit and regrow after 3 s, so a mistake costs time rather than a restart. |
| Obstacles | A wall to dash round, a risky stepping-stone line against a longer safe one, and two landing pads of which only one lines up the next dash. |
| Timer | Runs from leaving the start pad to the goal pad. Shows the session's best and medal times. Reaching the goal is one level completed. |
| Controls | Q dashes the way the keys point, or toward the pointer. R or Backspace restarts. |

**Known rough edges:**
- The risky line may be too forgiving with keyboard aim.
- The timer strip carries "R RESTART" instruction text.
- The fixed 0.75× view can clip the top and bottom rows.
- There's no exit tile; you leave with Escape or T.
- There is no way to fail, so it never shows the game-over overlay.

**Scripts:** `scripts/minigames/dash-design.mjs` checks and solves the level, and `scripts/minigames/dash-run.mjs` plays its route through the room (`PORT=5181`).

## Mirror Hall

A mirror puzzle with Cassi and Issac, after the maps' symmetry and "one pick, two bodies". WASD walks Cassi, and Issac takes the mirrored step. Walls stop each body on its own, which is how you change where they stand relative to each other. A hole kills both. Both standing on their own pads at once wins.

**Direction (user):** kept; one new level.

**The MVP** (`rooms/mirror.ts`, `mirror-rules.ts` for the move rules and search, `mirror-level.ts` for the level; `Game.ts` runs the steps through the interface's `step`):

| Part | What it does now |
| --- | --- |
| Level | One, with horizontal symmetry and a par of 18 steps that needs at least 3 wall-bumps. A search script found it, so the walls look arbitrary. |
| Moves | Diagonals mirror too. A blocked diagonal slides along the wall, as walking does outdoors. If the two bodies would land on the same tile or swap, neither moves. |
| Keys | R restarts and Z undoes. A step counter shows the par on winning. |
| Falling | A hole drops both, and after a beat the game-over overlay reads "Fell!". |
| Champion | Played as Cassi & Issac, restored on leaving. Attacks and C do nothing in the room. |

**Solver:** `node scripts/mirror-solve.ts` (committed) verifies the level and gives its par. `node scripts/mirror-solve.ts climb N SEED` searches for new layouts. It shares the room's rules through `mirror-rules.ts`.

**Known rough edges:**
- A body stopped by a wall doesn't visibly bump.
- Its only way in is the arcade (or the URL).

## Tactics Table

A turn-based tactics puzzle on a tabletop. Our champions are against theirs on a small board, under the game's real rules: turn order, ranges, stuns, dashes over holes, area spells and passives. The enemy plays a fixed AI.

Puzzles should put us at a disadvantage, for example outnumbered, and need a plan over several turns. They don't need a unique solution, but the solution shouldn't be trivial to find, and the obvious line should lose. One way to tune a puzzle is to lower our health until it's only just winnable. The engine should support any team sizes (2v3, 3v3 and so on).

**Direction (user):**
- **A room like the other games,** not a table inside a room. The actions sit in the HUD, which should look good.
- **More intuitive controls.** No Undo button, only Reset.
- **The turn count as a budget:** "3 turns left" or similar, not "turn 1 / 3".
- **Action icons,** as in the ability bar.
- **A turn-order indicator,** so the player knows who moves in what order.
- **The enemy is our bot:** our final bot's fight code (`bots/finals/src/combat/`) compiled to WASM, as the war room's `draft.wasm` is, not the whole bot. Turn priorities are off: the order is fixed.

**The MVP** (`tactics/rules.ts` is the rules engine, pure and separate from drawing; `tactics/puzzle.ts` holds the puzzle; `rooms/tactics.ts` is the room):

| Part | What it does now |
| --- | --- |
| Getting there | The arcade's cabinet or `?room=tactics`, then two steps north and E at the table. |
| Board | Clicking a piece shows its reach. Green tiles walk, red-ringed foes can be attacked, and ground spells preview their 3×3. |
| Buttons | End Turn, Undo (within the turn), Restart (the arcade's restart), Leave Table. |
| Result | A win shows the kit's VICTORY banner, then the win overlay, and is one level completed. A loss shows the game-over overlay, "Defeat". |
| Information | Hovering a piece or an ability shows its stats, health and passive. Health is shown as numbers, which the rest of the site avoids, because a tactics puzzle needs them to plan. |
| Enemy turns | Play out one action at a time, with floating damage and a log. |
| Enemy AI | Deterministic and one turn deep: it scores every way its turn can end and takes the best. |

**The puzzle, "The Twins":** 2v3 over 3 rounds, and we start.

```
  . . . c . . .      upper case: ours (V Vendetta, P Prism)
  . . . . . . .      lower case: theirs (c Cassi, i Issac, v Varg)
  O O O . O O O      O: hole
  . . i . v . .
  . . V . . . .
  . . . . P . .
```

| Side | Champion | Health |
| --- | --- | --- |
| Ours | Vendetta | 325/900 |
| Ours | Prism | 250/700 |
| Theirs | Cassi | 200/600 |
| Theirs | Issac | 500/900 |
| Theirs | Varg | 250/1000 |

The intended idea is three things together:
- kill Varg in round 1, before he can shield;
- ignore Issac, who dies with Cassi;
- dash Vendetta over the hole to Cassi, and keep Prism's stun bolt to finish her.

**Solver:** `node scripts/tactics-solve.ts` (about 3 s; committed) searches our options against the AI.
- **Results:**
  - The puzzle is winnable in 3 rounds at fewest.
  - 7 of 105 distinct first moves can still win, and 10 of 3,081 first-round plans win.
  - Hit-nearest, hit-weakest, rush-Cassi, and our side played by the enemy's AI all lose.
- **Difficulty dial:** Vendetta's health. At 300, 2 of 105 first moves win; at 350, 14 do.
- **Browser replay:** `LINE=.tmp/line.json node scripts/tactics-solve.ts && PORT=5185 node scripts/tactics-replay.mjs .tmp/line.json` replays a line through the real board.

**Rules simplified or open:**
- **No vision:** everything is visible, and walls block only movement.
- **Turn order:** within a team, champions act in the puzzle's fixed order. There are no priorities, and the player can't choose the order.
- **Exclusive spells (open question):** "excludes walking" is read as forbidding only walking, so a ranged champion may basic-attack and also cast an exclusive spell in one turn. The winning line uses this: Prism attacks, then casts. It hasn't been checked against the engine, whose ranged rule says an attack spends the walk too. Settle it (with a probe under `tools/probes/` if needed) before building more puzzles.
- **Cooldowns:** 8 rounds, so in a 3-round puzzle each ability is used once, except Vendetta's, which a kill readies.
- **Left out:** spawns, gold, items, camps and kill rewards.
- **Untested passives:** Ren's, Heart of Ruin's and Marcella's are implemented but not used by this puzzle.

**Known rough edges:**
- The art is placeholder, and Varg's sprite overflows its cell.
- The AI doesn't know the round limit, so in the last round Cassi sometimes walks when she could act. The winning line doesn't depend on that.
- The first E has no intro lines.
- Walking out of the room's exit asks to leave, then lands at the arcade.

## Monster Pit (scrapped)

Wave survival in an arena, with a shop between waves selling the game's shards and emblems. Scrapped because the Deep Mine was preferred. Its idea of growing the champion survives there as a random shard per floor (see [Deep Mine](#deep-mine)).

The MVP stays on `pm-pit` (`rooms/monsterpit.ts`) for reference, since a later Deep Mine could reuse parts of it:
- the shard and emblem stats, built from the yaml's growth values;
- damage in the game's units, scaled by shards;
- monsters that attack only with line of sight, so pillars give cover.
