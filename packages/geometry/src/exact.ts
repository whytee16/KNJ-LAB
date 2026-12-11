/**
 * Exact form of a computed value (ADR-0017, М-16): `4√3`, `32π/3`, `5/2`. Points are stored in
 * floating coordinates; a school answer is almost always p/q·√r or p/q·π, so the value is matched
 * against those forms with a tight tolerance. Returns TeX, or null when no simple form fits.
 */
const SQUAREFREE = (() => {
  const out: number[] = [];
  for (let r = 2; r <= 200; r++) {
    let ok = true;
    for (let k = 2; k * k <= r; k++) if (r % (k * k) === 0) ok = false;
    if (ok) out.push(r);
  }
  return out;
})();

function gcd(a: number, b: number): number {
  return b === 0 ? Math.abs(a) : gcd(b, a % b);
}

function fraction(x: number, maxDen = 12): [number, number] | null {
  for (let q = 1; q <= maxDen; q++) {
    const p = Math.round(x * q);
    if (Math.abs(p) > 100000) return null;
    if (Math.abs(p / q - x) <= 1e-9 * Math.max(1, Math.abs(x))) {
      const g = gcd(p, q) || 1;
      return [p / g, q / g];
    }
  }
  return null;
}

function tex(p: number, q: number, factor: string): string {
  const sign = p < 0 ? '-' : '';
  const a = Math.abs(p);
  const num = factor ? (a === 1 ? factor : `${a}${factor}`) : String(a);
  return q === 1 ? `${sign}${num}` : `${sign}\\frac{${num}}{${q}}`;
}

export interface ExactForm {
  tex: string;
  /** Plain text for readouts: «4√3», «32π/3». */
  text: string;
}

function text(p: number, q: number, factor: string): string {
  const sign = p < 0 ? '−' : '';
  const a = Math.abs(p);
  const num = factor ? (a === 1 ? factor : `${a}${factor}`) : String(a);
  return q === 1 ? `${sign}${num}` : `${sign}${num}/${q}`;
}

export function exactForm(x: number): ExactForm | null {
  if (!Number.isFinite(x)) return null;
  const f = fraction(x);
  if (f) return { tex: tex(f[0], f[1], ''), text: text(f[0], f[1], '') };
  for (const r of SQUAREFREE) {
    const g = fraction(x / Math.sqrt(r));
    if (g) return { tex: tex(g[0], g[1], `\\sqrt{${r}}`), text: text(g[0], g[1], `√${r}`) };
  }
  const pi = fraction(x / Math.PI);
  if (pi) return { tex: tex(pi[0], pi[1], '\\pi'), text: text(pi[0], pi[1], 'π') };
  for (const r of SQUAREFREE) {
    const g = fraction(x / Math.PI / Math.sqrt(r));
    if (g)
      return {
        tex: tex(g[0], g[1], `\\sqrt{${r}}\\pi`),
        text: text(g[0], g[1], `√${r}π`),
      };
  }
  return null;
}
