import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { listPendingLockRequests } from "@/lib/project-locking";

const headers = { "Cache-Control": "private, no-store" };

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ message: "请先登录" }, { status: 401, headers });
  return NextResponse.json({ requests: await listPendingLockRequests(user.id) }, { headers });
}
