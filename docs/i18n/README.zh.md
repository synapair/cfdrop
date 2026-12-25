<div align="center">

<img src="../../src/app/packaging/app-icon.svg" width="84" height="84" alt="CF Drop 标志" />

# CF Drop

**几秒钟内，从你自己的 Cloudflare 账户分享文件。**

CF Drop 将文件上传到**你自己**账户中的 Cloudflare Workers、R2 和 Workers KV，并生成公开链接。<br />
文件只存放在您自己的账户中，用您已有的 Cloudflare 账户登录即可。提供 CLI、交互式 TUI、桌面应用和本地 Web 界面。也可以[直接在浏览器中使用](https://cfdrop.synapair.com/zh/)，无需安装。

[![npm](https://img.shields.io/npm/v/cfdrop-cli?color=f47d20&label=npm)](https://www.npmjs.com/package/cfdrop-cli)
[![CI](https://github.com/synapair/cfdrop/actions/workflows/ci.yml/badge.svg)](https://github.com/synapair/cfdrop/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/synapair/cfdrop?color=f47d20)](https://github.com/synapair/cfdrop/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.18-339933.svg)](https://nodejs.org/)

[English](../../README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · **简体中文**

</div>

> 本文档为翻译版本，内容以[英文 README](../../README.md) 为准。

---

## 功能

文件保存在 CF Drop 在您自己的 Cloudflare 账户中创建的 Worker、R2 存储桶和 KV 命名空间里（默认名称都是 `cfdrop`）。上传内容从您的电脑直接发送到 Cloudflare API，没有其他人会经手您的文件或令牌。

- **还没开通 R2？没关系。** 未启用 R2 时（例如未绑定付款方式的免费账户），25 MB 以内的文件会保存到 Workers KV。启用 R2 后，之后的上传会自动改用 R2。
- **链接由您做主。** 可以设置有效期（`1h`、`24h`、`7d` 或 ISO 8601 日期）、加上密码，或记录访问次数和来源国家。

此外：

- 使用 Cloudflare OAuth 登录：在浏览器中（PKCE），或在 SSH 会话、虚拟机和容器中粘贴代码。CI 中也可以使用权限受限的 API 令牌。
- CLI、交互式 TUI、桌面应用（macOS、Windows、Linux）和本地 Web 界面，共用同一份配置和上传历史。
- 英语、德语、西班牙语、法语、日语、韩语和简体中文，打开您链接的人看到的页面也包括在内。
- 技术细节：加盐的 PBKDF2-SHA256 与签名的 `HttpOnly` Cookie、`Cache-Control` 预设、`ETag` / `304`、用 `?dl=1` 强制下载，以及在响应之后执行的访问记录（`ctx.waitUntil`）。

## 安装

| 方式 | 命令 |
| :--- | :--- |
| npm（Node.js 22.18 或更高版本） | `npm install -g cfdrop-cli` |
| 免安装直接运行 | `npx cfdrop-cli` |
| Homebrew 安装 CLI（macOS、Linux） | `brew install synapair/tap/cfdrop` |
| Homebrew 安装桌面应用（macOS） | `brew install --cask synapair/tap/cfdrop` |
| 桌面应用（Linux：Ubuntu、Debian、Fedora、openSUSE） | `curl -fsSL https://cfdrop.synapair.com/install.sh \| sh` |
| Scoop（Windows） | `scoop bucket add synapair https://github.com/synapair/scoop-bucket`<br />`scoop install synapair/cfdrop` |
| Nix | `nix run github:synapair/cfdrop` |

npm 包名为 `cfdrop-cli`，安装后提供 `cfdrop` 命令。

每个 [GitHub Release](https://github.com/synapair/cfdrop/releases) 都附带 macOS、Linux 和 Windows 的预编译二进制文件、桌面应用，以及 Linux `.deb` / `.rpm` / `.apk` 软件包和 `SHA256SUMS.txt`。

## 快速开始

```bash
cfdrop login              # 在浏览器中登录 Cloudflare
cfdrop ./report.pdf       # 上传文件；公开 URL 会被打印并复制
```

首次上传时会自动创建 Worker、KV 命名空间和 R2 存储桶（如果已启用 R2）。

不带参数运行 `cfdrop` 会打开交互式仪表板。你可以在其中登录、修改设置和语言、上传文件、浏览已托管的文件以及查看访问统计。

## 身份验证

### Cloudflare OAuth（推荐）

```bash
cfdrop login              # 浏览器登录（PKCE，回调地址 http://127.0.0.1:8976）
cfdrop login --remote     # 在任意设备上批准并粘贴代码，适用于 SSH、虚拟机和容器
cfdrop whoami             # 显示当前会话
cfdrop logout             # 吊销令牌并退出登录
```

CF Drop 使用公开的 OAuth 客户端，并请求以下权限：`workers-scripts.edit`、`workers-scripts.admin`、`workers-kv-storage.write`、`workers-r2-bucket-item.write`、`workers-r2.write`、`account-settings.read`、`user-details.read` 和 `offline_access`。

令牌只保存在 `~/.config/cfdrop/oauth-tokens.json`（权限 `0600`）中，绝不会写入项目文件。如需使用自己的 OAuth 客户端，请传入 `--client-id <id>` 或设置 `CF_OAUTH_CLIENT_ID`。

### API 令牌（CI 与自动化）

在 **Cloudflare 控制台 → My Profile → API Tokens** 中创建自定义令牌，并授予以下账户权限：

| 权限 | 访问级别 |
| :--- | :--- |
| Workers Scripts | Edit |
| Workers KV Storage | Edit |
| Workers R2 Storage | Edit |

然后设置：

```bash
export CFDROP_ACCOUNT_ID="your-account-id"
export CFDROP_API_TOKEN="your-api-token"
```

## CLI 用法

```bash
# 上传
cfdrop upload ./proposal.pdf \
  --slug q4/proposal.pdf \
  --cache 7d \
  --expires 24h \
  --password "secret-passphrase" \
  --track

# 管理已托管的文件
cfdrop list [--json]
cfdrop stats q4/proposal.pdf [--json]
cfdrop delete q4/proposal.pdf

# Worker
cfdrop deploy [--worker <name>] [--rotate-secret]
cfdrop deploy --emit-worker ./cfdrop-worker.js

# 设置
cfdrop setup
cfdrop config [show | init --global]
```

运行 `cfdrop --help` 查看所有命令和选项。

## 桌面应用与 Web 界面

桌面应用在各平台上都是原生应用（macOS 用 SwiftUI，Windows 用 WPF，Linux 用 GTK 4），与 CLI 使用同一个 TypeScript 核心，无论从哪一端上传，效果都一样。

| 平台 | 说明 |
| :--- | :--- |
| macOS（arm64、x64） | `CF Drop.app`（`.zip` 或 `.dmg`）。支持 Finder 快速操作、拖放到窗口或程序坞，以及“打开方式”。 |
| Windows（x64、arm64） | 安装程序（`-setup.exe`）。支持资源管理器右键菜单。 |
| Linux（x64、arm64） | `.deb`、`.rpm` 或 `.tar.gz`，需要 GTK 4.14 或更高版本（Ubuntu 24.04、Debian 13、Fedora 40）。支持 Nautilus（GNOME）、Nemo（Cinnamon）和 Dolphin（KDE）的右键菜单。 |

### 通过右键菜单分享

首次启动后，CF Drop 会在文件管理器的右键菜单中添加两个项目：

- **使用 CF Drop 分享**：使用默认设置立即上传所选文件，将链接复制到剪贴板并显示通知。一个小窗口会显示进度和链接。
- **在 CF Drop 中打开**：在应用中打开文件，以便先设置过期时间、密码或自定义 URL。

位置：macOS 在 Finder 中右键 >“**快速操作**”；Windows 在资源管理器中右键（Windows 11 位于“**显示更多选项**”中）；Linux 在 Nautilus 中右键 >“**脚本**”，在 Nemo 和 Dolphin 中直接显示在右键菜单里。项目名称会跟随应用语言（macOS 上跟随系统语言）。

### 从源码运行

```bash
npm run native:mac -- --run   # 构建并启动桌面应用 (macOS)
npm run web                   # 在 http://127.0.0.1:4173 启动本地 Web 界面
```

## 配置

配置按以下顺序生效（越靠前优先级越高）：

1. CLI 选项，例如 `--worker`、`--storage`、`--lang` 和 `--client-id`
2. 环境变量，例如 `CFDROP_ACCOUNT_ID`、`CFDROP_API_TOKEN`、`CFDROP_WORKER_NAME`、`CFDROP_R2_BUCKET`、`CFDROP_CUSTOM_DOMAIN` 和 `CFDROP_LANG`
3. 项目配置：`.cfdroprc.json` 或 `cfdrop.config.json`（参见 [`examples/cfdrop.config.json`](../../examples/cfdrop.config.json)）
4. 全局配置：`~/.config/cfdrop/config.json`
5. 默认值：Worker、R2 存储桶和 KV 命名空间均命名为 `cfdrop`，站点标题为 `CF Drop`

## 编程 SDK

```ts
import { loadConfig, uploadFile } from "cfdrop-cli";

const config = await loadConfig();
const result = await uploadFile(config, {
  fileName: "hello.txt",
  content: new TextEncoder().encode("Hello from CF Drop!"),
  expires: "7d",
});

console.log(result.publicUrl);
```

完整示例见 [`examples/sdk-usage.ts`](../../examples/sdk-usage.ts)。

## 语言

默认语言为英语。支持的语言区域：`en`、`de`、`es`、`fr`、`ja`、`ko`、`zh`（简体中文）。

- 在仪表板、桌面应用或 Web 界面中可直接切换语言，无需重启。
- 仅对单条命令生效：`--lang <代码>` 或 `CFDROP_LANG=<代码>`。
- 访问者看到的页面（密码、已过期、未找到）会跟随访问者的浏览器语言（`Accept-Language`）。

如需添加语言，请参阅 [`CONTRIBUTING.md`](../../CONTRIBUTING.md#adding-a-new-language-i18n)。

## 开发

```bash
git clone https://github.com/synapair/cfdrop.git
cd cfdrop
npm install

npm start             # 从源码运行 CLI
npm run dev:web       # 带热重载的 Web 界面
npm run check         # 仓库审计、类型检查与测试
npm run build:all     # 构建 Worker 包、CLI/SDK、Web 界面和桌面应用
```

项目结构、存储结构和安全模型见 [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md)，发布打包说明见 [`docs/PACKAGING.md`](../PACKAGING.md)。

## 参与贡献

欢迎提交问题报告、想法和拉取请求。提交拉取请求前，请先阅读 [`CONTRIBUTING.md`](../../CONTRIBUTING.md)。

## 安全

请不要在公开 Issue 中报告安全漏洞。私下报告的方式请见 [`SECURITY.md`](../../SECURITY.md)。

## 作者

CF Drop 由 [Synapair](https://synapair.com) 开发。

## 许可证

[MIT](../../LICENSE)
