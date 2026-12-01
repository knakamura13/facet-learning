<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import '$lib/ui/theme.css';
	import { refreshStatus } from '$lib/nav/status.svelte';
	import { today } from '$lib/nav/today.svelte';
	import { curriculum } from 'virtual:curriculum';
	import { decks } from 'virtual:deck-index';
	import { APP_NAME } from '$lib/config';
	import { curriculumAt } from '$lib/domain/depth';
	import { DEFAULT_LEVEL } from '$lib/content/depth';
	import { localDay } from '$lib/domain/days';
	import { projectCurriculum } from '$lib/domain/mastery';
	import { learnerDepth } from '$lib/preferences/store.svelte';
	import { getRepository, type LogEntry, type SkipTarget } from '$lib/storage';
	import { account, syncSoon } from '$lib/sync/store.svelte';
	import { claimSignInNotice, closeSignInNotice } from '$lib/ui/noticeState.svelte';
	import TreeMap from '$lib/ui/TreeMap.svelte';
	import { layoutTree, withPlanned } from '$lib/ui/treeLayout';

	let log = $state<LogEntry[]>([]);
	let ready = $state(false);
	// Prerendered at the default level; the learner's level is read on the device (#155).
	let level = $state(DEFAULT_LEVEL);
	let open = $state<string | null>(null);

	// The map itself is static. Progress is read on the device, and again when a sync arrives.
	$effect(() => {
		void account.version;
		log = getRepository().log();
		level = learnerDepth();
		ready = true;
	});

	const deckTitles = new Map(decks.map((deck) => [deck.id, deck.title]));
	// The tree shows the paths at the learner's level, plus the planned branch.
	const layout = $derived(layoutTree(withPlanned(curriculumAt(curriculum, level))));
	const view = $derived(projectCurriculum(curriculum, ready ? log : [], level, deckTitles, today.value));

	/** 'I know this' (#210): the skip joins the attempt log, and the tree re-derives from it. */
	function skip(target: SkipTarget) {
		getRepository().recordSkip(target);
		log = getRepository().log();
		syncSoon();
	}

	// After a sign-in that did not finish the server sends the learner here with ?auth=. The notice shows
	// once, and the URL is cleaned so a reload or a shared link does not repeat it (#209).
	onMount(() => {
		if (claimSignInNotice(location.search)) history.replaceState(history.state, '', location.pathname);
		// Leaving the page ends the message, so coming back later does not repeat it.
		return closeSignInNotice;
	});

	// The date moves on at midnight while the page stays open.
	$effect(() => today.watch());
	// The header's Review count comes from the same schedule, which the layout reads only on navigation
	// and sync, so it is read again when the date moves on.
	$effect(() => {
		void today.value;
		untrack(refreshStatus);
	});
</script>

<svelte:head>
	<title>{APP_NAME}</title>
</svelte:head>

<TreeMap {layout} {view} {ready} bind:open onskip={skip} />
