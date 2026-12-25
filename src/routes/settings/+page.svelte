<script lang="ts">
	import { onMount } from 'svelte';
	import { curriculum } from 'virtual:curriculum';
	import { loaders } from 'virtual:deck-loaders';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/config.ts';
	import type { Deck } from '#lib/content/schema.ts';
	import SettingsView from '#lib/ui/SettingsView.svelte';

	async function loadDeck(deckId: string): Promise<Deck | undefined> {
		return (await loaders[deckId]?.())?.deck;
	}

	// The tree opens Settings in place. This route serves direct links: it shows the view open, and closing it leaves.
	let open = $state(false);
	let opened = false;
	onMount(() => {
		opened = true;
		open = true;
	});
	$effect(() => {
		// Reads `open` first, so a close after opening always reruns it.
		if (!open && opened) void goto(resolve('/'));
	});
</script>

<svelte:head>
	<title>Settings · {APP_NAME}</title>
</svelte:head>

<SettingsView {curriculum} {loadDeck} opener={undefined} bind:open />
