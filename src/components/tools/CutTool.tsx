import React, {useEffect, useRef, useState} from 'react';
import {Pause, Play, Repeat, Scissors} from 'lucide-react';
import {ffmpegService} from '../../services/ffmpegService';
import {MediaMetadata, StudioExportItem, ToolId} from '../../types/media';
import {
  extractAudioPeaks,
  formatTimecode,
  getBaseName,
  getFileExtension,
  mimeForExtension,
  probeMediaFile,
  sanitizeVirtualName,
} from '../../utils/media';
import {JobProgressBar} from '../JobProgressBar';
import {MediaDropzone} from '../MediaDropzone';
import {ResultCard} from '../ResultCard';

interface CutToolProps {
  incomingFile: File | null;
  onConsumeIncoming: () => void;
  onExportCreated: (item: StudioExportItem) => void;
  onSendToTool: (file: File, tool: ToolId) => void;
}

export const CutTool: React.FC<CutToolProps> = ({
  incomingFile,
  onConsumeIncoming,
  onExportCreated,
  onSendToTool,
}) => {
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const draggingHandleRef = useRef<'start' | 'end' | 'seek' | null>(null);
  const durationRef = useRef(0);
  const startSecRef = useRef(0);
  const endSecRef = useRef(0);

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [metadata, setMetadata] = useState<MediaMetadata | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);

  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loopSelection, setLoopSelection] = useState(true);

  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(0);
  const [activeHandle, setActiveHandle] = useState<'start' | 'end' | 'seek' | null>(null);

  durationRef.current = duration;
  startSecRef.current = startSec;
  endSecRef.current = endSec;

  const [cutAction, setCutAction] = useState<'keep' | 'remove'>('keep');
  const [precisionMode, setPrecisionMode] = useState<'fast' | 'accurate'>('accurate');
  const [fadeSeconds, setFadeSeconds] = useState<0 | 1 | 2>(0);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageText, setStageText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<StudioExportItem | null>(null);

  const handleFileSelect = async (selected: File) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const url = URL.createObjectURL(selected);
    setFile(selected);
    setPreviewUrl(url);
    setPreviewError(false);
    setResult(null);
    setError(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setPeaks([]);

    const probed = await probeMediaFile(selected);
    setMetadata(probed);
    const dur = probed.duration > 0 ? probed.duration : 0;
    setDuration(dur);
    setStartSec(0);
    setEndSec(dur);

    void extractAudioPeaks(selected, 96).then(setPeaks);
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

  const applyTimelineClientX = (clientX: number, handle: 'start' | 'end' | 'seek') => {
    const rect = timelineRef.current?.getBoundingClientRect();
    const dur = durationRef.current;
    if (!rect || rect.width <= 0 || dur <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const t = Number((ratio * dur).toFixed(2));
    const minGap = Math.min(0.2, dur * 0.05);

    if (handle === 'start') {
      const next = Math.min(t, Math.max(0, endSecRef.current - minGap));
      startSecRef.current = next;
      setStartSec(next);
      setCurrentTime(next);
      if (mediaRef.current) mediaRef.current.currentTime = next;
    } else if (handle === 'end') {
      const next = Math.max(t, Math.min(dur, startSecRef.current + minGap));
      endSecRef.current = next;
      setEndSec(next);
      setCurrentTime(next);
      if (mediaRef.current) mediaRef.current.currentTime = next;
    } else {
      setCurrentTime(t);
      if (mediaRef.current) mediaRef.current.currentTime = t;
    }
  };

  const handleTimelinePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const dur = durationRef.current;
    if (rect.width <= 0 || dur <= 0) return;

    const x = e.clientX - rect.left;
    const startX = (startSecRef.current / dur) * rect.width;
    const endX = (endSecRef.current / dur) * rect.width;
    const distStart = Math.abs(x - startX);
    const distEnd = Math.abs(x - endX);
    const grabThreshold = 34;

    let chosen: 'start' | 'end' | 'seek' = 'seek';
    if (distStart <= grabThreshold || distEnd <= grabThreshold) {
      chosen = distStart <= distEnd ? 'start' : 'end';
    }

    draggingHandleRef.current = chosen;
    setActiveHandle(chosen);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unsupported
    }
    applyTimelineClientX(e.clientX, chosen);
  };

  const handleTimelinePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const handle = draggingHandleRef.current;
    if (!handle) return;
    e.preventDefault();
    applyTimelineClientX(e.clientX, handle);
  };

  const handleTimelinePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingHandleRef.current) return;
    draggingHandleRef.current = null;
    setActiveHandle(null);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const togglePlay = () => {
    const el = mediaRef.current;
    if (!el) return;
    if (el.paused) {
      if (cutAction === 'keep' && (el.currentTime < startSec || el.currentTime >= endSec)) {
        el.currentTime = startSec;
      }
      void el.play();
      setIsPlaying(true);
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const handleTimeUpdate = () => {
    const el = mediaRef.current;
    if (!el) return;
    setCurrentTime(el.currentTime);
    if (loopSelection && cutAction === 'keep' && !el.paused && endSec > startSec) {
      if (el.currentTime >= endSec) {
        el.currentTime = startSec;
      }
    }
  };

  const handleCut = async () => {
    if (!file || duration <= 0) return;
    setIsProcessing(true);
    setProgress(2);
    setStageText('Preparing trim job...');
    setError(null);
    setResult(null);

    const ext = getFileExtension(file.name) || (metadata?.kind === 'audio' ? 'mp3' : 'mp4');
    const isAudio = metadata?.kind === 'audio';
    const outExt =
      cutAction === 'remove' || precisionMode === 'accurate'
        ? isAudio
          ? ['mp3', 'wav', 'm4a', 'ogg', 'flac'].includes(ext)
            ? ext
            : 'mp3'
          : ['mp4', 'mov', 'webm', 'mkv'].includes(ext)
            ? ext
            : 'mp4'
        : ext;

    const inputVirtual = sanitizeVirtualName(file.name, 'media');
    const outputVirtual = `trimmed.${outExt}`;
    const safeStart = Math.max(0, startSec);
    const safeEnd = Math.min(duration, Math.max(safeStart + 0.1, endSec));
    const clipDur = safeEnd - safeStart;

    let args: string[] = [];

    if (cutAction === 'keep') {
      if (precisionMode === 'fast' && fadeSeconds === 0) {
        args = [
          '-ss',
          safeStart.toFixed(3),
          '-to',
          safeEnd.toFixed(3),
          '-i',
          inputVirtual,
          '-c',
          'copy',
          '-avoid_negative_ts',
          'make_zero',
          outputVirtual,
        ];
      } else {
        args = ['-ss', safeStart.toFixed(3), '-i', inputVirtual, '-t', clipDur.toFixed(3)];
        if (isAudio) {
          args.push('-vn');
          if (fadeSeconds > 0 && clipDur > fadeSeconds * 2) {
            const fadeOutStart = Math.max(0, clipDur - fadeSeconds).toFixed(2);
            args.push(
              '-af',
              `afade=t=in:st=0:d=${fadeSeconds},afade=t=out:st=${fadeOutStart}:d=${fadeSeconds}`
            );
          }
          if (outExt === 'mp3') args.push('-c:a', 'libmp3lame', '-b:a', '192k');
          else if (outExt === 'wav') args.push('-c:a', 'pcm_s16le');
          else if (outExt === 'ogg') args.push('-c:a', 'libvorbis', '-q:a', '5');
          else if (outExt === 'flac') args.push('-c:a', 'flac');
          else args.push('-c:a', 'aac', '-b:a', '192k');
        } else {
          if (fadeSeconds > 0 && clipDur > fadeSeconds * 2) {
            const fadeOutStart = Math.max(0, clipDur - fadeSeconds).toFixed(2);
            args.push(
              '-vf',
              `scale=trunc(iw/2)*2:trunc(ih/2)*2,fade=t=in:st=0:d=${fadeSeconds},fade=t=out:st=${fadeOutStart}:d=${fadeSeconds}`,
              '-af',
              `afade=t=in:st=0:d=${fadeSeconds},afade=t=out:st=${fadeOutStart}:d=${fadeSeconds}`
            );
          } else {
            args.push('-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2');
          }

          if (outExt === 'webm') {
            args.push('-c:v', 'libvpx', '-b:v', '1500k', '-deadline', 'realtime', '-c:a', 'libvorbis');
          } else {
            args.push(
              '-c:v',
              'libx264',
              '-preset',
              'veryfast',
              '-crf',
              '22',
              '-pix_fmt',
              'yuv420p',
              '-c:a',
              'aac',
              '-b:a',
              '160k',
              '-movflags',
              '+faststart'
            );
          }
        }
        args.push(outputVirtual);
      }
    } else {
      // Remove middle section [safeStart..safeEnd] and join [0..safeStart] + [safeEnd..duration]
      const hasHead = safeStart > 0.08;
      const hasTail = duration - safeEnd > 0.08;
      if (!hasHead && !hasTail) {
        setError('Cannot remove the entire file. Adjust In and Out points inside the timeline.');
        setIsProcessing(false);
        return;
      }

      if (isAudio) {
        const filterParts: string[] = [];
        const concatInputs: string[] = [];
        if (hasHead) {
          filterParts.push(`[0:a]atrim=0:${safeStart.toFixed(3)},asetpts=PTS-STARTPTS[a0]`);
          concatInputs.push('[a0]');
        }
        if (hasTail) {
          filterParts.push(`[0:a]atrim=${safeEnd.toFixed(3)},asetpts=PTS-STARTPTS[a1]`);
          concatInputs.push('[a1]');
        }
        const n = concatInputs.length;
        filterParts.push(`${concatInputs.join('')}concat=n=${n}:v=0:a=1[outa]`);
        args = ['-i', inputVirtual, '-filter_complex', filterParts.join(';'), '-map', '[outa]'];
        if (outExt === 'mp3') args.push('-c:a', 'libmp3lame', '-b:a', '192k');
        else if (outExt === 'wav') args.push('-c:a', 'pcm_s16le');
        else if (outExt === 'ogg') args.push('-c:a', 'libvorbis', '-q:a', '5');
        else if (outExt === 'flac') args.push('-c:a', 'flac');
        else args.push('-c:a', 'aac', '-b:a', '192k');
        args.push(outputVirtual);
      } else {
        const filterParts: string[] = [];
        const concatInputs: string[] = [];
        if (hasHead) {
          filterParts.push(
            `[0:v]trim=0:${safeStart.toFixed(3)},setpts=PTS-STARTPTS,scale=trunc(iw/2)*2:trunc(ih/2)*2[v0]`,
            `[0:a]atrim=0:${safeStart.toFixed(3)},asetpts=PTS-STARTPTS[a0]`
          );
          concatInputs.push('[v0][a0]');
        }
        if (hasTail) {
          filterParts.push(
            `[0:v]trim=${safeEnd.toFixed(3)},setpts=PTS-STARTPTS,scale=trunc(iw/2)*2:trunc(ih/2)*2[v1]`,
            `[0:a]atrim=${safeEnd.toFixed(3)},asetpts=PTS-STARTPTS[a1]`
          );
          concatInputs.push('[v1][a1]');
        }
        const n = concatInputs.length;
        filterParts.push(`${concatInputs.join('')}concat=n=${n}:v=1:a=1[outv][outa]`);
        args = [
          '-i',
          inputVirtual,
          '-filter_complex',
          filterParts.join(';'),
          '-map',
          '[outv]',
          '-map',
          '[outa]',
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '22',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-b:a',
          '160k',
          '-movflags',
          '+faststart',
          outputVirtual,
        ];
      }
    }

    try {
      const expected = cutAction === 'keep' ? clipDur : Math.max(0.5, duration - clipDur);
      const outputBytes = await ffmpegService.runJob({
        args,
        inputs: [{name: inputVirtual, source: file}],
        outputName: outputVirtual,
        expectedDuration: expected,
        onProgress: (pct, msg) => {
          setProgress(pct);
          setStageText(msg);
        },
      });

      const mimeType = mimeForExtension(outExt);
      const blob = new Blob([new Uint8Array(outputBytes)], {type: mimeType});
      const suffix = cutAction === 'keep' ? 'trimmed' : 'spliced';
      const outName = `${getBaseName(file.name)}_${suffix}.${outExt}`;
      const exportItem: StudioExportItem = {
        id: crypto.randomUUID(),
        name: outName,
        mimeType,
        size: blob.size,
        url: URL.createObjectURL(blob),
        blob,
        tool: 'Cut',
        createdAt: Date.now(),
        duration: expected,
      };
      setResult(exportItem);
      onExportCreated(exportItem);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cut media file.');
    } finally {
      setIsProcessing(false);
    }
  };

  const startPct = duration > 0 ? (startSec / duration) * 100 : 0;
  const endPct = duration > 0 ? (endSec / duration) * 100 : 100;
  const playheadPct = duration > 0 ? (currentTime / duration) * 100 : 0;
  const selectionDur = Math.max(0, endSec - startSec);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Cut &amp; Trim
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Trim video or audio clips with waveform scrubbing, loop preview, fades, or remove an unwanted middle section.
        </p>
      </div>

      <MediaDropzone
        accept="video/*,audio/*,.mkv,.mov,.avi,.flac,.ogg,.m4a"
        label="Drop a video or audio file to cut"
        hint="Supports fast lossless stream cuts or frame-accurate trimming with fade in/out"
        file={file}
        metadata={metadata}
        onFileSelect={(f) => void handleFileSelect(f)}
        onClear={() => {
          setFile(null);
          setMetadata(null);
          setResult(null);
          setError(null);
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          setPreviewUrl(null);
        }}
      />

      {file && previewUrl && (
        <div className="space-y-5">
          {/* Player + Waveform Timeline */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] overflow-hidden">
            {metadata?.kind === 'audio' ? (
              <div className="px-5 py-6 bg-slate-950/90 flex items-center justify-center">
                <audio
                  ref={mediaRef as React.RefObject<HTMLAudioElement>}
                  src={previewUrl}
                  onTimeUpdate={handleTimeUpdate}
                  onLoadedMetadata={(e) => {
                    const dur = e.currentTarget.duration;
                    if (Number.isFinite(dur) && dur > 0) {
                      setDuration(dur);
                      setEndSec(dur);
                    }
                  }}
                  onEnded={() => setIsPlaying(false)}
                  className="hidden"
                />
                <div className="text-center space-y-1">
                  <p className="text-sm font-medium text-slate-200">{file.name}</p>
                  <p className="font-mono text-xs text-slate-400">
                    {formatTimecode(currentTime)} / {formatTimecode(duration)}
                  </p>
                </div>
              </div>
            ) : (
              <div className="bg-slate-950 flex items-center justify-center p-2 min-h-40">
                {previewError ? (
                  <p className="py-8 px-4 text-center text-xs text-slate-400">
                    Preview unavailable for this codec on your device. You can still trim and export below.
                  </p>
                ) : (
                  <video
                    ref={mediaRef as React.RefObject<HTMLVideoElement>}
                    src={previewUrl}
                    playsInline
                    onClick={togglePlay}
                    onError={() => setPreviewError(true)}
                    onTimeUpdate={handleTimeUpdate}
                    onLoadedMetadata={(e) => {
                      const dur = e.currentTarget.duration;
                      if (Number.isFinite(dur) && dur > 0) {
                        setDuration(dur);
                        setEndSec((prev) => (prev <= 0 || prev > dur ? dur : prev));
                      }
                    }}
                    onEnded={() => setIsPlaying(false)}
                    className="max-h-72 w-full rounded-lg object-contain cursor-pointer"
                  />
                )}
              </div>
            )}

            {/* Transport Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800 px-4 py-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={togglePlay}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-white dark:text-slate-900 hover:opacity-90 transition-opacity"
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {isPlaying ? 'Pause' : 'Play Selection'}
                </button>
                <button
                  type="button"
                  onClick={() => setLoopSelection((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    loopSelection
                      ? 'border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Repeat className="h-3.5 w-3.5" />
                  Loop
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStartSec(Math.min(currentTime, Math.max(0, endSec - 0.2)))}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  Set In
                </button>
                <button
                  type="button"
                  onClick={() => setEndSec(Math.max(currentTime, Math.min(duration, startSec + 0.2)))}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  Set Out
                </button>
              </div>
            </div>

            {/* Interactive Waveform & Range Handles */}
            <div className="px-6 pb-4 pt-3">
              <div
                ref={timelineRef}
                onPointerDown={handleTimelinePointerDown}
                onPointerMove={handleTimelinePointerMove}
                onPointerUp={handleTimelinePointerEnd}
                onPointerCancel={handleTimelinePointerEnd}
                className="relative h-20 select-none touch-none rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0B0E14] cursor-crosshair"
              >
                {/* Waveform bars */}
                <div className="absolute inset-0 flex items-center justify-between gap-0.5 px-2 pointer-events-none overflow-hidden rounded-lg">
                  {(peaks.length > 0
                    ? peaks
                    : Array.from({length: 80}, (_, i) => 0.25 + ((i * 7) % 5) * 0.12)
                  ).map((peak, idx) => (
                    <div
                      key={idx}
                      className="flex-1 rounded-full bg-slate-400/45 dark:bg-slate-600/60"
                      style={{height: `${Math.round(peak * 78)}%`}}
                    />
                  ))}
                </div>

                {/* Highlighted Selection / Cut Zone */}
                <div
                  className={`absolute top-0 bottom-0 pointer-events-none ${
                    cutAction === 'keep'
                      ? 'bg-blue-500/20 border-y-2 border-blue-500/70'
                      : 'bg-red-500/20 border-y-2 border-red-500/70'
                  }`}
                  style={{
                    left: `${startPct}%`,
                    width: `${Math.max(0.5, endPct - startPct)}%`,
                  }}
                />

                {/* Playhead */}
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-white shadow-sm pointer-events-none z-10"
                  style={{left: `${playheadPct}%`}}
                />

                {/* Start Handle (48px touch target, 18px visual grip) */}
                <div
                  role="slider"
                  aria-label="Trim start time"
                  aria-valuemin={0}
                  aria-valuemax={endSec}
                  aria-valuenow={startSec}
                  tabIndex={0}
                  style={{left: `${startPct}%`}}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    draggingHandleRef.current = 'start';
                    setActiveHandle('start');
                    const container = timelineRef.current;
                    if (container) {
                      try {
                        container.setPointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                    }
                  }}
                  className="absolute -top-1.5 -bottom-1.5 w-12 -translate-x-1/2 cursor-ew-resize flex items-center justify-center z-20 touch-none"
                >
                  <div
                    className={`h-full w-4.5 rounded-md flex items-center justify-center shadow-md transition-colors ${
                      activeHandle === 'start'
                        ? 'bg-blue-500 ring-2 ring-blue-300/70'
                        : 'bg-blue-600 hover:bg-blue-500'
                    }`}
                  >
                    <div className="h-7 w-0.5 bg-white/95 rounded-full" />
                  </div>
                </div>

                {/* End Handle (48px touch target, 18px visual grip) */}
                <div
                  role="slider"
                  aria-label="Trim end time"
                  aria-valuemin={startSec}
                  aria-valuemax={duration}
                  aria-valuenow={endSec}
                  tabIndex={0}
                  style={{left: `${endPct}%`}}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    draggingHandleRef.current = 'end';
                    setActiveHandle('end');
                    const container = timelineRef.current;
                    if (container) {
                      try {
                        container.setPointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                    }
                  }}
                  className="absolute -top-1.5 -bottom-1.5 w-12 -translate-x-1/2 cursor-ew-resize flex items-center justify-center z-20 touch-none"
                >
                  <div
                    className={`h-full w-4.5 rounded-md flex items-center justify-center shadow-md transition-colors ${
                      activeHandle === 'end'
                        ? 'bg-blue-500 ring-2 ring-blue-300/70'
                        : 'bg-blue-600 hover:bg-blue-500'
                    }`}
                  >
                    <div className="h-7 w-0.5 bg-white/95 rounded-full" />
                  </div>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
                <span>In: {formatTimecode(startSec)}</span>
                <span>
                  {cutAction === 'keep' ? 'Output Length' : 'Removed Segment'}:{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {formatTimecode(selectionDur)}
                  </strong>
                </span>
                <span>Out: {formatTimecode(endSec)}</span>
              </div>
            </div>
          </div>

          {/* Trim Options & Action */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Start Time (sec)
                </label>
                <input
                  type="number"
                  min={0}
                  max={Math.max(0, endSec - 0.1)}
                  step={0.1}
                  value={Number(startSec.toFixed(2))}
                  onChange={(e) =>
                    setStartSec(Math.max(0, Math.min(endSec - 0.1, Number(e.target.value))))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  End Time (sec)
                </label>
                <input
                  type="number"
                  min={startSec + 0.1}
                  max={duration}
                  step={0.1}
                  value={Number(endSec.toFixed(2))}
                  onChange={(e) =>
                    setEndSec(Math.min(duration, Math.max(startSec + 0.1, Number(e.target.value))))
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Cut Mode
                </label>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 dark:bg-[#0B0E14] p-1">
                  <button
                    type="button"
                    onClick={() => setCutAction('keep')}
                    className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                      cutAction === 'keep'
                        ? 'bg-white dark:bg-[#1A202C] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Keep Range
                  </button>
                  <button
                    type="button"
                    onClick={() => setCutAction('remove')}
                    className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                      cutAction === 'remove'
                        ? 'bg-white dark:bg-[#1A202C] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Cut Middle
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Accuracy &amp; Fades
                </label>
                <div className="flex gap-2">
                  <select
                    disabled={cutAction === 'remove'}
                    value={precisionMode}
                    onChange={(e) => setPrecisionMode(e.target.value as 'fast' | 'accurate')}
                    className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-2.5 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 disabled:opacity-50"
                  >
                    <option value="accurate">Accurate</option>
                    <option value="fast">Fast Copy</option>
                  </select>
                  <select
                    disabled={cutAction === 'remove' || precisionMode === 'fast'}
                    value={fadeSeconds}
                    onChange={(e) => setFadeSeconds(Number(e.target.value) as 0 | 1 | 2)}
                    className="w-24 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-2 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 disabled:opacity-50"
                  >
                    <option value={0}>No Fade</option>
                    <option value={1}>1s Fade</option>
                    <option value={2}>2s Fade</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={isProcessing || duration <= 0}
                onClick={() => void handleCut()}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                <Scissors className="h-4 w-4" />
                {isProcessing
                  ? 'Processing Cut...'
                  : cutAction === 'keep'
                    ? 'Export Trimmed Clip'
                    : 'Remove Middle & Export'}
              </button>
            </div>
          </div>
        </div>
      )}

      <JobProgressBar
        isProcessing={isProcessing}
        progress={progress}
        stageText={stageText}
        error={error}
        onCancel={() => {
          ffmpegService.cancelActive();
          setIsProcessing(false);
        }}
        onDismissError={() => setError(null)}
      />

      {result && (
        <ResultCard
          result={result}
          originalSize={file?.size}
          onSendToTool={onSendToTool}
        />
      )}
    </div>
  );
};
