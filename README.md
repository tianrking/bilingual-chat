<div align="center">

<img src="./assets/logo.svg" width="96" height="96" alt="Bilingual Chat Logo" />

# Bilingual Chat

**Real-time bilingual chat translation side pane (`aux_pane`) for Google Antigravity**

*One conversation. One shared Agent context. Two native languages side by side.*

[![Version](https://img.shields.io/badge/version-1.0.0-2563eb?style=flat-square)](https://github.com/tianrking/bilingual-chat/releases/tag/v1.0.0)
[![Platform](https://img.shields.io/badge/Google%20Antigravity-MCP%20App-10b981?style=flat-square)](https://antigravity.google/docs/plugins)
[![Validation](https://img.shields.io/badge/agy%20validate--strict-passing-16a34a?style=flat-square)](https://antigravity.google/docs/build-plugins)
[![License: MIT](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](./LICENSE)

**English** · [简体中文](./README.zh-CN.md)

</div>

---

<p align="center">
  <img src="./assets/demo-preview.png" alt="Bilingual Chat Side-by-Side Demo in Google Antigravity" width="100%" />
</p>

---

## Why Bilingual Chat?

Cross-language pair programming, distributed code reviews, and international project onboarding with an AI coding agent usually break down into awkward copy-pasting:

| Workflow | Traditional Copy & Paste | With **Bilingual Chat** |
| :--- | :--- | :--- |
| **Shared Context** | Teammates open separate chats and lose shared agent memory | **One single conversation & Agent context**, mirrored live in two languages |
| **Code & Formatting** | Translators mangle variable names, SQL/TS code blocks, and file paths | **Code blocks, inline code, and URLs are locked & preserved verbatim** |
| **Screenshots & Images** | OCR / screenshot translation is slow, noisy, and unnecessary for error logs | **Original images & uploaded screenshots pass through untouched** |
| **Cross-Language Replies** | Switch apps, translate reply, paste back, risk losing intent | **Type in your native language in the side pane → press Enter → lands cleanly in the main chat** |
| **Setup Friction** | Requires complex proxies or external browser extensions | **Native Antigravity MCP App (`aux_pane`)**, works out of the box with zero API key required |

### Product Positioning

**Bilingual Chat** is intentionally focused on **text-first, same-session bilingual collaboration**:
- **Developer A (Left — Main Chat)** chats naturally in their native language (e.g., Simplified Chinese) and sees a completely clean, native-language conversation with the Agent.
- **Developer B (Right — Bilingual Chat Side Pane)** watches the exact same session translated live into their native language (e.g., English, Japanese, Korean) and replies directly from the bottom composer back into the same Agent turn.
- **Images stay original, code stays untouched** — zero clutter, zero wasted translation quota.

---

## How It Works

<p align="center">
  <img src="./assets/architecture.svg" alt="Bilingual Chat Architecture" width="100%" />
</p>

1. **Lifecycle Session Tracking (`scripts/track-session.mjs`)**: Lightweight hooks (`SessionStart`, `PreInvocation`, `PostInvocation`, `Stop`) record the active `conversationId` and transcript path locally under `${PLUGIN_DATA}`. When opened, the side pane **pins** to the current conversation so parallel background sessions never steal focus.
2. **Noise-Free Transcript Mirroring**: The local stdio MCP server (`dist/server.mjs`) reads `transcript.jsonl` (and automatically hydrates truncated entries from `transcript_full.jsonl`), filtering out internal tool logs and keeping only human messages, Agent replies, and original uploaded screenshots.
3. **Code-Safe Translation Guard**: Before calling any translation engine, Markdown fenced code blocks, inline code, `file://` links, and Markdown images are masked into opaque placeholders (DeepL native XML `ignore_tags` or `[[K0]]` tokens) — ensuring 100% syntax integrity and saving API character quota.
4. **Zero-Drift Reverse Cache**: When a collaborator sends an English message from the right pane, it is translated into clean Chinese for the main chat via `app.sendMessage()`, and the exact original English phrasing is pre-seeded into the local hash cache so the side pane displays the collaborator's own words without round-trip translation drift.

---

## Key Features

- **Real-Time Dual-Language Mirroring**: Auto-syncs every 2.5s (toggleable) with smart local hash caching so already-translated messages never re-hit the API.
- **Direct Cross-Language Composer**: Press **Enter** to translate and send directly into the active main chat (`Shift + Enter` for newline), or click **Preview** to edit the translation before sending.
- **Clean Main Chat by Default**: Outbound messages arrive as pure main-language text (with an optional setting to append the original quote if desired).
- **12 Supported Languages**: Simplified Chinese (`ZH`), Traditional Chinese (`ZH-HANT`), English US (`EN-US`), English UK (`EN-GB`), Japanese (`JA`), Korean (`KO`), French (`FR`), German (`DE`), Spanish (`ES`), Portuguese (`PT-BR`), Russian (`RU`), and Italian (`IT`).
- **Two View Modes**: Switch anytime between **Translated** (clean reading, with a per-message `Original` toggle) and **Bilingual** (side-by-side original + translated under every message).
- **Native Theme & File Integration**: Automatically adapts to Antigravity's Light/Dark theme CSS tokens; clicking `file://` links opens workspace files directly in Antigravity's side pane.

---

## Translation Engines

Switch engines anytime from the **⚙ Settings** drawer inside the side pane:

| Engine | API Key Required? | Best For | Notes |
| :--- | :---: | :--- | :--- |
| **Free Built-in** *(Default)* | No | Instant zero-config onboarding & daily chat | Works immediately after install with paragraph chunking & code protection |
| **DeepL API (Free / Pro)** | Yes | Highest translation quality & natural technical phrasing | Auto-detects Free (`:fx`, 500k chars/month free) vs Pro endpoint; uses XML `ignore_tags` |
| **Google Gemini API** | Yes | Context-aware technical translation | Configurable model (default: `gemini-2.5-flash`) |
| **OpenAI-Compatible** | Optional | Custom LLMs, DeepSeek, OpenRouter, or **100% offline Ollama** | Configure any Base URL (e.g., `http://localhost:11434/v1`) and model |

---

## Quick Start

### 1. Install the Plugin

**From GitHub (available now):**
```bash
agy plugin install https://github.com/tianrking/bilingual-chat
```

**From Antigravity Marketplace (once listed):**
```bash
agy plugin install bilingual-chat@antigravity-plugins-partners
```

### 2. Open the Side Pane

- Click **`+`** in Antigravity's right auxiliary pane and select **Bilingual Chat**, **or**
- Ask your agent directly: *"Open the Bilingual Chat side pane and translate this conversation to English"*.

### 3. Collaborate in Real Time

1. **Pick languages** in the top bar (e.g., Main Chat: `简体中文` ⇄ Side Pane: `English (US)`).
2. **Chat normally on the left** — messages, code blocks, and screenshots mirror to the right automatically.
3. **Reply from the right** — your teammate types in English at the bottom and presses **Enter**; the translated Chinese message enters the exact same conversation and continues with the shared Agent.
4. *(Optional)* Click **⚙** to add your **DeepL**, **Gemini**, or **OpenAI / Ollama** credentials, toggle **Preview before sending**, or clear the translation cache.

---

## Local Development

The repository ships pre-built zero-dependency bundles (`dist/server.mjs` and `dist/app.html`) so users can install directly from GitHub without running `npm install`.

To modify and rebuild locally:

```bash
git clone https://github.com/tianrking/bilingual-chat.git
cd bilingual-chat

npm install
npm run typecheck          # TypeScript strict check
npm run build              # Bundle MCP server + single-file MCP App HTML
agy plugin validate --strict .
npm run install-local      # Build & sync to ~/.gemini/config/plugins/bilingual-chat
```

### Project Structure

```text
bilingual-chat/
├── plugin.json                 # Antigravity plugin manifest (v1.0.0)
├── mcp_config.json             # Local stdio MCP server registration
├── hooks.json                  # Lifecycle hooks for active session tracking
├── assets/
│   ├── logo.svg                # 1:1 plugin icon
│   ├── demo-preview.png        # Side-by-side collaboration screenshot
│   └── architecture.svg        # System & data-flow diagram
├── scripts/
│   ├── track-session.mjs       # 0755 executable hook script
│   └── build.mjs               # esbuild single-file bundler
├── skills/bilingual-chat/
│   └── SKILL.md                # Agent skill for opening/controlling the pane
├── src/
│   ├── server/                 # MCP server, transcript parser, storage & engines
│   └── app/                    # Side-pane MCP App UI (HTML/CSS/TS)
└── dist/                       # Pre-built runtime artifacts (zero runtime deps)
```

---

## Privacy & Security

- **Local-First Architecture**: Conversation transcripts are read exclusively from local disk; this plugin collects **zero telemetry** and runs no intermediary relay server.
- **Scoped Data Flow**: Only text messages from the conversation you explicitly open in the side pane are sent directly from your local machine to your chosen translation provider.
- **Credential Isolation**: API keys are persisted locally in `${PLUGIN_DATA}/config.json` with `0600` file permissions and are never exposed to the main conversation model.
- **Transparent Behavior**: No silent host modifications, no hidden tool auto-approvals, and no remote instruction overrides.

---

## Author & Support

- **Author**: [w0x7ce](https://github.com/tianrking)
- **Email**: [tian.r.king@gmail.com](mailto:tian.r.king@gmail.com)
- **Bug Reports & Feature Requests**: [GitHub Issues](https://github.com/tianrking/bilingual-chat/issues)
- **License**: [MIT](./LICENSE)
