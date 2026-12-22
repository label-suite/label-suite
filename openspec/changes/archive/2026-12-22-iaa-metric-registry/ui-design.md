# UI Design

範圍是任務詳情 › 設定 › 抽樣設定的指標與目標門檻、基本資料的影響確認，以及抽樣筆數的說明氣泡。版面照原型 `task-detail.html`，字面照 [Ready gate 紀錄](https://github.com/label-suite/label-suite/issues/1115#issuecomment-7931702385)（G1 到 G5）與 [#1119](https://github.com/label-suite/label-suite/issues/1119) 的裁定，行為照[維護者 2026-12-22 的裁定](https://github.com/label-suite/label-suite/issues/1115#issuecomment-7937234299)（下稱**裁定**）與 `clarification.md`。資料的名稱取自 `system-design.md`，以 api-contract 為準。

## 頁面與路由

沒有新路由，權限與網址參數都不變。

| 路由                                                         | 頁面                                         | 對應的規格                                                                                           | 需要的角色                                                                   |
| :----------------------------------------------------------- | :------------------------------------------- | :--------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------- |
| `/task-management/task-detail?tab=settings&section=sampling` | `TaskDetailPage` › 設定 › 抽樣設定           | 03-03 §抽樣設定 第 1、2、8–14 條；S91、S121、S125、S126、S128、S148、S151（S127 只在後端，沒有畫面） | 檢視：這個任務的專案負責人、審核員，任何任務狀態；編輯：專案負責人而且是草稿 |
| `/task-management/task-detail?tab=settings&section=basic`    | `TaskDetailPage` › 設定 › 基本資料的影響確認 | 03-03 §設定分頁的區塊導覽與編輯 第 20 條、Q20、Q65；S92                                              | 專案負責人而且是草稿                                                         |

原型來源：檢視 `task-detail.html` 的 `renderSamplingIaaSummaryList`、編輯 `renderSamplingIaaEditRows`、檢查 `validateSamplingData`、重設 `getSamplingResetPlan`，靜態結構在 `task-detail.panels/settings.html`。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

| 節              | 異動 | 摘要                                                                 |
| :-------------- | :--- | :------------------------------------------------------------------- |
| §路由           | 修改 | 任務詳情列：抽樣設定的檢視與編輯加上指標與目標門檻，說明氣泡寫出規則 |
| §頁面與功能元件 | 修改 | `TaskDetailPage` 列的 `settings/sampling/` 加三個檔案                |
| §已知限制       | 修改 | 拿掉「沒有指標與目標門檻」                                           |
| §決策紀錄       | 新增 | 一列，標為規劃                                                       |

## 元件樹

`settings/` 是 `frontend/src/features/task-management/task-detail/settings/`。共用元件都沿用，不改 `components/`。

```text
SamplingSection                    card.md：沿用 settings/sampling/sampling-section.tsx（SettingsSectionCard）
├─ SectionActions                  button.md：沿用 settings/section-actions.tsx（「編輯」ghost、「取消」outline、「儲存」cta）
├─ SamplingView                    設計系統無：修改 settings/sampling/sampling-view.tsx
│  ├─ SettingsRow 每回合抽樣筆數   設計系統無：沿用 settings/basic-info/basic-info-view.tsx
│  ├─ AgreementMetricRows          設計系統無：新建，放 settings/sampling/agreement-metric-rows.tsx；每個輸出類型一列 SettingsRow
│  │  └─ SamplingResetTag          badge.md：沿用 sampling-view.tsx（frontend/src/components/ui/badge.tsx 的 warning）
│  └─ SettingsRow 最少標記者數、資料隔離狀態、隔離異動（不變）
├─ SamplingEditor                  設計系統無：修改 settings/sampling/sampling-editor.tsx
│  ├─ SampleCountField             input.md、tooltip.md：沿用 components/ui/input.tsx、components/ui/tooltip.tsx
│  ├─ MinAnnotatorsField           input.md：沿用 components/ui/input.tsx
│  ├─ AgreementThresholdFields     設計系統無：新建，放 settings/sampling/agreement-threshold-fields.tsx；每個輸出類型一組
│  │  ├─ 類型標題、指標名稱         純文字
│  │  ├─ 門檻標籤                  input.md（label）：沿用 frontend/src/components/ui/label.tsx
│  │  ├─ 門檻輸入框                input.md：沿用 frontend/src/components/ui/input.tsx
│  │  ├─ FieldError                input.md：沿用 frontend/src/components/field-error.tsx
│  │  └─ SamplingResetTag          badge.md：沿用
│  └─ ToggleRow、風險說明、IsolationOffDialog（不變）
└─ SectionSaveError                沿用 settings/section-save-error.tsx

BasicInfoSection
└─ SaveImpactDialog                modal.md、data-table.md、button.md：修改 settings/save-impact-dialog.tsx
                                   （components/ui/dialog.tsx、data-table.tsx；「取消」outline、「儲存並重設」cta）
```

沒有畫面的純函式：

- 新建 `settings/sampling/agreement-rows.ts`：把任務的輸出類型、選項裡的指標與存著的門檻併成一份有序的呈現資料。檢視與編輯都讀它。
- 修改 `settings/sampling/sampling-form.ts`（草稿、檢查、送出內容、把平台的錯誤對回欄位）、`use-sampling-save.ts`（焦點）、`settings/impact-plan.ts`（表格列）。

## 資料來源

| 區塊                         | operationId                 | 用到的資料                                                                | 快取鍵／失效時機                                      |
| :--------------------------- | :-------------------------- | :------------------------------------------------------------------------ | :---------------------------------------------------- |
| 類型名稱、指標名稱、預設門檻 | `getTaskSettingsOptions`    | 每個輸出類型的名稱與 `agreementMetric`（名稱、預設門檻，或整個是 `null`） | 既有的鍵，含介面語言；切換語言時重讀，草稿不受影響    |
| 目標門檻、生效門檻、重設標示 | `getTaskSettingsDetail`     | `sampling` 裡每個輸出類型一筆：填的值、生效的值、有沒有被重設             | 既有的鍵；進入設定分頁時重讀                          |
| 儲存抽樣設定                 | `updateTaskSampling`        | 整份門檻連同筆數、人數、隔離一起送；留空的類型不列                        | 成功後以回應寫回設定快取，並讓 `getTask` 失效（現況） |
| 影響確認                     | `createTaskBasicInfoImpact` | 重設清單：抽樣筆數一項、門檻每個類型一項                                  | 不快取                                                |
| 儲存並重設                   | `updateTaskBasicInfo`       | 帶確認                                                                    | 同「儲存抽樣設定」                                    |

草稿、錯誤放在既有的 `settings-edit-store`，不新增全域 store；網址沒有新參數。畫面不自己算生效門檻，也不自己推導哪些值會被重設。

## 每一列怎麼呈現

只看資料分三種，**程式裡不得出現任何輸出類型的識別或名稱**（Hard Rule 5）。順序與任務的輸出類型順序相同。

| 資料               | 檢視的內容                                                      | 編輯                                                                      |
| :----------------- | :-------------------------------------------------------------- | :------------------------------------------------------------------------ |
| 有指標、有預設門檻 | `{指標}（目標門檻 {門檻}）`，門檻是生效的值，四捨五入到兩位小數 | 類型標題、指標名稱、`目標門檻` 標籤、輸入框（提示值是預設門檻，兩位小數） |
| 有指標、還沒有門檻 | 只有指標名稱                                                    | 類型標題、指標名稱；沒有標籤、輸入框或數字                                |
| 沒有自動指標       | `不適用—由審核員評估`                                           | 類型標題、`不適用—由審核員評估`；沒有標籤、輸入框或數字                   |

- **八種類型**的歸類照 `system-analysis.md` 對照表：前六種是第一種，序列標註是第二種，自由文字是第三種。任務有幾種就有幾列，混在一起時各照各的。
- **全部都還沒校準**（S151）：每一列只有指標名稱，沒有任何門檻數字。不加說明句，清單也不隱藏。
- **之後校準好**（S128）：下次讀取就有輸入框與提示值，檢視也多出門檻；前端不改。
- 沒有預設門檻的類型就算還存著舊的覆寫，也不顯示數字；下一次儲存不送它。有沒有預設門檻看設定讀取的回應（`effectiveThreshold` 是 `null` 就是沒有），不看選項，因為選項可能比這一頁舊。
- **兩位小數是真的四捨五入**：0.745 顯示 0.75，0.285 顯示 0.29。JavaScript 的 `toFixed(2)` 會寫成 0.74、0.28，不能用；做法由 `design.md` 指名。
- 檢視不區分門檻是填的還是預設的（G3 沒有這個標示）。填 0.755 時檢視顯示 0.76，按「編輯」看得到 0.755。

## 編輯與檢查

- **輸入框**：初值是填過的值原樣（完整寫出，不進位、不用科學記號，再小的值也不截斷），沒填過就是空的。`inputMode="decimal"`，沒有上下箭頭。儲存中唯讀。
- **清空**：等於沒有填，不是錯誤。輸入框立刻露出提示值；儲存後這個類型改用預設門檻，之後也跟著登錄表變。原本有值而清空算有變更，離開時照樣先問。
- **什麼時候檢查**：按「儲存」才檢查。去掉前後空白後，空的合格；是數字而且在 0 到 1（含 0 與 1）合格，位數不限；其餘都是 G5 那一句。哪些寫法算數字，以主規格 `task-settings`「目標門檻按儲存才檢查並在各自欄位說明」（本 change 的 delta）為準。打的字原樣保留，不邊打邊刪：填 `-0.5` 就看得到 `-0.5`，按「儲存」時擋下（P10）。
- **幾個欄位同時有錯**：抽樣筆數、最少標記者數與每一個門檻各自在欄位下方顯示，全部一起出現，不送出請求。焦點移到畫面順序的第一個：抽樣筆數、最少標記者數、各門檻依輸出類型順序。
- **改字就收掉**那一欄的錯誤，別欄的留著，也不在輸入當下重新檢查。
- **平台擋下**（`400`）：依序號對回送出的那個類型，字面與畫面自己的檢查相同，同樣全部顯示、焦點到第一個。指出「不允許的輸出類型」或對不到欄位的，用卡片底部既有的「儲存失敗，變更都沒有生效。…」。

**讀螢幕**：每一組是 `role="group"`，以類型標題命名。輸入框的名稱是 `目標門檻 - {類型}`，錯誤以 `aria-describedby` 連到欄位並標 `aria-invalid`。指標名稱是文字，不是停用的欄位，也不在 Tab 順序裡。Tab 順序是抽樣筆數的「?」、抽樣筆數、最少標記者數、各門檻、隔離開關。

## 影響確認與重設標示

- 三組選擇任一改變就清掉**全部**目標門檻（裁定 2）。對話框只列仍在任務裡、而且值真的會變的門檻；被取消的類型不列。
- 列的順序：抽樣筆數（有變才列），接著各門檻依新選擇的類型順序。「設定」欄是 `{類型} 目標門檻`；類型名稱取設定選項，不取任務目前的選擇，新勾的類型才查得到。
- **「目前」與「儲存後」的門檻寫完整的值，不進位，不足兩位補到兩位**：0.9 寫 `0.90`，0.798 寫 `0.798`；再小的值也完整寫出，不用科學記號、不限位數。取兩位時會讀成「0.80 → 0.80」，看不出改了什麼（量原型確實如此）。檢視仍取兩位（G3）。
- 沒有列可列時用既有的「儲存會改變標記預覽」，不畫表格。只有被取消的類型有填過值時也是這樣。
- 「已重設為預設值」標在每一個被列出的門檻與抽樣筆數上，各標各的。檢視接在那一列的文字後面；編輯在輸入框（與錯誤）下方。重新整理、換人看都在，任何一次成功儲存抽樣設定就全部消失；按「取消」或儲存失敗時還在。

## 畫面狀態

| 狀態               | 呈現                                                                                                                       |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------- |
| loading            | 沿用 `SettingsSkeleton`，等設定與選項都回來才畫內容；不會先畫指標再補門檻                                                  |
| error              | 任一讀取失敗時沿用設定分頁的錯誤卡與「重試」，不畫只有一半的清單                                                           |
| empty              | 任務一定有輸出類型，沒有「清單是空的」。沒填門檻、還沒校準、沒有自動指標各有自己的呈現（見上），都不寫「無資料」           |
| 無權限（403、404） | 標記員與沒有任務角色的人到不了這一頁，沿用頁面的處理。審核員看到同一組內容，沒有「編輯」；離開草稿後「編輯」停用並寫出原因 |
| 欄位被遮蔽         | 沒有遮蔽的欄位。這裡只有指標名稱與 0 到 1 的設定值，沒有標準答案、測試集資訊或計算結果，骨架與錯誤訊息也沒有               |
| 驗證錯誤           | 見「編輯與檢查」                                                                                                           |
| 送出中             | 「儲存」變「儲存中…」、不能再按，所有輸入框唯讀，開關停用（現況）                                                          |
| 內容已過時         | 沿用既有的一行說明，「儲存」停用，填過的門檻留在畫面上                                                                     |

## 版面與控制項對照

「原型數值」以 `compare-prototype-impl.mjs --prototype-only` 量到，標「另量」的是腳本點不到的狀態，用同一份原型以 Playwright 量計算樣式。量測時網站根目錄是 `design/`，`--radius-md` 是 `8px`。字型都是 `--font-sans`。

原型網址以 `S=task-management/task-detail#param-section-sampling` 加 `task_id` 表示：T013 有實體辨識、關係識別、多維度；T010 有前兩種；T006 只有序列標註；T009 只有自由文字。

| 區塊               | 視窗寬度            | 原型視圖                                                                                        | 畫面狀態           | 可驗證的預期                                                                                                                                                                                                                                                                                                  | 原型數值                                                                                                                                                                                                                                                                     | 例外                 |
| :----------------- | :------------------ | :---------------------------------------------------------------------------------------------- | :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------- |
| 指標清單           | 桌面 1470           | S，T013                                                                                         | 檢視               | 三列指標在「每回合抽樣筆數」與「最少標記者數」之間，順序是實體辨識、關係識別、多維度；左邊是類型名稱，右邊 `Pairwise Entity-level F1（strict）（目標門檻 0.80）` 一行放得下；沒有輸入框或選單；審核員與非草稿看到的內容相同                                                                                   | 列：下框線 1px `--color-border-muted`、下內距 10px。類型名稱：欄寬 160px、`--text-label`、字重 600、`--color-ink-muted`、右內距 `--space-md`。內容：`--text-caption`、字重 400、`--color-ink`、內距 0                                                                        | P1                   |
| 指標清單           | 手機 390            | S，T013                                                                                         | 檢視               | 仍是左右兩欄；內容在自己的欄裡折行，不蓋到類型名稱；頁面不能左右捲                                                                                                                                                                                                                                            | 樣式同上；類型名稱 160px、內容 148px，內容折成三行                                                                                                                                                                                                                           | P1                   |
| 指標清單           | 桌面 1470、手機 390 | S，T006、T009                                                                                   | 檢視，沒有預設門檻 | 序列標註只有 `Krippendorff 單位化 u-α`；自由文字只有 `不適用—由審核員評估`；兩列都沒有數字                                                                                                                                                                                                                    | 樣式同上                                                                                                                                                                                                                                                                     | P1                   |
| 第一列兩個欄位     | 桌面 1470           | S，T010 按「編輯」                                                                              | 編輯               | 「每回合抽樣筆數」在左、「最少標記者數」在右，等寬；抽樣筆數標籤後面依序是紅色 `*` 與「?」；兩個輸入框上緣對齊                                                                                                                                                                                                | 兩個標籤：`--text-label`、字重 600、`--color-ink-muted`、內距 0。「?」：16px 圓形、11px、字重 700、底 `--color-ink-muted`、字 `--color-white`                                                                                                                                | P7、P12              |
| 指標與門檻         | 桌面 1470           | S，T010 按「編輯」                                                                              | 編輯               | 在第一列之下、隔離開關之上；每行兩組、等寬（clarification Q4），左右緣與第一列的兩個欄位切齊（T013 的第三組在左半邊）；每組由上而下是 `實體辨識—IAA 指標（自動選定）`、指標名稱、`目標門檻`、輸入框；輸入框是空的，提示值 `0.80`、`0.75`                                                                      | 類型標題與門檻標籤：`--text-label`、字重 600、`--color-ink-muted`、內距 0。指標名稱：`--text-meta`、字重 400、`--color-text-soft`。輸入框：圓角 `--radius-md`、1px `--color-border-control`、內距 9px 12px、`--text-caption`、字重 400、底 `--color-white`、字 `--color-ink` | P2、P3、P7、P12、P13 |
| 指標與門檻         | 手機 390            | S，T010 按「編輯」                                                                              | 編輯               | 改成一欄：抽樣筆數、最少標記者數、實體辨識、關係識別、隔離開關由上而下；輸入框與卡片內容同寬                                                                                                                                                                                                                  | 樣式同上；輸入框 308px 寬                                                                                                                                                                                                                                                    | P2、P3、P7、P12、P13 |
| 指標與門檻         | 桌面 1470、手機 390 | S，T006、T009 按「編輯」                                                                        | 編輯，沒有預設門檻 | 只有類型標題與一行文字；沒有 `目標門檻` 標籤、輸入框、停用的欄位或數字                                                                                                                                                                                                                                        | 類型標題、指標名稱同上                                                                                                                                                                                                                                                       | P2、P7、P12          |
| 門檻的錯誤         | 桌面 1470、手機 390 | S，T010 編輯，兩個門檻填 1.5、2，按「儲存」                                                     | 驗證錯誤           | 兩個輸入框都是紅框，各自下方是 `實體辨識：目標門檻要介於 0 到 1。`、`關係識別：目標門檻要介於 0 到 1。`；焦點在實體辨識的輸入框；仍在編輯狀態                                                                                                                                                                 | 另量。輸入框框線 1px `--color-error`，其餘不變。錯誤：`--text-label`、字重 400、`--color-error`、內距 0，離輸入框 12px                                                                                                                                                       | P3、P7、P8、P10      |
| 抽樣筆數的說明氣泡 | 桌面 1470           | S，T010 編輯，焦點移到「?」                                                                     | 氣泡打開           | 在「?」上方，寫著 `每回合抽樣筆數要是 1 以上、小於資料集總筆數的整數。試標只抽資料集的一部分。`；輸入框下方沒有常駐說明                                                                                                                                                                                       | 另量。寬 320px、圓角 6px、內距 `--space-sm` 12px、`--text-label`、字重 400、底 `--color-ink`、字 `--color-white`                                                                                                                                                             | P6                   |
| 抽樣筆數的說明氣泡 | 手機 390            | 同上                                                                                            | 氣泡打開           | 整個氣泡在畫面內：左緣不小於 0、右緣不大於 390，文字沒有被切掉；頁面不能左右捲。英文介面也是                                                                                                                                                                                                                  | 另量。左緣 41px、寬 320px、右緣 361px；樣式同上                                                                                                                                                                                                                              | P6                   |
| 影響確認           | 桌面 1470           | `task-management/task-detail#modal-save-impact`，T010 先存門檻 0.9 與 0.6，再加選「生成」後儲存 | 有重設的值         | 表頭是「設定」「目前」「儲存後」，表頭沒有底色；兩列依序 `實體辨識 目標門檻` 0.90、0.80 與 `關係識別 目標門檻` 0.60、0.75；欄寬隨內容，「設定」最寬；每列（含最後一列）下方有線；「取消」在「儲存並重設」左邊、靠右，焦點在「取消」。`.btn-primary` → `cta`，底色 `--color-cta`；`.btn-secondary` → `outline` | 另量。表頭：`--text-label`、字重 600、`--color-text-soft`、內距 6px 12px 6px 0、下框線 1px `--color-border`、底透明。儲存格：`--text-meta`、字重 400、`--color-ink`、內距 8px 12px 8px 0、下框線 1px `--color-border-muted`                                                  | P2、P4、P9           |
| 影響確認           | 手機 390            | 同上                                                                                            | 有重設的值         | 表格在對話框內，不必左右捲；`實體辨識 目標門檻` 不折行；沒有內容超出對話框                                                                                                                                                                                                                                    | 另量。樣式同上；「設定」欄 170px                                                                                                                                                                                                                                             | P2、P4、P9           |
| 重設標示           | 桌面 1470、手機 390 | `task-management/task-detail#state-sampling-reset`，接上一列按「儲存並重設」                    | 檢視、編輯         | 只有被重設的那幾個有「已重設為預設值」：檢視接在門檻文字後，編輯在輸入框下方、靠左、只有文字寬；重新整理後還在；按「編輯」再「儲存」後全部消失                                                                                                                                                                | 另量。圓角 `--radius-full`、1px `--color-warning-border`、內距 2px 8px、`--text-label`、字重 500、底 `--color-warning-bg`、字 `--color-warning`                                                                                                                              | P11                  |

「類型標題」等四種文字的字距 0.04em 與全大寫只影響英文字母，腳本不量。

**一起改的既有差異**：下列兩處在本單要改的元件裡，現在和原型不同，也沒有登記過例外，所以照原型改齊。

- `sampling-editor.tsx` 的兩個標籤是 14px、字重 500、`--color-ink`；改成和新的門檻標籤相同，並補上抽樣筆數的紅色 `*`。不改的話，同一張表單會有兩種標籤。
- `save-impact-dialog.tsx` 的表格：表頭有底色、三欄等寬、線畫在整列上而且最後一列沒有。照原型改成表頭無底色、欄寬隨內容、線畫在儲存格上。

### selector 對照

- 對照檔：`style-map.json`（8 個視圖）。前端用範例任務 `absa-va`、`medical-ner-re`、`sequence-tagging`、`free-text`。
- 預定的 `data-testid`：`iaa-metric-title`、`iaa-metric-name`；檢視沿用 `settings-row`、`settings-row-label`、`settings-row-value`。實作後由 `frontend-developer` 校正。
- 腳本只能點擊，不能打字，所以錯誤、影響確認的門檻列與重設標示不在對照檔。氣泡也不在：前端的氣泡一點就收起來。這四項改在 e2e 以 `getComputedStyle` 斷言上表的數值，兩個主題各一次。

### 已核可例外

Q5 是通則：沒有對應 token 的間距、圓角、字級取最接近的一階；已棄用的色票改用替代色票。

| 編號 | 區塊                                               | 與原型的差異                                                                                                                                                        | 依據                                                                                                                                                                                                                                              |
| :--- | :------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1   | 指標列                                             | 列的下內距與列間距 8px（`--space-sm`），原型 10px                                                                                                                   | clarification Q5（[維護者 2026-12-22](https://github.com/label-suite/label-suite/issues/1115#issuecomment-7938831220)）。沒有 10px 的 token。五個設定區塊共用這個列元件                                                                           |
| P2   | 指標名稱、影響確認表頭                             | 深色主題字色 `rgb(156 163 175)`（`--color-ink-muted`），原型 `rgb(161 161 170)`（`--color-text-soft`）；淺色同值                                                    | clarification Q5（[維護者 2026-12-22](https://github.com/label-suite/label-suite/issues/1115#issuecomment-7938831220)）。`--color-text-soft` 已棄用，`tokens.css` 註明前端不得使用，測試也會擋                                                    |
| P4   | 影響確認表頭、影響確認儲存格                       | 內距 8px 8px 8px 0，原型表頭 6px 12px 6px 0、儲存格 8px 12px 8px 0                                                                                                  | clarification Q5（[維護者 2026-12-22](https://github.com/label-suite/label-suite/issues/1115#issuecomment-7938831220)）。沒有 6px 與 12px 的 token。12px 到 8 與 16 一樣遠，取 8 讓手機寬度放得下                                                 |
| P6   | 說明氣泡                                           | 圓角 8px（`--radius-md`），原型 6px                                                                                                                                 | clarification Q5（[維護者 2026-12-22](https://github.com/label-suite/label-suite/issues/1115#issuecomment-7938831220)）。沒有 6px 的 token。共用元件的現況                                                                                        |
| P7   | 編輯表單的間距                                     | 兩組並排與上下的間隔 8px（原型 10px）；類型標題到指標名稱 16px（14px）；抽樣筆數標籤到輸入框 8px（10px）；輸入框到錯誤 8px（12px）                                  | clarification Q5（[維護者 2026-12-22](https://github.com/label-suite/label-suite/issues/1115#issuecomment-7938831220)）。都沒有對應的 token。其餘間隔有 token，照原型：指標名稱到門檻標籤 4px、門檻標籤到輸入框 8px、各區塊之間 16px              |
| P3   | 門檻輸入框                                         | 上下內距 0、固定高 44px，原型上下內距 9px、高 45.2px；左右內距都是 12px                                                                                             | clarification Q6（[維護者 2026-12-22](https://github.com/label-suite/label-suite/issues/1115#issuecomment-7944359475)）。這是全站共用輸入框既有的做法，不是最接近的一階（9px 最接近 8px），所以 Q5 的通則不涵蓋。文字一樣垂直置中，高度只差 1.2px |
| P8   | 門檻的錯誤                                         | 幾個欄位有錯就全部顯示，焦點到第一個；原型一次只顯示第一個錯，焦點留在「儲存」                                                                                      | clarification Q6（[維護者 2026-12-22](https://github.com/label-suite/label-suite/issues/1115#issuecomment-7944359475)）。一次改完，不必改一個、存一次、再發現下一個；`ux-conventions.md` UXC-04 也是逐欄顯示，抽樣設定現有的兩欄已經這樣          |
| P9   | 影響確認的門檻數字                                 | 寫完整的值（0.798），原型取兩位（0.80）                                                                                                                             | clarification Q6（[維護者 2026-12-22](https://github.com/label-suite/label-suite/issues/1115#issuecomment-7944359475)）。0.798 重設為 0.80 時，原型寫「0.80」到「0.80」，看不出改了什麼                                                           |
| P10  | 門檻輸入框                                         | 打的字原樣保留，按「儲存」時以 G5 的字面擋下；原型邊打邊刪掉數字與小數點以外的字                                                                                    | clarification Q6（[維護者 2026-12-22](https://github.com/label-suite/label-suite/issues/1115#issuecomment-7944359475)）。原型會把 `-0.5` 悄悄變成 `0.5` 並存進去，使用者不知道存的不是自己填的值                                                  |
| P11  | 重設標示                                           | 編輯時的寬度與對齊：只有文字寬，左緣與輸入框切齊；原型撐滿整欄（桌面 469px、手機 300px）並右移 8px                                                                  | clarification Q6（[維護者 2026-12-22](https://github.com/label-suite/label-suite/issues/1115#issuecomment-7944359475)）。抽樣筆數旁已上線的標示就是這樣。撐滿整欄會像一條警告訊息，不像標在值旁邊的標示                                           |
| P12  | 類型標題、門檻標籤、抽樣筆數標籤、最少標記者數標籤 | 字距 0.025em，原型 0.04em；只影響英文字母，12px 的字每個差 0.2px                                                                                                    | clarification Q6（[維護者 2026-12-22](https://github.com/label-suite/label-suite/issues/1115#issuecomment-7944359475)）。沒有字距的 token，而 Q5 只寫間距、圓角、字級；檢視的類型名稱已經用同一個字距                                             |
| P13  | 門檻輸入框                                         | 提示值的字色是 `--color-ink-muted`（淺色 `rgb(94 107 127)`、深色 `rgb(156 163 175)`），原型 `rgb(117 117 117)`；聚焦外圈是主色 50% 不透明度，原型 12%，兩邊都寬 3px | clarification Q8（[維護者 2026-12-22](https://github.com/label-suite/label-suite/issues/1115#issuecomment-7945816366)）。維持全站共用輸入框的現狀，兩處都比原型容易看清楚。腳本不量這兩項，所以對照檔沒有登記                                     |

P5（重設標示的藥丸形）不再是例外：原型已在 [#1178](https://github.com/label-suite/label-suite/issues/1178) 改成藥丸形、內距 2px 8px，和前端相同。編號不重用。

### 待維護者確認

無。

## 元件與 design token

| 用途                       | 前端語意名稱                                                      | token                                                                         |
| :------------------------- | :---------------------------------------------------------------- | :---------------------------------------------------------------------------- |
| 類型標題、三種標籤         | `text-(length:--text-label)`、`font-semibold`、`muted-foreground` | `--text-label`、`--color-ink-muted`                                           |
| 指標名稱（編輯）           | `text-(length:--text-meta)`、`muted-foreground`                   | `--text-meta`、`--color-ink-muted`                                            |
| 輸入框的框、底、字、提示值 | `input`、`card`、`foreground`、`muted-foreground`                 | `--color-border-control`、`--color-white`、`--color-ink`、`--color-ink-muted` |
| 錯誤的字與框、必填 `*`     | `error`                                                           | `--color-error`                                                               |
| 重設標示                   | `Badge` 的 `warning`                                              | `--color-warning`、`-bg`、`-border`                                           |
| 影響確認的線               | `border`（表頭）、`muted`（儲存格）                               | `--color-border`、`--color-border-muted`                                      |
| 間隔                       | `gap-(--space-*)`                                                 | `--space-xs`、`--space-sm`、`--space-md`                                      |

- 第一列與各組並排用同一個欄間距，直的邊才對得齊；767px 以下都是一欄。
- 影響確認的數字用等寬數字（`tabular-nums`），原型如此。
- 沒有新圖示、動畫或層級。說明鈕的「?」是原型的文字，不是圖示。

## 文案

放 `taskDetail` 的 `settings.sampling.*` 與 `settings.impact.*`；指標名稱來自平台。中文除影響確認的設定名外由 G1 到 G5 或 #1119 定案；其餘字面與英文取自原型，依 clarification Q7（[維護者 2026-12-22](https://github.com/label-suite/label-suite/issues/1115#issuecomment-7945816366)）直接照用。

| 項目             | 中文                                                                          | 英文                                                                                                                   | 來源                                 |
| :--------------- | :---------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------- | :----------------------------------- |
| 檢視一列         | `{指標}（目標門檻 {門檻}）`                                                   | `{metric} (target threshold {target})`                                                                                 | G3；英文 `iaaSummaryValueTpl`        |
| 類型標題         | `{類型}—IAA 指標（自動選定）`                                                 | `{type}—IAA metric (auto-selected)`                                                                                    | G4；英文 `iaaMetricInputLabel`       |
| 門檻標籤         | `目標門檻`                                                                    | `Target threshold`                                                                                                     | G4；英文 `targetAgreementInputLabel` |
| 輸入框的名稱     | `目標門檻 - {類型}`                                                           | `Target threshold - {type}`                                                                                            | G4；英文照原型組字                   |
| 錯誤             | `{類型}：目標門檻要介於 0 到 1。`                                             | `{type}: target threshold must be between 0 and 1.`                                                                    | G5；英文 `samplingErrorAgreementTpl` |
| 影響確認的設定名 | `{類型} 目標門檻`                                                             | `{type} Target threshold`                                                                                              | 原型 `getSamplingResetPlan`（Q7）    |
| 抽樣筆數說明     | `每回合抽樣筆數要是 1 以上、小於資料集總筆數的整數。試標只抽資料集的一部分。` | `Enter a whole number that is at least 1 and less than the dataset total. A dry run samples only part of the dataset.` | #1119 裁定；只換 `samplingHelpText`  |

### 八個指標名稱

中文由 G1、G2 定案。英文都取自原型，依 clarification Q7 直接照用：前七個是 `OUTPUT_TYPE_IAA_REGISTRY` 的 `en`，自由文字是 `iaaNotApplicable`。已上線的語言檔沒有這些名稱。

| 輸出類型 | 中文                                               | 英文                                            |
| :------- | :------------------------------------------------- | :---------------------------------------------- |
| 單一標籤 | `Krippendorff's Alpha（nominal）`                  | `Krippendorff's Alpha (nominal)`                |
| 多標籤   | `Krippendorff's Alpha（nominal）`                  | `Krippendorff's Alpha (nominal)`                |
| 單維度   | `ICC（2,1）（Intraclass Correlation Coefficient）` | `ICC(2,1) (Intraclass Correlation Coefficient)` |
| 多維度   | `ICC（Intraclass Correlation Coefficient）`        | `ICC (Intraclass Correlation Coefficient)`      |
| 實體辨識 | `Pairwise Entity-level F1（strict）`               | `Pairwise Entity-level F1 (strict)`             |
| 關係識別 | `Pairwise Triple-level F1`                         | `Pairwise Triple-level F1`                      |
| 序列標註 | `Krippendorff 單位化 u-α`                          | `Krippendorff's Unitizing u-α`                  |
| 自由文字 | `不適用—由審核員評估`                              | `Not applicable — assessed by reviewer`         |

## 待決問題

無。桌面一行幾組由 clarification Q4 定案，數字以外的字登記為 P10，重設標示的寬度登記為 P11。

本單範圍外、只回報：原型的隔離開關有外框（1px `--color-border`、圓角 `--radius-md`、內距 12px），已上線的沒有框，也沒有登記過例外。
