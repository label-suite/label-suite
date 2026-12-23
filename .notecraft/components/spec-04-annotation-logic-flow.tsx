import { useId, useState, type CSSProperties, type KeyboardEvent, type ReactElement } from "react";
import { motion, useReducedMotion } from "motion/react";
import { MousePointerClick, RotateCcw } from "lucide-react";

/**
 * 04 標記作業 Logic Flow：跨頁的操作邏輯流程（docs/specs/04-annotation/index.mdx §Logic Flow）。
 *
 * 四種標準流程圖符號：起訖（圓角膠囊）、頁面（矩形）、判斷（菱形）、其他流程或外部系統（雙邊框矩形）。
 * 節點編號、分段與出處都和 index.mdx 的文字版逐項一致；文字版沒有的連線不畫，缺口只以灰色註記標示。
 */

/* ================================================================ 【骨架】不可修改 ================================================================ */

/* ---------------------------------------------------------------- 色票（label-suite-design，來源 design/system/tokens/tokens.css） */

const PRIMARY = "#6366F1"; // --color-primary
const PRIMARY_STRONG = "#4F46E5"; // --color-primary-strong
const PRIMARY_SOFT = "#EEF2FF"; // --color-primary-soft-bg
const PRIMARY_BORDER = "#C7D2FE"; // --color-primary-border
const INK = "#1E1B4B"; // --color-ink
const MUTED = "#64748B"; // --color-ink-muted (lightest text allowed for WCAG AA)
const SURFACE = "#F5F3FF"; // --color-surface
const WHITE = "#FFFFFF"; // --color-white
const SLATE_50 = "#F8FAFC"; // --color-slate-50
const BORDER = "#E2E8F0"; // --color-border
const INFO = "#1D4ED8"; // --color-info
const INFO_BG = "#EFF6FF"; // --color-info-bg
const WARNING = "#A16207"; // --color-warning
const FONT = "'Inter','Noto Sans TC','PingFang TC',-apple-system,sans-serif"; // --font-sans
const DIM = 0.22;
const EASE: [number, number, number, number] = [0.4, 0, 0.2, 1];

/* ---------------------------------------------------------------- 型別 */

/** terminal 起訖、page 本模組的頁面、decision 判斷、module 其他模組的流程、external 外部系統或收信 */
type NodeKind = "terminal" | "page" | "decision" | "module" | "external";

/** plain 一般、yes 判斷的「是」、no 判斷的「否」或失敗 */
type EdgeKind = "plain" | "yes" | "no";

interface FlowNode {
  /** 與文字版相同的編號：S、E（有明確終點的模組才有）、P1…、D1…、X1… */
  id: string;
  kind: NodeKind;
  lines: string[];
  x: number;
  y: number;
  w: number;
  h: number;
  /** 點選後顯示的說明 */
  note: string;
}

interface FlowEdge {
  id: string;
  from: string;
  to: string;
  kind: EdgeKind;
  /** 折線座標，第一點在起點邊上、最後一點在終點邊上 */
  pts: [number, number][];
  label?: string;
  lp?: [number, number];
  /** 文字版的條目，含出處；起訖連線沒有規格出處 */
  text: string;
}

interface Gap {
  x: number;
  y: number;
  lines: string[];
}

interface Section {
  id: string;
  label: string;
  w: number;
  h: number;
  nodes: FlowNode[];
  edges: FlowEdge[];
  gaps: Gap[];
}

/* ---------------------------------------------------------------- 共用節點輔助：依下方 NOTE 查出處說明 */

function n(id: string, kind: NodeKind, lines: string[], x: number, y: number, w: number, h: number): FlowNode {
  return { id, kind, lines, x, y, w, h, note: NOTE[id] ?? id };
}

/* ================================================================ 【節點與連線】依模組填寫 ================================================================ */

/* ---------------------------------------------------------------- 模組名稱（顯示於 aria-label） */

const MODULE_LABEL = "04 標記作業";

/* ---------------------------------------------------------------- 共用節點（同一個編號在不同分段重複出現） */
const NOTE: Record<string, string> = {
  S: "開始：使用者直接貼一個深連結進入工作區",
  P1: "04-01 標記清單（規格 04-01 §業務流程）",
  P2: "04-02 標記工作區（規格 04-02 §業務流程）",
  D1: "判斷：網址有帶任務嗎？",
  D2: "判斷：任務查得到嗎？",
  D3: "判斷：網址有帶要處理的那一筆嗎？",
  D4: "判斷：那一筆查得到嗎？",
  D5: "判斷：任務設定查得到已發布的那一份嗎？",
  D6: "判斷：任務查得到已發布的設定嗎？（快速入口）",
  D7: "判斷：有可處理的審核單位嗎？（審核員快速入口）",
  D8: "判斷：在任一個任務是標記員或審核員嗎？（側欄的「標記作業」導覽項的卡控）",
  D9: "判斷：網址帶著入口標記嗎？（網址沒帶任務時）",
  D10: "判斷：標記員自己那一份裡有資料嗎？（標記員快速入口）",
  X1: "其他模組：07-01 側欄導覽",
  X2: "其他模組：02-01 儀表板",
  X3: "其他流程：03-03 任務詳情 §最終例外池",
  X4: "其他模組：03-01 任務列表",
};

/* ---------------------------------------------------------------- 資料：每個分段，與該模組 index.mdx 文字版的分段逐項一致 */

const SECTIONS: Section[] = [
  {
    id: "entry",
    label: "進入清單",
    w: 1000,
    h: 385,
    nodes: [
      n("X1", "module", ["07-01", "側欄導覽"], 82, 60, 140, 44),
      n("D8", "decision", ["是標記員", "或審核員嗎？"], 342, 60, 210, 86),
      n("X2", "module", ["02-01", "儀表板"], 82, 175, 140, 44),
      n("D1", "decision", ["有帶任務？"], 502, 175, 120, 74),
      n("D2", "decision", ["任務查得到？"], 702, 175, 130, 74),
      n("P1", "page", ["04-01", "標記清單"], 892, 175, 120, 48),
      n("D9", "decision", ["有入口標記？"], 702, 300, 140, 74),
    ],
    edges: [
      { id: "1-1", from: "X1", to: "D8", kind: "plain", pts: [[152, 60], [237, 60]], label: "側欄「標記作業」", lp: [203, 48], text: "X1 → D8（側欄點「標記作業」，系統先確認任務角色；07-01 §進入模組的條件 第 1 條；04-01 §開清單 觸發）" },
      { id: "1-2", from: "D8", to: "X2", kind: "no", pts: [[342, 103], [342, 130], [82, 130], [82, 153]], label: "否：擋下，回儀表板", lp: [217, 122], text: "D8 否 → X2（在任何一個任務都不是標記員或審核員：點得到「標記作業」的人不會只當專案負責人，那種人的導覽項讀作「例外處置」、進任務列表，見 07-01 §導覽項目與可見性 第 5 條；平常這種人的「標記作業」是停用的，只有側欄還沒依新的任務角色更新時點得到，見 07-01 §導覽項目與可見性 第 12 條；系統擋下，「標記作業」回到儀表板並顯示說明；07-01 §進入模組的條件 第 3 條；07-01 §驗收標準「沒有任務角色時點擊標記作業」）" },
      { id: "1-3", from: "D8", to: "D1", kind: "yes", pts: [[447, 60], [502, 60], [502, 138]], label: "是", lp: [474, 50], text: "D8 是 → D1（進入標記作業，標記員與審核員落在標記清單；07-01 §進入模組的條件 第 1 條與其條列；04-01 §開清單 主流程第 1～2 步）" },
      { id: "1-4", from: "X2", to: "D1", kind: "plain", pts: [[152, 175], [442, 175]], label: "儀表板任務列非快速區", lp: [297, 167], text: "X2 → D1（儀表板任務列的非快速區點進來；04-01 §開清單 觸發；§兩種入口並存 第 2 條）" },
      { id: "1-5", from: "D1", to: "D9", kind: "no", pts: [[502, 212], [502, 300], [632, 300]], label: "否", lp: [518, 262], text: "D1 否 → D9（04-01 §開清單 A1；§沒帶任務時挑一個任務 主流程第 2 步）" },
      { id: "1-6", from: "D9", to: "P1", kind: "no", pts: [[772, 300], [872, 300], [872, 199]], label: "否：未指定任務", lp: [822, 292], text: "D9 否 → P1（沒有入口標記，視為深連結：顯示「未指定任務」與回儀表板的入口；04-01 §沒帶任務時挑一個任務 E1；§路由上下文與回退 第 6 條）" },
      { id: "1-7", from: "D9", to: "P1", kind: "yes", pts: [[702, 337], [702, 350], [912, 350], [912, 199]], label: "是：列出可挑的任務", lp: [807, 342], text: "D9 是 → P1（帶著入口標記，也就是從側欄進來：列出他有標記員或審核員角色的任務讓他挑，一個都沒有時顯示這一頁的空狀態；04-01 §沒帶任務時挑一個任務 主流程第 3 步、A1；§路由上下文與回退 第 11、12 條）" },
      { id: "1-8", from: "P1", to: "D1", kind: "plain", pts: [[842, 199], [842, 245], [532, 245], [532, 194]], label: "挑一個任務", lp: [690, 237], text: "P1 點可挑的任務 → D1（帶著那個任務重新進入這一頁；04-01 §沒帶任務時挑一個任務 主流程第 4 步；§路由上下文與回退 第 11 條）" },
      { id: "1-9", from: "D1", to: "D2", kind: "yes", pts: [[562, 175], [637, 175]], label: "是", lp: [600, 165], text: "D1 是 → D2（04-01 §開清單 主流程第 3 步）" },
      { id: "1-10", from: "D2", to: "P1", kind: "no", pts: [[702, 138], [702, 110], [892, 110], [892, 151]], label: "否：找不到這個任務", lp: [797, 102], text: "D2 否 → P1（顯示「找不到這個任務」與回儀表板的入口；04-01 §開清單 E1；§路由上下文與回退 第 7、8 條）" },
      { id: "1-11", from: "D2", to: "P1", kind: "yes", pts: [[767, 175], [832, 175]], label: "是", lp: [800, 165], text: "D2 是 → P1（顯示任務資訊卡與資料清單；04-01 §開清單 主流程第 3 步、結果）" },
      { id: "1-12", from: "P1", to: "X2", kind: "plain", pts: [[952, 175], [985, 175], [985, 372], [30, 372], [30, 197]], label: "麵包屑第 1 層／回儀表板", lp: [620, 364], text: "P1 → X2（麵包屑第 1 層／回儀表板；04-01 §入口麵包屑 第 3、5 條；沒帶任務或任務查不到時麵包屑零個連結，回儀表板靠的是頁內入口，§入口麵包屑 第 8 條、§路由上下文與回退 第 6～8 條）" },
    ],
    gaps: [],
  },
  {
    id: "pick",
    label: "挑一筆進工作區",
    w: 945,
    h: 310,
    nodes: [
      n("P1", "page", ["04-01", "標記清單"], 80, 185, 110, 120),
      n("S", "terminal", ["直接貼深連結"], 325, 275, 90, 36),
      n("D3", "decision", ["有帶那一筆？"], 325, 185, 110, 70),
      n("D4", "decision", ["那一筆查得到？"], 495, 185, 110, 70),
      n("D5", "decision", ["設定查得到？"], 670, 185, 120, 70),
      n("P2", "page", ["04-02", "標記工作區"], 860, 185, 120, 48),
    ],
    edges: [
      { id: "2-1", from: "P1", to: "D3", kind: "plain", pts: [[135, 135], [303, 135], [303, 164]], label: "點某一筆", lp: [190, 127], text: "P1 點某一筆 → D3（標記員點清單裡的某一筆；04-01 §在清單裡挑一筆進工作區 主流程第 1～2 步）" },
      { id: "2-2", from: "P1", to: "D3", kind: "plain", pts: [[135, 178], [281, 178]], label: "編輯／仲裁", lp: [190, 170], text: "P1 點某一列或它的「編輯」「仲裁」→ D3（審核員點整列和按那一列的動作按鈕去處相同；自己還沒送出標記的那幾列不進工作區；04-01 §每列的動作：編輯或仲裁 第 24、26、30 條；§自己還沒送出標記的那幾筆 第 90 條）" },
      { id: "2-3", from: "P1", to: "D3", kind: "plain", pts: [[135, 192], [281, 192]], label: "沒有人提交說明列", lp: [190, 209], text: "P1 點「尚未提交」說明列入口 → D3（審核員點它，不帶標記員身分；04-01 §沒有人提交的樣本 第 36～38 條）" },
      { id: "2-4", from: "P1", to: "D3", kind: "plain", pts: [[135, 235], [303, 235], [303, 206]], label: "試標回饋連結", lp: [190, 252], text: "P1 點試標回饋的有效引用連結 → D3（帶到該樣本並定位指南段落；04-01 §試標歷史回饋 第 5、6 條）" },
      { id: "2-5", from: "S", to: "D3", kind: "plain", pts: [[325, 257], [325, 220]], text: "S → D3（起訖連線，無規格條文；04-02 §進入工作區 觸發的三個入口之一）" },
      { id: "2-6", from: "D3", to: "P1", kind: "no", pts: [[325, 150], [325, 100], [110, 100], [110, 125]], label: "否：導回清單", lp: [217, 92], text: "D3 否 → P1（導回標記清單；04-02 §進入工作區 E2；§進不來的時候：導回清單 第 3 條）" },
      { id: "2-7", from: "D3", to: "D4", kind: "yes", pts: [[380, 185], [440, 185]], label: "是", lp: [410, 175], text: "D3 是 → D4（04-02 §進入工作區 主流程第 3 步）" },
      { id: "2-8", from: "D4", to: "D5", kind: "no", pts: [[495, 220], [495, 255], [670, 255], [670, 220]], label: "否：回退第一筆、改寫網址", lp: [582, 272], text: "D4 否 → D5（回退到第一筆並把網址改寫成實際顯示的那一筆，接回設定檢查；04-02 §進入工作區 E3；§網址一直指向目前這一筆 第 7 條）" },
      { id: "2-9", from: "D4", to: "D5", kind: "yes", pts: [[550, 185], [610, 185]], label: "是", lp: [580, 175], text: "D4 是 → D5（04-02 §進入工作區 主流程第 3 步）" },
      { id: "2-10", from: "D5", to: "P1", kind: "no", pts: [[670, 150], [670, 50], [80, 50], [80, 125]], label: "否：導回清單，不得以預設控制項呈現", lp: [375, 42], text: "D5 否 → P1（導回標記清單，不得以任何預設的輸出類型或空白控制項呈現工作區；審核員自己還沒送出同一筆的標記也從這個出口導回；04-02 §進入工作區 E1、E5；§進不來的時候：導回清單 第 1、10 條）" },
      { id: "2-11", from: "D5", to: "P2", kind: "yes", pts: [[730, 185], [800, 185]], label: "是", lp: [765, 175], text: "D5 是 → P2（載入樣本、說明檔案與進度，三欄就位；04-02 §進入工作區 主流程第 4 步）" },
      { id: "2-12", from: "P2", to: "P1", kind: "plain", pts: [[860, 161], [860, 25], [50, 25], [50, 125]], label: "說明彈窗按「返回標記清單」", lp: [455, 17], text: "P2 點說明彈窗的「返回標記清單」→ P1（不記下確認，下次進來照樣顯示彈窗；04-02 §指引閘門：第一次進來先讀說明 第 3 條）" },
      { id: "2-13", from: "D4", to: "P1", kind: "no", pts: [[495, 150], [495, 75], [95, 75], [95, 125]], label: "否，而且自己沒有資料", lp: [330, 67], text: "D4 否 → P1（標記員自己那一份一筆都沒有：沒有第一筆可以回退，導回標記清單；04-02 §進入工作區 E4；§進不來的時候：導回清單 第 9 條）" },
    ],
    gaps: [],
  },
  {
    id: "quick",
    label: "快速續做與快速審核",
    w: 845,
    h: 280,
    nodes: [
      n("X2", "module", ["02-01", "儀表板"], 85, 85, 130, 44),
      n("P1", "page", ["04-01", "標記清單"], 85, 220, 110, 44),
      n("D6", "decision", ["設定查得到？"], 380, 160, 120, 70),
      n("D10", "decision", ["自己有資料？"], 595, 65, 130, 60),
      n("D7", "decision", ["有可處理單位？"], 595, 160, 130, 70),
      n("P2", "page", ["04-02", "標記工作區"], 760, 118, 120, 48),
    ],
    edges: [
      { id: "3-1", from: "X2", to: "D6", kind: "plain", pts: [[150, 85], [380, 85], [380, 125]], label: "儀表板「快速繼續／快速審核」", lp: [265, 77], text: "X2 點「快速繼續／快速審核」→ D6（04-01 §從儀表板直接續做 觸發、主流程第 1～2 步）" },
      { id: "3-2", from: "P1", to: "D6", kind: "plain", pts: [[85, 198], [85, 160], [320, 160]], label: "清單任務卡的快速入口", lp: [200, 152], text: "P1 點任務資訊卡的「快速繼續／快速審核」→ D6（04-01 §在清單裡挑一筆進工作區 A1；§兩種入口並存 第 6 條）" },
      { id: "3-3", from: "D6", to: "P1", kind: "no", pts: [[380, 195], [380, 220], [140, 220]], label: "否：導回清單", lp: [260, 212], text: "D6 否 → P1（那個任務查不到已發布的設定，導回標記清單；04-01 §從儀表板直接續做 E1）" },
      { id: "3-4", from: "D6", to: "D10", kind: "yes", pts: [[410, 143], [410, 65], [530, 65]], label: "是（標記員）", lp: [470, 57], text: "D6 是、而且是標記員 → D10（先看角色，是標記員才看他自己那一份；04-01 §從儀表板直接續做 主流程第 3 步）" },
      { id: "3-5", from: "D10", to: "P2", kind: "yes", pts: [[660, 65], [760, 65], [760, 94]], label: "是", lp: [700, 57], text: "D10 是 → P2（帶著最新未完成的那一筆直接進入工作區；04-01 §從儀表板直接續做 主流程第 4 步；§兩種入口並存 第 4、5、10 條）" },
      { id: "3-6", from: "D10", to: "P1", kind: "no", pts: [[595, 35], [595, 22], [10, 22], [10, 220], [30, 220]], label: "否：到標記清單", lp: [340, 14], text: "D10 否 → P1（標記員自己那一份一筆都沒有，從儀表板按的人到標記清單；在清單上這顆按鈕是停用的；04-01 §從儀表板直接續做 E2；§兩種入口並存 第 11 條）" },
      { id: "3-7", from: "D6", to: "D7", kind: "yes", pts: [[440, 160], [530, 160]], label: "是（審核員）", lp: [485, 150], text: "D6 是、而且是審核員 → D7（目標改成下一個可處理的審核單位，不看他有沒有自己的標記資料；04-01 §從儀表板直接續做 A1；§沒有可處理的審核單位 第 76～80 條）" },
      { id: "3-8", from: "D7", to: "P2", kind: "yes", pts: [[660, 160], [760, 160], [760, 142]], label: "是", lp: [700, 152], text: "D7 是 → P2（進到工作區時落在那個可處理單位；04-01 §沒有可處理的審核單位 第 78～80 條）" },
      { id: "3-9", from: "D7", to: "P1", kind: "no", pts: [[595, 195], [595, 258], [85, 258], [85, 242]], label: "否：導回清單，顯示沒有可處理", lp: [340, 249], text: "D7 否 → P1（導回清單，不帶樣本，顯示「沒有可處理」的空狀態，只剩要先送出自己標記才能審的單位時改說明這一點；04-01 §沒有可處理的審核單位 第 82～86 條；§自己還沒送出標記的那幾筆 第 93 條）" },
    ],
    gaps: [],
  },
  {
    id: "after",
    label: "作業完成後的去向",
    w: 745,
    h: 210,
    nodes: [
      n("P2", "page", ["04-02", "標記工作區"], 70, 130, 120, 120),
      n("P1", "page", ["04-01", "標記清單"], 435, 130, 110, 120),
      n("X2", "module", ["02-01", "儀表板"], 655, 130, 130, 44),
    ],
    edges: [
      { id: "4-1", from: "P2", to: "P1", kind: "plain", pts: [[130, 85], [380, 85]], label: "標記員全部已提交：自動回清單", lp: [255, 77], text: "P2 → P1（標記員提交成功、指派給他的全部已提交，自動導回清單，那一筆顯示為已提交；04-02 §提交之後往哪 第 2、3 條）" },
      { id: "4-2", from: "P2", to: "P1", kind: "plain", pts: [[130, 115], [380, 115]], label: "未定稿且已無可處理單位：自動回清單", lp: [255, 107], text: "P2 → P1（審核員或仲裁送出成功、這次送出沒有讓單位定稿、而且這個任務已經沒有可處理的單位，自動導回清單並帶「已無可處理單位」的提示；讓單位定稿的那一次送出必須停在原單位、不導頁；04-02 §審核員送出之後往哪 第 1、2、9、11 條）" },
      { id: "4-3", from: "P2", to: "P1", kind: "plain", pts: [[130, 145], [380, 145]], label: "定稿卡剩餘量 0：點回清單連結", lp: [255, 137], text: "P2 → P1（定稿卡剩餘量為 0 時，使用者主動點那顆唯一的回清單連結；04-02 §定稿卡上的剩餘可處理量與歸零去向 第 11～13 條）" },
      { id: "4-4", from: "P2", to: "P1", kind: "plain", pts: [[130, 175], [380, 175]], label: "側欄連結／麵包屑第 2 層：保留篩選與身分", lp: [255, 167], text: "P2 → P1（側欄的「標記作業」連結、或麵包屑第 2 層，逐字沿用或轉發檢視狀態與身分；04-02 §提交之後往哪 第 4 條；§入口麵包屑的第三層 第 5、6 條）" },
      { id: "4-5", from: "P1", to: "X2", kind: "plain", pts: [[490, 130], [590, 130]], label: "麵包屑第 1 層", lp: [540, 122], text: "P1 → X2（麵包屑第 1 層；04-01 §入口麵包屑 第 3 條）" },
      { id: "4-6", from: "P2", to: "X2", kind: "plain", pts: [[70, 70], [70, 35], [655, 35], [655, 108]], label: "麵包屑第 1 層", lp: [370, 27], text: "P2 → X2（麵包屑第 1 層；04-02 §入口麵包屑的第三層 第 1 條）" },
    ],
    gaps: [],
  },
  {
    id: "exception",
    label: "專案負責人的例外處置入口",
    w: 720,
    h: 230,
    nodes: [
      n("X3", "module", ["03-03", "最終例外池"], 95, 120, 170, 48),
      n("P2", "page", ["04-02", "標記工作區"], 345, 120, 130, 48),
      n("X2", "module", ["02-01", "儀表板"], 580, 50, 130, 44),
      n("X4", "module", ["03-01", "任務列表"], 640, 175, 130, 44),
    ],
    edges: [
      { id: "5-1", from: "X3", to: "P2", kind: "plain", pts: [[180, 120], [280, 120]], label: "進入處置畫面", lp: [230, 110], text: "X3 → P2（專案負責人在任務詳情的最終例外池，點某一項的「進入處置畫面」，帶著完整的審核單位身分與爭議項識別；03-03 §最終例外池 第 6 條；04-02 §最終例外池是最後一道出口、§例外處置畫面的外殼）" },
      { id: "5-2", from: "P2", to: "X2", kind: "plain", pts: [[345, 96], [345, 50], [515, 50]], label: "麵包屑第 1 層「例外處置」", lp: [430, 42], text: "P2 → X2（麵包屑第 1 層在例外處置時顯示「例外處置」，仍連儀表板；04-02 §入口麵包屑的第三層 第 1 條）" },
      { id: "5-3", from: "P2", to: "X3", kind: "plain", pts: [[330, 144], [330, 170], [110, 170], [110, 144]], label: "收尾完／麵包屑第 2 層", lp: [220, 162], text: "P2 → X3（全部待處置例外項收尾完，或處置例外時點麵包屑第 2 層，回到這個任務的最終例外池；04-02 §最終例外池是最後一道出口 第 9 條；§入口麵包屑的第三層 第 1、8 條）" },
      { id: "5-4", from: "P2", to: "X4", kind: "plain", pts: [[410, 135], [450, 135], [450, 175], [575, 175]], label: "側欄「例外處置」", lp: [512, 167], text: "P2 → X4（處置例外時點側欄的「例外處置」，進到任務列表；04-02 §最終例外池是最後一道出口 第 10 條；07-01 §進入模組的條件）" },
    ],
    gaps: [],
  },
];

/* ================================================================ 【骨架】不可修改 ================================================================ */

/* ---------------------------------------------------------------- 樣式 */

function nodeColors(kind: NodeKind): { fill: string; stroke: string; text: string } {
  switch (kind) {
    case "page":
      return { fill: PRIMARY_SOFT, stroke: PRIMARY, text: PRIMARY_STRONG };
    case "decision":
      return { fill: SURFACE, stroke: PRIMARY_BORDER, text: INK };
    case "module":
      return { fill: INFO_BG, stroke: INFO, text: INFO };
    case "external":
      return { fill: SLATE_50, stroke: MUTED, text: INK };
    case "terminal":
      return { fill: WHITE, stroke: INK, text: INK };
  }
}

const EDGE_COLOR: Record<EdgeKind, string> = { plain: MUTED, yes: PRIMARY, no: WARNING };

const KIND_LABEL: Record<NodeKind, string> = {
  terminal: "起訖",
  page: "頁面",
  decision: "判斷",
  module: "其他流程",
  external: "外部系統",
};

/* ---------------------------------------------------------------- 圖形 */

function Shape({ node }: { node: FlowNode }): ReactElement {
  const c = nodeColors(node.kind);
  const { x, y, w, h } = node;
  const left = x - w / 2;
  const top = y - h / 2;
  if (node.kind === "decision") {
    const pts = `${x},${top} ${x + w / 2},${y} ${x},${top + h} ${left},${y}`;
    return <polygon points={pts} fill={c.fill} stroke={c.stroke} strokeWidth={1.5} />;
  }
  if (node.kind === "terminal") {
    return <rect x={left} y={top} width={w} height={h} rx={h / 2} fill={c.fill} stroke={c.stroke} strokeWidth={1.5} />;
  }
  if (node.kind === "module" || node.kind === "external") {
    return (
      <g>
        <rect x={left} y={top} width={w} height={h} rx={4} fill={c.fill} stroke={c.stroke} strokeWidth={1.5} />
        <line x1={left + 8} y1={top} x2={left + 8} y2={top + h} stroke={c.stroke} strokeWidth={1.2} />
        <line x1={left + w - 8} y1={top} x2={left + w - 8} y2={top + h} stroke={c.stroke} strokeWidth={1.2} />
      </g>
    );
  }
  return <rect x={left} y={top} width={w} height={h} rx={4} fill={c.fill} stroke={c.stroke} strokeWidth={1.5} />;
}

function NodeText({ node }: { node: FlowNode }): ReactElement {
  const c = nodeColors(node.kind);
  const two = node.lines.length > 1;
  return (
    <text x={node.x} y={node.y} textAnchor="middle" fontFamily={FONT} fill={c.text}>
      {node.lines.map((line, i) => {
        const isCode = two && i === 0 && /^\d/.test(line);
        return (
          <tspan key={line} x={node.x} dy={two ? (i === 0 ? -3 : 15) : 5} fontSize={isCode ? 12 : 13} fontWeight={isCode ? 500 : 600}>
            {line}
          </tspan>
        );
      })}
    </text>
  );
}

/* ---------------------------------------------------------------- 主元件 */

type Selection = { type: "node"; id: string } | { type: "edge"; id: string } | null;

export default function SpecAnnotationLogicFlow(): ReactElement {
  const reduce = useReducedMotion();
  const uid = useId().replace(/:/g, "");
  const [tab, setTab] = useState<string>(SECTIONS[0].id);
  const [switched, setSwitched] = useState<boolean>(false);
  const [sel, setSel] = useState<Selection>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);

  const activate = (ev: KeyboardEvent<SVGGElement>, next: Selection): void => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      setSel(next);
    }
  };

  const section = SECTIONS.find((s) => s.id === tab) ?? SECTIONS[0];
  const nodeById = new Map(section.nodes.map((nd) => [nd.id, nd]));

  const litNodes = new Set<string>();
  const litEdges = new Set<string>();
  if (sel?.type === "node") {
    litNodes.add(sel.id);
    for (const e of section.edges) {
      if (e.from === sel.id || e.to === sel.id) {
        litEdges.add(e.id);
        litNodes.add(e.from);
        litNodes.add(e.to);
      }
    }
  } else if (sel?.type === "edge") {
    const e = section.edges.find((ed) => ed.id === sel.id);
    if (e) {
      litEdges.add(e.id);
      litNodes.add(e.from);
      litNodes.add(e.to);
    }
  }
  const active = sel !== null;
  const transition = { duration: reduce ? 0 : 0.2, ease: EASE };

  const detail = ((): { title: string; body: string } => {
    if (sel?.type === "node") {
      const nd = nodeById.get(sel.id);
      if (nd) return { title: `${nd.id}・${KIND_LABEL[nd.kind]}`, body: nd.note };
    }
    if (sel?.type === "edge") {
      const e = section.edges.find((ed) => ed.id === sel.id);
      if (e) return { title: `連線 ${e.from} → ${e.to}`, body: e.text };
    }
    return { title: "點節點或連線", body: "下方會顯示它在文字版的條目與規格出處；再點一次空白處取消。" };
  })();

  const tabStyle = (on: boolean): CSSProperties => ({
    fontFamily: FONT,
    fontSize: 13,
    fontWeight: on ? 600 : 500,
    color: on ? PRIMARY_STRONG : MUTED,
    background: on ? PRIMARY_SOFT : "transparent",
    border: `1px solid ${on ? PRIMARY_BORDER : BORDER}`,
    borderRadius: 8,
    padding: "6px 12px",
    cursor: "pointer",
    transition: "all 150ms cubic-bezier(0.4,0,0.2,1)",
  });

  return (
    <div className="not-prose mx-auto w-full max-w-5xl" style={{ fontFamily: FONT, color: INK }}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
      <div role="tablist" aria-label="Logic Flow 分段" className="flex flex-wrap items-center gap-2">
        {SECTIONS.map((s, i) => (
          <button
            key={s.id}
            id={`${uid}-tab-${s.id}`}
            type="button"
            role="tab"
            aria-selected={s.id === tab}
            aria-controls={`${uid}-panel`}
            tabIndex={s.id === tab ? 0 : -1}
            onKeyDown={(ev) => {
              if (ev.key !== "ArrowRight" && ev.key !== "ArrowLeft") return;
              ev.preventDefault();
              const next = SECTIONS[(i + (ev.key === "ArrowRight" ? 1 : SECTIONS.length - 1)) % SECTIONS.length];
              setTab(next.id);
              setSel(null);
              setSwitched(true);
              document.getElementById(`${uid}-tab-${next.id}`)?.focus();
            }}
            style={tabStyle(s.id === tab)}
            onClick={() => {
              setTab(s.id);
              setSel(null);
              setSwitched(true);
            }}
          >
            {`分段${["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"][i] ?? i + 1}：${s.label}`}
          </button>
        ))}
      </div>
        {active && (
          <button type="button" onClick={() => setSel(null)} style={{ ...tabStyle(false), display: "inline-flex", alignItems: "center", gap: 4 }}>
            <RotateCcw size={14} aria-hidden="true" />
            取消選取
          </button>
        )}
      </div>

      <div
        id={`${uid}-panel`}
        role="tabpanel"
        aria-labelledby={`${uid}-tab-${section.id}`}
        style={{ border: `1px solid ${BORDER}`, borderRadius: 8, overflowX: "auto", background: WHITE }}
      >
        <motion.div
          key={section.id}
          initial={switched && !reduce ? { opacity: 0, y: 4 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduce ? 0 : 0.25, ease: EASE }}
        >
          <svg
            viewBox={`0 0 ${section.w} ${section.h}`}
            role="group"
            aria-label={`${MODULE_LABEL} Logic Flow：${section.label}；用 Tab 移到節點或連線，按 Enter 看出處`}
            style={{ display: "block", width: "100%", minWidth: Math.round(section.w * 0.78) }}
            onClick={() => setSel(null)}
          >
            <defs>
              {(Object.keys(EDGE_COLOR) as EdgeKind[]).map((k) => (
                <marker key={k} id={`${uid}-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0,0 L10,5 L0,10 z" fill={EDGE_COLOR[k]} />
                </marker>
              ))}
            </defs>

            {section.edges.map((e) => {
              const op = !active || litEdges.has(e.id) ? 1 : DIM;
              const d = e.pts.map(([px, py], i) => `${i === 0 ? "M" : "L"}${px},${py}`).join(" ");
              const color = EDGE_COLOR[e.kind];
              return (
                <motion.g
                  key={e.id}
                  animate={{ opacity: op }}
                  transition={transition}
                  style={{ cursor: "pointer", outline: "none" }}
                  tabIndex={0}
                  role="button"
                  aria-label={`連線 ${e.from} 到 ${e.to}${e.label ? `，${e.label}` : ""}`}
                  aria-pressed={sel?.type === "edge" && sel.id === e.id}
                  onFocus={() => setFocusKey(`e-${e.id}`)}
                  onBlur={() => setFocusKey(null)}
                  onKeyDown={(ev) => activate(ev, { type: "edge", id: e.id })}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setSel({ type: "edge", id: e.id });
                  }}
                >
                  <path d={d} fill="none" stroke={focusKey === `e-${e.id}` ? PRIMARY_BORDER : "transparent"} strokeWidth={focusKey === `e-${e.id}` ? 8 : 12} strokeLinejoin="round" />
                  <path
                    d={d}
                    fill="none"
                    stroke={color}
                    strokeWidth={litEdges.has(e.id) ? 2.2 : 1.5}
                    strokeDasharray={e.kind === "no" ? "5 4" : undefined}
                    markerEnd={`url(#${uid}-${e.kind})`}
                  />
                  {e.label && e.lp && (
                    <text x={e.lp[0]} y={e.lp[1]} textAnchor="middle" fontFamily={FONT} fontSize={12} fontWeight={500} fill={e.kind === "plain" ? MUTED : color} stroke={WHITE} strokeWidth={4} paintOrder="stroke">
                      {e.label}
                    </text>
                  )}
                </motion.g>
              );
            })}

            {section.nodes.map((nd) => {
              const op = !active || litNodes.has(nd.id) ? 1 : DIM;
              return (
                <motion.g
                  key={nd.id}
                  animate={{ opacity: op }}
                  transition={transition}
                  style={{ cursor: "pointer", outline: "none" }}
                  tabIndex={0}
                  role="button"
                  aria-label={nd.note}
                  aria-pressed={sel?.type === "node" && sel.id === nd.id}
                  onFocus={() => setFocusKey(`n-${nd.id}`)}
                  onBlur={() => setFocusKey(null)}
                  onKeyDown={(ev) => activate(ev, { type: "node", id: nd.id })}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setSel({ type: "node", id: nd.id });
                  }}
                >
                  {focusKey === `n-${nd.id}` && (
                    <rect x={nd.x - nd.w / 2 - 5} y={nd.y - nd.h / 2 - 5} width={nd.w + 10} height={nd.h + 10} rx={8} fill="none" stroke={PRIMARY_STRONG} strokeWidth={2} />
                  )}
                  <Shape node={nd} />
                  <NodeText node={nd} />
                  <text x={nd.x - nd.w / 2} y={nd.y - nd.h / 2 - 4} fontFamily={FONT} fontSize={12} fontWeight={600} fill={MUTED} textAnchor="start">
                    {nd.kind === "decision" ? "" : nd.id}
                  </text>
                  {nd.kind === "decision" && (
                    <text x={nd.x + nd.w / 2 - 6} y={nd.y - nd.h / 2 + 8} fontFamily={FONT} fontSize={12} fontWeight={600} fill={MUTED}>
                      {nd.id}
                    </text>
                  )}
                </motion.g>
              );
            })}

            {section.gaps.map((g) => (
              <text key={`${g.x}-${g.y}`} x={g.x} y={g.y} fontFamily={FONT} fontSize={12} fill={MUTED} textAnchor={g.x > section.w / 2 ? "start" : "middle"} opacity={active ? DIM : 1}>
                {g.lines.map((line, i) => (
                  <tspan key={line} x={g.x} dy={i === 0 ? 0 : 15}>
                    {line}
                  </tspan>
                ))}
              </text>
            ))}
          </svg>
        </motion.div>
      </div>

      <div className="mt-3 flex items-start gap-2" style={{ fontSize: 14, lineHeight: 1.6 }} aria-live="polite">
        <MousePointerClick size={16} color={PRIMARY_STRONG} aria-hidden="true" style={{ marginTop: 3, flexShrink: 0 }} />
        <div>
          <div style={{ fontWeight: 600, color: INK }}>{detail.title}</div>
          <div style={{ color: MUTED }}>{detail.body}</div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1" style={{ fontSize: 12, color: MUTED }}>
        <span>圓角膠囊：起訖</span>
        <span>矩形：頁面</span>
        <span>菱形：判斷</span>
        <span>雙邊框：其他流程或外部系統</span>
        <span style={{ color: WARNING }}>虛線：否或失敗</span>
      </div>
    </div>
  );
}
