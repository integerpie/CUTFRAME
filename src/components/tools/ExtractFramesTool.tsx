import React, {useEffect, useRef, useState} from 'react';
import JSZip from 'jszip';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderArchive,
  Layers,
  Trash2,
  X,
} from 'lucide-react';
import {ffmpegService} from '../../services/ffmpegService';
import {ExtractedFrame, MediaMetadata} from '../../types/media';
import {
  formatBytes,
  formatTimecode,
  getBaseName,
  mimeForExtension,
  probeMediaFile,
  sanitizeVirtualName,
  triggerDownload,
} from '../../utils/media';
import {JobProgressBar} from '../JobProgressBar';
import {MediaDropzone} from '../MediaDropzone';
import {UniversalVideoPlayer} from '../UniversalVideoPlayer';

interface ExtractFramesToolProps {
  incomingFile: File | null;
  onConsumeIncoming: () => void;
}

export const ExtractFramesTool: React.FC<ExtractFramesToolProps> = ({
  incomingFile,
  onConsumeIncoming,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cancelFallbackRef = useRef(false);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [playableProxyUrl, setPlayableProxyUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [metadata, setMetadata] = useState<MediaMetadata | null>(null);
  const [currentTime, setCurrentTime] = useState(0);

  const [batchMode, setBatchMode] = useState<'all' | 'interval' | 'fps'>('all');
  const [intervalSeconds, setIntervalSeconds] = useState(2);
  const [fpsRate, setFpsRate] = useState(1);
  const [rangeStart, setRangeStart] = useState(0);
  const [rangeEnd, setRangeEnd] = useState(0);
  const [imageFormat, setImageFormat] = useState<'jpg' | 'webp' | 'png'>('jpg');
  const [maxWidth, setMaxWidth] = useState<'480' | '720' | '1080' | 'original'>('720');
  const [imageQuality, setImageQuality] = useState<'compact' | 'balanced' | 'high'>('balanced');
  const [limitFrames, setLimitFrames] = useState(false);
  const [maxFrames, setMaxFrames] = useState(120);

  const [frames, setFrames] = useState<ExtractedFrame[]>([]);
  const [page, setPage] = useState(1);
  const [lightboxFrame, setLightboxFrame] = useState<ExtractedFrame | null>(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageText, setStageText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isZipping, setIsZipping] = useState(false);

  const FRAMES_PER_PAGE = 60;

  const clearFrames = () => {
    frames.forEach((f) => URL.revokeObjectURL(f.url));
    setFrames([]);
    setPage(1);
  };

  const handleFileSelect = async (selected: File) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    clearFrames();
    const url = URL.createObjectURL(selected);
    setFile(selected);
    setPreviewUrl(url);
    setPlayableProxyUrl(null);
    setPreviewError(false);
    setCurrentTime(0);
    setError(null);

    const probed = await probeMediaFile(selected);
    setMetadata(probed);
    setRangeStart(0);
    setRangeEnd(probed.duration > 0 ? Number(probed.duration.toFixed(2)) : 10);
  };

  useEffect(() => {
    if (incomingFile) {
      void handleFileSelect(incomingFile);
      onConsumeIncoming();
    }
  }, [incomingFile]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const stepFrame = (deltaFrames: number) => {
    const vid = videoRef.current;
    if (!vid) return;
    const step = deltaFrames * (1 / 30);
    const next = Math.max(0, Math.min(vid.duration || 0, vid.currentTime + step));
    vid.currentTime = next;
    setCurrentTime(next);
  };

  const qualityDecimal = imageQuality === 'compact' ? 0.68 : imageQuality === 'balanced' ? 0.82 : 0.94;

  const captureCurrentFrame = async () => {
    const vid = videoRef.current;
    if (!vid || !file || vid.videoWidth === 0) return;

    let targetW = vid.videoWidth;
    let targetH = vid.videoHeight;
    if (maxWidth !== 'original') {
      const cap = Number(maxWidth);
      if (targetW > cap) {
        const ratio = cap / targetW;
        targetW = cap;
        targetH = Math.round(targetH * ratio);
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(vid, 0, 0, targetW, targetH);
    const mime = mimeForExtension(imageFormat);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, mime, imageFormat === 'png' ? undefined : qualityDecimal)
    );
    if (!blob) return;

    const ts = vid.currentTime;
    const name = `${getBaseName(file.name)}_frame_${ts.toFixed(2).replace('.', '-')}s.${imageFormat}`;
    const item: ExtractedFrame = {
      id: crypto.randomUUID(),
      name,
      timestamp: ts,
      url: URL.createObjectURL(blob),
      blob,
      width: targetW,
      height: targetH,
    };
    setFrames((prev) => [item, ...prev]);
  };

  const extractFramesWithVideoElement = async (
    sourceUrl: string,
    sourceName: string,
    safeStart: number,
    safeEnd: number,
    stepSec: number,
    capCount: number | null
  ): Promise<ExtractedFrame[]> => {
    setStageText('Using device hardware decoder...');
    setProgress(4);

    const probeVideo = document.createElement('video');
    probeVideo.muted = true;
    probeVideo.playsInline = true;
    probeVideo.preload = 'auto';
    probeVideo.src = sourceUrl;

    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(
        () => reject(new Error('Device decoder timed out loading this video.')),
        10000
      );
      probeVideo.onloadeddata = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      probeVideo.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('This video codec cannot be decoded on this device.'));
      };
    });

    if (probeVideo.videoWidth === 0 || probeVideo.videoHeight === 0) {
      throw new Error('Could not read video dimensions.');
    }

    let targetW = probeVideo.videoWidth;
    let targetH = probeVideo.videoHeight;
    if (maxWidth !== 'original') {
      const cap = Number(maxWidth);
      if (targetW > cap) {
        const ratio = cap / targetW;
        targetW = cap;
        targetH = Math.round(targetH * ratio);
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create image canvas.');

    const actualEnd =
      Number.isFinite(probeVideo.duration) && probeVideo.duration > 0
        ? Math.min(safeEnd, probeVideo.duration)
        : safeEnd;

    const timestamps: number[] = [];
    for (let t = safeStart; t < actualEnd; t += stepSec) {
      timestamps.push(Number(t.toFixed(3)));
      if (capCount !== null && timestamps.length >= capCount) break;
    }
    if (timestamps.length === 0) timestamps.push(safeStart);

    const mime = mimeForExtension(imageFormat);
    const base = getBaseName(sourceName);
    const padLen = Math.max(3, String(timestamps.length).length);
    const extracted: ExtractedFrame[] = [];

    for (let i = 0; i < timestamps.length; i++) {
      if (cancelFallbackRef.current) break;
      const t = timestamps[i];
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => resolve(), 1500);
        const onSeeked = () => {
          window.clearTimeout(timer);
          probeVideo.removeEventListener('seeked', onSeeked);
          resolve();
        };
        probeVideo.addEventListener('seeked', onSeeked);
        probeVideo.currentTime = Math.min(t, Math.max(0, (probeVideo.duration || t) - 0.01));
      });

      ctx.drawImage(probeVideo, 0, 0, targetW, targetH);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, mime, imageFormat === 'png' ? undefined : qualityDecimal)
      );
      if (blob) {
        extracted.push({
          id: crypto.randomUUID(),
          name: `${base}_${String(i + 1).padStart(padLen, '0')}.${imageFormat}`,
          timestamp: t,
          url: URL.createObjectURL(blob),
          blob,
          width: targetW,
          height: targetH,
        });
      }

      if (i % 2 === 0 || i === timestamps.length - 1) {
        const pct = Math.min(99, Math.round(((i + 1) / timestamps.length) * 100));
        setProgress(pct);
        setStageText(`Extracting via device decoder (${i + 1}/${timestamps.length})...`);
      }
    }

    probeVideo.src = '';
    return extracted;
  };

  const buildExtractionArgs = (
    inputVirtual: string,
    safeStart: number,
    duration: number,
    reachesEof: boolean,
    seekMode: 'none' | 'input' | 'output'
  ): string[] => {
    const vfParts: string[] = [];
    if (batchMode === 'interval') {
      vfParts.push(`fps=1/${Math.max(0.1, intervalSeconds)}`);
    } else if (batchMode === 'fps') {
      vfParts.push(`fps=${Math.max(0.1, fpsRate)}`);
    }
    if (maxWidth !== 'original') {
      vfParts.push(`scale='min(${maxWidth},iw)':-2:flags=lanczos`);
    }

    const args: string[] = [];
    if (seekMode === 'input' && safeStart > 0.05) {
      args.push('-ss', safeStart.toFixed(3));
    }
    args.push('-i', inputVirtual);
    if (seekMode === 'output' && safeStart > 0.05) {
      args.push('-ss', safeStart.toFixed(3));
    }
    if (!reachesEof) {
      args.push('-t', duration.toFixed(3));
    }
    if (vfParts.length > 0) {
      args.push('-vf', vfParts.join(','));
    }
    if (batchMode === 'all') {
      args.push('-vsync', '0');
    }
    if (limitFrames) {
      args.push('-frames:v', String(Math.max(1, Math.round(maxFrames))));
    }
    if (imageFormat === 'jpg') {
      const qv = imageQuality === 'compact' ? '8' : imageQuality === 'balanced' ? '5' : '2';
      args.push('-q:v', qv);
    } else if (imageFormat === 'webp') {
      const wq = imageQuality === 'compact' ? '65' : imageQuality === 'balanced' ? '80' : '92';
      args.push('-quality', wq);
    } else {
      args.push('-compression_level', '9');
    }
    args.push(`frame_%05d.${imageFormat}`);
    return args;
  };

  const handleBatchExtract = async () => {
    if (!file) return;
    cancelFallbackRef.current = false;
    setIsProcessing(true);
    setProgress(2);
    setStageText('Starting frame extraction...');
    setError(null);

    const inputVirtual = sanitizeVirtualName(file.name, 'video');
    const safeStart = Math.max(0, rangeStart);
    const safeEnd = rangeEnd > safeStart ? rangeEnd : safeStart + 10;
    const duration = Math.max(0.1, safeEnd - safeStart);
    const reachesEof = Boolean(metadata?.duration && safeEnd >= metadata.duration - 0.05);
    const initialSeekMode: 'none' | 'input' = safeStart > 0.05 ? 'input' : 'none';

    const runFFmpegAttempt = (seekMode: 'none' | 'input' | 'output') =>
      ffmpegService.runMultiOutputJob({
        args: buildExtractionArgs(inputVirtual, safeStart, duration, reachesEof, seekMode),
        inputs: [{name: inputVirtual, source: file}],
        listDirPrefix: 'frame_',
        expectedDuration: duration,
        onProgress: (pct, msg) => {
          setProgress(pct);
          setStageText(msg);
        },
      });

    try {
      let files: Array<{name: string; data: Uint8Array}>;
      try {
        files = await runFFmpegAttempt(initialSeekMode);
      } catch (firstErr) {
        const msg = firstErr instanceof Error ? firstErr.message : '';
        const isCodecOrSeekError =
          /missing sequence header|invalid data|decoder.*not found|error while decoding|cannot determine format|aborted/i.test(
            msg
          );

        const fallbackSourceUrl = playableProxyUrl || (!previewError ? previewUrl : null);

        if (isCodecOrSeekError && safeStart > 0.05) {
          setStageText('Retrying with accurate decode seek...');
          try {
            files = await runFFmpegAttempt('output');
          } catch (retryErr) {
            if (fallbackSourceUrl && !cancelFallbackRef.current) {
              const fallbackStep =
                batchMode === 'interval'
                  ? Math.max(0.1, intervalSeconds)
                  : batchMode === 'fps'
                    ? 1 / Math.max(0.1, fpsRate)
                    : 1 / 24;
              const fallbackFrames = await extractFramesWithVideoElement(
                fallbackSourceUrl,
                file.name,
                safeStart,
                safeEnd,
                fallbackStep,
                limitFrames ? Math.max(1, Math.round(maxFrames)) : null
              );
              if (fallbackFrames.length === 0) {
                throw retryErr;
              }
              setFrames((prev) => [...fallbackFrames, ...prev]);
              setPage(1);
              return;
            }
            throw retryErr;
          }
        } else if (isCodecOrSeekError && fallbackSourceUrl && !cancelFallbackRef.current) {
          const fallbackStep =
            batchMode === 'interval'
              ? Math.max(0.1, intervalSeconds)
              : batchMode === 'fps'
                ? 1 / Math.max(0.1, fpsRate)
                : 1 / 24;
          const fallbackFrames = await extractFramesWithVideoElement(
            fallbackSourceUrl,
            file.name,
            safeStart,
            safeEnd,
            fallbackStep,
            limitFrames ? Math.max(1, Math.round(maxFrames)) : null
          );
          if (fallbackFrames.length === 0) {
            throw firstErr;
          }
          setFrames((prev) => [...fallbackFrames, ...prev]);
          setPage(1);
          return;
        } else {
          throw firstErr;
        }
      }

      const mime = mimeForExtension(imageFormat);
      const stepSec =
        batchMode === 'interval'
          ? intervalSeconds
          : batchMode === 'fps'
            ? 1 / fpsRate
            : duration / Math.max(1, files.length);
      const base = getBaseName(file.name);
      const padLen = Math.max(3, String(files.length).length);
      const newFrames: ExtractedFrame[] = files.map((entry, idx) => {
        const blob = new Blob([new Uint8Array(entry.data)], {type: mime});
        const ts = safeStart + idx * stepSec;
        return {
          id: crypto.randomUUID(),
          name: `${base}_${String(idx + 1).padStart(padLen, '0')}.${imageFormat}`,
          timestamp: ts,
          url: URL.createObjectURL(blob),
          blob,
          width: metadata?.width || 0,
          height: metadata?.height || 0,
        };
      });

      if (newFrames.length === 0) {
        setError('No frames matched that time range or interval.');
      } else {
        setFrames((prev) => [...newFrames, ...prev]);
        setPage(1);
      }
    } catch (err) {
      if (!cancelFallbackRef.current) {
        const msg = err instanceof Error ? err.message : 'Could not extract frames.';
        if (/missing sequence header/i.test(msg)) {
          setError(
            'This video uses an AV1 format that the offline decoder cannot read. Try converting it to MP4 (H.264) first, or pick a standard MP4 clip.'
          );
        } else {
          setError(msg);
        }
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDownloadZip = async () => {
    if (frames.length === 0 || !file) return;
    setIsZipping(true);
    try {
      const zip = new JSZip();
      frames.forEach((f) => {
        zip.file(f.name, f.blob);
      });
      const useDeflate = imageFormat === 'png';
      const blob = await zip.generateAsync({
        type: 'blob',
        compression: useDeflate ? 'DEFLATE' : 'STORE',
        ...(useDeflate ? {compressionOptions: {level: 6}} : {}),
      });
      triggerDownload(blob, `${getBaseName(file.name)}_frames.zip`, 'Extracted Frames');
    } finally {
      setIsZipping(false);
    }
  };

  const totalBytes = frames.reduce((sum, f) => sum + f.blob.size, 0);
  const totalPages = Math.max(1, Math.ceil(frames.length / FRAMES_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const pageStartIndex = (safePage - 1) * FRAMES_PER_PAGE;
  const visibleFrames = frames.slice(pageStartIndex, pageStartIndex + FRAMES_PER_PAGE);

  const lightboxIndex = lightboxFrame ? frames.findIndex((f) => f.id === lightboxFrame.id) : -1;
  const hasPrevFrame = lightboxIndex > 0;
  const hasNextFrame = lightboxIndex >= 0 && lightboxIndex < frames.length - 1;

  const goToLightboxIndex = (idx: number) => {
    if (idx < 0 || idx >= frames.length) return;
    setLightboxFrame(frames[idx]);
    setPage(Math.floor(idx / FRAMES_PER_PAGE) + 1);
  };

  useEffect(() => {
    if (!lightboxFrame) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxFrame(null);
      } else if (e.key === 'ArrowLeft' && lightboxIndex > 0) {
        goToLightboxIndex(lightboxIndex - 1);
      } else if (e.key === 'ArrowRight' && lightboxIndex >= 0 && lightboxIndex < frames.length - 1) {
        goToLightboxIndex(lightboxIndex + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxFrame, lightboxIndex, frames]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Extract Frames
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Capture crisp still frames at any playhead position or extract a sequence across a time range and download as a compact ZIP.
        </p>
      </div>

      <MediaDropzone
        accept="video/*,.mkv,.mov,.avi,.3gp"
        kind="video"
        label="Drop a video file to extract frames"
        hint="Capture instant snapshots or batch extract compressed JPG, WebP, or lossless PNG frames"
        file={file}
        metadata={metadata}
        onFileSelect={(f) => void handleFileSelect(f)}
        onClear={() => {
          setFile(null);
          setMetadata(null);
          clearFrames();
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          setPreviewUrl(null);
          setPlayableProxyUrl(null);
        }}
      />

      {file && previewUrl && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Player & Instant Snapshot */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] overflow-hidden">
            <div className="bg-slate-950 flex items-center justify-center p-2 min-h-44">
              <UniversalVideoPlayer
                ref={videoRef}
                source={file}
                filename={file.name}
                mimeType={file.type}
                nativeUrl={previewUrl}
                controls
                playsInline
                onNativeError={() => setPreviewError(true)}
                onProxyReady={(url) => {
                  setPlayableProxyUrl(url);
                  setPreviewError(false);
                }}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) => {
                  const dur = e.currentTarget.duration;
                  if (Number.isFinite(dur) && dur > 0) {
                    setRangeEnd(Number(dur.toFixed(2)));
                  }
                }}
                className="max-h-80 w-full rounded-lg object-contain"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800 px-4 py-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => stepFrame(-1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  1 Frame
                </button>
                <button
                  type="button"
                  onClick={() => stepFrame(1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  1 Frame
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <span className="ml-1 font-mono text-xs text-slate-600 dark:text-slate-300">
                  {formatTimecode(currentTime)}
                </span>
              </div>

              <button
                type="button"
                onClick={() => void captureCurrentFrame()}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Camera className="h-3.5 w-3.5" />
                Capture Frame
              </button>
            </div>
          </div>

          {/* Batch Extraction Controls */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Batch Extraction
              </h2>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#0B0E14] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setBatchMode('all');
                    setLimitFrames(false);
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    batchMode === 'all'
                      ? 'bg-white dark:bg-[#1A202C] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  All Frames
                </button>
                <button
                  type="button"
                  onClick={() => setBatchMode('interval')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    batchMode === 'interval'
                      ? 'bg-white dark:bg-[#1A202C] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Interval
                </button>
                <button
                  type="button"
                  onClick={() => setBatchMode('fps')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    batchMode === 'fps'
                      ? 'bg-white dark:bg-[#1A202C] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  FPS Rate
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Start (sec)
                </label>
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  value={rangeStart}
                  onChange={(e) => setRangeStart(Math.max(0, Number(e.target.value)))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  End (sec)
                </label>
                <input
                  type="number"
                  min={0.1}
                  step={0.1}
                  value={rangeEnd}
                  onChange={(e) => setRangeEnd(Math.max(0.1, Number(e.target.value)))}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              {batchMode === 'all' ? (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Capture Rate
                  </label>
                  <div className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                    Every Video Frame
                  </div>
                </div>
              ) : batchMode === 'interval' ? (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Every N Seconds
                  </label>
                  <input
                    type="number"
                    min={0.1}
                    step={0.5}
                    value={intervalSeconds}
                    onChange={(e) => setIntervalSeconds(Math.max(0.1, Number(e.target.value)))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Frames Per Second
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    max={120}
                    step={0.5}
                    value={fpsRate}
                    onChange={(e) => setFpsRate(Math.max(0.5, Number(e.target.value)))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Frame Limit
                  </label>
                  <button
                    type="button"
                    onClick={() => setLimitFrames((v) => !v)}
                    className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {limitFrames ? 'Unlimited' : 'Set Cap'}
                  </button>
                </div>
                {limitFrames ? (
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    value={maxFrames}
                    onChange={(e) => setMaxFrames(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                ) : (
                  <div className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0E14] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                    No Limit (All)
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Frame Width
                </label>
                <select
                  value={maxWidth}
                  onChange={(e) =>
                    setMaxWidth(e.target.value as '480' | '720' | '1080' | 'original')
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100"
                >
                  <option value="480">480 px (Smallest ZIP)</option>
                  <option value="720">720 px (Compact HD)</option>
                  <option value="1080">1080 px (Full HD)</option>
                  <option value="original">Original Resolution</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Compression
                </label>
                <select
                  disabled={imageFormat === 'png'}
                  value={imageQuality}
                  onChange={(e) =>
                    setImageQuality(e.target.value as 'compact' | 'balanced' | 'high')
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 disabled:opacity-50"
                >
                  <option value="compact">Compact (Smallest)</option>
                  <option value="balanced">Balanced (82%)</option>
                  <option value="high">High (94%)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Image Format
              </label>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 dark:bg-[#0B0E14] p-1">
                {(['jpg', 'webp', 'png'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setImageFormat(fmt)}
                    className={`rounded-md py-1.5 text-xs font-semibold uppercase transition-colors ${
                      imageFormat === fmt
                        ? 'bg-white dark:bg-[#1A202C] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
              {imageFormat === 'png' && (
                <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  PNG is uncompressed lossless and creates much larger ZIP files than JPG or WebP.
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={isProcessing}
              onClick={() => void handleBatchExtract()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-900 dark:bg-slate-100 px-4 py-2.5 text-xs font-semibold text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              <Layers className="h-3.5 w-3.5" />
              {isProcessing
                ? 'Extracting Frames...'
                : batchMode === 'all' && !limitFrames
                  ? 'Extract All Frames'
                  : 'Extract Batch Sequence'}
            </button>
          </div>
        </div>
      )}

      <JobProgressBar
        isProcessing={isProcessing}
        progress={progress}
        stageText={stageText}
        error={error}
        onCancel={() => {
          cancelFallbackRef.current = true;
          ffmpegService.cancelActive();
          setIsProcessing(false);
        }}
        onDismissError={() => setError(null)}
      />

      {frames.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Captured Frames
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                {frames.length} {frames.length === 1 ? 'frame' : 'frames'} · {formatBytes(totalBytes)} total
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={clearFrames}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear All
              </button>
              <button
                type="button"
                disabled={isZipping}
                onClick={() => void handleDownloadZip()}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                <FolderArchive className="h-3.5 w-3.5" />
                {isZipping ? 'Creating ZIP...' : `Download All (${frames.length} ZIP)`}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {visibleFrames.map((frame) => (
              <div
                key={frame.id}
                className="group rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0E14] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setLightboxFrame(frame)}
                  className="block w-full aspect-video bg-slate-950 overflow-hidden"
                >
                  <img
                    src={frame.url}
                    alt={frame.name}
                    loading="lazy"
                    className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                </button>
                <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] font-medium text-slate-800 dark:text-slate-200 truncate">
                      {formatTimecode(frame.timestamp)}
                    </p>
                    <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      {formatBytes(frame.blob.size)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => triggerDownload(frame.blob, frame.name, 'Extracted Frames')}
                      aria-label={`Download ${frame.name}`}
                      className="rounded p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        URL.revokeObjectURL(frame.url);
                        setFrames((prev) => prev.filter((item) => item.id !== frame.id));
                      }}
                      aria-label={`Delete ${frame.name}`}
                      className="rounded p-1 text-slate-400 hover:bg-red-500/10 hover:text-red-500"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                Showing {pageStartIndex + 1}–{Math.min(pageStartIndex + FRAMES_PER_PAGE, frames.length)} of {frames.length} frames
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </button>
                <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {lightboxFrame && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-4"
          onClick={() => setLightboxFrame(null)}
        >
          <div
            className="max-w-4xl w-full rounded-xl border border-slate-800 bg-[#12161F] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-800">
              <div className="min-w-0 truncate text-xs text-slate-200 font-mono">
                {lightboxFrame.name} · {formatTimecode(lightboxFrame.timestamp)}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    triggerDownload(lightboxFrame.blob, lightboxFrame.name, 'Extracted Frames')
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxFrame(null)}
                  aria-label="Close frame preview"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div
              className="relative bg-black flex items-center justify-center p-3 sm:p-4 select-none touch-pan-y"
              onTouchStart={(e) => {
                const touch = e.touches[0];
                touchStartXRef.current = touch.clientX;
                touchStartYRef.current = touch.clientY;
              }}
              onTouchEnd={(e) => {
                const startX = touchStartXRef.current;
                const startY = touchStartYRef.current;
                touchStartXRef.current = null;
                touchStartYRef.current = null;
                if (startX === null || startY === null) return;
                const touch = e.changedTouches[0];
                const dx = touch.clientX - startX;
                const dy = touch.clientY - startY;
                if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                  if (dx < 0 && hasNextFrame) {
                    goToLightboxIndex(lightboxIndex + 1);
                  } else if (dx > 0 && hasPrevFrame) {
                    goToLightboxIndex(lightboxIndex - 1);
                  }
                }
              }}
            >
              {frames.length > 1 && (
                <button
                  type="button"
                  disabled={!hasPrevFrame}
                  onClick={() => goToLightboxIndex(lightboxIndex - 1)}
                  aria-label="Previous frame"
                  className="absolute left-2 sm:left-3 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white hover:bg-black/75 disabled:opacity-25 transition-colors"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              )}

              <img
                src={lightboxFrame.url}
                alt={lightboxFrame.name}
                className="max-h-[68vh] w-auto object-contain"
              />

              {frames.length > 1 && (
                <button
                  type="button"
                  disabled={!hasNextFrame}
                  onClick={() => goToLightboxIndex(lightboxIndex + 1)}
                  aria-label="Next frame"
                  className="absolute right-2 sm:right-3 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white hover:bg-black/75 disabled:opacity-25 transition-colors"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              )}
            </div>

            {frames.length > 1 && (
              <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-slate-800 bg-[#0F131B]">
                <button
                  type="button"
                  disabled={!hasPrevFrame}
                  onClick={() => goToLightboxIndex(lightboxIndex - 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-35 transition-colors"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </button>
                <span className="font-mono text-xs text-slate-400">
                  {lightboxIndex + 1} / {frames.length}
                </span>
                <button
                  type="button"
                  disabled={!hasNextFrame}
                  onClick={() => goToLightboxIndex(lightboxIndex + 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-35 transition-colors"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
