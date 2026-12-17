<div align="center">

# cfdrop

**Cloudflare Workers + R2 + Workers KV 기반 BYOA(Bring Your Own Account) 정적 파일 호스팅 & 공유 도구**

외부 서버 불필요 · 런타임 의존성 없음 · 대화형 TUI & 스크립트용 CLI · 경량 네이티브 앱 & Web UI

[English](../README.md) | [日本語](./README.ja.md) | [简体中文](./README.zh.md) | **한국어** | [Español](./README.es.md) | [Français](./README.fr.md) | [Deutsch](./README.de.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](../LICENSE)
[![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%3E%3D22.18-339933.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)

</div>

---

## 왜 cfdrop인가요?

`cfdrop`은 로컬 정적 파일을 **사용자 본인의 Cloudflare 계정**에 직접 업로드하고 즉시 공개 URL로 공유할 수 있는 도구입니다. 파일, API 토큰, OAuth 세션을 제3자 호스팅 서비스에 맡길 필요가 없습니다.

- **100% BYOA & 간편한 스토리지**: Cloudflare REST API를 통해 Workers KV, R2 버킷을 자동 생성하고 Gateway Worker를 직접 배포합니다. **R2가 아직 활성화되지 않은 경우에도**(결제 수단이 없는 무료 계정 등) 최대 25 MB까지 **Workers KV 스토리지로 자동 폴백**되며, R2 활성화 시 자동으로 전환됩니다.
- **Cloudflare OAuth 2.0 내장**: `cfdrop login`(브라우저 + PKCE) 또는 `cfdrop login --device`(SSH / OrbStack VM / 컨테이너용)로 로그인할 수 있으며 자동 토큰 갱신 및 Account ID 자동 감지를 지원합니다. CI/CD용 정적 API 토큰도 사용할 수 있습니다.
- **대화형 TUI + 고속 CLI**: 인수 없이 `cfdrop`을 실행하면 대시보드에서 설정 변경, 마법사 업로드(드래그 앤 드롭 경로 자동 정리), 파일 관리, 국가별 접속 통계 막대 그래프, Worker 배포를 바로 수행할 수 있습니다.
- **경량 네이티브 앱 & Web UI**: 저장소 루트에 macOS / Linux / Windows용 경량 네이티브 실행 파일(약 7–8 MB, Go + OS WebView)이 포함되어 있으며, 로컬 Web GUI(`npm run web`)도 지원합니다.
- **엣지 전송 기능**: 만료 시간(`1h`, `24h`, `7d`, ISO-8601), 클라이언트 솔트 **PBKDF2-SHA256** 비밀번호 보호 + HMAC-SHA256 서명 `HttpOnly` 쿠키, `Cache-Control` 설정, 논블로킹 접속 로그(`ctx.waitUntil`).
- **7개 언어 지원 (i18n)**: 영어 기본(`en`) 및 **일본어(`ja`), 중국어 간체(`zh`), 한국어(`ko`), 스페인어(`es`), 프랑스어(`fr`), 독일어(`de`)** 지원.

---

## 빠른 시작

### 방법 A: 빌드된 네이티브 앱 실행 (저장소 루트)

- **macOS (Apple Silicon)**: [`darwin-arm64/cfdrop`](../darwin-arm64/) (`cfdrop` 및 `cfdrop.app`)
- **macOS (Intel)**: [`darwin-x64/cfdrop`](../darwin-x64/)
- **Linux (x86_64)**: [`linux-amd64/cfdrop`](../linux-amd64/)
- **Linux (ARM64)**: [`linux-arm64/cfdrop`](../linux-arm64/)
- **Windows (x64)**: [`windows-amd64/cfdrop.exe`](../windows-amd64/)
- **Windows (ARM64)**: [`windows-arm64/cfdrop.exe`](../windows-arm64/)

```bash
# macOS (Apple Silicon) 예시
open ./darwin-arm64/cfdrop.app
# 또는 터미널에서 실행
./darwin-arm64/cfdrop
```

> 독립형 CLI 바이너리는 **GitHub Releases**에서 다운로드하거나 `npm run build:bin`으로 로컬 빌드할 수 있습니다(`dist/bin/` 출력).

### 방법 B: 소스에서 실행 (Node.js >= 22.18)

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
cfdrop deploy [--rotate-secret]         # Gateway Worker 배포
```

정적 토큰 환경 변수: `CF_ACCOUNT_ID`, `CF_API_TOKEN`. 설정 우선순위: CLI 플래그 > 환경 변수 > `.cfdroprc.json` / `cfdrop.config.json` > `~/.config/cfdrop/config.json` > 기본값.

---

## 프로젝트 구조

```text
cfdrop/
├── .github/workflows/          # CI (Node 22/24) 및 릴리스 워크플로
├── darwin-arm64/               # macOS Apple Silicon 네이티브 바이너리 & cfdrop.app
├── darwin-x64/                 # macOS Intel 네이티브 바이너리
├── linux-amd64/                # Linux x86_64 네이티브 바이너리
├── linux-arm64/                # Linux ARM64 네이티브 바이너리
├── windows-amd64/              # Windows x64 네이티브 실행 파일
├── windows-arm64/              # Windows ARM64 네이티브 실행 파일
├── docs/                       # 아키텍처 문서 & 7개 언어 README
├── examples/                   # 설정 예제 & Core SDK 사용 예제
├── scripts/                    # 크로스 OS CLI 바이너리 빌더 (Bun)
├── src/
│   ├── cli/                    # 대화형 TUI / CLI 명령어 / 7개 언어 카탈로그
│   ├── app/                    # 경량 네이티브 데스크톱 앱 (Go + OS WebView)
│   ├── web/                    # 로컬 Web GUI & Node API 서버
│   ├── ui/                     # 공유 React UI & 테마 토큰
│   ├── core/                   # Cloudflare API / OAuth / 배포 / 업로더
│   ├── shared/                 # 공유 타입 / 암호화 / MIME / 파서 / i18n
│   └── worker/                 # Cloudflare Gateway Worker
└── tests/                      # 단위 및 E2E 테스트
```

## 개발 및 빌드

```bash
npm run typecheck:all  # 전체 워크스페이스 TypeScript 검사
npm test               # Node.js 테스트 실행
npm run test:app       # Go 네이티브 백엔드 테스트 실행
npm run build:all      # CLI, Web, 네이티브 앱 빌드
npm run build:bin      # 독립형 CLI 바이너리 빌드 -> dist/bin/
```

## 라이선스

[MIT](../LICENSE)
