/**
 * The topic tags a question may carry. A fixed list keeps the Progress screen
 * from filling up with near-duplicates ("queue" and "queues", "Bfs"). To add a
 * topic, add it here and give it a label in `LABELS` below if the default
 * capitalization reads badly.
 */
export const TOPIC_TAGS = [
	'arrays-strings',
	'backtracking',
	'binary-search',
	'bfs',
	'bit-manipulation',
	'complexity',
	'dfs',
	'dp',
	'graph',
	'greedy',
	'grid',
	'hash-map',
	'heap',
	'intervals',
	'linked-list',
	'prefix-sum',
	'python',
	'queue',
	'recursion',
	'sliding-window',
	'sorting',
	'stack',
	'tree',
	'two-pointers'
] as const;

export type TopicTag = (typeof TOPIC_TAGS)[number];

const ACRONYMS = new Set(['bfs', 'dfs', 'dp']);
const LABELS = new Map([['arrays-strings', 'Arrays and strings']]);

/** "sliding-window" as "Sliding window", and acronyms in capitals. */
export function tagLabel(tag: string): string {
	const label = LABELS.get(tag);
	if (label) return label;
	if (ACRONYMS.has(tag)) return tag.toUpperCase();
	const text = tag.replace(/-/g, ' ');
	return text.charAt(0).toUpperCase() + text.slice(1);
}
