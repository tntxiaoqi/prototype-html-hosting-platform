import { authenticateMcp, mcpJson } from "@/lib/mcp-access-token";
import { mcpPublicationFailure, readMcpPublication } from "@/lib/mcp-project-api";
import { createProjectPublication } from "@/lib/project-publication";

export const maxDuration = 60;

export async function POST(request: Request) {
  const auth = await authenticateMcp(request);
  if (auth.response) return auth.response;
  try {
    const { form, upload, operation } = await readMcpPublication(request);
    const { published } = await createProjectPublication(auth.actor, form, upload, operation);
    return mcpJson(published, 201);
  } catch (error) {
    return mcpPublicationFailure(error);
  }
}
