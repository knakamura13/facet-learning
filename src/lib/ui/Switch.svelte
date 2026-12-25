<!--
	A Settings switch row (lesson decisions log, 2026-11-26): the name, one line of Mist text under
	it, and the switch at the right end. A native checkbox with role="switch" under a drawn track,
	so it toggles with Space and reads as on or off. The whole row is the label, a 44px+ target.
	The thumb takes the filled-button label color so it stands out on the lit track.
-->
<script lang="ts">
	let { label, hint, checked, onchange }: { label: string; hint: string; checked: boolean; onchange: (checked: boolean) => void } = $props();

	const id = $props.id();
</script>

<label class="row pressable list-row" title={checked ? 'Turn this off' : 'Turn this on'}>
	<span class="copy">
		<span class="name" id="{id}-name">{label}</span>
		<span class="hint" id="{id}-hint">{hint}</span>
	</span>
	<span class="switch">
		<input
			type="checkbox"
			role="switch"
			aria-labelledby="{id}-name"
			aria-describedby="{id}-hint"
			{checked}
			onchange={(event) => onchange(event.currentTarget.checked)}
		/>
		<span class="track" aria-hidden="true"></span>
	</span>
</label>

<style>
	.row {
		display: flex;
		align-items: center;
		gap: var(--space-4);
		min-height: 56px;
		padding-block: var(--space-3);
	}

	.copy {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.name {
		font-size: var(--text-body-size);
		line-height: var(--text-body-line);
		font-weight: var(--text-label-weight);
	}

	.hint {
		color: var(--color-text-secondary);
		font-size: var(--text-caption-size);
		line-height: var(--text-caption-line);
	}

	.switch {
		position: relative;
		flex: none;
		width: 48px;
		height: 28px;
	}

	.switch input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.track {
		display: block;
		height: 28px;
		border: 1px solid var(--color-border-strong);
		border-radius: var(--radius-round);
		background: var(--color-surface-inset);
		pointer-events: none;
		transition:
			background-color var(--dur-state) var(--ease),
			border-color var(--dur-state) var(--ease);
	}

	.track::after {
		content: '';
		position: absolute;
		top: 4px;
		left: 4px;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		background: var(--color-text-secondary);
		transition:
			transform calc(var(--dur-state) * var(--shift)) var(--ease),
			background-color var(--dur-state) var(--ease);
	}

	.switch:has(input:checked) .track {
		border-color: var(--color-action-primary);
		background: var(--color-action-primary);
	}

	.switch:has(input:checked) .track::after {
		background: var(--color-action-on-primary);
		transform: translateX(20px);
	}

	.switch:has(input:focus-visible) .track {
		outline: 2px solid var(--color-focus-ring);
		outline-offset: 2px;
	}
</style>
