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
];

/**
 * Segmented model selector for Auto, Fast, and Pro execution modes.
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
              "rounded-sm font-medium transition-colors disabled:opacity-50",
              compact ? "px-2 py-0.5 text-xs" : "px-2.5 py-1 text-xs",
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
