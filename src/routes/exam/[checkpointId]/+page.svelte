<script lang="ts">
	import { goto } from '$app/navigation';
	import { APP_NAME } from '$lib/config';
	import { sittingPassed } from '$lib/domain/exam';
	import { createReviewLesson, type MissedQuestion, type Summary } from '$lib/domain/lesson';
	import { projectCurriculum, skillsChecked } from '$lib/domain/mastery';
	import { getRepository } from '$lib/storage';
	import Button from '$lib/ui/Button.svelte';
	import LessonScreen from '$lib/ui/LessonScreen.svelte';
	import { curriculum } from 'virtual:curriculum';
	import { learnerDepth } from '$lib/preferences/store.svelte';
	import ScoreSummary from '$lib/ui/ScoreSummary.svelte';
	import SplitResult, { splitLayout } from '$lib/ui/SplitResult.svelte';
	import { openedPaths } from '$lib/ui/resultTree';
	import { examReviewHref } from '$lib/ui/nodeStates';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// The sitting is drawn when the page loads, and runs once: its result has no Retry.
	const source = $derived({ create: (rng: () => number) => createReviewLesson(data.entries, rng) });

	// A sitting begun today is the day's sitting, so leaving it partway ends it (Kyle, 2026-12-01).
	const QUIT = { title: 'Quit this exam?', body: "Leaving now ends today's sitting, and it won't pass. You can sit the exam again tomorrow." };

	/** The drill behind a missed item. */
	const drillOf = (miss: MissedQuestion) => data.pool.find((drill) => drill.deckId === miss.deckId && drill.questionId === miss.questionId);

	/**
	 * Read once the last answer is saved: whether this sitting passed, the review its misses open, and
	 * the paths a pass opened (locked when the page loaded, open now).
	 */
	function outcome(summary: Summary) {
		const repository = getRepository();
		const passed = sittingPassed(data.pool, data.mix, repository.attempts());
		const missed = summary.missed.map(drillOf).filter((drill) => drill !== undefined);
		const opened = passed ? openedPaths(new Set(data.locked), projectCurriculum(curriculum, repository.log(), learnerDepth()), data.pathId) : [];
		return { passed, opened, reviewHref: examReviewHref(data.checkpointId, skillsChecked(missed)) };
	}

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
     passed is the score and any miss, then Done. The passed tree moment (frame 31321) is #219's.
     Desktop and landscape (#220): the split with the path zoomed (frames 42719, 43181). -->
{#snippet examResult(summary: Summary, { done }: { done: () => void; retry: () => void })}
	{@const verdict = outcome(summary)}
	{@const title = verdict.passed ? 'Exam passed' : 'Exam not passed'}
	{#snippet actions()}
		{#if verdict.passed}
			<Button onclick={done}>Done</Button>
		{:else}
			<Button onclick={() => goto(verdict.reviewHref)}>Review</Button>
			<Button variant="secondary" onclick={done}>Done</Button>
		{/if}
	{/snippet}
	{#if splitLayout.current}
		<SplitResult
			{title}
			{summary}
			focus={{ kind: 'path', pathId: data.pathId, pathLit: verdict.passed, opened: verdict.opened }}
			branchOf={() => data.branch}
			{place}
			{actions}
		/>
	{:else}
		<ScoreSummary {title} results={summary.results} branches={summary.results.map(() => data.branch)} misses={summary.missed} {place} onclose={done} {actions} />
	{/if}
{/snippet}
