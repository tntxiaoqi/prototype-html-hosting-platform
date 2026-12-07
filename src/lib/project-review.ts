import "server-only";

import { env } from "@/lib/env";

export function teamReviewEnabled() {
  if ((process.env.PROTOTYPE_TEAM_ANNOTATIONS_ENABLED ?? (process.env.NODE_ENV === "development" ? "true" : "false")) !== "true") {
    return false;
  }
  return new URL(env.manageUrl).origin !== new URL(env.demoUrl).origin;
}

export function isTeamReviewManagementHost(headers: Pick<Headers, "get">) {
  return headers.get("host")?.toLowerCase() === new URL(env.manageUrl).host;
}
