<!--
	The ghost cloud button (issue #222): what is left once the offline notice is closed. A 44px target,
	no fill or border, the cloud in Mist (8:1 on Midnight). It shows the slashed cloud offline, and the
	"!" cloud after a failed sync or when storage is full. Tapping it reopens the notice. Drop it in a
	header, left of the screen's other buttons; it renders nothing otherwise.
-->
<script lang="ts">
	import Icon from './Icon.svelte';
	import { ghostShown, keepFocus, noticeKind, offlineNotice, reopenNotice, type NoticeKind } from './noticeState.svelte';

	const LABEL: Record<NoticeKind, string> = {
		full: 'Show the storage notice',
		offline: 'Show the offline notice',
		failed: 'Show the sync notice'
	};
	const kind = $derived(noticeKind());
	let button: HTMLButtonElement | undefined = $state();

	// Closing the notice moves focus here, since the control that was focused is gone.
	$effect(() => {
		if (button && offlineNotice.focus === 'ghost') {
			button.focus();
			offlineNotice.focus = null;
		}
	});

	$effect.pre(() => {
		if (kind === null) keepFocus(button);
	});
</script>

{#if kind && ghostShown()}
	<button
		type="button"
		class="ghost"
		bind:this={button}
		aria-label={LABEL[kind]}
		onclick={reopenNotice}
	>
		<Icon name={kind === 'offline' ? 'cloud-off' : 'cloud-alert'} />
	</button>
{/if}

<style>
	.ghost {
		display: grid;
		place-items: center;
		flex: none;
		width: 44px;
		height: 44px;
		border-radius: var(--radius-control);
		color: var(--color-text-secondary);
	}
</style>
