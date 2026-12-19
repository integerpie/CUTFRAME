import React, {useEffect, useMemo, useState} from 'react';
import {ArrowRight, RefreshCw} from 'lucide-react';
import {ffmpegService} from '../../services/ffmpegService';
import {MediaMetadata, StudioExportItem, ToolId} from '../../types/media';
import {
  getBaseName,
  mimeForExtension,
  probeMediaFile,
  sanitizeVirtualName,
} from '../../utils/media';
import {JobProgressBar} from '../JobProgressBar';
import {MediaDropzone} from '../MediaDropzone';
import {ResultCard} from '../ResultCard';
import {UniversalVideoPlayer} from '../UniversalVideoPlayer';

interface ConvertToolProps {
  incomingFile: File | null;
  onConsumeIncoming: () => void;
  onExportCreated: (item: StudioExportItem) => void;
  onSendToTool: (file: File, tool: ToolId) => void;
}

type FormatGroup = 'video' | 'audio';

interface FormatOption {
  ext: string;
  label: string;
  group: FormatGroup;
  detail: string;
}

const FORMAT_OPTIONS: FormatOption[] = [
  {ext: 'mp4', label: 'MP4 (H.264)', group: 'video', detail: 'Universal playback'},
  {ext: 'webm', label: 'WebM (VP8)', group: 'video', detail: 'Open web video'},
  {ext: 'mov', label: 'MOV (QuickTime)', group: 'video', detail: 'Apple & editing'},
  {ext: 'mkv', label: 'MKV (Matroska)', group: 'video', detail: 'Flexible container'},
  {ext: '3gp', label: '3GP (MPEG-4)', group: 'video', detail: '640×480 · 15 fps · MP3'},
  {ext: 'gif', label: 'Animated GIF', group: 'video', detail: 'Looping silent clip'},
  {ext: 'mp3', label: 'MP3', group: 'audio', detail: 'Compressed audio'},
  {ext: 'm4a', label: 'M4A (AAC)', group: 'audio', detail: 'High-efficiency audio'},
  {ext: 'wav', label: 'WAV (PCM)', group: 'audio', detail: 'Uncompressed lossless'},
  {ext: 'ogg', label: 'OGG (Vorbis)', group: 'audio', detail: 'Open web audio'},
  {ext: 'flac', label: 'FLAC', group: 'audio', detail: 'Lossless compressed'},
];

export const ConvertTool: React.FC<ConvertToolProps> = ({
  incomingFile,
  onConsumeIncoming,
  onExportCreated,
  onSendToTool,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<MediaMetadata | null>(null);

  const [targetExt, setTargetExt] = useState<string>('mp4');
  const [quality, setQuality] = useState<'high' | 'balanced' | 'compact'>('balanced');
  const [resolution, setResolution] = useState<
    'original' | '1080' | '720' | '480' | '640x480' | '360'
  >('original');
  const [fps, setFps] = useState<'original' | '60' | '30' | '24' | '15'>('original');
  const [audioMode, setAudioMode] = useState<'keep' | 'mute' | 'normalize'>('keep');

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageText, setStageText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<StudioExportItem | null>(null);

  const selectFormat = (ext: string) => {
    setTargetExt(ext);
    if (ext === '3gp') {
      setResolution('640x480');
      setFps('15');
    } else {
      if (resolution === '640x480') setResolution('original');
      if (fps === '15') setFps('original');
    }
  };

  const handleFileSelect = async (selected: File) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const url = URL.createObjectURL(selected);
    setFile(selected);
    setPreviewUrl(url);
    setResult(null);
    setError(null);

    const probed = await probeMediaFile(selected);
    setMetadata(probed);
    if (probed.kind === 'audio') {
      setTargetExt((prev) =>
        ['mp3', 'm4a', 'wav', 'ogg', 'flac'].includes(prev) ? prev : 'mp3'
      );
    }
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

  const selectedOption = useMemo(
    () => FORMAT_OPTIONS.find((f) => f.ext === targetExt) || FORMAT_OPTIONS[0],
    [targetExt]
  );

  const isAudioOutput = selectedOption.group === 'audio';
  const isGifOutput = targetExt === 'gif';
  const is3gpOutput = targetExt === '3gp';
  const isSourceAudioOnly = metadata?.kind === 'audio';

  const handleConvert = async () => {
    if (!file) return;
    setIsProcessing(true);
    setProgress(2);
    setStageText('Preparing conversion...');
    setError(null);
    setResult(null);

    const inputVirtual = sanitizeVirtualName(file.name, 'source');
    const outputVirtual = `converted.${targetExt}`;
    const args: string[] = ['-i', inputVirtual];

    if (isAudioOutput) {
      args.push('-vn');
      if (audioMode === 'normalize') {
        args.push('-af', 'loudnorm');
      }
      if (targetExt === 'mp3') {
        const br = quality === 'high' ? '320k' : quality === 'balanced' ? '192k' : '128k';
        args.push('-c:a', 'libmp3lame', '-b:a', br);
      } else if (targetExt === 'm4a') {
        const br = quality === 'high' ? '256k' : quality === 'balanced' ? '160k' : '96k';
        args.push('-c:a', 'aac', '-b:a', br);
      } else if (targetExt === 'wav') {
        args.push('-c:a', 'pcm_s16le');
      } else if (targetExt === 'ogg') {
        const q = quality === 'high' ? '7' : quality === 'balanced' ? '5' : '3';
        args.push('-c:a', 'libvorbis', '-q:a', q);
      } else if (targetExt === 'flac') {
        args.push('-c:a', 'flac');
      }
    } else if (isGifOutput) {
      const targetFps = fps === 'original' ? '15' : fps;
      const scaleW =
        resolution === 'original'
          ? 640
          : resolution === '640x480'
            ? 640
            : Number(resolution);
      args.push(
        '-vf',
        `fps=${targetFps},scale=${scaleW}:-2:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`,
        '-loop',
        '0'
      );
    } else if (is3gpOutput) {
      // 3GP with MPEG-4 video, configurable FPS (default 15), 640x480 (default), and MP3 audio
      if (resolution === '640x480') {
        args.push(
          '-vf',
          'scale=640:480:force_original_aspect_ratio=decrease,pad=640:480:(ow-iw)/2:(oh-ih)/2,setsar=1'
        );
      } else if (resolution !== 'original') {
        args.push('-vf', `scale=-2:${resolution}`);
      } else {
        args.push('-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2');
      }

      args.push('-r', fps === 'original' ? '15' : fps);

      const qscale = quality === 'high' ? '3' : quality === 'balanced' ? '6' : '10';
      args.push('-c:v', 'mpeg4', '-q:v', qscale);

      if (audioMode === 'mute') {
        args.push('-an');
      } else {
        if (audioMode === 'normalize') args.push('-af', 'loudnorm');
        const abr = quality === 'high' ? '192k' : quality === 'balanced' ? '128k' : '96k';
        args.push('-c:a', 'libmp3lame', '-b:a', abr);
      }

      // Mux MPEG-4 + MP3 into ISO BMFF (.3gp) container cleanly
      args.push('-f', 'mp4', '-movflags', '+faststart');
    } else {
      // Standard video container conversion
      const vFilters: string[] = [];
      if (resolution === '640x480') {
        vFilters.push(
          'scale=640:480:force_original_aspect_ratio=decrease,pad=640:480:(ow-iw)/2:(oh-ih)/2,setsar=1'
        );
      } else if (resolution !== 'original') {
        vFilters.push(`scale=-2:${resolution}`);
      } else {
        vFilters.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
      }
      if (vFilters.length > 0) {
        args.push('-vf', vFilters.join(','));
      }
      if (fps !== 'original') {
        args.push('-r', fps);
      }

      if (targetExt === 'webm') {
        const br = quality === 'high' ? '2500k' : quality === 'balanced' ? '1400k' : '700k';
        args.push('-c:v', 'libvpx', '-b:v', br, '-deadline', 'realtime', '-cpu-used', '4');
        if (audioMode === 'mute') {
          args.push('-an');
        } else {
          if (audioMode === 'normalize') args.push('-af', 'loudnorm');
          args.push('-c:a', 'libvorbis', '-q:a', '4');
        }
      } else {
        const crf = quality === 'high' ? '19' : quality === 'balanced' ? '24' : '30';
        args.push(
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          crf,
          '-pix_fmt',
          'yuv420p'
        );
        if (targetExt === 'mp4' || targetExt === 'mov') {
          args.push('-movflags', '+faststart');
        }
        if (audioMode === 'mute') {
          args.push('-an');
        } else {
          if (audioMode === 'normalize') args.push('-af', 'loudnorm');
          const abr = quality === 'high' ? '192k' : quality === 'balanced' ? '128k' : '96k';
          args.push('-c:a', 'aac', '-b:a', abr);
        }
      }
    }

    args.push(outputVirtual);

    try {
      const outputBytes = await ffmpegService.runJob({
        args,
        inputs: [{name: inputVirtual, source: file}],
        outputName: outputVirtual,
        expectedDuration: metadata?.duration || 0,
        onProgress: (pct, msg) => {
          setProgress(pct);
          setStageText(msg);
        },
      });

      const mimeType = mimeForExtension(targetExt);
      const blob = new Blob([new Uint8Array(outputBytes)], {type: mimeType});
      const outName = `${getBaseName(file.name)}.${targetExt}`;
      const exportItem: StudioExportItem = {
        id: crypto.randomUUID(),
        name: outName,
        mimeType,
        size: blob.size,
        url: URL.createObjectURL(blob),
        blob,
        tool: 'Convert',
        createdAt: Date.now(),
        duration: metadata?.duration,
      };
      setResult(exportItem);
      onExportCreated(exportItem);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to convert this media file.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCancel = () => {
    ffmpegService.cancelActive();
    setIsProcessing(false);
    setProgress(0);
    setStageText('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Convert Media
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Transcode video and audio between formats including MP4, WebM, MOV, MKV, 3GP (MPEG-4 + MP3), GIF, MP3, WAV, and FLAC.
        </p>
      </div>

      <MediaDropzone
        accept="video/*,audio/*,.mkv,.mov,.avi,.flv,.wmv,.3gp,.flac,.ogg,.m4a"
        label="Drop a video or audio file to convert"
        hint="Supports MP4, WebM, MOV, MKV, AVI, 3GP, MP3, WAV, M4A, OGG, FLAC"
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

      {file && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Source Preview */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] overflow-hidden">
            <div className="border-b border-slate-200 dark:border-slate-800 px-4 py-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Source Preview
              </span>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                {metadata?.kind === 'audio' ? 'Audio' : 'Video'}
              </span>
            </div>
            <div className="bg-slate-950/90 flex items-center justify-center p-3 min-h-56">
              {previewUrl && metadata?.kind === 'audio' ? (
                <audio src={previewUrl} controls className="w-full" />
              ) : previewUrl ? (
                <UniversalVideoPlayer
                  source={file}
                  filename={file.name}
                  mimeType={file.type}
                  nativeUrl={previewUrl}
                  className="max-h-64 w-full rounded-lg object-contain"
                />
              ) : null}
            </div>
          </div>

          {/* Right: Conversion Settings */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] p-5 space-y-5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2.5">
                Target Format
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {FORMAT_OPTIONS.filter((opt) => !(isSourceAudioOnly && opt.group === 'video')).map(
                  (opt) => {
                    const active = targetExt === opt.ext;
                    return (
                      <button
                        key={opt.ext}
                        type="button"
                        onClick={() => selectFormat(opt.ext)}
                        className={`text-left rounded-lg border px-3 py-2 transition-colors ${
                          active
                            ? 'border-blue-600 bg-blue-600/10 text-blue-700 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="text-xs font-semibold whitespace-nowrap">{opt.label}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {opt.detail}
                        </div>
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Quality Preset
                </label>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 dark:bg-[#0B0E14] p-1">
                  {(['high', 'balanced', 'compact'] as const).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setQuality(q)}
                      className={`rounded-md py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                        quality === q
                          ? 'bg-white dark:bg-[#1A202C] text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>

              {!isAudioOutput && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Resolution
                  </label>
                  <select
                    value={resolution}
                    onChange={(e) =>
                      setResolution(
                        e.target.value as
                          | 'original'
                          | '1080'
                          | '720'
                          | '480'
                          | '640x480'
                          | '360'
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="original">Original Resolution</option>
                    <option value="1080">1080p Full HD</option>
                    <option value="720">720p HD</option>
                    <option value="480">480p SD</option>
                    <option value="640x480">640×480 (4:3 Standard)</option>
                    <option value="360">360p Compact</option>
                  </select>
                </div>
              )}

              {!isAudioOutput && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Frame Rate
                  </label>
                  <select
                    value={fps}
                    onChange={(e) =>
                      setFps(e.target.value as 'original' | '60' | '30' | '24' | '15')
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="original">{isGifOutput ? '15 fps (GIF Default)' : 'Original FPS'}</option>
                    <option value="60">60 fps</option>
                    <option value="30">30 fps</option>
                    <option value="24">24 fps</option>
                    <option value="15">15 fps</option>
                  </select>
                </div>
              )}

              {!isGifOutput && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Audio Handling
                  </label>
                  <select
                    value={audioMode}
                    onChange={(e) =>
                      setAudioMode(e.target.value as 'keep' | 'mute' | 'normalize')
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="keep">
                      {is3gpOutput ? 'Keep Audio (MP3)' : 'Keep Original Audio'}
                    </option>
                    <option value="normalize">Normalize Loudness</option>
                    {!isAudioOutput && <option value="mute">Remove Audio (Mute)</option>}
                  </select>
                </div>
              )}
            </div>

            <div className="pt-2 flex items-center justify-between gap-4">
              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <span className="font-mono uppercase">{file.name.split('.').pop()}</span>
                <ArrowRight className="h-3.5 w-3.5" />
                <span className="font-mono uppercase font-semibold text-slate-900 dark:text-slate-100">
                  {targetExt}
                </span>
              </div>

              <button
                type="button"
                disabled={isProcessing}
                onClick={() => void handleConvert()}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-4 w-4 ${isProcessing ? 'animate-spin' : ''}`} />
                {isProcessing ? 'Converting...' : `Convert to ${targetExt.toUpperCase()}`}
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
        onCancel={handleCancel}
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
