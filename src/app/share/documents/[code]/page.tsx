import type { Metadata } from "next";
import { notFound } from "next/navigation";
import "@uiw/react-markdown-preview/markdown.css";
import { ProjectDocumentContent } from "@/components/project-document-content";
import styles from "@/components/project-documents.module.css";
import { withBasePath } from "@/lib/app-path";
import { canReadSharedDocument, documentShareStatus, getSharedDocument } from "@/lib/project-document-shares";
import { documentSharePath } from "@/lib/project-document-share-types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "文档分享",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function SharedDocumentPage({ params, searchParams }: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const [{ code }, { error }] = await Promise.all([params, searchParams]);
  const doc = await getSharedDocument(code);
  if (!doc) notFound();
  const status = documentShareStatus(doc);
  const sharePath = withBasePath(documentSharePath(code));
  if (status !== "enabled") {
    return (
      <main className={styles.shareNotice}>
        <h1>{status === "expired" ? "分享已过期" : "分享已关闭"}</h1>
        <p>请联系原型负责人获取新的分享链接。</p>
      </main>
    );
  }
  if (!(await canReadSharedDocument(code, doc))) {
    return (
      <main className={styles.shareNotice}>
        <h1>访问受保护的文档</h1>
        <p>请输入访问密码。</p>
        <form action={sharePath + "unlock"} method="post" className="dialog-form">
          <label className="form-field">
            <span className="form-label">访问密码</span>
            <input className="ui-input" type="password" name="password" required maxLength={64} />
          </label>
          {error === "password" && <p className="field-error" role="alert">访问密码错误</p>}
          <button type="submit" className="ui-button ui-button-primary">查看文档</button>
        </form>
      </main>
    );
  }
  return (
    <main className={styles.sharedPage}>
      <header className={styles.sharedHeading}>
        <h1>{doc.content.name}</h1>
        <span className={styles.meta}>V{doc.version} · 只读</span>
      </header>
      <div className={styles.preview}>
        <ProjectDocumentContent content={doc.content} projectId={doc.projectId} sharedImagesPath={sharePath + "images"} />
      </div>
    </main>
  );
}
