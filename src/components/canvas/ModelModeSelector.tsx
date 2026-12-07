"use client";

import { cn } from "@/lib/utils";
import type { ModelMode } from "@/types/chat";

interface ModelModeSelectorProps {
  value: ModelMode;
  onChange: (mode: ModelMode) => void;
  disabled?: boolean;
  compact?: boolean;
}

const MODEL_OPTIONS: Array<{ value: ModelMode; label: string }> = [
  { value: "auto", label: "Auto" },
  { value: "fast", label: "Fast" },
  { value: "pro", label: "Pro" },
  { value: "low_hallucination", label: "Low Hallucination" },
];

/**
 * Segmented model selector for Auto, Fast, Pro, and Low Hallucination execution modes.
 */
export function ModelModeSelector({
  value,
  onChange,
  disabled = false,
  compact = false,
}: ModelModeSelectorProps) {
  return (
    <div
      role="group"
      aria-label="Model mode"
      className="nodrag inline-flex items-center rounded-md border border-border bg-muted/60 p-0.5"
    >
      {MODEL_OPTIONS.map((option) => {
        const isActive = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            data-testid={`model-mode-${option.value}`}
            onClick={() => onChange(option.value)}
            className={cn(
              "whitespace-nowrap rounded-sm font-medium transition-colors disabled:opacity-50",
              compact ? "px-1.5 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs",
              isActive
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
