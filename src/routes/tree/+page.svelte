<script lang="ts">
	import { today } from '$lib/nav/today.svelte';
	import { curriculum } from 'virtual:curriculum';
	import { decks } from 'virtual:deck-index';
	import { APP_NAME } from '$lib/config';
	import { curriculumAt } from '$lib/domain/depth';
	import { DEFAULT_LEVEL } from '$lib/content/depth';
	import { localDay } from '$lib/domain/days';
	import { projectCurriculum } from '$lib/domain/mastery';
	import { learnerDepth } from '$lib/preferences/store.svelte';
	import { getRepository, type Attempt } from '$lib/storage';
	import { account } from '$lib/sync/store.svelte';
	import TreeMap from '$lib/ui/TreeMap.svelte';
	import { layoutTree, withPlanned } from '$lib/ui/treeLayout';

	let attempts = $state<Attempt[]>([]);
	let ready = $state(false);
	// Prerendered at the default level; the learner's level is read on the device (#155).
	let level = $state(DEFAULT_LEVEL);
	let open = $state<string | null>(null);

	// The map itself is static. Progress is read on the device, and again when a sync arrives.
	$effect(() => {
		void account.version;
		attempts = getRepository().attempts();
		level = learnerDepth();
		ready = true;
	});

	const deckTitles = new Map(decks.map((deck) => [deck.id, deck.title]));
	// The tree shows the paths at the learner's level, plus the planned branch.
	const layout = $derived(layoutTree(withPlanned(curriculumAt(curriculum, level))));
	const view = $derived(projectCurriculum(curriculum, ready ? attempts : [], level, deckTitles, today.value));

	// The date moves on at midnight while the page stays open.
	$effect(() => today.watch());
</script>

<svelte:head>
	<title>{APP_NAME}</title>
</svelte:head>

<TreeMap {layout} {view} {ready} bind:open />
