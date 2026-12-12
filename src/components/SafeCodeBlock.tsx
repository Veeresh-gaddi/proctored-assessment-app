'use client';

import type { ReactNode } from 'react';
import Prism from 'prismjs';
import 'prismjs/components/prism-javascript';

interface SafeCodeBlockProps {
  code: string;
}

const TOKEN_CLASS_MAP: Record<string, string> = {
  comment: 'tok-comment',
  prolog: 'tok-comment',
  doctype: 'tok-comment',
  cdata: 'tok-comment',
  keyword: 'tok-keyword',
  boolean: 'tok-keyword',
  string: 'tok-string',
  char: 'tok-string',
  template: 'tok-string',
  number: 'tok-number',
  function: 'tok-function',
  operator: 'tok-operator',
  punctuation: 'tok-punctuation',
};

function renderPrismToken(token: string | Prism.Token, key: string): ReactNode {
  if (typeof token === 'string') {
    return token;
  }

  const className = TOKEN_CLASS_MAP[token.type] ?? undefined;
  const content = Array.isArray(token.content)
    ? token.content.map((child, idx) => renderPrismToken(child, `${key}-${idx}`))
    : typeof token.content === 'string'
      ? token.content
      : renderPrismToken(token.content, `${key}-0`);

  return (
    <span key={key} className={className}>
      {content}
    </span>
  );
}

/**
 * Renders user-submitted code with Prism tokenization purely via React JSX nodes.
 * Never uses dangerouslySetInnerHTML so all candidate text is safely escaped by React.
 */
export function SafeCodeBlock({ code }: SafeCodeBlockProps) {
  const grammar = Prism.languages.javascript;
  if (!grammar) {
    return <pre className="code-viewer">{code}</pre>;
  }

  const tokens = Prism.tokenize(code, grammar);
  return (
    <pre className="code-viewer" data-testid="submitted-code">
      <code>{tokens.map((tok, index) => renderPrismToken(tok, `t-${index}`))}</code>
    </pre>
  );
}
