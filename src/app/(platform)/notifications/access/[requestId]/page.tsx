import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AccessReview } from "@/components/project-access";
import { requireUser } from "@/lib/auth";
import { AccessError, readAccessRequest } from "@/lib/project-access";

export default async function AccessPage({ params }: { params: Promise<{ requestId: string }> }) {
  const actor = await requireUser();
  const { requestId } = await params;
  if (!z.uuid().safeParse(requestId).success) notFound();
  const detail = await readAccessRequest(actor, requestId).catch((error) => {
    if (error instanceof AccessError) notFound();
    throw error;
  });
  return <section className="page-panel account-panel">
    <header className="page-panel-header">
      <h1 className="page-panel-title">原型查看申请</h1>
      <Link className="ui-button" href="/notifications">返回站内信</Link>
    </header>
    <div className="page-panel-body"><AccessReview detail={detail} /></div>
  </section>;
}
