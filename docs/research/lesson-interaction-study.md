# Lesson interaction study

The strongest idea in this study is to let the learner run the algorithm on a live board, one checked move at a time. When a move is wrong, the board carries it out and stops where it fails. Then the app asks about the belief behind the move, before it explains anything.

Beatcode and Brilliant each do part of this. Beatcode plays a wrong move, takes it back and states a reason. Some of its messages contain a question, but the learner only tries the same step again. None of the seven products showed a question to answer after every wrong move. That is Facet's own rule, and today it covers only multiple choice.

This study is the starting point for three prototype sessions.

| Prototype | The question it answers | Build from | Examples that show the patterns |
| --- | --- | --- | --- |
| Guided reasoning | Does help that fades make the learner reason at every step? | P4, P3, P2, P7 | 2.4, 2.3 |
| Quick and tactile | Does acting on the board itself make practice clear and quick? | P1, P2, P10 | 2.1, 2.2 |
| Mastery map | Does the learner always know what slipped and what to do next? | P6, P12, P11, P5 | 2.5 |

### Before you build a prototype

- Build every prototype on the pair-sum skill and the lists in section 4. The examples in section 2 show how a pattern behaves, not which question to build.
- Build a standalone HTML page in its own folder under `docs/prototypes/`. Change no deck, schema or app code. The earlier ones in `docs/prototypes/learning-harness/` show the format.
- A new format needs a walkthrough with the owner before it reaches the decks (`content/README.md`, "When a question needs a new format"). Issues #95 and #103 hold the earlier decisions. Fresh retries and moving on without Continue are still prototype-only.
- P3 is close to open issue #157, which covers tapping the line of code that is wrong.

Section 1 ranks 12 patterns. Section 2 rebuilds five Facet questions. Section 3 lists what not to copy. Section 4 is the scoring guide. Section 5 breaks down each product move by move.

Studied on 23 December 2026. The Beatcode parts were updated on 24 December from a recording of one full lesson.

## How to read the evidence

| Label | Meaning |
| --- | --- |
| **Seen** | We played it, or looked at a screen, screenshot or video frame |
| **Maker** | The maker says so, in a store listing, release note, blog or help page |
| **Reported** | Someone else's account, such as a review or a research paper |
| **Proposal** | Our own idea or inference. No source shows it |

A screenshot proves a layout. It does not prove what happens after a tap. Where nothing was found, this study says "not found".

### Products studied

| Product | What it is | How it was studied |
| --- | --- | --- |
| [Beatcode: Coding Interview](https://apps.apple.com/us/app/beatcode-coding-interview/id6818419048) | iPhone and iPad app by Mark Christian Buot, first released on 15 October 2026 | One full two-pointers lesson, played by the owner on an iPhone on 24 December 2026 with mistakes on purpose, read as 88 stills. Two older introduction screens and six older lesson screens, store screenshots, one promotional video, release notes. No researcher played it. No written reviews exist in the ten countries checked |
| [Codelet](https://apps.apple.com/us/app/codelet/id1517315454) | iPhone app by Codelet LLC, version 1.9.0 | Two sets of store screenshots, version history, 14 written reviews, website. **Not played.** There is no web version |
| [Duolingo](https://www.duolingo.com) | Web app with courses in math, chess and languages | Played on the web without an account |
| [Drops](https://languagedrops.com) | Language app built on swipes and drags | Recordings five to seven years old, and current store screenshots. The web app asks for an account before the first lesson. **Not played** |
| [Brilliant](https://brilliant.org) | Interactive lessons in math and computer science | Free math practice played. Coding lessons seen only in the maker's own recordings |
| [Execute Program](https://www.executeprogram.com) | Programming lessons on the web, driven by the keyboard | Three free lessons played |
| [OpenDSA](https://opendsa-server.cs.vt.edu) | Free university exercises where the learner performs an algorithm | Five exercises and one quiz played |

This is the right Beatcode because its name, subtitle and lessons are about coding interview patterns. Four other things use the name: an Italian software agency, a GitHub project, a problem list inside another site, and a closed coding game.

The older Beatcode screens are from 30 November and 1 December 2026, before version 1.2.1 added hints on 9 December. The recorded lesson has the hint button. It was a repeat of a finished lesson, and the stills show no timing or sound.

## What Facet's lesson loop feels like today

We played the live site signed out: portrait and landscape at phone size, desktop with a mouse, and desktop with the keyboard only. All of it is **Seen**, by one tester. A real phone and a screen reader were not tried.

| ID | Problem | Detail |
| --- | --- | --- |
| F1 | A third of the questions break the core rule | A wrong tap, drag or trace step gets an explanation and then Continue. No question follows (`src/lib/domain/lesson.ts:38-43`). That is 458 of 1,368 questions |
| F2 | The answer arrives with the verdict | Every format marks the right answer at the moment it says "Not quite". The follow-up then asks about a problem that is already solved on screen |
| F3 | The follow-up can repeat the panel | In `string-write`, the panel says the list and the string are not one object. The follow-up then asks whether they are one object. The same happens in `empty-position` and `slide-fixed-sum` |
| F4 | The data never changes | A trace that swaps two cells keeps showing the old values. No format can show a write, a push or a pop |
| F5 | The feedback panel hides the work | On a phone it covers both pointers in `container-shorter-wall`, so the learner cannot see what went wrong |
| F6 | The follow-up hides the problem and its code | The original folds into a recap that takes one more tap to open. These questions have no board at all |
| F7 | Reading comes before doing | In the first path, 58 to 154 words are on screen before the first decision. In `pointer-scans` it is 101 to 229 |
| F8 | A tap means two things | On a cell it commits the answer. On a multiple-choice option it only selects |
| F9 | Help is all or nothing | The only hint is a full worked example, as text |
| F10 | A miss does not come back in the lesson | It returns in Review, not before the summary |
| F11 | The keyboard is uneven | Multiple choice takes a number and Enter. A tap question takes three Tabs, then arrows, then Enter |

**Keep these.** Each wrong option has an explanation written for that exact mistake. A trace carries on from the true state after a miss. Motion takes about 150 ms, and nothing makes the learner wait. There are no streaks, lives or timers.

**Bugs found on the way, not design problems.**
- After a perfect lesson, the path still says "Needs 3 more", and its button reopens the same 11 questions. The wait for a later review may be intended. The button is not useful either way.
- Long code lines are cut at the right edge on a phone, with no sign that they scroll.
- Answer cells have no hover state on desktop. The owner noted this on 1 December, and it is still true.
- The README says a wrong answer is always followed by a question. F1 shows that it is not.

## 1. The 12 most useful interaction patterns, ranked

The order weighs how much the learner has to reason, how well the pattern carries Facet's follow-up rule, and how strong the evidence is. The order is a judgment.

| Rank | Pattern | Mainly from |
| --- | --- | --- |
| P1 | Make each move of the algorithm yourself | Beatcode, OpenDSA |
| P2 | Let the wrong move play out, then ask about it | Brilliant, Beatcode |
| P3 | Choose the code that runs next, and watch the data move | Beatcode |
| P4 | Guided, then your turn, then alone | Beatcode |
| P5 | Split one problem into plan, code and cost | Codelet |
| P6 | Tap the clues, then pick the pattern | Beatcode |
| P7 | Hint in two steps: where to look, then the move | Beatcode |
| P8 | Show only what the algorithm knows | OpenDSA, Beatcode |
| P9 | Fill one gap from near-miss pieces | Beatcode, Brilliant |
| P10 | Answer with one gesture on the object | Drops, Duolingo |
| P11 | Bring a miss back on a new input | Beatcode, Duolingo |
| P12 | End by naming the kind of thinking that slipped | Codelet, Brilliant |

Most keyboard lines below are proposals. Execute Program is built around the keyboard, and Duolingo's web lessons take number keys and Enter (**Seen**). A single-key shortcut always needs an off switch, which the app's shortcut setting already provides. Every pattern must also work by tap alone, because a drag excludes some learners.

### P1. Make each move of the algorithm yourself

**Where it comes from.** Beatcode shows number tiles with colored `L` and `R` markers. Below them sit a live sum, a tag for too big or too small, a count of checks, and a button for each move. One lesson has four boards with markers, and a move needs no Check button (**Seen**). In OpenDSA the learner clicks cells to insert into a heap, and each click that changes the heap is checked at once (**Seen**).

**How it works.**
1. The board shows the state and the goal.
2. The learner picks the next move from two to four buttons, or taps the cell.
3. The marker moves. Then the numbers update. Then the values that are out of play dim. Beatcode's promotional video uses this order (**Seen**, in an advert).
4. The next decision starts on the same board.

**Facet topics.** Pointer scans, Variable windows, Exact search, Boundary search, Stack matching, Monotonic stack, Heap operations, Traversal layers, Link rewrites.

**A wrong answer.** The first wrong move is the one that counts, and it selects the follow-up. Group wrong moves by the belief behind them. Write one general follow-up for the rest. In a study of 451 wrong traces of Dijkstra's algorithm, known misconceptions explained only 16 percent ([Tilantera and others, 2025](https://aaltodoc.aalto.fi/items/abc25fac-de16-44b2-b0ab-16a6c09fef04), **Reported**, abstract only).

**Check the moves, not only the final state.** One study looked at 880 answers to a heap-building exercise. In 25.5 percent, the learner did not follow the algorithm and still ended with a legal heap ([Seppälä and others, 2005](https://acris.aalto.fi/ws/portalfiles/portal/4371035/Observations_final.pdf), **Reported**).

- **Phone:** the board sits at the top and the move buttons at the bottom. Use two to five moves and start in the middle of the algorithm.
- **Keyboard:** Tab reaches the move buttons, and number keys press them when shortcuts are on. A move commits at once, with no Check. Each result is announced as text.

### P2. Let the wrong move play out, then ask about it

**Where it comes from.** In Brilliant's own recording, a robot follows a broken loop until it leaves the grid. The robot, its trail and the code pointer all stay where the failure happened (**Seen**, in the maker's video). In a math recording, its AI tutor first marks what is right on the learner's own graph. It then asks about the exact wrong move (**Seen**, in the maker's video). Beatcode plays the wrong move inside a red frame, with the new total. Then it puts the board back and leaves a note that says which rule the move broke (**Seen**, one wrong move).

**How it works.**
1. The learner makes a wrong move. The app does not show the right one.
2. The board carries out the move and stops where it fails.
3. The value that would answer the question stays hidden, shown as `?`.
4. The follow-up question opens beside the board. The learner answers it.
5. The hidden value appears, with the explanation.
6. The board returns to the state before the mistake, and the learner moves again.

**Facet topics.** Every path with a loop and a state, above all Pointer scans, Variable windows, Exact search, Backtracking and the dynamic programming paths.

**Three rules for authors.**
- *Never let a mistake look harmless.* On the list in today's `too-large-sum` card, a wrong first move still finds the pair. Playing on would teach that the mistake is fine. Stop after that one move and ask, or use an input where the mistake costs something. On `[1, 4, 9, 11]` with target 10, both wrong first moves miss `1 + 9`. Run every wrong move in Python first.
- *The question must come before the explanation.* Otherwise the learner can copy the answer from the panel (F3).
- *The answer must not be on the board.* A new sum, a count or a lit row can give it away as easily as a panel can.

**A wrong answer.** This pattern is the wrong-answer loop. It also gives taps, drags and traces the follow-up that they lack today (F1).

- **Phone:** the follow-up opens under the board and never covers it.
- **Keyboard:** focus moves to the follow-up. The consequence is read out first.

### P3. Choose the code that runs next, and watch the data move

**Where it comes from.** In Beatcode's "Run the code" step, the learner sees a board, the current variables and ten lines of Python. The task is to tap the block or line that runs next. In the two-pointers lesson there are three lines to choose from, and the list is one the learner has already solved twice. After a right tap, the lines that ran light up, and the markers and variables update. One sentence gives the reason with the real values (**Seen**, in two lessons).

Predicting first has support. In a study of 493 pupils, lessons that began with a prediction beat the usual lessons ([Sentance and others, 2019](https://doi.org/10.1080/08993408.2019.1608781), **Reported**, abstract only). It tested a whole lesson routine, so it does not isolate the prediction.

**How it works.**
1. Start from a board that the learner has already solved by moving things.
2. Show the same board with its code and a row of variables.
3. The learner taps the block that runs next.
4. The block lights up, and the data and variables change in the same moment.
5. One sentence says why that block ran.

**Facet topics.** Every step-trace deck. Start with Variable windows, Monotonic stack, Heap operations, Stack matching and Backtracking.

**A wrong answer.** The choice of block shows what the learner believes about the condition. Ask what the `while` or `if` line does next, without showing its values.

- **Phone:** in Beatcode, the last line of the code can sit out of view. In two stills, that hidden line is the right one to tap (**Seen**). Show only the loop, or scroll the right lines into view.
- **Keyboard:** up and down arrows move between blocks and Enter runs one. In Execute Program, focus is always on the next control, so Enter alone carries most of the lesson (**Seen**).

### P4. Guided, then your turn, then alone

**Where it comes from.** Beatcode labels its boards "Guided", "Your turn" and "Solo". Guided text gives the rule or says what each button does, and a prompt returns before every move. The other two give only a goal and new numbers, but all three say after each move why it was right. One lesson has two puzzles, and each goes from guided to one of the other two (**Seen**). Duolingo's math starts with two finished rows and one gap, and later asks for the whole answer (**Seen**). Worked examples helped in a review of 55 math studies, g = 0.48 ([Barbieri and others, 2023](https://link.springer.com/article/10.1007/s10648-023-09745-1), **Reported**, abstract only).

**How it works.**
1. The app makes most of the moves and asks for one.
2. The same board returns with a new input, and the learner makes most of the moves.
3. A third input has no help.
4. After a miss and its question, the same board returns. A second miss goes back one level, on another new input.

**Facet topics.** The first card of every path. It would replace the worked example that is text today.

**A wrong answer.** At the second level, a common mistake is copying the move from the first. Choose an input where the copied move is wrong, and ask what changed.

- **Phone:** keep the layout the same across levels, so only the help changes.
- **Keyboard:** the keys stay the same across levels.

### P5. Split one problem into plan, code and cost

**Where it comes from.** Codelet asks four questions about one problem: the approach in plain words, the code, the time cost and the space cost. The chosen code stays on screen while the learner names its cost (**Seen**). One of 14 reviewers praises this order, and two complain that a wrong pick comes with no reason (**Reported**).

**How it works.**
1. The problem and one example appear. The learner picks a plan in words.
2. The plan stays at the top. The learner picks the code that carries it out.
3. The code stays. The learner names the time and space cost.
4. The end shows all the decisions together.

**Facet topics.** Method selection, Bounded heaps, Growth rates, Hidden work, Operation costs, and checkpoints.

**A wrong answer.** The stage already says what kind of mistake it was. Ask the follow-up before the next stage opens. A plan that works but costs more needs a question about the trade-off, not a plain "wrong".

- **Phone:** one stage per screen, with earlier picks folded to one line each.
- **Keyboard:** number keys pick. After an answer, focus moves to the next stage.

### P6. Tap the clues, then pick the pattern

**Where it comes from.** Near the end of a lesson, Beatcode shows a new problem in words. The learner taps the phrases that point to the pattern, and a counter shows how many clues are left. When all are found, one paragraph says why the pattern fits. The task already describes the method, and the recorded lesson never asks for a choice of pattern (**Seen**). In Pattern Radar, each option names a pattern and says how it would be used on this problem (**Seen**).

Mixing similar kinds of problem helped in a review of 59 studies, g = 0.42 overall and 0.34 for math ([Brunmair and Richter, 2019](https://www.psychologie.uni-wuerzburg.de/fileadmin/06020400/2019/Brunmair_Richter_in_press__2019_META-ANALYSIS_OF_INTERLEAVED_LEARNING.pdf), **Reported**). No study of algorithm patterns was found.

**How it works.**
1. A short, new problem appears without the name of its topic.
2. The learner taps the words that decide the method.
3. The learner picks one of three plans. At least one wrong plan gives the right output but breaks a limit.
4. Feedback ties each clue to the plan, then states the cost.

**Facet topics.** Method selection, all checkpoints, and mixed practice between neighbors: two pointers and windows, breadth-first search and Dijkstra, heap and sort, greedy and table.

**A wrong answer.** A tap on a phrase that decides nothing opens a question: "If this detail changed, would the method change?" A wrong plan opens a question about the limit it breaks.

- **Phone:** keep the problem under about 60 words. Whole phrases are the targets, at least 44 px high.
- **Keyboard:** Tab moves between phrases and Enter marks one. Number keys pick a plan. Every phrase must be reachable, not only the clues, or the focus order gives them away.

### P7. Hint in two steps: where to look, then the move

**Where it comes from.** Beatcode's first tap on the bulb shows where to look, and the second shows the move (**Maker**). A store screenshot shows the second step: a panel names the button and the button is ringed. Hints are counted beside mistakes. In the recorded lesson, the bulb is on the four boards with markers only, and it turns yellow after a wrong move (**Seen**). It was not pressed, so the first step is still not found. Duolingo's math Help also has two steps, and both give a method, not the answer (**Seen**).

**How it works.**
1. The first press highlights the part of the board that matters. It says nothing about the answer.
2. The second press names the move and rings its button.
3. The learner still presses it.

**Facet topics.** All board questions. Where a path starts with a guided board (P4), that board replaces the worked example. Elsewhere the worked example stays.

**A wrong answer.** A mistake after the first step opens the normal follow-up. The second step gives the move away, so it counts as a miss (the owner's decision, 23 December 2026).

- The attempt is logged with `correct: false`. The schedule needs no new field, because `gradeOf` in `src/lib/domain/srs.ts:43` already grades a miss without a follow-up as *again*, due tomorrow.
- A miss always gets a question in Facet, so ask one after the learner makes the named move: "Why is this move safe?" (**Proposal**). A right answer then grades as *hard*, the same as a wrong move with a right follow-up. Without that question, asking for help would cost more than guessing.
- A new field is needed only if the end screen or the map must tell a hint apart from a wrong move.

- **Phone:** one button, 44 px or larger, outside the board.
- **Keyboard:** the hint is a button in the tab order, and each hint is announced. Do not bind `H`, because screen readers use it to jump between headings.

### P8. Show only what the algorithm knows

**Where it comes from.** In OpenDSA's binary search the cells are blank. The learner clicks the position to check, and only then does its value appear (**Seen**). On iPad, Beatcode draws every pair as a cell. One move greys a whole row, and a line of text says how many pairs are ruled out (**Seen**).

**How it works.**
1. Values that the algorithm has not read are blank.
2. The learner picks the next one to read, and it opens.
3. The learner marks what that value rules out. Those cells turn grey, and a counter shows how many are left.
4. A question asks why none of the grey cells could be the answer.

**Facet topics.** Exact search, Boundary search, Feasible limits, Pointer scans, Hash lookups, Backtracking when pruning.

**A wrong answer.** Ask the learner to tap a cell that the wrong move would have thrown away and that could still win.

- **Phone:** keep a grid of pairs to 10 or 15 cells, or show only the count. Beatcode's phone screenshots do not show the grid.
- **Keyboard:** arrow keys move between cells. A blank cell is announced as "not read yet".

### P9. Fill one gap from near-miss pieces

**Where it comes from.** Beatcode shows a complete function with two or three blanks and five or six pieces. Most pieces come in pairs that are easy to confuse: `L` and `R`, `min` and `max`, `>=` and `>`. In the two-pointers lesson, the function is a puzzle that the learner has already solved twice on a board. After a wrong try, only the wrong piece goes back, with a reason written for it (**Seen**). Brilliant makes one gap active at a time and shows only the choices for that gap (**Seen**, in the maker's video).

The nearest research is on a different task, putting shuffled code blocks in order. That took less time than writing code in studies from [2017](https://doi.org/10.1145/3141880.3141895) and [2018](https://doi.org/10.1145/3230977.3231000), and learning did not differ significantly (**Reported**, abstracts only). In a phone tutor for Python, learners filled gaps and ordered lines. The group that also answered menu "why" questions improved more ([Fabic and others, 2019](https://doi.org/10.1007/s40593-019-00184-0), **Reported**).

**How it works.**
1. The function is complete except for one active gap.
2. The learner taps one of two or three near-miss pieces, and it drops in.
3. The app shows what the finished code does on a small input.

**Facet topics.** Exact search updates, Variable windows, Recursion, Backtracking (choose, recurse, undo), Link rewrites, Bounded heaps.

**A wrong answer.** Each piece stands for one belief, so each has its own follow-up. The board shows the input on which the piece fails. Grade one gap per question. With three gaps at once, one wrong piece can hide another.

- **Phone:** pieces sit in a row above Check, at least 44 px high. A tap is enough.
- **Keyboard:** Tab reaches the pieces and Enter places one. Backspace returns it.

### P10. Answer with one gesture on the object

**Where it comes from.** In Drops, a word sits in the middle and two pictures sit around it. The learner drags the word to a picture, and the drop is the answer. The verdict appears about 0.2 seconds later, and there is no Submit step (**Seen**, in a recording about seven years old). A drawn hand shows a gesture the first time it appears, on the real item, and is gone the next time (**Seen**). In Duolingo's math table, a tile can be dragged to a cell, or tapped, and then it goes to the next empty cell (**Seen**).

In one study of 40 adults with a number line, dragging gave more accurate answers than tapping ([Dubé and McEwen, 2015](https://eld.bl.uk/catalog/100044961603_0x000001), **Reported**, abstract only). No study comparing the two for code was found.

**How it works.**
1. One item needs a place, and the possible places are in view.
2. The learner drags it there, or taps the item and then the place.
3. The verdict appears on the object, not in a panel at the bottom.
4. A drop outside every place cancels the move and is never logged.

**Facet topics.** Stack matching, Heap operations, BST order, Link rewrites, Interval merging, Palindromes. Use a drag only where the movement is the idea, such as a pointer that slides.

**A wrong answer.** In the one mistake we saw, Drops showed the right pair and asked again within about two seconds, with no reason (**Seen**). Facet keeps the item where it was dropped and asks which rule that place would break. The learner decides when to move on.

- **Phone:** the item and its places sit in the lower half of the screen, 44 px or larger.
- **Keyboard:** arrow keys choose the place, Enter drops, and Escape cancels.

### P11. Bring a miss back on a new input

**Where it comes from.** Missed Radar questions in Beatcode come back until the learner gets them (**Maker**, interval not found). In its recorded lesson, the missed question was not asked again before the end (**Seen**). In Duolingo's first Spanish lesson, a missed question returns at the end of the lesson with a "previous mistake" tag. It is the same question with the same cards in the same order (**Seen**). Answering from memory helped in a review of 222 classroom studies, g = 0.50 ([Yang and others, 2021](https://doi.org/10.1037/bul0000309), **Reported**, abstract only).

**How it works.**
1. The learner misses, answers the follow-up, and moves on.
2. Two or three questions later, the same idea returns with different values.
3. After that, the spaced review that Facet has today takes over.

**Facet topics.** All. Variants already exist in the `-review` decks, and Review uses one when a drill was last answered right (`src/lib/review/queue.ts:111-139`). A missed question still comes back unchanged. Using a variant for the miss is the new part. Issue #98 covers writing better variants.

**A wrong answer.** A miss on the new input opens its own follow-up. It also sends the learner to the guided version (P4) next.

- **Phone and keyboard:** nothing new. The card says that it is a second look, so it does not feel like a bug.

### P12. End by naming the kind of thinking that slipped

**Where it comes from.** Codelet's results show the number of tries for each stage. Its profile keeps separate bars for approach, implementation and analysis (**Seen**). Brilliant's practice keeps the first-try score apart from the score after retries, and its end screen names one next action (**Seen**).

**How it works.**
1. The end screen names the idea that was missed, in words.
2. It shows right first try and repaired later as two separate things.
3. It offers one next step for the missed idea.
4. Over time, the tree shows the pattern across topics, for example "plans are strong, costs are weak".

**Facet topics.** All, and above all the mastery map prototype.

**A wrong answer.** The follow-up already names the misconception, and the end screen reuses it. A tap plays that board again on a new input, and a wrong move there opens the question for the same belief.

- **Phone:** one idea and one button in view without scrolling.
- **Keyboard:** focus lands on the next step, and Enter starts it.

The kind of thinking has to be a tag on the question, because Facet derives progress and never stores it.

### Close, but not in the 12

- **Feel the slow way first, then compare the counts.** In Beatcode, the learner first taps any two prices, and the board counts the checks. On its short list, the search by hand took 4 checks and the two pointers took 5 (**Seen**). The idea suits Growth rates and Operation costs. Many slow moves by hand are tedious, so the app should finish them.
- **Twin examples that differ by one change.** Execute Program uses these for lists that share one inner list (**Seen**). They suit Names and objects.
- **A call log that fills down and resolves up.** Brilliant prints each recursive call on an indented line. When the call returns, its value joins that line (**Seen**, in the maker's video). It suits Recursion and Memoization, to about four levels on a phone.

## 2. Five Facet questions, rebuilt

Each example takes a question that ships today and rebuilds it with one of the top five patterns. The values were run in Python. Text in quotation marks that is marked "deck" is Facet's own. The other wording is a proposal, and each new question still needs the normal content review.

These examples show how a pattern behaves on its own topic. The prototypes themselves all use the pair-sum skill in section 4.

### 2.1 `too-large-sum`, rebuilt with P1 (make each move yourself)

**Source:** `content/decks/pointer-scans.yaml`, question `too-large-sum`. `nums = [1, 4, 6, 7, 11]`, target 10.

**Today.** The learner reads about 100 words, picks one of four lines of code, and presses Check. The list never moves. The pointers `l` and `r` exist only in the text.

**Rebuilt.**

1. The board shows the five cells, with `l` under 1 and `r` under 11. The line `1 + 11 = 12` and the label "too large for 10" sit under the cells.
2. The prompt is one line: "Find two values that add up to 10. Make the next move."
3. Four buttons sit under the board: "Move `l` in", "Move `r` in", "Move both in" and "No pair". They are the four options the card has today.
4. The learner moves `r` in. The pointer steps to 7, the 11 dims, and the line becomes `1 + 7 = 8`, "too small".
5. The learner carries on: `l` in gives `4 + 7 = 11`, then `r` in gives `4 + 6 = 10`. The pair lights up after 4 sums.
6. One question closes the board: "Why was it safe to drop 11 after one sum?"

| Answer to the closing question | Right? | Question that follows a wrong pick |
| --- | --- | --- |
| It overshot with the smallest partner left, so every other partner overshoots too | Yes | |
| It is the largest value in the list | No | "Same list, target 18. The first sum is 12. Is it safe to drop the 11 now?" (No: `7 + 11` is 18) |
| The scan can come back to it later | No | "Suppose a pair did need the 11. After `r` leaves index 4, what would the scan do?" (Miss that pair, because no move brings `r` back) |

**When the first move is wrong.** On this list, a wrong first move still finds the pair. So the board does not play on. The marker moves, the new sum shows as `?`, and the question opens. "No pair" moves nothing, so its question opens at once.

| First move | The belief behind it | Follow-up (deck) |
| --- | --- | --- |
| `l` in | The direction of the move and the size of the sum are not connected | "`nums` is sorted. When `l` moves right, what happens to `nums[l] + nums[r]`?" |
| Both in | A sum that misses rules out both of its values | "On `[1, 4, 9, 11]` with target 10, the first sum is `1 + 11 = 12`. Can the 1 still be part of a pair?" |
| No pair | One miss settles the whole list | "The sum `1 + 11` is 12, above the target 10. Which pairs does that rule out?" |

The sum appears after the learner answers. Then the board returns to the state before the mistake, and the learner moves again.

- **Phone:** the board stays at the top. The four buttons form a 2 by 2 grid within reach of the thumb.
- **Keyboard:** Tab reaches the buttons, and number keys press them when shortcuts are on. Each move is announced, for example: "r moved to index 3, value 7. Sum 8, too small."

### 2.2 `drag-shrink-to-valid`, rebuilt with P2 (let the wrong move play out, then ask about it)

**Source:** `content/decks/variable-windows.yaml`, question `drag-shrink-to-valid`. `s = "ababc"`, at most 2 types of letter, `right` on index 4. The answer is `left = 3`.

**Today.** The learner drags `left` once, straight to the final cell, and presses Check. A wrong cell gets a written explanation, and the right cell is then shown. This format has no follow-up question.

**Rebuilt.** The string becomes `ababcbcb`, with the letters after index 4 dimmed as "not read yet". The state at index 4 is the same as today. The longer string lets the last mistake show a cost.

1. The board shows the window `a b a b c` shaded, and a small count table: `a 2`, `b 2`, `c 1`.
2. Two buttons: "Drop the left letter" and "Stop here". Of the code, only the `while` line is shown, because the lines under it give an answer away.
3. Each drop moves `left` one cell and updates the table. After three drops the window is `b, c`, and the `a` row disappears.
4. The learner presses "Stop here" when they believe the window is valid.

**When the learner stops in the wrong place.** The app does not say "wrong" first. It runs the loop test on the board as the learner left it. At `left = 1` or `left = 2`, the line `len(counts) > 2` lights up as true, and the question opens. At `left = 4` the test is false, and the board plays on first, as described under the table.

| Learner stops at | The belief behind it | Question | Right answer | Wrong answers |
| --- | --- | --- | --- | --- |
| `left = 1` | One removal is enough, as if the `while` were an `if` | "The test is still true. What runs next?" | The loop drops the next left letter and tests again | `right` moves to the next letter. The window's length is recorded |
| `left = 2` | A smaller count means one type fewer | "`b` went from 2 to 1, and the test is still true. What makes `len(counts)` go down?" | A count reaches 0 and its key is deleted | Any count gets smaller. `left` moves one cell |
| `left = 4`, one drop too many | The window must restart at the new letter | "At `left = 3` the window was `b, c`. Why could the `b` stay?" | The window held 2 types, which is within the limit | `b` is the letter next to `c`. A window needs at least 2 letters |

For the last mistake, the board plays on to the end of the string first. The window that restarted at `c` reaches only `cbcb`, length 4. The best possible is `bcbcb`, length 5. The board shows the two lengths, 4 and 5, and not the reason.

A new input then checks the repair: `s = "abaac"`, with `right` on index 4. The loop stops at `left = 2`, when the count of `b` reaches 0. A learner who copies three drops goes too far.

- **Phone:** two large buttons. No drag is needed.
- **Keyboard:** Tab moves between the two buttons, and Enter or Space presses the focused one.

### 2.3 `trace-pops-per-arrival`, rebuilt with P3 (choose the code that runs next)

**Source:** `content/decks/monotonic-stack.yaml`, question `trace-pops-per-arrival`. `nums = [5, 3, 1, 2, 6, 4, 2, 3]`.

**Today.** The snippet highlights line 5, and the board shows `nums` with one marker named `top`. The stack itself appears only as text in the prompt. In two of the four steps the learner picks the number of pops from a list. In the other two they tap the index left on top.

**Rebuilt.**

1. Three things stay in view: the loop, the array, and the stack drawn as a column. The stack holds indices 0, 1 and 3, with their values 5, 3 and 2 beside them. An output row sits under the array.
2. The 6 at index 4 arrives above the stack. The prompt is: "What does the loop do now? Choose a block."
3. Two blocks in the code can be tapped:
   - **Pop and record:** `j = stack.pop()` and `out[j] = x`
   - **Push:** `stack.append(i)`
4. The learner taps "Pop and record". The `while` line lights up with its real values, `2 < 6`. Index 3 lifts off the stack, and `out[3]` becomes 6.
5. The learner taps it twice more, for `3 < 6` and `5 < 6`. The stack is empty, and `out[1]` and `out[0]` are 6.
6. The learner taps "Push". Index 4 lands on the stack.

The learner produces the number of pops by choosing when to stop. They do not pick it from a list.

**When the learner taps "Push" after one pop.** The belief is that a `while` tests once for each arrival. The board carries out the push, so index 4 lands on top of indices 0 and 1. No later value is larger than 6, so `out[0]` and `out[1]` would stay at -1 to the end. The question opens: "What must the `while` line find before the push may run?" It also works if the learner pushes before any pop, or after two.

| Answer | Right? |
| --- | --- |
| An empty stack, or a top that is not smaller than the 6 | Yes |
| One pop, whatever is on top now | No |
| A bottom value that is larger than the 6 | No |

Then the board goes back to the moment before the push.

**When the learner taps "Pop and record" on the empty stack.** The board shows an empty column and stops. The question is: "The stack is empty. What does `while stack and ...` do now?" The right answer is "It stops, because an empty list counts as false". The wrong answers are "It raises an error" and "It tests the 6 against itself".

- **Phone:** in portrait, show only the loop and hide the setup lines. The stack sits beside the array, not under it, so nothing scrolls during the run.
- **Keyboard:** Tab or the arrow keys move between the two blocks, and Enter runs one.

### 2.4 `which-half-remains`, rebuilt with P4 (guided first, then your turn on a new input)

**Source:** `content/decks/exact-search.yaml`, question `which-half-remains`. `a = [3, 7, 11, 18, 24, 29, 35]`, target 11.

**Today.** A worked example opens above the question as text. The learner then picks "Indices 0 to 2" from four options. The next card moves to another idea.

**Rebuilt as three short boards that share one layout.** The names below are for this study. "Guided" and "Your turn" are also Beatcode's labels, so use other words on screen. Every cell is blank until the search reads it (P8). With all the values in view, the learner could find the target by eye.

| Board | Input | What the app does | What the learner does |
| --- | --- | --- | --- |
| 1. Guided | `[3, 7, 11, 18, 24, 29, 35]`, target 11 | It opens the probe: `a[3] = 18`. It asks which cells are ruled out, and offers three bands of cells | Taps the band from index 3 to the end |
| 2. Your turn | `[2, 5, 9, 14, 20, 26, 31]`, target 26 | It opens the probe only: `a[3] = 14` | Taps the first and last cell that can still hold 26 (indices 4 and 6) |
| 3. On your own | `[4, 8, 13, 17, 22, 30, 41]`, target 22 | Nothing | Taps the cell to probe, then the cells that remain, until 22 is found: probes at 3, 5 and 4 |

Board 2 changes the side that survives, so copying board 1 fails. Board 3 removes the last support.

**When the learner keeps the wrong half on board 2.** They keep indices 0 to 2, as on board 1. The question turns the deck's follow-up around: "14 is too small for a target of 26. In this sorted list, where are the values larger than 14?" After the answer, board 2 returns as it was. A second miss brings back a guided board on a new input.

**When the learner keeps the probed cell.** The question is: "The probe has read index 3 and it did not match. What does the search gain by keeping it in the range?" The right answer is "Nothing, it could only read the same value again". The wrong answers are "It marks where the middle was" and "It is needed if the target is missing".

- **Phone:** all three boards use the same seven cells in the same place, so only the support changes.
- **Keyboard:** arrow keys move between cells and Enter picks one, as in tap-cell today.

### 2.5 `contrast-heap-or-sort`, rebuilt with P5 (plan, then code, then cost)

**Source:** `content/decks/method-selection.yaml`, question `contrast-heap-or-sort`. A log holds about 10 million readings, and the task is to keep the 10 largest.

**Today.** One question asks what a heap of size 10 saves. Its four options mix three ideas: how much of the log is read, what order a heap keeps, and what each step costs. A wrong pick opens the right follow-up, but the learner never uses the heap.

**Rebuilt as three stages.** Stages 1 and 2 use one small case, `[5, 9, 6, 2, 8]`. The task states its limit: "Find the 2 largest. You can store only 2 readings at a time." Stage 3 opens with: "Now the full log: 10 million readings, keep 10."

| Stage | Question | Right answer | Wrong answers, and what each one leads to |
| --- | --- | --- | --- |
| 1. Plan | How will you keep the 2 largest? | Hold 2, and compare each new reading with the smaller one | "Stop once 2 are held" leads to: "Suppose the largest reading comes last. When does a heap of 2 first see it?" "Sort all the readings" leads to: "How many readings must be stored before the sort can start?" |
| 2. Code | Which test decides whether the 6 gets in? | `if x > heap[0]` | `if x > heap[-1]` and `if x < heap[0]`, described below |
| 3. Cost | What sets the cost of one replace? | The 10 readings the heap holds | "The 10 million readings in the log" leads to the deck's question: "Each push or replace costs O(log m) on a heap of m values. What is m here?" "The size of the reading" leads to: "Every reading is multiplied by 1,000. What happens to the number of steps in each replace?" (Nothing, because every comparison comes out the same) |

1. After stage 1, the chosen plan folds to one line and stays at the top.
2. After stage 2, the chosen test runs on the small case. The right test lets in 6 and then 8, and ends with 8 and 9.
3. After stage 3, the end card shows the three decisions together, with the numbers for the full log.

**When the learner picks `heap[-1]`.** The belief is that the last slot holds the smallest reading kept. The code runs as chosen: the 6 and the 8 are both turned away, and the run ends with 5 and 9. The question is: "A min-heap holds some readings that you cannot see. Which position is certain to hold the smallest?" The right answer is `heap[0]`. The wrong answers are `heap[-1]` and "Either, it depends on the order they arrived".

**When the learner picks `x < heap[0]`.** The run turns away the 6, lets in the 2, and ends with 2 and 9. The question is: "Of 5, 9, 6 and 2, which reading belongs beside the 9?" The right answer is 6.

**When the learner picks "sort".** The app must not call the output wrong. The question is about the limit that the task states.

- **Phone:** one stage per screen. The folded decisions grow at the top, one line each.
- **Keyboard:** number keys pick when shortcuts are on, and focus moves to the next stage.

## 3. What not to copy, and why

Borrow the idea and draw everything again. Never copy another app's artwork, characters, layouts, problem stories, wording or code. Facet's repo is public. Screenshots from this study are not in it.

| Do not copy | Seen in | Why |
| --- | --- | --- |
| A verdict with no reason | Codelet, on every screen we saw. Beatcode's clue hunt, on the one wrong tap we saw. Early Duolingo math shows only the right answer | In a review of 40 studies, explanations had an average effect of 0.49. Showing the right answer had 0.32, and right-or-wrong alone had 0.05 ([Van der Kleij and others, 2015](https://doi.org/10.3102/0034654314564881), abstract only). Two of Codelet's 14 reviewers ask for reasons |
| One message for every mistake | OpenDSA, Duolingo math, Brilliant's free practice | Different wrong ideas get the same words, so the learner cannot tell which one they hold |
| Checking only at the end | OpenDSA's search tree exercise | One early slip gave 3 out of 10, and nothing marked where it happened |
| Instant retry on the same options | Codelet, Beatcode | The last try is free, so elimination works. In Beatcode, three wrong picks were struck out, and only the answer was left |
| A clock on a reading question | A draining bar in Beatcode's Radar looks like one, not confirmed | In a study of 211 adults learning times tables, timed practice raised stress, and accuracy on the main tests did not differ significantly. One transfer test favored the timed group, 87 to 80 percent ([Jazbutis and others, 2023](https://www.yorku.ca/ncepeda/publications/JWRM2023.pdf), **Reported**). No study of a clock on code questions was found |
| Losing lives for mistakes | Duolingo's hearts | Facet teaches through mistakes, so a mistake must not cost anything. Duolingo itself says hearts were not the best support for learning |
| Streak repair bought with points, and app locks | Beatcode | They buy a visit. They do not test what was learned |
| Leaderboards and trophies | Beatcode | They reward volume. In one course with badges, coins and a leaderboard, motivation fell over time (Hanus and Fox, 2015, **Reported**, second-hand) |
| An account wall after the work is done | Codelet before 1.9.0 | Two of its 14 reviews describe a wall at the end of a question. Six in all complain about accounts or sign-in |
| One option per swipe | Codelet | The learner has to compare options, and can see only one |
| Two defensible answers | Codelet's older palindrome screen offers both `n/2` and `n` | They are the same growth rate. Facet's content review already guards against this |
| A live AI tutor in place of written reasons | Brilliant | It is the most common teaching complaint in 200 recent reviews. Facet also has to work offline |
| A red border and nothing else | Execute Program | A real misconception gets no words. The signal also depends on color |
| A pop-up alert for a mistake | OpenDSA | In the exercises that check each move, it covers the board at the moment the learner needs to see it |
| A clock that runs while a mistake is corrected | Drops | It punishes reading |
| Moving on by itself after a wrong answer | Drops | Two seconds is enough for a picture and a word. It is too short for a reason about code |
| Animation that plays by itself | Beatcode's advert | A 2002 review of 24 studies found that what the learner does matters more than what the picture shows (Hundhausen and others, **Reported**, second-hand) |

### Habit tricks and learning help are different things

| Brings people back | Helps them learn |
| --- | --- |
| Streaks, reminders and widgets | Making the decision before the answer appears |
| Points, trophies and leaderboards | A reason written for the exact mistake |
| Locking other apps | The same idea again on a new input, days later |
| Collecting cards | Naming the method for an unfamiliar problem |
| Sounds and celebration | Help that fades as the learner improves |

A habit trick can still help, because more practice can teach more. Judge it by return visits, and judge the lesson by the transfer check in section 4.

**A gap in the research.** No study of Facet's exact loop was found: a wrong answer followed by one automatic question about its cause. Two findings come close.

- In a phone tutor for Python, menu "why" questions helped learners improve more ([Fabic and others, 2019](https://doi.org/10.1007/s40593-019-00184-0), **Reported**). There the question followed a right answer.
- Refuting a misconception by name helped, g = 0.41 over 44 comparisons ([Schroeder and Kucera, 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC8784251/), **Reported**). Those studies used texts in science, social science and math, not code.

The prototypes are a chance to test the rule. Do not assume that it works.

## 4. Scoring guide for the three prototypes

Score what a learner does and says on screen. Score only what is built.

### Keep the comparison fair

- Every prototype teaches the same skill: move two pointers inward on a sorted list to find a pair that adds up to a target.
- Every prototype starts from the wrong answers and follow-ups in `content/decks/pointer-scans.yaml` for `too-large-sum`. They cover a sum that is too large. The table below covers a sum that is too small, which every main board also reaches. New wording is allowed where the interaction needs it.
- Each prototype has its own lists. Within one prototype, no order of moves repeats. Across prototypes, each next-day order matches an earlier board, so always ask for the reason behind each move.

**Questions for a wrong move when the sum is too small**

| Wrong move | Question | Right answer |
| --- | --- | --- |
| `r` in | "`nums` is sorted. When `r` moves left, what happens to `nums[l] + nums[r]`?" | It stays the same or goes down |
| Both in | "On `[1, 4, 9, 11]` with target 15, the first sum is 12. Can the 11 still be part of a pair?" | Yes, `4 + 11` is 15 |
| No pair | "The first sum is below the target. Which pairs does that rule out?" | Only the pairs that use the value at `l` |

In these tables, `l+` means that `l` moves in and `r-` means that `r` moves in. Every list has 6 values, one pair and 4 sums.

**Main board**

| Prototype | List | Target | Sums, in order | Moves | Pair at |
| --- | --- | --- | --- | --- | --- |
| Guided reasoning | `[7, 9, 11, 15, 16, 21]` | 24 | 28, 23, 25, 24 | `r-`, `l+`, `r-` | 1 and 3 |
| Quick and tactile | `[2, 11, 15, 23, 25, 26]` | 34 | 28, 37, 36, 34 | `l+`, `r-`, `r-` | 1 and 3 |
| Mastery map | `[6, 9, 16, 19, 24, 27]` | 40 | 33, 36, 43, 40 | `l+`, `l+`, `r-` | 2 and 4 |

**Transfer check**, at the end of the session, with no help

| Prototype | List | Target | Sums, in order | Moves | Pair at |
| --- | --- | --- | --- | --- | --- |
| Guided reasoning | `[6, 8, 10, 11, 19, 22]` | 29 | 28, 30, 27, 29 | `l+`, `r-`, `l+` | 2 and 4 |
| Quick and tactile | `[2, 4, 8, 12, 15, 28]` | 23 | 30, 17, 19, 23 | `r-`, `l+`, `l+` | 2 and 4 |
| Mastery map | `[7, 9, 11, 12, 26, 27]` | 21 | 34, 33, 19, 21 | `r-`, `r-`, `l+` | 1 and 3 |

**Next-day check**, at least one day later, with no help

| Prototype | List | Target | Sums, in order | Moves | Pair at |
| --- | --- | --- | --- | --- | --- |
| Guided reasoning | `[5, 9, 14, 19, 25, 27]` | 39 | 32, 36, 41, 39 | `l+`, `l+`, `r-` | 2 and 4 |
| Quick and tactile | `[7, 12, 14, 15, 17, 27]` | 27 | 34, 24, 29, 27 | `r-`, `l+`, `r-` | 1 and 3 |
| Mastery map | `[5, 12, 14, 17, 22, 28]` | 36 | 33, 40, 34, 36 | `l+`, `r-`, `l+` | 2 and 4 |

**Spare lists**, for a guided board or a second miss. Never use a transfer or next-day list for this. Pick one whose moves differ from the prototype's own main and transfer boards.

| List | Target | Sums, in order | Moves |
| --- | --- | --- | --- |
| `[14, 15, 17, 20, 22, 23]` | 35 | 37, 36, 34, 35 | `r-`, `r-`, `l+` |
| `[6, 11, 16, 25, 27, 28]` | 36 | 34, 39, 38, 36 | `l+`, `r-`, `r-` |
| `[3, 6, 13, 18, 25, 29]` | 38 | 32, 35, 42, 38 | `l+`, `l+`, `r-` |

### What one board logs

- One board is one question and writes one attempt. The prototype keeps its log in memory.
- The attempt is right only if every move was right first time, and no hint named the move. A hint that names the move counts as a miss (P7).
- The first wrong move is the one that is logged. Every wrong move still opens a question.
- After a miss, the same board returns. A second miss on that board goes back one level, on a spare list. In a prototype without levels, it opens a guided board.
- A wrong move can land on the pair. On the guided and map boards, moving both pointers in at the second sum does that. Do not mark a match. After the question, say that the skipped value was never ruled out, then return the board.

### Gates: pass or fail

A prototype that fails a gate is not ranked until the gate is fixed.

| Gate | How to check it |
| --- | --- |
| G1. A wrong answer leads to a question about the misconception | Make each kind of wrong move that the board allows. Each belief must open its own question. An explanation alone fails. So does a question whose answer is already on screen |
| G2. The content is right | Run every value, every wrong path and every line of code in Python. Each question has one defensible answer |
| G3. Keyboard only | Finish the lesson, including one wrong answer, without a pointer. Focus is always visible. Single-key shortcuts can be switched off |
| G4. One thumb on a phone | Finish at 390x844. Every target is at least 44x44 px. Every drag has a tap alternative. Feedback never covers the board |
| G5. Landscape | Turn to 844x390 in the middle of a question. The answer in progress stays, and the board and its controls are both visible |
| G6. Reduced motion and screen reader | With `prefers-reduced-motion`, no meaning is lost. Each move is announced as text |
| G7. One source of truth | Schedule and mastery are never stored. Both can be derived from the attempt log. A prototype that needs a new field in the log names it and says why |

### Scores: 0 to 4, times the weight

| Criterion | Weight | 0 | 2 | 4 |
| --- | --- | --- | --- | --- |
| C1. The learner does the reasoning | 6 | The learner reads, then recognizes an option | About half of the decisions are made on the board | Every decision is a move or a prediction made before the app reveals anything |
| C2. A mistake teaches | 6 | The app says wrong and shows the answer | The learner sees where the move fails, then answers a question about it | The learner also repairs the original move, on the same board, with no answer shown first |
| C3. The skill transfers | 5 | The learner fails the transfer check | The learner solves it with a hint or one mistake | The learner solves it unaided and says why each skipped pair was safe to skip |
| C4. The first move is obvious | 3 | The learner asks what to do | The learner reads instructions, then acts correctly | The first correct action comes within 10 seconds, with no instructions read |
| C5. The pace holds | 2 | The learner waits on animations or taps to dismiss | Some dead taps | Every tap is a decision, or moves on from something worth reading |
| C6. The learner knows what is next and why | 1 | The end screen gives a score only | It names the next lesson | It names the idea that was missed and offers the next step for it |
| C7. The format fits the decks | 2 | Each question needs custom code | One new schema format, with new fields for each question | Existing deck fields drive it, or one format covers many paths |

Scores of 1 and 3 fall between the descriptions. The highest total is 100. The weights are a judgment: learning criteria (C1 to C3) hold 68 points, because a prototype can feel good and teach little.

### Numbers to record in each session

| Measure | How |
| --- | --- |
| Seconds to the first correct action | From the moment the board appears |
| Decisions per minute | Count a tap only if it could have been wrong |
| Dead taps | Taps that cannot be wrong, such as Continue |
| Words read before the first decision | Count the visible words |
| Share of screen time that is animation the learner must wait for | From a screen recording |
| Transfer check | Right unaided, right with help, or wrong |
| Next-day check | Right unaided, right with help, or wrong |

### How to run it

1. Play each prototype for 10 minutes on a phone, then for 5 minutes with a keyboard on a desktop.
2. On each main board, make the first two moves correctly. The third sum is too large. Move `l` in on purpose. On all three lists, that mistake loses the pair.
3. Do the transfer check before scoring anything. Ask the learner to say why each move is safe.
4. Score all seven criteria before opening the next prototype.
5. The next day, do the next-day check. If it disagrees with C3, change C3.

Play order affects the result, because the second prototype teaches a learner who has met the idea. With one tester, treat a gap under 10 points as a tie. With three testers, give each one a different order: guided, tactile, map. Then tactile, map, guided. Then map, guided, tactile.

### How to decide

- Rank only prototypes that pass every gate.
- On a tie, prefer the higher C3, then the higher C2.
- The mastery map mostly shapes what happens between lessons. If it scores low on C1 but high on C6, it belongs around the winning lesson format and does not compete with it.
- Record the single best moment of each prototype. The final design may combine them.

## 5. Each product, move by move

These are the notes behind the ranking. Claims are **Seen** unless they carry another label.

### 5.1 Beatcode

**One lesson, in order.** This is the first two-pointers lesson, from the recording. The progress bar has 14 equal steps. The last column counts the words on screen before the first move, without buttons, counters, sums and code.

| Step | What the learner does | Words |
| --- | --- | --- |
| 1. Story | Reads the goal: two prices must use up a gift card worth 19 | 32 |
| 2. By hand | Taps any two of seven prices until a pair fits. No method is named | 32 |
| 3. Guided | Solves the same list with `L` and `R` | 57 |
| 4. Question | Picks why every pair with the 1 can be skipped, under the board from that moment | 57 |
| 5. Your turn | Solves a new list with a new target | 35 |
| 6. Story | Reads a second puzzle: which two bars hold the most water | 48 |
| 7. Guided | Moves the pointer on the shorter bar. The text and the prompt both state that rule | 60 |
| 8. Question | Picks why the shorter bar can be left behind | 68 |
| 9. Solo | Solves eight new bars. The rule is not stated | 25 |
| 10. Story | Reads how the first puzzle maps to positions and Python names | 51 |
| 11. Run the code | Taps the next line, out of three. The other lines run by themselves | 33 |
| 12. Fill in the code | Puts two of five pieces into the function for the water puzzle | 57 |
| 13. Spot the pattern | Taps three clues in a problem much like the first one | 53 |
| 14. Pattern card | Reads the rule, its signs, an example, the code, its cost and when not to use it | 342 |

The first Python comes after five boards. The older screens, from a sliding window lesson, show steps 11 to 13 in the same order.

| Mistake | What the screen does | Is there a question? |
| --- | --- | --- |
| By hand | Both tiles and the total turn red. The next tap starts a new pair | No |
| Guided water board | Plays the move, then puts the board back. A note says that `R` was on the taller bar and that the water fell. Right moves on this board also made it fall, from 32 to 6 and from 12 to 5 | No |
| Multiple choice | The pick turns red, with a note written for that option. Then it is struck out, and the learner picks again | In the note. No answer is taken |
| Run the code | The line turns red and nothing moves. The note gives the total and does not mention the line that was tapped | Which move fixes the total. The next tap answers it |
| Fill in the code | The wrong piece turns red, with a reason for that piece. It goes back, and the right piece stays | In the note. No answer is taken |
| Clue hunt | The word turns red, and a line says to try another part | No |

| Question | Finding |
| --- | --- |
| What the learner touches | Number tiles, move buttons, lines or blocks of code, code pieces, words in a problem. No drag was seen |
| What the screen does | In the promotional video, the marker slides in about a third of a second. The sum changes only after it lands, and the value left behind is struck out |
| New ideas | The goal and a search by hand come first. Then the text gives the rule. A question asks for the reason afterwards |
| Code and data | A window drawn around the letters, a dashed outline on the next letter, variables as small labels, and lit lines for the block that ran |
| Hints | Two steps on one button (**Maker**). The second names the move and rings its button |
| What counts as a slip | One wrong move on a board with markers. The count starts again on each board. No other step shows one |
| Difficulty | The prompt goes first, then most of the text. The sentence after each move stays. On price boards, so does the tag for too big or too small |
| How a lesson ends | The pattern card, then points, accuracy, time, two activities to try next and a streak. This run got 160 points at 50 percent accuracy. The screen named nothing that was missed |
| Habit tricks | Daily streak, streak repair bought with points, trophies, leaderboards, collectible cards, app lock (**Maker**, and **Seen** for the streak, lock and cards) |
| What makes it intuitive | The learner solves the puzzle before seeing code for it. One color joins the marker, the tile and the number in the sum |
| What frustrates people | No reviews exist, so nothing is reported |

**Ways through without understanding.**

- On the guided price board, the tag says too big and the text says which button gives a smaller price.
- Questions, code lines and code pieces let the learner pick again, from five choices or fewer.
- The clue hunt describes the method in its task. It rejected a tap on the limit about writing prices down. The pattern card then marks a similar limit as a clue.
- After a solved board, the button that offers a reason gives only the result and the number of pairs checked.

**What this changes for Facet (Proposal).** Do not give a falling number as the reason for a mistake if right moves lower it too. If a lesson opens with a search by hand, choose a list on which the pattern needs fewer checks. Ask why a value can be dropped while the board still shows that moment, as step 4 does. Remove the tag for too big or too small before the last board. It does the comparison for the learner.

### 5.2 Codelet

Codelet was not played. The order, gestures and retries here are read from store screenshots and their text, so treat them as likely, not proven.

**One question, in order.** The learner picks a question from a list. They swipe through three approaches in plain words and select one. They do the same with three pieces of code. They name the time and space cost with the code in view. The results screen shows a score, the tries for each step, and the right answers.

| Question | Finding |
| --- | --- |
| What the learner touches | Swipe cards, a select bar, and rows of three costs. No typing and no board |
| What the screen does | A chosen card gets an outline. A cost gets a tick or a cross in place, and a wrong one stays marked |
| New ideas | Not taught on any screen we saw |
| Code and data | Code is a block of text, and data is text. No screenshot shows a drawn array or a step control. Motion was not observed |
| Hints | None seen |
| After a mistake | The learner tries again on the same screen. No reason shows in any screenshot. Whether version 1.9.0 adds one further down is not known |
| Difficulty | Three labels on questions. Inside one question: words, then code, then cost |
| How a lesson ends | A score, the tries for each step, and Done |
| Habit tricks | None seen beyond a score and a badge that invites a retry |
| What makes it intuitive | The order matches how an interview answer is built. Each choice is carried to the next step |
| What frustrates people | Of 14 written reviews: accounts and sign-in (6), too few questions (5), no reason for a wrong answer (2). All predate version 1.9.0, whose notes say that no account is needed (**Reported**) |

### 5.3 Duolingo

Spanish lesson 1 and several math units were played on the web without an account. Chess and Music could not be opened there.

**One lesson, in order (Spanish).** Several setup screens come first. Then a new word appears with three picture cards, and the learner guesses from the picture. More new words follow. A matching grid then uses words only. The same words return as text questions without pictures. The question missed at the start returns at the end. A score screen closes the lesson.

| Question | Finding |
| --- | --- |
| What the learner touches | Answer cards, matching tiles, a typed number, and number tiles that fill a table by drag or by tap |
| What the screen does | One question fills the screen. A bar at the bottom holds Check, which is grey until there is an answer. It turns green or red and becomes Continue. The question stays visible above it |
| New ideas | By a question that can be guessed. The picture gives the meaning away, and no teaching screen comes first |
| Code and data | No code. The nearest thing is the math table, which fills in cell by cell |
| Hints | On some math questions, Help gives one line of method, then a second and more concrete one |
| After a mistake | Spanish shows the right word and takes a heart. Early math shows the right answer only. Other math units offer the solved question, with the same text for different mistakes |
| Difficulty | Support is removed inside one lesson: pictures, then words, then a whole answer. Lessons also adapt to the learner (**Maker**) |
| How a lesson ends | An animation along a path, then a score for the course |
| What makes it intuitive | One question and one main button, always in the same place. Number labels on the cards teach the shortcut |
| What frustrates people | Limits on mistakes. Duolingo has written that hearts were not the best support for learning (**Maker**). In one news site's poll of 18,053 votes, 62 percent disliked the newer energy system (**Reported**, self-selected) |
| Habit tricks | Streaks, hearts or energy, points, quests, leaderboards, and a request for notifications before the first question |

### 5.4 Drops

**One minute, in order.** A word appears alone, and its picture joins it. The learner drags the card down to keep it. The next word sits between two pictures, and the learner drags it to one. After a mistake the right pair shows and the word returns. Later the same word comes with four pictures. Then its picture sits above letter tiles that the learner drags into a slot.

Lesson behavior comes from recordings five to seven years old. The store screenshots from 2026 still show the same games.

| Question | Finding |
| --- | --- |
| What the learner touches | Drags a word to a picture, drags tiles into a slot, draws a path through letters, traces a letter |
| What the screen does | A tick or a cross in the middle, then the correct pair, then the next item. No Continue button in the minute we saw |
| New ideas | The word alone, then its picture about a second later, then a test within seconds. No translation |
| Code and data | Drops has no code |
| Hints | A drawn hand on the first use of a gesture. Arrows appear if the learner waits |
| After a mistake | In the one mistake we saw, the correct pair showed. The same word returned at once, with the pictures moved and one replaced. No reason was given |
| Difficulty | Two pictures, then four, then build the word. One word went through all three in about 45 seconds |
| How a lesson ends | On a clock: five minutes, then a wait of about ten hours (**Reported**) |
| What makes it intuitive | One item in the middle and its possible places around it. The movement is the answer |
| What frustrates people | The timer, in two reviews. Unclear pictures, in one. The clock also runs while a mistake is being corrected |
| Habit tricks | Streaks, badges, a countdown, a wait before the next free session, and awards for speed |

### 5.5 Brilliant

Coding lessons were seen only in the maker's own recordings.

**One coding task, in order.** The task says the program is broken and asks the learner to run it. A robot follows the loop on a grid until it leaves the grid. The scene freezes there. The learner drags in one block and runs it again, before any grading. When the run works, they press Check.

| Question | Finding |
| --- | --- |
| What the learner touches | Code blocks from a toolbox, one gap at a time in Python, play and step buttons, handles on a graph |
| What the screen does | A pointer moves down the code while the picture above changes in step |
| New ideas | A problem first, then the name and the rule (**Maker**) |
| Code and data | A recursive program prints each call on an indented line, then adds the returned value to it. A schedule reorders its blocks after the learner picks the sort key |
| Hints | An AI tutor that can draw on the diagram |
| After a mistake | In code, the program fails in view and stays there. In the free math practice, two different wrong answers got the same hint, and a second miss got the answer |
| Difficulty | At least 20 problems for each concept, from simple cases to edge cases (**Maker**) |
| How a lesson ends | Practice ends with first-try and final scores and one next action. The end of a coding lesson was not found |
| What makes it intuitive | Running is free and separate from being graded. The task admits that the program is broken |
| What frustrates people | Of the 200 latest US reviews, 16 criticize the AI tutor and 7 praise it. Two long-term users miss the written explanations it replaced (**Reported**) |
| Habit tricks | Points for each problem, weekly leagues, streaks and a way to save them |

### 5.6 Execute Program

**One lesson, in order (shared lists).** Short sums teach the answer format. The learner predicts easy list results. Then one paragraph hints at a danger. The learner predicts a safe case with three separate inner lists. A near twin uses one inner list three times, and the learner only watches it. Then they predict the same effect in a new form.

| Question | Finding |
| --- | --- |
| What the learner touches | A text box for a predicted result, and Enter. Code problems have a small editor with Run, Hint and Reset |
| What the screen does | A right answer turns into the result with a tick. The next step appears below, and focus is already on it |
| New ideas | One to three short sentences, then code. The median text step is 23 to 35 words |
| Code and data | Only the final printed value. No pictures |
| Hints | Locked until one wrong try. On the day of the study, the hint service was not working |
| After a mistake | A missing quote or bracket gets its own message. A wrong prediction gets a red border and no words. A wrong code problem shows the goal beside the learner's own result, with no reason |
| Difficulty | An easy case, a surprising twin, then a harder twin |
| How a lesson ends | A form that asks for an email address |
| What makes it intuitive | One thing at a time, one key, and the history stays on the page |
| What frustrates people | One paying user was stuck on a step with no way past it, and cancelled (**Reported**). Typing brackets on a phone is likely to be slow (**Proposal**, not tested) |
| Habit tricks | Email reminders. It suggests stopping for the day, which is the reverse of a streak (**Maker**) |

### 5.7 OpenDSA

**One exercise, in order (heap insert).** The learner clicks the next free cell, and the key lands in the array and the tree. If the key is smaller than its parent, the learner clicks both to swap them. A wrong click brings an alert, the move is undone, and a point is lost. This repeats for ten keys.

| Question | Finding |
| --- | --- |
| What the learner touches | The structure itself: cells, nodes and edges |
| What the screen does | The heap changes as an array and as a tree at the same time |
| New ideas | Prose, then a slideshow, then the exercise |
| Code and data | Data moves. No code was shown in any exercise we opened |
| Hints | None inside an exercise. The full model answer ends credit for that problem |
| After a mistake | Three styles: undo the move, replace it with the right one, or say nothing until the end. None gives a reason |
| Difficulty | Starts with moves that need no swap. The data is filtered so that hard cases must occur |
| How a lesson ends | A counter says it is done |
| What makes it intuitive | The structure is the answer sheet. Hidden values make the rule the only way through |
| What frustrates people | In exercises that check each move, a browser alert covers the page for each mistake. Cells and nodes cannot be reached by keyboard. On an emulated phone, the stand-alone page shrinks its cells to about 12 px |
| Habit tricks | Check marks and colored buttons for finished work (**Reported**) |

Its measured results are positive but thin. One comparison of 55 and 57 students gave means of 70 and 75, which was not a significant difference ([Hall and others, 2013](https://peer.asee.org/evaluating-online-tutorials-for-data-structures-and-algorithms-courses), **Reported**).

## 6. What is still unknown

| ID | Gap | How to close it |
| --- | --- | --- |
| U1 | What Beatcode shows after a wrong move on a price board, on "Your turn" or on "Solo", and after a match is claimed too early. The other mistakes are in 5.1 | One deliberate mistake of each kind |
| U2 | What Beatcode's first hint step shows, and whether a first visit to a lesson differs from a repeat. The whole lesson is in 5.1 | Press the bulb once on a board. Record a lesson that is not yet complete |
| U3 | Whether Codelet 1.9.0 now explains a wrong pick | One question played with mistakes on purpose |
| U4 | Whether Facet's rule teaches better than an explanation alone | No study of this exact loop was found. The transfer check in section 4 is a first test |
