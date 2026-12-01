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

**The HUD kit** (`src/game/minigame/hud.ts`, `hud.css`): one flat style for every game. One font (Silkscreen), one palette (`INK`), one panel (a dark fill, a light border, a hard shadow). It has the status strip (`Strip`), the result banner (`Banner`) and the overlays (`overlay`), which the arcade uses for the game over, the win, the exit, the cards and the scoreboard. A disabled button (a locked level) is dimmed and skipped. The overlays take every key while up: arrows or WASD move between buttons, E, Enter or Space presses one, Escape cancels. Each game's HTML strip and banners are ported onto it with the same content. The win overlay now comes 1.2 s after each game's own win banner, and a banner is hidden while any overlay is up; each game should move its result (time, steps) into `win(lines)` and drop its banner's "R to play again". The Mirror Hall's step counter and banner, and the Tactics Table's VICTORY banner, were Pixi text and are now the kit's.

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
- **Decided:** each run starts bare. Banking at an altar, like dying, leaves the shards behind.
- **Decided:** the run's gems power Prism's Focus inside the mine. They never reach the purse outdoors or the islands' altar.
- **Decided:** a floor's shard is one of the Monster, Jungle and Power families' Strength, Health or Focus shards (9 kinds, each as likely). Five alike combine into the emblem, as in the game.
- **Decided** (scaffold): the scoreboard counts the deepest floor banked at an altar, and leaving from the top floor doesn't ask.

**Now** (`rooms/mine.ts`; `Game.ts`'s descent section makes the monsters walk and holds the mine's hooks; C works only at the top):

| Part | What it does now |
| --- | --- |
| Top floor | Floor 0, a small fixed room with the first ladder and a doorway back outdoors. |
| Floors | Each is a generated 20×14 room with pillars and holes, every tile reachable. |
| Monsters | The game's camps in packs, spawned away from the arrival point. A pack wakes when you come near or hit one of them, then walks at you (round pillars, holes and the clusters) until it has you in range and in sight. It attacks at its real range, only what it can see: walls block sight, holes don't, by the game's shadowcast. Monsters never fall asleep, heal or come back. |
| Sight | The room has `sight`: the player, too, can target only what it sees, so pillars are cover both ways. Area spells still hit unseen monsters, as in the game. |
| Damage | In the game's units. A champion's blow deals its Strength (or its spell's multiple of Focus) times `MINE.dealt` off the camp's real health times the floor's `hp`. A camp's blow deals its real Strength times the floor's `dmg` off the champion's grown max health. |
| Shards | Clearing a floor gives one random shard ([Direction](#deep-mine)). A shard adds the champion's growth in its stat (`GROWTH`, from `cambc-rules.yaml`), both bodies' for Cassi & Issac. An emblem gives five shards' stats (Power's six) and its passive: Monster +15% damage to camps, Jungle −30% damage from camps. A Health shard raises max health only, as bought off spawn in the game. Ryth's passive counts the grown health. |
| Prism | The run's gems add 1.5 Focus each, as carried gems do in the game. |
| Scaling | Monster count, mix (wolves first, then elks, then golems), health and damage all rise with depth. The numbers are in `MINE` in `rooms/mine.ts`. |
| Ladder | Appears once every monster is dead. E or walking into it goes down and heals a share of max health. Nothing else heals in the mine. |
| Altar | Appears beside the ladder on every 5th floor. E banks the floor into the session's best and returns you to the top at full health, bare. |
| Gems | The packs' real payouts, the run's own: shown, and Prism's Focus, never added to the champion's gems or gold. |
| Death | Loses the run. The game-over overlay reads "Died on Floor N", with the gems and shards lost; Restart goes back to the top, the banked best kept. |
| HUD | The kit's strip (floor, the run's gems, the deepest floor banked, the next altar; a cleared floor names its shard) and a panel of the kit's style at the top left: the champion's Strength, Health and Focus with what shards (and Prism's gems) added, the shards by family and stat (the newest lit for a few seconds), and any emblem with its passive. |
| Scoreboard | Floors: the deepest floor banked at an altar in the session. |
| Leaving | From the top floor at once; below it, after the exit confirmation. |

**Balance** (`mine-bot.mjs`, never banking, so each run shows how far it gets). A floor's harm to the champion grows about as its monster count squared (more monsters, hitting for longer), while shards add linearly. The first curve (health and damage +0.05 a floor, budget 3 + 1.6 a floor) therefore hit a cliff: floors 1–5 cost almost nothing, and most runs died on floors 6–8, even arriving at full health. The numbers now start a little harder and grow slower (`MINE` in `rooms/mine.ts`): elks and golems cost 5 and 9 points, and the ladder heals 35%. With them, 20 runs per champion, this share of the runs that pushed on from each altar cleared the next five floors:

| Champion | From floor 5 to 10 | From floor 10 to 15 |
| --- | --- | --- |
| Vendetta | 60% | 17% |
| Stellar | 45% | 11% |
| Tavi | 85% | 24% |
| Marcella | 100% | 25% |
| Willow | 95% | 95% |
| Prism | 100% | 90% |

For most champions, pushing on from floor 5 is a fair bet and from floor 10 a real gamble. The bot fights in the open, so a player using pillars for cover should do better. Prism and Willow are far too strong (see below). Ryth's and Varg's runs printed no summary, and one of Marcella's 20 runs stalled; neither is looked into yet.

**Known rough edges:**
- Leaving mid-run drops the run.
- The bot fights in the open: it doesn't use pillars for cover, which a player can now do, so its numbers are a floor on how far a player gets.
- Prism gains much more from the mine than anyone else: the run's gems keep adding Focus as she goes deeper (often over 1,000 gems, +1,500 Focus, by floor 20).
- Willow clears 10 to 15 nearly every time in the bot's runs. Why isn't checked yet.
- Dying in any minigame clears the gems the champion carried in from outdoors (`Game.die`, shared). Not changed here.

**Scripts** (`scripts/minigames/`, need the dev server, `PORT`, default 5186): `mine-bot.mjs [runs] [champion] [bankAt]` plays runs with a test bot and prints each floor's survivors and, from each altar, the share of runs that pushed on and cleared the next five floors (`TUNE='{...}'` tries other `MINE` values for the session). `mine-check.mjs` checks the rules: the ladder, the shard per floor, the gems kept out of the champion's own, banking bare, death, the shards' stats and blows, the Monster emblem, line of sight, and no healing back.

## Hedge Garden

A stealth game. Sneak through a walled garden past patrolling guards, take a gem cache and get back out. Guards see with the game's shadowcast sight: walls and bushes block it, and nobody sees into a bush from outside it, so a body in a bush is hidden at once.

**Direction (user):**
- **Keep the simple look.** The flat, unrealistic style makes it feel like an arcade game. Consider keeping it that way rather than painting it in the site's usual style.
- **Sight overlay, decided:** draw every tile within a guard's sight radius. Tiles the guard can see are solid; tiles it can't see (blocked by shadowcasting, or a bush it can't see into) are diagonal stripes. This replaces the gaps the MVP left, which read as confusing rather than as "the guard can't see here".
- **Bug reported:** moving within a bush sometimes triggers a guard. Fixed (below).
- **Decided (second round):**
  - **Hiding is at once,** as in the game: a guard outside a bush never sees into it. This replaced the MVP's 2 s in one bush cluster before a body was hidden.
  - **Level 2 is about wards:** the game's wards, each its guard's, standing still and seeing all round.
  - **The camera** follows Tavi at a closer zoom rather than showing the whole garden.

**The bug, and its cause:** two things together. Hiding took 2 s in one bush cluster, and until then a guard saw Tavi on any bush tile its shadowcast reached. The shadowcast also counted the near edge of a bush (the opaque tiles it ran into) as seen, but not the tiles behind it. So stepping from a back tile of a bush to a front one, in those 2 s, put her in sight. The checker's `bush` scenario reproduces it on the old code (spotted twice and caught within a second of walking round a bush beside a guard) and passes on the new. Cluster membership was not at fault: the player's tile changes as a step starts, so a step within one cluster never left it. The shared `bushCluster` did cache a world's clusters forever, which a second level laid in the same world would have broken, so the room labels its own clusters per level.

**The game** (`rooms/hedge.ts`, on the shared interface):

| Part | What it does now |
| --- | --- |
| Player | Forced to Tavi, with no combat in the room. Leaving gives the previous champion back. |
| Levels | Two, laid in the room's one 30×20 world from `ctx.arcade.level()`. Each level is an ascii map with its guards in `LEVELS`. |
| Sight | A guard sees the shadowcast square of radius 4 (not the game's 8, which was never tried). A guard or ward on a bush sees that whole bush within its square. |
| Overlay | Each guard's square (and its ward's) in its colour: solid where it sees, diagonal stripes on the art-pixel grid where it doesn't, and an art pixel's edge where the square ends. Each guard's stripes are offset, so two guards' interleave where they overlap. A chasing guard's turns red (`0xff1a4a`, which stays red over the green). |
| Spotting | 0.4 s in sight fills a "!" and starts a chase. A guard that sees Tavi next to it catches her at once, chasing or not. |
| Losing a chase | Out of sight, the guard searches where it last saw her. If it saw her step into a bush, it steps in after her, and from inside it sees that bush. Then it goes back to its route. |
| Guards | Never share a tile. Patrols keep out of bushes; chases and searches walk into them. |
| Wards (level 2) | The start island's ward (`wardFigure` in `ward.ts`), its orb in its guard's colour. Each belongs to a guard and stands still, seeing radius 3 (the game's 6 to a champion's 8). A guard sees through its own ward, so a ward that spots Tavi sends its guard from wherever it is. |
| Catching | After a beat, the game-over overlay reads "Caught!"; Restart starts the level again. |
| The cache | Taking it opens a gate. Level 1 moves its middle guard onto the way in. Level 2's north guard walks to the cache's corner and places its ward there (from within 2 tiles, replacing the old one, as in the game). |
| Win | Back on the start pad with the gems. A banner, then the win overlay with the time, the times spotted, and the session's best for the level. |
| Camera | Follows Tavi at zoom 0.8, held inside the garden. |
| HUD | The kit's strip: level, gems, time, times spotted; Tavi's state (unseen, seen, spotted, hidden, caught) and the try. |

**Level 1** is the MVP's garden, unchanged: bush stepping stones on the west lawn, a corridor guard, a guard round the cache's block, a bush run and the south strip.

**Level 2** (start south-east, gems north-east; two guards, each with a ward):

```
##############################
#................"".....#....#
#........""......"".....#..G.#      north band: its guard walks past two bushes
#........""..................#
#............................#
#.#..###################.....#
#.#..###################.#...#      west column: the ward stands in the bush, so it hides nothing;
#.#""###################.#"".#      the lane behind the hedge (x 1) is its blind side
#.#""###################.#"".#
#.#..###################.#...#      east column: the way out once the gate opens
#....###################.....#
#.#######################==###
#............................#
#.......""...................#      the bush where you wait while the south guard turns
#.......""...................#
#..........#####.............#      the south ward stands over this bar; the lane under it is blind to it
#""..................""......#
#""..................""....SS#
#..........................SS#
##############################
```

- **In:** under the south ward's bar behind its guard, into the bush past the bar while the guard turns, up the lane behind the west hedge, then bush to bush along the north band behind its guard.
- **Out:** taking the gems opens the east gate, and the north guard walks over to ward the cache's corner. Get down the east column before the ward lands, wait in its bush for the south guard to go west, then out through the gate to the pad.

**Known rough edges:**
- Level 1 is gentler than before, since hiding is at once: the checker's bot now wins it in 33 s unseen (61.7 s and spotted once with the 2 s hide). Kept: it's the first level, and level 2 is the harder one.
- Frame rate, measured in the cloud session's Chrome (4 vCPUs, no GPU, so WebGL is drawn in software): 14.5 fps with the overlay and 16.7 without at 1440×900, about 46 and 52 at 720×450, and 60 either way at 360×225. The limit is drawing pixels on the CPU, which any GPU takes over. The game's own script is cheap: the room's update takes about 0.25 ms a frame, and the overlay adds about 0.2 ms to Pixi's 1.1–1.6 ms of draw setup, well inside 60 fps. A laptop whose browser falls back to software drawing (`chrome://gpu` not saying "WebGL: Hardware accelerated") would be slow with or without the overlay.

**Script:** `scripts/minigames/hedge-check.mjs [scenario...]`, run with `PORT=5183`. Scenarios: `catch`, `escape` and `full` (level 1's whole run); `bush` (the reported bug); `probe` (a chaser steps into the bush it saw Tavi enter); `adjacent` (an unalerted guard catches); `ward` (a ward on a bush sees into it and sends its guard); `full2` (level 2's whole run, with the ward re-placed). The full runs also count guards sharing a tile and bush tiles seen from outside, both 0.

## Dash Gauntlet

A time trial as Vendetta over floor islands and holes. The dash crosses holes but not walls. In this room it comes back only by breaking a gem cluster, after Vendetta's passive that a kill readies both her abilities. The rhythm is break, dash, break, dash, across the course.

**Direction (user):**
- Kept; one new level.
- **Decided: falling.** A dash lands exactly where it is aimed, and one aimed at a hole drops Vendetta in, which fails the run. The user approved the small opt-in change to the dash in `Game.ts` this needs (below).

**The game** (`rooms/dash.ts` is the room; `rooms/dash-levels.ts` holds the courses, shared with the checker; `Game.ts` runs the clusters and the falling dash through the interface's `breakables`):

| Part | What it does now |
| --- | --- |
| Levels | Two (`DASH_LEVELS`), all laid in the room's one world, one band each with 16 rows of void between them. `start()` places Vendetta in the band of `arcade.level()`, and the view frames only that band. |
| Level 1, the rhythm | 50×13. A wall to dash round, a risky line of stepping stones against a longer safe walk, and two landing pads of which only one lines up the next dash. The stones are now diagonal and straight hops, so they can be dashed with the keys alone, and 4–6 of the 8 keyed aims from each one fall. The risky line saves about 2 s on the solver's route (15.3 s against 17.4 s), so gold needs it. |
| Level 2, clusters in the way | 44×10. Clusters stand in the path rather than at the gaps. The start island's cluster is behind the start pad, so its dash is carried to the gap. A cluster plugs a one-tile causeway: breaking it opens the way and readies a dash, which the next island, with no cluster of its own, needs for its far gap. Then a slalom of stones in the void, a pedestal on each diagonal of each stone. A diagonal dash's path has only one middle tile, so only the pedestal on the way to the next stone opens its lane. The straight lane between them leads to a hole. Level 1 never needs either the carry or the choice. |
| Dash | Lands exactly on the tile aimed at: two tiles the held way, or the clicked tile, pulled in along the line to the dash's reach. Over a hole, Vendetta sinks and, a second later, the game-over overlay reads "Fell!" with the time. Aimed at a wall, a cluster or a tile no path reaches, it fails and stays ready. |
| Walking | The room's `step`: a held diagonal toward a hole stays put rather than sliding along the edge, and a straight step waits 70 ms after a fresh walking key for a second key that makes it a diagonal. Without these, holding W+D at an edge walked north first and the dash left from the wrong tile. |
| Clusters | Break in one hit and regrow after 3 s. A live cluster blocks a dash's path. |
| Clock | Runs from leaving the start pad (for anything but the exit) to the goal pad. The strip shows time, the level's best and its medal times. A win reports the medal, the time and the best through `arcade.win`. Medals: level 1 16/24/40 s, level 2 13/19/32 s. The solver's route takes 14.3 s and 19.4 s on level 1 and 11.8 s and 15.3 s on level 2 when each hit and dash waits 250 ms and 500 ms. |
| View | Fits the level's rows, from a head's height over the top row to the cliff under the bottom one, between the strip and the ability bar (fixed pixel sizes, so on a short window it zooms out further). At most 0.8×, so level 2 still shows what's ahead. Checked at 1280×720, 1440×900 and 1920×1080. |
| Exit tile | A dark slab with a chevron, west of each start pad. On the pad nothing is at stake, so it leaves at once. Mid-run it asks first. |
| Keys | Q dashes. R or Backspace restarts. The card says so, and the strip no longer does. |

**The shared change** (approved): `minigame/types.ts` adds `breakables.fall`; `Game.dash` honours it (the exact landing, and `sinking` for the body: it shrinks toward its feet and fades over 0.5 s, with no shadow over the hole), and `startMinigame`/`endMinigame` stand it up again. Nothing changes for a room without `fall`.

**Known rough edges:**
- Each level's view frames its own rows, so the two levels are drawn at different scales (0.71× and 0.8× at 1440×900).
- A keyed dash needs the direction held before Q. Pressing Q before the second key of a diagonal aims straight, which over the stones is a fall.
- Best times are kept per level for the session, in the room. The scoreboard counts levels won, not times.

**Scripts** (`scripts/minigames/`):
- `dash-design.mjs [LEVEL]` checks each course: every walking area has a cluster in reach, the fastest route keyed and with the pointer, the share of keyed aims that fall at each dash on the route, and no stuck state either way. It writes `.tmp/route-<level>.json`.
- `dash-run.mjs [LEVEL]` (`PORT=5181`, `DELAY=ms` for a human pace) plays that route through the room to the win overlay. On level 1 it first checks the rules: the spent dash, a break readying it, exact landing, the wall, regrowth, R, a fall to the game-over overlay and Restart, and the exit tile.

## Mirror Hall

A mirror puzzle with Cassi and Issac, after the maps' symmetry and "one pick, two bodies". WASD walks Cassi, and Issac takes the mirrored step. Walls stop each body on its own, which is how you change where they stand relative to each other. A hole kills both. Both standing on their own pads at once wins.

**Direction (user):** kept; one new level, then three more (five in all). Cassi needn't start under level 2's pillar.

**Now** (`rooms/mirror.ts` the room, `mirror-rules.ts` the move rules and search, `mirror-level.ts` the levels; `Game.ts`'s `stepTwins` runs the steps through the interface's `step` and draws the bump):

| Part | What it does now |
| --- | --- |
| Levels | Five, 14×10 each, laid out at each start from `ctx.arcade.level()` (the world's tiles and the floor's painting both). |
| Level 1 | Horizontal symmetry, par 18, at least 3 wall-bumps. A search found it, so its walls look arbitrary. |
| Level 2, the crossing | A hall mirrored about the seam, split by a wall with one doorway, with a trench of holes on each side. The one flaw in the mirror is a pillar at the foot of Cassi's trench; she starts a step down and to the left of it, not under it, so the first key a player tries doesn't give it away. The twins start as reflections, and each pad is in the far corner on the other's side. While they mirror each other they meet in the doorway and jam it, and every wall stops both at once, so only the pillar can put them out of step: from beside it, D holds Cassi against it while Issac steps on, and a second D drops Issac in a hole. Out of step, they pass the doorway in turn, and the corners bring them back in step. Par 18, at least 5 wall-bumps. Walking Cassi straight to her pad jams the doorway; walking Issac straight to his drops Cassi. The holes were placed by a search that kept them mirrored, from a hand-drawn layout. |
| Level 3, the V | Holes ring the floor, so the outer walls are out of reach. The twins start on each other's side, two columns out of step, with each pad in a top corner on its own side; a mirrored V of walls and holes stands between them. They cross in the middle, each arm of the V holding one twin while the other walks on. Par 16, at least 4 wall-bumps; every bump on the par line stops a body outright (none is a slide). Walking either twin straight to its pad drops the other. |
| Level 4, one step from home | Ringed by holes. Each twin starts beside its pad, both pads to their right, the twins two columns out of step: D puts Cassi home and walks Issac away, and A, toward Issac's pad, drops Cassi off the edge. Three mirrored pairs of pillars, with a bar of holes between the top pair, are all that can stop them. Par 19, at least 8 wall-bumps. |
| Level 5, the copy | A wall down the seam and the same winding corridor on each side, copied, not mirrored, so where one corridor runs right the other runs left under the same key. One twin waits at a corridor's end while the other walks on, and a diagonal can move one along while the other climbs. Par 18. No holes. |
| How the new levels were made | Levels 3 and 4 came from a search over structured layouts (a ring of holes, mirrored pillars and holes, the twins out of step), level 5 from carved mazes copied to both halves; each was picked by eye, and preferred where few par-length wins exist and the par line's bumps are straight stops rather than slides. |
| Moves | Diagonals mirror too. A blocked diagonal slides along the wall, as walking does outdoors. If the two bodies would land on the same tile or swap, neither moves. |
| Bump | A body a wall stops leans into it and springs back, on whole sprite pixels (6 straight, 4 a side on a diagonal), eased in over the step's first 40% and eased out over the rest, while the other body hops. A slide doesn't bump. A step neither body takes (both stopped, or a collision) shows nothing. |
| Keys | R restarts and Z undoes, only during play: a fall or a win stands. |
| Falling | A hole drops both: the room flashes red, and the hole's dark closes over the body that fell (drawn by the room, as Game eases champions' alpha back to 1 while play is held). After a beat, the game-over overlay reads "Fell!". |
| Result | The strip shows the level and the steps. A win makes both glow gold, then the win overlay reads "Both home in N steps", "On par (P)" in gold or "K over par (P)", and the session's best for the level when this win wasn't it. Par is the solver's fewest steps, found on the level's first win. |
| Card | Five lines: the walking, what a wall does, the fall, which pad is whose (purple for Cassi, orange for Issac: nothing else on screen says so), and Z and R. |
| Champion | Played as Cassi & Issac, restored on leaving. Attacks and C do nothing in the room. |
| Way in | Only the arcade's cabinet (or `?room=mirror`); no door, by decision. |

**Solver:** `node scripts/mirror-solve.ts [N]` checks every level (or level N): par, the keys for it and the wall-bumps along it, the fewest bumps over any win, the number of par-length wins, and what a careless walk does. `node scripts/mirror-solve.ts file PATH` checks a layout in a text file, for designing one. `node scripts/mirror-solve.ts climb N SEED [LEVEL]` searches for layouts from a level. It shares the room's rules through `mirror-rules.ts`.

**Checker:** `PORT=5182 node scripts/minigames/mirror-check.mjs [SHOTS]` walks the arcade flow (T, Arcade, the cabinet's card with every level but the first locked, Level 1) and plays each level's par line to a win and its overlay, Next Level between them. Then, on the last level with a hole a straight walk reaches (level 4; the copy has none), entered from the card, it checks a fall and the game-over overlay, Restart, Z and a win over par with the best shown, and Exit to the cabinet, whose card then has every level open. Last, Level 1 from the card lays level 1 out again. Screenshots go to `.shots/mirror-check-*`.

**Known rough edges:**
- The art is placeholder: flat tiles, and pads told apart only by colour.
- Now and then, after entering from the arcade, a few dark pixels show above Issac's ears. It comes and goes between runs, and shows with this branch's changes stashed too, so it isn't the hall's.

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
