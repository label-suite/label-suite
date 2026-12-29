# Spec Delta

## ADDED Requirements

### Requirement: 新增任務的卡片、欄位預覽與離開確認

新增任務每一步的卡片與載入中的骨架 SHALL 只有框線、沒有陰影。欄位預覽的一格 SHALL 最寬 320px，放不下才以「…」結尾，表格在自己的框裡左右捲，整頁 MUST NOT 左右捲動。離開確認的「繼續編輯」SHALL 是白底有框，和刪除任務確認的「取消」相同。任務名稱的英文例子 SHALL 是 `Example: News headline sentiment classification`。

來源：issue #1515 U09、U19、U20、U22（維護者 2026-12-29）；規格 03-02 沒有寫這幾項。

#### Scenario: 每一步的卡片都沒有陰影

- **WHEN** 淺色與深色主題，依序走過五步，另一次停在載入中
- **THEN** 每一張步驟的卡片都有框線、沒有陰影

#### Scenario: 欄位預覽放得下一句話

- **WHEN** 資料有一欄是畫出來 300px 寬的一句話、一欄是 600px，視窗寬 1470 與 390
- **THEN** 前者整句看得到，後者在 320px 處以「…」結尾；表格捲得到最後一欄，整頁沒有左右捲動

#### Scenario: 離開確認的繼續編輯

- **WHEN** 填了任務名稱後按「取消」，另一次關掉頁籤；視窗寬 1470 與 390
- **THEN** 「繼續編輯」白底有框，焦點在它上面，和「離開」在同一列；按下去留在原處，內容都在

#### Scenario: 英文的任務名稱例子

- **WHEN** 介面語言是英文，任務名稱還沒填
- **THEN** 提示文字是 `Example: News headline sentiment classification`；中文仍是「例：新聞標題情感分類」
