import "server-only";

import { captureLocalPrototypeScreenshot } from "@/lib/capture-preview";
import { query } from "@/lib/db";
import { demoStore } from "@/lib/demo-store";
import { isDemoMode } from "@/lib/env";
import { getTemplateBundle, templateScreenshotUrl, withTemplateFiles } from "@/lib/templates";

type ScreenshotJob = { id: string; bundleId: string; attempt: number };

const leaseSeconds = 120;
const capturePolicy = [
  "sandbox allow-scripts allow-same-origin",
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "frame-src 'self' blob:",
  "form-action 'none'",
].join("; ");

async function claimScreenshot(): Promise<ScreenshotJob | null> {
  if (isDemoMode) {
    const now = Date.now();
    const template = Array.from(demoStore.templates.values()).find(
      (candidate) => candidate.previewNextAttemptAt !== null && candidate.previewNextAttemptAt <= now,
    );
    if (!template) return null;
    template.previewNextAttemptAt = now + leaseSeconds * 1000;
    return { id: template.summary.id, bundleId: template.bundleId, attempt: ++template.previewAttempts };
  }

  const { rows: [job] } = await query<ScreenshotJob>(
    `update prototype_templates
       set preview_attempts = preview_attempts + 1,
           preview_next_attempt_at = now() + $1::int * interval '1 second'
       where id = (
         select id from prototype_templates where preview_next_attempt_at <= now()
         order by preview_next_attempt_at, id for update skip locked limit 1
       )
       returning id, bundle_id as "bundleId", preview_attempts as attempt`, [leaseSeconds],
  );
  return job ?? null;
}

async function finishScreenshot(job: ScreenshotJob, image: Uint8Array | null) {
  const status = image ? "ready" : "failed";
  const retrySeconds = Math.min(3600, 30 * 2 ** (job.attempt - 1));
  if (isDemoMode) {
    const template = demoStore.templates.get(job.id);
    if (template?.bundleId !== job.bundleId || template.previewAttempts !== job.attempt) return;
    template.previewNextAttemptAt = image ? null : Date.now() + retrySeconds * 1000;
    template.previewImage = image ?? undefined;
    template.summary = {
      ...template.summary, previewStatus: status, previewUrl: image ? templateScreenshotUrl(job.id, job.bundleId) : null,
    };
    return;
  }

  // Both a replacement and a newly claimed attempt supersede earlier work.
  await query(
    `update prototype_templates set preview_status = $4, preview_image = $5,
       preview_next_attempt_at = case when $4 = 'ready' then null else now() + $6::int * interval '1 second' end
       where id = $1 and bundle_id = $2 and preview_attempts = $3`,
    [job.id, job.bundleId, job.attempt, status, image && Buffer.from(image), retrySeconds],
  );
}

export async function captureNextTemplateScreenshot() {
  const job = await claimScreenshot();
  if (!job) return false;

  let image: Uint8Array | null;
  try {
    const source = await withTemplateFiles(job.id, async (template) => {
      if (template.bundleId !== job.bundleId) return null;
      const assets = await getTemplateBundle(template);
      const files = new Map(assets.map(({ path, content }) => [path, content]));
      return {
        entryPath: template.entryPath,
        readAsset: async (path: string) => files.get(path),
        contentSecurityPolicy: capturePolicy,
      };
    });
    if (!source) return true;
    image = await captureLocalPrototypeScreenshot(source);
  } catch (error) {
    console.error("模板首页截图生成失败", job.id, error);
    image = null;
  }
  await finishScreenshot(job, image);
  return true;
}

declare global {
  var __prototypeTemplateScreenshotWorkerStarted: boolean | undefined;
}

export function startTemplateScreenshotWorker() {
  if (globalThis.__prototypeTemplateScreenshotWorkerStarted) return;
  globalThis.__prototypeTemplateScreenshotWorkerStarted = true;

  async function run() {
    let delay = 3_000;
    try {
      if (await captureNextTemplateScreenshot()) delay = 0;
    } catch (error) {
      console.error("无法处理模板截图队列", error);
      delay = 15_000;
    }
    setTimeout(() => void run(), delay).unref();
  }
  void run();
}
