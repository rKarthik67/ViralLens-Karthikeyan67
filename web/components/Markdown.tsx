/**
 * Deliberately NOT a full CommonMark parser — just the subset the system
 * prompt in retrieval.ts actually asks the model to use: ## headers, **bold**,
 * `inline code`, bullet lists, numbered lists, and simple tables. Written by
 * hand instead of adding react-markdown/remark as a dependency, since every
 * new package here means another npm install cycle before a real test run —
 * see CLAUDE.md for why that's been worth avoiding this week.
 */

import { Fragment, type ReactNode } from "react";

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  // Split on **bold** and `code` without a real tokenizer — good enough for
  // the flat, non-nested formatting the model is asked to produce.
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    const key = `${keyPrefix}-${i}`;
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code key={key} className="rounded bg-paper px-1.5 py-0.5 font-mono text-[0.85em] text-[#be185d]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={key}>{part}</Fragment>;
  });
}

function isTableBlock(lines: string[]): boolean {
  return (
    lines.length >= 2 &&
    lines[0].trim().startsWith("|") &&
    /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(lines[1].trim())
  );
}

function renderTable(lines: string[], key: string): ReactNode {
  const toCells = (line: string) =>
    line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
  const header = toCells(lines[0]);
  const rows = lines.slice(2).map(toCells);

  return (
    <div key={key} className="my-2 overflow-x-auto">
      <table className="min-w-full border-collapse text-sm">
        <thead>
          <tr>
            {header.map((cell, i) => (
              <th
                key={i}
                className="border-b border-line bg-paper px-2.5 py-1.5 text-left text-xs font-bold uppercase tracking-wide text-ink-soft"
              >
                {renderInline(cell, `${key}-h${i}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri}>
              {row.map((cell, ci) => (
                <td key={ci} className="border-b border-line/60 px-2 py-1 align-top">
                  {renderInline(cell, `${key}-r${ri}c${ci}`)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Markdown({ text }: { text: string }) {
  const blocks = text.replace(/\r\n/g, "\n").split(/\n{2,}/);

  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {blocks.map((block, bi) => {
        const lines = block.split("\n").filter((l) => l.trim() !== "");
        if (lines.length === 0) return null;
        const key = `b${bi}`;

        const headingMatch = lines[0].match(/^(#{2,4})\s+(.*)$/);
        if (headingMatch && lines.length === 1) {
          const level = headingMatch[1].length;
          const Tag = (level === 2 ? "h2" : level === 3 ? "h3" : "h4") as "h2" | "h3" | "h4";
          const sizeClass = level === 2 ? "text-base" : "text-sm";
          return (
            <Tag key={key} className={`${sizeClass} font-bold tracking-tight text-ink`}>
              {renderInline(headingMatch[2], key)}
            </Tag>
          );
        }

        if (isTableBlock(lines)) {
          return renderTable(lines, key);
        }

        const isBulletList = lines.every((l) => /^[-*]\s+/.test(l.trim()));
        if (isBulletList) {
          return (
            <ul key={key} className="list-disc space-y-1 pl-5">
              {lines.map((l, li) => (
                <li key={li}>{renderInline(l.trim().replace(/^[-*]\s+/, ""), `${key}-${li}`)}</li>
              ))}
            </ul>
          );
        }

        const isNumberedList = lines.every((l) => /^\d+[.)]\s+/.test(l.trim()));
        if (isNumberedList) {
          return (
            <ol key={key} className="list-decimal space-y-1 pl-5">
              {lines.map((l, li) => (
                <li key={li}>{renderInline(l.trim().replace(/^\d+[.)]\s+/, ""), `${key}-${li}`)}</li>
              ))}
            </ol>
          );
        }

        return (
          <p key={key} className="whitespace-pre-wrap">
            {lines.map((l, li) => (
              <Fragment key={li}>
                {li > 0 && <br />}
                {renderInline(l, `${key}-${li}`)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
