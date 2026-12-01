import "server-only";

import nodemailer from "nodemailer";
import { emailAddress } from "@/lib/email-address";

export class NotificationEmailError extends Error {
  constructor(readonly retryable: boolean) {
    super("原型更新邮件投递失败");
  }
}

function smtpConfiguration() {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT?.trim() || 587);
  const from = process.env.SMTP_FROM?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASSWORD;
  if (!host || !from || !emailAddress.safeParse(from).success || !Number.isInteger(port) || port < 1 || port > 65535 ||
      Boolean(user) !== Boolean(pass)) return null;
  return { host, port, from, auth: user && pass ? { user, pass } : undefined };
}

export function isNotificationEmailConfigured() {
  return smtpConfiguration() !== null;
}

function isTemporarySmtpFailure(error: unknown) {
  if (!error || typeof error !== "object") return false;
  if ("responseCode" in error && typeof error.responseCode === "number") {
    return (error.responseCode >= 400 && error.responseCode < 500) || error.responseCode === 503;
  }
  return "code" in error && (error.code === "ECONNECTION" || error.code === "ETIMEDOUT" ||
    error.code === "ESOCKET" || error.code === "EDNS");
}

export async function sendProjectUpdateEmail(
  recipient: string,
  update: { projectName: string; version: number; url: string },
) {
  const config = smtpConfiguration();
  if (!config || !emailAddress.safeParse(recipient).success) throw new NotificationEmailError(false);

  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    auth: config.auth,
    secure: config.port === 465,
    requireTLS: config.port !== 465,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    dnsTimeout: 10_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  const projectName = update.projectName.replace(/\p{C}+/gu, " ").trim();
  try {
    const result = await transporter.sendMail({
      from: { name: "氧屋产品托管平台", address: config.from },
      to: [{ name: "", address: recipient }],
      subject: `「${projectName}」已发布 V${update.version}`,
      text: `你关注的原型「${projectName}」已发布 V${update.version}。\n\n查看该版本及变更报告\n${update.url}\n\n可在平台取消关注，或在个人资料中清空通知邮箱。`,
    });
    if (!result.accepted.length) throw new NotificationEmailError(false);
  } catch (error) {
    throw new NotificationEmailError(isTemporarySmtpFailure(error));
  }
}
