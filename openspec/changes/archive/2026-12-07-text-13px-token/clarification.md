# Clarification

## 檢查範圍

關卡模式：system-analysis、system-design、ui-design、api-contract、proposal。specs、design、tasks 尚未產生，相關檢查項標「後續產物」。

`sa` 的 8 條待決問題已在規劃期間處理完（2026-12-07，見 #968 留言「規劃中的決定」）：token 名稱 `--text-meta` 與 design/system 文件同步由維護者裁定；其餘是主 session 依常設授權的技術決定。本關卡沒有新的 Q。

## 檢查結論

| 面向             | 結論                                                                                        | 問題數 |
| :--------------- | :------------------------------------------------------------------------------------------ | :----- |
| 規格完整性       | 通過：範圍涵蓋新 token、7 處 13px、其餘寫死值的處理、測試規則與文件同步                     | 0      |
| API Contract     | 通過：無 API 變更                                                                           | 0      |
| 邏輯一致性       | 通過：五份產物的 token 名稱、例外清單方向、測試範圍（`components/ui/`）一致                 | 0      |
| 可行性           | 通過：擷取外掛自動帶入新的 `:root` 變數；`text-(length:--text-*)` 是既有寫法                | 0      |
| 邊界情況         | 通過：#719、#720 降為 12px 的位置不動；`[Npx]` 以外的 Tailwind 刻度不算寫死                 | 0      |
| 跨功能影響       | 通過：`design/system/MASTER.md` 不改（維護者 2026-12-07 裁定），與 #970 無衝突              | 0      |
| 可測試性         | 通過：測試規則有正反例自證；畫面以 computed font-size 與 dev-gallery 截圖比對驗證逐像素不變 | 0      |
| 規格範圍         | 通過：不改 `docs/specs/`、PRD；`design/` 只改經核准、不影響畫面的檔案                       | 0      |
| 任務設定驅動     | 通過：不涉任務類型                                                                          | 0      |
| 測試集答案不外露 | 通過：只涉樣式                                                                              | 0      |

## 決議（Q）

無。

維護者裁定（2026-12-07）：新增 13px 字級 token，名稱 `--text-meta`；畫面不變；可修改 `design/prototype/assets/tokens.css`（只新增）與 design/system 的文件、`token-usage.json`，以及腳本重產的 `design/system/artifact/project/tokens.json`（規劃審閱後追加核准）；`design/system/MASTER.md` 不改。

主 session 決定（常設授權，2026-12-07）：

- **T1** #719、#720 已降為 `--text-label` 的位置不動。
- **T2** 寫死 px 的測試規則只管 `components/ui/`；`features/` 的 13px 仍全部改用 `--text-meta`。
- **T3** 「寫死」指任意值方括號內的數值 px（含 calc()、大小寫、巢狀括號、`/[...]` 行高修飾）；對不到 token 的值（11px 表頭、switch 的 22px／3px／18px、焦點環 3px、toast 容器寬度 384px、內容分頁 2px 底線）登記為例外並寫理由，不就近取值；焦點環 `ring-[3px]` 逐檔登記九筆。實作後共 15 筆，完整清單以 `frontend/src/components/ui/tokens-usage.test.ts` 的 `PX_EXCEPTIONS` 為準（toast、content-tabs 兩筆是審查擴大偵測後依本條登記）。
- **T4** `theme.css` 只在 Tailwind 必須登記時才改；`--leading-*` 只在行高需要對齊時才加。
- **T5** spec delta 的來源引用 #968 與上述裁定。

## 已修正（P）

無。

## 移出本次的驗收標準

無。

## 交給後續產出

- specs：先以 `openspec show design-token-mapping --type spec` 讀完整主規格，再決定 MODIFIED 或 ADDED；新增「共用元件不得寫死 px 字級與尺寸，例外須登記理由且不得過期」與「Type Scale 含 `--text-meta`」的 Requirement 與 Scenario。
- design：寫明 T1–T5 與 `PX_EXCEPTIONS` 的結構、例外過期檢查。
- tasks：前端一組；先寫測試規則（含反例證明 `text-[13px]` 會被擋下）再替換；例外清單以實作時的測試輸出定稿；設計文件同步（含重產 `project/tokens.json`）；不改 `design/system/MASTER.md`；驗證 computed font-size 與 dev-gallery 截圖（1470、390，淺色與深色）逐像素不變；不列本機 `notecraftapp build`。
