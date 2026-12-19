import React, {useEffect, useState} from 'react';
import {
  Download,
  Film,
  ImagePlus,
  Moon,
  RefreshCw,
  Scissors,
  Sun,
  Wrench,
} from 'lucide-react';
import {OfflineBanner} from './components/OfflineBanner';
import {PWAInstallButton} from './components/PWAInstallButton';
import {SaveToast} from './components/SaveToast';
import {ConvertTool} from './components/tools/ConvertTool';
import {CutTool} from './components/tools/CutTool';
import {ExtractFramesTool} from './components/tools/ExtractFramesTool';
import {PhotoVideoTool} from './components/tools/PhotoVideoTool';
import {ToolboxTool} from './components/tools/ToolboxTool';
import {ffmpegService} from './services/ffmpegService';
import {StudioExportItem, ToolId} from './types/media';
import {folderForTool, formatBytes, triggerDownload} from './utils/media';

const NAV_ITEMS: Array<{
  id: ToolId;
  label: string;
  icon: React.ComponentType<{className?: string}>;
}> = [
  {id: 'convert', label: 'Convert', icon: RefreshCw},
  {id: 'frames', label: 'Frames', icon: Film},
  {id: 'cut', label: 'Cut', icon: Scissors},
  {id: 'photo-video', label: 'Photo Video', icon: ImagePlus},
  {id: 'toolbox', label: 'Toolbox', icon: Wrench},
];

export default function App() {
  const [activeTool, setActiveTool] = useState<ToolId>('convert');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('cutframe_theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const [incomingFile, setIncomingFile] = useState<{file: File; target: ToolId} | null>(null);
  const [exportsHistory, setExportsHistory] = useState<StudioExportItem[]>([]);
  const [engineCached, setEngineCached] = useState<boolean>(false);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('cutframe_theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    void ffmpegService.isEngineCachedOffline().then(setEngineCached);
  }, [activeTool, exportsHistory.length]);

  const handleExportCreated = (item: StudioExportItem) => {
    setExportsHistory((prev) => [item, ...prev].slice(0, 12));
  };

  const handleSendToTool = (file: File, targetTool: ToolId) => {
    setIncomingFile({file, target: targetTool});
    setActiveTool(targetTool);
    window.scrollTo({top: 0, behavior: 'smooth'});
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B0E14] text-slate-900 dark:text-slate-100 transition-colors duration-150">
      {/* Top Bar Contract: Strictly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-[#0B0E14]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8 h-16">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTool('convert');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            Cutframe
          </a>

          {/* Zone 2: 5 concise single-line text navigation links */}
          <nav
            aria-label="Primary tools"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTool(item.id)}
                  className={`relative py-5 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-slate-900 dark:text-white'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-500" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center shrink-0">
            <PWAInstallButton />
          </div>
        </div>
      </header>

      {/* Mobile Tool Switcher (outside header to preserve Top Bar Contract & mobile sticky cap) */}
      <div className="md:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F] px-3 py-2 overflow-x-auto">
        <div className="flex items-center gap-1.5 min-w-max">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTool(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Studio Workspace */}
      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 py-8 space-y-10">
        {activeTool === 'convert' && (
          <ConvertTool
            incomingFile={incomingFile?.target === 'convert' ? incomingFile.file : null}
            onConsumeIncoming={() => setIncomingFile(null)}
            onExportCreated={handleExportCreated}
            onSendToTool={handleSendToTool}
          />
        )}

        {activeTool === 'frames' && (
          <ExtractFramesTool
            incomingFile={incomingFile?.target === 'frames' ? incomingFile.file : null}
            onConsumeIncoming={() => setIncomingFile(null)}
          />
        )}

        {activeTool === 'cut' && (
          <CutTool
            incomingFile={incomingFile?.target === 'cut' ? incomingFile.file : null}
            onConsumeIncoming={() => setIncomingFile(null)}
            onExportCreated={handleExportCreated}
            onSendToTool={handleSendToTool}
          />
        )}

        {activeTool === 'photo-video' && (
          <PhotoVideoTool
            onExportCreated={handleExportCreated}
            onSendToTool={handleSendToTool}
          />
        )}

        {activeTool === 'toolbox' && (
          <ToolboxTool
            onExportCreated={handleExportCreated}
            onSendToTool={handleSendToTool}
          />
        )}

        {/* Session Output History */}
        {exportsHistory.length > 0 && (
          <section className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Recent Session Exports
              </h2>
              <button
                type="button"
                onClick={() => {
                  exportsHistory.forEach((item) => URL.revokeObjectURL(item.url));
                  setExportsHistory([]);
                }}
                className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              >
                Clear List
              </button>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#12161F]">
              {exportsHistory.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                      {item.name}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                      {item.tool} · {formatBytes(item.size)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {(item.mimeType.startsWith('video/') ||
                      item.mimeType.startsWith('audio/')) && (
                      <button
                        type="button"
                        onClick={() =>
                          handleSendToTool(
                            new File([item.blob], item.name, {type: item.mimeType}),
                            'cut'
                          )
                        }
                        className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        Cut
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        triggerDownload(item.blob, item.name, folderForTool(item.tool, item.mimeType))
                      }
                      className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-slate-100 px-3 py-1 text-xs font-semibold text-white dark:text-slate-900 hover:opacity-90"
                    >
                      <Download className="h-3 w-3" />
                      Download
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      {/* Clean Studio Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B0E14]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 py-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            <span>Cutframe Studio</span>
            <span aria-hidden="true">·</span>
            <span>Local WebAssembly Media Processing</span>
            <span aria-hidden="true">·</span>
            <span>{engineCached ? 'Offline engine cached' : 'Files never leave your device'}</span>
          </div>

          <button
            type="button"
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="h-3.5 w-3.5" />
                Light Studio
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5" />
                Dark Studio
              </>
            )}
          </button>
        </div>
      </footer>

      <OfflineBanner />
      <SaveToast />
    </div>
  );
}
