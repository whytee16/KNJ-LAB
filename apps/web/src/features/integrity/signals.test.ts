import { describe, expect, it } from 'vitest';
import { isSuspicious, NO_SIGNALS, parseJson, signalsSchema, testSignalsSchema } from './signals';

describe('isSuspicious', () => {
  const s = (over: Partial<typeof NO_SIGNALS>) => isSuspicious({ ...NO_SIGNALS, ...over });
  it('flags a pasted answer and several absences', () => {
    expect(s({ pastes: 1 })).toBe(true);
    expect(s({ leaves: 3 })).toBe(true);
    expect(s({ copies: 1, leaves: 1 })).toBe(true);
  });
  it('does not flag one or two absences or a copied statement alone', () => {
    expect(s({})).toBe(false);
    expect(s({ leaves: 2, awayS: 600 })).toBe(false);
    expect(s({ copies: 2 })).toBe(false);
  });
});

describe('values from the browser', () => {
  it('are clamped to what the table accepts', () => {
    expect(
      signalsSchema.parse({ leaves: 1e9, awayS: -5, pastes: 1.4, returnPastes: 5, copies: 'x' }),
    ).toEqual({
      leaves: 999,
      awayS: 0,
      pastes: 1,
      returnPastes: 1,
      copies: 0,
    });
  });
  it('never break the submission', () => {
    expect(signalsSchema.parse(parseJson('{broken'))).toEqual(NO_SIGNALS);
    expect(signalsSchema.parse(parseJson(null))).toEqual(NO_SIGNALS);
    expect(testSignalsSchema.parse(undefined)).toEqual({ attempt: NO_SIGNALS, items: {} });
    expect(testSignalsSchema.parse({ attempt: { leaves: 2 }, items: { 'no-uuid': {} } })).toEqual({
      attempt: { ...NO_SIGNALS, leaves: 2 },
      items: {},
    });
  });
});
