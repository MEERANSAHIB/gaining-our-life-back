import React from 'react';

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="text-ink font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="px-1.5 py-0.5 rounded bg-raised text-ink text-xs font-mono">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/**
 * Safe React Markdown renderer for AI output (zero dangerouslySetInnerHTML).
 */
export function SafeMarkdown({ content }: { content: string }): React.ReactElement {
  const lines = content.split(/\r?\n/);
  const nodes: React.ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyBase: string): void => {
    if (listItems.length === 0) return;
    nodes.push(
      <ul key={keyBase} className="list-disc pl-5 space-y-1.5 text-mute text-sm">
        {listItems.map((item, i) => (
          <li key={i}>{renderInline(item)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(`list-${index}`);
      return;
    }
    if (line.startsWith('- ') || line.startsWith('* ')) {
      listItems.push(line.slice(2).trim());
      return;
    }
    flushList(`list-${index}`);
    if (line.startsWith('### ')) {
      nodes.push(
        <h4 key={`h-${index}`} className="font-semibold text-ink text-base mt-2">
          {renderInline(line.slice(4))}
        </h4>,
      );
      return;
    }
    if (line.startsWith('## ')) {
      nodes.push(
        <h3 key={`h2-${index}`} className="font-semibold text-ink text-lg mt-2">
          {renderInline(line.slice(3))}
        </h3>,
      );
      return;
    }
    nodes.push(
      <p key={`p-${index}`} className="text-mute text-sm">
        {renderInline(line)}
      </p>,
    );
  });

  flushList('list-end');
  return <div className="space-y-2">{nodes}</div>;
}
