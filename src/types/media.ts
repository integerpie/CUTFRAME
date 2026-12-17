export type ToolId = 'convert' | 'frames' | 'cut' | 'photo-video' | 'toolbox';

export type ToolboxSubTool = 'extract-audio' | 'merge' | 'transform' | 'gif' | 'swap-audio';

export interface MediaMetadata {
  name: string;
  size: number;
  type: string;
  kind: 'video' | 'audio' | 'image' | 'unknown';
  duration: number;
  width?: number;
  height?: number;
}

export interface StudioExportItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  url: string;
  blob: Blob;
  tool: string;
  createdAt: number;
  duration?: number;
}

export interface ExtractedFrame {
  id: string;
  name: string;
  timestamp: number;
  url: string;
  blob: Blob;
  width: number;
  height: number;
}

export type EngineState = 'idle' | 'loading' | 'ready' | 'processing' | 'error';
