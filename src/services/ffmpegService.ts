import {FFmpeg} from '@ffmpeg/ffmpeg';
import {fetchFile, toBlobURL} from '@ffmpeg/util';

export interface VirtualInputFile {
  name: string;
  source: File | Blob | Uint8Array;
}

export interface FFmpegJobOptions {
  args: string[];
  inputs: VirtualInputFile[];
  outputName: string;
  expectedDuration?: number;
  onProgress?: (percent: number, stageText: string) => void;
}

class FFmpegEngineService {
  private ffmpeg: FFmpeg | null = null;
  private loadingPromise: Promise<FFmpeg> | null = null;
  private activeQueue: Promise<unknown> = Promise.resolve();
  private lastLogs: string[] = [];

  public isLoaded(): boolean {
    return !!this.ffmpeg && this.ffmpeg.loaded;
  }

  public async isEngineCachedOffline(): Promise<boolean> {
    if (typeof caches === 'undefined') return false;
    try {
      const wasmMatch = await caches.match('/ffmpeg/ffmpeg-core.wasm');
      const jsMatch = await caches.match('/ffmpeg/ffmpeg-core.js');
      return Boolean(wasmMatch && jsMatch);
    } catch {
      return false;
    }
  }

  public async precacheOfflineEngine(): Promise<boolean> {
    try {
      const urls = ['/ffmpeg/ffmpeg-core.js', '/ffmpeg/ffmpeg-core.wasm'];
      if (typeof caches !== 'undefined') {
        const cache = await caches.open('cutframe-ffmpeg-core');
        await Promise.all(
          urls.map(async (url) => {
            const existing = await cache.match(url);
            if (!existing) {
              const res = await fetch(url);
              if (res.ok) {
                await cache.put(url, res);
              }
            }
          })
        );
        return true;
      }
      await Promise.all(urls.map((u) => fetch(u)));
      return true;
    } catch {
      return false;
    }
  }

  public async load(onStatus?: (msg: string) => void): Promise<FFmpeg> {
    if (this.ffmpeg && this.ffmpeg.loaded) {
      return this.ffmpeg;
    }
    if (this.loadingPromise) {
      return this.loadingPromise;
    }

    this.loadingPromise = (async () => {
      onStatus?.('Preparing offline media engine...');
      const instance = new FFmpeg();
      const baseURL = `${window.location.origin}/ffmpeg`;

      onStatus?.('Loading WebAssembly core (cached for offline use)...');
      const [coreURL, wasmURL] = await Promise.all([
        toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
        toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
      ]);

      await instance.load({coreURL, wasmURL});
      this.ffmpeg = instance;
      // Ensure cached in CacheStorage if SW wasn't active yet
      void this.precacheOfflineEngine();
      return instance;
    })();

    try {
      return await this.loadingPromise;
    } catch (err) {
      this.loadingPromise = null;
      this.ffmpeg = null;
      throw err;
    }
  }

  public cancelActive(): void {
    if (this.ffmpeg) {
      try {
        this.ffmpeg.terminate();
      } catch {
        // ignore terminate cleanup errors
      }
      this.ffmpeg = null;
      this.loadingPromise = null;
    }
  }

  public runJob(options: FFmpegJobOptions): Promise<Uint8Array> {
    const task = this.activeQueue.then(() => this.executeInternal(options));
    this.activeQueue = task.catch(() => undefined);
    return task;
  }

  public async runMultiOutputJob(options: {
    args: string[];
    inputs: VirtualInputFile[];
    listDirPrefix: string;
    expectedDuration?: number;
    onProgress?: (percent: number, stageText: string) => void;
  }): Promise<Array<{name: string; data: Uint8Array}>> {
    const task = this.activeQueue.then(() => this.executeMultiInternal(options));
    this.activeQueue = task.catch(() => undefined);
    return task;
  }

  private async toUint8Array(source: File | Blob | Uint8Array): Promise<Uint8Array> {
    if (source instanceof Uint8Array) {
      return source.slice();
    }
    try {
      const buf = await source.arrayBuffer();
      return new Uint8Array(buf);
    } catch {
      try {
        const buf = await new Response(source).arrayBuffer();
        return new Uint8Array(buf);
      } catch {
        try {
          return await fetchFile(source);
        } catch {
          throw new Error(
            'Could not read this file from device storage. On Android, try selecting it from Downloads or File Manager instead of a cloud app.'
          );
        }
      }
    }
  }

  private async executeInternal({
    args,
    inputs,
    outputName,
    expectedDuration,
    onProgress,
  }: FFmpegJobOptions): Promise<Uint8Array> {
    onProgress?.(2, 'Initializing media engine...');
    const ff = await this.load((msg) => onProgress?.(5, msg));
    this.lastLogs = [];

    const handleLog = ({message}: {message: string}) => {
      if (message) {
        this.lastLogs.push(message);
        if (this.lastLogs.length > 60) this.lastLogs.shift();
      }
    };

    const handleProgress = ({progress, time}: {progress: number; time: number}) => {
      let pct = 0;
      if (Number.isFinite(progress) && progress > 0 && progress <= 1.05) {
        pct = Math.round(progress * 100);
      } else if (expectedDuration && expectedDuration > 0 && time > 0) {
        pct = Math.round(((time / 1_000_000) / expectedDuration) * 100);
      }
      pct = Math.max(8, Math.min(98, pct));
      onProgress?.(pct, `Processing media (${pct}%)...`);
    };

    ff.on('log', handleLog);
    ff.on('progress', handleProgress);

    const writtenInputs: string[] = [];
    try {
      onProgress?.(8, 'Loading source files...');
      for (const inp of inputs) {
        const bytes = await this.toUint8Array(inp.source);
        await ff.writeFile(inp.name, bytes);
        writtenInputs.push(inp.name);
      }

      onProgress?.(12, 'Running media pipeline...');
      let exitCode = 1;
      try {
        exitCode = await ff.exec(args);
      } catch (execErr) {
        const execMsg = execErr instanceof Error ? execErr.message : String(execErr);
        if (/abort|memory access out of bounds|wasm/i.test(execMsg)) {
          this.cancelActive();
        }
        throw execErr;
      }
      if (exitCode !== 0) {
        const tail = this.lastLogs.slice(-6).join(' | ');
        if (/Aborted\(/i.test(tail)) {
          this.cancelActive();
        }
        throw new Error(tail || `Media processor exited with code ${exitCode}`);
      }

      onProgress?.(98, 'Finalizing output...');
      const out = await ff.readFile(outputName);
      if (!(out instanceof Uint8Array)) {
        throw new Error('Unexpected text output from media processor.');
      }
      onProgress?.(100, 'Complete');
      return out;
    } finally {
      ff.off('log', handleLog);
      ff.off('progress', handleProgress);
      if (this.ffmpeg === ff) {
        for (const name of writtenInputs) {
          await ff.deleteFile(name).catch(() => undefined);
        }
        await ff.deleteFile(outputName).catch(() => undefined);
      }
    }
  }

  private async executeMultiInternal({
    args,
    inputs,
    listDirPrefix,
    expectedDuration,
    onProgress,
  }: {
    args: string[];
    inputs: VirtualInputFile[];
    listDirPrefix: string;
    expectedDuration?: number;
    onProgress?: (percent: number, stageText: string) => void;
  }): Promise<Array<{name: string; data: Uint8Array}>> {
    onProgress?.(2, 'Initializing media engine...');
    const ff = await this.load((msg) => onProgress?.(5, msg));
    this.lastLogs = [];

    const handleLog = ({message}: {message: string}) => {
      if (message) {
        this.lastLogs.push(message);
        if (this.lastLogs.length > 60) this.lastLogs.shift();
      }
    };

    const handleProgress = ({progress, time}: {progress: number; time: number}) => {
      let pct = 0;
      if (Number.isFinite(progress) && progress > 0 && progress <= 1.05) {
        pct = Math.round(progress * 100);
      } else if (expectedDuration && expectedDuration > 0 && time > 0) {
        pct = Math.round(((time / 1_000_000) / expectedDuration) * 100);
      }
      pct = Math.max(8, Math.min(96, pct));
      onProgress?.(pct, `Extracting frames (${pct}%)...`);
    };

    ff.on('log', handleLog);
    ff.on('progress', handleProgress);

    const writtenInputs: string[] = [];
    const createdOutputs: string[] = [];
    try {
      onProgress?.(8, 'Loading video into memory...');
      for (const inp of inputs) {
        const bytes = await this.toUint8Array(inp.source);
        await ff.writeFile(inp.name, bytes);
        writtenInputs.push(inp.name);
      }

      onProgress?.(12, 'Decoding frames...');
      let exitCode = 1;
      try {
        exitCode = await ff.exec(args);
      } catch (execErr) {
        const execMsg = execErr instanceof Error ? execErr.message : String(execErr);
        if (/abort|memory access out of bounds|wasm/i.test(execMsg)) {
          this.cancelActive();
        }
        throw execErr;
      }
      if (exitCode !== 0) {
        const tail = this.lastLogs.slice(-6).join(' | ');
        if (/Aborted\(/i.test(tail)) {
          this.cancelActive();
        }
        throw new Error(tail || `Frame extraction failed with code ${exitCode}`);
      }

      const dirEntries = await ff.listDir('/');
      const matched = dirEntries
        .filter((entry) => !entry.isDir && entry.name.startsWith(listDirPrefix))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true}));

      const results: Array<{name: string; data: Uint8Array}> = [];
      for (let i = 0; i < matched.length; i++) {
        const entry = matched[i];
        createdOutputs.push(entry.name);
        const raw = await ff.readFile(entry.name);
        if (raw instanceof Uint8Array) {
          results.push({name: entry.name, data: raw});
        }
        if (matched.length > 40 && i % 25 === 0) {
          const collectPct = 96 + Math.round(((i + 1) / matched.length) * 3);
          onProgress?.(collectPct, `Collecting frames (${i + 1}/${matched.length})...`);
        }
      }
      onProgress?.(100, `Extracted ${results.length} frames`);
      return results;
    } finally {
      ff.off('log', handleLog);
      ff.off('progress', handleProgress);
      for (const name of writtenInputs) {
        await ff.deleteFile(name).catch(() => undefined);
      }
      for (const name of createdOutputs) {
        await ff.deleteFile(name).catch(() => undefined);
      }
    }
  }
}

export const ffmpegService = new FFmpegEngineService();
