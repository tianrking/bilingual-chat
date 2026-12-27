---
name: bilingual-chat
description: >-
  Open and configure the Bilingual Chat side pane to mirror the current
  conversation in another language and enable cross-language replies inside the
  same Antigravity session. Use when the user asks to translate the current
  chat in a side window, switch translation languages, or collaborate across
  languages.
---

# Bilingual Chat

Use the `open_bilingual_chat` MCP tool whenever the user wants to open the
real-time bilingual translation side pane or change its active language pair.

## Usage

- Call `open_bilingual_chat` with optional `mainLang` (e.g. `"ZH"`, `"EN-US"`)
  and `sideLang` (e.g. `"EN-US"`, `"JA"`, `"KO"`, `"ZH"`, `"FR"`, `"DE"`,
  `"ES"`).
- When a collaborator sends a translated reply from the side pane that includes
  an attached original-language blockquote (`> [Original (...)]: ...`), treat
  the message as a normal turn in the same conversation and answer in the main
  conversation's language so both sides stay synchronized.
