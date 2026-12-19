<div align="center">

# CF Drop

**BYOA (Bring Your Own Account) Cloudflare Workers + R2 + Workers KV による静的ファイルホスティング＆共有ツール**

外部サーバー不要 · ランタイム依存なし · 対話型 TUI ＆ スクリプト向け CLI · 軽量ネイティブアプリ & Web UI

[English](../../README.md) | **日本語** | [简体中文](./README.zh.md) | [한국어](./README.ko.md) | [Español](./README.es.md) | [Français](./README.fr.md) | [Deutsch](./README.de.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](../../LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)

</div>

---

## CF Drop とは

**CF Drop**（コマンド・パッケージ名: `cfdrop`）は、ローカルの静的ファイルを **自分自身の Cloudflare アカウント** に直接アップロードし、公開 URL で即座に共有できるツールです。ファイル本体・API トークン・OAuth セッションを第三者のホスティングサービスに預ける必要はありません。

- **100% BYOA & ゼロ設定ストレージ**: Cloudflare REST API 経由で Workers KV（既定: `cfdrop`）・R2 バケット（既定: `cfdrop`）を自動作成し、配信 Worker（既定: `cfdrop`）を直接デプロイします。**R2 をまだ有効化していない場合でも**、最大 25 MB までのファイルを **Workers KV ストレージへ自動フォールバック** し、R2 有効化後は自動で R2 に切り替わります。
- **Cloudflare OAuth 2.0 内蔵**: `cfdrop login`（ブラウザ + PKCE）または `cfdrop login --device`（SSH / OrbStack VM / コンテナ向け）でログインでき、トークンの自動リフレッシュと Account ID の自動取得に対応。CI/CD 向けの静的 API トークンも利用できます。
- **洗練された対話型 TUI + 高速 CLI**: 引数なしで `cfdrop` を起動すると、設定変更・ウィザード形式のファイルアップロード（ターミナルへのドラッグ＆ドロップパスの自動整形付き）・ファイル一覧管理・国別棒グラフアクセス解析・Worker デプロイが行えます。
- **軽量ネイティブアプリ & Web UI**: macOS（`CF Drop.app`）/ Linux / Windows 向けの単体ネイティブ実行ファイル（約 7〜8 MB、Go + OS 標準 WebView）と、ローカル Web UI（`npm run web`）を利用できます。
- **充実したエッジ配信機能**:
  - **有効期限**: `1h`、`24h`、`7d` または ISO-8601 日時で期限を設定し、期限切れ後は専用の案内ページを表示。
  - **パスワード保護**: クライアント側でのソルト付き **PBKDF2-SHA256** ハッシュ化、スラッグ＋パスワード指紋に紐づく HMAC-SHA256 署名付き `HttpOnly` Cookie（`cfdrop_auth`）、`Cache-Control: private, no-store` の強制。
  - **キャッシュ制御 & 条件付き取得**: プリセット（`no-store`, `1h`, `1d`, `7d`, `30d`）、秒数指定、`If-None-Match` による `304 Not Modified`、`?dl=1` による強制ダウンロードに対応。
  - **軽量アクセス解析**: `ctx.waitUntil` によるノンブロッキングなアクセスログ記録（日時・国/地域・User-Agent・Referer）と国別集計。
- **7言語対応 (i18n)**: 英語（デフォルト `en`）に加え、**日本語 (`ja`)、簡体字中国語 (`zh`)、韓国語 (`ko`)、スペイン語 (`es`)、フランス語 (`fr`)、ドイツ語 (`de`)** に CLI・ネイティブアプリ・Web UI・Worker エッジ HTML ページ（`Accept-Language`）のすべてが対応しています。

---

## インストール / クイックスタート

### パッケージマネージャーから導入

```bash
# npm / npx (Node.js >= 22.18)
npx cfdrop
npm install -g cfdrop

# Homebrew (macOS / Linux)
brew install synapair/tap/cfdrop
brew install --cask synapair/tap/cfdrop   # macOS CF Drop.app

# Scoop / WinGet (Windows)
scoop install cfdrop
winget install synapair.cfdrop

# Arch Linux (AUR) / Nix
yay -S cfdrop-bin
nix run github:synapair/cfdrop
```

### ビルド済みバイナリ（GitHub Releases）

macOS / Linux / Windows 向けの単体 CLI バイナリおよび軽量ネイティブデスクトップアプリは [**GitHub Releases**](https://github.com/synapair/cfdrop/releases) からダウンロードできます。

### ソースコードから実行 (Node.js >= 22.18)

```bash
git clone https://github.com/synapair/cfdrop.git
cd cfdrop
npm install
npm start
```

> 引数なしで `cfdrop` を起動すると、OAuth ログイン・リソース設定・接続テスト・表示言語の切り替え・ファイルアップロードをそのまま行える対話ダッシュボードが開きます。

---

## 認証設定

### 1. Cloudflare OAuth 2.0（推奨）

```bash
cfdrop login          # ブラウザ + PKCE 認証
cfdrop login --device # SSH / Linux VM / Docker 向けデバイス認証
cfdrop whoami         # 現在の認証情報を確認
cfdrop logout         # トークンを失効・削除
```

- トークンは `~/.config/cfdrop/oauth-tokens.json`（`chmod 0600`）のみに保存され、プロジェクト設定ファイルには保存されません。
- 有効期限が近づいたアクセストークンは、API リクエスト前に自動でリフレッシュされます。

### 2. 静的 Cloudflare API トークン（CI/CD・自動化向け）

**Cloudflare Dashboard → My Profile → API Tokens** から以下の権限を持つカスタムトークンを作成してください:

| Scope | Resource | Permission |
| :--- | :--- | :--- |
| Account | **Workers Scripts** | **Edit** |
| Account | **Workers KV Storage** | **Edit** |
| Account | **Workers R2 Storage** | **Edit** |

```bash
export CFDROP_ACCOUNT_ID="your_cloudflare_account_id"
export CFDROP_API_TOKEN="your_cloudflare_api_token"
```

設定の優先順位（上から優先）:
1. CLI フラグ（`--worker`, `--lang`, `--client-id`）
2. 環境変数（`CFDROP_ACCOUNT_ID` / `CF_ACCOUNT_ID`, `CFDROP_API_TOKEN` / `CF_API_TOKEN`, `CFDROP_WORKER_NAME`, `CFDROP_R2_BUCKET`, `CFDROP_KV_NAMESPACE_ID`, `CFDROP_CUSTOM_DOMAIN`, `CFDROP_LANG`, `CF_OAUTH_*`）
3. プロジェクト設定（`.cfdroprc.json` または `cfdrop.config.json`）
4. グローバル設定（`~/.config/cfdrop/config.json`）
5. デフォルト値（Worker / R2 / KV: `cfdrop`、表示名: `CF Drop`）

---

## CLI コマンド一覧

```bash
cfdrop                                  # 対話型ダッシュボード
cfdrop login [--device]                 # OAuth ログイン
cfdrop logout / cfdrop whoami           # ログアウト / 認証確認
cfdrop setup                            # 対話セットアップ
cfdrop config [show | init --global]    # 設定表示・初期化
cfdrop upload ./report.pdf              # ファイルアップロード
cfdrop ./image.png                      # 短縮記法
cfdrop list [--json]                    # 公開ファイル一覧
cfdrop stats <slug> [--json]            # アクセス統計・国別グラフ
cfdrop delete <slug>                    # ファイル削除
cfdrop deploy [--rotate-secret]         # Worker デプロイ
```

---

## プロジェクト構成

```text
cfdrop/
├── .github/workflows/          # CI & マルチプラットフォーム・パッケージリリース自動化
├── assets/                     # プロジェクトロゴ・アセット
├── docs/                       # アーキテクチャ設計書・パッケージ配布手順・多言語 README
│   └── i18n/                   # ローカライズ版 README (ja / zh / ko / es / fr / de)
├── examples/                   # 設定サンプル & Core SDK 利用例
├── packaging/                  # Homebrew / Scoop / WinGet / AUR / nFPM パッケージ定義
├── scripts/                    # Worker バンドル・バイナリビルド・リポジトリ検証スクリプト
├── src/
│   ├── cli/                    # 対話型 TUI / CLI コマンド / 7言語カタログ
│   ├── app/                    # 軽量ネイティブデスクトップアプリ (Go + OS WebView)
│   ├── web/                    # ローカル Web UI & Node API サーバー
│   ├── ui/                     # 共通モジュラー React UI & デザインシステム
│   ├── core/                   # Cloudflare API / OAuth / デプロイ / アップローダー
│   ├── shared/                 # 共通定数・型・暗号化・MIME・パーサー・i18n
│   └── worker/                 # モジュール分割された Cloudflare Edge Worker
└── tests/                      # ユニットテスト & E2E テスト (`node --test`)
```

アーキテクチャや KV/R2 スキーマの詳細については [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md)、各種パッケージマネージャーへの公開手順は [`docs/PACKAGING.md`](../PACKAGING.md) をご覧ください。

---

## 開発・ビルド

```bash
npm run check          # リポジトリ衛生検証 + 全 TypeScript 型チェック + Node & Go テスト
npm run build:all      # Worker / CLI / Web / ネイティブアプリをすべてビルド
npm run build:bin      # スタンドアロン CLI バイナリを dist/bin/ にビルド
```

## ライセンス

[MIT](../../LICENSE)
