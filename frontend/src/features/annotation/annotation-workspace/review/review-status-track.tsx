import { useTranslation } from "react-i18next";

import type {
  ReviewWorkspaceUnitContentDataState,
  RuledByRole,
} from "@/api/generated/label-suite.schemas";
import { cn } from "@/lib/utils";

import { knownRoute, type ReviewRoute } from "./review-route";

/** How far a unit is. */
export type UnitState = ReviewWorkspaceUnitContentDataState;

/** Props of {@link ReviewStatusTrack}. */
export interface ReviewStatusTrackProps {
  /** How far the unit is. */
  state: UnitState;
  /** Which way it went; null while the platform has not said, and then no road is marked. */
  route: ReviewRoute | null;
  /** Who ruled on it, also while something of it is left; null while nobody has. */
  ruledAs?: RuledByRole | null;
}

/** How a node looks: walked past, where the unit is, or not reached. */
type NodeLook = "done" | "current" | "todo";

const NODES = {
  done: "border-cta bg-success-bg font-semibold text-cta",
  current: "border-ring bg-accent font-semibold text-primary",
  todo: "border-border bg-card font-medium text-muted-foreground",
} as const satisfies Record<NodeLook, string>;

/** Props of {@link TrackNode}. */
interface TrackNodeProps {
  /** The state it stands for. */
  state: UnitState;
  /** How it looks. */
  look: NodeLook;
  /** Its cell. */
  className: string;
}

function TrackNode({ state, look, className }: TrackNodeProps) {
  const { t } = useTranslation("annotationWorkspace");
  const isCurrent = look === "current";
  return (
    <span
      data-testid="review-track-node"
      data-state={look}
      aria-current={isCurrent ? "step" : undefined}
      className={cn(
        "inline-flex items-center gap-1.25 rounded-full border px-3 py-1 text-(length:--text-meta) whitespace-nowrap",
        NODES[look],
        className,
      )}
    >
      {isCurrent ? (
        <span className="text-(length:--text-label) font-semibold whitespace-pre">
          {t("review.track.current")}
        </span>
      ) : null}
      {t(`review.state.${state}`)}
    </span>
  );
}

/** Props of {@link TrackRoad}. */
interface TrackRoadProps {
  /** The unit went this way. */
  isWalked: boolean;
  /** Its cells. */
  className: string;
}

/** Props of {@link TrackBranch}. */
interface TrackBranchProps extends TrackRoadProps {
  /** What leads this way. */
  children: string;
}

/** What leads down a road, in words that a screen reader reads after the node before it. */
function TrackBranch({ children, isWalked, className }: TrackBranchProps) {
  return (
    <span
      data-testid="review-track-branch"
      data-state={isWalked ? "done" : "todo"}
      className={cn(
        "relative z-1 justify-self-stretch bg-card px-1 text-center text-(length:--text-label) whitespace-nowrap",
        isWalked ? "font-semibold text-cta" : "font-medium text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** The line of a road; a walked one is thicker, too. */
function TrackRail({ isWalked, className }: TrackRoadProps) {
  return (
    <span
      aria-hidden="true"
      className={cn("w-full", isWalked ? "h-0.75 bg-cta" : "h-0.5 bg-border", className)}
    />
  );
}

/** Props of {@link TrackFork}. */
interface TrackForkProps {
  /** The upper line and the lower one, and whether the unit went there. */
  lines: readonly { path: string; isWalked: boolean }[];
  /** Its cells. */
  className: string;
}

/** Where the two roads part or meet: only the drawing of what the words say. */
function TrackFork({ lines, className }: TrackForkProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 28 68" className={cn("h-17 w-7 fill-none", className)}>
      {lines.map(({ path, isWalked }) => (
        <path
          key={path}
          d={path}
          className={isWalked ? "stroke-cta stroke-3" : "stroke-border stroke-2"}
        />
      ))}
    </svg>
  );
}

/**
 * The way of a review unit (design/system review-status-track.md; spec 04-02
 * §審核狀態軌): three nodes and two roads that exclude each other, so it is no
 * line of steps. What is walked is told by words and thickness besides the
 * colour. A branch is read after the node its road begins at.
 */
export function ReviewStatusTrack({ state, route: said, ruledAs = null }: ReviewStatusTrackProps) {
  const { t } = useTranslation("annotationWorkspace");
  const route = knownRoute(said);
  const isApproved = route === "direct";
  // Of a unit in dispute the platform names no way yet: that it is in dispute says which.
  const isDisputed = state === "disputed" || (route !== null && !isApproved);
  // Its line was walked, but nobody arbitrated.
  const isArbitrated = isDisputed && route !== "revised";
  const isOver = state === "finalized";
  const lookOf = (node: UnitState, isPast: boolean): NodeLook => {
    if (node === state) return "current";
    return isPast ? "done" : "todo";
  };
  return (
    <div
      role="list"
      aria-label={t("review.track.label")}
      className="grid w-full min-w-max grid-cols-[auto_28px_auto_auto_1fr_28px_auto] grid-rows-[34px_34px] items-center justify-items-start"
    >
      <div role="listitem" className="contents">
        <TrackNode
          state="pending"
          look={lookOf("pending", isApproved || isDisputed)}
          className="col-start-1 row-span-2 row-start-1"
        />
        <TrackFork
          lines={[
            { path: "M0 34 H12 V17 H28", isWalked: isApproved },
            { path: "M0 34 H12 V51 H28", isWalked: isDisputed },
          ]}
          className="col-start-2 row-span-2 row-start-1"
        />
        <TrackBranch isWalked={isApproved} className="col-start-3 row-start-1">
          {t("review.track.approved")}
        </TrackBranch>
        <TrackRail isWalked={isApproved && isOver} className="col-span-2 col-start-4 row-start-1" />
        <TrackBranch isWalked={isDisputed} className="col-start-3 row-start-2">
          {t("review.track.disputed")}
        </TrackBranch>
      </div>
      <div role="listitem" className="contents">
        <TrackNode
          state="disputed"
          look={lookOf("disputed", isDisputed && isOver)}
          className="col-start-4 row-start-2"
        />
        <TrackRail isWalked={isDisputed && isOver} className="col-start-5 row-start-2" />
        <TrackBranch
          isWalked={isArbitrated && isOver}
          className="col-start-5 row-start-2 justify-self-center"
        >
          {t(ruledAs === "project_leader" ? "review.track.leaderRuled" : "review.track.arbitrated")}
        </TrackBranch>
        <TrackFork
          lines={[
            { path: "M0 17 H16 V34 H28", isWalked: isApproved && isOver },
            { path: "M0 51 H16 V34 H28", isWalked: isDisputed && isOver },
          ]}
          className="col-start-6 row-span-2 row-start-1"
        />
      </div>
      <div role="listitem" className="contents">
        <TrackNode
          state="finalized"
          look={lookOf("finalized", false)}
          className="col-start-7 row-span-2 row-start-1"
        />
      </div>
    </div>
  );
}
