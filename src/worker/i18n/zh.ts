import type { WorkerMessages } from "./en.ts";

export const zh: WorkerMessages = {
  statusActiveBadge: "边缘分发运行中",
  rootDesc: "BYOA 静态文件分发 Worker 正在 Cloudflare Edge 上运行。请直接打开分享的文件链接。",
  notFoundTitle: "404 未找到",
  notFoundDesc: "请求的文件不存在或已被删除。",
  missingBodyDesc: "在存储中找不到该文件内容。",
  expiredTitle: "链接已过期",
  expiredDesc: "此分享链接已超过有效期，无法再访问该文件。",
  configErrorTitle: "配置错误",
  configErrorDesc: "Worker 未配置 AUTH_SECRET，请使用 cfdrop deploy 重新部署。",
  authPageTitle: "需要密码",
  authHeading: "此文件受密码保护",
  authDesc: "请输入访问密码以解锁并查看此文件。",
  authLabel: "密码",
  authPlaceholder: "输入访问密码",
  authSubmit: "验证并打开文件",
  authWrongPassword: "密码不正确，请重试。",
  poweredBy: "Powered by CF Drop",
};
