/**
 * Text about CF Drop for the hosted web app: the search description and the section shown under
 * the upload form to visitors who are not signed in. The page title comes from `app.tagline`.
 */

import type { Locale } from "../../shared/i18n.ts";

export interface AboutText {
  /** Search result and link preview text: about 150 characters (75 in CJK). */
  description: string;
  heading: string;
  intro: string;
  stepsHeading: string;
  steps: readonly string[];
  questions: readonly { question: string; answer: string }[];
  appsHeading: string;
  apps: string;
  download: string;
}

export const ABOUT: Record<Locale, AboutText> = {
  en: {
    description:
      "Upload a file to your own Cloudflare account (R2 or Workers KV) and get a link to share. Add an expiry date or a password. Free and open source.",
    heading: "What is CF Drop?",
    intro:
      "CF Drop is a free, open source file sharing tool. It stores files in your own Cloudflare account and gives you a link to send. The people you send it to don't need an account.",
    stepsHeading: "How it works",
    steps: [
      "Sign in with your Cloudflare account.",
      "Choose a file. Set an expiry date or a password if you want one.",
      "Send the link.",
    ],
    questions: [
      {
        question: "Where are my files stored?",
        answer:
          "In Cloudflare R2 or Workers KV, in your account. This site passes uploads on to Cloudflare and keeps no copy. Your sign-in is saved only in this browser.",
      },
      {
        question: "Do I need a paid Cloudflare plan?",
        answer:
          "No. Without R2, files up to 25 MB go to Workers KV, which works on a free account. Cloudflare's own limits and prices apply to your usage.",
      },
      {
        question: "Can I take a file down later?",
        answer:
          "Yes. Delete it under Files, or set an expiry date when you upload it. Shared files also ask search engines not to list them.",
      },
    ],
    appsHeading: "Desktop app and command line",
    apps: "There are also apps for macOS, Windows, and Linux, and a command-line version:",
    download: "Download from GitHub",
  },
  de: {
    description:
      "Lade Dateien in dein eigenes Cloudflare-Konto (R2 oder Workers KV) und teile sie per Link, auf Wunsch mit Ablaufdatum oder Passwort. Kostenlos und Open Source.",
    heading: "Was ist CF Drop?",
    intro:
      "CF Drop ist ein kostenloses Open-Source-Tool zum Teilen von Dateien. Es speichert sie in deinem eigenen Cloudflare-Konto und gibt dir einen Link zum Verschicken. Wer den Link bekommt, braucht kein Konto.",
    stepsHeading: "So funktioniert es",
    steps: [
      "Melde dich mit deinem Cloudflare-Konto an.",
      "Wähle eine Datei aus. Lege bei Bedarf ein Ablaufdatum oder ein Passwort fest.",
      "Verschicke den Link.",
    ],
    questions: [
      {
        question: "Wo liegen meine Dateien?",
        answer:
          "In Cloudflare R2 oder Workers KV, in deinem Konto. Diese Website reicht Uploads an Cloudflare weiter und behält keine Kopie. Deine Anmeldung wird nur in diesem Browser gespeichert.",
      },
      {
        question: "Brauche ich einen kostenpflichtigen Cloudflare-Tarif?",
        answer:
          "Nein. Ohne R2 landen Dateien bis 25 MB in Workers KV, das auch mit einem kostenlosen Konto funktioniert. Für deine Nutzung gelten die Limits und Preise von Cloudflare.",
      },
      {
        question: "Kann ich eine Datei später wieder entfernen?",
        answer:
          "Ja. Lösche sie unter „Dateien“ oder lege beim Hochladen ein Ablaufdatum fest. Geteilte Dateien bitten Suchmaschinen außerdem, sie nicht aufzulisten.",
      },
    ],
    appsHeading: "Desktop-App und Kommandozeile",
    apps: "Es gibt auch Apps für macOS, Windows und Linux sowie eine Version für die Kommandozeile:",
    download: "Bei GitHub herunterladen",
  },
  es: {
    description:
      "Sube archivos a tu propia cuenta de Cloudflare (R2 o Workers KV) y compártelos con un enlace, con caducidad o contraseña si quieres. Gratis y de código abierto.",
    heading: "¿Qué es CF Drop?",
    intro:
      "CF Drop es una herramienta gratuita y de código abierto para compartir archivos. Los guarda en tu propia cuenta de Cloudflare y te da un enlace para enviar. Quien lo recibe no necesita una cuenta.",
    stepsHeading: "Cómo funciona",
    steps: [
      "Inicia sesión con tu cuenta de Cloudflare.",
      "Elige un archivo. Si quieres, ponle fecha de caducidad o contraseña.",
      "Envía el enlace.",
    ],
    questions: [
      {
        question: "¿Dónde se guardan mis archivos?",
        answer:
          "En Cloudflare R2 o Workers KV, dentro de tu cuenta. Este sitio envía los archivos a Cloudflare y no guarda ninguna copia. Tu sesión se guarda solo en este navegador.",
      },
      {
        question: "¿Necesito un plan de pago de Cloudflare?",
        answer:
          "No. Sin R2, los archivos de hasta 25 MB van a Workers KV, que funciona con una cuenta gratuita. A tu uso se le aplican los límites y precios de Cloudflare.",
      },
      {
        question: "¿Puedo retirar un archivo más tarde?",
        answer:
          "Sí. Elimínalo en «Archivos» o ponle una fecha de caducidad al subirlo. Los archivos compartidos también piden a los buscadores que no los muestren.",
      },
    ],
    appsHeading: "App de escritorio y línea de comandos",
    apps: "También hay apps para macOS, Windows y Linux, y una versión para la línea de comandos:",
    download: "Descargar desde GitHub",
  },
  fr: {
    description:
      "Déposez un fichier sur votre propre compte Cloudflare (R2 ou Workers KV) et partagez-le par lien, avec expiration ou mot de passe. Gratuit et open source.",
    heading: "Qu'est-ce que CF Drop ?",
    intro:
      "CF Drop est un outil de partage de fichiers gratuit et open source. Il enregistre les fichiers sur votre propre compte Cloudflare et vous donne un lien à envoyer. Vos destinataires n'ont pas besoin de compte.",
    stepsHeading: "Comment ça marche",
    steps: [
      "Connectez-vous avec votre compte Cloudflare.",
      "Choisissez un fichier. Ajoutez une date d'expiration ou un mot de passe si vous le souhaitez.",
      "Envoyez le lien.",
    ],
    questions: [
      {
        question: "Où sont stockés mes fichiers ?",
        answer:
          "Dans Cloudflare R2 ou Workers KV, sur votre compte. Ce site transmet les fichiers à Cloudflare et n'en garde aucune copie. Votre connexion est enregistrée uniquement dans ce navigateur.",
      },
      {
        question: "Faut-il une offre Cloudflare payante ?",
        answer:
          "Non. Sans R2, les fichiers jusqu'à 25 Mo vont dans Workers KV, qui fonctionne avec un compte gratuit. Les limites et les tarifs de Cloudflare s'appliquent à votre utilisation.",
      },
      {
        question: "Puis-je retirer un fichier plus tard ?",
        answer:
          "Oui. Supprimez-le dans « Fichiers » ou fixez une date d'expiration lors de l'envoi. Les fichiers partagés demandent aussi aux moteurs de recherche de ne pas les référencer.",
      },
    ],
    appsHeading: "Application de bureau et ligne de commande",
    apps: "Il existe aussi des applications pour macOS, Windows et Linux, et une version en ligne de commande :",
    download: "Télécharger depuis GitHub",
  },
  ja: {
    description:
      "ファイルを自分の Cloudflare アカウント（R2 / Workers KV）にアップロードし、リンクで共有できる無料のオープンソースツールです。有効期限やパスワードも付けられます。",
    heading: "CF Drop とは",
    intro:
      "CF Drop は、無料で使えるオープンソースのファイル共有ツールです。ファイルを自分の Cloudflare アカウントに保存し、送るためのリンクを作ります。受け取る人にアカウントは要りません。",
    stepsHeading: "使い方",
    steps: [
      "Cloudflare アカウントでログインします。",
      "ファイルを選びます。必要なら有効期限やパスワードを付けます。",
      "リンクを送ります。",
    ],
    questions: [
      {
        question: "ファイルはどこに保存されますか？",
        answer:
          "自分のアカウントの Cloudflare R2 か Workers KV です。このサイトはファイルを Cloudflare に渡すだけで、コピーは残しません。ログイン情報はこのブラウザにだけ保存されます。",
      },
      {
        question: "Cloudflare の有料プランは必要ですか？",
        answer:
          "いいえ。R2 がなくても、25 MB までのファイルは無料アカウントで使える Workers KV に保存されます。利用量には Cloudflare の上限と料金が適用されます。",
      },
      {
        question: "あとから公開をやめられますか？",
        answer:
          "はい。「ファイル」から削除するか、アップロード時に有効期限を付けてください。共有したファイルは、検索結果に載せないよう検索エンジンにも伝えています。",
      },
    ],
    appsHeading: "デスクトップアプリとコマンドライン",
    apps: "macOS・Windows・Linux 用のアプリと、コマンドライン版もあります。",
    download: "GitHub からダウンロード",
  },
  ko: {
    description:
      "내 Cloudflare 계정(R2 또는 Workers KV)에 파일을 올리고 링크로 공유하세요. 만료일과 비밀번호도 설정할 수 있는 무료 오픈 소스 도구입니다.",
    heading: "CF Drop이란?",
    intro:
      "CF Drop은 무료 오픈 소스 파일 공유 도구입니다. 파일을 내 Cloudflare 계정에 저장하고 보낼 수 있는 링크를 만들어 줍니다. 받는 사람은 계정이 없어도 됩니다.",
    stepsHeading: "사용 방법",
    steps: [
      "Cloudflare 계정으로 로그인합니다.",
      "파일을 선택합니다. 필요하면 만료일이나 비밀번호를 설정합니다.",
      "링크를 보냅니다.",
    ],
    questions: [
      {
        question: "파일은 어디에 저장되나요?",
        answer:
          "내 계정의 Cloudflare R2 또는 Workers KV에 저장됩니다. 이 사이트는 파일을 Cloudflare로 전달할 뿐 사본을 보관하지 않습니다. 로그인 정보는 이 브라우저에만 저장됩니다.",
      },
      {
        question: "Cloudflare 유료 요금제가 필요한가요?",
        answer:
          "아니요. R2가 없으면 25MB 이하의 파일은 무료 계정에서도 쓸 수 있는 Workers KV에 저장됩니다. 사용량에는 Cloudflare의 한도와 요금이 적용됩니다.",
      },
      {
        question: "나중에 파일을 내릴 수 있나요?",
        answer:
          "네. '파일'에서 삭제하거나 업로드할 때 만료일을 설정하세요. 공유한 파일은 검색 결과에 표시하지 않도록 검색 엔진에도 요청합니다.",
      },
    ],
    appsHeading: "데스크톱 앱과 명령줄",
    apps: "macOS, Windows, Linux용 앱과 명령줄 버전도 있습니다.",
    download: "GitHub에서 다운로드",
  },
  zh: {
    description:
      "把文件上传到您自己的 Cloudflare 账户（R2 或 Workers KV），通过链接分享，还可以设置有效期或密码。免费开源。",
    heading: "什么是 CF Drop？",
    intro:
      "CF Drop 是一款免费开源的文件分享工具。文件保存在您自己的 Cloudflare 账户中，并生成一个可以发送的链接。收到链接的人不需要账户。",
    stepsHeading: "使用方法",
    steps: [
      "使用您的 Cloudflare 账户登录。",
      "选择文件。需要时可以设置有效期或密码。",
      "发送链接。",
    ],
    questions: [
      {
        question: "文件保存在哪里？",
        answer:
          "保存在您账户的 Cloudflare R2 或 Workers KV 中。本网站只负责把文件转交给 Cloudflare，不会保留副本。登录信息只保存在此浏览器中。",
      },
      {
        question: "需要 Cloudflare 付费套餐吗？",
        answer:
          "不需要。没有启用 R2 时，25 MB 以内的文件会存入免费账户也能使用的 Workers KV。您的用量适用 Cloudflare 的限额和价格。",
      },
      {
        question: "以后可以撤下文件吗？",
        answer:
          "可以。在“文件”中删除，或在上传时设置有效期。分享的文件也会告知搜索引擎不要收录。",
      },
    ],
    appsHeading: "桌面应用和命令行",
    apps: "另有 macOS、Windows 和 Linux 应用，以及命令行版本：",
    download: "从 GitHub 下载",
  },
};
