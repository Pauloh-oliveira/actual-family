import {
  classifyResponsible,
  hasTag,
  summarizeResponsibility,
} from './responsibility';

describe('hasTag', () => {
  test('matches a plain tag', () => {
    expect(hasTag('almoço #resp-paulo', 'resp-paulo')).toBe(true);
  });

  test('matches a tag at end of string and before whitespace or #', () => {
    expect(hasTag('#resp-thayane', 'resp-thayane')).toBe(true);
    expect(hasTag('#resp-thayane mercado', 'resp-thayane')).toBe(true);
    expect(hasTag('#resp-thayane#outra', 'resp-thayane')).toBe(true);
  });

  test('does not match an escaped ## tag', () => {
    expect(hasTag('nota com ##resp-paulo escapada', 'resp-paulo')).toBe(false);
  });

  test('does not match a longer tag that merely starts the same', () => {
    expect(hasTag('gasto #resp-paulo-2', 'resp-paulo')).toBe(false);
  });

  test('is false for empty and missing notes', () => {
    expect(hasTag(null, 'resp-paulo')).toBe(false);
    expect(hasTag(undefined, 'resp-paulo')).toBe(false);
    expect(hasTag('', 'resp-paulo')).toBe(false);
  });
});

describe('classifyResponsible', () => {
  test('classifies each explicit bucket', () => {
    expect(classifyResponsible('#resp-paulo')).toBe('paulo');
    expect(classifyResponsible('#resp-thayane')).toBe('thayane');
    expect(classifyResponsible('#resp-casal')).toBe('casal');
  });

  test('treats both individual tags as casal', () => {
    expect(classifyResponsible('almoço #resp-paulo #resp-thayane')).toBe(
      'casal',
    );
  });

  test('never assumes casal by omission', () => {
    expect(classifyResponsible(null)).toBe('sem-classificacao');
    expect(classifyResponsible('mercado da semana')).toBe('sem-classificacao');
    expect(classifyResponsible('nota com ##resp-paulo escapada')).toBe(
      'sem-classificacao',
    );
  });
});

describe('summarizeResponsibility', () => {
  test('returns every bucket at zero for an empty month', () => {
    expect(summarizeResponsibility([])).toEqual({
      paulo: 0,
      thayane: 0,
      casal: 0,
      'sem-classificacao': 0,
    });
  });

  test('counts a multi-tagged transaction exactly once', () => {
    expect(
      summarizeResponsibility([
        { amount: -1000, notes: '#resp-paulo #resp-thayane' },
        { amount: -2500, notes: '#resp-paulo' },
        { amount: -500, notes: null },
      ]),
    ).toEqual({
      paulo: -2500,
      thayane: 0,
      casal: -1000,
      'sem-classificacao': -500,
    });
  });
});
