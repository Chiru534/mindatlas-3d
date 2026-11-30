import React, { useRef, useState } from 'react';
import {
  Zap,
  RotateCcw,
  Volume2,
  VolumeX,
  Skull,
  Sparkles,
  Upload,
  Download,
  GitBranch,
  Cpu,
  KeyRound,
  Loader2,
  X,
} from 'lucide-react';
import { AiProviderConfig, LegacyPreset } from '../types/necromancer';
import { VitalityMonitor } from './VitalityMonitor';

interface TopBarProps {
  presets: LegacyPreset[];
  activePresetId: string;
  fileName: string;
  onSelectPreset: (presetId: string) => void;
  onUploadFile: (name: string, content: string) => void;
  onImportGitHubUrl: (url: string) => Promise<void>;
  onDownloadCode: () => void;
  onDownloadPatch: () => void;
  hasPatch: boolean;
  vitalityScore: number;
  beforeVitality: number | null;
  curseCount: number;
  isResurrected: boolean;
  isResurrecting: boolean;
  onCastResurrection: () => void;
  onResetCode: () => void;
  audioMuted: boolean;
  onToggleAudio: () => void;
  aiConfig: AiProviderConfig | null;
  onSaveAiConfig: (cfg: AiProviderConfig | null) => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  presets,
  activePresetId,
  fileName,
  onSelectPreset,
  onUploadFile,
  onImportGitHubUrl,
  onDownloadCode,
  onDownloadPatch,
  hasPatch,
  vitalityScore,
  beforeVitality,
  curseCount,
  isResurrected,
  isResurrecting,
  onCastResurrection,
  onResetCode,
  audioMuted,
  onToggleAudio,
  aiConfig,
  onSaveAiConfig,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showGithubModal, setShowGithubModal] = useState(false);
  const [githubUrl, setGithubUrl] = useState('');
  const [githubError, setGithubError] = useState<string | null>(null);
  const [loadingGithub, setLoadingGithub] = useState(false);

  const [showAiModal, setShowAiModal] = useState(false);
  const [provider, setProvider] = useState<'gemini' | 'openai'>(aiConfig?.provider || 'gemini');
  const [apiKey, setApiKey] = useState<string>(aiConfig?.apiKey || '');

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    onUploadFile(file.name, text);
    e.target.value = '';
  };

  const handleGithubSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!githubUrl.trim()) return;
    setLoadingGithub(true);
    setGithubError(null);
    try {
      await onImportGitHubUrl(githubUrl.trim());
      setShowGithubModal(false);
      setGithubUrl('');
    } catch (err) {
      setGithubError(err instanceof Error ? err.message : 'Failed to fetch file');
    } finally {
      setLoadingGithub(false);
    }
  };

  const handleSaveAi = (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim()) {
      onSaveAiConfig(null);
    } else {
      onSaveAiConfig({ provider, apiKey: apiKey.trim() });
    }
    setShowAiModal(false);
  };

  return (
    <>
      <header className="shrink-0 border-b border-slate-800 bg-slate-900 px-3 sm:px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
        {/* Brand */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="w-9 h-9 rounded-lg bg-emerald-400 flex items-center justify-center shrink-0">
            <Skull className="w-5 h-5 text-slate-950" strokeWidth={2.25} />
          </div>
          <div className="leading-tight">
            <h1 className="text-[17px] font-extrabold tracking-tight text-slate-50 whitespace-nowrap">
              DeadCode Necromancer
            </h1>
            <p className="text-[11px] text-slate-400 hidden md:block whitespace-nowrap">
              Finds what is rotting in legacy JavaScript, then fixes it safely
            </p>
          </div>
        </div>

        {/* Specimen source: built-in examples, file upload, GitHub URL */}
        <div className="flex items-center gap-1.5 shrink-0">
          <select
            aria-label="Choose a code specimen"
            value={activePresetId}
            onChange={(e) => onSelectPreset(e.target.value)}
            className="h-9 bg-slate-950 border border-slate-700 text-slate-100 text-xs font-medium rounded-lg px-2 focus:border-violet-400 cursor-pointer max-w-[190px] truncate"
          >
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            {activePresetId === 'custom-upload' && (
              <option value="custom-upload">Your file: {fileName}</option>
            )}
          </select>

          <input
            ref={fileInputRef}
            type="file"
            accept=".js,.jsx,.ts,.tsx,.mjs,.cjs"
            onChange={handleFilePick}
            className="hidden"
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            title="Upload a .js / .ts / .tsx file"
            className="h-9 flex items-center gap-1.5 px-2.5 rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 text-xs font-medium transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Upload</span>
          </button>

          <button
            onClick={() => setShowGithubModal(true)}
            title="Import a file from a GitHub or Gist URL"
            className="h-9 flex items-center gap-1.5 px-2.5 rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 text-xs font-medium transition-colors cursor-pointer"
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">GitHub</span>
          </button>
        </div>

        {/* Vital signs */}
        <div className="order-last basis-full flex min-w-0">
          <VitalityMonitor
            vitalityScore={vitalityScore}
            beforeVitality={beforeVitality}
            curseCount={curseCount}
          />
        </div>

        {/* Engine, exports, and the resurrect action */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          <button
            onClick={() => setShowAiModal(true)}
            title="Choose the fixing engine: local AST rules, or your own AI key"
            className={`h-9 flex items-center gap-1.5 px-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
              aiConfig
                ? 'border-violet-500/50 bg-violet-500/15 text-violet-200'
                : 'border-slate-700 text-slate-200 hover:bg-slate-800'
            }`}
          >
            {aiConfig ? <KeyRound className="w-3.5 h-3.5" /> : <Cpu className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">
              {aiConfig ? `AI: ${aiConfig.provider === 'gemini' ? 'Gemini' : 'OpenAI'}` : 'Local engine'}
            </span>
          </button>

          <div className="flex items-center h-9 rounded-lg border border-slate-700 divide-x divide-slate-700 overflow-hidden">
            <button
              onClick={onDownloadCode}
              title="Download the current code as .ts"
              aria-label="Download the current code"
              className="h-full px-2.5 text-slate-300 hover:bg-slate-800 hover:text-slate-50 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
            {hasPatch && (
              <button
                onClick={onDownloadPatch}
                title="Download the changes as a git .patch file"
                className="h-full px-2.5 text-[11px] font-mono text-slate-300 hover:bg-slate-800 hover:text-slate-50 transition-colors cursor-pointer"
              >
                .patch
              </button>
            )}
            <button
              onClick={onResetCode}
              title="Restore the original code"
              aria-label="Restore the original code"
              className="h-full px-2.5 text-slate-300 hover:bg-slate-800 hover:text-slate-50 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onToggleAudio}
              title={audioMuted ? 'Turn sound on' : 'Turn sound off'}
              aria-label={audioMuted ? 'Turn sound on' : 'Turn sound off'}
              className="h-full px-2.5 text-slate-300 hover:bg-slate-800 hover:text-slate-50 transition-colors cursor-pointer"
            >
              {audioMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
          </div>

          <button
            onClick={onCastResurrection}
            disabled={(curseCount === 0 && !aiConfig) || isResurrecting}
            className={`h-9 flex items-center gap-1.5 px-4 rounded-lg text-[13px] font-bold transition-colors ${
              curseCount === 0 && isResurrected
                ? 'bg-emerald-400/15 text-emerald-300 border border-emerald-400/40 cursor-default'
                : 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed'
            }`}
          >
            {isResurrecting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Resurrecting…</span>
              </>
            ) : curseCount === 0 && isResurrected ? (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Resurrected</span>
              </>
            ) : (
              <>
                <Zap className="w-4 h-4" fill="currentColor" />
                <span>Resurrect code</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* GitHub Raw Import Modal */}
      {showGithubModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Import a file from GitHub"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleGithubSubmit}
            className="w-full max-w-md bg-slate-850 border border-slate-800 rounded-xl p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <GitBranch className="w-4 h-4 text-violet-400" />
                <span>Import a file from GitHub</span>
              </div>
              <button
                type="button"
                aria-label="Close GitHub import modal"
                onClick={() => setShowGithubModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Paste any public GitHub file URL or Raw Gist URL. Blob URLs are automatically
              converted to <code className="text-slate-300">raw.githubusercontent.com</code>.
            </p>
            <input
              type="url"
              required
              placeholder="https://github.com/user/repo/blob/main/legacy.js"
              value={githubUrl}
              onChange={(e) => setGithubUrl(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-violet-500"
            />
            {githubError && (
              <div className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-2.5 py-1.5">
                {githubError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowGithubModal(false)}
                className="px-3 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loadingGithub}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-400 hover:bg-emerald-300 text-slate-950 cursor-pointer"
              >
                {loadingGithub && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Import file</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Optional BYOK AI Configuration Modal */}
      {showAiModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Fixing engine"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveAi}
            className="w-full max-w-md bg-slate-850 border border-slate-800 rounded-xl p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <KeyRound className="w-4 h-4 text-emerald-400" />
                <span>Fixing engine</span>
              </div>
              <button
                type="button"
                aria-label="Close AI configuration modal"
                onClick={() => setShowAiModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              The <strong>local engine</strong> needs no setup and works offline. Add your own
              API key (kept in memory for this session only) to let an AI model do deeper
              rewrites, which are then checked by the TypeScript compiler.
            </p>
            <div className="space-y-2">
              <label className="block text-xs text-slate-300">Provider</label>
              <div className="grid grid-cols-2 gap-2">
                {(['gemini', 'openai'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setProvider(p)}
                    className={`py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                      provider === p
                        ? 'bg-violet-500/20 border-violet-500 text-white'
                        : 'bg-slate-900 border-slate-800 text-slate-400'
                    }`}
                  >
                    {p === 'gemini' ? 'Google Gemini 2.5' : 'OpenAI GPT-4o-mini'}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <label className="block text-xs text-slate-300">
                API key (leave blank to use the local engine)
              </label>
              <input
                type="password"
                placeholder={provider === 'gemini' ? 'AIza...' : 'sk-...'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div className="flex justify-between items-center pt-1">
              <button
                type="button"
                onClick={() => {
                  setApiKey('');
                  onSaveAiConfig(null);
                  setShowAiModal(false);
                }}
                className="text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Use local engine only
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-400 hover:bg-emerald-300 text-slate-950 cursor-pointer"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
