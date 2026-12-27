import type { EngineType, PluginConfig } from './storage.js';

export interface LanguageOption {
  code: string;
  label: string;
  nativeName: string;
  deeplTarget: string;
  deeplSource: string;
  googleCode: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'ZH', label: 'Chinese (Simplified)', nativeName: '简体中文', deeplTarget: 'ZH-HANS', deeplSource: 'ZH', googleCode: 'zh-CN' },
  { code: 'ZH-HANT', label: 'Chinese (Traditional)', nativeName: '繁體中文', deeplTarget: 'ZH-HANT', deeplSource: 'ZH', googleCode: 'zh-TW' },
  { code: 'EN-US', label: 'English (US)', nativeName: 'English (US)', deeplTarget: 'EN-US', deeplSource: 'EN', googleCode: 'en' },
  { code: 'EN-GB', label: 'English (UK)', nativeName: 'English (UK)', deeplTarget: 'EN-GB', deeplSource: 'EN', googleCode: 'en' },
  { code: 'JA', label: 'Japanese', nativeName: '日本語', deeplTarget: 'JA', deeplSource: 'JA', googleCode: 'ja' },
  { code: 'KO', label: 'Korean', nativeName: '한국어', deeplTarget: 'KO', deeplSource: 'KO', googleCode: 'ko' },
  { code: 'FR', label: 'French', nativeName: 'Français', deeplTarget: 'FR', deeplSource: 'FR', googleCode: 'fr' },
  { code: 'DE', label: 'German', nativeName: 'Deutsch', deeplTarget: 'DE', deeplSource: 'DE', googleCode: 'de' },
  { code: 'ES', label: 'Spanish', nativeName: 'Español', deeplTarget: 'ES', deeplSource: 'ES', googleCode: 'es' },
  { code: 'PT-BR', label: 'Portuguese (BR)', nativeName: 'Português', deeplTarget: 'PT-BR', deeplSource: 'PT', googleCode: 'pt' },
  { code: 'RU', label: 'Russian', nativeName: 'Русский', deeplTarget: 'RU', deeplSource: 'RU', googleCode: 'ru' },
  { code: 'IT', label: 'Italian', nativeName: 'Italiano', deeplTarget: 'IT', deeplSource: 'IT', googleCode: 'it' },
];

export function getLanguageInfo(code: string): LanguageOption {
  return (
    SUPPORTED_LANGUAGES.find((l) => l.code === code) || {
      code,
      label: code,
      nativeName: code,
      deeplTarget: code,
      deeplSource: code.split('-')[0],
      googleCode: code.toLowerCase().split('-')[0],
    }
  );
}

interface ProtectedResult {
  masked: string;
  tokens: string[];
}

/**
 * Replaces fenced code blocks, inline code, markdown images, and file:// links
 * with opaque XML self-closing placeholders <keep id="N"/> so neither DeepL
 * nor LLMs corrupt code or waste translation quota on code/image URLs.
 */
export function protectMarkdownSegments(input: string): ProtectedResult {
  const tokens: string[] = [];
  const stash = (match: string) => {
    const id = tokens.length;
    tokens.push(match);
    return `<<<KEEP_${id}>>>`;
  };

  let text = input;
  // 1. Fenced code blocks (```...``` or ````...````)
  text = text.replace(/(^|\n)(`{3,})[^\n]*\n[\s\S]*?\n\2(?=\n|$)/g, (m) => stash(m));
  // 2. Markdown images ![alt](url) -> keep image intact (no OCR/translation)
  text = text.replace(/!\[[^\]]*\]\([^)]+\)/g, (m) => stash(m));
  // 3. Inline code `...`
  text = text.replace(/`[^`\n]+`/g, (m) => stash(m));
  // 4. Explicit file:// URLs or bare http(s):// URLs inside parentheses
  text = text.replace(/\b(?:file|https?):\/\/[^\s)\]>]+/g, (m) => stash(m));

  return { masked: text, tokens };
}

export function restoreMarkdownSegments(translated: string, tokens: string[]): string {
  return translated.replace(
    /<<<KEEP_(\d+)>>>|<keep\s+id="(\d+)"\s*\/?>|\[\[\s*K(\d+)\s*\]\]/gi,
    (full, a, b, c) => {
      const idx = Number(a ?? b ?? c);
      return Number.isFinite(idx) && tokens[idx] !== undefined ? tokens[idx] : full;
    }
  );
}

function escapeXmlForDeepL(masked: string): string {
  const escaped = masked
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  // Turn escaped <<<KEEP_N>>> into genuine XML <keep id="N"/> tags
  return escaped.replace(/&lt;&lt;&lt;KEEP_(\d+)&gt;&gt;&gt;/g, '<keep id="$1"/>');
}

function unescapeXmlFromDeepL(xmlText: string): string {
  return xmlText
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

export function isEngineConfigured(config: PluginConfig, engine: EngineType = config.engine): boolean {
  if (engine === 'free') return true;
  if (engine === 'deepl') return Boolean(config.deeplApiKey.trim());
  if (engine === 'gemini') return Boolean(config.geminiApiKey.trim());
  if (engine === 'openai') {
    // Local Ollama/vLLM endpoints may not need an API key
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?/i.test(
      config.openaiBaseUrl.trim()
    );
    return Boolean(config.openaiApiKey.trim()) || isLocal;
  }
  return false;
}

async function translateWithDeepL(
  xmlText: string,
  targetLangCode: string,
  sourceLangCode: string | undefined,
  config: PluginConfig
): Promise<string> {
  const apiKey = config.deeplApiKey.trim();
  if (!apiKey) {
    throw new Error('DeepL API Key is not configured.');
  }
  const targetInfo = getLanguageInfo(targetLangCode);
  const endpoint =
    config.deeplEndpoint.trim() ||
    (apiKey.endsWith(':fx')
      ? 'https://api-free.deepl.com/v2/translate'
      : 'https://api.deepl.com/v2/translate');

  const body: Record<string, unknown> = {
    text: [xmlText],
    target_lang: targetInfo.deeplTarget,
    tag_handling: 'xml',
    ignore_tags: ['keep'],
    preserve_formatting: true,
  };
  if (sourceLangCode && sourceLangCode !== 'AUTO') {
    body.source_lang = getLanguageInfo(sourceLangCode).deeplSource;
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `DeepL-Auth-Key ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`DeepL API error (${res.status}): ${errText.slice(0, 240)}`);
  }

  const data = (await res.json()) as { translations?: Array<{ text: string }> };
  const out = data.translations?.[0]?.text;
  if (typeof out !== 'string') {
    throw new Error('DeepL returned an unexpected response payload.');
  }
  return unescapeXmlFromDeepL(out);
}

async function translateWithGemini(
  maskedText: string,
  targetLangCode: string,
  config: PluginConfig
): Promise<string> {
  const apiKey = config.geminiApiKey.trim();
  if (!apiKey) {
    throw new Error('Gemini API Key is not configured.');
  }
  const target = getLanguageInfo(targetLangCode);
  const model = config.geminiModel.trim() || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const systemPrompt =
    `You are a precise real-time technical chat translator. Translate the user's text into ${target.label} (${target.nativeName}). ` +
    `Rules:\n` +
    `1. Keep all placeholders like <<<KEEP_0>>>, <<<KEEP_1>>> EXACTLY unchanged in their natural positions.\n` +
    `2. Preserve Markdown formatting (headings, lists, bold, links).\n` +
    `3. Output ONLY the translated text with no commentary or quotes.`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: maskedText }] }],
      generationConfig: { temperature: 0.1 },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 240)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const out = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('');
  if (!out) {
    throw new Error('Gemini returned an empty translation.');
  }
  return out.trim();
}

async function translateWithOpenAI(
  maskedText: string,
  targetLangCode: string,
  config: PluginConfig
): Promise<string> {
  const baseUrl = (config.openaiBaseUrl.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = config.openaiModel.trim() || 'gpt-4o-mini';
  const target = getLanguageInfo(targetLangCode);

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (config.openaiApiKey.trim()) {
    headers.Authorization = `Bearer ${config.openaiApiKey.trim()}`;
  }

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        {
          role: 'system',
          content:
            `You are a precise real-time technical chat translator. Translate into ${target.label} (${target.nativeName}). ` +
            `Keep all <<<KEEP_N>>> placeholders verbatim and preserve Markdown formatting. Output ONLY the translated text.`,
        },
        { role: 'user', content: maskedText },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`OpenAI-compatible API error (${res.status}): ${errText.slice(0, 240)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const out = data.choices?.[0]?.message?.content;
  if (!out) {
    throw new Error('OpenAI-compatible endpoint returned an empty translation.');
  }
  return out.trim();
}

async function translateWithFreeGoogle(
  maskedText: string,
  targetLangCode: string,
  sourceLangCode?: string
): Promise<string> {
  const tl = getLanguageInfo(targetLangCode).googleCode;
  const sl = sourceLangCode && sourceLangCode !== 'AUTO' ? getLanguageInfo(sourceLangCode).googleCode : 'auto';
  // Use [[K0]] style placeholders which Google Translate keeps untouched reliably
  const prepared = maskedText.replace(/<<<KEEP_(\d+)>>>/g, '[[K$1]]');

  // Split long messages by paragraphs so each GET request stays well under URL length limits
  const paragraphs = prepared.split(/\n\n+/);
  const chunks: string[] = [];
  let current = '';
  for (const para of paragraphs) {
    if (current && current.length + para.length + 2 > 1400) {
      chunks.push(current);
      current = para;
    } else {
      current = current ? `${current}\n\n${para}` : para;
    }
  }
  if (current) chunks.push(current);

  const translatedChunks: string[] = [];
  for (const chunk of chunks) {
    if (!chunk.replace(/\[\[K\d+\]\]/g, '').trim()) {
      translatedChunks.push(chunk);
      continue;
    }
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
      sl
    )}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(chunk)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    if (!res.ok) {
      throw new Error(`Free translator HTTP ${res.status}`);
    }
    const data = (await res.json()) as [Array<[string, ...unknown[]]>];
    const joined = Array.isArray(data?.[0])
      ? data[0].map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : '')).join('')
      : '';
    translatedChunks.push(joined || chunk);
  }

  return translatedChunks.join('\n\n');
}

export async function translateText(
  rawText: string,
  targetLangCode: string,
  config: PluginConfig,
  sourceLangCode?: string
): Promise<string> {
  const trimmed = rawText.trim();
  if (!trimmed) return '';

  const { masked, tokens } = protectMarkdownSegments(trimmed);

  // If the entire message is only code/images/URLs, skip the API call!
  const textWithoutPlaceholders = masked.replace(/<<<KEEP_\d+>>>/g, '').trim();
  if (!textWithoutPlaceholders) {
    return trimmed;
  }

  let translatedMasked: string;
  if (config.engine === 'free') {
    translatedMasked = await translateWithFreeGoogle(masked, targetLangCode, sourceLangCode);
  } else if (config.engine === 'deepl') {
    const xml = escapeXmlForDeepL(masked);
    translatedMasked = await translateWithDeepL(xml, targetLangCode, sourceLangCode, config);
  } else if (config.engine === 'gemini') {
    translatedMasked = await translateWithGemini(masked, targetLangCode, config);
  } else {
    translatedMasked = await translateWithOpenAI(masked, targetLangCode, config);
  }

  return restoreMarkdownSegments(translatedMasked, tokens);
}
