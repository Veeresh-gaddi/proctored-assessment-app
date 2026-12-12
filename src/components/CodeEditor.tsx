'use client';

import type { ClipboardEvent, KeyboardEvent } from 'react';
import { MAX_CODE_LENGTH } from '@/core/config';

interface CodeEditorProps {
  value: string;
  readOnly: boolean;
  onChange: (nextValue: string) => void;
  onPasteCaptureInfo: (info: { length: number; blocked: boolean }) => void;
}

export function CodeEditor({
  value,
  readOnly,
  onChange,
  onPasteCaptureInfo,
}: CodeEditorProps) {
  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (readOnly) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const nextValue = `${value.slice(0, start)}  ${value.slice(end)}`;
      onChange(nextValue.slice(0, MAX_CODE_LENGTH));
      requestAnimationFrame(() => {
        target.selectionStart = start + 2;
        target.selectionEnd = start + 2;
      });
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    try {
      const clipboardData = e.clipboardData;
      if (!clipboardData) {
        onPasteCaptureInfo({ length: 0, blocked: true });
        return;
      }
      const text = clipboardData.getData('text/plain');
      onPasteCaptureInfo({ length: text.length, blocked: false });
    } catch {
      onPasteCaptureInfo({ length: 0, blocked: true });
    }
  }

  return (
    <textarea
      id="code-editor"
      data-testid="code-editor"
      className="code-textarea"
      value={value}
      readOnly={readOnly}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      maxLength={MAX_CODE_LENGTH}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      aria-label="Solution code editor"
    />
  );
}
