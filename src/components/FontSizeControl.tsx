import React from "react";
import { Minus, Plus, Type } from "lucide-react";

interface FontSizeControlProps {
  fontSize: number;
  min?: number;
  max?: number;
  onChange: (nextSize: number) => void;
}

export const FontSizeControl: React.FC<FontSizeControlProps> = ({
  fontSize,
  min = 13,
  max = 19,
  onChange,
}) => {
  return (
    <div
      className="inline-flex items-center gap-0.5"
      role="group"
      aria-label="Font size controls"
    >
      <Type className="mr-1 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
      <button
        type="button"
        onClick={() => onChange(Math.max(min, fontSize - 1))}
        disabled={fontSize <= min}
        aria-label="Decrease font size"
        title="Decrease font size"
        className="flex h-7 w-7 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => onChange(16)}
        title="Reset font size to 16px"
        className="min-w-[44px] rounded-md px-1.5 py-1 font-mono text-xs font-medium tabular-nums text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        {fontSize}px
      </button>
      <button
        type="button"
        onClick={() => onChange(Math.min(max, fontSize + 1))}
        disabled={fontSize >= max}
        aria-label="Increase font size"
        title="Increase font size"
        className="flex h-7 w-7 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
