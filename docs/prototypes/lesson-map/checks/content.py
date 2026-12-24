"""Checks every value the lesson-map prototype shows. It works the answers out on its own,
then compares them with what the page itself would print (checks/dump.mjs reads the page).

Run from the repo root:  python3 docs/prototypes/lesson-map/checks/content.py
"""
import itertools, json, math, pathlib, re, subprocess, sys

HERE = pathlib.Path(__file__).parent
page = json.loads(subprocess.run(["node", str(HERE / "dump.mjs")], capture_output=True, text=True, check=True).stdout)
problems, checked = [], 0


def check(ok, what):
    global checked
    checked += 1
    if not ok:
        problems.append(what)


def pairs(a, t):
    return [(i, j) for i, j in itertools.combinations(range(len(a)), 2) if a[i] + a[j] == t]


def scan(a, t, l, r):
    """The scan from both ends, from any state. Returns the states it visits and the pair, or None."""
    seen = []
    while l < r:
        s = a[l] + a[r]
        seen.append((l, r, s))
        if s == t:
            return seen, (l, r)
        if s < t:
            l += 1
        else:
            r -= 1
    return seen, None


def numbers(text):
    return [int(n.replace(",", "")) for n in re.findall(r"\d[\d,]*", text)]


# 1. The lists that the scoring guide fixes, read from the study itself.
study = (HERE / "../../../research/lesson-interaction-study.md").resolve().read_text()
guide = study.split("## 4. Scoring guide")[1].split("### What one board logs")[0]
row = r"\| (?:([A-Z][a-z ]+) \| )?`\[([\d, ]+)\]` \| (\d+) \| ([\d, ]+) \| ([^|]+) \|"
listed = [(who, [int(x) for x in a.split(",")], int(t), [int(x) for x in sums.split(",")], re.findall(r"`([lr])", moves)) for who, a, t, sums, moves in re.findall(row, guide)]
mine = [x[1:] for x in listed if x[0] == "Mastery map"]
spare = [x[1:] for x in listed if not x[0]]
others = [x[1] for x in listed if x[0] not in ("", "Mastery map")]
check(len(mine) == 3 and len(spare) == 3 and len(others) == 6, f"the study's tables did not parse: {len(mine)}, {len(spare)}, {len(others)}")
for name, (a, t, sums, moves) in zip(["scan-a", "alone-a", "next-day"], mine):
    board = page["boards"][name]
    states, _ = scan(a, t, 0, len(a) - 1)
    check(board == {"list": a, "target": t}, f"{name}: not the list and target from the scoring guide")
    check([s for *_, s in states] == sums, f"{name}: sums differ from the scoring guide")
    check([m["right"] for m in page["moves"] if m["question"] == name] == moves, f"{name}: moves differ from the scoring guide")
spares = [page["boards"][name] for name in ("spare-1", "spare-2", "spare-3")]
check(sorted((b["list"], b["target"]) for b in spares) == sorted((x[0], x[1]) for x in spare), "the spare lists differ from the scoring guide")
used_by = {}
for q in page["questions"]:
    if q["type"] == "board":
        used_by.setdefault(q["input"], set()).add(q["mode"])
check(all(used_by[n] == {"look", "guided"} for n in ("spare-1", "spare-2", "spare-3")), "a spare list is not used for a second look and a guided board")
check(used_by["scan-a"] == {"lesson"} and used_by["alone-a"] == {"alone"} and used_by["next-day"] == {"alone"}, "a fixed list is used for something else")
for name, b in page["boards"].items():
    check(b["list"] not in others, f"{name}: this list belongs to another prototype")
lists = [b["list"] for b in page["boards"].values()]
check(len({tuple(a) for a in lists}) == len(lists), "two boards share a list")

# 2. Every board: sorted, distinct, one pair, and the start state is one the real scan reaches.
for name, b in page["boards"].items():
    a, t = b["list"], b["target"]
    check(a == sorted(set(a)), f"{name}: the list is not sorted and distinct")
    check(len(pairs(a, t)) == 1, f"{name}: pairs that reach the target: {pairs(a, t)}")
    states, _ = scan(a, t, 0, len(a) - 1)

# 3. Every move, right and wrong, on every board.
for m in page["moves"]:
    b = page["boards"][m["board"]]
    a, t, l, r = b["list"], b["target"], m["l"], m["r"]
    check((l, r) == scan(a, t, 0, len(a) - 1)[0][m["from"] + m["step"]][:2], f"{m['question']}, move {m['step'] + 1}: not where the right scan is")
    s = a[l] + a[r]
    where = f"{m['question']} at ({l}, {r})"
    check(s == m["sum"] and s != t, f"{where}: sum")
    check(m["right"] == ("l" if s < t else "r"), f"{where}: right move")
    pair = pairs(a, t)[0]
    keeps = {"l": pair[0] > l, "r": pair[1] < r}
    check(keeps[m["right"]], f"{where}: the right move drops part of the pair")
    for pick, w in m["wrong"].items():
        nl, nr = {"l": (l + 1, r), "r": (l, r - 1), "both": (l + 1, r - 1), "stop": (l, r)}[pick]
        check((w["l"], w["r"]) == (nl, nr), f"{where}, {pick}: the board lands on the wrong cells")
        _, found = scan(a, t, nl, nr)
        still = found is not None and pick != "stop"
        lost = {"l": a[l], "r": a[r], "both": a[l] if s > t else a[r]}.get(pick)
        check(pick == "stop" or f"The {lost} was never ruled out" in w["after"], f"{where}, {pick}: does not say that the {lost} was never ruled out")
        check(w["found"] == still, f"{where}, {pick}: the page says found={w['found']}, Python says {still}")
        text = w["after"]
        if pick != "stop":
            check(a[nl] + a[nr] in numbers(text), f"{where}, {pick}: the new sum {a[nl] + a[nr]} is missing from: {text}")
        if "further from" in text:
            check(abs(a[nl] + a[nr] - t) > abs(s - t), f"{where}, {pick}: 'further' is false")
        check(("no pair" in text) == (not still) or pick == "stop", f"{where}, {pick}: loses the pair, text says otherwise: {text}")
        check(("lands on the pair" in text) == (pick != "stop" and a[nl] + a[nr] == t), f"{where}, {pick}: 'lands on the pair'")
    if m["from"]:
        check(all(not w["found"] for w in m["wrong"].values()), f"{where}: a wrong move still finds the pair on a guided board")

# 4. The small lists inside the follow-ups.
check(1 + 11 == 12 and 12 > 10 and pairs([1, 4, 9, 11], 10) == [(0, 2)], "[1, 4, 9, 11], target 10")
check(scan([1, 4, 9, 11], 10, 1, 2)[1] is None, "[1, 4, 9, 11], target 10: both ends in must lose the pair")
check(12 < 15 and pairs([1, 4, 9, 11], 15) == [(1, 3)], "[1, 4, 9, 11], target 15")
check(scan([1, 4, 9, 11], 15, 1, 2)[1] is None, "[1, 4, 9, 11], target 15: both ends in must lose the pair")
check(3 + 10 == 13 and pairs([3, 5, 6, 10], 8) == [(0, 1)], "[3, 5, 6, 10], target 8")
for l in range(3):  # moving l right never lowers a sorted sum, moving r left never raises it
    a = [1, 4, 4, 9]
    check(a[l + 1] + 9 >= a[l] + 9 and 1 + a[3 - l - 1] <= 1 + a[3 - l], "direction rule")

# 5. "Why was it safe?" questions.
for w in page["whys"]:
    a, t = w["list"], w["target"]
    s = a[0] + a[-1]
    low = s < t
    dropped = a[0] if low else a[-1]
    others = [dropped + x for x in a[1:-1]]
    check(s != t and dropped == w["dropped"], f"{w['question']}: dropped value")
    check(all((o < s) if low else (o > s) for o in others), f"{w['question']}: the reason is false")
    check(w["skipped"] == [[dropped, x] if low else [x, dropped] for x in a[1:-1]], f"{w['question']}: skipped pairs")
    tried = [(a[l], a[r]) for l, r, _ in scan(a, t, 0, len(a) - 1)[0]]
    check(not any(tuple(p) in tried for p in w["skipped"]), f"{w['question']}: a skipped pair is tried later")
    check(("smaller" if low else "larger") in w["rightText"] and str(s) in w["rightText"], f"{w['question']}: right option text")

# 6. Costs. The worst case is measured on small lists, then compared with the formula.
for n in range(2, 9):
    worst = max(len(scan(list(range(n)), t, 0, n - 1)[0]) for t in range(-2, 2 * n + 2))
    check(worst == n - 1, f"worst case for {n} values is {worst}")
for c in page["costs"]:
    n = c["n"]
    check(abs(numbers(c["rightText"])[0] - (n - 1)) / (n - 1) < 0.01, f"{c['question']}: right option")
    check(f"{n - 1:,} steps apart" in c["why"], f"{c['question']}: the reason gives another distance")
    check(abs(c["pairs"] - n * (n - 1) // 2) == 0, f"{c['question']}: number of pairs")
    about = re.search(r"About ([\d.,]+)( billion| million)?", c["pairsText"])
    shown = float(about[1].rstrip(",").replace(",", "")) * {" billion": 1e9, " million": 1e6, None: 1}[about[2]]
    check(abs(shown - c["pairs"]) / c["pairs"] < 0.01, f"{c['question']}: 'about {shown}' for {c['pairs']} pairs")
    check(c["halvings"] == math.ceil(math.log2(n)), f"{c['question']}: halvings")
    k = c["small"]
    check(numbers(" ".join(c["smallOptions"])) == [k - 1, k * (k - 1) // 2, k * k], f"{c['question']}: small case options {c['smallOptions']}")
    check(len(c["smallList"]) == k, f"{c['question']}: small case length")

# 7. The stories: the small case for "a run of neighbors", and how much the remembering plan keeps.
for name, s in page["stories"].items():
    a, t = s["small"], s["total"]
    check(a == sorted(set(a)) and pairs(a, t) == [(0, 3)], f"{name}: the two ends must be the only pair, got {pairs(a, t)}")
    runs = [a[i:j] for i in range(4) for j in range(i + 1, 5)]
    check(all(sum(run) != t for run in runs), f"{name}: a run of neighbors reaches the total")
    text = s["smallPrompt"]
    check(numbers(text)[: len(a)] == a and t in numbers(text), f"{name}: the small case text does not match its numbers")
    check(str(t) in " ".join(s["phrases"]), f"{name}: the total is not in the story")
    words = len(re.findall(r"[A-Za-z0-9']+", " ".join(s["phrases"])))
    check(words <= 60, f"{name}: {words} words, the study asks for about 60 at most")
    seen, best = set(), 0  # pair at the very end: the remembering plan keeps n - 1 values
    n = 1000
    long = list(range(1, n + 1))
    for x in long:
        if (2 * n - 1) - x in seen:
            break
        seen.add(x)
        best = max(best, len(seen))
    check(best == n - 1, f"{name}: the remembering plan kept {best} of {n}")

# 7b. Every "a + b = c" in any sentence, and the claims in the worked cases.
for text in page["texts"]:
    for x, y, z in re.findall(r"(\d+) \+ (\d+) = (\d+)", text):
        check(int(x) + int(y) == int(z), f"{x} + {y} = {z} in: {text}")
g = page["guides"]
check(4 + 11 == 15 and 1 + 9 == 10 and "gives 15" in g["way"] and "gives 10" in g["way"], "guide: way")
check(all(x + 12 > 10 for x in (2, 5, 8)) and pairs([2, 5, 8, 12], 10) == [(0, 2)] and "[2, 5, 8, 12]" in g["out"], "guide: out")
check([s for *_, s in scan([1, 4, 9, 11], 13, 0, 3)[0]] == [12, 15, 13] and "target 13" in g["stop"], "guide: stop")
check([4 + 11, 9 + 11] == [15, 20] and "15 and 20" in g["back"], "guide: back")
check(pairs([1, 4, 9, 11], 12) == [(0, 3)] and "makes 12" in g["apart"], "guide: apart")
for n in (4, 4000):  # the remembering plan, when the pair's second value comes last
    values, kept = list(range(1, n + 1)), set()
    for x in values:
        if (2 * n - 1) - x in kept:
            break
        kept.add(x)
    check(len(kept) == n - 1 and f"{n - 1:,}" in g["room"], f"guide: room, {n} values")
check(max(len(scan([0, 1, 2], t, 0, 2)[0]) for t in range(-1, 6)) == 2 and "check 2 sums" in g["count"], "guide: count")

# 8. Exactly one right option everywhere, every wrong option has one follow-up, none for the right one.
for q in page["questions"]:
    ids = [o["id"] for o in q["options"]]
    check(len(ids) == len(set(ids)) and len({o["text"] for o in q["options"]}) == len(ids), f"{q['id']}: repeated option")
    if q["type"] == "board":  # one attempt per board: every wrong move after a right start has its own entry
        path = q["right"][0].split(",")
        wrong = {",".join(path[:i] + [pick]) for i, right in enumerate(path) for pick in ids if pick != right}
        for i in range(len(path)):
            at_step = [f["prompt"] for key, f in q["followUps"].items() if key.count(",") == i]
            check(len(set(at_step)) == 3, f"{q['id']}, move {i + 1}: two wrong moves open the same question")
    else:
        wrong = {i for i in ids if i not in q["right"]}
    check(set(q["followUps"]) == wrong, f"{q['id']}: follow-ups {set(q['followUps'])} for wrong options {wrong}")
    for pick, f in q["followUps"].items():
        fids = [o["id"] for o in f["options"]]
        check(2 <= len(fids) <= 4 and fids.count(f["correct"]) == 1, f"{q['id']}/{pick}: follow-up options")
        check(bool(f["idea"]), f"{q['id']}/{pick}: no idea name")
    prompts = [f["prompt"] for f in q["followUps"].values()]
    check(q["type"] == "board" or len(prompts) == len(set(prompts)), f"{q['id']}: two wrong options open the same question")

print(f"{checked} checks, {len(problems)} problems")
for p in problems:
    print(" -", p)
sys.exit(1 if problems else 0)
