import type { Curriculum, CurriculumDrill } from '#lib/content/curriculum.ts';
import { DEFAULT_LEVEL, type Depth } from '#lib/content/depth.ts';
import { daysBetween, localDay } from '#lib/domain/days.ts';
import { checkpointPassed, curriculumAt } from '#lib/domain/depth.ts';
import { examDrills, projectCurriculum, skillLabel, teachingBySkill, type SkillState, type TreeView } from '#lib/domain/mastery.ts';
import { cardKey, countedAttempts } from '#lib/domain/srs.ts';
import { readPreferences } from '#lib/preferences/preferences.ts';
import { depthTitle } from '#lib/settings/depthLevels.ts';
import { compareAttempts, readFlag, readLogEntry } from '#lib/storage/guards.ts';
import { KEYS, Repository } from '#lib/storage/repository.ts';
import { isAnswer, isSkip, type Attempt, type Flag, type LogEntry, type QuestionRef } from '#lib/storage/types.ts';

/**
 * The pilot report (#9, milestone 3): what one learner's attempt log says about the mastery, exam
 * and retry rules, day by day. It reads the log the way the app does (`projectCurriculum`, the
 * counted first try of each day), so a rule change shows up here as soon as it ships. Nothing is
 * stored: the report is derived from an export of the learner's own browser storage.
 */

/** What a learner's browser storage holds, as the export snippet copies it. */
export interface PilotExport {
	log: LogEntry[];
	flags: Flag[];
	level: Depth;
	/** Records the storage guards rejected. */
	dropped: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Reads an export: `{ attempts, flags, preferences }` as the snippet copies them, or a bare attempt
 * array. The records are read by the app's own `Repository` over a read-only copy of that storage,
 * so the guards, the one-copy-per-id rule and the open-flag rule are the app's.
 */
export function readExport(raw: unknown): PilotExport {
	const record = Array.isArray(raw) ? { attempts: raw } : isRecord(raw) ? raw : null;
	if (!record || !Array.isArray(record.attempts)) throw new Error('The export has no attempt log: expected an "attempts" array.');
	const flagRecords = Array.isArray(record.flags) ? record.flags : [];
	const stored = new Map<string, string>([
		[KEYS.attempts, JSON.stringify(record.attempts)],
		[KEYS.flags, JSON.stringify(flagRecords)]
	]);
	const repository = new Repository({ getItem: (key) => stored.get(key) ?? null, setItem: () => {} });
	const preferences = readPreferences(record.preferences == null ? null : JSON.stringify(record.preferences));
	return {
		log: repository.log(),
		flags: repository.flags(),
		level: preferences.depth ?? DEFAULT_LEVEL,
		dropped: record.attempts.filter((value) => readLogEntry(value) === null).length + flagRecords.filter((value) => readFlag(value) === null).length
	};
}

export interface DayRow {
	day: string;
	/** Days since the previous day with answers; null on the first. A day with only a skip has no row. */
	gap: number | null;
	answers: number;
	/** The first answer to each question that day, the one the schedule and mastery count. */
	firstTries: number;
	firstTriesRight: number;
	/** First tries on questions never answered before. */
	newQuestions: number;
	/** Fresh variants answered in Review in place of a due question. */
	variants: number;
	examItems: number;
}

export interface SkillRow {
	branch: string;
	path: string;
	skill: string;
	drills: number;
	answered: number;
	firstTries: number;
	misses: number;
	/** Follow-ups answered right after a first-try miss on multiple choice. */
	followUpsRight: number;
	followUps: number;
	firstSeen: string | null;
	/** The first day that ended with the skill mastered by answers; a standing skip does not count. */
	masteredOn: string | null;
	daysToMaster: number | null;
	/**
	 * Days that ended with the skill no longer mastered after an earlier day ended with it mastered by
	 * answers. Not the schedule's `Card.lapses`, which counts misses on one question.
	 */
	slips: number;
	state: string;
}

export interface Sitting {
	day: string;
	items: number;
	misses: number;
	passed: boolean;
}

export interface ExamRow {
	path: string;
	checkpoint: string;
	/**
	 * The first day that ended with the exam available (or passed): the day the app first offered it.
	 * A skipped primer can open it, as in the app. Its own path being skipped does not, since that
	 * marks it passed without offering it.
	 */
	openedOn: string | null;
	sittings: Sitting[];
	passedOn: string | null;
	daysOpenToPass: number | null;
	state: string;
}

export interface MissedRow {
	deckId: string;
	questionId: string;
	/** The skill a lesson drill teaches, or the checkpoint an exam item belongs to. */
	where: string;
	misses: number;
	firstTries: number;
}

export interface PilotReport {
	level: Depth;
	from: string | null;
	to: string | null;
	answers: number;
	skips: number;
	dropped: number;
	days: DayRow[];
	skills: SkillRow[];
	exams: ExamRow[];
	missed: MissedRow[];
	flags: Flag[];
}

/** How many of the most-missed questions the report lists. */
export const MISSED_LIMIT = 10;

const allSkills = (path: TreeView['branches'][number]['paths'][number]) => [...path.main, ...path.forks.flatMap((fork) => fork.skills)];

/**
 * The day a log entry belongs to. An answer carries the learner's day. A skip carries only its time,
 * so it is dated by this computer's clock, which matches the learner's on a pilot run where they are
 * the same person.
 */
const dayOf = (entry: LogEntry) => (isAnswer(entry) ? entry.day : localDay(new Date(entry.at)));

/** The first day in `history` whose snapshot matches, in day order. */
const firstDay = <T extends { day: string }>(history: readonly T[], match: (entry: T) => boolean) => history.find(match)?.day ?? null;

export function pilotReport(full: Curriculum, exported: PilotExport): PilotReport {
	const { level, log, flags, dropped } = exported;
	const curriculum = curriculumAt(full, level);
	const attempts = log.filter(isAnswer).sort(compareAttempts);
	const counted = countedAttempts(attempts);
	const days = [...new Set(attempts.map((attempt) => attempt.day))].sort();

	// The tree at the end of each day, as the app would have shown it that night, including days with
	// only a skip. A skip reads as mastered (or passed) there, so each state keeps whether one is behind it.
	const snapshots = [...new Set(log.map(dayOf))].sort().map((day) => ({ day, view: projectCurriculum(full, log.filter((entry) => dayOf(entry) <= day), level, new Map(), day) }));
	const skillStates = new Map<string, { day: string; state: SkillState; skipped: boolean }[]>();
	const examStates = new Map<string, { day: string; state: string; skipped: boolean }[]>();
	for (const { day, view } of snapshots) {
		for (const path of view.branches.flatMap((branch) => branch.paths)) {
			for (const { id, state, skipped } of allSkills(path)) skillStates.set(id, [...(skillStates.get(id) ?? []), { day, state, skipped }]);
			for (const { id, state, skipped } of path.checkpoints) examStates.set(id, [...(examStates.get(id) ?? []), { day, state, skipped }]);
		}
	}
	const now = snapshots.at(-1)?.view ?? projectCurriculum(full, log, level);

	// Where each drill belongs, for the most-missed list. Lesson drills pair at the learner's level, as
	// `projectCurriculum` pairs them. Exam pools come from the full curriculum, as `checkpointPassed`
	// reads them: a pass at any level counts, so a sitting can hold items this level hides.
	const keysOf = (drills: readonly QuestionRef[]) => new Set(drills.map((drill) => cardKey(drill.deckId, drill.questionId)));
	const whereOf = new Map<string, string>();
	const examVersions = new Map<string, { from?: string; until?: string; keys: Set<string> }[]>();
	const sittable = new Set<string>();
	const examKeys = new Set<string>();
	const teaching = new Map<string, CurriculumDrill[]>();
	for (const path of curriculum.branches.flatMap((branch) => branch.paths)) {
		const titles = new Map(path.skills.map((skill) => [skill.id, skill.title]));
		for (const [skillId, drills] of teachingBySkill(path, curriculum.drills)) {
			teaching.set(skillId, drills);
			for (const drill of drills) whereOf.set(cardKey(drill.deckId, drill.questionId), titles.get(skillId) ?? skillId);
		}
		for (const [checkpointId, drills] of examDrills(path, curriculum.drills)) if (drills.length > 0) sittable.add(checkpointId);
	}
	for (const path of full.branches.flatMap((branch) => branch.paths)) {
		for (const [checkpointId, drills] of examDrills(path, full.drills)) {
			const checkpoint = path.checkpoints.find((one) => one.id === checkpointId);
			// An earlier sitting can hold questions the exam has since dropped.
			const former = (checkpoint?.former ?? []).map(({ from, until, items }) => ({ from, until, keys: keysOf(items) }));
			const versions = [...former, { from: checkpoint?.since, until: undefined, keys: keysOf(drills) }];
			examVersions.set(checkpointId, versions);
			for (const { until, keys } of versions) {
				for (const key of keys) {
					examKeys.add(key);
					// One that moved to another exam is listed under the exam that holds it now.
					if (!until || !whereOf.has(key)) whereOf.set(key, `${checkpoint?.title ?? checkpointId} (exam)`);
				}
			}
		}
	}

	const seen = new Set<string>();
	const dayRows: DayRow[] = days.map((day, index) => {
		const todays = attempts.filter((attempt) => attempt.day === day);
		const firsts = counted.filter((attempt) => attempt.day === day);
		const newQuestions = firsts.filter((attempt) => !seen.has(cardKey(attempt.deckId, attempt.questionId))).length;
		for (const attempt of firsts) seen.add(cardKey(attempt.deckId, attempt.questionId));
		return {
			day,
			gap: index === 0 ? null : daysBetween(days[index - 1]!, day),
			answers: todays.length,
			firstTries: firsts.length,
			firstTriesRight: firsts.filter((attempt) => attempt.correct).length,
			newQuestions,
			variants: todays.filter((attempt) => attempt.reviewOf).length,
			examItems: todays.filter((attempt) => examKeys.has(cardKey(attempt.deckId, attempt.questionId))).length
		};
	});

	const on = (keys: ReadonlySet<string>, list: readonly Attempt[]) => list.filter((attempt) => keys.has(cardKey(attempt.deckId, attempt.questionId)));

	const skills: SkillRow[] = [];
	for (const branch of now.branches) {
		for (const path of branch.paths) {
			for (const skill of allSkills(path)) {
				const keys = keysOf(teaching.get(skill.id) ?? []);
				const tries = on(keys, counted);
				if (tries.length === 0 && !skill.skipped) continue;
				const history = skillStates.get(skill.id) ?? [];
				const earned = (entry: (typeof history)[number]) => entry.state === 'mastered' && !entry.skipped;
				const masteredOn = firstDay(history, earned);
				const firstSeen = tries.map((attempt) => attempt.day).sort()[0] ?? null;
				let slips = 0;
				// A skip after a miss still reads as mastered; the miss is the slip.
				for (let index = 1; index < history.length; index++) {
					if (earned(history[index - 1]!) && !earned(history[index]!)) slips++;
				}
				const missed = tries.filter((attempt) => !attempt.correct);
				const followUps = missed.filter((attempt) => attempt.followUp);
				skills.push({
					branch: branch.title,
					path: path.title,
					skill: skill.title,
					drills: keys.size,
					answered: new Set(tries.map((attempt) => cardKey(attempt.deckId, attempt.questionId))).size,
					firstTries: tries.length,
					misses: missed.length,
					followUpsRight: followUps.filter((attempt) => attempt.followUp!.correct).length,
					followUps: followUps.length,
					firstSeen,
					masteredOn,
					daysToMaster: masteredOn && firstSeen ? daysBetween(firstSeen, masteredOn) : null,
					slips,
					state: skill.skipped ? 'Skipped' : skillLabel(skill.state)
				});
			}
		}
	}

	const exams: ExamRow[] = [];
	for (const path of now.branches.flatMap((branch) => branch.paths)) {
		for (const checkpoint of path.checkpoints) {
			// A checkpoint with no exam item at this level cannot be sat; it counts as passed and says nothing.
			if (!sittable.has(checkpoint.id)) continue;
			const versions = examVersions.get(checkpoint.id) ?? [];
			const tries = on(new Set(versions.flatMap((version) => [...version.keys])), counted);
			// A question can move between exams, so a day with none of the questions this exam had that day is
			// the other exam's sitting.
			const own = (attempt: Attempt) =>
				versions.some(({ from, until, keys }) => (!from || attempt.day >= from) && (!until || attempt.day < until) && keys.has(cardKey(attempt.deckId, attempt.questionId)));
			const sittingDays = [...new Set(tries.filter(own).map((attempt) => attempt.day))].sort();
			const history = examStates.get(checkpoint.id) ?? [];
			const openedOn = firstDay(history, (entry) => entry.state !== 'locked' && !entry.skipped);
			if (sittingDays.length === 0 && !openedOn) continue;
			const sittings = sittingDays.map((day): Sitting => {
				const sitting = tries.filter((attempt) => attempt.day === day);
				return { day, items: sitting.length, misses: sitting.filter((attempt) => !attempt.correct).length, passed: checkpointPassed(full, checkpoint.id, sitting) };
			});
			const passedOn = sittings.find((sitting) => sitting.passed)?.day ?? null;
			exams.push({
				path: path.title,
				checkpoint: checkpoint.title,
				openedOn,
				sittings,
				passedOn,
				daysOpenToPass: passedOn && openedOn ? daysBetween(openedOn, passedOn) : null,
				state: checkpoint.skipped ? 'Skipped' : checkpoint.state === 'passed' ? 'Passed' : checkpoint.state === 'available' ? 'Available' : 'Locked'
			});
		}
	}

	const tally = new Map<string, MissedRow>();
	for (const attempt of counted) {
		const key = cardKey(attempt.deckId, attempt.questionId);
		const row = tally.get(key) ?? { deckId: attempt.deckId, questionId: attempt.questionId, where: whereOf.get(key) ?? 'not on the tree at this level, or no longer in the decks', misses: 0, firstTries: 0 };
		row.firstTries++;
		if (!attempt.correct) row.misses++;
		tally.set(key, row);
	}
	const missed = [...tally.values()]
		.filter((row) => row.misses > 0)
		.sort((a, b) => b.misses - a.misses || b.misses / b.firstTries - a.misses / a.firstTries || cardKey(a.deckId, a.questionId).localeCompare(cardKey(b.deckId, b.questionId)))
		.slice(0, MISSED_LIMIT);

	return {
		level,
		from: days[0] ?? null,
		to: days.at(-1) ?? null,
		answers: attempts.length,
		skips: log.filter(isSkip).length,
		dropped,
		days: dayRows,
		skills,
		exams,
		missed,
		flags: [...flags].sort((a, b) => a.at.localeCompare(b.at))
	};
}

const percent = (part: number, whole: number) => (whole === 0 ? '–' : `${Math.round((part / whole) * 100)}%`);
/** A table cell: one line, with pipes escaped. */
const cell = (value: string | number | null) => (value === null ? '–' : String(value).replace(/\s+/g, ' ').replace(/\|/g, '\\|'));
const table = (head: readonly string[], rows: readonly (readonly (string | number | null)[])[]) =>
	[`| ${head.join(' | ')} |`, `| ${head.map(() => '--').join(' | ')} |`, ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`)].join('\n');

/** The report as Markdown. */
export function renderReport(report: PilotReport): string {
	const firsts = report.days.reduce((sum, day) => sum + day.firstTries, 0);
	const right = report.days.reduce((sum, day) => sum + day.firstTriesRight, 0);
	// Skips, flags and unreadable records can come before the first answer, so every section renders.
	const out: string[] = [
		'# Pilot report',
		'',
		(report.from
			? `${report.from} to ${report.to}, at the ${depthTitle(report.level)} level. ` +
				`${report.answers} answers on ${report.days.length} days, ${percent(right, firsts)} right on the first try. `
			: `No answers yet, at the ${depthTitle(report.level)} level. `) +
			`${report.skips} skips. Every day is read at the level the export holds, so days played at another level are approximate.` +
			(report.dropped > 0 ? ` ${report.dropped} records were unreadable and left out.` : ''),
		'',
		'## Days',
		'',
		report.days.length === 0
			? 'No answers yet.'
			: table(
					['Day', 'Gap', 'Answers', 'First tries', 'Right first try', 'New', 'Variants', 'Exam items'],
					report.days.map((day) => [day.day, day.gap, day.answers, day.firstTries, percent(day.firstTriesRight, day.firstTries), day.newQuestions, day.variants, day.examItems])
				),
		'',
		'## Skills',
		'',
		'A miss is a wrong first try of the day. Days to master counts from the first answer to the end of the first day the skill read mastered by answers (a skip does not count). Slips counts the days that ended with it no longer mastered after that.',
		'',
		report.skills.length === 0
			? 'No skill answered or skipped yet.'
			: table(
			['Path', 'Skill', 'Now', 'Answered', 'First tries', 'Miss rate', 'Follow-ups right', 'First seen', 'Mastered', 'Days', 'Slips'],
			report.skills.map((row) => [
				row.path,
				row.skill,
				row.state,
				`${row.answered}/${row.drills}`,
				row.firstTries,
				percent(row.misses, row.firstTries),
				row.followUps === 0 ? null : `${row.followUpsRight}/${row.followUps}`,
				row.firstSeen,
				row.masteredOn,
				row.daysToMaster,
				row.slips
			])
		),
		'',
		'## Exams',
		'',
		report.exams.length === 0
			? 'No exam has opened yet.'
			: table(
					['Path', 'Checkpoint', 'Now', 'Opened', 'Sittings', 'Passed', 'Days open to pass'],
					report.exams.map((row) => [
						row.path,
						row.checkpoint,
						row.state,
						row.openedOn,
						row.sittings.length === 0 ? null : row.sittings.map((sitting) => `${sitting.day}: ${sitting.items - sitting.misses}/${sitting.items} ${sitting.passed ? 'pass' : 'fail'}`).join('; '),
						row.passedOn,
						row.daysOpenToPass
					])
				),
		'',
		'## Most missed',
		'',
		report.missed.length === 0
			? 'No misses yet.'
			: table(
					['Question', 'Where', 'Misses', 'First tries'],
					report.missed.map((row) => [`${row.deckId}/${row.questionId}`, row.where, row.misses, row.firstTries])
				),
		'',
		'## Flags',
		'',
		report.flags.length === 0
			? 'No open flags.'
			: table(
					['Question', 'Stage', 'Flagged', 'Note'],
					report.flags.map((flag) => [`${flag.deckId}/${flag.questionId}${flag.optionId ? ` (${flag.optionId})` : ''}`, flag.stage, localDay(new Date(flag.at)), flag.note])
				)
	];
	return out.join('\n') + '\n';
}
