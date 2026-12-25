<!-- An icon button in the header of a drawer or panel. Its label names the action, so it is the tooltip too. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	let { label, onclick, children }: { label: string; onclick: () => void; children: Snippet } = $props();
</script>

<button type="button" class="pressable raised control" aria-label={label} title={label} {onclick}>{@render children()}</button>
