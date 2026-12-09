import { describe, expect, it } from 'vitest';
import { hold } from './hold.ts';

const node = (id: string) => ({ id }) as unknown as Element;

describe('hold', () => {
	it('keeps the new element when the old one leaves after it', () => {
		let value: Element | undefined;
		const attach = hold((next) => (value = next));
		const [a, b] = [node('a'), node('b')];
		const leaveA = attach(a);
		attach(b);
		if (typeof leaveA === 'function') leaveA();
		expect(value).toBe(b);
	});

	it('clears when the element it holds leaves', () => {
		let value: Element | undefined;
		const attach = hold((next) => (value = next));
		const leave = attach(node('a'));
		if (typeof leave === 'function') leave();
		expect(value).toBeUndefined();
	});

	it('takes the new element when the old one leaves first', () => {
		let value: Element | undefined;
		const attach = hold((next) => (value = next));
		const [a, b] = [node('a'), node('b')];
		const leaveA = attach(a);
		if (typeof leaveA === 'function') leaveA();
		attach(b);
		expect(value).toBe(b);
	});
});
