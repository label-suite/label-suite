import {
  ArrowLeft,
  ArrowRight,
  Check,
  ClipboardCheck,
  Clock,
  Code,
  Crown,
  FileText,
  KeyRound,
  ListChecks,
  MonitorPlay,
  Network,
  PenLine,
  ShieldCheck,
  User,
} from "lucide-react";
import type { CustomSlideProps, Deck } from "@/lib/decks";
import { Triad } from "@/components/deck/blocks";
import { DGAP, DS, DTRACK } from "@/components/deck/scale";
import { toneColor } from "@/components/deck/SlideChrome";
import { dkt } from "@/components/deck/theme";
import ArchitectureContainerView from "@notes/components/architecture-container-view";
import PrdSystemContext from "@notes/components/prd-system-context";
import PrdTaskLifecycleFlow from "@notes/components/prd-task-lifecycle-flow";
import PrototypeFrame from "@notes/components/prototype-frame";

// Joins every character with WORD JOINER (U+2060) and turns spaces into
// no-break spaces, so the browser cannot wrap inside the phrase.
const keepTogether = (s: string): string => s.replace(/ /g, "\u00a0").split("").join("\u2060");

// PART 01 — 三個卡住現有流程的問題，收斂成一句要證明的事。
function ProblemsPage({ dark }: CustomSlideProps) {
  return (
    <Triad
      dark={dark}
      statement={`設定驅動的標記流程，${keepTogether("是這篇 Demo Paper 要證明的事")}`}
      emphasis="設定驅動的標記流程"
      items={[
        {
          label: "工具分散",
          desc: "建任務、標記、品質分析分屬不同工具，資料搬動、流程難重現",
        },
        {
          label: "門檻太高",
          desc: "換一種研究任務就要重新學設定方式、或請工程師改程式",
        },
        {
          label: "品質太晚才看到",
          desc: "標記全部做完才發現規則理解不一致，只能整批重標",
        },
      ]}
    />
  );
}

// PART 02 — 一人兩軸：左邊系統角色（全平台恰一個），右邊同一人在不同任務各有任務角色。
// 圖示與 prd-site-map 的 ROLES 一致。
type RoleIcon = typeof User;

const SYSTEM_ROLES: { label: string; icon: RoleIcon; note: string }[] = [
  { label: "平台成員", icon: User, note: "自行註冊或受邀加入" },
  { label: "系統管理員", icon: ShieldCheck, note: "管理帳號與角色權限" },
];

// Icon circles follow the dashboard prototype's role-avatar / step-icon: solid soft fill, no outline, icon in the foreground color.
// Task-role colors come from --data-role-* in design/system/tokens/data-palette.css. The docs site does not
// load that file, so both the light and dark values are copied here; update them together with the token.
type RoleHue = "emerald" | "violet" | "indigo";

const ROLE_HUES: Record<RoleHue, { light: { fg: string; soft: string }; dark: { fg: string; soft: string } }> = {
  emerald: { light: { fg: "#065F46", soft: "#D1FAE5" }, dark: { fg: "#D1FAE5", soft: "#059669" } },
  violet: { light: { fg: "#7C3AED", soft: "#EDE9FE" }, dark: { fg: "#EDE9FE", soft: "#6D28D9" } },
  indigo: { light: { fg: "#4F46E5", soft: "#E0E7FF" }, dark: { fg: "#E0E7FF", soft: "#4338CA" } },
};

const roleHue = (hue: RoleHue, dark: boolean) => (dark ? ROLE_HUES[hue].dark : ROLE_HUES[hue].light);

const TASK_SAMPLES: { task: string; role: string; icon: RoleIcon; hue: RoleHue; note: string }[] = [
  { task: "任務 A", role: "專案負責人", icon: Crown, hue: "emerald", note: "建立任務的人自動取得" },
  { task: "任務 B", role: "標記員", icon: PenLine, hue: "violet", note: "看不到標準答案" },
  { task: "任務 C", role: "審核員", icon: ClipboardCheck, hue: "indigo", note: "同時擔任仲裁者" },
];

function RolesPage({ dark }: CustomSlideProps) {
  const c = dkt(dark);
  const sys = toneColor("blue", c);
  const task = toneColor("orange", c);

  const panel = (t: { fg: string; soft: string }) => ({
    display: "flex",
    flexDirection: "column" as const,
    gap: DGAP.sm,
    padding: DGAP.md,
    borderRadius: "var(--radius-lg)",
    background: dark ? c.sunken : "var(--neutral-50)",
    border: `1px solid ${c.borderSoft}`,
    borderTop: `4px solid ${t.fg}`,
  });
  const head = (t: { fg: string }, title: string, sub: string) => (
    <div style={{ display: "flex", alignItems: "baseline", gap: DGAP.sm, flexWrap: "wrap" }}>
      <span style={{ fontSize: DS.h3, fontWeight: 900, color: t.fg }}>{title}</span>
      <span style={{ fontSize: DS.small, fontWeight: 700, color: c.body }}>{sub}</span>
    </div>
  );
  const foot = (text: string) => (
    <div style={{ marginTop: "auto", paddingTop: DGAP.xs, borderTop: `1px dashed ${c.border}`, fontSize: DS.small, color: c.body }}>
      {text}
    </div>
  );
  const chip = (t: { fg: string; soft: string }, Icon: RoleIcon, label: string, note: string, size = 30) => (
    <div style={{ display: "flex", alignItems: "center", gap: DGAP.sm, minWidth: 0 }}>
      <span
        style={{
          flex: "none",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: size + 22,
          height: size + 22,
          borderRadius: 999,
          background: t.soft,
          color: t.fg,
        }}
      >
        <Icon size={size} strokeWidth={2.2} />
      </span>
      <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
        <span style={{ fontSize: DS.h4, fontWeight: 800, color: c.ink }}>{label}</span>
        <span style={{ fontSize: DS.small, color: c.body }}>{note}</span>
      </span>
    </div>
  );
  const arrow = (Icon: RoleIcon, t: { fg: string }, label: string) => (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, color: t.fg }}>
      <Icon size={48} strokeWidth={2.4} />
      <span style={{ fontSize: DS.small, fontWeight: 800, letterSpacing: DTRACK.label }}>{label}</span>
    </div>
  );

  return (
    <div
      style={{
        height: "100%",
        display: "grid",
        gridTemplateColumns: "minmax(0, 1fr) auto auto auto minmax(0, 1.15fr)",
        alignItems: "stretch",
        columnGap: DGAP.md,
      }}
    >
      <div style={panel(sys)}>
        {head(sys, "系統角色", "全平台・每人恰一個")}
        {chip(sys, SYSTEM_ROLES[0].icon, SYSTEM_ROLES[0].label, SYSTEM_ROLES[0].note)}
        <div style={{ display: "flex", alignItems: "center", gap: DGAP.xs, color: c.muted, fontSize: DS.small, fontWeight: 700 }}>
          <span style={{ flex: 1, borderTop: `1px solid ${c.border}` }} />或<span style={{ flex: 1, borderTop: `1px solid ${c.border}` }} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: DGAP.sm, padding: DGAP.sm, borderRadius: "var(--radius-md)", border: `1.5px solid ${sys.fg}` }}>
          {chip(sys, SYSTEM_ROLES[1].icon, SYSTEM_ROLES[1].label, SYSTEM_ROLES[1].note)}
          <div style={{ marginLeft: DGAP.lg, padding: DGAP.xs, borderRadius: "var(--radius-sm)", border: `1px dashed ${sys.fg}` }}>
            {chip(sys, KeyRound, "Seeder 管理員", "部署時建立，不能停用或移除", 22)}
          </div>
        </div>
        {foot("決定：帳號、系統管理、看得到哪些任務列表")}
      </div>

      {arrow(ArrowLeft, sys, "擇一")}

      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: DGAP.xs }}>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: 132,
            height: 132,
            borderRadius: 999,
            background: c.sunken,
            color: c.ink,
          }}
        >
          <User size={64} strokeWidth={2} />
        </span>
        <span style={{ fontSize: DS.h4, fontWeight: 900, color: c.ink }}>同一個人</span>
      </div>

      {arrow(ArrowRight, task, "依任務")}

      <div style={panel(task)}>
        {head(task, "任務角色", "只在自己參與的任務・每個任務各自指定")}
        <div style={{ display: "flex", flexDirection: "column", gap: DGAP.sm, flex: 1, justifyContent: "center" }}>
          {TASK_SAMPLES.map((it) => (
            <div key={it.task} style={{ display: "flex", alignItems: "center", gap: DGAP.sm }}>
              <span
                style={{
                  flex: "none",
                  width: 96,
                  padding: "6px 0",
                  textAlign: "center",
                  borderRadius: "var(--radius-sm)",
                  background: c.slide,
                  border: `1px solid ${c.border}`,
                  fontSize: DS.small,
                  fontWeight: 800,
                  color: c.body,
                }}
              >
                {it.task}
              </span>
              <span style={{ flex: "none", width: 24, borderTop: `2px solid ${task.fg}` }} />
              {chip(roleHue(it.hue, dark), it.icon, it.role, it.note)}
            </div>
          ))}
        </div>
        {foot("決定：能不能進任務詳情、標記、審核與分析")}
      </div>
    </div>
  );
}

// PART 05 — 實際操作畫面：嵌入 design/prototype 的頁面，簡報時現場操作。
// 需要先執行 `pnpm prototype`（port 4331）；未啟動時 PrototypeFrame 會顯示提示。
// 縮覽圖（live === false）不掛 iframe，只畫佔位，避免側欄同時載入多份 prototype。
// 任務詳情與標記工作區要帶 task_id 等參數才有內容，參數格式見 docs/prototype/navigation.mdx。
// 在 iframe 內點擊後鍵盤焦點會留在 prototype 裡，→ 不會翻頁：先點 iframe 外面再翻。
function prototypePage(page: string, caption: string, query?: string) {
  function PrototypePage({ dark, live, area }: CustomSlideProps) {
    const c = dkt(dark);
    if (!live) {
      return (
        <div
          style={{
            height: "100%",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: DGAP.sm,
            borderRadius: "var(--radius-lg)",
            border: `2px dashed ${c.border}`,
            color: c.muted,
          }}
        >
          <MonitorPlay size={96} strokeWidth={1.6} />
          <span style={{ fontSize: DS.h3, fontWeight: 800, color: c.body }}>{caption}</span>
        </div>
      );
    }
    // PrototypeFrame 底下還有一行 caption 與上下 margin，扣掉約 64px。
    // 簡報一律用亮色介面，不跟著觀看者的系統暗色模式（維護者指示）。
        return (
          <PrototypeFrame
            page={page}
            caption={caption}
            query={query}
            colorScheme="light"
            height={Math.max(320, area.h - 64)}
          />
        );
  }
  return PrototypePage;
}

// 結尾 — 目前進度：五段里程碑軌道。不寫數字（頁數會過時，維護者指示）。
// 狀態改了只要改 PHASES 的 state；軌道填色自動跟到「進行中」那一段。
type PhaseState = "done" | "active" | "todo";

const PHASES: { title: string; icon: RoleIcon; state: PhaseState; outputs: string[] }[] = [
  { title: "產品需求", icon: FileText, state: "done", outputs: ["角色與權限矩陣", "範圍與模組地圖"] },
  { title: "頁面規格", icon: ListChecks, state: "done", outputs: ["逐頁的業務流程", "驗收標準與待釐清"] },
  { title: "互動原型", icon: MonitorPlay, state: "done", outputs: ["規格頁嵌入可操作畫面", "畫面改動先給維護者看"] },
  { title: "架構與開發規範", icon: Network, state: "active", outputs: ["容器、分層與 ADR 效力", "Agent 規則與 SDD 流程"] },
  { title: "實作", icon: Code, state: "todo", outputs: ["依 SDD 逐一實作 change", "後端、前端與 E2E 驗收"] },
];

const STATE_LABEL: Record<PhaseState, string> = { done: "已完成", active: "進行中", todo: "未開始" };

function ProgressPage({ dark }: CustomSlideProps) {
  const c = dkt(dark);
  const good = toneColor("good", c);
  const now = toneColor("orange", c);
  const tone = (s: PhaseState) => (s === "done" ? good : s === "active" ? now : { fg: c.muted, soft: "transparent" });

  const n = PHASES.length;
  const at = PHASES.findIndex((p) => p.state === "active");
  const reach = at < 0 ? (PHASES.every((p) => p.state === "done") ? n - 1 : 0) : at;
  const inset = 50 / n; // 軌道從第一個節點中心畫到最後一個節點中心（%）
  const span = 100 - inset * 2;

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", gap: DGAP.md }}>
      <div style={{ position: "relative", display: "grid", gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
        <div
          aria-hidden="true"
          style={{ position: "absolute", top: "50%", left: `${inset}%`, width: `${span}%`, height: 6, marginTop: -3, borderRadius: 999, background: c.border }}
        />
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            top: "50%",
            left: `${inset}%`,
            width: `${(span * reach) / (n - 1)}%`,
            height: 6,
            marginTop: -3,
            borderRadius: 999,
            background: `linear-gradient(90deg, ${good.fg}, ${now.fg})`,
          }}
        />
        {PHASES.map((p) => {
          const t = tone(p.state);
          const Icon = p.icon;
          return (
            <div key={p.title} style={{ position: "relative", display: "flex", justifyContent: "center" }}>
              <span
                style={{
                  position: "relative",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 120,
                  height: 120,
                  borderRadius: 999,
                  // Same as the dashboard icon circles: solid soft fill, no outline.
                  // 先鋪不透明的投影片底，軌道才不會從半透明的 soft 底透出來
                  background: `linear-gradient(${p.state === "todo" ? c.sunken : t.soft}, ${p.state === "todo" ? c.sunken : t.soft}), ${c.slide}`,
                  color: t.fg,
                  // A ring in the slide color separates the circle from the track; the active phase adds a soft halo.
                  boxShadow: p.state === "active" ? `0 0 0 6px ${c.slide}, 0 0 0 14px ${now.soft}` : `0 0 0 6px ${c.slide}`,
                }}
              >
                <Icon size={54} strokeWidth={2} />
                {p.state === "done" && (
                  <span
                    style={{
                      position: "absolute",
                      right: -4,
                      bottom: -4,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      width: 36,
                      height: 36,
                      borderRadius: 999,
                      background: good.fg,
                      color: c.slide,
                      border: `3px solid ${c.slide}`,
                    }}
                  >
                    <Check size={20} strokeWidth={3} />
                  </span>
                )}
              </span>
            </div>
          );
        })}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, gap: DGAP.sm }}>
        {PHASES.map((p) => {
          const t = tone(p.state);
          return (
            <div
              key={p.title}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: DGAP.sm,
                padding: DGAP.md,
                borderRadius: "var(--radius-lg)",
                background: p.state === "active" ? now.soft : dark ? c.sunken : "var(--neutral-50)",
                border: p.state === "todo" ? `2px dashed ${c.border}` : `1px solid ${p.state === "active" ? now.fg : c.borderSoft}`,
                borderTop: p.state === "todo" ? undefined : `4px solid ${t.fg}`,
              }}
            >
              <span
                style={{
                  alignSelf: "flex-start",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "4px 12px",
                  borderRadius: 999,
                  fontSize: DS.small,
                  fontWeight: 800,
                  letterSpacing: DTRACK.label,
                  color: p.state === "todo" ? c.muted : t.fg,
                  background: p.state === "todo" ? "transparent" : dark ? c.sunken : c.slide,
                  border: `1px solid ${p.state === "todo" ? c.border : t.fg}`,
                }}
              >
                {p.state === "done" ? <Check size={16} strokeWidth={3} /> : p.state === "active" ? <Clock size={16} strokeWidth={2.6} /> : null}
                {STATE_LABEL[p.state]}
              </span>
              <span style={{ fontSize: DS.h3, fontWeight: 900, color: p.state === "todo" ? c.body : c.ink }}>{p.title}</span>
              <ul style={{ margin: 0, paddingLeft: "1.1em", display: "flex", flexDirection: "column", gap: DGAP.xs, fontSize: DS.small, lineHeight: 1.5, color: c.body }}>
                {p.outputs.map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const deck: Deck = {
  slug: "specs/00-prd",
  title: "Label Suite：給學術 NLP 團隊的標記與品質平台",
  eyebrow: "PRODUCT · 定稿",
  generatedAt: "2026-11-15",
  source: "docs/specs/00-prd.mdx",
  slides: [
    {
      layout: "cover",
      nav: "封面",
      eyebrow: "PRODUCT · 定稿",
      title: "Label Suite：給學術 NLP 團隊的標記與品質平台",
      subtitle: "一個設定驅動的平台，走完試標、正式標記、審核與資料品質分析",
      agenda: [
        { n: "01", title: "問題與定位", sub: "三個痛點，一個論文目標" },
        { n: "02", title: "六個角色", sub: "系統角色與任務角色互不影響" },
        { n: "03", title: "系統架構", sub: "C4 第一層與第二層" },
        { n: "04", title: "任務生命週期", sub: "三個模組之間的六次交接" },
        { n: "05", title: "實際操作畫面", sub: "建立任務、標記工作區、品質監控" },
        { n: "06", title: "目前進度", sub: "規格與原型完成，正在補齊開發規範" },
      ],
    },
    {
      layout: "custom",
      nav: "問題與定位",
      num: "01",
      eyebrow: "PART 01 · 專案概述",
      title: "三個卡住現有流程的問題，一篇論文要證明的事",
      // 聽眾不一定知道資料標記是什麼。先給輸入與輸出，再給痛點，
      // 順便定義「任務」—— 下一頁整頁都在講誰在任務裡扮演什麼角色。
      callout: {
        icon: "info",
        text: "標記，就是讓好幾個人依同一套規則，為同一批文字標上答案；一個任務 = 一批資料 + 一套標記規則 + 一組人",
        chip: "先講清楚",
      },
      render: ProblemsPage,
    },
    {
      layout: "custom",
      nav: "六個角色",
      num: "02",
      eyebrow: "PART 02 · 使用者角色",
      title: "六個角色，系統角色與任務角色互不影響",
      callout: {
        icon: "lock",
        text: "標記員能接觸到的任何地方，都看不到標準答案與測試集資訊",
        chip: "資料安全切割",
      },
      render: RolesPage,
    },
    {
      layout: "full-visual",
      nav: "系統情境：C4 第一層",
      num: "03",
      eyebrow: "PART 03 · 系統架構",
      title: "C4 第一層・系統情境：誰在用、碰到哪些外部系統",
      viz: PrdSystemContext,
      vizHint: "點人或系統看互動；切換『部署設定』看 Google、Resend 未設定時的樣子。",
    },
    {
      layout: "full-visual",
      nav: "容器視圖：C4 第二層",
      num: "03",
      eyebrow: "PART 03 · 系統架構",
      title: "C4 第二層・容器視圖：七個容器，只有 Nginx 對外",
      viz: ArchitectureContainerView,
      vizHint: "點容器看關係；切換『資料庫層』看 Lite 與正式部署的差異。",
    },
    {
      layout: "full-visual",
      nav: "任務生命週期：六次交接",
      num: "04",
      eyebrow: "PART 04 · 任務生命週期",
      title: "任務從建立到匯出：三個模組之間的六次交接",
      viz: PrdTaskLifecycleFlow,
      vizHint: "選『逐步走查』依序看每個交接；A1／A2 是退回草稿或再開一輪試標的替代流程。",
      // 這頁的節點標題直接用「試標」與「IAA」，而這是全場解釋流程的骨幹。
      // 兩段定義逐字取自 docs/specs/glossary.mdx 的 term.dry-run 與 term.iaa。
      footnotes: [
        {
          n: "1",
          text: "試標：正式標記前的小規模標記，用來確認標記員對規則的理解是否一致；只產出一致性指標，不產出最終答案。",
        },
        {
          n: "2",
          text: "IAA：標記者間一致性（Inter-Annotator Agreement），衡量多位標記員對同一筆資料標得有多一致；只供專案負責人參考，不會自動擋下任務。",
        },
      ],
    },
    {
      layout: "custom",
      nav: "操作：建立任務",
      num: "05",
      eyebrow: "PART 05 · 實際操作畫面",
      // 點名 task-config.data.js 裡現成的三種設定，比抽象的「任務類型」好懂。
      title: "建立任務：命名實體、面向情感、情緒分類——都只是填設定",
      render: prototypePage("task-management/task-new", "建立任務"),
    },
    {
      layout: "custom",
      nav: "操作：任務詳情",
      num: "05",
      eyebrow: "PART 05 · 實際操作畫面",
      title: "任務詳情：進度、成員與結果都在同一個任務裡",
      render: prototypePage("task-management/task-detail", "任務詳情", "task_id=T003&task_role=project_leader"),
    },
    {
      layout: "custom",
      nav: "操作：標記工作區",
      num: "05",
      eyebrow: "PART 05 · 實際操作畫面",
      title: "標記工作區：標記員看到的畫面，沒有標準答案",
      render: prototypePage(
        "annotation/annotation-workspace",
        "標記工作區",
        "task_id=T001&sample_id=sent-001&role=annotator&run_type=official_run",
      ),
    },
    {
      layout: "custom",
      nav: "操作：品質監控",
      num: "05",
      eyebrow: "PART 05 · 實際操作畫面",
      // 承接上一頁：標記員剛在 T001 標完，負責人在同一個任務看到一致性結果。
      // 這是封面副標「資料品質分析」與 PART 01 痛點三唯一的畫面佐證。
      title: "品質監控：試標一結束，負責人就看得到一致性",
      render: prototypePage(
        "dataset/dataset-analysis-detail",
        "品質監控",
        "task_id=T001&view=quality",
      ),
    },
    {
      layout: "custom",
      nav: "目前進度",
      num: "06",
      eyebrow: "PART 06 · 專案進度",
      title: "目前進度：規格與原型已完成，正在補齊開發規範",
      render: ProgressPage,
    },
  ],
};

export default deck;
