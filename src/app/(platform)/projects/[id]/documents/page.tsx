import "@uiw/react-markdown-preview/markdown.css";
import "@uiw/react-md-editor/markdown-editor.css";
import { ProjectDocuments } from "@/components/project-documents";

export default async function DocumentsPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ document?: string | string[]; from?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const initialDocumentId = typeof query.document === "string" ? query.document : undefined;
  return (
    <ProjectDocuments
      key={`${id}:${initialDocumentId ?? ""}`}
      projectId={id}
      initialDocumentId={initialDocumentId}
      workspace={query.from === "department" ? "/admin/projects" : "/projects"}
    />
  );
}
