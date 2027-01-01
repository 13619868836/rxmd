import React, { useEffect, useRef } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Replace,
  ReplaceAll,
  X,
} from 'lucide-react';
import type { FindState, LanguageCode } from '../../types/typora';
import { formatMessage, getMessages } from '../../utils/i18n';
import { getSearchRegexError } from '../../utils/searchUtils';

export interface FindReplaceBarProps {
  findState: FindState;
  language: LanguageCode;
  focusTrigger?: number;
  onChange: (patch: Partial<FindState>) => void;
  onNext: () => void;
  onPrevious: () => void;
  onReplace: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
}

export const FindReplaceBar: React.FC<FindReplaceBarProps> = ({
  findState,
  language,
  focusTrigger = 0,
  onChange,
  onNext,
  onPrevious,
  onReplace,
  onReplaceAll,
  onClose,
}) => {
  const msg = getMessages(language);
  const fr = msg.findReplace;
  const findInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (findState.isOpen) {
      requestAnimationFrame(() => {
        findInputRef.current?.focus();
        findInputRef.current?.select();
      });
    }
  }, [findState.isOpen, focusTrigger]);

  if (!findState.isOpen) return null;

  const regexError = getSearchRegexError(findState);
  const matchLabel =
    findState.query.trim().length === 0
      ? ''
      : regexError
      ? fr.invalidRegex
      : findState.totalMatches === 0
      ? fr.noResults
      : formatMessage(fr.matchCount, {
          current: findState.currentMatch,
          total: findState.totalMatches,
        });

  return (
    <div
      className="find-replace-bar"
      role="dialog"
      aria-label={fr.findPlaceholder}
      data-testid="find-replace-bar"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
          requestAnimationFrame(() => {
            document
              .querySelector<HTMLElement>('.source-editor-textarea, .ProseMirror')
              ?.focus({ preventScroll: true });
          });
        }
      }}
    >
      <div className="find-replace-row">
        <button
          type="button"
          className="icon-btn"
          title={msg.menu.items.replace}
          onClick={() => onChange({ showReplace: !findState.showReplace })}
        >
          {findState.showReplace ? (
            <ChevronDown size={14} />
          ) : (
            <ChevronRight size={14} />
          )}
        </button>

        <div className="find-input-wrap">
          <input
            ref={findInputRef}
            type="text"
            className="find-input"
            style={
              regexError
                ? { borderColor: 'var(--danger-color)', paddingRight: 68 }
                : undefined
            }
            aria-invalid={Boolean(regexError)}
            title={regexError ?? undefined}
            value={findState.query}
            placeholder={fr.findPlaceholder}
            onChange={(e) => onChange({ query: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (e.shiftKey) onPrevious();
                else onNext();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
          />
          {matchLabel ? (
            <span
              className="find-match-count"
              style={regexError ? { color: 'var(--danger-color)' } : undefined}
              title={regexError ?? undefined}
              data-testid={regexError ? 'find-regex-error' : undefined}
            >
              {matchLabel}
            </span>
          ) : null}
        </div>

        <button
          type="button"
          className={`find-toggle-btn${findState.caseSensitive ? ' active' : ''}`}
          title={fr.matchCase}
          onClick={() => onChange({ caseSensitive: !findState.caseSensitive })}
        >
          Aa
        </button>
        <button
          type="button"
          className={`find-toggle-btn${findState.wholeWord ? ' active' : ''}`}
          title={fr.wholeWord}
          onClick={() => onChange({ wholeWord: !findState.wholeWord })}
        >
          W
        </button>
        <button
          type="button"
          className={`find-toggle-btn${findState.useRegex ? ' active' : ''}`}
          title={fr.useRegex}
          onClick={() => onChange({ useRegex: !findState.useRegex })}
        >
          .*
        </button>

        <button
          type="button"
          className="icon-btn"
          title={fr.previous}
          disabled={findState.totalMatches === 0}
          onClick={onPrevious}
        >
          <ChevronUp size={14} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={fr.next}
          disabled={findState.totalMatches === 0}
          onClick={onNext}
        >
          <ChevronDown size={14} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={fr.close}
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>

      {findState.showReplace ? (
        <div className="find-replace-row" style={{ paddingLeft: 32 }}>
          <div className="find-input-wrap">
            <input
              type="text"
              className="find-input"
              style={{ paddingRight: 10 }}
              value={findState.replaceText}
              placeholder={fr.replacePlaceholder}
              onChange={(e) => onChange({ replaceText: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onReplace();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  onClose();
                }
              }}
            />
          </div>

          <button
            type="button"
            className="btn"
            style={{ height: 26, padding: '0 8px', fontSize: 11.5 }}
            title={fr.replace}
            disabled={findState.totalMatches === 0}
            onClick={onReplace}
          >
            <Replace size={12} />
            <span>{fr.replace}</span>
          </button>
          <button
            type="button"
            className="btn"
            style={{ height: 26, padding: '0 8px', fontSize: 11.5 }}
            title={fr.replaceAll}
            disabled={findState.totalMatches === 0}
            onClick={onReplaceAll}
          >
            <ReplaceAll size={12} />
            <span>{fr.replaceAll}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
};

export default FindReplaceBar;
