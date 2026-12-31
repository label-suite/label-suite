# Spec Delta

## ADDED Requirements

### Requirement: 晚到的結果只動它送出時的那個回合

儲存與送出的結果 SHALL 屬於那一筆送出時的回合，並交給現在顯示這個任務的頁面。那一筆現在是別的回合時，結果 MUST NOT 改變新回合的作答、狀態、進度或兩顆按鈕，他在新回合填的 SHALL 留著。通知 SHALL 照實說送出的那一份存了沒有，那一筆不在眼前或已是別的回合時說出是哪一筆；沒有回應時說不確定。按下去之後又改的是另一份內容，要清掉時 SHALL 另外說沒有存入。只有還在同一筆、同一個回合時才帶他往下，去的 SHALL 是那個回合裡還沒送出的一筆，沒有了就回清單。

來源：規格 04-02 §儲存草稿與提交 第 9 到 12 條、§提交之後往哪；04-02-S401 (6)、(7)；issue #1483 clarification Q6 與 `acceptance.md` §晚到的回應，在瀏覽器裡、缺陷 1。

#### Scenario: 離開又回來時結果交給現在的頁面

- **WHEN** 按「送出標記」後到儀表板，回到同一筆、同一個回合，回應才來，分三種：存入了；回合剛結束；他還在儀表板時就來了
- **THEN** 依序是帶到下一筆，那是最後一筆時回清單；現在的頁面寫「這一回合已經結束，不能再修改或送出。」、兩顆按鈕停用；留在儀表板，通知前面寫「樣本 {i}：」
- **AND** 測試：`annotation-workspace-page.results.test.tsx` 的「it is submitted, and …: he is led on as if he had stayed」「the round has ended: it stands on the page that is there now」「送出的結果回來時已經離開工作區」；`e2e/annotation/annotation-late-result.spec.ts` 的「往後找再從頭找」

#### Scenario: 新的回合開始之後結果才到

- **WHEN** 儲存或送出已經存入、回應還沒到，任務退回草稿又發布，同一筆仍是他的，他已經看到新的回合；分三種：什麼都還沒做、選了答案沒存、已有儲存的草稿；另一次平台因為回合已結束或不是他的而沒有寫入
- **THEN** 存入時說「樣本 {i}：標記已送出」或「樣本 {i}：已儲存」，沒有寫入時說「剛才的內容沒有存入。」；新回合的答案、儲存時間與進度都不變，兩顆按鈕可以用，他留在這一筆，沒有「這一回合已經結束」
- **AND** 測試：`annotation-workspace-page.results.test.tsx` 的「上一回合的「已經結束」晚到」「退回草稿再發布之後，上一回合的結果才到」；`submission/round-orders.test.ts` 的「whatever the order」；`annotation-late-result.spec.ts` 的「說得出是哪一個回合」兩則

#### Scenario: 按下去之後又改而回合換了

- **WHEN** 按「送出標記」或「儲存草稿」之後又改了答案，任務退回草稿又發布，舊的回應最後才到；另一次沒有收到回應
- **THEN** 前者是「樣本 {i}：標記已送出」或「樣本 {i}：已儲存」，後者是「樣本 {i}：沒有收到回應，不確定有沒有存入。」（英文 `No response, so it may not have been saved.`），都另有一行「剛才的內容沒有存入。」（英文 `Your latest input was not saved.`）；沒有「你填的內容還在」；之後沒有再改過時沒有那一行
- **AND** 測試：`annotation-workspace-page.results.test.tsx` 的「按下送出之後又改，而那一回合已經結束」；`annotation-late-result.spec.ts` 的「[04-02-S401] 不是自己的了就說沒有存入 (6), changed after she had sent it …」

#### Scenario: 要去的下一筆已經送出

- **WHEN** 第 1 筆的回應還沒到，他送出了第 2、3 筆，再回到第 1 筆，回應才說下一筆是第 2 筆；另一次其他的這段時間都送出了
- **THEN** 前者到第 4 筆，後者回標記清單；別的回合送出的不算
- **AND** 測試：`annotation-workspace-page.results.test.tsx` 的「晚到的結果帶他去的那一筆已經送出」與「the item it led to was submitted in the old round and is open in the new one」；`submission/late-next.test.ts` 的「where a submission leads by now」
