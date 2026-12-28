# Proposal

## Why

標記員送出之後，在審核員送出審核之前還可以改答案（#1317）。現在沒有東西會在審核送出之後把它鎖住：審核員審過的那一份，標記員還改得掉，也看不出自己為什麼不該再改。#1229 會讓審核員真的送得出審核，所以要先把鎖做好。

回合已經結束的也有同樣的問題：現在要按下去才知道不能改。

## What Changes

- **審核員第一次送出審核之後，那一筆不能再改**。平台拒絕存草稿與送出，多兩個原因：審核中、已定稿。被拒絕的什麼都不留，也沒有歷程
- **打開就知道不能改**：題目上方有鎖定提示，寫出是審核中還是已定稿；作答照原樣看得到、選得到；兩顆按鈕停用但留著；左下角換成那一種鎖的一句。快捷鍵也不能繞過，按了會說明
- **回合已經結束的，打開就寫明**，不必按下去才知道。任務已完成也一樣
- **開著時才被鎖住**：改過的內容不寫入，畫面換回先前送出的那一份，一則通知說清楚；沒改過就按「送出標記」照樣開下一筆
- **標記員看不出審核的內容**：不說是誰、什麼時候、結果。試標已定稿也只說審核中。還沒送出審核時，有沒有審核員、有沒有人在看都看不出來
- **兩邊同時動時只有先完成的成立**：標記員改過再送、審核員送出審核，用同一個順序上鎖。給 #1229 一個寫好的接點

| 端點                                                  | 異動                                                      |
| :---------------------------------------------------- | :-------------------------------------------------------- |
| `getAnnotationWorkspaceItem`                          | `answer` 多 `lock`：為什麼不能改，或沒有                  |
| `updateAnnotationDraft`、`updateAnnotationSubmission` | 多 `409 ANNOTATION_IN_REVIEW`、`409 ANNOTATION_FINALIZED` |

沒有 **BREAKING**，沒有新的端點或權限。

## Capabilities

### New Capabilities

- `annotation-answer-lock`：標記員的作答什麼時候、為什麼不能再改。原因與先後、平台怎麼拒絕、和審核同時發生時誰成立、畫面怎麼說明，以及哪些事不能從中看出來

### Modified Capabilities

- `annotation-submission`：「讀回自己的作答」多一個不能改的原因
- `annotation-workspace-access`：「題目只有輸入與背景參考」的 `answer` 由五個欄位變六個
- `annotation-saving`：「儲存狀態只有三句」「操作列上方至多一行說明」加上鎖住時的樣子
- `annotation-workspace`：「快捷鍵等於按那顆按鈕」加上鎖住時的說明。#1228 也改這一條，以它的版本為底
- `backend-code-boundaries`：「標記工作區的讀取碰不到作答與整個任務的進度」加上唯一可以問審核的那一處。同樣以 #1228 的版本為底

評估後不列：`review-unit-state`（給標記員的兩個是非已經寫好，本單只用）、`annotation-history`（拒絕不寫歷程本來就成立，寫在新的 capability）、`annotation-list`（清單不加任何記號）、`annotation-dialogue`、`annotation-answer-controls`（只能看的樣子已經有）、`review-assignment`、`permission-authorization`。

## Impact

- **後端**：`backend/app/modules/task/` 的 `answer_lock_rules.py`、`service/answer_lock.py`、`service/annotation_writes.py`、`service/own_answer.py`、`service/review_facts.py`。`backend/app/core/` 不改
- **資料**：沒有新的表、欄位或 migration
- **前端**：`frontend/src/features/annotation/annotation-workspace/` 的 `submission/`、`answering/item-answering.tsx` 與快捷鍵；一個新元件 `lock-notice.tsx`
- **契約**：`backend/openapi.json` 與產生的 client 多一個欄位、兩個錯誤碼
- **角色與權限**：PRD §權限矩陣「04 標記清單與標記工作區（產出標記）」標記員 `R/C/E (o)`，不變；只讓能寫的時候變少
- **任務設定驅動**（Hard Rule 5）：鎖以整筆為單位，不看輸出類型
- **測試集答案**（Hard Rule 6）：原因只來自審核的狀態與回合，不讀答案與切分；拒絕與讀取都進外洩比對
- **常駐文件**：`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 已標為規劃；`frontend-routes.mdx` 由寫畫面的 task 校正

### 依賴與先後

| 單                 | 關係                                                         |
| :----------------- | :----------------------------------------------------------- |
| #1317、#1327、#778 | 已完成，本單接在它們留的位置                                 |
| #1318、#1338       | 已完成，只用不改                                             |
| #1228              | 正在做，改同一塊；**它先合併，本單才開始寫程式**             |
| #1483              | 找下一筆變快，由本單拆出，本單之後做                         |
| #1229              | 被本單擋住；送出審核時照 `system-design.md` §給 #1229 的接點 |

### 引用的需求來源

- 規格 04-02 §作答被鎖住的兩種情況 第 1–17 條、§自動儲存狀態只能說三句誠實的話 第 10 條、§提交之後往哪 第 1、2 條、§儲存草稿與提交 第 8、10、13、14 條、§跨回合、凍結與併發 第 5、13 條、§盲審隔離；Q75、Q78、Q80、Q83、Q94–Q96
- 規格 03-03 §結案條件；規格 04-01 Q47、Q50
- 16 條驗收標準：04-02-S148–S159、S289、S329、S402、S411
- issue #1319 的移交清單，逐項結果在 `system-analysis.md` §接手的項目
