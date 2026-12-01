import nextEnv from "@next/env";
import { isIPv4 } from "node:net";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const errors = [];
if (!process.env.DATABASE_URL) errors.push("缺少 DATABASE_URL");
if (!process.env.SESSION_SIGNING_SECRET || process.env.SESSION_SIGNING_SECRET.length < 32) {
  errors.push("SESSION_SIGNING_SECRET 至少需要 32 个字符");
}
if (!process.env.SHARE_PASSWORD_ENCRYPTION_KEY || process.env.SHARE_PASSWORD_ENCRYPTION_KEY.length < 32) {
  errors.push("SHARE_PASSWORD_ENCRYPTION_KEY 至少需要 32 个字符");
}
if (process.env.SHARE_PASSWORD_ENCRYPTION_KEY === process.env.SESSION_SIGNING_SECRET) {
  errors.push("分享密码加密密钥不能与会话签名密钥相同");
}
const temporaryIpDeployment = process.env.ALLOW_HTTP_AUTH === "true";
const ipDeployment = ["MANAGE_URL", "DEMO_URL"].every((name) => {
  try {
    return isIPv4(new URL(process.env[name]).hostname);
  } catch {
    return false;
  }
});
for (const name of ["MANAGE_URL", "DEMO_URL"]) {
  const value = process.env[name];
  try {
    const url = value && new URL(value);
    const allowHttp = temporaryIpDeployment && url?.protocol === "http:" && isIPv4(url.hostname);
    if (!url || (url.protocol !== "https:" && !allowHttp)) throw new Error();
  } catch {
    errors.push(`${name} 必须是有效的 HTTPS 地址，或在明确的 IP 临时部署中配合 ALLOW_HTTP_AUTH=true 使用 HTTP`);
  }
}
if (ipDeployment && process.env.AUTH_COOKIE_DOMAIN) {
  errors.push("IP 部署需留空 AUTH_COOKIE_DOMAIN");
} else if (!ipDeployment && !process.env.AUTH_COOKIE_DOMAIN?.startsWith(".")) {
  errors.push("AUTH_COOKIE_DOMAIN 必须是以点开头的根域名，例如 .example.com");
}

if (errors.length) {
  console.error(`生产环境配置校验失败：\n- ${errors.join("\n- ")}`);
  process.exit(1);
}

console.log("生产环境配置校验通过");
