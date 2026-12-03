/** The brain in a vat's plaque (`brainvat.ts`), read with E. */

/**
 * Sources: the model names are the team's own account (the commits' trailers name Claude Opus 5.5; Codex's runs are
 * logged as gpt-6-astra in references/EXPERIMENTS.md); references/CHANGES.md (results on 10,240-game fresh suites);
 * the research notes' size: every .md under research/ comes to 29,090 lines (EXPERIMENTS.md 19,318, CHANGES.md
 * 5,092). The sound harness: docs/SOUNDS.md and scripts/sound/lab.ts. The postmortem's painting-in-code: its README.
 */
export const VAT_PLAQUE = {
  label: 'Brain in a Vat',
  lines: [
    'This game was almost fully built with AI. Every building, room, and prop not taken from the Cambridge Battlecode assets was designed by Claude Opus 5.5, from our descriptions.',
    'We found the sound effects on open-source platforms, but AI built a harness for us to test dozens of sound effect variants within the game.',
    'Our bot was made mostly the same way. We came up with ideas or experiments to try, and Claude Opus 5.5 and GPT-6 Astra wrote the code.',
    'To prevent overfitting or nonsensical features, we reviewed the premise behind every change and tested across thousands of freshly generated maps.',
    'In the end, our research notes were over 29,000 lines long.',
  ],
};
