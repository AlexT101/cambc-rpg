/**
 * The changes the lab's machine shows, one per run: ideas we tested on our bot, with the win rate each scored. Over 50%
 * shows as a success; 50% or under as a dud. Each rate is quoted as recorded in `research/`, against the reference
 * it was measured against (`vs`, said in plain words, completing "Win rate ..."). Keep internal bot names and code
 * names out of the text: it is public.
 */
export interface Change {
  title: string;
  /** Percent, as recorded. */
  rate: number;
  /** What it was measured against, in plain words. */
  vs: string;
  /** Games played, where the source gives a count. */
  games?: number;
  text: string;
}

export const CHANGES: Change[] = [
  // references/CHANGES.md, 507 ("56.8% of 40,960 at the real budget", against the bot it branched from).
  {
    title: 'Load Up the Prism', rate: 56.8, vs: 'vs our previous version', games: 40960,
    text: 'Our allies leave their gem captures to Prism. Every gem she carries adds Focus, so her spells hit harder and she wins duels against smaller bags.',
  },
  // references/CHANGES.md, 458 ("53.7% (53.2-54.1) of 40,960", held out).
  {
    title: 'Never Tribute Small Bags', rate: 53.7, vs: 'vs our previous version', games: 40960,
    text: 'Champions stopped walking bags under 25 gems to the altar and kept farming instead. A typical trip to the altar grew from 19–27 gems to 35–45.',
  },
  // references/CHANGES.md, 407 ("80.6% on home-Monolith maps"; 124 games in EXPERIMENTS.md, "spawncamp (ocean, 2026-11-05)").
  {
    title: 'Siege the Monolith From Home', rate: 80.6, vs: 'vs our previous version, on maps with a Monolith in reach of our spawn', games: 124,
    text: 'When a Monolith can hit our spawn, we fight it from the spawn, where every turn ends with a full heal, so our champions never have to leave to recover.',
  },
  // references/CHANGES.md, 183 ("61.1% against the old bot", which always bought Treasure first: 101).
  {
    title: 'Price Every Emblem', rate: 61.1, vs: 'vs our version that always bought Treasure first',
    text: 'Each champion scores five emblems by how much farming time each would save, given its own income. Prospector became our usual first emblem.',
  },
  // references/CHANGES.md, 102 ("4-pick maps 60.0% of 330"; 53.0% over all maps).
  {
    title: 'Heart of Ruin Fourth', rate: 60.0, vs: 'vs our previous version, on maps with four picks', games: 330,
    text: 'On the ladder we won only 43% of four-pick games, the one pick count where our draft left out Heart of Ruin. So we made it our fourth pick.',
  },
  // references/CHANGES.md, 159 ("52.1%, fresh suite 52.5%").
  {
    title: 'Plan Wards in the Draft', rate: 52.1, vs: 'vs our previous version',
    text: 'Before the game starts, we choose a ward spot for every camp and altar: the one that sees the most hiding places.',
  },
  // references/EXPERIMENTS.md, "Ladder-analysis ideas (2026-10-25, astraeus)", Prism Treasure first ("49.5% (46.5-52.4)", 1104 games).
  {
    title: 'Treasure First for Prism', rate: 49.5, vs: 'vs our bot at the time', games: 1104,
    text: 'Treasure\'s extra gold helped our other champions, so we tried it as Prism\'s first emblem too. Her usual Monster emblem\'s camp damage was worth more.',
  },
  // references/EXPERIMENTS.md, "Macro redesign, macro-3 (2026-10-30, ...)" ("Prism retain cap 150: 46.7% of 9356").
  {
    title: 'Cap Prism\'s Hoard', rate: 46.7, vs: 'vs our bot at the time, both on unlimited fuel', games: 9356,
    text: 'Prism tributed her bag as soon as it reached 150 gems. It lost: every gem she gave up took 1.5 Focus with it, so she fought weaker.',
  },
  // references/EXPERIMENTS.md, "eris: macro strategies for a sparring partner (2026-10-25)", team hunt ("5 versions, best 49.5%").
  {
    title: 'Hunt Carriers as a Team', rate: 49.5, vs: 'vs our bot at the time, the best of five versions', games: 1104,
    text: 'Allies shared sightings of enemy gem carriers and ganged up to hunt them. Only about 7% of hunts got the kill, and the chasing cost us 7% of our camp damage and gold.',
  },
  // references/EXPERIMENTS.md, "Perma-lock when ahead (ocean, 2026-11-06)", Ahead holds ("All hands while an enemy is near: 36.8%").
  {
    title: 'Guard the Altar When Ahead', rate: 36.8, vs: 'vs our bot at the time, on maps with one altar, both on double fuel',
    text: 'While we led on a map with one altar, our whole team rushed to guard it whenever an enemy came near. In the ten rounds before an enemy tribute landed, our champions spent 42% of their turns dead or idle.',
  },
  // references/EXPERIMENTS.md, "Macro rebuild, macro-2 (2026-10-30, ...)", E2 ("bank by walking, never by recall | 36.6 | 9356").
  {
    title: 'Walk Every Bag to the Altar', rate: 36.6, vs: 'vs our bot at the time, both on unlimited fuel', games: 9356,
    text: 'Our carriers walked every bag to an altar and never recalled home first. Recall is fast, safe travel: without it we collected 6.5% fewer gems.',
  },
  // references/CHANGES.md, 104 ("Weighting gold more lost (3x 46.9%)"), re-citing a 2026-10-18 test of 390 games against
  // our bot then (commit 6381814a); EXPERIMENTS.md, "Strategy and economy", ladder-motivated by Intercontinental Fish.
  {
    title: 'Triple the Value of Gold', rate: 46.9, vs: 'vs the same bot valuing gold as before', games: 390,
    text: 'Intercontinental Fish farmed gold hard, so we valued gold three times higher when choosing camps. It lost against our own bot. Later we found our model already priced gold by the emblems it buys, and gems are what score.',
  },
  // references/CHANGES.md, 508 ("51.1% of 20,480 against 507"); EXPERIMENTS.md, "Macro programme" ("eoq-hi/lo below the
  // derived EOQ"); references/finals/src/economy/bank.cc (`below_bank_floor`; Prism exempt through `retaining_gems`).
  {
    title: 'Tribute When the Trip Pays', rate: 51.1, vs: 'vs our previous version', games: 20480,
    text: 'Instead of a fixed 25 gems, each champion works out the smallest bag worth a trip: larger for a long walk or fast farming, smaller while our carriers keep dying. Raising or lowering it only did worse. Prism still keeps her bag.',
  },
  // references/CHANGES.md, 37 ("52.6% (582), 55.2% at 100M"); still in the final bot (combat/plan.cc).
  {
    title: 'Try Every Order', rate: 52.6, vs: 'vs our previous version', games: 582,
    text: 'Each turn, a champion tries every legal order of its steps, dashes and attacks, on enemies and camps alike, and plays the best. A step only counts if an attack follows it.',
  },
  // references/EXPERIMENTS.md, "Strategy and economy" ("an escort (a 150+ carrier waits for 2 allies) was level
  // locally ... scrims vs the top 5: 28-47 -> 26-49 and 24-51"): 50 of 150 over both sets.
  {
    title: 'Escort Big Bags', rate: 33.3, vs: 'in scrims against the ladder\'s top five teams (37.3% without it)', games: 150,
    text: 'A champion carrying 150 gems or more waited for two allies before walking to the altar. Against our own bot it played level, so we tried it on the ladder. There it lost.',
  },
  // references/EXPERIMENTS.md, "Draft lab draft2 and counter-aware drafting (2026-10-30)" ("counters (fixed) ... against
  // the no-counter refit 48.4%"; "Re-ranking changes the team on ~11% of maps (near ties)"; 10,240 games each).
  {
    title: 'Counter the Enemy\'s Draft', rate: 48.4, vs: 'vs the same draft without counter-picks', games: 10240,
    text: 'Our draft model learned which champions beat which, and re-ranked its team after each enemy pick. It changed our team on only about 1 map in 9, all near ties, and re-ranking spent fuel the draft needed elsewhere.',
  },
  // references/CHANGES.md, 321 ("54.6% (53.9-55.3) of 20,480", with the ostrich's turn-order rule); EXPERIMENTS.md, "The
  // ostrich and SPSA-tuned constants" (51 constants, 4.02M games; the held-out suites never in the tuning pool).
  {
    title: 'Tune 51 Numbers at Once', rate: 54.6, vs: 'vs our bot before the tune, on maps the tuner never saw', games: 20480,
    text: 'SPSA nudged 51 of our constants a little each way at once, moved each toward whichever side won more, and repeated: 4.02 million games in nine hours. It shipped with one small turn-order rule.',
  },
  // references/EXPERIMENTS.md, "Strategy and economy" ("Monolith sieges on any map when their rate beats the team's
  // (48.3%: started ~r320, never cleared in time)").
  {
    title: 'Siege Every Monolith', rate: 48.3, vs: 'vs our bot at the time',
    text: 'Whenever sieging a Monolith would earn gems faster than the team already was, on any map, we started a siege. The sieges began around round 320, and none finished in time.',
  },
  // references/EXPERIMENTS.md, "Macro programme" (macro1: "every champion avoids a dominant enemy Prism 45.3"; each arm
  // 10k+ games against the bot at the time at 2x fuel).
  {
    title: 'Avoid Their Prism', rate: 45.3, vs: 'vs our bot at the time, both on double fuel',
    text: 'Once the enemy\'s Prism grew strong enough to beat any of ours, every one of our champions steered clear of her, and our Prism hunted theirs when ours was stronger. Giving her that much room lost.',
  },
  // references/EXPERIMENTS.md, "Macro programme" (macro5: "exclusive farm claims 36.7"; 10k+ games at 2x fuel).
  {
    title: 'Make Camp Claims Exclusive', rate: 36.7, vs: 'vs our bot at the time, both on double fuel',
    text: 'Once a champion claimed a camp, no teammate would farm it. It stopped two champions walking to the same camp, and lost badly.',
  },
  // references/EXPERIMENTS.md, "Strategy and economy" (ladder-motivated, lost locally: "the top teams' draft with Focus
  // Ren (42.3%)", 390 games, commit 6381814a). It shipped all the same as ladder version 19, and our own draft replaced it
  // two days later ("the new draft beats the old 69.3%", version 32): `git show 1d5ddf0:research/hyperion/CHANGES.md`,
  // items 10 and 30. "Hide Claims in Turn Order" (CHANGES 141, 49.9%) is left out: it was kept, and is in the final bot.
  {
    title: 'Copy the Top Teams\' Draft', rate: 42.3, vs: 'vs our bot on its own draft', games: 390,
    text: 'We copied the team the top ladder teams were drafting, with Ren built for Focus. It lost to our own bot in local tests, but we shipped it anyway. Two days later, a draft of our own beat it in 69.3% of games and replaced it.',
  },
  // references/CHANGES.md, 481 ("51.7% (51.3-52.2)" of 40,960 against the version before it; a team-game "kills -0.31,
  // deaths -0.51 ... gems tributed at round 600 +17.7"); still in the final bot (model/escape.cc, combat/fight.cc).
  {
    title: 'Drop Hopeless Chases', rate: 51.7, vs: 'vs our previous version', games: 40960,
    text: 'Before chasing an enemy, we played out its walk home with all our pursuers given every advantage. If even that landed no hit, we let it go. We made fewer kills but died less and farmed more, with about 18 more gems tributed by round 600.',
  },
  // references/CHANGES.md, 457 ("52.2% (51.7-52.6) of 40,960", held out, against the version before it); EXPERIMENTS.md,
  // "Willow arms (ocean, 2026-11-07)" ("Fish's Willow takes 2.8% of its team's camp gems and ours 12.7%"); still in the
  // final bot (combat/support.cc, economy/capture.cc).
  {
    title: 'Keep Willow With the Pack', rate: 52.2, vs: 'vs our previous version', games: 40960,
    text: 'Our healer Willow farmed on her own and held 12.7% of our camp gems, where Intercontinental Fish\'s held 2.8%. We had her stay within 2 tiles of the ally with the most teammates nearby, and leave a camp\'s capture to any ally standing on it with her.',
  },
  // references/CHANGES.md, 526 ("35.6% (35.0-36.3)" of 20,400 against our bot at 525; "the draft swap alone 29.0%"); kept
  // only as a sparring bot: the final draft has no required or banned picks.
  {
    title: 'Feed Vesper Instead of Prism', rate: 35.6, vs: 'vs our bot at the time, which drafted Prism', games: 20400,
    text: 'We built a version that never drafted Prism and fed its gold to Vesper Vale, as Intercontinental Fish did. Swapping the draft alone won 29%. With Vesper fed and a plan to stop the big tributes our bot\'s Prism made, it reached 35.6%.',
  },
  // references/EXPERIMENTS.md, "Camp aggro: waking a Monolith onto a nearer enemy is an even exchange; stopped" (first form
  // "50.0% of 40,960"; "Its woken camps dealt 77k to the enemy and 81k to us"; the later forms reach 1.2:1 and 1.84:1 but
  // "~5 fires per 100 games of a few hundred hp don't move games").
  {
    title: 'Wake a Monolith on Them', rate: 50.0, vs: 'vs our bot at the time', games: 40960,
    text: 'When an enemy stood nearer a sleeping Monolith than any of us, we woke it so it would hit them. It dealt 77,000 damage to them and 81,000 to us, since we stayed nearby to farm and fight. Better timing made the trade favorable, but it came up only about 5 times per 100 games, too rarely to matter.',
  },
];

/** Whether a change counts as a success: strictly over 50%. */
export const succeeded = (c: Change) => c.rate > 50;

/**
 * Draws changes from a shuffled bag, so every change shows once before any shows twice and none shows twice in a
 * row, across bags too.
 */
export class ChangeBag {
  private bag: Change[] = [];
  private last: Change | null = null;
  constructor(private readonly all: Change[] = CHANGES, private readonly random: () => number = Math.random) {}
  next(): Change {
    if (!this.bag.length) {
      const b = this.all.slice();
      for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(this.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
      // Drawn from the end: the new bag's first mustn't repeat the last one shown.
      if (b.length > 1 && b[b.length - 1] === this.last) [b[0], b[b.length - 1]] = [b[b.length - 1], b[0]];
      this.bag = b;
    }
    return (this.last = this.bag.pop()!);
  }
}
