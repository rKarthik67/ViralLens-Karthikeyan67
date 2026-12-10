"use client";

import { useState } from "react";
import type { Citation } from "@/lib/api";

/** green ≥70%, gold ≥40%, red below — mirrors the author's NCC/HPM project's
 *  src-relevance-fill high/mid/low color coding. */
function relevanceColor(pct: number): { bar: string; text: string } {
  if (pct >= 70) return { bar: "bg-teal", text: "text-teal" };
  if (pct >= 40) return { bar: "bg-gold", text: "text-gold" };
  return { bar: "bg-rust", text: "text-rust" };
}

export function CitationList({ sources }: { sources: Citation[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  if (sources.length === 0) return null;

  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {sources.map((s) => (
        <div key={s.index} className="animate-badge-in relative">
          <button
            onClick={() => setOpenIndex(openIndex === s.index ? null : s.index)}
            className="inline-flex items-center gap-1 rounded-full border border-amber/20 bg-amber-soft px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-amber/50"
            title={s.documentName}
          >
            <span className="font-bold text-amber">[{s.index}]</span>
            <span className="max-w-[10rem] truncate">{s.documentName}</span>
            {s.pageNumber != null && <span className="text-ink-soft">p.{s.pageNumber}</span>}
          </button>

          {openIndex === s.index && (
            <div className="animate-fade-in absolute left-0 top-full z-10 mt-1.5 w-72 rounded-xl border border-line bg-panel p-3 text-xs shadow-lg">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-semibold text-ink">
                  {s.documentName}
                  {s.pageNumber != null && `, page ${s.pageNumber}`}
                </span>
              </div>
              <div className="mb-2 flex items-center gap-2">
                <div className="h-1 w-12 overflow-hidden rounded-full bg-line">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${relevanceColor(s.relevance).bar}`}
                    style={{ width: `${Math.max(4, Math.min(100, s.relevance))}%` }}
                  />
                </div>
                <span className={`text-[11px] font-bold ${relevanceColor(s.relevance).text}`}>
                  {s.relevance}% match
                </span>
              </div>
              <p className="text-ink-soft">“{s.snippet}”</p>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
