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
  // research/CHANGES.md, 507 ("56.8% of 40,960 at the real budget", against the bot it branched from).
  {
    title: 'Load Up the Prism', rate: 56.8, vs: 'vs our previous version', games: 40960,
    text: 'Our team hands its captured gems to Prism. Every gem she carries adds Focus, so her spells hit harder and she wins duels against smaller bags.',
  },
  // research/CHANGES.md, 458 ("53.7% (53.2-54.1) of 40,960", held out).
  {
    title: 'Never Bank Small Bags', rate: 53.7, vs: 'vs our previous version', games: 40960,
    text: 'Champions stopped walking bags under 25 gems to the altar and kept farming instead. Our tributes grew from about 20 gems to about 40.',
  },
  // research/CHANGES.md, 407 ("80.6% on home-Monolith maps"; 124 games in EXPERIMENTS.md, "spawncamp (ocean, 2026-11-05)").
  {
    title: 'Siege the Monolith From Home', rate: 80.6, vs: 'vs our previous version, on maps with a Monolith in reach of our spawn', games: 124,
    text: 'When a Monolith can hit our spawn, we fight it from the spawn, where every turn ends with a full heal. It costs us time, not health.',
  },
  // research/CHANGES.md, 183 ("61.1% against the old bot", which always bought Treasure first: 101).
  {
    title: 'Price Every Emblem', rate: 61.1, vs: 'vs our version that always bought Treasure first',
    text: 'Each champion prices five emblems by how much farming they would save it, from its own income. Prospector became our usual first emblem.',
  },
  // research/CHANGES.md, 102 ("4-pick maps 60.0% of 330"; 53.0% over all maps).
  {
    title: 'Heart of Ruin Fourth', rate: 60.0, vs: 'vs our previous version, on maps with four picks', games: 330,
    text: 'On the ladder we won only 43% of four-pick games, the one pick count our draft left Heart of Ruin out of. So we made it our fourth pick.',
  },
  // research/CHANGES.md, 159 ("52.1%, fresh suite 52.5%").
  {
    title: 'Plan Wards in the Draft', rate: 52.1, vs: 'vs our previous version',
    text: 'Before the game starts, we choose a ward spot for every camp and altar: the one that sees the most hiding places. Surprise deaths fell by a quarter.',
  },
  // research/EXPERIMENTS.md, "Ladder-analysis ideas (2026-10-25, astraeus)", Prism Treasure first ("49.5% (46.5-52.4)", 1104 games).
  {
    title: 'Treasure First for Prism', rate: 49.5, vs: 'vs our bot at the time', games: 1104,
    text: 'Treasure\'s extra gold helped our other champions, so we tried it as Prism\'s first emblem too. Her usual Monster emblem\'s camp damage was worth more.',
  },
  // research/EXPERIMENTS.md, "Macro redesign, macro-3 (2026-10-30, ...)" ("Prism retain cap 150: 46.7% of 9356").
  {
    title: 'Cap Prism\'s Hoard', rate: 46.7, vs: 'vs our bot at the time', games: 9356,
    text: 'Prism banked her bag as soon as it reached 150 gems. It lost: every gem she carries adds Focus, so the hoard is her power.',
  },
  // research/EXPERIMENTS.md, "eris: macro strategies for a sparring partner (2026-10-25)", team hunt ("5 versions, best 49.5%").
  {
    title: 'Hunt Carriers as a Team', rate: 49.5, vs: 'vs our bot at the time, the best of five versions', games: 1104,
    text: 'Allies shared sightings of enemy gem carriers and ganged up to hunt them. Only about 7% of hunts got the kill, and the chasing cost us 7% of our camp damage and gold.',
  },
  // research/EXPERIMENTS.md, "Perma-lock when ahead (ocean, 2026-11-06)", Ahead holds ("All hands while an enemy is near: 36.8%").
  {
    title: 'Guard the Altar When Ahead', rate: 36.8, vs: 'vs our bot at the time, on maps with one altar',
    text: 'While we led on a map with one altar, our whole team rushed to guard it whenever an enemy came near. The guards ended up dead or idle.',
  },
  // research/EXPERIMENTS.md, "Macro rebuild, macro-2 (2026-10-30, ...)", E2 ("bank by walking, never by recall | 36.6 | 9356").
  {
    title: 'Bank by Walking Only', rate: 36.6, vs: 'vs our bot at the time', games: 9356,
    text: 'Our carriers walked every bag to an altar and never recalled home first. Recall is fast, safe travel: without it we collected 6.5% fewer gems.',
  },
  // research/CHANGES.md, 104 ("Weighting gold more lost (3x 46.9%)"); EXPERIMENTS.md, "Strategy and economy", ladder-motivated by Intercontinental Fish.
  {
    title: 'Triple the Value of Gold', rate: 46.9, vs: 'vs the same bot valuing gold as before',
    text: 'Intercontinental Fish farmed gold hard, so we valued gold three times higher when choosing camps. But our model already priced gold by the emblems it buys, and gems are what score.',
  },
  // research/CHANGES.md, 508 ("51.1% of 20,480 against 507"); EXPERIMENTS.md, "Macro programme" ("eoq-hi/lo below the
  // derived EOQ"); bots/finals/src/economy/bank.cc (`below_bank_floor`; Prism exempt through `retaining_gems`).
  {
    title: 'Bank When the Trip Pays', rate: 51.1, vs: 'vs our previous version', games: 20480,
    text: 'Instead of a fixed 25 gems, each champion works out the smallest bag worth a trip: larger for a long walk or fast farming, smaller while our carriers keep dying. Raising or lowering it only did worse. Prism still keeps her bag.',
  },
  // research/CHANGES.md, 37 ("52.6% (582), 55.2% at 100M"); still in the final bot (combat/plan.cc).
  {
    title: 'Try Every Order', rate: 52.6, vs: 'vs our previous version', games: 582,
    text: 'Each turn, a champion tries every legal order of its steps, dashes and attacks, on enemies and camps alike, and plays the best. A step only counts if an attack follows it.',
  },
  // research/CHANGES.md, 141 ("49.9%"); EXPERIMENTS.md, "Comms packing (2026-10-25, astraeus)" ("49.9% of 1104";
  // claims read from priorities "matched the ally's own in all 12260 reads").
  {
    title: 'Hide Claims in Turn Order', rate: 49.9, vs: 'vs our bot at the time', games: 1104,
    text: 'A team shares only 8 bytes, but a champion\'s turn priority shows to anyone who can see it. So we packed each champion\'s chosen camp into its priority. Allies read all 12,260 claims right, but the team played no better.',
  },
  // research/EXPERIMENTS.md, "Strategy and economy" ("an escort (a 150+ carrier waits for 2 allies) was level
  // locally ... scrims vs the top 5: 28-47 -> 26-49 and 24-51"): 50 of 150 over both sets.
  {
    title: 'Escort Big Bags', rate: 33.3, vs: 'in scrims against the ladder\'s top five teams (37.3% without it)', games: 150,
    text: 'A champion carrying 150 gems or more waited for two allies before walking to the altar. Against our own bot it played level, so we tried it on the ladder. There it lost.',
  },
  // research/EXPERIMENTS.md, "Draft lab draft2 and counter-aware drafting (2026-10-30)" ("counters (fixed) ... against
  // the no-counter refit 48.4%"; "Re-ranking changes the team on ~11% of maps (near ties)"; 10,240 games each).
  {
    title: 'Counter the Enemy\'s Draft', rate: 48.4, vs: 'vs the same draft without counter-picks', games: 10240,
    text: 'Our draft model learned which champions beat which, and re-ranked its team after each enemy pick. It changed our team on only about 1 map in 9, all near ties, and re-ranking spent fuel the draft needed elsewhere.',
  },
  // research/CHANGES.md, 321 ("54.6% (53.9-55.3) of 20,480", with the ostrich's turn-order rule); EXPERIMENTS.md, "The
  // ostrich and SPSA-tuned constants" (51 constants, 4.02M games; the held-out suites never in the tuning pool).
  {
    title: 'Tune 51 Numbers at Once', rate: 54.6, vs: 'vs our bot before the tune, on maps the tuner never saw', games: 20480,
    text: 'SPSA nudged 51 of our constants a little each way at once, moved each toward whichever side won more, and repeated: 4.02 million games in nine hours. It shipped with one small turn-order rule.',
  },
  // research/EXPERIMENTS.md, "Strategy and economy" ("Monolith sieges on any map when their rate beats the team's
  // (48.3%: started ~r320, never cleared in time)").
  {
    title: 'Siege Every Monolith', rate: 48.3, vs: 'vs our bot at the time',
    text: 'Whenever a Monolith siege would earn faster than the team was earning, on any map, we laid one. The sieges started around round 320 and never cleared it in time.',
  },
  // research/EXPERIMENTS.md, "Macro programme" (macro1: "every champion avoids a dominant enemy Prism 45.3"; each arm
  // 10k+ games against the bot at the time at 2x fuel).
  {
    title: 'Avoid Their Prism', rate: 45.3, vs: 'vs our bot at the time, both on double fuel',
    text: 'Once the enemy\'s Prism grew strong enough to beat any of ours, every one of our champions steered clear of her. Giving her that much room lost.',
  },
  // research/EXPERIMENTS.md, "Macro programme" (macro5: "exclusive farm claims 36.7"; 10k+ games at 2x fuel).
  {
    title: 'Make Camp Claims Exclusive', rate: 36.7, vs: 'vs our bot at the time, both on double fuel',
    text: 'Once a champion claimed a camp, no teammate would farm it. It stopped two champions walking to the same camp, and lost badly.',
  },
  // research/EXPERIMENTS.md, "Strategy and economy" (ladder-motivated, lost locally: "the top teams' draft with Focus
  // Ren (42.3%)").
  {
    title: 'Copy the Top Teams\' Draft', rate: 42.3, vs: 'vs our bot on its own draft',
    text: 'We tried the team the top ladder teams were drafting, with Ren built for Focus, in place of our own draft. Our own draft beat it.',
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
