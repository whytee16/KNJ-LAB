/**
 * A small parser for the student's own formula in М-01 «Графики функций».
 *
 * School notation: 2x^2 − 3x + 1, 2(x − 1)^2, |x − 2|, sqrt(x), √x, sin x, tg x, ctg x,
 * lg x, ln x, log(2; x), 2^x, e^x, π. Decimal comma: 0,5x. Implicit multiplication: 2x, 3(x+1),
 * x(x−1), 2|x|. Only x is a variable. The parser builds a tree (М-06 differentiates it) and
 * compiles it to a closure, not eval: nothing but these operations can run. Undefined points
 * (√ of a negative, log of a non-positive, division by 0) give NaN — the graph is broken there.
 */
export type RealFn = (x: number) => number;

/** The expression tree. `fn` names come from FUNCS; `log` is log(base; arg). */
export type Node =
  | { k: 'num'; v: number; name?: 'pi' | 'e' }
  | { k: 'x' }
  | { k: 'neg'; a: Node }
  | { k: 'add' | 'sub' | 'mul' | 'div' | 'pow'; a: Node; b: Node }
  | { k: 'fn'; f: string; a: Node }
  | { k: 'log'; base: Node; a: Node };

export class FormulaError extends Error {
  readonly at: number;
  constructor(message: string, at: number) {
    super(message);
    this.at = at;
  }
}

type Tok =
  | { t: 'num'; v: number; at: number }
  | { t: 'id'; v: string; at: number }
  | { t: 'op'; v: string; at: number };

const FUNCS: Record<string, (x: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tg: Math.tan,
  tan: Math.tan,
  ctg: (x) => Math.cos(x) / Math.sin(x),
  cot: (x) => Math.cos(x) / Math.sin(x),
  sqrt: (x) => (x < 0 ? NaN : Math.sqrt(x)),
  abs: Math.abs,
  ln: (x) => (x <= 0 ? NaN : Math.log(x)),
  lg: (x) => (x <= 0 ? NaN : Math.log10(x)),
  exp: Math.exp,
  arcsin: (x) => (Math.abs(x) > 1 ? NaN : Math.asin(x)),
  arccos: (x) => (Math.abs(x) > 1 ? NaN : Math.acos(x)),
  arctg: Math.atan,
  arctan: Math.atan,
};

const logBase = (a: number, x: number) =>
  a <= 0 || a === 1 || x <= 0 ? NaN : Math.log(x) / Math.log(a);

function tokenize(src: string): Tok[] {
  const s = src
    .replace(/[−–]/g, '-')
    .replace(/[·×]/g, '*')
    .replace(/÷/g, '/')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3');
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(s[i + 1] ?? ''))) {
      let j = i;
      while (j < s.length && /\d/.test(s[j]!)) j++;
      // «0,5» and «0.5»; a comma not followed by a digit separates arguments.
      if ((s[j] === '.' || s[j] === ',') && /\d/.test(s[j + 1] ?? '')) {
        j++;
        while (j < s.length && /\d/.test(s[j]!)) j++;
      }
      out.push({ t: 'num', v: Number(s.slice(i, j).replace(',', '.')), at: i });
      i = j;
      continue;
    }
    if (/[a-zA-Zа-яА-Яπ√]/.test(ch)) {
      if (ch === 'π' || ch === '√') {
        out.push({ t: 'id', v: ch === 'π' ? 'pi' : 'sqrt', at: i });
        i++;
        continue;
      }
      let j = i;
      while (j < s.length && /[a-zA-Zа-яА-Я]/.test(s[j]!)) j++;
      const word = s.slice(i, j).toLowerCase();
      // «2xsin x» is rare; split known names off the front: «xx» → x·x, «sinx» → sin x.
      let k = 0;
      while (k < word.length) {
        const rest = word.slice(k);
        const name =
          Object.keys(FUNCS)
            .concat(['log', 'pi', 'x', 'e'])
            .filter((n) => rest.startsWith(n))
            .sort((p, q) => q.length - p.length)[0] ?? null;
        if (!name) throw new FormulaError('unknown', i + k);
        out.push({ t: 'id', v: name, at: i + k });
        k += name.length;
      }
      i = j;
      continue;
    }
    if ('+-*/^()|;,'.includes(ch)) {
      out.push({ t: 'op', v: ch === ',' ? ';' : ch, at: i });
      i++;
      continue;
    }
    throw new FormulaError('symbol', i);
  }
  return out;
}

/** Parses a formula in x into a tree. Throws FormulaError with the position of the problem. */
export function parseAst(src: string): Node {
  if (!src.trim()) throw new FormulaError('empty', 0);
  if (src.length > 120) throw new FormulaError('long', 120);
  const toks = tokenize(src);
  let p = 0;
  let absDepth = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => {
    const t = toks[p];
    return t?.t === 'op' && t.v === v;
  };
  const expect = (v: string) => {
    if (!isOp(v)) throw new FormulaError('expected', toks[p]?.at ?? src.length);
    p++;
  };

  function expr(): Node {
    let left = term();
    while (isOp('+') || isOp('-')) {
      const op = toks[p++]!.v;
      left = { k: op === '+' ? 'add' : 'sub', a: left, b: term() };
    }
    return left;
  }

  const startsFactor = () => {
    const t = peek();
    if (!t) return false;
    if (t.t === 'num' || t.t === 'id') return true;
    if (t.t === 'op' && t.v === '(') return true;
    // «2|x|»: an opening bar only when no bar is waiting to be closed.
    return t.t === 'op' && t.v === '|' && absDepth === 0;
  };

  function term(): Node {
    let left = unary();
    for (;;) {
      if (isOp('*') || isOp('/')) {
        const op = toks[p++]!.v;
        left = { k: op === '*' ? 'mul' : 'div', a: left, b: unary() };
      } else if (startsFactor()) {
        left = { k: 'mul', a: left, b: power() };
      } else return left;
    }
  }

  function unary(): Node {
    if (isOp('-')) {
      p++;
      return { k: 'neg', a: unary() };
    }
    if (isOp('+')) {
      p++;
      return unary();
    }
    return power();
  }

  function power(): Node {
    const base = primary();
    if (!isOp('^')) return base;
    p++;
    return { k: 'pow', a: base, b: unary() };
  }

  function argList(): Node[] {
    expect('(');
    const args = [expr()];
    while (isOp(';')) {
      p++;
      args.push(expr());
    }
    expect(')');
    return args;
  }

  function primary(): Node {
    const t = peek();
    if (!t) throw new FormulaError('end', src.length);
    if (t.t === 'num') {
      p++;
      return { k: 'num', v: t.v };
    }
    if (t.t === 'op' && t.v === '(') {
      p++;
      const e = expr();
      expect(')');
      return e;
    }
    if (t.t === 'op' && t.v === '|') {
      p++;
      absDepth++;
      const e = expr();
      absDepth--;
      expect('|');
      return { k: 'fn', f: 'abs', a: e };
    }
    if (t.t === 'id') {
      p++;
      if (t.v === 'x') return { k: 'x' };
      if (t.v === 'pi') return { k: 'num', v: Math.PI, name: 'pi' };
      if (t.v === 'e') return { k: 'num', v: Math.E, name: 'e' };
      if (t.v === 'log') {
        const args = argList();
        if (args.length !== 2) throw new FormulaError('args', t.at);
        return { k: 'log', base: args[0]!, a: args[1]! };
      }
      if (!FUNCS[t.v]) throw new FormulaError('unknown', t.at);
      const f = t.v === 'tan' ? 'tg' : t.v === 'cot' ? 'ctg' : t.v === 'arctan' ? 'arctg' : t.v;
      // «sin(x)» or «sin x», «√x», «sin 2x»: the argument is one power-level factor chain.
      if (isOp('(')) {
        const args = argList();
        if (args.length !== 1) throw new FormulaError('args', t.at);
        return { k: 'fn', f, a: args[0]! };
      }
      return { k: 'fn', f, a: implicitArg() };
    }
    throw new FormulaError('expected', t.at);
  }

  /** Argument without brackets: «sin 2x», «√x», «lg x». */
  function implicitArg(): Node {
    let a = power();
    while (startsFactor() && !isOp('|')) {
      const t = peek();
      if (t?.t === 'id' && t.v !== 'x' && t.v !== 'pi') break;
      a = { k: 'mul', a, b: power() };
    }
    return a;
  }

  const tree = expr();
  if (p < toks.length) throw new FormulaError('extra', toks[p]!.at);
  return tree;
}

function powReal(b: number, k: number): number {
  // Odd roots of negatives: x^(1/3) is defined for x < 0 at school.
  if (b < 0 && !Number.isInteger(k)) {
    const inv = 1 / k;
    if (Number.isInteger(Math.round(inv)) && Math.abs(inv - Math.round(inv)) < 1e-9) {
      const n = Math.round(inv);
      return n % 2 !== 0 ? -Math.pow(-b, k) : NaN;
    }
    return NaN;
  }
  if (b === 0 && k < 0) return NaN;
  return Math.pow(b, k);
}

/** The tree as a closure (no eval). */
export function compileNode(n: Node): RealFn {
  switch (n.k) {
    case 'num': {
      const v = n.v;
      return () => v;
    }
    case 'x':
      return (x) => x;
    case 'neg': {
      const a = compileNode(n.a);
      return (x) => -a(x);
    }
    case 'add':
    case 'sub':
    case 'mul':
    case 'div':
    case 'pow': {
      const a = compileNode(n.a);
      const b = compileNode(n.b);
      if (n.k === 'add') return (x) => a(x) + b(x);
      if (n.k === 'sub') return (x) => a(x) - b(x);
      if (n.k === 'mul') return (x) => a(x) * b(x);
      if (n.k === 'div')
        return (x) => {
          const d = b(x);
          return d === 0 ? NaN : a(x) / d;
        };
      return (x) => powReal(a(x), b(x));
    }
    case 'fn': {
      const f = FUNCS[n.f]!;
      const a = compileNode(n.a);
      return (x) => f(a(x));
    }
    case 'log': {
      const base = compileNode(n.base);
      const a = compileNode(n.a);
      return (x) => logBase(base(x), a(x));
    }
  }
}

/** Huge or non-finite values are «undefined» (NaN): the graph breaks there. */
export const finiteFn =
  (fn: RealFn): RealFn =>
  (x) => {
    const v = fn(x);
    return Number.isFinite(v) && Math.abs(v) < 1e12 ? v : NaN;
  };

/** Parses a formula in x. Throws FormulaError with the position of the problem. */
export function parseFormula(src: string): RealFn {
  return finiteFn(compileNode(parseAst(src)));
}

/** Parse result for the UI: the function or the position of the error. */
export function tryParseFormula(src: string): { fn: RealFn } | { error: string; at: number } {
  try {
    return { fn: parseFormula(src) };
  } catch (e) {
    if (e instanceof FormulaError) return { error: e.message, at: e.at };
    return { error: 'unknown', at: 0 };
  }
}
