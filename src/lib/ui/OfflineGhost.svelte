<!--
	The ghost cloud button (issue #222): what is left once the offline notice is closed. A 44px target,
	no fill or border, the cloud in Mist (8:1 on Midnight). It shows the slashed cloud offline and the
	"!" cloud after a failed sync, and tapping it reopens the notice. Drop it in a header, left of the
	screen's other buttons; it renders nothing otherwise.
-->
<script lang="ts">
	import Icon from './Icon.svelte';
	import { ghostShown, keepFocus, noticeKind, offlineNotice, reopenNotice } from './noticeState.svelte';

	let button: HTMLButtonElement | undefined = $state();

	// Closing the notice moves focus here, since the control that was focused is gone.
	$effect(() => {
		if (button && offlineNotice.focus === 'ghost') {
			button.focus();
			offlineNotice.focus = null;
		}
	});

	$effect.pre(() => {
		if (noticeKind() === null) keepFocus(button);
	});
</script>

{#if ghostShown()}
	<button
		type="button"
		class="ghost"
		bind:this={button}
		aria-label={noticeKind() === 'offline' ? 'Show the offline notice' : 'Show the sync notice'}
		onclick={reopenNotice}
	>
		<Icon name={noticeKind() === 'offline' ? 'cloud-off' : 'cloud-alert'} />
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
