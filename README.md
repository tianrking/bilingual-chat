# Bilingual Chat

Real-time bilingual chat translation side pane (`aux_pane`) plugin for **Google Antigravity**.

Two collaborators speaking different languages can work together inside the **exact same Antigravity conversation and shared agent context**:

- **Left (Main Chat)**: Speak and read in your primary language (e.g., Simplified Chinese). Original images and attachments stay untouched.
- **Right (Bilingual Chat Side Pane)**: Mirrors every user message and agent response in a second language (e.g., English, Japanese, Korean, French, German, Spanish, etc.) in near real time.
- **Direct Cross-Language Replies**: Collaborators type directly in the right side pane in their own language and press **Enter** — the message is translated into the main language and sent straight into the same conversation, keeping one unified agent context while both sides read in their native language.
- **Code & Image Safe**: Markdown code blocks, inline code, file paths, and original images (including uploaded screenshots) are preserved verbatim without being corrupted by translation or consuming API quota.

---

## Features

- **Pinned Session Mirroring**: Automatically pins to the conversation where you opened the pane so parallel background conversations never steal focus, with a selector to switch sessions anytime.
- **Flexible Translation Engines**:
  - **Free Built-in (Zero-Config)**: Works out of the box with no API key required for instant testing and daily use.
  - **DeepL API (Free `:fx` / Pro — Best Quality)**: Uses XML `ignore_tags` protection for clean technical Markdown translation.
  - **Google Gemini API**: Configurable model (default `gemini-2.5-flash`).
  - **OpenAI-Compatible API**: Works with OpenAI, DeepSeek, OpenRouter, or local Ollama (`http://localhost:11434/v1`).
- **Smart Local Caching**: Caches translated messages per engine and target language under `${PLUGIN_DATA}` to avoid redundant API calls, and remembers exact collaborator phrasing for outbound replies so there is no round-trip translation drift.
- **View & Send Controls**: Toggle between **Translated** and **Bilingual** views, press **Enter** to send directly (`Shift+Enter` for newline), or optionally preview before sending.

---

## Installation

### From Antigravity Marketplace (once listed)

```bash
agy plugin install bilingual-chat@antigravity-plugins-partners
```

### From GitHub

```bash
agy plugin install https://github.com/tianrking/bilingual-chat
```

### Local Development

```bash
npm install
npm run typecheck
npm run build
agy plugin validate --strict .
npm run install-local
```

---

## Usage

1. Click **`+`** in Antigravity's right side pane and choose **Bilingual Chat** (or ask your agent: *"Open the Bilingual Chat side pane"*).
2. Choose the **Main Chat** language (left) and **Side Pane** language (right) from the top bar.
3. Chat normally on the left; your collaborator reads the live translation on the right and types directly in the bottom composer (**Enter** to translate and send into the same conversation).
4. Optional: Click **⚙** in the top-right corner of the pane to switch to **DeepL API**, **Gemini API**, or an **OpenAI-compatible** endpoint.

---

## Privacy & Security

- All conversation transcripts are read locally from your machine; no third-party telemetry is collected by this plugin.
- API keys are stored locally in `${PLUGIN_DATA}/config.json` with `0600` permissions and are never exposed to the main conversation model.
- Translation requests are sent directly from your local MCP server to whichever translation provider you select.

---

## Author & Contact

- **Author**: [w0x7ce](https://github.com/tianrking)
- **Email**: tian.r.king@gmail.com
- **License**: [MIT](./LICENSE)
