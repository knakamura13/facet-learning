<script lang="ts">
	import { curriculum } from 'virtual:curriculum';
	import { APP_NAME } from '#lib/config.ts';
	import { createReviewLesson } from '#lib/domain/lesson.ts';
	import { projectCurriculum } from '#lib/domain/mastery.ts';
	import { pathTrail } from '#lib/domain/trail.ts';
	import { getRepository } from '#lib/storage/index.ts';
	import LessonScreen from '#lib/ui/LessonScreen.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// The review a failed sitting opens: the teaching drills of the skills its misses test. A retake
	// waits for tomorrow, which the path sheet says (#207), so the summary is the lesson's.
	const source = $derived({ create: (rng: () => number) => createReviewLesson(data.entries, rng) });
	const trail = () => {
		const branch = projectCurriculum(curriculum, getRepository().log(), data.level).branches.find((one) => one.id === data.branch)!;
		return pathTrail(branch, data.pathId);
	};
	// A review never opens a worked example by itself. The link under the prompt still does.
	const opensExample = () => false;
</script>

<svelte:head>
	<title>Review · {APP_NAME}</title>
</svelte:head>

{#key data.entries}
	<LessonScreen title="Review" branch={data.branch} {source} {trail} {opensExample} />
{/key}
