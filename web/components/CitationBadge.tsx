"use client";

import type { Citation } from "@/lib/api";

/** green ≥70%, gold ≥40%, red below — mirrors the author's NCC/HPM project's
 *  src-relevance-fill high/mid/low color coding. */
function relevanceColor(pct: number): { bar: string; text: string } {
  if (pct >= 70) return { bar: "bg-teal", text: "text-teal" };
  if (pct >= 40) return { bar: "bg-gold", text: "text-gold" };
  return { bar: "bg-rust", text: "text-rust" };
}

export function CitationList({ sources }: { sources: Citation[] }) {
  if (sources.length === 0) return null;

  return (
    // Single row, horizontally scrollable, deliberately NOT flex-wrap: each
    // badge's popover below is position:absolute and reserves no layout
    // space, so when badges wrapped onto a 2nd/3rd row, a popover opening
    // under a row-1 badge landed exactly where row-2's badges already were —
    // visually overlapping them. One row means there's never a second row of
    // badges underneath for a popover to collide with.
    <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
      {sources.map((s) => (
        // "group" + group-hover below makes this a pure hover tooltip — no
        // click, no state. Hovering the badge OR the popover itself keeps it
        // open (both are inside this one group), moving off either closes it
        // immediately. Previously this was click-to-toggle with no
        // click-outside handler, so it stayed open until clicked again —
        // easy to miss and felt "stuck".
        <div key={s.index} className="animate-badge-in group relative flex-shrink-0">
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-full border border-amber/20 bg-amber-soft px-2.5 py-1 text-xs font-medium text-ink transition-colors group-hover:border-amber/50"
            title={s.documentName}
          >
            <span className="font-bold text-amber">[{s.index}]</span>
            <span className="max-w-[10rem] truncate">{s.documentName}</span>
            {s.pageNumber != null && <span className="text-ink-soft">p.{s.pageNumber}</span>}
          </button>

          <div
            className="pointer-events-none absolute left-0 top-full z-10 mt-1.5 w-72 translate-y-1 rounded-xl border border-line bg-panel p-3 text-xs opacity-0 shadow-lg transition-all duration-150 group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100"
          >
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
        </div>
      ))}
    </div>
  );
}
