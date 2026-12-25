import type { Curriculum, CurriculumDrill, CurriculumPath, Disposition } from '#lib/content/curriculum.ts';
import type { Depth } from '#lib/content/depth.ts';
import { compareAttempts } from '#lib/storage/guards.ts';
import { isAnswer, isSkip, type Attempt, type LogEntry } from '#lib/storage/types.ts';
import { daysBetween } from './days';
import { checkpointPassed, curriculumAt } from './depth';
import { examRule, failedToday, PASS_RULE, sittingSize } from './exam';
import { cardKey, countedByQuestion, dueCards, replay, type CountedLog } from './srs';

/**
 * PLACEHOLDER mastery, until curriculum design settles a threshold.
 * Change `skillState`, `pairInOrder`, and the two strings below together.
 *
 * Keep and rewrite drills are the teaching sequence. Exam drills are reserved
 * for checkpoints. Retired drills count toward neither. A drill whose mapping
 * names a `skill` belongs to it. Drills that name none are paired with the
 * path's skills in list order (main line, then each fork); extra drills pile
 * onto the last skill. That positional pairing is not a curriculum decision.
 *
 * A skill with no paired drill stays not started. A skill is mastered while
 * every paired drill's latest counted attempt was right: the first attempt on
 * that question on its most recent day. A miss on any paired drill drops the
 * skill back to practicing, and a later right answer restores it. Nothing is
 * stored: the log is replayed on each read, so every device agrees.
 *
 * A skip ('I know this', #210) is an event in the same log, not an answer. A skill or path the
 * curriculum marks `skippable` and the log skips counts as done for gating, and reads 'Skipped',
 * until an attempt on its own drills is logged after the skip: from then on the attempts decide
 * (`standing`). Starting a skipped primer is the whole undo.
 *
 * The evidence is an attempt the log can count. Today that attempt is a
 * multiple-choice question. A richer lesson (#18) can feed `skillState` once
 * it writes an attempt, or replace the drill list here, without `examGate`
 * learning the lesson format.
 *
 * Decay is by recent miss only. Decay by time alone (a drill left unreviewed
 * far past its interval) is not decided. A skill that leaves the mastered set
 * locks an exam that has not been passed. A passed exam stays passed
 * (`examGate`). Quizzes (#20) are not a node and not a disposition. Keep and rewrite drills
 * are the only evidence that moves a skill.
 */
export const MASTERY_RULE =
	'Placeholder: a keep or rewrite drill counts toward the skill its mapping names, or toward a skill chosen by list order when it names none. A skill is mastered while the latest first-try-of-the-day answer on every paired drill was right, so a later miss drops it back to practicing. Exam and retired drills do not count, and a skill with no paired drill stays not started. A skipped skill counts as mastered until a later answer on its own drills lets the log decide again.';

/**
 * The lock is the gate rule: every skill in `requires` must be mastered,
 * including skills from other paths. Passed is derived from the attempt log by
 * `examPassed` (see `exam.ts`): a full sitting of exam drills on one day with
 * at most one first-try miss, and every kind the checkpoint requires answered
 * right. A passed checkpoint stays passed: the gate only locks an exam that
 * has not been passed.
 */
export const EXAM_RULE = `An exam stays locked until every skill it lists is mastered, including skills from other paths that lead into it. ${PASS_RULE} A path the learner skipped counts as cleared until an answer on its exam says otherwise; an answer on one of its skills brings back only that skill.`;

export type SkillState = 'mastered' | 'practicing' | 'unexplored';
export type ExamState = 'locked' | 'available' | 'passed';

export interface ExamGate {
	state: ExamState;
	/** Unmastered skill ids, in the order the exam lists them. */
	remaining: string[];
}

/**
 * A passed exam stays passed, whatever happens to its skills afterwards (review
 * decay, #19), so work already done is never taken away. An exam not yet passed
 * is locked while any required skill is unmastered, and available once the last
 * of those skills is mastered. The mastered set is recomputed on each read.
 */
export function examGate(requires: readonly string[], mastered: ReadonlySet<string>, passed: boolean): ExamGate {
	if (passed) return { state: 'passed', remaining: [] };
	const remaining = requires.filter((id) => !mastered.has(id));
	if (remaining.length > 0) return { state: 'locked', remaining };
	return { state: 'available', remaining: [] };
}

/** Pairs `items` with `ids` in order. Further items join the last id. */
export function pairInOrder<T>(ids: readonly string[], items: readonly T[]): Map<string, T[]> {
	const paired = new Map<string, T[]>(ids.map((id) => [id, []]));
	if (ids.length === 0) return paired;
	const last = ids.length - 1;
	items.forEach((item, index) => {
		paired.get(ids[Math.min(index, last)]!)!.push(item);
	});
	return paired;
}

export function rollup(states: readonly SkillState[]): SkillState {
	if (states.length === 0 || states.every((state) => state === 'unexplored')) return 'unexplored';
	if (states.every((state) => state === 'mastered')) return 'mastered';
	return 'practicing';
}

export function skillLabel(state: SkillState): string {
	if (state === 'mastered') return 'Mastered';
	if (state === 'practicing') return 'Practicing';
	return 'Not started';
}

export function examLabel(gate: ExamGate): string {
	if (gate.state === 'passed') return 'Passed';
	if (gate.state === 'available') return 'Available';
	const count = gate.remaining.length;
	return `Locked · ${count} still needed`;
}

export function dispositionLabel(disposition: Disposition): string {
	if (disposition === 'keep') return 'Keep';
	if (disposition === 'rewrite') return 'Rewrite';
	if (disposition === 'exam') return 'Exam';
	return 'Retire';
}

interface DrillRef {
	deckId: string;
	questionId: string;
}

/** Placeholder skill state. See `MASTERY_RULE`. */
export function skillState(drills: readonly DrillRef[], attempts: readonly Attempt[] | CountedLog): SkillState {
	if (drills.length === 0) return 'unexplored';
	const counted = countedByQuestion(attempts);
	const latest = drills.map((drill) => counted.get(cardKey(drill.deckId, drill.questionId))?.at(-1));
	if (latest.every((attempt) => attempt?.correct)) return 'mastered';
	if (latest.some((attempt) => attempt !== undefined)) return 'practicing';
	return 'unexplored';
}

/**
 * The exam drills each of a path's checkpoints draws from. A drill that names
 * its checkpoint goes there. The rest are paired by list position, so a path
 * with one checkpoint gives it every unnamed exam drill.
 */
export function examDrills(path: CurriculumPath, drills: readonly CurriculumDrill[]): Map<string, CurriculumDrill[]> {
	const exams = drills.filter((drill) => drill.pathId === path.id && drill.disposition === 'exam');
	const paired = pairInOrder(
		path.checkpoints.map((checkpoint) => checkpoint.id),
		exams.filter((drill) => !drill.checkpointId)
	);
	for (const drill of exams) {
		if (drill.checkpointId) paired.get(drill.checkpointId)?.push(drill);
	}
	return paired;
}

/**
 * The teaching drills a failed sitting sends the learner back to: those of the
 * named skills, or of every skill on the path when none is named.
 */
export function drillsToReview(path: CurriculumPath, drills: readonly CurriculumDrill[], skillIds: readonly string[]): CurriculumDrill[] {
	const bySkill = teachingBySkill(path, drills);
	const wanted = skillIds.length > 0 ? skillIds : path.skills.map((skill) => skill.id);
	return wanted.flatMap((id) => bySkill.get(id) ?? []);
}

/** A path waits until every path in its `after` list is cleared (every checkpoint passed). */
export function pathLocked(path: PathView): boolean {
	return path.after.some((prerequisite) => !prerequisite.cleared);
}

/**
 * The paths a pass of `pathId` could open (#220): those still locked that wait on it. None when it is
 * already cleared, since a path opening after that was opened by something else, such as a sync.
 */
export function pathsAwaiting(view: TreeView, pathId: string): string[] {
	const paths = view.branches.flatMap((branch) => branch.paths);
	const waiting = paths.filter((path) => path.after.some((before) => before.id === pathId));
	if (waiting.some((path) => path.after.find((before) => before.id === pathId)!.cleared)) return [];
	return waiting.filter(pathLocked).map((path) => path.id);
}

/** What a sitting opened: the paths `pathsAwaiting` named before it that are open now. */
export function openedPaths(awaiting: ReadonlySet<string>, view: TreeView): string[] {
	return view.branches
		.flatMap((branch) => branch.paths)
		.filter((path) => awaiting.has(path.id) && !pathLocked(path))
		.map((path) => path.id);
}

/**
 * The skills a set of missed exam drills checks. Empty when any of them does not
 * say, so the review falls back to the whole path instead of guessing.
 */
export function skillsChecked(missed: readonly CurriculumDrill[]): string[] {
	if (missed.length === 0 || missed.some((drill) => !drill.tests || drill.tests.length === 0)) return [];
	return [...new Set(missed.flatMap((drill) => drill.tests ?? []))];
}

/** The keep and rewrite drills of one skill, wherever it sits in the curriculum. Empty for an unknown skill. */
export function drillsOfSkill(curriculum: Curriculum, skillId: string): CurriculumDrill[] {
	for (const branch of curriculum.branches) {
		for (const path of branch.paths) {
			if (path.skills.some((skill) => skill.id === skillId)) return teachingBySkill(path, curriculum.drills).get(skillId) ?? [];
		}
	}
	return [];
}

/**
 * Questions whose latest answer, same-day retries included, was wrong on the first try: a missed
 * skill's '!' (Kyle, 2026-11-30, #207). Scheduling still counts only a day's first answer (srs.ts);
 * this follows the latest one, so a right answer clears the mark at once.
 */
export function missedQuestions(attempts: readonly Attempt[]): Set<string> {
	const latest = new Map<string, Attempt>();
	for (const attempt of [...attempts].sort(compareAttempts)) latest.set(cardKey(attempt.deckId, attempt.questionId), attempt);
	return new Set([...latest].filter(([, attempt]) => !attempt.correct).map(([key]) => key));
}

/**
 * Questions whose latest counted answer, the first of its day, was wrong on a day before `today`:
 * what keeps a skill from being mastered. One put right the same day is no longer missed, yet it is
 * owed from the next day, however far off a 'hard' grade scheduled it.
 */
export function owedQuestions(counted: CountedLog, today: string): Set<string> {
	const owed = [...counted].filter(([, answers]) => !answers.at(-1)!.correct && answers.at(-1)!.day < today);
	return new Set(owed.map(([key]) => key));
}

export interface DrillView {
	questionId: string;
	deckId: string;
	deckTitle: string;
	disposition: Disposition;
	dispositionLabel: string;
}

export interface SkillView {
	id: string;
	title: string;
	/** A skipped skill reads `mastered` here, so gating counts it as done; `skipped` tells it apart. */
	state: SkillState;
	status: string;
	/** The learner skipped it (#210) and no attempt on its drills has come since. */
	skipped: boolean;
	/** A primer the curriculum lets the learner skip. */
	skippable: boolean;
	/** The connector into this skill is lit. */
	lit: boolean;
	/** Paths whose checkpoints are not all passed yet, and which this skill's entrance waits on. */
	lockedBy: readonly { id: string; title: string }[];
	/** Drills of this skill that are due for review today, owed ones included. Zero when `today` is not given. */
	due: number;
	/**
	 * Any of its drills was last answered wrong on the first try (Kyle, 2026-11-30, #207). It clears
	 * as soon as that drill is answered right, even the same day. A missed drill is always in Review
	 * (#217), so `/review?skill=` works on the day of the miss.
	 */
	missed: boolean;
	/** Any of its drills is owed (`owedQuestions`), so only its Review is sure to ask it. False when `today` is not given. */
	owed: boolean;
	/**
	 * Days until Review next holds one of its drills, 0 being today, once its lesson has nothing left
	 * to add: every drill that is not a fresh variant was last answered right, yet the skill is not
	 * mastered. What it still needs comes only in Review. Null while its lesson has a drill to answer,
	 * once it is mastered or skipped, and when `today` is not given.
	 */
	reviewIn: number | null;
	drills: readonly DrillView[];
	decks: readonly { deckId: string; deckTitle: string }[];
}

export interface PrerequisiteView {
	id: string;
	title: string;
	branchTitle: string;
	/** The prerequisite path sits in another branch. */
	cross: boolean;
	/** The last main skill of that path is mastered. */
	mastered: boolean;
	/** Every checkpoint of that path is passed, which is what opens the paths after it. */
	cleared: boolean;
}

export interface CheckpointView {
	id: string;
	title: string;
	summary: string;
	/** A skipped checkpoint reads `passed` here, so the paths after it unlock; `skipped` tells it apart. */
	state: ExamState;
	status: string;
	/** Its path was skipped (#210) and no attempt on its exam drills has come since. */
	skipped: boolean;
	lit: boolean;
	/** Items in one sitting at this level: fewer than `EXAM_SIZE` when the level's pool is smaller. */
	sitting: number;
	/** What passing takes at this level, in one line for the learner. */
	rule: string;
	/** The skills it still waits on, in requirement order, each with its `SkillView.reviewIn`. */
	remaining: readonly { id: string; title: string; pathTitle: string; branchTitle: string; reviewIn: number | null }[];
	drills: readonly DrillView[];
	/**
	 * Today's sitting, begun and not passed (left partway counts, #218), so a retake counts only
	 * tomorrow. Needs `today`. With it,
	 * `retest` lists the path's skills its first-try misses test: every skill of the path when
	 * the missed drills name none (`skillsChecked`).
	 */
	failedToday: boolean;
	retest: readonly string[];
}

export interface ForkView {
	id: string;
	title: string;
	skills: readonly SkillView[];
}

export interface PathView {
	id: string;
	title: string;
	summary: string;
	/** The whole path may be skipped. */
	skippable: boolean;
	/** Every skill and checkpoint is skipped (#210): the path node shows the outlined check. */
	skipped: boolean;
	after: readonly PrerequisiteView[];
	afterNote?: string;
	main: readonly SkillView[];
	forks: readonly ForkView[];
	checkpoints: readonly CheckpointView[];
}

export interface BranchView {
	id: string;
	title: string;
	summary: string;
	state: SkillState;
	status: string;
	paths: readonly PathView[];
}

export interface TreeView {
	state: SkillState;
	status: string;
	branches: readonly BranchView[];
}

/**
 * A path's teaching drills grouped by skill. A drill that names its skill goes
 * there. The rest are paired by position, as `pairInOrder` does, counting only
 * the drills that name no skill.
 */
export function teachingBySkill(path: CurriculumPath, drills: readonly CurriculumDrill[]): Map<string, CurriculumDrill[]> {
	const teaching = drills.filter(
		(drill) => drill.pathId === path.id && (drill.disposition === 'keep' || drill.disposition === 'rewrite')
	);
	const paired = pairInOrder(
		path.skills.map((skill) => skill.id),
		teaching.filter((drill) => !drill.skillId)
	);
	for (const drill of teaching) {
		if (drill.skillId) paired.get(drill.skillId)?.push(drill);
	}
	return paired;
}

/** The latest time each skill or path was skipped, by `skill:<id>` or `path:<id>`. */
function skipTimes(log: readonly LogEntry[]): Map<string, string> {
	const times = new Map<string, string>();
	for (const entry of log) {
		if (!isSkip(entry)) continue;
		const key = `${entry.skip.kind}:${entry.skip.id}`;
		const held = times.get(key);
		if (held === undefined || entry.at > held) times.set(key, entry.at);
	}
	return times;
}

const laterOf = (a: string | undefined, b: string | undefined) => (a !== undefined && b !== undefined ? (a > b ? a : b) : (a ?? b));

/**
 * Whether a skip made at `skippedAt` still stands for the material `drills`: it does until an
 * attempt on one of them is logged later. Order of arrival never matters, only each event's own
 * `at`, so every device reaches the same answer from the same log.
 */
function standing(skippedAt: string | undefined, drills: readonly DrillRef[], attempts: readonly Attempt[]): boolean {
	if (skippedAt === undefined) return false;
	const keys = new Set(drills.map((drill) => cardKey(drill.deckId, drill.questionId)));
	return !attempts.some((attempt) => attempt.at > skippedAt && keys.has(cardKey(attempt.deckId, attempt.questionId)));
}

function toDrillView(drill: CurriculumDrill, deckTitles: ReadonlyMap<string, string>): DrillView {
	return {
		questionId: drill.questionId,
		deckId: drill.deckId,
		deckTitle: deckTitles.get(drill.deckId) ?? drill.deckId,
		disposition: drill.disposition,
		dispositionLabel: dispositionLabel(drill.disposition)
	};
}

/**
 * The tree as the screen shows it at a depth `level` (#155): skill states from
 * the placeholder rule over the drills visible at that level, and each
 * checkpoint's gate from `examGate`. `full` is the unfiltered curriculum: the
 * level's view comes from `curriculumAt`, and a checkpoint passed at any level
 * counts as passed (`checkpointPassed`). `log` is the whole attempt log: its skips
 * lift a skippable skill or path until an attempt overrides them (`standing`).
 */
export function projectCurriculum(
	full: Curriculum,
	log: readonly LogEntry[],
	level: Depth,
	deckTitles: ReadonlyMap<string, string> = new Map(),
	today?: string
): TreeView {
	const attempts = log.filter(isAnswer);
	const skipped = skipTimes(log);
	const curriculum = curriculumAt(full, level);
	const cards = replay([...attempts].sort(compareAttempts));
	const missedKeys = missedQuestions(attempts);
	// Grouped once here: every skill and checkpoint below reads it, and each would otherwise sort the whole log.
	const counted = countedByQuestion(attempts);
	const owedKeys = today ? owedQuestions(counted, today) : new Set<string>();
	const dueKeys = new Set(today ? dueCards(cards.values(), today).map((card) => cardKey(card.deckId, card.questionId)) : []);
	for (const key of owedKeys) dueKeys.add(key);
	const todays = attempts.filter((attempt) => attempt.day === today);
	const skillMeta = new Map<string, { title: string; pathTitle: string; branchTitle: string; pathId: string; after: readonly string[] }>();
	for (const branch of curriculum.branches) {
		for (const path of branch.paths) {
			for (const skill of path.skills) {
				skillMeta.set(skill.id, { title: skill.title, pathTitle: path.title, branchTitle: branch.title, pathId: path.id, after: skill.after });
			}
		}
	}

	/** `SkillView.reviewIn`, for a skill that is neither mastered nor skipped. */
	function reviewIn(drills: readonly CurriculumDrill[]): number | null {
		const keyOf = (drill: CurriculumDrill) => cardKey(drill.deckId, drill.questionId);
		const lesson = drills.filter((drill) => !drill.variant).map(keyOf);
		if (!today || lesson.length === 0 || !lesson.every((key) => counted.has(key) && !missedKeys.has(key))) return null;
		const answered = drills.map(keyOf).filter((key) => counted.has(key));
		if (answered.some((key) => missedKeys.has(key) || dueKeys.has(key))) return 0;
		// A miss put right today is owed from tomorrow, however far off its card is due (`owedQuestions`).
		return Math.min(...answered.map((key) => (counted.get(key)!.at(-1)!.correct ? daysBetween(today, cards.get(key)!.due) : 1)));
	}

	const stateOf = new Map<string, SkillState>();
	const reviewInOf = new Map<string, number | null>();
	const skippedSkills = new Set<string>();
	const skippable = new Set<string>();
	for (const branch of curriculum.branches) {
		for (const path of branch.paths) {
			const paired = teachingBySkill(path, curriculum.drills);
			const pathSkip = path.skippable ? skipped.get(`path:${path.id}`) : undefined;
			for (const skill of path.skills) {
				if (skill.skippable) skippable.add(skill.id);
				const drills = paired.get(skill.id) ?? [];
				const state = skillState(drills, counted);
				// Answers that already master a skill are evidence a skip cannot improve on.
				const skip = laterOf(skill.skippable ? skipped.get(`skill:${skill.id}`) : undefined, pathSkip);
				if (state !== 'mastered' && standing(skip, drills, attempts)) {
					skippedSkills.add(skill.id);
					stateOf.set(skill.id, 'mastered');
				} else {
					stateOf.set(skill.id, state);
					if (state !== 'mastered') reviewInOf.set(skill.id, reviewIn(drills));
				}
			}
		}
	}
	const mastered = new Set([...stateOf].filter(([, state]) => state === 'mastered').map(([id]) => id));

	const passedAt = new Map<string, boolean>();
	const passed = (checkpointId: string) => {
		if (!passedAt.has(checkpointId)) passedAt.set(checkpointId, checkpointPassed(full, checkpointId, counted));
		return passedAt.get(checkpointId)!;
	};

	// A path is cleared when every checkpoint it shows is passed. A checkpoint with no exam drill at
	// this level cannot be sat, so it counts as passed rather than locking the paths after it forever.
	const pathTitles = new Map<string, string>();
	const cleared = new Map<string, boolean>();
	const skippedCheckpoints = new Set<string>();
	for (const branch of curriculum.branches) {
		for (const path of branch.paths) {
			pathTitles.set(path.id, path.title);
			const pools = examDrills(path, curriculum.drills);
			const pathSkip = path.skippable ? skipped.get(`path:${path.id}`) : undefined;
			for (const checkpoint of path.checkpoints) {
				if (!passed(checkpoint.id) && standing(pathSkip, pools.get(checkpoint.id) ?? [], attempts)) skippedCheckpoints.add(checkpoint.id);
			}
			cleared.set(
				path.id,
				path.checkpoints.every(
					(checkpoint) => (pools.get(checkpoint.id) ?? []).length === 0 || passed(checkpoint.id) || skippedCheckpoints.has(checkpoint.id)
				)
			);
		}
	}

	function lockedBy(skillId: string): { id: string; title: string }[] {
		const own = skillMeta.get(skillId);
		const waiting = new Set<string>();
		for (const before of own?.after ?? []) {
			const owner = skillMeta.get(before)?.pathId;
			if (owner && owner !== own?.pathId && !cleared.get(owner)) waiting.add(owner);
		}
		return [...waiting].map((id) => ({ id, title: pathTitles.get(id) ?? id }));
	}

	function skillView(skillId: string, drills: readonly CurriculumDrill[], lit: boolean): SkillView {
		const views = drills.map((drill) => toDrillView(drill, deckTitles));
		const decks: { deckId: string; deckTitle: string }[] = [];
		for (const view of views) {
			if (view.disposition !== 'keep' && view.disposition !== 'rewrite') continue;
			if (decks.some((deck) => deck.deckId === view.deckId)) continue;
			decks.push({ deckId: view.deckId, deckTitle: view.deckTitle });
		}
		const state = stateOf.get(skillId) ?? 'unexplored';
		const wasSkipped = skippedSkills.has(skillId);
		return {
			id: skillId,
			title: skillMeta.get(skillId)?.title ?? skillId,
			state,
			status: wasSkipped ? 'Skipped' : skillLabel(state),
			skipped: wasSkipped,
			skippable: skippable.has(skillId),
			lit,
			lockedBy: lockedBy(skillId),
			due: drills.filter((drill) => dueKeys.has(cardKey(drill.deckId, drill.questionId))).length,
			missed: !wasSkipped && drills.some((drill) => missedKeys.has(cardKey(drill.deckId, drill.questionId))),
			owed: !wasSkipped && drills.some((drill) => owedKeys.has(cardKey(drill.deckId, drill.questionId))),
			reviewIn: reviewInOf.get(skillId) ?? null,
			drills: views,
			decks
		};
	}

	const branches: BranchView[] = curriculum.branches.map((branch) => {
		const paths: PathView[] = branch.paths.map((path) => {
			const paired = teachingBySkill(path, curriculum.drills);
			const examPaired = examDrills(path, curriculum.drills);
			const viewFor = (skill: (typeof path.skills)[number]): SkillView => {
				const parentsMastered = skill.after.length > 0 && skill.after.every((id) => mastered.has(id));
				const started = (stateOf.get(skill.id) ?? 'unexplored') !== 'unexplored';
				return skillView(skill.id, paired.get(skill.id) ?? [], skill.after.length === 0 ? started : parentsMastered);
			};
			const checkpoints: CheckpointView[] = path.checkpoints.map((checkpoint) => {
				const drillViews = (examPaired.get(checkpoint.id) ?? []).map((drill) => toDrillView(drill, deckTitles));
				const wasSkipped = skippedCheckpoints.has(checkpoint.id);
				const gate = examGate(checkpoint.requires, mastered, passed(checkpoint.id) || wasSkipped);
				const pool = examPaired.get(checkpoint.id) ?? [];
				const failed = today && gate.state !== 'passed' ? failedToday(pool, checkpoint.mix, todays, today) : null;
				const ownSkills = path.skills.map((skill) => skill.id);
				const checked = failed ? skillsChecked(failed).filter((id) => ownSkills.includes(id)) : [];
				return {
					failedToday: failed !== null,
					retest: failed ? (checked.length > 0 ? checked : ownSkills) : [],
					id: checkpoint.id,
					title: checkpoint.title,
					summary: checkpoint.summary,
					state: gate.state,
					status: wasSkipped ? 'Skipped' : examLabel(gate),
					skipped: wasSkipped,
					lit: gate.state !== 'locked',
					sitting: sittingSize(pool.length),
					rule: examRule(pool.length, checkpoint.mix),
					remaining: gate.remaining.map((id) => {
						const meta = skillMeta.get(id);
						return {
							id,
							title: meta?.title ?? id,
							pathTitle: meta?.pathTitle ?? '',
							branchTitle: meta?.branchTitle ?? '',
							reviewIn: reviewInOf.get(id) ?? null
						};
					}),
					drills: drillViews
				};
			});
			const mainViews = path.skills.filter((skill) => skill.line === 'main').map(viewFor);
			const forkViews = path.forks.map((fork) => ({
				id: fork.id,
				title: fork.title,
				skills: path.skills.filter((skill) => skill.line === fork.id).map(viewFor)
			}));
			const pathSkills = [...mainViews, ...forkViews.flatMap((fork) => fork.skills)];
			return {
				id: path.id,
				title: path.title,
				summary: path.summary,
				skippable: path.skippable === true,
				skipped: pathSkills.length > 0 && pathSkills.every((skill) => skill.skipped) && checkpoints.every((checkpoint) => checkpoint.skipped),
				after: path.after.map((id) => {
					const prerequisite = curriculum.branches.flatMap((item) => item.paths).find((item) => item.id === id);
					const lastMain = [...(prerequisite?.skills ?? [])].reverse().find((skill) => skill.line === 'main');
					const branchTitle =
						curriculum.branches.find((item) => item.id === prerequisite?.branchId)?.title ?? '';
					return {
						id,
						title: prerequisite?.title ?? id,
						branchTitle,
						cross: prerequisite?.branchId !== path.branchId,
						mastered: lastMain ? mastered.has(lastMain.id) : false,
						cleared: cleared.get(id) ?? false
					};
				}),
				...(path.afterNote ? { afterNote: path.afterNote } : {}),
				main: mainViews,
				forks: forkViews,
				checkpoints
			};
		});
		const states = paths.flatMap((path) => [
			...path.main.map((skill) => skill.state),
			...path.forks.flatMap((fork) => fork.skills.map((skill) => skill.state))
		]);
		const state = rollup(states);
		return { id: branch.id, title: branch.title, summary: branch.summary, state, status: skillLabel(state), paths };
	});

	const state = rollup(branches.map((branch) => branch.state));
	return { state, status: skillLabel(state), branches };
}
