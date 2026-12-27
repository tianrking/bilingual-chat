import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export type EngineType = 'free' | 'deepl' | 'gemini' | 'openai';
export type DisplayMode = 'translated' | 'bilingual';
export type SendFormat = 'translated_with_original' | 'translated_only';

export interface PluginConfig {
  engine: EngineType;
  deeplApiKey: string;
  deeplEndpoint: string; // optional override
  geminiApiKey: string;
  geminiModel: string;
  openaiApiKey: string;
  openaiBaseUrl: string;
  openaiModel: string;
  mainLang: string; // language of the left (primary) chat, e.g. 'ZH'
  sideLang: string; // language displayed in the right pane, e.g. 'EN-US'
  displayMode: DisplayMode;
  sendFormat: SendFormat;
  directSend: boolean; // true = Enter/Send directly translates & sends; false = preview first
  autoSync: boolean;
}

export interface ActiveSessionRecord {
  conversationId: string;
  transcriptPath: string;
  workspacePaths?: string[];
  updatedAt: string;
}

export interface CacheEntry {
  text: string;
  engine: EngineType;
  updatedAt: string;
}

export const DEFAULT_CONFIG: PluginConfig = {
  engine: 'free',
  deeplApiKey: '',
  deeplEndpoint: '',
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
  openaiApiKey: '',
  openaiBaseUrl: 'https://api.openai.com/v1',
  openaiModel: 'gpt-4o-mini',
  mainLang: 'ZH',
  sideLang: 'EN-US',
  displayMode: 'translated',
  sendFormat: 'translated_only',
  directSend: true,
  autoSync: true,
};

export class PluginStorage {
  readonly dataDir: string;
  readonly configPath: string;
  readonly cachePath: string;
  readonly activeSessionPath: string;
  private cache: Record<string, CacheEntry> = {};
  private cacheLoaded = false;

  constructor(dataDir?: string) {
    this.dataDir =
      dataDir ||
      process.env.PLUGIN_DATA ||
      path.join(os.homedir(), '.gemini', 'antigravity', 'plugin-data', 'bilingual-chat');
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.configPath = path.join(this.dataDir, 'config.json');
    this.cachePath = path.join(this.dataDir, 'cache.json');
    this.activeSessionPath = path.join(this.dataDir, 'active-session.json');
  }

  getConfig(): PluginConfig {
    let saved: Partial<PluginConfig> = {};
    try {
      if (fs.existsSync(this.configPath)) {
        saved = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
      }
    } catch {
      saved = {};
    }
    return {
      ...DEFAULT_CONFIG,
      ...saved,
      deeplApiKey: saved.deeplApiKey ?? process.env.DEEPL_API_KEY ?? '',
      geminiApiKey: saved.geminiApiKey ?? process.env.GEMINI_API_KEY ?? '',
      openaiApiKey: saved.openaiApiKey ?? process.env.OPENAI_API_KEY ?? '',
    };
  }

  saveConfig(patch: Partial<PluginConfig>): PluginConfig {
    const current = this.getConfig();
    const next: PluginConfig = { ...current };
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue;
      // Preserve existing secret if masked or explicitly omitted as empty placeholder
      if (
        (k === 'deeplApiKey' || k === 'geminiApiKey' || k === 'openaiApiKey') &&
        v === '__KEEP__'
      ) {
        continue;
      }
      (next as unknown as Record<string, unknown>)[k] = v;
    }
    this.writeAtomicJson(this.configPath, next, 0o600);
    return next;
  }

  getRedactedConfig() {
    const cfg = this.getConfig();
    const mask = (s: string) =>
      !s ? '' : s.length <= 8 ? '••••' : `${s.slice(0, 4)}••••${s.slice(-4)}`;
    return {
      ...cfg,
      deeplApiKey: undefined,
      geminiApiKey: undefined,
      openaiApiKey: undefined,
      hasDeeplKey: Boolean(cfg.deeplApiKey.trim()),
      hasGeminiKey: Boolean(cfg.geminiApiKey.trim()),
      hasOpenaiKey: Boolean(cfg.openaiApiKey.trim()),
      deeplKeyHint: mask(cfg.deeplApiKey),
      geminiKeyHint: mask(cfg.geminiApiKey),
      openaiKeyHint: mask(cfg.openaiApiKey),
    };
  }

  getActiveSession(): ActiveSessionRecord | null {
    try {
      if (!fs.existsSync(this.activeSessionPath)) return null;
      const parsed = JSON.parse(fs.readFileSync(this.activeSessionPath, 'utf8'));
      if (parsed && typeof parsed.transcriptPath === 'string') {
        return parsed as ActiveSessionRecord;
      }
    } catch {
      return null;
    }
    return null;
  }

  private ensureCacheLoaded() {
    if (this.cacheLoaded) return;
    this.cacheLoaded = true;
    try {
      if (fs.existsSync(this.cachePath)) {
        const raw = JSON.parse(fs.readFileSync(this.cachePath, 'utf8'));
        if (raw && typeof raw === 'object') {
          this.cache = raw as Record<string, CacheEntry>;
        }
      }
    } catch {
      this.cache = {};
    }
  }

  makeCacheKey(text: string, targetLang: string, engine: EngineType): string {
    const hash = crypto.createHash('sha256').update(text).digest('hex').slice(0, 24);
    return `${engine}:${targetLang}:${hash}`;
  }

  getCachedTranslation(text: string, targetLang: string, engine: EngineType): string | null {
    this.ensureCacheLoaded();
    const key = this.makeCacheKey(text, targetLang, engine);
    return this.cache[key]?.text ?? null;
  }

  setCachedTranslation(text: string, targetLang: string, engine: EngineType, translated: string) {
    this.ensureCacheLoaded();
    const key = this.makeCacheKey(text, targetLang, engine);
    this.cache[key] = {
      text: translated,
      engine,
      updatedAt: new Date().toISOString(),
    };
    // Cap cache size to 2000 entries to stay tidy
    const keys = Object.keys(this.cache);
    if (keys.length > 2000) {
      keys
        .sort((a, b) => (this.cache[a].updatedAt > this.cache[b].updatedAt ? 1 : -1))
        .slice(0, keys.length - 1800)
        .forEach((k) => delete this.cache[k]);
    }
    this.writeAtomicJson(this.cachePath, this.cache, 0o600);
  }

  clearCache() {
    this.cache = {};
    this.cacheLoaded = true;
    this.writeAtomicJson(this.cachePath, {}, 0o600);
  }

  private writeAtomicJson(targetPath: string, data: unknown, mode: number) {
    const tmp = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode });
    fs.renameSync(tmp, targetPath);
  }
}
