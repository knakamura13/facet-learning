"""Checks every value and every wrong path in index.html against plain Python.

Run gates.mjs first with --paths FILE, which writes every question the page can ask. This script
reads the boards from the page and the questions from that file, and works out each answer again
without using any of the page's own rules.

    node docs/prototypes/lesson-tactile/gates.mjs --paths /tmp/paths.json
    python3 docs/prototypes/lesson-tactile/verify.py /tmp/paths.json
"""
import json
import re
import sys
from itertools import combinations
from pathlib import Path

page = Path(__file__).with_name('index.html').read_text()
data = json.loads(re.search(r'id="boards">(.*?)</script>', page, re.S).group(1))
paths = json.loads(Path(sys.argv[1]).read_text())
checks = 0


def ok(condition, what):
    global checks
    checks += 1
    if not condition:
        sys.exit(f'FAILED: {what}')


def scan(nums, target):
    """The scan from both ends, as the deck writes it."""
    l, r = 0, len(nums) - 1
    steps = []
    while l < r:
        total = nums[l] + nums[r]
        steps.append((l, r, total))
        if total == target:
            return steps
        if total < target:
            l += 1
        else:
            r -= 1
    return steps


def shrink(s, limit):
    """The loop from variable-windows.yaml, with its counts."""
    counts = {}
    for letter in s:
        counts[letter] = counts.get(letter, 0) + 1
    left = 0
    while len(counts) > limit:
        gone = s[left]
        counts[gone] -= 1
        if counts[gone] == 0:
            del counts[gone]
        left += 1
    return left


def pairs(nums, target):
    return [(a, b) for a, b in combinations(nums, 2) if a + b == target]


def only_right(question, value):
    """Exactly one option is right, and it is the one that shows `value`."""
    right = [o['text'].replace('`', '') for o in question['options'] if o['right']]
    ok(len(right) == 1, f"one right option in {question['stem']}")
    ok(right[0] == value, f"{question['stem']} says {right[0]}, Python says {value}")


def equations(text):
    """Every `a + b = c` or `a + b` makes c` written in a text is true."""
    for a, b, c in re.findall(r'(\d+) \+ (\d+)(?: = |` makes )(\d+)', text):
        ok(int(a) + int(b) == int(c), f'{a} + {b} = {c}')


# The two inputs the scoring guide fixes, with the sums it lists.
fixed = {b['id']: b for b in data['lesson']}
ok((fixed['main']['list'], fixed['main']['target']) == ([3, 8, 14, 18, 19, 28], 26), 'main board input')
ok([s for *_, s in scan(fixed['main']['list'], 26)] == [31, 22, 27, 26], 'main board sums')
ok((fixed['transfer']['list'], fixed['transfer']['target']) == ([4, 12, 17, 20, 21, 29], 38), 'transfer input')
ok([s for *_, s in scan(fixed['transfer']['list'], 38)] == [33, 41, 33, 38], 'transfer sums')
ok(fixed['window']['letters'] == 'ababc' and shrink('ababc', 2) == 3, 'window board')

boards = data['lesson'] + data['practice']['pointers'] + data['practice']['window'] + [data['longer']]
for board in boards + list(data['small'].values()):
    if 'letters' in board:
        s = board['letters']
        ok(len(set(s[:-1])) <= board['limit'] < len(set(s)), f'{s}: the last letter is the one that breaks the limit')
        continue
    nums = board['list']
    ok(nums == sorted(set(nums)), f'{nums} is sorted with no repeats')
    ok(len(pairs(nums, board['target'])) == 1, f'{nums} has one pair for {board["target"]}')

seen = set()
for path in paths:
    board, q = path['board'], path['question']
    for text in [q['stem'], q.get('fact') or '', *q['explain'], *(o['text'] for o in q['options'])]:
        equations(text)

    if 'letters' in board:
        s, k, limit = board['letters'], path['left'], board['limit']
        stop = shrink(s, limit)
        ok(path['stop'] == stop and k != stop, f'{s}: the loop stops at {stop}')
        seen.add((board['id'], k))
        kinds = lambda text: '1 type' if len(set(text)) == 1 else f'{len(set(text))} types'
        if k > stop:
            only_right(q, kinds(s[k - 1:]))
            ok(len(set(s[k - 1:])) <= limit, f'{s}: the window before the last drop already fits')
        elif k == 1:
            ok(s[0] in s[1:], f'{s}: the dropped letter is still inside')
            ok(all(o['text'].strip('`') in s[1:] for o in q['options'] if not o['right']), 'each letter offered is still inside')
            only_right(q, 'None of them')
        else:
            only_right(q, kinds(s[k:]))
            ok(len(set(s[k:])) > limit, f'{s} from {k}: still over the limit')
            if k:
                ok(s.count(s[k - 1]) == 2 and s[k - 1] in s[k:], f'{s} from {k}: one of two was dropped, one is inside')
        continue

    nums, target = board['list'], board['target']
    steps = scan(nums, target)
    if path.get('why'):
        (l0, r0, first), (l1, r1, _), (l2, r2, _) = steps[:3]
        gone, other = (nums[r0], nums[l0]) if first > target else (nums[l0], nums[r0])
        partners = [n for n in nums if n != gone]
        ok(all(gone + n != target for n in partners), f'{gone} is in no pair')
        ok(other == (min if first > target else max)(partners), f'{other} is the best partner of {gone}')
        rest = [n for n in partners if n != other]
        ok(all((gone + n > target) if first > target else (gone + n < target) for n in rest), f'every other sum with {gone} misses the same way')
        word = ('larger', 'over') if first > target else ('smaller', 'under')
        only_right(q, f'Its other partners are all {word[0]} than {other}, so those sums are {word[1]} {target} too')
        only_right(q['followUps']['used-up'], f'{nums[l1]} + {nums[r1]}')
        small = data['small']['why-over' if first > target else 'why-under']
        pair = pairs(small['list'], small['target'])[0]
        edge = max(small['list']) if first > target else min(small['list'])
        ok(edge in pair, f'{edge} is in the pair {pair}')
        only_right(q['followUps']['extreme'], str(small['target'] - edge))
        for follow in q['followUps'].values():
            for text in [follow['stem'], *follow['explain']]:
                equations(text)
        order = [a + b == target for a, b in combinations(nums, 2)].index(True) + 1
        ok((path['sums'], path['title']) == (len(steps), order), f'found in {len(steps)} sums, {order} in order')
        seen.add((board['id'], 'why'))
        continue

    l, r, move, total = path['l'], path['r'], path['move'], nums[path['l']] + nums[path['r']]
    ok((l, r, total) in steps and total == path['sum'], f'{nums}: position {l}, {r} is on the way to the pair')
    over = total > target
    ok(path['right'] == ('move-r' if over else 'move-l') and move != path['right'], f'{nums} at {l}, {r}: {move} is wrong')
    seen.add((board['id'], l, r, move))
    if move in ('move-l', 'move-r'):
        after = nums[l + 1] + nums[r] if move == 'move-l' else nums[l] + nums[r - 1]
        ok(abs(after - target) > abs(total - target), f'{nums}: {move} from {total} goes further from {target}, to {after}')
        ok(f'= {after}`, further from {target}' in q['explain'][0], 'the sum after the move is the one shown')
        only_right(q, f"It stays the same or goes {'up' if move == 'move-l' else 'down'}")
    elif move == 'move-both':
        small = data['small']['both-over' if over else 'both-under']
        a, t = small['list'], small['target']
        ok((a[0] + a[-1] > t) == over, f'{a}: the first sum misses the same way')
        ok(not [1 for x, y in combinations(a[1:-1], 2) if x + y == t], f'{a}: both in loses the pair')
        kept = a[0] if over else a[-1]
        only_right(q, str(t - kept))
        ok([o['text'] for o in q['options'] if kept + int(o['text'] if o['text'].isdigit() else -999) == t] == [str(t - kept)], 'one value works')
        lands = l + 1 < r - 1 and nums[l + 1] + nums[r - 1] == target
        ok(lands == (len(q['explain']) == 2), f'{nums} at {l}, {r}: the page says so when both in lands on the pair by luck')
        ruled_out = nums[r] if over else nums[l]
        ok(str(nums[l]) in q['fact'] and str(nums[r]) in q['fact'] and ruled_out not in pairs(nums, target)[0], 'dropped values')
    else:
        small = data['small']['stop-over' if over else 'stop-under']
        a, t = small['list'], small['target']
        ok((a[0] + a[-1] > t) == over, f'{a}: the first sum misses the same way')
        out, open_ = (a[-1], a[0]) if over else (a[0], a[-1])
        ok(all((out + n > t) if over else (out + n < t) for n in a if n != out), f'{a}: the sum rules out every pair with {out}')
        ok(any((open_ + n <= t) if over else (open_ + n >= t) for n in a if n != open_), f'{a}: it does not rule out every pair with {open_}')
        ok(pairs(a, t), f'{a}: a pair is still open')
        only_right(q, f'Only the pairs that use {out}')

# Nothing was left out: every wrong move from every position on every board has a question.
expected = set()
for board in boards:
    if 'letters' in board:
        expected |= {(board['id'], k) for k in range(len(board['letters'])) if k != shrink(board['letters'], board['limit'])}
        continue
    for l, r, total in scan(board['list'], board['target'])[:-1]:
        wrong = ['move-l' if total > board['target'] else 'move-r'] + ([] if board.get('firstTouch') else ['move-both', 'give-up'])
        expected |= {(board['id'], l, r, move) for move in wrong}
    if board.get('why'):
        expected.add((board['id'], 'why'))
ok(seen == expected, f'missing or extra paths: {seen ^ expected}')
print(f'{len(boards)} boards, {len(paths)} wrong paths and closing questions, {checks} checks passed')
