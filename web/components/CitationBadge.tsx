"use client";

import { useState } from "react";
import type { Citation } from "@/lib/api";

export function CitationList({ sources }: { sources: Citation[] }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  if (sources.length === 0) return null;

  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {sources.map((s) => (
        <div key={s.index} className="relative">
          <button
            onClick={() => setOpenIndex(openIndex === s.index ? null : s.index)}
            className="inline-flex items-center gap-1 rounded-sm border border-amber/40 bg-amber-soft px-1.5 py-0.5 text-xs font-medium text-ink hover:border-amber"
            title={s.documentName}
          >
            <span className="text-amber">[{s.index}]</span>
            <span className="max-w-[10rem] truncate">{s.documentName}</span>
            {s.pageNumber != null && <span className="text-ink-soft">p.{s.pageNumber}</span>}
          </button>

          {openIndex === s.index && (
            <div className="absolute left-0 top-full z-10 mt-1 w-72 rounded border border-line bg-panel p-3 text-xs shadow-lg">
              <div className="mb-1 flex items-center justify-between">
                <span className="font-medium text-ink">
                  {s.documentName}
                  {s.pageNumber != null && `, page ${s.pageNumber}`}
                </span>
                <span className="text-ink-soft">{s.relevance}% match</span>
              </div>
              <p className="text-ink-soft">“{s.snippet}”</p>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
