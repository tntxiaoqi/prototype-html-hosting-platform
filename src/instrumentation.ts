export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;

  const { env, isDemoMode } = await import("@/lib/env");
  if (isDemoMode || env.databaseUrl) {
    const { startTemplateScreenshotWorker } = await import("@/lib/template-screenshot-worker");
    startTemplateScreenshotWorker();
  }
  if (isDemoMode || !env.databaseUrl) return;

  const { startVersionAnalysisWorker } = await import("@/lib/version-analysis-worker");
  startVersionAnalysisWorker();
  const { startProjectNotificationWorker } = await import("@/lib/project-notifications");
  startProjectNotificationWorker();
  const { startDocumentNotificationWorker } = await import("@/lib/document-notifications");
  startDocumentNotificationWorker();
  const { startAnnotationMentionWorker } = await import("@/lib/annotation-mention-notifications");
  startAnnotationMentionWorker();
  const { startDocumentImageCleanup } = await import("@/lib/project-document-images");
  startDocumentImageCleanup();
  const { startTemplateCleanup } = await import("@/lib/templates");
  startTemplateCleanup();
}
