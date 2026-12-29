# Spec Delta

## MODIFIED Requirements

### Requirement: 快捷鍵等於按那顆按鈕

`Alt` 加左右方向鍵 SHALL 等於按「上一筆」「下一筆」，`Ctrl/Cmd + S` 與 `Ctrl/Cmd + Enter` SHALL 等於按「儲存草稿」與「送出標記」，焦點在輸入框裡也有效；按鈕停用時沒有作用；那一筆已定稿或審核中時，`Ctrl/Cmd + S` 與 `Ctrl/Cmd + Enter` SHALL 另外以一則通知說明，內容與狀態 MUST NOT 改變，連按也只有一則。用滑鼠按停用的按鈕沒有反應。審核員沒有這兩顆按鈕：`Ctrl/Cmd + S` MUST NOT 寫入任何東西；`Ctrl/Cmd + Enter` SHALL 等於按「送出審核」，在可以裁定的仲裁版面 SHALL 等於按「送出仲裁」，兩顆都沒有時 MUST NOT 寫入任何東西（見 `review-result`、`review-arbitration`）。`Alt` 加左右方向鍵、`Ctrl/Cmd + S` 與 `Ctrl/Cmd + Enter` 的瀏覽器預設動作 MUST 先攔下，再判斷有沒有對應的按鈕。按住不放只算一次；輸入法選字途中不觸發；對話框或選單開著時只攔下、不動作。

來源：規格 04-02 §鍵盤快捷鍵 第 1–5 條；§作答被鎖住的兩種情況 第 8 條；04-02-S29、S30、S31、S32、S33、S149；`ui-design.md` W8。

#### Scenario: 四個快捷鍵真的有效

- **WHEN** 停在第 2 筆，按 `Alt + →`，再按 `Alt + ←`；作答後按 `Ctrl/Cmd + S`，再按 `Ctrl/Cmd + Enter`
- **THEN** 依序到第 3 筆與第 2 筆、存成草稿、送出，和按按鈕相同；瀏覽器自己的視窗都沒有打開

#### Scenario: 首筆的方向鍵無作用

- **WHEN** 停在第一筆，按 `Alt + ←`
- **THEN** 畫面與網址都沒動，瀏覽器沒有回到上一頁，也沒有跳到最後一筆

#### Scenario: 輸入框裡照常生效

- **WHEN** 焦點在自由文本的作答框，按 `Ctrl/Cmd + S`；另一次在輸入法選字途中按
- **THEN** 前者存成草稿，焦點與游標不動；後者沒有作用

#### Scenario: 停用時快捷鍵沒有作用

- **WHEN** 已送出的一筆按 `Ctrl/Cmd + S`；不能再改的一筆按兩個快捷鍵
- **THEN** 都沒有寫入，瀏覽器自己的視窗沒有打開

#### Scenario: 快捷鍵不能繞過定稿鎖

- **WHEN** 打開已定稿的一筆，按 `Ctrl/Cmd + S` 與 `Ctrl/Cmd + Enter`，再連按三次；審核中的也做一次；另外用滑鼠按兩顆停用的按鈕
- **THEN** 沒有送出任何寫入，內容與狀態不變；通知是「此標記結果已定稿，無法再修改或送出」（`This annotation is finalized and can no longer be edited or submitted.`），審核中的是「此標記已進入審核，無法再修改或送出」（`This annotation is under review and can no longer be edited or submitted.`），一次只有一則；用滑鼠按沒有反應

#### Scenario: 仲裁版面的送出鍵

- **WHEN** 仲裁者選完全部項目，焦點在理由欄，按 `Ctrl/Cmd + Enter`；另一次在已經裁定過、只能看的單位按；另一次在仲裁版面按 `A` 與 `B`
- **THEN** 第一次等於按「送出仲裁」；其他都沒有寫入，選的也不變
