# Minigames

Candidate minigame rooms for the postmortem, each built first as a quick playtest MVP to find out whether it's fun. None is merged into `postmortem` yet. Each MVP sits on its own branch, in its own worktree, with placeholder art.

This file records what each game is meant to be, what its MVP does today, and what playtesting has said. The numbers and rules under "The MVP" are the MVP's first guesses, not decisions: tune or replace them as playtesting calls for. Only the points under "Direction" come from the user.

## Status

| Game | Status | Branch | Commit | Worktree | Port | URL |
| --- | --- | --- | --- | --- | --- | --- |
| [Deep Mine](#deep-mine) | Preferred; keep developing | `pm-mine` | `420d18af` | `.claude/worktrees/mine` | 5186 | `?room=mine` |
| [Hedge Garden](#hedge-garden) | Keep; needs clearer bush indicators | `pm-hedge` | `b7878e64` | `.claude/worktrees/hedge` | 5183 | `?room=hedge` |
| [Dash Gauntlet](#dash-gauntlet) | MVP built, not yet judged | `pm-dash` | `875d36aa` | `.claude/worktrees/dash` | 5181 | `?room=dash` |
| [Mirror Hall](#mirror-hall) | MVP built, not yet judged | `pm-mirror` | `28b3b361` | `.claude/worktrees/mirror` | 5182 | `?room=mirror` |
| [Tactics Table](#tactics-table) | MVP built, not yet judged | `pm-tactics` | `bc22bdbb` | `.claude/worktrees/tactics` | 5185 | `?room=tactics` |
| [Monster Pit](#monster-pit-scrapped) | **Scrapped** (the Deep Mine was preferred) | `pm-pit` | `f7e49dd8` | `.claude/worktrees/pit` | 5184 | `?room=pit` |

Worktree paths are relative to the repo root. Every branch was cut from `postmortem` and has one commit on top of it; `git show <branch> --stat` lists its files.

## Working on an MVP

- **Running one:** from its worktree's `postmortem/`, run `npx vite --port <port> --strictPort` and open `http://localhost:<port>/<URL>`. Most MVPs are also in the T menu under Explore.
- **Ports:** each worktree has its own port (table above), so several can run at once. Vite allows one dev server per checkout.
- **Stopping a server:** stopping the shell that started it leaves vite running. Kill the process holding the port: `netstat -ano | grep :<port>`, then `taskkill //F //PID <pid> //T`.
- **Setup:**
  - `node_modules` in each worktree is a junction to the main checkout's (`New-Item -ItemType Junction` in PowerShell), so don't run `npm install` there.
  - `public/assets` and `public/vendor` are gitignored, so they were copied in from the main checkout. A new worktree needs the same.
- **Scratch scripts:** some MVPs' test bots and checkers sit in their worktree's `postmortem/.tmp/`. That folder is gitignored, so removing the worktree deletes them. Commit any you want to keep. The ones there now are named under each game.
- **Merging:** every MVP adds its own hooks to `Game.ts` and `rooms/index.ts` (the `RoomScene` interface), and most add a line to `teleport.ts`. The branches therefore conflict with each other in those files:
  - pm-dash and pm-hedge each add an `enter` hook.
  - pm-mine and pm-pit each lock champion select in `App.tsx` and each make monsters walk.

  When more than one game is kept, fold their hooks into one shared minigame interface rather than stacking them.
- **Art:** the MVPs use placeholder tiles and plain HTML panels and banners, some with instruction text. The site's principles ([README](README.md#principles)) still apply to a finished room, except where a game below is marked to keep a deliberately simple look.

## Deep Mine

A dungeon you go down floor by floor. Each floor has more and tougher monsters than the last. Clearing a floor opens the way down. Every 5 floors, clearing it also raises an altar, which saves the run's score and takes you back to the top. The choice is between cashing in now and pushing on for a bigger score. It isn't about the time banking takes or about banking safely.

**Direction (user):**
- Preferred over the Monster Pit.
- Consider awarding a random shard at the end of each floor, in place of a shop. Your champion then grows as you descend with no buying decisions.

**The MVP** (`rooms/mine.ts`; `Game.ts` makes the monsters walk; `App.tsx` locks C):

| Part | What it does now |
| --- | --- |
| Top floor | Floor 0, a small fixed room with the first ladder and a doorway back outdoors. |
| Floors | Each is a generated 20×14 room with pillars and holes, every tile reachable. |
| Monsters | The game's camps in packs, spawned away from the arrival point. A pack wakes when you come near or hit one of them, then walks at you and attacks at its real range. Monsters never fall asleep or come back. |
| Scaling | Monster count, mix (wolves first, then elks, then golems), health and damage all rise with depth. Constants are in `MINE` in `rooms/mine.ts`. |
| Ladder | Appears once every monster is dead. E or walking into it goes down and heals a share of health. Nothing else heals in the mine. |
| Altar | Appears beside the ladder on every 5th floor. E banks the run into the session's best and returns you to the top at full health. |
| Score | Gems at the camps' real payouts. |
| Death | Loses the run since the last altar and returns you to the top. |
| HUD | An HTML strip showing floor, run, best and the next altar's floor. |

**Known rough edges:**
- Monster attacks ignore line of sight, so pillars give no cover.
- Mine gems also go into the champion's normal gem count, so they power Prism and can be tributed outdoors.
- Teleporting out mid-run drops the run.
- A melee champion against a golem can drag: dodging every rock while the golem heals back.

**Scratch scripts** (`.tmp/`, need the dev server): `minebot.mjs [runs] [champion] [bankAt]` runs a test bot, and `minecheck.mjs` checks the rules.

## Hedge Garden

A stealth game. Sneak through a walled garden past patrolling guards, take a gem cache at the far end and get back out. Guards see with the game's shadowcast sight: walls and bushes block it, and a body that has stood in a bush cluster for a moment is hidden from outside it.

**Direction (user):**
- **Keep the simple look.** The flat, unrealistic style makes it feel like an arcade game. Consider keeping it that way rather than painting it in the site's usual style.
- **Bush indicators need work.**
  - The user would like bushes that a guard can't see into marked with a half-filled indicator over them, such as diagonal stripes.
  - Today the sight overlay simply leaves out bushes, and the bushes hidden behind them, wherever other bushes block the view. That gap reads as confusing rather than as "the guard can't see here".

**The MVP** (`rooms/hedge.ts`; `Game.ts` hooks: `RoomScene.stealth`, `enter`, `ctx.playerTile`, `ctx.respawn`):

| Part | What it does now |
| --- | --- |
| Player | Forced to Tavi, with no combat in the room. Leaving gives the previous champion back. |
| Garden | 30×20 tiles with four guards on fixed waypoint routes (sketched in the file). |
| Sight | Shadowcast at radius 4, not the game's 8 (which was never tried), drawn on the ground in each guard's colour. |
| Spotting | 0.4 s in sight fills a "!" and starts a chase. |
| Losing a chase | Out of sight, the guard searches where it last saw the player, then goes back to its route. |
| Catching | A chasing guard that gets adjacent catches the player, and the whole level resets. |
| The cache | Taking it opens a gate by the start and moves one guard onto the way you came in, so the way out differs. |
| Win | Back on the start pad with the cache. Shows the time and times spotted; R restarts. |

**Known rough edges:**
- A guard that hasn't noticed the player doesn't catch them, even when adjacent.
- Searches never step into bushes, and guards can overlap.
- The fixed zoom on the whole garden makes sprites small.
- A chasing guard's red overlay reads as brown over the green.
- C isn't blocked in the room.

**Scratch script:** `.tmp/hedge-check.mjs [catch|escape|full]`, run with `PORT=5183`.

## Dash Gauntlet

A time trial as Vendetta over floor islands and holes. The dash crosses holes but not walls. In this room it comes back only by breaking a gem cluster, after Vendetta's passive that a kill readies both her abilities. The rhythm is break, dash, break, dash, across the course.

**The MVP** (`rooms/dash.ts`; `Game.ts` holds the room's rules behind a `RoomScene.gauntlet` flag and an `enter` hook):

| Part | What it does now |
| --- | --- |
| Course | One 50×13 course, about 10 dashes on the intended route. |
| Clusters | Break in one hit and regrow after 3 s, so a mistake costs time rather than a restart. |
| Obstacles | A wall to dash round, a risky stepping-stone line against a longer safe one, and two landing pads of which only one lines up the next dash. |
| Timer | Runs from leaving the start pad to the goal pad. Shows the session's best and medal times. |
| Controls | Q dashes the way the keys point, or toward the pointer. R or Backspace restarts. |

**Known rough edges:**
- The risky line may be too forgiving with keyboard aim.
- The timer strip carries "R RESTART" instruction text.
- The fixed 0.75× view can clip the top and bottom rows.
- C still works in the room.
- There's no exit tile; you leave with T.

**Scratch scripts:** `.tmp/design.mjs` checks and solves the level, and `.tmp/run.mjs` is the scripted verification.

## Mirror Hall

A mirror puzzle with Cassi and Issac, after the maps' symmetry and "one pick, two bodies". WASD walks Cassi, and Issac takes the mirrored step. Walls stop each body on its own, which is how you change where they stand relative to each other. A hole kills both. Both standing on their own pads at once wins.

**The MVP** (`rooms/mirror.ts`, `mirror-rules.ts` for the move rules and search, `mirror-level.ts` for the level; `Game.ts` adds a `twin` hook):

| Part | What it does now |
| --- | --- |
| Level | One, with horizontal symmetry and a par of 18 steps that needs at least 3 wall-bumps. A search script found it, so the walls look arbitrary. |
| Moves | Diagonals mirror too. A blocked diagonal slides along the wall, as walking does outdoors. If the two bodies would land on the same tile or swap, neither moves. |
| Keys | R restarts and Z undoes. A step counter shows the par on winning. |
| Champion | Played as Cassi & Issac, restored on leaving. Attacks and C do nothing in the room. |

**Solver:** `node scripts/mirror-solve.ts` (committed) verifies the level and gives its par. `node scripts/mirror-solve.ts climb N SEED` searches for new layouts. It shares the room's rules through `mirror-rules.ts`.

**Known rough edges:**
- A body stopped by a wall doesn't visibly bump.
- There's no door; you reach it only by URL.

## Tactics Table

A turn-based tactics puzzle on a tabletop. Our champions are against theirs on a small board, under the game's real rules: turn order, ranges, stuns, dashes over holes, area spells and passives. The enemy plays a fixed AI.

Puzzles should put us at a disadvantage, for example outnumbered, and need a plan over several turns. They don't need a unique solution, but the solution shouldn't be trivial to find, and the obvious line should lose. One way to tune a puzzle is to lower our health until it's only just winnable. The engine should support any team sizes (2v3, 3v3 and so on).

**The MVP** (`tactics/rules.ts` is the rules engine, pure and separate from drawing; `tactics/puzzle.ts` holds the puzzle; `rooms/tactics.ts` is the room):

| Part | What it does now |
| --- | --- |
| Getting there | `?room=tactics`, then two steps north and E at the table. There's no door outdoors and no T-menu entry. |
| Board | Clicking a piece shows its reach. Green tiles walk, red-ringed foes can be attacked, and ground spells preview their 3×3. |
| Buttons | End Turn, Undo (within the turn), Restart, Leave. |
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
- Walking out of the room's exit lands at the outdoor spawn.

## Monster Pit (scrapped)

Wave survival in an arena, with a shop between waves selling the game's shards and emblems. Scrapped because the Deep Mine was preferred. Its idea of growing the champion survives there as a random shard per floor (see [Deep Mine](#deep-mine)).

The MVP stays on `pm-pit` (`rooms/monsterpit.ts`) for reference, since a later Deep Mine could reuse parts of it:
- the shard and emblem stats, built from the yaml's growth values;
- damage in the game's units, scaled by shards;
- monsters that attack only with line of sight, so pillars give cover.
