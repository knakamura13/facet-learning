<script lang="ts">
	import { page } from '$app/state';
	import { APP_NAME } from '#lib/config.ts';
	import { curriculum } from 'virtual:curriculum';
	import { answeredIn, createLesson, opensWorkedExample, type LessonView } from '#lib/domain/lesson.ts';
	import { projectCurriculum } from '#lib/domain/mastery.ts';
	import { lessonTrail } from '#lib/domain/trail.ts';
	import { getRepository } from '#lib/storage/index.ts';
	import LessonScreen from '#lib/ui/LessonScreen.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const answered = () => answeredIn(getRepository().attempts(), data.deck.id);
	/**
	 * This deck's questions of the skills the learner skipped (#210), which the lesson saves for last.
	 * The skipped row's own Start opens `?skill=<id>`, and that skill's questions stay in order.
	 */
	function skippedHere(): Set<string> {
		const own = page.url.searchParams.get('skill');
		const skills = projectCurriculum(curriculum, getRepository().log(), data.level).branches.flatMap((branch) =>
			branch.paths.flatMap((path) => [...path.main, ...path.forks.flatMap((fork) => fork.skills)])
		);
		return new Set(
			skills
				.filter((skill) => skill.skipped && skill.id !== own)
				.flatMap((skill) => skill.drills.filter((drill) => drill.deckId === data.deck.id).map((drill) => drill.questionId))
		);
	}
	const source = $derived.by(() => {
		let plannedWith = new Set<string>();
		let skippedWith = new Set<string>();
		return {
			create: (rng: () => number) => createLesson(data.deck, rng, (plannedWith = answered()), (skippedWith = skippedHere())),
			// Attempts are only ever added, so a larger set means new answers. A skip arriving from
			// another device changes the skipped set the same way.
			outdated: () => answered().size !== plannedWith.size || skippedHere().size !== skippedWith.size
		};
	});
	const trail = () => lessonTrail(curriculum, getRepository().log(), data.deck.id, data.deck.title, data.level);
	const opensExample = (screen: LessonView | null) => opensWorkedExample(screen, getRepository().attempts(), data.deck.id);
</script>

<svelte:head>
	<title>{data.deck.title} · {APP_NAME}</title>
</svelte:head>

{#key data.deck.id}
	<LessonScreen title={data.deck.title} branch={data.branch} {source} {trail} {opensExample} />
{/key}
