import {ffmpegService} from './ffmpegService';
import {getFileExtension, mimeForExtension, sanitizeVirtualName} from '../utils/media';

export interface VideoProxyInfo {
  url: string;
  duration: number;
  width: number;
  height: number;
  size: number;
}

const COMPAT_PROXY_EXTENSIONS = new Set([
  '3gp',
  '3g2',
  'avi',
  'mkv',
  'flv',
  'wmv',
  'ts',
  'mts',
  'm2ts',
  'mpg',
  'mpeg',
  'vob',
  'rmvb',
  'asf',
  'ogv',
]);

const COMPAT_PROXY_MIMES = new Set([
  'video/3gpp',
  'video/3gpp2',
  'video/x-msvideo',
  'video/x-matroska',
  'video/x-flv',
  'video/x-ms-wmv',
  'video/mpeg',
  'video/mp2t',
]);

// Auto-generate playable preview proxies for clips up to 120 MB; larger files prompt first.
export const MAX_AUTO_PROXY_BYTES = 120 * 1024 * 1024;

const MAX_CACHE_ENTRIES = 6;
const proxyCache = new Map<string, VideoProxyInfo>();
const inFlightProxies = new Map<string, Promise<VideoProxyInfo>>();

function buildCacheKey(source: File | Blob, filename: string): string {
  const safeExt = getFileExtension(filename) || 'bin';
  return `${filename}|${safeExt}|${source.size}|${source.type || ''}`;
}

export function needsCompatProxy(filename: string, mimeType?: string): boolean {
  const ext = getFileExtension(filename);
  if (COMPAT_PROXY_EXTENSIONS.has(ext)) return true;
  const normalizedMime = (mimeType || '').split(';')[0].trim().toLowerCase();
  if (COMPAT_PROXY_MIMES.has(normalizedMime)) return true;
  return false;
}

export function getCachedVideoProxy(
  source: File | Blob,
  filename: string
): VideoProxyInfo | null {
  const key = buildCacheKey(source, filename);
  return proxyCache.get(key) || null;
}

function storeInCache(key: string, info: VideoProxyInfo): void {
  if (proxyCache.has(key)) {
    proxyCache.delete(key);
  }
  proxyCache.set(key, info);
  while (proxyCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = proxyCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = proxyCache.get(oldestKey);
    proxyCache.delete(oldestKey);
    if (evicted) {
      URL.revokeObjectURL(evicted.url);
    }
  }
}

export function getFriendlyCodecError(rawMessage: string): string {
  const msg = rawMessage || '';
  if (/missing sequence header/i.test(msg)) {
    return 'This MP4 uses an AV1 video stream with a missing sequence header that cannot be decoded offline.';
  }
  if (/decoder.*av1|libdav1d|libaom/i.test(msg)) {
    return 'This video uses AV1 encoding, which cannot be decoded on this device or offline engine.';
  }
  if (/moov atom not found/i.test(msg)) {
    return 'This video file appears incomplete or corrupted (missing index header).';
  }
  if (/invalid data found when processing input/i.test(msg)) {
    return 'This file container appears damaged or unsupported.';
  }
  if (/matches no streams|does not contain any stream/i.test(msg)) {
    return 'No playable video stream was found inside this file.';
  }
  if (/out of memory|memory access out of bounds|aborted/i.test(msg)) {
    return 'Not enough memory on this device to decode a preview for this video.';
  }
  if (/could not read this file/i.test(msg)) {
    return msg;
  }
  return 'Could not decode a playable preview for this video codec.';
}

async function probeProxyBlob(url: string): Promise<{duration: number; width: number; height: number}> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    const timeout = window.setTimeout(() => resolve({duration: 0, width: 0, height: 0}), 4000);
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
  });
}

function buildProxyArgs(inputVirtual: string, outputVirtual: string, includeAudio: boolean): string[] {
  const args = [
    '-i',
    inputVirtual,
    '-map',
    '0:v:0',
  ];
  if (includeAudio) {
    args.push('-map', '0:a:0?');
  }
  args.push(
    '-vf',
    "scale='min(640,iw)':-2,scale=trunc(iw/2)*2:trunc(ih/2)*2",
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    '28',
    '-pix_fmt',
    'yuv420p'
  );
  if (includeAudio) {
    args.push('-c:a', 'aac', '-ar', '44100', '-b:a', '96k');
  } else {
    args.push('-an');
  }
  args.push('-movflags', '+faststart', outputVirtual);
  return args;
}

export function createCompatVideoProxy(
  source: File | Blob,
  filename: string,
  onProgress?: (percent: number, stageText: string) => void
): Promise<VideoProxyInfo> {
  const key = buildCacheKey(source, filename);
  const cached = proxyCache.get(key);
  if (cached) {
    return Promise.resolve(cached);
  }
  const existingFlight = inFlightProxies.get(key);
  if (existingFlight) {
    return existingFlight;
  }

  const ext = getFileExtension(filename) || 'mp4';
  const typedSource =
    source.type && source.type.length > 0
      ? source
      : new Blob([source], {type: mimeForExtension(ext)});

  const inputVirtual = sanitizeVirtualName(filename, 'preview_in');
  const outputVirtual = 'preview_proxy.mp4';

  const jobPromise = (async (): Promise<VideoProxyInfo> => {
    try {
      let bytes: Uint8Array;
      try {
        bytes = await ffmpegService.runJob({
          args: buildProxyArgs(inputVirtual, outputVirtual, true),
          inputs: [{name: inputVirtual, source: typedSource}],
          outputName: outputVirtual,
          onProgress: (pct, msg) => {
            const label =
              pct < 12
                ? 'Loading video for preview...'
                : pct >= 98
                  ? 'Opening player...'
                  : msg.replace('Processing media', 'Decoding preview');
            onProgress?.(pct, label);
          },
        });
      } catch (firstErr) {
        const firstMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
        // Retry without audio if the audio stream codec fails to transcode
        if (/audio|aac|codec|sample rate|channel|decoder|encoder/i.test(firstMsg) && !/missing sequence header/i.test(firstMsg)) {
          onProgress?.(10, 'Retrying video preview without audio...');
          bytes = await ffmpegService.runJob({
            args: buildProxyArgs(inputVirtual, outputVirtual, false),
            inputs: [{name: inputVirtual, source: typedSource}],
            outputName: outputVirtual,
            onProgress: (pct, msg) => {
              onProgress?.(pct, msg.replace('Processing media', 'Decoding preview'));
            },
          });
        } else {
          throw firstErr;
        }
      }

      const proxyBlob = new Blob([new Uint8Array(bytes)], {type: 'video/mp4'});
      const url = URL.createObjectURL(proxyBlob);
      const dims = await probeProxyBlob(url);
      const info: VideoProxyInfo = {
        url,
        duration: dims.duration,
        width: dims.width,
        height: dims.height,
        size: proxyBlob.size,
      };
      storeInCache(key, info);
      return info;
    } finally {
      inFlightProxies.delete(key);
    }
  })();

  inFlightProxies.set(key, jobPromise);
  return jobPromise;
}
