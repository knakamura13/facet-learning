<!--
	Settings (UI build 19, lesson decisions log 2026-11-26 and 2026-11-28, tree home log 2026-11-27): a
	full-screen view on the phone and the 400px right drawer elsewhere, both through ViewDrawer. Rows:
	an 'Offline' card first while offline; Preferences (switches); Content ('Depth' and 'Flagged
	questions', each opening a view); Account. Depth and Flagged questions replace the drawer's content
	with a back control, except that Depth is a bottom sheet in phone portrait. A flag opens its own
	sheet. What each row reads and writes lives in the stores; this file only draws it.
-->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import type { Curriculum } from '#lib/content/curriculum.ts';
	import { DEFAULT_LEVEL, type Depth } from '#lib/content/depth.ts';
	import type { Deck } from '#lib/content/schema.ts';
	import { issueUrl } from '#lib/flags/issueUrl.ts';
	import { closeLayer, layer, openLayer } from '#lib/nav/layers.svelte.ts';
	import { learnerDepth, preferences, setPreference } from '#lib/preferences/store.svelte.ts';
	import { DEPTH_LEVELS, depthTitle } from '#lib/settings/depthLevels.ts';
	import { flagEntries, type FlagEntry } from '#lib/settings/flagEntries.ts';
	import { setShortcuts, shortcuts } from '#lib/settings/shortcuts.svelte.ts';
	import { storage } from '#lib/storage/full.svelte.ts';
	import { getRepository, type Flag } from '#lib/storage/index.ts';
	import { account, signOut, syncSoon } from '#lib/sync/store.svelte.ts';
	import Button from './Button.svelte';
	import { effects } from './effects.svelte';
	import Icon from './Icon.svelte';
	import { NOTICE_TEXT } from './noticeState.svelte';
	import Sheet from './Sheet.svelte';
	import Switch from './Switch.svelte';
	import ViewDrawer from './ViewDrawer.svelte';

	let { curriculum, loadDeck, opener, open = $bindable(false) }: {
		curriculum: Curriculum;
		/** Loads one deck, for the text of a flagged question. */
		loadDeck: (deckId: string) => Promise<Deck | undefined>;
		opener: HTMLButtonElement | undefined;
		open?: boolean;
	} = $props();

	type View = 'settings' | 'depth' | 'flags';
	// Depth, Flagged questions and a flag's sheet are layers over Settings, so Back goes up one level.
	const view = $derived<View>(layer('depth') ? 'depth' : layer('flags') ? 'flags' : 'settings');

	// Phone portrait is the one layout where Depth is a sheet: `layout.js` marks it on <html>.
	let portrait = $state(false);
	// Only a device that can vibrate gets the Haptics switch.
	let canVibrate = $state(false);
	function measure() {
		portrait = document.documentElement.dataset.view === 'fullscreen';
		canVibrate = typeof navigator.vibrate === 'function';
	}
	$effect(measure);

	$effect(() => {
		if (!open) signOutFailed = false;
	});

	// The last Sign out did not reach the server or failed there, so the account is still signed in.
	let signOutFailed = $state(false);
	let signedOutLine = $state<HTMLElement>();
	async function leaveAccount() {
		signOutFailed = false;
		const before = document.activeElement;
		signOutFailed = !(await signOut());
		if (signOutFailed) return;
		// The Sign out button is gone, so focus goes to the line that says so, which reads it out. Focus
		// the learner moved elsewhere while waiting stays there.
		await tick();
		const now = document.activeElement;
		if (now === before || now === document.body) signedOutLine?.focus();
	}

	const title = $derived(view === 'flags' ? 'Flagged questions' : view === 'depth' && !portrait ? 'Depth' : 'Settings');

	// ---- Depth ----
	// The level the rest of the app applies is read from storage on every use (`learnerDepth`), so the row
	// reads it the same way: after a change made in another tab, and when storage refuses a write, it
	// still names the level the tree and lessons use. Read again whenever the view comes into sight.
	let level = $state<Depth>(DEFAULT_LEVEL);
	let draft = $state<Depth>(DEFAULT_LEVEL);
	$effect(() => {
		if (open && view === 'settings') level = learnerDepth();
	});

	// The choices start from the applied level, however the view was opened.
	$effect(() => {
		if (view === 'depth') draft = level = untrack(learnerDepth);
	});

	function saveDepth() {
		setPreference('depth', draft);
		void closeLayer('depth');
	}

	// ---- Flagged questions ----
	let flags = $state<Flag[]>([]);
	let decks = $state<ReadonlyMap<string, Deck>>(new Map());
	const entries = $derived(flagEntries(flags, curriculum, decks));
	// The flag's id, not a copy of its entry: the title arrives when its deck loads, and a sync can
	// change or remove the flag while its sheet is open.
	let pickedId = $state<string>();
	$effect.pre(() => {
		// Kept after the sheet closes, so its text stays while it slides away.
		pickedId = layer('flag')?.id ?? untrack(() => pickedId);
	});
	const picked = $derived(entries.find((entry) => entry.flag.id === pickedId));
	const flagSheetOpen = $derived(layer('flag') !== undefined && picked !== undefined);
	// Focus goes back to the row by hand when its sheet closes: Safari never focuses a tapped button.
	let flagRow: HTMLButtonElement | undefined;
	let depthRow = $state<HTMLButtonElement>();
	let listRoot = $state<HTMLElement>();

	// The list is read when the view opens, and again when a sync brings flags from another device.
	$effect(() => {
		if (view !== 'flags') return;
		void account.version;
		// A local copy: reading `flags` back here would make this effect depend on what it writes.
		const list = getRepository().flags();
		flags = list;
		const missing = [...new Set(list.map((flag) => flag.deckId))].filter((id) => !untrack(() => decks).has(id));
		for (const id of missing) {
			// A deck that fails to load leaves its flags titled by question id, which still opens.
			void loadDeck(id).then(
				(deck) => {
					if (deck) decks = new Map(untrack(() => decks)).set(id, deck);
				},
				() => undefined
			);
		}
	});

	// A flag removed here, on another device, or before Forward opened it again leaves no sheet to close.
	$effect(() => {
		if (view === 'flags' && layer('flag') && !picked) void closeLayer('flag');
	});

	function openFlag(entry: FlagEntry, row: HTMLButtonElement) {
		flagRow = row;
		void openLayer({ kind: 'flag', id: entry.flag.id });
	}

	async function removeFlag(entry: FlagEntry) {
		const repository = getRepository();
		repository.removeFlag(entry.flag.id);
		flags = repository.flags();
		syncSoon();
		// The row that opened the sheet is gone, so focus goes to the list instead of the page.
		await tick();
		listRoot?.focus();
	}
</script>

{#snippet depthChoices()}
	<fieldset class="levels">
		<legend class="visually-hidden">Depth</legend>
		{#each DEPTH_LEVELS as choice (choice.id)}
			<label class="level" class:pressable={draft !== choice.id} title={draft === choice.id ? undefined : 'Pick this depth'}>
				<input type="radio" name="depth" value={choice.id} checked={draft === choice.id} onchange={() => (draft = choice.id)} />
				<span class="dot" aria-hidden="true"></span>
				<span class="copy">
					<span class="name">{choice.title}</span>
					<span class="hint">{choice.description}</span>
				</span>
			</label>
		{/each}
	</fieldset>
{/snippet}

<ViewDrawer {opener} bind:open {title} onback={view === 'settings' || (view === 'depth' && portrait) ? undefined : () => void closeLayer(view === 'depth' ? 'depth' : 'flags')}>
	{#if view === 'flags'}
		<div class="flags" tabindex="-1" bind:this={listRoot}>
			{#if entries.length === 0}
				<p class="empty">Nothing flagged.</p>
			{:else}
				<ul class="rows">
					{#each entries as entry (entry.flag.id)}
						<li>
							<button type="button" class="flag pressable list-row" title="Open this flag" onclick={(event) => openFlag(entry, event.currentTarget)}>
								<span class="question">{entry.title}</span>
								{#if entry.pathTitle}
									<span class="path" style:color="var(--branch-{entry.branchId})">{entry.pathTitle}</span>
								{/if}
								{#if entry.flag.note}<span class="note">{entry.flag.note}</span>{/if}
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	{:else if view === 'depth' && !portrait}
		{@render depthChoices()}
		<div class="save"><Button title="Use this depth" onclick={saveDepth}>Save</Button></div>
	{:else}
		<div class="settings">
			{#if account.offline}
				<!-- The first row while offline (#222). It goes away on reconnect. -->
				<section class="offline" aria-labelledby="offline-heading">
					<h3 id="offline-heading">Offline</h3>
					<p>
						{storage.full
							? `${NOTICE_TEXT.full} Keep the app open until you reconnect, so they can sync.`
							: 'Answers are saved on this device and sync when you reconnect.'}
					</p>
				</section>
			{/if}

			<section aria-labelledby="preferences-heading">
				<h3 id="preferences-heading">Preferences</h3>
				<Switch
					label="Sound effects"
					hint="Short sounds on right and wrong answers."
					checked={preferences.sound}
					onchange={(on) => setPreference('sound', on)}
				/>
				{#if canVibrate}
					<Switch
						label="Haptics"
						hint="A short buzz on right and wrong answers."
						checked={preferences.haptics}
						onchange={(on) => setPreference('haptics', on)}
					/>
				{/if}
				<Switch
					label="Check on tap"
					hint="Tapping an answer checks it at once, with no Check button."
					checked={preferences.checkOnTap}
					onchange={(on) => setPreference('checkOnTap', on)}
				/>
				<Switch
					label="Single-key shortcuts"
					hint="1 to 9 choose an answer in a lesson."
					checked={shortcuts.enabled}
					onchange={setShortcuts}
				/>
				<Switch
					label="Reduce effects"
					hint="Slides become fades, and ambient motion stops."
					checked={effects.reduced}
					onchange={(on) => effects.set(on)}
				/>
			</section>

			<section aria-labelledby="content-heading">
				<h3 id="content-heading">Content</h3>
				<button type="button" class="nav pressable list-row" title="Choose the depth" bind:this={depthRow} onclick={() => void openLayer({ kind: 'depth' })}>
					<span class="name">Depth</span>
					<span class="value">{depthTitle(level)}</span>
					<span class="chevron" aria-hidden="true"><Icon name="chevron-down" /></span>
				</button>
				<button type="button" class="nav pressable list-row" title="Show the questions you flagged" onclick={() => void openLayer({ kind: 'flags' })}>
					<span class="name">Flagged questions</span>
					<span class="chevron" aria-hidden="true"><Icon name="chevron-down" /></span>
				</button>
			</section>

			{#if account.status === 'signedIn' || account.status === 'signedOut'}
				<section aria-labelledby="account-heading">
					<h3 id="account-heading">Account</h3>
					<div class="account">
						{#if account.status === 'signedIn'}
							<p class="who">{account.user?.email}</p>
							<button type="button" class="link text-link" title="Sign out on this device" onclick={() => void leaveAccount()}>Sign out</button>
						{:else}
							<p class="who" tabindex="-1" bind:this={signedOutLine}>Progress is on this device only</p>
							{#if account.offline}
								<!-- The hop below would end on the browser's own error page. -->
								<span class="link" role="link" aria-disabled="true">Sign in</span>
							{:else}
								<!-- A full navigation: the sign-in hop leaves the app for Google and returns. -->
								<a class="link text-link" title="Sign in with Google" href="/api/auth/google" data-sveltekit-reload>Sign in</a>
							{/if}
						{/if}
					</div>
					{#if signOutFailed && account.status === 'signedIn'}
						<p class="hint" role="alert">Sign-out didn't finish, so you're still signed in. Try again when you're online.</p>
					{/if}
				</section>
			{/if}
		</div>
	{/if}

	{#if portrait}
		<Sheet open={view === 'depth'} title="Depth" onclose={() => { void closeLayer('depth'); depthRow?.focus(); }}>
			{@render depthChoices()}
			{#snippet actions()}
				<Button title="Use this depth" onclick={saveDepth}>Save</Button>
			{/snippet}
		</Sheet>
	{/if}

	<Sheet open={flagSheetOpen} title={picked?.title ?? 'Flagged question'} onclose={() => { void closeLayer('flag'); flagRow?.focus(); }}>
		{#if picked}
			{#if picked.pathTitle}
				<p class="sheet-path" style:color="var(--branch-{picked.branchId})">{picked.pathTitle}</p>
			{/if}
			{#if picked.flag.stage === 'followUp'}<p class="sheet-note">Flagged on the follow-up question.</p>{/if}
			{#if picked.flag.note}<p class="sheet-note">{picked.flag.note}</p>{/if}
		{/if}
		{#snippet actions()}
			{#if picked}
				<Button href={issueUrl(picked.flag)} external title="Open a GitHub issue with this flag filled in">Open as GitHub issue</Button>
				<Button variant="secondary" title="Delete this flag" onclick={() => picked && void removeFlag(picked)}>Remove flag</Button>
			{/if}
		{/snippet}
	</Sheet>
</ViewDrawer>

<svelte:window onresize={measure} />

<style>
	.settings {
		display: flex;
		flex-direction: column;
		gap: var(--space-6);
		padding-bottom: var(--space-6);
	}

	h3 {
		/* Clear of the fill of the row under it. */
		margin-bottom: var(--space-2);
		color: var(--color-text-secondary);
		font-size: var(--text-caption-size);
		line-height: var(--text-caption-line);
		font-weight: var(--text-label-weight);
	}

	/* The Offline card (#222): a bordered row, Mist text. */
	.offline {
		padding: var(--space-3) var(--space-4);
		border: 1px solid var(--color-border-default);
		border-radius: var(--radius-card);
		background: var(--color-surface-inset);
	}

	.offline h3 {
		margin-bottom: 2px;
		color: var(--color-text-primary);
		font-size: var(--text-body-size);
		line-height: var(--text-body-line);
	}

	.offline p {
		color: var(--color-text-secondary);
		font-size: var(--text-caption-size);
		line-height: var(--text-caption-line);
	}

	/* A row that opens a view: name, the current value in Mist, a right chevron. */
	.nav {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 56px;
		text-align: left;
	}

	.nav .name {
		flex: 1;
	}

	.value {
		color: var(--color-text-secondary);
		font-size: var(--text-caption-size);
	}

	.chevron {
		display: grid;
		flex: none;
		color: var(--color-icon-muted);
		transform: rotate(-90deg);
	}

	.account {
		display: flex;
		align-items: center;
		gap: var(--space-4);
		min-height: 56px;
	}

	.who {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.who:focus {
		outline: none;
	}

	/* 'Sign in' and 'Sign out' sit at the row's right end as underlined text, a 44px target. */
	.link {
		display: inline-flex;
		flex: none;
		align-items: center;
		min-height: 44px;
		font-weight: var(--text-label-weight);
	}

	.link[aria-disabled] {
		color: var(--color-text-secondary);
	}

	/* The Depth choices: two squared cards with a radio, a title and one line. */
	.levels {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-width: 0;
		border: 0;
	}

	.level {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 64px;
		padding: var(--space-3) var(--space-4);
		border: 1px solid var(--color-border-default);
		border-radius: var(--radius-control);
		background: var(--color-surface-inset);
		cursor: pointer;
	}

	.level:has(input:checked) {
		border-color: var(--color-action-primary);
	}

	.level:has(input:focus-visible) {
		outline: 2px solid var(--color-focus-ring);
		outline-offset: 2px;
	}

	.level input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}

	.dot {
		flex: none;
		width: 20px;
		height: 20px;
		border: 2px solid var(--color-border-strong);
		border-radius: 50%;
	}

	.level:has(input:checked) .dot {
		border: 6px solid var(--color-action-primary);
	}

	.copy {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.name {
		font-weight: var(--text-label-weight);
	}

	.hint {
		color: var(--color-text-secondary);
		font-size: var(--text-caption-size);
		line-height: var(--text-caption-line);
	}

	.save {
		padding-top: var(--space-5);
	}

	/* Flagged questions: a plain list, hairline dividers. */
	.flags {
		outline: none;
	}

	.rows {
		list-style: none;
	}

	/* A row's fill keeps 8px clear of the dividers. */
	.rows li {
		padding-block: var(--space-2);
	}

	.rows li + li {
		border-top: 1px solid var(--color-border-default);
	}

	.flag {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding-block: var(--space-2);
		text-align: left;
	}

	.question {
		font-weight: var(--text-label-weight);
	}

	.path {
		font-size: var(--text-caption-size);
		line-height: var(--text-caption-line);
	}

	.note {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		color: var(--color-text-secondary);
		font-size: var(--text-caption-size);
		line-height: var(--text-caption-line);
		overflow-wrap: anywhere;
	}

	.empty {
		color: var(--color-text-secondary);
	}

	.sheet-path,
	.sheet-note {
		font-size: var(--text-label-size);
		line-height: var(--text-label-line);
		overflow-wrap: anywhere;
	}

	.sheet-note {
		color: var(--color-text-secondary);
	}
</style>
