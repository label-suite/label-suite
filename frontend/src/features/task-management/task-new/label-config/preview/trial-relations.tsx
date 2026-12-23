import { type ComponentProps, useState } from "react";

import { RelationBuilder } from "@/components/answer-controls/relation-builder";
import type { Triple } from "@/components/answer-controls/relation-triples";

/** Props of {@link TrialRelations}. */
export interface TrialRelationsProps extends Omit<
  ComponentProps<typeof RelationBuilder>,
  "triples" | "onTriples"
> {
  /** The triples to start with: the prefilled ones. */
  initialTriples: readonly Triple[];
}

/** The relation builder with its trial triples, which are never written to the settings. */
export function TrialRelations({ initialTriples, ...props }: TrialRelationsProps) {
  const [triples, setTriples] = useState(initialTriples);
  return <RelationBuilder {...props} triples={triples} onTriples={setTriples} />;
}
