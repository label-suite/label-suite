import { useId, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { useReducedMotion } from "motion/react";
import { ChevronLeft, ChevronRight, Play } from "lucide-react";

/**
 * spec-writing 業務流程圖骨架（參考實作）。寫法見同目錄的 flow.md。
 *
 * 使用方式：整份複製到 .notecraft/components/spec-<模組編號>-<頁面編號>-<主題>-flow.tsx，
 * 【骨架】一字不改；【流程】整段換成這份規格的流程資料，default export 改名。
 *
 * 【流程】目前填的是規格 01-01 客戶聯絡紀錄，當作範例：
 * - FLOWS：每段業務流程一筆，包含泳道、節點、連線與走查步驟
 * - 節點位置用「泳道 lane × 欄 col」指定，連線由骨架自動走直角線；
 *   自動路線會穿過其他節點時，用 exit／enter／via 指定（見 flow.md「連線」）
 */

/* ================================================================ 【骨架】不可修改 ================================================================ */

/* ---------------------------------------------------------------- 色票（label-suite-design，來源 design/system/tokens/tokens.css） */

const PRIMARY_STRONG = "#4F46E5"; // --color-primary-strong
const PRIMARY = "#6366F1"; // --color-primary
const PRIMARY_SOFT = "#EEF2FF"; // --color-primary-soft-bg
const WARNING = "#A16207"; // --color-warning
const WARNING_BG = "#FEFCE8"; // --color-warning-bg
const WARNING_TEXT = "#A16207"; // --color-warning
const INK = "#1E1B4B"; // --color-ink
const TEXT = "#1E1B4B"; // --color-ink
const MUTED = "#64748B"; // --color-ink-muted
const FAINT = "#64748B"; // --color-ink-muted (lightest text allowed for WCAG AA)
const LINE = "#E2E8F0"; // --color-border
const LINE_2 = "#C7D2FE"; // --color-primary-border
const LANE_BG = "#F8FAFC"; // --color-slate-50
const FONT = "'Inter','Noto Sans TC','PingFang TC',-apple-system,sans-serif"; // --font-sans

/* ---------------------------------------------------------------- 型別 */

interface Choice {
  value: string;
  label: string;
}

/** 節點種類：開始點、角色操作、系統回應、判斷 */
type NodeKind = "start" | "action" | "system" | "decision";

/** 連線從節點的哪一側出去或進來 */
type Side = "left" | "right" | "top" | "bottom";

interface FlowNode {
  id: string;
  /** 泳道索引，對應 Flow.lanes */
  lane: number;
  /** 欄索引，由左而右從 0 起算；開始點固定畫在第 0 欄左側，col 寫 0 */
  col: number;
  kind: NodeKind;
  /** 節點文字，最多兩行；操作與回應每行 ≤ 6 字，判斷每行 ≤ 4 字並以「？」結尾 */
  label: string[];
  /** 流程在這個節點結束（粗框） */
  end?: boolean;
  /** 例外或替代流程才會走到的節點（黃色） */
  exception?: boolean;
}

interface FlowEdge {
  id: string;
  from: string;
  to: string;
  /** 例外或替代流程（黃色虛線） */
  exception?: boolean;
  /** 判斷出口的文字：是、否，或極短的條件 */
  label?: string;
  /** 指定出口側；不寫時依位置自動決定 */
  exit?: Side;
  /** 指定入口側；不寫時依位置自動決定 */
  enter?: Side;
  /** 折線經過的座標：水平進出時是 x、垂直進出時是 y；用 laneTop／laneBottom／colX 計算 */
  via?: number;
}

interface FlowStep {
  title: string;
  body: string;
  /** 對應的驗收 Scenario 名稱，必須與規格「驗收標準」完全一致；純操作說明可留空 */
  scenarios: string[];
  /** 對應規格「業務流程」的步驟代號，例：主流程 2、E1、A1 */
  ref: string;
  /** 這一步要亮起的節點與連線 id */
  highlight: string[];
}

interface Flow {
  id: string;
  /** 業務流程名稱，與規格「業務流程」章節的粗體標題一致 */
  label: string;
  trigger: string;
  result: string;
  /** 泳道名稱（角色或「系統」），由上而下 */
  lanes: string[];
  nodes: FlowNode[];
  edges: FlowEdge[];
  steps: FlowStep[];
}

interface Point {
  x: number;
  y: number;
}

/* ---------------------------------------------------------------- 幾何 */

const LANE_LABEL_W = 76;
const GRID_LEFT = LANE_LABEL_W + 28;
const COL_W = 96;
const LANE_H = 108;
const NODE_W = 80;
const NODE_H = 44;
const DIAMOND = 36;
const START_R = 7;
const RING = 4;

/** 第 col 欄的中心 x */
function colX(col: number): number {
  return GRID_LEFT + col * COL_W + COL_W / 2;
}

/** 第 lane 條泳道的中心 y */
function laneY(lane: number): number {
  return lane * LANE_H + LANE_H / 2;
}

/** 第 lane 條泳道的上緣 y */
function laneTop(lane: number): number {
  return lane * LANE_H;
}

/** 第 lane 條泳道的下緣 y */
function laneBottom(lane: number): number {
  return (lane + 1) * LANE_H;
}

/** 節點中心點；開始點固定在格線左側 */
function center(n: FlowNode): Point {
  return { x: n.kind === "start" ? LANE_LABEL_W + 14 : colX(n.col), y: laneY(n.lane) };
}

/** 節點中心到邊緣的水平、垂直距離 */
function halfSize(n: FlowNode): Point {
  if (n.kind === "start") return { x: START_R, y: START_R };
  if (n.kind === "decision") return { x: DIAMOND, y: DIAMOND };
  return { x: NODE_W / 2, y: NODE_H / 2 };
}

/** 節點某一側的連接點 */
function anchor(n: FlowNode, side: Side): Point {
  const c = center(n);
  const h = halfSize(n);
  if (side === "left") return { x: c.x - h.x, y: c.y };
  if (side === "right") return { x: c.x + h.x, y: c.y };
  if (side === "top") return { x: c.x, y: c.y - h.y };
  return { x: c.x, y: c.y + h.y };
}

/** 依兩個節點的相對位置決定預設的出口與入口 */
function defaultSides(from: FlowNode, to: FlowNode): [Side, Side] {
  if (from.kind !== "start" && from.col === to.col) return to.lane > from.lane ? ["bottom", "top"] : ["top", "bottom"];
  if (from.lane === to.lane) return to.col > from.col || from.kind === "start" ? ["right", "left"] : ["bottom", "bottom"];
  return ["right", to.lane > from.lane ? "top" : "bottom"];
}

/** 是否水平進出 */
function isHorizontal(side: Side): boolean {
  return side === "left" || side === "right";
}

/** 直角折線的 SVG path */
function routePath(p0: Point, s0: Side, p1: Point, s1: Side, via: number | undefined): string {
  const start = `M${p0.x},${p0.y}`;
  if (isHorizontal(s0) && isHorizontal(s1)) {
    if (p0.y === p1.y) return `${start} H${p1.x}`;
    const mx = via ?? (p0.x + p1.x) / 2;
    return `${start} H${mx} V${p1.y} H${p1.x}`;
  }
  if (!isHorizontal(s0) && !isHorizontal(s1)) {
    if (p0.x === p1.x) return `${start} V${p1.y}`;
    const my = via ?? (p0.y + p1.y) / 2;
    return `${start} V${my} H${p1.x} V${p1.y}`;
  }
  if (isHorizontal(s0)) return `${start} H${p1.x} V${p1.y}`;
  return `${start} V${p1.y} H${p1.x}`;
}

/** 判斷出口文字的位置：貼著出口 */
function labelPos(p0: Point, s0: Side): { x: number; y: number; anchor: "start" | "end" } {
  if (s0 === "right") return { x: p0.x + 6, y: p0.y - 6, anchor: "start" };
  if (s0 === "left") return { x: p0.x - 6, y: p0.y - 6, anchor: "end" };
  if (s0 === "top") return { x: p0.x + 6, y: p0.y - 6, anchor: "start" };
  return { x: p0.x + 10, y: p0.y + 4, anchor: "start" };
}

/* ---------------------------------------------------------------- 圖形 */

/** 節點：開始點（實心圓）、角色操作（藍）、系統回應（白）、判斷（菱形）；例外節點黃色、結束節點粗框 */
/** 泳道名稱超過 5 個字時換行：優先在「或」「、」「／」之後斷開，否則每 5 個字一行 */
function laneLabelLines(name: string): string[] {
  const MAX = 5;
  if (name.length <= MAX) return [name];
  const cut = [...name].findIndex((ch, i) => "或、／".includes(ch) && i + 1 <= MAX && name.length - (i + 1) <= MAX);
  if (cut >= 0) return [name.slice(0, cut + 1), name.slice(cut + 1)];
  const lines: string[] = [];
  for (let i = 0; i < name.length; i += MAX) lines.push(name.slice(i, i + MAX));
  return lines;
}

function FlowNodeShape({ n, active, dim, onClick }: { n: FlowNode; active: boolean; dim: boolean; onClick: () => void }): ReactElement {
  const c = center(n);
  const fill = n.exception ? WARNING_BG : n.kind === "action" ? PRIMARY_SOFT : "#fff";
  const stroke = n.exception ? WARNING : n.kind === "action" ? PRIMARY : n.kind === "decision" ? MUTED : LINE_2;
  const color = n.exception ? WARNING_TEXT : n.kind === "action" ? PRIMARY_STRONG : TEXT;
  const width = n.end ? 2.2 : 1;
  const style: CSSProperties = { cursor: "pointer", opacity: dim ? 0.3 : 1, transition: "opacity 200ms" };
  let shape: ReactNode;
  let ring: ReactNode = null;
  if (n.kind === "start") {
    shape = <circle cx={c.x} cy={c.y} r={START_R} fill={MUTED} />;
    if (active) ring = <circle cx={c.x} cy={c.y} r={START_R + RING} fill="none" stroke={PRIMARY} strokeWidth={2} />;
  } else if (n.kind === "decision") {
    const pts = (d: number): string => `${c.x},${c.y - d} ${c.x + d},${c.y} ${c.x},${c.y + d} ${c.x - d},${c.y}`;
    shape = <polygon points={pts(DIAMOND)} fill={fill} stroke={stroke} strokeWidth={width} />;
    if (active) ring = <polygon points={pts(DIAMOND + RING + 2)} fill="none" stroke={PRIMARY} strokeWidth={2} />;
  } else {
    shape = <rect x={c.x - NODE_W / 2} y={c.y - NODE_H / 2} width={NODE_W} height={NODE_H} rx={6} fill={fill} stroke={stroke} strokeWidth={width} />;
    if (active)
      ring = (
        <rect
          x={c.x - NODE_W / 2 - RING}
          y={c.y - NODE_H / 2 - RING}
          width={NODE_W + RING * 2}
          height={NODE_H + RING * 2}
          rx={8}
          fill="none"
          stroke={PRIMARY}
          strokeWidth={2}
        />
      );
  }
  return (
    <g style={style} onClick={onClick} role="button" aria-label={n.kind === "start" ? "開始" : n.label.join("")}>
      {ring}
      {shape}
      {n.label.map((t, i) => (
        <text
          key={t}
          x={c.x}
          y={c.y + (n.label.length > 1 ? (i === 0 ? -8 : 8) : 0)}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={12}
          fontFamily={FONT}
          fill={color}
        >
          {t}
        </text>
      ))}
    </g>
  );
}

/** 連線：主流程灰色實線、例外與替代流程黃色虛線；亮起時加粗 */
function FlowEdgeLine({ e, nodes, markerId, active, dim }: { e: FlowEdge; nodes: Map<string, FlowNode>; markerId: string; active: boolean; dim: boolean }): ReactElement | null {
  const from = nodes.get(e.from);
  const to = nodes.get(e.to);
  if (!from || !to) return null;
  const [ds0, ds1] = defaultSides(from, to);
  const s0 = e.exit ?? ds0;
  const s1 = e.enter ?? ds1;
  const p0 = anchor(from, s0);
  const p1 = anchor(to, s1);
  const lp = labelPos(p0, s0);
  const color = e.exception ? WARNING : MUTED;
  return (
    <g style={{ opacity: dim ? 0.25 : 1, transition: "opacity 200ms" }}>
      <path
        d={routePath(p0, s0, p1, s1, e.via)}
        fill="none"
        stroke={color}
        strokeWidth={active ? 2.4 : 1.3}
        strokeDasharray={e.exception ? "5 4" : undefined}
        markerEnd={`url(#${markerId}-${e.exception ? "exc" : "main"})`}
      />
      {e.label ? (
        <text x={lp.x} y={lp.y} textAnchor={lp.anchor} fontSize={11.5} fontFamily={FONT} fill={e.exception ? WARNING_TEXT : MUTED}>
          {e.label}
        </text>
      ) : null}
    </g>
  );
}

/* ---------------------------------------------------------------- 控制列 */

function Tabs({
  label,
  value,
  options,
  onChange,
  icon,
}: {
  label: string;
  value: string | null;
  options: Choice[];
  onChange: (v: string) => void;
  icon?: ReactNode;
}): ReactElement {
  return (
    <div role="group" aria-label={label} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
      <span style={{ fontSize: 12, color: MUTED, minWidth: 56 }}>{label}</span>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            style={{
              fontFamily: FONT,
              fontSize: 12.5,
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "4px 12px",
              borderRadius: 999,
              cursor: "pointer",
              border: `1px solid ${on ? PRIMARY_STRONG : LINE_2}`,
              background: on ? PRIMARY_STRONG : "#fff",
              color: on ? "#fff" : TEXT,
            }}
          >
            {icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------- 走查卡片 */

/** 走查卡片：標題、說明、對應 Scenario、規格步驟代號、進度點、上一步與下一步 */
function StepCard({
  step,
  index,
  count,
  onPrev,
  onNext,
  onClose,
}: {
  step: FlowStep | null;
  index: number;
  count: number;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
}): ReactElement {
  const plain: CSSProperties = { fontFamily: FONT, fontSize: 12, border: "none", background: "transparent", padding: "4px 2px", display: "inline-flex", alignItems: "center", gap: 2, cursor: "pointer" };
  if (!step)
    return (
      <div style={{ border: `1px dashed ${LINE_2}`, borderRadius: 8, padding: "12px 14px", fontSize: 12.5, color: MUTED }}>
        選「逐步走查」依序看主流程與例外流程，或直接點擊節點跳到對應的步驟
      </div>
    );
  const last = index === count - 1;
  return (
    <div aria-live="polite" style={{ border: `1px solid ${LINE_2}`, borderRadius: 8, padding: "12px 14px", background: "#fff" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
        <span style={{ fontSize: 11.5, color: FAINT }}>{step.ref}</span>
        <span style={{ fontSize: 14, fontWeight: 600, color: INK }}>{step.title}</span>
      </div>
      <div style={{ fontSize: 12.5, lineHeight: 1.65, color: TEXT, marginTop: 6 }}>{step.body}</div>
      <div style={{ fontSize: 11, lineHeight: 1.5, color: FAINT, marginTop: 8 }}>對應：{step.scenarios.length ? step.scenarios.join("、") : "無（操作說明）"}</div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 10 }}>
        <span role="img" aria-label={`第 ${index + 1} 步，共 ${count} 步`} style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
          {Array.from({ length: count }, (_, i) => (
            <span key={i} style={{ width: 6, height: 6, borderRadius: 999, background: i === index ? PRIMARY : LINE_2 }} />
          ))}
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {index > 0 ? (
            <button type="button" onClick={onPrev} style={{ ...plain, color: MUTED }}>
              <ChevronLeft size={13} />
              上一步
            </button>
          ) : null}
          <button type="button" onClick={last ? onClose : onNext} style={{ ...plain, padding: "4px 12px", borderRadius: 4, background: PRIMARY, color: "#fff" }}>
            {last ? "完成" : "下一步"}
            {last ? null : <ChevronRight size={13} />}
          </button>
        </span>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- 外殼 */

/**
 * 業務流程圖外殼：上方控制列（流程、逐步走查）、觸發與結果、泳道圖、走查卡片、下方圖例。
 * 切換流程會結束走查；點擊節點跳到第一個亮起它的步驟。窄螢幕時只有泳道圖在框內橫向捲動。
 */
function FlowShell({ flows }: { flows: Flow[] }): ReactElement {
  const reduce = useReducedMotion() ?? false;
  const markerId = `flow${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [flowId, setFlowId] = useState(flows[0]?.id ?? "");
  const [stepIdx, setStepIdx] = useState<number | null>(null);

  const flow = flows.find((f) => f.id === flowId) ?? flows[0];
  if (!flow) return <div />;
  const step = stepIdx === null ? null : (flow.steps[stepIdx] ?? null);
  const lit = new Set(step ? step.highlight : []);
  const nodes = new Map(flow.nodes.map((n) => [n.id, n]));
  const maxCol = Math.max(0, ...flow.nodes.map((n) => n.col));
  const w = GRID_LEFT + (maxCol + 1) * COL_W + 8;
  const h = flow.lanes.length * LANE_H;

  const jumpTo = (id: string): void => {
    const i = flow.steps.findIndex((s) => s.highlight.includes(id));
    if (i >= 0) setStepIdx(i);
  };

  return (
    <div className="not-prose" style={{ width: "100%", fontFamily: FONT, color: TEXT }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 10 }}>
        <Tabs
          label="流程"
          value={flow.id}
          options={flows.map((f) => ({ value: f.id, label: f.label }))}
          onChange={(id) => {
            setFlowId(id);
            setStepIdx(null);
          }}
        />
        <Tabs label="走查" value={stepIdx === null ? null : "tour"} options={[{ value: "tour", label: "逐步走查" }]} onChange={() => setStepIdx(0)} icon={<Play size={11} />} />
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "2px 16px", fontSize: 12, color: MUTED, marginBottom: 8 }}>
        <span>觸發：{flow.trigger}</span>
        <span>結果：{flow.result}</span>
      </div>

      <div style={{ border: `1px solid ${LINE_2}`, borderRadius: 8, overflowX: "auto", background: "#fff" }}>
        <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${flow.label}的業務流程泳道圖`} style={{ display: "block", width: "100%", minWidth: Math.round(w * 0.72) }}>
          <defs>
            {(["main", "exc"] as const).map((k) => (
              <marker key={k} id={`${markerId}-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M1 1L9 5L1 9" fill="none" stroke={k === "exc" ? WARNING : MUTED} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
              </marker>
            ))}
          </defs>
          {flow.lanes.map((name, i) => (
            <g key={name}>
              <rect x={0} y={laneTop(i)} width={w} height={LANE_H} fill={i % 2 ? LANE_BG : "#fff"} />
              {i > 0 ? <line x1={0} y1={laneTop(i)} x2={w} y2={laneTop(i)} stroke={LINE} /> : null}
              <line x1={LANE_LABEL_W} y1={laneTop(i)} x2={LANE_LABEL_W} y2={laneBottom(i)} stroke={LINE} />
              <text x={LANE_LABEL_W / 2} y={laneY(i)} textAnchor="middle" dominantBaseline="central" fontSize={13} fontWeight={600} fontFamily={FONT} fill={INK}>
                {laneLabelLines(name).map((line, k, all) => (
                  <tspan key={line} x={LANE_LABEL_W / 2} dy={k === 0 ? `${-(all.length - 1) * 0.6}em` : "1.2em"}>
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          ))}
          {flow.edges.map((e) => (
            <FlowEdgeLine key={e.id} e={e} nodes={nodes} markerId={markerId} active={lit.has(e.id)} dim={step !== null && !lit.has(e.id)} />
          ))}
          {flow.nodes.map((n) => (
            <FlowNodeShape key={n.id} n={n} active={lit.has(n.id)} dim={step !== null && !lit.has(n.id)} onClick={() => jumpTo(n.id)} />
          ))}
        </svg>
      </div>

      <div style={{ marginTop: 10, transition: reduce ? "none" : "opacity 200ms" }}>
        <StepCard
          step={step}
          index={stepIdx ?? 0}
          count={flow.steps.length}
          onPrev={() => setStepIdx((i) => (i === null ? null : Math.max(0, i - 1)))}
          onNext={() => setStepIdx((i) => (i === null ? 0 : Math.min(flow.steps.length - 1, i + 1)))}
          onClose={() => setStepIdx(null)}
        />
      </div>

      <div role="group" aria-label="圖例" style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", marginTop: 8, fontSize: 11.5, color: MUTED }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 14, height: 9, background: PRIMARY_SOFT, border: `1px solid ${PRIMARY}`, borderRadius: 2 }} />
          角色操作
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 14, height: 9, background: "#fff", border: `1px solid ${LINE_2}`, borderRadius: 2 }} />
          系統回應
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 9, height: 9, border: `1px solid ${MUTED}`, transform: "rotate(45deg)" }} />
          判斷
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 16, borderTop: `1.5px dashed ${WARNING}` }} />
          例外／替代流程
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 14, height: 9, border: `2px solid ${LINE_2}`, borderRadius: 2 }} />
          結束
        </span>
      </div>
    </div>
  );
}

/* ================================================================ 【流程】依規格填寫（規格 03-03 任務詳情） ================================================================ */

const FLOWS: Flow[] = [
  {
    id: "enter-detail",
    label: "進入任務詳情",
    trigger: "使用者從任務列表點某個任務",
    result: "使用者停在概覽，看得出現況與下一個該做的決定",
    lanes: ["專案負責人或審核員", "系統"],
    nodes: [
      { id: "s", lane: 0, col: 0, kind: "start", label: [] },
      { id: "n1", lane: 0, col: 0, kind: "action", label: ["點某個", "任務"] },
      { id: "n2", lane: 1, col: 1, kind: "decision", label: ["有負責", "或審核？"] },
      { id: "n3", lane: 1, col: 2, kind: "system", label: ["顯示標頭", "與分頁"] },
      { id: "n4", lane: 1, col: 3, kind: "system", label: ["停在概覽"] },
      { id: "n5", lane: 1, col: 4, kind: "system", end: true, label: ["概覽顯示", "現況"] },
      { id: "n6", lane: 1, col: 5, kind: "system", exception: true, end: true, label: ["進不了", "這一頁"] },
    ],
    edges: [
      { id: "a0", from: "s", to: "n1" },
      { id: "a1", from: "n1", to: "n2" },
      { id: "a2", from: "n2", to: "n3", label: "是" },
      { id: "e1", from: "n2", to: "n6", exception: true, label: "否", exit: "bottom", enter: "bottom", via: laneBottom(1) - 8 },
      { id: "a3", from: "n3", to: "n4" },
      { id: "a4", from: "n4", to: "n5" },
    ],
    steps: [
      {
        title: "從任務列表點某個任務，系統確認他在這個任務有什麼角色",
        body: "看的是任務角色，不是系統角色。同一個人在同一個任務身兼多個角色時取聯集，權限以最寬的那個為準。",
        scenarios: ["同一人有多個角色取聯集"],
        ref: "主流程 1",
        highlight: ["s", "a0", "n1", "a1", "n2"],
      },
      {
        title: "例外：只有標記員的角色，或完全沒有角色",
        body: "只有標記員的角色：帶回任務列表並顯示無權限提示。完全沒有角色：顯示找不到任務，不透露這個任務存在；系統管理員也一樣，他在任務列表看得到這個任務，但在這個任務沒有任務角色時就進不來。流程結束。",
        scenarios: ["標記員被帶回任務列表", "沒有任務角色的系統管理員進不來"],
        ref: "E1",
        highlight: ["n2", "e1", "n6"],
      },
      {
        title: "顯示共用的任務標頭與六個分頁，停在概覽",
        body: "標頭顯示任務名稱與現在的階段，階段跟概覽同一個來源。分頁依固定順序排列，切分頁不會換頁。載入中先顯示骨架，載入失敗顯示可以重試的說明。只有審核員角色的人看到的分頁數與唯讀邊界不同，見下一段流程。",
        scenarios: ["專案負責人看得到六個分頁", "標頭顯示任務名稱與階段", "標頭的階段與概覽同源", "分頁依固定順序排列", "切換分頁不換頁", "載入中顯示骨架", "載入失敗顯示重試"],
        ref: "主流程 2",
        highlight: ["a2", "n3", "a3", "n4"],
      },
      {
        title: "概覽顯示現在到哪一個階段、指標、樣本池與下一步",
        body: "概覽依序顯示六塊，包含四張數字卡、樣本池怎麼分，以及下一步該做什麼。那四張數字卡裡沒有「已完成試標回合」這一張，那個資訊由標頭的階段文字與試標回合表承擔。概覽不含設定區塊，也不另設達標條件的區塊或欄位。",
        scenarios: ["概覽依序顯示六塊", "概覽顯示四張數字卡", "概覽沒有已完成試標回合那張卡", "概覽顯示樣本池分配", "概覽顯示下一步該做什麼", "概覽不含設定區塊", "概覽不顯示達標條件"],
        ref: "主流程 3",
        highlight: ["a4", "n5"],
      },
      {
        title: "結果：停在概覽，看得出現況與下一個該做的決定",
        body: "任務還是草稿、一個試標回合都還沒有的時候，目前回合與最新的一致性指標顯示 —，樣本池只顯示總筆數、不預先佔用任何試標區段，試標回合表一列都沒有。把網址分享給別人會重現同一個畫面。流程結束。",
        scenarios: ["草稿任務的概覽", "分享網址重現同一個畫面"],
        ref: "結果",
        highlight: ["n5"],
      },
    ],
  },
  {
    id: "reviewer-view",
    label: "審核員看到的任務詳情",
    trigger: "只有審核員角色的人從任務列表點某個任務",
    result: "審核員停在唯讀的概覽，看得出現況，但沒有任何編輯入口",
    lanes: ["審核員", "系統"],
    nodes: [
      { id: "s", lane: 0, col: 0, kind: "start", label: [] },
      { id: "n1", lane: 0, col: 0, kind: "action", label: ["審核員進", "到這一頁"] },
      { id: "n2", lane: 1, col: 1, kind: "system", label: ["五個分頁", "全唯讀"] },
      { id: "n3", lane: 1, col: 2, kind: "system", end: true, label: ["概覽唯讀", "顯示現況"] },
      { id: "n4", lane: 0, col: 2, kind: "action", exception: true, label: ["用網址開", "成員管理"] },
      { id: "n5", lane: 1, col: 3, kind: "system", exception: true, label: ["導回概覽", "改寫網址"] },
    ],
    edges: [
      { id: "a0", from: "s", to: "n1" },
      { id: "a1", from: "n1", to: "n2" },
      { id: "a2", from: "n2", to: "n3" },
      { id: "a3", from: "n1", to: "n4", exception: true, exit: "top", enter: "top", via: laneTop(0) + 16 },
      { id: "a4", from: "n4", to: "n5", exception: true },
      { id: "a5", from: "n5", to: "n3", exception: true, exit: "bottom", enter: "bottom", via: laneBottom(1) - 8 },
    ],
    steps: [
      {
        title: "審核員進到這一頁，看得到五個分頁、全部唯讀",
        body: "他看不到成員管理，而且每個看得到的分頁一律唯讀。設定分頁他進得去，只是沒有編輯入口，裡面的階層清單也沒有任何控制項。標記進度裡的最終例外池他也看不到，用網址直連一樣被導回概覽。",
        scenarios: ["審核員看不到成員管理", "審核員進不了成員管理", "審核員直連設定分頁正常進入", "審核員的設定分頁沒有編輯入口", "階層清單是純唯讀", "只有負責人看得到例外池"],
        ref: "主流程 1",
        highlight: ["s", "a0", "n1", "a1", "n2"],
      },
      {
        title: "概覽以唯讀顯示現況與下一步",
        body: "判定框與數字都看得到，推進的按鈕不可用。他的網址給專案負責人打開時，對方看得到的是自己權限範圍內的畫面。",
        scenarios: ["審核員的概覽是唯讀"],
        ref: "主流程 2",
        highlight: ["a2", "n3"],
      },
      {
        title: "替代：他用網址直接開成員管理",
        body: "系統導回概覽並顯示無權限提示，而且網址也改寫成概覽的參數，不會把他留在一個沒有權限的位置。無效的分頁參數也一樣回到概覽。回到第 2 步。",
        scenarios: ["審核員直連成員管理被導回概覽", "無效的分頁參數回到概覽", "審核員的網址給專案負責人看得到"],
        ref: "A1",
        highlight: ["n1", "a3", "n4", "a4", "n5", "a5", "n3"],
      },
      {
        title: "結果：停在唯讀的概覽，沒有任何編輯入口",
        body: "審核員看得出任務現在的狀況與下一步該做什麼，但推不動任何一步。流程結束。",
        scenarios: ["審核員的概覽是唯讀"],
        ref: "結果",
        highlight: ["n3"],
      },
    ],
  },
  {
    id: "own-hours",
    label: "看自己的工時",
    trigger: "使用者點「工時紀錄」",
    result: "使用者看到篩選範圍內的工時明細與匯總",
    lanes: ["專案負責人或審核員", "系統"],
    nodes: [
      { id: "s", lane: 0, col: 0, kind: "start", label: [] },
      { id: "n1", lane: 0, col: 0, kind: "action", label: ["選日期區間", "與階段"] },
      { id: "n2", lane: 1, col: 1, kind: "decision", label: ["是負", "責人？"] },
      { id: "n3", lane: 0, col: 2, kind: "action", label: ["再選成員"] },
      { id: "n4", lane: 1, col: 3, kind: "system", label: ["依完整結果", "算匯總"] },
      { id: "n5", lane: 1, col: 4, kind: "decision", label: ["有紀錄？"] },
      { id: "n6", lane: 1, col: 5, kind: "system", end: true, label: ["明細表", "與匯總"] },
      { id: "n7", lane: 1, col: 6, kind: "system", exception: true, end: true, label: ["尚無工時", "回概覽"] },
    ],
    edges: [
      { id: "a0", from: "s", to: "n1" },
      { id: "a1", from: "n1", to: "n2" },
      { id: "a2", from: "n2", to: "n3", label: "是" },
      { id: "e1", from: "n2", to: "n4", exception: true, label: "否", exit: "bottom", enter: "bottom", via: laneBottom(1) - 8 },
      { id: "a3", from: "n3", to: "n4" },
      { id: "a4", from: "n4", to: "n5" },
      { id: "a5", from: "n5", to: "n6", label: "是" },
      { id: "e2", from: "n5", to: "n7", exception: true, label: "否", exit: "bottom", enter: "bottom", via: laneBottom(1) - 3 },
    ],
    steps: [
      {
        title: "選日期區間與任務階段",
        body: "篩選列上有日期區間與任務階段。只點了起點、還沒點終點時不套用，明細表與匯總維持套用前的結果。改篩選會回到第一頁。",
        scenarios: ["只點起點不套用", "工時篩選改變時回到第一頁", "網址帶著分頁與篩選", "單邊的日期網址保留語意"],
        ref: "主流程 1",
        highlight: ["s", "a0", "n1"],
      },
      {
        title: "是專案負責人的話，還可以選成員",
        body: "專案負責人的篩選列多一個成員，看得到全部人的工時。",
        scenarios: [],
        ref: "主流程 2",
        highlight: ["a1", "n2", "a2", "n3"],
      },
      {
        title: "替代：他是審核員",
        body: "篩選列上沒有成員那一個，而且只看得到自己的工時。少了選成員那一步之後直接進到算匯總，回到第 3 步。",
        scenarios: ["審核員的工時只看得到自己", "審核員沒有成員篩選"],
        ref: "A1",
        highlight: ["n2", "e1", "n4"],
      },
      {
        title: "明細與匯總依完整的篩選結果計算",
        body: "匯總卡與異常提醒算的是整個篩選結果，不是只算目前這一頁。同一個成員同一天可能有多列，所以同一段登入狀態跨多列時，上線時長不相加。工時的分頁狀態和別的分頁各自獨立。",
        scenarios: ["工時匯總依完整篩選結果計算", "四張匯總卡", "工時的分頁狀態獨立"],
        ref: "主流程 3",
        highlight: ["a3", "n4", "a4", "n5"],
      },
      {
        title: "替代：篩選之後一筆都沒有",
        body: "顯示「尚無工時紀錄」與一個回到概覽的入口，不讓使用者卡在一張空表上。流程結束。",
        scenarios: ["工時一筆都沒有"],
        ref: "A2",
        highlight: ["n5", "e2", "n7"],
      },
      {
        title: "結果：看到篩選範圍內的明細與匯總",
        body: "明細表的欄位依序是日期、成員、角色、登入／登出時間、上線時長、工作時長、標記筆數、審核筆數、仲裁筆數、平均速度、標記階段。這一頁不夾帶標記內容。流程結束。",
        scenarios: ["工時明細表的欄位", "工時不夾帶標記內容"],
        ref: "結果",
        highlight: ["a5", "n6"],
      },
    ],
  },
  {
    id: "advance-trial",
    label: "推進試標",
    trigger: "專案負責人在概覽的「下一步」卡片按「新增試標回合 R1」",
    result: "任務進入「正式標記中」，每一筆正式標記的樣本都指派給一位啟用中的標記員",
    lanes: ["專案負責人", "系統", "標記員、審核員"],
    nodes: [
      { id: "s", lane: 0, col: 0, kind: "start", label: [] },
      { id: "n1", lane: 0, col: 0, kind: "action", label: ["發布", "試標回合"] },
      { id: "n2", lane: 1, col: 1, kind: "system", label: ["檢查通過", "建清單指派"] },
      { id: "n3", lane: 2, col: 2, kind: "action", label: ["標記、審核", "仲裁、例外"] },
      { id: "n4", lane: 1, col: 3, kind: "decision", label: ["完成條件", "都滿足？"] },
      { id: "n5", lane: 1, col: 4, kind: "system", label: ["等待確認", "計算 IAA"] },
      { id: "n6", lane: 0, col: 5, kind: "action", label: ["看過結果按", "開始正式標記"] },
      { id: "n7", lane: 1, col: 6, kind: "system", end: true, label: ["檢查通過", "正式標記中"] },
      { id: "n8", lane: 1, col: 5, kind: "system", exception: true, end: true, label: ["狀態不變", "或回到草稿"] },
    ],
    edges: [
      { id: "a0", from: "s", to: "n1" },
      { id: "a1", from: "n1", to: "n2" },
      { id: "a2", from: "n2", to: "n3" },
      { id: "a3", from: "n3", to: "n4", exit: "right", enter: "left" },
      { id: "a4", from: "n4", to: "n5", label: "是" },
      { id: "a5", from: "n5", to: "n6", exit: "top", enter: "left" },
      { id: "a6", from: "n6", to: "n7" },
      { id: "e1", from: "n1", to: "n8", exception: true, exit: "bottom", enter: "bottom", via: laneBottom(1) - 3 },
      { id: "e2", from: "n4", to: "n3", exception: true, label: "否", exit: "bottom", enter: "bottom", via: laneBottom(2) - 12 },
      { id: "e3", from: "n6", to: "n1", exception: true, exit: "top", enter: "top", via: laneTop(0) + 12 },
      { id: "e4", from: "n5", to: "n8", exception: true },
      { id: "e5", from: "n6", to: "n8", exception: true },
    ],
    steps: [
      {
        title: "專案負責人發布試標回合，系統檢查能不能發",
        body: "系統檢查成員人數、抽樣筆數、目標門檻與資料池；第一回合不必填修訂紀錄，第二回合起另外檢查修訂紀錄。",
        scenarios: ["第一回合不必填修訂紀錄", "人數檢查看的是現在還在不在", "抽樣排除本輪已用過的樣本"],
        ref: "主流程 1",
        highlight: ["s", "a0", "n1"],
      },
      {
        title: "例外：任何一項檢查沒過",
        body: "擋下發布並列出缺什麼，任務狀態不變，不建立清單，流程結束。",
        scenarios: ["標記員人數不足擋下發布", "審核員不足一位擋下發布", "發布時非仲裁者的審核員歸零", "試標不得吃光正式標記池", "第二回合起要填修訂紀錄", "勾未變更仍要填理由"],
        ref: "E1",
        highlight: ["n1", "e1", "n8"],
      },
      {
        title: "檢查通過，建立試標清單並指派；完成條件都滿足之後自動轉換",
        body: "系統建立這一回合的試標清單並指派，任務變成「試標中」。標記員與審核員完成這一回合的標記、審核與仲裁，專案負責人處置最終例外池裡的項目，試標完成條件全部滿足時，系統自動把任務轉成「等待 IAA 確認」。",
        scenarios: ["草稿按新增試標回合進試標中", "新增回合才建立清單", "發布是全有或全無", "試標五條都滿足才自動轉"],
        ref: "主流程 2、3",
        highlight: ["a1", "n2", "a2", "n3", "a3", "n4", "a4"],
      },
      {
        title: "替代：還有試標完成條件沒滿足",
        body: "任務維持「試標中」，系統逐項列出還沒滿足的條件與剩餘數，回到第 3 步繼續標記、審核、仲裁與例外處置。",
        scenarios: ["還有待審就維持試標中", "待審核與待仲裁分開列", "未指派的試標作業擋住自動轉換", "新回合不會立刻轉回等待確認"],
        ref: "A1",
        highlight: ["n4", "e2", "n3"],
      },
      {
        title: "計算這一回合的 IAA；計算失敗就由專案負責人重試",
        body: "等待確認時系統計算 IAA：算完之前「開始正式標記」與「新增試標回合 R{n}」都停用，算完之後概覽顯示結果。例外 E2：計算失敗時顯示計算失敗，兩顆按鈕都停用；專案負責人按「重試計算」，回到第 4 步，也就是停在同一個節點重新計算。",
        scenarios: ["計算中兩顆都停用", "計算中不顯示任何 IAA 數值", "算失敗可以重試", "算失敗不等於未達標"],
        ref: "主流程 4、E2",
        highlight: ["n5"],
      },
      {
        title: "看過結果，按「開始正式標記」；沒達標或沒有仲裁者都只提醒",
        body: "系統接著檢查成員人數與剩餘的正式標記池。替代 A3：IAA 沒達標時系統只提醒，不擋「開始正式標記」也不擋「新增試標回合 R{n}」，由專案負責人決定，仍停在第 5 步。替代 A5：沒有指定仲裁者時，發布確認警示爭議將由專案負責人自行裁定，但不擋發布，回到原本那一步；發布試標回合（第 1 步）與開始正式標記（第 5 步）都一樣。",
        scenarios: ["等待確認時兩顆並列", "算完之後未達標不停用", "提醒不會讓按鈕停用", "仲裁者留空不擋發布但要警示"],
        ref: "主流程 5、A3、A5",
        highlight: ["a5", "n6", "n1"],
      },
      {
        title: "替代：專案負責人決定再試標一回合",
        body: "填修訂紀錄並按「新增試標回合 R{n}」，回到第 1 步，重新檢查之後才建立新的回合。",
        scenarios: ["等待確認時兩顆並列", "第二回合起要填修訂紀錄", "新回合不重用舊清單"],
        ref: "A2",
        highlight: ["n6", "e3", "n1"],
      },
      {
        title: "替代：專案負責人按「退回草稿」並確認",
        body: "第 4 步或第 5 步都可以退回。系統關閉目前這一輪、記下選填的退回原因、清掉這一輪的指標，任務回到「草稿」；已經產生的回合、清單、指派與排除紀錄都留著，流程結束。",
        scenarios: ["等待 IAA 確認有退回草稿的入口", "退回草稿的入口不被那兩顆的條件停用", "退回草稿要先確認", "退回的理由是選填", "退回草稿不刪任何既有紀錄"],
        ref: "A4",
        highlight: ["n5", "e4", "n6", "e5", "n8"],
      },
      {
        title: "例外：成員人數不足，或正式標記池一筆都不剩",
        body: "擋下並說明原因，任務維持「等待 IAA 確認」，回到第 5 步，也就是停在同一個節點，等專案負責人再決定。",
        scenarios: ["正式池為 0 擋下發布", "資料池不足與 IAA 分開講", "繞過按鈕直接發布也失敗", "標記員人數不足擋下發布"],
        ref: "E3",
        highlight: ["n6"],
      },
      {
        title: "結果：檢查通過，任務進入「正式標記中」",
        body: "這是主流程第 6 步：系統建立正式標記清單並輪流分派，每一筆正式標記的樣本都指派給一位啟用中的標記員。流程結束。",
        scenarios: ["開始正式標記進正式標記中", "正式標記一筆一個人且輪流分派", "正式標記筆數是扣掉試標的剩餘"],
        ref: "結果",
        highlight: ["a6", "n7"],
      },
    ],
  },
  {
    id: "edit-settings",
    label: "調整任務設定",
    trigger: "專案負責人要改這個任務的某一項設定",
    result: "這個區塊的設定整個更新，或完全沒有變",
    lanes: ["專案負責人", "系統"],
    nodes: [
      { id: "s", lane: 0, col: 0, kind: "start", label: [] },
      { id: "n1", lane: 0, col: 0, kind: "action", label: ["選一個區塊", "檢視設定"] },
      { id: "n2", lane: 0, col: 1, kind: "action", label: ["按「編輯」", "修改內容"] },
      { id: "n3", lane: 1, col: 2, kind: "decision", label: ["欄位都", "合規則？"] },
      { id: "n4", lane: 1, col: 3, kind: "decision", label: ["不必問或", "已確認？"] },
      { id: "n5", lane: 1, col: 5, kind: "system", end: true, label: ["整個存進去", "回檢視狀態"] },
      { id: "n6", lane: 0, col: 2, kind: "action", exception: true, label: ["還沒存", "回到編輯"] },
      { id: "n7", lane: 0, col: 4, kind: "action", exception: true, label: ["只改標記", "說明的指引"] },
      { id: "n8", lane: 1, col: 6, kind: "system", exception: true, end: true, label: ["設定", "沒有變"] },
    ],
    edges: [
      { id: "a0", from: "s", to: "n1" },
      { id: "a1", from: "n1", to: "n2" },
      { id: "a2", from: "n2", to: "n3", exit: "bottom", enter: "left" },
      { id: "a3", from: "n3", to: "n4", label: "是" },
      { id: "a4", from: "n4", to: "n5", label: "是" },
      { id: "e1", from: "n1", to: "n8", exception: true, exit: "bottom", enter: "bottom", via: laneBottom(1) - 8 },
      { id: "e2", from: "n3", to: "n6", exception: true, label: "否" },
      { id: "e3", from: "n4", to: "n6", exception: true, label: "否", exit: "top", enter: "right" },
      { id: "e4", from: "n6", to: "n2", exception: true, exit: "left", enter: "right" },
      { id: "e5", from: "n2", to: "n8", exception: true, exit: "top", enter: "top", via: laneTop(0) + 8 },
      { id: "e6", from: "n1", to: "n7", exception: true, exit: "top", enter: "top", via: laneTop(0) + 18 },
      { id: "e7", from: "n7", to: "n5", exception: true },
    ],
    steps: [
      {
        title: "選一個區塊，系統以檢視狀態顯示存著的設定",
        body: "設定分頁一次只顯示一個區塊。專案負責人選了區塊，看到的是目前存著的設定。",
        scenarios: ["設定分頁列出五個區塊", "一次只顯示一個區塊"],
        ref: "主流程 1",
        highlight: ["s", "a0", "n1"],
      },
      {
        title: "例外：任務在「試標中」、「正式標記中」或「已完成」",
        body: "檢視狀態上的「編輯」看得到但不可用，旁邊寫出唯讀原因，所以走不到修改內容那一步；設定沒有變，流程結束。",
        scenarios: ["離開草稿之後編輯不可用但看得到"],
        ref: "E1",
        highlight: ["n1", "e1", "n8"],
      },
      {
        title: "替代：任務在「等待 IAA 確認」",
        body: "只有「標記說明」能編輯，而且只改得動四個指引內容欄位；內容真的改過並存成功，才產生下一個指引版本，回到第 4 步。",
        scenarios: ["等待 IAA 確認時只有標記說明能編輯", "等待階段改不了強制顯示", "改了指引內容就跳版本"],
        ref: "A3",
        highlight: ["n1", "e6", "n7", "e7", "n5"],
      },
      {
        title: "按「編輯」並修改內容",
        body: "修改的是這一個區塊的內容。還沒按「儲存」之前，存著的設定不變。",
        scenarios: [],
        ref: "主流程 2",
        highlight: ["n1", "a1", "n2"],
      },
      {
        title: "替代：改過內容卻要離開編輯",
        body: "他按「取消」、切到別的區塊或分頁、關掉這個工作頁籤，或在站內離開這一頁，系統先問一次。選繼續編輯就回到第 2 步，也就是停在同一個節點；選放棄變更就丟掉改過的內容，設定沒有變，流程結束。",
        scenarios: ["有未儲存變更時切區塊會先問", "按「取消」也要先問", "關掉編輯中的工作頁籤會先問", "繼續編輯會保住改過的內容", "放棄變更回到檢視狀態"],
        ref: "A2",
        highlight: ["n2", "e5", "n8"],
      },
      {
        title: "按「儲存」，系統檢查這個區塊的每一個欄位",
        body: "欄位都合規則才往下走。換上的資料集檔案要先完成欄位分類與個資審查，才能儲存。",
        scenarios: ["一次儲存是全有或全無", "換上的檔案要分類與審查才能儲存"],
        ref: "主流程 3",
        highlight: ["a2", "n3"],
      },
      {
        title: "例外：欄位不合規則，或換上、補上的檔案匯入失敗",
        body: "這個區塊整個不存，留在編輯狀態並說明原因，回到第 2 步。換上或補上的檔案匯入沒有成功時也一樣：任務仍用原本的資料集，原本沒有的仍然沒有；平台這次收到的檔案清掉，瀏覽器裡選好的檔案、分類與個資審查留著，可以再按一次「儲存」。",
        scenarios: ["一次儲存是全有或全無", "抽樣筆數的範圍會擋", "一個審核員都沒勾會被擋", "換檔案匯入失敗時不影響任務"],
        ref: "E2",
        highlight: ["n3", "e2", "n6", "e4", "n2"],
      },
      {
        title: "替代：他改了任務類型或資料集",
        body: "系統先問一次，講清楚會影響抽樣設定與既有的標記預覽，並列出會被重設的值；沒改這兩項就不必問。確認之後才儲存，並標明哪些值被重設，回到第 4 步；沒有確認就不儲存，回到第 2 步。大分類、輸入類型、輸出類型任何一組改了，重設每回合抽樣筆數與全部目標門檻；只改資料集，只重設每回合抽樣筆數。",
        scenarios: ["改任務類型後儲存要先確認影響", "只改標記設定不問影響", "改任務類型的任何一組都會重設抽樣筆數與目標門檻", "只改資料集不動目標門檻"],
        ref: "A1",
        highlight: ["a3", "n4", "a4", "n5", "e3", "n6", "e4", "n2"],
      },
      {
        title: "結果：整個存進去，回到檢視狀態",
        body: "這是主流程第 4 步：全部通過，系統把這個區塊整個存進去。這個區塊的設定整個更新，或完全沒有變，不會只存一半。流程結束。",
        scenarios: ["一次儲存是全有或全無"],
        ref: "結果",
        highlight: ["a4", "n5"],
      },
    ],
  },
  {
    id: "manage-members",
    label: "管理成員",
    trigger: "專案負責人要讓一個人加入這個任務，或要改變既有成員的參與狀態",
    result: "成員清單顯示每個人在這個任務的角色與狀態",
    lanes: ["專案負責人", "系統", "受邀者"],
    nodes: [
      { id: "s", lane: 0, col: 0, kind: "start", label: [] },
      { id: "n1", lane: 0, col: 0, kind: "action", label: ["選任務角色", "搜尋成員"] },
      { id: "n2", lane: 0, col: 1, kind: "action", label: ["從結果", "加入一個人"] },
      { id: "n3", lane: 1, col: 4, kind: "system", end: true, label: ["成員清單", "顯示啟用"] },
      { id: "n4", lane: 0, col: 2, kind: "decision", exception: true, label: ["改用電子", "郵件？"] },
      { id: "n5", lane: 1, col: 2, kind: "system", exception: true, label: ["成員清單", "顯示邀請中"] },
      { id: "n6", lane: 2, col: 3, kind: "action", exception: true, label: ["點信裡連結", "以該信箱登入"] },
      { id: "n7", lane: 0, col: 4, kind: "decision", exception: true, label: ["是重新", "啟用？"] },
      { id: "n8", lane: 1, col: 5, kind: "system", exception: true, end: true, label: ["停用或移除", "走下一段"] },
    ],
    edges: [
      { id: "a0", from: "s", to: "n1" },
      { id: "a1", from: "n1", to: "n2" },
      { id: "a2", from: "n2", to: "n3", exit: "bottom", enter: "bottom", via: laneBottom(1) - 8 },
      { id: "e1", from: "n1", to: "n4", exception: true, exit: "top", enter: "top", via: laneTop(0) + 10 },
      { id: "e2", from: "n4", to: "n5", exception: true, label: "是" },
      { id: "e3", from: "n5", to: "n6", exception: true, exit: "bottom", enter: "left" },
      { id: "e4", from: "n6", to: "n3", exception: true, exit: "top", enter: "left" },
      { id: "e6", from: "n4", to: "n7", exception: true, label: "否" },
      { id: "e7", from: "n7", to: "n3", exception: true, label: "是" },
      { id: "e8", from: "n7", to: "n8", exception: true, label: "否" },
    ],
    steps: [
      {
        title: "選要指派的任務角色，用帳號、姓名或 Email 搜尋成員",
        body: "可以選的任務角色是審核員或標記員。關鍵字滿 2 個字之後，系統才顯示符合、而且在這個任務還沒有這個角色的人。",
        scenarios: ["搜尋可用三種條件", "搜尋前不顯示任何成員", "關鍵字太短不搜尋", "同一人可被加成第二個角色"],
        ref: "主流程 1",
        highlight: ["s", "a0", "n1"],
      },
      {
        title: "從結果加入一個人",
        body: "那個人以這個角色出現在成員清單，狀態是「啟用」。任務已經離開草稿、加入的是審核員時，系統同時把他排進審核員名冊，接手還沒有人審的工作。",
        scenarios: ["加入後成員清單更新", "離開草稿後加入的審核員接手待審"],
        ref: "主流程 2",
        highlight: ["a1", "n2", "a2", "n3"],
      },
      {
        title: "替代：改用電子郵件邀請",
        body: "寄給一個 Email 之後，那個人以「邀請中」出現在成員清單；受邀者點了信裡的連結，而且以受邀的那個 Email 登入，才算接受邀請、變成「啟用」，流程結束。",
        scenarios: ["邀請成功顯示邀請中", "受邀者登入後成員資格變啟用", "已登入的受邀者點連結就變啟用", "用別的 Email 登入不算接受邀請", "沒點連結只登入不算接受邀請"],
        ref: "A1",
        highlight: ["n1", "e1", "n4", "e2", "n5", "e3", "n6", "e4", "n3"],
      },
      {
        title: "替代：受邀者還沒接受，或邀請已經過期，重寄邀請",
        body: "邀請滿 7 天沒有接受就變成「邀請已過期」。專案負責人按「重寄邀請」，系統寄出新的連結、先前的連結失效，成員清單是「邀請中」，回到等受邀者點新的連結。",
        scenarios: ["重寄邀請寄出新的信", "重寄後先前的連結失效", "邀請過期後的狀態與操作", "過期的連結不算接受邀請", "過期後重寄可以加入"],
        ref: "A4",
        highlight: ["n5", "e3", "n6"],
      },
      {
        title: "例外：Email 格式不對，或重複邀請同一個角色",
        body: "邀請被擋下，不寄出，回到第 1 步，也就是停在同一步改用正確的 Email 或角色。",
        scenarios: ["Email 格式不對擋下", "重複邀請同角色擋下"],
        ref: "E1",
        highlight: ["n1", "e1", "n4"],
      },
      {
        title: "例外：這個部署沒有設定寄信服務",
        body: "「電子郵件邀請」停用並說明原因，按不下去，所以走不到「改用電子郵件？」；搜尋照常可用，回到第 1 步，也就是停在同一個節點。",
        scenarios: ["沒有寄信服務時停用電子郵件邀請"],
        ref: "E2",
        highlight: ["n1"],
      },
      {
        title: "替代：要停用或移除清單上的一個人",
        body: "照「退回停用或移除成員的作業」那一段走，這一段流程結束。還沒接受邀請的人只能重寄邀請或移除，沒有「停用」可以按。",
        scenarios: ["邀請中的人只能重寄或移除", "停用或移除成員都要確認"],
        ref: "A2",
        highlight: ["n1", "e1", "n4", "e6", "n7", "e8", "n8"],
      },
      {
        title: "替代：重新啟用一位停用的成員",
        body: "直接生效，不另外確認。他是審核員時，恢復停用前的審核員與仲裁者勾選；被移除之後重新加入的照新加入的算。流程結束。",
        scenarios: ["重新啟用審核員會恢復勾選"],
        ref: "A3",
        highlight: ["n1", "e1", "n4", "e6", "n7", "e7", "n3"],
      },
      {
        title: "結果：成員清單顯示每個人的角色與狀態",
        body: "成員清單顯示每個人在這個任務的角色與狀態。流程結束。",
        scenarios: ["成員清單欄位", "同一人兩個角色各一列"],
        ref: "結果",
        highlight: ["n3"],
      },
    ],
  },
  {
    id: "return-work",
    label: "退回停用或移除成員的作業",
    trigger: "專案負責人在成員清單對某一列按「停用」或「移除」",
    result: "已提交的紀錄都還在；退回的每一筆標記作業是三種之一：仍然未指派、已由另一位標記員接手，或已被排除。仍然未指派的試標作業會擋住任務進入「等待 IAA 確認」",
    lanes: ["專案負責人", "系統"],
    nodes: [
      { id: "s", lane: 0, col: 0, kind: "start", label: [] },
      { id: "n1", lane: 0, col: 0, kind: "decision", label: ["有按鈕", "可用？"] },
      { id: "n2", lane: 0, col: 1, kind: "decision", label: ["按下並", "確認了？"] },
      { id: "n3", lane: 1, col: 2, kind: "system", label: ["保留已提交", "退回未提交"] },
      { id: "n4", lane: 0, col: 3, kind: "decision", label: ["之後還有", "處理？"] },
      { id: "n5", lane: 1, col: 3, kind: "system", end: true, label: ["退回的作業", "維持未指派"] },
      { id: "n6", lane: 1, col: 0, kind: "system", exception: true, end: true, label: ["成員狀態", "不變"] },
      { id: "n7", lane: 1, col: 4, kind: "system", exception: true, end: true, label: ["待審由系統", "重新分派"] },
      { id: "n8", lane: 0, col: 4, kind: "action", exception: true, end: true, label: ["指派、排除", "或重新啟用"] },
    ],
    edges: [
      { id: "a0", from: "s", to: "n1" },
      { id: "a1", from: "n1", to: "n2", label: "是" },
      { id: "a2", from: "n2", to: "n3", label: "是" },
      { id: "a3", from: "n3", to: "n4", exit: "right", enter: "left" },
      { id: "a4", from: "n4", to: "n5", label: "否" },
      { id: "e1", from: "n1", to: "n6", exception: true, label: "否" },
      { id: "e2", from: "n2", to: "n6", exception: true, label: "否", exit: "bottom", enter: "right" },
      { id: "e3", from: "n3", to: "n7", exception: true, exit: "bottom", enter: "bottom", via: laneBottom(1) - 8 },
      { id: "e4", from: "n4", to: "n8", exception: true, label: "是" },
    ],
    steps: [
      {
        title: "有按鈕可用，按下之後系統先請他二次確認",
        body: "專案負責人對那一列按「停用」或「移除」（還沒接受邀請的人沒有「停用」），確認視窗寫出被影響的人的姓名與角色。",
        scenarios: ["停用或移除成員都要確認"],
        ref: "主流程 1",
        highlight: ["s", "a0", "n1", "a1", "n2"],
      },
      {
        title: "例外：那一列是最後一位啟用中的專案負責人",
        body: "「停用」與「移除」兩顆按鈕都不可用並說明原因，按不下去，也就不會出現二次確認；成員狀態不變，流程結束。",
        scenarios: ["最後一位專案負責人不能停用或移除"],
        ref: "E1",
        highlight: ["n1", "e1", "n6"],
      },
      {
        title: "替代：他沒有確認",
        body: "成員的狀態不變，流程結束。",
        scenarios: ["停用或移除成員都要確認"],
        ref: "A1",
        highlight: ["n2", "e2", "n6"],
      },
      {
        title: "替代：這次操作會讓之後的發布被擋",
        body: "停用之後啟用中的標記員會少於「最少標記者數」，或停用、移除審核員之後不再有未被指定為仲裁者的啟用中審核員時，確認視窗加註之後發布會被擋，但不擋這次操作，回到第 1 步，也就是停在同一個確認視窗。",
        scenarios: ["人數不足時停用要加註警告", "停用審核員會移出名冊"],
        ref: "A2",
        highlight: ["n2"],
      },
      {
        title: "確認停用或移除一位標記員",
        body: "已經提交的全部保留；還沒提交的作業退回未指派，草稿在同一個動作裡作廢；只作用在被選到的那一個角色。",
        scenarios: ["停用標記員保留已提交、退回未提交", "移除只作用在被選的角色", "停用只作用在那一列"],
        ref: "主流程 2",
        highlight: ["a2", "n3"],
      },
      {
        title: "替代：被停用或移除的是審核員",
        body: "已完成的審核保留，待審的筆數在同一個動作裡由系統交給別的審核員，沒有人可以分派時留在未指派；他也被移出審核員與仲裁者兩份名單，流程結束。",
        scenarios: ["移除有待審的審核員", "停用審核員會移出名冊"],
        ref: "A3",
        highlight: ["n3", "e3", "n7"],
      },
      {
        title: "停用或移除到這裡就完成",
        body: "退回的作業維持未指派，等專案負責人之後在「標記進度」逐筆處理。",
        scenarios: ["未指派作業表的欄位"],
        ref: "主流程 3",
        highlight: ["a3", "n4", "a4", "n5"],
      },
      {
        title: "替代：之後重新指派給別人，或明確排除",
        body: "A4：他之後把某一筆重新指派給啟用中的標記員，接手的人從空白紀錄開始，看不到前一位寫的內容，流程結束。A5：他之後明確排除某一筆，系統記下排除紀錄，排除不能撤回，流程結束。",
        scenarios: ["重新指派只能給啟用中的標記員", "接手的人看不到前任的草稿", "排除保留五項資訊", "排除不可撤回"],
        ref: "主流程 3、A4、A5",
        highlight: ["n4", "e4", "n8"],
      },
      {
        title: "替代：之後重新啟用被停用的成員",
        body: "恢復可以被指派的資格，審核員另外恢復停用前的審核員與仲裁者勾選；退回的作業不會自動回到他身上，流程結束。",
        scenarios: ["重新啟用不會自動取回作業", "重新啟用審核員會恢復勾選"],
        ref: "A6",
        highlight: ["n4", "e4", "n8"],
      },
      {
        title: "結果：已提交的紀錄都還在，退回的每一筆是三種之一",
        body: "仍然未指派、已由另一位標記員接手，或已被排除。仍然未指派的試標作業會擋住任務進入「等待 IAA 確認」。流程結束。",
        scenarios: ["停用標記員保留已提交、退回未提交", "未指派的試標作業擋住自動轉換"],
        ref: "結果",
        highlight: ["n5", "n8"],
      },
    ],
  },
];

export default function Spec0303TaskDetailFlow(): ReactElement {
  return <FlowShell flows={FLOWS} />;
}
