# Lesson interaction study

The strongest idea in this study is to let the learner run the algorithm on a live board, one checked move at a time. When a move is wrong, the board carries it out and stops where it fails. Then the app asks about the belief behind the move, before it explains anything.

Beatcode and Brilliant each do part of this. None of the seven products showed a written question after every wrong move. That is Facet's own rule, and today it covers only multiple choice.

This study is the starting point for three prototype sessions.

| Prototype | Build from | First board to build |
| --- | --- | --- |
| Guided reasoning | P4, P3, P2, P7 | Example 2.3 or 2.4 |
| Quick and tactile | P1, P2, P10 | Example 2.1 or 2.2 |
| Mastery map | P6, P12, P11, P5 | Example 2.5, then an end screen that names the slip |

Section 1 ranks 12 patterns. Section 2 rebuilds five Facet questions. Section 3 lists what not to copy. Section 4 is the scoring guide. Section 5 breaks down each product move by move.

Studied on 23 December 2026.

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
| [Beatcode: Coding Interview](https://apps.apple.com/us/app/beatcode-coding-interview/id6818419048) | iPhone and iPad app by Mark Christian Buot, first released on 15 October 2026 | Eight screens that Kyle captured inside lessons on 30 November and 1 December 2026, store screenshots, one promotional video, release notes. No researcher played it. No written reviews exist in the ten countries checked |
| [Codelet](https://apps.apple.com/us/app/codelet/id1517315454) | iPhone app by Codelet LLC, version 1.9.0 | Two sets of store screenshots, version history, 14 written reviews, website. **Not played.** There is no web version |
| [Duolingo](https://www.duolingo.com) | Web app with courses in math, chess and languages | Played on the web without an account |
| [Drops](https://languagedrops.com) | Language app built on swipes and drags | Recordings five to seven years old, and current store screenshots. The web app asks for an account before the first lesson. **Not played** |
| [Brilliant](https://brilliant.org) | Interactive lessons in math and computer science | Free math practice played. Coding lessons seen only in the maker's own recordings |
| [Execute Program](https://www.executeprogram.com) | Programming lessons on the web, driven by the keyboard | Three free lessons played |
| [OpenDSA](https://opendsa-server.cs.vt.edu) | Free university exercises where the learner performs an algorithm | Five exercises and one quiz played |

This is the right Beatcode because its name, subtitle and lessons are about coding interview patterns. Four other things use the name: an Italian software agency, a GitHub project, a problem list inside another site, and a closed coding game.

Kyle's Beatcode screens predate version 1.2.1 of 9 December, which added hints. Lessons may look different now.

## What Facet's lesson loop feels like today

We played the live site signed out: portrait and landscape at phone size, desktop with a mouse, and desktop with the keyboard only. All of it is **Seen**, by one tester. A real phone and a screen reader were not tried.

| ID | Problem | Detail |
| --- | --- | --- |
| F1 | A third of the questions break the core rule | A wrong tap, drag or trace step gets an explanation and then Continue. No question follows (`src/lib/domain/lesson.ts:38-43`). That is 458 of 1,368 questions |
| F2 | The answer arrives with the verdict | Every format marks the right answer at the moment it says "Not quite". The follow-up then asks about a problem that is already solved on screen |
| F3 | The follow-up often repeats the panel | In `string-write`, the panel says the list and the string are not one object. The follow-up then asks whether they are one object |
| F4 | The data never changes | A trace that swaps two cells keeps showing the old values. No format can show a write, a push or a pop |
| F5 | The feedback panel hides the work | On a phone it covers both pointers in `container-shorter-wall`, so the learner cannot see what went wrong |
| F6 | The follow-up drops the code and the board | The original folds into a recap that takes one more tap to open |
| F7 | Reading comes before doing | In the first path, 58 to 154 words are on screen before the first decision. In `pointer-scans` it is 101 to 192 |
| F8 | A tap means two things | On a cell it commits the answer. On a multiple-choice option it only selects |
| F9 | Help is all or nothing | The only hint is a full worked example, as text |
| F10 | A miss does not come back in the lesson | It returns in Review, not before the summary |
| F11 | The keyboard is uneven | Multiple choice takes a number and Enter. A tap question takes three Tabs, then arrows, then Enter |

**Keep these.** Each wrong option has an explanation written for that exact mistake. A trace carries on from the true state after a miss. Motion takes about 150 ms, and nothing makes the learner wait. There are no streaks, lives or timers.

**Bugs found on the way, not design problems.**
- After a perfect lesson, the path still says "Needs 3 more", and its button reopens the same 11 questions.
- Long code lines are cut at the right edge on a phone, with no sign that they scroll.
- Answer cells have no hover state on desktop. Kyle noted this on 1 December, and it is still true.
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
| P10 | Answer with one gesture on the object | Drops, OpenDSA |
| P11 | Bring a miss back on a new input | Beatcode, Duolingo |
| P12 | End by naming the kind of thinking that slipped | Codelet, Brilliant |

Most keyboard lines below are proposals. Only Execute Program is built for the keyboard. Every pattern must also work by tap alone, because a drag excludes some learners.

### P1. Make each move of the algorithm yourself

**Where it comes from.** Beatcode shows number tiles with colored `L` and `R` markers. Below them sit a live sum, a count of checks, and a button named after the move (**Seen**). Its introduction says that the learner makes the algorithm's moves and that each one is checked (**Seen**). In OpenDSA the learner clicks cells to insert into a heap, and each click that changes the heap is checked at once (**Seen**).

**How it works.**
1. The board shows the state and the goal.
2. The learner picks the next move from two to four buttons, or taps the cell.
3. The marker moves. Then the numbers update. Then the values that are out of play dim. Beatcode's promotional video uses this order (**Seen**, in an advert).
4. The next decision starts on the same board.

**Facet topics.** Pointer scans, Variable windows, Exact search, Boundary search, Stack matching, Monotonic stack, Heap operations, Traversal layers, Link rewrites.

**A wrong answer.** The first wrong move is the one that counts, and it selects the follow-up. Group wrong moves by the belief behind them. Write one general follow-up for the rest. In a study of 451 wrong traces of Dijkstra's algorithm, known misconceptions explained only 16 percent ([Tilantera and others, 2025](https://aaltodoc.aalto.fi/items/abc25fac-de16-44b2-b0ab-16a6c09fef04), **Reported**, abstract only).

**Check the moves, not only the final state.** In one study of 880 heap-building exercises, 25.5 percent used another procedure and still ended with a legal heap ([Seppälä and others, 2005](https://acris.aalto.fi/ws/portalfiles/portal/4371035/Observations_final.pdf), **Reported**).

- **Phone:** the board sits at the top and the move buttons at the bottom. Use two to five moves and start in the middle of the algorithm.
- **Keyboard:** keys 1 to 4 press the move buttons. Each result is announced as text.

### P2. Let the wrong move play out, then ask about it

**Where it comes from.** In Brilliant's own recording, a robot follows a broken loop until it leaves the grid. The robot, its trail and the code pointer all stay where the failure happened (**Seen**, in the maker's video). In a math recording, its AI tutor first marks what is right on the learner's own graph. It then asks about the exact wrong move (**Seen**, in the maker's video). Beatcode says it plays a wrong move out (**Maker**). What that looks like was not found.

**How it works.**
1. The learner makes a wrong move. The app does not show the right one.
2. The board carries out the move and stops where it fails.
3. A short factual label names what is on the board, such as "3 types, limit 2".
4. The follow-up question opens beside the frozen board. The explanation comes after the answer.
5. The board returns to the state before the mistake, and the learner moves again.

**Facet topics.** Every path with a loop and a state, above all Pointer scans, Variable windows, Exact search, Backtracking and the dynamic programming paths.

**Two rules for authors.**
- *The input must punish the mistake.* On the list in today's `too-large-sum` card, a wrong first move still finds the pair. Playing it out would teach that the mistake is fine. On `[1, 4, 9, 11]` with target 10, both wrong first moves miss `1 + 9`. Run every wrong move in Python first.
- *The question must come before the explanation.* Otherwise the learner can copy the answer from the panel (F3).

**A wrong answer.** This pattern is the wrong-answer loop. It also gives taps, drags and traces the follow-up that they lack today (F1).

- **Phone:** the follow-up opens under the board and never covers it.
- **Keyboard:** focus moves to the follow-up. The consequence is read out first.

### P3. Choose the code that runs next, and watch the data move

**Where it comes from.** In Beatcode's "Run the code" step, the learner sees a row of letters, the current variables and ten lines of Python. The task is to tap the block that runs next: shrink the window, or grow it. After a right tap, the lines that ran light up, and the window and variables update. One sentence gives the reason with the real values (**Seen**). An earlier screen returns to a puzzle the learner has already solved by hand, and adds index numbers and the Python names (**Seen**).

Predicting first has support. In a study of 493 pupils, lessons that began with a prediction beat the usual lessons ([Sentance and others, 2019](https://doi.org/10.1080/08993408.2019.1608781), **Reported**, abstract only). It tested a whole lesson routine, so it does not isolate the prediction.

**How it works.**
1. Start from a board that the learner has already solved by moving things.
2. Show the same board with its code and a row of variables.
3. The learner taps the block that runs next.
4. The block lights up, and the data and variables change in the same moment.
5. One sentence says why that block ran.

**Facet topics.** Every step-trace deck. Start with Variable windows, Monotonic stack, Heap operations, Stack matching and Recursion.

**A wrong answer.** The choice of block shows what the learner believes about the condition. Ask what the `while` or `if` line tests now, with the current values in it.

- **Phone:** in Kyle's screenshot, the feedback covers the last lines of the code. Show only the loop, or scroll the lines that ran into view.
- **Keyboard:** up and down arrows move between blocks and Enter runs one. In Execute Program, focus is always on the next control, so Enter alone carries most of the lesson (**Seen**).

### P4. Guided, then your turn, then alone

**Where it comes from.** Beatcode labels its steps "Guided" and "Your turn". Guided text says exactly what to tap. "Your turn" gives only a goal, with new numbers (**Seen**, in two different lessons). Worked examples helped in a review of 55 math studies, g = 0.48 ([Barbieri and others, 2023](https://link.springer.com/article/10.1007/s10648-023-09745-1), **Reported**, abstract only).

**How it works.**
1. The app makes most of the moves and asks for one.
2. The same board returns with a new input, and the learner makes most of the moves.
3. A third input has no help.
4. A miss goes back one level, on another new input.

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

**Where it comes from.** Beatcode ends a lesson with a new problem in words. The learner taps the phrases that point to the pattern, and a counter shows how many clues are left. When all are found, one paragraph ties each clue to a rule of the pattern (**Seen**). In Pattern Radar, each option names a pattern and says how it would be used on this problem (**Seen**).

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

**Where it comes from.** Beatcode's first tap on the bulb shows where to look, and the second shows the move (**Maker**). A store screenshot shows the second step: a panel names the button and the button is ringed. Hints are counted beside mistakes (**Seen**). What the first step looks like was not found.

**How it works.**
1. The first press highlights the part of the board that matters. It says nothing about the answer.
2. The second press names the move and rings its button.
3. The learner still presses it.

**Facet topics.** All board questions. The worked example under "Need help?" stays for the first meeting with an idea.

**A wrong answer.** A mistake after the first step opens the normal follow-up. The second step gives the answer away, so the attempt must not count as right first try in the review schedule. The attempt log has no way to say so today.

- **Phone:** one button, 44 px or larger, outside the board.
- **Keyboard:** `H` for each step, with the hint announced.

### P8. Show only what the algorithm knows

**Where it comes from.** In OpenDSA's binary search the cells are blank. The learner clicks the position to check, and only then does its value appear (**Seen**). On iPad, Beatcode draws every pair as a cell. One move greys a whole row, and a line of text says how many pairs are ruled out (**Seen**).

**How it works.**
1. Values that the algorithm has not read are blank.
2. The learner picks the next one to read, and it opens.
3. The learner marks what that value rules out. Those cells turn grey, and a counter shows how many are left.
4. A question asks why none of the grey cells could be the answer.

**Facet topics.** Exact search, Boundary search, Rotated search, Feasible limits, Pointer scans, Hash lookups, Backtracking when pruning.

**A wrong answer.** Ask the learner to tap a cell that the wrong move would have thrown away and that could still win.

- **Phone:** keep a grid of pairs to 10 or 15 cells, or show only the count. Beatcode's phone screenshots do not show the grid.
- **Keyboard:** arrow keys move between cells. A blank cell is announced as "not read yet".

### P9. Fill one gap from near-miss pieces

**Where it comes from.** Beatcode shows a complete function with three blanks and six pieces. The pieces come in pairs that are easy to confuse: `L` and `R`, `min` and `max`, `>=` and `>`. The problem is a twist on the one before: shortest in place of longest (**Seen**). Brilliant makes one gap active at a time and shows only the choices for that gap (**Seen**, in the maker's video).

Putting code blocks in order took less time than writing code in studies from [2017](https://doi.org/10.1145/3141880.3141895) and [2018](https://doi.org/10.1145/3230977.3231000). Learning did not differ significantly (**Reported**, abstracts only). A 2022 review found no study of learning gains on phones.

**How it works.**
1. The function is complete except for one active gap.
2. The learner taps one of two or three near-miss pieces, and it drops in.
3. The app shows what the finished code does on a small input.

**Facet topics.** Exact search updates, Variable windows, Recursion, Backtracking (choose, recurse, undo), Link rewrites, Bounded heaps.

**A wrong answer.** Each piece stands for one belief, so each has its own follow-up. The board shows the input on which the piece fails. Grade one gap per question. With three gaps at once, one wrong piece can hide another.

- **Phone:** pieces sit in a row above Check, at least 44 px high. A tap is enough.
- **Keyboard:** number keys place a piece and Backspace returns it.

### P10. Answer with one gesture on the object

**Where it comes from.** In Drops, a word sits in the middle and two pictures sit around it. The learner drags the word to a picture, and the drop is the answer. The verdict appears about 0.2 seconds later, and there is no Submit step (**Seen**, in a recording about seven years old). A drawn hand shows a gesture the first time it appears, on the real item, and is gone the next time (**Seen**). In OpenDSA one click places a key on the heap (**Seen**).

In one study of 40 adults with a number line, dragging gave more accurate answers than tapping ([Dubé and McEwen, 2015](https://eld.bl.uk/catalog/100044961603_0x000001), **Reported**, abstract only). No study compared the two for code.

**How it works.**
1. One item needs a place, and the possible places are in view.
2. The learner drags it there, or taps the item and then the place.
3. The verdict appears on the object, not in a panel at the bottom.
4. A drop outside every place cancels the move and is never logged.

**Facet topics.** Stack matching, Heap operations, BST order, Link rewrites, Interval merging, Palindromes. Use a drag only where the movement is the idea, such as a pointer that slides.

**A wrong answer.** Drops shows the right pair and asks again within about two seconds, with no reason (**Seen**). Facet keeps the item where it was dropped and opens the question there. The learner decides when to move on.

- **Phone:** the item and its places sit in the lower half of the screen, 44 px or larger.
- **Keyboard:** arrow keys choose the place, Enter drops, and Escape cancels.

### P11. Bring a miss back on a new input

**Where it comes from.** Missed Radar questions in Beatcode come back until the learner gets them (**Maker**, interval not found). In Drops, a missed word returns at once with the pictures moved (**Seen**). Duolingo's chess course turns a missed chance from the learner's own game into an exercise (**Maker**). Answering from memory helped in a review of 222 classroom studies, g = 0.50 ([Yang and others, 2021](https://doi.org/10.1037/bul0000309), **Reported**, abstract only).

**How it works.**
1. The learner misses, answers the follow-up, and moves on.
2. Two or three questions later, the same idea returns with different values.
3. After that, the spaced review that Facet has today takes over.

**Facet topics.** All. This needs new variants, which issue #41 tracks. A review in Execute Program repeats the same example word for word, which can test memory of the answer (**Reported**).

**A wrong answer.** A second miss on the same idea goes to the guided version (P4), not to the same follow-up again.

- **Phone and keyboard:** nothing new. The card says that it is a second look, so it does not feel like a bug.

### P12. End by naming the kind of thinking that slipped

**Where it comes from.** Codelet's results show the number of tries for each stage. Its profile keeps separate bars for approach, implementation and analysis (**Seen**). Brilliant's practice keeps the first-try score apart from the score after retries, and its end screen names one next action (**Seen**).

**How it works.**
1. The end screen names the idea that was missed, in words.
2. It shows right first try and repaired later as two separate things.
3. It offers one next step for the missed idea.
4. Over time, the tree shows the pattern across topics, for example "plans are strong, costs are weak".

**Facet topics.** All, and above all the mastery map prototype.

**A wrong answer.** The follow-up already names the misconception, and the end screen reuses it. A tap plays that board again on a new input.

- **Phone:** one idea and one button in view without scrolling.
- **Keyboard:** focus lands on the next step, and Enter starts it.

The kind of thinking has to be a tag on the question, because Facet derives progress and never stores it.

### Close, but not in the 12

- **Feel the slow way first, then compare the counts.** In Beatcode, the learner tries the obvious way first and watches the work pile up (**Maker**, screens not found). It suits Growth rates and Operation costs. Doing many slow moves by hand gets tedious, so the app should finish them.
- **Twin examples that differ by one change.** Execute Program uses these for shared lists (**Seen**). They suit Names and objects.
- **A call log that fills down and resolves up.** Brilliant prints each recursive call on an indented line. When the call returns, its value joins that line (**Seen**, in the maker's video). It suits Recursion and Memoization, to about four levels on a phone.

## 2. Five Facet questions, rebuilt

Each example takes a question that ships today and rebuilds it with one of the top five patterns. The values were run in Python. Quoted card text comes from Facet's own decks. New wording is a proposal.

### 2.1 `too-large-sum`, rebuilt with P1 (make each move yourself)

**Source:** `content/decks/pointer-scans.yaml`, question `too-large-sum`. `nums = [1, 4, 6, 7, 11]`, target 10.

**Today.** The learner reads about 100 words, picks one of four lines of code, and presses Check. The list never moves. The pointers `l` and `r` exist only in the text.

**Rebuilt.**

1. The board shows the five cells, with `l` under 1 and `r` under 11. The line `1 + 11 = 12` and the label "too large for 10" sit under the cells.
2. The prompt is one line: "Find two values that add up to 10. Make the next move."
3. Four buttons sit under the board: `l` right, `r` left, both in, and "No pair". They are the four options the card has today.
4. The learner presses `r` left. The pointer steps to 7, the 11 dims, and the line becomes `1 + 7 = 8`, "too small".
5. The learner carries on: `l` right gives `4 + 7 = 11`, then `r` left gives `4 + 6 = 10`. The pair lights up. That took 4 sums. Checking every pair from the left takes 5 on this short list.
6. One question closes the board: "Why was it safe to drop 11 after one sum?" It reuses the idea of the next card, `ruled-out-pairs`.

**When the first move is wrong.** Each wrong button opens the follow-up already written for it.

| First move | Misconception | Follow-up that opens (already in the deck) |
| --- | --- | --- |
| `l` right | The learner does not connect the direction of the move with the size of the sum | "When `l` moves right, what happens to `nums[l] + nums[r]`?" |
| Both in | A sum that misses rules out both of its values | "On `[1, 4, 9, 11]` with target 10, the first sum is 12. Can the 1 still be part of a pair?" |
| No pair | One miss settles the whole list | "The sum `1 + 11` is 12. Which pairs does that rule out?" |

After the follow-up, the board returns to the state before the mistake, and the learner makes the move again.

- **Phone:** the board stays at the top. The four buttons form a 2 by 2 grid within reach of the thumb.
- **Keyboard:** keys 1 to 4 press the buttons, as they choose options today. Each move is announced, for example: "r moved to index 3, value 7. Sum 8, too small."

### 2.2 `drag-shrink-to-valid`, rebuilt with P2 (let the wrong move play out, then ask about it)

**Source:** `content/decks/variable-windows.yaml`, question `drag-shrink-to-valid`. `s = "ababc"`, at most 2 types of letter, `right` on index 4. The answer is `left = 3`.

**Today.** The learner drags `left` once, straight to the final cell, and presses Check. A wrong cell gets a written explanation, and the right cell is then shown. This format has no follow-up question.

**Rebuilt.**

1. The board shows `a b a b c` with the window shaded, and a small count table: `a 2`, `b 2`, `c 1`, 3 types.
2. Two buttons: "Drop the left letter" and "Stop here".
3. Each drop moves `left` one cell and updates the table. After one drop: `a 1, b 2, c 1`. After two: `a 1, b 1, c 1`. After three: `b 1, c 1`, and the `a` row disappears.
4. The learner presses "Stop here" when they believe the window is valid.

**When the learner stops after one drop.** The app does not say "wrong" first. It carries out the choice: it runs the loop test on the board as the learner left it.

1. The test line lights up: `len(counts) > 2` becomes `3 > 2`, which is true. The three rows of the table light up.
2. A question opens on the same screen: "You stopped after one drop. The window is `b, a, b, c`. Which count reached 0?" Options: "None of them", "`a`", "`b`".
3. After the right answer, one line explains it: "A type leaves only when its count reaches 0." The board is still at `left = 1`, and the learner carries on dropping from there.

| Learner stops at | Misconception | Question (new wording) |
| --- | --- | --- |
| `left = 1` | One removal is enough, as if the `while` were an `if` | Which count reached 0? |
| `left = 2` | A smaller count means one type fewer | `b` went from 2 to 1. How many types are in `a, b, c`? |
| `left = 4` (pressed drop once too often) | The window must restart at the new letter | At `left = 3` the window was `b, c`. Did it already hold at most 2 types? |

A fresh input then checks the repair: `s = "bcbca"`, with `right` on index 4. The loop stops at `left = 3` again, but the letter whose count reaches 0 is `b`.

- **Phone:** two large buttons. No drag is needed.
- **Keyboard:** right arrow drops a letter and Enter stops, matching today's arrow keys for pointers.

### 2.3 `trace-pops-per-arrival`, rebuilt with P3 (choose the code that runs next)

**Source:** `content/decks/monotonic-stack.yaml`, question `trace-pops-per-arrival`. `nums = [5, 3, 1, 2, 6, 4, 2, 3]`.

**Today.** The snippet highlights line 5, and the board shows `nums` with one marker named `top`. The stack itself appears only as text in the prompt. The learner answers "how many does it pop?" from a list of numbers.

**Rebuilt.**

1. Three things stay in view: the loop, the array, and the stack drawn as a column. The stack holds indices 0, 1 and 3, with their values 5, 3 and 2 beside them. An output row sits under the array.
2. The 6 at index 4 arrives above the stack. The prompt is: "Tap the block that runs next."
3. Two blocks in the code can be tapped:
   - **Pop and record:** `j = stack.pop()` and `out[j] = x`
   - **Push:** `stack.append(i)`
4. The learner taps "Pop and record". The `while` line lights up with its real values, `2 < 6`. Index 3 lifts off the stack, and `out[3]` becomes 6.
5. The learner taps it twice more, for `3 < 6` and `5 < 6`. The stack is empty, and `out[1]` and `out[0]` are 6.
6. The learner taps "Push". Index 4 lands on the stack.

The number of pops is no longer a guess from a list. The learner produces it by choosing when to stop.

**When the learner taps "Push" after one pop.** The belief is that a `while` tests once for each arrival. The board carries out the push: index 4 lands on top of indices 0 and 1. Nothing later in the list is larger than 6, so `out[0]` and `out[1]` stay at -1 to the end. The question opens: "Index 1 holds 3 and is still on the stack. What did the `while` line have to test before the push?" Options: "`3 < 6`, so it pops again", "Nothing, it tests once for each arrival", "`5 < 6`, the bottom of the stack". Then the board goes back to the moment before the push.

**When the learner taps "Pop and record" on the empty stack.** The board shows an empty column and stops. The question is: "The stack is empty. What does `while stack and ...` do now?" Options: "It stops, because an empty list counts as false", "It raises an error", "It tests the 6 against itself".

- **Phone:** in portrait, show only the loop and hide the setup lines. The stack sits beside the array, not under it, so nothing scrolls during the run.
- **Keyboard:** up and down arrows move between the two blocks, and Enter runs one. Left arrow steps back.

### 2.4 `which-half-remains`, rebuilt with P4 (guided first, then your turn on a new input)

**Source:** `content/decks/exact-search.yaml`, question `which-half-remains`. `a = [3, 7, 11, 18, 24, 29, 35]`, target 11.

**Today.** A worked example opens above the question as text. The learner then picks "Indices 0 to 2" from four options. The next card moves to another idea.

**Rebuilt as three short boards that share one layout.**

| Board | Input | What the app does | What the learner does |
| --- | --- | --- | --- |
| 1. Guided | `[3, 7, 11, 18, 24, 29, 35]`, target 11 | It opens the probe: `a[3] = 18`. It asks which cells are ruled out, and offers "the 18 and everything right of it" and two wrong regions as tappable bands. | Taps the band |
| 2. Your turn | `[2, 5, 9, 14, 20, 26, 31]`, target 26 | It opens the probe only: `a[3] = 14` | Taps the first and last cell that can still hold 26 (indices 4 and 6) |
| 3. On your own | `[4, 8, 13, 17, 22, 30, 41]`, target 22 | Nothing | Taps the cell to probe, then the cells that remain, until 22 is found: probes at 3, 5 and 4 |

Board 2 changes the side that survives, so copying board 1 fails. Board 3 removes the last support.

**When the learner is wrong on board 2.** They keep indices 0 to 2, as on board 1. The question is the existing follow-up for `right`, turned around: "14 is too small for a target of 26. In this sorted list, where are the values larger than 14?" After the answer, board 2 returns as it was. A second miss on board 2 brings back a guided board on a new input, not a longer text.

**When the learner keeps the probe.** The existing follow-up for `keep-probe` opens: "Can index 3 still hold 11?" with the values of the current board.

- **Phone:** all three boards use the same seven cells in the same place, so only the support changes.
- **Keyboard:** arrow keys move between cells and Enter picks one, as in tap-cell today.

### 2.5 `contrast-heap-or-sort`, rebuilt with P5 (plan, then code, then cost)

**Source:** `content/decks/method-selection.yaml`, question `contrast-heap-or-sort`. A log holds about 10 million readings, and the task is to keep the 10 largest.

**Today.** One question asks what a heap of size 10 saves. Its four options mix three separate ideas: how much of the log is read, what order a heap keeps, and what each step costs. A wrong pick opens the right follow-up, but the learner never uses the heap.

**Rebuilt as three stages on one small case.** The small case is `[5, 9, 6, 2, 8]`, keeping the 2 largest. The heap starts as 5 and 9, with 5 at the front.

| Stage | Question | Right answer | Wrong answers and the belief behind them |
| --- | --- | --- | --- |
| 1. Plan | How will you keep the 2 largest? | Hold 2 values, and compare each new reading with the smaller one | "Stop once 2 are held" (existing option `partial`). "Sort all the readings" gives the right output but stores all of them |
| 2. Code | Which test decides whether 6 gets in? | `if x > heap[0]` | `if x > heap[-1]` treats the heap as a sorted list (the belief behind `ordered`). `if x < heap[0]` keeps the small values |
| 3. Cost | 10 million readings, a heap of 10. What does each reading cost? | At most O(log 10) | O(log n) (existing option `log-n`) |

1. After stage 1, the chosen plan folds to one line and stays at the top.
2. After stage 2, the chosen test runs on the small case. The right test lets in 6 and then 8, and ends with 8 and 9.
3. After stage 3, the end card shows the three decisions together, with the numbers for the full log.

**When the learner picks `heap[-1]`.** The code runs as chosen. The 6 is compared with 9 and turned away. The 8 is turned away too, and the run ends with 5 and 9. The board marks the 8 that was lost. The question is: "The heap held 5 and 9. Which one should a new reading have to beat?" Then stage 2 returns.

**When the learner picks "sort".** The app must not call this wrong output. The question is about the limit: "Sorting gives the same 2 values. How many readings does it have to store?" It then explains that the task asks for less space.

- **Phone:** one stage per screen. The stack of folded decisions grows at the top, one line each.
- **Keyboard:** number keys pick, and focus moves to the next stage.

## 3. What not to copy, and why

Borrow the idea and draw everything again. Never copy another app's artwork, characters, layouts, problem stories, wording or code. Facet's repo is public. Screenshots from this study are not in it.

| Do not copy | Seen in | Why |
| --- | --- | --- |
| A verdict with no reason | Codelet. Duolingo math shows only the right answer | In a review of 40 studies, explanations had an average effect of 0.49. Right-or-wrong alone had 0.05 ([Van der Kleij and others, 2015](https://doi.org/10.3102/0034654314564881), abstract only). Two of Codelet's 14 reviewers ask for reasons |
| One message for every mistake | OpenDSA | Three different wrong ideas get the same words, so the learner cannot tell which one they hold |
| Checking only at the end | OpenDSA's search tree exercise | One early slip gave 3 out of 10, and nothing marked where it happened |
| Instant retry among three options | Codelet | The third try is free, so elimination works |
| A clock on a reading question | A draining bar in Beatcode's Radar looks like one, not confirmed | In a study of 211 adults, timed practice raised stress and did not improve accuracy ([Jazbutis and others, 2023](https://www.yorku.ca/ncepeda/publications/JWRM2023.pdf)) |
| Losing lives for mistakes | Duolingo's hearts | Facet teaches through mistakes, so a mistake must not cost anything. Duolingo itself says hearts were not the best support for learning |
| Paid or earned streak repair, and app locks | Beatcode | They buy a visit. They do not test what was learned |
| Leaderboards and trophies | Beatcode | They reward volume. In one course study, motivation fell over time |
| An account wall after the work is done | Codelet before 1.9.0 | Six of its 14 reviews complain about accounts or sign-in |
| One option per swipe | Codelet | The learner has to compare options, and can see only one |
| Two defensible answers | Codelet's older palindrome screen offers both `n/2` and `n` | They are the same growth rate. Facet's content review already guards against this |
| A live AI tutor in place of written reasons | Brilliant | It is the most common teaching complaint in 200 recent reviews. Facet also has to work offline |
| A red border and nothing else | Execute Program | A real misconception gets no words. The signal also depends on color |
| A pop-up alert for a mistake | OpenDSA | It covers the board at the moment the learner needs to see it |
| A clock that runs while a mistake is corrected | Drops | It punishes reading |
| Moving on by itself after a wrong answer | Drops | Two seconds is enough for a picture and a word. It is too short for a reason about code |
| Animation that plays by itself | Beatcode's advert | Reviews find that what the learner does matters more than what the picture shows |

### Habit tricks and learning help are different things

| Brings people back | Helps them learn |
| --- | --- |
| Streaks, reminders and widgets | Making the decision before the answer appears |
| Points, trophies and leaderboards | A reason written for the exact mistake |
| Locking other apps | The same idea again on a new input, days later |
| Collecting cards | Naming the method for an unfamiliar problem |
| Sounds and celebration | Help that fades as the learner improves |

A habit trick can still help, because more practice can teach more. Judge it by return visits, and judge the lesson by the transfer check in section 4.

**A gap in the research.** No study of Facet's exact loop was found: a wrong answer followed by one automatic question about its cause. The closest support is for refuting a misconception by name, g = 0.41 over 44 comparisons ([Schroeder and Kucera, 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC8784251/)). Those studies used science texts, not code. The prototypes should test the rule and not assume that it works.

## 4. Scoring guide for the three prototypes

The three prototypes are guided reasoning, quick and tactile, and mastery map. Score what a learner does and says on screen. Score only what is built.

### Keep the comparison fair

- Every prototype teaches the same skill: move two pointers inward on a sorted list to find a pair that adds up to a target.
- Every prototype uses the wrong answers and follow-up questions already written in `content/decks/pointer-scans.yaml` for `too-large-sum`. New wording is allowed only where the interaction needs it.
- Each prototype gets its own input, so an answer from one cannot help in the next. The three inputs below need the same moves (right, left, right) and stop at the fourth sum. In all three, checking every pair from the left takes 7 sums.

| Prototype | List | Target | Sums, in order | Pair found |
| --- | --- | --- | --- | --- |
| Guided reasoning | `[7, 9, 11, 15, 16, 21]` | 24 | 28, 23, 25, 24 | indices 1 and 3 |
| Quick and tactile | `[3, 8, 14, 18, 19, 28]` | 26 | 31, 22, 27, 26 | indices 1 and 3 |
| Mastery map | `[2, 7, 9, 12, 16, 22]` | 19 | 24, 18, 23, 19 | indices 1 and 3 |

- Use one new input for the transfer check at the end of each. These three need the moves left, right, left, so repeating the taught moves fails.

| Prototype | Transfer list | Target | Sums, in order |
| --- | --- | --- | --- |
| Guided reasoning | `[6, 8, 10, 11, 19, 22]` | 29 | 28, 30, 27, 29 |
| Quick and tactile | `[4, 12, 17, 20, 21, 29]` | 38 | 33, 41, 33, 38 |
| Mastery map | `[5, 9, 11, 14, 16, 20]` | 27 | 25, 29, 25, 27 |

### Gates: pass or fail

A prototype that fails a gate is not ranked until the gate is fixed.

| Gate | How to check it |
| --- | --- |
| G1. A wrong answer leads to a question about the misconception | Make the three wrong choices of `too-large-sum`. Each one must open a different question. An explanation alone fails. So does a question whose answer is already on screen. |
| G2. The content is right | Run every value and every line of code shown in Python. |
| G3. Keyboard only | Finish the lesson, including one wrong answer, without a pointer. Focus is always visible. |
| G4. One thumb on a phone | Finish at 390x844. Every target is at least 44x44 px. Every drag has a tap alternative. Feedback never covers the board. |
| G5. Landscape | Turn to 844x390 in the middle of a question. The answer in progress stays, and the board and its controls are both visible. |
| G6. Reduced motion and screen reader | With `prefers-reduced-motion`, no meaning is lost. Each move is announced as text. |
| G7. One source of truth | Nothing new is stored for schedule or mastery. Both can be derived from the attempt log. |

### Scores: 0 to 4, times the weight

| Criterion | Weight | 0 | 2 | 4 |
| --- | --- | --- | --- | --- |
| C1. The learner does the reasoning | 6 | The learner reads, then recognizes an option | About half of the decisions are made on the board | Every decision is a move or a prediction made before the app reveals anything |
| C2. A mistake teaches | 6 | The app says wrong and shows the answer | The learner sees why the move fails, then answers a question about it | The learner also repairs the original move, on the same board, with no answer shown first |
| C3. The skill transfers | 5 | The learner fails the transfer input | The learner solves it with a hint or one mistake | The learner solves it unaided and says why each skipped pair was safe to skip |
| C4. The first move is obvious | 3 | The learner asks what to do | The learner reads instructions, then acts correctly | The first correct action comes within 10 seconds, with no instructions read |
| C5. The pace holds | 2 | The learner waits on animations or taps to dismiss | Some dead taps | Every tap is a decision, or moves on from something worth reading |
| C6. The learner knows what is next and why | 1 | The end screen gives a score only | It names the next lesson | It names the idea that was missed and offers the next step for it |
| C7. The format fits the decks | 2 | Each question needs custom code | One new schema format, with new fields for each question | Existing deck fields drive it, or one format covers many paths |

The highest total is 100. The weights are a judgment: learning criteria (C1 to C3) hold 68 points, because a prototype can feel good and teach little.

### Numbers to record in each session

| Measure | How |
| --- | --- |
| Seconds to the first correct action | From the moment the board appears |
| Decisions per minute | Count a tap only if it could have been wrong |
| Dead taps | Taps that cannot be wrong, such as Continue |
| Words read before the first decision | Count the visible words |
| Share of screen time that is animation the learner must wait for | From a screen recording |
| Transfer result | Right unaided, right with help, or wrong |
| Next-day result | The same skill on a fourth input, at least one day later, with no hint |

### How to run it

1. Play each prototype for 10 minutes on a phone, then for 5 minutes with a keyboard on a desktop.
2. In each prototype, make the first two moves correctly. At the third sum, which is too large, move the left pointer on purpose. That mistake loses the pair on all three inputs. A wrong first or second move still finds the pair, so it would hide the mistake.
3. Do the transfer input before scoring anything.
4. Score all seven criteria before opening the next prototype.
5. Repeat the transfer check the next day. If its result disagrees with C3, change C3.

Play order affects the result, because the second prototype teaches a learner who has met the idea. With one tester, treat a gap under 10 points as a tie. With three testers, give each one a different order: guided, tactile, map. Then tactile, map, guided. Then map, guided, tactile.

### How to decide

- Rank only prototypes that pass every gate.
- On a tie, prefer the higher C3, then the higher C2.
- The mastery map mostly shapes what happens between lessons. If it scores low on C1 but high on C6, it belongs around the winning lesson format and does not compete with it.
- Record the single best moment of each prototype. The final design may combine them.

## 5. Each product, move by move

These are the notes behind the ranking. Claims are **Seen** unless they carry another label.

### 5.1 Beatcode

**One lesson, in order.** Kyle's screenshots come from two lessons. The percentages are measured from the progress bar in each screenshot.

| Point in the lesson | Lesson | What the learner does |
| --- | --- | --- |
| Before 64% | Both | Not seen. The introduction says that the learner makes the moves on a board |
| 64% | Two pointers | Returns to the first puzzle, now in Python. Index numbers appear above the values, and the text maps the story to the names in the code |
| 67% | Sliding window | "Run the code": taps the block of code that runs next, while the window, markers and variables follow |
| 80% | Sliding window | "Fill in the code": places three of six pieces into a new, related function, then presses Check |
| 87% to 93% | Sliding window | "Spot the pattern": taps three clues in a new problem, then reads why each clue points to the pattern |

In these two lessons, the first Python screens we have are about two thirds of the way through.

| Question | Finding |
| --- | --- |
| What the learner touches | Labelled move buttons, blocks of code, code pieces, phrases in a problem. No drag was seen |
| What the screen does | In the promotional video, the marker slides in about a third of a second. The sum changes only after it lands, and the value left behind is struck out |
| New ideas | By hand first, then in code. The listing says the obvious slow way comes first (**Maker**) |
| Code and data | A window drawn around the letters, a dashed outline on the next letter, variables as small labels, and lit lines for the block that ran |
| Hints | Two steps on one button (**Maker**). The second names the move and rings its button |
| After a mistake | The app promises to show why a move is wrong. **That screen was not found**, and no source mentions a question after it |
| Difficulty | Guided, then your turn with new numbers, then a twist in the code step |
| How a lesson ends | With a new problem in words. The final screen was not found |
| What makes it intuitive | The learner solves the puzzle before seeing code for it. One color joins the marker, the tile and the number in the sum |
| What frustrates people | No reviews exist, so nothing is reported. In Kyle's screenshot, feedback covers the last lines of the code |

### 5.2 Codelet

**One question, in order.** The learner picks a question from a list. They swipe through three approaches in plain words and select one. They do the same with three pieces of code. They name the time and space cost with the code in view. The results screen shows a score, the tries for each step, and the right answers.

| Question | Finding |
| --- | --- |
| What the learner touches | Swipe cards, a select bar, and rows of three costs. No typing and no board |
| What the screen does | A chosen card gets an outline. A cost gets a tick or a cross in place, and a wrong one stays marked |
| New ideas | Not taught on any screen we saw |
| Code and data | Code is a still block. Data is text. Nothing moves |
| Hints | None seen |
| After a mistake | The learner tries again on the same screen. No reason appears |
| Difficulty | Three labels on questions. Inside one question: words, then code, then cost |
| How a lesson ends | A score, the tries for each step, and Done |
| What makes it intuitive | The order matches how an interview answer is built. Each choice is carried to the next step |
| What frustrates people | Of 14 written reviews: accounts and sign-in (6), too few questions (5), no reason for a wrong answer (2). All predate version 1.9.0, whose notes say that no account is needed (**Reported**) |

### 5.3 Duolingo

Played on the web without an account.

| Question | Finding |
| --- | --- |
| What the learner touches | Answer tiles, and in math, number and operator tiles that build an equation in a box |
| What the screen does | One question fills the screen. A bar at the bottom holds Check, which is grey until there is an answer. It turns green or red, and the button becomes Continue |
| New ideas | Chess lessons go from a guided move to an open goal (**Maker**) |
| After a mistake | In math, the bar shows the right answer and no reason. In chess, a missed chance from the learner's own game becomes an exercise (**Maker**) |
| What frustrates people | Hearts took one life for each mistake. Duolingo has written that this was not the best way to support learning (**Maker**) |

### 5.4 Drops

Lesson behavior comes from recordings five to seven years old. The store screenshots from 2026 still show the same games.

| Question | Finding |
| --- | --- |
| What the learner touches | Drags a word to a picture, drags tiles into a slot, draws a path through letters, traces a letter |
| What the screen does | A tick or a cross in the middle, then the correct pair, then the next item. No Continue button in the minute we saw |
| New ideas | The word alone, then its picture about a second later, then a test within seconds. No translation |
| Code and data | Drops has no code |
| Hints | A drawn hand on the first use of a gesture. Arrows appear if the learner waits |
| After a mistake | The correct pair shows. The same word returns at once, with the pictures moved and one replaced. No reason is given |
| Difficulty | Two pictures, then four, then build the word. One word went through all three in about 45 seconds |
| How a lesson ends | On a clock: five minutes, then a wait of about ten hours (**Reported**) |
| What makes it intuitive | One item in the middle and its possible places around it. The movement is the answer |
| What frustrates people | The timer, in two reviews. Unclear pictures, in one. The clock also runs while a mistake is being corrected |

### 5.5 Brilliant

Coding lessons were seen only in the maker's own recordings.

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

### 5.6 Execute Program

| Question | Finding |
| --- | --- |
| What the learner touches | One text box for a predicted result, and Enter |
| What the screen does | A right answer turns into the result with a tick. The next step appears below, and focus is already on it |
| New ideas | One to three short sentences, then code. The median text step is 23 to 35 words |
| Code and data | Only the final printed value. No pictures |
| Hints | Locked until one wrong try. On the day of the study, the hint service was not working |
| After a mistake | A missing quote or bracket gets its own message. A real misconception gets a red border and no words |
| Difficulty | An easy case, a surprising twin, then a harder twin |
| How a lesson ends | A form that asks for an email address |
| What makes it intuitive | One thing at a time, one key, and the history stays on the page |
| What frustrates people | One paying user was stuck on a step with no way past it, and cancelled (**Reported**). Typing brackets on a phone is likely to be slow (**Proposal**, not tested) |

### 5.7 OpenDSA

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
| What frustrates people | A browser alert covers the page for every mistake. Cells and nodes cannot be reached by keyboard. On an emulated phone the cells shrink to about 12 px |

Its measured results are positive but thin. One comparison of 55 and 57 students gave means of 70 and 75, which was not a significant difference ([Hall and others, 2013](https://peer.asee.org/evaluating-online-tutorials-for-data-structures-and-algorithms-courses), **Reported**).

## 6. What is still unknown

| ID | Gap | How to close it |
| --- | --- | --- |
| U1 | What Beatcode shows after a wrong move | One screenshot or recording of a deliberate mistake on a board, one in "Run the code", and one in "Fill in the code" |
| U2 | The first two thirds of a Beatcode lesson, and its last screen | A screen recording of one whole lesson |
| U3 | Whether Codelet 1.9.0 now explains a wrong pick | One question played with mistakes on purpose |
| U4 | Whether Facet's rule teaches better than an explanation alone | No study of this exact loop was found. The transfer check in section 4 is a first test |
