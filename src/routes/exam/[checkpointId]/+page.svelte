<script lang="ts">
	import { goto } from '$app/navigation';
	import { APP_NAME } from '#lib/config.ts';
	import { failureLine, lastSitting, sittingFailure } from '#lib/domain/exam.ts';
	import { checkpointPassed, curriculumAt } from '#lib/domain/depth.ts';
	import { createReviewLesson, type MissedQuestion, type Summary } from '#lib/domain/lesson.ts';
	import { openedPaths, projectCurriculum, skillsChecked } from '#lib/domain/mastery.ts';
	import { getRepository } from '#lib/storage/index.ts';
	import Button from '#lib/ui/Button.svelte';
	import ExamTree from '#lib/ui/ExamTree.svelte';
	import LessonScreen from '#lib/ui/LessonScreen.svelte';
	import { curriculum } from 'virtual:curriculum';
	import { learnerDepth } from '#lib/preferences/store.svelte.ts';
	import ScoreSummary from '#lib/ui/ScoreSummary.svelte';
	import SplitResult, { splitLayout } from '#lib/ui/SplitResult.svelte';
	import { examReviewHref } from '#lib/ui/nodeStates.ts';
	import { layoutTree, withPlanned } from '#lib/ui/treeLayout.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// The sitting is drawn when the page loads, and runs once: its result has no Retry.
	const source = $derived({ create: (rng: () => number) => createReviewLesson(data.entries, rng) });

	// A sitting begun today is the day's sitting, so leaving it partway ends it (Kyle, 2026-12-01).
	const QUIT = { title: 'Quit this exam?', body: "Leaving now ends today's sitting, and it can't pass with items left unanswered. You can sit the exam again tomorrow." };

	/** The drill behind a missed item. */
	const drillOf = (miss: MissedQuestion) => data.pool.find((drill) => drill.deckId === miss.deckId && drill.questionId === miss.questionId);

	/**
	 * Read once the last answer is saved: whether this sitting passed or which part of the rule it failed, the review its misses open, and
	 * the paths a pass opened (awaiting it when the page loaded, open now), with the tree they open in.
	 */
	function outcome(summary: Summary) {
		const repository = getRepository();
		const attempts = repository.attempts();
		const failure = sittingFailure(data.pool, data.mix, attempts);
		// Just after an exam changed, the tree also accepts its former rule, so the result does too.
		const passed = failure === null || checkpointPassed(curriculum, data.checkpointId, lastSitting(data.pool, attempts));
		const missed = summary.missed.map(drillOf).filter((drill) => drill !== undefined);
		const view = passed ? projectCurriculum(curriculum, repository.log(), learnerDepth()) : null;
		const opened = view ? openedPaths(new Set(data.awaiting), view) : [];
		const note = failure && !passed ? failureLine(failure, summary.missed.length, data.pool.length) : undefined;
		return { passed, note, view, opened, reviewHref: examReviewHref(data.checkpointId, skillsChecked(missed)) };
	}

	// The home tree's layout at the learner's level, for the phone's tree moment.
	const layout = $derived(layoutTree(withPlanned(curriculumAt(curriculum, learnerDepth()))));

	/** Under each miss, the skills it tests, in the path's hue. None when its mapping names none. */
	function place(miss: MissedQuestion) {
		const tests = drillOf(miss)?.tests ?? [];
		return tests.length > 0 ? { title: tests.map((id) => data.skillTitles[id] ?? id).join(', '), branch: data.branch } : null;
	}
</script>

<svelte:head>
	<title>{data.title} · {APP_NAME}</title>
</svelte:head>

{#key data.checkpointId}
	<LessonScreen
		title={data.title}
		branch={data.branch}
		{source}
		opensExample={() => false}
		workedExamples={false}
		reviewLater={false}
		quitSheet={QUIT}
		result={examResult}
	/>
{/key}

<!-- Lesson log, "Exam flow" (2026-11-26): not passed is Review C with Review and Done (frame 31187);
     passed is the score, the tree moment when the sitting opened a path (frame 31321, #219), any miss,
     then Done. The moment draws the passed path's node alone with routes from it to every path it
     opened (Decisions 1D and 2B, Kyle 2026-12-01). A pass that opened nothing has no tree on a phone.
     Desktop and landscape (#220): the split with the path zoomed (frames 42719, 43181). -->
{#snippet examResult(summary: Summary, { done }: { done: () => void; retry: () => void })}
	{@const verdict = outcome(summary)}
	{@const title = verdict.passed ? 'Exam passed!' : 'Exam not passed'}
	{#snippet actions()}
		{#if verdict.passed}
			<Button onclick={done}>Done</Button>
		{:else}
			<Button onclick={() => goto(verdict.reviewHref)}>Review</Button>
			<Button variant="secondary" onclick={done}>Done</Button>
		{/if}
	{/snippet}
	{#snippet moment()}
		<ExamTree {layout} view={verdict.view!} pathId={data.pathId} opened={verdict.opened} />
	{/snippet}
	{#if splitLayout.current}
		<SplitResult
			{title}
			{summary}
			note={verdict.note}
			focus={{ kind: 'path', pathId: data.pathId, pathLit: verdict.passed, opened: verdict.opened }}
			branchOf={() => data.branch}
			{place}
			{actions}
		/>
	{:else}
		<ScoreSummary
			{title}
			results={summary.results}
			note={verdict.note}
			branches={summary.results.map(() => data.branch)}
			misses={summary.missed}
			{place}
			onclose={done}
			{actions}
			tree={verdict.view && verdict.opened.length > 0 ? moment : undefined}
		/>
	{/if}
{/snippet}
