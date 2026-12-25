import { describe, expect, it } from 'vitest';
import { curriculum } from 'virtual:curriculum';
import { decks } from 'virtual:decks';
import { addDays } from '#lib/domain/days.ts';
import { curriculumAt } from '#lib/domain/depth.ts';
import { projectCurriculum, teachingBySkill } from '#lib/domain/mastery.ts';
import { seededRng } from '#lib/domain/shuffle.ts';
import { practiceEntries, practiceSession } from '#lib/review/practice.ts';
import { reviewStatus } from '#lib/review/queue.ts';
import type { Attempt, QuestionRef } from '#lib/storage/types.ts';
import { buildOutline, nextStepKey, type OutlineNode } from './outline';
import { pathSheet } from './pathSheet';

// The path sheet and the list over the shipped curriculum, for a learner who gets everything right.

const LEVEL = 'interview';
const DAY = '2026-01-10';
const shown = curriculumAt(curriculum, LEVEL);
const paths = shown.branches.flatMap((branch) => branch.paths);
const bySkill = new Map(paths.flatMap((path) => [...teachingBySkill(path, shown.drills)]));
const viewOn = (log: readonly Attempt[], day: string) => projectCurriculum(curriculum, log, LEVEL, new Map(), day);

/** An attempt log that grows one right answer at a time, in order. */
function learner() {
	const log: Attempt[] = [];
	const answer = (ref: QuestionRef, day: string, extra: Partial<Attempt> = {}) => {
		const n = log.length;
		const at = new Date(Date.parse(`${day}T08:00:00.000Z`) + n * 1000).toISOString();
		log.push({ id: `a${String(n).padStart(5, '0')}`, at, day, deckId: ref.deckId, questionId: ref.questionId, pickedId: 'x', correct: true, ...extra });
	};
	return { log, answer };
}

/** A learner who finished every other path long ago, so `pathId` is open. */
function atPath(pathId: string) {
	const one = learner();
	for (const drill of shown.drills) if (drill.pathId !== pathId && drill.disposition !== 'retire') one.answer(drill, '2025-12-01');
	return one;
}

const rowsOf = (nodes: readonly OutlineNode[]): OutlineNode[] => nodes.flatMap((node) => [node, ...rowsOf(node.children)]);

/**
 * Presses the path's button every day until it offers the exam, and gives the number of days that
 * took, or null after ten. `practice` presses Practice too. `replayed` is a day on which the learner
 * first answers the finished lesson again outside Review, as branch practice asks it.
 */
function follow(pathId: string, { practice, replayed }: { practice: boolean; replayed?: number }): number | null {
	const { log, answer } = atPath(pathId);
	const lessons = new Set<string>();
	const practiced = practiceSession(curriculum, { kind: 'path', id: pathId }, LEVEL)!.bySkill;
	for (let offset = 0; offset < 10; offset++) {
		const day = addDays(DAY, offset);
		if (offset === replayed) for (const drill of [...practiced.values()].flat()) answer(drill, day);
		for (let press = 0; press < 12; press++) {
			const { primary, rows } = pathSheet(viewOn(log, day), pathId)!;
			if (primary.label === 'Take exam') return offset;
			if (primary.label === 'Practice') {
				expect(rows.some((row) => row.line?.startsWith('More in Review')), `${pathId}, day ${offset}`).toBe(true);
				if (practice) for (const { deckId, question } of practiceEntries(practiced, decks, log, seededRng(offset))) answer({ deckId, questionId: question.id }, day);
				break;
			}
			if (primary.label === 'Review') {
				const only = new Set(bySkill.get(primary.href.split('skill=')[1]!)!.map((drill) => `${drill.deckId}/${drill.questionId}`));
				const { entries } = reviewStatus(decks, log, day, { only, bySkill });
				expect(entries.length, `${pathId}, day ${offset}`).toBeGreaterThan(0);
				for (const { deckId, question, reviewOf } of entries) answer({ deckId, questionId: question.id }, day, reviewOf ? { reviewOf } : {});
				continue;
			}
			expect(lessons.has(primary.href), `${pathId} replays ${primary.href}`).toBe(false);
			lessons.add(primary.href);
			const deckId = primary.href.replace('/play/', '');
			for (const drill of shown.drills.filter((one) => one.deckId === deckId)) answer(drill, day);
		}
	}
	return null;
}

describe('following the path button', () => {
	// One path in five, since each step reads the whole log again.
	it.each([false, true])('never replays a finished lesson, and opens the exam within a few days (pressing Practice too: %s)', (practice) => {
		for (const path of paths.filter((_, index) => index % 5 === 0)) {
			const opened = follow(path.id, { practice });
			expect(opened, path.id).not.toBeNull();
			expect(opened, path.id).toBeLessThanOrEqual(5);
		}
	}, 60_000);

	it('opens the exam after the lesson was answered again outside Review', () => {
		expect(follow(paths[0]!.id, { practice: false, replayed: 1 })).toBe(5);
	}, 60_000);

	// Known problem, waiting for a decision: a right answer in Practice moves a card that is not due yet
	// further out, so pressing Practice every day keeps the day Review goes on away.
	it.fails('opens the exam after that also for a learner who presses Practice every day', () => {
		expect(follow(paths[0]!.id, { practice: true, replayed: 1 })).not.toBeNull();
	}, 60_000);

	it('leads both to a miss put right yesterday before the next lesson', () => {
		const path = paths[0]!;
		const { log, answer } = learner();
		const lesson = bySkill.get(path.skills[0]!.id)!.filter((drill) => !drill.variant);
		answer(lesson[0]!, DAY, { correct: false });
		for (const drill of lesson) answer(drill, DAY);
		const view = viewOn(log, addDays(DAY, 1));
		const { ring, primary } = pathSheet(view, path.id)!;
		expect({ ring, label: primary.label }).toEqual({ ring: `skill:${path.skills[0]!.id}`, label: 'Review' });
		expect(nextStepKey(buildOutline(view))).toBe(ring);
	});

	it('says before an exam that requires kinds that a miss on the only one of its kind fails', () => {
		const path = paths.find((one) => one.checkpoints[0]!.mix.length > 0)!;
		const { log, answer } = atPath(path.id);
		for (const drill of path.skills.flatMap((skill) => bySkill.get(skill.id)!)) answer(drill, DAY);
		const view = viewOn(log, DAY);
		const rule = 'You can miss 1 of 5, but not the only question of its kind';
		expect(pathSheet(view, path.id)!.rows.find((row) => row.highlighted)!.line).toBe(rule);
		expect(rowsOf(buildOutline(view)).find((row) => row.id === path.checkpoints[0]!.id)!.line).toBe(rule);
	});

	it('keeps Continue for a lesson left halfway, on a day when its cards are due, and the list agrees', () => {
		const path = paths[0]!;
		const lesson = path.skills.flatMap((skill) => bySkill.get(skill.id)!.filter((drill) => !drill.variant));
		for (let answered = 1; answered < lesson.length; answered++) {
			const { log, answer } = learner();
			for (const drill of lesson.slice(0, answered)) answer(drill, DAY);
			const view = viewOn(log, addDays(DAY, 3));
			const sheet = pathSheet(view, path.id)!;
			expect(sheet.primary).toEqual({ label: 'Continue', href: `/play/${lesson[0]!.deckId}` });
			const outline = buildOutline(view);
			expect(nextStepKey(outline)).toBe(sheet.ring);
			expect(rowsOf(outline).find((row) => row.key === sheet.ring)!.href).toBe(sheet.primary.href);
		}
	});

	it('gives the list the same rows as the sheet once the lesson is finished', () => {
		const path = paths[0]!;
		const { log, answer } = learner();
		for (const drill of path.skills.flatMap((skill) => bySkill.get(skill.id)!)) if (!drill.variant) answer(drill, DAY);
		const at = (offset: number) => {
			const view = viewOn(log, addDays(DAY, offset));
			const outline = buildOutline(view);
			const row = (key: string) => rowsOf(outline).find((node) => node.key === key)!;
			for (const skill of path.skills) expect(row(`skill:${skill.id}`).href).toBe(pathSheet(view, path.id, `skill:${skill.id}`)!.primary.href);
			return { first: row(`skill:${path.skills[0]!.id}`), exam: row(`checkpoint:${path.checkpoints[0]!.id}`), next: nextStepKey(outline) };
		};
		const today = at(0);
		expect(today.first).toMatchObject({ action: 'link', href: `/practice?path=${path.id}`, status: 'practicing, more in review tomorrow', pending: false, waiting: true });
		expect(today.exam).toMatchObject({ status: 'checkpoint, locked, more in review tomorrow', line: 'More in Review tomorrow' });
		// Nothing else is open to this learner, so the waiting row still holds the next step.
		expect(today.next).toBe(today.first.key);
		const tomorrow = at(1);
		expect(tomorrow.first).toMatchObject({ href: `/review?skill=${path.skills[0]!.id}`, status: 'practicing', pending: true, waiting: false });
		expect(tomorrow.exam.line).toBeNull();
		expect(tomorrow.next).toBe(tomorrow.first.key);
	});
});
