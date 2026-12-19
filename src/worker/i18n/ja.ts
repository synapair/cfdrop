import type { WorkerMessages } from "./en.ts";

export const ja: WorkerMessages = {
  statusActiveBadge: "エッジ配信稼働中",
  rootDesc:
    "BYOA 静的ファイル配信 Worker が Cloudflare Edge 上で稼働中です。共有されたファイルURLへ直接アクセスしてください。",
  notFoundTitle: "404 Not Found",
  notFoundDesc: "指定されたファイルは存在しないか、削除されました。",
  missingBodyDesc: "ファイル本体がストレージから見つかりませんでした。",
  expiredTitle: "リンクの有効期限が切れました",
  expiredDesc: "この共有リンクは有効期限を過ぎたため、ファイルへアクセスできません。",
  configErrorTitle: "設定エラー",
  configErrorDesc: "Worker の AUTH_SECRET が設定されていません。cfdrop deploy で再デプロイしてください。",
  authPageTitle: "パスワード認証",
  authHeading: "パスワードで保護されています",
  authDesc: "このファイルを開いて閲覧するにはパスワードを入力してください。",
  authLabel: "パスワード",
  authPlaceholder: "閲覧用パスワードを入力",
  authSubmit: "認証してファイルを開く",
  authWrongPassword: "パスワードが正しくありません。もう一度お試しください。",
  poweredBy: "Powered by CF Drop",
};
