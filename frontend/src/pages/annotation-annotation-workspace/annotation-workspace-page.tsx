import { useSearchParams } from "react-router";

import { readListAddress } from "@/lib/annotation-address";

import { AnnotatorWorkspace } from "./annotator-workspace";
import { ReviewerWorkspace } from "./reviewer-workspace";

/**
 * /annotation/annotation-workspace (spec 04-02): the role in the address picks
 * one of two workspaces. It only chooses what to ask for; whether the person
 * has that role is said by the platform.
 */
export function AnnotationWorkspacePage() {
  const [search] = useSearchParams();
  return readListAddress(search).role === "reviewer" ? (
    <ReviewerWorkspace />
  ) : (
    <AnnotatorWorkspace />
  );
}
