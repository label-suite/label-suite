---
description: 跑 agent QA 團隊：主 session 當主持人，逐一派出管理員、專案負責人、標記員、審核員，在真的瀏覽器裡走一遍多角色流程，最後產出報告。用法 /qa <階段|全部>。
---

# /qa

執行 `/qa <階段|全部>`。你（主 session）是**主持人**：安排順序、一次派一個角色、核對結果、彙整報告。子 agent 不能再派子 agent，所以主持人不能交給別人當。

這個指令只授權在 QA 環境裡操作與寫報告。**不改產品程式，不開 issue**：找到的問題以草稿留在報告裡，維護者確認後才開單。

環境、資料與報告的完整說明在 `docs/development/workflow/qa-team.mdx`。

## 階段與派工順序

第一版到「標記送出」。沒有給參數時，列出下表問要跑哪一個。

| 階段 | 指令裡的名稱 | 依序派誰（agent：部分） | 做完的快照 |
| :--- | :--- | :--- | :--- |
| 帳號 | `accounts` | qa-admin：`admin`；qa-leader：`leader`；qa-annotator：`annotator-a`、`annotator-b`、`annotator-c`；qa-reviewer：`reviewer`、`arbiter` | 帳號建好後 |
| 建立任務與匯入資料 | `task` | qa-leader：`leader`；qa-admin：`admin` | 任務建好後 |
| 加入成員 | `members` | qa-leader：`leader`；qa-reviewer：`reviewer`；qa-annotator：`annotator-a` | 試標前 |
| 開始試標 | `trial` | qa-leader：`leader` | 試標開始後 |
| 標記送出 | `annotate` | qa-annotator：`annotator-a`、`annotator-b`、`annotator-c`、`annotator-a-again`；qa-reviewer：`reviewer`；qa-leader：`leader` | 標記送出後 |
| 審核、仲裁、IAA 確認、正式標記、匯出與統計分析 | — | **還沒有做，是「未測」**。維護者點名其中一個時，直接說明未測，不要派工，也不要說通過 | — |

## 怎麼跑

1. **看現況**：`pnpm run -s qa status`。拒絕啟動時（連接埠被占用、目標是開發用的資料庫）把原因告訴維護者就停，**不要去停別人的程式**。
2. **準備資料**：
   - `/qa 全部`：先執行 `pnpm run -s qa reset` 再 `pnpm run -s qa start`。資料夾還沒有建立時不必 reset。原本的資料要留時，先 `pnpm run -s qa save <名稱>`
   - `/qa <階段>`：`pnpm run -s qa start`。這個階段已經做過時，還原**上一個階段**的快照再走；前面的階段還沒做時，告訴維護者要先跑哪一個
3. **開始紀錄**：`pnpm run -s qa begin`。它會記下程式版本；之後程式有改，`run` 與 `browse` 會拒絕，要重新啟動環境並開始新的紀錄。
4. **派工**：先看這個 session 有沒有派子 agent 的工具，不看平台叫什麼名字。有的話，照上表**一次派一個**，等它回報再派下一個；同時只能有一個瀏覽器。同一個 agent 連續走好幾個部分時，可以在同一次派工裡依序寫明。派工內容只要階段、部分、這次紀錄的資料夾，與前面已經知道的問題。
5. **核對**：角色的回報不是證據。每派完一個，自己讀 `results/<階段>--<部分>.json`；有失敗就打開它的截圖，分清楚三種情況：
   - 產品和規格不同：留著，寫進報告
   - 檢查本身寫錯（畫面照規格是對的）：在回覆裡說明是檢查的問題，不要當成產品的錯，也不要把結果改成通過
   - 環境的問題（服務停了、逾時）：修好再重走那個部分
   檢查「瀏覽器從頭到尾只連到 QA 環境」失敗時，那個階段在這份紀錄裡不能再算通過：查清楚原因，再開始新的紀錄。
   階段裡有檢查失敗時不會自動存快照，之後要重走這個階段，還原上一個階段的快照。
   需要的步驟失敗時，後面靠它的部分會自動記成「未測」，不要跳過去硬走。
6. **彙整**：`pnpm run -s qa report`，讀過整份再回覆。
7. **收尾**：`pnpm run -s qa stop`，資料會保留。維護者說要登入看時就不停，把網址與帳號檔的位置告訴他，**不要讀出或貼出密碼**。

## 回覆維護者

繁體中文、白話、先講結論：

- 通過、失敗、未測各幾項；**沒有走到的階段一律說未測，不說通過**
- 每個問題一句話，附報告裡的位置；報告寫 `SECURITY ESCALATION REQUIRED` 的，只說範圍與急迫性
- 還要他自己看的項目
- 報告的完整路徑
- 問他哪些問題要開單；他點頭之後，才照 `.github/issue-templates.md` 的 Bug 範本開

## 沒有子 agent 的時候

這個 session 不能派子 agent 時，由你輪流扮演每個角色，做法在 `docs/development/workflow/qa-team.mdx` 的 §不能派子 agent 的 session。
