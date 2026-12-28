import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import { z } from "zod";
import { projectReviewPath, urlUnderBase, withBasePath } from "@/lib/app-path";
import { env } from "@/lib/env";
import { getProjectHtml, recordProjectVisit } from "@/lib/project-content";
import { isTeamReviewManagementHost, teamReviewEnabled } from "@/lib/project-review";
import { readPrototypePrd } from "@/lib/prototype-prd";
import { authorizeVersionHistory, getVersionProject, parseVersion, versionViewerPath } from "@/lib/version-history";
import PrototypePrdReview from "@/components/prototype-prd-review";

export default async function ProjectReviewPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ version?: string | string[]; annotation?: string | string[] }>;
}) {
  if (!isTeamReviewManagementHost(await headers())) notFound();
  const [{ id }, { version: explicitVersion, annotation }] = await Promise.all([params, searchParams]);
  const focusAnnotation = z.uuid().safeParse(annotation).data;
  const access = await authorizeVersionHistory(id);
  if (access.response?.status === 401) {
    const requestedVersion = typeof explicitVersion === "string" ? parseVersion(explicitVersion) : null;
    redirect("/login?returnTo=" + encodeURIComponent(projectReviewPath(id, requestedVersion ?? undefined, focusAnnotation)));
  }
  if (access.response) notFound();
  const version = explicitVersion === undefined ? (access.project.lockedVersion ?? access.project.currentVersion)
    : typeof explicitVersion === "string" ? parseVersion(explicitVersion) : null;
  const versionProject = version && await getVersionProject(access.project, version);
  if (!version || !versionProject) notFound();
  const initialMarkdown = explicitVersion === undefined ? readPrototypePrd(await getProjectHtml(versionProject)) : null;
  const hasPrd = initialMarkdown !== null;
  const previewUrl = urlUnderBase(env.demoUrl, versionViewerPath(id, version)) + (hasPrd ? "?prd=managed" : "");
  const annotations = teamReviewEnabled();
  if (!annotations && !hasPrd) redirect(previewUrl);
  if (explicitVersion === undefined) {
    const accessType = access.actorId === access.project.ownerId ? "owner" : access.actorRole === "user" ? "public" : "admin";
    await recordProjectVisit(access.project, access.actorId, null, accessType);
  }
  const annotationToolbar = annotations && (
    <script defer src={withBasePath("/project/annotation-toolbar.js")} data-prototype-version={version}
      data-prototype-focus-annotation={focusAnnotation}
      data-prototype-team-api={withBasePath("/api/projects/" + encodeURIComponent(id) + "/annotations")}
      data-prototype-review-path={withBasePath(projectReviewPath(id))} />
  );
  const frameSandbox = annotations ? "allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups" : "allow-scripts";
  if (initialMarkdown !== null) {
    return <PrototypePrdReview projectId={id} initialMarkdown={initialMarkdown} previewUrl={previewUrl}
      projectName={access.project.name} frameSandbox={frameSandbox} annotationToolbar={annotationToolbar} />;
  }
  return (
    <main>
      <iframe id="prototype-team-preview" title={access.project.name} src={previewUrl}
        style={{ position: "fixed", inset: 0, width: "100%", height: "100%", border: 0, background: "#fff" }}
        sandbox={frameSandbox} />
      {annotationToolbar}
    </main>
  );
}
