<script lang="ts">
	import { curriculum } from 'virtual:curriculum';
	import { APP_NAME } from '#lib/config.ts';
	import { createReviewLesson } from '#lib/domain/lesson.ts';
	import { practiceEntries, practiceTrail } from '#lib/review/practice.ts';
	import { getRepository } from '#lib/storage/index.ts';
	import LessonScreen from '#lib/ui/LessonScreen.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// The draw is fixed once made, so Retry replays the same questions. It is made again only when
	// the first sync brings answers from another device before the learner starts: which skills
	// have started, and which were practiced least recently, come from the attempt log.
	const source = $derived.by(() => {
		let drawn = { entries: data.entries, count: data.drawnWith };
		let redraw = false;
		return {
			create: (rng: () => number) => {
				if (redraw) {
					const attempts = getRepository().attempts();
					const entries = practiceEntries(data.bySkill, data.decks, attempts);
					if (entries.length > 0) drawn = { entries, count: attempts.length };
					redraw = false;
				}
				return createReviewLesson(drawn.entries, rng);
			},
			// Attempts are only ever added, so a larger log means new answers.
			outdated: () => (redraw = getRepository().attempts().length !== drawn.count)
		};
	});
	const trail = () => practiceTrail(curriculum, getRepository().log(), data.scope, data.level) ?? { earlier: [], title: data.title };
	// Practice never opens a worked example by itself. The link under the prompt still does.
	const opensExample = () => false;
	const title = $derived(`${data.title} practice`);
</script>

<svelte:head>
	<title>{title} · {APP_NAME}</title>
</svelte:head>

{#key `${data.scope.kind}:${data.scope.id}`}
	<LessonScreen {title} branch={data.branch} {source} {trail} {opensExample} />
{/key}
