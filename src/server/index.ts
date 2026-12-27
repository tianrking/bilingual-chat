import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { PluginStorage, type EngineType, type DisplayMode, type SendFormat } from './storage.js';
import {
  SUPPORTED_LANGUAGES,
  isEngineConfigured,
  translateText,
} from './translator.js';
import {
  discoverRecentSessions,
  parseTranscriptMessages,
  type ParsedMessage,
  type SessionSummary,
} from './transcript.js';

const APP_URI = 'ui://bilingual-chat/app.html';
const APP_MIME = 'text/html;profile=mcp-app';

function parseArgs(argv: string[]) {
  let dataDir: string | undefined;
  let appHtmlPath: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--data-dir' && argv[i + 1]) {
      dataDir = argv[++i];
    } else if (a.startsWith('--data-dir=')) {
      dataDir = a.slice('--data-dir='.length);
    } else if (a === '--app-html' && argv[i + 1]) {
      appHtmlPath = argv[++i];
    } else if (a.startsWith('--app-html=')) {
      appHtmlPath = a.slice('--app-html='.length);
    }
  }
  return { dataDir, appHtmlPath };
}

const cliArgs = parseArgs(process.argv.slice(2));
const storage = new PluginStorage(cliArgs.dataDir);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveAppHtmlPath(): string {
  if (process.env.BILINGUAL_CHAT_APP_HTML) return process.env.BILINGUAL_CHAT_APP_HTML;
  if (cliArgs.appHtmlPath) return cliArgs.appHtmlPath;
  return path.join(__dirname, 'app.html');
}

function loadAppHtml(): string {
  const p = resolveAppHtmlPath();
  if (!fs.existsSync(p)) {
    return `<!doctype html><html><body><p>Bilingual Chat UI bundle not found at ${p}. Run npm run build first.</p></body></html>`;
  }
  return fs.readFileSync(p, 'utf8');
}

function resolveTargetSession(requestedConversationId?: string): {
  active: SessionSummary | null;
  sessions: SessionSummary[];
  source: 'selected' | 'hook' | 'latest' | 'none';
} {
  const recent = discoverRecentSessions(20);
  const hookSession = storage.getActiveSession();

  // Ensure hook session is included even if outside default brain root
  const sessions = [...recent];
  if (hookSession && fs.existsSync(hookSession.transcriptPath)) {
    const exists = sessions.some((s) => s.conversationId === hookSession.conversationId);
    if (!exists) {
      let mtimeMs = Date.now();
      try {
        mtimeMs = fs.statSync(hookSession.transcriptPath).mtimeMs;
      } catch {
        // ignore
      }
      sessions.unshift({
        conversationId: hookSession.conversationId,
        transcriptPath: hookSession.transcriptPath,
        updatedAt: hookSession.updatedAt,
        mtimeMs,
        preview: '(Active session)',
      });
    }
  }

  if (requestedConversationId) {
    const matched = sessions.find((s) => s.conversationId === requestedConversationId);
    if (matched) return { active: matched, sessions, source: 'selected' };
  }

  if (hookSession && fs.existsSync(hookSession.transcriptPath)) {
    const matched = sessions.find((s) => s.conversationId === hookSession.conversationId);
    if (matched) return { active: matched, sessions, source: 'hook' };
  }

  if (sessions.length > 0) {
    return { active: sessions[0], sessions, source: 'latest' };
  }

  return { active: null, sessions: [], source: 'none' };
}

interface TranslatedMessageDTO {
  stepIndex: number;
  role: 'user' | 'assistant';
  createdAt: string;
  originalText: string;
  translatedText: string;
  translationError?: string;
  cached: boolean;
  fromSidePane: boolean;
  embeddedOriginal?: string;
  inlineImages: Record<string, string>;
  uploadedImages: Array<{ path: string; name: string; dataUri: string }>;
}

// Track in-flight translation promises so concurrent polling doesn't duplicate API calls
const inflightTranslations = new Map<string, Promise<string>>();

async function translateWithDedup(
  text: string,
  targetLang: string,
  config: ReturnType<PluginStorage['getConfig']>
): Promise<{ text: string; cached: boolean; error?: string }> {
  const cached = storage.getCachedTranslation(text, targetLang, config.engine);
  if (cached !== null) {
    return { text: cached, cached: true };
  }
  if (!isEngineConfigured(config)) {
    return { text: '', cached: false, error: 'NOT_CONFIGURED' };
  }

  const key = storage.makeCacheKey(text, targetLang, config.engine);
  let p = inflightTranslations.get(key);
  if (!p) {
    p = translateText(text, targetLang, config)
      .then((out) => {
        storage.setCachedTranslation(text, targetLang, config.engine, out);
        return out;
      })
      .finally(() => {
        inflightTranslations.delete(key);
      });
    inflightTranslations.set(key, p);
  }

  try {
    const out = await p;
    return { text: out, cached: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { text: '', cached: false, error: msg };
  }
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  }
  const runners = Array.from({ length: Math.min(limit, items.length) }, () => next());
  await Promise.all(runners);
  return results;
}

async function syncConversation(params: {
  conversationId?: string;
  sideLang?: string;
  maxMessages?: number;
}) {
  const config = storage.getConfig();
  const targetLang = params.sideLang || config.sideLang;
  const { active, sessions, source } = resolveTargetSession(params.conversationId);
  const configured = isEngineConfigured(config);

  if (!active) {
    return {
      session: null,
      sessionSource: source,
      sessions,
      config: storage.getRedactedConfig(),
      configured,
      languages: SUPPORTED_LANGUAGES,
      messages: [] as TranslatedMessageDTO[],
    };
  }

  const parsed: ParsedMessage[] = parseTranscriptMessages(active.transcriptPath);
  const limit = params.maxMessages && params.maxMessages > 0 ? params.maxMessages : 80;
  const slice = parsed.length > limit ? parsed.slice(parsed.length - limit) : parsed;

  const translated = await runWithConcurrency(slice, 3, async (msg): Promise<TranslatedMessageDTO> => {
    // If this message originated from the side pane with embedded original text,
    // and we don't want to burn quota re-translating what the side user literally typed:
    if (msg.fromSidePane && msg.embeddedOriginal) {
      return {
        stepIndex: msg.stepIndex,
        role: msg.role,
        createdAt: msg.createdAt,
        originalText: msg.originalText,
        translatedText: msg.embeddedOriginal,
        cached: true,
        fromSidePane: true,
        embeddedOriginal: msg.embeddedOriginal,
        inlineImages: msg.inlineImages,
        uploadedImages: msg.uploadedImages,
      };
    }

    const res = await translateWithDedup(msg.originalText, targetLang, config);
    return {
      stepIndex: msg.stepIndex,
      role: msg.role,
      createdAt: msg.createdAt,
      originalText: msg.originalText,
      translatedText: res.text,
      translationError: res.error,
      cached: res.cached,
      fromSidePane: msg.fromSidePane,
      embeddedOriginal: msg.embeddedOriginal,
      inlineImages: msg.inlineImages,
      uploadedImages: msg.uploadedImages,
    };
  });

  return {
    session: active,
    sessionSource: source,
    sessions,
    config: storage.getRedactedConfig(),
    configured,
    languages: SUPPORTED_LANGUAGES,
    messages: translated,
  };
}

const server = new McpServer(
  {
    name: 'bilingual-chat-translator',
    version: '1.0.0',
  },
  {
    capabilities: {
      resources: {},
      tools: {},
    },
  }
);

// 1. Register the single-file MCP App HTML resource
server.registerResource(
  'bilingual-chat-ui',
  APP_URI,
  {
    title: 'Bilingual Chat Side Pane',
    description: 'Real-time bilingual chat translation and cross-language reply side pane.',
    mimeType: APP_MIME,
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => ({
    contents: [
      {
        uri: APP_URI,
        mimeType: APP_MIME,
        text: loadAppHtml(),
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      },
    ],
  })
);

// 2. Main entrypoint tool (model + aux_pane "+" menu)
server.registerTool(
  'open_bilingual_chat',
  {
    title: 'Bilingual Chat',
    description:
      'Open the real-time bilingual translation side pane. Mirrors the current conversation in a target language (keeping code blocks and original images intact) and lets collaborators write in their own language to translate and send directly into the same conversation.',
    inputSchema: {
      sideLang: z.string().optional().describe('Target language code for the side pane, e.g. EN-US, JA, ZH, KO'),
      mainLang: z.string().optional().describe('Primary language code of the main chat, e.g. ZH, EN-US'),
      conversationId: z.string().optional().describe('Optional conversation ID to mirror'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          {
            type: 'aux_pane',
            title: 'Bilingual Chat',
            hideFloatingComposer: true,
          },
        ],
      },
    },
  },
  async (args) => {
    if (args?.sideLang || args?.mainLang) {
      storage.saveConfig({
        ...(args.sideLang ? { sideLang: args.sideLang } : {}),
        ...(args.mainLang ? { mainLang: args.mainLang } : {}),
      });
    }
    const cfg = storage.getRedactedConfig();
    const { active, sessions, source } = resolveTargetSession(args?.conversationId);
    const configured = isEngineConfigured(storage.getConfig());

    return {
      content: [
        {
          type: 'text',
          text: configured
            ? `Opened Bilingual Chat side pane (${cfg.mainLang} ↔ ${cfg.sideLang}, engine: ${cfg.engine}).`
            : `Opened Bilingual Chat side pane (${cfg.mainLang} ↔ ${cfg.sideLang}). Configure a DeepL, Gemini, or OpenAI-compatible API key in the panel's Settings to start translating.`,
        },
      ],
      structuredContent: {
        pinnedConversationId: args?.conversationId || active?.conversationId || '',
        session: active,
        sessionSource: source,
        sessions,
        config: cfg,
        configured,
        languages: SUPPORTED_LANGUAGES,
      },
    };
  }
);

// 3. App-only tool: sync & translate current conversation transcript
server.registerTool(
  'app_sync_messages',
  {
    title: 'Sync and translate transcript messages',
    description: 'Internal app tool to load and translate messages from the active conversation.',
    inputSchema: {
      conversationId: z.string().optional(),
      sideLang: z.string().optional(),
      maxMessages: z.number().int().min(1).max(200).optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async (args) => {
    const payload = await syncConversation({
      conversationId: args?.conversationId,
      sideLang: args?.sideLang,
      maxMessages: args?.maxMessages,
    });
    return {
      content: [{ type: 'text', text: `Synced ${payload.messages.length} messages.` }],
      structuredContent: payload,
    };
  }
);

// 4. App-only tool: save settings persistently
server.registerTool(
  'app_save_config',
  {
    title: 'Save Bilingual Chat settings',
    description: 'Internal app tool to persist translation engine, API keys, and language preferences.',
    inputSchema: {
      engine: z.enum(['free', 'deepl', 'gemini', 'openai']).optional(),
      deeplApiKey: z.string().optional(),
      deeplEndpoint: z.string().optional(),
      geminiApiKey: z.string().optional(),
      geminiModel: z.string().optional(),
      openaiApiKey: z.string().optional(),
      openaiBaseUrl: z.string().optional(),
      openaiModel: z.string().optional(),
      mainLang: z.string().optional(),
      sideLang: z.string().optional(),
      displayMode: z.enum(['translated', 'bilingual']).optional(),
      sendFormat: z.enum(['translated_with_original', 'translated_only']).optional(),
      directSend: z.boolean().optional(),
      autoSync: z.boolean().optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async (args) => {
    const saved = storage.saveConfig({
      engine: args?.engine as EngineType | undefined,
      deeplApiKey: args?.deeplApiKey,
      deeplEndpoint: args?.deeplEndpoint,
      geminiApiKey: args?.geminiApiKey,
      geminiModel: args?.geminiModel,
      openaiApiKey: args?.openaiApiKey,
      openaiBaseUrl: args?.openaiBaseUrl,
      openaiModel: args?.openaiModel,
      mainLang: args?.mainLang,
      sideLang: args?.sideLang,
      displayMode: args?.displayMode as DisplayMode | undefined,
      sendFormat: args?.sendFormat as SendFormat | undefined,
      directSend: args?.directSend,
      autoSync: args?.autoSync,
    });
    return {
      content: [{ type: 'text', text: 'Settings saved.' }],
      structuredContent: {
        config: storage.getRedactedConfig(),
        configured: isEngineConfigured(saved),
      },
    };
  }
);

// 5. App-only tool: translate outbound message from side pane back into main chat language
server.registerTool(
  'app_translate_outbound',
  {
    title: 'Translate outbound reply',
    description: 'Translates a message written in the side pane into the main conversation language.',
    inputSchema: {
      text: z.string().min(1),
      fromLang: z.string().optional(),
      toLang: z.string().optional(),
      sendFormat: z.enum(['translated_with_original', 'translated_only']).optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async (args) => {
    const config = storage.getConfig();
    if (!isEngineConfigured(config)) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Please configure your translation API key in Settings first.' }],
      };
    }

    const fromLang = args.fromLang || config.sideLang;
    const toLang = args.toLang || config.mainLang;
    const format = args.sendFormat || config.sendFormat;

    try {
      const translated = await translateText(args.text, toLang, config, fromLang);
      // Pre-seed reverse cache so when the translated message syncs back from
      // the main transcript, the side pane shows the exact original phrasing
      // the collaborator typed (no round-trip drift!).
      storage.setCachedTranslation(translated, fromLang, config.engine, args.text.trim());

      const formattedMessage =
        format === 'translated_with_original'
          ? `${translated}\n\n> [Original (${fromLang})]: ${args.text.trim().replace(/\n/g, '\n> ')}`
          : translated;

      return {
        content: [{ type: 'text', text: translated }],
        structuredContent: {
          original: args.text.trim(),
          translated,
          formattedMessage,
          fromLang,
          toLang,
          sendFormat: format,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        isError: true,
        content: [{ type: 'text', text: msg }],
      };
    }
  }
);

// 6. App-only tool: clear translation cache
server.registerTool(
  'app_clear_cache',
  {
    title: 'Clear translation cache',
    description: 'Clears cached translations so messages will be freshly translated.',
    inputSchema: {},
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async () => {
    storage.clearCache();
    return {
      content: [{ type: 'text', text: 'Translation cache cleared.' }],
      structuredContent: { ok: true },
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('Fatal error starting bilingual-chat MCP server:', err);
  process.exit(1);
});
