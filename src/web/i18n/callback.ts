/** Texts of the page that Cloudflare sends the browser to after sign-in (`src/web/callback-page.ts`). */

import type { Locale } from "../../shared/i18n.ts";

export interface CallbackText {
  doneTitle: string;
  doneText: string;
  failedTitle: string;
  codeTitle: string;
  codeText: string;
  copy: string;
  copied: string;
  lostTitle: string;
  lostText: string;
  open: string;
}

export const CALLBACK_TEXT: Record<Locale, CallbackText> = {
  en: {
    doneTitle: "Signed in",
    doneText: "You can close this window and go back to CF Drop.",
    failedTitle: "Sign-in failed",
    codeTitle: "Paste this code into your terminal",
    codeText: "Only do this if you started “cfdrop login --remote” yourself. Never send the code to anyone.",
    copy: "Copy code",
    copied: "Copied",
    lostTitle: "Sign in again in CF Drop",
    lostText: "This page is not connected to the window where you started. Go back to CF Drop and sign in there once more.",
    open: "Open CF Drop",
  },
  de: {
    doneTitle: "Angemeldet",
    doneText: "Du kannst dieses Fenster schließen und zu CF Drop zurückkehren.",
    failedTitle: "Anmeldung fehlgeschlagen",
    codeTitle: "Füge diesen Code in dein Terminal ein",
    codeText: "Nur, wenn du selbst „cfdrop login --remote“ gestartet hast. Gib den Code nie weiter.",
    copy: "Code kopieren",
    copied: "Kopiert",
    lostTitle: "Melde dich in CF Drop noch einmal an",
    lostText: "Diese Seite ist nicht mit dem Fenster verbunden, in dem du begonnen hast. Gehe zurück zu CF Drop und melde dich dort noch einmal an.",
    open: "CF Drop öffnen",
  },
  es: {
    doneTitle: "Sesión iniciada",
    doneText: "Puedes cerrar esta ventana y volver a CF Drop.",
    failedTitle: "No se pudo iniciar sesión",
    codeTitle: "Pega este código en tu terminal",
    codeText: "Hazlo solo si tú mismo ejecutaste «cfdrop login --remote». No envíes el código a nadie.",
    copy: "Copiar código",
    copied: "Copiado",
    lostTitle: "Inicia sesión de nuevo en CF Drop",
    lostText: "Esta página no está conectada con la ventana donde empezaste. Vuelve a CF Drop e inicia sesión allí otra vez.",
    open: "Abrir CF Drop",
  },
  fr: {
    doneTitle: "Connexion réussie",
    doneText: "Vous pouvez fermer cette fenêtre et revenir à CF Drop.",
    failedTitle: "Échec de la connexion",
    codeTitle: "Collez ce code dans votre terminal",
    codeText: "Uniquement si vous avez lancé vous-même « cfdrop login --remote ». N'envoyez ce code à personne.",
    copy: "Copier le code",
    copied: "Copié",
    lostTitle: "Reconnectez-vous dans CF Drop",
    lostText: "Cette page n'est pas reliée à la fenêtre où vous avez commencé. Revenez à CF Drop et connectez-vous à nouveau.",
    open: "Ouvrir CF Drop",
  },
  ja: {
    doneTitle: "ログインしました",
    doneText: "このウィンドウを閉じて、CF Drop に戻ってください。",
    failedTitle: "ログインできませんでした",
    codeTitle: "このコードをターミナルに貼り付けてください",
    codeText: "自分で「cfdrop login --remote」を実行した場合だけ使ってください。コードは誰にも送らないでください。",
    copy: "コードをコピー",
    copied: "コピーしました",
    lostTitle: "CF Drop でもう一度ログインしてください",
    lostText: "このページは、ログインを始めた画面とつながっていません。CF Drop に戻って、もう一度ログインしてください。",
    open: "CF Drop を開く",
  },
  ko: {
    doneTitle: "로그인했습니다",
    doneText: "이 창을 닫고 CF Drop으로 돌아가세요.",
    failedTitle: "로그인하지 못했습니다",
    codeTitle: "이 코드를 터미널에 붙여넣으세요",
    codeText: "직접 ‘cfdrop login --remote’를 실행한 경우에만 사용하세요. 코드를 다른 사람에게 보내지 마세요.",
    copy: "코드 복사",
    copied: "복사했습니다",
    lostTitle: "CF Drop에서 다시 로그인하세요",
    lostText: "이 페이지는 로그인을 시작한 화면과 연결되어 있지 않습니다. CF Drop으로 돌아가 다시 로그인하세요.",
    open: "CF Drop 열기",
  },
  zh: {
    doneTitle: "已登录",
    doneText: "您可以关闭此窗口并返回 CF Drop。",
    failedTitle: "登录失败",
    codeTitle: "将此代码粘贴到终端",
    codeText: "仅当您自己运行了“cfdrop login --remote”时才这样做。请勿将代码发送给任何人。",
    copy: "复制代码",
    copied: "已复制",
    lostTitle: "请在 CF Drop 中重新登录",
    lostText: "此页面与您开始登录的窗口没有关联。请返回 CF Drop 并重新登录。",
    open: "打开 CF Drop",
  },
};
