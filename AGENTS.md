# Agent guide

This repo is Pantheon's postmortem of Cambridge Battlecode Autumn 2026: a small open-world retro RPG, live at https://cambc.alext.app/. Read [docs/README.md](docs/README.md) before working on it.

Work goes on `main`. Pushing to `prod` releases the site, so push there only when asked.

The root commit is our competition repo's history, squashed. What the postmortem still uses from it is in [references/](references/) (docs/README.md, "References"), including [cambc-rules.yaml](references/cambc-rules.yaml), the game's rules: read it when a task depends on them, such as a claim about the game in the text, or a minigame that follows the game's own rules.

The live site lets browsers cache `/assets/` and `/baked/` for a year without checking for a newer copy (`vercel.json`), so a file there must never change under the same name:

- Put an image, JSON file or script the code loads in `src/` and import it, so Vite gives it a hashed name; don't load it from `public/` by a fixed path. `public/` is only for files that need a fixed address (`og.png`, `icon.svg`) and for the bakes.
- A bake's file name is its key, and the key doesn't see the drawing code. If a change alters what `npm run bake` draws for the same island (the coastline cut, the ground worker, the colour snapping), bump `BAKE_VERSION` in `src/game/ground.ts`, rebake and delete the old images. Otherwise returning visitors keep the old ground.
