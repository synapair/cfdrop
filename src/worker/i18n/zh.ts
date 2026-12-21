import type { WorkerMessages } from "./en.ts";

export const zh: WorkerMessages = {
  statusActiveBadge: "运行中",
  rootDesc: "此地址用于提供通过 CF Drop 分享的文件。要查看文件，请打开别人发给您的链接。",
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
  madeBy: "开发者：",
};
