import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerCue, playAnswerSound, vibrateAnswer } from './feedback';

describe('answer cues', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('uses a different short cue for a right answer and a wrong one', () => {
		const right = answerCue(true);
		const wrong = answerCue(false);
		expect(right.vibrate).not.toEqual(wrong.vibrate);
		expect(right.tones.map((tone) => tone.frequency)).not.toEqual(wrong.tones.map((tone) => tone.frequency));
		for (const cue of [right, wrong]) {
			expect(cue.tones.length).toBeGreaterThan(0);
			for (const tone of cue.tones) expect(tone.duration).toBeLessThan(0.3);
		}
	});

	it('does nothing where audio or vibration is unavailable', () => {
		expect(() => playAnswerSound(true)).not.toThrow();
		expect(() => vibrateAnswer(false)).not.toThrow();
	});

	it('closes its audio context when the last tone ends, and not before', () => {
		const oscillators: { stopAt: number; onended?: () => void }[] = [];
		const close = vi.fn();
		const param = { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} };
		class FakeAudioContext {
			currentTime = 0;
			resume() {}
			close = close;
			createGain = () => ({ gain: param, connect() {} });
			createOscillator() {
				const osc = { stopAt: 0, frequency: param, connect() {}, start() {}, stop: (at: number) => void (osc.stopAt = at) };
				oscillators.push(osc);
				return osc;
			}
		}
		vi.stubGlobal('window', { AudioContext: FakeAudioContext });
		playAnswerSound(true);
		expect(oscillators.length).toBeGreaterThan(1);
		for (const osc of oscillators.sort((a, b) => a.stopAt - b.stopAt)) {
			expect(close).not.toHaveBeenCalled();
			osc.onended?.();
		}
		expect(close).toHaveBeenCalledOnce();
	});
});
