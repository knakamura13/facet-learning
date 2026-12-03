/**
 * The topic tags a question may carry. A fixed list keeps out near-duplicates
 * ("queue" and "queues"). To add a topic, add it here.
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
