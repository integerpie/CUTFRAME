import React, {useEffect, useState} from 'react';
import {Share} from '@capacitor/share';
import {AlertCircle, CheckCircle2, Loader2, Share2, X} from 'lucide-react';
import {NATIVE_SAVE_EVENT, NativeSaveEventDetail} from '../utils/media';

export const SaveToast: React.FC = () => {
  const [notice, setNotice] = useState<NativeSaveEventDetail | null>(null);

  useEffect(() => {
    let timer: number | undefined;

    const handleEvent = (event: Event) => {
      const detail = (event as CustomEvent<NativeSaveEventDetail>).detail;
      setNotice(detail);
      if (timer) window.clearTimeout(timer);
      if (detail.status === 'saved') {
        timer = window.setTimeout(() => {
          setNotice((current) => (current?.id === detail.id ? null : current));
        }, 9000);
      }
    };

    window.addEventListener(NATIVE_SAVE_EVENT, handleEvent);
    return () => {
      window.removeEventListener(NATIVE_SAVE_EVENT, handleEvent);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  if (!notice) return null;

  const handleShare = async () => {
    if (!notice.uri) return;
    try {
      await Share.share({
        title: notice.filename,
        url: notice.uri,
        dialogTitle: `Share ${notice.filename}`,
      });
    } catch {
      // ignore share cancel
    }
  };

  return (
    <div
      role="status"
      className="fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-md z-50 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#12161F] p-3.5 shadow-xl"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          {notice.status === 'saving' && (
            <Loader2 className="h-4 w-4 mt-0.5 text-blue-500 animate-spin shrink-0" />
          )}
          {notice.status === 'saved' && (
            <CheckCircle2 className="h-4 w-4 mt-0.5 text-emerald-500 shrink-0" />
          )}
          {notice.status === 'error' && (
            <AlertCircle className="h-4 w-4 mt-0.5 text-red-500 shrink-0" />
          )}

          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {notice.status === 'saving' && `Saving ${notice.filename}...`}
              {notice.status === 'saved' && `Saved to ${notice.locationLabel}`}
              {notice.status === 'error' && `Could not save ${notice.filename}`}
            </p>
            {notice.status === 'saved' && (
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Open your phone File Manager to view it in {notice.folderLabel || 'Download/repo/.cutframe'}.
              </p>
            )}
            {notice.status === 'error' && notice.errorMessage && (
              <p className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">
                {notice.errorMessage}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setNotice(null)}
          aria-label="Dismiss notification"
          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-200 shrink-0"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {notice.status === 'saved' && notice.uri && (
        <div className="mt-2.5 flex justify-end">
          <button
            type="button"
            onClick={() => void handleShare()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Share2 className="h-3 w-3" />
            Share File
          </button>
        </div>
      )}
    </div>
  );
};
