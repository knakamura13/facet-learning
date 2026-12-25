<!--
	The outline list (C3) and its search (A) from the tree home log, 2026-11-25. The keyboard and
	screen-reader alternative to the canvas: one action per row, locked and planned rows are not
	focusable. Full screen on the phone and a 400px right drawer elsewhere, both through ViewDrawer.
	What is shown comes from `outline.ts`; this file only draws it and holds the query.
-->
<script lang="ts">
	import type { TreeView } from '#lib/domain/mastery.ts';
	import BranchIcon from './BranchIcon.svelte';
	import Icon from './Icon.svelte';
	import ViewDrawer from './ViewDrawer.svelte';
	import { buildOutline, matchCount, nextStepKey, searchTerm, visibleOutline, type OutlineItem } from './outline';

	let { tree, opener, open = $bindable(false) }: { tree: TreeView; opener: HTMLButtonElement | undefined; open?: boolean } = $props();

	let query = $state('');
	// Rows the learner flipped from their default. A new query starts from the defaults again.
	let toggled = $state<ReadonlySet<string>>(new Set());

	const outline = $derived(buildOutline(tree));
	const nextKey = $derived(nextStepKey(outline));
	const items = $derived(visibleOutline(outline, { query, nextKey, toggled }));
	const term = $derived(searchTerm(query));
	// Counted with every row open, so collapsing rows never turns results into a no-match line.
	const matches = $derived(term === '' ? 0 : matchCount(visibleOutline(outline, { query, nextKey, toggled: new Set() })));

	function toggle(key: string) {
		const next = new Set(toggled);
		if (!next.delete(key)) next.add(key);
		toggled = next;
	}

	function clear(field: HTMLInputElement) {
		query = '';
		toggled = new Set();
		field.focus();
	}

	$effect(() => {
		if (!open) {
			query = '';
			toggled = new Set();
		}
	});

	let field = $state<HTMLInputElement>();

	// Opening puts focus on the field where there is a keyboard to type with. On a touch screen it would
	// raise the on-screen keyboard over the list, so focus stays on the dialog's title there.
	$effect(() => {
		if (open && matchMedia('(pointer: fine)').matches) field?.focus();
	});
</script>

{#snippet title(item: OutlineItem)}
	<!-- No whitespace around the text: a screen reader would otherwise hear a gap before the status. -->
	{#if item.match}{@const [start, end] = item.match}{item.node.title.slice(0, start)}<strong>{item.node.title.slice(start, end)}</strong>{item.node.title.slice(end)}{:else}{item.node.title}{/if}
{/snippet}

<!-- The status says the same to a screen reader. -->
{#snippet line(item: OutlineItem)}
	{#if item.node.line}<span class="line" aria-hidden="true">{item.node.line}</span>{/if}
{/snippet}

{#snippet slot(item: OutlineItem)}
	<span class="slot" aria-hidden="true">
		{#if item.expanded !== null}
			<span class="chevron" class:collapsed={!item.expanded}><Icon name="chevron-down" /></span>
		{/if}
	</span>
	{#if item.node.kind === 'branch'}
		{#if item.node.action === 'none'}
			<svg class="plus" width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
				<circle cx="12" cy="12" r="9.25" stroke-width="1.5" stroke-dasharray="3 3" />
				<path d="M12 8 V16 M8 12 H16" stroke-width="1.5" stroke-linecap="round" />
			</svg>
		{:else}
			<BranchIcon id={item.node.branchId} />
		{/if}
	{/if}
{/snippet}

{#snippet rows(list: readonly OutlineItem[], level: number)}
	<ul class="level" style:--level={level}>
		{#each list as item (item.node.key)}
			<li class={item.node.kind} style:--hue="var(--branch-{item.node.branchId})">
				{#if item.node.action === 'toggle'}
					<button type="button" class="row pressable" title={item.expanded ? 'Close this list' : 'Open this list'} aria-expanded={item.expanded} onclick={() => toggle(item.node.key)}>
						{@render slot(item)}
						<span class="text">{@render title(item)}</span>
					</button>
				{:else if item.node.action === 'link'}
					<a class="row pressable" title={item.node.kind === 'checkpoint' ? 'Open this exam or its review' : 'Open this lesson'} class:next={item.next} href={item.node.href}>
						{@render slot(item)}
						<span class="text">{@render title(item)}<span class="visually-hidden">, {item.node.status}{item.next ? ', next step' : ''}</span>{@render line(item)}</span>
					</a>
				{:else}
					<div class="row inert">
						{@render slot(item)}
						<span class="text">{@render title(item)}<span class="visually-hidden">, {item.node.status}</span>{@render line(item)}</span>
					</div>
				{/if}
				{#if item.children.length > 0}{@render rows(item.children, level + 1)}{/if}
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet search()}
	<div class="field">
		<input
			bind:this={field}
			bind:value={query}
			oninput={() => (toggled = new Set())}
			type="search"
			placeholder="Search paths and skills"
			aria-label="Search paths and skills"
			autocomplete="off"
			autocapitalize="off"
			spellcheck="false"
		/>
		{#if query !== ''}
			<button type="button" class="clear pressable icon-button on-dusk" aria-label="Clear search" title="Clear search" onclick={() => field && clear(field)}><Icon name="close" /></button>
		{/if}
	</div>
{/snippet}

<ViewDrawer {opener} bind:open title="Paths and skills" surface="page" flush {search}>
	<div role="status">
		{#if term !== '' && matches === 0}
			<p class="empty">Nothing matches <span class="query">{term}</span></p>
		{:else if term !== ''}
			<span class="visually-hidden">{matches} {matches === 1 ? 'match' : 'matches'}</span>
		{/if}
	</div>
	{#if items.length > 0}
		<nav aria-label="Paths and skills">{@render rows(items, 0)}</nav>
	{/if}
</ViewDrawer>

<style>
	.field {
		position: relative;
		flex: 1;
		min-width: 0;
	}

	input {
		display: block;
		width: 100%;
		height: 44px;
		/* Text stops 8px before the fill of the Clear button. */
		padding: 0 48px 0 var(--space-3);
		border: 1px solid var(--color-border-default);
		border-radius: var(--radius-control);
		background: var(--color-surface-hover);
		color: var(--color-text-primary);
		font-size: var(--text-body-size);
		line-height: var(--text-body-line);
	}

	input::placeholder {
		color: var(--color-text-secondary);
	}

	input::-webkit-search-cancel-button {
		display: none;
	}

	input:focus-visible {
		outline: 2px solid var(--color-focus-ring);
		outline-offset: 0;
	}

	.clear {
		position: absolute;
		inset: 0 0 0 auto;
	}

	.empty {
		padding: var(--space-2) var(--edge-left, var(--space-screen-edge)) var(--space-4);
		color: var(--color-text-secondary);
		font-size: var(--text-body-size);
		line-height: var(--text-body-line);
		text-wrap: wrap;
	}

	.query {
		color: var(--color-text-primary);
		overflow-wrap: anywhere;
	}

	nav {
		padding-bottom: var(--space-6);
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	/* A level's rows start one slot further in. Its line runs down the middle of the parent's slot. */
	.level {
		--slot: var(--space-6);
		--line: color-mix(in srgb, var(--hue) 40%, transparent);
		position: relative;
	}

	.level .level::before {
		content: '';
		position: absolute;
		top: 0;
		bottom: var(--space-3);
		left: calc(var(--edge-left) + (var(--level) - 1) * var(--slot) + var(--slot) / 2);
		width: 1px;
		background: var(--line);
	}

	li {
		--line: color-mix(in srgb, var(--hue) 40%, transparent);
	}

	.row {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--space-2);
		width: 100%;
		min-height: 44px;
		padding: var(--space-2) var(--edge-right) var(--space-2) calc(var(--edge-left) + var(--level) * var(--space-6));
		color: var(--color-text-primary);
		font-size: var(--text-body-size);
		line-height: var(--text-body-line);
		border: 0;
		border-radius: 0;
		background: none;
		text-align: left;
		text-decoration: none;
		text-wrap: wrap;
	}

	li.branch > .row {
		font-size: var(--text-heading-size);
		line-height: var(--text-heading-line);
	}

	/* The branch's rows carry its hue; a nested row draws a short tick from the line to its slot. */
	.level .level > li > .row::before {
		content: '';
		position: absolute;
		top: 50%;
		left: calc(var(--edge-left) + (var(--level) - 1) * var(--space-6) + var(--space-6) / 2);
		width: calc(var(--space-6) / 2 - var(--space-1));
		height: 1px;
		background: var(--line);
	}

	.row:focus-visible {
		outline-offset: -2px;
	}

	.slot {
		display: grid;
		place-items: center;
		flex: none;
		width: var(--space-6);
		height: var(--space-6);
	}

	.chevron {
		display: grid;
		transition: transform var(--dur-state) var(--ease);
	}

	.chevron.collapsed {
		transform: rotate(-90deg);
	}

	.text {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.line {
		display: block;
		color: var(--color-text-secondary);
		font-size: 14px;
		line-height: 20px;
	}

	strong {
		font-weight: 600;
	}

	.next {
		--hover-fill: color-mix(in srgb, var(--hue) 16%, transparent);
		--pressed-fill: color-mix(in srgb, var(--hue) 24%, transparent);
		background: color-mix(in srgb, var(--hue) 10%, transparent);
		box-shadow: inset 3px 0 0 var(--hue);
	}

	.inert {
		color: var(--color-text-secondary);
	}

	.plus {
		flex: none;
		stroke: var(--color-text-secondary);
	}
</style>
