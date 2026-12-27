import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export interface ParsedMessage {
  stepIndex: number;
  role: 'user' | 'assistant';
  createdAt: string;
  originalText: string;
  fromSidePane: boolean;
  embeddedOriginal?: string;
  inlineImages: Record<string, string>; // markdown image src -> data URI (for local image files)
  uploadedImages: Array<{ path: string; name: string; dataUri: string }>;
}

export interface SessionSummary {
  conversationId: string;
  transcriptPath: string;
  updatedAt: string;
  mtimeMs: number;
  preview: string;
}

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

const MAX_INLINE_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB safety cap

function getBrainRoot(): string {
  return path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
}

export function extractUserRequestText(raw: string): string {
  const match = raw.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
  if (match) {
    return match[1].trim();
  }
  // Strip trailing metadata blocks if tags aren't wrapped cleanly
  return raw
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, '')
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/g, '')
    .trim();
}

/**
 * Detects messages originally sent from the right-hand bilingual pane when formatted
 * with an attached original-text blockquote, e.g.:
 *   译文正文
 *
 *   > [Original (EN-US)]: original message
 */
function parseSidePaneMetadata(text: string): {
  cleanText: string;
  fromSidePane: boolean;
  embeddedOriginal?: string;
} {
  const m = text.match(/^([\s\S]*?)\n\n>\s*\[(?:Original|原文)\s*\([^)]+\)\]:\s*([\s\S]+)$/);
  if (m) {
    return {
      cleanText: m[1].trim(),
      fromSidePane: true,
      embeddedOriginal: m[2].trim(),
    };
  }
  return { cleanText: text, fromSidePane: false };
}

function extractUploadedImages(raw: string): Array<{ path: string; name: string; dataUri: string }> {
  const results: Array<{ path: string; name: string; dataUri: string }> = [];
  const metaMatch = raw.match(/<ADDITIONAL_METADATA>([\s\S]*?)<\/ADDITIONAL_METADATA>/);
  if (!metaMatch) return results;
  const section = metaMatch[1];
  const lineRegex = /^\s*-\s+(\/[^\n]+)$/gm;
  let m: RegExpExecArray | null;
  while ((m = lineRegex.exec(section)) !== null) {
    const filePath = m[1].trim();
    const ext = path.extname(filePath).toLowerCase();
    const mime = IMAGE_MIME[ext];
    if (!mime) continue;
    try {
      const stat = fs.statSync(filePath);
      if (stat.isFile() && stat.size <= MAX_INLINE_IMAGE_BYTES) {
        const b64 = fs.readFileSync(filePath).toString('base64');
        results.push({
          path: filePath,
          name: path.basename(filePath),
          dataUri: `data:${mime};base64,${b64}`,
        });
      }
    } catch {
      // Ignore inaccessible files
    }
  }
  return results;
}

function resolveLocalImages(markdown: string): Record<string, string> {
  const out: Record<string, string> = {};
  const regex = /!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(markdown)) !== null) {
    const src = match[1];
    if (out[src] || src.startsWith('data:') || /^https?:\/\//i.test(src)) continue;
    let filePath = src;
    if (filePath.startsWith('file://')) {
      try {
        filePath = decodeURIComponent(filePath.replace(/^file:\/\//, ''));
      } catch {
        continue;
      }
    }
    if (!path.isAbsolute(filePath)) continue;
    const ext = path.extname(filePath).toLowerCase();
    const mime = IMAGE_MIME[ext];
    if (!mime) continue;
    try {
      const stat = fs.statSync(filePath);
      if (stat.isFile() && stat.size <= MAX_INLINE_IMAGE_BYTES) {
        const b64 = fs.readFileSync(filePath).toString('base64');
        out[src] = `data:${mime};base64,${b64}`;
      }
    } catch {
      // Ignore missing or unreadable image files
    }
  }
  return out;
}

interface RawStep {
  step_index?: number;
  type?: string;
  source?: string;
  status?: string;
  created_at?: string;
  content?: string;
  truncated_fields?: string[];
}

// Lightweight cache for transcript_full.jsonl by path + mtime + size
const fullContentCache = new Map<
  string,
  { mtimeMs: number; size: number; byStep: Map<number, string> }
>();

function loadFullContents(transcriptPath: string): Map<number, string> {
  const fullPath = path.join(path.dirname(transcriptPath), 'transcript_full.jsonl');
  if (!fs.existsSync(fullPath)) return new Map();
  try {
    const stat = fs.statSync(fullPath);
    const cached = fullContentCache.get(fullPath);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cached.byStep;
    }
    const byStep = new Map<number, string>();
    const raw = fs.readFileSync(fullPath, 'utf8');
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line) as RawStep;
        if (typeof obj.step_index === 'number' && typeof obj.content === 'string') {
          byStep.set(obj.step_index, obj.content);
        }
      } catch {
        // Ignore partial line while being written
      }
    }
    fullContentCache.set(fullPath, { mtimeMs: stat.mtimeMs, size: stat.size, byStep });
    return byStep;
  } catch {
    return new Map();
  }
}

export function parseTranscriptMessages(transcriptPath: string): ParsedMessage[] {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return [];
  let raw: string;
  try {
    raw = fs.readFileSync(transcriptPath, 'utf8');
  } catch {
    return [];
  }

  let fullMap: Map<number, string> | null = null;
  const messages: ParsedMessage[] = [];

  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let step: RawStep;
    try {
      step = JSON.parse(line) as RawStep;
    } catch {
      continue;
    }

    const stepIndex = typeof step.step_index === 'number' ? step.step_index : messages.length;
    const type = step.type || '';

    if (type !== 'USER_INPUT' && type !== 'PLANNER_RESPONSE') {
      continue;
    }

    let content = typeof step.content === 'string' ? step.content : '';
    if (Array.isArray(step.truncated_fields) && step.truncated_fields.includes('content')) {
      if (!fullMap) fullMap = loadFullContents(transcriptPath);
      const restored = fullMap.get(stepIndex);
      if (restored !== undefined) {
        content = restored;
      }
    }

    if (type === 'USER_INPUT') {
      const extracted = extractUserRequestText(content);
      const uploadedImages = extractUploadedImages(content);
      if (!extracted && uploadedImages.length === 0) continue;
      const meta = parseSidePaneMetadata(extracted);
      messages.push({
        stepIndex,
        role: 'user',
        createdAt: step.created_at || '',
        originalText: meta.cleanText,
        fromSidePane: meta.fromSidePane,
        embeddedOriginal: meta.embeddedOriginal,
        inlineImages: resolveLocalImages(meta.cleanText),
        uploadedImages,
      });
    } else if (type === 'PLANNER_RESPONSE') {
      const trimmed = content.trim();
      // Skip intermediate tool-only planner steps with no user-facing response text
      if (!trimmed) continue;
      messages.push({
        stepIndex,
        role: 'assistant',
        createdAt: step.created_at || '',
        originalText: trimmed,
        fromSidePane: false,
        inlineImages: resolveLocalImages(trimmed),
        uploadedImages: [],
      });
    }
  }

  return messages;
}

export function discoverRecentSessions(limit = 15): SessionSummary[] {
  const brainRoot = getBrainRoot();
  if (!fs.existsSync(brainRoot)) return [];

  const found: SessionSummary[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(brainRoot, { withFileTypes: true });
  } catch {
    return [];
  }

  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const convId = ent.name;
    const tPath = path.join(brainRoot, convId, '.system_generated', 'logs', 'transcript.jsonl');
    if (!fs.existsSync(tPath)) continue;
    try {
      const stat = fs.statSync(tPath);
      found.push({
        conversationId: convId,
        transcriptPath: tPath,
        updatedAt: stat.mtime.toISOString(),
        mtimeMs: stat.mtimeMs,
        preview: '',
      });
    } catch {
      continue;
    }
  }

  found.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const top = found.slice(0, limit);

  for (const item of top) {
    const msgs = parseTranscriptMessages(item.transcriptPath);
    const firstUser = msgs.find((m) => m.role === 'user');
    const previewRaw = firstUser?.originalText || '(Empty session)';
    item.preview = previewRaw.replace(/\s+/g, ' ').slice(0, 64);
  }

  return top;
}
