import React, {useEffect, useState} from 'react';
import {Share} from '@capacitor/share';
import {AlertCircle, CheckCircle2, FolderKey, Loader2, RefreshCw, Share2, X} from 'lucide-react';
import {
  NATIVE_SAVE_EVENT,
  NativeSaveEventDetail,
  requestNativeStoragePermission,
  retryPendingNativeSave,
  shareNativeBlob,
} from '../utils/media';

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
    try {
      if (notice.blob) {
        await shareNativeBlob(notice.blob, notice.filename);
        return;
      }
      if (!notice.uri) return;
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
          {notice.status === 'permission_needed' && (
            <FolderKey className="h-4 w-4 mt-0.5 text-amber-500 shrink-0" />
          )}
          {notice.status === 'error' && (
            <AlertCircle className="h-4 w-4 mt-0.5 text-red-500 shrink-0" />
          )}

          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {notice.status === 'saving' && `Saving ${notice.filename}...`}
              {notice.status === 'saved' && `Saved to ${notice.locationLabel}`}
              {notice.status === 'permission_needed' &&
                'Allow folder access for Download/repo/.cutframe'}
              {notice.status === 'error' && `Could not save ${notice.filename}`}
            </p>
            {notice.status === 'saved' && (
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Open your phone File Manager (enable hidden files) to view it in{' '}
                {notice.folderLabel || 'Download/repo/.cutframe'}.
              </p>
            )}
            {notice.status === 'permission_needed' && (
              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                {notice.permissionKind === 'all_files'
                  ? "Android requires 'All files access' once so apps can create dot-folders (.cutframe) instead of _.cutframe."
                  : 'Grant storage permission once so Cutframe can write into Download/repo/.cutframe.'}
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

      {notice.status === 'permission_needed' && (
        <div className="mt-2.5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => retryPendingNativeSave()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-3 w-3" />
            Retry Save
          </button>
          <button
            type="button"
            onClick={() => requestNativeStoragePermission()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <FolderKey className="h-3 w-3" />
            Allow Access
          </button>
        </div>
      )}

      {notice.status === 'saved' && (notice.blob || notice.uri) && (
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
