import "server-only";

import { after } from "next/server";
import path from "node:path";
import { nanoid } from "nanoid";
import { captureDemoProjectPreview, captureProjectPreview } from "@/lib/capture-preview";
import { getProjectById } from "@/lib/data";
import { query, withTransaction } from "@/lib/db";
import { getActiveAiAssistant } from "@/lib/ai-assistant-config";
import { demoStore } from "@/lib/demo-store";
import { isDemoMode } from "@/lib/env";
import { removeStoredPrototype, writePrototypeBundle } from "@/lib/file-storage";
import { getRecordedPublication, publicationResult, PublicationError, recordPublication, type PublicationOperation } from "@/lib/mcp-publication";
import { enqueueProjectUpdateNotifications } from "@/lib/project-notifications";
import { collaborationDepartmentIdsSchema, InvalidCollaborationDepartments, resolveCollaborationDepartments, saveCollaborationDepartments } from "@/lib/project-collaboration";
import { createProjectUpdateNotifications } from "@/lib/user-notifications";
import { canManageProject } from "@/lib/project-permission";
import { projectTagsSchema } from "@/lib/project-tags";
import { assertUploadWithinBudget } from "@/lib/storage-budget";
import type { PrototypeUpload } from "@/lib/prototype-upload";
import type { PrototypeProject, UserProfile } from "@/lib/types";

function displayName(name: FormDataEntryValue | null, fallback: string) {
  const input = typeof name === "string" ? name.trim() : "";
  return input.slice(0, 80) || fallback.slice(0, 80);
}

export async function createProjectPublication(
  user: UserProfile, form: FormData, upload: PrototypeUpload, operation?: PublicationOperation,
) {
  const groupId = typeof form.get("groupId") === "string" && form.get("groupId")
    ? String(form.get("groupId"))
    : null;
  const departmentIds = collaborationDepartmentIdsSchema.safeParse(form.getAll("collaborationDepartmentIds"));
  if (!departmentIds.success) throw new InvalidCollaborationDepartments("协作部门无效");
  const tags = projectTagsSchema.safeParse(form.getAll("tags"));
  if (!tags.success) throw new Error("原型标签无效，每个原型最多 20 个标签，每个标签最多 32 个字符");
  const ownership = { ownerId: user.id, departmentId: user.departmentId };
  let collaborationDepartmentIds: string[] = [];

  let htmlPath: string | null = null;
  let committed = false;
  try {
    if (groupId) {
      const ownsGroup = isDemoMode
        ? demoStore.groups.some((group) => group.id === groupId && group.ownerId === user.id)
        : Boolean(
            (await query("select 1 from prototype_groups where id = $1 and owner_id = $2", [groupId, user.id])).rows[0],
          );
      if (!ownsGroup) throw new Error("所选分组不存在");
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const publicCode = nanoid(8);
    const shareCode = nanoid(8);
    const name = displayName(form.get("name"), upload.suggestedName);
    const published = publicationResult(id, name, 1, "initial");
    if (isDemoMode) {
      collaborationDepartmentIds = await resolveCollaborationDepartments(user, ownership, departmentIds.data);
      await assertUploadWithinBudget(user.id, upload.totalSize);
      const root = path.posix.join("demo", user.id, `${id}-${nanoid(8)}`);
      htmlPath = path.posix.join(root, upload.entryPath);
      upload.assets.forEach((asset) => demoStore.htmlFiles.set(path.posix.join(root, asset.path), asset.content));
    } else {
      const replay = await withTransaction(async (client) => {
        if (operation) {
          const recorded = await getRecordedPublication(client, user.id, operation);
          if (recorded) return recorded;
        }
        collaborationDepartmentIds = await resolveCollaborationDepartments(user, ownership, departmentIds.data, client);
        await assertUploadWithinBudget(user.id, upload.totalSize, 0, client);
        htmlPath = await writePrototypeBundle(user.id, id, upload.assets, upload.entryPath);
        await client.query(
          `insert into projects
            (id, public_code, share_code, name, owner_id, department_id, group_id,
             html_path, file_size, source_kind, source_name, version_uploaded_by, tags)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            id,
            publicCode,
            shareCode,
            name,
            user.id,
            user.departmentId,
            groupId,
            htmlPath,
            upload.totalSize,
            upload.sourceKind,
            upload.sourceName,
            user.name,
            tags.data,
          ],
        );
        await client.query(
          "insert into platform_events (event_type, project_id, user_id) values ('upload', $1, $2)",
          [id, user.id],
        );
        if (collaborationDepartmentIds.length) await saveCollaborationDepartments(client, id, collaborationDepartmentIds);
        if (operation) await recordPublication(client, user.id, operation, published);
        return null;
      });
      committed = true;
      if (replay) return { project: null, published: replay };
    }
    const project: PrototypeProject = {
      id,
      publicCode,
      shareCode,
      name,
      ownerId: user.id,
      ownerName: user.name,
      departmentId: user.departmentId,
      departmentName: user.departmentName,
      collaborationDepartmentIds,
      tags: tags.data,
      groupId,
      categoryId: null,
      categoryName: null,
      htmlPath: htmlPath!,
      sourceKind: upload.sourceKind,
      sourceName: upload.sourceName,
      previewPath: null,
      previewUrl: null,
      previewSize: 0,
      previewStatus: "pending",
      previewError: null,
      fileSize: upload.totalSize,
      isPublic: false,
      shareEnabled: false,
      shareExpiresAt: null,
      shareHasPassword: false,
      shareVersion: 1,
      visitCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    if (isDemoMode) {
      demoStore.projects.unshift(project);
      after(() => captureDemoProjectPreview(id, publicCode, user.account, htmlPath!));
    } else {
      after(() => captureProjectPreview(id, htmlPath!, user.id));
    }
    return { project, published };
  } catch (error) {
    if (!isDemoMode && htmlPath && !committed) await removeStoredPrototype(htmlPath).catch(() => undefined);
    throw error;
  }
}

export async function updateProjectPublication(
  user: UserProfile, project: PrototypeProject, form: FormData, upload: PrototypeUpload,
  operation?: PublicationOperation, expectedVersion?: number,
) {
  const id = project.id;
  let newPath: string | null = null;
  let committed = false;
  try {
    const nameInput = form.get("name");
    const requestedName = typeof nameInput === "string" && nameInput.trim()
      ? nameInput.trim().slice(0, 80)
      : null;
    if (isDemoMode) {
      const name = requestedName ?? project.name;
      const storedProject = demoStore.projects.find((item) => item.id === project.id)!;
      await assertUploadWithinBudget(project.ownerId, upload.totalSize);
      if (storedProject.deletedAt) throw new PublicationError("原型不存在或无权操作", 404, "PROJECT_NOT_FOUND");
      const metadata = demoStore.currentVersions.get(id) ?? {
        version: 1, uploadedAt: storedProject.createdAt, uploadedBy: storedProject.ownerName,
      };
      const archives = demoStore.archivedVersions.get(id) ?? [];
      archives.push({ ...metadata, project: { ...storedProject } });
      demoStore.archivedVersions.set(id, archives);
      const root = path.posix.join("demo", project.ownerId, `${project.id}-${crypto.randomUUID()}`);
      newPath = path.posix.join(root, upload.entryPath);
      upload.assets.forEach((asset) => demoStore.htmlFiles.set(path.posix.join(root, asset.path), asset.content));
      storedProject.htmlPath = newPath;
      storedProject.fileSize = upload.totalSize;
      storedProject.sourceKind = upload.sourceKind;
      storedProject.sourceName = upload.sourceName;
      storedProject.name = name;
      demoStore.previewFiles.delete(project.id);
      storedProject.previewUrl = null;
      storedProject.previewSize = 0;
      storedProject.previewStatus = "pending";
      storedProject.previewError = null;
      storedProject.updatedAt = new Date().toISOString();
      demoStore.currentVersions.set(id, {
        version: metadata.version + 1, uploadedAt: storedProject.updatedAt, uploadedBy: user.name,
      });
      after(() => captureDemoProjectPreview(project.id, storedProject.publicCode, user.account, newPath!));
      return {
        project: {
          ...storedProject,
          sharePassword: demoStore.sharePasswords.get(storedProject.id) ?? null,
        },
        published: publicationResult(project.id, name, metadata.version + 1, "disabled"),
      };
    }

    const published = await withTransaction(async (client) => {
      const current = await client.query<{ name: string; current_version: number; analysis_enabled: boolean; department_id: string; owner_id: string }>(
        "select name, current_version, analysis_enabled, department_id, owner_id from projects where id = $1 and deleted_at is null for update",
        [project.id],
      );
      const previous = current.rows[0];
      if (!previous || !(await canManageProject(user, { ownerId: previous.owner_id, departmentId: previous.department_id }, client))) {
        throw new PublicationError("原型不存在或无权操作", 404, "PROJECT_NOT_FOUND");
      }
      if (operation) {
        const recorded = await getRecordedPublication(client, user.id, operation);
        if (recorded) return recorded;
      }
      if (expectedVersion !== undefined && expectedVersion !== previous.current_version) {
        throw new PublicationError("原型已有新版本，请先检查当前版本", 409, "VERSION_CONFLICT", previous.current_version);
      }
      const name = requestedName ?? previous.name;
      await assertUploadWithinBudget(previous.owner_id, upload.totalSize, 0, client);
      newPath = await writePrototypeBundle(previous.owner_id, project.id, upload.assets, upload.entryPath);
      await client.query(
        `insert into project_version_archives
           (project_id, version, uploaded_at, uploaded_by, html_path, file_size, preview_path, preview_size)
         select id, current_version, version_uploaded_at, version_uploaded_by,
                html_path, file_size, preview_path, preview_size
           from projects where id = $1`,
        [project.id],
      );
      await client.query(
        `update projects set html_path = $1, file_size = $2, name = $3,
           source_kind = $4, source_name = $5,
           preview_path = null, preview_size = 0, preview_status = 'pending',
           preview_error = null, updated_at = now(), current_version = current_version + 1,
           version_uploaded_at = now(), version_uploaded_by = $7
          where id = $6`,
        [newPath, upload.totalSize, name, upload.sourceKind, upload.sourceName, project.id, user.name],
      );
      const status = !previous.analysis_enabled ? "disabled"
        : (await getActiveAiAssistant(client)).apiKey ? "queued" : "unconfigured";
      await client.query(
        "insert into project_version_analyses (project_id, version, status) values ($1, $2, $3)",
        [project.id, previous.current_version + 1, status],
      );
      await client.query(
        "insert into platform_events (event_type, project_id, user_id) values ('update', $1, $2)",
        [project.id, user.id],
      );
      await createProjectUpdateNotifications(client, project.id, previous.current_version + 1, name);
      await enqueueProjectUpdateNotifications(client, project.id, previous.current_version + 1, name);
      const result = publicationResult(project.id, name, previous.current_version + 1, status);
      if (operation) await recordPublication(client, user.id, operation, result);
      return result;
    });
    committed = true;
    if (newPath) after(() => captureProjectPreview(project.id, newPath!, project.ownerId));
    return { project: operation ? null : await getProjectById(project.id), published };
  } catch (error) {
    if (!isDemoMode && newPath && !committed) await removeStoredPrototype(newPath).catch(() => undefined);
    throw error;
  }
}
