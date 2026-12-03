<!--
	The summary's misses (lesson Round 6): an open list with hairline dividers and no header, one
	`MissRow` each. A Review spans branches, so it names each miss's path as a second line, and the row
	takes that branch's hue (#217).
-->
<script lang="ts">
	import type { MissedQuestion } from '#lib/domain/lesson.ts';
	import MissRow from './MissRow.svelte';

	let {
		misses,
		id,
		place
	}: {
		misses: readonly MissedQuestion[];
		id?: string;
		/** Where a miss sits in the tree, shown under its question in the branch hue. */
		place?: (miss: MissedQuestion) => { title: string; branch: string | null } | null;
	} = $props();
</script>

<ul class="misses" {id} aria-label="Missed questions">
	{#each misses as miss (`${miss.deckId}/${miss.questionId}`)}
		{@const where = place?.(miss) ?? null}
		<li class="miss" data-branch={where?.branch ?? undefined}><MissRow {miss} {where} /></li>
	{/each}
</ul>

<style>
	.misses {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.miss {
		border-top: 1px solid var(--color-border-default);
	}

	.miss:first-child {
		border-top: 0;
	}
</style>
