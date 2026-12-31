// Calculates what the tiny made-up networks in captures/captures_tests.blood must give, in the plainest way and with nothing
// taken from captures/net.blood. Run `node tools/capture_answers.mjs` to print their weights and answers.
const { exp, tanh } = Math;
const sigmoid = (x) => 1 / (1 + exp(-x));
const leaky = (x) => (x > 0 ? x : 0.01 * x);
const range = (n) => Array.from({ length: n }, (_, i) => i);
const sum = (list) => list.reduce((a, b) => a + b, 0);

let seed = 827;
const made = (n) => range(n).map(() => ((seed = (seed * 16807) % 2147483647) % 121 - 60) / 100);

/** Weights one after the other, as in a file: by output, by input, by place in the filter, then the constants. */
function taker(weights) {
	let at = 0;
	const grows = !weights.length;
	const one = () => {
		if (grows) weights.push(...made(1));
		return weights[at++];
	};
	const filter = (outputs, inputs, length, constant, groups = 1) => {
		// With groups an output has weights only for the inputs of its own group.
		const group = (i, all) => Math.floor((i * groups) / all);
		const w = range(outputs).map((o) => range(inputs).map((i) => range(length).map(() => (group(o, outputs) === group(i, inputs) ? one() : 0))));
		const add = range(outputs).map(() => (constant ? one() : 0));
		// Before the first frame there was silence for so long that every filter has settled; `x[0]` stands for all of it.
		return (x, apart = 1) => x.map((_, t) => w.map((row, o) => add[o]
			+ sum(row.flatMap((places, i) => places.map((v, k) => v * x[Math.max(0, t - (length - 1 - k) * apart)][i])))));
	};
	// The input scales every channel in its own way; kind 2 also moves it.
	const film = (size, kind, cond) => {
		const [w, m] = range(2).map((k) => range(k < kind ? size : 0).map(one));
		const [b, d] = range(2).map((k) => range(k < kind ? size : 0).map(one));
		return (x) => (kind ? x.map((row, t) => row.map((v, c) => v * (w[c] * cond[t][0] + b[c]) + (kind === 2 ? m[c] * cond[t][0] + d[c] : 0))) : x);
	};
	return { one, filter, film, done: () => at === weights.length };
}

function wavenet(parts, weights, input) {
	const take = taker(weights);
	const cond = [0, ...input].map((v) => [v]);
	let feed = cond;
	let head = null;
	for (const { inputs, channels, outputs, length, constant, layers, middle = channels, groups = 1, next = 1, summed = 0, headGroups = 1, films = [] } of parts) {
		let x = take.filter(channels, inputs, 1, false)(feed);
		head ??= x.map(() => range(summed || middle).map(() => 0));
		for (const [size, apart, curve, gated] of layers) {
			const wide = gated ? 2 * middle : middle;
			const filter = take.filter(wide, channels, size, true, groups);
			const mixer = take.filter(wide, 1, 1, false);
			const one = next && take.filter(channels, middle, 1, true, next);
			const out = summed && take.filter(summed, middle, 1, true, headGroups);
			const film = [channels, wide, 1, wide, wide, middle, channels, summed].map((n, k) => take.film(n, films[k] ?? 0, cond));
			const mixed = film[3](mixer(film[2](cond)));
			const z = film[4](film[1](filter(film[0](x), apart)).map((row, t) => row.map((v, o) => v + mixed[t][o])));
			const post = film[5](z.map((row) => range(middle).map((c) => curve(row[c]) * (gated ? sigmoid(row[middle + c]) : 1))));
			const up = summed ? film[7](out(post)) : post;
			head = head.map((row, t) => row.map((v, c) => v + up[t][c]));
			const add = next ? film[6](one(post)) : x.map((row) => row.map(() => 0));
			x = x.map((row, t) => row.map((v, c) => v + add[t][c]));
		}
		head = take.filter(outputs, summed || middle, length, constant)(head);
		feed = x;
	}
	const scale = take.one();
	if (!take.done()) throw new Error("weights are left over");
	return head.slice(1).map(([v]) => scale * v);
}

function lstm(count, hidden, weights, input) {
	const { one, done } = taker(weights);
	const cells = range(count).map((l) => ({
		rows: range(4 * hidden).map(() => range((l ? hidden : 1) + hidden).map(one)),
		add: range(4 * hidden).map(one), h: range(hidden).map(one), c: range(hidden).map(one),
	}));
	const last = range(hidden).map(one);
	const add = one();
	if (!done()) throw new Error("weights are left over");
	return input.map((v) => {
		let x = [v];
		for (const cell of cells) {
			const from = [...x, ...cell.h];
			const z = cell.rows.map((row, r) => cell.add[r] + sum(row.map((w, k) => w * from[k])));
			const [i, f, g, o] = range(4).map((k) => z.slice(k * hidden, (k + 1) * hidden));
			cell.c = cell.c.map((c, k) => sigmoid(f[k]) * c + sigmoid(i[k]) * tanh(g[k]));
			x = cell.h = cell.c.map((c, k) => sigmoid(o[k]) * tanh(c));
		}
		return add + sum(last.map((w, k) => w * x[k]));
	});
}

const input = [0.5, -0.25, 0.8, 0, -0.9, 0.3, 0.1, -0.4, 0.7, 0.2];
const print = (name, weights, answer) => console.log(`${name}\n${weights.join(", ")}\n${answer.map((v) => v.toFixed(7)).join(", ")}\n`);
let w = made(131);
print("OLD", w, wavenet([
	{ inputs: 1, channels: 3, outputs: 2, length: 1, constant: false, layers: [[3, 1, tanh, false], [3, 2, tanh, false]] },
	{ inputs: 3, channels: 2, outputs: 1, length: 1, constant: true, layers: [[3, 4, tanh, false]] },
], w, input));
w = made(74);
print("NEW", w, wavenet([
	{ inputs: 1, channels: 2, outputs: 1, length: 3, constant: true, layers: [[2, 1, leaky, false], [4, 3, tanh, true]] },
], w, input));
w = made(160);
print("LSTM", w, lstm(2, 3, w, input));

/** The weights are made as they are needed. */
function printParts(name, parts) {
	const weights = [];
	const answer = wavenet(parts, weights, input);
	print(name, weights, answer);
}
printParts("GROUPS", [
	{ inputs: 1, channels: 6, outputs: 6, length: 1, constant: false, groups: 3, next: 2, layers: [[2, 1, tanh, false], [3, 2, leaky, true]] },
	{ inputs: 6, channels: 6, outputs: 1, length: 2, constant: true, groups: 6, next: 6, layers: [[2, 3, tanh, true]] },
]);
printParts("FILM", [
	{ inputs: 1, channels: 5, middle: 3, summed: 2, outputs: 1, length: 1, constant: true, films: [2, 1, 2, 2, 1, 2, 1, 2], layers: [[2, 1, tanh, false], [2, 2, tanh, true]] },
]);
printParts("SLIM", [
	{ inputs: 1, channels: 4, middle: 2, summed: 4, headGroups: 2, outputs: 3, length: 1, constant: false, layers: [[2, 1, tanh, false], [2, 2, tanh, true]] },
	{ inputs: 4, channels: 3, next: 0, outputs: 1, length: 1, constant: true, layers: [[3, 1, tanh, false]] },
]);
