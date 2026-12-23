/**
 * An answer as the platform has it (annotation-submission api-contract §一筆作答,
 * §getAnnotationWorkspaceItem): the two writes send its outputs and the item
 * gives them back. The types are the generated client's, under the names the
 * workspace uses.
 */
import type {
  AnnotationAnswerData,
  AnnotationOutputData,
} from "@/api/generated/label-suite.schemas";

/** One output type's answer; the whole answer has one per output type, in the settings' order. */
export type StoredOutput = AnnotationOutputData;

/** Where an answer stands: nobody saved it, a draft, or submitted. */
export type StoredStatus = AnnotationAnswerData["status"];
