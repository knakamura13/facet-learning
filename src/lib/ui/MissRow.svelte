<!--
	One missed question (lesson Round 6): the question title, where it sits in the tree when the screen
	names it (a Review's path, an exam item's skills) in the branch hue, the pick with a rose '!', the
	answer with a branch check, and, when the question had one, a "Follow-up question" line whose icon
	shows how it went. The summaries' misses list and the split result's cards (#220) both use it.
-->
<script lang="ts">
	import type { MissedQuestion } from '#lib/domain/lesson.ts';
	import { plainText, renderInline } from '#lib/markdown/render.ts';
	import Icon from './Icon.svelte';

	let { miss, where = null }: { miss: MissedQuestion; where?: { title: string } | null } = $props();
</script>

<div class="row">
	<!-- renderInline escapes HTML first, so the output is safe to inject. -->
	<p class="question">{#if miss.heading}{@html renderInline(miss.heading)}{:else}{plainText(miss.prompt, 90)}{/if}</p>
	{#if where}<p class="place">{where.title}</p>{/if}
	<p class="line">
		<Icon name="missed" /><span><span class="visually-hidden">You picked:</span>{' '}{@html renderInline(miss.pickedText)}</span>
	</p>
	<p class="line">
		<Icon name="correct" /><span><span class="visually-hidden">The answer:</span>{' '}{@html renderInline(miss.correctText)}</span>
	</p>
	{#if miss.followUpCorrect !== null}
		<p class="line follow-up">
			<Icon name={miss.followUpCorrect ? 'correct' : 'missed'} />
			<span>Follow-up question<span class="visually-hidden">, {miss.followUpCorrect ? 'right' : 'missed'}</span></span>
		</p>
	{/if}
</div>

<style>
	.row {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 14px 0;
	}

	/* Frames 6443 and 30809: the question 16/24 SemiBold, the pick and answer 15/22. */
	.question {
		font-size: 16px;
		line-height: 24px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.place {
		color: var(--accent);
		font-size: 14px;
		line-height: 20px;
	}

	.line {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
		font-size: 15px;
		line-height: 22px;
		color: var(--color-text-primary);
	}

	.line :global(svg) {
		flex: none;
		margin-top: 3px;
	}

	.row :global(code) {
		font-family: var(--font-mono);
		font-size: 0.9375em;
		white-space: nowrap;
	}

	.row :global(code.long) {
		white-space: normal;
		overflow-wrap: anywhere;
	}

	.follow-up {
		color: var(--color-text-secondary);
		line-height: 20px;
	}
</style>
