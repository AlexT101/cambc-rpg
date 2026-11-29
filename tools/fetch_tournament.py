"""Download a tournament's bracket and our matches' replays, as replays/finals/ holds the Finals. Python 3.10+.

    py tools/fetch_tournament.py TOURNAMENT_ID --out replays/qualifiers [--all] [--threads 1]

Writes OUT/tournament.json (the bracket) and one group folder per match, laid out as fetch_replays.py's.
--all fetches every finished match in the bracket, not only ours."""

import argparse
import json
from pathlib import Path
import sys

import fetch_replays as fr


def main():
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("tournament")
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--all", action="store_true")
    p.add_argument("--web-cookie", type=Path, default=fr.WEB_COOKIE_FILE)
    args = p.parse_args()
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")
    if args.web_cookie.exists():
        fr.use_web_cookie(args.web_cookie)
    t = fr.get_json(f"/tournaments/{args.tournament}")
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "tournament.json").write_text(json.dumps(t, indent=1, ensure_ascii=False), encoding="utf-8")
    ours = lambda m: any(s and s["teamId"] == fr.MY_TEAM for s in (m["a"], m["b"]))
    matches = [m for m in t["bracket"] if m.get("groupId") and m["status"] == "finished" and (args.all or ours(m))]
    print(f"{t['tournament']['name']}: {len(matches)} matches -> {args.out}")
    failed = 0
    for i, m in enumerate(matches, 1):
        try:
            g = fr.get_json(f"/match-groups/{m['groupId']}")["group"]
            d, n = fr.download_group(args.out, g)
            print(f"[{i}/{len(matches)}] {m['code']} {d.name}" + (f" ({n} replays)" if n else " (cached)"))
        except Exception as e:
            failed += 1
            print(f"[{i}/{len(matches)}] FAILED {m['code']} {m['groupId']}: {e}", file=sys.stderr)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
