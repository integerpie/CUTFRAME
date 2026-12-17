import React, {useEffect, useState} from 'react';
import {Capacitor} from '@capacitor/core';
import {Check, Download, HardDriveDownload, Share, Smartphone, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';
import {ffmpegService} from '../services/ffmpegService';

export const PWAInstallButton: React.FC = () => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [engineCached, setEngineCached] = useState(false);
  const [isCaching, setIsCaching] = useState(false);
  const isNative = Capacitor.isNativePlatform();

  useEffect(() => {
    void ffmpegService.isEngineCachedOffline().then(setEngineCached);
  }, [showGuideModal]);

  const handlePrecache = async () => {
    setIsCaching(true);
    const ok = await ffmpegService.precacheOfflineEngine();
    setEngineCached(ok);
    setIsCaching(false);
  };

  if (isNative) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
        <Check className="h-3.5 w-3.5" />
        Offline App
      </span>
    );
  }

  if (isInstalled) {
    return (
      <button
        type="button"
        onClick={() => setShowGuideModal(true)}
        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#12161F] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
      >
        <HardDriveDownload className="h-3.5 w-3.5 text-emerald-500" />
        {engineCached ? 'Offline Ready' : 'Cache Offline'}
      </button>
    );
  }

  return (
    <>
      {isInstallable ? (
        <button
          type="button"
          onClick={() => void install()}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          Install App
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setShowGuideModal(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          {isIOS ? 'Install on iOS' : 'Install & Offline'}
        </button>
      )}

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {isInstalled ? 'Offline Engine Status' : 'Install Cutframe Studio'}
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Run video and audio processing locally with no internet connection.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!isInstalled && (
              <div className="mt-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0E14] p-4 text-xs text-slate-700 dark:text-slate-300 space-y-2">
                {isIOS ? (
                  <>
                    <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                      <Smartphone className="h-4 w-4 text-blue-500" />
                      Install on iPhone or iPad
                    </div>
                    <p>
                      1. Tap the <Share className="inline h-3.5 w-3.5 mx-0.5" /> <strong>Share</strong>{' '}
                      button in the Safari toolbar.
                    </p>
                    <p>
                      2. Scroll down and select <strong>Add to Home Screen</strong>.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      Install as Desktop or Mobile App
                    </p>
                    <p>
                      Open the browser address bar install icon or browser menu and choose{' '}
                      <strong>Install Cutframe Studio</strong> (available once opened directly on
                      your Vercel URL over HTTPS).
                    </p>
                  </>
                )}
              </div>
            )}

            <div className="mt-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0E14] p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Offline WebAssembly Engine (~31 MB)
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {engineCached
                      ? 'Cached in browser storage for offline conversions.'
                      : 'Download once to process media with zero connection.'}
                  </p>
                </div>
                {engineCached ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                    <Check className="h-3.5 w-3.5" />
                    Cached
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={isCaching}
                    onClick={() => void handlePrecache()}
                    className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    {isCaching ? 'Caching...' : 'Cache Now'}
                  </button>
                )}
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
