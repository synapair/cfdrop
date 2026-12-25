<div align="center">

<img src="../../src/app/packaging/app-icon.svg" width="84" height="84" alt="CF Drop ロゴ" />

# CF Drop

**自分の Cloudflare アカウントから、数秒でファイルを共有。**

CF Drop は、**あなた自身の**アカウントの Cloudflare Workers・R2・Workers KV にファイルをアップロードし、公開リンクを発行します。<br />
ファイルはあなたのアカウントの中だけに置かれ、ログインもいま使っている Cloudflare アカウントで済みます。CLI、対話型 TUI、デスクトップアプリ、ローカル Web UI で使えます。インストールせずに[ブラウザで使う](https://cfdrop.synapair.com/ja/)こともできます。

[![npm](https://img.shields.io/npm/v/cfdrop-cli?color=f47d20&label=npm)](https://www.npmjs.com/package/cfdrop-cli)
[![CI](https://github.com/synapair/cfdrop/actions/workflows/ci.yml/badge.svg)](https://github.com/synapair/cfdrop/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/synapair/cfdrop?color=f47d20)](https://github.com/synapair/cfdrop/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.18-339933.svg)](https://nodejs.org/)

[English](../../README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md) · **日本語** · [한국어](./README.ko.md) · [简体中文](./README.zh.md)

</div>

> これは翻訳版です。正式な内容は[英語版 README](../../README.md) を参照してください。

---

## 特長

ファイルは、CF Drop があなたの Cloudflare アカウントに用意する Worker・R2 バケット・KV 名前空間（既定名はいずれも `cfdrop`）に保存されます。アップロードは手元から Cloudflare API へ直接送られるので、ファイルやトークンを他の誰かが預かることはありません。

- **R2 がまだなくても大丈夫。** R2 を有効にしていない場合（支払い方法を登録していない無料アカウントなど）は、25 MB までのファイルを Workers KV に保存します。R2 を有効にすれば、以降のアップロードは自動で R2 に切り替わります。
- **リンクの扱いは自分で決められます。** 有効期限（`1h`・`24h`・`7d`・ISO 8601 の日時）やパスワードを付けたり、閲覧数とアクセス元の国を記録したりできます。

ほかにも:

- Cloudflare OAuth でログインできます。ブラウザ（PKCE）のほか、SSH・VM・コンテナでは、別の端末のブラウザに表示されたコードを貼り付けます。CI では権限を絞った API トークンも使えます。
- CLI、対話型 TUI、デスクトップアプリ（macOS・Windows・Linux）、ローカル Web UI。設定とアップロード履歴は共通です。
- 英語・ドイツ語・スペイン語・フランス語・日本語・韓国語・簡体字中国語。リンクを開いた人が見るページも含みます。
- 中身について: ソルト付き PBKDF2-SHA256 と署名付き `HttpOnly` Cookie、`Cache-Control` のプリセット、`ETag` / `304`、`?dl=1` での強制ダウンロード、応答のあとに実行するアクセス記録（`ctx.waitUntil`）。

## インストール

| 方法 | コマンド |
| :--- | :--- |
| npm（Node.js 22.18 以上） | `npm install -g cfdrop-cli` |
| インストールせずに実行 | `npx cfdrop-cli` |
| Homebrew で CLI（macOS・Linux） | `brew install synapair/tap/cfdrop` |
| Homebrew でデスクトップアプリ（macOS） | `brew install --cask synapair/tap/cfdrop` |
| デスクトップアプリ（Linux: Ubuntu・Debian・Fedora・openSUSE） | `curl -fsSL https://cfdrop.synapair.com/install.sh \| sh` |
| Scoop（Windows） | `scoop bucket add synapair https://github.com/synapair/scoop-bucket`<br />`scoop install synapair/cfdrop` |
| Nix | `nix run github:synapair/cfdrop` |

npm のパッケージ名は `cfdrop-cli` で、`cfdrop` コマンドがインストールされます。

macOS・Linux・Windows 用のビルド済みバイナリ、デスクトップアプリ、Linux 用 `.deb` / `.rpm` / `.apk` パッケージは、各 [GitHub リリース](https://github.com/synapair/cfdrop/releases)に `SHA256SUMS.txt` とともに添付されています。

## クイックスタート

```bash
cfdrop login              # ブラウザで Cloudflare にログイン
cfdrop ./report.pdf       # ファイルをアップロード（公開 URL が表示され、コピーされます）
```

初回のアップロード時に、Worker・KV 名前空間・R2 バケット（R2 が有効な場合）が自動で作成されます。

引数なしで `cfdrop` を実行すると、対話型ダッシュボードが開きます。ログイン、設定や言語の変更、アップロード、公開中ファイルの一覧、アクセス統計の確認ができます。

## 認証

### Cloudflare OAuth（推奨）

```bash
cfdrop login              # ブラウザでログイン（PKCE、コールバック先 http://127.0.0.1:8976）
cfdrop login --remote     # 別の端末で承認し、コードを貼り付け（SSH・VM・コンテナ向け）
cfdrop whoami             # 現在のセッションを表示
cfdrop logout             # トークンを取り消してサインアウト
```

CF Drop は公開 OAuth クライアントを使い、次の権限を要求します: `workers-scripts.edit`、`workers-scripts.admin`、`workers-kv-storage.write`、`workers-r2-bucket-item.write`、`workers-r2.write`、`account-settings.read`、`user-details.read`、`offline_access`。

トークンは `~/.config/cfdrop/oauth-tokens.json`（パーミッション `0600`）にのみ保存され、プロジェクトのファイルには書き込まれません。独自の OAuth クライアントを使う場合は、`--client-id <id>` を渡すか `CF_OAUTH_CLIENT_ID` を設定してください。

### API トークン（CI・自動化向け）

**Cloudflare ダッシュボード → My Profile → API Tokens** で、次のアカウント権限を持つカスタムトークンを作成します。

| 権限 | アクセス |
| :--- | :--- |
| Workers Scripts | Edit |
| Workers KV Storage | Edit |
| Workers R2 Storage | Edit |

そのうえで、次を設定します。

```bash
export CFDROP_ACCOUNT_ID="your-account-id"
export CFDROP_API_TOKEN="your-api-token"
```

## CLI の使い方

```bash
# アップロード
cfdrop upload ./proposal.pdf \
  --slug q4/proposal.pdf \
  --cache 7d \
  --expires 24h \
  --password "secret-passphrase" \
  --track

# 公開中のファイルを管理
cfdrop list [--json]
cfdrop stats q4/proposal.pdf [--json]
cfdrop delete q4/proposal.pdf

# Worker
cfdrop deploy [--worker <name>] [--rotate-secret]
cfdrop deploy --emit-worker ./cfdrop-worker.js

# セットアップ
cfdrop setup
cfdrop config [show | init --global]
```

すべてのコマンドとオプションは `cfdrop --help` で確認できます。

## デスクトップアプリと Web UI

デスクトップアプリは OS ごとのネイティブアプリ（macOS は SwiftUI、Windows は WPF、Linux は GTK 4）で、CLI と同じ TypeScript のコアを使っています。どちらからアップロードしても、動きは同じです。

| プラットフォーム | 内容 |
| :--- | :--- |
| macOS（arm64・x64） | `CF Drop.app`（`.zip` または `.dmg`）。Finder のクイックアクション、ウィンドウや Dock へのドラッグ＆ドロップ、「このアプリケーションで開く」に対応。 |
| Windows（x64・arm64） | インストーラー（`-setup.exe`）。エクスプローラーの右クリックメニューに対応。 |
| Linux（x64・arm64） | `.deb`・`.rpm`・`.tar.gz`。GTK 4.14 以降が必要です（Ubuntu 24.04・Debian 13・Fedora 40 以降）。Nautilus（GNOME）・Nemo（Cinnamon）・Dolphin（KDE）の右クリックメニューに対応。 |

### 右クリックから共有

初回起動後、ファイルマネージャーの右クリックメニューに 2 つの項目が追加されます。

- **CF Drop で共有**：選んだファイルを既定の設定ですぐにアップロードし、リンクをクリップボードにコピーして通知します。小さなウィンドウに進捗とリンクが表示されます。
- **CF Drop で開く**：ファイルをアプリで開きます。有効期限・パスワード・独自 URL を設定してからアップロードしたいときに使います。

場所：macOS は Finder で右クリック →「**クイックアクション**」、Windows はエクスプローラーで右クリック（Windows 11 では「**その他のオプションを確認**」の中）、Linux は Nautilus の右クリック →「**スクリプト**」、Nemo と Dolphin では右クリックメニューに直接表示されます。項目名はアプリの言語に合わせて変わります（macOS ではシステムの言語）。

### ソースから実行

```bash
npm run native:mac -- --run   # デスクトップアプリをビルドして起動 (macOS)
npm run web                   # ローカル Web UI を http://127.0.0.1:4173 で起動
```

## 設定

設定は次の順に優先されます（上ほど優先）。

1. `--worker`・`--storage`・`--lang`・`--client-id` などの CLI オプション
2. `CFDROP_ACCOUNT_ID`・`CFDROP_API_TOKEN`・`CFDROP_WORKER_NAME`・`CFDROP_R2_BUCKET`・`CFDROP_CUSTOM_DOMAIN`・`CFDROP_LANG` などの環境変数
3. プロジェクト設定: `.cfdroprc.json` または `cfdrop.config.json`（[`examples/cfdrop.config.json`](../../examples/cfdrop.config.json) を参照）
4. グローバル設定: `~/.config/cfdrop/config.json`
5. 既定値: Worker・R2 バケット・KV 名前空間の名前は `cfdrop`、サイトタイトルは `CF Drop`

## プログラムから使う（SDK）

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

完全な例は [`examples/sdk-usage.ts`](../../examples/sdk-usage.ts) にあります。

## 対応言語

既定は英語です。対応ロケール: `en`、`de`、`es`、`fr`、`ja`、`ko`、`zh`（簡体字中国語）。

- ダッシュボード、デスクトップアプリ、Web UI では再起動せずに言語を切り替えられます。
- コマンド単位で変えるには `--lang <コード>` または `CFDROP_LANG=<コード>` を使います。
- 閲覧者向けのページ（パスワード入力・期限切れ・見つかりません）は、閲覧者のブラウザの言語（`Accept-Language`）に合わせて表示されます。

言語を追加する方法は [`CONTRIBUTING.md`](../../CONTRIBUTING.md#adding-a-new-language-i18n) を参照してください。

## 開発

```bash
git clone https://github.com/synapair/cfdrop.git
cd cfdrop
npm install

npm start             # ソースから CLI を実行
npm run dev:web       # ライブリロード付きの Web UI
npm run check         # リポジトリ監査・型チェック・テスト
npm run build:all     # Worker バンドル、CLI/SDK、Web UI、デスクトップアプリをビルド
```

プロジェクト構成、ストレージのスキーマ、セキュリティモデルは [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md) に、リリース用パッケージの作り方は [`docs/PACKAGING.md`](../PACKAGING.md) にまとめています。

## コントリビュート

バグ報告、アイデア、プルリクエストを歓迎します。プルリクエストを作る前に [`CONTRIBUTING.md`](../../CONTRIBUTING.md) をお読みください。

## セキュリティ

脆弱性は公開の Issue に書かないでください。非公開で報告する方法は [`SECURITY.md`](../../SECURITY.md) にあります。

## 作者

CF Drop は [Synapair](https://synapair.com) が開発しています。

## ライセンス

[MIT](../../LICENSE)
