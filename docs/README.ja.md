<div align="center">

# cf-drop

**Cloudflare Workers + R2 + Workers KV を活用した BYOA 静的ファイルホスティング＆共有ツール**

外部サーバー不要 · ランタイム依存 0 · 対話 TUI & スクリプト向け CLI · 各 OS 単一バイナリ対応

[English](../README.md) | **日本語**

</div>

---

## 特徴

`cf-drop` はローカルの静的ファイルを **自分の Cloudflare アカウント配下（Workers / R2 / Workers KV）へ直接アップロード・配信** するための BYOA（Bring Your Own Account）ツールです。ファイル本体や API トークン・OAuth トークンを外部サーバーへ一切送信しません。

- **完全 BYOA＆自動プロビジョニング**: Workers KV・R2 バケット・配信用 Gateway Worker を Cloudflare REST API 経由で自動作成＆デプロイ。
- **Cloudflare OAuth 2.0 標準内蔵**: `cf-drop login`（ブラウザ PKCE）または `cf-drop login --device`（SSH / OrbStack VM / コンテナ向け）でログインでき、トークン自動リフレッシュと Account ID 自動取得に対応。CI/CD 向けに静的 API トークンも利用可能。
- **起動後に設定できる対話 TUI**: 引数なしで `cf-drop` を起動すると、初回セットアップ・認証・ファイルアップロード（ドラッグ＆ドロップ対応）・ファイル一覧管理・国別バーチャート統計・Worker デプロイ・言語切替まで完結。
- **充実した配信制御（Gateway Worker）**:
  - **有効期限**: `1h`, `24h`, `7d` または ISO-8601 日時を指定可能。期限切れ時は `404`（設定で `410`）＋期限切れページを返却。
  - **パスワード保護**: クライアント側でソルト付き **PBKDF2-SHA256** ハッシュ化して KV 保存。認証後はスラッグ＆パスワード指紋付きの HMAC-SHA256 署名 `HttpOnly` Cookie を発行し、`Cache-Control: private, no-store` を強制。
  - **キャッシュ制御**: `no-store`, `1h`, `1d`, `7d`, `30d`, 秒数、または任意の `Cache-Control` ヘッダー指定に対応。
  - **簡易アクセストラッカー**: `ctx.waitUntil()` で配信遅延なくアクセス日時・国/リージョン・User-Agent・Referer を KV に記録。
- **主要 7 言語対応（i18n）**: 英語（`en`・既定）・日本語（`ja`）・簡体字中国語（`zh`）・韓国語（`ko`）・スペイン語（`es`）・フランス語（`fr`）・ドイツ語（`de`）。CLI はライブ切替可能、Gateway HTML はブラウザの `Accept-Language` で自動切替。
- **GUI / Web UI 連携しやすいコア分離**: `src/core/` は標準出力や `process.exit` に依存しない純粋な TypeScript SDK として切り出しています。

---

## クイックスタート

### 方法 A: スタンドアロンバイナリを使う（Node.js 不要）

GitHub Releases からお使いの OS 用バイナリを取得（または `npm run build:bin` で生成）してそのまま起動できます。

- macOS (Apple Silicon): `cf-drop-darwin-arm64`
- macOS (Intel): `cf-drop-darwin-x64`
- Linux (x86_64): `cf-drop-linux-x64`
- Linux (ARM64): `cf-drop-linux-arm64`
- Windows (x64): `cf-drop-windows-x64.exe`

```bash
chmod +x cf-drop-darwin-arm64
./cf-drop-darwin-arm64
```

### 方法 B: ソースコードから実行する（Node.js 22.18 以上）

```bash
git clone https://github.com/<your-username>/cf-drop.git
cd cf-drop
npm install
npm start
```

> 引数なしで起動すると対話ダッシュボードが開きます。言語はメインメニューの **「🌐 Language」** からいつでも `日本語` へ切り替えられます（起動時に `--lang ja` でも指定可）。

---

## 認証のセットアップ

### 1. Cloudflare OAuth 2.0 ログイン（推奨）

OAuth Client ID (`bb129fa485d56e71cbb9cec02abfdf03`) と以下の必要スコープが標準で組み込まれています。

- `workers-scripts.edit` · `workers-kv-storage.write` · `workers-r2-bucket-item.write` · `workers-r2.write`
- `account-settings.read` · `user-details.read` · `offline_access`

```bash
# ローカル環境（ブラウザ + PKCE: http://127.0.0.1:8976/oauth/callback）
cf-drop login

# SSH / OrbStack VM / コンテナ環境（デバイスコード認証）
cf-drop login --device

# 認証状態の確認・ログアウト
cf-drop whoami
cf-drop logout
```

- OAuth トークンは `~/.config/cf-drop/oauth-tokens.json`（パーミッション `0600`）に分離保存され、プロジェクト設定へは混入しません。
- アクセストークン期限切れ時は自動でサイレントリフレッシュされます。
- 独自の Self-Managed OAuth Client を使う場合は `--client-id <id>` または `CF_OAUTH_CLIENT_ID` で上書きできます。

### 2. 静的 API トークン（CI/CD・手動構成向け）

Cloudflare ダッシュボード → **My Profile → API Tokens → Create Custom Token** で以下を付与してください。

| スコープ | リソース | 権限 |
| :--- | :--- | :--- |
| Account | **Workers Scripts** | **Edit** |
| Account | **Workers KV Storage** | **Edit** |
| Account | **Workers R2 Storage** | **Edit** |

```bash
export CF_ACCOUNT_ID="your_cloudflare_account_id"
export CF_API_TOKEN="your_cloudflare_api_token"
```

設定ファイルの例は [`examples/cf-drop.config.json`](../examples/cf-drop.config.json) を参照してください。

---

## 主な CLI コマンド

```bash
# 対話モード起動（日本語表示にする場合は --lang ja）
cf-drop --lang ja

# ファイルアップロード
cf-drop upload ./report.pdf
cf-drop ./image.png                                        # 省略記法
cf-drop upload ./proposal.pdf \
  --worker my-drop \
  --slug q4/proposal.pdf \
  --cache 7d \
  --expires 24h \
  --password "secret-passphrase" \
  --track

# 一覧・統計・削除・Worker管理
cf-drop list
cf-drop stats q4/proposal.pdf
cf-drop delete q4/proposal.pdf
cf-drop deploy [--rotate-secret] [--emit-worker ./gateway.js]
```

---

## 開発・テスト・ビルド

```bash
npm run typecheck      # 型チェック
npm test               # 全テスト実行 (30 tests)
npm run build          # TypeScript -> dist/ ビルド
npm run build:bin      # 全 5 OS 向けバイナリ + SHA256SUMS.txt を生成
```

アーキテクチャ詳細・KV/R2 スキーマ・セキュリティ設計は [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md)、SDK 利用例は [`examples/sdk-usage.ts`](../examples/sdk-usage.ts) を参照してください。

## ライセンス

[MIT](../LICENSE)
