# Curriculum methodology

How a subject becomes a mastery tree of lessons, drills and checkpoint exams. Coding interviews is the first subject. The aim is a method another subject can reuse by filling in a profile, not by copying decisions made for coding. Tracker: #169.

Status: draft for the owner's review. This page, [`pipeline.md`](pipeline.md) and the profile were extracted from the coding-interview curriculum as built (issue #154 and the PRs it lists). Nothing here has been tested on a second subject, and no second subject is planned. A subject becomes a curriculum only when the owner decides to build it, after it passes the [viability screen](viability.md).

To start a new subject, branch or path, follow [`pipeline.md`](pipeline.md) from step 0. Deck fields, formats and the tree mapping are in [`content/README.md`](../../content/README.md), and this folder links to it instead of repeating it.

| Page | What it holds |
| --- | --- |
| This page | The core model and the rules that hold for every subject |
| [`viability.md`](viability.md) | A ten-minute screen that rules a subject viable, scoped or non-viable before any planning |
| [`pipeline.md`](pipeline.md) | The steps from scope to merged deck, with brief templates |
| [`subject-profile.md`](subject-profile.md) | The template a new subject fills in |
| [`profile-coding-interviews.md`](profile-coding-interviews.md) | The first filled profile |

## 1. Core model

These parts do not depend on the subject.

- **Attempt log is the truth.** Every answer is an attempt with a stored local `day`. Schedules, skill mastery, exam passing, locking and the Review queue are derived by replaying the log. Nothing derived is stored, so a rule change re-derives on every device.
- **Hub and spokes.** A subject has a small shared hub and branches off it. Inside a branch the content is a ladder. Each skill uses only what the hub, earlier skills in the branch, or a named prerequisite path taught. Cross-branch prerequisites are explicit `after` edges and the graph has no cycle. Keep them few, so each branch can be written, reviewed and merged on its own.
- **Tree.** A branch holds paths. A path holds an ordered run of skills (two to four on its main line) and ends in a checkpoint. A path lists the paths it comes `after`. A skill is mastered only while its latest answer on each of at least three drills was right.
- **Three decks per path.** Teaching, review (fresh values, no scaffolding) and checkpoint (the path's skills combined, sat as an exam). Every question is mapped to one skill path or the build fails.
- **Question.** One decision per card. The learner produces the answer (pick, tap, place, trace). Every wrong answer is explained in place, and a wrong multiple-choice pick leads to one follow-up aimed at the misconception it shows.
- **Depth.** An ordered level on each path, skill and question. An item may be deeper than its parent, never shallower. Deeper skills never hold something a shallower card relies on. The learner chooses the level they see.
- **Skippable primer.** Background many learners already know goes in its own self-contained skill at the start of a path, so it can be skipped.

## 2. Rules for every subject

1. **One new inference per card.** Finish the sentence: "Given that the learner can already ___, this card asks them to infer ___." If it needs two, split it or supply the prerequisite first.
2. **A card relies only on its chain.** The chain is the baseline, earlier teaching cards on its path, and its transitive `after` paths. File order and the recommended learner order add nothing. Something taught only in a worked example, a follow-up, a review or checkpoint card, or a skippable primer is untaught for a later path. Teaching-deck order is the learner's first-run order.
3. **Everything a card uses is taught first.** That covers terms, symbols, notation, operators and, in a language subject, every word. Each is defined once, on a teaching card, before any card relies on it. A card whose chain does not teach an item states it in one clause in its own prompt. One idea gets one name across the whole curriculum, and each has an owning path. A subject whose cards use content items (words, characters, formulas) keeps a controlled list with the path that introduces each. A build test rejects a card that uses an item before its introduction.
4. **Every question stands alone.** Answerable and true from what it shows. No prompt, option or explanation relies on or cites the worked example, which sits behind a help link.
5. **Worked examples: a setup paragraph, then two to four numbered steps.** Each step names the fact it builds on and why the next follows. It uses values other than the question's, so it shows the method without giving the answer away or making a wrong option look right. The schema enforces the shape (`workedExampleIssue` in `src/lib/content/schema.ts`), and "Worked example shape" in `content/README.md` is the guide. The first card's example introduces the path, not the app.
6. **No fact rests on the writer's memory.** The check is the profile's verification oracle: a runtime, a rules script, or a named authoritative reference. The writer records each check in a file the reviewer can rerun. A different agent then tries to break the content. A claim that only a human can check (naturalness, register, contested interpretation) needs a named human reviewer, or it stays out of the subject.
7. **Every wrong option is wrong under every reasonable reading**, and none is defensibly correct. A wrong option represents a plausible error and follows its own rule all the way, on every step, not only the step asked about. Options are parallel and the right one is not longer or more specific.
8. **A general rule an explanation states holds for every case, or names the case it covers.**
9. **Checkpoint items are fresh in both directions.** No checkpoint item can be answered by recalling a teaching or review card. That covers the same input, the same shape relabeled, and feedback that states the answer. A pool no larger than the exam size shows every item every sitting, so no item prints another item's answer. A new teaching or review card can turn an existing item into a recall item, so check old items against new cards. A recall item gets a fresh problem on the same skill.
10. **A checkpoint has one debugging item** where the subject allows. It is a near-miss of the path's own material and asks which part is wrong or which input fails. The failure must be real, the marked cause the true one, and no other option, changed alone, fixes it.
11. **Wording is original.** Nothing is copied from books, courses, other apps or exam dumps. The repo is public.
12. **A retired question never keeps playing from a path deck.** A deck plays whole, so a retired question left in it still reaches learners. It moves with its id to the deck it belongs in, or is deleted with its mapping. An exam question is the other way round: it stays in the checkpoint deck under its id, mapped as `retire`, and is never deleted ("Changing an exam" in `content/README.md`). Test fixtures are the exception. Never delete or edit a question or deck that a test loads, such as a deck an end-to-end spec plays. Copy what the path absorbs under a new id and set the original's mapping to `retire`. Check `rg -n "<deck-id>" e2e src` before removing anything.
13. **No users means no compatibility work yet.** Ids and history need no protection until the app ships. Exam passes are the exception: they are kept through every edit ("Changing an exam" in `content/README.md`). This rule ends at launch and must be revisited then.

## 3. What is subject-specific

Everything below is set in the profile, not here.

- Who the learner is, and what they already know.
- The source of truth for scope, and how scope is weighted.
- The verification oracle for facts.
- Which question formats and representations the subject needs.
- The depth axis.
- Which terms need owners, and the house style for naming.
- Legal and sourcing limits.

## 4. Known gaps

- The code assumes arrays, strings and Python. See [`profile-coding-interviews.md`](profile-coding-interviews.md) for the list of coupled pieces. A second subject profile is the test of which assumptions must move.
- Formats for typed answers, audio and sentence building do not exist. "Entering a value" is already a recorded gap.
- The spaced-review rules in `src/lib/domain/srs.ts` are tuned for reasoning questions. Whether vocabulary and recall need a different rule is untested.
