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

/* ================================================================ 【流程】依規格填寫（規格 05-03 資料匯入與版本） ================================================================ */

const FLOWS: Flow[] = [
  {
    id: "seal",
    label: "匯入到定版",
    trigger: "建立者在規格 03-02 第一步上傳一個或多個來源檔",
    result: "一個不可改的版本，每一筆資料都追溯得到來源；匯入之後，答案只有經授權的計分程序讀得到",
    lanes: ["建立者或專案負責人", "系統"],
    nodes: [
      { id: "s", lane: 0, col: 0, kind: "start", label: [] },
      { id: "n1", lane: 0, col: 0, kind: "action", label: ["逐欄宣告", "公開或受保護"] },
      { id: "n0", lane: 1, col: 0, kind: "decision", label: ["可以建", "草稿？"] },
      { id: "n2", lane: 1, col: 1, kind: "decision", label: ["分類與", "來源過？"] },
      { id: "n3", lane: 1, col: 2, kind: "system", label: ["建立三層", "身分"] },
      { id: "n4", lane: 1, col: 3, kind: "decision", label: ["定版驗證", "都過？"] },
      { id: "n5", lane: 1, col: 5, kind: "system", end: true, label: ["轉為已定版", "任務可綁"] },
      { id: "n6", lane: 1, col: 4, kind: "system", exception: true, label: ["不定版：清掉", "或留草稿"] },
      { id: "n7", lane: 1, col: 6, kind: "system", exception: true, end: true, label: ["拒絕第二個", "草稿"] },
    ],
    edges: [
      { id: "a0", from: "s", to: "n1" },
      { id: "a1", from: "n1", to: "n0" },
      { id: "a2", from: "n0", to: "n2", label: "是" },
      { id: "a3", from: "n2", to: "n3", label: "是" },
      { id: "a4", from: "n3", to: "n4" },
      { id: "a5", from: "n4", to: "n5", label: "是", exit: "top", enter: "top", via: laneTop(1) - 8 },
      { id: "e0", from: "n0", to: "n7", exception: true, label: "否", exit: "bottom", enter: "bottom", via: laneBottom(1) - 4 },
      { id: "e1", from: "n2", to: "n6", exception: true, label: "否", exit: "bottom", enter: "bottom", via: laneBottom(1) - 8 },
      { id: "e2", from: "n4", to: "n6", exception: true, label: "否", exit: "right", enter: "left" },
      { id: "e3", from: "n6", to: "n1", exception: true, exit: "top", enter: "top", via: laneTop(0) + 12 },
    ],
    steps: [
      {
        title: "逐欄宣告可公開或受保護",
        body: "建立者在匯入前預覽原始資料，把每一個欄位分成可公開或受保護；兩類互斥，不得有欄位沒分類。每一個檔案另外完成一份個資審查，系統記下是誰、什麼時候。建立任務時任務還不存在，做這件事的人建立成功後才是專案負責人。",
        scenarios: ["個資審查記下誰與什麼時候"],
        ref: "主流程 1",
        highlight: ["s", "a0", "n1"],
      },
      {
        title: "替代：這個資料集已經有一個草稿",
        body: "同一個資料集同一時間最多一個草稿版本，所以第二個草稿直接被拒絕，流程結束。版本號在資料集內唯一只擋得住同號，擋不住兩個不同號的草稿同時在改。",
        scenarios: ["第二個草稿被拒絕"],
        ref: "A2",
        highlight: ["a1", "n0", "e0", "n7"],
      },
      {
        title: "檢查分類、個資審查與來源",
        body: "分類要完整、個資審查要完成、來源要驗得過，而且來源宣告的切分只收訓練、驗證、測試三個值，train、validation、test 視為同義。都過才繼續。",
        scenarios: ["切分只收三個值", "英文的切分寫法視為同義", "不得用欄名猜受保護欄位"],
        ref: "主流程 2",
        highlight: ["n2"],
      },
      {
        title: "替代：分類不過，或切分值不收",
        body: "分類缺漏或矛盾、個資審查沒完成，都不定版。跟著建立任務做的匯入：什麼都不留，回到新增任務的欄位分類那一步修正。草稿任務換檔案或補上第一個資料集：平台也什麼都不留，回到任務詳情的編輯狀態修正。既有的草稿版本：留在草稿，回到第 1 步修正分類。切分不是那三個值之一時，那個值直接被拒絕、不會被收成第四個值，要先修正來源檔。",
        scenarios: ["分類不完整不得定版", "分類重疊不得定版", "個資審查未完成不得定版", "切分只收三個值"],
        ref: "A1",
        highlight: ["a2", "n2", "e1", "n6", "e3", "n1"],
      },
      {
        title: "建立三層身分",
        body: "每一個來源檔成為一筆來源批次，每一筆接受的紀錄成為一筆項目與一筆受保護紀錄。一筆可接受的紀錄都沒有的來源檔仍然成為一筆空批次，保留它的來源順序。",
        scenarios: ["零筆可接受的檔案仍成一批", "受保護紀錄恰好一筆"],
        ref: "主流程 3",
        highlight: ["a3", "n3"],
      },
      {
        title: "定版前驗證身分、重複、摘要與快照",
        body: "整個過程不讀任何含答案的原始資料；同一批次同一行序、同一版本同一來源順序都拒絕重複。",
        scenarios: ["定版不讀含答案的原始資料", "同批次同行序拒絕重複"],
        ref: "主流程 4",
        highlight: ["a4", "n4"],
      },
      {
        title: "例外：既有的草稿版本定版失敗",
        body: "定版過程任一步失敗，整件事完全回滾，版本留在可修正的草稿，不會留下一半寫進去的狀態。重試會得到同樣的結果。流程結束。",
        scenarios: ["定版失敗完全回滾", "重試得到同樣的結果"],
        ref: "E1",
        highlight: ["n4", "e2", "n6"],
      },
      {
        title: "例外：建立任務、換檔案或補上資料集時沒有成功",
        body: "不論是分類、審查還是定版沒過，都沒有草稿可以留：整次不成立，平台這次收到的資料一起清掉，不留這次的版本或來源檔。瀏覽器裡選好的檔案、分類與審查都留著，可以修正後再送一次。建立任務時，任務不建立；換檔案時，任務仍用原本的資料集；補上第一個資料集時，任務仍然沒有資料集。流程結束。",
        scenarios: ["建立任務失敗時不留資料", "換檔案失敗時不留新版本", "補上第一個資料集失敗之後可以再補一次"],
        ref: "E2",
        highlight: ["n2", "e1", "n4", "e2", "n6"],
      },
      {
        title: "結果：轉為已定版，任務可以綁它",
        body: "版本摘要、定版時間、狀態與稽核事件一起寫入，版本從此不可改；後續任務只能綁已定版的版本，而標記員只讀得到公開的部分。建立任務、換檔案或補上第一個資料集時的匯入就會走到這裡，不會停在草稿。流程結束。",
        scenarios: ["建立任務時就定版", "定版四樣一起成立", "任務只能綁已定版的版本", "標記員讀不到答案"],
        ref: "結果",
        highlight: ["a5", "n5"],
      },
    ],
  },
  {
    id: "retighten",
    label: "草稿階段修正分類",
    trigger: "建立者發現某個欄位不該公開",
    result: "分類更嚴格了，而且過程中沒有任何人讀到答案，也沒有任何角色因此取得讀答案的權限",
    lanes: ["專案負責人", "系統"],
    nodes: [
      { id: "s", lane: 0, col: 0, kind: "start", label: [] },
      { id: "n1", lane: 0, col: 0, kind: "action", label: ["把欄位改成", "受保護"] },
      { id: "n2", lane: 1, col: 1, kind: "decision", label: ["方向是", "變嚴格？"] },
      { id: "n3", lane: 1, col: 2, kind: "system", end: true, label: ["刪公開投影", "值搬進私有"] },
      { id: "n4", lane: 1, col: 3, kind: "system", exception: true, end: true, label: ["拒絕", "要重新上傳"] },
    ],
    edges: [
      { id: "a0", from: "s", to: "n1" },
      { id: "a1", from: "n1", to: "n2" },
      { id: "a2", from: "n2", to: "n3", label: "是" },
      { id: "e1", from: "n2", to: "n4", exception: true, label: "否", exit: "bottom", enter: "bottom", via: laneBottom(1) - 8 },
    ],
    steps: [
      {
        title: "把一個欄位從可公開改成受保護",
        body: "版本還是草稿時才做得到。建立者發現某個欄位其實不該公開。",
        scenarios: [],
        ref: "主流程 1",
        highlight: ["s", "a0", "n1"],
      },
      {
        title: "只允許變嚴格這一個方向",
        body: "可公開改成受保護是變嚴格，允許；反過來不行，為尚未分類的欄位新增分類也不行。",
        scenarios: ["草稿改分類只允許一個方向"],
        ref: "主流程 1",
        highlight: ["a1", "n2"],
      },
      {
        title: "替代：方向相反或欄位本來沒分類",
        body: "受保護改成可公開，或為尚未分類的欄位新增分類，都拒絕，並要求重新上傳該批來源重建。流程結束。",
        scenarios: ["受保護改公開被拒絕", "未分類欄位新增分類被拒絕"],
        ref: "A1",
        highlight: ["n2", "e1", "n4"],
      },
      {
        title: "結果：刪掉公開投影，已存的值搬進受保護紀錄",
        body: "系統只刪掉那個欄位的公開投影，並把已經存起來的公開值搬進受保護紀錄。整個過程不讀任何含答案的資料，也沒有任何角色因此取得讀答案的權限。流程結束。",
        scenarios: ["修正分類不新增可讀答案的角色"],
        ref: "結果",
        highlight: ["a2", "n3"],
      },
    ],
  },
  {
    id: "discard",
    label: "丟棄未定版的草稿",
    trigger: "建立者放棄這一版",
    result: "草稿連同它的受限來源一起消失；沒有人能用這條路刪除已定版的版本",
    lanes: ["專案負責人", "系統"],
    nodes: [
      { id: "s", lane: 0, col: 0, kind: "start", label: [] },
      { id: "n1", lane: 0, col: 0, kind: "action", label: ["放棄這一版"] },
      { id: "n2", lane: 1, col: 1, kind: "decision", label: ["未定版", "未引用？"] },
      { id: "n3", lane: 1, col: 2, kind: "system", end: true, label: ["依序刪除", "四樣東西"] },
      { id: "n4", lane: 1, col: 3, kind: "system", exception: true, end: true, label: ["拒絕刪除"] },
    ],
    edges: [
      { id: "a0", from: "s", to: "n1" },
      { id: "a1", from: "n1", to: "n2" },
      { id: "a2", from: "n2", to: "n3", label: "是" },
      { id: "e1", from: "n2", to: "n4", exception: true, label: "否", exit: "bottom", enter: "bottom", via: laneBottom(1) - 8 },
    ],
    steps: [
      {
        title: "建立者放棄這一版",
        body: "只有還沒定版的草稿走得到這條路。",
        scenarios: [],
        ref: "主流程 1",
        highlight: ["s", "a0", "n1"],
      },
      {
        title: "確認還沒定版、也沒有被任何回合引用",
        body: "兩件都要成立才刪。沒有人能用這條路刪除已定版的版本。",
        scenarios: ["未定版草稿可以整批刪除"],
        ref: "主流程 1",
        highlight: ["a1", "n2"],
      },
      {
        title: "例外：已定版或被回合引用",
        body: "版本已經定版，或它的項目被某個回合引用，就拒絕刪除。換檔時刪掉舊版本的內容不走這一段。流程結束。",
        scenarios: ["被引用時不得刪除", "被回合引用的項目不得刪除"],
        ref: "E1",
        highlight: ["n2", "e1", "n4"],
      },
      {
        title: "結果：依序刪除四樣東西",
        body: "依序刪除它的項目、受保護紀錄、來源批次與受限來源，草稿連同受限來源一起消失。流程結束。",
        scenarios: ["未定版草稿可以整批刪除"],
        ref: "結果",
        highlight: ["a2", "n3"],
      },
    ],
  },
  {
    id: "remove-replaced",
    label: "換檔後刪除舊版本",
    trigger: "專案負責人替草稿任務換上新的檔案",
    result: "沒有回合用過的舊版本只剩不含內容的紀錄，用過的版本完整留著；任務一直綁著新的版本",
    lanes: ["專案負責人", "系統"],
    nodes: [
      { id: "s", lane: 0, col: 0, kind: "start", label: [] },
      { id: "n1", lane: 0, col: 0, kind: "action", label: ["換檔並", "儲存成功"] },
      { id: "n2", lane: 1, col: 1, kind: "decision", label: ["換掉且", "沒用過？"] },
      { id: "n3", lane: 1, col: 2, kind: "decision", label: ["整步都", "成功？"] },
      { id: "n4", lane: 1, col: 3, kind: "system", end: true, label: ["只留紀錄", "內容已刪除"] },
      { id: "n5", lane: 1, col: 4, kind: "system", exception: true, end: true, label: ["仍是已定版", "每日再刪"] },
      { id: "n6", lane: 1, col: 5, kind: "system", exception: true, end: true, label: ["照舊保留"] },
    ],
    edges: [
      { id: "a0", from: "s", to: "n1" },
      { id: "a1", from: "n1", to: "n2" },
      { id: "a2", from: "n2", to: "n3", label: "是" },
      { id: "a3", from: "n3", to: "n4", label: "是" },
      { id: "e1", from: "n2", to: "n6", exception: true, label: "否", exit: "bottom", enter: "bottom", via: laneBottom(1) - 8 },
      { id: "e2", from: "n3", to: "n5", exception: true, label: "否", exit: "top", enter: "top", via: laneTop(1) - 8 },
    ],
    steps: [
      {
        title: "換檔並儲存成功",
        body: "任務綁新的版本。專案負責人不必等後面的步驟，畫面上也不會出現。換檔沒有成功時，任務仍用原本的資料集，不走這一段。",
        scenarios: ["換檔時刪掉沒有回合用過的舊版本"],
        ref: "主流程 1",
        highlight: ["s", "a0", "n1"],
      },
      {
        title: "確認舊版本已被換掉，而且從來沒用過",
        body: "系統在背景確認四件事：舊版本已定版、已被換掉、從來沒有任何回合用過、沒有任務綁著。四件都成立才刪。這條規則出現之前就換掉的舊版本，由每日清理從這一步開始（A2）。",
        scenarios: ["換檔時刪掉沒有回合用過的舊版本", "沒刪成功的舊版本由每日清理補刪"],
        ref: "主流程 2",
        highlight: ["a1", "n2"],
      },
      {
        title: "替代：有回合用過",
        body: "只要有任何一個回合用過，舊版本就照舊保留，內容沒有改變；任務後來退回草稿也一樣。流程結束。",
        scenarios: ["連換兩次只留用過的版本"],
        ref: "A1",
        highlight: ["n2", "e1", "n6"],
      },
      {
        title: "刪除內容、只留紀錄，整步都成功才算",
        body: "舊版本的項目、受保護紀錄、來源批次、來源檔與證明文件都刪除，只留下版本自己的紀錄，狀態改成「內容已刪除」；這些一起成立，或整步不算完成。新版本還在用的檔案留著；任務設定的舊版本屬於任務，不刪。",
        scenarios: ["新版本還在用的檔案不刪", "刪除舊版本不動任務的舊設定"],
        ref: "主流程 3",
        highlight: ["a2", "n3"],
      },
      {
        title: "例外：整步沒有成功",
        body: "換檔照樣成立。舊版本不算已刪除，仍是已定版，也沒有人能再用它。流程結束；每日清理執行時再從確認那一步做一次。",
        scenarios: ["沒刪成功的舊版本由每日清理補刪"],
        ref: "E1",
        highlight: ["n3", "e2", "n5"],
      },
      {
        title: "結果：只留紀錄，狀態是「內容已刪除」",
        body: "留下的紀錄沒有資料內容、欄位名稱與檔名，只說得出版本號、父版本、誰在什麼時候匯入，以及什麼時候刪除。流程結束。",
        scenarios: ["刪除舊版本留下不含內容的紀錄"],
        ref: "結果",
        highlight: ["a3", "n4"],
      },
    ],
  },
];

export default function Spec0503IngestionLineageFlow(): ReactElement {
  return <FlowShell flows={FLOWS} />;
}
