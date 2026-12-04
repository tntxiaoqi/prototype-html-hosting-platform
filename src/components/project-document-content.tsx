"use client";

import dynamic from "next/dynamic";
import { useMemo } from "react";
import { withBasePath } from "@/lib/app-path";
import { documentHtmlPreview } from "@/lib/project-document-html";
import { documentImagePath } from "@/lib/project-document-image-path";
import { orderedDocumentImages, type DocumentContent } from "@/lib/project-document-types";
import styles from "./project-documents.module.css";

const Markdown = dynamic(() => import("./project-document-markdown"), {
  ssr: false,
  loading: () => <p role="status" className={styles.muted}>正在加载 Markdown…</p>,
});

function HtmlPreview({ html }: { html: string }) {
  const srcDoc = useMemo(() => documentHtmlPreview(html), [html]);
  return <iframe className={styles.htmlPreview} title="HTML 文档预览" sandbox="" srcDoc={srcDoc} />;
}

export function ProjectDocumentContent({ content, projectId, sharedImagesPath }: {
  content: DocumentContent;
  projectId: string;
  sharedImagesPath?: string;
}) {
  if (content.format === "link" && content.externalUrl) {
    return (
      <div className={styles.externalLink}>
        {content.description && <p className={styles.description}>{content.description}</p>}
        <a href={content.externalUrl} target="_blank" rel="noopener noreferrer">{content.externalUrl}</a>
      </div>
    );
  }
  if (content.format === "html" && content.html) return <HtmlPreview html={content.html} />;
  if (content.format === "image") {
    const imageIds = orderedDocumentImages(content);
    return (
      <div className={styles.documentImages}>
        {content.description && <p className={styles.description}>{content.description}</p>}
        {imageIds.map((id, index) => {
          const src = sharedImagesPath ? sharedImagesPath + "/" + id : withBasePath(documentImagePath(projectId, id));
          const alt = imageIds.length === 1 ? content.name : `${content.name} · 第 ${index + 1} 张`;
          // eslint-disable-next-line @next/next/no-img-element -- Document image URLs are already access-controlled.
          return <img key={id} className={styles.imagePreview} src={src} alt={alt} loading={index === 0 ? "eager" : "lazy"} referrerPolicy="no-referrer" />;
        })}
      </div>
    );
  }
  return content.markdown.trim()
    ? <Markdown markdown={content.markdown} sharedImages={sharedImagesPath ? { projectId, path: sharedImagesPath } : undefined} />
    : <p className={styles.muted}>此版本正文为空。</p>;
}
