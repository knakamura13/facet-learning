<script lang="ts">
	import { today } from '$lib/nav/today.svelte';
	import { curriculum } from 'virtual:curriculum';
	import { decks } from 'virtual:deck-index';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import '$lib/ui/theme.css';
	import { APP_NAME } from '$lib/config';
	import { DEFAULT_LEVEL } from '$lib/content/depth';
	import { localDay } from '$lib/domain/days';
	import { projectCurriculum } from '$lib/domain/mastery';
	import { learnerDepth } from '$lib/preferences/store.svelte';
	import { getRepository, type Attempt } from '$lib/storage';
	import { account } from '$lib/sync/store.svelte';
	import ListView from '$lib/ui/ListView.svelte';

	let attempts = $state<Attempt[]>([]);
	// Prerendered at the default level; the learner's level and log are read on the device.
	let level = $state(DEFAULT_LEVEL);
	let ready = $state(false);

	$effect(() => {
		void account.version;
		attempts = getRepository().attempts();
		level = learnerDepth();
		ready = true;
	});

	const deckTitles = new Map(decks.map((deck) => [deck.id, deck.title]));
	const tree = $derived(projectCurriculum(curriculum, ready ? attempts : [], level, deckTitles, today.value));

	// Until the tree's header opens this view (#206), the route shows it open, and closing it leaves.
	let open = $state(false);
	let opened = false;
	$effect(() => {
		if (!ready) return;
		if (!opened) {
			opened = true;
			open = true;
		} else if (!open) {
			void goto(resolve('/'));
		}
	});

	// The date moves on at midnight while the page stays open.
	$effect(() => today.watch());
</script>

<svelte:head>
	<title>Paths and skills · {APP_NAME}</title>
</svelte:head>

<ListView {tree} opener={undefined} bind:open />
