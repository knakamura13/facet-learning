<script lang="ts">
	import { curriculum } from 'virtual:curriculum';
	import { APP_NAME } from '#lib/config.ts';
	import { pathOfQuestion } from '#lib/content/curriculum.ts';
	import { createReviewLesson } from '#lib/domain/lesson.ts';
	import type { QuestionRef } from '#lib/storage/types.ts';
	import Button from '#lib/ui/Button.svelte';
	import LessonScreen from '#lib/ui/LessonScreen.svelte';
	import ScoreSummary from '#lib/ui/ScoreSummary.svelte';
	import SplitResult, { splitLayout } from '#lib/ui/SplitResult.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// The sitting is fixed when the page loads, so retrying replays the same questions. Answering a
	// question saved with 'Review later' here clears the save.
	const source = { create: (rng: () => number) => createReviewLesson(data.entries, rng), clearsSaves: true };

	// A Review spans paths (#217): each card's progress segment, ring segment and miss take its branch
	// hue. The sitting is fixed, so each card's path is looked up once.
	const places = $derived(
		new Map(
			data.entries.map(({ deckId, question }) => {
				const found = pathOfQuestion(curriculum, deckId, question.id);
				return [`${deckId}/${question.id}`, found ? { title: found.path.title, branch: found.branchId } : null];
			})
		)
	);
	const place = ({ deckId, questionId }: QuestionRef) => places.get(`${deckId}/${questionId}`) ?? null;
	const branchOf = (card: QuestionRef) => place(card)?.branch ?? null;
</script>

<svelte:head>
	<title>Review · {APP_NAME}</title>
</svelte:head>

<LessonScreen title="Review" branch={null} {source} {branchOf} opensExample={() => false}>
	{#snippet result(summary, { retry, done })}
		{#snippet actions()}
			<Button title="Go back to the tree" onclick={done}>Done</Button>
			<Button variant="secondary" title="Answer the same questions again" onclick={retry}>Retry</Button>
		{/snippet}
		<!-- Desktop and landscape: the whole tree with the reviewed skills lit (#220). -->
		{#if splitLayout.current}
			<SplitResult title="Review complete!" {summary} focus={{ kind: 'whole' }} {branchOf} {place} {actions} />
		{:else}
			<ScoreSummary
				title="Review complete!"
				results={summary.results}
				branches={summary.answered.map(branchOf)}
				misses={summary.missed}
				{place}
				onclose={done}
				{actions}
			/>
		{/if}
	{/snippet}
</LessonScreen>
