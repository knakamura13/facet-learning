import { expect, test, type Locator, type Page, type ViewportSize } from '@playwright/test';
import { loadCurriculum } from '../src/lib/content/loadCurriculum.ts';
import {
	isCellStep,
	isChoiceQuestion,
	isDragPointersQuestion,
	isStepTraceQuestion,
	isTapCellQuestion,
	type Question,
	type StepTraceQuestion
} from '../src/lib/content/schema.ts';
import { addDays, localDay } from '../src/lib/domain/days.ts';
import { plainText } from '../src/lib/markdown/render.ts';
import { deck as reviewDeck, pathNode } from './helpers';
import { answerRight, answerWrong, cell, decks, next, onScreen, optionLabel, panel, pick, placePointer, primary, seenEveryDeck, settled, stepCount, summaryHeading } from './learn-helpers';
import { history, seed } from './seed';

// Portrait and landscape on every screen (#15), with the installed PWA on an iPhone first. Each test
// runs on all three projects. A phone test uses the device's whole screen where the project emulates
// a phone (Pixel 7, iPhone 16 Pro), as the installed app has it, and 390x844 on the desktop project;
// "rotating" swaps width and height, as turning the device does. What a browser cannot check is left
// for a real iPhone: the insets of the installed app in standalone mode and a real finger dragging a
// pointer.

const curriculum = loadCurriculum('content/curriculum', 'content/decks');
const paths = curriculum.branches.flatMap((branch) => branch.paths);
const deckOf = (id: string) => decks.find((candidate) => candidate.id === id)!;
const questionOf = (drill: { deckId: string; questionId: string }) => deckOf(drill.deckId).questions.find((question) => question.id === drill.questionId)!;

// With every deck seen once, a lesson opens on the deck's second question, in file order.
const MULTIPLE_CHOICE = reviewDeck.id; // ten multiple-choice cards
const TAP_CELL = 'arrays-and-strings-review'; // opens on a tap-the-cell card
const DRAG = 'boundary-search'; // opens on a drag-the-pointers card
const TRACE = 'growth-rates'; // opens on a three-step trace
const SHORT_LESSON = 'design-structures-review'; // five cards, the shortest lesson to a result

// The first checkpoint of Arrays and strings: five multiple-choice items.
const EXAM_PATH = paths.find((path) => path.id === 'arrays-and-strings')!;
const CHECKPOINT = EXAM_PATH.checkpoints[0]!;
const examDrills = curriculum.drills.filter((drill) => drill.pathId === EXAM_PATH.id && drill.disposition === 'exam');
const examQuestions = examDrills.map(questionOf);
const teachingOf = (pathId: string) =>
	curriculum.drills.filter((drill) => drill.pathId === pathId && (drill.disposition === 'keep' || drill.disposition === 'rewrite'));
const PRACTICE_PATH = 'exact-search';
const practiceQuestions = teachingOf(PRACTICE_PATH).map(questionOf);

type Sizes = { portrait: ViewportSize; landscape: ViewportSize };

/**
 * The phone's two orientations. On a phone project, its whole screen, as the installed app in
 * standalone mode has it (no browser bars); else 390x844.
 */
function phone(screen: ViewportSize | undefined, isMobile: boolean): Sizes {
	const portrait = isMobile && screen && screen.height > screen.width ? screen : { width: 390, height: 844 };
	return { portrait, landscape: { width: portrait.height, height: portrait.width } };
}

const layoutOf = (size: ViewportSize) => (size.width >= 1024 ? 'desktop' : size.width > size.height ? 'landscape' : 'portrait');

/** Waits for fades and slides to end, so boxes and states are read settled. */
const animationsDone = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))));

async function rotate(page: Page, size: ViewportSize) {
	await page.setViewportSize(size);
	await expect(page.locator('html')).toHaveAttribute('data-layout', layoutOf(size));
	await animationsDone(page);
}

// ---------------------------------------------------------------------------------------------
// Rotating mid-lesson keeps state.

/**
 * What a learner would notice change: the question, the progress, the picked tile, each cell's and
 * pointer's state, a trace's answered steps and step count, the feedback panel and the button under it.
 */
async function lessonState(page: Page) {
	await settled(page);
	await animationsDone(page);
	return page.evaluate(() => {
		const all = (selector: string) => [...document.querySelectorAll(selector)].filter((node) => node.closest('[data-leaving]') === null);
		const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
		const bar = document.querySelector('[role="progressbar"]');
		// The feedback panel is a section named by its verdict, so a region.
		const region = all('section[aria-label]').find((node) => /^(Correct|Not quite)$/.test(node.getAttribute('aria-label')!));
		return {
			progress: `${bar?.getAttribute('aria-valuenow')} of ${bar?.getAttribute('aria-valuemax')}`,
			heading: text(all('main h1')[0]),
			tiles: all('main fieldset label, main fieldset [role="radio"]').map(text),
			picked: all('main input:checked').map((input) => text((input as HTMLInputElement).labels?.[0])),
			pressed: all('main [aria-pressed="true"], main [aria-selected="true"]').map((node) => node.getAttribute('aria-label') ?? text(node)),
			cells: all('main [aria-label^="Index "]').map((node) => node.getAttribute('aria-label')),
			pointers: all('main [data-pointer]').map((node) => node.getAttribute('aria-label')),
			answeredSteps: all('[aria-label="Answered steps"] li').map(text),
			stepCount: text(all('main .count')[0]),
			feedback: region ? `${region.getAttribute('aria-label')}: ${(text(region) ?? '').slice(0, 200)}` : null,
			buttons: all('button')
				.filter((node) => (node as HTMLElement).checkVisibility())
				.map((node) => text(node))
				.filter((label) => /^(Check|Continue|Next step)$/.test(label ?? ''))
		};
	});
}

/** Turns the phone to landscape and back; the lesson reads the same at each stop. */
async function rotationKeeps(page: Page, sizes: Sizes) {
	const before = await lessonState(page);
	await rotate(page, sizes.landscape);
	expect(await lessonState(page), 'after turning to landscape').toEqual(before);
	await rotate(page, sizes.portrait);
	expect(await lessonState(page), 'after turning back to portrait').toEqual(before);
	return before;
}

/** Turns the phone with the feedback panel open: the panel and its Continue are still there after each turn. */
async function feedbackKeeps(page: Page, sizes: Sizes) {
	await expect(panel(page)).toBeVisible();
	const state = await rotationKeeps(page, sizes);
	expect(state.feedback).toMatch(/^(Correct|Not quite)/);
	expect(state.buttons).toEqual([expect.stringMatching(/^(Continue|Next step)$/)]);
	return state;
}

/** Check, turn with the panel open, Continue, and the lesson moves on. */
async function checkThenContinue(page: Page, sizes: Sizes, pool: readonly Question[], question: Question) {
	await primary(page).click();
	await feedbackKeeps(page, sizes);
	await continuesTo(page, pool, question);
}

/** Continue still works after the turns: the next question comes up. */
async function continuesTo(page: Page, pool: readonly Question[], question: Question) {
	await expect(primary(page)).toHaveText('Continue');
	await next(page);
	expect((await onScreen(page, [...pool])).id).not.toBe(question.id);
}

test.describe('rotating mid-lesson keeps state', () => {
	test('multiple choice: the picked tile, then the open feedback, then its follow-up', async ({ page, screen, isMobile }) => {
		await seenEveryDeck(page);
		const sizes = phone(screen, isMobile);
		await page.setViewportSize(sizes.portrait);
		const pool = deckOf(MULTIPLE_CHOICE).questions;
		await page.goto(`/play/${MULTIPLE_CHOICE}`);
		// One card answered first, so the progress has something to keep.
		const first = await onScreen(page, pool);
		if (!isChoiceQuestion(first)) throw new Error(`${first.id} is not multiple choice`);
		await pick(page, optionLabel(first, first.correct));
		await primary(page).click();
		await next(page);
		const question = await onScreen(page, pool);
		if (!isChoiceQuestion(question)) throw new Error(`${question.id} is not multiple choice`);
		const wrong = question.options.find((option) => option.id !== question.correct)!;
		await pick(page, optionLabel(question, wrong.id));
		const picked = await rotationKeeps(page, sizes);
		expect(picked.progress).toMatch(/^1 of /);
		expect(picked.picked).toEqual([plainText(wrong.text, 1000)]);
		await primary(page).click();
		await expect(panel(page)).toHaveAccessibleName('Not quite');
		await feedbackKeeps(page, sizes);
		// Continue opens the follow-up for the wrong pick.
		await primary(page).click();
		const followUp = question.followUps[wrong.id]!;
		await expect(page.getByRole('radio', { name: plainText(followUp.options[0]!.text, 1000), exact: true })).toBeVisible();
	});

	test('tap the cell: the tapped cell and its feedback', async ({ page, screen, isMobile }) => {
		await seenEveryDeck(page);
		const sizes = phone(screen, isMobile);
		await page.setViewportSize(sizes.portrait);
		const pool = deckOf(TAP_CELL).questions;
		await page.goto(`/play/${TAP_CELL}`);
		const question = await onScreen(page, pool);
		if (!isTapCellQuestion(question)) throw new Error(`${question.id} is not tap the cell`);
		// A tap answers at once, so the panel is open when the phone turns.
		await cell(page, question.misses[0]!.index).click();
		await expect(panel(page)).toHaveAccessibleName('Not quite');
		const state = await feedbackKeeps(page, sizes);
		expect(state.cells.join(' | ')).toMatch(/Index \d+, [^|]*(picked|wrong|missed|not right)/i);
		await continuesTo(page, pool, question);
	});

	test('drag the pointers: placed pointers, then the open feedback', async ({ page, screen, isMobile }) => {
		await seenEveryDeck(page);
		const sizes = phone(screen, isMobile);
		await page.setViewportSize(sizes.portrait);
		const pool = deckOf(DRAG).questions;
		await page.goto(`/play/${DRAG}`);
		const question = await onScreen(page, pool);
		if (!isDragPointersQuestion(question)) throw new Error(`${question.id} is not drag the pointers`);
		for (const pointer of question.pointers) await placePointer(page, pointer.name, pointer.correct);
		const placed = await rotationKeeps(page, sizes);
		for (const pointer of question.pointers) expect(placed.pointers.join(' | ')).toMatch(new RegExp(`at index ${pointer.correct}\\b`));
		await checkThenContinue(page, sizes, pool, question);
	});

	test('step-through trace: the answered steps, the step count, and the open step feedback', async ({ page, screen, isMobile }) => {
		await seenEveryDeck(page);
		const sizes = phone(screen, isMobile);
		await page.setViewportSize(sizes.portrait);
		const pool = deckOf(TRACE).questions;
		await page.goto(`/play/${TRACE}`);
		const question = await onScreen(page, pool);
		if (!isStepTraceQuestion(question)) throw new Error(`${question.id} is not a trace`);
		expect(question.steps.length).toBeGreaterThanOrEqual(3);
		await answerStep(page, question, 0, true);
		await page.getByRole('button', { name: 'Next step' }).click();
		await expect(stepCount(page)).toHaveText(`Step 2 of ${question.steps.length}`);
		const between = await rotationKeeps(page, sizes);
		expect(between.answeredSteps).toHaveLength(1);
		// The second step answered wrong: its feedback is open while the phone turns.
		await answerStep(page, question, 1, false);
		const open = await feedbackKeeps(page, sizes);
		expect(open.stepCount).toBe(`Step 2 of ${question.steps.length}`);
		for (let index = 1; index < question.steps.length - 1; index++) {
			await page.getByRole('button', { name: 'Next step' }).click();
			await answerStep(page, question, index + 1, true);
		}
		await continuesTo(page, pool, question);
	});

	test('mid-exam: the picked answer, then the open feedback', async ({ page, screen, isMobile }) => {
		const sizes = phone(screen, isMobile);
		await page.setViewportSize(sizes.portrait);
		await readyForExam(page);
		const question = await onScreen(page, examQuestions);
		if (!isChoiceQuestion(question)) throw new Error(`${question.id} is not multiple choice`);
		await pick(page, optionLabel(question, question.correct));
		await rotationKeeps(page, sizes);
		await checkThenContinue(page, sizes, examQuestions, question);
	});

	test('mid-review: the picked answer, then the open feedback', async ({ page, screen, isMobile }) => {
		const sizes = phone(screen, isMobile);
		await page.setViewportSize(sizes.portrait);
		await seed(page, history(3));
		await page.goto('/review');
		const pool = reviewDeck.questions;
		const question = await onScreen(page, pool);
		if (!isChoiceQuestion(question)) throw new Error(`${question.id} is not multiple choice`);
		await pick(page, optionLabel(question, question.correct));
		await rotationKeeps(page, sizes);
		await checkThenContinue(page, sizes, pool, question);
	});
});

/** Answers one trace step by tapping, right or wrong; a wrong cell is its first targeted miss or a neighbor. */
async function answerStep(page: Page, question: StepTraceQuestion, index: number, right: boolean) {
	const step = question.steps[index]!;
	await expect(stepCount(page)).toHaveText(`Step ${index + 1} of ${question.steps.length}`);
	if (isCellStep(step)) {
		const miss = step.misses?.[0]?.index ?? (step.correct === 0 ? 1 : step.correct - 1);
		await cell(page, right ? step.correct : miss).click();
	} else {
		const option = step.options.find((candidate) => (candidate.id === step.correct) === right)!;
		await page.getByRole('button', { name: plainText(option.text, 1000), exact: true }).click();
	}
}

/** Every teaching skill of the path mastered five days ago, so its checkpoint can be sat. */
async function readyForExam(page: Page) {
	const day = addDays(localDay(new Date()), -5);
	await seed(
		page,
		teachingOf(EXAM_PATH.id).map((drill) => ({
			id: `seed-${drill.questionId}`,
			at: `${day}T12:00:00.000Z`,
			day,
			deckId: drill.deckId,
			questionId: drill.questionId,
			pickedId: 'seeded',
			correct: true
		}))
	);
	await page.goto(`/exam/${CHECKPOINT.id}`);
	await expect(page.getByRole('banner').getByText(CHECKPOINT.title, { exact: true })).toBeVisible();
}

// ---------------------------------------------------------------------------------------------
// Every screen after rotating: nothing wider than the screen, the primary action in reach, and
// touch targets of at least 24x24 CSS px (WCAG 2.5.8), the primary action at least 44 tall, as the
// app's other buttons are (home-header, lesson-menu and offline specs).

type View = {
	name: string;
	/** Seeds and opens the screen at the current size; returns its primary action. */
	open: (page: Page) => Promise<Locator>;
};

/**
 * Check, or where the question has none (a cell or a trace step answers on tap), its first answer
 * button. A tile or a drag's cell is a radio, so only one of the two ever matches.
 */
const answerAction = (page: Page) => primary(page).or(page.locator('main fieldset').getByRole('button')).first();

const SCREENS: View[] = [
	{
		name: 'tree home',
		open: async (page) => {
			await page.goto('/');
			await expect(page.getByRole('button', { name: /^Foundations, / })).toBeVisible();
			return page.getByRole('button', { name: 'Search', exact: true });
		}
	},
	{
		name: 'path panel',
		open: async (page) => {
			await page.goto('/');
			const node = pathNode(page, EXAM_PATH.title);
			await expect(node).toHaveAccessibleName(new RegExp(`^${EXAM_PATH.title}, `));
			await node.dispatchEvent('click');
			const dialog = page.getByRole('dialog', { name: EXAM_PATH.title });
			await expect(dialog).toBeVisible();
			return dialog.locator('.primary');
		}
	},
	{
		name: 'lesson',
		open: async (page) => {
			await seenEveryDeck(page);
			await page.goto(`/play/${MULTIPLE_CHOICE}`);
			await onScreen(page, deckOf(MULTIPLE_CHOICE).questions);
			return primary(page);
		}
	},
	{
		name: 'feedback',
		open: async (page) => {
			await seenEveryDeck(page);
			await page.goto(`/play/${MULTIPLE_CHOICE}`);
			const question = await onScreen(page, deckOf(MULTIPLE_CHOICE).questions);
			if (!isChoiceQuestion(question)) throw new Error(`${question.id} is not multiple choice`);
			await pick(page, optionLabel(question, question.options.find((option) => option.id !== question.correct)!.id));
			await primary(page).click();
			await expect(panel(page)).toBeVisible();
			return primary(page);
		}
	},
	{
		name: 'lesson result',
		open: async (page) => {
			await seenEveryDeck(page);
			const pool = deckOf(SHORT_LESSON).questions;
			await page.goto(`/play/${SHORT_LESSON}`);
			// One miss, so the result lists it; the lesson may hold fewer cards than the deck.
			for (let index = 0; !(await summaryHeading(page).isVisible()); index++) {
				await expect(summaryHeading(page).or(page.locator('main fieldset').first())).toBeVisible();
				if (await summaryHeading(page).isVisible()) break;
				const question = await onScreen(page, pool);
				if (index === 0) await answerWrong(page, question);
				else await answerRight(page, question);
			}
			return page.getByRole('button', { name: 'Done', exact: true });
		}
	},
	{
		name: 'exam',
		open: async (page) => {
			await readyForExam(page);
			await onScreen(page, examQuestions);
			return primary(page);
		}
	},
	{
		name: 'review',
		open: async (page) => {
			await seed(page, history(3));
			await page.goto('/review');
			await onScreen(page, reviewDeck.questions);
			return primary(page);
		}
	},
	{
		name: 'practice',
		open: async (page) => {
			await page.goto(`/practice?path=${PRACTICE_PATH}`);
			await onScreen(page, practiceQuestions);
			return answerAction(page);
		}
	},
	{
		name: 'settings',
		open: async (page) => {
			await page.goto('/settings');
			const view = page.locator('dialog:not(.sheet)');
			await expect(view).toBeVisible();
			return view.getByRole('button', { name: 'Close' });
		}
	}
];

type Target = { name: string; x: number; y: number; width: number; height: number; inline: boolean; scroller: number; onScreen: boolean };

/**
 * Every visible control, on screen or scrolled out of sight in the page or a pane: links, buttons,
 * form fields and widgets with a role. A visually hidden input is measured by its label, which is
 * what the finger hits. Each records its nearest scroll container, since only targets that scroll
 * together keep their distance apart.
 */
function visibleTargets(page: Page): Promise<Target[]> {
	return page.evaluate(() => {
		const selector = [
			'a[href]',
			'button',
			'input:not([type="hidden"])',
			'select',
			'textarea',
			'summary',
			'[role="button"]',
			'[role="link"]',
			'[role="radio"]',
			'[role="checkbox"]',
			'[role="switch"]',
			'[role="tab"]',
			'[role="slider"]',
			'[role="menuitem"]',
			'[tabindex]:not([tabindex="-1"])'
		].join(', ');
		const seen = new Set<Element>();
		const found: Target[] = [];
		const scrollers = new Map<Element | null, number>();
		const scrollerOf = (element: Element) => {
			let node = element.parentElement;
			while (node && node !== document.documentElement) {
				const { overflowX, overflowY } = getComputedStyle(node);
				if (/(auto|scroll)/.test(overflowX + overflowY)) break;
				node = node.parentElement;
			}
			const key = node === document.documentElement ? null : node;
			if (!scrollers.has(key)) scrollers.set(key, scrollers.size);
			return scrollers.get(key)!;
		};
		for (const node of document.querySelectorAll(selector)) {
			let target: Element = node;
			if (node instanceof HTMLInputElement && node.labels?.[0]) target = node.labels[0];
			if (seen.has(target)) continue;
			seen.add(target);
			if (target.closest('[inert], [aria-hidden="true"], [data-leaving]')) continue;
			if (!target.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
			const box = target.getBoundingClientRect();
			if (box.width < 1 || box.height < 1) continue;
			const onScreen = box.right > 0 && box.bottom > 0 && box.left < innerWidth && box.top < innerHeight;
			const name = (target.getAttribute('aria-label') ?? target.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 50) || target.tagName;
			found.push({ name, x: box.x, y: box.y, width: box.width, height: box.height, inline: getComputedStyle(target).display === 'inline', scroller: scrollerOf(target), onScreen });
		}
		return found;
	});
}

/**
 * WCAG 2.5.8: a target is at least 24x24, or a 24px circle on its center keeps clear of every other
 * target (and of the other undersized targets' circles). A link inline in a sentence is exempt.
 * Spacing is measured only against targets that scroll with it or are on screen with it now.
 */
function undersized(targets: Target[]) {
	const small = (target: Target) => target.width < 23.99 || target.height < 23.99;
	const center = (target: Target) => ({ x: target.x + target.width / 2, y: target.y + target.height / 2 });
	const toBox = (point: { x: number; y: number }, box: Target) =>
		Math.hypot(Math.max(box.x - point.x, 0, point.x - (box.x + box.width)), Math.max(box.y - point.y, 0, point.y - (box.y + box.height)));
	return targets
		.filter((target) => small(target) && !target.inline)
		.filter((target) =>
			targets.some((other) => {
				if (other === target) return false;
				if (other.scroller !== target.scroller && !(other.onScreen && target.onScreen)) return false;
				const here = center(target);
				return small(other) ? Math.hypot(here.x - center(other).x, here.y - center(other).y) < 24 : toBox(here, other) < 12;
			})
		)
		.map((target) => `${target.name} (${Math.round(target.width)}x${Math.round(target.height)})`);
}

async function expectFits(page: Page, primaryAction: Locator, where: string) {
	await animationsDone(page);
	const wide = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
	expect(wide.scroll, `${where}: the page scrolls sideways`).toBeLessThanOrEqual(wide.width);
	expect(undersized(await visibleTargets(page)), `${where}: targets under 24x24 without spacing`).toEqual([]);
	await primaryAction.scrollIntoViewIfNeeded();
	await expect(primaryAction, `${where}: the primary action is out of sight`).toBeInViewport({ ratio: 0.99 });
	const box = (await primaryAction.boundingBox())!;
	expect(box.height, `${where}: the primary action is under 44 tall`).toBeGreaterThanOrEqual(44);
	expect(box.width, `${where}: the primary action is under 44 wide`).toBeGreaterThanOrEqual(44);
}

test.describe('every screen fits after rotating', () => {
	for (const view of SCREENS) {
		test(`${view.name}: portrait, landscape, then portrait again`, async ({ page, screen, isMobile }) => {
			// A lesson result plays a whole lesson first.
			test.slow();
			const sizes = phone(screen, isMobile);
			await page.setViewportSize(sizes.portrait);
			const action = await view.open(page);
			await expectFits(page, action, `portrait ${sizes.portrait.width}x${sizes.portrait.height}`);
			await rotate(page, sizes.landscape);
			await expectFits(page, action, `landscape ${sizes.landscape.width}x${sizes.landscape.height}`);
			await rotate(page, sizes.portrait);
			await expectFits(page, action, `portrait again`);
		});
	}

	// Tablets and the desktop window, once, on the desktop project.
	for (const view of SCREENS) {
		test(`${view.name}: tablet portrait, tablet landscape, then desktop`, async ({ page }, testInfo) => {
			test.skip(testInfo.project.name !== 'desktop', 'tablet and desktop sizes run once, on the desktop project');
			test.slow();
			await page.setViewportSize({ width: 768, height: 1024 });
			const action = await view.open(page);
			await expectFits(page, action, 'tablet portrait 768x1024');
			for (const size of [
				{ width: 1024, height: 768 },
				{ width: 1440, height: 900 }
			]) {
				await rotate(page, size);
				await expectFits(page, action, `${size.width}x${size.height}`);
			}
		});
	}
});

// ---------------------------------------------------------------------------------------------
// Safe areas. Playwright cannot show a notch, but Chromium can report insets to CSS env() through
// the DevTools protocol (Emulation.setSafeAreaInsetsOverride). With the insets of an iPhone with a
// Dynamic Island, every control that stays put while the page scrolls sits inside the safe area,
// and the primary action does once its scroller reaches the end. WebKit has no such override, so
// on the iphone project only the viewport meta is checked; the real device check remains.

type Insets = { top: number; right: number; bottom: number; left: number };
// iPhone 16 Pro: the status bar and Dynamic Island in portrait, the island at one side in landscape.
const PORTRAIT_INSETS: Insets = { top: 62, right: 0, bottom: 34, left: 0 };
const LANDSCAPE_INSETS: Insets = { top: 0, right: 62, bottom: 21, left: 62 };

async function setInsets(page: Page, insets: Insets) {
	const session = await page.context().newCDPSession(page);
	await session.send('Emulation.setSafeAreaInsetsOverride' as never, { insets } as never);
	await session.detach();
}

/** Controls that stay put while the page scrolls, outside the safe area. The tree's own nodes pan with the map. */
function pinnedOutside(page: Page, insets: Insets) {
	return page.evaluate((safe) => {
		const scrolls = (node: Element) => {
			const style = getComputedStyle(node);
			const y = /(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1;
			const x = /(auto|scroll)/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 1;
			return y || x;
		};
		const pageScrolls = document.documentElement.scrollHeight > innerHeight + 1;
		const pinned = (node: Element) => {
			for (let at = node.parentElement; at && at !== document.documentElement; at = at.parentElement) {
				if (at !== document.body && scrolls(at)) return false;
				const position = getComputedStyle(at).position;
				if (position === 'fixed' || position === 'sticky') return true;
				if (at.tagName === 'DIALOG' && (at as HTMLDialogElement).open) return true;
			}
			return !pageScrolls;
		};
		// What the learner sees: a control with no fill or border is drawn by its contents (a header
		// button's 24px icon inside its 44px target), so its hit area may overhang the inset.
		const drawn = (node: Element) => {
			const style = getComputedStyle(node);
			const bare = style.backgroundColor === 'rgba(0, 0, 0, 0)' && style.backgroundImage === 'none' && parseFloat(style.borderTopWidth) === 0;
			const parts = bare ? [...node.children].map((child) => child.getBoundingClientRect()).filter((box) => box.width > 0 && box.height > 0) : [];
			if (parts.length === 0) return node.getBoundingClientRect();
			const left = Math.min(...parts.map((box) => box.left));
			const top = Math.min(...parts.map((box) => box.top));
			const right = Math.max(...parts.map((box) => box.right));
			const bottom = Math.max(...parts.map((box) => box.bottom));
			return new DOMRect(left, top, right - left, bottom - top);
		};
		const outside: string[] = [];
		for (const node of document.querySelectorAll('a[href], button, input:not([type="hidden"]), [role="button"], [role="radio"], [role="switch"]')) {
			if (node.closest('.nodes, [inert], [aria-hidden="true"], [data-leaving]')) continue;
			if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
			if (!pinned(node)) continue;
			const box = drawn(node);
			if (box.width < 2 || box.height < 2) continue;
			if (box.right <= 0 || box.bottom <= 0 || box.left >= innerWidth || box.top >= innerHeight) continue;
			const inside =
				box.left >= safe.left - 0.5 &&
				box.top >= safe.top - 0.5 &&
				box.right <= innerWidth - safe.right + 0.5 &&
				box.bottom <= innerHeight - safe.bottom + 0.5;
			if (!inside) {
				const name = (node.getAttribute('aria-label') ?? node.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) || node.tagName;
				outside.push(`${name} at ${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)}x${Math.round(box.height)}`);
			}
		}
		return outside;
	}, insets);
}

/** The primary action, its scrollers taken to the end, sits inside the safe area. */
async function primaryInside(page: Page, action: Locator, insets: Insets) {
	await action.evaluate((node) => {
		for (let at = node.parentElement; at; at = at.parentElement) at.scrollTop = at.scrollHeight;
	});
	await animationsDone(page);
	const box = (await action.boundingBox())!;
	const size = page.viewportSize()!;
	return {
		left: box.x >= insets.left - 0.5,
		top: box.y >= insets.top - 0.5,
		right: box.x + box.width <= size.width - insets.right + 0.5,
		bottom: box.y + box.height <= size.height - insets.bottom + 0.5
	};
}

test.describe('safe areas', () => {
	test('the viewport extends under the notch and the home indicator', async ({ page }) => {
		await page.goto('/');
		await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /viewport-fit=cover/);
		// The installed app draws under the status bar, so the layout must pad for it.
		await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toHaveAttribute('content', 'black-translucent');
	});

	for (const view of SCREENS) {
		test(`${view.name}: controls clear the insets in portrait and landscape`, async ({ page, browserName, screen, isMobile }) => {
			test.skip(browserName !== 'chromium', 'only Chromium can emulate safe-area insets');
			test.slow();
			const sizes = phone(screen, isMobile);
			await page.setViewportSize(sizes.portrait);
			await setInsets(page, PORTRAIT_INSETS);
			const action = await view.open(page);
			const inside = { left: true, top: true, right: true, bottom: true };
			for (const [size, insets, where] of [
				[sizes.portrait, PORTRAIT_INSETS, 'portrait'],
				[sizes.landscape, LANDSCAPE_INSETS, 'landscape'],
				[sizes.portrait, PORTRAIT_INSETS, 'portrait again']
			] as const) {
				await setInsets(page, insets);
				await rotate(page, size);
				expect(await pinnedOutside(page, insets), `${where}: pinned controls under an inset`).toEqual([]);
				expect(await primaryInside(page, action, insets), `${where}: the primary action under an inset`).toEqual(inside);
			}
		});
	}
});
