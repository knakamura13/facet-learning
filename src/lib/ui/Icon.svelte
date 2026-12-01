<!--
	The lesson and map icons from the FigCraft Components page. Decorative by default; pass `label` when the
	icon carries meaning no nearby text gives. Colors follow the screen's branch through --accent.
	`small` draws the 12px result badges that sit in a cell's corner.
-->
<script lang="ts" module>
	export type IconName = 'close' | 'correct' | 'missed' | 'chevron-down' | 'more' | 'flag' | 'cards' | 'check' | 'plus' | 'minus' | 'settings' | 'cloud-off' | 'cloud-alert' | 'search';
</script>

<script lang="ts">
	const CLOUD = 'M6.5 18.5 H17 A4 4 0 0 0 17.6 10.55 A5.5 5.5 0 0 0 7.1 9.6 A4.5 4.5 0 0 0 6.5 18.5 Z';

	let { name, small = false, label }: { name: IconName; small?: boolean; label?: string } = $props();

	const LARGE = new Set<IconName>(['close', 'more', 'plus', 'minus', 'settings', 'cloud-off', 'cloud-alert', 'search']);
	const MEDIUM = new Set<IconName>(['chevron-down', 'flag', 'cards', 'check']);
	const size = $derived(LARGE.has(name) ? 24 : MEDIUM.has(name) ? 20 : small ? 12 : 16);
</script>

<svg
	class="icon {name}"
	class:small
	width={size}
	height={size}
	viewBox="0 0 {size} {size}"
	fill="none"
	role={label ? 'img' : undefined}
	aria-label={label || undefined}
	aria-hidden={label ? undefined : 'true'}
>
	{#if name === 'close'}
		<path d="M6 6 L18 18 M18 6 L6 18" stroke-width="2" stroke-linecap="round" />
	{:else if name === 'more'}
		<g class="solid"><circle cx="5" cy="12" r="1.75" /><circle cx="12" cy="12" r="1.75" /><circle cx="19" cy="12" r="1.75" /></g>
	{:else if name === 'flag'}
		<path d="M5 17.5 V3 M5 4 H15 L13 7.5 L15 11 H5" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
	{:else if name === 'cards'}
		<rect x="2.5" y="6.5" width="11" height="10" rx="2" stroke-width="1.75" />
		<path d="M6 3.5 H15 A2.5 2.5 0 0 1 17.5 6 V13" stroke-width="1.75" stroke-linecap="round" />
	{:else if name === 'check'}
		<path d="M4.5 10.5 L8.5 14.5 L15.5 6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
	{:else if name === 'plus'}
		<path d="M12 5.5 L12 18.5 M5.5 12 L18.5 12" stroke-width="2" stroke-linecap="round" />
	{:else if name === 'minus'}
		<path d="M5.5 12 L18.5 12" stroke-width="2" stroke-linecap="round" />
	{:else if name === 'search'}
		<circle cx="10.5" cy="10.5" r="6" stroke-width="1.75" />
		<path d="M15 15 L20 20" stroke-width="1.75" stroke-linecap="round" />
	{:else if name === 'settings'}
		<path d="M18.7 10.36 L20.89 10.57 L20.89 13.43 L18.7 13.64 L17.9 15.58 L19.3 17.27 L17.27 19.3 L15.58 17.9 L13.64 18.7 L13.43 20.89 L10.57 20.89 L10.36 18.7 L8.42 17.9 L6.73 19.3 L4.7 17.27 L6.1 15.58 L5.3 13.64 L3.11 13.43 L3.11 10.57 L5.3 10.36 L6.1 8.42 L4.7 6.73 L6.73 4.7 L8.42 6.1 L10.36 5.3 L10.57 3.11 L13.43 3.11 L13.64 5.3 L15.58 6.1 L17.27 4.7 L19.3 6.73 L17.9 8.42 Z" stroke-width="1.75" stroke-linejoin="round" />
		<circle cx="12" cy="12" r="3" stroke-width="1.75" />
	{:else if name === 'cloud-off' || name === 'cloud-alert'}
		<path d={CLOUD} stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
		{#if name === 'cloud-off'}
			<path d="M4 4 L20 20" stroke-width="1.75" stroke-linecap="round" />
		{:else}
			<path d="M12 9.5 L12 13.5" stroke-width="1.75" stroke-linecap="round" />
			<circle class="dot" cx="12" cy="16" r="0.9" />
		{/if}
	{:else if name === 'chevron-down'}
		<path d="M5 7.5 L10 12.5 L15 7.5" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" />
	{:else if small}
		<circle class="disc" cx="6" cy="6" r="5.4" stroke-width="1.25" />
		{#if name === 'correct'}
			<path d="M3.75 6.2 L5.3 7.8 L8.25 4.65" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" />
		{:else}
			<path d="M6 3.3 L6 6.7" stroke-width="1.25" stroke-linecap="round" />
			<circle class="dot" cx="6" cy="8.55" r="0.7" />
		{/if}
	{:else}
		<circle cx="8" cy="8" r="7.25" stroke-width="1.5" />
		{#if name === 'correct'}
			<path d="M5 8.3 L7.1 10.4 L11 6.2" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
		{:else}
			<path d="M8 4.4 L8 8.9" stroke-width="1.5" stroke-linecap="round" />
			<circle class="dot" cx="8" cy="11.4" r="0.9" />
		{/if}
	{/if}
</svg>

<style>
	.icon {
		flex: none;
		display: block;
	}

	.close,
	.chevron-down {
		stroke: var(--color-text-secondary);
	}

	/* The menu and map icons take the color of the control they sit in. */
	.more,
	.flag,
	.cards,
	.check,
	.plus,
	.minus,
	.settings,
	.search,
	.cloud-off,
	.cloud-alert {
		stroke: currentColor;
	}

	.solid,
	.cloud-alert .dot {
		fill: currentColor;
		stroke: none;
	}

	.correct {
		stroke: var(--accent);
	}

	.missed {
		stroke: var(--color-status-missed);
	}

	.dot {
		stroke: none;
		fill: var(--color-status-missed);
	}

	/* The corner badge sits on a cell, so its disc is filled to stay readable over the cell's edge. */
	.disc {
		fill: var(--color-surface-card);
	}
</style>
