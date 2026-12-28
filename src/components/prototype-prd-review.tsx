"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { withBasePath } from "@/lib/app-path";
import { copyText } from "@/lib/client-clipboard";
import { documentImageReference } from "@/lib/project-document-image-path";
import { documentNameKey, type DocumentDetail, type DocumentList } from "@/lib/project-document-types";
import styles from "./prototype-prd-review.module.css";

const Markdown = dynamic(() => import("./project-document-markdown"), {
  ssr: false,
  loading: () => <p role="status">正在加载 Markdown…</p>,
});

const prdWidthDefault = 42;
const prdWidthMin = 32;
const prdWidthMax = 65;

const widthKey = "prototype-review:prd-width";

function clampPrdWidth(width: number) {
  return Math.round(Math.min(prdWidthMax, Math.max(prdWidthMin, width)));
}

async function requestDocument<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { cache: "no-store", signal });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) {
    throw new Error(body?.message ?? "无法读取项目 PRD，请重试。");
  }
  return body as T;
}

async function loadPrd(endpoint: string, signal: AbortSignal): Promise<DocumentDetail | null> {
  const list = await requestDocument<DocumentList>(endpoint, signal);
  const summary = list.documents.find((document) => document.format === "markdown" && documentNameKey(document.name) === "prd.md");
  return summary ? requestDocument<DocumentDetail>(`${endpoint}/${encodeURIComponent(summary.id)}`, signal) : null;
}

async function imageDataUrl(url: string) {
  const response = await fetch(withBasePath(url));
  if (!response.ok) throw new Error("读取项目文档图片失败，请重试。");
  const blob = await response.blob();
  if (!/^image\/(?:png|jpeg|gif|webp|avif)$/i.test(blob.type)) throw new Error("项目文档图片格式无法导出。");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("读取项目文档图片失败，请重试。"));
    reader.readAsDataURL(blob);
  });
}

async function portableMarkdown(markdown: string, projectId: string) {
  const { fromMarkdown } = await import("mdast-util-from-markdown");
  const nodes: import("mdast").Nodes[] = [fromMarkdown(markdown)];
  const definitions = new Map<string, import("mdast").Definition>();
  const images: (import("mdast").Image | import("mdast").ImageReference)[] = [];
  while (nodes.length) {
    const node = nodes.pop()!;
    if (node.type === "definition") definitions.set(node.identifier, node);
    if (node.type === "image" || node.type === "imageReference") images.push(node);
    if ("children" in node) nodes.push(...node.children);
  }
  const urls = new Map<string, Promise<string>>();
  const replacements = await Promise.all(images.map(async (image) => {
    const definition = image.type === "image" ? image : definitions.get(image.identifier);
    const from = image.position?.start.offset;
    const to = image.position?.end.offset;
    if (!definition || from === undefined || to === undefined || documentImageReference(definition.url)?.projectId !== projectId) return null;
    let pending = urls.get(definition.url);
    if (!pending) {
      pending = imageDataUrl(definition.url);
      urls.set(definition.url, pending);
    }
    const alt = (image.alt ?? "").replace(/[\\[\]]/g, "\\$&").replace(/[\r\n]+/g, " ");
    const title = definition.title ? ` "${definition.title.replace(/[\\"]/g, "\\$&").replace(/[\r\n]+/g, " ")}"` : "";
    return { from, to, value: `![${alt}](${await pending}${title})` };
  }));
  return replacements.filter((entry) => entry !== null).sort((a, b) => b.from - a.from)
    .reduce((text, entry) => text.slice(0, entry.from) + entry.value + text.slice(entry.to), markdown);
}

export default function PrototypePrdReview({ projectId, initialMarkdown, previewUrl, projectName, frameSandbox, annotationToolbar }: {
  projectId: string;
  initialMarkdown: string;
  previewUrl: string;
  projectName: string;
  frameSandbox: string;
  annotationToolbar?: ReactNode;
}) {
  const endpoint = withBasePath(`/api/projects/${encodeURIComponent(projectId)}/documents`);
  const documentsPage = withBasePath(`/projects/${encodeURIComponent(projectId)}/documents`);
  const frame = useRef<HTMLIFrameElement>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const drag = useRef<{ offset: number; pointerId: number } | null>(null);
  const manualCopy = useRef<HTMLTextAreaElement>(null);
  const [panel, setPanel] = useState<"prototype" | "prd">("prototype");
  const [prdCollapsed, setPrdCollapsed] = useState(false);
  const [prdWidth, setPrdWidth] = useState(prdWidthDefault);
  const [resizing, setResizing] = useState(false);
  const [source, setSource] = useState<DocumentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [action, setAction] = useState<"copy" | "download" | null>(null);
  const [selectedMarkdown, setSelectedMarkdown] = useState<string | null>(null);
  const markdown = source?.markdown ?? initialMarkdown;

  useEffect(() => {
    const restoreWidth = requestAnimationFrame(() => {
      try {
        const stored = localStorage.getItem(widthKey);
        if (stored && Number.isFinite(Number(stored))) setPrdWidth(clampPrdWidth(Number(stored)));
      } catch {
        // Storage may be unavailable in embedded previews.
      }
    });
    return () => cancelAnimationFrame(restoreWidth);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadPrd(endpoint, controller.signal).then((value) => {
      if (!controller.signal.aborted) setSource(value);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : "无法读取项目 PRD。");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [endpoint, loadAttempt]);

  useEffect(() => {
    if (selectedMarkdown === null) return;
    manualCopy.current?.focus();
    manualCopy.current?.select();
  }, [selectedMarkdown]);

  function applyWidth(width: number) {
    const nextWidth = clampPrdWidth(width);
    setPrdWidth(nextWidth);
    try {
      localStorage.setItem(widthKey, String(nextWidth));
    } catch {
      // The width still applies in the current view.
    }
  }

  function startResize(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    const handle = event.currentTarget;
    const bounds = handle.getBoundingClientRect();
    drag.current = { pointerId: event.pointerId, offset: event.clientX - bounds.right };
    handle.focus();
    handle.setPointerCapture(event.pointerId);
    setResizing(true);
    event.preventDefault();
  }

  function moveDivider(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId || !workspace.current) return;
    const bounds = workspace.current.getBoundingClientRect();
    applyWidth((bounds.right - (event.clientX - drag.current.offset)) / (bounds.width - event.currentTarget.offsetWidth) * 100);
  }

  function stopResize(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setResizing(false);
  }

  function resizeWithKey(event: KeyboardEvent<HTMLDivElement>) {
    const widths: Record<string, number> = {
      ArrowLeft: prdWidth + 3,
      ArrowRight: prdWidth - 3,
      Home: prdWidthMin,
      End: prdWidthMax,
    };
    const next = widths[event.key];
    if (next === undefined) return;
    event.preventDefault();
    applyWidth(next);
  }

  async function transferPrd(nextAction: "copy" | "download") {
    setAction(nextAction);
    setError("");
    setStatus("");
    setSelectedMarkdown(null);
    try {
      const text = source ? await portableMarkdown(markdown, projectId) : markdown;
      if (nextAction === "copy") {
        const copied = await copyText(text).catch(() => false);
        if (copied) setStatus("已复制 Markdown");
        else setSelectedMarkdown(text);
      } else {
        const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = "prd.md";
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "无法获取 Markdown，请重试。");
    } finally {
      setAction(null);
    }
  }

  function openPrototypePage(event: MouseEvent<HTMLElement>) {
    const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href^="#page="]') : null;
    const page = anchor && new URLSearchParams(anchor.hash.slice(1)).get("page");
    if (!page || !/^[a-z0-9][a-z0-9-]*$/.test(page) || !frame.current?.contentWindow) return;
    event.preventDefault();
    const origin = frameSandbox.split(/\s+/).includes("allow-same-origin") ? new URL(previewUrl).origin : "*";
    frame.current.contentWindow.postMessage({ type: "prototype-prd-page", page }, origin);
    setPanel("prototype");
  }

  const documentUrl = source ? documentsPage + "?document=" + encodeURIComponent(source.id) : documentsPage;
  const documentStatus = source ? "已发布 V" + source.version : loading ? "正在读取项目文档…" : "上传时的 PRD";

  return (
    <main className={styles.review} data-prototype-scope="workbench-only">
      <nav className={styles.navigation} aria-label="切换原型与 PRD">
        <button type="button" className="ui-button" aria-pressed={panel === "prototype"} onClick={() => setPanel("prototype")}>原型</button>
        <button type="button" className="ui-button" aria-pressed={panel === "prd"} onClick={() => setPanel("prd")}>PRD</button>
      </nav>
      <div ref={workspace} className={styles.workspace} data-panel={panel} data-prd-collapsed={prdCollapsed} data-resizing={resizing}
        style={{ "--preview-width": (100 - prdWidth) + "fr", "--prd-width": prdWidth + "fr" } as CSSProperties}>
        <iframe ref={frame} id="prototype-team-preview" className={styles.preview} title={projectName} src={previewUrl} sandbox={frameSandbox} />
        {prdCollapsed
          ? <button type="button" className={"ui-button " + styles.openPrd} onClick={() => setPrdCollapsed(false)}>打开 PRD</button>
          : <div className={styles.separator} role="separator" tabIndex={0} aria-orientation="vertical" aria-label="调整原型与 PRD 宽度"
              aria-controls="team-prd-panel" aria-valuemin={prdWidthMin} aria-valuemax={prdWidthMax} aria-valuenow={prdWidth}
              onKeyDown={resizeWithKey} onPointerDown={startResize} onPointerMove={moveDivider}
              onPointerUp={stopResize} onPointerCancel={stopResize} onLostPointerCapture={stopResize} />}
        <aside className={styles.prd} id="team-prd-panel" aria-label="项目 PRD">
          <header className={styles.header}>
            <div>
              <h1>项目 PRD</h1>
              <p role="status">{documentStatus}</p>
            </div>
            <div className={styles.actions}>
              <a className="ui-button ui-button-sm" href={documentUrl} target="_blank" rel="noreferrer">项目文档</a>
              <button type="button" className="ui-button ui-button-sm" disabled={action !== null || loading}
                onClick={() => void transferPrd("copy")}>复制 Markdown</button>
              <button type="button" className="ui-button ui-button-sm" disabled={action !== null || loading}
                onClick={() => void transferPrd("download")}>下载 Markdown</button>
              <button type="button" className={"ui-button ui-button-sm " + styles.collapsePrd} onClick={() => setPrdCollapsed(true)}>收起 PRD</button>
            </div>
          </header>
          <div className={styles.body}>
            {loadError && <div className={styles.error} role="alert">{loadError} <button type="button" className="ui-button ui-button-sm"
              onClick={() => { setLoadError(""); setLoading(true); setLoadAttempt((value) => value + 1); }}>重新读取</button></div>}
            {error && <p className={styles.error} role="alert">{error}</p>}
            {status && <p role="status">{status}</p>}
            {selectedMarkdown !== null && <div className={styles.manualCopy}>
              <label htmlFor="team-prd-markdown">按 Ctrl+C、⌘C 或长按复制选中的 Markdown</label>
              <textarea id="team-prd-markdown" aria-label="Markdown 源文" ref={manualCopy} readOnly value={selectedMarkdown} />
              <button type="button" className="ui-button ui-button-sm" onClick={() => setSelectedMarkdown(null)}>关闭源文</button>
            </div>}
            <div onClickCapture={openPrototypePage}><Markdown markdown={markdown} /></div>
          </div>
        </aside>
      </div>
      {annotationToolbar}
    </main>
  );
}
