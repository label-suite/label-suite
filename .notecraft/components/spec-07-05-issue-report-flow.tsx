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

/* ================================================================ 【流程】依規格填寫 ================================================================ */

const FLOWS: Flow[] = [
  {
    id: "record",
    label: "錄製操作",
    trigger: "回報者想讓處理的人看到問題是怎麼發生的",
    result: "表單附上一段錄製，送出前可以回放、重錄或移除",
    lanes: ["平台成員或系統管理員", "系統"],
    nodes: [
      { id: "s", lane: 0, col: 0, kind: "start", label: [] },
      { id: "n1", lane: 0, col: 0, kind: "action", label: ["按「錄製", "操作」"] },
      { id: "n2", lane: 1, col: 1, kind: "system", label: ["顯示", "錄製說明"] },
      { id: "n3", lane: 0, col: 2, kind: "decision", label: ["開始", "錄製？"] },
      { id: "n4", lane: 1, col: 3, kind: "system", label: ["視窗收起", "錄製中"] },
      { id: "n8", lane: 1, col: 5, kind: "system", exception: true, end: true, label: ["登出或關分頁", "錄製捨棄"] },
      { id: "n5", lane: 0, col: 4, kind: "action", label: ["重現問題"] },
      { id: "n6", lane: 0, col: 5, kind: "action", label: ["按「停止」"] },
      { id: "n7", lane: 1, col: 6, kind: "system", end: true, label: ["重開視窗", "附上錄製"] },
    ],
    edges: [
      { id: "a0", from: "s", to: "n1" },
      { id: "a1", from: "n1", to: "n2" },
      { id: "a2", from: "n2", to: "n3", enter: "left" },
      { id: "a3", from: "n3", to: "n4", label: "是" },
      { id: "a4", from: "n4", to: "n5", enter: "left" },
      { id: "a5", from: "n5", to: "n6" },
      { id: "a6", from: "n6", to: "n7" },
      { id: "e1", from: "n3", to: "n1", exception: true, label: "否", exit: "top", enter: "top", via: laneTop(0) + 12 },
      { id: "e2", from: "n4", to: "n7", exception: true, exit: "bottom", enter: "bottom", via: laneBottom(1) - 8 },
      { id: "e3", from: "n5", to: "n8", exception: true, exit: "bottom", enter: "left" },
    ],
    steps: [
      {
        title: "按「錄製操作」",
        body: "回報者在回報視窗的「新回報」按「錄製操作」，系統先顯示錄製說明：會錄下什麼、不會錄下什麼。",
        scenarios: ["錄製前顯示說明"],
        ref: "主流程 1",
        highlight: ["s", "a0", "n1", "a1", "n2"],
      },
      {
        title: "替代：在錄製說明按「取消」",
        body: "不開始錄製：回到表單，不錄製，流程結束。",
        scenarios: ["取消錄製"],
        ref: "A1",
        highlight: ["a2", "n3", "e1", "n1"],
      },
      {
        title: "按「開始錄製」",
        body: "回報視窗收起，畫面上出現錄製中標示，開始錄製。",
        scenarios: ["開始錄製"],
        ref: "主流程 2",
        highlight: ["a2", "n3", "a3", "n4"],
      },
      {
        title: "照常操作、重現問題",
        body: "回報者照常操作，換頁也繼續錄；錄製中標示顯示已錄的時間。",
        scenarios: ["換頁繼續錄製", "錄製中標示不進錄製"],
        ref: "主流程 3",
        highlight: ["a4", "n5"],
      },
      {
        title: "替代：重新整理頁面",
        body: "重新載入後接續錄製，已錄的時間照算，回到第 3 步。",
        scenarios: ["重新整理後接續錄製"],
        ref: "A3",
        highlight: ["n5"],
      },
      {
        title: "替代：錄滿 5 分鐘",
        body: "自動停止，重開視窗附上錄製，等同第 4 步的結果。",
        scenarios: ["錄滿 5 分鐘自動停止"],
        ref: "A2",
        highlight: ["n4", "e2", "n7"],
      },
      {
        title: "例外：登出或關閉分頁",
        body: "回報者登出、登入狀態失效或關閉分頁，這段錄製捨棄，流程結束。",
        scenarios: ["登出時捨棄錄製"],
        ref: "E1",
        highlight: ["n5", "e3", "n8"],
      },
      {
        title: "按「停止」",
        body: "回報者按錄製中標示的「停止」，回報視窗重新打開，表單保留原本填的內容，附上這段錄製。",
        scenarios: ["停止錄製後附上錄製"],
        ref: "主流程 4",
        highlight: ["a5", "n6", "a6", "n7"],
      },
      {
        title: "結果：表單附上一段錄製",
        body: "送出前可以回放、重新錄製或移除錄製。流程結束。",
        scenarios: ["重新錄製", "移除錄製"],
        ref: "結果",
        highlight: ["n7"],
      },
    ],
  },
  {
    id: "submit",
    label: "送出回報",
    trigger: "回報者填好表單",
    result: "回報存在系統裡；議題追蹤上有一張只有標題、回報編號與連結的單，不含錄製、截圖、回報者姓名與 Email",
    lanes: ["平台成員或系統管理員", "系統"],
    nodes: [
      { id: "s", lane: 0, col: 0, kind: "start", label: [] },
      { id: "n1", lane: 0, col: 0, kind: "action", label: ["按「送出」"] },
      { id: "n2", lane: 1, col: 1, kind: "decision", label: ["必填", "與同意？"] },
      { id: "n3", lane: 1, col: 2, kind: "decision", label: ["次數", "未超過？"] },
      { id: "n8", lane: 0, col: 2, kind: "system", exception: true, end: true, label: ["回報太頻繁", "內容保留"] },
      { id: "n4", lane: 1, col: 3, kind: "system", label: ["已收到回報", "等待送出"] },
      { id: "n5", lane: 1, col: 4, kind: "decision", label: ["開單", "成功？"] },
      { id: "n6", lane: 1, col: 5, kind: "system", label: ["一張單", "編號與連結"] },
      { id: "n7", lane: 1, col: 6, kind: "system", end: true, label: ["狀態變成", "已送出"] },
    ],
    edges: [
      { id: "a0", from: "s", to: "n1" },
      { id: "a1", from: "n1", to: "n2" },
      { id: "a2", from: "n2", to: "n3", label: "是" },
      { id: "a3", from: "n3", to: "n4", label: "是" },
      { id: "a4", from: "n4", to: "n5" },
      { id: "a5", from: "n5", to: "n6", label: "是" },
      { id: "a6", from: "n6", to: "n7" },
      { id: "e1", from: "n2", to: "n1", exception: true, label: "否", exit: "left", enter: "bottom" },
      { id: "e2", from: "n3", to: "n8", exception: true, label: "否" },
      { id: "e3", from: "n5", to: "n4", exception: true, label: "否", exit: "bottom", enter: "bottom", via: laneBottom(1) - 8 },
    ],
    steps: [
      {
        title: "按「送出」",
        body: "回報者按「送出」，按鈕在送出期間不能再按，連按也只送一筆；系統檢查必填欄位（有截圖時包含同意）與回報次數。",
        scenarios: ["連按送出只送一筆"],
        ref: "主流程 1",
        highlight: ["s", "a0", "n1", "a1", "n2"],
      },
      {
        title: "例外：必填沒填或沒有同意",
        body: "必填欄位沒填，或附了截圖卻沒有勾選同意：欄位下方顯示提示，不送出，回到第 1 步。",
        scenarios: ["必填沒填", "沒有同意不能送出"],
        ref: "E1",
        highlight: ["n2", "e1", "n1"],
      },
      {
        title: "例外：回報太頻繁",
        body: "這個人一小時內已回報 10 筆、超過次數，顯示「回報太頻繁」，表單內容保留，流程結束。",
        scenarios: ["回報太頻繁"],
        ref: "E2",
        highlight: ["a2", "n3", "e2", "n8"],
      },
      {
        title: "存下回報",
        body: "檢查通過，系統存下回報，視窗顯示「已收到回報」與回報編號，狀態「等待送出」。",
        scenarios: ["送出成功", "同意後連同錄製送出"],
        ref: "主流程 2",
        highlight: ["a2", "n3", "a3", "n4"],
      },
      {
        title: "在議題追蹤開一張單",
        body: "系統在議題追蹤（GitHub）開一張單，標題只有類別前綴與回報編號，內容只放回報編號與回到平台的連結，不放摘要、頁面、問題描述、追蹤碼、錄製、截圖、回報者姓名與 Email；開單成功就往下走。",
        scenarios: ["議題追蹤上的單內容"],
        ref: "主流程 3",
        highlight: ["a4", "n5", "a5", "n6"],
      },
      {
        title: "例外：議題追蹤沒有回應",
        body: "回報照存，狀態維持「等待送出」，系統稍後自動再送；送成功後回到第 3 步的結果。",
        scenarios: ["議題追蹤沒有回應時照存", "議題追蹤恢復後自動送出"],
        ref: "E3",
        highlight: ["n5", "e3", "n4"],
      },
      {
        title: "結果：狀態變成「已送出」",
        body: "回報存在系統裡，議題追蹤上有一張單；回報者在「我的回報」看到「已送出」。流程結束。",
        scenarios: [],
        ref: "結果",
        highlight: ["a6", "n7"],
      },
    ],
  },
  {
    id: "mine",
    label: "查看我的回報",
    trigger: "回報者想知道自己的回報處理到哪裡",
    result: "回報者看得到每一筆的狀態；狀態改變時系統不另外通知",
    lanes: ["平台成員或系統管理員", "系統"],
    nodes: [
      { id: "s", lane: 0, col: 0, kind: "start", label: [] },
      { id: "n1", lane: 0, col: 0, kind: "action", label: ["切到", "「我的回報」"] },
      { id: "n2", lane: 1, col: 1, kind: "decision", label: ["有任何", "回報？"] },
      { id: "n3", lane: 1, col: 0, kind: "system", exception: true, end: true, label: ["顯示", "空狀態"] },
      { id: "n4", lane: 1, col: 2, kind: "decision", label: ["追蹤", "有回應？"] },
      { id: "n8", lane: 1, col: 3, kind: "system", exception: true, label: ["上次狀態", "暫時無法更新"] },
      { id: "n5", lane: 1, col: 4, kind: "system", label: ["列出回報", "與狀態"] },
      { id: "n6", lane: 0, col: 5, kind: "action", end: true, label: ["點一筆看", "截圖與回放"] },
    ],
    edges: [
      { id: "a0", from: "s", to: "n1" },
      { id: "a1", from: "n1", to: "n2" },
      { id: "a2", from: "n2", to: "n4", label: "是" },
      { id: "a3", from: "n4", to: "n5", label: "是", exit: "bottom", enter: "bottom", via: laneBottom(1) - 8 },
      { id: "a4", from: "n5", to: "n6" },
      { id: "e1", from: "n2", to: "n3", exception: true, label: "否", exit: "left", enter: "right" },
      { id: "e2", from: "n4", to: "n8", exception: true, label: "否" },
      { id: "e3", from: "n8", to: "n5", exception: true },
    ],
    steps: [
      {
        title: "切到「我的回報」",
        body: "回報者開啟回報視窗，切到「我的回報」；系統先看有任何回報沒有，只列出自己的回報，最新的在上面。",
        scenarios: ["查看我的回報", "看不到別人的回報"],
        ref: "主流程 1",
        highlight: ["s", "a0", "n1", "a1", "n2"],
      },
      {
        title: "替代：還沒有任何回報",
        body: "顯示空狀態，流程結束。",
        scenarios: ["還沒有回報"],
        ref: "A1",
        highlight: ["n2", "e1", "n3"],
      },
      {
        title: "狀態更新到最新",
        body: "系統列出回報，狀態更新到議題追蹤上的最新狀態：已解決、不處理，或單重新打開後回到已送出。",
        scenarios: ["單以完成關閉", "單以不處理關閉", "單重新打開"],
        ref: "主流程 1",
        highlight: ["a2", "n4", "a3", "n5"],
      },
      {
        title: "例外：議題追蹤沒有回應",
        body: "顯示上一次取得的狀態，清單上方顯示「狀態暫時無法更新」，回到第 2 步。",
        scenarios: ["狀態暫時無法更新"],
        ref: "E1",
        highlight: ["n4", "e2", "n8", "e3", "n5"],
      },
      {
        title: "點一筆",
        body: "顯示這筆的完整內容與狀態；有錄製時可以回放、有截圖時可以放大看，超過保存期限或被系統管理員刪除時改顯示文字。",
        scenarios: ["回放自己的錄製", "錄製超過保存期限", "錄製被刪除", "查看自己的截圖", "截圖過期或被刪除"],
        ref: "主流程 2",
        highlight: ["a4", "n6"],
      },
      {
        title: "結果：知道每一筆的狀態",
        body: "回報者看得到每一筆的狀態；狀態改變時系統不另外通知。流程結束。",
        scenarios: ["狀態改變不通知"],
        ref: "結果",
        highlight: ["n6"],
      },
    ],
  },
];

export default function SpecIssueReportFlow(): ReactElement {
  return <FlowShell flows={FLOWS} />;
}
