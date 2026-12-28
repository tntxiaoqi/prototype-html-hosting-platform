"use client";

import MDEditor from "@uiw/react-md-editor/nohighlight";
import { getCommands, getExtraCommands } from "@uiw/react-md-editor/commands-cn";
import type { MarkdownPreviewProps } from "@uiw/react-markdown-preview";
import { ImagePlus } from "lucide-react";
import { useRef, useState } from "react";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { withBasePath } from "@/lib/app-path";
import { documentImageAccept, documentImageReference } from "@/lib/project-document-image-path";
import { maxDocumentImageBytes } from "@/lib/project-document-types";
import styles from "./project-documents.module.css";

const embeddedRaster = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/]+={0,2}$/i;
const markdownSchema = {
  ...defaultSchema,
  protocols: { ...defaultSchema.protocols, src: [...(defaultSchema.protocols?.src ?? []), "data"] },
};

function markdownPreviewOptions(sharedImages?: { projectId: string; path: string }): MarkdownPreviewProps {
  return {
    skipHtml: true,
    rehypePlugins: [[rehypeSanitize, markdownSchema]],
    // The preceding sanitizer checks URL schemes on every element. Data URLs are additionally scoped to raster img sources.
    urlTransform: (url, property, node) => /^data:/i.test(url)
      ? (node.tagName === "img" && property === "src" && embeddedRaster.test(url) ? url : "")
      : url,
    components: {
      img: ({ src, alt, title }) => {
        let imageSrc = src;
        if (typeof src === "string") {
          const reference = documentImageReference(src);
          if (reference) {
            imageSrc = withBasePath(src);
            if (sharedImages) {
              imageSrc = reference.projectId === sharedImages.projectId ? sharedImages.path + "/" + reference.imageId : undefined;
            }
          }
        }
        // eslint-disable-next-line @next/next/no-img-element -- Markdown images use their original URLs and project authorization.
        return <img src={imageSrc} alt={alt ?? ""} title={title} referrerPolicy="no-referrer" />;
      },
    },
  };
}
const commands = getCommands();
const extraCommands = getExtraCommands();

export default function ProjectDocumentMarkdown({ markdown, onChange, disabled, imageEndpoint, onImageBusy, sharedImages }: {
  markdown: string;
  onChange?: (markdown: string) => void;
  disabled?: boolean;
  imageEndpoint?: string;
  onImageBusy?: (busy: boolean) => void;
  sharedImages?: { projectId: string; path: string };
}) {
  const previewOptions = markdownPreviewOptions(sharedImages);
  const container = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  async function insertImages(files: File[]) {
    if (!files.length || !imageEndpoint || !onChange || disabled || pending.current) return;
    const textarea = container.current?.querySelector<HTMLTextAreaElement>("textarea");
    const start = textarea?.selectionStart ?? markdown.length;
    const end = textarea?.selectionEnd ?? start;
    pending.current = true;
    setUploading(true);
    onImageBusy?.(true);
    setError("");
    const snippets: string[] = [];
    try {
      for (const file of files) {
        if (file.size > maxDocumentImageBytes) throw new Error("图片最大为 5 MiB。");
        const form = new FormData();
        form.set("file", file);
        const response = await fetch(imageEndpoint, { method: "POST", body: form });
        const data = await response.json().catch(() => null);
        if (!response.ok || typeof data?.url !== "string" || !documentImageReference(data.url)) {
          throw new Error(data?.message || "图片上传失败，请重试。");
        }
        const alt = file.name.replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N}\p{M} _-]/gu, "").trim() || "图片";
        snippets.push(`![${alt}](${data.url})`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "图片上传失败，请重试。");
    } finally {
      const inserted = snippets.join("\n");
      if (inserted) {
        onChange(markdown.slice(0, start) + inserted + markdown.slice(end));
        requestAnimationFrame(() => {
          textarea?.focus();
          textarea?.setSelectionRange(start + inserted.length, start + inserted.length);
        });
      }
      pending.current = false;
      setUploading(false);
      onImageBusy?.(false);
    }
  }

  return (
    <div ref={container} data-color-mode="light">
      {onChange && imageEndpoint && (
        <div className={styles.imageToolbar}>
          <input ref={fileInput} type="file" hidden multiple accept={documentImageAccept} aria-label="选取图片"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              void insertImages(files);
            }} />
          <button className="ui-button ui-button-sm" type="button" disabled={disabled || uploading}
            onClick={() => fileInput.current?.click()}>
            <ImagePlus size={15} aria-hidden="true" />{uploading ? "正在上传图片…" : "插入图片"}
          </button>
          {error && <span role="alert">{error}</span>}
        </div>
      )}
      {onChange ? (
        <MDEditor
          value={markdown}
          preview="live"
          height={510}
          commands={commands}
          extraCommands={extraCommands}
          onChange={(value) => onChange(value ?? "")}
          previewOptions={previewOptions}
          textareaProps={{ "aria-label": "Markdown 正文", disabled: disabled || uploading, spellCheck: false, onPaste: (event) => {
            const images = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith("image/"));
            if (!images.length || !imageEndpoint) return;
            event.preventDefault();
            void insertImages(images);
          } }}
        />
      ) : (
        <MDEditor.Markdown {...previewOptions} source={markdown} />
      )}
    </div>
  );
}
