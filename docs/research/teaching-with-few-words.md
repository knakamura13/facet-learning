# Teaching with few words

A lesson can teach a rule with few words if the board does the explaining and the finish does not count as proof. Let the player act first. Make the wrong idea fail where they can see it. Say the rule once, in one line, after they have seen it work. Then count only a clean run on a new board where the old moves fail.

This answers both complaints about the first prototypes: the guided one was wordy, and in the tactile one the answer felt stumbled into. The fix for stumbling is a better second and third board, not more text on the first.

The guided prototype opens with about 62 words and the first tactile one with about 19 (**Seen**, our count at phone size, without numerals or the pointer names). Start the next one near 20 and add proof.

Studied on 24 December 2026. The labels **Seen**, **Maker**, **Reported** and **Proposal** are defined in the [lesson interaction study](lesson-interaction-study.md).

Every Facet moment is a **Proposal**, with values checked in Python. In move lists, `l` and `r` name the pointer that moves in.

## The seven strongest moves, ranked

The order is our judgment of how well each move stops a lucky finish in few words. Where a move extends a pattern in the lesson interaction study, it says so.

### 1. Count a clean run on a new board, not the finish

Extends patterns P4 and P11.

**What happens.** The player can finish any board by trying things. Only a new board with no wrong moves counts.

- Portal's makers saw players stumble through the opening, and later lessons suffered. They designed a room so that wandering nearly always hits a dead end ([commentary](https://theportalwiki.com/wiki/Portal_developer_commentary), **Maker**).
- The designer of Patrick's Parabox often allows a lucky pass if the next puzzles need the same idea. He calls this imperfect ([interview](https://gamedeveloper.com/design/patrick-s-parabox-), **Maker**).
- In Khan Academy's guessing game we made three sensible guesses, clicked numbers in order, and won on guess 24. The page says 9 is enough. The win message did not mention it ([game](https://www.khanacademy.org/computing/computer-science/algorithms/intro-to-algorithms/a/a-guessing-game), **Seen**).

**Why it teaches.** The first win stays fun. The next board separates "found it" from "knew it".

**How it can fail.** Short boards fall to luck. A coin flip clears a three-move board 1 time in 8. The earlier study's main boards have three moves, so one clean run there proves little.

**Facet moment: choose which end moves (pair sum on a sorted list).** Use `[3, 7, 8, 10, 14, 18, 19]`, target 15. The right moves are `r r r l r`. Coin flips find the pair 16% of the time, but play it clean only 3% of the time. A messy win says "Found it. Now with no wrong moves." and deals a new row.

### 2. Keep the board, change one thing

Extends pattern P4.

**What happens.** The board returns with one difference, and the old moves fail.

- Heroes of Sokoban repeats one crate room with three heroes: one pushes crates, one drags them, one swaps places with them. Captions run three to six words ([game](https://www.puzzlescript.net/play.html?p=6860122), **Seen**, selected rooms).
- Baba Is You has variant levels that disable the last trick ([designer](https://www.gamedeveloper.com/design/designing-i-baba-is-you-i-s-delightfully-innovative-rule-writing-system), **Maker**).
- Across 57 experiments, comparing cases beat other study methods, d = 0.50. It worked better when the principle came afterwards ([Alfieri 2013](https://eric.ed.gov/?id=EJ1000186), **Reported**).

**Why it teaches.** Only one thing changed, so it must be the cause.

**How it can fail.** The player misses the change. Light up the changed part and nothing else.

**Facet moment: decide which side retains an equal value (binary search).** Show `[2, 4, 4, 4, 7, 9]`. First, find the first 4, at index 1. Then find the spot after the last 4, at index 4. The habit "on a match, go left" now walks away from the answer. Caption: "Same row. Other edge."

### 3. Let the player commit a rule, then show the input that breaks it

**What happens.** The player picks a rule, not a move. The app runs it on several inputs and shows the first one that fails.

- Regex Golf tests your rule on 42 words and names the first failure in about six words ([game](https://alf.nu/RegexGolf), **Seen**).
- NandGame shows one failing row: the input, your output and the expected output ([game](https://nandgame.com/), **Seen**, empty circuit only).
- 7 Billion Humans runs a working solution on 25 more cases ([Wikipedia](https://en.wikipedia.org/wiki/7_Billion_Humans), **Reported**).

**Why it teaches.** The failing input is the explanation, fitted to the player's own rule.

**How it can fail.** With two cards, a player tries both. Count only the first commit. Pick the inputs by hand: one Regex Golf level accepts a looser rule than it seems to teach (**Seen**).

**Facet moment: trace a sum with nonnegative values (sliding window).** Find the shortest window with a sum of at least 7. The player picks "shrink once" or "shrink while the sum is still enough". Both give 2 on `[3, 4, 2, 6]`. Then `[1, 1, 1, 1, 7]` loads, and the only text is "Yours: 5. Shortest: 1."

Do not build this on the longest window under a limit. Both rules returned the same length there on 100,000 random lists.

### 4. Carry out the wrong move and mark what it lost

**What happens.** The board obeys the wrong move, then points at the damage (extends pattern P2).

- In Super Mario Bros, the first mushroom looks like an enemy, so players avoid it. The level sends it back, so they touch it and grow. The belief fails with no words, though nothing is lost ([Iwata Asks](https://www.nintendo.com/en-gb/Iwata-Asks/Iwata-Asks-New-Super-Mario-Bros-Wii/Volume-1/4-Letting-Everyone-Know-It-Was-A-Good-Mushroom/4-Letting-Everyone-Know-It-Was-A-Good-Mushroom-210863.html), **Maker**).
- Euclidea is the case to avoid. Its brief warns that close guesses do not count, but our near-miss triangle got no response at all ([first task](https://www.euclidea.xyz/en/game/packs/Alpha/level/TEquilateral), **Seen**).
- The evidence that explanations beat a bare right or wrong is in section 3 of the lesson interaction study.

**Why it teaches.** The player sees what the belief costs.

**How it can fail.** Free undo turns wrong moves into free information. Students who worked a tutor's feedback for answers scored lower ([Baker 2004](https://doi.org/10.1145/985692.985741), **Reported**, a correlation). Keep undo, but record the first move.

**Facet moment: match a closer (stack matching).** Show `([)]`. When `)` arrives, the player taps the opener it closes. If they tap `(`, the board pulls it out from under `[` and the two lines cross. Then ask: "Which opener has to close first?" Always offer "No match", or the buttons give away that one exists.

### 5. Ask what can never be used

Section 2.1 of the earlier study asks why a value was safe to drop, after the scan. Here the claim comes first.

**What happens.** The player claims a value is useless before any pointer moves.

- Khan's game crosses out every number a guess rules out (**Seen**, linked above). The app makes that claim, not the player.
- AlgoMonster asks why half the array can go, with a box for the answer. The question follows a 900-word lesson and can be skipped ([lesson](https://algo.monster/problems/binary_search_intro), **Seen**).

**Why it teaches.** The skill is knowing which pairs are dead. The move only follows from it.

**How it can fail.** One of two ends is a coin flip. Add a second tap for the reason. Use it once per lesson.

**Facet moment: choose which end moves (pair sum).** Show 2, 3, 5, 7, 11, target 9. Ask: "Which end can never be used?" Tapping 11 crosses out all its pairs. Tapping 2 shows 2 and 7, the only answer, thrown away. Then ask: "Which value proves it?" The answer is 2, because even the smallest partner makes 13.

### 6. Say the rule once, after the boards, with a gap in it

Extends pattern P9 from code to the rule.

**What happens.** After the second board, the rule appears as one short sentence. The player fills in the missing word.

- In a study of 36 college students, those who compared cases and then heard the explanation made 44% of the possible predictions a week later. Cases alone gave 17%, and a chapter summary with the explanation gave 15% ([Schwartz and Bransford 1998](https://aaalab.stanford.edu/papers/time_for_telling.pdf), **Reported**).
- Prompting learners to explain helped across 69 results, g = 0.55 ([Bisra 2018](https://eric.ed.gov/?id=EJ1186664), **Reported**).

**Why it teaches.** The line names something the player has already seen.

**How it can fail.** The player tries each tile. Make the wrong tiles match real wrong beliefs. Evidence for gaps over other prompts is weak: two results in Bisra 2018.

**Facet moment: match a closer (stack matching).** After `([])` and `([)]`, show "A closer takes the ___ open bracket." The tiles are "first", "latest" and "nearest matching". The third is the trap, because it accepts `([)]`.

### 7. Give a cue, then take it away

Extends pattern P4.

**What happens.** An early board marks where to look. A later one does not.

- Portal marks early "fling" spots with a pushed-out slab, then drops the cue in its final test chamber (**Maker**, linked above).
- When worked steps were removed one by one, learners learned most about the removed steps ([Renkl 2004](https://eric.ed.gov/?id=EJ732331), **Reported**).

**Why it teaches.** The cue replaces instructions. Removing it shows whether the idea stayed.

**How it can fail.** The cue does the thinking. DragonBox prompts a key step, and a tutoring program beat it on solving equations. The researchers suspect too much help, such as that prompt ([Carnegie Mellon](https://www.cmu.edu/homepage/computing/2014/spring/fun-and-games.shtml), **Reported**).

**Facet moment: discard a sorted half (binary search).** Use `[3, 6, 8, 12, 15, 19, 22, 27, 31, 34, 40, 44, 47, 51, 58]`, target 40. The looks are 27, 44, 34, 40. Board 1 shades what is ruled out. On board 2 the player marks what is out, which also shows whether they drop 27 itself. Board 3 has new values and no shading.

Do not use "four looks" as proof. For this target, random taps on the cards still in play succeed 54% of the time (60% averaged over all 15 values).

## Checklist for prototype builders

Numbers are **Proposals** unless a source is named.

### Words

| Where | Limit |
| --- | --- |
| Before the first move | 25 words, buttons included, numerals and pointer names left out |
| Message during play | 8 words. The designer of Plants vs. Zombies aims for eight on screen, and admits he breaks it ([talk](https://gamedeveloper.com/design/gdc-2012-10-tutorial-tips-from-i-plants-vs-zombies-i-creator-george-fan), **Maker**) |
| Question after a wrong move | 12 words |
| Rule line | 15 words, once, after board 2 |

- [ ] The target and current sum always carry labels.
- [ ] A wrong move still opens a question about the belief (gate G1 in the earlier study).

### Boards

| Board | What it isolates | Pair sum example | Proof? |
| --- | --- | --- | --- |
| 1 | One move and its effect | `[3, 7, 8, 10, 14, 18, 19]`, target 15: `r r r l r` | No |
| 2 | What decides the move | Same row, target 32: `l l l l r` | No. The rule line follows |
| 3 | The rule without cues | `[3, 6, 11, 15, 16, 21, 22, 25]`, target 26: `r l r r l r` | If clean |
| 4 | Memory, after another skill or a day | A new row that passes the tests below | If clean |

- [ ] Proof boards need five or more moves. A coin flip clears one in 32, and two in a row 1 time in 1,024.
- [ ] Always-left, always-right and both alternating patterns fail on every row. Test this in code.
- [ ] The moves for each board fail to find the pair on the next one.
- [ ] A new row changes how often each end moves, not only the order. On rows of one length, the same counts end on the same two cells, whatever the values.
- [ ] A miss on a proof board deals a new row, not a retry. This departs from section 4 of the earlier study, which returns the same board.

### What proves understanding

- [ ] Two clean boards with different move counts. A hint that names the move breaks the run.
- [ ] One question with no board: give the reason, or find an input that breaks a near-right rule.
- [ ] The next-day check in the earlier study.

## What the evidence does not support

All of these findings are **Reported**.

- **"Let them struggle and they will work it out."** Discovery without help lost to direct teaching, d = -0.38. With help it beat other teaching, d = 0.30 ([Alfieri 2011](https://eric.ed.gov/?id=EJ933606)).
- **"Trying first always wins."** It helped on average, g = 0.36 ([Sinha and Kapur 2021](https://eric.ed.gov/?id=EJ1308129)). In two studies of a Python unit it made no difference, then lost ([Bego 2023](https://doi.org/10.1109/fie58773.2023.10343300)).
- **"No words is best."** Short captions with pictures matched or beat a full text. Without the captions, the benefit went away ([Mayer 1996](https://eric.ed.gov/?id=EJ526858)).
- **"Ask why after every step."** In mathematics, explanation prompts lowered the effect of worked examples ([Barbieri 2023](https://eric.ed.gov/?id=EJ1364058)).
- **"Less help suits everyone."** Beginners learned more with more help ([Tetzlaff 2025](https://doi.org/10.1016/j.learninstruc.2025.102142)).
- **"If it feels like learning, it is."** Students in active physics classes learned more but felt they learned less ([Deslauriers 2019](https://doi.org/10.1073/pnas.1821936116)). **Proposal:** judge teaching with a fresh board.

## What is unknown

- A study of three-minute discovery lessons on a phone: not found.
- A test of these moves on algorithm skills: not found.
- A direct test of a clean-run gate, or of a word limit, for this kind of lesson: not found.
- Whether a clean-run gate feels fair, and how often real learners guess. Our odds assume a coin flip.

**Limits.** One tester played early levels in desktop Chrome. Games labelled **Maker** or **Reported** were not played. Most papers were read as abstracts, some through the ERIC or OpenAlex index.
