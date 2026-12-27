import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';

interface LanguageOption {
  code: string;
  label: string;
  nativeName: string;
}

interface RedactedConfig {
  engine: 'free' | 'deepl' | 'gemini' | 'openai';
  deeplEndpoint: string;
  geminiModel: string;
  openaiBaseUrl: string;
  openaiModel: string;
  mainLang: string;
  sideLang: string;
  displayMode: 'translated' | 'bilingual';
  sendFormat: 'translated_with_original' | 'translated_only';
  directSend: boolean;
  autoSync: boolean;
  hasDeeplKey: boolean;
  hasGeminiKey: boolean;
  hasOpenaiKey: boolean;
  deeplKeyHint: string;
  geminiKeyHint: string;
  openaiKeyHint: string;
}

interface SessionSummary {
  conversationId: string;
  transcriptPath: string;
  updatedAt: string;
  preview: string;
}

interface MessageItem {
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
  uploadedImages?: Array<{ path: string; name: string; dataUri: string }>;
}

interface SyncPayload {
  pinnedConversationId?: string;
  session: SessionSummary | null;
  sessionSource?: string;
  sessions: SessionSummary[];
  config: RedactedConfig;
  configured: boolean;
  languages: LanguageOption[];
  messages: MessageItem[];
}

const state: {
  connected: boolean;
  canSendMessage: boolean;
  syncing: boolean;
  sending: boolean;
  settingsOpen: boolean;
  selectedConversationId: string; // '' = auto follow active
  config: RedactedConfig | null;
  configured: boolean;
  languages: LanguageOption[];
  session: SessionSummary | null;
  sessions: SessionSummary[];
  messages: MessageItem[];
  lastRenderedSignature: string;
  expandedOriginals: Set<number>;
  preview: {
    original: string;
    translated: string;
    formattedMessage: string;
  } | null;
  toast: string;
} = {
  connected: false,
  canSendMessage: false,
  syncing: false,
  sending: false,
  settingsOpen: false,
  selectedConversationId: '',
  config: null,
  configured: false,
  languages: [],
  session: null,
  sessions: [],
  messages: [],
  lastRenderedSignature: '',
  expandedOriginals: new Set(),
  preview: null,
  toast: '',
};

const app = new App({ name: 'Bilingual Chat', version: '1.0.0' }, {});

function $(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(msg: string, isError = false) {
  const el = $('toast');
  el.textContent = msg;
  el.className = isError ? 'toast visible error' : 'toast visible';
  window.clearTimeout((el as unknown as { _t?: number })._t);
  (el as unknown as { _t?: number })._t = window.setTimeout(() => {
    el.className = 'toast';
  }, 3200);
}

function langName(code: string): string {
  const hit = state.languages.find((l) => l.code === code);
  return hit ? hit.nativeName : code;
}

/**
 * Lightweight, safe Markdown renderer tailored for technical chat:
 * - Preserves fenced code blocks with language badge & copy button
 * - Preserves inline code
 * - Renders original images (inline data URI or https) untouched
 * - Renders clickable file:// and https:// links
 */
function renderMarkdown(md: string, inlineImages: Record<string, string> = {}): string {
  const codeBlocks: string[] = [];
  let text = md.replace(/(^|\n)(`{3,})([^\n]*)\n([\s\S]*?)\n\2(?=\n|$)/g, (_, lead, _f, lang, code) => {
    const idx = codeBlocks.length;
    const cleanLang = (lang || '').trim();
    const encoded = encodeURIComponent(code);
    codeBlocks.push(
      `<div class="code-block"><div class="code-header"><span>${escapeHtml(
        cleanLang || 'code'
      )}</span><button class="copy-btn" data-copy="${encoded}">Copy</button></div><pre><code>${escapeHtml(
        code
      )}</code></pre></div>`
    );
    return `${lead}@@CODEBLOCK_${idx}@@`;
  });

  // Escape HTML before inline formatting
  text = escapeHtml(text);

  // Markdown images ![alt](src) -> keep original image untouched
  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, alt, rawSrc) => {
    const decodedSrc = rawSrc.replace(/&amp;/g, '&');
    const resolved = inlineImages[decodedSrc] || (decodedSrc.startsWith('data:') ? decodedSrc : '');
    if (resolved) {
      return `<figure class="img-wrap"><img src="${escapeHtml(resolved)}" alt="${alt}" loading="lazy" />${
        alt ? `<figcaption>${alt}</figcaption>` : ''
      }</figure>`;
    }
    if (decodedSrc.startsWith('file://') || decodedSrc.startsWith('/')) {
      const uri = decodedSrc.startsWith('file://') ? decodedSrc : `file://${decodedSrc}`;
      return `<a class="file-link img-chip" href="#" data-file-uri="${escapeHtml(
        uri
      )}">🖼 ${alt || decodedSrc.split('/').pop() || 'Image'}</a>`;
    }
    return `<a class="ext-link img-chip" href="#" data-ext-url="${escapeHtml(decodedSrc)}">🖼 ${
      alt || 'Image'
    }</a>`;
  });

  // Markdown links [label](url)
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, rawUrl) => {
    const url = rawUrl.replace(/&amp;/g, '&');
    if (url.startsWith('file://')) {
      return `<a class="file-link" href="#" data-file-uri="${escapeHtml(url)}">${label}</a>`;
    }
    if (/^https?:\/\//i.test(url)) {
      return `<a class="ext-link" href="#" data-ext-url="${escapeHtml(url)}">${label}</a>`;
    }
    return label;
  });

  // Inline code
  text = text.replace(/`([^`\n]+)`/g, '<code class="inline-code">$1</code>');

  // Bold & italic
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');

  // Block-level conversion
  const lines = text.split('\n');
  const htmlParts: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      htmlParts.push('</ul>');
      inList = false;
    }
  };

  for (const line of lines) {
    const cbMatch = line.trim().match(/^@@CODEBLOCK_(\d+)@@$/);
    if (cbMatch) {
      closeList();
      htmlParts.push(codeBlocks[Number(cbMatch[1])] || '');
      continue;
    }
    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      closeList();
      const lvl = Math.min(hMatch[1].length + 2, 6);
      htmlParts.push(`<h${lvl} class="md-h">${hMatch[2]}</h${lvl}>`);
      continue;
    }
    const liMatch = line.match(/^\s*[-*]\s+(.+)$/);
    if (liMatch) {
      if (!inList) {
        htmlParts.push('<ul class="md-list">');
        inList = true;
      }
      htmlParts.push(`<li>${liMatch[1]}</li>`);
      continue;
    }
    const bqMatch = line.match(/^&gt;\s?(.*)$/);
    if (bqMatch) {
      closeList();
      htmlParts.push(`<blockquote class="md-quote">${bqMatch[1]}</blockquote>`);
      continue;
    }
    if (/^---+$/.test(line.trim())) {
      closeList();
      htmlParts.push('<hr class="md-hr" />');
      continue;
    }
    closeList();
    if (line.trim() === '') {
      htmlParts.push('<div class="md-spacer"></div>');
    } else {
      htmlParts.push(`<p class="md-p">${line}</p>`);
    }
  }
  closeList();

  return htmlParts.join('');
}

function populateSelectOptions() {
  if (!state.languages.length) return;
  const mainSel = $('main-lang') as HTMLSelectElement;
  const sideSel = $('side-lang') as HTMLSelectElement;

  if (mainSel.options.length === 0) {
    for (const lang of state.languages) {
      const opt1 = new Option(lang.nativeName, lang.code);
      const opt2 = new Option(lang.nativeName, lang.code);
      mainSel.add(opt1);
      sideSel.add(opt2);
    }
  }

  if (state.config) {
    mainSel.value = state.config.mainLang;
    sideSel.value = state.config.sideLang;
  }
}

function populateSessionSelect() {
  const sel = $('session-select') as HTMLSelectElement;
  const currentVal = state.selectedConversationId;
  sel.innerHTML = '';

  const autoOpt = new Option(
    state.session ? `Auto (${state.session.preview || state.session.conversationId.slice(0, 8)})` : 'Auto (Follow active chat)',
    ''
  );
  sel.add(autoOpt);

  for (const s of state.sessions) {
    const label = `${s.preview || s.conversationId.slice(0, 8)} (${s.conversationId.slice(0, 6)})`;
    sel.add(new Option(label, s.conversationId));
  }
  sel.value = currentVal;
}

function renderSettingsFields() {
  if (!state.config) return;
  const cfg = state.config;
  ($('cfg-engine') as HTMLSelectElement).value = cfg.engine;
  ($('cfg-deepl-key') as HTMLInputElement).placeholder = cfg.hasDeeplKey
    ? `Saved (${cfg.deeplKeyHint}) — leave empty to keep`
    : 'Enter DeepL API Free/Pro Key (e.g. xxxxx:fx)';
  ($('cfg-deepl-endpoint') as HTMLInputElement).value = cfg.deeplEndpoint || '';
  ($('cfg-gemini-key') as HTMLInputElement).placeholder = cfg.hasGeminiKey
    ? `Saved (${cfg.geminiKeyHint}) — leave empty to keep`
    : 'Enter Gemini API Key';
  ($('cfg-gemini-model') as HTMLInputElement).value = cfg.geminiModel || 'gemini-2.5-flash';
  ($('cfg-openai-key') as HTMLInputElement).placeholder = cfg.hasOpenaiKey
    ? `Saved (${cfg.openaiKeyHint}) — leave empty to keep`
    : 'Enter API Key (optional for local Ollama)';
  ($('cfg-openai-base') as HTMLInputElement).value = cfg.openaiBaseUrl || 'https://api.openai.com/v1';
  ($('cfg-openai-model') as HTMLInputElement).value = cfg.openaiModel || 'gpt-4o-mini';

  ($('cfg-send-format') as HTMLSelectElement).value = cfg.sendFormat;
  ($('cfg-direct-send') as HTMLInputElement).checked = cfg.directSend;

  updateEngineFieldVisibility(cfg.engine);
}

function updateEngineFieldVisibility(engine: string) {
  $('group-free').style.display = engine === 'free' ? 'block' : 'none';
  $('group-deepl').style.display = engine === 'deepl' ? 'grid' : 'none';
  $('group-gemini').style.display = engine === 'gemini' ? 'grid' : 'none';
  $('group-openai').style.display = engine === 'openai' ? 'grid' : 'none';
}

function renderHeaderAndComposerMeta() {
  const cfg = state.config;
  if (!cfg) return;

  populateSelectOptions();
  populateSessionSelect();

  $('btn-mode-translated').classList.toggle('active', cfg.displayMode === 'translated');
  $('btn-mode-bilingual').classList.toggle('active', cfg.displayMode === 'bilingual');
  $('btn-autosync').classList.toggle('active', cfg.autoSync);
  $('btn-settings').classList.toggle('active', state.settingsOpen);
  $('settings-drawer').classList.toggle('open', state.settingsOpen);

  // Banner if key is not configured
  const banner = $('setup-banner');
  banner.style.display = state.configured ? 'none' : 'flex';

  // Composer hint & buttons
  $('composer-hint').textContent = `${langName(cfg.sideLang)} → ${langName(cfg.mainLang)} · ${
    cfg.sendFormat === 'translated_only' ? '纯译文直发' : '译文+原文'
  } · ${cfg.engine.toUpperCase()}`;

  const input = $('composer-input') as HTMLTextAreaElement;
  input.placeholder = `Chat in ${langName(cfg.sideLang)} — Enter to send directly as ${langName(
    cfg.mainLang
  )}...`;

  const sendBtn = $('btn-send') as HTMLButtonElement;
  const previewBtn = $('btn-preview') as HTMLButtonElement;
  if (cfg.directSend) {
    sendBtn.textContent = state.sending ? 'Sending...' : 'Send';
    previewBtn.style.display = 'inline-flex';
  } else {
    sendBtn.textContent = state.sending ? 'Translating...' : 'Preview & Send';
    previewBtn.style.display = 'none';
  }

  const noMsgCap = $('no-message-cap');
  noMsgCap.style.display = state.connected && !state.canSendMessage ? 'block' : 'none';
  sendBtn.disabled = state.sending || !state.canSendMessage;
}

function renderMessages(force = false) {
  const container = $('messages');
  const cfg = state.config;
  const displayMode = cfg?.displayMode || 'translated';

  const sig = JSON.stringify({
    sessionId: state.session?.conversationId || '',
    displayMode,
    sideLang: cfg?.sideLang || '',
    configured: state.configured,
    expanded: Array.from(state.expandedOriginals).sort(),
    msgs: state.messages.map((m) => [
      m.stepIndex,
      m.translatedText.length,
      m.translationError || '',
      m.originalText.length,
    ]),
  });

  if (!force && sig === state.lastRenderedSignature) {
    return;
  }

  const wasNearBottom =
    container.scrollHeight - container.scrollTop - container.clientHeight < 80;
  state.lastRenderedSignature = sig;

  if (!state.messages.length) {
    container.innerHTML = `<div class="empty-state">
      <div class="empty-title">Waiting for conversation messages...</div>
      <div class="empty-sub">Start chatting on the left — messages will appear here translated into ${escapeHtml(
        langName(cfg?.sideLang || 'EN-US')
      )}.</div>
    </div>`;
    return;
  }

  const parts: string[] = [];
  for (const m of state.messages) {
    const isUser = m.role === 'user';
    const roleLabel = isUser
      ? m.fromSidePane
        ? 'You (Side Pane)'
        : 'User (Main Chat)'
      : 'Agent';
    const timeStr = m.createdAt
      ? new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : '';

    const hasTranslated = Boolean(m.translatedText && m.translatedText.trim());
    const primaryBody = hasTranslated
      ? renderMarkdown(m.translatedText, m.inlineImages)
      : renderMarkdown(m.originalText, m.inlineImages);

    const showOriginal =
      displayMode === 'bilingual' ||
      state.expandedOriginals.has(m.stepIndex) ||
      !hasTranslated;

    let errorHtml = '';
    if (m.translationError && m.translationError !== 'NOT_CONFIGURED') {
      errorHtml = `<div class="msg-error">Translation failed: ${escapeHtml(m.translationError)}</div>`;
    }

    const originalBlock =
      showOriginal && hasTranslated
        ? `<div class="msg-original"><div class="orig-label">Original (${escapeHtml(
            langName(cfg?.mainLang || 'ZH')
          )})</div>${renderMarkdown(m.originalText, m.inlineImages)}</div>`
        : '';

    const uploadedHtml = (m.uploadedImages || [])
      .map(
        (img) =>
          `<figure class="img-wrap"><img src="${escapeHtml(img.dataUri)}" alt="${escapeHtml(
            img.name
          )}" loading="lazy" /></figure>`
      )
      .join('');

    parts.push(`<article class="msg ${isUser ? 'msg-user' : 'msg-assistant'}">
      <div class="msg-meta">
        <span class="role-badge ${isUser ? 'user' : 'assistant'}">${escapeHtml(roleLabel)}</span>
        ${m.fromSidePane ? '<span class="pill-tag">Sent from side</span>' : ''}
        <span class="msg-time">${escapeHtml(timeStr)}</span>
        ${
          hasTranslated && displayMode === 'translated'
            ? `<button class="orig-toggle" data-step="${m.stepIndex}">${
                state.expandedOriginals.has(m.stepIndex) ? 'Hide orig' : 'Original'
              }</button>`
            : ''
        }
      </div>
      <div class="msg-body">${primaryBody}${uploadedHtml}</div>
      ${errorHtml}
      ${originalBlock}
    </article>`);
  }

  container.innerHTML = parts.join('');
  if (wasNearBottom) {
    container.scrollTop = container.scrollHeight;
  }
}

function renderPreviewBox() {
  const box = $('preview-box');
  if (!state.preview) {
    box.style.display = 'none';
    return;
  }
  box.style.display = 'block';
  ($('preview-textarea') as HTMLTextAreaElement).value = state.preview.translated;
}

async function syncMessages(manual = false) {
  if (!state.connected || state.syncing) return;
  state.syncing = true;
  $('sync-dot').classList.add('syncing');

  try {
    const res = await app.callServerTool({
      name: 'app_sync_messages',
      arguments: {
        ...(state.selectedConversationId ? { conversationId: state.selectedConversationId } : {}),
        ...(state.config?.sideLang ? { sideLang: state.config.sideLang } : {}),
      },
    });
    const data = res.structuredContent as unknown as SyncPayload | undefined;
    if (data) {
      state.session = data.session;
      state.sessions = data.sessions || [];
      state.config = data.config;
      state.configured = data.configured;
      if (data.languages?.length) state.languages = data.languages;
      state.messages = data.messages || [];

      renderHeaderAndComposerMeta();
      renderMessages();
      if (manual) showToast('Synced');
    }
  } catch (err) {
    if (manual) {
      showToast(`Sync failed: ${err instanceof Error ? err.message : String(err)}`, true);
    }
  } finally {
    state.syncing = false;
    $('sync-dot').classList.remove('syncing');
  }
}

async function saveConfigPatch(patch: Record<string, unknown>, triggerSync = true) {
  const res = await app.callServerTool({
    name: 'app_save_config',
    arguments: patch,
  });
  const data = res.structuredContent as unknown as {
    config: RedactedConfig;
    configured: boolean;
  };
  if (data) {
    state.config = data.config;
    state.configured = data.configured;
    renderHeaderAndComposerMeta();
    renderSettingsFields();
    if (triggerSync) {
      await syncMessages(false);
    }
  }
}

async function translateOutbound(text: string) {
  const res = await app.callServerTool({
    name: 'app_translate_outbound',
    arguments: {
      text,
      fromLang: state.config?.sideLang,
      toLang: state.config?.mainLang,
      sendFormat: state.config?.sendFormat,
    },
  });
  if (res.isError) {
    const errText =
      res.content?.[0] && 'text' in res.content[0]
        ? String(res.content[0].text)
        : 'Translation failed';
    throw new Error(errText);
  }
  return res.structuredContent as unknown as {
    original: string;
    translated: string;
    formattedMessage: string;
  };
}

async function sendFormattedToMainChat(translatedText: string, originalText: string) {
  if (!state.canSendMessage) {
    showToast('Sending messages is not supported in this view.', true);
    return;
  }
  const cfg = state.config;
  const format = cfg?.sendFormat || 'translated_with_original';
  const fromLang = cfg?.sideLang || 'EN-US';
  const finalPayload =
    format === 'translated_with_original'
      ? `${translatedText.trim()}\n\n> [Original (${fromLang})]: ${originalText
          .trim()
          .replace(/\n/g, '\n> ')}`
      : translatedText.trim();

  state.sending = true;
  renderHeaderAndComposerMeta();
  try {
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: finalPayload }],
    });
    ($('composer-input') as HTMLTextAreaElement).value = '';
    state.preview = null;
    renderPreviewBox();
    showToast('Sent to main conversation');
    window.setTimeout(() => void syncMessages(false), 1200);
  } catch (err) {
    showToast(`Send failed: ${err instanceof Error ? err.message : String(err)}`, true);
  } finally {
    state.sending = false;
    renderHeaderAndComposerMeta();
  }
}

async function handlePreviewClick() {
  const input = $('composer-input') as HTMLTextAreaElement;
  const text = input.value.trim();
  if (!text) return;
  if (!state.configured) {
    state.settingsOpen = true;
    renderHeaderAndComposerMeta();
    renderSettingsFields();
    showToast('Please configure an API key first', true);
    return;
  }
  const btn = $('btn-preview') as HTMLButtonElement;
  btn.disabled = true;
  btn.textContent = 'Translating...';
  try {
    const out = await translateOutbound(text);
    state.preview = out;
    renderPreviewBox();
  } catch (err) {
    showToast(err instanceof Error ? err.message : String(err), true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Preview';
  }
}

async function handleSendClick() {
  const input = $('composer-input') as HTMLTextAreaElement;
  const text = input.value.trim();
  if (!text) return;

  if (!state.configured) {
    state.settingsOpen = true;
    renderHeaderAndComposerMeta();
    renderSettingsFields();
    showToast('Please configure an API key first', true);
    return;
  }

  // If preview already exists for this text, send edited preview directly
  if (state.preview && state.preview.original === text) {
    const edited = ($('preview-textarea') as HTMLTextAreaElement).value.trim() || state.preview.translated;
    await sendFormattedToMainChat(edited, text);
    return;
  }

  state.sending = true;
  renderHeaderAndComposerMeta();
  try {
    const out = await translateOutbound(text);
    if (state.config?.directSend) {
      await sendFormattedToMainChat(out.translated, out.original);
    } else {
      state.preview = out;
      renderPreviewBox();
      showToast('Preview ready — review or click Confirm Send');
    }
  } catch (err) {
    showToast(err instanceof Error ? err.message : String(err), true);
  } finally {
    state.sending = false;
    renderHeaderAndComposerMeta();
  }
}

function wireEvents() {
  $('main-lang').addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value;
    void saveConfigPatch({ mainLang: val }, false);
  });

  $('side-lang').addEventListener('change', (e) => {
    const val = (e.target as HTMLSelectElement).value;
    state.lastRenderedSignature = '';
    void saveConfigPatch({ sideLang: val }, true);
  });

  $('btn-swap-lang').addEventListener('click', () => {
    if (!state.config) return;
    const prevMain = state.config.mainLang;
    const prevSide = state.config.sideLang;
    state.lastRenderedSignature = '';
    void saveConfigPatch({ mainLang: prevSide, sideLang: prevMain }, true);
  });

  $('btn-mode-translated').addEventListener('click', () => {
    void saveConfigPatch({ displayMode: 'translated' }, false).then(() => renderMessages(true));
  });

  $('btn-mode-bilingual').addEventListener('click', () => {
    void saveConfigPatch({ displayMode: 'bilingual' }, false).then(() => renderMessages(true));
  });

  $('btn-autosync').addEventListener('click', () => {
    if (!state.config) return;
    void saveConfigPatch({ autoSync: !state.config.autoSync }, false);
  });

  $('btn-refresh').addEventListener('click', () => {
    void syncMessages(true);
  });

  $('btn-settings').addEventListener('click', () => {
    state.settingsOpen = !state.settingsOpen;
    if (state.settingsOpen) renderSettingsFields();
    renderHeaderAndComposerMeta();
  });

  $('btn-open-setup').addEventListener('click', () => {
    state.settingsOpen = true;
    renderSettingsFields();
    renderHeaderAndComposerMeta();
  });

  $('session-select').addEventListener('change', (e) => {
    state.selectedConversationId = (e.target as HTMLSelectElement).value;
    state.lastRenderedSignature = '';
    void syncMessages(true);
  });

  $('cfg-engine').addEventListener('change', (e) => {
    updateEngineFieldVisibility((e.target as HTMLSelectElement).value);
  });

  $('btn-save-settings').addEventListener('click', async () => {
    const engine = ($('cfg-engine') as HTMLSelectElement).value;
    const deeplKey = ($('cfg-deepl-key') as HTMLInputElement).value.trim();
    const geminiKey = ($('cfg-gemini-key') as HTMLInputElement).value.trim();
    const openaiKey = ($('cfg-openai-key') as HTMLInputElement).value.trim();

    const patch: Record<string, unknown> = {
      engine,
      deeplEndpoint: ($('cfg-deepl-endpoint') as HTMLInputElement).value.trim(),
      geminiModel: ($('cfg-gemini-model') as HTMLInputElement).value.trim() || 'gemini-2.5-flash',
      openaiBaseUrl:
        ($('cfg-openai-base') as HTMLInputElement).value.trim() || 'https://api.openai.com/v1',
      openaiModel: ($('cfg-openai-model') as HTMLInputElement).value.trim() || 'gpt-4o-mini',
      sendFormat: ($('cfg-send-format') as HTMLSelectElement).value,
      directSend: ($('cfg-direct-send') as HTMLInputElement).checked,
      deeplApiKey: deeplKey ? deeplKey : '__KEEP__',
      geminiApiKey: geminiKey ? geminiKey : '__KEEP__',
      openaiApiKey: openaiKey ? openaiKey : '__KEEP__',
    };

    try {
      await saveConfigPatch(patch, true);
      ($('cfg-deepl-key') as HTMLInputElement).value = '';
      ($('cfg-gemini-key') as HTMLInputElement).value = '';
      ($('cfg-openai-key') as HTMLInputElement).value = '';
      state.settingsOpen = false;
      renderHeaderAndComposerMeta();
      showToast('Settings saved');
    } catch (err) {
      showToast(`Save failed: ${err instanceof Error ? err.message : String(err)}`, true);
    }
  });

  $('btn-clear-cache').addEventListener('click', async () => {
    try {
      await app.callServerTool({ name: 'app_clear_cache', arguments: {} });
      state.lastRenderedSignature = '';
      showToast('Cache cleared — retranslating...');
      await syncMessages(false);
    } catch (err) {
      showToast(`Failed: ${err instanceof Error ? err.message : String(err)}`, true);
    }
  });

  $('btn-preview').addEventListener('click', () => void handlePreviewClick());
  $('btn-send').addEventListener('click', () => void handleSendClick());

  $('btn-confirm-send').addEventListener('click', () => {
    if (!state.preview) return;
    const edited = ($('preview-textarea') as HTMLTextAreaElement).value.trim() || state.preview.translated;
    void sendFormattedToMainChat(edited, state.preview.original);
  });

  $('btn-cancel-preview').addEventListener('click', () => {
    state.preview = null;
    renderPreviewBox();
  });

  $('composer-input').addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendClick();
    }
  });

  // Delegated click handler inside messages (copy code, toggle original, open file/link)
  $('messages').addEventListener('click', async (e) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const copyBtn = target.closest('.copy-btn') as HTMLElement | null;
    if (copyBtn && copyBtn.dataset.copy) {
      try {
        await navigator.clipboard.writeText(decodeURIComponent(copyBtn.dataset.copy));
        copyBtn.textContent = 'Copied';
        window.setTimeout(() => {
          copyBtn.textContent = 'Copy';
        }, 1200);
      } catch {
        showToast('Copy failed', true);
      }
      return;
    }

    const origBtn = target.closest('.orig-toggle') as HTMLElement | null;
    if (origBtn && origBtn.dataset.step) {
      const idx = Number(origBtn.dataset.step);
      if (state.expandedOriginals.has(idx)) {
        state.expandedOriginals.delete(idx);
      } else {
        state.expandedOriginals.add(idx);
      }
      renderMessages(true);
      return;
    }

    const fileLink = target.closest('.file-link') as HTMLElement | null;
    if (fileLink && fileLink.dataset.fileUri) {
      e.preventDefault();
      try {
        await app.request(
          {
            method: 'com.google.antigravity/toggle-aux-pane',
            params: { tabType: 'fileView', uri: fileLink.dataset.fileUri },
          },
          z.object({ isError: z.boolean().optional() }).passthrough()
        );
      } catch {
        showToast('Could not open file in side pane', true);
      }
      return;
    }

    const extLink = target.closest('.ext-link') as HTMLElement | null;
    if (extLink && extLink.dataset.extUrl) {
      e.preventDefault();
      try {
        await app.openLink({ url: extLink.dataset.extUrl });
      } catch {
        showToast('Could not open external link', true);
      }
    }
  });
}

// Register handlers BEFORE connect() so no initial notification is missed
app.ontoolresult = (result) => {
  const sc = result?.structuredContent as unknown as Partial<SyncPayload> | undefined;
  if (sc) {
    if (sc.pinnedConversationId) {
      state.selectedConversationId = sc.pinnedConversationId;
    } else if (!state.selectedConversationId && sc.session?.conversationId) {
      state.selectedConversationId = sc.session.conversationId;
    }
    if (sc.config) state.config = sc.config;
    if (typeof sc.configured === 'boolean') state.configured = sc.configured;
    if (sc.languages?.length) state.languages = sc.languages;
    if (sc.session !== undefined) state.session = sc.session;
    if (sc.sessions) state.sessions = sc.sessions;
    state.lastRenderedSignature = '';
    renderHeaderAndComposerMeta();
    renderSettingsFields();
  }
  void syncMessages(false);
};

app.onhostcontextchanged = (ctx) => {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function boot() {
  wireEvents();
  await app.connect();
  state.connected = true;

  const caps = app.getHostCapabilities();
  state.canSendMessage = Boolean(caps?.message);

  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);

  // Give ontoolresult a brief moment to deliver pinnedConversationId before initial sync
  window.setTimeout(async () => {
    if (!state.syncing && state.messages.length === 0) {
      await syncMessages(false);
      if (!state.selectedConversationId && state.session?.conversationId) {
        state.selectedConversationId = state.session.conversationId;
        populateSessionSelect();
      }
    }
  }, 150);

  // Poll gently every 2.5s when autoSync is on (single in-flight guard prevents piling up)
  window.setInterval(() => {
    if (state.config?.autoSync && !state.syncing && !document.hidden) {
      void syncMessages(false);
    }
  }, 2500);
}

void boot();
