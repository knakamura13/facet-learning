<!--
	The flag sheet (lesson decisions log, 2026-11-26): 'Flag this question', the question's title in
	Mist, 'What looks wrong? (optional)' with a field, Save and Cancel. A bottom sheet in portrait,
	the centered dialog in landscape and on desktop (Sheet decides). Reopening on a flagged question
	shows its saved note.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { MAX_NOTE_LENGTH } from '#lib/storage/types.ts';
	import Button from './Button.svelte';
	import Sheet from './Sheet.svelte';

	let {
		open = $bindable(false),
		subject,
		note,
		onsave,
		onclose
	}: {
		open?: boolean;
		/** The question's title, shown under the sheet's own. */
		subject: string;
		/** The saved note when the question was flagged before. */
		note: string;
		onsave: (note: string) => void;
		onclose?: () => void;
	} = $props();

	let draft = $state('');
	const fieldId = $props.id();

	// Each opening starts from the saved note, so an abandoned edit does not linger.
	$effect(() => {
		if (open) draft = untrack(() => note);
	});

	function save() {
		onsave(draft);
		open = false;
	}
</script>

<Sheet bind:open title="Flag this question" {onclose}>
	<p class="subject">{subject}</p>
	<label class="label" for={fieldId}>What looks wrong? (optional)</label>
	<textarea id={fieldId} bind:value={draft} rows="4" maxlength={MAX_NOTE_LENGTH}></textarea>
	{#snippet actions()}
		<Button title="Save this flag" onclick={save}>Save</Button>
		<Button variant="secondary" title="Close without saving" onclick={() => (open = false)}>Cancel</Button>
	{/snippet}
</Sheet>

<style>
	.subject,
	.label {
		color: var(--color-text-secondary);
		font-size: var(--text-label-size);
		line-height: var(--text-label-line);
		font-weight: var(--text-label-weight);
	}

	.label {
		color: var(--color-text-primary);
	}

	textarea {
		display: block;
		width: 100%;
		padding: var(--space-3) var(--space-4);
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius-control);
		background: var(--color-surface-inset);
		font-size: var(--text-body-size);
		line-height: var(--text-body-line);
		resize: vertical;
	}

	/* A landscape phone is short: the field starts at two lines, and the dialog scrolls. */
	:global([data-layout="landscape"]) textarea {
		height: calc(2 * var(--text-body-line) + 2 * var(--space-3) + 2px);
	}
</style>
