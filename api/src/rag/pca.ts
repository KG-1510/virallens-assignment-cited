/** Projects vectors onto their top two principal components, scaled to [-1, 1]. */
export function pca2d(vectors: number[][]): [number, number][] {
  const n = vectors.length;
  const d = vectors[0]?.length ?? 0;
  if (n === 0) return [];
  if (n === 1) return [[0, 0]];

  const mean = new Float64Array(d);
  for (const v of vectors) for (let j = 0; j < d; j++) mean[j]! += v[j]! / n;
  const X = vectors.map((v) => Float64Array.from(v, (x, j) => x - mean[j]!));

  const component = (deflate?: Float64Array) => {
    // Deterministic start so the map looks the same on every load.
    let w = Float64Array.from({ length: d }, (_, j) => Math.sin(j * 12.9898 + (deflate ? 1 : 0)) + 0.01);
    for (let iter = 0; iter < 40; iter++) {
      const next = new Float64Array(d);
      for (const x of X) {
        let dot = 0;
        for (let j = 0; j < d; j++) dot += x[j]! * w[j]!;
        for (let j = 0; j < d; j++) next[j]! += dot * x[j]!;
      }
      if (deflate) {
        let dot = 0;
        for (let j = 0; j < d; j++) dot += next[j]! * deflate[j]!;
        for (let j = 0; j < d; j++) next[j]! -= dot * deflate[j]!;
      }
      const norm = Math.sqrt(next.reduce((s, x) => s + x * x, 0)) || 1;
      w = next.map((x) => x / norm);
    }
    return w;
  };

  const a = component();
  const b = component(a);
  const project = (w: Float64Array) => X.map((x) => x.reduce((s, v, j) => s + v * w[j]!, 0));
  const scale = (vals: number[]) => {
    const max = Math.max(...vals.map(Math.abs)) || 1;
    return vals.map((v) => v / max);
  };
  const xs = scale(project(a));
  const ys = scale(project(b));
  return xs.map((x, i) => [x, ys[i]!]);
}
