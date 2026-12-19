import React, {forwardRef, useCallback, useEffect, useRef, useState} from 'react';
import {Film, Loader2, Play, RotateCcw} from 'lucide-react';
import {ffmpegService} from '../services/ffmpegService';
import {
  createCompatVideoProxy,
  getCachedVideoProxy,
  getFriendlyCodecError,
  MAX_AUTO_PROXY_BYTES,
  needsCompatProxy,
} from '../services/videoProxyService';

export interface UniversalVideoPlayerProps {
  source: File | Blob | null;
  filename: string;
  mimeType?: string;
  nativeUrl?: string | null;
  controls?: boolean;
  playsInline?: boolean;
  className?: string;
  onClick?: () => void;
  onTimeUpdate?: React.ReactEventHandler<HTMLVideoElement>;
  onLoadedMetadata?: React.ReactEventHandler<HTMLVideoElement>;
  onEnded?: React.ReactEventHandler<HTMLVideoElement>;
  onPlay?: React.ReactEventHandler<HTMLVideoElement>;
  onPause?: React.ReactEventHandler<HTMLVideoElement>;
  onProxyReady?: (proxyUrl: string) => void;
  onNativeError?: () => void;
}

type PlayerMode = 'native' | 'proxy' | 'converting' | 'confirm' | 'error';

export const UniversalVideoPlayer = forwardRef<HTMLVideoElement, UniversalVideoPlayerProps>(
  (
    {
      source,
      filename,
      mimeType,
      nativeUrl,
      controls = true,
      playsInline = true,
      className = 'max-h-72 w-full rounded-lg object-contain',
      onClick,
      onTimeUpdate,
      onLoadedMetadata,
      onEnded,
      onPlay,
      onPause,
      onProxyReady,
      onNativeError,
    },
    ref
  ) => {
    const activeTokenRef = useRef(0);
    const onProxyReadyRef = useRef(onProxyReady);
    const onNativeErrorRef = useRef(onNativeError);
    onProxyReadyRef.current = onProxyReady;
    onNativeErrorRef.current = onNativeError;

    const [mode, setMode] = useState<PlayerMode>('native');
    const [proxyUrl, setProxyUrl] = useState<string | null>(null);
    const [progress, setProgress] = useState(0);
    const [stageText, setStageText] = useState('Preparing preview...');
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const startProxy = useCallback(
      (targetSource: File | Blob, targetName: string, token: number) => {
        setMode('converting');
        setProgress(4);
        setStageText('Preparing compatible preview...');
        setErrorMessage(null);

        void createCompatVideoProxy(targetSource, targetName, (pct, msg) => {
          if (activeTokenRef.current !== token) return;
          setProgress(pct);
          setStageText(msg);
        })
          .then((info) => {
            if (activeTokenRef.current !== token) return;
            setProxyUrl(info.url);
            setMode('proxy');
            onProxyReadyRef.current?.(info.url);
          })
          .catch((err) => {
            if (activeTokenRef.current !== token) return;
            const raw = err instanceof Error ? err.message : String(err);
            setErrorMessage(getFriendlyCodecError(raw));
            setMode('error');
          });
      },
      []
    );

    useEffect(() => {
      const token = ++activeTokenRef.current;
      setProxyUrl(null);
      setErrorMessage(null);
      setProgress(0);

      if (!source) {
        setMode('native');
        return;
      }

      const cached = getCachedVideoProxy(source, filename);
      if (cached) {
        setProxyUrl(cached.url);
        setMode('proxy');
        onProxyReadyRef.current?.(cached.url);
        return;
      }

      if (needsCompatProxy(filename, mimeType || source.type)) {
        if (source.size <= MAX_AUTO_PROXY_BYTES) {
          startProxy(source, filename, token);
        } else {
          setMode('confirm');
        }
        return;
      }

      setMode('native');
    }, [source, filename, mimeType, nativeUrl, startProxy]);

    const handleVideoError = () => {
      if (mode === 'proxy') {
        setErrorMessage('Preview playback failed even after transcoding.');
        setMode('error');
        return;
      }
      onNativeErrorRef.current?.();
      if (!source) {
        setErrorMessage('Unable to play this video file.');
        setMode('error');
        return;
      }
      const token = activeTokenRef.current;
      if (source.size <= MAX_AUTO_PROXY_BYTES) {
        startProxy(source, filename, token);
      } else {
        setMode('confirm');
      }
    };

    const handleCancelProxy = () => {
      activeTokenRef.current += 1;
      ffmpegService.cancelActive();
      setMode('confirm');
      setProgress(0);
    };

    const handleManualGenerate = () => {
      if (!source) return;
      const token = ++activeTokenRef.current;
      startProxy(source, filename, token);
    };

    if (mode === 'converting') {
      return (
        <div className="flex w-full flex-col items-center justify-center gap-3 py-8 px-4 text-center">
          <Loader2 className="h-7 w-7 animate-spin text-blue-400" />
          <div className="space-y-1 w-full max-w-xs">
            <p className="text-xs font-medium text-slate-200">{stageText}</p>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-blue-500 transition-all duration-200"
                style={{width: `${Math.max(4, Math.min(100, progress))}%`}}
              />
            </div>
            <p className="font-mono text-[11px] text-slate-400">
              Decoding format for in-app playback ({Math.round(progress)}%)
            </p>
          </div>
          <button
            type="button"
            onClick={handleCancelProxy}
            className="rounded-lg border border-slate-700 px-3 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-800 transition-colors"
          >
            Cancel
          </button>
        </div>
      );
    }

    if (mode === 'confirm') {
      return (
        <div className="flex w-full flex-col items-center justify-center gap-3 py-8 px-4 text-center">
          <Film className="h-8 w-8 text-slate-500" />
          <p className="text-xs font-medium text-slate-200 max-w-xs">
            This video format needs an offline compatibility preview to play in-app.
          </p>
          <button
            type="button"
            onClick={handleManualGenerate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
          >
            <Play className="h-3.5 w-3.5" />
            Play Compatible Preview
          </button>
        </div>
      );
    }

    if (mode === 'error') {
      return (
        <div className="flex w-full flex-col items-center justify-center gap-2.5 py-8 px-4 text-center">
          <Film className="h-8 w-8 text-slate-500" />
          <p className="text-xs font-medium text-slate-200 max-w-xs">
            {errorMessage || 'Could not play a preview for this video.'}
          </p>
          <button
            type="button"
            onClick={handleManualGenerate}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Retry Preview
          </button>
        </div>
      );
    }

    const src = mode === 'proxy' ? proxyUrl || undefined : nativeUrl || undefined;
    if (!src) {
      return null;
    }

    return (
      <video
        ref={ref}
        src={src}
        controls={controls}
        playsInline={playsInline}
        onClick={onClick}
        onError={handleVideoError}
        onTimeUpdate={onTimeUpdate}
        onLoadedMetadata={onLoadedMetadata}
        onEnded={onEnded}
        onPlay={onPlay}
        onPause={onPause}
        className={className}
      />
    );
  }
);

UniversalVideoPlayer.displayName = 'UniversalVideoPlayer';
