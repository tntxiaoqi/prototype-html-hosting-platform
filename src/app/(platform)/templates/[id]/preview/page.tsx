import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { withBasePath } from "@/lib/app-path";
import { createTemplatePreviewToken, templatePreviewRoot } from "@/lib/template-preview";
import { getTemplate } from "@/lib/templates";
import styles from "@/components/template-square.module.css";

export default async function TemplatePreviewPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const template = await getTemplate(id);
  if (!template) notFound();

  const root = templatePreviewRoot(template.id, createTemplatePreviewToken(template.id, template.bundleId));
  return (
    <section className={styles.previewPage}>
      <header className={styles.previewHeader}>
        <Link className="ui-button" href="/templates"><ArrowLeft size={16} />返回模板广场</Link>
        <h1>{template.name}</h1>
        <a className="ui-button ui-button-primary" href={withBasePath(`/api/templates/${template.id}/download`)}>
          <Download size={16} />下载模板
        </a>
      </header>
      <iframe
        className={styles.previewFrame}
        title={`${template.name}预览`}
        src={`${root}${template.entryPath.split("/").map(encodeURIComponent).join("/")}`}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
      />
    </section>
  );
}
