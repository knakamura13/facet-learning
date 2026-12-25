<!--
	The offline notice (issue #222, from the FigCraft decision logs). On a phone it is a strip under the
	header or top bar; on desktop and landscape it is a 44px box with the header buttons' Night fill. Both
	hold the same parts: a cloud icon, the text, and a borderless 44px close X. Closing it leaves the
	`OfflineGhost` button, which reopens it. The same notice says "Can't sync" after two failed syncs, and
	says so when the browser's storage is full.

	The screen decides the width: the strip fills its parent, and the box fills it too unless `hug` is
	set (the home header, where the box takes its text's width). The layout comes from `static/layout.js`.
-->
<script lang="ts">
	import NoticeBox from './NoticeBox.svelte';
	import { closeNotice, keepFocus, NOTICE_TEXT, noticeKind, noticeOpen, offlineNotice } from './noticeState.svelte';

	let { hug = false }: { hug?: boolean } = $props();

	const kind = $derived(noticeKind());
	let close: HTMLButtonElement | undefined = $state();

	// Reopening from the ghost moves focus to the close control, which takes the ghost's place.
	$effect(() => {
		if (close && offlineNotice.focus === 'close') {
			close.focus();
			offlineNotice.focus = null;
		}
	});

	// Before the DOM updates, while the close control is still there to lose focus.
	$effect.pre(() => {
		if (kind === null) keepFocus(close);
	});
</script>

{#if kind && noticeOpen()}
	<!-- Starlight for offline, Mist for something that went wrong (the log). Rose is never used. -->
	<NoticeBox icon={kind === 'offline' ? 'cloud-off' : 'cloud-alert'} failed={kind !== 'offline'} text={NOTICE_TEXT[kind]} {hug} onclose={closeNotice} bind:close />
{/if}
