import React, {useEffect, useRef, useState} from 'react';
import {Film, Music, Image as ImageIcon} from 'lucide-react';
import {ffmpegService} from '../../services/ffmpegService';
import {MediaMetadata, StudioExportItem, ToolId} from '../../types/media';
import {
  formatDurationShort,
  getBaseName,
  probeMediaFile,
  sanitizeVirtualName,
} from '../../utils/media';
import {JobProgressBar} from '../JobProgressBar';
import {MediaDropzone} from '../MediaDropzone';
import {ResultCard} from '../ResultCard';

interface PhotoVideoToolProps {
  onExportCreated: (item: StudioExportItem) => void;
  onSendToTool: (file: File, tool: ToolId) => void;
}

interface AspectPreset {
  id: string;
  label: string;
  width: number;
  height: number;
}

const ASPECT_PRESETS: AspectPreset[] = [
  {id: '16:9-1080', label: '16:9 Full HD (1920×1080)', width: 1920, height: 1080},
  {id: '16:9-720', label: '16:9 Fast HD (1280×720)', width: 1280, height: 720},
  {id: '9:16', label: '9:16 Vertical (1080×1920)', width: 1080, height: 1920},
  {id: '1:1', label: '1:1 Square (1080×1080)', width: 1080, height: 1080},
  {id: '4:5', label: '4:5 Social (1080×1350)', width: 1080, height: 1350},
];

export const PhotoVideoTool: React.FC<PhotoVideoToolProps> = ({
  onExportCreated,
  onSendToTool,
}) => {
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageMeta, setImageMeta] = useState<MediaMetadata | null>(null);
  const [loadedImage, setLoadedImage] = useState<HTMLImageElement | null>(null);

  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioMeta, setAudioMeta] = useState<MediaMetadata | null>(null);

  const [aspectId, setAspectId] = useState<string>('16:9-720');
  const [fitMode, setFitMode] = useState<'blur' | 'contain' | 'cover'>('blur');
  const [bgColor, setBgColor] = useState<string>('#0B0E14');
  const [captionText, setCaptionText] = useState<string>('');
  const [audioFadeOut, setAudioFadeOut] = useState<0 | 2 | 4>(2);
  const [frameRate, setFrameRate] = useState<'2' | '24'>('2');

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageText, setStageText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<StudioExportItem | null>(null);

  const preset = ASPECT_PRESETS.find((p) => p.id === aspectId) || ASPECT_PRESETS[1];

  const handleImageSelect = async (file: File) => {
    setImageFile(file);
    setResult(null);
    setError(null);
    const meta = await probeMediaFile(file);
    setImageMeta(meta);

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setLoadedImage(img);
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleAudioSelect = async (file: File) => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    const url = URL.createObjectURL(file);
    setAudioFile(file);
    setAudioUrl(url);
    setResult(null);
    setError(null);
    const meta = await probeMediaFile(file);
    setAudioMeta(meta);
  };

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const drawComposition = (
    canvas: HTMLCanvasElement,
    targetW: number,
    targetH: number
  ) => {
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, targetW, targetH);

    if (loadedImage) {
      const iw = loadedImage.naturalWidth;
      const ih = loadedImage.naturalHeight;

      if (fitMode === 'blur') {
        // Blurred background fill
        const coverScale = Math.max(targetW / iw, targetH / ih) * 1.12;
        const bw = iw * coverScale;
        const bh = ih * coverScale;
        ctx.save();
        ctx.filter = `blur(${Math.round(targetW * 0.025)}px) brightness(0.45)`;
        ctx.drawImage(loadedImage, (targetW - bw) / 2, (targetH - bh) / 2, bw, bh);
        ctx.restore();

        // Sharp foreground photo
        const containScale = Math.min(targetW / iw, targetH / ih) * 0.88;
        const fw = iw * containScale;
        const fh = ih * containScale;
        const fx = (targetW - fw) / 2;
        const fy = (targetH - fh) / 2;

        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = Math.round(targetW * 0.02);
        ctx.drawImage(loadedImage, fx, fy, fw, fh);
        ctx.restore();
      } else if (fitMode === 'cover') {
        const scale = Math.max(targetW / iw, targetH / ih);
        const w = iw * scale;
        const h = ih * scale;
        ctx.drawImage(loadedImage, (targetW - w) / 2, (targetH - h) / 2, w, h);
      } else {
        const scale = Math.min(targetW / iw, targetH / ih);
        const w = iw * scale;
        const h = ih * scale;
        ctx.drawImage(loadedImage, (targetW - w) / 2, (targetH - h) / 2, w, h);
      }
    }

    if (captionText.trim()) {
      const fontSize = Math.round(targetH * 0.042);
      ctx.save();
      ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const metrics = ctx.measureText(captionText.trim());
      const padX = Math.round(fontSize * 0.9);
      const padY = Math.round(fontSize * 0.45);
      const boxW = Math.min(targetW * 0.86, metrics.width + padX * 2);
      const boxH = fontSize + padY * 2;
      const boxX = (targetW - boxW) / 2;
      const boxY = targetH - boxH - Math.round(targetH * 0.06);

      ctx.fillStyle = 'rgba(11, 14, 20, 0.78)';
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, Math.round(fontSize * 0.4));
      ctx.fill();

      ctx.fillStyle = '#F8FAFC';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(captionText.trim(), targetW / 2, boxY + boxH / 2 + 1, boxW - padX);
      ctx.restore();
    }
  };

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    // Render crisp preview scaled proportionally
    const previewScale = 640 / preset.width;
    const pw = Math.round(preset.width * previewScale);
    const ph = Math.round(preset.height * previewScale);
    drawComposition(canvas, pw, ph);
  }, [loadedImage, preset, fitMode, bgColor, captionText]);

  const handleRenderVideo = async () => {
    if (!imageFile || !audioFile || !loadedImage) return;
    setIsProcessing(true);
    setProgress(2);
    setStageText('Compositing video frame...');
    setError(null);
    setResult(null);

    try {
      // Render exact target-resolution PNG on offscreen canvas
      const offscreen = document.createElement('canvas');
      drawComposition(offscreen, preset.width, preset.height);
      const frameBlob = await new Promise<Blob | null>((resolve) =>
        offscreen.toBlob(resolve, 'image/png')
      );
      if (!frameBlob) {
        throw new Error('Failed to generate frame image.');
      }

      const audioVirtual = sanitizeVirtualName(audioFile.name, 'audio');
      const outputVirtual = 'static_video.mp4';

      const args = [
        '-loop',
        '1',
        '-framerate',
        frameRate,
        '-i',
        'cover.png',
        '-i',
        audioVirtual,
        '-c:v',
        'libx264',
        '-tune',
        'stillimage',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
      ];

      if (audioFadeOut > 0 && audioMeta?.duration && audioMeta.duration > audioFadeOut + 1) {
        const fadeStart = Math.max(0, audioMeta.duration - audioFadeOut).toFixed(2);
        args.push('-af', `afade=t=out:st=${fadeStart}:d=${audioFadeOut}`);
      }

      args.push(
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-shortest',
        '-movflags',
        '+faststart',
        outputVirtual
      );

      const outputBytes = await ffmpegService.runJob({
        args,
        inputs: [
          {name: 'cover.png', source: frameBlob},
          {name: audioVirtual, source: audioFile},
        ],
        outputName: outputVirtual,
        expectedDuration: audioMeta?.duration || 0,
        onProgress: (pct, msg) => {
          setProgress(pct);
          setStageText(msg);
        },
      });

      const blob = new Blob([new Uint8Array(outputBytes)], {type: 'video/mp4'});
      const outName = `${getBaseName(audioFile.name)}_video.mp4`;
      const exportItem: StudioExportItem = {
        id: crypto.randomUUID(),
        name: outName,
        mimeType: 'video/mp4',
        size: blob.size,
        url: URL.createObjectURL(blob),
        blob,
        tool: 'Photo Video',
        createdAt: Date.now(),
        duration: audioMeta?.duration,
      };
      setResult(exportItem);
      onExportCreated(exportItem);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create static video.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Static Photo &amp; Audio Video
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Combine a cover photo with an audio track to render a crisp MP4 video for podcasts, music uploads, or slides.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <MediaDropzone
          accept="image/*"
          kind="image"
          label="1. Select Cover Photo"
          hint="PNG, JPG, or WebP artwork"
          file={imageFile}
          metadata={imageMeta}
          onFileSelect={(f) => void handleImageSelect(f)}
          onClear={() => {
            setImageFile(null);
            setImageMeta(null);
            setLoadedImage(null);
            setResult(null);
          }}
        />
        <MediaDropzone
          accept="audio/*,video/*,.m4a,.flac,.ogg"
          kind="audio"
          label="2. Select Audio Track"
          hint="MP3, WAV, M4A, AAC, FLAC, or extract track from video"
          file={audioFile}
          metadata={audioMeta}
          onFileSelect={(f) => void handleAudioSelect(f)}
          onClear={() => {
            setAudioFile(null);
            setAudioMeta(null);
            setResult(null);
            if (audioUrl) URL.revokeObjectURL(audioUrl);
            setAudioUrl(null);
          }}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Live Canvas Composition Preview */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-3">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Live Video Frame Preview
            </span>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
              {preset.width}×{preset.height}
            </span>
          </div>
          <div className="bg-slate-950 p-4 flex flex-col items-center justify-center gap-3 min-h-64">
            {loadedImage ? (
              <canvas
                ref={previewCanvasRef}
                className="max-h-72 w-auto max-w-full rounded-lg border border-slate-800"
              />
            ) : (
              <div className="flex flex-col items-center text-center py-10 text-slate-500">
                <ImageIcon className="h-8 w-8 mb-2 opacity-60" />
                <p className="text-xs">Choose a photo above to preview video framing</p>
              </div>
            )}

            {audioUrl && (
              <div className="w-full pt-1">
                <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400 font-mono">
                  <span className="flex items-center gap-1.5 truncate">
                    <Music className="h-3 w-3 shrink-0" />
                    {audioFile?.name}
                  </span>
                  {audioMeta?.duration ? (
                    <span className="shrink-0">{formatDurationShort(audioMeta.duration)}</span>
                  ) : null}
                </div>
                <audio src={audioUrl} controls className="w-full h-9" />
              </div>
            )}
          </div>
        </div>

        {/* Layout & Render Controls */}
        <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Video Dimensions &amp; Aspect Ratio
            </label>
            <select
              value={aspectId}
              onChange={(e) => setAspectId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100"
            >
              {ASPECT_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Photo Framing
            </label>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 dark:bg-[#0B0E14] p-1">
              {(
                [
                  {id: 'blur', label: 'Blur Backdrop'},
                  {id: 'contain', label: 'Solid Margins'},
                  {id: 'cover', label: 'Fill & Crop'},
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setFitMode(m.id)}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    fitMode === m.id
                      ? 'bg-white dark:bg-[#1A202C] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {fitMode === 'contain' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  Margin Color
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={bgColor}
                    onChange={(e) => setBgColor(e.target.value)}
                    className="h-9 w-12 cursor-pointer rounded border border-slate-200 dark:border-slate-700 bg-transparent"
                  />
                  <span className="font-mono text-xs text-slate-600 dark:text-slate-400 uppercase">
                    {bgColor}
                  </span>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Audio Fade Out
              </label>
              <select
                value={audioFadeOut}
                onChange={(e) => setAudioFadeOut(Number(e.target.value) as 0 | 2 | 4)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100"
              >
                <option value={0}>No Fade Out</option>
                <option value={2}>2s Smooth Fade</option>
                <option value={4}>4s Smooth Fade</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Render Mode
              </label>
              <select
                value={frameRate}
                onChange={(e) => setFrameRate(e.target.value as '2' | '24')}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100"
              >
                <option value="2">Fast Still-Image (2 fps)</option>
                <option value="24">Standard Timeline (24 fps)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Optional Bottom Title / Label
            </label>
            <input
              type="text"
              maxLength={80}
              placeholder="e.g. Episode 12 — Late Night Mix"
              value={captionText}
              onChange={(e) => setCaptionText(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-end">
            <button
              type="button"
              disabled={!imageFile || !audioFile || isProcessing}
              onClick={() => void handleRenderVideo()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              <Film className="h-4 w-4" />
              {isProcessing ? 'Rendering MP4...' : 'Create Static Video'}
            </button>
          </div>
        </div>
      </div>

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
          originalSize={audioFile?.size}
          onSendToTool={onSendToTool}
        />
      )}
    </div>
  );
};
