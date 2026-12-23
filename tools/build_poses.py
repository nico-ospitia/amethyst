#!/usr/bin/env python3
"""Turns the poses of the exercises without photos into the app's data.

    tools/curation/poses.txt  ->  public/data/poses.json

The source file explains its own format at the top. Here each exercise ends up with its poses written in full (the
app does the rest: src/lib/pose.ts puts the body in them, src/lib/gear.ts draws the equipment), and everything that
can be checked without drawing is checked: names, numbers, sides, and that exactly the exercises without photos are
in it.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'tools/curation/poses.txt'
OUT = ROOT / 'public/data/poses.json'

# what a pose can say, with how many values each takes: of the whole body…
BODY = {
    'x': 1, 'y': 1, 'z': 1, 'lean': 1, 'roll': 1, 'turn': 1, 'over': 1, 'bend': 1, 'side': 1, 'twist': 1,
    'nod': 1, 'tilt': 1, 'look': 1, 'bar': (3, 4), 'barat': (1, 3), 'wide': 1, 'hands': 1, 'poise': 1, 'keep': 1,
}
# … and of each arm and leg (with L or R after it, or both sides at once)
LEG = {
    'leg': (1, 3), 'knee': 1, 'spin': 1, 'foot': 1, 'sole': 1, 'step': (2, 3), 'stay': (1, 3), 'toe': 1, 'heel': 1,
    'toes': 1, 'kneel': (1, 2), 'lie': 1, 'knees': (1, 3),
}
ARM = {
    'arm': (1, 3), 'low': 1, 'elbow': 1, 'rot': 1, 'fore': (1, 3), 'grip': 1, 'wrist': 1, 'palm': 1, 'fingers': 1, 'prop': 1,
    'hand': (1, 4), 'hold': (1, 3), 'elbows': (1, 3), 'shrug': 1, 'reach': 1,
}
LIMBS = {**LEG, **ARM}
# where a leg or an arm goes, and what each of these takes away of what was said before of that limb
LEG_PLACE = ('leg', 'step', 'stay', 'sole', 'kneel', 'lie')
ARM_PLACE = ('arm', 'hand', 'hold', 'palm', 'prop', 'low')
LEG_FIXED = ('sole', 'step', 'stay', 'kneel')
ARM_FIXED = ('palm', 'prop', 'hold')
BENT = ('elbow', 'wrist', 'rot', 'fore', 'fingers')
UNDOES = {
    'leg': ('step', 'stay', 'sole', 'kneel', 'lie'),
    'step': ('leg', 'stay', 'sole', 'kneel', 'lie'),
    'stay': ('leg', 'step', 'sole', 'kneel', 'lie'),
    'sole': ('step', 'stay', 'kneel', 'lie'),
    'kneel': ('step', 'stay', 'sole', 'lie'),
    'lie': ('step', 'stay', 'sole', 'kneel'),
    'arm': ('hand', 'hold', 'palm', 'prop', 'low', *BENT),
    'hand': ('arm', 'hold', 'palm', 'prop', 'low', *BENT),
    'hold': ('arm', 'hand', 'palm', 'prop', 'low', *BENT),
    'palm': ('hand', 'hold', 'prop', 'low'),
    'prop': ('hand', 'hold', 'palm', 'low'),
    'fore': ('elbow', 'rot'),
}
SPOTS = set('hip waist belly chest collar sternum low back bum nape temple chin shoulder elbow thigh knee under shin '
            'calf achilles ankle toes sole traps'.split())
WORDS = {'palm': {'wall'}, 'hands': {'over', 'under', 'in'}, 'knee': {'any'}, 'elbow': {'any'}}
OPTIONS = {'cam': 1, 'up': 1, 'crop': 2, 'hold': 0, 'loop': 0, 'still': 1, 't': (1, 12), 'lift': 1, 'fists': 1, 'gear': (1, 40)}

errors: list[str] = []
where = ''


def fail(text: str) -> None:
    errors.append(f'{where}: {text}')


def value(key: str, text: str):
    if text in WORDS.get(key, ()):
        return None if text == 'any' else text
    if key in ('hand', 'barat') and not re.match(r'^-?[.\d]', text):
        if (text[1:] if text[0] == 'x' else text) not in SPOTS:
            fail(f'no place called {text}')
        return text
    try:
        n = float(text)
    except ValueError:
        fail(f'{key}: {text} is not a number')
        return 0
    if abs(n) > 360:
        fail(f'{key}: {text} is too much')
    return int(n) if n == int(n) else n


def split(key: str) -> tuple[str, str]:
    """A key and its side, '' for both."""
    if key in BODY or key in LIMBS or key == 'rest':
        return key, ''
    if key[:-1] in LIMBS and key[-1] in 'LR':
        return key[:-1], key[-1]
    fail(f'no key called {key}')
    return key, ''


def read(tokens: list[str], named: dict, base: dict | None) -> dict:
    """A pose from its words, on top of `base` if it has one. Limbs are kept one side at a time."""
    pose = dict(base or {})
    for token in tokens:
        if '=' not in token and token not in ('stay', 'hold', 'keep'):
            if token == 'flip':
                pose = flip(pose)
            elif token in named:
                merge(pose, named[token])
            else:
                fail(f'no pose called {token}')
            continue
        key, _, text = token.partition('=')
        key, side = split(key)
        if key == 'rest':
            rest = [r.split(':') for r in text.split(',') if r]
            pose['rest'] = [[part, float(h) if '.' in h else int(h)] for part, h in rest]
            if not rest:
                del pose['rest']
            continue
        values = [value(key, v) for v in (text or '1').split(',')]
        want = BODY.get(key) or LIMBS.get(key) or 1
        low, high = want if isinstance(want, tuple) else (want, want)
        if not low <= len(values) <= high:
            fail(f'{key} takes {low}–{high} values')
        v = values[0] if len(values) == 1 and key not in ('leg', 'arm', 'fore', 'hand', 'elbows', 'knees', 'barat') else values
        say(pose, key, side or 'LR', v)
    return pose


def of_arm(key: str) -> bool:
    """Whether it says where one arm is (`hands`, of both on a bar, isn't one of them)."""
    return key[-1] in 'LR' and key[:-1] in (*ARM_PLACE, *BENT)


def say(pose: dict, key: str, sides: str, v) -> None:
    """One value more: it takes away what it contradicts."""
    if key in BODY:
        if key in ('bar', 'barat'):
            for k in [k for k in pose if of_arm(k) or k in ('bar', 'barat')]:
                pose.pop(k)
        pose[key] = v
        return
    for side in sides:
        for k in UNDOES.get(key, ()):
            pose.pop(k + side, None)
        pose[key + side] = v
    if key in ARM_PLACE and all(any(k + s in pose for k in ARM_PLACE) for s in 'LR'):
        for k in ('bar', 'barat', 'wide', 'hands'):
            pose.pop(k, None)


def merge(pose: dict, new: dict) -> None:
    """A whole named pose: where it says something of a limb, all that was said before of it goes."""
    for side in 'LR':
        for places, rest in ((LEG_PLACE, ('knee', 'heel', 'toes', 'knees', 'foot', 'spin')), (ARM_PLACE, (*BENT, 'elbows'))):
            if any(k + side in new for k in places):
                for k in (*places, *rest):
                    pose.pop(k + side, None)
    if 'bar' in new or 'barat' in new:
        for k in [k for k in pose if of_arm(k) or k in ('bar', 'barat')]:
            pose.pop(k)
    elif all(any(k + s in new for k in ARM_PLACE) for s in 'LR'):
        for k in ('bar', 'barat', 'wide', 'hands'):
            pose.pop(k, None)
    pose.update(new)


def carry(pose: dict) -> dict:
    """What stays for the next pose: hands and feet on something stay where they are."""
    out = dict(pose)
    for side in 'LR':
        for places, fixed, stay in ((LEG_PLACE, LEG_FIXED, 'stay'), (ARM_PLACE, ARM_FIXED, 'hold')):
            if any(k + side in out for k in fixed):
                for k in places:
                    out.pop(k + side, None)
                out[stay + side] = 1
                if stay == 'hold':
                    for k in ('fingers', 'rot', 'fore', 'wrist'):
                        out.pop(k + side, None)
    return out


def flip(pose: dict) -> dict:
    """The same, seen in a mirror."""
    out = {}
    for k, v in pose.items():
        if k[:-1] in LIMBS and k[-1] in 'LR':
            out[k[:-1] + ('R' if k[-1] == 'L' else 'L')] = v
        elif k in ('x', 'roll', 'turn', 'over', 'side', 'twist', 'tilt', 'look'):
            out[k] = -v
        elif k == 'bar':
            out[k] = [v[0], -v[1], *v[2:]]
        else:
            out[k] = v
    return out


def tidy(pose: dict) -> dict:
    """Both sides together where they say the same."""
    out = {}
    for k, v in pose.items():
        if k[:-1] in LIMBS and k[-1] in 'LR':
            other = pose.get(k[:-1] + ('R' if k[-1] == 'L' else 'L'), 'none')
            if other == v:
                out[k[:-1]] = v
                continue
        out[k] = v
    return out


def options(text: str) -> dict:
    out = {}
    for token in text.split():
        key, _, v = token.partition('=')
        if key not in OPTIONS:
            fail(f'no option called {key}')
            continue
        if key in ('hold', 'loop'):
            out[key] = 1
        elif key == 'gear':
            out['g'] = [[part if i == 0 or not re.match(r'^-?[.\d]+$', part) else (float(part) if '.' in part else int(part))
                         for i, part in enumerate(re.split(r'[:,]', piece))] for piece in v.split('+')]
        else:
            nums = [float(n) if '.' in n else int(n) for n in v.split(',')]
            out[key] = nums if len(nums) > 1 else nums[0]
    return out


def main() -> None:
    global where
    named: dict[str, dict] = {}
    moves: dict[str, dict] = {}
    section = ''
    text = re.sub(r'\\\n\s*', ' ', SOURCE.read_text())
    for number, line in enumerate(text.splitlines(), 1):
        line = line.split('#')[0].strip()
        if not line:
            continue
        if line.startswith('['):
            section = line.strip('[]')
            continue
        name, _, rest = line.partition(' = ')
        where = f'{name.strip() or number}'
        if section == 'poses':
            key = name.strip()
            if key in BODY or key in LIMBS or key in named:
                fail('taken name')
            named[key] = read(rest.split(), named, None)
            continue
        steps, _, opts = rest.partition(' | ')
        poses: list[dict] = []
        for step in steps.split(' > '):
            words = step.split()
            if words and words[0] == '+':
                if not poses:
                    fail('+ needs a pose before it')
                    continue
                poses.append(read(words[1:], named, carry(poses[-1])))
            elif words and words[0] in ('back', 'flip') and poses:
                # the first pose again, or the last one in the mirror; with a number, that one
                which = 0 if words[0] == 'back' else -1
                if len(words) > 1 and words[1].isdigit():
                    which = int(words.pop(1))
                    if which >= len(poses):
                        fail(f'there is no pose {which} before this one')
                        which = 0
                poses.append(read(words[words[0] == 'back':], named, poses[which]))
            else:
                poses.append(read(words, named, None))
        move = {'p': [tidy(p) for p in poses], **options(opts)}
        for i in name.split(','):
            i = i.strip()
            if i in moves:
                fail(f'{i} is twice')
            moves[i] = move
    ex = json.loads((ROOT / 'public/data/exercises.json').read_text())['ex']
    without = {e['id'] for e in ex if not e.get('img')}
    where = 'poses.txt'
    for i in sorted(set(moves) - without):
        fail(f'{i} has a photo or does not exist')
    missing = sorted(without - set(moves))
    if missing:
        (fail if '--partial' not in sys.argv else lambda t: print('  ' + t))(f'{len(missing)} without poses: {", ".join(missing[:6])}…')
    if errors:
        print('\n'.join(errors[:60]))
        sys.exit(1)
    OUT.write_text(json.dumps(dict(sorted(moves.items())), separators=(',', ':')) + '\n')
    print(f'{len(moves)} exercises, {OUT.stat().st_size / 1024:.0f} kB')


if __name__ == '__main__':
    main()
