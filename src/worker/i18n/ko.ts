import type { WorkerMessages } from "./en.ts";

export const ko: WorkerMessages = {
  statusActiveBadge: "엣지 배포 실행 중",
  rootDesc: "BYOA 정적 파일 배포 Worker가 Cloudflare Edge에서 실행 중입니다. 공유된 파일 URL로 직접 접속해 주세요.",
  notFoundTitle: "404 찾을 수 없음",
  notFoundDesc: "요청한 파일이 존재하지 않거나 삭제되었습니다.",
  missingBodyDesc: "스토리지에서 파일 본문을 찾을 수 없습니다.",
  expiredTitle: "링크가 만료되었습니다",
  expiredDesc: "이 공유 링크는 유효 기간이 지나 더 이상 접근할 수 없습니다.",
  configErrorTitle: "설정 오류",
  configErrorDesc: "Worker에 AUTH_SECRET이 설정되지 않았습니다. cfdrop deploy로 다시 배포해 주세요.",
  authPageTitle: "비밀번호 인증",
  authHeading: "비밀번호로 보호된 파일",
  authDesc: "이 파일을 열람하려면 접근 비밀번호를 입력하세요.",
  authLabel: "비밀번호",
  authPlaceholder: "접근 비밀번호 입력",
  authSubmit: "인증하고 파일 열기",
  authWrongPassword: "비밀번호가 올바르지 않습니다. 다시 시도해 주세요.",
  poweredBy: "Powered by CF Drop",
};
