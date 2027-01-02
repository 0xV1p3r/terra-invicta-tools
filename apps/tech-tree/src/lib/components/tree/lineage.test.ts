import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TreeEdge, TreeGraph, TreeNode } from '#lib/api.ts';
import { buildScene, importanceOf, lineageOf } from './scene';

vi.mock('./flags', () => ({ activeFlags: () => [] }));

/** Path2D stand-in that records which edge paths were added (by identity). */
class FakePath {
	added: FakePath[] = [];
	moveTo() {}
	lineTo() {}
	arcTo() {}
	arc() {}
	bezierCurveTo() {}
	addPath(p: FakePath) {
		this.added.push(p);
	}
}
beforeEach(() => vi.stubGlobal('Path2D', FakePath));
afterEach(() => vi.unstubAllGlobals());

const node = (key: string, column: number, y = 0): TreeNode => ({
	key,
	x: column * 300,
	y,
	dataName: key,
	kind: 'tech',
	name: key,
	category: 'Energy',
	cost: 0,
	column,
	properties: [],
	flags: {
		scenarioSpecific: false,
		variesByScenario: false,
		dlc: false,
		factionLocked: false,
		endGame: false,
		repeatable: false,
		obtainable: true
	}
});
const edge = (from: string, to: string, alternative = false): TreeEdge => ({
	from,
	to,
	alternative,
	redundant: false,
	points: []
});

// a → b → d, c → d, d → e, x unrelated; b's sibling branch a → s.
function scene() {
	const graph: TreeGraph = {
		nodes: [
			node('a', 0),
			node('c', 0, 200),
			node('x', 0, 400),
			node('b', 1),
			node('s', 1, 200),
			node('d', 2),
			node('e', 3)
		],
		edges: [edge('a', 'b'), edge('b', 'd'), edge('c', 'd', true), edge('d', 'e'), edge('a', 's')],
		bands: [],
		anyOf: [],
		nodeWidth: 200,
		nodeHeight: 100,
		root: null,
		totalCost: 0
	};
	return buildScene(graph, { hideRedundant: false });
}

it('walks ancestors and descendants separately, leaving sibling branches out', () => {
	const s = scene();
	const l = lineageOf(s, 'd');
	expect([...l.nodes].sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
	const solid = (l.bundled.solid as unknown as FakePath).added.length;
	const dashed = (l.bundled.dashed as unknown as FakePath).added.length;
	expect([solid, dashed]).toEqual([3, 1]);
	expect([...lineageOf(s, 'b').nodes].sort()).toEqual(['a', 'b', 'd', 'e']);
	expect([...lineageOf(s, 'x').nodes]).toEqual(['x']);
	expect(lineageOf(s, 'missing').nodes.size).toBe(0);
});

it('gives the same lineage on repeated calls', () => {
	const s = scene();
	const first = lineageOf(s, 'b');
	const again = lineageOf(s, 'b');
	expect([...again.nodes].sort()).toEqual([...first.nodes].sort());
});

it('counts direct and indirect dependents', () => {
	const s = scene();
	const importance = importanceOf(s);
	expect(Object.fromEntries(importance)).toEqual({ a: 4, b: 2, c: 2, d: 1, e: 0, s: 0, x: 0 });
	expect(importanceOf(s)).toBe(importance);
});
