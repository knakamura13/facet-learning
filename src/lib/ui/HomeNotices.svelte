<!--
	The one notice slot of the home (issue #209): the sign-in notice after a failed sign-in, else the
	offline or can't-sync notice. A strip under the header on a phone, the compact box in the header row
	on desktop and landscape (`hug`). Both share `NoticeBox`; this only chooses which one shows.
-->
<script lang="ts">
	import NoticeBox from './NoticeBox.svelte';
	import OfflineNotice from './OfflineNotice.svelte';
	import { closeSignInNotice, SIGN_IN_TEXT, signInNotice } from './noticeState.svelte';

	let { hug = false, onclosed }: { hug?: boolean; /** Where focus goes when closing the sign-in notice removes the control that had it. */ onclosed?: () => void } = $props();

	function close() {
		closeSignInNotice();
		onclosed?.();
	}
</script>

{#if signInNotice.failure}
	<NoticeBox icon="cloud-alert" failed alert text={SIGN_IN_TEXT[signInNotice.failure]} {hug} onclose={close} />
{:else}
	<OfflineNotice {hug} />
{/if}
