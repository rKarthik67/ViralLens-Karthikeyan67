"use client";

import { PIPELINE_STAGES, type PipelineStage } from "@/lib/api";

const LABELS: Record<(typeof PIPELINE_STAGES)[number], string> = {
  query: "Query",
  embed: "Embed",
  retrieve: "Retrieve",
  filter: "Filter",
  generate: "Generate",
};

export default function RagPipeline({ stage }: { stage: PipelineStage }) {
  const activeIdx = stage === "idle" ? -1 : stage === "done" ? PIPELINE_STAGES.length : PIPELINE_STAGES.indexOf(stage as (typeof PIPELINE_STAGES)[number]);

  return (
    <div className="px-4 pb-3">
      <p className="mb-1.5 text-xs text-paper/40">RAG pipeline</p>
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
        {PIPELINE_STAGES.map((s, idx) => {
          const completed = idx < activeIdx || stage === "done";
          const active = idx === activeIdx && stage !== "done";
          return (
            <span key={s} className="flex items-center gap-1">
              <span
                className={`rounded-sm px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide transition-colors duration-300 ${
                  active
                    ? "animate-pipe-glow bg-amber text-white"
                    : completed
                      ? "bg-teal text-white shadow-[0_2px_8px_rgba(5,150,105,0.25)]"
                      : "bg-white/5 text-paper/40"
                }`}
              >
                {LABELS[s]}
              </span>
              {idx < PIPELINE_STAGES.length - 1 && (
                <span className={completed ? "text-teal" : "text-paper/20"}>&rarr;</span>
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
}
