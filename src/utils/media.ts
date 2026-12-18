import {Capacitor} from '@capacitor/core';
import {Directory, Filesystem} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';
import {MediaMetadata} from '../types/media';

export interface NativeSaveEventDetail {
  id: string;
  status: 'saving' | 'saved' | 'error';
  filename: string;
  locationLabel?: string;
  uri?: string;
  errorMessage?: string;
}

export const NATIVE_SAVE_EVENT = 'cutframe:native-save';

function emitSaveEvent(detail: NativeSaveEventDetail): void {
  window.dispatchEvent(new CustomEvent<NativeSaveEventDetail>(NATIVE_SAVE_EVENT, {detail}));
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exp);
  return `${value >= 100 || exp === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exp]}`;
}

export function formatTimecode(seconds: number, includeMs = true): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return includeMs ? '00:00:00.00' : '00:00';
  }
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const cs = Math.floor((seconds % 1) * 100);

  const hh = hrs > 0 ? `${String(hrs).padStart(2, '0')}:` : '';
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (!includeMs) {
    return `${hh}${mm}:${ss}`;
  }
  return `${hh}${mm}:${ss}.${String(cs).padStart(2, '0')}`;
}

export function formatDurationShort(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function getFileExtension(filename: string): string {
  const parts = filename.split('.');
  return parts.length > 1 ? parts.pop()!.toLowerCase() : '';
}

export function getBaseName(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx > 0 ? filename.slice(0, idx) : filename;
}

export function sanitizeVirtualName(filename: string, prefix = 'input'): string {
  const ext = getFileExtension(filename).replace(/[^a-z0-9]/gi, '') || 'bin';
  return `${prefix}.${ext}`;
}

export function detectMediaKind(file: File): 'video' | 'audio' | 'image' | 'unknown' {
  const mime = file.type.toLowerCase();
  const ext = getFileExtension(file.name);
  if (
    mime.startsWith('video/') ||
    ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', 'flv', 'wmv', 'ts', '3gp'].includes(ext)
  ) {
    return 'video';
  }
  if (
    mime.startsWith('audio/') ||
    ['mp3', 'wav', 'aac', 'm4a', 'ogg', 'opus', 'flac', 'wma', 'aiff'].includes(ext)
  ) {
    return 'audio';
  }
  if (
    mime.startsWith('image/') ||
    ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'avif'].includes(ext)
  ) {
    return 'image';
  }
  return 'unknown';
}

export async function snapshotFileForNative(file: File): Promise<File> {
  if (!Capacitor.isNativePlatform()) return file;
  // Avoid copying huge files into RAM, but stabilize normal clips against Android content:// revocation
  if (file.size > 180 * 1024 * 1024) return file;
  try {
    const buf = await file.arrayBuffer();
    return new File([buf], file.name, {
      type: file.type || mimeForExtension(getFileExtension(file.name)),
      lastModified: file.lastModified || Date.now(),
    });
  } catch {
    return file;
  }
}

export async function probeMediaFile(file: File): Promise<MediaMetadata> {
  const kind = detectMediaKind(file);
  const base: MediaMetadata = {
    name: file.name,
    size: file.size,
    type: file.type || getFileExtension(file.name).toUpperCase(),
    kind,
    duration: 0,
  };

  const url = URL.createObjectURL(file);
  try {
    if (kind === 'video') {
      const dims = await new Promise<{duration: number; width: number; height: number}>(
        (resolve) => {
          const video = document.createElement('video');
          video.preload = 'metadata';
          const timeout = window.setTimeout(() => resolve({duration: 0, width: 0, height: 0}), 3500);
          video.onloadedmetadata = () => {
            window.clearTimeout(timeout);
            resolve({
              duration: Number.isFinite(video.duration) ? video.duration : 0,
              width: video.videoWidth || 0,
              height: video.videoHeight || 0,
            });
          };
          video.onerror = () => {
            window.clearTimeout(timeout);
            resolve({duration: 0, width: 0, height: 0});
          };
          video.src = url;
        }
      );
      return {...base, ...dims};
    }

    if (kind === 'audio') {
      const duration = await new Promise<number>((resolve) => {
        const audio = document.createElement('audio');
        audio.preload = 'metadata';
        const timeout = window.setTimeout(() => resolve(0), 3500);
        audio.onloadedmetadata = () => {
          window.clearTimeout(timeout);
          resolve(Number.isFinite(audio.duration) ? audio.duration : 0);
        };
        audio.onerror = () => {
          window.clearTimeout(timeout);
          resolve(0);
        };
        audio.src = url;
      });
      return {...base, duration};
    }

    if (kind === 'image') {
      const dims = await new Promise<{width: number; height: number}>((resolve) => {
        const img = new Image();
        const timeout = window.setTimeout(() => resolve({width: 0, height: 0}), 3000);
        img.onload = () => {
          window.clearTimeout(timeout);
          resolve({width: img.naturalWidth, height: img.naturalHeight});
        };
        img.onerror = () => {
          window.clearTimeout(timeout);
          resolve({width: 0, height: 0});
        };
        img.src = url;
      });
      return {...base, ...dims};
    }
  } finally {
    URL.revokeObjectURL(url);
  }

  return base;
}

export async function extractAudioPeaks(file: File, barCount = 120): Promise<number[]> {
  if (file.size > 180 * 1024 * 1024) {
    return [];
  }
  const AudioCtx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
  if (!AudioCtx) return [];

  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioCtx();
    const buffer = await file.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(buffer);
    const channelData = audioBuffer.getChannelData(0);
    const blockSize = Math.max(1, Math.floor(channelData.length / barCount));
    const peaks: number[] = [];
    let maxPeak = 0.001;

    for (let i = 0; i < barCount; i++) {
      const start = i * blockSize;
      let sum = 0;
      const step = Math.max(1, Math.floor(blockSize / 64));
      let count = 0;
      for (let j = 0; j < blockSize && start + j < channelData.length; j += step) {
        sum += Math.abs(channelData[start + j]);
        count++;
      }
      const avg = count > 0 ? sum / count : 0;
      if (avg > maxPeak) maxPeak = avg;
      peaks.push(avg);
    }

    return peaks.map((p) => Math.max(0.08, Math.min(1, p / maxPeak)));
  } catch {
    return [];
  } finally {
    if (ctx) {
      ctx.close().catch(() => undefined);
    }
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = reader.result as string;
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      resolve(base64);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function saveNativeBlob(
  blob: Blob,
  filename: string
): Promise<{uri: string; locationLabel: string; savedFilename: string}> {
  const base64Data = await blobToBase64(blob);
  const ext = getFileExtension(filename);
  const base = getBaseName(filename);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(11, 19);
  const uniqueName = ext ? `${base}_${stamp}.${ext}` : `${base}_${stamp}`;

  const candidates: Array<{
    directory: Directory;
    path: string;
    label: string;
    name: string;
  }> = [
    {
      directory: Directory.Documents,
      path: `Cutframe/${filename}`,
      label: `Documents/Cutframe/${filename}`,
      name: filename,
    },
    {
      directory: Directory.Documents,
      path: `Cutframe/${uniqueName}`,
      label: `Documents/Cutframe/${uniqueName}`,
      name: uniqueName,
    },
    {
      directory: Directory.ExternalStorage,
      path: `Download/Cutframe/${uniqueName}`,
      label: `Download/Cutframe/${uniqueName}`,
      name: uniqueName,
    },
    {
      directory: Directory.Data,
      path: `Cutframe/${uniqueName}`,
      label: `App Storage/Cutframe/${uniqueName}`,
      name: uniqueName,
    },
  ];

  let lastError: unknown = null;
  for (const candidate of candidates) {
    try {
      const res = await Filesystem.writeFile({
        path: candidate.path,
        data: base64Data,
        directory: candidate.directory,
        recursive: true,
      });
      return {
        uri: res.uri,
        locationLabel: candidate.label,
        savedFilename: candidate.name,
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Could not write file to device storage.');
}

export async function shareNativeBlob(blob: Blob, filename: string): Promise<void> {
  const base64Data = await blobToBase64(blob);
  const res = await Filesystem.writeFile({
    path: filename,
    data: base64Data,
    directory: Directory.Cache,
    recursive: true,
  });
  await Share.share({
    title: filename,
    url: res.uri,
    dialogTitle: `Share ${filename}`,
  });
}

export function triggerDownload(blobOrUrl: Blob | string, filename: string): void {
  if (Capacitor.isNativePlatform() && blobOrUrl instanceof Blob) {
    const id = crypto.randomUUID();
    emitSaveEvent({
      id,
      status: 'saving',
      filename,
    });

    void (async () => {
      try {
        const saved = await saveNativeBlob(blobOrUrl, filename);
        emitSaveEvent({
          id,
          status: 'saved',
          filename: saved.savedFilename,
          locationLabel: saved.locationLabel,
          uri: saved.uri,
        });
      } catch (err) {
        emitSaveEvent({
          id,
          status: 'error',
          filename,
          errorMessage:
            err instanceof Error ? err.message : 'Storage permission denied by Android.',
        });
      }
    })();
    return;
  }

  const url = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (typeof blobOrUrl !== 'string') {
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}

export function mimeForExtension(ext: string): string {
  const map: Record<string, string> = {
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    mkv: 'video/x-matroska',
    avi: 'video/x-msvideo',
    '3gp': 'video/3gpp',
    gif: 'image/gif',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    ogg: 'audio/ogg',
    flac: 'audio/flac',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
  };
  return map[ext.toLowerCase()] || 'application/octet-stream';
}
