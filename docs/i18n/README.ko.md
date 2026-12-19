<div align="center">

# CF Drop

**Cloudflare Workers + R2 + Workers KV 기반 BYOA(Bring Your Own Account) 정적 파일 호스팅 & 공유 도구**

외부 서버 불필요 · 런타임 의존성 없음 · 대화형 TUI & 스크립트용 CLI · 경량 네이티브 앱 & Web UI

[English](../../README.md) | [日本語](./README.ja.md) | [简体中文](./README.zh.md) | **한국어** | [Español](./README.es.md) | [Français](./README.fr.md) | [Deutsch](./README.de.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](../../LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)

</div>

---

## 왜 CF Drop인가요?

**CF Drop**(CLI 및 패키지 이름: `cfdrop`)은 로컬 정적 파일을 **사용자 본인의 Cloudflare 계정**에 직접 업로드하고 즉시 공개 URL로 공유할 수 있는 도구입니다. 파일, API 토큰, OAuth 세션을 제3자 호스팅 서비스에 맡길 필요가 없습니다.

- **100% BYOA & 간편한 스토리지**: Cloudflare REST API를 통해 Workers KV(기본값 `cfdrop`), R2 버킷(기본값 `cfdrop`)을 자동 생성하고 엣지 Worker(기본값 `cfdrop`)를 직접 배포합니다. **R2가 아직 활성화되지 않은 경우에도** 최대 25 MB까지 **Workers KV 스토리지로 자동 폴백**되며, R2 활성화 시 자동으로 전환됩니다.
- **Cloudflare OAuth 2.0 내장**: `cfdrop login`(브라우저 + PKCE) 또는 `cfdrop login --device`(SSH / OrbStack VM / 컨테이너용)로 로그인할 수 있으며 자동 토큰 갱신 및 Account ID 자동 감지를 지원합니다. CI/CD용 정적 API 토큰도 사용할 수 있습니다.
- **대화형 TUI + 고속 CLI**: 인수 없이 `cfdrop`을 실행하면 대시보드에서 설정 변경, 마법사 업로드(드래그 앤 드롭 경로 자동 정리), 파일 관리, 국가별 접속 통계 막대 그래프, Worker 배포를 바로 수행할 수 있습니다.
- **경량 네이티브 앱 & Web UI**: macOS(`CF Drop.app`) / Linux / Windows용 경량 네이티브 데스크톱 앱(약 7–8 MB, Go + OS WebView)과 로컬 Web UI(`npm run web`)를 지원합니다.
- **엣지 전송 기능**: 만료 시간(`1h`, `24h`, `7d`, ISO-8601), 클라이언트 솔트 **PBKDF2-SHA256** 비밀번호 보호 + HMAC-SHA256 서명 `HttpOnly` 쿠키(`cfdrop_auth`), `If-None-Match`(`304 Not Modified`), `?dl=1` 다운로드, `Cache-Control` 설정, 논블로킹 접속 로그(`ctx.waitUntil`).
- **7개 언어 지원 (i18n)**: 영어 기본(`en`) 및 **일본어(`ja`), 중국어 간체(`zh`), 한국어(`ko`), 스페인어(`es`), 프랑스어(`fr`), 독일어(`de`)** 지원.

---

## 빠른 시작

### 패키지 매니저로 설치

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

### 사전 빌드된 바이너리 및 소스 실행

[**GitHub Releases**](https://github.com/synapair/cfdrop/releases)에서 CLI 및 네이티브 앱을 다운로드하거나 소스에서 실행할 수 있습니다:

```bash
git clone https://github.com/synapair/cfdrop.git
cd cfdrop
npm install
npm start
```

---

## 인증 및 CLI 사용법

```bash
cfdrop login [--device]                 # OAuth 2.0 로그인
cfdrop logout / cfdrop whoami           # 로그아웃 / 세션 확인
cfdrop upload ./report.pdf              # 파일 업로드
cfdrop upload ./proposal.pdf --slug q4/proposal.pdf --cache 7d --expires 24h --password "secret" --track
cfdrop list [--json]                    # 파일 목록
cfdrop stats <slug> [--json]            # 접속 통계
cfdrop delete <slug>                    # 파일 삭제
cfdrop deploy [--rotate-secret]         # Worker 배포
```

환경 변수: `CFDROP_ACCOUNT_ID`(또는 `CF_ACCOUNT_ID`), `CFDROP_API_TOKEN`(또는 `CF_API_TOKEN`), `CFDROP_LANG`. 우선순위: CLI 플래그 > 환경 변수 > `.cfdroprc.json` / `cfdrop.config.json` > `~/.config/cfdrop/config.json` > 기본값(`cfdrop`).

---

## 개발 및 빌드

```bash
npm run check          # 저장소 검증 + 전체 TypeScript 검사 + Node & Go 테스트
npm run build:all      # Worker, CLI, Web, 네이티브 앱 빌드
npm run build:bin      # 독립형 CLI 바이너리 빌드 -> dist/bin/
```

아키텍처 상세는 [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md), 패키지 배포 가이드는 [`docs/PACKAGING.md`](../PACKAGING.md)를 참조하세요.

## 라이선스

[MIT](../../LICENSE)
