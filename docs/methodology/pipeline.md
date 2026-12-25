# Pipeline

The steps from a subject to merged decks. Extracted from how the coding-interview curriculum was built (issues #9, #95, #154, and the branch PRs #159 to #182). Each step has an input, an output and a gate. Agents do the work, and the owner decides the product calls. Rules referenced as "rule N" are in [`README.md`](README.md) section 2.

Agent models follow `AGENTS.md`. Content planning, writing and review run on Opus 5.5 High. Two independent passes of one brief (research, audits, second opinions) run on two models, one Opus and one Sonnet. Two runs of one model tend to find the same things.

Working files for a batch (task files, review reports, the owner's decisions, check scripts) go in `.reference/content/<batch>/` in the main checkout. That folder is git-ignored, so nothing in it is committed.

## 0. Screen and profile

Run the [viability screen](viability.md). A likely non-viable subject stops here. A scoped subject proceeds with its core only. Then fill [`subject-profile.md`](subject-profile.md). **Gate:** the owner approves the screen and the profile. Binding decisions (baseline, audience, depth levels, naming) are recorded here and win over every later document.

## 1. Research scope

Two independent agents on different models research what the subject needs, from the research brief below. A third agent reconciles them, recounts any shared primary data, and notes where the two reports lean on the same source. Output: a weighted topic list with a trend per topic, and a note on skills beyond topics (for coding, debugging and explaining complexity).

**Gate:** topics the evidence weights high or medium are in the plan or deliberately out of scope with a reason.

## 2. Plan each branch

One read-only planner per branch writes a plan from the planner brief below. Per path it covers prerequisites, the teaching deck as a sequence, the review deck, the checkpoint deck, terms, cross-branch moves and leftovers from older material.

## 3. Reconcile

One agent merges the branch plans into one document from the reconciler brief below. It holds the prerequisite graph with a cycle check, a learner order, cross-branch decisions, the term table with owners, counts, and owner questions. Plans disagree, so the reconciled document states which wins. Owner answers sit at the top and win over everything below.

**Gate:** the owner answers every question and approves the plan.

## 4. Verify the plan

Adversarial agents check each factual claim a decision rests on against the repo, from the verifier brief below. Examples are "no card teaches X" and "term T is first defined in Y". Each reads at least one deck per path itself. One more agent walks the plan in the recommended learner order, starting from the baseline. It lists jumps (a card needs something untaught), repeats, and cards that come too early or late. A wrong claim becomes a wrong rewrite, so this step runs before any writing.

**Gate:** wrong claims are fixed in the reconciled document as amendments, and the amendments win over the branch plans.

## 5. Coverage audit

Two agents on different models each build their own topic list and check the plan against it, from the coverage brief below. Output: gaps with a proposed placement (a skill, a path, or out of scope). The reconciler merges the two audits, and the owner approves each addition.

## 6. Write

Split the work into one PR per branch. Each branch gets one worktree, and its writers work in it one after another, so each writer builds on the commits before it. Each writer takes a group of paths from a task file and the writer brief below.

A writer's work in the repo:

1. **Decks.** A path has three decks: `<path>.yaml` (teaching), `<path>-review.yaml` and `<path>-checkpoint.yaml`. Fields and formats are in `content/README.md`.
2. **Tree.** Paths, skills, checkpoints, `after`, `depth` and `skippable` go in `content/curriculum/<branch>.yaml`. Every question is mapped under `drills:` ("Mapping a deck onto the tree" in `content/README.md`). A new skippable primer needs the owner's approval first, because a test pins the list. After mapping or changing exam questions, run `pnpm exams` and commit `content/exams.yaml`.
3. **Roadmap.** Each new deck gets its row in `content/ROADMAP.md` in the same commit (`src/lib/content/roadmap.test.ts`).
4. **Tests that count the tree.** A new path updates `PATH_TITLES` and the path and checkpoint counts in `src/lib/content/curriculum.test.ts`. A new branch also needs a name and a hue in `design/tokens.json`, followed by `pnpm tokens`. The `role-specific` branch already has both, and its paths are inert placeholders in `PLANNED_BRANCH` (`src/lib/ui/treeLayout.ts`) until a branch file replaces them.
5. **Checks.** One check file per deck proves every stated fact against the oracle (rule 6), with a comment naming the question id.

A writer finishes with `pnpm check` and `pnpm test` passing, every check file passing, and one commit. Writers check every question against the miss catalog (step 10).

## 7. Review

One read-only reviewer per writer commit, from the reviewer brief below. It can start as soon as that commit lands, while later writers keep committing. It reports each finding with a severity and an exact replacement. For a batch across several branches, one final reviewer looks for problems that repeat across branches.

## 8. Fix

One fixer per review. Reproduce each finding with the oracle before changing anything. Fix it, or reject it with the output that shows the reviewer was wrong. Run `pnpm check` and `pnpm test` after the fixes. At most two rounds. What remains goes to the owner.

A fix that changes what a checkpoint item tests waits for the owner. The exception is a recall or pool-overlap replacement under rule 9, which the owner approved as a standing call. Record each such call in the batch's decisions file and list it in the PR.

## 9. Pull request

One PR per branch. The body says what was reviewed and by whom, then lists findings as fixed, not applied, or needing a decision. Changed cards get before and after screenshots. Two PRs that edit `content/ROADMAP.md` or the same curriculum file conflict, so merge them one at a time (`CLAUDE.md`, Git).

## 10. Record misses

The ledger holds two records, added once the owner approves. An escape is a problem found after review, by an external reviewer, the owner or a learner flag. A writer miss is a kind of problem reviewers caught, counted across PRs. A kind seen in two or more PRs becomes a catalog entry that writers and reviewers check against. Merge near-twins, since a long catalog dilutes attention.

## Where the coding process lives

For the coding subject, the `drills:content-review` skill holds the writer and reviewer briefs, the miss ledger and the catalog. It lives in the owner's private `drills` plugin (`AGENTS.md`, Skills). An agent without the plugin follows the templates below with `content/README.md`. A new subject copies these templates and fills them from its profile.

---

## Brief templates

Fill the bracketed parts from the profile. Keep each brief self-contained: an agent knows only what the brief tells it. Every brief ends with the finish condition and the report shape.

### Research brief (read-only, two models)

```
You research what [subject] learners at [audience] need, so [product] can
set its default depth from evidence. Read-only: write one report.
Use current, dated sources and weigh primary data above opinion. Say when a
source has a reason to overstate. Mark each claim you could not source as
your judgment. Quote nothing longer than a short phrase.
For each topic: weight (high, medium or low), the evidence with source and
date, the trend, and where the current plan places it (default depth, a
deeper level, or nowhere). Record skills that matter beyond topics.
Do not read the other researcher's report.
Report: summary, weighted topic table, skills beyond topics, mismatches
with the plan, sources.
```

### Planner brief (one branch, read-only)

```
You plan one curriculum branch of [product] so its lessons progress from the
first card to the last. Read-only: write one plan file, change nothing else.

Context: [one paragraph: what the product is, how a deck is played, the
learner baseline and audience from the profile]. Binding decisions: [list from
the profile and the owner's answers].

Read first: the authoring guide, the schema, the miss catalog, every other
branch's curriculum file (your paths' prerequisites cross branches).

For every path in prerequisite order:
1. Prerequisites. Is `after` right? List every card leaning on something no
   earlier card or prerequisite teaches.
2. Teaching deck as a sequence. Per card: "Given that the learner can already
   ___, this card asks them to infer ___", plus a verdict (keep, rewrite,
   split, supply a prerequisite, drop, move). Propose the order and new cards.
   Draft the first card's worked example in full. Each skill keeps at least
   three drills. Aim for [6 to 10] teaching cards per path.
3. Review deck: each card checks a taught skill on new values, no scaffolding.
4. Checkpoint deck: each item combines skills on new values and cannot be
   answered from memory.
5. Terms: where each is first defined, and every use before that.
6. Cross-branch moves and leftovers from older material.

Output: summary (at most 8 lines), a counts table, then per-path sections,
a terms table, a leftovers table, and questions for the owner. Only list
questions you cannot settle from the brief.
```

### Reconciler brief

```
You merge [n] branch plans for [product] into one plan the owner approves
before any deck is written. Read the plans, the binding decisions and the
curriculum files.
Produce: the prerequisite graph with a cycle check, a recommended learner
order, cross-branch decisions (a card or term two plans place differently,
and which plan wins), a terms table with one owning path per term, counts
per path and branch, and questions for the owner.
Keep the owner's answers at the top. They win over everything below them.
When verifiers report later, add an Amendments section with each adopted
fix, and say that the amendments win over the branch plans.
```

### Verifier brief (adversarial, read-only)

```
You check plans written by other agents. Find what is wrong, not what is fine.
For every claim a decision rests on, check it against the repo, searching the
whole curriculum. Flag decisions that do not follow from true reasons. Read
at least one deck per path in file order and list problems the plan missed.
Flag anything that contradicts the binding decisions.
Report: numbered findings of type wrong claim, weak decision, missed, or
contradicts owner, with evidence and the replacement text. Problems only.
```

### Coverage brief (read-only, two models)

```
You check whether the [product] plan covers what [subject] learners at
[audience] need. Read-only: write one report.
Build your own topic list with a weight per topic before reading the plan.
Then mark each topic covered (path and skill), partly covered (what is
missing) or absent. Search the decks for the idea, not only its name.
Propose a placement for every high and medium gap: a skill in an existing
path, a new path (id, branch, skills, `after`), or out of scope with a
reason. Prefer the smallest placement that teaches the idea well.
Report: summary with counts by weight, gaps and placements, partly covered
topics, low-weight gaps, and the full topic list.
```

### Writer brief

```
You write or change deck content in the worktree, branch and decks named
below. Earlier writers' commits are on the branch. Build on them.
Read first: the authoring guide, the schema, the miss catalog, the task file
(cards, positions, and what the learner knows on each path's chain).
For each question: read all of it. Compute every stated value with the
[oracle] into a check file per deck, one assertion per claim, each commented
with the question id. Compare every added input against the answer and the
options. Make every general rule hold for every case. Keep options parallel.
Write original wording. Map every question in the curriculum file and add
the roadmap rows for new decks.
Finish: `pnpm check` and `pnpm test` pass, check files pass, one commit, no
push. Report under 300 words: changes per deck, changed values and why,
anything wrong outside your task that you did not fix, the commit SHA.
```

### Reviewer brief

```
You are an independent, adversarial reviewer. Another agent wrote this. Find
what is wrong. Read-only: write one report. Review only the commit named
below, and read files at that commit.
For every question, follow-up, trace step and worked example: recompute every
value independently of the writer, then run the writer's check files. Check
that every wrong option is wrong under every reasonable reading and follows
its own rule all the way. Check that explanations and follow-ups are true,
that the question stands alone and fits the teaching sequence, and that the
example gives nothing away. Check that checkpoint items cannot be answered
from memory, in both directions. Check that only the named fields changed.
Severity: blocker (marked answer wrong, a wrong option defensibly correct, or
unanswerable), major (false or misleading text, two readings, leaked answer),
minor (giveaways, non-parallel options, style).
Report: numbered findings with the evidence you ran and the exact replacement,
then counts. Problems only.
```
