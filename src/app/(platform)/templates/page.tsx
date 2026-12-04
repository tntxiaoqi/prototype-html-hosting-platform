import { TemplateSquare } from "@/components/template-square";
import { requireUser } from "@/lib/auth";
import { canManageTemplates } from "@/lib/template-types";
import { listTemplates } from "@/lib/templates";

export default async function TemplatesPage() {
  const user = await requireUser();
  return <TemplateSquare templates={await listTemplates()} canManage={canManageTemplates(user.role)} />;
}
