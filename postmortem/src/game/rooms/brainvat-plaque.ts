/** The brain in a vat's plaque (`brainvat.ts`), read with E. */

/**
 * Sources: the model names are the team's own account (the commits' trailers name Claude Opus 5.5; Codex's runs are
 * logged as gpt-6-astra in research/EXPERIMENTS.md); `git log main` (2,019 commits, 1,748 with a Claude co-author
 * trailer); research/CHANGES.md (entries to 532, results on 10,240-game fresh suites, SPRT early stopping in
 * tools/ab.py); AGENTS.md, cambc-rules.yaml and tools/probes/ (the engine-verified rules); handoffs under
 * research/EXPERIMENTS.md's Codex entries. The postmortem's painting-in-code and screenshot reviews: its README.
 */
export const VAT_PLAQUE = {
  label: 'Brain in a Vat',
  lines: [
    'This world was built with AI. Every building, room and prop not taken from the game\'s own art was painted in code by Claude Opus 5.5, from our descriptions.',
    'We described a place. Claude built it, took screenshots, picked them apart and fixed them, round after round, until it read right.',
    'Our bot was made the same way. We steered, and Claude Opus 5.5 and GPT-6 Astra wrote the code: 1,748 of the 2,019 commits on our main branch have Claude as a co-author.',
    'The agents worked side by side, each in its own copy of the repo, from one shared guide and a rulebook we had checked against the engine, so none of them had to guess the rules.',
    'No change went in just because an agent said it worked. Nearly every change was played against the bot before it, later over 10,240 games on freshly generated maps, and logged with its win rate. The log reached 532 entries.',
    'We decided what to try and the agents wrote the code. Test results decided almost everything that stayed.',
  ],
};
