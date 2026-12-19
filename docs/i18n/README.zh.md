<div align="center">

# CF Drop

**基于 Cloudflare Workers + R2 + Workers KV 的 BYOA（自带账号）静态文件托管与分享工具**

无需外部服务器 · 零运行时依赖 · 交互式 TUI 与可脚本化 CLI · 轻量原生应用 & Web UI

[English](../../README.md) | [日本語](./README.ja.md) | **简体中文** | [한국어](./README.ko.md) | [Español](./README.es.md) | [Français](./README.fr.md) | [Deutsch](./README.de.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](../../LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)

</div>

---

## 为什么选择 CF Drop？

**CF Drop**（命令行与软件包名：`cfdrop`）让您直接将本地静态文件上传到 **您自己的 Cloudflare 账号** 中，并立即通过公开 URL 进行分享——无需将文件、API 令牌或 OAuth 会话托付给任何第三方托管服务。

- **100% BYOA & 零摩擦存储**：通过 Cloudflare REST API 自动创建 Workers KV（默认 `cfdrop`）、R2 存储桶（默认 `cfdrop`）并部署边缘 Worker（默认 `cfdrop`）。**即使尚未开通 R2**，`cfdrop` 也会自动回退到 **Workers KV 存储**（支持最大 25 MB 文件），开通 R2 后自动切换。
- **内置 Cloudflare OAuth 2.0**：支持 `cfdrop login`（浏览器 + PKCE）和 `cfdrop login --device`（适用于 SSH / OrbStack VM / 容器），支持静默刷新令牌与自动获取 Account ID；也可使用静态 API Token。
- **交互式 TUI + 高速 CLI**：不带参数运行 `cfdrop` 即可进入交互面板，支持向导式上传（自动清理终端拖放路径）、文件列表管理、按国家统计柱状图及 Worker 部署。
- **轻量原生桌面应用 & Web UI**：提供适用于 macOS（`CF Drop.app`）/ Linux / Windows 的轻量原生桌面应用（约 7–8 MB，Go + 系统 WebView），以及本地 Web UI（`npm run web`）。
- **丰富的边缘分发功能**：有效期控制（`1h`, `24h`, `7d` 或 ISO-8601）、客户端加盐 **PBKDF2-SHA256** 密码保护 + HMAC-SHA256 签名 `HttpOnly` Cookie（`cfdrop_auth`）、`If-None-Match`（`304 Not Modified`）、`?dl=1` 强制下载、自定义 `Cache-Control` 缓存策略及非阻塞访问统计（`ctx.waitUntil`）。
- **7 种语言支持 (i18n)**：默认英语 (`en`)，同时支持 **日语 (`ja`)、简体中文 (`zh`)、韩语 (`ko`)、西班牙语 (`es`)、法语 (`fr`)、德语 (`de`)**。

---

## 快速开始

### 通过包管理器安装

```bash
npx cfdrop
npm install -g cfdrop
brew install synapair/tap/cfdrop
brew install --cask synapair/tap/cfdrop
scoop install cfdrop
winget install synapair.cfdrop
yay -S cfdrop-bin
nix run github:synapair/cfdrop
```

### 预编译二进制与源码运行

可从 [**GitHub Releases**](https://github.com/synapair/cfdrop/releases) 下载独立 CLI 与原生桌面应用，或从源码启动：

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
cfdrop deploy [--rotate-secret]         # 部署 Worker
```

环境变量：`CFDROP_ACCOUNT_ID`（或 `CF_ACCOUNT_ID`）、`CFDROP_API_TOKEN`（或 `CF_API_TOKEN`）、`CFDROP_LANG`。优先级：CLI 参数 > 环境变量 > `.cfdroprc.json` / `cfdrop.config.json` > `~/.config/cfdrop/config.json` > 默认值（`cfdrop`）。

---

## 开发与构建

```bash
npm run check          # 仓库规范校验 + TypeScript 类型检查 + Node & Go 测试
npm run build:all      # 构建 Worker、CLI、Web 与原生应用
npm run build:bin      # 构建跨平台独立 CLI 二进制至 dist/bin/
```

架构说明详见 [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md)，包管理器发布说明详见 [`docs/PACKAGING.md`](../PACKAGING.md)。

## 许可证

[MIT](../../LICENSE)
