import { getCurrentUser } from "@/lib/auth";
import { getProjectById } from "@/lib/data";
import { isDemoMode } from "@/lib/env";
import { readStoredFile } from "@/lib/file-storage";
import { query } from "@/lib/db";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  if (isDemoMode) return new Response(null, { status: 404 });
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  const { id } = await context.params;
  const project = await getProjectById(id);
  if (!project) return new Response(null, { status: 404 });
  let previewPath = project.previewPath;
  if (project.lockedVersion && project.lockedVersion !== project.currentVersion) {
    const result = await query<{ preview_path: string | null }>(
      "select preview_path from project_version_archives where project_id = $1 and version = $2",
      [id, project.lockedVersion],
    );
    previewPath = result.rows[0]?.preview_path ?? null;
  }
  if (!previewPath) return new Response(null, { status: 404 });
  try {
    return new Response(await readStoredFile(previewPath), {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
