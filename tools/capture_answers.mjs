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
	const one = () => weights[at++];
	const filter = (outputs, inputs, length, constant) => {
		const w = range(outputs).map(() => range(inputs).map(() => range(length).map(one)));
		const add = range(outputs).map(() => (constant ? one() : 0));
		// Before the first frame there was silence for so long that every filter has settled; `x[0]` stands for all of it.
		return (x, apart = 1) => x.map((_, t) => w.map((row, o) => add[o]
			+ sum(row.flatMap((places, i) => places.map((v, k) => v * x[Math.max(0, t - (length - 1 - k) * apart)][i])))));
	};
	return { one, filter, done: () => at === weights.length };
}

function wavenet(parts, weights, input) {
	const take = taker(weights);
	const cond = [0, ...input].map((v) => [v]);
	let feed = cond;
	let head = null;
	for (const { inputs, channels, outputs, length, constant, layers } of parts) {
		let x = take.filter(channels, inputs, 1, false)(feed);
		head ??= x.map(() => range(channels).map(() => 0));
		for (const [size, apart, curve, gated] of layers) {
			const wide = gated ? 2 * channels : channels;
			const filter = take.filter(wide, channels, size, true);
			const mixer = take.filter(wide, 1, 1, false)(cond);
			const one = take.filter(channels, channels, 1, true);
			const z = filter(x, apart).map((row, t) => row.map((v, o) => v + mixer[t][o]));
			const post = z.map((row) => range(channels).map((c) => curve(row[c]) * (gated ? sigmoid(row[channels + c]) : 1)));
			head = head.map((row, t) => row.map((v, c) => v + post[t][c]));
			const add = one(post);
			x = x.map((row, t) => row.map((v, c) => v + add[t][c]));
		}
		head = take.filter(outputs, channels, length, constant)(head);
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
