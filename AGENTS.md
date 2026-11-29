# Agent guide

Always read `cambc-rules.yaml` if you haven't already. Your next message should mention reading the Cambridge Battlecode rules. If you are working on the postmortem, you can skip reading the yaml unless your task requires an understanding of the rules.

- [cambc-rules.yaml](cambc-rules.yaml): the game rules, engine-verified; it overrides `docs/`. Each entry states its rule on its own, with no citations, cross-references or sources (those go in `tools/probes/README.md`).
- [docs/api/cpp.md](docs/api/cpp.md) and [sdk/cpp/cambc.h](sdk/cpp/cambc.h): the C++ API.
- [tools/README.md](tools/README.md): every script.
- The rest of `docs/` (a generated mirror of the game site) and `tools/probes/` only when these can't answer.

The engine is cambc 5.0.1.
