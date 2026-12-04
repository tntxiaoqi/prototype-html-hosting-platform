import { constants } from "node:fs";
import { lstat, open, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";
import { findPrototypeEntryPath } from "../lib/prototype-entry";
import {
  documentFileFormat, documentImageMimeType, maxDocumentBytes, maxDocumentImageBytes, maxMcpDocumentImageBytes,
} from "../lib/project-document-types";

const maxUploadBytes = 50 * 1024 * 1024;
const archiveDate = new Date("1980-01-01T00:00:00.000Z");
const sizeError = "原型文件或目录超过 50 MiB，请缩减后重试。";

function isWithin(root: string, file: string) {
  const relative = path.relative(root, file);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

export function localRootPaths(roots: { uri: string }[]) {
  return roots.flatMap(({ uri }) => {
    try {
      return [fileURLToPath(uri)];
    } catch {
      return [];
    }
  });
}

async function checkedRoot(candidate: string) {
  if (!path.isAbsolute(candidate)) throw new Error("OXYGEN_MCP_WORKSPACE 需要配置为本机绝对路径。");
  const root = await realpath(candidate).catch(() => null);
  if (!root || !(await stat(root)).isDirectory()) throw new Error("工作区不存在或不是目录，请检查客户端配置。");
  return root;
}

async function selectSource(input: string, roots: string[]) {
  if (!roots.length) throw new Error("当前客户端未提供工作区，请在 MCP 配置中填写 OXYGEN_MCP_WORKSPACE。");
  const canonicalRoots = await Promise.all(roots.map(checkedRoot));
  const sources = new Set<string>();
  let withinWorkspace = false;
  for (const [index, root] of canonicalRoots.entries()) {
    const candidate = path.resolve(root, input);
    const configuredRoot = roots[index];
    if (!isWithin(root, candidate) && !isWithin(configuredRoot, candidate)) continue;
    withinWorkspace = true;
    const resolved = await realpath(candidate).catch(() => null);
    if (!resolved) continue;
    if (!isWithin(root, resolved)) throw new Error("文件链接指向工作区之外。");
    if ((await lstat(candidate)).isSymbolicLink()) throw new Error("上传路径包含符号链接或目录链接。");
    sources.add(resolved);
  }
  if (!withinWorkspace) throw new Error("上传路径必须位于已授权的工作区内。");
  if (!sources.size) throw new Error("工作区中找不到指定的文件或目录。");
  if (sources.size > 1) throw new Error("多个工作区中都存在该路径，请提供文件或目录的绝对路径。");
  return [...sources][0];
}

async function readRegularFile(file: string, allowance: number, oversizedMessage = sizeError) {
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const metadata = await handle.stat();
    if (!metadata.isFile()) throw new Error("只支持常规文件。");
    if (metadata.size > allowance) throw new Error(oversizedMessage);
    const bytes = Buffer.alloc(metadata.size + 1);
    let bytesRead = 0;
    while (bytesRead < bytes.length) {
      const result = await handle.read(bytes, bytesRead, bytes.length - bytesRead, null);
      if (result.bytesRead === 0) break;
      bytesRead += result.bytesRead;
    }
    if (bytesRead !== metadata.size) throw new Error("上传文件正在变化，请等待文件写入完成后重试。");
    return bytes.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

function isPrivateWorkspaceEntry(name: string) {
  return /^(?:\.git|\.codex|\.cursor|node_modules|\.env(?:\..*)?|\.npmrc)$/i.test(name);
}

async function zipDirectory(directory: string) {
  const zip = new JSZip();
  let remaining = maxUploadBytes;
  async function addDirectory(current: string, prefix = "") {
    const entries = await readdir(current);
    for (const name of entries.sort()) {
      if (isPrivateWorkspaceEntry(name)) continue;
      const file = path.join(current, name);
      const entryPath = `${prefix}${name}`;
      const metadata = await lstat(file);
      if (metadata.isSymbolicLink() || !(isWithin(directory, await realpath(file)))) {
        throw new Error("静态目录包含符号链接或目录链接。");
      }
      if (metadata.isDirectory()) {
        await addDirectory(file, `${entryPath}/`);
        continue;
      }
      if (!metadata.isFile()) throw new Error("静态目录包含非常规文件。");
      const bytes = await readRegularFile(file, remaining);
      remaining -= bytes.length;
      zip.file(entryPath, bytes, { date: archiveDate, createFolders: false });
    }
  }
  await addDirectory(directory);
  if (!findPrototypeEntryPath(Object.keys(zip.files))) {
    throw new Error("静态目录根部需要 index.html 或 preview.html。");
  }
  const compressed = await zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" });
  if (compressed.byteLength > maxUploadBytes) throw new Error(sizeError);
  return new File([compressed], `${path.basename(directory) || "prototype"}.zip`);
}

export async function readPrototypeSource(input: string, roots: string[]) {
  const source = await selectSource(input, roots);
  const metadata = await lstat(source);
  if (metadata.isDirectory()) return zipDirectory(source);
  if (!metadata.isFile() || !/\.(?:html?|zip|rar)$/i.test(source)) {
    throw new Error("请选择 HTML、ZIP、RAR 文件或静态产物目录。");
  }
  const bytes = await readRegularFile(source, maxUploadBytes);
  if (!bytes.length) throw new Error("上传文件为空。");
  return new File([new Uint8Array(bytes)], path.basename(source));
}

export async function readMarkdownSource(input: string, roots: string[]) {
  return readDocumentSource(input, roots, "markdown");
}

export async function readDocumentSource(input: string, roots: string[], expected?: "markdown" | "html") {
  const source = await selectSource(input, roots);
  const format = documentFileFormat(source);
  if ((format !== "markdown" && format !== "html") || (expected && format !== expected) || !(await lstat(source)).isFile()) {
    throw new Error(expected === "markdown"
      ? "请选择工作区内 UTF-8 编码的 .md 文件。"
      : "请选择工作区内格式匹配的 UTF-8 Markdown 或 HTML 文件。");
  }
  const bytes = await readRegularFile(source, maxDocumentBytes, "文本文档不能超过 1 MiB。");
  return new File([new Uint8Array(bytes)], path.basename(source));
}

export async function readDocumentImageSources(inputs: string[], roots: string[]) {
  const files: File[] = [];
  let remaining = maxMcpDocumentImageBytes;
  for (const input of inputs) {
    const source = await selectSource(input, roots);
    const mimeType = documentImageMimeType(source);
    if (!mimeType) throw new Error("请选择工作区内的 PNG、JPEG、WebP 或 GIF 图片。");
    const bytes = await readRegularFile(source, Math.min(remaining, maxDocumentImageBytes), "每张图片不能超过 5 MiB，图片总大小不能超过 50 MiB。");
    remaining -= bytes.byteLength;
    files.push(new File([new Uint8Array(bytes)], path.basename(source), { type: mimeType }));
  }
  return files;
}
