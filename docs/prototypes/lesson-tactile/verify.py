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
    """The scan from both ends, as pointer-scans.yaml writes it."""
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
    """The loop from variable-windows.yaml. Returns where it stops, and `counts` after each drop."""
    counts = {}
    for letter in s:
        counts[letter] = counts.get(letter, 0) + 1
    left, history = 0, [dict(counts)]
    while len(counts) > limit:
        gone = s[left]
        counts[gone] -= 1
        if counts[gone] == 0:
            del counts[gone]
        left += 1
        history.append(dict(counts))
    return left, history


def longest_from(s, left, right, limit):
    """The longest valid window that a scan can still reach from this left edge."""
    best = 0
    for end in range(right, len(s)):
        while len(set(s[left:end + 1])) > limit:
            left += 1
        best = max(best, end + 1 - left)
    return best


def pairs(nums, target):
    return [(a, b) for a, b in combinations(nums, 2) if a + b == target]


def only_right(question, value):
    """Exactly one option is right, and it is the one that shows `value`."""
    right = [o['text'].replace('`', '') for o in question['options'] if o['right']]
    ok(len(right) == 1, f"one right option in {question['stem']}")
    ok(right[0] == value, f"{question['stem']} says {right[0]}, Python says {value}")
    ok(len({o['text'] for o in question['options']}) == len(question['options']), 'no option appears twice')


def equations(text):
    """Every `a + b = c`, `a + b` makes c and `a + b` is c written in a text is true."""
    for a, b, c in re.findall(r'(\d+) \+ (\d+)(?: = |` makes |` is )(\d+)', text):
        ok(int(a) + int(b) == int(c), f'{a} + {b} = {c}')


# The inputs the scoring guide sets for this prototype, with the sums it lists.
lesson = {b['id']: b for b in data['lesson']}
main, transfer, window = lesson['main'], lesson['transfer'], lesson['window']
ok((main['list'], main['target']) == ([2, 11, 15, 23, 25, 26], 34), 'main board input')
ok([s for *_, s in scan(main['list'], 34)] == [28, 37, 36, 34], 'main board sums')
ok((transfer['list'], transfer['target']) == ([2, 4, 8, 12, 15, 28], 23), 'transfer input')
ok([s for *_, s in scan(transfer['list'], 23)] == [30, 17, 19, 23], 'transfer sums')
ok((window['letters'], window['right'], window['limit']) == ('ababcbcb', 4, 2), 'window board input')
ok(shrink('ababc', 2)[0] == 3, 'window board stop')
# The study's reserved lists: next-day checks and the other prototypes' boards never appear here.
reserved = [[7, 12, 14, 15, 17, 27], [5, 9, 14, 19, 25, 27], [5, 12, 14, 17, 22, 28], [7, 9, 11, 15, 16, 21],
            [6, 9, 16, 19, 24, 27], [6, 8, 10, 11, 19, 22], [7, 9, 11, 12, 26, 27]]
boards = data['lesson'] + data['guided'] + data['practice']
ok(not [b for b in boards if b.get('list') in reserved], 'no reserved list is used')
ok(transfer['list'] not in [b.get('list') for b in boards if b['id'] != 'transfer'], 'the transfer list appears once')

for board in boards + list(data['small'].values()):
    if 'letters' in board:
        s = board['letters'][:board['right'] + 1]
        ok(len(set(s[:-1])) <= board['limit'] < len(set(s)), f'{s}: the last letter is the one that breaks the limit')
        ok(shrink(s, board['limit'])[0] >= board.get('made', 0), f'{s}: no drop too many is made for the learner')
        continue
    nums = board['list']
    ok(nums == sorted(set(nums)), f'{nums} is sorted with no repeats')
    ok(len(pairs(nums, board['target'])) == 1, f'{nums} has one pair for {board["target"]}')

# A learner who copies the moves of one board on the next one fails: a guided board never has the answer
# of the board it leads back to, and practice never repeats a lesson board or the next-day order.
def order(nums, goal):
    return ''.join('l' if total < goal else 'r' for *_, total in scan(nums, goal)[:-1])


def stops(b):
    return shrink(b['letters'][:b['right'] + 1], b['limit'])[0]


kinds_of = lambda name, kind: [b for b in data[name] if b['kind'] == kind]
used = [order(b['list'], b['target']) for b in kinds_of('lesson', 'pointers') + kinds_of('guided', 'pointers') + kinds_of('practice', 'pointers')]
ok(len(set(used)) == len(used) and 'rlr' not in used, f'no order of moves repeats: {used}')
ok(stops(window) not in [stops(b) for b in kinds_of('guided', 'window') + kinds_of('practice', 'window')], 'no other window stops where the main one does')

seen = set()
for path in paths:
    board = path['board']
    nums, target = board.get('list'), board.get('target')
    if 'success' in path or 'dropped' in path:
        s = board['letters'][:board['right'] + 1]
        stop, history = shrink(s, board['limit'])
        if 'success' in path:
            inside, text = s[stop:], path['success']
            gone = s[stop - 1]
            ok(gone not in inside, f'{s}: the last drop took the last {gone}')
            ok(text.startswith('`' + ', '.join(inside) + f'` is {len(set(inside))} types.'), text)
            ok(('was not enough' in text) == (s.count(gone) > 1) and ('The only' in text) == (s.count(gone) == 1) and f'`{gone}`' in text, f'{s}: {text}')
            seen.add((board['id'], 'success'))
        else:
            k, text = path['dropped'], path['reason']
            letter, now = s[k], history[k + 1]
            ok((f'Another `{letter}` is inside' in text) == (letter in now) and (f'the last `{letter}`' in text) == (letter not in now), f'{s} drop {k}: {text}')
            ok(f'{len(now)} keys' in text, f'{s} drop {k}: {text}')
            seen.add((board['id'], 'dropped', k))
        continue
    if 'reason' in path:
        l, r, total = path['l'], path['r'], path['sum']
        ok((l, r, total) in scan(nums, target)[:board['made']], 'a move made for the learner is a move of the scan')
        equations(path['reason'])
        low, high, over = nums[l], nums[r], total > target
        ok(low == min(nums[l:r]) and high == max(nums[l + 1:r + 1]), 'smallest and largest partner left')
        want = f"is over {target}. {low} is the smallest partner left, so the {high}" if over else f"is under {target}. {high} is the largest partner left, so the {low}"
        ok(want in path['reason'], path['reason'])
        seen.add((board['id'], 'made', l, r))
        continue

    q = path['question']
    for text in [q['stem'], q.get('fact') or '', *q['explain'], *(o['text'] for o in q['options'])]:
        equations(text)

    if 'letters' in board:
        s, k, limit = board['letters'][:board['right'] + 1], path['left'], board['limit']
        stop, history = shrink(s, limit)
        ok(path['stop'] == stop and k != stop, f'{s}: the loop stops at {stop}')
        seen.add((board['id'], k))
        if k > stop:
            before = s[k - 1:]
            ok(len(set(before)) <= limit, f'{s}: the window before the last drop fits the limit')
            ok('`' + ', '.join(before) + '`' in q['stem'] and f'`{s[k - 1]}` stay' in q['stem'], q['stem'])
            mine, best = (longest_from(board['letters'], edge, board['right'], limit) for edge in (k, stop))
            ok(mine < best and f'{mine} letter' in q['fact'], f'{q["fact"]} Python says {mine}')
            if len(board['letters']) > len(s):
                whole = max(longest_from(board['letters'], 0, 0, limit), best)
                ok(best == whole and f'longest possible is {best}.' in q['fact'], f'{q["fact"]} Python says {best} and {whole}')
            else:
                ok('The loop keeps a longer one' in q['fact'], q['fact'])
            ok('limit' not in q['fact'], 'the fact does not give the reason away')
            kinds = len(set(before))
            only_right(q, f"The window held {kinds} type{'s' if kinds > 1 else ''}, which is within the limit")
            ok(limit == 2 and len(s[stop + 1:]) >= 1, 'a window of 1 letter is valid too, so "at least 2 letters" is false')
        elif k < 2:
            ok(len(history[k]) > limit, f'{s} at {k}: the test is true')
            only_right(q, 'The loop drops the next left letter and tests again')
        else:
            gone = s[k - 1]
            was, now = history[k - 1][gone], history[k].get(gone, 0)
            ok(now > 0 and len(history[k]) == len(history[k - 1]) > limit, f'{s} at {k}: a count fell, and no key left')
            ok(f'from {was} to {now}' in q['fact'], q['fact'])
            only_right(q, 'A count reaches 0 and its key is deleted')
        continue

    steps = scan(nums, target)
    if path.get('why'):
        l0, r0, first = steps[0]
        over = first > target
        gone, other = (nums[r0], nums[l0]) if over else (nums[l0], nums[r0])
        partners = [n for n in nums if n != gone]
        ok(other == (min if over else max)(partners), f'{other} is the best partner of {gone}')
        ok(all((gone + n > target) if over else (gone + n < target) for n in partners), f'every sum with {gone} misses the same way')
        only_right(q, 'It overshot with the smallest partner left, so every other partner overshoots too' if over
                   else 'It fell short with the largest partner left, so every other partner falls short too')
        ok(gone == (max if over else min)(nums), f'{gone} is the {"largest" if over else "smallest"} value')
        second = board['otherTarget']
        found = pairs(nums, second)
        ok(len(found) == 1 and gone in found[0], f'target {second}: the one pair is {found}, and it uses {gone}')
        ok((first < second) if over else (first > second), f'target {second}: the first sum misses the other way')
        only_right(q['followUps']['extreme'], f'No, {found[0][0]} + {found[0][1]} is {second}')
        only_right(q['followUps']['later'], f"Miss that pair, because no move brings {'r' if over else 'l'} back")
        ok(all(a <= b for (a, *_), (b, *_) in zip(steps, steps[1:])) and all(a >= b for (_, a, _), (_, b, _) in zip(steps, steps[1:])), 'l only moves right, r only moves left')
        for follow in q['followUps'].values():
            for text in [follow['stem'], *follow['explain'], *(o['text'] for o in follow['options'])]:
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
    low, high = nums[l], nums[r]
    ruled_out = high if over else low
    ok(ruled_out not in pairs(nums, target)[0], f'{ruled_out} is in no pair')
    if move in ('move-l', 'move-r'):
        after = nums[l + 1] + high if move == 'move-l' else low + nums[r - 1]
        ok(abs(after - target) > abs(total - target), f'{nums}: {move} from {total} goes further from {target}, to {after}')
        ok(f'= {after}`, further from {target}' in q['explain'][0], 'the sum after the move is the one shown')
        only_right(q, f"It stays the same or goes {'up' if move == 'move-l' else 'down'}")
    elif move == 'move-both':
        small = data['small']['both-over' if over else 'both-under']
        a, t = small['list'], small['target']
        ok((a[0] + a[-1] > t) == over, f'{a}: the first sum misses the same way')
        ok(not [1 for x, y in combinations(a[1:-1], 2) if x + y == t], f'{a}: both in loses the pair')
        kept = a[0] if over else a[-1]
        one, two = pairs(a, t)[0]
        ok(kept in (one, two), f'{a}: the one pair uses {kept}')
        only_right(q, f'Yes, {one} + {two} is {t}')
        lands = l + 1 < r - 1 and nums[l + 1] + nums[r - 1] == target
        ok(lands == (len(q['explain']) == 2), f'{nums} at {l}, {r}: the page says so when both in lands on the pair by luck')
        ok(all(str(n) not in re.findall(r'\d+', q['explain'][-1]) for n in (low, high, target)) or not lands, 'without naming the value to keep or the pair')
        ok(f'no pair makes {t}' in q['explain'][0], q['explain'][0])
        ok(f'{low} and {high}' in q['fact'], 'dropped values')
    else:
        small = data['small']['stop-over' if over else 'stop-under']
        a, t = small['list'], small['target']
        ok((a[0] + a[-1] > t) == over, f'{a}: the first sum misses the same way')
        out, open_ = (a[-1], a[0]) if over else (a[0], a[-1])
        ok(all((out + n > t) if over else (out + n < t) for n in a if n != out), f'{a}: the sum rules out every pair with {out}')
        ok(any((open_ + n <= t) if over else (open_ + n >= t) for n in a if n != open_), f'{a}: it does not rule out every pair with {open_}')
        ok(pairs(a, t), f'{a}: a pair is still open')
        ok(f'{total}, {"over" if over else "under"} {target}' in q['fact'], q['fact'])
        only_right(q, f'Only the pairs that use {out}')

# Nothing was left out: every wrong move from every position on every board has a question.
expected = set()
for board in boards:
    made = board.get('made', 0)
    if 'letters' in board:
        stop = stops(board)
        expected |= {(board['id'], 'success')} | {(board['id'], 'dropped', k) for k in range(made)}
        expected |= {(board['id'], k) for k in range(made, board['right'] + 1) if k != stop}
        continue
    steps = scan(board['list'], board['target'])
    expected |= {(board['id'], 'made', l, r) for l, r, _ in steps[:made]}
    for l, r, total in steps[made:-1]:
        wrong = ['move-l' if total > board['target'] else 'move-r'] + ([] if board.get('firstTouch') else ['move-both', 'give-up'])
        expected |= {(board['id'], l, r, move) for move in wrong}
    if board.get('otherTarget'):
        expected.add((board['id'], 'why'))
ok(seen == expected, f'missing or extra paths: {seen ^ expected}')
print(f'{len(boards)} boards, {len(paths)} paths, {checks} checks passed')
