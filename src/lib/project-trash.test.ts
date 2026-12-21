import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import type { UserProfile } from "@/lib/types";

const databaseUrl = vi.hoisted(() => {
  if (process.env.TRASH_TEST_DATABASE_URL) {
    process.env.DATABASE_URL = process.env.TRASH_TEST_DATABASE_URL;
    process.env.DEMO_MODE = "false";
  }
  return process.env.TRASH_TEST_DATABASE_URL;
});

const { getPool, query } = await import("@/lib/db");
const { runProjectTrashAction } = await import("@/lib/project-trash");
const { saveDocumentForActor, deleteDocumentForActor } = await import("@/lib/project-documents");

// Use a separate PostgreSQL test database with the current migrations applied.
it.skipIf(!databaseUrl)("原型删除以负责人为准，保护协作历史版本和并发上传的文档", async () => {
  const departmentId = randomUUID();
  const projectId = randomUUID();
  function person(role: UserProfile["role"]): UserProfile {
    return { id: randomUUID(), name: "同名用户", account: randomUUID(), role, departmentId,
      departmentName: departmentId, status: "active", mustChangePassword: false,
      tempPasswordExpiresAt: null, createdAt: "", storageQuotaBytes: 0 };
  }
  const owner = person("user"), admin = person("admin"), superAdmin = person("super_admin");
  const users = [owner, admin, superAdmin];
  try {
    await query("insert into departments (id, name) values ($1, $2)", [departmentId, departmentId]);
    for (const user of users) {
      await query("insert into users (id, name, account, role, department_id, password_hash) values ($1,$2,$3,$4,$5,'test')",
        [user.id, user.name, user.account, user.role, departmentId]);
    }
    await query(`insert into projects (id, public_code, share_code, name, owner_id, department_id, html_path, file_size, source_kind, source_name)
      values ($1,$2,$2,'原型',$3,$4,'index.html',1,'html','index.html')`, [projectId, projectId, owner.id, departmentId]);
    const { id: documentId } = await saveDocumentForActor(owner, { projectId, name: "需求.md", markdown: "v1" });
    expect(await runProjectTrashAction(admin, projectId, "check")).toBe("ok");
    await saveDocumentForActor(admin, { projectId, documentId, markdown: "v2", expectedVersion: 1 });
    await saveDocumentForActor(owner, { projectId, documentId, markdown: "v3", expectedVersion: 2 });
    for (const user of users) {
      expect(await runProjectTrashAction(user, projectId, "check")).toBe("blocked");
      expect(await runProjectTrashAction(user, projectId, "trash")).toBe("blocked");
    }
    expect((await query("select deleted_at, share_version from projects where id = $1", [projectId])).rows[0])
      .toMatchObject({ deleted_at: null, share_version: 1 });
    await deleteDocumentForActor(owner, projectId, documentId, 2);
    expect(await runProjectTrashAction(owner, projectId, "check")).toBe("ok");

    const [upload, deletion] = await Promise.allSettled([
      saveDocumentForActor(admin, { projectId, name: "设计.md", markdown: "新文档" }),
      runProjectTrashAction(owner, projectId, "trash"),
    ]);
    if (upload.status === "fulfilled") {
      expect(deletion).toMatchObject({ status: "fulfilled", value: "blocked" });
      await deleteDocumentForActor(admin, projectId, upload.value.id);
      expect(await runProjectTrashAction(admin, projectId, "trash")).toBe("ok");
    } else {
      expect(upload.reason).toMatchObject({ code: "PROJECT_NOT_FOUND" });
      expect(deletion).toMatchObject({ status: "fulfilled", value: "ok" });
    }
    expect(await runProjectTrashAction(owner, projectId, "restore")).toBe("ok");
  } finally {
    await query("delete from projects where id = $1", [projectId]);
    await query("delete from users where department_id = $1", [departmentId]);
    await query("delete from departments where id = $1", [departmentId]);
    await getPool().end();
  }
});
