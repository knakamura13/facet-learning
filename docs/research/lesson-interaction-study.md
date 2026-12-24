# Lesson interaction study

The strongest idea in this study is to let the learner run the algorithm on a live board, one checked move at a time. When a move is wrong, the board should carry it out, show where it fails, and then ask about the belief behind it. Beatcode does the first half. None of the apps studied is known to ask that last question, and it is Facet's own rule.

This study is for the three prototype sessions: guided reasoning, quick and tactile, and mastery map. Section 1 ranks 12 patterns. Section 2 rebuilds five Facet questions with the top five. Section 3 lists what to avoid. Section 4 is the scoring guide.

Studied on 23 December 2026.

## How to read the evidence

| Label | Meaning |
| --- | --- |
| **Seen** | We played it, or looked at the screen, screenshot or video frame |
| **Maker** | The maker says so, in a store listing, release note, blog or support page |
| **Reported** | Someone else's account, such as a review or a paper |
| **Proposal** | Our own idea or inference. No source shows it |

A screenshot proves a layout. It does not prove what happens after a tap, so those claims carry **Maker** or "not found".

### Products studied

| Product | What it is | How it was studied |
| --- | --- | --- |
| [Beatcode: Coding Interview](https://apps.apple.com/us/app/beatcode-coding-interview/id6818419048) | iPhone and iPad app by Mark Christian Buot, version 1.2.3. First released on 15 October 2026 | Store screenshots, one promotional video, release notes, support page. **Not played.** No written reviews exist in the ten countries checked |
| [Codelet](https://apps.apple.com/us/app/codelet/id1517315454) | iPhone app by Codelet LLC, version 1.9.0 | Two sets of store screenshots, version history, 14 written reviews, website. **Not played.** There is no web version |
| Duolingo | Web app, with courses in math, chess and languages | Played on the web without an account |
| Drops | Language app built on swipes and drags | Store screenshots and video frames |
| Brilliant | Interactive math and computer science lessons | Free web lessons played without an account |
| Execute Program | Keyboard-driven programming lessons on the web | Free lessons played without an account |
| OpenDSA | Free university exercises where the learner performs an algorithm | Played on the web |

Beatcode is the product meant here because its name, subtitle and lessons are about coding interview patterns. Other things with the same name were ruled out: an Italian software agency, a GitHub project that schedules LeetCode problems, and a problem list inside another site.

## What Facet's lesson loop feels like today

We played the live site signed out, on a phone in portrait and landscape and on a desktop. **Seen**, unless a code path is given.

| ID | Problem | Detail |
| --- | --- | --- |
| F1 | A third of the questions break the core rule | A wrong tap, drag or trace step gets an explanation and then Continue. No question follows (`src/lib/domain/lesson.ts:38-43`). That covers 458 of 1,368 questions |
| F2 | The answer arrives with the verdict | Every format marks the right answer at the moment it says "Not quite". The follow-up then asks about a problem the learner already knows the answer to |
| F3 | The data does not change when the code runs | In a trace that swaps two cells, the strip keeps showing the old values |
| F4 | The learner reads more than they act | 58 to 154 words are on screen before the first decision, with a mean of 93 |
| F5 | The follow-up hides what it asks about | The original question folds into a recap, so the code is one more tap away |
| F6 | Feedback covers the work | On a phone, the feedback panel can cover the answers of a trace step |
| F7 | Motion decorates and does not explain | Transitions take about 150 ms, and none of them shows a value moving |

Two things work well and should survive any prototype. Each wrong option has a follow-up written for that exact mistake. The loop is also quick, with no forced waiting.

## 1. The 12 most useful interaction patterns, ranked

The order weighs three things: how directly the pattern makes the learner reason, how well it carries Facet's follow-up rule, and how strong the evidence is. The order is a judgment.

| Rank | Pattern | Mainly from | Suits prototype |
| --- | --- | --- | --- |
| P1 | Make each move of the algorithm yourself | Beatcode, OpenDSA | Quick and tactile |
| P2 | Let the wrong move play out, then ask about it | Beatcode, with Facet's follow-up | Guided, tactile |
| P3 | Predict, lock, then watch code and data move together | Execute Program, Beatcode | Guided |
| P4 | Guided, then your turn, then alone | Beatcode | Guided |
| P5 | Split one problem into plan, code and cost | Codelet | Guided, map |
| P6 | Pick the pattern for a new problem, from options written as plans | Beatcode | Map |
| P7 | Hint in two steps: where to look, then the move | Beatcode | Guided, tactile |
| P8 | Show what one move rules out | Beatcode | Guided |
| P9 | Feel the slow way first, then compare the counts | Beatcode | Guided |
| P10 | Build the line or the order from pieces | Duolingo, Beatcode | Quick and tactile |
| P11 | Bring a miss back on a new input | Beatcode, Duolingo | Map, tactile |
| P12 | End by naming the kind of thinking that slipped | Codelet | Map |

No source for these patterns documents keyboard use, except Execute Program. The keyboard lines are proposals unless they say otherwise. Every pattern must also work by tap alone, because drags fail for some learners and for keyboard users.

### P1. Make each move of the algorithm yourself

**Where it comes from.** Beatcode shows number tiles, a colored `L` and `R` marker, a live sum, and a button named after the move (**Seen**). A real implementation checks every move (**Maker**). In OpenDSA the learner clicks cells to perform a heap insert, and each click that changes the structure is checked at once (**Seen**).

**How it works.**
1. The board shows the state and the goal.
2. The learner picks the next move from two to four buttons, or taps the cell.
3. The marker moves first. Then the numbers update. Then the values that are out of play dim. Beatcode's promotional video uses this order (**Seen**, in an advert).
4. The next decision starts on the same board.

**Facet topics.** Pointer scans, Variable windows, Exact search, Boundary search, Stack matching, Monotonic stack, Heap operations, Traversal layers, Link rewrites.

**A wrong answer.** The first wrong move is the answer that counts. It selects the follow-up, as a wrong option does today. Group the wrong moves by misconception, so a run of five moves does not need fifteen follow-ups.

**Phone.** The board sits at the top and the move buttons at the bottom. **Keyboard.** Keys 1 to 4 press the move buttons, and each result is announced as text.

### P2. Let the wrong move play out, then ask about it

**Where it comes from.** Beatcode's listing says a wrong move is played out so that the learner sees why it fails (**Maker**). What that looks like was not found, and neither was any question after it. The question is Facet's rule (**Proposal**). OpenDSA shows the opposite: it takes the wrong move back and gives the same message for three different mistakes (**Seen**).

**How it works.**
1. The learner makes a wrong move. The app does not show the right one.
2. The board carries out the wrong move and stops where it fails.
3. The place that fails lights up: a sum that grew, a window that is still invalid, a pair that was missed.
4. The follow-up question opens beside that frozen board.
5. After the follow-up, the board returns to the state before the mistake, and the learner moves again.

**Facet topics.** Every path with a loop and a state, above all Pointer scans, Variable windows, Exact search, Backtracking and Dynamic programming.

**Author's rule: the input must punish the mistake.** On the list in today's `too-large-sum` card, a wrong first move still finds the pair. Playing it out would teach that the mistake is fine. On `[1, 4, 9, 11]` with target 10, both wrong first moves miss `1 + 9`. Run every wrong move in Python before shipping a board.

**A wrong answer.** This pattern is the wrong-answer loop itself. It also gives taps, drags and traces the follow-up that they lack today (F1).

**Phone.** The follow-up opens under the board and never covers it. **Keyboard.** Focus moves to the follow-up, and the consequence is read out first.

### P3. Predict, lock, then watch code and data move together

**Where it comes from.** In Execute Program the learner types what the code returns before seeing it (**Seen**). Beatcode lets the learner tap through Python line by line while the board follows (**Maker**, no screenshot found). In a study of 493 pupils, lessons that began with a prediction beat the usual lessons ([Sentance and others, 2019](https://doi.org/10.1080/08993408.2019.1608781), **Reported**, abstract only). That study tested a whole lesson routine, so it does not isolate the prediction.

**How it works.**
1. The code, the data and the variables are all in view.
2. The learner predicts one result: a value, a count, or where a marker lands.
3. The prediction locks and stays visible.
4. The learner taps to run one line at a time. The line lights up with real values in it, and the data changes in the same moment.
5. The app shows the prediction beside the result.

**Facet topics.** Every step-trace deck. The best first cases are Monotonic stack, Heap operations, Prefix counts, Recursion and the dynamic programming tables.

**A wrong answer.** The run pauses at the first line where the prediction and the truth part. The follow-up asks about that line.

**Phone.** Show only the lines of the loop that is running. **Keyboard.** Right arrow or Space steps forward, and Left arrow steps back. In Execute Program, Enter alone drives the lesson, and focus moves to the next input by itself (**Seen**).

### P4. Guided, then your turn, then alone

**Where it comes from.** Beatcode labels its steps "Guided" and "Your turn". Guided text says exactly what to tap. "Your turn" gives only a goal, with new numbers (**Seen**, in two different lessons). Worked examples helped in a review of 55 math studies, g = 0.48 ([Barbieri and others, 2023](https://link.springer.com/article/10.1007/s10648-023-09745-1), **Reported**, abstract only).

**How it works.**
1. The app makes most of the moves and asks for one.
2. The same board returns with a new input, and the learner makes most of the moves.
3. A third input has no help.
4. A miss goes back one level, on another new input.

**Facet topics.** The first card of every path. It would replace the worked example that is text today.

**A wrong answer.** At level 2 a common mistake is copying the level 1 move. Choose an input where the copied move is wrong, so that the follow-up can ask what changed.

**Phone.** Keep the layout identical across levels, so only the help changes. **Keyboard.** The keys stay the same across levels.

### P5. Split one problem into plan, code and cost

**Where it comes from.** Codelet asks four questions about one problem: the approach in plain words, the code, the time cost and the space cost. The learner's chosen code stays on screen while they name its cost (**Seen**). One reviewer praises this order (**Reported**). Two of 14 reviewers complain that a wrong pick comes with no reason (**Reported**).

**How it works.**
1. The problem and one example appear. The learner picks a plan in words.
2. The plan stays at the top. The learner picks the code that carries it out.
3. The code stays. The learner names the time and space cost.
4. The end shows all the decisions together.

**Facet topics.** Method selection, Bounded heaps, Growth rates, Hidden work, Operation costs, and checkpoints.

**A wrong answer.** The stage already says what kind of mistake it was. Ask the follow-up before the next stage opens. In Codelet the learner can keep trying values, so with three choices the last try is free. Facet should count only the first.

**Phone.** One stage per screen, with the earlier pick folded to one line. **Keyboard.** Number keys pick. After an answer, focus moves to the next stage.

### P6. Pick the pattern for a new problem, from options written as plans

**Where it comes from.** Beatcode's Pattern Radar shows a full problem with its limits. Each option names a pattern and says how it would be used on this problem (**Seen**). Each lesson ends with a question of this kind (**Maker**). Mixing similar kinds of problem helped in a review of 59 studies, g = 0.42, and 0.34 for math ([Brunmair and Richter, 2019](https://www.psychologie.uni-wuerzburg.de/fileadmin/06020400/2019/Brunmair_Richter_in_press__2019_META-ANALYSIS_OF_INTERLEAVED_LEARNING.pdf), **Reported**). No study of algorithm patterns was found.

**How it works.**
1. A short, new problem appears without the name of its topic.
2. The learner taps the words in the problem that decide the method (**Proposal**).
3. The learner picks one of three plans. At least one wrong plan gives the right output but breaks a limit.
4. Feedback uses this problem's own data, then states the cost.

**Facet topics.** Method selection, all checkpoints, and mixed practice between neighbors: two pointers and windows, breadth-first search and Dijkstra, heap and sort, greedy and table.

**A wrong answer.** The follow-up asks which limit the plan breaks, or shows a tiny input that defeats it.

**Phone.** Keep the problem under about 60 words. **Keyboard.** Number keys pick a plan. Tab moves between the phrases that can be tapped.

### P7. Hint in two steps: where to look, then the move

**Where it comes from.** Beatcode's first tap on the bulb shows where to look, and the second shows the move. The learner still has to make it. Hints are counted on screen beside mistakes (**Maker** for the two steps, **Seen** for the second step and the counter). What the first step looks like was not found.

**How it works.**
1. The first press highlights the part of the board that matters, with no words about the answer.
2. The second press names the move and rings its button.
3. The learner presses it.

**Facet topics.** All board questions. The worked example under "Need help?" stays for the first meeting with an idea.

**A wrong answer.** A mistake after a step 1 hint opens the normal follow-up. A step 2 hint gives the answer away, so the attempt must not count as right first try in the review schedule. The attempt log needs a way to say so. That is a decision for Kyle.

**Phone.** One button, 44 px or larger, outside the board. **Keyboard.** `H` for each step, with the hint text announced.

### P8. Show what one move rules out

**Where it comes from.** On iPad, Beatcode draws every pair as a cell in a triangle. One move greys a whole row, and a line of text says how many pairs are gone (**Seen**). The iPhone screenshot does not show this grid. Beatcode also asks why a move is safe (**Maker**).

**How it works.**
1. Every candidate answer is a small cell.
2. A move greys the cells it rules out, all at once.
3. A counter shows how many are left.
4. A question asks why none of the grey cells could be the answer.

**Facet topics.** Pointer scans, Exact search, Boundary search, Rotated search, Feasible limits, Backtracking when pruning.

**A wrong answer.** Ask the learner to tap a cell that the wrong move would have thrown away and that could still win.

**Phone.** Keep it to 10 to 15 cells (5 or 6 values), or show only the count. **Keyboard.** The grid is a picture with a text count. The question under it takes number keys.

### P9. Feel the slow way first, then compare the counts

**Where it comes from.** Beatcode's listing describes trying the obvious way, watching the work pile up, and then seeing the gap at interview scale (**Maker**, screens not found). The screenshot shows a running count of checks (**Seen**).

**How it works.**
1. The learner makes three moves the slow way. A counter rises.
2. The app runs the rest at speed, and the counter keeps going.
3. The learner solves the same input with the pattern.
4. The two counts stand side by side, first for this input and then for a large one.

**Facet topics.** Growth rates, Operation costs, Hidden work, Memoization, Prefix counts, Pointer scans.

**A wrong answer.** Before the large case, ask for a prediction: the input doubles, so what happens to each count? A wrong pick leads to a question about a smaller doubling that the learner can count by hand.

**Phone.** Show two numbers and two bars, not a chart. **Keyboard.** Space makes a move, and Enter lets the app finish.

### P10. Build the line or the order from pieces

**Where it comes from.** In Duolingo's math course the learner puts number and operator tiles into a box to complete an equation (**Seen**). Beatcode has the learner fill in blanks in a code template (**Maker**). In two studies, putting code blocks in order took less time than writing code, with no significant difference in learning ([Ericson and others, 2017](https://doi.org/10.1145/3141880.3141895) and [2018](https://doi.org/10.1145/3230977.3231000), **Reported**, abstracts only). A 2022 review found no study of learning gains on phones.

**How it works.**
1. The code has one gap, or four to seven lines out of order.
2. The learner taps a piece, and it moves to the next free place. A tap on a placed piece returns it.
3. The app runs the finished code on a small input and shows the result.

**Facet topics.** Exact search updates, Traversal layers, Backtracking (choose, recurse, undo), Link rewrites, Union-find.

**A wrong answer.** Each extra piece stands for one misconception, such as `right = mid` in place of `right = mid - 1`. The follow-up uses the input on which that piece fails.

**Phone.** Pieces are full-width rows, at least 44 px high. Tapping is enough. **Keyboard.** Arrow keys move through the pieces, Enter places one and Backspace returns it.

### P11. Bring a miss back on a new input

**Where it comes from.** Missed Radar questions in Beatcode come back until the learner gets them (**Maker**, interval not found). Duolingo's chess course turns a missed chance from the learner's own game into an exercise (**Maker**). Answering from memory helped in a review of 222 classroom studies, g = 0.50 ([Yang and others, 2021](https://doi.org/10.1037/bul0000309), **Reported**, abstract only).

**How it works.**
1. The learner misses, answers the follow-up, and moves on.
2. Two or three questions later, the same idea returns with different values.
3. If it goes well, the spaced review that Facet has today takes over.

**Facet topics.** All. This needs new variants, which issue #41 tracks.

**A wrong answer.** A second miss on the same idea goes to the guided version (P4), not to the same follow-up again.

**Phone and keyboard.** Nothing new. The returning card says that it is a second look, so it does not feel like a bug.

### P12. End by naming the kind of thinking that slipped

**Where it comes from.** Codelet's results show the number of tries for each stage. The profile keeps separate bars for approach, implementation and analysis (**Seen**).

**How it works.**
1. The end screen names the idea that was missed, in words, and not only a score.
2. It offers one next step for that idea.
3. Over time, the tree shows the pattern across topics, for example "plans are strong, costs are weak".

**Facet topics.** All, and above all the mastery map prototype.

**A wrong answer.** The follow-up that opened already names the misconception. The end screen reuses it, and a tap plays that board again on a new input.

**Phone.** One idea and one button above the fold. **Keyboard.** Focus lands on the next step, and Enter starts it. The kind of thinking has to be a tag on the question, because Facet derives progress and never stores it.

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

**Phone.** The board stays at the top. The four buttons form a 2 by 2 grid within reach of the thumb. **Keyboard.** Keys 1 to 4 press the buttons, as they choose options today. Each move is announced, for example: "r moved to index 3, value 7. Sum 8, too small."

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

**Phone.** Two large buttons. No drag is needed. **Keyboard.** Right arrow drops a letter and Enter stops, matching today's arrow keys for pointers.

### 2.3 `trace-pops-per-arrival`, rebuilt with P3 (predict, then watch code and data move together)

**Source:** `content/decks/monotonic-stack.yaml`, question `trace-pops-per-arrival`. `nums = [5, 3, 1, 2, 6, 4, 2, 3]`.

**Today.** The snippet highlights line 5, and the board shows `nums` with one marker named `top`. The stack itself appears only as text in the prompt. After an answer, the marker jumps to its new cell.

**Rebuilt.**

1. The screen shows three things that stay put: the code, the array, and the stack drawn as a column with its open end at the top. The stack holds indices 0, 1 and 3, with their values 5, 3 and 2 beside them.
2. The 6 at index 4 arrives above the stack. The question is: "How many will the 6 pop?" The learner commits to 0, 1, 2, 3 or 4.
3. Only then does the loop run, one tap at a time. Each tap lights the `while` line with the real values, `2 < 6`, then lifts the top entry off and writes `out[3] = 6` in the output row.
4. The learner sees three pops: indices 3, 1 and 0. The `while` line then lights with an empty stack, and index 4 is pushed.
5. The prediction stays on screen beside the count, so the learner can compare the two.

**When the prediction is 1.** The run reaches the learner's number and pauses. One entry is off and the stack shows `[0, 1]`, with 3 on top. The question is: "You predicted that the loop stops here. What does the `while` line test now?" Options: "`3 < 6`, so it pops again", "Nothing, a `while` tests once for each arrival", "`5 < 6`, the bottom of the stack". The first is right. The run then carries on.

**When the prediction is 4.** The run ends at 3 with an empty stack. The question is: "Where was index 2?" The answer is that the 2 at index 3 popped it earlier. The board can step back to show that pop.

**Phone.** In portrait the code collapses to the lines of the loop. The stack sits beside the array, not under it, so nothing scrolls during the run. **Keyboard.** Number keys predict. Right arrow or Space runs one step, and Left arrow goes back.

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

**Phone.** All three boards use the same seven cells in the same place, so only the support changes. **Keyboard.** Arrow keys move between cells and Enter picks one, as in tap-cell today.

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

**Phone.** One stage per screen. The stack of folded decisions grows at the top, one line each. **Keyboard.** Number keys pick, and focus moves to the next stage.

## 3. What not to copy, and why

Borrow the idea and draw everything again. Never copy another app's artwork, characters, layouts, problem stories, wording or code. Facet's repo is public. Screenshots from this study are not in it.

| Do not copy | Seen in | Why |
| --- | --- | --- |
| A verdict with no reason | Codelet. Duolingo math shows only the right answer | In a review of 40 studies, explanations had an average effect of 0.49, and right-or-wrong alone had 0.05 ([Van der Kleij and others, 2015](https://doi.org/10.3102/0034654314564881), abstract only). Two of Codelet's 14 reviewers ask for reasons |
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
| G1. A wrong answer leads to a question about the misconception | Make the three wrong choices of `too-large-sum`. Each one must open a different question. An explanation alone fails. |
| G2. The content is right | Run every value and every line of code shown in Python. |
| G3. Keyboard only | Finish the lesson, including one wrong answer, without a pointer. Focus is always visible. |
| G4. One thumb on a phone | Finish at 390x844. Every target is at least 44x44 px. No step needs a drag that has no tap alternative. |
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
2. In each prototype, make the first two moves correctly. At the third sum, which is too large, move the left pointer on purpose. That mistake loses the pair on all three inputs. A wrong first or second move still finds it, so it hides the mistake.
3. Do the transfer input before scoring anything.
4. Score all seven criteria before opening the next prototype.
5. Repeat the transfer check the next day. If its result disagrees with C3, change C3.

Play order affects the result, because the second prototype teaches a learner who has met the idea. With one tester, treat a gap under 10 points as a tie. With three testers, give each one a different order: guided, tactile, map. Then tactile, map, guided. Then map, guided, tactile.

### How to decide

- Rank only prototypes that pass every gate.
- On a tie, prefer the higher C3, then the higher C2.
- The mastery map mostly shapes what happens between lessons. If it scores low on C1 but high on C6, it belongs around the winning lesson format and does not compete with it.
- Record the single best moment of each prototype. The final design may combine them.
