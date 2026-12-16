import { isBlocked } from '@knj/lab-kit';
import { describe, expect, it } from 'vitest';
import { derivative, nodeTex } from './derive.ts';
import { derivativeLab, derivStateSchema, fillTemplate, solveDeriv } from './derivative.ts';
import { compileNode, parseAst } from './formula.ts';

const st = (p: Partial<ReturnType<typeof derivStateSchema.parse>>) => derivStateSchema.parse(p);

describe('derive', () => {
  const cases = [
    'x^3 - 3x',
    '2x^2 + 5x - 1',
    'sqrt(x)',
    '1/x',
    'sin(3x)',
    'cos x^2',
    'tg x',
    'ctg(2x)',
    'e^(2x)',
    '2^x',
    'ln(x^2 + 1)',
    'lg x',
    'log(2; x)',
    '(x + 1)/(x - 2)',
    '(2x + 1)^5',
    'x sin x',
    'arcsin(x/2)',
    'arctg x',
    'x^x',
    '|x - 1| + x^2',
    'sqrt(x^2 + 3)',
  ];
  it.each(cases)('symbolic matches a central difference: %s', (src) => {
    const ast = parseAst(src);
    const f = compileNode(ast);
    const d = compileNode(derivative(ast));
    for (const x of [0.3, 0.7, 1.3, 1.9]) {
      const h = 1e-6;
      const num = (f(x + h) - f(x - h)) / (2 * h);
      if (!Number.isFinite(num)) continue;
      expect(d(x)).toBeCloseTo(num, 4);
    }
  });

  it('writes school TeX', () => {
    expect(nodeTex(derivative(parseAst('x^3 - 3x')))).toBe('3x^{2} - 3');
    expect(nodeTex(derivative(parseAst('sin(3x)')))).toBe('3\\cos(3x)');
    expect(nodeTex(derivative(parseAst('5')))).toBe('0');
  });

  it('drops the inner derivative without the chain rule', () => {
    const f = compileNode(derivative(parseAst('sin(3x)'), false));
    expect(f(0)).toBeCloseTo(1);
  });
});

describe('М-06 derivative lab', () => {
  it('slope, tangent, angle, secant at x₀', () => {
    const { values: v } = solveDeriv(st({ expr: 'x^2', x0: 1, dx: 1 }));
    expect(v.y).toBe(1);
    expect(v.d).toBe(2);
    expect(v.tb).toBe(-1);
    expect(v.tx0).toBe(0.5);
    expect(v.sec).toBe(3);
    expect(v.angle).toBeCloseTo(63.435, 2);
    expect(v.d2).toBe(2);
  });

  it('extrema, monotony and values on the segment', () => {
    const { values: v } = solveDeriv(st({ expr: 'x^3 - 3x', from: -3, to: 3 }));
    expect(v.nStat).toBe(2);
    expect(v.xMax).toBe(-1);
    expect(v.xMin).toBe(1);
    expect(v.fMax).toBe(2);
    expect(v.fMin).toBe(-2);
    expect(v.segMax).toBe(18);
    expect(v.segMin).toBe(-18);
    expect(v.incLen).toBe(4);
    expect(v.decLen).toBe(2);
  });

  it('a corner of |x|: no derivative, both one-sided slopes', () => {
    const sol = solveDeriv(st({ expr: '|x|', x0: 0 }));
    expect(sol.values.d).toBeUndefined();
    const kink = sol.issues.find((i) => i.key === 'derivKink');
    expect(kink?.vars).toMatchObject({ left: -1, right: 1 });
    expect(sol.values.y).toBe(0);
  });

  it('a point outside the domain and a vertical tangent', () => {
    const out = solveDeriv(st({ expr: 'sqrt(x)', x0: -1, from: 0, to: 4 }));
    expect(out.issues.some((i) => i.key === 'derivOutside')).toBe(true);
    expect(out.values.y).toBeUndefined();
    const vert = solveDeriv(st({ expr: 'sqrt(x)', x0: 0, from: 0, to: 4 }));
    expect(vert.issues.some((i) => i.key === 'derivVertical')).toBe(true);
  });

  it('a bad formula blocks', () => {
    expect(isBlocked(solveDeriv(st({ expr: 'x^^2' })).issues)).toBe(true);
  });

  it('presets substitute parameters into the formula', () => {
    expect(fillTemplate('x^3 - k*x + kk', { k: 12 })).toBe('x^3 - (12)*x + kk');
    const s = derivativeLab.fromPreset({ values: { k: -3, x0: 1 }, options: { f: 'k*x^2' } });
    expect(s.expr).toBe('(-3)*x^2');
    expect(solveDeriv(s).values.d).toBe(-6);
  });

  it('recognises typical mistakes', () => {
    const s = st({ expr: 'sin(3x)', x0: 0 });
    expect(derivativeLab.mistake!(s, 'd', 1)).toBe('derivChain');
    expect(derivativeLab.mistake!(s, 'd', 0)).toBe('derivValue');
    const q = st({ expr: 'x^2', x0: 1 });
    expect(derivativeLab.mistake!(q, 'tb', 3)).toBe('derivTangentSign');
    expect(derivativeLab.mistake!(q, 'd', 3)).toBe('derivSecant');
    expect(derivativeLab.mistake!(q, 'd2', 2)).toBeNull();
    const c = st({ expr: 'x^3 - 3x', from: 0, to: 3 });
    expect(derivativeLab.mistake!(c, 'segMax', -2)).toBe('derivEnds');
    expect(derivativeLab.mistake!(c, 'xMin', -2)).toBe('derivXY');
    const cube = st({ expr: 'x^3', from: -1, to: 1 });
    expect(derivativeLab.mistake!(cube, 'nExt', 1)).toBe('derivStationary');
  });
});
