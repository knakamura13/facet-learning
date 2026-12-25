<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { layer } from '#lib/nav/layers.svelte.ts';
	import { refreshStatus } from '#lib/nav/status.svelte.ts';
	import { today } from '#lib/nav/today.svelte.ts';
	import { curriculum } from 'virtual:curriculum';
	import { decks } from 'virtual:deck-index';
	import { loaders } from 'virtual:deck-loaders';
	import { APP_NAME } from '#lib/config.ts';
	import { curriculumAt } from '#lib/domain/depth.ts';
	import { DEFAULT_LEVEL } from '#lib/content/depth.ts';
	import { projectCurriculum } from '#lib/domain/mastery.ts';
	import { learnerDepth } from '#lib/preferences/store.svelte.ts';
	import { getRepository, type LogEntry, type SkipTarget } from '#lib/storage/index.ts';
	import { account, syncSoon } from '#lib/sync/store.svelte.ts';
	import { claimSignInNotice, closeSignInNotice } from '#lib/ui/noticeState.svelte.ts';
	import TreeMap from '#lib/ui/TreeMap.svelte';
	import { layoutTree, withPlanned } from '#lib/ui/treeLayout.ts';

	let log = $state<LogEntry[]>([]);
	let ready = $state(false);
	// Prerendered at the default level; the learner's level is read on the device (#155).
	let level = $state(DEFAULT_LEVEL);
	const settingsOpen = $derived(layer('settings') !== undefined);

	// The map itself is static. Progress is read on the device, again when a sync arrives, and again when
	// Settings closes over the tree, which may have changed the level.
	$effect(() => {
		void account.version;
		void settingsOpen;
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
	// The header's Review count comes from the same schedule, at the same level. It is read on arrival,
	// when a sync arrives, when Settings closes, and when the date moves on.
	$effect(() => {
		void account.version;
		void settingsOpen;
		void today.value;
		untrack(refreshStatus);
	});
</script>

<svelte:head>
	<title>{APP_NAME}</title>
</svelte:head>

<TreeMap {layout} {view} {ready} onskip={skip} {curriculum} loadDeck={async (deckId) => (await loaders[deckId]?.())?.deck} />
