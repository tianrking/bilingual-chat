<div align="center">

<img src="./assets/logo.svg" width="96" height="96" alt="Bilingual Chat Logo" />

# Bilingual Chat（双语实时协作侧边栏）

**专为 Google Antigravity 打造的实时双语对话翻译侧边栏插件（MCP App `aux_pane`）**

*同一个会话 · 同一个 Agent 上下文 · 两种母语无缝并排协作*

[![Version](https://img.shields.io/badge/version-1.0.0-2563eb?style=flat-square)](https://github.com/tianrking/bilingual-chat/releases/tag/v1.0.0)
[![Platform](https://img.shields.io/badge/Google%20Antigravity-MCP%20App-10b981?style=flat-square)](https://antigravity.google/docs/plugins)
[![Validation](https://img.shields.io/badge/agy%20validate--strict-passing-16a34a?style=flat-square)](https://antigravity.google/docs/build-plugins)
[![License: MIT](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](./LICENSE)

[English](./README.md) · **简体中文**

</div>

---

<p align="center">
  <img src="./assets/demo-preview.png" alt="Bilingual Chat 双栏同会话实时翻译协作界面预览" width="100%" />
</p>

---

## 为什么做 Bilingual Chat？（痛点与产品定位）

在跨国团队结对编程、外语项目协作或与海外同事一起用 AI Agent 排查 Bug 时，传统方式存在明显割裂：

| 对比维度 | 传统复制粘贴翻译 | 使用 **Bilingual Chat** |
| :--- | :--- | :--- |
| **共享上下文** | 各自开会话，Agent 上下文割裂，无法对齐进展 | **始终共享同一个会话与同一个 Agent 上下文**，左右双语实时同步 |
| **代码与格式** | 普通翻译软件极易把变量名、SQL/TS 代码和路径翻乱 | **代码块、行内代码、URL 自动加锁保护**，100% 原样保留 |
| **截图与图片** | 强行 OCR 既慢又乱，报错截图本来就不需要翻 | **图片与上传截图直接原图透传展示**，绝不画蛇添足 |
| **跨语种插话** | 切软件翻译再粘贴回来，频繁打断节奏 | **右侧外语同事打字直接按 Enter**，自动翻译成纯中文直发回左侧主会话 |
| **使用门槛** | 需要装浏览器脚本、搭代理或折腾复杂配置 | **原生 Antigravity 侧边栏插件**，内置免 Key 模式，安装即用 |

### 清晰的产品定位

**Bilingual Chat** 专注于 **「纯文字实时双语同会话协作」**：
- **左侧（主对话窗口）**：中文开发者正常用中文跟 Agent 聊代码、发报错截图，主窗口全程保持**纯净、地道的中文体验**。
- **右侧（Bilingual Chat 侧边栏）**：外语同事实时看到同一对话的英文（或日/韩/法/德等 12 种语言）镜像翻译，并能直接在底部用自己的母语打字回车，自动翻译回主语言无缝接入当前 Agent 对话。
- **代码零破坏、图片原图展示、本地哈希缓存不浪费额度**。

---

## 工作原理与技术架构

<p align="center">
  <img src="./assets/architecture.svg" alt="Bilingual Chat 技术架构与双向数据流图" width="100%" />
</p>

1. **会话精准锁定（防多标签页抢焦）**：通过轻量 Hook（`scripts/track-session.mjs`）监听会话生命周期并在本地 `${PLUGIN_DATA}` 记录活跃会话；打开侧边栏时自动**钉住当前会话 ID**，后台同时运行多个任务也不会把视图抢走（顶部下拉框随时支持手动切换其他会话）。
2. **纯净对话流解析**：本地 stdio MCP Server（`dist/server.mjs`）直接读取当前会话的 `transcript.jsonl` / `transcript_full.jsonl`，自动过滤底层工具调用噪声，只同步真实的用户消息、Agent 回复与用户上传的原图截图。
3. **代码块与原图保护机制**：发送翻译请求前，自动将 Markdown 代码块、行内代码、`file://` 链接和图片抽取为占位符（DeepL 模式使用官方 XML `ignore_tags`，其他引擎使用 `[[K0]]` 占位符），既保证代码一字不改，又节省大量翻译字符额度。
4. **零回译漂移缓存**：右侧同事用英文输入 `tell me how to use` → 翻译成纯中文 `告诉我如何使用` 发到左侧主会话时，后端会同步把这条反向映射预写入本地缓存，右侧同步回来时直接展示同事亲手写的原汁原味英文，彻底消除二次机翻变形。

---

## 核心功能亮点

- **开箱即用，支持 4 种翻译引擎**：默认免 Key 免费模式即可立刻体验；随时在 **⚙ 设置** 中切换为 **DeepL API（最推荐，Free 版每月 50 万字符免费）**、**Google Gemini API** 或 **OpenAI 兼容接口（含本地 Ollama 完全离线翻译）**。
- **像微信一样直接聊天**：右侧输入框按 **Enter** 直接翻译并发送进主会话，`Shift + Enter` 换行；也可点击 **Preview** 先预览微调译文再发。
- **译文 / 双语视图一键切换**：顶栏支持 **Translated（纯译文，每条消息右上角带 `Original` 可随时展开看原文）** 和 **Bilingual（双语对照）** 两种模式。
- **支持 12 种常用语言互译**：简体中文、繁體中文、English (US)、English (UK)、日本語、한국어、Français、Deutsch、Español、Português、Русский、Italiano。
- **深度融入 Antigravity 原生体验**：自动跟随宿主亮色 / 暗色主题；点击消息里的 `file://` 文件链接可直接唤起 Antigravity 侧边栏打开项目源码文件。

---

## 支持的翻译引擎对比

| 引擎 | 需要 API Key？ | 适用场景 | 说明 |
| :--- | :---: | :--- | :--- |
| **Free Built-in** *（默认）* | 不需要 | 零配置开箱即用、快速试用 | 安装后无需任何配置立即可用，支持长文分段与代码块保护 |
| **DeepL API (Free / Pro)** | 需要 | **日常主力推荐，译文最自然稳定** | 自动识别 Free（`:fx` 结尾，每月免费 50 万字）与 Pro 端点，原生 XML `ignore_tags` 护码 |
| **Google Gemini API** | 需要 | 技术上下文理解更强 | 可自定义模型（默认 `gemini-2.5-flash`） |
| **OpenAI 兼容接口** | 可选 | DeepSeek / OpenRouter / **本地 Ollama 离线** | 可自定义任意 Base URL（如 `http://localhost:11434/v1`）与模型名 |

---

## 快速上手指南

### 第 1 步：安装插件

**通过 GitHub 仓库直接安装（立即可用）：**
```bash
agy plugin install https://github.com/tianrking/bilingual-chat
```

**通过 Antigravity 官方插件市场安装（审核上架后）：**
```bash
agy plugin install bilingual-chat@antigravity-plugins-partners
```

### 第 2 步：打开右侧双语侧边栏

- 在 Antigravity 右侧边栏点击 **`+`** 按钮，选择 **Bilingual Chat**；
- 或者直接对 Agent 说：**“打开双语翻译侧边栏”**。

### 第 3 步：开始双语同会话协作

1. **选择语言对**：在面板顶部选择左侧主会话语言（如 `简体中文`）与右侧展示语言（如 `English (US)`），点 `⇄` 可一键互换。
2. **左侧正常对话**：你在左边用中文与 Agent 聊代码、发截图，右侧每 2.5 秒自动增量同步译文与原图。
3. **右侧直接发言**：外语同事直接在右侧最底部输入英文并按 **Enter**，插件会自动翻成干净的中文发进左侧同一个会话，Agent 在同一上下文中继续中文回复，右侧自动同步翻回英文。
4. **进阶配置（可选）**：点击右上角 **⚙**，可配置 DeepL / Gemini / Ollama、切换是否附带原文引用、开启发送前确认或一键清空译文缓存。

---

## 本地开发与构建

仓库已内置零外部依赖的预编译运行产物（`dist/server.mjs` 和 `dist/app.html`），普通用户安装无需执行 `npm install`。如需二次开发：

```bash
git clone https://github.com/tianrking/bilingual-chat.git
cd bilingual-chat

npm install
npm run typecheck          # TypeScript 严格类型检查
npm run build              # 打包独立 MCP Server 与单文件 MCP App HTML
agy plugin validate --strict .
npm run install-local      # 重新构建并同步覆盖到 ~/.gemini/config/plugins/bilingual-chat
```

### 目录结构

```text
bilingual-chat/
├── plugin.json                 # Antigravity 插件清单（v1.0.0）
├── mcp_config.json             # 本地 stdio MCP Server 配置
├── hooks.json                  # 会话跟踪生命周期 Hook 配置
├── assets/
│   ├── logo.svg                # 1:1 插件图标
│   ├── demo-preview.png        # 左右双栏实战协作演示图
│   └── architecture.svg        # 双向协作架构矢量图
├── scripts/
│   ├── track-session.mjs       # 0755 可执行 Hook 脚本
│   └── build.mjs               # esbuild 单文件构建脚本
├── skills/bilingual-chat/
│   └── SKILL.md                # 引导 Agent 自动打开与操控侧边栏的 Skill
├── src/
│   ├── server/                 # MCP Server、对话日志解析、缓存存储与多翻译引擎
│   └── app/                    # 侧边栏 MCP App 前端界面（HTML/CSS/TS）
└── dist/                       # 预编译零依赖运行产物
```

---

## 隐私与安全说明

- **纯本地架构**：对话记录仅从你的本机磁盘读取，插件**不收集任何遥测数据**，也没有任何第三方中转服务器。
- **按需定向翻译**：仅在你显式打开侧边栏的当前会话中，将需要翻译的纯文字内容从本机直连至你选定的翻译服务商。
- **密钥本地隔离**：所有 API Key 仅以 `0600` 权限保存在本地 `${PLUGIN_DATA}/config.json` 中，绝不会暴露给主对话模型。
- **完全透明可控**：不做任何静默系统改动、不覆盖本地规则、不自动放行工具权限。

---

## 作者与联系支持

- **作者**：[w0x7ce](https://github.com/tianrking)
- **联系邮箱**：[tian.r.king@gmail.com](mailto:tian.r.king@gmail.com)
- **问题反馈与功能建议**：[GitHub Issues](https://github.com/tianrking/bilingual-chat/issues)
- **开源协议**：[MIT](./LICENSE)
