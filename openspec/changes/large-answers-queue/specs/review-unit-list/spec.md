# Spec Delta

## ADDED Requirements

### Requirement: 補讀一筆很大的樣本在期限內回答

`getReviewItem` 從收到請求起 SHALL 在 25 秒內回答，排隊算在內。一個行程同一時間仍 SHALL 只算一筆；5 秒內輪不到，或到期還沒算完時 SHALL 回 `503 TASK_ANNOTATION_ANSWERS_BUSY`，MUST NOT 帶任何一部分的答案或統計，也 MUST NOT 說那一筆存不存在、他有沒有單位。等待的人 MUST NOT 占著資料庫的連線。

來源：規格 04-01 §審核員的處理狀況與逐列統計 第 69 條、Q68；[維護者裁定 2026-12-29](https://github.com/label-suite/label-suite/issues/1524) 第 1 點；`clarification.md` A1。

#### Scenario: 排不到時先說忙碌

- **WHEN** 三位審核員同時補讀各要十多秒的樣本，第一位的還沒算完
- **THEN** 第二、三位在期限內得到 `503 TASK_ANNOTATION_ANSWERS_BUSY`，沒有等超過 25 秒；第一位的算完之後再送，內容和直接算的相同
- **AND** 排隊時沒有占用任何一條資料庫連線，清單的讀取照常；SQLite 與 PostgreSQL 相同

#### Scenario: 到期還沒算完

- **WHEN** 輪到之後，一筆算到總時間的期限還沒有完成
- **THEN** 回 `503 TASK_ANNOTATION_ANSWERS_BUSY`，位置馬上讓給下一位，沒有一部分的統計

#### Scenario: 忙碌時不說那一筆的事

- **WHEN** 位置被占住時，審核員分別以自己的一筆、沒有他的單位的一筆、自己還沒送出的一筆與不存在的一筆讀 `getReviewItem`；標記員與非成員也各讀一次
- **THEN** 前四種除了時間與追蹤碼以外完全相同，都是 `503`；標記員與非成員仍先得到 `404`

### Requirement: 讀的人離開就讓出位置

讀的人已經離開（換頁、關掉頁面或逾時）時，還在排隊的 SHALL 不讀任何作答，正在算的 SHALL 在下一批作答之前停下並讓出位置。之後的讀取 MUST NOT 受影響。

來源：[維護者裁定 2026-12-29](https://github.com/label-suite/label-suite/issues/1524) 第 1 點；issue #1524 工作項目第 2 項；`clarification.md` A6。

#### Scenario: 排隊時離開

- **WHEN** 位置被占住時審核員送出補讀，接著關掉頁面，位置才空出來
- **THEN** 平台沒有替他讀任何一份作答，下一位馬上輪到

#### Scenario: 算到一半離開

- **WHEN** 一筆有好幾份 5 MiB 的作答，讀到第一份之後審核員離開
- **THEN** 後面的作答沒有讀，位置讓出來；接著的補讀與清單都正常；SQLite 與 PostgreSQL 相同

### Requirement: 忙碌與沒讀到只影響那一筆樣本

補讀忙碌時，畫面 SHALL 在那一筆樣本這一頁的第一列寫「目前讀取的人較多，稍後會自動再試。」，5 秒後自動再送，連同第一次最多 6 次；其他列只有骨架。6 次都忙碌、讀取失敗、30 秒沒有回應或斷線時，SHALL 寫「這一筆還沒有讀到。」，第一列另有「重試」，每一列的標記分布統計是 `—`，並接著讀下一筆。其他樣本的列、篩選與按鈕 SHALL 照常；MUST NOT 把整張清單換成載入失敗，也 MUST NOT 寫成「（無）」。

來源：規格 04-01 §審核員的處理狀況與逐列統計 第 69 條、§卡控機制「答案還沒讀完」；[維護者裁定 2026-12-29](https://github.com/label-suite/label-suite/issues/1524) 第 1、2 點；`clarification.md` Q1、A2 到 A5。

#### Scenario: 很多人在讀時只有那一筆寫明

- **WHEN** 清單有一筆很大的樣本，占兩列；補讀先回忙碌，再試一次成功；介面語言分中文與英文
- **THEN** 忙碌時第一列的標記結果是骨架加「目前讀取的人較多，稍後會自動再試。」（`Several large answers are being read right now. This will retry automatically.`），第二列只有骨架，兩列的統計都是骨架；其他樣本的列照常
- **AND** 使用者沒有按任何東西，讀到之後兩列一起換上內容

#### Scenario: 讀不到時只有那一筆可以重試

- **WHEN** 清單有兩筆很大的樣本，第一筆占兩列；分四種：第一筆 6 次都忙碌、回 `500`、30 秒沒有回應、斷線；第二筆讀得到；介面語言分中文與英文
- **THEN** 四種的第一筆都寫「這一筆還沒有讀到。」（`This one could not be read yet.`），只有第一列有「重試」（`Retry`），兩列的統計都是 `—`；第二筆與其他列照常，沒有「標記清單載入失敗」
- **AND** 後三種沒有自動再送

#### Scenario: 按重試只重讀那一筆

- **WHEN** 用鍵盤按「重試」，讀取成功；另一次讀取仍失敗
- **THEN** 只送出那一筆的補讀，清單沒有重讀，也沒有打開那一列；成功時兩列一起換上，焦點在那一列的「編輯」；失敗時回到「這一筆還沒有讀到。」，焦點仍在「重試」

#### Scenario: 換頁就不再試

- **WHEN** 忙碌、正在等下一次時換到下一頁
- **THEN** 沒有再送出那一筆的補讀；換回來時重新開始算次數

## MODIFIED Requirements

### Requirement: 很大的答案不擋住清單，也不寫錯的統計

一頁讀到的作答超過 8 MiB 時，沒有讀完的樣本 SHALL 標 `answersDeferred`，`results` 與 `statistics` 是 `null`，由 `getReviewItem` 一次補一筆。MUST NOT 給只算了一部分的統計。補到之前那兩格 SHALL 是載入中的樣子；補讀忙碌或失敗時 SHALL 照「忙碌與沒讀到只影響那一筆樣本」，MUST NOT 寫成「（無）」。

來源：規格 04-01 §審核員的處理狀況與逐列統計 第 68、69、70 條、§空的與找不到 第 1 條、Q68；04-01-S238；`system-design.md` §放不下的作答；`clarification.md` A-7；補讀失敗的那一半見 [維護者裁定 2026-12-29](https://github.com/label-suite/label-suite/issues/1524)。

#### Scenario: 答案很大的那幾筆先顯示載入中

- **WHEN** 清單有一筆的答案很大，還沒讀完；其他筆都已讀完；查看那一筆的列
- **THEN** 標記結果與標記分布統計那兩格是載入中，不是「（無）」，也沒有一部分的統計；其他欄位照常，按鈕可用；其他筆的列照常顯示

#### Scenario: 放不下的樣本隨後補上

- **WHEN** 某一頁的作答合計超過 8 MiB；另一次補讀回 `500`
- **THEN** 清單先出來，標了的那幾筆是骨架，列高和一般的列相近，補到之後和直接算出來的相同；後者只有那一筆是「這一筆還沒有讀到。」與「重試」

#### Scenario: 一般的任務只有一個請求

- **WHEN** 一頁 100 列、每筆三份各 20 KiB 的作答
- **THEN** 沒有任何一筆是 `answersDeferred`，畫面沒有送出補讀
