"use client";

import { cn } from "@/lib/utils";
import type { ModelMode } from "@/types/chat";

interface ModelModeSelectorProps {
  value: ModelMode;
  onChange: (mode: ModelMode) => void;
  disabled?: boolean;
  compact?: boolean;
}

const MODEL_OPTIONS: Array<{ value: ModelMode; label: string; title: string }> = [
  {
    value: "auto",
    label: "Auto",
    title: "Automatically route between Fast and Pro models",
  },
  {
    value: "fast",
    label: "Fast",
    title: "Use the Fast model directly",
  },
  {
    value: "pro",
    label: "Pro",
    title: "Use the Pro reasoning model directly",
  },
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
            title={option.title}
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
