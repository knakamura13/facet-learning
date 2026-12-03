import { localDay } from '#lib/domain/days.ts';

/**
 * The learner's local date, kept current while a page stays open: checked every minute and when
 * the tab comes back into view. Derived screens read it, so "Retake tomorrow", due counts and
 * missed marks move on at midnight without waiting for another answer or a sync (#207).
 */
class Today {
	value = $state(localDay(new Date()));
	#watchers = 0;
	#stop: (() => void) | null = null;

	/** Starts watching the clock while at least one page needs it; returns the stop function. */
	watch(): () => void {
		this.#watchers += 1;
		if (this.#watchers === 1) {
			const tick = () => {
				const now = localDay(new Date());
				if (now !== this.value) this.value = now;
			};
			const timer = setInterval(tick, 60_000);
			const page = typeof document === 'undefined' ? null : document;
			page?.addEventListener('visibilitychange', tick);
			tick();
			this.#stop = () => {
				clearInterval(timer);
				page?.removeEventListener('visibilitychange', tick);
			};
		}
		return () => {
			this.#watchers -= 1;
			if (this.#watchers === 0) {
				this.#stop?.();
				this.#stop = null;
			}
		};
	}
}

export const today = new Today();
