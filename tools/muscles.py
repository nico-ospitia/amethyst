"""Primary and secondary muscles for every exercise, on a finer map than the source databases.

The open exercise database only knows "shoulders", has no obliques or hip flexors and leaves many
secondary muscles out. These rules assign muscles per movement group and name, following the usual
target / synergist classification (e.g. ExRx): primary = the muscles the exercise is for, secondary =
synergists and the stabilisers that do real work (grip on deadlifts, lower back on bent-over rows…).

Stretches keep the muscle they stretch (used by the search filters; the muscle map ignores them).
"""
from __future__ import annotations

import re

M = {
    "NK": "neck", "TP": "traps", "FD": "front delts", "SD": "side delts", "RD": "rear delts", "CH": "chest",
    "BI": "biceps", "TR": "triceps", "FA": "forearms", "LA": "lats", "MB": "middle back", "LB": "lower back",
    "AB": "abdominals", "OB": "obliques", "HF": "hip flexors", "GL": "glutes", "ABD": "abductors",
    "ADD": "adductors", "Q": "quadriceps", "H": "hamstrings", "CA": "calves", "SH": "shins",
}
# display order (top of the body to the feet); "full body" only remains on a few generic stretches
MUSCLES = list(M.values()) + ["full body"]

# group -> ordered (regex on the lowercase English name, primary, secondary); the first match wins
R: dict[str, list[tuple[str, str, str]]] = {
    "Bench Press": [
        (r"isometric chest squeeze", "CH", "FD"),
        (r"close[- ]grip|reverse triceps bench", "TR CH", "FD"),
        (r"board press|pin press|floor press|floor bench", "CH TR", "FD"),
        (r"", "CH", "FD TR"),
    ],
    "Push Up": [
        (r"handstand|pike|military press up|shoulder focused", "FD TR", "SD TP CH"),
        (r"diamond|close", "TR CH", "FD"),
        (r"side plank", "CH OB", "FD TR AB"),
        (r"plank to push", "AB TR", "CH FD"),
        (r"one arm", "CH", "FD TR OB AB"),
        (r"wipers|exercise ball|suspended", "CH", "FD TR AB"),
        (r"", "CH", "FD TR"),
    ],
    "Flye": [
        (r"rear|reverse", "RD", "MB TP"),
        (r"bodyweight fly", "CH", "FD AB"),
        (r"", "CH", "FD"),
    ],
    "Shoulder Press": [
        (r"shoulder tap", "AB", "OB FD CH"),
        (r"squat and press", "Q FD", "GL TR CH"),
        (r"jammer", "FD", "TR CH Q GL"),
        (r"shoulder focused press up", "FD TR", "SD CH TP"),
        (r"push press", "FD", "TR SD Q GL TP"),
        (r"arnold", "FD SD", "TR"),
        (r"behind the (head|neck)|bradford|rocky", "FD SD", "TR TP"),
        (r"z press|floor seated", "FD", "SD TR AB"),
        (r"bent press", "FD", "OB TR AB"),
        (r"see-?saw|to the side|side press", "FD", "TR SD OB"),
        (r"anti-gravity", "FD", "TP MB TR"),
        (r"", "FD", "SD TR TP"),
    ],
    "Lateral Raise": [
        (r"muscle up", "LA TR", "CH BI FD FA"),
        (r"ring dip", "TR CH", "FD"),
        (r"rope climb|london bridges", "LA BI", "FA MB"),
        (r"handstand", "FD", "TR TP SD AB"),
        (r"external rotation", "RD", "MB"),
        (r"rear|pull-?apart|back fly|bent over low-pulley", "RD", "MB TP"),
        (r"halo|around the world", "FD SD", "TP TR AB"),
        (r"iron cross", "FD SD", "TP Q GL"),
        (r"scaption|alternating deltoid", "FD SD", "TP"),
        (r"side laterals to front", "SD FD", "TP"),
        (r"pullover", "FD", "LA CH TR"),
        (r"car drivers", "FD", "SD FA"),
        (r"wall slide", "TP", "MB SD"),
        (r"front|plate raise|over ?head|above head|straight raises|single dumbbell raise", "FD", "SD CH TP"),
        (r"", "SD", "FD TP"),
    ],
    "Shrug": [
        (r"upright row", "SD TP", "FD BI"),
        (r"high pull", "TP SD", "GL Q H BI"),
        (r"jump shrug", "TP", "Q GL H CA"),
        (r"middle back shrug|scapular retraction", "MB", "TP RD"),
        # serratus anterior sits on the side of the ribs: shown with the chest
        (r"serratus|incline shoulder raise", "CH", "FD"),
        (r"", "TP", "FA"),
    ],
    "Row": [
        (r"backward drag", "Q", "GL CA"),
        (r"harness", "Q GL", "H CA"),
        (r"overhead backward walk", "Q", "FD TP CA"),
        (r"reverse fly", "RD", "MB TP"),
        (r"roll down", "LB", "H"),
        (r"superman", "LB", "GL H MB"),
        (r"back extension", "LB", "GL H"),
        (r"machine pullover", "LA", "CH TR"),
        (r"pullover", "LA CH", "TR"),
        (r"face pull", "RD", "MB TP"),
        (r"rear[- ]delt", "RD", "MB TP BI"),
        (r"to neck", "RD MB", "TP BI"),
        (r"renegade", "LA AB", "MB OB RD BI TR"),
        (r"incline bench pull", "MB", "RD LA BI"),
        (r"high row", "LA MB", "RD BI TP"),
        (r"inverted|ring row|suspen|bodyweight mid", "MB LA", "RD BI"),
        (r"smith machine row|bench mid row", "LA MB", "RD BI LB"),
        (r"lying|chest supported|seal row|machine|seated|cable", "LA MB", "RD BI"),
        (r"bent[- ]over|barbell row|t-bar row|landmine|gorilla|pendlay|two-arm kettlebell|alternating kettlebell|sled",
         "LA MB", "RD BI LB FA"),
        (r"", "LA MB", "RD BI"),
    ],
    "Pull Up": [
        (r"straight[- ]arm|incline pushdown", "LA", "TR RD"),
        (r"gorilla", "LA AB", "BI HF MB"),
        (r"scapular", "LA", "MB TP"),
        (r"high pulley row", "LA", "MB BI RD"),
        (r"one arm chin", "LA BI", "FA MB AB"),
        (r"\bchin|underhand", "LA BI", "MB RD FA"),
        (r"behind the neck", "LA", "MB RD BI TP"),
        (r"pulldown|pull ?down", "LA", "BI MB RD"),
        (r"", "LA", "BI MB RD FA"),
    ],
    "Triceps Extension": [
        (r"chest dip", "CH TR", "FD"),
        (r"body ?weight dip|^tricep dip|seated dip machine", "TR CH", "FD"),
        (r"dip", "TR", "FD CH"),
        (r"jm press|close-grip bench|body tricep press|wide-elbow|press to chin", "TR", "CH FD"),
        (r"reverse grip", "TR", "FA"),
        (r"", "TR", ""),
    ],
    "Curl": [
        (r"hamstring", "H", "CA"),
        (r"wrist|finger|roller|pronation|supination", "FA", ""),
        (r"hammer|pinwheel|rope cable curl", "BI FA", ""),
        (r"reverse", "FA BI", ""),
        (r"zottman", "BI FA", ""),
        (r"", "BI", "FA"),
    ],
    "Squat": [
        (r"leg extension", "Q", ""),
        (r"calf raise", "Q GL CA", "ADD"),
        (r"thruster", "Q GL FD", "TR SD AB"),
        (r"snatch", "Q GL H TP", "FD SD LB CA"),
        (r"knee drive", "Q GL", "H CA HF"),
        (r"step up", "Q GL", "H CA"),
        (r"wall sit", "Q", "GL"),
        (r"sissy", "Q", "AB"),
        (r"spanish", "Q", "GL"),
        (r"cossack", "Q ADD GL", "H"),
        (r"jefferson", "Q GL ADD", "H OB LB"),
        (r"pistol|single-leg high box", "Q GL", "AB ADD CA"),
        (r"bulgarian", "Q GL", "ADD H"),
        (r"overhead", "Q GL", "FD TP AB LB"),
        (r"zercher", "Q GL", "MB AB BI ADD"),
        (r"frankenstein", "Q", "GL AB MB FD"),
        (r"front|goblet", "Q GL", "ADD AB MB"),
        (r"hack|pendulum|lying machine squat", "Q", "GL ADD"),
        (r"leg press", "Q", "GL ADD H"),
        (r"kneeling squat", "GL", "H LB"),
        (r"sumo|wide stance", "Q GL ADD", "H LB"),
        (r"box squat", "GL Q", "H ADD LB"),
        (r"duck walk", "Q GL", "ADD CA"),
        (r"narrow stance", "Q", "GL ADD LB"),
        (r"heel elevated", "Q", "GL ADD"),
        (r"belt squat", "Q GL", "ADD"),
        (r"^quad$", "Q", "GL"),
        (r"air squat|chair squat|lopsided|speed squats|dumbbell squat|kettlebell squat", "Q GL", "ADD H"),
        (r"", "Q GL", "ADD H LB"),
    ],
    "Lunge": [
        (r"calf raise", "CA", "Q GL"),
        (r"side|lateral", "Q ADD GL", "H"),
        (r"curtsy", "GL Q", "ABD ADD"),
        (r"skater", "Q GL", "ABD H"),
        (r"pass through|twist", "Q GL", "OB AB H"),
        (r"sprint", "Q GL", "H CA HF"),
        (r"and press", "Q GL FD", "TR H"),
        (r"overhead", "Q GL", "FD TP AB H"),
        (r"reverse|back lunge", "GL Q", "H ADD"),
        (r"walking", "Q GL", "H ADD CA"),
        (r"", "Q GL", "ADD H"),
    ],
    "Deadlift": [
        (r"knee drive", "H GL", "LB ABD HF"),
        (r"single leg|one-legged|staggered", "H GL", "LB ABD ADD"),
        (r"romanian|rdl|stiff|straight leg", "H GL", "LB ADD FA"),
        (r"sumo", "GL Q ADD", "H LB TP FA"),
        (r"trap bar|leverage deadlift", "Q GL H", "LB TP FA ADD"),
        (r"rack pull", "GL LB TP", "H LA FA"),
        (r"side deadlift", "GL Q OB", "H LB FA TP"),
        (r"rickshaw", "GL Q H", "LB TP FA"),
        (r"", "GL H LB", "Q ADD TP LA FA"),
    ],
    "Leg Curl": [
        (r"pull ?through", "GL H", "LB"),
        (r"seated good morning", "LB", "GL H"),
        (r"good morning", "H LB", "GL ADD"),
        (r"nordic|glute ham", "H", "CA GL"),
        (r"ball leg curl|sliding|slides", "H", "GL CA"),
        (r"", "H", "CA"),
    ],
    "Calf Raise": [(r"", "CA", "")],
    "Lower Leg": [(r"", "SH", "")],
    "Hip Raise": [
        (r"thruster", "Q GL FD", "TR SD AB"),
        (r"bridge abduction", "GL ABD", "H"),
        (r"abduct|clam|lateral walk|monster walk", "ABD", "GL"),
        (r"iso hamstring", "H", "GL"),
        (r"ham walkout", "H GL", "CA"),
        (r"kickback", "GL", "H"),
        (r"step down", "Q", "GL ABD"),
        (r"single leg|raised leg|staggered", "GL", "H ABD"),
        (r"", "GL", "H ADD"),
    ],
    "Hip Thrust": [
        (r"frog", "GL", "ABD"),
        (r"single leg|staggered|raised leg", "GL", "H ABD"),
        (r"", "GL", "H ADD"),
    ],
    "Hip Stability": [
        (r"adduct", "ADD", ""),
        (r"kickback|donkey|hip extension", "GL", "H"),
        (r"airplane", "GL ABD", "H OB"),
        (r"internal rotation", "ABD", ""),
        (r"quadruped", "GL LB", "AB"),
        (r"", "ABD", "GL"),
    ],
    "Hip Swing": [
        (r"vertical", "GL H", "LB FD AB FA"),
        (r"step out", "GL H", "Q LB AB FA"),
        (r"", "GL H", "LB AB FA FD"),
    ],
    "Hyperextension": [
        (r"reverse hyper", "GL LB", "H"),
        (r"opposite arm", "LB GL", "AB RD"),
        (r"superman", "LB", "GL H MB"),
        (r"", "LB", "GL H"),
    ],
    "Leg Raise": [
        (r"step ups", "Q GL", "H CA"),
        (r"hip flexion", "HF", "Q"),
        (r"knee drive", "HF", "AB Q GL"),  # from a long lunge, staying low
        (r"hanging|parallel bars|wind sprints", "AB HF", "OB FA"),
        (r"", "AB HF", "OB"),
    ],
    "Core": [
        (r"back extension", "LB", "GL H"),
        (r"cat cow", "LB", "AB"),
        (r"hip drop", "ABD", "GL OB"),
        (r"toe scrunches|weighted toe taps", "CA", ""),
        (r"swimming", "LB", "GL H RD"),
        (r"downward facing balance", "GL", "LB H"),
        (r"bird dog", "LB GL", "AB RD"),
        (r"turkish get", "FD AB", "OB GL Q TR TP"),
        (r"windmill", "OB", "GL H FD AB"),
        (r"crunch with side bends|oblique twists", "AB OB", ""),
        (r"side bend", "OB", "LB"),
        (r"crunch and press", "AB", "OB FD TR"),
        (r"side plank leg raise", "OB ABD", "GL"),
        (r"side plank", "OB HF", "AB ABD"),
        (r"figure of 8|pass between", "OB AB", "GL H FD"),
        (r"pirate ship", "FD OB", "SD AB"),
        (r"stir the pot", "AB", "OB FD"),
        (r"oblique|cross-body|side jackknife|heel taps|elbow to knee|bicycle", "OB AB", "HF"),
        (r"torso rotation", "OB", "AB LB"),
        (r"twist|landmine 180|spell caster", "OB", "AB FD"),
        (r"pallof|core press", "OB AB", ""),
        (r"rollout|ab wheel|fallout", "AB", "LA OB HF"),
        (r"front lever", "LA AB", "MB TR FA"),
        (r"dragon flag", "AB", "HF OB LA"),
        (r"toes to bar|hanging", "AB HF", "OB LA FA"),
        (r"ghd sit", "AB HF", "Q"),
        (r"shoulder tap|walk out", "AB", "OB FD CH TR"),
        (r"reverse plank", "GL LB", "H TR RD"),
        (r"overhead walk", "FD TP", "SD TR AB OB"),
        (r"standing march", "HF", "AB"),
        (r"reverse crunch|pull-in|leg tucks|knee raise|leg lifts|lower lift|straight leg raise|flutter|"
         r"leg extensions|bottoms up|hip raise|cocoons|toe tap|the hundred|hollow|dead bug|jackknife|tuck crunch",
         "AB HF", "OB"),
        (r"", "AB", "OB"),
    ],
    "Sit Up": [
        (r"press up position (walk out|with single arm)", "AB", "FD OB CH TR"),
        (r"press up position diagonal", "AB", "OB FD HF"),
        (r"press sit|otis", "AB HF", "FD TR"),
        (r"janda|frog", "AB", ""),
        (r"", "AB HF", "OB"),
    ],
    "Plank": [
        (r"copenhagen", "ADD", "OB AB"),
        (r"crunch and press", "AB", "OB FD TR"),
        (r"side plank leg raise", "OB ABD", "GL"),
        (r"side plank hip flex", "OB HF", "AB"),
        (r"side plank", "OB", "AB ABD"),
        (r"bear crawl sled", "Q FD", "AB TR GL"),
        (r"bear crawl", "AB FD", "Q TR HF"),
        (r"cross body mountain", "AB OB HF", "FD"),
        (r"mountain climber", "AB HF", "FD Q OB"),
        (r"spider crawl", "AB HF", "CH FD TR OB"),
        (r"body-up", "TR", "AB CH FD"),
        (r"butt-ups", "AB", "FD HF"),
        (r"pull through|twist", "AB OB", "FD"),
        (r"high plank", "AB", "FD CH TR"),
        (r"", "AB", "OB FD"),
    ],
    "Chop": [(r"", "OB", "AB FD")],
    "Carry": [
        (r"dead hang|bar holds", "FA", "LA"),
        (r"plate pinch|hand squeeze", "FA", ""),
        (r"crucifix", "SD", "FD TP FA"),
        (r"overhead", "FD TP", "SD TR AB OB"),
        (r"suitcase", "OB FA", "TP AB GL"),
        (r"yoke", "Q GL TP", "LB AB CA H"),
        (r"rickshaw", "FA TP GL Q", "H LB CA AB"),
        (r"conan", "Q GL LB", "AB BI MB CA"),
        (r"", "FA TP", "OB AB GL Q"),
    ],
    "Shoulder Stability": [
        (r"internal rotation", "FD", "CH"),
        (r"external rotation", "RD", "MB"),
        (r"cuban", "RD SD", "TP MB"),
        (r"pull apart", "RD", "MB TP"),
        (r"floor [iy] ", "TP MB", "RD SD"),
        (r"floor t |incline w", "MB RD", "TP"),
        (r"incline l", "RD", "MB"),
        (r"wall walk", "FD TR", "AB TP SD"),
        (r"^shoulder stability$", "SD", "FD RD TP"),  # circles with the arms out to the sides
        (r"", "RD", "MB TP"),
    ],
    # Olympic lifts are matched on "name + equipment" so kettlebell / dumbbell versions can differ
    "Olympic Lift": [
        (r"shrug", "TP", "FA"),
        (r"jerk dip squat", "Q", "GL AB"),
        (r"jerk balance|snatch balance", "Q FD", "GL TR TP AB"),
        (r"clean and jerk|clean and press|log lift|cluster", "Q GL FD", "H TP TR LB SD"),
        (r"devil press", "GL H FD", "CH TR Q TP LB AB"),
        (r"thruster", "Q GL FD", "TR SD AB"),
        (r"circus bell", "FD TR", "GL Q TP OB FA"),
        (r"jerk", "FD TR Q", "GL SD TP CA"),
        (r"snatch.*(dumbbell|kettlebell)|double arm snatch|(single|one)[- ](arm|hand).*snatch", "GL H FD", "TP Q LB TR SD"),
        (r"high pull|hang pull|clean pull|snatch pull", "TP GL H", "Q LB SD FA"),
        (r"snatch", "GL H Q TP", "FD SD LB TR CA"),
        (r"rack delivery", "FD", "TP FA"),
        (r"bottoms-up", "GL H FA", "FD LB"),
        (r"clean.*(kettlebell|dumbbell)", "GL H", "LB FA FD BI TP"),
        (r"clean", "GL H Q TP", "LB CA FA FD"),
        (r"", "GL H Q TP", "FD LB CA"),
    ],
    "Plyo": [
        (r"pogo", "CA", "Q"),
        (r"butt kick", "H", "CA HF"),
        (r"skip", "CA Q", "HF GL"),
        (r"claw", "H", "GL HF"),
        (r"kneeling arm drill", "FD RD", "AB"),
        (r"wall drill", "HF Q", "GL CA AB"),
        (r"lateral medicine ball slam", "OB LA", "AB FD"),
        (r"slam", "LA AB", "FD TR GL"),
        (r"chest push|chest pass|chest throw|return push|heavy bag", "CH TR", "FD"),
        (r"backward medicine ball", "GL H", "LB TP FD Q"),
        (r"scoop throw", "GL H OB", "FD AB Q"),
        (r"overhead throw", "LA AB", "TR FD CH"),
        (r"cross knee strike", "OB HF", "AB"),
        (r"lateral|side|skater|shuffle|diagonal", "GL Q", "ABD ADD CA"),
        (r"tuck", "Q GL", "CA HF AB"),
        (r"start|sprint|push-off|acceleration", "Q GL H", "CA HF"),
        (r"", "Q GL", "CA H"),
    ],
    "Cardio": [
        (r"rowing", "Q GL LA MB", "H BI RD LB AB"),
        (r"ski erg", "LA AB TR", "MB GL H"),
        (r"assault", "Q", "GL H CA FD LA"),
        (r"bicycl|bike", "Q", "GL H CA"),
        (r"elliptical", "Q GL", "H CA"),
        (r"stair|step mill", "Q GL", "CA H"),
        (r"jump rope|double unders", "CA", "Q FA"),
        (r"battle rope", "FD", "SD AB FA BI TR"),
        (r"burpee", "Q GL CH", "TR FD AB CA H"),
        (r"core crawl", "AB FD", "HF Q"),
        (r"carioca", "Q ABD ADD", "CA GL OB"),
        (r"drag with press", "CH Q", "TR FD GL CA"),
        (r"high knees", "HF Q", "CA AB GL"),
        (r"jumping jacks", "CA", "ABD ADD SD Q"),
        (r"prowler|sled push", "Q GL", "CA H CH TR"),
        (r"skating|ski moguls", "GL Q", "ABD ADD CA"),
        (r"agility", "CA Q", "HF GL"),
        (r"wall ball", "Q GL FD", "TR CH AB"),
        (r"running|jogging", "Q GL H CA", "HF"),
        (r"walking", "Q GL", "CA H"),
        (r"", "Q GL", "CA H"),
    ],
    "Total Body": [
        (r"atlas|keg|sandbag", "GL H LB", "Q BI TP MB FA"),
        (r"burpee", "Q GL CH", "TR FD AB CA HF"),
        (r"squat thrust", "AB HF Q", "CH FD TR GL"),
        (r"power stairs", "GL Q H", "LB TP FA CA"),
        (r"sledgehammer", "OB AB LA", "FD FA TR GL"),
        (r"t rotation", "GL H OB", "AB ABD LB"),
        (r"tire flip", "GL Q H LB", "TP CH TR FD CA BI"),
        (r"", "Q GL", "CH LA FD AB H"),
    ],
    "Warm Up": [
        (r"neck", "NK", "TP"),
        (r"balance board", "CA", "SH ABD AB"),
        (r"", "AB", ""),
    ],
    "Quad Extension": [(r"", "Q", "")],
}

COARSE = {"shoulders": "front delts"}


def _names(codes: str) -> list[str]:
    return [M[c] for c in codes.split()]


def stretch_muscles(rec: dict) -> tuple[list[str], list[str]]:
    """Stretches keep the source muscles; "shoulders" becomes the delt that is stretched."""
    n = rec["en"].lower()

    def fine(m: str) -> str:
        if m != "shoulders":
            return m
        return "rear delts" if re.search(r"cross[- ]body|rear|posterior|sleeper|round the world", n) else "front delts"

    pm = list(dict.fromkeys(fine(m) for m in rec["pm"]))
    sm = [m for m in dict.fromkeys(fine(m) for m in rec["sm"]) if m not in pm]
    return pm, sm


def refine(rec: dict) -> tuple[list[str], list[str]]:
    if rec["c"] == "stretching":
        return stretch_muscles(rec)
    rules = R[rec["g"]]
    text = rec["en"].lower()
    if rec["g"] == "Olympic Lift":
        text += " | " + " ".join(rec["eq"])
    for rx, p, s in rules:
        if re.search(rx, text):
            pm = _names(p)
            return pm, [m for m in _names(s) if m not in pm]
    raise AssertionError(f"no rule for {rec['id']}")
