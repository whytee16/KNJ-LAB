import type { Node } from './formula.ts';

/**
 * Symbolic derivative of a formula tree (М-06), simplification and TeX.
 *
 * School rules only: sums, products, quotients, powers, the chain rule and the table of
 * derivatives (sin, cos, tg, ctg, √, |·|, ln, lg, logₐ, eˣ, aˣ, arcsin, arccos, arctg).
 * The result is checked numerically by the lab (tests compare it with a central difference).
 */

const num = (v: number): Node => ({ k: 'num', v });
const ZERO = num(0);
const ONE = num(1);
const bin = (k: 'add' | 'sub' | 'mul' | 'div' | 'pow', a: Node, b: Node): Node => ({ k, a, b });
const fn = (f: string, a: Node): Node => ({ k: 'fn', f, a });
const neg = (a: Node): Node => ({ k: 'neg', a });

export function hasX(n: Node): boolean {
  switch (n.k) {
    case 'num':
      return false;
    case 'x':
      return true;
    case 'neg':
    case 'fn':
      return hasX(n.a);
    case 'log':
      return hasX(n.base) || hasX(n.a);
    default:
      return hasX(n.a) || hasX(n.b);
  }
}

const isNum = (n: Node, v: number): boolean => n.k === 'num' && n.v === v;
/** A plain number (not π or e) — safe to fold. */
const plain = (n: Node): n is { k: 'num'; v: number } => n.k === 'num' && !n.name;
const tidy = (v: number) => {
  const r = Number(v.toPrecision(12));
  return Object.is(r, -0) ? 0 : r;
};

const gcd = (x: number, y: number): number => (y === 0 ? Math.abs(x) : gcd(y, x % y));

/** Numeric coefficient and the rest: 6x² → [6, x²], −u → [−1, u]. */
function coefOf(n: Node): [number, Node] {
  if (plain(n)) return [n.v, ONE];
  if (n.k === 'neg') {
    const [c, r] = coefOf(n.a);
    return [-c, r];
  }
  if (n.k === 'mul' && plain(n.a)) return [n.a.v, n.b];
  return [1, n];
}
const withCoef = (c: number, r: Node): Node => (isNum(r, 1) ? num(c) : bin('mul', num(c), r));

/** Coefficients [c₀, c₁, …] of a polynomial in x with numeric coefficients, else null. */
export function polyOf(n: Node): number[] | null {
  const MAX = 12;
  const addP = (p: number[], q: number[], k = 1) => {
    const r = Array(Math.max(p.length, q.length)).fill(0);
    p.forEach((c, i) => (r[i] += c));
    q.forEach((c, i) => (r[i] += k * c));
    return r;
  };
  const mulP = (p: number[], q: number[]) => {
    if (p.length + q.length - 2 > MAX) return null;
    const r = Array(p.length + q.length - 1).fill(0);
    p.forEach((c, i) => q.forEach((d, j) => (r[i + j] += c * d)));
    return r;
  };
  switch (n.k) {
    case 'num':
      return n.name ? null : [n.v];
    case 'x':
      return [0, 1];
    case 'neg': {
      const p = polyOf(n.a);
      return p && p.map((c) => -c);
    }
    case 'add':
    case 'sub': {
      const p = polyOf(n.a);
      const q = polyOf(n.b);
      return p && q && addP(p, q, n.k === 'add' ? 1 : -1);
    }
    case 'mul': {
      const p = polyOf(n.a);
      const q = polyOf(n.b);
      return p && q && mulP(p, q);
    }
    case 'pow': {
      if (!plain(n.b) || !Number.isInteger(n.b.v) || n.b.v < 0 || n.b.v > MAX) return null;
      const p = polyOf(n.a);
      if (!p) return null;
      let r: number[] | null = [1];
      for (let i = 0; i < n.b.v && r; i++) r = mulP(r, p);
      return r;
    }
    default:
      return null;
  }
}
const sparse = (p: number[]) => p.filter((c) => Math.abs(c) > 1e-12).length;

/** cₙxⁿ + … + c₀, highest power first. */
function fromPoly(p: number[]): Node {
  let out: Node | null = null;
  for (let i = p.length - 1; i >= 0; i--) {
    const c = tidy(p[i]!);
    if (c === 0) continue;
    const xi: Node = i === 0 ? ONE : i === 1 ? { k: 'x' } : bin('pow', { k: 'x' }, num(i));
    const term = (m: number) => (i === 0 ? num(m) : m === 1 ? xi : bin('mul', num(m), xi));
    if (!out) out = c < 0 ? (i === 0 ? num(c) : neg(term(-c))) : term(c);
    else out = c < 0 ? bin('sub', out, term(-c)) : bin('add', out, term(c));
  }
  if (out && out.k === 'neg' && out.a.k === 'mul' && plain(out.a.a))
    out = bin('mul', num(-out.a.a.v), out.a.b);
  return out ?? ZERO;
}

/** Constant folding and the identities 0 + a, 1·a, a¹, a⁰, −(−a). */
export function simplify(n: Node): Node {
  switch (n.k) {
    case 'num':
    case 'x':
      return n;
    case 'neg': {
      const a = simplify(n.a);
      if (plain(a)) return num(tidy(-a.v));
      if (a.k === 'neg') return a.a;
      if (a.k === 'mul' && plain(a.a)) return simplify(bin('mul', num(-a.a.v), a.b));
      return neg(a);
    }
    case 'fn':
      return fn(n.f, simplify(n.a));
    case 'log':
      return { k: 'log', base: simplify(n.base), a: simplify(n.a) };
    default: {
      const a = simplify(n.a);
      const b = simplify(n.b);
      switch (n.k) {
        case 'add':
          if (isNum(a, 0)) return b;
          {
            const p = polyOf(bin('add', a, b));
            if (p && sparse(p) <= 5) return fromPoly(p);
          }
          if (isNum(b, 0)) return a;
          if (plain(a) && plain(b)) return num(tidy(a.v + b.v));
          if (b.k === 'neg') return simplify(bin('sub', a, b.a));
          if (plain(b) && b.v < 0) return bin('sub', a, num(-b.v));
          if (b.k === 'mul' && plain(b.a) && b.a.v < 0)
            return bin('sub', a, simplify(bin('mul', num(-b.a.v), b.b)));
          return bin('add', a, b);
        case 'sub':
          if (isNum(b, 0)) return a;
          {
            const p = polyOf(bin('sub', a, b));
            if (p && sparse(p) <= 5) return fromPoly(p);
          }
          if (isNum(a, 0)) return simplify(neg(b));
          if (plain(a) && plain(b)) return num(tidy(a.v - b.v));
          if (b.k === 'neg') return simplify(bin('add', a, b.a));
          if (plain(b) && b.v < 0) return bin('add', a, num(-b.v));
          if (b.k === 'mul' && plain(b.a) && b.a.v < 0)
            return bin('add', a, simplify(bin('mul', num(-b.a.v), b.b)));
          return bin('sub', a, b);
        case 'mul':
          if (isNum(a, 0) || isNum(b, 0)) return ZERO;
          if (isNum(a, 1)) return b;
          if (isNum(b, 1)) return a;
          if (plain(a) && plain(b)) return num(tidy(a.v * b.v));
          if (isNum(a, -1)) return simplify(neg(b));
          if (plain(b) && !plain(a)) return simplify(bin('mul', b, a));
          if (plain(a) && b.k === 'mul' && plain(b.a))
            return simplify(bin('mul', num(tidy(a.v * b.a.v)), b.b));
          if (plain(a) && b.k === 'neg') return simplify(bin('mul', num(-a.v), b.a));
          if (a.k === 'neg') return simplify(neg(bin('mul', a.a, b)));
          if (b.k === 'neg') return simplify(neg(bin('mul', a, b.a)));
          // a·(b/c) = (ab)/c.
          if (b.k === 'div') return simplify(bin('div', bin('mul', a, b.a), b.b));
          if (a.k === 'div') return simplify(bin('div', bin('mul', a.a, b), a.b));
          // x · x^n = x^(n+1), x · x = x².
          if (a.k === 'x' && b.k === 'x') return bin('pow', a, num(2));
          return bin('mul', a, b);
        case 'div':
          if (isNum(a, 0)) return ZERO;
          if (isNum(b, 1)) return a;
          if (plain(a) && plain(b) && b.v !== 0 && Number.isInteger(a.v / b.v))
            return num(a.v / b.v);
          if (a.k === 'neg') return simplify(neg(bin('div', a.a, b)));
          {
            // The sign goes in front: (−3)/u = −(3/u).
            const [c0, r0] = coefOf(a);
            if (c0 < 0) return simplify(neg(bin('div', withCoef(-c0, r0), b)));
          }
          // a/(b/c) and (a/b)/c: one fraction.
          if (a.k === 'div') return simplify(bin('div', a.a, bin('mul', a.b, b)));
          if (b.k === 'div') return simplify(bin('div', bin('mul', a, b.b), b.a));
          {
            // Common integer factor: 2x / (2√u) = x / √u.
            const [ca, ra] = coefOf(a);
            const [cb, rb] = coefOf(b);
            if (
              Number.isInteger(ca) &&
              Number.isInteger(cb) &&
              cb !== 0 &&
              (ca !== 1 || cb !== 1)
            ) {
              const g = gcd(ca, cb) * Math.sign(cb);
              if (g !== 1) {
                const top = withCoef(ca / g, ra);
                const bottom = withCoef(cb / g, rb);
                return simplify(bin('div', top, bottom));
              }
            }
          }
          return bin('div', a, b);
        case 'pow':
          if (isNum(b, 0)) return ONE;
          if (isNum(b, 1)) return a;
          if (plain(a) && plain(b) && Number.isInteger(b.v)) return num(tidy(a.v ** b.v));
          if (isNum(b, 2) && a.k === 'fn' && a.f === 'sqrt') return a.a;
          // (uᵃ)ᵇ = u^(ab) for integer a, b: ((x²)² = x⁴).
          if (
            plain(b) &&
            a.k === 'pow' &&
            plain(a.b) &&
            Number.isInteger(a.b.v) &&
            Number.isInteger(b.v)
          )
            return simplify(bin('pow', a.a, num(a.b.v * b.v)));
          return bin('pow', a, b);
      }
    }
  }
  return n;
}

/**
 * d/dx of the tree. With `chain = false` the inner derivative of a composite is dropped — the
 * classic slip (sin 3x)' = cos 3x; the lab uses it to recognise that mistake.
 */
export function derive(n: Node, chain = true): Node {
  const d = (m: Node) => derive(m, chain);
  const inner = (m: Node) => (chain ? derive(m, true) : ONE);
  switch (n.k) {
    case 'num':
      return ZERO;
    case 'x':
      return ONE;
    case 'neg':
      return neg(d(n.a));
    case 'add':
    case 'sub':
      return bin(n.k, d(n.a), d(n.b));
    case 'mul': {
      if (!hasX(n.a)) return bin('mul', n.a, d(n.b));
      if (!hasX(n.b)) return bin('mul', n.b, d(n.a));
      return bin('add', bin('mul', d(n.a), n.b), bin('mul', n.a, d(n.b)));
    }
    case 'div': {
      if (!hasX(n.b)) return bin('div', d(n.a), n.b);
      if (!hasX(n.a)) {
        // (c/v)' = −c·v′/v²
        return neg(bin('div', bin('mul', n.a, d(n.b)), bin('pow', n.b, num(2))));
      }
      return bin(
        'div',
        bin('sub', bin('mul', d(n.a), n.b), bin('mul', n.a, d(n.b))),
        bin('pow', n.b, num(2)),
      );
    }
    case 'pow': {
      const [u, v] = [n.a, n.b];
      if (!hasX(v)) {
        // (uⁿ)' = n·uⁿ⁻¹·u′
        const lower = plain(v) ? num(tidy(v.v - 1)) : bin('sub', v, ONE);
        return bin('mul', bin('mul', v, bin('pow', u, lower)), inner(u));
      }
      if (!hasX(u)) {
        // (aᵛ)' = aᵛ·ln a·v′; for e it is eᵛ·v′.
        const lnA = u.k === 'num' && u.name === 'e' ? ONE : fn('ln', u);
        return bin('mul', bin('mul', n, lnA), inner(v));
      }
      // u^v = e^(v ln u): (u^v)' = u^v·(v′ ln u + v·u′/u)
      return bin(
        'mul',
        n,
        bin('add', bin('mul', d(v), fn('ln', u)), bin('div', bin('mul', v, d(u)), u)),
      );
    }
    case 'log': {
      // logₐ u = ln u / ln a
      if (!hasX(n.base)) return bin('div', inner(n.a), bin('mul', n.a, fn('ln', n.base)));
      return d(bin('div', fn('ln', n.a), fn('ln', n.base)));
    }
    case 'fn': {
      const u = n.a;
      const du = inner(u);
      const times = (g: Node) => bin('mul', g, du);
      switch (n.f) {
        case 'sin':
          return times(fn('cos', u));
        case 'cos':
          return times(neg(fn('sin', u)));
        case 'tg':
          return bin('div', du, bin('pow', fn('cos', u), num(2)));
        case 'ctg':
          return neg(bin('div', du, bin('pow', fn('sin', u), num(2))));
        case 'sqrt':
          return bin('div', du, bin('mul', num(2), fn('sqrt', u)));
        case 'abs':
          // sign(u)·u′; at u = 0 it is 0/0 — the kink, which the lab reports.
          return times(bin('div', u, fn('abs', u)));
        case 'ln':
          return bin('div', du, u);
        case 'lg':
          return bin('div', du, bin('mul', u, fn('ln', num(10))));
        case 'exp':
          return times(fn('exp', u));
        case 'arcsin':
          return bin('div', du, fn('sqrt', bin('sub', ONE, bin('pow', u, num(2)))));
        case 'arccos':
          return neg(bin('div', du, fn('sqrt', bin('sub', ONE, bin('pow', u, num(2))))));
        case 'arctg':
          return bin('div', du, bin('add', ONE, bin('pow', u, num(2))));
      }
      throw new Error(`no rule for ${n.f}`);
    }
  }
}

/** Simplified derivative. */
export const derivative = (n: Node, chain = true) => simplify(derive(n, chain));

// ---------- TeX

const PREC: Record<string, number> = { add: 1, sub: 1, neg: 2, mul: 2, div: 3, pow: 4 };
const prec = (n: Node) => PREC[n.k] ?? 5;

const numTex = (n: { v: number; name?: string }) => {
  if (n.name === 'pi') return '\\pi';
  if (n.name === 'e') return 'e';
  return String(tidy(n.v)).replace('.', '{,}');
};

const FN_TEX: Record<string, string> = {
  sin: '\\sin',
  cos: '\\cos',
  tg: '\\operatorname{tg}',
  ctg: '\\operatorname{ctg}',
  ln: '\\ln',
  lg: '\\lg',
  arcsin: '\\arcsin',
  arccos: '\\arccos',
  arctg: '\\operatorname{arctg}',
};

/** Does the TeX of n start with a letter-like thing (so «3x», «2\sin x» need no dot)? */
const startsLetter = (n: Node): boolean =>
  n.k === 'x' ||
  n.k === 'fn' ||
  n.k === 'log' ||
  (n.k === 'num' && !!n.name) ||
  (n.k === 'pow' && startsLetter(n.a)) ||
  (n.k === 'mul' && startsLetter(n.a));

export function nodeTex(n: Node): string {
  const wrap = (m: Node, min: number) => {
    const t = nodeTex(m);
    return prec(m) < min || (m.k === 'num' && m.v < 0) ? `(${t})` : t;
  };
  switch (n.k) {
    case 'num':
      return numTex(n);
    case 'x':
      return 'x';
    case 'neg':
      return `-${wrap(n.a, 2)}`;
    case 'add':
      return `${nodeTex(n.a)} + ${wrap(n.b, 1)}`;
    case 'sub':
      return `${nodeTex(n.a)} - ${wrap(n.b, 2)}`;
    case 'mul': {
      if (plain(n.a) && n.a.v < 0)
        return `-${nodeTex(bin('mul', num(-n.a.v), n.b))}`.replace(/^-1(?![\d,{])/, '-');
      const l = wrap(n.a, 2);
      const r = wrap(n.b, 2);
      const xLike = n.a.k === 'x' || (n.a.k === 'pow' && n.a.a.k === 'x');
      const implicit =
        (plain(n.a) && startsLetter(n.b)) ||
        (xLike && (n.b.k === 'fn' || n.b.k === 'log' || (n.b.k === 'pow' && n.b.a.k === 'fn'))) ||
        r.startsWith('(');
      return implicit ? `${l}${r}` : `${l} \\cdot ${r}`;
    }
    case 'div':
      return `\\frac{${nodeTex(n.a)}}{${nodeTex(n.b)}}`;
    case 'pow': {
      if (n.a.k === 'num' && n.a.name === 'e') return `e^{${nodeTex(n.b)}}`;
      // sin²x, cos²(2x): the school way of writing a power of a trigonometric function.
      if (n.a.k === 'fn' && FN_TEX[n.a.f] && plain(n.b) && n.b.v > 0 && Number.isInteger(n.b.v)) {
        const t = nodeTex(n.a);
        const head = FN_TEX[n.a.f]!;
        return `${head}^{${n.b.v}}${t.slice(head.length)}`;
      }
      const base =
        n.a.k === 'fn' && n.a.f !== 'abs' && n.a.f !== 'sqrt' ? `(${nodeTex(n.a)})` : wrap(n.a, 5);
      return `${base}^{${nodeTex(n.b)}}`;
    }
    case 'log':
      return `\\log_{${nodeTex(n.base)}} ${wrap(n.a, 5)}`;
    case 'fn': {
      if (n.f === 'sqrt') return `\\sqrt{${nodeTex(n.a)}}`;
      if (n.f === 'abs') return `\\left|${nodeTex(n.a)}\\right|`;
      if (n.f === 'exp') return `e^{${nodeTex(n.a)}}`;
      const arg =
        n.a.k === 'x' || (n.a.k === 'num' && n.a.v >= 0) ? ` ${nodeTex(n.a)}` : `(${nodeTex(n.a)})`;
      return `${FN_TEX[n.f] ?? n.f}${arg}`;
    }
  }
}
