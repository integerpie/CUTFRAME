import React, {useRef, useState} from 'react';
import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  Combine,
  Gauge,
  ImagePlay,
  Music2,
  Plus,
  Trash2,
} from 'lucide-react';
import {ffmpegService} from '../../services/ffmpegService';
import {MediaMetadata, StudioExportItem, ToolboxSubTool, ToolId} from '../../types/media';
import {
  formatBytes,
  formatDurationShort,
  getBaseName,
  mimeForExtension,
  probeMediaFile,
  sanitizeVirtualName,
} from '../../utils/media';
import {JobProgressBar} from '../JobProgressBar';
import {MediaDropzone} from '../MediaDropzone';
import {ResultCard} from '../ResultCard';

interface ToolboxToolProps {
  onExportCreated: (item: StudioExportItem) => void;
  onSendToTool: (file: File, tool: ToolId) => void;
}

const SUB_TOOLS: Array<{id: ToolboxSubTool; label: string; icon: React.ComponentType<{className?: string}>}> = [
  {id: 'extract-audio', label: 'Extract Audio', icon: AudioLines},
  {id: 'merge', label: 'Merge Clips', icon: Combine},
  {id: 'transform', label: 'Speed & Rotate', icon: Gauge},
  {id: 'gif', label: 'Video to GIF', icon: ImagePlay},
  {id: 'swap-audio', label: 'Replace Audio', icon: Music2},
];

export const ToolboxTool: React.FC<ToolboxToolProps> = ({
  onExportCreated,
  onSendToTool,
}) => {
  const [subTool, setSubTool] = useState<ToolboxSubTool>('extract-audio');

  // Shared primary file state
  const [primaryFile, setPrimaryFile] = useState<File | null>(null);
  const [primaryMeta, setPrimaryMeta] = useState<MediaMetadata | null>(null);

  // Extract Audio options
  const [audioFormat, setAudioFormat] = useState<'mp3' | 'wav' | 'm4a' | 'flac'>('mp3');
  const [audioBitrate, setAudioBitrate] = useState<'320k' | '192k' | '128k'>('192k');

  // Merge queue state
  const mergeInputRef = useRef<HTMLInputElement>(null);
  const [mergeItems, setMergeItems] = useState<Array<{id: string; file: File; meta: MediaMetadata}>>([]);

  // Speed & Rotate state
  const [speed, setSpeed] = useState<number>(1.5);
  const [rotation, setRotation] = useState<'0' | '90' | '180' | '270'>('0');
  const [flipH, setFlipH] = useState(false);
  const [muteVideo, setMuteVideo] = useState(false);

  // GIF state
  const [gifStart, setGifStart] = useState(0);
  const [gifDuration, setGifDuration] = useState(5);
  const [gifFps, setGifFps] = useState(12);
  const [gifWidth, setGifWidth] = useState(480);

  // Swap audio state
  const [replacementAudio, setReplacementAudio] = useState<File | null>(null);
  const [replacementAudioMeta, setReplacementAudioMeta] = useState<MediaMetadata | null>(null);
  const [mixOriginalAudio, setMixOriginalAudio] = useState<'replace' | 'mix'>('replace');

  // Job state
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageText, setStageText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<StudioExportItem | null>(null);

  const selectPrimary = async (file: File) => {
    setPrimaryFile(file);
    setResult(null);
    setError(null);
    const meta = await probeMediaFile(file);
    setPrimaryMeta(meta);
    if (meta.duration > 0) {
      setGifDuration(Math.min(10, Number(meta.duration.toFixed(1))));
    }
  };

  const addMergeFiles = async (files: FileList | null) => {
    if (!files) return;
    const added: Array<{id: string; file: File; meta: MediaMetadata}> = [];
    for (const f of Array.from(files)) {
      const meta = await probeMediaFile(f);
      added.push({id: crypto.randomUUID(), file: f, meta});
    }
    setMergeItems((prev) => [...prev, ...added]);
    setResult(null);
    setError(null);
  };

  const moveMergeItem = (index: number, delta: -1 | 1) => {
    setMergeItems((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const buildAtempoFilter = (factor: number): string => {
    const chain: string[] = [];
    let rem = factor;
    while (rem > 2.0) {
      chain.push('atempo=2.0');
      rem /= 2.0;
    }
    while (rem < 0.5) {
      chain.push('atempo=0.5');
      rem /= 0.5;
    }
    chain.push(`atempo=${rem.toFixed(3)}`);
    return chain.join(',');
  };

  const handleRunExtractAudio = async () => {
    if (!primaryFile) return;
    setIsProcessing(true);
    setError(null);
    setResult(null);
    const inName = sanitizeVirtualName(primaryFile.name, 'video');
    const outName = `audio.${audioFormat}`;
    const args = ['-i', inName, '-vn'];
    if (audioFormat === 'mp3') args.push('-c:a', 'libmp3lame', '-b:a', audioBitrate);
    else if (audioFormat === 'wav') args.push('-c:a', 'pcm_s16le');
    else if (audioFormat === 'flac') args.push('-c:a', 'flac');
    else args.push('-c:a', 'aac', '-b:a', audioBitrate);
    args.push(outName);

    try {
      const bytes = await ffmpegService.runJob({
        args,
        inputs: [{name: inName, source: primaryFile}],
        outputName: outName,
        expectedDuration: primaryMeta?.duration,
        onProgress: (p, m) => {
          setProgress(p);
          setStageText(m);
        },
      });
      const mime = mimeForExtension(audioFormat);
      const blob = new Blob([new Uint8Array(bytes)], {type: mime});
      const item: StudioExportItem = {
        id: crypto.randomUUID(),
        name: `${getBaseName(primaryFile.name)}.${audioFormat}`,
        mimeType: mime,
        size: blob.size,
        url: URL.createObjectURL(blob),
        blob,
        tool: 'Extract Audio',
        createdAt: Date.now(),
      };
      setResult(item);
      onExportCreated(item);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract audio.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRunMerge = async () => {
    if (mergeItems.length < 2) return;
    setIsProcessing(true);
    setError(null);
    setResult(null);

    const allAudio = mergeItems.every((m) => m.meta.kind === 'audio');
    const inputs = mergeItems.map((m, i) => ({
      name: sanitizeVirtualName(m.file.name, `part_${i}`),
      source: m.file,
    }));
    const totalDur = mergeItems.reduce((acc, m) => acc + (m.meta.duration || 0), 0);

    try {
      let args: string[] = [];
      let outName = 'merged.mp4';
      let mime = 'video/mp4';

      if (allAudio) {
        outName = 'merged.mp3';
        mime = 'audio/mpeg';
        const inputArgs = inputs.flatMap((inp) => ['-i', inp.name]);
        const refs = inputs.map((_, i) => `[${i}:a]`).join('');
        args = [
          ...inputArgs,
          '-filter_complex',
          `${refs}concat=n=${inputs.length}:v=0:a=1[outa]`,
          '-map',
          '[outa]',
          '-c:a',
          'libmp3lame',
          '-b:a',
          '192k',
          outName,
        ];
      } else {
        // Normalize video streams to the first video's resolution (default 1280x720) so mixed clips concatenate cleanly
        const targetW =
          mergeItems[0].meta.width && mergeItems[0].meta.width > 0
            ? Math.floor(mergeItems[0].meta.width / 2) * 2
            : 1280;
        const targetH =
          mergeItems[0].meta.height && mergeItems[0].meta.height > 0
            ? Math.floor(mergeItems[0].meta.height / 2) * 2
            : 720;

        const inputArgs = inputs.flatMap((inp) => ['-i', inp.name]);
        const vFilters: string[] = [];
        const refs: string[] = [];
        inputs.forEach((_, i) => {
          vFilters.push(
            `[${i}:v]scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v${i}]`
          );
          refs.push(`[v${i}][${i}:a]`);
        });
        vFilters.push(`${refs.join('')}concat=n=${inputs.length}:v=1:a=1[outv][outa]`);

        args = [
          ...inputArgs,
          '-filter_complex',
          vFilters.join(';'),
          '-map',
          '[outv]',
          '-map',
          '[outa]',
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-crf',
          '23',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-b:a',
          '160k',
          '-movflags',
          '+faststart',
          outName,
        ];
      }

      const bytes = await ffmpegService.runJob({
        args,
        inputs,
        outputName: outName,
        expectedDuration: totalDur,
        onProgress: (p, m) => {
          setProgress(p);
          setStageText(m);
        },
      });
      const blob = new Blob([new Uint8Array(bytes)], {type: mime});
      const item: StudioExportItem = {
        id: crypto.randomUUID(),
        name: `merged_${mergeItems.length}_clips.${allAudio ? 'mp3' : 'mp4'}`,
        mimeType: mime,
        size: blob.size,
        url: URL.createObjectURL(blob),
        blob,
        tool: 'Merge Clips',
        createdAt: Date.now(),
        duration: totalDur,
      };
      setResult(item);
      onExportCreated(item);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to merge clips. Ensure video clips have audio tracks.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRunTransform = async () => {
    if (!primaryFile) return;
    setIsProcessing(true);
    setError(null);
    setResult(null);

    const isAudio = primaryMeta?.kind === 'audio';
    const inName = sanitizeVirtualName(primaryFile.name, 'media');
    const outExt = isAudio ? 'mp3' : 'mp4';
    const outName = `transformed.${outExt}`;
    const args: string[] = ['-i', inName];

    if (isAudio) {
      args.push('-vn', '-af', buildAtempoFilter(speed), '-c:a', 'libmp3lame', '-b:a', '192k', outName);
    } else {
      const vf: string[] = [];
      if (speed !== 1) {
        vf.push(`setpts=${(1 / speed).toFixed(4)}*PTS`);
      }
      if (rotation === '90') vf.push('transpose=1');
      else if (rotation === '180') vf.push('transpose=1,transpose=1');
      else if (rotation === '270') vf.push('transpose=2');
      if (flipH) vf.push('hflip');
      vf.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');

      args.push('-vf', vf.join(','));
      args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p');

      if (muteVideo) {
        args.push('-an');
      } else {
        if (speed !== 1) {
          args.push('-af', buildAtempoFilter(speed));
        }
        args.push('-c:a', 'aac', '-b:a', '160k');
      }
      args.push('-movflags', '+faststart', outName);
    }

    try {
      const bytes = await ffmpegService.runJob({
        args,
        inputs: [{name: inName, source: primaryFile}],
        outputName: outName,
        expectedDuration: (primaryMeta?.duration || 0) / speed,
        onProgress: (p, m) => {
          setProgress(p);
          setStageText(m);
        },
      });
      const mime = mimeForExtension(outExt);
      const blob = new Blob([new Uint8Array(bytes)], {type: mime});
      const item: StudioExportItem = {
        id: crypto.randomUUID(),
        name: `${getBaseName(primaryFile.name)}_edited.${outExt}`,
        mimeType: mime,
        size: blob.size,
        url: URL.createObjectURL(blob),
        blob,
        tool: 'Speed & Rotate',
        createdAt: Date.now(),
      };
      setResult(item);
      onExportCreated(item);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to transform media.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRunGif = async () => {
    if (!primaryFile) return;
    setIsProcessing(true);
    setError(null);
    setResult(null);

    const inName = sanitizeVirtualName(primaryFile.name, 'video');
    const outName = 'loop.gif';
    const args = [
      '-ss',
      Math.max(0, gifStart).toFixed(2),
      '-t',
      Math.max(0.5, gifDuration).toFixed(2),
      '-i',
      inName,
      '-vf',
      `fps=${gifFps},scale=${gifWidth}:-2:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`,
      '-loop',
      '0',
      outName,
    ];

    try {
      const bytes = await ffmpegService.runJob({
        args,
        inputs: [{name: inName, source: primaryFile}],
        outputName: outName,
        expectedDuration: gifDuration,
        onProgress: (p, m) => {
          setProgress(p);
          setStageText(m);
        },
      });
      const blob = new Blob([new Uint8Array(bytes)], {type: 'image/gif'});
      const item: StudioExportItem = {
        id: crypto.randomUUID(),
        name: `${getBaseName(primaryFile.name)}.gif`,
        mimeType: 'image/gif',
        size: blob.size,
        url: URL.createObjectURL(blob),
        blob,
        tool: 'Video to GIF',
        createdAt: Date.now(),
      };
      setResult(item);
      onExportCreated(item);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create GIF.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRunSwapAudio = async () => {
    if (!primaryFile || !replacementAudio) return;
    setIsProcessing(true);
    setError(null);
    setResult(null);

    const vidName = sanitizeVirtualName(primaryFile.name, 'video');
    const audName = sanitizeVirtualName(replacementAudio.name, 'audio');
    const outName = 'dubbed.mp4';

    const args = ['-i', vidName, '-i', audName];
    if (mixOriginalAudio === 'replace') {
      args.push(
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-shortest',
        '-movflags',
        '+faststart',
        outName
      );
    } else {
      args.push(
        '-filter_complex',
        '[0:a]volume=0.5[a0];[1:a]volume=1.0[a1];[a0][a1]amix=inputs=2:duration=first:dropout_transition=2[outa]',
        '-map',
        '0:v:0',
        '-map',
        '[outa]',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-shortest',
        '-movflags',
        '+faststart',
        outName
      );
    }

    try {
      const bytes = await ffmpegService.runJob({
        args,
        inputs: [
          {name: vidName, source: primaryFile},
          {name: audName, source: replacementAudio},
        ],
        outputName: outName,
        expectedDuration: primaryMeta?.duration,
        onProgress: (p, m) => {
          setProgress(p);
          setStageText(m);
        },
      });
      const blob = new Blob([new Uint8Array(bytes)], {type: 'video/mp4'});
      const item: StudioExportItem = {
        id: crypto.randomUUID(),
        name: `${getBaseName(primaryFile.name)}_new_audio.mp4`,
        mimeType: 'video/mp4',
        size: blob.size,
        url: URL.createObjectURL(blob),
        blob,
        tool: 'Replace Audio',
        createdAt: Date.now(),
      };
      setResult(item);
      onExportCreated(item);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to replace audio track.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Media Toolbox
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Extract audio tracks, merge multiple clips, adjust speed &amp; rotation, export high-palette GIFs, or swap video audio.
        </p>
      </div>

      {/* Sub-tool Selector */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] p-1.5">
        {SUB_TOOLS.map((item) => {
          const Icon = item.icon;
          const active = subTool === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSubTool(item.id);
                setError(null);
                setResult(null);
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Sub-tool: Extract Audio */}
      {subTool === 'extract-audio' && (
        <div className="space-y-4">
          <MediaDropzone
            accept="video/*,.mkv,.mov,.avi"
            kind="video"
            label="Drop a video file to extract its audio track"
            hint="Exports clean MP3, WAV, M4A, or lossless FLAC locally"
            file={primaryFile}
            metadata={primaryMeta}
            onFileSelect={(f) => void selectPrimary(f)}
            onClear={() => {
              setPrimaryFile(null);
              setPrimaryMeta(null);
              setResult(null);
            }}
          />

          {primaryFile && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] p-5 flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Audio Format
                  </label>
                  <select
                    value={audioFormat}
                    onChange={(e) => setAudioFormat(e.target.value as 'mp3' | 'wav' | 'm4a' | 'flac')}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100"
                  >
                    <option value="mp3">MP3</option>
                    <option value="m4a">M4A (AAC)</option>
                    <option value="wav">WAV (Lossless PCM)</option>
                    <option value="flac">FLAC (Lossless)</option>
                  </select>
                </div>

                {(audioFormat === 'mp3' || audioFormat === 'm4a') && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Bitrate
                    </label>
                    <select
                      value={audioBitrate}
                      onChange={(e) => setAudioBitrate(e.target.value as '320k' | '192k' | '128k')}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100"
                    >
                      <option value="320k">320 kbps (High)</option>
                      <option value="192k">192 kbps (Standard)</option>
                      <option value="128k">128 kbps (Compact)</option>
                    </select>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={isProcessing}
                onClick={() => void handleRunExtractAudio()}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <AudioLines className="h-4 w-4" />
                Extract {audioFormat.toUpperCase()}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Sub-tool: Merge Clips */}
      {subTool === 'merge' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Sequence Queue ({mergeItems.length} clips)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Add 2 or more video or audio files to join them back-to-back.
              </p>
            </div>
            <div>
              <input
                ref={mergeInputRef}
                type="file"
                multiple
                accept="video/*,audio/*,.mkv,.mov,.m4a,.flac"
                className="hidden"
                onChange={(e) => {
                  void addMergeFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => mergeInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Clips
              </button>
            </div>
          </div>

          {mergeItems.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No clips added yet. Click &ldquo;Add Clips&rdquo; to select multiple videos or audio tracks.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
              {mergeItems.map((item, idx) => (
                <div key={item.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono text-xs text-slate-400 w-5">{idx + 1}.</span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                        {item.file.name}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {formatBytes(item.file.size)}
                        {item.meta.duration > 0 ? ` · ${formatDurationShort(item.meta.duration)}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveMergeItem(idx, -1)}
                      aria-label="Move up"
                      className="rounded p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === mergeItems.length - 1}
                      onClick={() => moveMergeItem(idx, 1)}
                      aria-label="Move down"
                      className="rounded p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setMergeItems((p) => p.filter((x) => x.id !== item.id))}
                      aria-label="Remove clip"
                      className="rounded p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              disabled={mergeItems.length < 2 || isProcessing}
              onClick={() => void handleRunMerge()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Combine className="h-4 w-4" />
              Merge {mergeItems.length} Clips
            </button>
          </div>
        </div>
      )}

      {/* Sub-tool: Speed & Rotate */}
      {subTool === 'transform' && (
        <div className="space-y-4">
          <MediaDropzone
            accept="video/*,audio/*,.mkv,.mov,.m4a"
            label="Drop a video or audio file to adjust speed or orientation"
            hint="Change playback speed (0.25x to 4x), rotate 90°/180°/270°, flip horizontally, or mute"
            file={primaryFile}
            metadata={primaryMeta}
            onFileSelect={(f) => void selectPrimary(f)}
            onClear={() => {
              setPrimaryFile(null);
              setPrimaryMeta(null);
              setResult(null);
            }}
          />

          {primaryFile && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Playback Speed (<span className="font-mono">{speed}×</span>)
                  </label>
                  <input
                    type="range"
                    min={0.25}
                    max={4}
                    step={0.25}
                    value={speed}
                    onChange={(e) => setSpeed(Number(e.target.value))}
                    className="studio-range w-full mt-2"
                  />
                </div>

                {primaryMeta?.kind !== 'audio' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                        Rotate Clockwise
                      </label>
                      <select
                        value={rotation}
                        onChange={(e) => setRotation(e.target.value as '0' | '90' | '180' | '270')}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100"
                      >
                        <option value="0">0° (None)</option>
                        <option value="90">90° Clockwise</option>
                        <option value="180">180° Upside Down</option>
                        <option value="270">270° Counter-Clockwise</option>
                      </select>
                    </div>

                    <div className="flex flex-col justify-end gap-2">
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={flipH}
                          onChange={(e) => setFlipH(e.target.checked)}
                          className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
                        />
                        Mirror / Flip Horizontal
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={muteVideo}
                          onChange={(e) => setMuteVideo(e.target.checked)}
                          className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
                        />
                        Remove Audio Track
                      </label>
                    </div>
                  </>
                )}

                <div className="flex items-end justify-end">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => void handleRunTransform()}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Gauge className="h-4 w-4" />
                    Apply &amp; Export
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sub-tool: Video to GIF */}
      {subTool === 'gif' && (
        <div className="space-y-4">
          <MediaDropzone
            accept="video/*,.mkv,.mov"
            kind="video"
            label="Drop a video clip to convert into a crisp looping GIF"
            hint="Uses two-pass adaptive color palette generation for clean gradients"
            file={primaryFile}
            metadata={primaryMeta}
            onFileSelect={(f) => void selectPrimary(f)}
            onClear={() => {
              setPrimaryFile(null);
              setPrimaryMeta(null);
              setResult(null);
            }}
          />

          {primaryFile && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] p-5 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Start (sec)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={gifStart}
                    onChange={(e) => setGifStart(Math.max(0, Number(e.target.value)))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Duration (sec)
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    max={30}
                    step={0.5}
                    value={gifDuration}
                    onChange={(e) => setGifDuration(Math.min(30, Math.max(0.5, Number(e.target.value))))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    FPS
                  </label>
                  <select
                    value={gifFps}
                    onChange={(e) => setGifFps(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value={10}>10 fps</option>
                    <option value={12}>12 fps</option>
                    <option value={15}>15 fps</option>
                    <option value={24}>24 fps</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Width (px)
                  </label>
                  <select
                    value={gifWidth}
                    onChange={(e) => setGifWidth(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value={320}>320 px (Small)</option>
                    <option value={480}>480 px (Standard)</option>
                    <option value={640}>640 px (Crisp)</option>
                    <option value={800}>800 px (HD)</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => void handleRunGif()}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <ImagePlay className="h-4 w-4" />
                  Create GIF
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sub-tool: Replace / Mix Audio */}
      {subTool === 'swap-audio' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <MediaDropzone
              accept="video/*,.mkv,.mov"
              kind="video"
              label="1. Target Video"
              hint="Video whose audio track will be replaced or mixed"
              file={primaryFile}
              metadata={primaryMeta}
              onFileSelect={(f) => void selectPrimary(f)}
              onClear={() => {
                setPrimaryFile(null);
                setPrimaryMeta(null);
                setResult(null);
              }}
            />
            <MediaDropzone
              accept="audio/*,.m4a,.flac,.ogg"
              kind="audio"
              label="2. New Audio Track"
              hint="MP3, WAV, M4A, or OGG soundtrack or voiceover"
              file={replacementAudio}
              metadata={replacementAudioMeta}
              onFileSelect={async (f) => {
                setReplacementAudio(f);
                setResult(null);
                setReplacementAudioMeta(await probeMediaFile(f));
              }}
              onClear={() => {
                setReplacementAudio(null);
                setReplacementAudioMeta(null);
              }}
            />
          </div>

          {primaryFile && replacementAudio && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Audio Blending:
                </span>
                <div className="flex gap-1 rounded-lg bg-slate-100 dark:bg-[#0B0E14] p-1">
                  <button
                    type="button"
                    onClick={() => setMixOriginalAudio('replace')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      mixOriginalAudio === 'replace'
                        ? 'bg-white dark:bg-[#1A202C] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Replace Original
                  </button>
                  <button
                    type="button"
                    onClick={() => setMixOriginalAudio('mix')}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      mixOriginalAudio === 'mix'
                        ? 'bg-white dark:bg-[#1A202C] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Mix Both Tracks
                  </button>
                </div>
              </div>

              <button
                type="button"
                disabled={isProcessing}
                onClick={() => void handleRunSwapAudio()}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Music2 className="h-4 w-4" />
                Render Video with Audio
              </button>
            </div>
          )}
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
          originalSize={primaryFile?.size}
          onSendToTool={onSendToTool}
        />
      )}
    </div>
  );
};
