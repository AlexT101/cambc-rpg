# Agent guide

Always read `cambc-rules.yaml` if you haven't already. Your next message should mention reading the Cambridge Battlecode rules. If you are working on the postmortem, you can skip reading the yaml unless your task requires an understanding of the rules.

- [cambc-rules.yaml](cambc-rules.yaml): the game rules, engine-verified; it overrides `docs/`. Each entry states its rule on its own, with no citations, cross-references or sources (those go in `tools/probes/README.md`).
- [docs/api/cpp.md](docs/api/cpp.md) and [sdk/cpp/cambc.h](sdk/cpp/cambc.h): the C++ API.
- [tools/README.md](tools/README.md): every script.
- The rest of `docs/` (a generated mirror of the game site) and `tools/probes/` only when these can't answer.

The engine is cambc 5.0.1.

This repo is the private `cambc-rpg` (remote `origin`), worked on `main`. Its root commit squashes the history of the public `cambc-autumn` up to the end of the competition. That repo is no longer a remote, and nothing here goes to it. The live postmortem site deploys from `prod`.

## The postmortem

Read [postmortem/README.md](postmortem/README.md) before working on it. The live site, https://cambc.alext.app/, lets browsers cache `/assets/` and `/baked/` for a year without checking for a newer copy (`postmortem/vercel.json`), so a file there must never change under the same name:

- Put an image, JSON file or script the code loads in `postmortem/src/` and import it, so Vite gives it a hashed name; don't load it from `postmortem/public/` by a fixed path. `public/` is only for files that need a fixed address (`og.png`, `icon.svg`) and for the bakes.
- A bake's file name is its key, and the key doesn't see the drawing code. If a change alters what `npm run bake` draws for the same island (the coastline cut, the ground worker, the colour snapping), bump `BAKE_VERSION` in `postmortem/src/game/ground.ts`, rebake and delete the old images. Otherwise returning visitors keep the old ground.
