"""Print candidate Strava matches for every free-exercise-db entry (curation aid)."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from lib_names import norm_tokens, strava_display  # noqa: E402

root = Path(__file__).parent / "sources"
strava = json.loads((root / "strava_exercises.json").read_text())["groups"]
fedb = json.loads((root / "free-exercise-db" / "exercises.json").read_text())

S = []
for g, ids in strava.items():
    for sid in ids:
        name = strava_display(sid, g)
        S.append((sid, g, name, norm_tokens(name)))

EQUIP = {"barbell", "dumbbell", "kettlebell", "cable", "machine", "smith", "band", "medball", "swissball",
         "ezbar", "trapbar", "plate", "landmine", "suspension", "sled", "sandbag"}


def score(a, b):
    sa, sb = set(a), set(b)
    if not sa or not sb:
        return 0.0
    j = len(sa & sb) / len(sa | sb)
    ea, eb = sa & EQUIP, sb & EQUIP
    if ea and eb and not (ea & eb):
        j *= 0.6
    return j


cats = set(sys.argv[1:]) or None
for x in sorted(fedb, key=lambda x: (x["category"], x["name"].lower())):
    if cats and x["category"] not in cats:
        continue
    t = norm_tokens(x["name"])
    ranked = sorted(((score(t, s[3]), s) for s in S), key=lambda r: -r[0])[:2]
    exact = [s for s in S if sorted(s[3]) == sorted(t)]
    if exact:
        print(f"= {x['id']} => {exact[0][0]}")
    else:
        c = " | ".join(f"{r[1][0]} {r[0]:.2f}" for r in ranked)
        print(f"? {x['id']} [{x['equipment'] or '-'}] => {c}")
