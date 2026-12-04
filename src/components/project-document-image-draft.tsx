"use client";

import { ArrowDown, ArrowUp, ImagePlus, RotateCcw, X } from "lucide-react";
import { useRef } from "react";
import { withBasePath } from "@/lib/app-path";
import { documentImageAccept, documentImagePath } from "@/lib/project-document-image-path";
import styles from "./project-documents.module.css";

export interface DraftImage {
  key: string;
  id?: string;
  file?: File;
  error?: string;
}

export function ProjectDocumentImageDraft({ images, projectId, disabled, onAdd, onRemove, onMove, onRetry }: {
  images: DraftImage[];
  projectId: string;
  disabled: boolean;
  onAdd: (files: File[]) => void;
  onRemove: (key: string) => void;
  onMove: (index: number, offset: -1 | 1) => void;
  onRetry: (image: DraftImage) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <section className={styles.imageCollectionEditor} aria-label="文档图片">
      <input ref={input} type="file" multiple accept={documentImageAccept} aria-label="添加文档图片" hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length) onAdd(files);
        }} />
      <button className="ui-button" type="button" disabled={disabled} onClick={() => input.current?.click()}>
        <ImagePlus size={15} aria-hidden="true" />添加图片
      </button>
      <ul className={styles.imageDraftList}>
        {images.map((image, index) => {
          const label = image.file?.name ?? `第 ${index + 1} 张图片`;
          return (
            <li key={image.key} className={styles.imageDraftRow}>
              {image.id ? (
                // eslint-disable-next-line @next/next/no-img-element -- Uploaded images use authorized, project-local URLs.
                <img className={styles.imageDraftThumb} src={withBasePath(documentImagePath(projectId, image.id))} alt={label} />
              ) : <div className={styles.imageDraftThumb} aria-hidden="true"><ImagePlus size={18} /></div>}
              <div className={styles.imageDraftMeta}>
                <span>{label}</span>
                {image.error ? <small className={styles.imageDraftError} role="alert">{image.error}</small>
                  : !image.id && <small role="status">正在上传…</small>}
              </div>
              <div className={styles.actions}>
                {image.error && image.file && (
                  <button className="icon-button" type="button" disabled={disabled} aria-label={`重试上传 ${label}`} onClick={() => onRetry(image)}>
                    <RotateCcw size={15} aria-hidden="true" />
                  </button>
                )}
                <button className="icon-button" type="button" disabled={disabled || index === 0}
                  aria-label={`前移第 ${index + 1} 张图片`} onClick={() => onMove(index, -1)}><ArrowUp size={15} aria-hidden="true" /></button>
                <button className="icon-button" type="button" disabled={disabled || index === images.length - 1}
                  aria-label={`后移第 ${index + 1} 张图片`} onClick={() => onMove(index, 1)}><ArrowDown size={15} aria-hidden="true" /></button>
                <button className="icon-button" type="button" disabled={disabled}
                  aria-label={`移除第 ${index + 1} 张图片`} onClick={() => onRemove(image.key)}><X size={15} aria-hidden="true" /></button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
