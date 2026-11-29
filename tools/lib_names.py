"""Shared name helpers for the exercise database build.

- strava_display(id): English display name for a Strava exercise id
  (Strava publishes ids such as BARBELL_BENCH_PRESS and shows
  "Barbell Bench Press"; *_GENERIC ids show the bare group name).
- norm_tokens(name): canonical token list used to match names across sources.
"""
from __future__ import annotations

import re

SMALL = {"a", "an", "and", "at", "by", "for", "in", "of", "on", "or", "the", "to", "with", "over", "from"}

# Words whose display spelling is not plain Title Case.
WORD_FIX = {
    "EZ": "EZ", "JM": "JM", "GHD": "GHD", "RDL": "RDL", "RDLS": "RDLs", "T": "T", "V": "V", "Z": "Z",
    "I": "I", "Y": "Y", "W": "W", "L": "L", "DB": "Dumbbell", "KB": "Kettlebell", "SL": "Single Leg",
    "LL": "Long Lever", "DL": "Double Leg", "ISO": "Iso", "BOSU": "BOSU", "TRX": "TRX",
}

# Whole-id overrides where Title Case would read badly.
ID_FIX = {
    "TWENTY_ONES_BICEP_CURL": "21s Bicep Curl",
    "FORTY_FIVE_DEGREE_CABLE_EXTERNAL_ROTATION": "45 Degree Cable External Rotation",
    "NINETY_NINETY_HIP_ROLLS": "90/90 Hip Rolls",
    "WORLDS_GREATEST_STRETCH": "World's Greatest Stretch",
    "CHILDS_POSE_LAT_STRETCH": "Child's Pose Lat Stretch",
    "FARMERS_WALK": "Farmer's Walk",
    "FARMERS_CARRY": "Farmer's Carry",
    "DUMBBELL_WIDEELBOW_TRICEPS_PRESS": "Dumbbell Wide-Elbow Triceps Press",
    "SWISSBALL_STIR_POT": "Swiss Ball Stir the Pot",
    "SWISSBALL_BACK_EXTENSION": "Swiss Ball Back Extension",
    "SWISSBALL_HIGH_PLANK": "Swiss Ball High Plank",
    "PLANK_ON_SWISSBALL": "Plank on Swiss Ball",
    "SIDEPLANK_HIP_FLEXORS": "Side Plank Hip Flexors",
    "BAND_PULLAPARTS": "Band Pull-Aparts",
    "DUMBBELL_SKULLCRUSHER": "Dumbbell Skull Crusher",
    "DEADBUG": "Dead Bug",
    "BANDED_DEADBUG": "Banded Dead Bug",
    "T_BAR_ROW": "T-Bar Row",
    "V_UP": "V-Up",
    "Z_PRESS": "Z Press",
    "SL_DB_RDL_KNEE_DRIVE": "Single Leg Dumbbell RDL Knee Drive",
    "SL_RDL_KNEE_DRIVE": "Single Leg RDL Knee Drive",
    "SL_ISO_HAMSTRING_HOLD": "Single Leg Iso Hamstring Hold",
    "SL_COPENHAGEN_PLANK": "Short Lever Copenhagen Plank",
    "LL_COPENHAGEN_PLANK": "Long Lever Copenhagen Plank",
    "SL_BOX_JUMP": "Single Leg Box Jump",
    "DL_SKIPPING": "Double Leg Skipping",
    "KB_STRAIGHT_LEG_DEADLIFT": "Kettlebell Straight Leg Deadlift",
    "KB_FRONT_RACKED_SQUAT": "Kettlebell Front Racked Squat",
    "FIGURE_OF_8S": "Figure of 8s",
    "THE_HUNDRED": "The Hundred",
    "THE_TEASER": "The Teaser",
    "BOSU_BALL_GENERIC": "BOSU Ball",
    "RESISTANCE_BAND_GENERIC": "Resistance Band",
    "QUAD": "Quad",
    "CLUSTER": "Cluster",
    "INCLINE_L_RAISE": "Incline L Raise",
    "INCLINE_W_RAISE": "Incline W Raise",
    "FLOOR_I_RAISE": "Floor I Raise",
    "FLOOR_T_RAISE": "Floor T Raise",
    "FLOOR_Y_RAISE": "Floor Y Raise",
    "STANDING_T_ROTATION_BALANCE": "Standing T Rotation Balance",
    "JM_PRESS": "JM Press",
    "GHD_SIT_UP": "GHD Sit Up",
    "GHD_BACK_EXTENSIONS": "GHD Back Extensions",
    "EZ_BAR_PREACHER_CURL": "EZ Bar Preacher Curl",
    "STANDING_EZ_BAR_BICEPS_CURL": "Standing EZ Bar Biceps Curl",
}


def strava_display(sid: str, group: str) -> str:
    if sid in ID_FIX:
        return ID_FIX[sid]
    if sid.endswith("_GENERIC"):
        return group
    words = sid.split("_")
    out = []
    for i, w in enumerate(words):
        if w in WORD_FIX:
            out.append(WORD_FIX[w])
        elif i > 0 and w.lower() in SMALL:
            out.append(w.lower())
        else:
            out.append(w.capitalize())
    return " ".join(out)


# ---------------------------------------------------------------- matching
PHRASES = [
    (r"\bpush[- ]?ups?\b", "pushup"), (r"\bpress[- ]ups?\b", "pushup"),
    (r"\bpull[- ]?ups?\b", "pullup"), (r"\bchin[- ]?ups?\b", "chinup"), (r"\bchins\b", "chinup"),
    (r"\bsit[- ]?ups?\b", "situp"), (r"\bstep[- ]?ups?\b", "stepup"), (r"\bget[- ]?ups?\b", "getup"),
    (r"\bmuscle[- ]?ups?\b", "muscleup"), (r"\bv[- ]ups?\b", "vup"),
    (r"\b(one|single)[- ]arm(ed)?\b", "singlearm"), (r"\b(one|single)[- ]leg(ged)?\b", "singleleg"),
    (r"\bsl\b", "singleleg"), (r"\bdouble[- ]arm\b", "doublearm"), (r"\btwo[- ]arm\b", "doublearm"),
    (r"\b(stiff|straight)[- ]leg(ged)?\b", "straightleg"),
    (r"\bromanian deadlifts?\b", "rdl"), (r"\brdls?\b", "rdl"),
    (r"\be-?z[- ]?(curl )?bar\b", "ezbar"), (r"\bskull ?crushers?\b", "skullcrusher"),
    (r"\bpull ?downs?\b", "pulldown"), (r"\bpush ?downs?\b", "pushdown"), (r"\bcross ?overs?\b", "crossover"),
    (r"\bgood ?mornings?\b", "goodmorning"), (r"\bsmith machine\b", "smith"), (r"\btrap bar\b", "trapbar"),
    (r"\bt-bar\b", "tbar"), (r"\bmedicine ball\b", "medball"),
    (r"\b(exercise|swiss|stability|physio) ?ball\b", "swissball"), (r"\bphysioball\b", "swissball"),
    (r"\bfarmer'?s\b", "farmers"), (r"\bdead ?bug\b", "deadbug"), (r"\bjumping jacks?\b", "jumpingjack"),
    (r"\bjump(ing)? rope\b", "jumprope"), (r"\brope jumping\b", "jumprope"),
    (r"\bbattl(e|ing) ropes?\b", "battlerope"), (r"\bback extensions?\b", "backextension"),
    (r"\bhyperextensions?\b", "hyperextension"), (r"\bhip thrusts?\b", "hipthrust"),
    (r"\bglute bridges?\b", "glutebridge"), (r"\bcalf raises?\b", "calfraise"),
    (r"\bleg press\b", "legpress"), (r"\bleg extensions?\b", "legextension"), (r"\bleg curls?\b", "legcurl"),
    (r"\bbench press\b", "benchpress"), (r"\bmountain climbers?\b", "mountainclimber"),
    (r"\bupright rows?\b", "uprightrow"), (r"\bface pulls?\b", "facepull"), (r"\bwood ?chop\b", "woodchop"),
    (r"\bfront raises?\b", "frontraise"), (r"\blateral raises?\b", "lateralraise"),
    (r"\bside laterals?\b", "lateralraise"), (r"\bside lateral raises?\b", "lateralraise"),
    (r"\bmilitary press\b", "overheadpress"), (r"\boverhead press\b", "overheadpress"),
    (r"\bshoulder press\b", "shoulderpress"), (r"\bpush press\b", "pushpress"),
    (r"\bpower clean\b", "powerclean"), (r"\bhang clean\b", "hangclean"),
    (r"\bclean and jerk\b", "cleanjerk"), (r"\bpower snatch\b", "powersnatch"),
    (r"\bbox jumps?\b", "boxjump"), (r"\bbroad jumps?\b", "broadjump"), (r"\bstanding long jump\b", "broadjump"),
    (r"\btire flip\b", "tireflip"), (r"\bsled push\b", "sledpush"), (r"\brack pulls?\b", "rackpull"),
    (r"\bab roll(er|out)\b", "abwheel"), (r"\bab wheel\b", "abwheel"), (r"\brussian twists?\b", "russiantwist"),
    (r"\bhammer curls?\b", "hammercurl"), (r"\bpreacher curls?\b", "preachercurl"),
    (r"\bconcentration curls?\b", "concentrationcurl"), (r"\bwrist curls?\b", "wristcurl"),
    (r"\bwrist roller\b", "wristroller"), (r"\bzottman curls?\b", "zottmancurl"), (r"\bspider curls?\b", "spidercurl"),
    (r"\bdrag curls?\b", "dragcurl"), (r"\bpallof press\b", "pallofpress"), (r"\bsvend press\b", "svendpress"),
    (r"\bturkish get ?ups?\b", "turkishgetup"), (r"\bpistol squats?\b", "pistolsquat"),
    (r"\bhack squats?\b", "hacksquat"), (r"\bgoblet squats?\b", "gobletsquat"), (r"\bfront squats?\b", "frontsquat"),
    (r"\bzercher squats?\b", "zerchersquat"), (r"\bsissy squats?\b", "sissysquat"), (r"\bbox squats?\b", "boxsquat"),
    (r"\bsplit squats?\b", "splitsquat"), (r"\bjump squats?\b", "jumpsquat"), (r"\boverhead squats?\b", "overheadsquat"),
    (r"\bwalking lunges?\b", "walkinglunge"), (r"\brear lunges?\b", "reverselunge"), (r"\breverse lunges?\b", "reverselunge"),
    (r"\bdumbbell lunges?\b", "dumbbell lunge"), (r"\bbent[- ]over\b", "bentover"), (r"\bcable crunch\b", "cablecrunch"),
    (r"\bsumo deadlifts?\b", "sumodeadlift"), (r"\btriceps? dips?\b", "tricepsdip"), (r"\bbench dips?\b", "benchdip"),
    (r"\bkettlebell swings?\b", "kettlebellswing"), (r"\bstair ?master\b", "stairmaster"),
    (r"\bskull crusher\b", "skullcrusher"),
]
SING = {
    "curls": "curl", "rows": "row", "squats": "squat", "lunges": "lunge", "flyes": "fly", "flye": "fly", "flys": "fly",
    "raises": "raise", "dips": "dip", "crunches": "crunch", "deadlifts": "deadlift", "extensions": "extension",
    "kicks": "kick", "presses": "press", "shrugs": "shrug", "swings": "swing", "jumps": "jump", "twists": "twist",
    "laterals": "lateral", "hops": "hop", "walks": "walk", "thrusts": "thrust", "bridges": "bridge",
    "throws": "throw", "slams": "slam", "circles": "circle", "kickbacks": "kickback", "thrusters": "thruster",
    "lifts": "lift", "dumbbells": "dumbbell", "kettlebells": "kettlebell", "bicep": "biceps", "tricep": "triceps",
    "db": "dumbbell", "kb": "kettlebell", "bb": "barbell", "planks": "plank", "pullovers": "pullover",
    "bands": "band", "banded": "band", "jacks": "jack", "climbers": "climber", "steps": "step",
}
STOP = {"with", "the", "a", "an", "on", "of", "and", "medium", "grip", "version", "position", "attachment",
        "powerlifting", "-", "exercise", "movement"}


def norm_tokens(name: str) -> list[str]:
    s = name.lower().replace("’", "'")
    s = re.sub(r"\(.*?\)", " ", s)  # drop parentheticals for matching
    for pat, rep in PHRASES:
        s = re.sub(pat, rep, s)
    s = re.sub(r"[^a-z0-9' ]+", " ", s).replace("'", "")
    toks = [SING.get(t, t) for t in s.split()]
    return [t for t in toks if t and t not in STOP]
