import { useTranslation } from "react-i18next";

/** Numbers as every page writes them: a comma between thousands. */
const COUNT = new Intl.NumberFormat("en-US");

/** Props of {@link LeavingRelations}. */
export interface LeavingRelationsProps {
  /** The relations that leave with an entity, each as it is written. */
  relations: readonly string[];
  /** The names of what becomes 「無法判定」 and of the entities that make it so. */
  undecidableWith: readonly { relation: string; entity: string }[];
}

const LINE =
  "mt-1.5 text-(length:--text-label) leading-(--leading-body-zh) [overflow-wrap:anywhere]";

/**
 * What the choices of now take out of the final answer besides (spec 04-02
 * §仲裁版面 第 22 條). It is no warning and keeps nothing from being sent; it is
 * read out as it changes, and nothing is drawn while there is none.
 */
export function LeavingRelations({ relations, undecidableWith }: LeavingRelationsProps) {
  const { t } = useTranslation("common");
  const list = relations.join(t("ruling.separator"));
  return (
    <div role="status" className="min-w-0">
      {undecidableWith.map((names) => (
        <p key={names.relation} data-testid="ws-relations-leaving" className={LINE}>
          {t("ruling.undecidableWith", names)}
        </p>
      ))}
      {relations.length === 0 ? null : (
        <p data-testid="ws-relations-leaving" className={LINE}>
          {t("ruling.leaving", { n: COUNT.format(relations.length), list })}
        </p>
      )}
    </div>
  );
}
