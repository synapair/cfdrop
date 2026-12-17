<div align="center">

# cfdrop

**基于 Cloudflare Workers + R2 + Workers KV 的 BYOA（自带账号）静态文件托管与分享工具**

无需外部服务器 · 零运行时依赖 · 交互式 TUI 与可脚本化 CLI · 轻量原生应用 & Web UI

[English](../README.md) | [日本語](./README.ja.md) | **简体中文** | [한국어](./README.ko.md) | [Español](./README.es.md) | [Français](./README.fr.md) | [Deutsch](./README.de.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](../LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)

</div>

---

## 为什么选择 cfdrop？

`cfdrop` 让您直接将本地静态文件上传到 **您自己的 Cloudflare 账号** 中，并立即通过公开 URL 进行分享——无需将文件、API 令牌或 OAuth 会话托付给任何第三方托管服务。

- **100% BYOA & 零摩擦存储**：通过 Cloudflare REST API 自动创建 Workers KV、R2 存储桶并部署 Gateway Worker。**即使尚未开通 R2**（例如未绑定支付方式的免费账号），`cfdrop` 也会自动回退到 **Workers KV 存储**（支持最大 25 MB 文件），开通 R2 后自动切换。
- **内置 Cloudflare OAuth 2.0**：支持 `cfdrop login`（浏览器 + PKCE）和 `cfdrop login --device`（适用于 SSH / OrbStack VM / 容器），支持静默刷新令牌与自动获取 Account ID；也可使用静态 API Token。
- **交互式 TUI + 高速 CLI**：不带参数运行 `cfdrop` 即可进入交互面板，支持向导式上传（自动清理终端拖放路径）、文件列表管理、按国家统计柱状图及 Worker 部署。
- **轻量原生桌面应用 & Web UI**：仓库根目录提供适用于 macOS / Linux / Windows 的轻量原生可执行文件（约 7–8 MB，Go + 系统 WebView），以及本地 Web GUI（`npm run web`）。
- **丰富的边缘分发功能**：有效期控制（`1h`, `24h`, `7d` 或 ISO-8601）、客户端加盐 **PBKDF2-SHA256** 密码保护 + HMAC-SHA256 签名 `HttpOnly` Cookie、自定义 `Cache-Control` 缓存策略、非阻塞访问统计（`ctx.waitUntil`）。
- **7 种语言支持 (i18n)**：默认英语 (`en`)，同时支持 **日语 (`ja`)、简体中文 (`zh`)、韩语 (`ko`)、西班牙语 (`es`)、法语 (`fr`)、德语 (`de`)**。

---

## 快速开始

### 方式 A：直接运行预编译原生应用（仓库根目录）

- **macOS (Apple Silicon)**: [`darwin-arm64/cfdrop`](../darwin-arm64/)（`cfdrop` 与 `cfdrop.app`）
- **macOS (Intel)**: [`darwin-x64/cfdrop`](../darwin-x64/)
- **Linux (x86_64)**: [`linux-amd64/cfdrop`](../linux-amd64/)
- **Linux (ARM64)**: [`linux-arm64/cfdrop`](../linux-arm64/)
- **Windows (x64)**: [`windows-amd64/cfdrop.exe`](../windows-amd64/)
- **Windows (ARM64)**: [`windows-arm64/cfdrop.exe`](../windows-arm64/)

```bash
# macOS (Apple Silicon) 示例
open ./darwin-arm64/cfdrop.app
# 或从终端运行
./darwin-arm64/cfdrop
```

> 独立 CLI 二进制文件可从 **GitHub Releases** 下载，或通过 `npm run build:bin` 本地构建（输出至 `dist/bin/`）。

### 方式 B：从源码运行 (Node.js >= 22.18)

```bash
git clone https://github.com/synapair/cfdrop.git
cd cfdrop
npm install
npm start
```

---

## 身份认证与 CLI 用法

```bash
cfdrop login [--device]                 # OAuth 2.0 登录
cfdrop logout / cfdrop whoami           # 退出登录 / 查看当前会话
cfdrop upload ./report.pdf              # 上传文件
cfdrop upload ./proposal.pdf --slug q4/proposal.pdf --cache 7d --expires 24h --password "secret" --track
cfdrop list [--json]                    # 列出已上传文件
cfdrop stats <slug> [--json]            # 查看访问统计
cfdrop delete <slug>                    # 删除文件
cfdrop deploy [--rotate-secret]         # 部署 Gateway Worker
```

静态 Token 环境变量：`CF_ACCOUNT_ID`、`CF_API_TOKEN`。配置文件优先级：CLI 参数 > 环境变量 > `.cfdroprc.json` / `cfdrop.config.json` > `~/.config/cfdrop/config.json` > 默认值。

---

## 项目结构

```text
cfdrop/
├── .github/workflows/          # CI (Node 22/24) 与多平台发布工作流
├── darwin-arm64/               # macOS Apple Silicon 原生应用
├── darwin-x64/                 # macOS Intel 原生应用
├── linux-amd64/                # Linux x86_64 原生应用
├── linux-arm64/                # Linux ARM64 原生应用
├── windows-amd64/              # Windows x64 原生应用
├── windows-arm64/              # Windows ARM64 原生应用
├── docs/                       # 架构文档与 7 语言 README
├── examples/                   # 配置示例与 Core SDK 示例
├── scripts/                    # 跨平台 CLI 二进制构建脚本 (Bun)
├── src/
│   ├── cli/                    # 交互式 TUI / CLI 命令 / 7 语言包
│   ├── app/                    # 轻量原生桌面应用 (Go + WebView)
│   ├── web/                    # 本地 Web GUI 与 Node API 服务
│   ├── ui/                     # 共享 React UI 与主题
│   ├── core/                   # Cloudflare API / OAuth / 部署 / 上传核心
│   ├── shared/                 # 共享类型 / 加密 / MIME / 解析 / i18n
│   └── worker/                 # Cloudflare Gateway Worker
└── tests/                      # 单元测试与端到端测试
```

## 开发与构建

```bash
npm run typecheck:all  # 全工作区 TypeScript 类型检查
npm test               # 运行 Node.js 测试套件
npm run test:app       # 运行 Go 原生后端测试
npm run build:all      # 构建 CLI、Web 与原生应用
npm run build:bin      # 构建跨平台独立 CLI 二进制至 dist/bin/
```

## 许可证

[MIT](../LICENSE)
