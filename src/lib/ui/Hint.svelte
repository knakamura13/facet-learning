<!--
	A first-time hint (#214): one Mist line, 14/20 Medium. Each hint shows once per device; the
	lesson screen decides when (`hintFor` in lesson.ts).
-->
<script lang="ts">
	import { HINT_TEXT, type HintId } from '#lib/domain/hints.ts';

	let { id }: { id: HintId } = $props();
</script>

<p class="hint" data-hint={id}>{HINT_TEXT[id]}</p>

<style>
	.hint {
		color: var(--color-text-secondary);
		font-size: var(--text-label-size);
		line-height: var(--text-label-line);
		font-weight: var(--text-label-weight);
		text-align: center;
	}
</style>
