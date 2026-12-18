import React, {useRef, useState} from 'react';
import {Film, Image as ImageIcon, Music, Upload} from 'lucide-react';
import {MediaMetadata} from '../types/media';
import {formatBytes, formatDurationShort, snapshotFileForNative} from '../utils/media';

interface MediaDropzoneProps {
  accept: string;
  label: string;
  hint: string;
  kind?: 'video' | 'audio' | 'image' | 'any';
  file: File | null;
  metadata?: MediaMetadata | null;
  onFileSelect: (file: File) => void;
  onClear?: () => void;
  compact?: boolean;
}

export const MediaDropzone: React.FC<MediaDropzoneProps> = ({
  accept,
  label,
  hint,
  kind = 'any',
  file,
  metadata,
  onFileSelect,
  onClear,
  compact = false,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = (files: FileList | null) => {
    if (files && files[0]) {
      const picked = files[0];
      void snapshotFileForNative(picked).then((stable) => onFileSelect(stable));
    }
  };

  const Icon =
    kind === 'audio' ? Music : kind === 'image' ? ImageIcon : kind === 'video' ? Film : Upload;

  if (file && !compact) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200">
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
              {file.name}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono">
              <span>{formatBytes(file.size)}</span>
              {metadata && metadata.duration > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatDurationShort(metadata.duration)}</span>
                </>
              )}
              {metadata && metadata.width && metadata.height ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {metadata.width}×{metadata.height}
                  </span>
                </>
              ) : null}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={inputRef}
            type="file"
            accept={accept}
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            Replace File
          </button>
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Clear
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => inputRef.current?.click()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
      className={`group flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed transition-colors ${
        compact ? 'px-4 py-5' : 'px-6 py-10'
      } ${
        isDragging
          ? 'border-blue-500 bg-blue-500/5'
          : 'border-slate-300 dark:border-slate-700/90 bg-slate-50/70 dark:bg-[#12161F] hover:border-slate-400 dark:hover:border-slate-600'
      } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0E14] text-slate-700 dark:text-slate-200 group-hover:text-blue-500 transition-colors">
        <Icon className="h-5 w-5" />
      </div>
      <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">{label}</p>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 text-center max-w-md">{hint}</p>
    </div>
  );
};
