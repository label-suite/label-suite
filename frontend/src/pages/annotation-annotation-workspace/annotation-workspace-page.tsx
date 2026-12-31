import { useSearchParams } from "react-router";

import { readWorkspaceRole } from "@/lib/annotation-address";

import { AnnotatorWorkspace } from "./annotator-workspace";
import { ExceptionWorkspace } from "./exception-workspace";
import { ReviewerWorkspace } from "./reviewer-workspace";

/**
 * /annotation/annotation-workspace (spec 04-02): the role in the address picks
 * one of three workspaces. It only chooses what to ask for; whether the person
 * has that role is said by the platform.
 */
export function AnnotationWorkspacePage() {
  const [search] = useSearchParams();
  const role = readWorkspaceRole(search);
  if (role === "project_leader") return <ExceptionWorkspace />;
  return role === "reviewer" ? <ReviewerWorkspace /> : <AnnotatorWorkspace />;
}
