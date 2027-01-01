import { describe, expect, it } from 'vitest';
import type { FindState } from '../types/typora';
import {
  buildSearchRegex,
  expandRegexReplacement,
  getSearchRegexError,
} from './searchUtils';

const baseFind: FindState = {
  isOpen: true,
  showReplace: false,
  query: '',
  replaceText: '',
  caseSensitive: false,
  wholeWord: false,
  useRegex: false,
  currentMatch: 0,
  totalMatches: 0,
};

describe('searchUtils', () => {
  it('supports whole-word matching for CJK, Latin, and symbol-edged terms', () => {
    const cjkRe = buildSearchRegex({ ...baseFind, query: '模式', wholeWord: true });
    expect('实时预览模式之间切换，模式2除外'.match(cjkRe!)).toEqual(['模式']);

    const latinRe = buildSearchRegex({ ...baseFind, query: 'cat', wholeWord: true });
    expect('cat category scatter Cat'.match(latinRe!)).toEqual(['cat', 'Cat']);

    const cppRe = buildSearchRegex({ ...baseFind, query: 'C++', wholeWord: true });
    expect('Use C++ today, not C++20'.match(cppRe!)).toEqual(['C++']);
  });

  it('reports invalid regular expressions clearly without throwing', () => {
    const badState: FindState = { ...baseFind, query: '[abc', useRegex: true };
    expect(buildSearchRegex(badState)).toBeNull();
    expect(getSearchRegexError(badState)).toBeTruthy();

    expect(getSearchRegexError({ ...baseFind, query: '[abc', useRegex: false })).toBeNull();
    expect(getSearchRegexError({ ...baseFind, query: '(foo)', useRegex: true })).toBeNull();
  });

  it('expands regex capture references safely', () => {
    const re = /(\w+)-(\d+)/g;
    const match = re.exec('item-42')!;
    expect(expandRegexReplacement('$2:$1 ($$/$&)', match)).toBe('42:item ($/item-42)');
  });
});
