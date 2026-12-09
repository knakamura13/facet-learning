# Profile: coding interviews

The first filled [subject profile](subject-profile.md), written from the curriculum as built. Where a decision came from an owner answer it is stated as fixed. Sources for most decisions are issues #9, #95, #154 and #155 and the briefs kept outside the repo.

## 0. Viability

Likely viable, and gates G1 to G6 pass. Five branches grow off a Foundations hub, with a few named cross-branch prerequisites and no cycle. A Python runtime is the oracle, each wrong option ties to a misconception, and arrays and graphs draw as text and cells. See the worked example in [`viability.md`](viability.md).

## 1. Audience and baseline

- **Learner.** Someone preparing for coding interviews at general tech and non-tech companies (the owner's audience rule, #154). Material needed mainly for top-tier or AI-lab interviews is `deep`. Frequency is judged from company-tagged problem counts that leave out the five largest company lists, since those lists hold nearly everything.
- **Baseline.** Reads basic Python: loops, functions, lists, dicts and sets, comprehensions and common built-ins. Anything past that is taught before a card uses it. Slicing, `//`, aliasing, Big-O and binary are all taught, not assumed. A card relying on an operator past the baseline states it in one clause.
- **Target level.** The default depth is `interview`.

## 2. Scope source

- **Source of truth.** A widely used interview-prep book's algorithm chapters, used only as a topic checklist. Current, dated evidence on what interviews ask adds to it: problem lists, hiring reports, candidate reports, and reporting on how AI tools changed interviews. Researched by independent agents on different models and reconciled (#154).
- **Weighting.** High, medium or low, each with cited evidence and a trend.
- **Freshness.** Re-check when interview formats shift materially. The last full pass was November 2026.

## 3. Verification oracle

| Kind of claim | How it is checked | Who can check |
| --- | --- | --- |
| Code output, trace, index, count | Run in CPython 3.12 with `python3 -I`, one check file per deck | Any agent |
| Complexity claim | Reasoned, then cross-checked against brute force on small random inputs | Any agent, reviewer independently |
| Edge cases | Probe empty input, `n = 1`, ties, negatives, duplicates, big integers | Any agent |

Complexity statements that depend on interpreter internals are the weakest class. A reviewer rechecks them.

## 4. Question formats

Built: multiple choice, tap the cell, drag the pointers, step-through trace. Details in `content/README.md`. The representation table there maps each data structure to what to show and what the learner can do.

Missing: entering a value, choosing among whole candidate states, and questions with several right answers. Each needs the new-format process in `content/README.md`.

## 5. Vocabulary

- **Term owners.** Set per term in the reconciled plan: "live call", "suffix", "stopping case", "subarray", "pass", "extra space", "indices".
- **Naming rules.** "Indices", never "indexes". A suggested solution is called "a suggested solution", never "an AI". No middle-dot character in learner copy. Use established problem names, and define a new term once.

## 6. Depth axis

`interview` (default, what general-company interviews ask), then `deep` (algorithms-course material and top-tier-only topics). `DEPTHS` in `src/lib/content/depth.ts` orders them, so a level can be added. Items inherit their parent's depth and can only go deeper. The learner picks a level in Settings and sees everything at or below it. Write the default level first. The build rules are in "Mapping a deck onto the tree" in `content/README.md`.

## 7. Structure

- **Branches.** Foundations, Sequences and search, Data structures, Trees and graphs, Problem-solving patterns.
- **Prerequisite shape.** A tree with cross-branch `after` edges, checked for cycles.
- **Skippable primers.** Four primer skills and the whole Growth rates path. A test pins the list, and `content/README.md` names them.
- **Path size.** 6 to 10 teaching cards, two to four skills on the main line, at least three drills per skill.

## 8. Review model

- **Review cadence.** Attempts replayed in `(at, id)` order, counting only the first attempt per question per day (`src/lib/domain/srs.ts`).
- **Checkpoint shape.** A sitting draws `EXAM_SIZE` items and passes with at most `EXAM_MAX_MISSES` first-try misses (`src/lib/domain/exam.ts`). A test requires every pool to hold at least one full sitting at every depth. A pool of exactly that size shows every item every sitting, which is why the pool-overlap rule exists. One debugging item per checkpoint deck (#154). It shows a near-miss of the path's own code and asks which line is wrong or which input fails.

## 9. Sourcing and legal

The repo is public. Wording is original. No text from books, courses or other apps. No screenshots from other apps.

## 10. Writers and reviewers

Models follow `AGENTS.md`. Opus 5.5 High plans, writes and reviews content, each agent in a fresh context, and the reviewer is never the writer. The writers of one branch work in sequence in one worktree. Each writer commit gets its own reviewer and fixer ([pipeline](pipeline.md) steps 6 to 8). The oracle is CPython 3.12, so every snippet runs before its output appears in an explanation. The owner signs off on product calls and on checkpoint changes outside the standing calls.

## 11. Pieces coupled to this subject

For the second-subject test (#169, step 5), a new profile tests these pieces:

| Piece | Where | Coupling |
| --- | --- | --- |
| `code` field on questions | `src/lib/content/schema.ts` | A code snippet is a first-class field. Languages could use it for sentences, with different meaning |
| `sequence` with `kind: array` or `string` | `schema.ts` | One cell per value or character, at most 8 for drag and trace |
| `pointers`, `markers`, `misses` by index | `schema.ts` | Assume positions in a sequence |
| Depth levels | `src/lib/content/depth.ts` | Named for interviews |
| Branch names and hues | `design/tokens.json` | One entry per branch id |
| Planned branch | `PLANNED_BRANCH` in `src/lib/ui/treeLayout.ts` | `role-specific` (Practical Python, Statistics, AI engineering) is drawn on the home tree as inert placeholders with no curriculum file. A real branch file for it replaces the placeholder |
| Python as oracle | writer and reviewer briefs | Not available for languages or certifications |
| Replay rule | `src/lib/domain/srs.ts` | Tuned for reasoning questions |
