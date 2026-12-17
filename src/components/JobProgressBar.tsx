import React from 'react';
import {AlertCircle, X} from 'lucide-react';

interface JobProgressBarProps {
  isProcessing: boolean;
  progress: number;
  stageText: string;
  error: string | null;
  onCancel?: () => void;
  onDismissError?: () => void;
}

export const JobProgressBar: React.FC<JobProgressBarProps> = ({
  isProcessing,
  progress,
  stageText,
  error,
  onCancel,
  onDismissError,
}) => {
  if (!isProcessing && !error) return null;

  if (error) {
    return (
      <div
        role="alert"
        className="flex items-start justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <div className="min-w-0">
            <p className="font-medium">Processing failed</p>
            <p className="mt-0.5 text-xs opacity-90 break-words">{error}</p>
          </div>
        </div>
        {onDismissError && (
          <button
            type="button"
            onClick={onDismissError}
            aria-label="Dismiss error"
            className="rounded-md p-1 hover:bg-red-500/15 transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] px-4 py-3.5">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
            {stageText || 'Processing media...'}
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="font-mono text-xs font-medium text-blue-600 dark:text-blue-400">
            {Math.min(100, Math.max(0, Math.round(progress)))}%
          </span>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
          )}
        </div>
      </div>
      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
        <div
          className="h-full rounded-full bg-blue-600 dark:bg-blue-500 transition-[width] duration-200 ease-out"
          style={{width: `${Math.min(100, Math.max(4, progress))}%`}}
        />
      </div>
    </div>
  );
};
