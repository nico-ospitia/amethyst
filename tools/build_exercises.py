"""Build Amethyst's exercise database.

Inputs (tools/sources, tools/curation):
  strava_exercises.json   Strava's 656 strength exercise ids by group
  free-exercise-db/       open exercise database (public domain), with photos
  curation/fedb_map.txt   hand-made merge / nearest-Strava decisions
  curation/es.tsv         Spanish names and Spanish search aliases
  curation/aliases.tsv    extra English aliases
  curation/own.tsv        exercises that neither list has
  curation/instructions.txt   how to do the ones that the open database doesn't explain, and where that comes from
  curation/steps_es.tsv   every step in Spanish, by its English text
  curation/needs.txt      a bench, a rack, a box… what an exercise needs besides its equipment
  muscles.py              primary / secondary muscles per exercise

Outputs:
  public/data/exercises.json      compact list used by the app
  public/data/instructions.json   step-by-step instructions (lazy loaded)
  public/data/instructions-es.json   the same steps in Spanish (loaded only when the app is in Spanish)
  tools/out/needs_es.tsv          records still missing a Spanish name
"""
from __future__ import annotations

import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
from lib_names import norm_tokens, strava_display  # noqa: E402
from muscles import MUSCLES as FINE_MUSCLES, refine  # noqa: E402

ROOT = HERE.parent
SRC = HERE / "sources"
CUR = HERE / "curation"
OUT = ROOT / "public" / "data"

strava_groups: dict[str, list[str]] = json.loads((SRC / "strava_exercises.json").read_text())["groups"]
fedb: list[dict] = json.loads((SRC / "free-exercise-db" / "exercises.json").read_text())
fedb_by_id = {x["id"]: x for x in fedb}

S_GROUP = {sid: g for g, ids in strava_groups.items() for sid in ids}
S_NAME = {sid: strava_display(sid, g) for sid, g in S_GROUP.items()}

# ------------------------------------------------------------------ curation map
merge: dict[str, str] = {}   # fedb -> strava
near: dict[str, str] = {}    # fedb -> strava
drop_auto: set[str] = set()
borrow: dict[str, str] = {}  # strava -> fedb (photos)
errors = []
for ln, raw in enumerate((CUR / "fedb_map.txt").read_text().splitlines(), 1):
    line = raw.split("#", 1)[0].strip() if not raw.lstrip().startswith("@") else raw.strip()
    if not line:
        continue
    if line.startswith("@"):
        sid, fid = line[1:].split()
        if sid not in S_GROUP:
            errors.append(f"line {ln}: unknown strava id {sid}")
        if fid not in fedb_by_id:
            errors.append(f"line {ln}: unknown fedb id {fid}")
        borrow[sid] = fid
        continue
    parts = line.split()
    if len(parts) != 3:
        errors.append(f"line {ln}: bad line {raw!r}")
        continue
    fid, op, sid = parts
    if fid not in fedb_by_id:
        errors.append(f"line {ln}: unknown fedb id {fid}")
    if sid not in S_GROUP:
        errors.append(f"line {ln}: unknown strava id {sid}")
    if op == "m":
        merge[fid] = sid
    elif op == "n":
        near[fid] = sid
    elif op == "x":
        drop_auto.add(fid)
    else:
        errors.append(f"line {ln}: bad op {op}")

# automatic exact matches
s_tok = {sid: sorted(norm_tokens(n)) for sid, n in S_NAME.items()}
tok_index = defaultdict(list)
for sid, t in s_tok.items():
    tok_index[tuple(t)].append(sid)
for x in fedb:
    fid = x["id"]
    if fid in merge or fid in near or fid in drop_auto:
        continue
    hits = tok_index.get(tuple(sorted(norm_tokens(x["name"]))))
    if hits:
        merge[fid] = hits[0]

# one fedb per Strava record
taken: dict[str, str] = {}
for fid, sid in list(merge.items()):
    if sid in taken:
        errors.append(f"{sid} merged twice: {taken[sid]} and {fid}")
    taken[sid] = fid

if errors:
    print("\n".join(errors))
    sys.exit(1)

# ------------------------------------------------------------------ attributes
MUSCLES = ["abdominals", "abductors", "adductors", "biceps", "calves", "chest", "forearms", "glutes",
           "hamstrings", "lats", "lower back", "middle back", "neck", "quadriceps", "shoulders", "traps",
           "triceps", "full body"]

GROUP_MUSCLES = {
    "Bench Press": (["chest"], ["triceps", "shoulders"]),
    "Calf Raise": (["calves"], []),
    "Cardio": (["full body"], []),
    "Carry": (["forearms", "traps"], ["abdominals", "shoulders"]),
    "Chop": (["abdominals"], ["shoulders"]),
    "Core": (["abdominals"], []),
    "Curl": (["biceps"], ["forearms"]),
    "Deadlift": (["hamstrings", "glutes"], ["lower back", "quadriceps", "traps", "forearms"]),
    "Flye": (["chest"], ["shoulders"]),
    "Hip Raise": (["glutes"], ["hamstrings"]),
    "Hip Stability": (["glutes", "abductors"], []),
    "Hip Swing": (["glutes", "hamstrings"], ["lower back", "shoulders"]),
    "Hyperextension": (["lower back"], ["glutes", "hamstrings"]),
    "Lateral Raise": (["shoulders"], ["traps"]),
    "Leg Curl": (["hamstrings"], ["glutes", "calves"]),
    "Leg Raise": (["abdominals"], []),
    "Lunge": (["quadriceps", "glutes"], ["hamstrings", "calves"]),
    "Olympic Lift": (["quadriceps", "glutes", "hamstrings"], ["traps", "shoulders", "lower back"]),
    "Plank": (["abdominals"], ["shoulders"]),
    "Plyo": (["quadriceps", "glutes"], ["calves", "hamstrings"]),
    "Pull Up": (["lats"], ["biceps", "middle back"]),
    "Push Up": (["chest"], ["triceps", "shoulders"]),
    "Row": (["middle back", "lats"], ["biceps", "shoulders"]),
    "Shoulder Press": (["shoulders"], ["triceps"]),
    "Shoulder Stability": (["shoulders"], ["traps", "middle back"]),
    "Shrug": (["traps"], ["forearms"]),
    "Sit Up": (["abdominals"], []),
    "Squat": (["quadriceps", "glutes"], ["hamstrings", "calves"]),
    "Total Body": (["full body"], []),
    "Triceps Extension": (["triceps"], []),
    "Warm Up": (["full body"], []),
    "Hip Thrust": (["glutes"], ["hamstrings"]),
    "Lower Leg": (["calves"], []),
    "Quad Extension": (["quadriceps"], []),
}

# keyword refinements on Strava ids: (regex, primary, secondary)
KW_MUSCLES = [
    (r"WRIST|ROLLER", ["forearms"], []),
    (r"BANDED_HAMSTRING_CURL", ["hamstrings"], []),
    (r"REAR_DELT|REVERSE_FLY|PULLAPART|PULL_APART", ["shoulders"], ["middle back", "traps"]),
    (r"MUSCLE_UP", ["lats", "triceps"], ["chest", "biceps"]),
    (r"RING_DIP|CHEST_DIP", ["chest", "triceps"], ["shoulders"]),
    (r"ROPE_CLIMB", ["lats", "biceps"], ["forearms"]),
    (r"HANDSTAND|PIKE_PUSH|MILITARY_PRESS_UP|SHOULDER_FOCUSED", ["shoulders", "triceps"], []),
    (r"DIAMOND", ["triceps", "chest"], ["shoulders"]),
    (r"AROUND_THE_WORLD|HALO", ["shoulders"], ["abdominals"]),
    (r"GOOD_MORNING", ["hamstrings"], ["lower back", "glutes"]),
    (r"RDL|ROMANIAN|STRAIGHT_LEG_DEADLIFT", ["hamstrings"], ["glutes", "lower back"]),
    (r"^STEP_UP|STEP_UPS|STEP_DOWN", ["quadriceps", "glutes"], ["hamstrings"]),
    (r"SIDE_LUNGE|LATERAL_LUNGE|COSSACK|SKATER", ["quadriceps", "adductors", "glutes"], []),
    (r"COPENHAGEN", ["adductors"], ["abdominals"]),
    (r"MEDICINE_BALL|BALL_SLAMS", ["shoulders", "abdominals"], ["lats"]),
    (r"CROSS_KNEE_STRIKE", ["abdominals"], []),
    (r"FACE_PULL", ["shoulders", "traps"], ["middle back"]),
    (r"ROLL_DOWN", ["lower back"], ["hamstrings"]),
    (r"BACK_EXTENSION|SUPERMAN", ["lower back"], ["glutes", "hamstrings"]),
    (r"PULLOVER", ["lats"], ["chest", "triceps"]),
    (r"SLED_PULL|SLED_PUSH", ["quadriceps", "glutes"], ["hamstrings", "calves"]),
    (r"SHOULDER_TAP", ["abdominals"], ["shoulders"]),
    (r"LANDMINE_SQUAT_AND_PRESS", ["shoulders", "quadriceps"], ["glutes", "triceps"]),
    (r"WALL_WALK", ["shoulders"], ["abdominals"]),
    (r"UPRIGHT_ROW", ["shoulders", "traps"], ["biceps"]),
    (r"SCAPULAR_RETRACTION", ["middle back", "traps"], []),
    (r"SERRATUS", ["chest", "shoulders"], []),
    (r"JUMP_SHRUG", ["traps"], ["quadriceps", "glutes"]),
    (r"PRESS_UP_POSITION", ["abdominals"], ["shoulders"]),
    (r"MACHINE_LEG_EXTENSION|SISSY|WALL_SIT|QUAD_EXTENSION", ["quadriceps"], []),
    (r"SQUAT_TO_CALF_RAISE", ["quadriceps"], ["calves", "glutes"]),
    (r"THRUSTER|DEVIL_PRESS|CLEAN_AND_PRESS|SQUAT_SNATCH", ["full body"], ["quadriceps", "shoulders"]),
    (r"CLAMS|ABDUCTOR|ABDUCTION|LATERAL_WALK|FIRE_HYDRANT", ["abductors", "glutes"], []),
    (r"ADDUCTION", ["adductors"], []),
    (r"SL_ISO_HAMSTRING|HAMSTRING_WALKOUT|NORDIC|GLUTE_HAM", ["hamstrings"], ["glutes", "calves"]),
    (r"KNEE_DRIVE", ["quadriceps", "abdominals"], []),
    (r"GHD_BACK", ["lower back"], ["glutes", "hamstrings"]),
    (r"STRAIGHT_ARM_PULLDOWN", ["lats"], ["triceps"]),
    (r"JM_PRESS", ["triceps"], ["chest"]),
    (r"TIBIALIS|TOE_RAISE", ["calves"], []),
    (r"DEAD_HANG|BAR_HOLDS", ["forearms"], ["lats"]),
    (r"OVERHEAD_CARRY|OVERHEAD_WALK", ["shoulders"], ["abdominals", "traps"]),
]
WARMUP_KW = [
    (r"QUADRUPED_ROCKING", ["glutes", "lower back"]), (r"QUADRUPED", ["middle back", "lower back"]),  # on hands and knees
    (r"HAMSTRING", ["hamstrings"]), (r"QUAD", ["quadriceps"]), (r"CALF|SOLEUS|HEEL|ANKLE|TOE", ["calves"]),
    (r"HIP_FLEXOR", ["quadriceps"]), (r"CHEST", ["chest"]), (r"LAT_|LAT$", ["lats"]), (r"TRICEP", ["triceps"]),
    (r"BICEP", ["biceps"]), (r"SHOULDER|ARM_CIRCLES|SLEEPER|ARM_SWING", ["shoulders"]), (r"NECK", ["neck"]),
    (r"PIRIFORMIS|PIGEON|HIP|NINETY", ["glutes"]), (r"SPINAL|THORACIC|CAT_COW|COBRA|THREAD", ["middle back", "lower back"]),
    (r"LEG_SWING|LEG_CIRCLES|HIGH_KICK", ["hamstrings", "adductors"]), (r"KNEE", ["quadriceps", "glutes"]),
]

EQUIP_RULES = [
    (r"SMITH", "smith machine"), (r"EZ_BAR", "ez bar"), (r"TRAP_BAR", "trap bar"), (r"LANDMINE|T_BAR", "landmine"),
    (r"BARBELL|SNATCH_GRIP|RACK_PULL|SUMO_DEADLIFT|CONVENTIONAL|BENCH_PRESS_GENERIC|SKULL_CRUSHER$|JM_PRESS|Z_PRESS|"
     r"ZERCHER|GOOD_MORNING$|PUSH_PRESS$|PUSH_JERK|SPLIT_JERK|CLEAN_AND_JERK|^CLEAN$|SNATCH_BALANCE|MUSCLE_SNATCH|"
     r"MUSCLE_CLEAN|CLUSTER|OVERHEAD_SQUAT|BEHIND_THE_NECK|THRUSTERS$|STAGGERED_RDLS", "barbell"),
    (r"DUMBBELL|_DB_|ONE_HAND_DUMBBELL|GOBLET|RENEGADE|ARNOLD|CONCENTRATION|SPIDER_CURL|"
     r"DRAG_CURL", "dumbbell"),
    (r"KETTLEBELL|^KB_|TURKISH", "kettlebell"),
    (r"CABLE|BAYESIAN|PRESSDOWN|PUSHDOWN|PULLDOWN|FACE_PULL|PALLOF|WOODCHOP|ROPE_CABLE", "cable"),
    (r"MACHINE|PEC_DECK|LEG_PRESS|HACK_SQUAT|BELT_SQUAT|PENDULUM_SQUAT|REVERSE_HYPER", "machine"),
    (r"ASSAULT_BIKE|ROWING_MACHINE|SKI_ERG|STAIRMASTER", "cardio machine"),
    (r"BAND|SPANISH_SQUAT", "band"), (r"MEDICINE_BALL|BALL_SLAMS|WALL_BALL", "medicine ball"),
    (r"SWISS|BOSU", "swiss ball"), (r"PLATE", "plate"), (r"SUSPENSION|(?:^|_)RING_", "suspension"),
    (r"SLED", "sled"), (r"SANDBAG", "sandbag"), (r"BOX", "box"),
    (r"PULL_UP|CHIN_UP|MUSCLE_UP|TOES_TO_BAR|HANGING|DEAD_HANG|BAR_HOLDS|FRONT_LEVER|ROPE_CLIMB|"
     r"LEG_RAISE_PARALLEL|BODY_WEIGHT_DIP|TRICEP_DIP|CHEST_DIP", "pull-up bar"),
    (r"GHD|GLUTE_HAM", "machine"), (r"BATTLE_ROPES|JUMP_ROPE|DOUBLE_UNDERS|TIRE", "other"),
]
FEDB_EQUIP = {"barbell": "barbell", "dumbbell": "dumbbell", "kettlebells": "kettlebell", "cable": "cable",
              "machine": "machine", "body only": "bodyweight", "bands": "band", "medicine ball": "medicine ball",
              "exercise ball": "swiss ball", "foam roll": "foam roller", "e-z curl bar": "ez bar", "other": "other",
              None: "bodyweight"}


EQUIP_OVERRIDE = {
    "RUNNING": ["bodyweight"], "FARMERS_WALK": ["dumbbell", "kettlebell"], "FARMERS_CARRY": ["dumbbell", "kettlebell"],
    "SUITCASE_CARRY": ["dumbbell", "kettlebell"], "OVERHEAD_CARRY": ["dumbbell", "kettlebell", "plate"],
    "CARRY_GENERIC": ["dumbbell", "kettlebell"], "OVERHEAD_WALK": ["dumbbell", "kettlebell", "plate"],

    # Done with a weight, though their Strava name doesn't say so. The equipment is the one their tutorials use
    # (Runna's help center first; where they agree, the one named first). With both a dumbbell and a kettlebell,
    # the first is the one the app names ("Per kettlebell").
    "DOUBLE_ARM_SNATCH": ["kettlebell", "dumbbell"], "DOUBLE_ARM_CLEAN_AND_PRESS": ["kettlebell", "dumbbell"],
    "SINGLE_ARM_SNATCH": ["dumbbell", "kettlebell"], "SINGLE_ARM_HANG_SNATCH": ["dumbbell", "kettlebell"],
    "SINGLE_ARM_CLEAN_AND_PRESS": ["dumbbell", "kettlebell"], "DEVIL_PRESS": ["dumbbell"],
    "JUMP_SHRUG": ["barbell", "dumbbell"], "THRUSTER": ["barbell", "dumbbell", "kettlebell"],
    "LOPSIDED_SQUAT": ["kettlebell"], "STEP_OUT_SWING": ["kettlebell"],
    "LUNGE_AND_PRESS": ["dumbbell", "kettlebell"], "OVERHEAD_LUNGE": ["barbell", "dumbbell", "kettlebell", "plate"],
    "STRAIGHT_LEG_DEADLIFT": ["barbell", "dumbbell", "kettlebell"],
    "ROMANIAN_DEADLIFTS": ["barbell", "dumbbell", "kettlebell"],
    "SINGLE_LEG_STRAIGHT_LEG_DEADLIFT": ["kettlebell", "dumbbell"],
    "BENT_OVER_ROW": ["barbell", "dumbbell", "kettlebell"], "SEAL_ROW": ["barbell", "dumbbell"],
    "GORILLA_ROW": ["kettlebell", "dumbbell"], "CHEST_PRESS": ["machine", "cable", "dumbbell"],
    "PAUSED_BENCH_PRESS": ["barbell"], "FLOOR_BENCH_PRESS": ["barbell", "dumbbell"],
    "INCLINE_REVERSE_FLY": ["dumbbell"], "INCLINE_W_RAISE": ["dumbbell"], "INCLINE_L_RAISE": ["dumbbell"],
    "FLOOR_SEATED_DOUBLE_ARM_SHOULDER_PRESS": ["dumbbell", "kettlebell"],
    "FLOOR_SEATED_SINGLE_ARM_SHOULDER_PRESS": ["dumbbell", "kettlebell"],
    "TWENTY_ONES_BICEP_CURL": ["barbell", "ez bar", "dumbbell"], "WRIST_ROLLER": ["other", "plate"],
    "STANDING_ROTATIONAL_CHOP": ["cable", "band"], "HALF_KNEELING_ROTATIONAL_CHOP": ["cable", "band"],
    "SIDE_BEND": ["dumbbell", "kettlebell"], "CRUNCH_AND_PRESS": ["dumbbell", "kettlebell"],
    "WEIGHTED_DECLINE_CRUNCH": ["plate", "dumbbell"], "WEIGHTED_TOE_TAPS": ["dumbbell", "kettlebell"],
    "PLANK_PULL_THROUGH": ["dumbbell", "kettlebell", "sandbag"], "ROLL_DOWN": ["kettlebell", "dumbbell", "barbell"],

    # The barbell's rule matches them too
    "CABLE_GOOD_MORNING": ["cable"], "DUMBBELL_PUSH_PRESS": ["dumbbell"], "DUMBBELL_THRUSTERS": ["dumbbell"],
}


def tidy(steps: list[str]) -> list[str]:
    """The open database's steps without empty ones, double spaces and leftovers of the pages they come from."""
    steps = [re.sub(r"(?<=[.!?]) ?(li>|\d|v)$", "", re.sub(r"\s+", " ", s).strip()) for s in steps]
    return [s if s[-1] in ".!?:)" else s + "." for s in steps if s]


def fedb_equipment(x: dict) -> list[str]:
    n = x["name"].lower()
    eq = FEDB_EQUIP[x["equipment"]]
    if eq == "other":
        for pat, e in ((r"suspended|straps", "suspension"), (r"sled|prowler", "sled"), (r"plate", "plate"),
                       (r"band", "band"), (r"pull[- ]?ups?|chin|dip|hang|muscle up|bar\b", "pull-up bar"),
                       (r"box", "box"), (r"kettlebell", "kettlebell")):
            if re.search(pat, n):
                return [e]
    return [eq]


def strava_equipment(sid: str) -> list[str]:
    if sid in EQUIP_OVERRIDE:
        return list(EQUIP_OVERRIDE[sid])
    out = []
    for pat, eq in EQUIP_RULES:
        if re.search(pat, sid) and eq not in out:
            out.append(eq)
    if "smith machine" in out and "machine" in out:
        out.remove("machine")
    if "landmine" in out and "barbell" not in out:
        out.append("barbell")
    return out or ["bodyweight"]


def strava_muscles(sid: str, group: str):
    if group == "Warm Up":
        for pat, m in WARMUP_KW:
            if re.search(pat, sid):
                return list(m), []
        return ["full body"], []
    for pat, p, s in KW_MUSCLES:
        if re.search(pat, sid):
            return list(p), list(s)
    p, s = GROUP_MUSCLES[group]
    return list(p), list(s)


STRETCH_RX = r"STRETCH|POSE|COBRA|CHILDS"
TIME_IDS = {"WALL_SIT", "DEAD_HANG", "BAR_HOLDS", "HANDSTAND_HOLD", "FRONT_LEVER_HOLD", "SL_ISO_HAMSTRING_HOLD",
            "STAIRMASTER", "BATTLE_ROPES", "JUMP_ROPE", "HIGH_KNEES", "SKI_MOGULS", "AGILITY_LADDER",
            "CARDIO_CORE_CRAWL", "CARDIO_GENERIC", "BEAR_CRAWL", "MOUNTAIN_CLIMBER", "CROSS_BODY_MOUNTAIN_CLIMBER",
            "WALL_WALK", "DUCK_WALK", "MODIFIED_FRONT_LEVER"}
DIST_IDS = {"RUNNING", "ROWING_MACHINE", "SKI_ERG", "ASSAULT_BIKE"}
WDIST_IDS = {"FARMERS_WALK", "FARMERS_CARRY", "SUITCASE_CARRY", "OVERHEAD_CARRY", "CARRY_GENERIC", "SLED_PUSH",
             "SLED_PULL", "OVERHEAD_WALK"}
LOAD_EQ = {"barbell", "dumbbell", "kettlebell", "cable", "machine", "smith machine", "ez bar", "trap bar",
           "landmine", "plate", "medicine ball", "sled", "sandbag"}


LOADED_GROUPS = {"Bench Press", "Calf Raise", "Curl", "Deadlift", "Flye", "Hip Raise", "Hip Swing", "Lateral Raise",
                 "Leg Curl", "Lunge", "Olympic Lift", "Row", "Shoulder Press", "Shrug", "Squat", "Triceps Extension",
                 "Hip Thrust", "Chop", "Quad Extension", "Hyperextension"}


def strava_tracking(sid: str, group: str, eq: list[str]) -> str:
    if sid.endswith("_GENERIC") and not eq and group in LOADED_GROUPS:
        return "wr"
    if sid in DIST_IDS:
        return "dist"
    if sid in WDIST_IDS:
        return "wdist"
    if sid in TIME_IDS or sid.endswith("_HOLD") or (group == "Plank" and not re.search(r"TWIST|PULL_THROUGH|ARM_RAISE|PUSH_UP", sid)):
        return "time"
    if group == "Warm Up":
        return "time" if re.search(STRETCH_RX, sid) else "reps"
    if sid.startswith("ASSISTED_") or "ASSISTED" in sid:
        return "assist"
    if sid.startswith("WEIGHTED_"):
        return "wr"
    if set(eq) & LOAD_EQ:
        return "wr"
    return "reps"


def fedb_tracking(x: dict, eq: list[str]) -> str:
    n = x["name"].lower()
    cat = x["category"]
    if cat == "stretching":
        return "reps" if re.search(r"circle|swing|leg raises|kick|hop|lunge|squat|inchworm|groiner", n) else "time"
    if cat == "cardio":
        return "time" if re.search(r"stair|step mill|rope", n) else "dist"
    if re.search(r"walk|carry|drag|prowler|yoke|rickshaw carry|conan", n) and cat in ("strongman",):
        return "wdist"
    if re.search(r"\bplank\b|side bridge|isometric|hold|hang\b|vacuum|wall sit|crucifix", n):
        return "time"
    if set(eq) & LOAD_EQ or x["equipment"] in ("other",) and cat in ("strongman", "powerlifting"):
        return "wr"
    if x["equipment"] in ("body only", None, "exercise ball", "foam roll") or eq[0] in ("suspension", "pull-up bar", "box"):
        return "reps"
    return "wr"


def category_for_group(group: str) -> str:
    return {"Cardio": "cardio", "Warm Up": "stretching", "Plyo": "plyometrics", "Olympic Lift": "olympic"}.get(group, "strength")


FEDB_CAT = {"olympic weightlifting": "olympic"}

# ------------------------------------------------------------------ translations / aliases
def read_tsv(path: Path) -> dict[str, list[str]]:
    out = {}
    if not path.exists():
        return out
    for raw in path.read_text().splitlines():
        if not raw.strip() or raw.startswith("#"):
            continue
        parts = raw.split("|")
        key = parts[0].strip()
        if key in out:
            raise SystemExit(f"duplicate key {key} in {path.name}")
        out[key] = [p.strip() for p in parts[1:]]
    return out


ES = {}
for es_file in sorted(CUR.glob("es*.tsv")):   # id|spanish name|alias1;alias2
    ES.update(read_tsv(es_file))
EN_ALIAS = read_tsv(CUR / "aliases.tsv")  # id|alias1;alias2

# ------------------------------------------------------------------ records
records = []
instructions = {}
merged_into = {sid: fid for fid, sid in merge.items()}


def clean_fedb_name(name: str) -> str:
    return re.sub(r"\s+", " ", name.replace(" - ", " – ")).strip()


for group, ids in strava_groups.items():
    for sid in ids:
        fid = merged_into.get(sid)
        f = fedb_by_id.get(fid) if fid else None
        eq = strava_equipment(sid)
        if sid.endswith("_GENERIC") and eq == ["bodyweight"] and group in LOADED_GROUPS:
            eq = []  # a generic "Row" or "Curl" can be done with anything
        pm, sm = strava_muscles(sid, group)
        if f:
            fe = FEDB_EQUIP[f["equipment"]]
            if fe not in ("bodyweight", "other") and fe not in eq and sid not in EQUIP_OVERRIDE:
                eq = [e for e in eq if e != "bodyweight"] + [fe]
            pm = [m for m in f["primaryMuscles"]] or pm
            sm = [m for m in f["secondaryMuscles"] if m not in pm]
            if f.get("instructions") and sid != "RUNNING":  # those are for a treadmill
                instructions[sid] = tidy(f["instructions"])
        rec = {
            "id": sid, "en": S_NAME[sid], "g": group, "c": category_for_group(group), "eq": eq,
            "pm": pm, "sm": sm, "t": strava_tracking(sid, group, eq), "st": S_NAME[sid], "sx": 1,
        }
        aliases = []
        if f and f["name"].lower() != S_NAME[sid].lower():
            aliases.append(clean_fedb_name(f["name"]))
        img = (f["id"] if f and f.get("images") else None) or borrow.get(sid)
        if img:
            rec["img"] = img
            if not f and img in fedb_by_id and fedb_by_id[img].get("instructions"):
                instructions.setdefault(sid, fedb_by_id[img]["instructions"])
        if f and f.get("mechanic"):
            rec["mech"] = f["mechanic"]
        if f and f.get("level"):
            rec["lvl"] = f["level"]
        rec["ae"] = aliases
        records.append(rec)

AUTO_NEAR = [  # (regex on lowercase name, strava id) used when the curation file has no decision
    (r"leg curl|hamstring curl", "LEG_CURL_GENERIC"), (r"curl", "CURL_GENERIC"), (r"pulldown|pull-?up|chin", "PULL_UP_GENERIC"),
    (r"row", "ROW_GENERIC"), (r"bench press|chest press|floor press", "BENCH_PRESS_GENERIC"),
    (r"shoulder press|military press|push press", "SHOULDER_PRESS_GENERIC"), (r"clean|snatch|jerk", "OLYMPIC_LIFT_GENERIC"),
    (r"lunge|split squat", "LUNGE_GENERIC"), (r"squat|leg press", "SQUAT_GENERIC"), (r"deadlift", "DEADLIFT_GENERIC"),
    (r"good morning", "GOOD_MORNING"), (r"fly|flye|crossover", "FLYE_GENERIC"), (r"raise", "LATERAL_RAISE_GENERIC"),
    (r"shrug", "SHRUG_GENERIC"), (r"tricep|skull|pushdown|dip", "TRICEPS_EXTENSION_GENERIC"), (r"calf", "CALF_RAISE_GENERIC"),
    (r"crunch|sit-?up|twist|rollout|v-up", "CORE_GENERIC"), (r"plank|bridge", "PLANK_GENERIC"), (r"push-?up", "PUSH_UP_GENERIC"),
    (r"jump|hop|bound|throw|slam|skip", "PLYO_GENERIC"), (r"swing", "HIP_SWING_GENERIC"), (r"carry|walk", "CARRY_GENERIC"),
    (r"hyperextension|back extension", "HYPEREXTENSION_GENERIC"), (r"abduct|adduct", "HIP_STABILITY_GENERIC"),
]
MUSCLE_NEAR = {"chest": "BENCH_PRESS_GENERIC", "shoulders": "SHOULDER_PRESS_GENERIC", "biceps": "CURL_GENERIC",
               "triceps": "TRICEPS_EXTENSION_GENERIC", "lats": "ROW_GENERIC", "middle back": "ROW_GENERIC",
               "traps": "SHRUG_GENERIC", "quadriceps": "SQUAT_GENERIC", "hamstrings": "LEG_CURL_GENERIC",
               "glutes": "HIP_RAISE_GENERIC", "calves": "CALF_RAISE_GENERIC", "abdominals": "CORE_GENERIC",
               "lower back": "HYPEREXTENSION_GENERIC", "forearms": "CURL_GENERIC", "adductors": "HIP_STABILITY_GENERIC",
               "abductors": "HIP_STABILITY_GENERIC", "neck": "NECK_TILTS"}


def auto_near(x: dict) -> str:
    if x["category"] == "stretching":
        return "WARM_UP_GENERIC" if "smr" in x["name"].lower() else "STRETCH"
    if x["category"] == "cardio":
        return "CARDIO_GENERIC"
    n = x["name"].lower()
    for pat, sid in AUTO_NEAR:
        if re.search(pat, n):
            return sid
    pm = (x.get("primaryMuscles") or ["abdominals"])[0]
    return MUSCLE_NEAR.get(pm, "TOTAL_BODY_GENERIC")


near_auto = 0
for x in sorted(fedb, key=lambda x: x["name"].lower()):
    fid = x["id"]
    if fid in merge:
        continue
    sid = near.get(fid)
    if not sid:
        sid = auto_near(x)
        near_auto += 1
    eq = fedb_equipment(x)
    rec = {
        "id": "f:" + fid, "en": clean_fedb_name(x["name"]), "g": S_GROUP[sid],
        "c": FEDB_CAT.get(x["category"], x["category"]), "eq": eq,
        "pm": x["primaryMuscles"] or ["full body"], "sm": [m for m in x["secondaryMuscles"] if m not in x["primaryMuscles"]],
        "t": fedb_tracking(x, eq), "st": S_NAME[sid], "sx": 0,
    }
    if x.get("images"):
        rec["img"] = fid
    if x.get("mechanic"):
        rec["mech"] = x["mechanic"]
    if x.get("level"):
        rec["lvl"] = x["level"]
    rec["ae"] = []
    if x.get("instructions"):
        instructions[rec["id"]] = tidy(x["instructions"])
    records.append(rec)

# the ones that neither list has
own = read_tsv(CUR / "own.tsv")
for oid, (name, sid, eq, tracked) in own.items():
    records.append({
        "id": oid, "en": name, "g": S_GROUP[sid], "c": category_for_group(S_GROUP[sid]), "eq": eq.split(";"),
        "pm": [], "sm": [], "t": tracked, "st": S_NAME[sid], "sx": 0, "ae": [],
    })

# translations + aliases
missing = []
for r in records:
    es = ES.get(r["id"])
    if es and es[0]:
        r["es"] = es[0]
        if len(es) > 1 and es[1]:
            r["as"] = [a.strip() for a in es[1].split(";") if a.strip()]
    else:
        missing.append(r)
    extra = EN_ALIAS.get(r["id"])
    if extra:
        r["ae"] += [a.strip() for a in extra[0].split(";") if a.strip()]
    if not r["ae"]:
        del r["ae"]
    for m in r["pm"] + r["sm"]:
        assert m in MUSCLES, (r["id"], m)
    # finer muscles (front / side / rear delts, obliques, hip flexors…), see tools/muscles.py
    r["pm"], r["sm"] = refine(r)
    for m in r["pm"] + r["sm"]:
        assert m in FINE_MUSCLES, (r["id"], m)

# ------------------------------------------------------------------ how to do the rest
sites: dict[str, str] = {}             # start of an address -> what the site is called
sources: dict[str, list[tuple[str, str]]] = {}
written: dict[str, list[str]] = {}
known = {r["id"] for r in records}
block: list[str] = []
for ln, raw in enumerate((CUR / "instructions.txt").read_text().splitlines(), 1):
    line = raw.strip()
    if not line or line.startswith("#"):
        continue
    if line.startswith("["):
        block = [i.strip() for i in line.strip("[]").split(",")]
        for i in block if block != ["sites"] else []:
            if i not in known or i in instructions or i in written:
                errors.append(f"instructions.txt, line {ln}: {i} is unknown, twice or explained by the open database")
            sources[i], written[i] = [], []
    elif block == ["sites"]:
        start, name = line.split("|")
        sites[start.strip()] = name.strip()
    elif line.startswith("="):
        url = line[1:].strip()
        site = [name for start, name in sites.items() if re.sub(r"^https://(www\.)?", "", url).startswith(start)]
        if url != "none" and (not url.startswith("https://") or len(site) != 1):
            errors.append(f"instructions.txt, line {ln}: which site is {url}?")
        elif url != "none":
            for i in block:
                sources[i].append((site[0], url))
    else:
        if not re.fullmatch(r"[A-Z].{8,218}[.!]", line):
            errors.append(f"instructions.txt, line {ln}: a step is one or two short sentences: {line}")
        for i in block:
            written[i].append(line)
errors += [f"instructions.txt: {i} has {len(steps)} steps" for i, steps in written.items() if not 2 <= len(steps) <= 6]
untold = [r["id"] for r in records if r["id"] not in instructions and r["id"] not in written]
if untold and "--partial" not in sys.argv:
    errors.append(f"{len(untold)} without instructions: {', '.join(untold[:6])}…")
instructions |= written

# ------------------------------------------------------------------ what else they need
needs: dict[str, list[str]] = {}
settled: set[str] = set()              # in some list, `none` too
for ln, line in enumerate((CUR / "needs.txt").read_text().splitlines(), 1):
    if not line.strip() or line.startswith("#"):
        continue
    thing, _, ids = line.partition(": ")
    for i in ids.split():
        if i not in known or thing in needs.get(i, []) or (thing == "none" and i in settled):
            errors.append(f"needs.txt, line {ln}: {i} is unknown or twice")
        settled.add(i)
        if thing != "none":
            needs.setdefault(i, []).append(thing)
NAMED = re.compile(r"\bbench(es)?\b|\brack\b|\bbox(es)?\b|\bparallel bars\b|\brings\b", re.I)
for r in records:
    if r["id"] in needs:
        r["nd"] = needs[r["id"]]
    elif r["id"] not in settled and r["c"] != "stretching" and NAMED.search(" ".join([r["en"], *instructions.get(r["id"], [])])):
        errors.append(f"needs.txt: does {r['id']} need a bench, a rack, a box…? Its steps name one")

# ------------------------------------------------------------------ the steps in Spanish
steps_es: dict[str, str] = {}          # English step -> Spanish
for ln, line in enumerate((CUR / "steps_es.tsv").read_text().splitlines(), 1):
    if line.startswith("# "):
        continue
    en, _, es_step = line.partition("\t")
    if en in steps_es or not re.fullmatch(r"[^\t]*[.!?:)]", es_step):
        errors.append(f"steps_es.tsv, line {ln}: twice, or without a whole sentence in Spanish: {en}")
    steps_es[en] = es_step
used = {s for steps in instructions.values() for s in steps}
if "--partial" not in sys.argv:
    errors += [f"steps_es.tsv: no Spanish for: {s}" for s in sorted(used - steps_es.keys())]
    errors += [f"steps_es.tsv: no exercise has: {s}" for s in sorted(steps_es.keys() - used)]
if errors:
    print("\n".join(errors[:60]))
    sys.exit(1)
instructions_es = {i: [steps_es.get(s, s) for s in steps] for i, steps in instructions.items()}

(HERE / "out").mkdir(exist_ok=True)
with open(HERE / "out" / "needs_es.tsv", "w") as fh:
    for r in missing:
        fh.write(f"{r['id']}\t{r['en']}\n")

OUT.mkdir(parents=True, exist_ok=True)
groups = list(strava_groups.keys())
payload = {"v": 1, "groups": groups, "muscles": FINE_MUSCLES, "ex": records}
(OUT / "exercises.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
(OUT / "instructions.json").write_text(json.dumps({"steps": instructions, "from": sources}, ensure_ascii=False, separators=(",", ":")))
(OUT / "instructions-es.json").write_text(json.dumps(instructions_es, ensure_ascii=False, separators=(",", ":")))

c = Counter(r["c"] for r in records)
print(f"records: {len(records)} (strava {len(S_GROUP)}, open database {len(records) - len(S_GROUP) - len(own)}, own {len(own)}), merged {len(merge)}, "
      f"curated near {len(near)}, auto near {near_auto}")
print("with photos:", sum(1 for r in records if r.get("img")), "| categories:", dict(c))
print("tracking:", dict(Counter(r["t"] for r in records)))
print("missing spanish:", len(missing))
print(f"instructions: {len(instructions)}, {len(written)} of them written for the app, {sum(1 for x in sources.values() if not x)} without a source")
print("size:", (OUT / "exercises.json").stat().st_size, "bytes;", "instructions:", (OUT / "instructions.json").stat().st_size,
      "and in Spanish:", (OUT / "instructions-es.json").stat().st_size)
