<div align="center">

<img src="../../src/app/packaging/app-icon.svg" width="84" height="84" alt="CF Drop 로고" />

# CF Drop

**내 Cloudflare 계정에서 몇 초 만에 파일을 공유하세요.**

CF Drop은 **내** 계정의 Cloudflare Workers, R2, Workers KV에 파일을 업로드하고 공개 링크를 만들어 줍니다.<br />
파일은 내 계정 안에만 저장되고, 로그인도 이미 쓰고 있는 Cloudflare 계정으로 하면 됩니다. CLI, 대화형 TUI, 데스크톱 앱, 로컬 웹 UI로 사용할 수 있습니다. 설치 없이 [브라우저에서 사용](https://cfdrop.synapair.com/ko/)할 수도 있습니다.

[![npm](https://img.shields.io/npm/v/cfdrop-cli?color=f47d20&label=npm)](https://www.npmjs.com/package/cfdrop-cli)
[![CI](https://github.com/synapair/cfdrop/actions/workflows/ci.yml/badge.svg)](https://github.com/synapair/cfdrop/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/synapair/cfdrop?color=f47d20)](https://github.com/synapair/cfdrop/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](../../LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.18-339933.svg)](https://nodejs.org/)

[English](../../README.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md) · [日本語](./README.ja.md) · **한국어** · [简体中文](./README.zh.md)

</div>

> 이 문서는 번역본입니다. 기준 문서는 [영어 README](../../README.md)입니다.

---

## 특징

파일은 CF Drop이 내 Cloudflare 계정에 만드는 Worker, R2 버킷, KV 네임스페이스(기본 이름은 모두 `cfdrop`)에 저장됩니다. 업로드는 내 컴퓨터에서 Cloudflare API로 바로 전송되므로, 다른 누구도 파일이나 토큰을 맡아 두지 않습니다.

- **아직 R2가 없어도 괜찮습니다.** R2를 활성화하지 않았다면(예: 결제 수단을 등록하지 않은 무료 계정) 25 MB 이하 파일은 Workers KV에 저장됩니다. R2를 활성화하면 이후 업로드는 자동으로 R2를 사용합니다.
- **링크는 내가 정한 대로.** 만료 시간(`1h`, `24h`, `7d` 또는 ISO 8601 날짜)을 정하거나, 비밀번호를 걸거나, 조회수와 접속 국가를 기록할 수 있습니다.

그 밖에:

- Cloudflare OAuth로 로그인할 수 있습니다. 브라우저(PKCE) 외에 SSH 세션, VM, 컨테이너에서는 다른 기기의 브라우저에 표시된 코드를 붙여넣습니다. CI에서는 권한을 제한한 API 토큰도 쓸 수 있습니다.
- CLI, 대화형 TUI, 데스크톱 앱(macOS, Windows, Linux), 로컬 웹 UI. 설정과 업로드 기록은 모두 공유됩니다.
- 영어, 독일어, 스페인어, 프랑스어, 일본어, 한국어, 중국어 간체. 링크를 연 사람이 보는 페이지도 포함됩니다.
- 기술적인 내용: 솔트를 적용한 PBKDF2-SHA256과 서명된 `HttpOnly` 쿠키, `Cache-Control` 프리셋, `ETag` / `304`, `?dl=1` 강제 다운로드, 응답 이후에 실행되는 접속 기록(`ctx.waitUntil`).

## 설치

| 방법 | 명령어 |
| :--- | :--- |
| npm (Node.js 22.18 이상) | `npm install -g cfdrop-cli` |
| 설치 없이 실행 | `npx cfdrop-cli` |
| Homebrew CLI (macOS, Linux) | `brew install synapair/tap/cfdrop` |
| Homebrew 데스크톱 앱 (macOS) | `brew install --cask synapair/tap/cfdrop` |
| 데스크톱 앱 (Linux: Ubuntu, Debian, Fedora, openSUSE) | `curl -fsSL https://cfdrop.synapair.com/install.sh \| sh` |
| Scoop (Windows) | `scoop bucket add synapair https://github.com/synapair/scoop-bucket`<br />`scoop install synapair/cfdrop` |
| Nix | `nix run github:synapair/cfdrop` |

npm 패키지 이름은 `cfdrop-cli`이며 `cfdrop` 명령어가 설치됩니다.

macOS, Linux, Windows용 바이너리, 데스크톱 앱, Linux `.deb` / `.rpm` / `.apk` 패키지는 각 [GitHub 릴리스](https://github.com/synapair/cfdrop/releases)에 `SHA256SUMS.txt`와 함께 첨부됩니다.

## 빠른 시작

```bash
cfdrop login              # 브라우저에서 Cloudflare에 로그인
cfdrop ./report.pdf       # 파일 업로드; 공개 URL이 출력되고 복사됩니다
```

첫 업로드 때 Worker, KV 네임스페이스, R2 버킷(R2가 활성화된 경우)이 자동으로 만들어집니다.

인수 없이 `cfdrop`을 실행하면 대화형 대시보드가 열립니다. 로그인, 설정과 언어 변경, 파일 업로드, 호스팅 중인 파일 탐색, 접속 통계 확인을 할 수 있습니다.

## 인증

### Cloudflare OAuth (권장)

```bash
cfdrop login              # 브라우저 로그인 (PKCE, 콜백 주소 http://127.0.0.1:8976)
cfdrop login --remote     # 다른 기기에서 승인하고 코드 붙여넣기 (SSH, VM, 컨테이너용)
cfdrop whoami             # 현재 세션 표시
cfdrop logout             # 토큰을 폐기하고 로그아웃
```

CF Drop은 다음 권한을 가진 공개 OAuth 클라이언트를 사용합니다: `workers-scripts.edit`, `workers-scripts.admin`, `workers-kv-storage.write`, `workers-r2-bucket-item.write`, `workers-r2.write`, `account-settings.read`, `user-details.read`, `offline_access`.

토큰은 `~/.config/cfdrop/oauth-tokens.json`(권한 `0600`)에만 저장되며 프로젝트 파일에는 절대 저장되지 않습니다. 자체 OAuth 클라이언트를 쓰려면 `--client-id <id>`를 전달하거나 `CF_OAUTH_CLIENT_ID`를 설정하세요.

### API 토큰 (CI 및 자동화)

**Cloudflare 대시보드 → My Profile → API Tokens**에서 다음 계정 권한을 가진 사용자 지정 토큰을 만드세요.

| 권한 | 접근 수준 |
| :--- | :--- |
| Workers Scripts | Edit |
| Workers KV Storage | Edit |
| Workers R2 Storage | Edit |

그런 다음 설정합니다.

```bash
export CFDROP_ACCOUNT_ID="your-account-id"
export CFDROP_API_TOKEN="your-api-token"
```

## CLI 사용법

```bash
# 업로드
cfdrop upload ./proposal.pdf \
  --slug q4/proposal.pdf \
  --cache 7d \
  --expires 24h \
  --password "secret-passphrase" \
  --track

# 호스팅 중인 파일 관리
cfdrop list [--json]
cfdrop stats q4/proposal.pdf [--json]
cfdrop delete q4/proposal.pdf

# Worker
cfdrop deploy [--worker <name>] [--rotate-secret]
cfdrop deploy --emit-worker ./cfdrop-worker.js

# 설정
cfdrop setup
cfdrop config [show | init --global]
```

모든 명령어와 옵션은 `cfdrop --help`로 확인할 수 있습니다.

## 데스크톱 앱과 웹 UI

데스크톱 앱은 플랫폼별 네이티브 앱(macOS는 SwiftUI, Windows는 WPF, Linux는 GTK 4)이며 CLI와 같은 TypeScript 코어를 사용합니다. 어느 쪽에서 업로드해도 동작은 같습니다.

| 플랫폼 | 세부 사항 |
| :--- | :--- |
| macOS (arm64, x64) | `CF Drop.app`(`.zip` 또는 `.dmg`). Finder 빠른 동작, 창이나 Dock으로 끌어다 놓기, "다음으로 열기"를 지원합니다. |
| Windows (x64, arm64) | 설치 프로그램(`-setup.exe`). 탐색기 오른쪽 클릭 메뉴 항목을 지원합니다. |
| Linux (x64, arm64) | `.deb`, `.rpm` 또는 `.tar.gz`. GTK 4.14 이상이 필요합니다(Ubuntu 24.04, Debian 13, Fedora 40). Nautilus(GNOME), Nemo(Cinnamon), Dolphin(KDE) 메뉴 항목을 지원합니다. |

### 오른쪽 클릭으로 공유

처음 실행하면 CF Drop이 파일 관리자의 오른쪽 클릭 메뉴에 두 항목을 추가합니다.

- **CF Drop으로 공유**: 선택한 파일을 기본 설정으로 바로 업로드하고, 링크를 클립보드에 복사한 뒤 알림을 표시합니다. 작은 창에 진행 상황과 링크가 나타납니다.
- **CF Drop에서 열기**: 파일을 앱에서 열어 만료 시간, 비밀번호, 사용자 지정 URL을 먼저 설정할 수 있습니다.

위치: macOS는 Finder에서 오른쪽 클릭 > **빠른 동작**, Windows는 탐색기에서 오른쪽 클릭(Windows 11에서는 **추가 옵션 표시** 안), Linux는 Nautilus에서 오른쪽 클릭 > **스크립트**, Nemo와 Dolphin에서는 메뉴에 바로 표시됩니다. 항목 이름은 앱 언어를 따릅니다(macOS에서는 시스템 언어).

### 소스에서 실행

```bash
npm run native:mac -- --run   # 데스크톱 앱을 빌드하고 실행 (macOS)
npm run web                   # 로컬 웹 UI를 http://127.0.0.1:4173 에서 실행
```

## 설정

설정은 다음 순서로 적용됩니다(위쪽이 우선).

1. `--worker`, `--storage`, `--lang`, `--client-id` 같은 CLI 옵션
2. `CFDROP_ACCOUNT_ID`, `CFDROP_API_TOKEN`, `CFDROP_WORKER_NAME`, `CFDROP_R2_BUCKET`, `CFDROP_CUSTOM_DOMAIN`, `CFDROP_LANG` 같은 환경 변수
3. 프로젝트 설정: `.cfdroprc.json` 또는 `cfdrop.config.json` ([`examples/cfdrop.config.json`](../../examples/cfdrop.config.json) 참고)
4. 전역 설정: `~/.config/cfdrop/config.json`
5. 기본값: Worker, R2 버킷, KV 네임스페이스 이름은 `cfdrop`, 사이트 제목은 `CF Drop`

## 프로그래밍 SDK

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

전체 예제는 [`examples/sdk-usage.ts`](../../examples/sdk-usage.ts)에 있습니다.

## 언어

기본 언어는 영어입니다. 지원 로케일: `en`, `de`, `es`, `fr`, `ja`, `ko`, `zh`(중국어 간체).

- 대시보드, 데스크톱 앱, 웹 UI에서 재시작 없이 언어를 바꿀 수 있습니다.
- 명령어 하나에만 적용하려면 `--lang <코드>` 또는 `CFDROP_LANG=<코드>`를 사용하세요.
- 방문자가 보는 페이지(비밀번호, 만료, 찾을 수 없음)는 방문자의 브라우저 언어(`Accept-Language`)를 따릅니다.

언어를 추가하는 방법은 [`CONTRIBUTING.md`](../../CONTRIBUTING.md#adding-a-new-language-i18n)를 참고하세요.

## 개발

```bash
git clone https://github.com/synapair/cfdrop.git
cd cfdrop
npm install

npm start             # 소스에서 CLI 실행
npm run dev:web       # 라이브 리로드 웹 UI
npm run check         # 저장소 감사, 타입 검사, 테스트
npm run build:all     # Worker 번들, CLI/SDK, 웹 UI, 데스크톱 앱 빌드
```

프로젝트 구조, 저장소 스키마, 보안 모델은 [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md)에, 릴리스 패키징은 [`docs/PACKAGING.md`](../PACKAGING.md)에 설명되어 있습니다.

## 기여하기

버그 신고, 아이디어, 풀 리퀘스트를 환영합니다. 풀 리퀘스트를 열기 전에 [`CONTRIBUTING.md`](../../CONTRIBUTING.md)를 읽어 주세요.

## 보안

취약점은 공개 이슈에 올리지 마세요. 비공개로 제보하는 방법은 [`SECURITY.md`](../../SECURITY.md)에 있습니다.

## 제작자

CF Drop은 [Synapair](https://synapair.com)가 만들었습니다.

## 라이선스

[MIT](../../LICENSE)
