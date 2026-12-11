/**
 * Numerical tools for models without a closed form (ADR-0017): RK4 with a fixed step and
 * Gaussian elimination with partial pivoting for linear systems (circuits, pulleys).
 */
export type Derivative = (t: number, y: readonly number[]) => number[];

export function rk4Step(f: Derivative, t: number, y: readonly number[], h: number): number[] {
  const add = (a: readonly number[], b: readonly number[], k: number) =>
    a.map((v, i) => v + k * b[i]!);
  const k1 = f(t, y);
  const k2 = f(t + h / 2, add(y, k1, h / 2));
  const k3 = f(t + h / 2, add(y, k2, h / 2));
  const k4 = f(t + h, add(y, k3, h));
  return y.map((v, i) => v + (h / 6) * (k1[i]! + 2 * k2[i]! + 2 * k3[i]! + k4[i]!));
}

/**
 * Integrates from t0 to t1 with a fixed step; `stop` ends early (e.g. a slack thread) and the
 * returned time is where it happened. Samples every `every` steps for charts.
 */
export function integrate(opts: {
  f: Derivative;
  y0: readonly number[];
  t0?: number;
  t1: number;
  h: number;
  every?: number;
  stop?: (t: number, y: readonly number[]) => boolean;
}): { t: number; y: number[]; samples: { t: number; y: number[] }[] } {
  const { f, h } = opts;
  let t = opts.t0 ?? 0;
  let y = [...opts.y0];
  const every = Math.max(1, opts.every ?? 1);
  const samples = [{ t, y }];
  const n = Math.ceil((opts.t1 - t) / h - 1e-9);
  for (let i = 1; i <= n; i++) {
    const step = Math.min(h, opts.t1 - t);
    const next = rk4Step(f, t, y, step);
    if (opts.stop?.(t + step, next)) {
      // Locate the event inside the step by bisection, so it does not depend on the step size.
      let lo = 0;
      let hi = step;
      for (let k = 0; k < 60; k++) {
        const mid = (lo + hi) / 2;
        if (opts.stop(t + mid, rk4Step(f, t, y, mid))) hi = mid;
        else lo = mid;
      }
      y = rk4Step(f, t, y, hi);
      t += hi;
      samples.push({ t, y });
      break;
    }
    y = next;
    t += step;
    if (i % every === 0 || i === n) samples.push({ t, y });
  }
  return { t, y, samples };
}

/**
 * Solves A·x = b. Returns null when the matrix is singular (pivot below `eps` relative to the
 * largest entry): an undetermined system, e.g. a floating node or two ideal sources in parallel.
 */
export function solveLinear(
  A: readonly number[][],
  b: readonly number[],
  eps = 1e-12,
): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  const scale = Math.max(1e-300, ...A.flat().map(Math.abs));
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++)
      if (Math.abs(M[r]![col]!) > Math.abs(M[pivot]![col]!)) pivot = r;
    if (Math.abs(M[pivot]![col]!) <= eps * scale) return null;
    [M[col], M[pivot]] = [M[pivot]!, M[col]!];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const k = M[r]![col]! / M[col]![col]!;
      if (k === 0) continue;
      for (let c = col; c <= n; c++) M[r]![c]! -= k * M[col]![c]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}
