import React from 'react';
import {Capacitor} from '@capacitor/core';
import {CheckCircle2, Download, Film, RefreshCw, Scissors, Share2} from 'lucide-react';
import {StudioExportItem, ToolId} from '../types/media';
import {folderForTool, formatBytes, shareNativeBlob, triggerDownload} from '../utils/media';
import {UniversalVideoPlayer} from './UniversalVideoPlayer';

interface ResultCardProps {
  result: StudioExportItem;
  originalSize?: number;
  onSendToTool?: (file: File, targetTool: ToolId) => void;
}

export const ResultCard: React.FC<ResultCardProps> = ({
  result,
  originalSize,
  onSendToTool,
}) => {
  const isNative = Capacitor.isNativePlatform();
  const isVideo = result.mimeType.startsWith('video/');
  const isAudio = result.mimeType.startsWith('audio/');
  const isImage = result.mimeType.startsWith('image/');

  const sizeDelta =
    originalSize && originalSize > 0
      ? Math.round(((result.size - originalSize) / originalSize) * 100)
      : null;

  const toFile = () => new File([result.blob], result.name, {type: result.mimeType});

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
            {result.name}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono shrink-0">
          <span>{formatBytes(result.size)}</span>
          {sizeDelta !== null && (
            <>
              <span aria-hidden="true">·</span>
              <span
                className={
                  sizeDelta <= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
                }
              >
                {sizeDelta > 0 ? `+${sizeDelta}%` : `${sizeDelta}%`}
              </span>
            </>
          )}
        </div>
      </div>

      <div className="bg-slate-950/90 flex items-center justify-center p-3 min-h-44">
        {isVideo && (
          <UniversalVideoPlayer
            source={result.blob}
            filename={result.name}
            mimeType={result.mimeType}
            nativeUrl={result.url}
            className="max-h-72 w-full rounded-lg object-contain"
          />
        )}
        {isAudio && (
          <div className="w-full px-3 py-5">
            <audio src={result.url} controls className="w-full" />
          </div>
        )}
        {isImage && (
          <img
            src={result.url}
            alt={result.name}
            className="max-h-72 rounded-lg object-contain"
          />
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-50/70 dark:bg-[#0F131B]">
        <div className="flex flex-wrap items-center gap-2">
          {onSendToTool && (isVideo || isAudio) && (
            <button
              type="button"
              onClick={() => onSendToTool(toFile(), 'cut')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#12161F] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Scissors className="h-3.5 w-3.5" />
              Cut Output
            </button>
          )}
          {onSendToTool && isVideo && (
            <button
              type="button"
              onClick={() => onSendToTool(toFile(), 'frames')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#12161F] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Film className="h-3.5 w-3.5" />
              Extract Frames
            </button>
          )}
          {onSendToTool && (isVideo || isAudio) && (
            <button
              type="button"
              onClick={() => onSendToTool(toFile(), 'convert')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#12161F] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Convert Again
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isNative && (
            <button
              type="button"
              onClick={() => void shareNativeBlob(result.blob, result.name)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#12161F] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              triggerDownload(result.blob, result.name, folderForTool(result.tool, result.mimeType))
            }
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            {isNative ? 'Save to Device' : 'Download File'}
          </button>
        </div>
      </div>
    </div>
  );
};
