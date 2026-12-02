# Minigames

Minigame rooms for the postmortem, each built first as a quick playtest MVP to find out whether it's fun. Five are kept, played from cabinets in an arcade room ([The arcade](#the-arcade)). None is merged into `postmortem` yet. Everything lives on `pm-arcade`: the five MVPs merged behind one shared minigame interface ([The scaffold](#the-scaffold-pm-arcade)), then a second round on each game and the arcade room, one agent each, squashed to one commit per agent.

This file records what each game is meant to be, what its MVP does today, and what playtesting has said. The numbers and rules under "The MVP" are the MVP's first guesses, not decisions: tune or replace them as playtesting calls for. Only the points under "Direction" come from the user.

## Status

All five games and the arcade room run from one checkout of `pm-arcade` (worktree `.claude/worktrees/arcade`, port 5187). Each game is also reached by URL.

| Game | Status | Levels | Second round (on `pm-arcade`) | Agent's branch | MVP branch | URL |
| --- | --- | --- | --- | --- | --- | --- |
| [The arcade](#the-arcade) | The room, its house and door, the scoreboard | | `903540d4` | `pm-arcade-room` | (scaffold `9cdd5747`) | `?room=arcade` |
| [Deep Mine](#deep-mine) | Kept; second round done | generated | `cb72704b` | `pm-mine-2` | `pm-mine` | `?room=mine` |
| [Hedge Garden](#hedge-garden) | Kept; second round done | 5 | `d713ead7` | `pm-hedge-2` | `pm-hedge` | `?room=hedge` |
| [Dash Gauntlet](#dash-gauntlet) | Kept; second round done | 5 | `61441a27` | `pm-dash-2` | `pm-dash` | `?room=dash` |
| [Mirror Hall](#mirror-hall) | Kept; second round done | 5 | `6b2c2f4a` | `pm-mirror-2` | `pm-mirror` | `?room=mirror` |
| [Tactics Table](#tactics-table) | Kept; second round done | 5 | `31621efd` | `pm-tactics-2` | `pm-tactics` | `?room=tactics` |
| [Monster Pit](#monster-pit-scrapped) | **Scrapped** (the Deep Mine was preferred) | | | | `pm-pit` | `?room=pit` (on `pm-pit` only) |

History: `pm-arcade` was cut from `postmortem` at `3e1190f8`. It merges the five MVP branches (each one commit on `postmortem`), adds the scaffold (`9cdd5747`) and its follow-ups, then one squashed commit per second-round agent, whose message lists the agent's own commits. The private remote keeps only `postmortem` and `pm-arcade`. The MVP branches, the agents' branches and `pm-pit` are kept unchanged as local branches in the main checkout, for reference.

## The arcade

**Direction (user):**
- All five games are kept and get one agent each.
- **An arcade room** holds five old-school arcade cabinets, one per game. Inspecting a cabinet shows the game's name and instructions up front, then plays it. The room and its cabinets should feel alive and fun; the garage's PCs and server are a reference for screens.
- **Where it goes:** the arcade's agent picks the spot on the map.
- **A scoreboard** somewhere in the arcade shows each game and its best score. The cabinets' screens therefore needn't show scores: they can relate to their game or simply look good.
- **What the scoreboard ranks:** levels completed, for now (the games will have several levels). For the Deep Mine, whose floors are generated, it is the deepest floor banked at an altar.
- **Moving between levels:** a win offers Next Level. The cabinet's card has a level dropdown, and each level is unlocked once the one before is won, so any level reached can be replayed.
- **Dying in a game** shows a game-over overlay with red text and a button to restart. It also keeps an Exit button.
- **Leaving mid-game** shows an "Exit Minigame?" overlay with a confirm button, so nobody leaves by accident. Where nothing is at stake (the Deep Mine's top floor), it leaves without asking.
- **T in a game** means "leave to the arcade" (asking mid-game) and never opens the teleport menu.
- **For testing,** the arcade is in the T menu.
- **Look:** every game keeps a flat, simple arcade look rather than the site's painted style (this was first decided for the Hedge Garden).
- **Levels:** one new level for each game for now (the Deep Mine's floors are generated). More levels come after all the games are finished.

**The room (`pm-arcade-room`, then redone on `pm-arcade`):** an arcade open late with its lights on: dark walls under neon tubes, a clean tile floor, a neon temple over the high-score board. The README's [Rooms](README.md#rooms) describes it.
- **Where:** its house stands at the crossroads in the middle of the heartland, between the altar's ring and the chasm's west rim, its door on the path that forks there (house at 99,63, doorstep 101,66), on open ground with no camp near it. It first stood east of the museum, at the head of the path up from the start; the user asked for it away from the museum, and for its outside repainted to match the room's colours and neon (December 2026). Walking out of the room, or the T menu's Arcade, lands at the doorstep.
- **The redo (the user's direction, December 2026):** the first version's scattered props (flyer, extinguisher, bin, bench and laptop, mop, stool, duck and cup) read as mess, the room was too dark and the carpet dirty, the Tactics Table's cocktail cabinet looked unlike the others for no reason, and the counter read oddly. The room now holds only the five machines, the scoreboard and an attendant behind a desk: Ryth, who greets the player and points at the cabinets. The desk, the board and the door are in the west; the five uprights, all one make and one height in their games' colours, stand in a row against the north wall to the east with a gap between each. The floor is three rows deep, the first the one the machines and the desk stand on, so the player walks right up to them (the user's direction: the champion stopped a tile and a third short, its head only reaching their bases). The door is wider, between chrome posts, with no mat.
- **Cabinets:** each screen plays a loop of its game: the mine's shaft scrolling past ledges, a guard's sight sweeping the garden, a dash over the void, two mirrored figures stepping, the tactics board's turns.
- **Scoreboard:** over the desk, a board of bulbs showing each game's mark and its count, read from `ctx.arcade.scores()`, opened from either end of the desk.

**The cards:** each game rewrote its own card (`info`) in its second round. The README's "no instruction text" principle names the games' rules as an exception.

**The card, rules and HUD after review (the user's direction, December 2026):**
- **The card** is only the game's name over one sentence (`info.blurb`), and a level dropdown beside Play. The dropdown starts on the first level not yet won, or the last once all are; locked levels are dimmed with a padlock before them, and won ones marked with a gold diamond. A game with one level (the Deep Mine) has Play alone. There is no Back button: the X in its top right corner, Escape or a click outside closes it. A click on an overlay off its controls clears the focus and closes an open list; a click outside with the list open closes only the list.
- **The rules** (`info.rules`) show after Play, once the iris has opened in the game, over its map with a lighter shade, with a Start button. They keep only the goal and what playing won't teach: anything the screen shows or a first try reveals (shading, falls, walls, key prompts already on screen, R) was cut.
- **The whole map first:** a game whose map doesn't fit its play view (the Hedge Garden, the Dash Gauntlet, each Deep Mine floor past the top) gives `overview()`. Coming in, the view holds on the whole map under the rules; after Start it stays 0.5 s, then eases out to play over 1.2 s (quick at first, settling gently), play held throughout (`Game.survey`). Next Level and a new mine floor do the same without the rules. A restart of the same level doesn't. The room is drawn as it stands while the map shows, so guards and their sight are there to plan by.
- **Buttons:** "Exit Minigame" bottom right and "Restart" bottom left, where the map table's buttons are, with "Rules" to Restart's left: it shows the game's rules again, play held, and their Start goes back to play.
- **The strips** show only what the map doesn't: the Hedge Garden its level, clock and try; the Deep Mine its floor, gems and saved floor (none until one is saved); the Dash Gauntlet its clock, its best once there is one, and the medals.
- **Look:** the kit now uses the islands' HUD style rather than its own flat yellow: see [The HUD kit](#the-scaffold-pm-arcade).
- **Checks:** `?intro=0` (dev) skips the rules and the whole-map opening, and the scripted checks load with it, except `mirror-check.mjs`, which walks the card, the rules and Start.

## The scaffold (`pm-arcade`)

**The shared interface** (`src/game/minigame/types.ts`): a game's room sets `RoomScene.minigame`, and Game and the arcade do the rest the same way for every game.
- **Champion:** `champion` is the champion the game is played as. Leaving gives the one before back. Without it, the player keeps its own.
- **C and combat:** `combat` turns attacks, spells and the ability bar on. C works only where `canChoose()` says; by default, only in a game that forces no champion.
- **Start and restart:** `start(again)` lays the level from its beginning and shows the game's HUD. Game calls it on entry and on every restart, after making the bodies whole and the abilities ready. It may return where the player (and Issac) stand.
- **Failure:** the game calls `ctx.arcade.fail(text, detail)`. Dying in a fight calls it for the game (the mine adds its own words in `died()`). The game-over overlay shows the text in red, with Restart and Exit. The world's death screen and the respawn at the spawn are never used in a game.
- **Leaving:** Escape, an exit tile, T or the Exit Minigame button mid-game shows "Exit Minigame?" with Exit and Keep Playing, unless the game's `atStake()` says nothing would be lost. After `ctx.arcade.win()`, or from the game-over overlay, the player leaves at once. Leaving lands in the arcade, on the tile in front of the game's cabinet, also when the game was entered by URL.
- **Levels:** `info.levels` says how many levels a game has (1 if unset). `ctx.arcade.level()` is the level to lay out (from 0), read in `start()`. The card's dropdown lists the levels, locked ones dimmed. Level n unlocks once level n − 1 is won.
- **Results:** `ctx.arcade.win(lines)` marks the current level won. After 1.2 s the win overlay shows the lines, with Next Level (if there is one), Replay and Exit. The scoreboard counts each game's levels won. Both are kept across visits in localStorage (`src/game/save.ts`), as is each game's best (a room's own, through `ctx.saved`). A game without levels (the Deep Mine) reports its own count with `ctx.arcade.progress(n)`.
- **Clock:** while play is held (an overlay, a menu, dialogue), a game's room isn't updated, and the `time` it gets stops too, as does `ctx.playTime()` (Game's play clock, which the champion's cooldowns, stuns and shields also keep); `ctx.time()` runs on, for what only shows.
- **Keys:** `key(k, repeat)` takes a game's own keys first (R restarts through `ctx.arcade.restart()`; the Mirror Hall's Z undoes).
- **Room-wide mechanics:** three optional fields run in Game, each used by one game: `step`/`landed` (the Mirror Hall's mirrored walking), `breakables` (the Dash Gauntlet's one-hit clusters and spent dash) and `descent` (the Deep Mine's floors and chasing monsters).
- **The card:** each game's room file exports `info` (id, title, its one-sentence blurb, its rules, the scoreboard's unit and the number of levels). `minigame/games.ts` lists them in the cabinets' order.

**The HUD kit** (`src/game/minigame/hud.ts`, `hud.css`): one style for every game, the islands' own (`styles.css`): Silkscreen for labels and the serif for prose, the dark panel with its gold-dim frame, gold as the accent, buttons boxed as the teleport menu's places with its hard gold rings when focused, and the banner unboxed as a fight's. Its palette (`INK`) takes the Combat Arena's blue and red for sides. It has the status strip (`Strip`), the result banner (`Banner`) and the overlays (`overlay`), which the arcade uses for the game over, the win, the exit, the cards and the scoreboard. A disabled button is dimmed and skipped; a dropdown (the card's level) lists options, a locked one dimmed. The overlays take every key while up: arrows or WASD move between the controls (up and down step a focused dropdown's value), E, Enter or Space presses one or opens the dropdown, Escape cancels. Each game's HTML strip and banners are ported onto it with the same content. The win overlay now comes 1.2 s after each game's own win banner, and a banner is hidden while any overlay is up; each game should move its result (time, steps) into `win(lines)` and drop its banner's "R to play again". The Mirror Hall's step counter and banner, and the Tactics Table's VICTORY banner, were Pixi text and are now the kit's.

**The arcade room:** `?room=arcade`, its door outdoors, and "Arcade" in the T menu under Explore. The games' own T-menu entries are gone.
- Five cabinets in two rows, three and two, and a scoreboard on the north wall, each with the tile south of it to stand on. E at a cabinet opens the game's card (title, instructions, Play, Back). Play goes into the game. E at the scoreboard lists each game and its best levels completed.
- Its door is in the heartland, at the crossroads west of the chasm (`world.ts` places it last). The gap in its south wall leads out to that door.
- `rooms/arcade-layout.ts` holds where everything stands (`ARCADE`), the light and the motion; `rooms/arcade-art.ts`, `arcade-props.ts`, `arcade-screens.ts` and `arcade-light.ts` paint it, and `rooms/arcadehouse.ts` paints its house. `rooms/arcade.ts` only wires the cabinets and the scoreboard.

**Shared files, not to change without asking:** `minigame/types.ts`, `minigame/arcade.ts`, `minigame/hud.ts`, `minigame/hud.css`, `minigame/games.ts`, `rooms/arcade.ts`, `rooms/index.ts`, `Game.ts`, `App.tsx` and `teleport.ts`. Exceptions in `Game.ts`: the Deep Mine's section ("a descent") belongs to the mine, and `stepTwins`/`placeTwins` to the Mirror Hall.
- **Shared changes the second round made:** the Deep Mine's hooks in `Game.ts` outside its section (`mineDealt`, `mineTaken`, `mineDamage` and `mineSees`, each a no-op outside the mine) and the `descent` fields they read in `types.ts`; the Dash Gauntlet's falling dash (`breakables.fall` in `types.ts`, `sinking` in `Game.ts`, approved); the Hedge Garden's `wardFigure` taken out of `ward.ts` for its wards, and a banner hidden under any overlay (`hud.css`); the arcade room's door in `world.ts` and `rooms/index.ts`, and the T menu's Arcade now landing at that door.

**Each game's own files:** the mine's `rooms/mine.ts`; the garden's `rooms/hedge.ts`; the gauntlet's `rooms/dash.ts`; the hall's `rooms/mirror.ts`, `mirror-rules.ts`, `mirror-level.ts` and `scripts/mirror-solve.ts`; the table's `rooms/tactics.ts`, `tactics/` and `scripts/tactics-*`. The arcade's look is `rooms/arcade-layout.ts`.

**Checked on 5187:** each game loads by URL. The whole flow was walked: T, Arcade, E at a cabinet, the card, Play, death, the game-over overlay, Restart, Escape, "Exit minigame?", Exit, back at the cabinet, the scoreboard. The hedge, mine and dash checkers (`scripts/minigames/`) all pass. The Mirror Hall's solution plays to a win with par 18. Both solvers print the same results as before. The tactics replay wins its winning line and loses its greedy line.

## Working on an MVP

- **Running one:** from its worktree's `postmortem/`, run `npx vite --port <port> --strictPort` and open `http://localhost:<port>/<URL>`, or go through the arcade (T, then Arcade).
- **Ports:** each worktree has its own port (`pm-arcade` 5187; the second round's below), so several can run at once. Vite allows one dev server per checkout.
- **Starting several:** start them one at a time, waiting for each to print "ready". The worktrees share one `node_modules/.vite` through the junction, and each branch's changed config makes its server rebuild that cache on startup. Five started at once raced on it, and one failed with `EPERM ... rmdir node_modules\.vite\deps`; restarting it alone worked, and the servers already running still loaded their rooms afterwards.
- **Stopping a server:** stopping the shell that started it leaves vite running. Kill the process holding the port: `netstat -ano | grep :<port>`, then `taskkill //F //PID <pid> //T`.
- **Setup:**
  - The main checkout's `postmortem/` needs `npm install` and `npm run extract` once (the extract copies the visualiser's art from the local cambc install into the gitignored `public/assets` and `public/vendor`).
  - Make `node_modules` in each worktree's `postmortem/` a junction to the main checkout's (`New-Item -ItemType Junction` in PowerShell), so don't run `npm install` there.
  - Copy `public/assets` and `public/vendor` into each new worktree from the main checkout.
  - On a Linux machine of its own (a Claude Code cloud session), `bash postmortem/scripts/setup-cloud.sh` does all of it: the npm packages, cambc 5.0.1, the art extracted into `public/`, and a Chrome that renders WebGL without a GPU (a wrapper at `/opt/google/chrome/chrome` adding SwiftShader's flags, since most scripts launch Chrome with Windows GPU flags). Each step is skipped once done.
- **Scratch scripts:** anything scratch goes in the worktree's `postmortem/.tmp/`, which is gitignored, so removing the worktree deletes it. Commit any script worth keeping, under `scripts/`.
- **Merging:** the five MVPs, and then the second round's six branches, are merged on `pm-arcade`. Their per-game hooks in `Game.ts`, `rooms/index.ts`, `App.tsx` and `teleport.ts` are gone, folded into the shared interface ([The scaffold](#the-scaffold-pm-arcade)). New work on a game should touch only that game's own files. A change a game needs in a shared file is asked for first, so the branches don't conflict again.
- **The second round's branches** (done, squashed onto `pm-arcade`), each cut from `pm-arcade` at `dbbbe286` and worked in a cloud session of its own:

  | Work | Branch | Worktree | Port |
  | --- | --- | --- | --- |
  | Deep Mine | `pm-mine-2` | `.claude/worktrees/mine-2` | 5186 |
  | Hedge Garden | `pm-hedge-2` | `.claude/worktrees/hedge-2` | 5183 |
  | Dash Gauntlet | `pm-dash-2` | `.claude/worktrees/dash-2` | 5181 |
  | Mirror Hall | `pm-mirror-2` | `.claude/worktrees/mirror-2` | 5182 |
  | Tactics Table | `pm-tactics-2` | `.claude/worktrees/tactics-2` | 5185 |
  | The arcade room | `pm-arcade-room` | `.claude/worktrees/arcade-room` | 5187 |

- **This file while branches run in parallel:** each branch edits only its own game's section (the arcade room's: [The arcade](#the-arcade) and the scaffold's arcade paragraph), so the branches merge cleanly. The Status table is updated when the branches are merged. The second round's six merged with no conflicts. On the merged tree, `tsc -b` passed, and so did every checker: `hedge-check.mjs`, `mine-check.mjs`, `dash-design.mjs` and `dash-run.mjs` on both levels, `mirror-check.mjs` (29 checks), and the tactics solver and replay on all five levels (the winning line wins, the greedy line loses). `mirror-check.mjs` had stood the player at the stub arcade's cabinet tile; it now finds the cabinet in the arcade room by its sprite.
- **Checkers:** `scripts/minigames/` holds each game's checkers, each taking `PORT`: `hedge-check.mjs`, `mine-check.mjs`, `mine-bot.mjs` (the mine's balance runs), `dash-design.mjs` (solves a course and writes `.tmp/route-<level>.json`, no server needed), `dash-run.mjs` (plays that route) and `mirror-check.mjs`. The Tactics Table's are `scripts/tactics-solve.ts` and `scripts/tactics-replay.mjs`. Each game's section says how to run its own.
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
| Altar | Appears beside the ladder on every 5th floor. E banks the floor into the game's best and returns you to the top at full health, bare. |
| Gems | The packs' real payouts, the run's own: shown, and Prism's Focus, never added to the champion's gems or gold. |
| Death | Loses the run. The game-over overlay reads "Died on Floor N", with the gems and shards lost; Restart goes back to the top, the banked best kept. |
| HUD | The kit's strip (floor, the run's gems, the deepest floor banked, the next altar; a cleared floor names its shard) and a panel of the kit's style at the top left: the champion's Strength, Health and Focus with what shards (and Prism's gems) added, the shards by family and stat (the newest lit for a few seconds), and any emblem with its passive. |
| Scoreboard | Floors: the deepest floor banked at an altar. |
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
| Levels | Five, laid in the room's one 30×20 world from `ctx.arcade.level()`. Each level is an ascii map with its guards in `LEVELS`. |
| Sight | A guard sees the shadowcast square of radius 4 (not the game's 8, which was never tried). A guard or ward on a bush sees that whole bush within its square. |
| Overlay | Each guard's square (and its ward's) in its colour: solid where it sees, diagonal stripes on the art-pixel grid where it doesn't, and an art pixel's edge where the square ends. Each guard's stripes are offset, so two guards' interleave where they overlap. A chasing guard's turns red (`0xff1a4a`, which stays red over the green). |
| Spotting | 0.4 s in sight fills a "!" and starts a chase. A guard that sees Tavi next to it catches her at once, chasing or not. |
| Losing a chase | Out of sight, the guard searches where it last saw her. If it saw her step into a bush, it steps in after her, and from inside it sees that bush. Then it goes back to its route. |
| Guards | Never share a tile. Patrols keep out of bushes; chases and searches walk into them. |
| Wards (levels 2 and 5) | The start island's ward (`wardFigure` in `ward.ts`), its orb in its guard's colour. Each belongs to a guard and stands still, seeing radius 3 (the game's 6 to a champion's 8). A guard sees through its own ward, so a ward that spots Tavi sends its guard from wherever it is. |
| Catching | After a beat, the game-over overlay reads "Caught!"; Restart starts the level again. |
| The cache | Taking it opens a gate. Level 1 moves its middle guard onto the way in. Level 2's north guard walks to the cache's corner and places its ward there (from within 2 tiles, replacing the old one, as in the game). Level 5's warden walks west and wards the way in. |
| Win | Back on the start pad with the gems. A banner, then the win overlay with the time, the times spotted, and the best for the level. |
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

**Level 3, the ring** (start west, gems east; two guards walking the ring in opposite directions, one in each lane):

```
##############################
#............................#      north corridor: the yellow guard comes west along it
#............................#
#..#####"#####"#####"######..#      bush alcoves in the middle's wall, to let a guard pass
#..########################..#
...
#.."SS################G......#      the start pocket opens onto the ring through a bush;
#.."SS################.......#      the gems are in a pocket off the east corridor
#..########################..#
...
#..#####"#####"#####"######..#
#............................#      south corridor: the blue guard comes west along it
#............................#
##############################
```

- **In:** whichever way Tavi goes, a guard comes at her head on. Up to a north alcove before the yellow guard comes along, let it pass, then east behind it to the gems while both guards are on the west side.
- **Out:** the guards have swapped corridors, so one comes east along the south corridor. Into a south alcove while it passes, then west behind it and in through the bush to the pad.

**Level 4, the hedge walk** (start west, gems north-east; a gardener in the hedge, a sentry in the east yard):

```
#######################......#
#######################....G.#      the gems, at the east yard's north end
...
#.....#######"#########".....#      north notch: a step of ground, then a bush of its own
#.....#######.#########".....#
#SS..."""""""""""""""""......#      the hedge walk, one bush: the gardener walks it end to end
#SS..."""""""""""""""""......#      and sees all of it round it
#.....##########.######".....#      south notch
#.....##########"######".....#      the bushes at the walk's east end touch it only at a corner
```

- The card now says so: a guard inside a bush sees all of that bush. The notches (x 13 and 16) are at least 5 tiles from both of the gardener's ends (x 7 and 21), so stepping out of one once it has reached the far end isn't seen.
- **In:** into the walk behind the gardener as it heads east, into the north notch before it turns, out once it is back at the west end, then east to the walk's end and a diagonal step into the corner bush. The gems while the sentry is at the yard's south end.
- **Out:** back to the corner bush, into the walk behind the gardener as it heads west, into the south notch before it turns, and out to the pad once it is at the east end.

**Level 5, the vault** (start west, gems in the middle; a warden round the vault, and level 3's ring round the garden):

```
##############################
#............................#
#............................#
#..########"#############w#..#      a ring guard's ward in a nook watches the north-east corner
#..########################..#
#..#####..............#####..#
#..#####.""........"".#####..#
#..#####..............#####..#      the warden walks round the vault
#..#####.....####.....#####..#
#.."SS.......#G.......=......#      the gems in the vault's alcove, open east; the east gate
#.."SS.......#........=......#
#..#####.....####.....#####..#
#..#####..............#####..#
#..#####.w"........"".#####..#      the warden's ward on the south-west bush
#..#####..............#####..#
#..########################..#
#..#####"#####"#####"######..#
#............................#
#............................#
##############################
```

- **In:** straight from the pad into the courtyard. Round the vault's north side while the warden walks its south side, then into the alcove as it goes up the west side.
- **Out:** taking the gems opens the east gate, and the warden goes west to ward the way in (a run back west is spotted). Out through the gate and down the east corridor, since the ward watches the north-east corner. Into a south alcove while the yellow guard comes east, then west behind it round the ring to the pad.

**Known rough edges:**
- Level 1 is gentler than before, since hiding is at once: the checker's bot now wins it in 33 s unseen (61.7 s and spotted once with the 2 s hide). Kept: it's the first level, and level 2 is the harder one.
- How much slack levels 3 to 5 give, measured by delaying each of the bot's moves after its waits: level 3 still wins 4 s late; levels 4 and 5 win 1.5 s late and are spotted 2 s late. The naive runs (straight to the gems and back) are caught on each, in 4.6 s, 0.4 s and 2.1 s.
- Frame rate, measured in the cloud session's Chrome (4 vCPUs, no GPU, so WebGL is drawn in software): 14.5 fps with the overlay and 16.7 without at 1440×900, about 46 and 52 at 720×450, and 60 either way at 360×225. The limit is drawing pixels on the CPU, which any GPU takes over. The game's own script is cheap: the room's update takes about 0.25 ms a frame, and the overlay adds about 0.2 ms to Pixi's 1.1–1.6 ms of draw setup, well inside 60 fps. A laptop whose browser falls back to software drawing (`chrome://gpu` not saying "WebGL: Hardware accelerated") would be slow with or without the overlay.

**Script:** `scripts/minigames/hedge-check.mjs [scenario...]`, run with `PORT=5183`. Scenarios: `catch`, `escape` and `full` (level 1's whole run); `bush` (the reported bug); `probe` (a chaser steps into the bush it saw Tavi enter); `adjacent` (an unalerted guard catches); `ward` (a ward on a bush sees into it and sends its guard); `full2` (level 2's whole run, with the ward re-placed); `full3`, `full4` and `full5` (levels 3 to 5's whole runs); `naive` (levels 3 to 5 straight to the gems and back, each caught). The bot wins level 3 in 37 s, level 4 in 36 s and level 5 in 34 s, never spotted. The full runs also count guards sharing a tile and bush tiles seen from outside, both 0.

## Dash Gauntlet

A time trial as Vendetta over floor islands and holes. The dash crosses holes but not walls. In this room it comes back only by breaking a gem cluster, after Vendetta's passive that a kill readies both her abilities. The rhythm is break, dash, break, dash, across the course.

**Direction (user):**
- Kept; one new level.
- **Three more levels** (3 to 5), each round one idea the first two don't need: waiting for a cluster to regrow, walls in the void, and a fork and a long chain that combine them.
- **Decided: falling.** A dash lands exactly where it is aimed, and one aimed at a hole drops Vendetta in, which fails the run. The user approved the small opt-in change to the dash in `Game.ts` this needs (below).

**The game** (`rooms/dash.ts` is the room; `rooms/dash-levels.ts` holds the courses, shared with the checker; `Game.ts` runs the clusters and the falling dash through the interface's `breakables`):

| Part | What it does now |
| --- | --- |
| Levels | Five (`DASH_LEVELS`), all laid in the room's one world, one band each with 16 rows of void between them. `start()` places Vendetta in the band of `arcade.level()`, and the view frames only that band. |
| Level 1, the rhythm | 50×13. A wall to dash round, a risky line of stepping stones against a longer safe walk, and two landing pads of which only one lines up the next dash. The stones are now diagonal and straight hops, so they can be dashed with the keys alone, and 4–6 of the 8 keyed aims from each one fall. The risky line saves about 2 s on the solver's route (15.3 s against 17.4 s), so gold needs it. |
| Level 2, clusters in the way | 44×10. Clusters stand in the path rather than at the gaps. The start island's cluster is behind the start pad, so its dash is carried to the gap. A cluster plugs a one-tile causeway: breaking it opens the way and readies a dash, which the next island, with no cluster of its own, needs for its far gap. Then a slalom of stones in the void, a pedestal on each diagonal of each stone. A diagonal dash's path has only one middle tile, so only the pedestal on the way to the next stone opens its lane. The straight lane between them leads to a hole. Level 1 never needs either the carry or the choice. |
| Level 3, the wait | 42×12. A pedestal between an island and a two-tile ledge is the only cluster in reach of either, so after the dash to the ledge Vendetta waits out its regrowth and breaks it again. Past it the next pedestal also serves two shores: wait for it a second time, or take two stones with pedestals of their own (5 of 8 keyed aims fall from the first). The stones save about 2 s, so gold needs them. Levels 1 and 2 never need a cluster twice. |
| Level 4, the slots | 41×11. A chain of five single stones over the void, a short wall in the gap beside each, so a dash leaves a stone only through the slot its wall leaves. A pedestal stands in most slots: breaking it opens the slot and readies the dash. One slot is open, and the stone before it has a pedestal beside it instead. A straight aim can bend through a slot onto a hole, and 2 to 5 of the 8 keyed aims fall from each stone. Levels 1 and 2 have no walls in the void. |
| Level 5, the gauntlet | 45×12. A fork from the start. The high road is a slalom of five stones, a pedestal on each lane's middle tile, 5 or 6 of 8 keyed aims falling from each. The low road is an island and a ledge sharing a pedestal, with a wait as in level 3. The solver takes the high road at 0.5 s a hit and a dash, and the low road at 0.8 s. Both meet on a large island, then a chain of six stones leads to the goal, the first four fenced as in level 4 and the last two open, with 3 to 6 of 8 aims falling. |
| Dash | Lands exactly on the tile aimed at: two tiles the held way, or the clicked tile, pulled in along the line to the dash's reach. Over a hole, Vendetta sinks and, a second later, the game-over overlay reads "Fell!" with the time. Aimed at a wall, a cluster or a tile no path reaches, it fails and stays ready. |
| Walking | The room's `step`: a held diagonal toward a hole stays put rather than sliding along the edge, and a straight step waits 70 ms after a fresh walking key for a second key that makes it a diagonal. Without these, holding W+D at an edge walked north first and the dash left from the wrong tile. |
| Clusters | Break in one hit and regrow after 3 s. A live cluster blocks a dash's path. |
| Clock | Runs from leaving the start pad (for anything but the exit) to the goal pad. The strip shows time, the level's best and its medal times. A win reports the medal, the time and the best through `arcade.win`. Medals: level 1 16/24/40 s, level 2 13/19/32 s, level 3 16/22/40 s, level 4 13/19/32 s, level 5 16/26/40 s. Gold is a little over the solver's keyed route at 0.5 s a hit and a dash (15.3, 12.4, 14.9, 12.2 and 15.9 s). The solver's route takes 14.3 s and 19.4 s on level 1, 11.8 s and 15.3 s on level 2, 13.5 s and 16.3 s on level 3, 11.3 s and 15.1 s on level 4, and 13.3 s and 19.8 s on level 5, when each hit and dash waits 250 ms and 500 ms. The solver charges a wait for a cluster's whole 3 s, while in the room it starts at the break, so level 3 plays a little faster than the solver's time. |
| View | Fits the level's rows, from a head's height over the top row to the cliff under the bottom one, between the strip and the ability bar (fixed pixel sizes, so on a short window it zooms out further). At most 0.8×, so level 2 still shows what's ahead. Checked at 1280×720, 1440×900 and 1920×1080. |
| Exit tile | A dark slab with a chevron, west of each start pad. On the pad nothing is at stake, so it leaves at once. Mid-run it asks first. |
| Keys | Q dashes. R or Backspace restarts, as does the Restart button; the rules say only how Q aims. |

**The shared change** (approved): `minigame/types.ts` adds `breakables.fall`; `Game.dash` honours it (the exact landing, and `sinking` for the body: it shrinks toward its feet and fades over 0.5 s, with no shadow over the hole), and `startMinigame`/`endMinigame` stand it up again. Nothing changes for a room without `fall`.

**Known rough edges:**
- Each level's view frames its own rows, so the levels are drawn at different scales: 0.71×, 0.8×, 0.77×, 0.8× and 0.77× at 1440×900 (0.67× to 0.8× at 1280×720).
- A keyed dash needs the direction held before Q. Pressing Q before the second key of a diagonal aims straight, which over the stones is a fall.
- Best times are kept per level, across visits (`ctx.saved`). The scoreboard counts levels won, not times.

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
| Keys | R restarts and Z undoes, only during play and between steps: a fall or a win stands, a step under way included. |
| Falling | A hole drops both: the room flashes red, and the hole's dark closes over the body that fell (drawn by the room, as Game eases champions' alpha back to 1 while play is held). After a beat, the game-over overlay reads "Fell!". |
| Result | The strip shows the level and the steps. A win makes both glow gold, then the win overlay reads "Both home in N steps", "On par (P)" in gold or "K over par (P)", and the best for the level when this win wasn't it. Par is the solver's fewest steps, found on the level's first win. |
| Pads | Both one colour, each with a faint figure (the champion's own sprite at 60% alpha) of the twin it is for: Cassi's and Issac's, stood on the pad as a body stands on its tile. |
| Rules | Three lines: get both onto their pads at once (the figures say whose is whose), what a wall does, and Z. |
| Champion | Played as Cassi & Issac, restored on leaving. Attacks and C do nothing in the room. |
| Way in | Only the arcade's cabinet (or `?room=mirror`); no door, by decision. |

**Solver:** `node scripts/mirror-solve.ts [N]` checks every level (or level N): par, the keys for it and the wall-bumps along it, the fewest bumps over any win, the number of par-length wins, and what a careless walk does. `node scripts/mirror-solve.ts file PATH` checks a layout in a text file, for designing one. `node scripts/mirror-solve.ts climb N SEED [LEVEL]` searches for layouts from a level. It shares the room's rules through `mirror-rules.ts`.

**Checker:** `PORT=5182 node scripts/minigames/mirror-check.mjs [SHOTS]` walks the arcade flow (T, Arcade, the cabinet's card with every level but the first locked in its dropdown, Play, the rules' Start) and plays each level's par line to a win and its overlay, Next Level between them. Then, on the last level with a hole a straight walk reaches (level 4; the copy has none), entered from the card, it checks a fall and the game-over overlay, Restart, Z and a win over par with the best shown, and Exit to the cabinet, whose card then has every level open. Last, Level 1 from the card lays level 1 out again. Screenshots go to `.shots/mirror-check-*`.

**Known rough edges:**
- The art is placeholder: flat tiles, and pads told apart only by colour.
- Now and then, after entering from the arcade, a few dark pixels show above Issac's ears. It comes and goes between runs, and shows with this branch's changes stashed too, so it isn't the hall's.

## Tactics Table

A turn-based tactics puzzle. Our champions are against theirs on a small board, under the game's real rules: turn order, ranges, stuns, dashes over holes, area spells and passives. The enemy plays a fixed AI.

Puzzles should put us at a disadvantage, for example wounded or outnumbered, and need a plan over several turns. They don't need a unique solution, but the solution shouldn't be trivial to find, and the obvious line should lose. One way to tune a puzzle is to lower our health until it's only just winnable. The engine takes any team sizes (2v3, 3v3 and so on).

**Direction (user):**
- **A room like the other games,** not a table inside a room. The actions sit in the HUD, which should look good.
- **More intuitive controls.** No Undo button, only Reset.
- **The turn count as a budget:** "3 turns left" or similar, not "turn 1 / 3".
- **Action icons,** as in the ability bar.
- **A turn-order indicator,** so the player knows who moves in what order.
- **The enemy stays the TypeScript AI.** The first plan was our final bot's fight code compiled to WASM. The user dropped it as too hard to port: the fight code is about 22k lines across `combat/` and `model/`, and it calls the SDK's host functions 79 ways (22 of them bitboards and distance fields), plus 41 economy calls that would need stubs.

**Where it is** (`tactics/rules.ts` is the rules engine, pure and separate from drawing; `tactics/puzzle.ts` holds the puzzles, one a level; `tactics/hud.ts` and `hud.css` are the HUD; `rooms/tactics.ts` is the room):

| Part | What it does now |
| --- | --- |
| Getting there | The arcade's cabinet (a level from its card) or `?room=tactics`. Play puts the player straight at the board: the room is the board, drawn over the player's hidden body. |
| HUD, top | The puzzle's name, the turns left ("3 turns left", "Last turn" in red), and the turn order: this round's champions as faces in acting order, the one acting larger and ringed gold, those done dimmed, then the next round's smaller after a bar. A team-coloured bar under each face; a gold STUN tag on the turn a stun costs. |
| HUD, bottom | The acting champion's face, name and health, then its actions with the ability bar's icons and keys: Walk (1), Attack (2), its two spells (3, 4), End Turn (Space), Reset (R, the arcade's restart). Spent or unusable actions are dimmed. |
| HUD, sides | The card of the piece under the pointer on the right (stats, spells with their text, passive, stun). The log of what happened on the left. |
| Board | On our turn, a click on a green tile walks and a click on a red-ringed foe attacks, with no mode needed. An action's button or key arms it and then takes a target; Escape disarms it, and Escape with nothing armed leaves. Spell range is tinted, dash tiles are cyan, and a ground spell shows its 3×3 under the pointer. Hovering a target previews the health it would be left with ("500>410", or "KO"). Hovering a foe shows its reach. |
| Result | A win shows the kit's VICTORY banner, then the win overlay ("Won with N turns to spare." or "Won on the last turn."), with Next Level after level 1. A loss shows the game-over overlay, "Defeat", with "Out of turns." or "All of ours fell.". |
| Information | Health is shown as numbers, which the rest of the site avoids, because a tactics puzzle needs them to plan. |
| Enemy turns | Play out one action a beat (0.55 s), with floating damage and the log. |
| Enemy AI | Deterministic and one turn deep: it scores every way its turn can end and takes the best. In the last round it no longer scores closing the distance, since no turn of its own follows. |

**Level 1, "The Twins":** 2v3 over 3 rounds, and we start.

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

**Level 2, "The Quake":** 3v3 over 3 rounds, all three of ours ranged, and they start.

```
  . . . y . . .      upper case: ours (T Tavi, S Stellar, W Willow)
  . . m . r . .      lower case: theirs (m Marcella, r Ren, y Ryth)
  O O . O . O O      O: hole
  . . . . . . .
  . T . . . W .
  . . . S . . .
```

| Side | Champion | Health |
| --- | --- | --- |
| Ours | Tavi | 300/900 |
| Ours | Stellar | 250/650 |
| Ours | Willow | 250/700 |
| Theirs | Marcella | 350/1200 |
| Theirs | Ren | 250/900 |
| Theirs | Ryth | 400/1200 |

The intended idea:
- stun Ryth with Tavi's first shot, before its quake lands on two of ours (both winning first moves do);
- Stellar's burst catches all three foes while they stand together;
- Ren, the weakest, is the wrong first target, and Marcella can't be stunned.

**Level 3, "The Hunt":** 1v3 over 3 rounds, among pillars, and we start.

```
  . . . . . . p      upper case: ours (V Vendetta)
  w . . # . . .      lower case: theirs (v Varg, w Willow, p Prism)
  v # . . . # .      #: wall
  V . . # . . .
  . . . . . . .
```

Vendetta 250/900 against Varg 65/1000, Willow 130/700 and Prism 65/700. A kill readies Vendetta's Reset and Dash, and the turn allows one cast:
- kill Varg first, and use the Dash that readies to land next to Willow before she can heal Prism (she heals Prism for 420 otherwise);
- kill Willow with attack and Reset, which readies the Dash again;
- dash to Prism in round 3.

**Level 4, "The Cleave":** 2v4 over 3 rounds, and we start.

```
  # . . e r . #      upper case: ours (V Varg, W Willow)
  s . . t . . .      lower case: theirs (s Stellar, t Tavi, e Vesper Vale, r Ryth)
  O O . . . O O
  . . . . . . .
  . V . . W . .
```

Varg 300/1000 and Willow 200/700 against Stellar 50, Tavi 100, Vesper Vale 50 and Ryth 50. Varg's attacks also hit every foe next to the target:
- Varg shields in round 1 and holds back (hit-the-nearest and hit-the-weakest both lose him by round 2);
- Willow takes Stellar with her Reset;
- in round 3 Varg steps next to Tavi: two attacks kill Tavi, and the first one's cleave kills Vesper Vale and Ryth beside him.

**Level 5, "Ruin":** 3v3 over 3 rounds, and they start.

```
  . . . . v t r      upper case: ours (P Prism, H Heart of Ruin, M Marcella)
  O O . O . O O      lower case: theirs (v Varg, t Tavi, r Ren)
  . . . . . . .
  O O . O . O O
  P H . . . M .
```

Heart of Ruin 150/1000, Marcella 200/1200 and Prism 150/700 against Varg 300/1000, Tavi 150/900 and Ren 150/900. Heart of Ruin hits harder the more it is hurt:
- its only winning first move is Shield: slamming in at once, the obvious play, gets it killed;
- Marcella's Strike takes Tavi, with Prism's Nova;
- in round 3, nearly dead and so hitting about half as hard again, Heart of Ruin slams down between Ren and Varg, killing Ren and stunning Varg, and Marcella finishes Varg.

**Solver:** `node scripts/tactics-solve.ts [level | puzzle.json]` (committed) searches our options against the AI, for a level (from 0) or a puzzle in a file.

| | The Twins | The Quake | The Hunt | The Cleave | Ruin |
| --- | --- | --- | --- | --- | --- |
| Sides, rounds, first | 2v3, 3, us | 3v3, 3, them | 1v3, 3, us | 2v4, 3, us | 3v3, 3, them |
| Winnable, fewest rounds | yes, 3 | yes, 3 | yes, 3 | yes, 3 | yes, 3 |
| First moves that can still win | 7 of 105 | 2 of 44 | 3 of 46 | 2 of 12 | 1 of 30 |
| Our first two turns that win | 10 of 3,081 (0.32%) | 16 of 802 (2.0%) | 12 of 678 (1.8%) | 7 of 408 (1.7%) | 5 of 210 (2.4%) |
| Hit the nearest, hit the weakest, our side as the AI | all lose | all lose | all lose | all lose | all lose |
| Rush Cassi (The Twins only) | loses | | | | |
| Time | about 4 s | about 16 s | under 1 s | under 1 s | under 1 s |

- **Difficulty dials:** The Twins, Vendetta's health: at 300, 2 of 105 first moves win; at 350, 14 do. The Quake, Ryth's and Marcella's health: at Marcella 300 and Ryth 400, 4 of 44 win; at 300 and 300, 6 do and our side as the AI wins; Ryth at 450 is unwinnable.
  The Hunt, Vendetta's health: 200 is unwinnable; from 250 up the counts don't change, since the plan, not the margin, decides it. The Cleave, Willow's health: at 300, 3 of 12 first moves win; Varg's barely matters between 250 and 400. Ruin, Marcella's health: 150 is unwinnable, and at 300, 7 of 30 first moves win.
- **Finding layouts:** levels 3 to 5 came from `node scripts/tactics-gen.ts spec.json [tries] [seed]`. It places a spec's champions at random (a board from its list, each champion in its allowed rows, a health from its list), solves each layout, and keeps those that can be won while the obvious lines lose, writing each as a puzzle file to `OUT` (`.tmp/gen` by default). `scripts/tactics-gen.example.json` is the spec The Cleave came from. Pick one by hand for a clear idea (`node scripts/tactics-solve.ts .tmp/gen/N.json` prints its winning line), then tune it.
- **Tuning:** `node scripts/tactics-sweep.ts [level | puzzle.json] '{"0":[200,250,300]}'` re-solves a puzzle for each combination of health values, keyed by unit index, as the difficulty dials above were measured.
- **Browser replay:** `LINE=.tmp/line.json node scripts/tactics-solve.ts [level] && PORT=5185 node scripts/tactics-replay.mjs .tmp/line.json [level]` plays the winning line and the hit-the-nearest line through the real board and HUD, clicking the buttons and cells as a player would. Every level's lines end as the solver says.

**Rules simplified or settled:**
- **No vision:** everything is visible, and walls block only movement.
- **Turn order:** within a team, champions act in the puzzle's fixed order. There are no priorities, and the player can't choose the order.
- **Exclusive spells (settled):** a ranged champion may basic-attack and also cast a spell that excludes walking, in the same turn, in either order; only the walk is refused afterwards. Checked on cambc 5.0.1 with `tools/probes/probe-exclusive-attack` (Prism, Stellar, Tavi and Cassi, unit and ground spells). `rules.ts` already played it this way, and both levels' winning lines use it.
- **Cooldowns:** 8 rounds, so in a 3-round puzzle each ability is used once, except Vendetta's, which a kill readies.
- **Left out:** spawns, gold, items, camps and kill rewards.
- **Passives:** every one in the engine is used by some level: Vendetta's kill readying (The Twins, The Hunt), Cassi & Issac's shared death (The Twins), Varg's cleave (The Cleave), Heart of Ruin's rising damage (Ruin), Ren's thorns (The Quake, Ruin), and Marcella's stun immunity (The Quake, Ruin).
- **The solver's bound** (`hopeless`) counts only the damage our side deals on its own turns. A puzzle with Ren on our side would need it to count thorns as well.

**Known rough edges:**
- The art is placeholder: the champions' sprites on flat tiles.
- In The Quake the AI's Marcella often waits at the gap rather than crossing. The levels are tuned against the AI as it plays, so a change to `aiTurn` or `worth` means re-solving both.

## Monster Pit (scrapped)

Wave survival in an arena, with a shop between waves selling the game's shards and emblems. Scrapped because the Deep Mine was preferred. Its idea of growing the champion survives there as a random shard per floor (see [Deep Mine](#deep-mine)).

The MVP stays on `pm-pit` (`rooms/monsterpit.ts`) for reference, since a later Deep Mine could reuse parts of it:
- the shard and emblem stats, built from the yaml's growth values;
- damage in the game's units, scaled by shards;
- monsters that attack only with line of sight, so pillars give cover.
