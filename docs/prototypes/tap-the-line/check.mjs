/*
 * Checks index.html, and exits 1 on a failure.
 *
 *   node docs/prototypes/tap-the-line/check.mjs [--only chromium|webkit] [--job <pattern>] [--shots <folder>] [--reasons] [--times]
 *   node docs/prototypes/tap-the-line/check.mjs --write     records the runs again after a change to the problems
 *
 * 1. Python: runs every function in the page against a brute-force answer, and proves that one line, and only
 *    that line, is wrong. The runs and the new lists that the page plays back must equal what Python records.
 * 2. Words: every sentence about a run is tested against the values in Python's record of that run.
 * 3. Browsers: plays all three options right and wrong, by touch, mouse and keyboard, at ten window sizes and
 *    with letters at 200%. Double taps, held keys, reloads, Back, and learners who only copy or guess.
 * A script cannot say whether the picture is clear, or how a finger feels.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium, webkit } from '@playwright/test';

const PAGE = new URL('index.html', import.meta.url);
const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
const failures = new Map();
let checks = 0;
const check = (what, pass, detail = '') => { checks++; if (!pass && !failures.has(what)) failures.set(what, typeof detail === 'string' ? detail : JSON.stringify(detail)); };
const block = (id) => new RegExp(`(<script type="application/json" id="${id}">)([\\s\\S]*?)(</script>)`);
let html = readFileSync(PAGE, 'utf8');
const PROBLEMS = JSON.parse(html.match(block('problems'))[2]);

/* ---- Python ---- */
const PYTHON = String.raw`
import ast, copy, itertools, json, random, sys
problems = json.load(sys.stdin)
out = {"runs": {}, "cases": {}, "bad": [], "facts": []}
bad = out["bad"].append

BRUTE = {
    "search": lambda nums, t: next((i for i, v in enumerate(nums) if v >= t), len(nums)),
    "window": lambda nums, t: max([0] + [j - i for i in range(len(nums)) for j in range(i + 1, len(nums) + 1) if sum(nums[i:j]) <= t]),
}
DOMAIN = {
    "search": [(list(n), t) for size in range(5) for n in itertools.combinations_with_replacement(range(1, 6), size) for t in range(0, 7)],
    "window": [(list(n), t) for size in range(5) for n in itertools.product(range(1, 5), repeat=size) for t in range(0, 12)],
}

def swap(code, line, text):
    lines = list(code)
    old = lines[line - 1]
    lines[line - 1] = old[: len(old) - len(old.lstrip())] + text
    return "\n".join(lines) + "\n"

class Cap(Exception): pass

def load(source, name):
    space = {}
    exec(compile(source, "lesson", "exec"), space)
    return space[name]

def counted(source, name):
    """The function with a count of its loops, which stops one that never ends."""
    tree = ast.parse(source)
    for node in ast.walk(tree):
        if isinstance(node, (ast.For, ast.While)): node.body.insert(0, ast.parse("tick()").body[0])
    left = [0]
    def tick():
        left[0] -= 1
        if left[0] < 0: raise Cap
    space = {"tick": tick}
    exec(compile(ast.fix_missing_locations(tree), "lesson", "exec"), space)
    return space[name], left

def quick(f, given, cap=60):
    """The answer alone, or the name of the way it failed."""
    run, left = f
    left[0] = cap
    try: return run(list(given[0]), given[1])
    except Cap: return "never ends"
    except Exception as error: return type(error).__name__

def says(node, now, then):
    """What the line worked out, with the values put in: 'hi = mid - 1' says '4 - 1 -> 3'."""
    class Fill(ast.NodeTransformer):
        def visit_Name(self, name): return ast.copy_location(ast.Constant(now[name.id]), name) if name.id in now and name.id != "nums" else name
        def visit_Subscript(self, item):
            index = eval(compile(ast.Expression(item.slice), "x", "eval"), {}, dict(now))
            return ast.Constant(now["nums"][index]) if index < len(now["nums"]) else ast.Name(f"nums[{index}]")
        def visit_Call(self, call):
            if getattr(call.func, "id", "") == "len": return ast.Constant(len(now["nums"]))
            return ast.Call(call.func, [self.visit(one) for one in call.args], [])
    def filled(expr):
        if isinstance(expr, ast.Tuple):
            parts = [ast.unparse(Fill().visit(copy.deepcopy(one))) for one in expr.elts]
            values = [str(eval(compile(ast.Expression(one), "x", "eval"), {}, dict(now))) for one in expr.elts]
            return ", ".join(values) if parts == values else f"{', '.join(parts)} \u2192 {', '.join(values)}"
        text = ast.unparse(Fill().visit(copy.deepcopy(expr)))
        try: value = eval(compile(ast.Expression(expr), "x", "eval"), {}, dict(now))
        except IndexError: return f"{text} is out of range"
        return text if text == str(value) else f"{text} \u2192 {value}"
    if isinstance(node, (ast.While, ast.If)): return filled(node.test)
    if isinstance(node, ast.For): return f"r \u2192 {then['r']}" if then is not None and then.get("r") != now.get("r") else "loop ends"
    if isinstance(node, ast.AugAssign): return filled(ast.fix_missing_locations(ast.Expression(ast.BinOp(ast.Name(node.target.id, ast.Load()), node.op, node.value))).body)
    return filled(node.value)

def record(source, name, given, cap=60):
    f = load(source, name)
    seen = []
    def trace(frame, event, _):
        if frame.f_code is not f.__code__: return None
        if event == "line":
            seen.append((frame.f_lineno, copy.deepcopy(dict(frame.f_locals))))
            if len(seen) > cap: raise Cap
        elif event in ("return", "exception") and seen and seen[-1][0] is not None:
            seen.append((None, copy.deepcopy(dict(frame.f_locals))))
        return trace
    sys.settrace(trace)
    try: got = f(list(given[0]), given[1])
    except Cap: got = "never ends"
    except Exception as error: got = type(error).__name__
    finally: sys.settrace(None)
    nodes = {node.lineno: node for node in ast.walk(ast.parse(source)) if isinstance(node, ast.stmt) and not isinstance(node, ast.FunctionDef)}
    first = min(nodes)
    # Two statements never share a line, so a line number names one statement.
    steps = []
    for (line, now), (_, then) in zip(seen, seen[1:]):
        if line is None: continue
        shown = {k: v for k, v in then.items() if k in ("lo", "hi", "mid", "total", "best", "l", "r")}
        steps.append([line, says(nodes[line], now, then), shown])
    return got, steps

def parting(mine, right):
    """The first step whose outcome differs from the right function's run."""
    for k, (a, b) in enumerate(zip(mine, right)):
        if a[0] != b[0]: return k - 1
        if a[2] != b[2]: return k
        if k + 1 < min(len(mine), len(right)) and mine[k + 1][0] != right[k + 1][0]: return k
    return min(len(mine), len(right)) - 1

def mutants(text):
    """Every small change to one line: another comparison, a 1 more or less, another name, another sign."""
    head = text.strip()
    body = head + "\n    pass" if head.endswith(":") else head
    tree = ast.parse(body)
    names = sorted({n.id for n in ast.walk(tree) if isinstance(n, ast.Name)} - {"nums", "len", "max", "range"})
    spots = list(ast.walk(tree))
    for i, spot in enumerate(spots):
        def change(edit):
            fresh = copy.deepcopy(tree)
            edit(list(ast.walk(fresh))[i])
            return ast.unparse(fresh).split("\n")[0]
        if isinstance(spot, ast.Compare):
            for op in (ast.Lt, ast.LtE, ast.Gt, ast.GtE, ast.Eq, ast.NotEq): yield change(lambda n, op=op: setattr(n, "ops", [op()]))
        if isinstance(spot, (ast.BinOp, ast.AugAssign)):
            for op in (ast.Add, ast.Sub, ast.FloorDiv, ast.Mult): yield change(lambda n, op=op: setattr(n, "op", op()))
        if isinstance(spot, ast.Constant) and isinstance(spot.value, int):
            for d in (-1, 1): yield change(lambda n, d=d: setattr(n, "value", n.value + d))
        if isinstance(spot, ast.Name) and isinstance(spot.ctx, ast.Load) and spot.id not in ("nums", "len", "max", "range"):
            for other in [*names, "lo", "hi", "mid", "l", "r", "total", "best", "limit", "target"]: yield change(lambda n, other=other: setattr(n, "id", other))
        for field, value in ast.iter_fields(spot):
            for d in (-1, 1):
                if isinstance(value, ast.expr) and isinstance(getattr(value, "ctx", ast.Load()), ast.Load) and field not in ("func", "op") and not (isinstance(value, ast.Name) and value.id == "nums"):
                    yield change(lambda n, field=field, d=d: setattr(n, field, ast.BinOp(getattr(n, field), ast.Add() if d > 0 else ast.Sub(), ast.Constant(1))))

for p, one in enumerate(problems):
    code, name, brute, domain = one["code"], one["fn"], BRUTE[one["kind"]], DOMAIN[one["kind"]]
    good = counted("\n".join(code) + "\n", name)
    if any(quick(good, g) != brute(*g) for g in domain): bad(f"{name}: the fixed code is wrong")
    if not 6 <= len(code) <= 9: bad(f"{name}: {len(code)} lines")
    for b, bug in enumerate(one["bugs"]):
        label = f"{name}, '{bug['wrong']}'"
        nums = bug["nums"]
        line, right = bug["line"], code[bug["line"] - 1].strip()
        wrong = swap(code, line, bug["wrong"])
        slip = counted(wrong, name)
        misses = sum(quick(slip, g) != brute(*g) for g in domain)
        if not misses: bad(f"{label}: never fails")
        fails = [t for t in bug["tries"] if quick(slip, (nums, t)) != brute(nums, t)]
        if any(quick(good, (nums, t)) != brute(nums, t) for t in bug["tries"]): bad(f"{label}: the fix fails on an input that B offers")
        if fails != [bug["input"]]: bad(f"{label}: fails on {fails}, not only on {bug['input']}")
        texts = [text for text, _ in bug["fixes"]]
        if texts.count(right) != 1: bad(f"{label}: the right line is offered {texts.count(right)} times")
        for text in texts:
            if text == right: continue
            f = counted(swap(code, line, text), name)
            if quick(f, (nums, bug["input"])) == brute(nums, bug["input"]): bad(f"{label}: '{text}' passes on the input shown")
        # No small change to any other line repairs it, so the line named is the only one that can be called wrong.
        tried = 0
        for other in range(2, len(code) + 1):
            if other == line or code[other - 1].strip() == "else:": continue
            for text in set(mutants(code[other - 1])):
                lines = swap(code, other, text).split("\n")[:-1]
                source = swap(lines, line, bug["wrong"])
                tried += 1
                try: f = counted(source, name)
                except SyntaxError: continue
                # (A change that gives up on halving, and walks the list one by one, is not a binary search.)
                if one["kind"] == "search" and any(quick(f, (list(range(1, 257)), t), 30) != t - 1 for t in range(1, 257, 17)): continue
                if all(quick(f, g) == brute(*g) for g in domain): bad(f"{label}: line {other} as '{text}' repairs it too")
        out["facts"].append(f"{label}: wrong on {misses} of {len(domain)} inputs, and none of {tried} changes to another line repairs it")
        wanted = lambda t: brute(nums, t)
        for text in [bug["wrong"], *texts]:
            for t in bug["tries"] if text == bug["wrong"] else [bug["input"]]:
                got, steps = record(swap(code, line, text), name, (nums, t))
                _, ideal = record("\n".join(code) + "\n", name, (nums, t))
                k = parting(steps, ideal) if got != wanted(t) else None
                if text == right: k = parting(record(wrong, name, (nums, t))[1], ideal)
                if k is not None and steps[k][0] != line: bad(f"{label}, '{text}' on {t}: goes wrong at line {steps[k][0]}, not {line}")
                if got == "never ends": steps = steps[: k + 8]
                want = wanted(t)
                spot = [want, want] if one["kind"] == "search" else next([i, i + want - 1] for i in range(len(nums)) if i + want <= len(nums) and sum(nums[i:i + want]) <= t)
                run = {"line": text, "want": want, "got": got, "spot": spot, "steps": steps}
                if k is not None: run["breaks"] = k
                out["runs"][f"{p}.{b}.{text}.{t}"] = run

# The new lists. Each stops the right function at the moment before its pointers move, and records where they go.
NEXT = {"search": ("lo", "hi"), "window": ("l",)}
rng = random.Random(7)
for one in problems:
    code, name, kind = one["code"], one["fn"], one["kind"]
    source = "\n".join(code) + "\n"
    slips = {bug["line"]: swap(code, bug["line"], bug["wrong"]) for bug in one["bugs"]}
    found = {}
    # Half of each kind turn on an equal value, which is what most of the slips get wrong.
    want = {"search": {"left =": 18, "left": 12, "right": 36}, "window": {"stay =": 30, "go =": 16, "go": 24}}[kind]
    while any(len(found.get(k, [])) < n for k, n in want.items()):
        nums = sorted(rng.sample(range(1, 21), 5)) if kind == "search" else [rng.randint(1, 9) for _ in range(5)]
        given = rng.randint(1, 21) if kind == "search" else rng.randint(6, 18)
        _, steps = record(source, name, (nums, given))
        starts = [k for k, (line, _, _) in enumerate(steps) if line == 4]
        k = rng.choice(starts)
        end = next(j for j in range(k + 1, len(steps)) if (steps[j][0] in (6, 8) if kind == "search" else steps[j][0] == 5 and steps[j][1].endswith("False")))
        now, then = steps[k][2], steps[end][2]
        if kind == "search":
            value = nums[now["mid"]]
            what = "right" if value < given else "left =" if value == given else "left"
            if value > given + 6 or value < given - 6: continue
        else:
            gone = then["l"] - now["l"]
            if then["l"] >= now["r"] or now["r"] < 2 or (gone and gone < 2): continue
            what = ("go" if gone else "stay") + (" =" if then["total"] == given else "")
        if len(found.get(what, [])) >= want.get(what, 0): continue
        seen = [[line, says, {n: v for n, v in state.items() if n != "best"}] for line, says, state in steps[k : end + 1]]
        case = {"is": what.split()[0], "nums": nums, "arg": given, "to": {n: then[n] for n in NEXT[kind]}, "steps": seen}
        if any(c["nums"] == nums for group in found.values() for c in group): continue
        found.setdefault(what, []).append(case)
    out["cases"][kind] = [c for group in found.values() for c in group]
json.dump(out, sys.stdout, ensure_ascii=True)
`;
const python = new Promise((done, fail) => {
	const child = spawn('python3', ['-I', '-c', PYTHON]);
	let [out, err] = ['', ''];
	child.stdout.on('data', (part) => { out += part; });
	child.stderr.on('data', (part) => { err += part; });
	child.on('close', (code) => (code ? fail(new Error(err)) : done(JSON.parse(out))));
	child.stdin.end(JSON.stringify(PROBLEMS));
});
if (args.includes('--write')) {
	const proof = await python;
	const lines = Object.entries(proof.runs).map(([key, run]) => `${JSON.stringify(key)}: ${JSON.stringify(run)}`).join(',\n');
	html = html.replace(block('runs'), (_, a, __, c) => `${a}\n{\n${lines}\n}\n${c}`);
	const cases = Object.entries(proof.cases).map(([kind, list]) => `${JSON.stringify(kind)}: [\n${list.map((one) => JSON.stringify(one)).join(',\n')}\n]`).join(',\n');
	html = html.replace(block('cases'), (_, a, __, c) => `${a}\n{\n${cases}\n}\n${c}`);
	writeFileSync(PAGE, html);
	console.log(proof.facts.join('\n'), '\n', proof.bad.join('\n'));
	process.exit(proof.bad.length ? 1 : 0);
}
// The browsers play what the page holds. At the end it is compared with what Python records.
const RUNS = JSON.parse(html.match(block('runs'))[2]);
const CASES = JSON.parse(html.match(block('cases'))[2]);

/* ---- Words: what each sentence claims, tested on the values that Python recorded. ---- */
const val = (now, name, nums) => nums[now[name]];
/** Lines that are right, by problem and line. Each pattern reads the numbers out of the sentence. */
const TRUE = {
	search: {
		2: [/^lo to hi covers every index\.$/, (_, now, nums) => now.lo === 0 && now.hi === nums.length],
		3: [/^lo and hi (are apart, so it loops|met, so it stops)\.$/, ([, what], now) => what.startsWith('are') === now.lo < now.hi && (now.lo < now.hi || now.lo === now.hi)],
		4: [/^(\d+) is halfway(?:(, rounded down)| from (\d+) to (\d+))\.$/, ([, mid, down, lo, hi], now) => +mid === now.mid && (down ? +mid * 2 + 1 === now.lo + now.hi : +lo === now.lo && +hi === now.hi && +mid * 2 === +lo + +hi)],
		5: [/^(\d+) is (not )?below (\d+), so go (right|left)\.$/, ([, value, not, arg, way], now, nums, input) => +value === val(now, 'mid', nums) && +arg === input && (+value < input) === !not && way === (not ? 'left' : 'right')],
		6: [/^lo moves past (\d+)\.$/, ([, value], now, nums) => +value === nums[now.lo - 1]],
		8: [/^hi moves to (\d+) and keeps it\.$/, ([, value], now, nums) => +value === val(now, 'hi', nums)],
		9: [/^It returns where lo and hi met\.$/, (_, now) => now.lo === now.hi]
	},
	window: {
		2: [/^Nothing is counted yet\.$/, (_, now) => now.total === 0 && now.best === 0],
		3: [/^(?:r brings in (\d+)|Every value had its turn)\.$/, ([, value], now, nums, _, before) => (value ? +value === val(now, 'r', nums) && now.r !== before.r : now.r === nums.length - 1)],
		4: [/^total takes in the new value, (\d+)\.$/, ([, value], now, nums, _, before) => +value === val(now, 'r', nums) && now.total === before.total + +value],
		5: [/^(\d+) is (over|within) (\d+), so (it shrinks|nothing leaves)\.$/, ([, total, what, limit, then], now, _, input) => +total === now.total && +limit === input && (what === 'over') === now.total > input && (then === 'it shrinks') === (what === 'over')],
		6: [/^(\d+) leaves, so it comes off\.$/, ([, value], now, nums, _, before) => +value === val(now, 'l', nums) && now.total === before.total - +value],
		7: [/^l moves past (\d+)\.$/, ([, value], now, nums, _, before) => now.l === before.l + 1 && +value === val(before, 'l', nums)],
		8: [/^(\d+) values? (?:is|are) in, (so best is|and best stays) (\d+)\.$/, ([, size, what, best], now, _, __, before) => +size === now.r - now.l + 1 && +best === now.best && now.best === Math.max(before.best, +size) && (what === 'and best stays') === +size < now.best],
		9: [/^It returns the best it counted\.$/, () => true]
	}
};
/** Every sentence written by hand about a bug or a fix, with what has to hold in its run: at the step where the runs part, and at the end. */
const CLAIMS = {
	'`14 >= 12`, yet `hi` drops it.': ({ at, nums }) => nums[at.mid] === 14 && at.hi < at.mid,
	'`hi` stays at 5, so the loop never ends.': ({ at, end, got }) => at.hi === 5 && end.hi === 5 && got === 'never ends',
	'`hi` keeps 14: it may be the answer.': ({ at, nums }) => nums[at.hi] === 14,
	'14 is a value, not an index.': ({ at, nums, got }) => at.hi === 14 && nums.includes(14) && got === 'IndexError',
	'8 is the answer, yet `lo` will skip it.': ({ at, next, nums, want }) => nums[want] === 8 && at.mid === want && next.lo > want,
	'5 is too small, yet `hi` moves to it.': ({ next, nums, input }) => nums[next.hi] === 5 && 5 < input,
	'8 equals 8, so `lo` still skips it.': ({ at, next, nums, input }) => nums[at.mid] === 8 && input === 8 && next.lo > at.mid,
	'`8 < 8` is False, so `hi` keeps 8.': ({ at, next, nums, input }) => nums[at.mid] === 8 && input === 8 && nums[next.hi] === 8,
	'`hi` starts at 4, so 5 is out of reach.': ({ at, want }) => at.hi === 4 && want === 5,
	'`hi` starts at 5, so the end can be the answer.': ({ at, nums, want }) => at.hi === 5 && want === nums.length,
	'`hi` still starts at 4.': ({ at }) => at.hi === 4,
	'7 is allowed, yet the window shrinks.': ({ at, next, input }) => at.total === 7 && input === 7 && next.total < 7,
	'It shrinks a window that still has room.': ({ at, next, input }) => at.total < input && next.total < at.total,
	'7 is allowed, and it still shrinks.': ({ at, next, input }) => at.total === 7 && input === 7 && next.total < 7,
	'A total of exactly 7 can stay.': ({ at, next, input }) => at.total === 7 && input === 7 && next.total === 7,
	'5 leaves the window, yet 4 comes off.': ({ at, was, nums }) => nums[at.l] === 5 && was.total - at.total === 4,
	'5 leaves, and 5 comes off.': ({ at, was, nums }) => nums[at.l] === 5 && was.total - at.total === 5,
	'5 is added again, not taken off.': ({ at, was, nums }) => nums[at.l] === 5 && at.total - was.total === 5,
	'5 leaves, yet only 1 comes off.': ({ at, was, nums }) => nums[at.l] === 5 && was.total - at.total === 1,
	'1, the last value, never joins the window.': ({ end, nums }) => nums.at(-1) === 1 && end.r === nums.length - 2,
	'That gives values, not indexes.': ({ at, nums }) => at.r === nums[0],
	'`r` reaches the last value.': ({ at, nums }) => at.r === nums.length - 1,
	'Index 4 is past the end.': ({ end, nums, got }) => end.r === 4 && nums.length === 4 && got === 'IndexError',
	'A window of 2 fitted, yet `best` drops to 1.': ({ at, was, want }) => was.best === 2 && want === 2 && at.best === 1,
	'`min` keeps the shortest, so `best` stays 0.': ({ at, end }) => at.best === 0 && end.best === 0,
	'`best` keeps 2, the longest so far.': ({ at, was }) => at.best === 2 && was.best === 2 && at.r - at.l + 1 < 2,
	'`r - l` counts one value too few.': ({ at }) => at.best === at.r - at.l,
	'3 joins the window, yet 0 goes in.': ({ at, was, nums }) => nums[at.r] === 3 && at.total === was.total,
	'It adds 3 again, not the new 1.': ({ at, was, nums }) => at.total - was.total === 3 && nums[at.l] === 3 && nums[at.r] === 1,
	'It forgets the 3 already in.': ({ at, was, nums }) => was.total === 3 && nums[at.l] === 3 && at.total === nums[at.r],
	'3 joins, and 3 goes in.': ({ at, was, nums }) => nums[at.r] === 3 && at.total - was.total === 3
};
for (const [p, one] of PROBLEMS.entries()) for (const [b, bug] of one.bugs.entries()) for (const [line, words] of [[bug.wrong, bug.found], ...bug.fixes]) {
	const { steps, breaks: k, got, want } = RUNS[`${p}.${b}.${line}.${bug.input}`];
	const given = { at: steps[k][2], was: steps[k - 1]?.[2] ?? {}, next: steps[Math.min(k + 1, steps.length - 1)][2], end: steps.at(-1)[2], got, want, nums: bug.nums, input: bug.input };
	check(`true: ${line} | ${words}`, CLAIMS[words]?.(given), given);
}

/* ---- Runs in the page: reads one moment, and lists everything that is wrong with how it looks. ---- */
function install() {
	const $$ = (selector, from = document) => [...from.querySelectorAll(selector)];
	const seen = (node) => node?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !node.closest('.hidden-text');
	const rect = (node) => node.getBoundingClientRect();
	const read = (node) => (seen(node) ? node.textContent.replace(/\s+/g, ' ').trim() : null);
	const texts = (root) => {
		const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		const out = [];
		for (let node; (node = walk.nextNode()); ) if (node.data.trim() && !node.parentElement.closest('script, style') && seen(node.parentElement)) out.push(node);
		return out;
	};
	const lines = (node) => { const range = document.createRange(); range.selectNodeContents(node); return [...range.getClientRects()]; };
	const byId = (id) => document.getElementById(id);
	window.moment = () => {
		const cells = $$('.cell');
		const under = (pin) => { const at = rect(pin); const x = at.left + at.width / 2; return cells.findIndex((cell) => x >= rect(cell).left - 4.5 && x <= rect(cell).right + 4.5); };
		const outside = cells.length && $$('#past span').filter(seen).every((one) => rect(one).left > rect(cells.at(-1)).right + 7);
		return {
			S: JSON.parse(JSON.stringify(S)), note: read(byId('note')), goal: read(byId('goal')),
			vars: Object.fromEntries($$('.var:not(.got)').filter(seen).map((node) => [node.dataset.var, Number(read(node.querySelector('b')))])),
			got: read(byId('got')), want: read(byId('want')), nums: $$('.cell b').map((node) => Number(node.textContent)),
			wants: seen(byId('want')) ? cells.flatMap((cell, i) => { const [a, b] = [rect(cell), rect(byId('want'))]; return a.left >= b.left - 1.5 && a.right <= b.right + 1.5 ? [i] : []; }) : [],
			pins: Object.fromEntries([...$$('.pin').filter(seen).map((pin) => [pin.dataset.pin, under(pin)]), ...$$('#past span').filter(seen).map((one) => [one.dataset.past, Number(one.textContent.match(/\d+/)[0])])]), outside,
			inside: cells.flatMap((cell, i) => (cell.matches('.off') ? [] : [i])),
			marks: cells.flatMap((cell, i) => (cell.matches('.right') ? [`right ${i}`] : cell.matches('.wrong') ? [`wrong ${i}`] : [])),
			rows: $$('.line').filter(seen).map((li) => ({ n: Number(li.dataset.n) || null, text: read(li.querySelector('.src')), out: li.querySelector('.out.on')?.textContent ?? null, on: li.matches('.on'), can: Boolean(li.querySelector('.can')), bad: li.matches('.bad'), works: Boolean(li.querySelector('svg')), sign: li.matches('.plus') ? '+' : li.matches('.minus') ? '-' : li.matches('.old') ? 'old' : '', left: Math.round(rect(li.querySelector('.src')).left) })),
			tries: $$('.try').map(read), act: $$('#act button').filter(seen).map((node) => `${node.id || node.dataset.try}${node.getAttribute('aria-disabled') ? ' off' : ''}`), label: read(byId('accuse'))
		};
	};
	/** `loose`: letters at 200% or a window smaller than the brief asks for. Then only what can be read and pressed counts. */
	window.looks = (loose) => {
		const bad = [];
		const words = texts(document.body).filter(({ parentElement: node }) => !node.closest('.bar, code, .names, .past, #code, .try, #end ol')).flatMap((node) => node.data.split(/\s+/)).filter((one) => /[a-z]{2}|^a$/i.test(one)).length;
		if (document.documentElement.scrollWidth > innerWidth) bad.push('sideways scroll');
		for (const node of $$('.app *').filter(seen)) if (!node.closest('.cell, .want') && !node.querySelector('#want') && !node.querySelector('.hit') && node.scrollWidth > node.clientWidth + 1 && node.clientWidth && getComputedStyle(node).display !== 'inline') bad.push(`cut off: ${node.className || node.id} "${node.textContent.trim().slice(0, 40)}"`);
		const all = texts(document.body).map((node) => ({ node: node.parentElement, name: node.data.trim(), rects: lines(node) }));
		for (const { name, rects } of all) for (const b of rects) if (b.left < 0 || b.right > innerWidth + .5) bad.push(`off the side: ${name}`);
		for (const slab of $$('.slab, .face, .go, .side, .try').filter(seen)) for (const part of [...texts(slab).flatMap((node) => lines(node)), ...$$('svg', slab).map(rect)]) { const b = rect(slab); if (part.left < b.left - .5 || part.right > b.right + .5 || part.top < b.top - 2 || part.bottom > b.bottom + 2) { bad.push(`out of its box: ${slab.textContent.trim().slice(0, 40)}`); break; } }
		// Everything the lesson needs is on screen at once, without scrolling.
		const low = Math.max(...$$('.app > *').filter(seen).map((node) => rect(node).bottom)) + scrollY - innerHeight;
		if (low > .5 && loose !== 'letters' && document.querySelector('#end .met')?.children.length !== 3) bad.push(`${low.toFixed(0)}px below the screen`);
		const buttons = $$('button:not(:disabled)').filter(seen);
		for (const node of buttons) {
			const b = rect(node);
			if (!loose && (b.width < 43.95 || b.height < 43.95)) bad.push(`small: ${node.textContent.trim()} ${b.width}x${b.height}`);
			if (!node.title) bad.push(`no tooltip: ${node.textContent.trim()}`);
			if (!node.getAttribute('aria-disabled') && getComputedStyle(node).cursor !== 'pointer') bad.push(`no pointer: ${node.textContent.trim()}`);
		}
		// 8px between a fill and anything it does not hold. Letters are measured without the leading round them.
		const fills = buttons.map((node) => { const fill = node.querySelector('.slab, .face') ?? node; const inset = parseFloat(getComputedStyle(fill).borderTopWidth) >= 3 ? 4 : 0; const b = rect(fill); return { node, l: b.left + inset, r: b.right - inset, t: b.top + inset, b: b.bottom - inset }; });
		const inks = all.flatMap(({ node, name, rects }) => rects.map((b) => { const trim = (b.height - parseFloat(getComputedStyle(node).fontSize)) / 2; return { node, name, l: b.left, r: b.right, t: b.top + trim, b: b.bottom - trim }; }));
		if (!loose) for (const one of fills) for (const other of [...inks, ...fills.map((fill) => ({ ...fill, name: fill.node.textContent.trim() || fill.node.title }))]) {
			if (one.node.contains(other.node)) continue;
			const gap = Math.hypot(Math.max(0, other.l - one.r, one.l - other.r), Math.max(0, other.t - one.b, one.t - other.b));
			if (gap < 7.4) bad.push(`${gap.toFixed(1)}px between "${one.node.textContent.trim() || one.node.title}" and "${other.name}"`);
		}
		for (const [i, x] of inks.entries()) for (const y of inks.slice(i + 1)) if (x.node !== y.node && x.l + 1 < y.r && y.l + 1 < x.r && x.t + 1.5 < y.b && y.t + 1.5 < x.b) bad.push(`"${x.name}" is on "${y.name}"`);
		if (!loose) for (const node of $$('#goal > span, #note p').filter(seen)) {
			const range = document.createRange();
			const tops = texts(node).flatMap((part) => [...part.data.matchAll(/\S+/g)].map((one) => { range.setStart(part, one.index); range.setEnd(part, one.index + one[0].length); const b = rect(range); return b.top + b.height / 2; }));
			if (tops[0] < tops.at(-1) - 10 && tops.filter((top) => Math.abs(top - tops.at(-1)) <= 10).length < 2) bad.push(`one word alone at the end: ${node.textContent}`);
		}
		if ($$('.go').filter((node) => seen(node)).length > 1) bad.push('two filled buttons');
		if (/[\u00b7\u2014]/.test(document.body.innerText)) bad.push('a middle dot or an em dash');
		if (document.activeElement !== document.body && !seen(document.activeElement)) bad.push('focus is on something hidden');
		return { bad: [...new Set(bad)], words, top: Math.round(rect(byId('board')).top) };
	};
}

/* ---- Plays ---- */
const HOW = { mouse: (page, at) => page.click(at), touch: (page, at) => page.tap(at), keys: (page, at) => byKeys(page, at) };
/** Reaches a control with the keys that a learner has, and presses Enter. */
async function byKeys(page, at) {
	const here = () => page.evaluate((sel) => document.activeElement.matches(sel), at);
	if (at === '#step' || at === '#back') return page.keyboard.press(at === '#step' ? 'ArrowRight' : 'ArrowLeft');
	// Safari on a Mac reaches buttons with Option and Tab.
	const tab = page.context().browser().browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab';
	const arrow = /data-(try|cell)/.test(at) ? 'ArrowRight' : /data-(line|fix)/.test(at) ? 'ArrowDown' : tab;
	const rewind = { ArrowRight: 'ArrowLeft', ArrowDown: 'ArrowUp' }[arrow];
	if (rewind && !(await here())) for (let i = 0; i < 9; i++) await page.keyboard.press(rewind);
	for (let i = 0; i < 20 && !(await here()); i++) await page.keyboard.press(arrow);
	check(`the keyboard reaches ${at}`, await here(), page.url());
	await page.keyboard.press('Enter');
}
const VAR = { search: ['target'], window: ['total', 'limit', 'best'] };
const WORDS = {};
/** Waits for the page to stand still. The guard against double taps has a job of its own, so the other jobs do not sit it out. */
const rests = async (page) => { await page.waitForFunction(() => !('busy' in document.body.dataset)); await page.evaluate(() => { for (let i = 0; i < 3; i++) for (const one of document.getAnimations()) one.finish(); quiet = 0; }); };
const ALLOWED = ['', 'You can miss once.', 'Next miss ends it.'];
class Play {
	constructor(page, opt, how, where, loose = '') { Object.assign(this, { page, opt, how, where, loose, p: 0, misses: 0, met: [], b: 'abc'.indexOf(opt) }); }
	async press(at) { await rests(this.page); await HOW[this.how](this.page, at); }
	get one() { return PROBLEMS[this.p]; }
	get bug() { return this.one.bugs[this.b]; }
	get right() { return this.one.code[this.bug.line - 1].trim(); }
	get strict() { return this.p === 1; }
	text(n) { return n === this.bug.line ? this.bug.wrong : this.one.code[n - 1].trim(); }
	run(line = this.bug.wrong, input = this.bug.input) { return RUNS[`${this.p}.${this.b}.${line}.${input}`]; }
	lines() { return this.one.code.map((_, i) => i + 1).filter((n) => n > 1 && this.text(n) !== 'else:'); }
	state() { return this.page.evaluate(() => window.moment()); }
	async see(what, limit, want) {
		await rests(this.page);
		const [now, looks] = await this.page.evaluate((loose) => [window.moment(), window.looks(loose)], this.loose);
		const label = `${this.opt.toUpperCase()} ${this.p + 1}, ${what}${this.loose ? `, ${this.where}` : ''}`;
		check(`${label}: looks right`, !looks.bad.length, `${this.where}: ${looks.bad.slice(0, 4).join('; ')}`);
		check(`${label}: at most ${limit} words`, looks.words <= limit, `${looks.words}: ${now.goal} / ${now.note} / ${now.got} / ${now.act}`);
		const key = `${this.opt.toUpperCase()}${limit}`;
		WORDS[key] = Math.max(WORDS[key] ?? 0, looks.words);
		this.top ??= {};
		if (!this.loose) check(`${label}: the board stays in place`, (this.top[this.p] ??= looks.top) === looks.top, `${this.where}: ${looks.top}, was ${this.top[this.p]}`);
		if (want?.run) this.board(label, now, want);
		return now;
	}
	/** Compares the board with the state that Python recorded after one step. */
	board(label, now, { run, step, input = this.bug.input, got = run.got, nums = this.bug.nums }) {
		const state = run.steps[step]?.[2] ?? {};
		const same = (what, a, b) => check(`${label}: ${what}`, JSON.stringify(a) === JSON.stringify(b), `${this.where}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);
		const all = { ...state, [this.one.arg]: input };
		same('the list', now.nums, nums);
		same('the numbers', now.vars, Object.fromEntries(VAR[this.one.kind].filter((name) => name in all).map((name) => [name, all[name]])));
		const pins = this.one.kind === 'search' ? ['lo', 'mid', 'hi'] : ['l', 'r'];
		const slots = nums.length + (this.one.kind === 'search' ? 1 : 0);
		const inOrder = (from) => pins.filter((name) => name in from).map((name) => [name, from[name]]).sort((a, b) => (a[1] >= slots) - (b[1] >= slots));
		same('the pointers', now.pins, Object.fromEntries(inOrder(state)));
		check(`${label}: a pointer past the list stands outside it`, now.outside, this.where);
		if (run.want !== undefined) {
			same('want', [now.want, now.wants], [`want ${run.want}`, Array.from({ length: run.spot[1] - run.spot[0] + 1 }, (_, i) => run.spot[0] + i)]);
			same('got', now.got, typeof got === 'string' ? got : `returns ${got}`);
		}
		const [from, to] = this.one.kind === 'search' ? [state.lo, state.hi] : [state.l, state.r];
		if (to !== undefined) same('the cells still in', now.inside, Array.from({ length: slots }, (_, i) => i).filter((i) => i >= from && i <= to));
	}
	allowance(now, what) { if (this.strict) check(`${this.opt}: ${what}: the learner is told how many misses are left`, now.note.endsWith(ALLOWED[this.misses + 1]), now.note); }
	async start(isNew) {
		const now = await this.see('start', 20, this.opt === 'b' ? undefined : { run: this.run(), step: this.opt === 'a' ? 0 : -1 });
		check(`${this.opt} ${this.p + 1}: the expected bug is up`, now.S.bug === this.b, [now.S.bug, this.b]);
		check(`${this.opt}: the job is stated on the first screen`, isNew ? now.note.startsWith('New bug, new list.') : this.opt === 'b' ? /^Which (target|limit) breaks it\?/.test(now.note) : now.note.startsWith('One line is wrong.'), now.note);
		this.allowance(now, 'at the start');
		if (this.opt === 'b') {
			check('B: the code is read-only while an input is picked', now.rows.every((row) => !row.can), now.rows);
			check('B: nothing is given away', now.got === null && now.want === null && now.tries.join() === this.bug.tries.join(), now);
		} else check(`${this.opt}: every line that runs can be tapped at the start`, now.rows.filter((row) => row.can).length === this.lines().length, now.rows);
	}
	/** Gets to where a line can be blamed. With `fully`, looks at everything on the way. */
	async ready(fully) {
		const run = this.run();
		if (this.opt === 'a' && fully) {
			for (let k = 1; k < run.steps.length; k++) {
				await this.press('#step');
				const now = await this.see('a step', 20, { run, step: k });
				const row = now.rows.find((one) => one.on);
				check('A: the running line and what it worked out', row?.n === run.steps[k][0] && row.out === run.steps[k][1] && now.label === `Fix line ${row.n}`, [row, run.steps[k]]);
				if (k === run.steps.length - 1) check('A: at the end it no longer says to step', now.note.startsWith('The run is over. Tap the wrong line.') && now.act.includes('step off'), now.note);
			}
			await this.press('#back'); await this.see('a step back', 20, { run, step: run.steps.length - 2 });
			for (let k = run.steps.length - 2; k > 0; k--) await this.press('#back');
			// From the first step, a tap on a line runs on to it.
			let at = 0;
			for (const n of this.lines()) {
				await this.press(`[data-line='${n}']`);
				const all = run.steps.flatMap(([line], k) => (line === n ? [k] : []));
				const k = all.find((one) => one > at) ?? all.filter((one) => one <= at).at(-1);
				at = k ?? at;
				const now = await this.see('running to a line', 20, { run, step: at });
				check('A: a tap runs on to that line', now.rows.find((one) => one.on)?.n === n && now.rows.find((one) => one.on).out === (k === undefined ? 'never runs' : run.steps[k][1]), [n, k, now.rows]);
			}
		}
		if (this.opt === 'b') {
			const works = this.bug.tries.filter((one) => one !== this.bug.input);
			if (fully) for (const input of this.strict ? works.slice(0, 1) : works) await this.wrongInput(input);
			await this.press(`[data-try='${this.bug.input}']`);
			const now = await this.see('the input that breaks it', 20, { run, step: run.steps.length - 1 });
			check('B: the lines rise once it breaks, and the inputs go', now.rows.filter((row) => row.can).length === this.lines().length && !now.tries.length && now.note.startsWith(`${this.bug.input} breaks it.`), now);
		}
	}
	async wrongInput(input) {
		await this.press(`[data-try='${input}']`);
		this.misses++;
		const mine = this.run(undefined, input);
		const now = await this.see('an input that works', 20, { run: mine, step: mine.steps.length - 1, input });
		check('B: an input that works says so', mine.got === mine.want && (now.S.over || now.tries.includes(`${input}works`)) && now.note.includes('works'), now);
		this.after(now);
	}
	/** After any miss: how many are left, or that this was the last. */
	after(now) {
		if (!this.strict) return;
		if (this.misses < 2) return this.allowance(now, 'after a miss');
		check(`${this.opt}: the second miss plays out before the answer comes`, now.note.endsWith('That was two misses.') && now.act.join() === 'show' && !now.rows.some((row) => row.can || row.sign === '+'), [now.note, now.act]);
	}
	/** The pass of a line that comes up for it. */
	async shown(n) {
		const run = this.run();
		const all = run.steps.flatMap(([line], k) => (line === n ? [k] : []));
		if (this.opt === 'a') { const { pos } = (await this.state()).S; return all.find((k) => k > pos) ?? all.filter((k) => k <= pos).at(-1); }
		return all.filter((k) => k <= run.breaks).at(-1) ?? all[0];
	}
	async look() {
		const run = this.run();
		for (const n of this.lines()) {
			const k = await this.shown(n);
			await this.press(`[data-line='${n}']`);
			const all = run.steps.flatMap(([line], k) => (line === n ? [k] : []));
			const now = await this.see('looking at a line', 20, { run, step: k ?? -1 });
			const row = now.rows.find((one) => one.on);
			check(`${this.opt}: the tapped line says what it did`, row?.n === n && row.out === (k === undefined ? 'never runs' : run.steps[k][1]) && !row.bad && !row.works && now.label === `Fix line ${n}`, [row, run.steps[k]]);
			if (all.length < 2) continue;
			for (let i = all.indexOf(k); i > 0; i--) await this.press('#back');
			for (const [i, at] of all.entries()) {
				const then = await this.see('another pass of the line', 20, { run, step: at });
				check(`${this.opt}: each pass of the line`, then.rows.find((one) => one.on)?.out === run.steps[at][1], [then.rows, run.steps[at]]);
				if (i < all.length - 1) await this.press('#step');
			}
		}
	}
	/** The first tap only shows the line. The labelled button is what says that it is wrong. */
	async blame(n) {
		await this.press(`[data-line='${n}']`);
		const now = await this.state();
		check(`${this.opt}: a tap on a line costs nothing`, now.S.misses === this.misses && now.S.phase === 'find' && now.label === `Fix line ${n}`, now.S);
		await this.press('#accuse');
	}
	async wrongLine(n) {
		const k = await this.shown(n);
		await this.blame(n);
		this.misses++;
		const { S } = await this.state();
		const now = await this.see('a wrong line', 20, { run: this.run(), step: k ?? (this.opt === 'a' ? S.pos : -1) });
		const row = now.rows.find((one) => one.n === n);
		check(`${this.opt}: a wrong line is answered by what it did`, row.on && (k === undefined ? !row.works && now.note.startsWith(`Line ${n} never runs here, so it is not the cause.`) && row.out === 'never runs' : row.works && now.note.startsWith(`Line ${n} works. `) && row.out === this.run().steps[k][1]), [now.note, row]);
		REASONS.add(`${this.one.fn} ${n} | ${k === undefined ? 'never runs' : this.run().steps[k][1]} | ${now.note}`);
		this.after(now);
	}
	async rightLine() {
		await this.blame(this.bug.line);
		const run = this.run();
		const now = await this.see('picking the fix', 40, { run, step: run.breaks });
		const at = now.rows.findIndex((row) => row.sign === 'old');
		const offered = now.rows.slice(at + 1, at + 4);
		check(`${this.opt}: the wrong line keeps its bad value, struck out, with the choices right under it`, now.rows[at].text === this.bug.wrong && now.rows[at].out === run.steps[run.breaks][1] && !now.rows[at].can && this.bug.fixes.every(([text]) => offered.some((row) => row.text === text && row.can && row.left === now.rows[at].left)), now.rows);
		check(`${this.opt}: the other lines are read-only again`, now.rows.filter((row) => row.can).length === this.bug.fixes.length && !now.tries.length, now.rows);
	}
	async wrongFix(f) {
		await this.press(`button[data-fix='${f}']`);
		this.misses++;
		const run = this.run(this.bug.fixes[f][0]);
		const now = await this.see('a wrong fix', 40, { run, step: run.steps.length - 1 });
		const row = now.rows.find((one) => one.text === this.bug.fixes[f][0]);
		check(`${this.opt}: a wrong fix runs, and shows what it gives`, row?.out === (typeof run.got === 'number' ? `returns ${run.got}` : run.got) && now.note.startsWith(this.bug.fixes[f][1].replace(/`/g, '')) && run.got !== run.want, [now.note, row]);
		this.after(now);
	}
	pair(now, what) {
		const at = now.rows.findIndex((row) => row.sign === '-');
		check(`${this.opt}: ${what}: the wrong line sits right above its fix`, now.rows[at].text === this.bug.wrong && now.rows[at + 1].sign === '+' && now.rows[at + 1].text === this.right && now.rows[at].left === now.rows[at + 1].left, now.rows);
	}
	async lost(found) {
		await this.press('#show');
		const run = this.run();
		const now = await this.see('lost', 40, { run, step: run.breaks });
		this.pair(now, 'after two misses');
		check(`${this.opt}: the answer is given in terms of what the learner did`, now.act.join() === 'retry' && now.note.startsWith(found ? 'This is the fix.' : `The bug was line ${this.bug.line}.`), [now.act, now.note]);
		await this.press('#retry');
		this.met.push(this.b); this.misses = 0;
		const { S } = await this.state();
		check(`${this.opt}: an unseen bug comes`, !this.met.includes(S.bug) || this.met.length >= this.one.bugs.length, [S.bug, this.met]);
		this.b = S.bug;
		await this.start(true);
	}
	async rightFix() {
		await this.press(`button[data-fix='${this.bug.fixes.findIndex(([text]) => text === this.right)}']`);
		const run = this.run(this.right);
		const now = await this.see('fixed', 40, { run, step: run.steps.length - 1 });
		this.pair(now, 'at the end');
		check(`${this.opt}: the fixed code gives the expected answer`, run.got === run.want && now.act.join() === 'next', now);
		if (this.opt === 'b') check('B: every input works after the fix', now.note.endsWith('All 4 inputs work.'), now.note);
	}
	/** Answers for the fixed code on a new list. `wrong` names the pointer to put in a wrong place. */
	async answer(wrong) {
		const before = await this.state();
		const one = CASES[this.one.kind][before.S.case];
		const run = { steps: one.steps };
		const input = one.arg;
		for (const [name, at] of Object.entries(one.to)) {
			const now = await this.see('a new list', 40, Object.keys(before.S.place).length || name !== Object.keys(one.to)[0] ? undefined : { run, step: 0, input, nums: one.nums });
			check(`${this.opt}: it asks where ${name} goes, and gives nothing away`, now.note.startsWith(`Tap where ${name} `) && now.note.endsWith(`New list, ${before.S.streak + 1} of 2.`) && !now.marks.length && !now.act.length && now.rows.every((row) => !row.can && !row.sign), now);
			const to = name === wrong ? (at + 1) % one.nums.length : at;
			await this.press(`[data-cell='${to}']`);
			if (name === wrong) break;
		}
		const now = await this.see('what the new list did', 40, { run, step: one.steps.length - 1, input, nums: one.nums });
		check(`${this.opt}: the pass plays out, right or wrong`, now.S.streak === (wrong ? 0 : before.S.streak + 1) && now.act.join() === 'next' && now.marks.length === 1 && now.marks[0].startsWith(wrong ? 'wrong' : 'right') && now.note.endsWith('Two in a row to go on.') === Boolean(wrong), [now.S, now.marks, now.note]);
		return one;
	}
	/** The gate: two new lists in a row, of different kinds. With `slip`, the first miss comes after one right answer. */
	async gate(slip) {
		await this.press('#next');
		const kinds = [];
		if (slip) { kinds.push((await this.answer()).is); await this.press('#next'); const one = await this.answer(this.p ? 'l' : 'hi'); check('two lists in a row differ in kind', one.is !== kinds.pop(), one); await this.press('#next'); }
		kinds.push((await this.answer()).is); await this.press('#next'); kinds.push((await this.answer()).is);
		check('two lists in a row differ in kind', kinds[0] !== kinds[1], kinds);
	}
	async solve() { await this.ready(false); await this.rightLine(); await this.rightFix(); }
	async next() { await this.press('#next'); this.p++; this.misses = 0; this.met = []; this.b = (await this.state()).S.bug; }
}
const REASONS = new Set();

/** The same path with one wrong move of each kind, for the sizes that only change the layout. */
async function brief(page, opt, how, where, loose) {
	const play = new Play(page, opt, how, where, loose);
	const other = () => play.lines().find((n) => n !== play.bug.line && n > 4);
	const bad = () => play.bug.fixes.findIndex(([text]) => text !== play.right);
	await play.start(); await play.ready(false); await play.wrongLine(other()); await play.rightLine(); await play.wrongFix(bad()); await play.rightFix(); await play.gate(false); await play.next();
	await play.start(); await play.ready(false); await play.wrongLine(8 === play.bug.line ? 7 : 8); await play.rightLine(); await play.wrongFix(bad()); await play.lost(true); await play.solve(); await play.gate(false);
	await ending(play);
}
async function everything(page, opt, how, where) {
	const play = new Play(page, opt, how, where);
	await play.start();
	await play.ready(true);
	if (opt !== 'a') await play.look();
	for (const n of play.lines()) if (n !== play.bug.line) await play.wrongLine(n);
	await play.rightLine();
	for (const f of play.bug.fixes.keys()) if (play.bug.fixes[f][0] !== play.right) await play.wrongFix(f);
	await play.rightFix();
	await play.gate(true);
	await play.next();
	// The last problem: two misses of any kind end the try, and an unseen bug takes its place.
	const bad = () => [...play.bug.fixes.keys()].filter((f) => play.bug.fixes[f][0] !== play.right);
	const other = () => play.lines().filter((n) => n !== play.bug.line);
	await play.start();
	if (opt === 'b') { for (const input of play.bug.tries.filter((one) => one !== play.bug.input).slice(0, 2)) await play.wrongInput(input); await play.lost(false); }
	else { await play.wrongLine(other()[0]); await play.wrongLine(other().at(-1)); await play.lost(false); }
	if (opt !== 'b') await play.ready(true);
	if (opt === 'c') await play.look();
	await play.ready(false); await play.wrongLine(other()[2]); await play.rightLine(); await play.wrongFix(bad()[0]); await play.lost(true);
	await play.ready(false); await play.rightLine(); await play.wrongFix(bad()[0]); await play.wrongFix(bad()[1]); await play.lost(true);
	await play.solve();
	await play.gate(true);
	await ending(play);
}
async function ending(play) {
	const { page, opt } = play;
	await play.press('#next');
	await rests(page);
	const [now, looks, title, rules] = await page.evaluate((loose) => [window.moment(), window.looks(loose), document.querySelector('#end h1')?.textContent, [...document.querySelectorAll('#end p')].map((node) => node.innerText)], play.loose);
	const count = play.met.length + 2;
	check(`${opt}: the end shows every bug met, each with its rule`, title === 'The bugs you met' && now.rows.map((row) => row.sign).join('') === '-+'.repeat(count) && rules.length === count && rules.every(Boolean), [title, now.rows.map((row) => row.sign), rules]);
	check(`${opt}: the end looks right`, !looks.bad.filter((one) => count < 3 || !one.includes('below the screen')).length, [play.where, looks.bad]);
	await play.press('#again');
	const { S } = await play.state();
	check(`${opt}: starting again brings a bug that has not been seen`, S.p === 0 && S.bug !== 'abc'.indexOf(opt), S);
}

const SIZES = { '360x640': 'touch', '390x844': 'touch', '844x390': 'touch', '768x1024': 'keys', '1280x800': 'mouse' };
/** Phones with the browser's bars showing, and a laptop at 200% zoom. */
const SMALL = ['375x553', '360x560', '844x340', '667x331', '320x568', '640x400'];
async function engine(name) {
	const browser = await (name === 'chromium' ? chromium.launch({ channel: 'chrome' }) : webkit.launch());
	const openPage = async (size, touch, opt, reducedMotion = 'reduce') => {
		const [width, height] = size.split('x').map(Number);
		const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, reducedMotion });
		const page = await context.newPage();
		page.setDefaultTimeout(20000);
		page.on('pageerror', (error) => check('no script errors', false, `${name} ${size} ${opt}: ${error.stack}`));
		page.on('request', (request) => check('no network requests', /^(file|data):/.test(request.url()), request.url()));
		await page.addInitScript(install);
		await page.goto(`${PAGE}${opt ? `#${opt}` : ''}`);
		return page;
	};
	// A few pages at a time, so that a busy machine does not look like a slow page.
	let free = 9;
	const queue = [];
	const guard = async (label, run) => { if (free) free--; else await new Promise((go) => queue.push(go)); const at = Date.now(); try { await run(); } catch (error) { check(`${name}: ${label} runs to its end`, false, error.stack.split('\n').slice(0, 7).join(' | ')); } finally { if (args.includes('--times')) console.log(`${((Date.now() - at) / 1000).toFixed(1)}s ${name} ${label}`); if (queue.length) queue.shift()(); else free++; } };
	const jobs = [];
	const picked = args.includes('--job') ? new RegExp(args[args.indexOf('--job') + 1]) : null;
	const job = (label, run) => { if (!picked || picked.test(label)) jobs.push(guard(label, run)); };
	/** Puts a page at bug b of problem p, whatever was seen before. */
	const jump = async (page, p, b) => { await page.evaluate(([p, b]) => { all.bugs[p] = Object.fromEntries(PROBLEMS[p].bugs.map((_, i) => [i, i === b ? 0 : 1])); window.open(p); quiet = 0; }, [p, b]); };
	const at = async (page, opt, p, b) => { await jump(page, p, b); const play = new Play(page, opt, 'mouse', name, 'letters'); play.p = p; play.b = b; return play; };
	for (const [size, how] of Object.entries(SIZES)) for (const opt of 'abc') job(`${opt} at ${size}`, async () => {
		const page = await openPage(size, how === 'touch', opt);
		await (size === '360x640' || size === '768x1024' ? everything : brief)(page, opt, how, `${name} ${size}`);
		await page.context().close();
	});
	for (const size of SMALL) for (const opt of 'abc') job(`${opt} at ${size}`, async () => {
		const page = await openPage(size, true, opt);
		await brief(page, opt, 'touch', `${name} ${size}`, 'small');
		await page.context().close();
	});
	for (const size of ['360x640', '390x844', '844x390']) for (const opt of 'abc') job(`${opt} with letters at 200%, ${size}`, async () => {
		const page = await openPage(size, true, opt);
		await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
		await brief(page, opt, 'touch', `${name} ${size} at 200%`, 'letters');
		await page.context().close();
	});
	for (const opt of 'abc') job(`${opt} with motion`, async () => {
		const page = await openPage('390x844', false, opt, 'no-preference');
		const play = new Play(page, opt, 'mouse', `${name} with motion`);
		const bad = play.bug.fixes.findIndex(([text]) => text !== play.right);
		await play.start(); await play.ready(false); await play.wrongLine(play.bug.line === 5 ? 4 : 5); await play.rightLine(); await play.wrongFix(bad);
		// While the right fix runs, neither the words nor Next are there yet, so the proof cannot be skipped.
		await page.click(`button[data-fix='${play.bug.fixes.findIndex(([text]) => text === play.right)}']`);
		const mid = await play.state();
		check(`${opt}: Next waits for the run to end`, !mid.act.length && !mid.note, [mid.act, mid.note]);
		const began = Date.now(); await rests(page);
		check(`${opt}: a run plays back in under 3.5 seconds`, Date.now() - began < 3500, Date.now() - began);
		check(`${opt}: Next comes with the result`, (await play.state()).act.join() === 'next', '');
		await play.gate(false); await play.next(); await play.ready(false); await play.rightLine();
		// Leaving in the middle of a run stops it.
		await page.click(`button[data-fix='${play.bug.fixes.findIndex(([text]) => text !== play.right)}']`); await page.click('#restart');
		await page.waitForTimeout(700);
		const { S } = await play.state();
		check(`${opt}: Start over stops the run`, S.p === 0 && !S.failed.length && !S.misses, S);
		play.p = 0; play.b = S.bug; play.misses = 0;
		await play.start();
		if (opt === 'b') {
			// The run of an input plays, line by line, and only then says whether it works.
			const input = play.bug.tries.find((one) => one !== play.bug.input);
			await play.press(`[data-try='${input}']`);
			const boards = new Set();
			for (let i = 0; i < 12; i++) { const now = await play.state(); if (!('busy' in (await page.evaluate(() => ({ ...document.body.dataset }))))) break; boards.add(JSON.stringify(now.pins)); check('B: the verdict waits for the run', !now.tries.includes(`${input}works`) && now.got === null, now.tries); await page.waitForTimeout(150); }
			check('B: the run of an input can be watched', boards.size >= 3, [...boards]);
		}
		await page.context().close();
	});
	for (const opt of 'abc') job(`axe, ${opt}`, async () => {
		const page = await openPage('360x640', false, opt);
		const play = new Play(page, opt, 'mouse', name);
		const { default: AxeBuilder } = await import('@axe-core/playwright');
		const scan = async (what) => { await rests(page); const { violations } = await new AxeBuilder({ page }).analyze(); check(`axe, ${opt}, ${what}`, !violations.length, violations.map((one) => `${one.id}: ${one.nodes[0].html}`).join('; ')); };
		const bad = () => play.bug.fixes.findIndex(([text]) => text !== play.right);
		await scan('start'); await play.ready(false); await scan('lines');
		await play.blame(play.bug.line === 6 ? 5 : 6); play.misses++; await scan('a wrong line');
		await play.blame(play.bug.line); await scan('fixes');
		await play.press(`button[data-fix='${bad()}']`); await scan('a wrong fix');
		await play.press(`button[data-fix='${play.bug.fixes.findIndex(([text]) => text === play.right)}']`); await scan('fixed');
		await play.press('#next'); await scan('a new list'); await play.answer('hi'); await scan('a wrong place');
		await play.press('#next'); await play.answer(); await play.press('#next'); await play.answer(); await play.next();
		await play.ready(false); await play.wrongLine(9); await play.rightLine(); await play.wrongFix(bad()); await scan('the second miss');
		await play.press('#show'); await scan('lost'); await play.press('#retry'); play.b = (await play.state()).S.bug; play.misses = 0;
		await play.solve(); await play.gate(false); await play.press('#next'); await scan('the end');
		await page.context().close();
	});
	for (const opt of 'abc') for (const [size, x] of [['360x640', .5], ['390x844', .3], ['844x390', .7]]) for (const way of size === '360x640' ? ['double tap', 'held key'] : ['double tap']) job(`${way}, ${opt} at ${size}`, async () => {
			const page = await openPage(size, true, opt, size === '390x844' ? 'no-preference' : 'reduce');
			const twice = async (sel, part = x) => { await rests(page); const b = await page.locator(sel).boundingBox(); await page.evaluate(() => { window.taps = []; }); for (const _ of [1, 2]) { await page.touchscreen.tap(b.x + b.width * part, b.y + b.height / 2); await page.waitForTimeout(90); } };
			// On a busy machine the second tap can come too late to be a double tap. Then it says nothing about the guard.
			await page.evaluate(() => addEventListener('click', (event) => window.taps?.push(event.timeStamp), true));
			const late = () => page.evaluate(() => window.taps?.length > 1 && window.taps[1] - window.taps[0] > 350);
			const hold = async (sel) => { await rests(page); await page.focus(sel); for (let i = 0; i < 3; i++) { await page.keyboard.down('Enter'); await page.waitForTimeout(i ? 20 : 430); } await page.keyboard.up('Enter'); };
			for (const [p, one] of PROBLEMS.entries()) for (const b of one.bugs.keys()) for (const act of [way === 'held key' ? hold : twice]) {
				// With motion each run plays out, so one bug of each problem will do.
				if (size === '390x844' && b) continue;
				const play = await at(page, opt, p, b);
				const how = `${name} ${size} ${opt} ${p}.${b} ${act.name}`;
				const is = async (what, want) => { if (await late()) { LATE.push(what); throw LATE; } const { S } = await play.state(); check(`${act.name}: ${what}`, want(S), `${how}: ${S.phase}, misses ${S.misses}, failed ${S.failed}, tried ${S.tried}, place ${JSON.stringify(S.place)}`); };
				await (async () => {
					if (opt === 'b') { await act(`[data-try='${play.bug.input}']`); await is('an input', (S) => S.phase === 'find' && !S.misses && S.look === null); }
					await act(`[data-line='${play.bug.line}']`); await is('a line', (S) => S.phase === 'find' && !S.misses);
					await act('#accuse'); await is('Fix', (S) => S.phase === 'fix' && !S.misses && !S.failed.length);
					await act(`button[data-fix='${play.bug.fixes.findIndex(([text]) => text === play.right)}']`); await is('the right fix', (S) => S.phase === 'done');
					await act('#next'); await is('Next', (S) => S.phase === 'ask' && !Object.keys(S.place).length);
					if (b) return;
					const { S } = await play.state();
					const { to } = CASES[one.kind][S.case];
					await act(`[data-cell='${Object.values(to)[0]}']`); await is('a cell', (S) => (p ? S.phase === 'told' : S.phase === 'ask' && Object.keys(S.place).length === 1));
					if (!p) return;
					// After a loss, Show and Retry stand in the same place, and in B the inputs come up there next.
					await jump(page, p, b);
					await page.evaluate(() => { S.misses = 1; });
					if (opt === 'b') await act(`[data-try='${play.bug.tries.find((input) => input !== play.bug.input)}']`); else { await act("[data-line='9']"); await act('#accuse'); }
					await is('the second miss', (S) => S.over);
					await act('#show'); await is('Show', (S) => S.phase === 'lost');
					for (const part of act === twice ? [.3, .5, .7] : [.5]) { await act('#retry', part); await is('Retry', (S) => S.phase !== 'lost' && !S.misses && !S.tried.length && S.pos === 0); if (part === .7 || act !== twice) break; await page.evaluate(() => { S.over = true; lose(); }); }
				})().catch((error) => { if (error !== LATE) throw error; });
			}
			await page.context().close();
	});
	job('places are kept', async () => {
		const page = await openPage('390x844', false, '');
		const is = async (what, want) => { await rests(page); const now = await page.evaluate(() => JSON.stringify([S.opt, S.phase, S.p, S.bug, S.pos, S.look, S.misses, S.tried, document.getElementById('note').innerText, document.getElementById('board').ariaLabel, document.getElementById('act').innerText])); check(`${name}: ${what}`, want === undefined || now === want, `${now}, not ${want}`); return now; };
		check('the address names the option', page.url().endsWith('#a'), page.url());
		check('nothing has a focus ring before the first press', await page.evaluate(() => document.activeElement === document.body), '');
		for (let i = 0; i < 4; i++) { await rests(page); await page.click('#step'); }
		const a = await is('A is under way');
		check('A has moved', JSON.parse(a)[4] === 4, a);
		await page.click('[data-opt=a]'); await is('the option that is already up does nothing', a);
		await page.click('[data-opt=b]'); await rests(page); await page.click('.try >> nth=0'); const b = await is('B is under way');
		check('B has moved', JSON.parse(b)[7].length === 1, b);
		await page.goBack(); await is('Back brings A as it was', a);
		await page.click('[data-opt=b]'); await is('B is as it was', b);
		await page.reload(); await is('a reload keeps the place', b);
		await page.evaluate(() => sessionStorage.clear()); await page.reload(); await is('a reload keeps the place without storage', b);
		await page.setViewportSize({ width: 844, height: 390 }); await is('turning the phone keeps the place', b);
		await page.click('#restart'); check('Start over starts over', (await page.evaluate(() => [S.p, S.tried.length])).join() === '0,0', '');
		await page.click('[data-opt=a]'); await is('Start over in B leaves A alone', a);
		await page.context().close();
	});
	// Learners who do not think: one who copies every answer that was shown, and ones with a habit.
	job('the lesson cannot be copied or guessed by habit', async () => {
		const habits = { first: () => 0, second: () => 1, third: () => 2, fourth: () => 3, fifth: () => 4, stay: ({ steps }, name) => steps[0][2][name], mid: ({ steps, nums }) => steps[0][2].mid ?? steps[0][2].r ?? nums.length - 1, 'last shown': (_, name, last) => last?.[name] ?? 0 };
		const page = await openPage('360x640', false, 'c');
		for (const p of [0, 1]) for (const [habit, where] of Object.entries(habits)) {
			await jump(page, p, 0);
			const result = await page.evaluate(([source, habit]) => { const where = (0, eval)(source); let last = null; const list = []; S.phase = 'done'; for (let i = 0; i < 60; i++) { ask(); const one = asked(); while (S.phase === 'ask') { const name = Object.keys(one.to).find((n) => !(n in S.place)); put(where(one, name, last)); } last = one.to; list.push(S.streak); if (S.streak === 2) return `${habit} got through after ${i + 1} lists`; } return ''; }, [`(${where})`, habit]);
			check(`problem ${p + 1}: "${habit}" never gets two new lists in a row`, !result, result);
		}
		await page.context().close();
		for (const opt of 'abc') {
			const page = await openPage('360x640', false, opt);
			const result = await page.evaluate(() => {
				const known = {}; const cases = {};
				const press = (sel) => { quiet = 0; const node = document.querySelector(sel); if (!node) throw new Error(`no ${sel} in ${S.phase}`); node.click(); };
				let taps = 0;
				for (; taps < 500 && S.phase !== 'end' ; taps++) {
					const key = `${S.p}.${S.bug}`;
					if (S.over) press('#show');
					else if (S.phase === 'lost') { known[key] = document.querySelector('.plus .src').textContent; press('#retry'); }
					else if (S.phase === 'input') press('button.try');
					else if (S.phase === 'find') { const free = [...document.querySelectorAll('button[data-line]')].map((node) => +node.dataset.line).find((n) => !S.cleared.includes(n) && (!known[key] || n === bug().line)); press(`[data-line='${free}']`); press('#accuse'); }
					else if (S.phase === 'fix') { const all = [...document.querySelectorAll('button[data-fix].can')]; (all.find((node) => node.querySelector('.src').textContent === known[key]) ?? all[0]).click(); quiet = 0; }
					else if (S.phase === 'ask') { const name = Object.keys(asked().to).find((n) => !(n in S.place)); const seen = cases[JSON.stringify(asked().nums)]; press(`[data-cell='${seen?.[name] ?? 0}']`); }
					else { if (S.phase === 'told') cases[JSON.stringify(asked().nums)] = asked().to; press('#next'); }
					if (taps === 80 && S.p === 0) { all.bugs[1] = {}; window.open(1); }
				}
				return [S.phase, S.p, taps, Object.keys(cases).length];
			});
			COPY.push(`${opt.toUpperCase()} ${result[0] === 'end' ? `reached the end after ${result[2]} taps` : 'never reached the end in 500 taps'}`);
			check(`${opt}: a learner who only copies answers does not finish in 150 taps`, result[2] > 150, result);
			await page.context().close();
		}
	});
	// Every line of every bug, on every pass: what the page says of it must be true of Python's record.
	job('every sentence', async () => {
		const page = await openPage('360x640', false, 'c');
		for (const [p, one] of PROBLEMS.entries()) for (const [b, bug] of one.bugs.entries()) {
			await jump(page, p, b);
			const run = RUNS[`${p}.${b}.${bug.wrong}.${bug.input}`];
			const said = await page.evaluate(() => bugRun().steps.map(([n], k) => (n === bug().line ? null : answer(n, k).replace(/`/g, ''))));
			for (const [k, text] of said.entries()) {
				if (text === null) continue;
				const [n, says, state] = run.steps[k];
				const [pattern, holds] = TRUE[one.kind][n];
				const found = text.startsWith(`Line ${n} works. `) && text.slice(`Line ${n} works. `.length).match(pattern);
				check(`true: ${bug.wrong}, line ${n}`, found && holds(found, state, bug.nums, bug.input, run.steps[k - 1]?.[2] ?? {}), `${text} | ${says} | ${JSON.stringify(state)}`);
			}
			const never = one.code.map((_, i) => i + 1).filter((n) => n > 1 && one.code[n - 1].trim() !== 'else:' && !run.steps.some(([line]) => line === n));
			check(`${bug.wrong}: every line of the window runs`, p === 0 || !never.length, never);
			for (const n of never) check('a line that never ran is not called right', (await page.evaluate((n) => answer(n, null), n)) === `Line ${n} never runs here, so it is not the cause.`, n);
		}
		for (const [p, kind] of ['search', 'window'].entries()) {
			await jump(page, p, 0);
			const said = await page.evaluate((kind) => CASES[kind].map((one) => TOLD[kind](one).replace(/`/g, '')), kind);
			for (const [i, text] of said.entries()) {
				const { nums, arg, steps, to } = CASES[kind][i];
				const from = steps[0][2];
				const gone = nums.slice(from.l, to.l);
				const total = kind === 'window' ? nums.slice(to.l, from.r + 1).reduce((a, b) => a + b, 0) : 0;
				const value = nums[from.mid];
				check('true: a new list', kind === 'search' ? text === (value < arg ? `${value} is below ${arg}, so lo moves past it.` : `${value} is not below ${arg}, so hi moves to it.`) && to.lo === (value < arg ? from.mid + 1 : from.lo) && to.hi === (value < arg ? from.hi : from.mid)
					: total <= arg && total + (gone.at(-1) ?? 99) > arg && text === (gone.length ? `${gone.join(' and ')} leave. ${total} is within ${arg}.` : `${total} is within ${arg}, so nothing leaves.`), [text, CASES[kind][i]]);
			}
		}
		await page.context().close();
	});
	job('hover, pressed and focus', async () => {
		const page = await openPage('1280x800', false, 'c');
		const look = (at) => page.evaluate((sel) => { const node = document.querySelector(sel); const style = getComputedStyle(node.querySelector('.slab, .face') ?? node); return `${style.backgroundColor} ${style.borderColor}`; }, at);
		const states = async (at) => {
			await rests(page);
			await page.mouse.move(2, 790); await page.waitForTimeout(220);
			const rest = await look(at);
			await page.hover(at); await page.waitForTimeout(220);
			const hover = await look(at);
			await page.mouse.down(); await page.waitForTimeout(220);
			const down = await look(at);
			await page.mouse.move(2, 790); await page.mouse.up();
			check(`${at} looks different when hovered and when pressed`, new Set([rest, hover, down]).size === 3, [rest, hover, down]);
		};
		for (const at of ['[data-opt=a]', '#restart', "[data-line='4']"]) await states(at);
		await page.click("[data-line='3']");
		for (const at of ['#accuse', '#step']) await states(at);
		const play = await at(page, 'c', 0, 0); await play.rightLine(); await states("button[data-fix='0']");
		await play.rightFix(); await play.press('#next'); await states("[data-cell='2']");
		await page.keyboard.press('ArrowRight');
		check('a cell in focus has a ring', await page.evaluate(() => document.activeElement.matches('[data-cell]:focus-visible') && getComputedStyle(document.activeElement).outlineStyle === 'solid'), 'no ring');
		await page.click('[data-opt=b]'); await states('.try >> nth=0'.replace(' >> nth=0', ':nth-child(1)'));
		await rests(page); await page.click('.try >> nth=1'); await rests(page); await page.keyboard.press('ArrowDown');
		check('a line in focus has a ring', await page.evaluate(() => document.activeElement.matches('[data-line]:focus-visible') && getComputedStyle(document.activeElement).outlineStyle === 'solid'), 'no ring');
		await page.context().close();
	});
	if (shots && name === 'chromium') job('screenshots', async () => {
		mkdirSync(shots, { recursive: true });
		await Promise.all([...Object.keys(SIZES), '320x568', '667x331'].flatMap((size) => [...'abc'].map(async (opt) => {
			const page = await openPage(size, false, opt);
			const play = new Play(page, opt, 'mouse', size, 'small');
			const snap = async (what) => { await rests(page); await page.screenshot({ path: `${shots}/${opt}-${what}-${size}.png` }); };
			const bad = () => play.bug.fixes.findIndex(([text]) => text !== play.right);
			await snap('1-start'); await play.ready(false); await play.wrongLine(play.bug.line === 5 ? 6 : 5); await snap('2-wrong-line'); await play.rightLine(); await snap('3-fixes'); await play.wrongFix(bad()); if (opt === 'a') await play.wrongFix(2); await snap('4-wrong-fix'); await play.rightFix(); await snap('5-fixed');
			await play.press('#next'); await snap('6-new-list'); await play.answer(); await play.press('#next'); await play.answer('hi'); await snap('7-wrong-place'); await play.press('#next'); await play.answer(); await play.press('#next'); await play.answer(); await play.next(); await snap('8-start-2');
			await play.ready(false); await play.wrongLine(9); await play.rightLine(); await play.wrongFix(bad()); await snap('9-second-miss'); await play.press('#show'); await snap('91-lost'); await play.press('#retry'); play.met.push(play.b); play.misses = 0; play.b = (await play.state()).S.bug; await snap('92-new-bug');
			await play.solve(); await play.press('#next'); await snap('93-new-list-2'); await play.answer(); await play.press('#next'); await play.answer(); await play.press('#next'); await snap('94-end');
			await page.context().close();
		})));
	});
	await Promise.all(jobs);
	await browser.close();
}
const COPY = [];
const LATE = [];
const began = Date.now();
await Promise.all(['chromium', 'webkit'].filter((name) => !only || only === name).map(engine));
const proof = await python;
check('Python: exactly one line is wrong', !proof.bad.length, proof.bad.join('\n    '));
check('the page plays back what Python records', JSON.stringify(RUNS) === JSON.stringify(proof.runs), 'run --write');
check('the page asks about the lists that Python records', JSON.stringify(CASES) === JSON.stringify(proof.cases), 'run --write');
console.log(proof.facts.join('\n'));
console.log(`Most words on screen: ${Object.entries(WORDS).sort().map(([key, words]) => `${key[0]} ${words} ${key.slice(1) === '20' ? 'while acting' : 'with a question open'}`).join(', ')}`);
if (COPY.length) console.log(`A learner who copies, with a perfect memory of every list: ${[...new Set(COPY)].sort().join(', ')}`);
if (LATE.length) console.log(`${LATE.length} double taps came too late to count, because the machine is busy`);
if (args.includes('--reasons')) console.log([...REASONS].sort().join('\n'));
for (const [what, detail] of failures) console.log(`FAIL ${what}\n    ${detail}`);
console.log(`${checks} checks, ${failures.size} failed, ${((Date.now() - began) / 1000).toFixed(0)}s`);
process.exit(failures.size ? 1 : 0);
