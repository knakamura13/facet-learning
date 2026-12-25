<script lang="ts">
	import { onMount } from 'svelte';
	import { curriculum } from 'virtual:curriculum';
	import { loaders } from 'virtual:deck-loaders';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { APP_NAME } from '#lib/config.ts';
	import type { Deck } from '#lib/content/schema.ts';
	import { closeLayer } from '#lib/nav/layers.svelte.ts';
	import SettingsView from '#lib/ui/SettingsView.svelte';

	async function loadDeck(deckId: string): Promise<Deck | undefined> {
		return (await loaders[deckId]?.())?.deck;
	}

	// The tree opens Settings in place. This route serves direct links: it shows the view open, and closing it leaves.
	let open = $state(false);
	onMount(() => {
		open = true;
	});
	async function leave() {
		// Depth or a flag may be open in it. The tree then takes this page's place, so Back does not reopen Settings.
		await Promise.all((['depth', 'flags'] as const).map(closeLayer));
		await goto(resolve('/'), { replace: true });
	}
</script>

<svelte:head>
	<title>Settings · {APP_NAME}</title>
</svelte:head>

<SettingsView {curriculum} {loadDeck} opener={undefined} bind:open={() => open, (value) => { open = value; if (!value) void leave(); }} />
