import type { FindState } from '../types/typora';

export function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Compile a search RegExp for Find & Replace.
 * Uses ASCII-word lookarounds instead of `\b` so whole-word matching works
 * reliably for CJK text (e.g. `模式`) and symbol-edged terms (e.g. `C++`).
 */
export function buildSearchRegex(findState?: FindState): RegExp | null {
  if (!findState || !findState.isOpen || !findState.query) return null;
  const raw = findState.useRegex
    ? findState.query
    : escapeRegExp(findState.query);
  const pattern = findState.wholeWord
    ? `(?<![A-Za-z0-9_])(?:${raw})(?![A-Za-z0-9_])`
    : raw;
  const flags = findState.caseSensitive ? 'g' : 'gi';
  try {
    return new RegExp(pattern, flags);
  } catch {
    return null;
  }
}

export function getSearchRegexError(findState?: FindState): string | null {
  if (!findState || !findState.isOpen || !findState.useRegex || !findState.query) {
    return null;
  }
  const pattern = findState.wholeWord
    ? `(?<![A-Za-z0-9_])(?:${findState.query})(?![A-Za-z0-9_])`
    : findState.query;
  const flags = findState.caseSensitive ? 'g' : 'gi';
  try {
    // Validate compilation only
    void new RegExp(pattern, flags);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : 'Invalid regular expression';
  }
}

export function expandRegexReplacement(
  template: string,
  match: RegExpExecArray
): string {
  const maxGroup = match.length - 1;
  return template.replace(/\$(?:\$|&|(\d{1,2}))/g, (token, digits?: string) => {
    if (token === '$$') return '$';
    if (token === '$&') return match[0] ?? '';
    if (!digits) return token;
    const num = Number.parseInt(digits, 10);
    if (num >= 1 && num <= maxGroup) {
      return match[num] ?? '';
    }
    if (digits.length === 2) {
      const first = Number.parseInt(digits[0], 10);
      if (first >= 1 && first <= maxGroup) {
        return (match[first] ?? '') + digits[1];
      }
    }
    return token;
  });
}
