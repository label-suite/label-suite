# `annotation/annotation-workspace`

> 批次 `b3-annotation-review` ｜規格 [`docs/specs/04-annotation/02-annotation-workspace.mdx`](../../../docs/specs/04-annotation/02-annotation-workspace.mdx) ｜檔案 `design/prototype/pages/annotation/annotation-workspace.html`（1598 行）＋ `annotation-workspace.config.js`（8479 行）、`annotation-workspace.spans.js`、`annotation-workspace.demo.js`、`task-config.engine.js` ｜交付包 commit `eb9a884`

## 入口

`annotation/annotation-list` 點一列（帶 `task_id`、`sample_id`、`role`、`run_type`，解析在 `annotation-workspace.config.js:8789`–`:8800`）。

載入：`assets/tokens.css`、`assets/data-palette.css`（#420）、`pages/shared/modal.css`、`sidebar.css`、`button.css`、`empty-state.css`、`content-tabs.css`、`input.css`、`task-management/task-config.css`；腳本 `sidebar.js`、`annotation-history.js`、`modal-focus.js`（`:1308`）、`theme.js`、`analytics.js`、`task-list.data.js`、`task-detail.data.js`、`task-config.data.js`、`task-config.yaml.js`、`task-config.dataset.js`、`task-config.engine.js`（`:1563`）、`pages/shared/review-owners.js`（每個審核單位歸哪一位審核員，標記清單、儀表板與任務詳情共用，#1508）、`annotation-workspace.data.js`、`own-annotation.js`（自己還沒送出標記的單位先不能審，和標記清單共用）、`annotation-workspace.demo.js`（示範的操作指引、`sim_state`）、`annotation-workspace.readonly.js`（只能看的作答，#1501）、`annotation-workspace.spans.js`（原文的圈選區）、`annotation-workspace.config.js`。

網址沒帶 `sample_id` 就不載入作業區：標記員與審核員導回標記清單，專案負責人導回任務詳情的最終例外池（`sampleId`，`annotation-workspace.config.js:8813`；`buildExceptionPoolUrl`，`:2058`）。專案負責人的麵包屑第 2 層連到同一處。

本頁在 `:root` 定義 `--navbar-mobile-height` 與 `--navbar-mobile-top-height`（`annotation-workspace.html:24`–`:25`），窄螢幕時麵包屑在品牌列之下、抽屜在底部導覽之上（#1286）→ `../design-gaps.md` G-24。

## 視圖與元件

| 視圖 | 怎麼走到 | 用到的元件 |
| :--- | :--- | :--- |
| `#role-annotator` | 不給 `role`，或給不認得的值（預設） | [App Shell](../components/app-shell.md)、[Breadcrumb](../components/breadcrumb.md)（`nav#entryBreadcrumb`，`:1426`）、[Progress Bar](../components/progress-bar.md)（本頁 `.progress-track`，`:347`–`:358`、markup `:1451`）、[Card](../components/card.md)（`.content-card`，外框在 `pages/shared/card.css:8`–`:16`，本頁 `annotation-workspace.html:285` 只留 G-41 註解）、[Input](../components/input.md)（「無法判定」理由，`.input-textarea`，兩行高、可以拉高，最多 500 字，`annotation-workspace.config.js:926`–`:980`）、[Button](../components/button.md)、[Toast](../components/toast.md)（`#toast`，`annotation-workspace.html:1550`） |
| `#role-reviewer` | `?role=reviewer` | 同上，加 [Review Status Track](../components/review-status-track.md)（`.review-track`，CSS `:479`–`:500`，算繪 `annotation-workspace.config.js:7175`）、[Tooltip](../components/tooltip.md)（審核單位脈絡橫幅的審核說明，`:5062`–`:5107`）、[Input](../components/input.md)（`.input-textarea`，審核理由） |
| `#tab-guideline` | 右欄預設分頁「說明與檔案」 | [Content Tabs](../components/content-tabs.md)（`.admin-tabs.admin-tabs--panel`，`:1507`–`:1509`） |
| `#tab-history` | 切到「操作紀錄」（`renderHistoryPanel`，`annotation-workspace.config.js:2996`） | [Content Tabs](../components/content-tabs.md)、[Empty State](../components/empty-state.md)（沒有紀錄時 `empty-state-compact`，`:3013`） |
| `#modal-guideline-gate` | 標記員開啟要求先讀說明、而且這個帳號尚未確認的任務；審核員與專案負責人沒有這個彈窗，沒有任何說明時也不出現（#1308）。先放說明內容，再接 Markdown，每一份前面都有檔名（`setupGuidelineModal`，`annotation-workspace.config.js:8605`；markup `wsGuidelineModal`，`annotation-workspace.html:1333`） | [Modal](../components/modal.md)、[Button](../components/button.md)（`.btn.btn-cta` 確認、`.btn.btn-secondary` 返回標記清單，#423） |
| `#modal-guideline-image` | 右欄點圖片檔（`:1346`） | [Modal](../components/modal.md) |
| `#modal-guideline-pdf` | 右欄點 PDF 檔（`:1361`） | [Modal](../components/modal.md) |
| `#modal-guideline-md` | 右欄點 Markdown 檔（`:1377`） | [Modal](../components/modal.md) |
| `#modal-mobile-drawer` | 視窗窄到 767px 以下，點右欄抽屜的把手（`#wsMobileDrawer`，`:1534`；`setupMobileDrawer`，`annotation-workspace.config.js:8566`–`:8580`） | 本頁的抽屜 `.mobile-drawer`（`annotation-workspace.html:1064`–`:1119`），貼在底部導覽的上緣、最高半個畫面，不是對話框；收合時內容是 `visibility: hidden`，Tab 走不進去 |
| `#state-review-decision` | 審核員選「通過／修正／無法裁決」（`.rv-choice-group`，`annotation-workspace.config.js:4678`–`:4724`） | [Button](../components/button.md)（正典 `.mini-btn` ＋本頁的 `mini-btn-active-*` 選中狀態，`aria-pressed`）、[Review Status Track](../components/review-status-track.md) |
| `#state-arbitration` | 審核單位處於爭議待裁決（`renderArbitrationCard`，`annotation-workspace.config.js:6087`；呼叫點 `:7546`） | [Card](../components/card.md)、[Button](../components/button.md)（`.mini-btn`） |
| `#state-exception-pool` | `?role=project_leader`：選處置後按「確認處置」（`renderExceptionPoolScreen`，`annotation-workspace.config.js:6711`；`renderWorkspace` 的分支 `:2286`） | [Card](../components/card.md)、[Input](../components/input.md)（`.input-textarea`，理由欄，`buildRulingReasonField`，`:5207`） |
| `#state-submitted-next` | 還有未完成的樣本時按「送出標記」：通知成功（`annotation-workspace.config.js:4042`），留在本頁跳到下一筆（`findNextPendingUnit`，`:4057`）；沒有下一筆才回清單（`buildListReturnUrl`，`:4061`） | [Toast](../components/toast.md) |
| `#modal-review-flow` | 先以標記員身分送出一筆，再以 `?role=reviewer` 開同一筆，點審核單位橫幅的「流程與目前狀態」（`wsReviewFlowDrawer`，`:1411`，`annotation-workspace.config.js:7354` 起） | [Modal](../components/modal.md)（`.modal-overlay.rv-flow-overlay`，`role="dialog"`／`aria-modal`；關閉鈕的名稱是「關閉流程與目前狀態」）、[Review Status Track](../components/review-status-track.md)（`buildReviewStatusTrack`，`annotation-workspace.config.js:7428`） |
| `#toast-saved` | 以標記員身分作答後按「儲存草稿」（`#wsSaveBtn`） | [Toast](../components/toast.md)（`showToast`，分級存續時間 `annotation-workspace.config.js:600`–`:620`） |

右欄「任務說明」依序是任務名稱與「操作指引」，沒有「任務目標」（規格 04-02 Q65，#1303）；操作指引是任務自己帶的內容，沒有設就只顯示名稱（`T018`）（`renderTaskBrief`，`annotation-workspace.config.js:8384`）。交付包仍把 `#state-task-goal-and-instruction` 列為無法重現，下次重跑時收為可重現的視圖。

標記員作答照 #778 的裁定（#1416）與維護者接受的前端差異（#1442）（`annotation-workspace.answering.js`、`annotation-workspace.answering.css`），審核員的修正區不受影響：

| 狀態 | 怎麼走到 |
| :--- | :--- |
| 用鍵盤圈選原文 | `?task_id=T006&sample_id=sequence-tagging-001`，用 Tab 走到原文：焦點框、2px 游標與下方一行說明；按住 Shift 加方向鍵選取，Enter 等於放開滑鼠（`addKeyboard`）。項目對加 `sim_state=pair`，一段一個停留點 |
| 刪除實體連同它的三元組 | `?task_id=T010&sample_id=med-001`，刪除第一筆「左心耳」：清單下方寫一併刪了幾筆，焦點到下一列的「刪除」（`deleteEntity`） |
| 再圈一次已標的實體 | 同一筆，先選「BODY」再圈「左心耳」：只當成目前的選取，可以填 E1、E2，不說相交（`isMarkedAgain`） |
| 已經送出的那一筆 | `?task_id=T001&sample_id=sent-001&sim_state=submitted`：操作列上方一行「這一筆已經送出。要修改的話，改好之後再按一次「送出標記」。」，「儲存草稿」停用、「送出標記」可以按，兩顆都用它說明；作答被鎖住時不寫（`renderSubmittedNote`，`annotation-workspace.config.js:2557`，#1442） |
| 作答被鎖住 | 已定稿 `?run_type=official_run&task_id=T016&sample_id=ofm-01-reviewer-corrects-b&annotator_id=kioleemg12`，審核中 `?run_type=dry_run&task_id=T014&sample_id=dry-01-all-agree`：題目上面是鎖定提示（`.ws-finalized-notice`），兩顆按鈕停用、用提示說明，左下角是鎖頭加一句。已定稿是資訊色，審核中是提醒色，按快捷鍵的通知同一種顏色（`showLockToast`，#1501） |
| 沒完成就送出 | `?task_id=T013&sample_id=absa-001`，按「送出標記」：2px 紅框畫在區塊外 8px，內容不移動；整合預覽的實體與關係共用一個框（`data-error`，`annotation-workspace.html:1256`–`:1263`，#1442） |
| 沒填理由就送出 | `?task_id=T001&sample_id=sent-001`，勾「無法判定」後按「送出標記」：紅字之外，理由欄的框也是 `--color-error`（`aria-invalid`），焦點到第一個缺理由的欄位，填了就恢復（#1442） |
| 塊與塊之間 | `?task_id=T019&sample_id=moi-01`：每一塊之間 24px，沒有分隔線（`.ws-block-gap`） |
| 項目對的小標 | `?task_id=T011&sample_id=00183`：12px、600 |

下面幾個狀態平常走不到，由網址的 `sim_state` 帶出（`SIM_STATES`，`annotation-workspace.demo.js:395`；值域見 [`navigation.mdx`](../../../docs/prototype/navigation.mdx) §模擬旗標），交付包還沒有列：

| 狀態 | 畫面 |
| :--- | :--- |
| 任務設定不完整 | 中欄只有一則錯誤（`renderTaskIncomplete`，`annotation-workspace.config.js:2275`），按「送出標記」不會送出 |
| 說明檔案打不開 | 錯誤通知寫檔名，不自動消失；下方是全站共用的追蹤碼那一行（`LabelSuiteIssueReport.renderTraceLine`），連線中斷（`guideline_offline`）時沒有那一行（`reportBrokenGuideline`，`annotation-workspace.config.js:8377`） |
| 說明裡的圖片與連結 | `guideline_links`：其他網站的圖片改成開新分頁的連結（`markdownImage`，`annotation-workspace.config.js:8106`）；連到同一份說明的標題在視窗裡捲過去，找不到就留在原處（`scrollToGuidelineHeading`，`annotation-workspace.config.js:8117`） |
| 沒有可讀的說明 | `guideline_none` 不跳出視窗；`guideline_names` 沒有說明內容也沒有 Markdown，退回檔名清單 |
| 項目對缺一段內容 | 題目的位置改成錯誤訊息，按「送出標記」不會送出 |
| 預填分數超出範圍 | 滑桿停在中點、標「尚未評分」，下方寫明原本的分數（`seedScores`，`annotation-workspace.config.js:1007`） |
| 預標記沒有帶入 | 原文下方一則錯誤，一筆一句，不擋送出；項目對超出文本時寫出是哪一段（`takePrefilledSpans`，`annotation-workspace.spans.js:187`） |
| 草稿的位置不合法 | 按「送出標記」後，區塊下方寫明是第幾筆（`invalidSpanText`，`annotation-workspace.spans.js:772`）；項目對寫出是哪一段 |
| 別的分頁先存了 | 儲存與送出都不寫入，錯誤通知請他重新載入（`hasNewerStoredVersion`，`annotation-workspace.config.js:3884`） |
| 鎖住時的作答 | `locked`：任何一種任務都可以看，加 `run_type=official_run` 是已定稿、不加是審核中。顏色和平常一樣，不變淡；不能用的控制項不出現，標籤畫成一般文字、選到的有給讀螢幕的「已選取」，滑桿不能動、文字框唯讀，原文選得起來（`annotation-workspace.readonly.js`，#1501） |
| 開著時才被鎖住 | `locked_while_open`（`T001`）：改一下再按「送出標記」、換筆再回來或切回頁籤，換回先前送出的那一份、只能看，一則通知寫兩句；沒改就按「送出標記」直接到下一筆，不通知（`refreshLock`，#1501） |
| 回合已經結束 | `round_closed`（`T001`）：沒有鎖定提示；操作列上方一行「這一回合已經結束，不能再修改或送出。」，兩顆停用、作答只能看，左下角照原本的（`renderSubmittedNote`，#1501） |
| 爭議中的多個項目 | 仲裁版面逐項列出；審核員選「無法裁決」的輸出類型整個是一項，附他的理由（`renderArbitrationCard`）。四種 B 用 `sim_state=dispute_sources` 看 |
| 裁定與處置的理由欄（#1513） | 和審核理由同一種：多行、最多 500 字，試標時有「標記員看得到你的姓名…」那一行：仲裁版面整張卡一次，在說明下面，例外處置在欄位下方（`limitReason`、`buildRulingReasonField`） |
| 已經裁定、等專案負責人處置（#1513） | 同一張仲裁卡只能看：上方是資訊色的一句，逐項寫定案值與依據，或「兩者皆非，等專案負責人處置」，狀態寫「未定稿，待專案負責人處置」（`buildRuledRow`、`buildReviewUnitContext`，`sim_state=ruled_waiting`）；原審核員看到自己的審核、不能再改的說明，下面是同樣幾行 |
| 裁定沒有寫入（#1513） | 別人先裁定的換成現在的樣子，審核剛改過的留在原地，都跳紅色通知、不自動消失（`readArbitrationBasis`；`sim_state` 的 `ruled_meanwhile`、`finalized_meanwhile`、`review_changed`、`review_approved`） |
| 沒有標的那一側（#1513） | 寫「不標這一項」，不寫「（無）」：仲裁的選項與結果、例外處置、衝突歷程（`disputeSideText`） |
| 關係跟著實體離開（#1513） | 照現在選的算，按下之前寫出是哪幾筆關係，或關係識別一併記為無法判定；定稿之後衝突歷程寫一列，操作紀錄在讓單位定稿的那一筆事件裡、摘要後面每一筆多一列，標記員的操作紀錄沒有（`settleUnit`，`annotation-workspace.data.js`；`sim_state=relations_leave`、`relations_follow`） |
| 關係識別的自訂答案（#1513） | 給目前已經定案的實體，只能看（沒有實體辨識的任務用標記員送出的那幾個，`T008`），沒有實體的清單、類型按鈕與「無法判定」（`isEntityReadOnly`，`sim_state=exception_relation`）。那些實體在別的視窗變了就不寫入，換成現在的再請他確認（`sim_state=entities_changed`） |
| 例外處置畫面的人（#1513） | 都寫姓名，不同的人同名時兩邊都加短碼（`partyLabel`，衝突歷程與操作紀錄相同；標記員自己就是審核員或仲裁者時不加）；兩邊的答案另外列在下面，字和仲裁的選項相同（規格沒有寫答案放哪裡） |
| 選的項目合不起來（#1513） | 擋下，那幾項的按鈕下方都寫同一句（`showRulingConflicts`；仲裁 `sim_state=choices_conflict`，例外處置 `exception_conflict`；T002 是標籤太多，T006、T007 是範圍重疊） |
| 還沒送出的裁定與處置（#1513） | 一個單位、一個例外項各一份，留在這一頁的記憶體，換走再回來還在；關閉頁籤用同一個視窗問（`arbitrationEdits`、`exceptionEdits`） |
| 仲裁者也標記了這個單位（#1513） | 不是仲裁版面，說明寫「你標記過這個單位，不能仲裁。」（`isAnnotatingArbiter`）；網址加 `sim_arbiter_annotated=<標記員代碼>` |
| 改判時出現仲裁票 | 退回唯讀摘要，寫明不能再修改（`hasArbitrationVote`，`annotation-workspace.config.js:6959`） |
| 自訂答案的範圍 | 確認之前列出會一併收尾與被取代的項目（`siblingItems`，`annotation-workspace.config.js:6377`）；已有一項排除時不提供 |
| 處置之前單位有變動 | 整批不寫入，請他重新載入（`dispositionVersion`，`annotation-workspace.config.js:6392`） |
| 預填和任務設定不符 | `prefill_mismatch`：不符的不帶入，錯誤清單只寫一次個數（`placePrefillMismatch`，`annotation-workspace.config.js:702`；`misfitCount`，`annotation-workspace.spans.js:281`） |
| 沒有可以連的實體 | `T008` 加 `no_entities` 只有第一筆（它的清單是空的），加 `column_incomplete` 每一筆都是（整欄不預填）：原始文本上方一句，請他勾「無法判定」（`appendNoEntitiesNote`，`annotation-workspace.config.js:1570`） |
| 重複的三元組 | `triple_twins`（`T008`、`T010`）：新增或改類型會和另一筆相同時不動作，建構器下方寫「這一筆已經在清單裡」，三格內容留著、焦點回到剛按的按鈕（`tripleExists`，`annotation-workspace.spans.js:141`） |
| 決策草稿沒有存下來 | `draft_not_saved`、`draft_newer`：操作列上方一行 `#wsReviewDraftNote`（`renderReviewDraftNote`，`annotation-workspace.config.js:4608`），選的決策留著；一個單位一句（#1345） |
| 標記員改過答案 | `answer_changed`：有變的那幾種決策不還原，`info` 通知說一次有幾項（`toastReviewAnswerChanged`，#1345） |
| 同名與刪除的帳號 | `namesakes`：姓名後面加短碼（`personParts`，`annotation-workspace.demo.js:64`；`accountCode`，`annotation-workspace.demo.js:76`，由帳號算出來；標記清單共用，#1480），短碼不截斷（#1345） |
| 重新加入的審核員 | `rejoined`：以前審過的單位不再歸他，說明與題目下面是「你已送出此單位的審核決策」那一張，沒有按鈕；已離冊的人同一種（`appendReadonlyReview`，#1491） |
| 很長的原答案 | `long_answers`：超過 160px 在框裡捲，捲得動才是 Tab 停留點（`buildOriginalAnswer`，`annotation-workspace.config.js:4943`；`.rv-answer-list`，`annotation-workspace.html:1205`，#1345） |
| 舊設定關掉「無法判定」 | `bypass_off`：序列標註、實體辨識、關係識別照樣有「無法判定」（`isBypassAllowed`，`annotation-workspace.spans.js:311`） |

輸出欄位整份資料集每一筆都有值才預填，少一筆就整欄不帶；沒有這個鍵、空值與空的文字才算沒有值，空的清單算有值（`isCompleteColumn`，`annotation-workspace.spans.js:234`）。`T003` 的第四筆是空的清單，只有那一筆沒有預填；`column_incomplete` 讓第一筆沒有值，每一筆都不預填。

改判為全部通過而定稿的單位，流程抽屜的「爭議中」與「修正或無法裁決」是走過的，線一路接到「已定稿」，「仲裁後」三個字不標；那一句是「此單位經由「修正或無法裁決」進入爭議，審核員改判為全部通過後定稿。」（`wasRevisedToApprove`，由歷程判斷，#1491）。走法：`?task_id=T016&role=reviewer&run_type=official_run&sample_id=ofm-03-awaiting-arbitration&annotator_id=kioleemg12&reviewer_id=reviewer_lin`，按「修改我的審核」，答案改回 `neutral`、選「通過」、送出。

審核畫面照 #1228 核可的樣子（#1345）：「審核決策說明」是有字的按鈕，樣式同旁邊的 `.rv-flow-trigger`，泡泡在滑過、聚焦或點一下時出現、Esc 收起（`appendReviewNoteTooltip`，`annotation-workspace.config.js:5062`），還沒有答案的單位沒有這一顆；右欄分「提供給標記員」「提供給審核員」兩區，沒有內容也沒有檔案的那一區不出現（`renderReviewerGuides`，`annotation-workspace.config.js:8401`）；合成一張時兩組決策上下排，理由欄在自己那一組下面（`buildMergedSpanReviewRow`，`annotation-workspace.config.js:5515`），三顆永遠同一行，寬度看那一排自己的寬（`container-type: inline-size`）；沒有指派或已離冊的單位，說明在最上面，下面是題目與原答案（`buildReadonlyAnswers`，`annotation-workspace.config.js:4995`），沒有可以送出的東西時沒有操作列。

審核員改過的修正內容與沒存下來的決策，一個單位一份留在頁籤裡（`reviewEdits`；`captureReviewEdit`，`annotation-workspace.config.js:4543`），換單位再回來都在。關閉目前的頁籤時列出是哪幾個單位（`#wsReviewCloseModal`，`annotation-workspace.html:1391`；`openReviewCloseDialog`，`annotation-workspace.config.js:4588`），由外殼的 `registerWorkspaceCloseGuard`（`sidebar.js:236`）先問頁面；沒有登記的頁面不受影響。從總覽選單關時先收起選單，焦點之後回到總覽按鈕（`leaveOverviewMenu`，`sidebar.js:1862`）；按了「放棄變更」瀏覽器不再問第二次。只有存好的決策草稿時直接關、在背景也一樣（`closesFreely`，`sidebar.js:1093`），但仍不會被自動淘汰（`hasUnsentDecisions`，`annotation-workspace.config.js:2688`）。「全部關閉」不彈視窗：作用中的頁籤問現在的狀態，有未儲存變更就留下並說明（規格 07-02 §全部關閉）。

審核員自己也被指派標記同一筆、還沒送出時，由網址的 `sim_own_pending` 帶出（`isOwnAnnotationPending`，`annotation-workspace.config.js:2032`）：左欄照列但停用並寫出原因（`appendOwnPendingReason`，`annotation-workspace.config.js:3536`），「上一筆」「下一筆」跳過（`unitBeside`，`annotation-workspace.config.js:2515`），用網址開啟時導回清單，定稿卡沒有別的可處理單位時只寫那一句；`later` 是按下送出時才輪到他標，什麼都不寫入、決策留在草稿（`refuseSubmitForOwnAnnotation`，`annotation-workspace.config.js:2042`）。專案負責人的例外處置照同一條，導回最終例外池；池子那一側的那一句由 #1304 處理。

`#modal-review-flow` 與 `#toast-saved` 原本交付包沒有列（`../design-gaps.md` G-51）（交付包之後的重跑已收為視圖，第十四次重跑核對時補上 ID，#854）。

## 這一頁專屬的

| 元件 | 說明 |
| :--- | :--- |
| 三欄與兩欄的排法 | 看工作區自己的寬度（`.workspace-frame` 是 `container: workspace`，`annotation-workspace.html:82`）：992px 以上三欄；不到時清單在左上、說明在左下、題目在右（`:825`），不到 640px 時左欄再縮成 200px（`:845`）。視窗 767px 以下只有題目 |
| 導覽列 `.sample-nav`（`:309`） | 停在題目區最上面；「下一筆」右邊是收合說明的圓鈕（`#wsGuidelineCollapseBtn`，`:1459`），箭頭指向說明要去的方向，名稱跟著開合與語言換（`labelGuidelineCollapse`，`annotation-workspace.config.js:8504`）。工作區不到 640px 時，審核員與專案負責人的進度文字換到第二列 |
| 左欄清單 `.sample-item` | 導覽區裡的編號清單與連結（`buildSampleRow`，`annotation-workspace.config.js:3513`），整份一個 Tab 停留點；上下方向鍵、Home、End 移動（`setupSampleListKeys`，`:3578`），Enter 才換筆，換筆後焦點留在那一列（`renderSampleList`，`:3560`）。三種角色共用 |
| `.content-card` | `pages/shared/card.css` 的別名，本頁不再重寫（#423）→ [Card](../components/card.md)、G-41 |
| `.review-track*`（`:479`–`:500`） | 自稱「CSS verbatim」，核對後 11 條規則與 `components-showcase.html:660`–`:724` 逐字相同 → [Review Status Track](../components/review-status-track.md) |
| `.mini-btn-active-approve`／`-modify`／`-bypass`、`.rv-choice-group` | 審核三向決策的選中狀態，疊在正典 `pages/shared/button.css` 的 `.mini-btn` 上；#423 起本頁不再重寫 `.mini-btn` 本體與 `-danger` → G-37 |
| `.progress-track`／`.progress-fill`（`:347`–`:358`） | 與 Progress Bar 同尺寸同 token，只換了 class 名 |
| `.toast*`（`:1150`–`:1196`） | [Toast](../components/toast.md)：分級存續時間照 UXC-07（`TOAST_DURATIONS`，`annotation-workspace.config.js:600`–`:620`） |
| 作答控制項 | `task-config.engine.js` 的 `renderOutputPreview`（`task-config.engine.js:3685`）畫按鈕（例如 `renderSingleLabelPreview`）。#420 之前用 inline 樣式並寫死三個色值（原文見 G-50）；#420 起改套 `task-config.css` 的 `.chip` 一族，標籤自己的顏色經 `--chip-color` 傳入，引擎已沒有 hex。它仍不屬正典的 [Chip](../components/chip.md) → G-50 |
| 原文的圈選區 `.ws-span-area`（`:1293`） | 序列標記、實體辨識、關係識別共用（`buildSourceArea`，`annotation-workspace.spans.js:497`）。單筆一塊；項目對上下兩塊，各帶項目對名稱，拖曳跨到另一塊不建立範圍。凍結的「新增任務」用引擎原本的版本，所以工作區的規則不寫在引擎裡 |
| `.ws-alert`（`:1271`） | 作答控制項的錯誤，token 同 [Alert Banner](../components/alert-banner.md) |
| `.ws-unscored`（`:1290`） | 還沒評分的滑桿，數值標籤右邊的「尚未評分」小標；動過滑桿或數字輸入框就消失 |
| `.rv-trace-row`（`annotation-workspace.html:588`） | 定稿卡的微型衝突歷程：每個曾衝突的項目一條責任鏈，停留或聚焦時展開帳號與時間（`buildConflictTrace`，`annotation-workspace.config.js:6045`） |
| 操作紀錄 | 仲裁事件的角色寫「仲裁者」；可以附理由的動作留白時寫「未填寫理由」；算不出耗時寫「未知」；一次審核先寫「審核通過」、再寫「審核修正」與「無法裁決」，兩組各依任務設定的順序（`appendReviewDecisionEvents`，`annotation-workspace.data.js`），改了什麼只寫在那一種自己的事件；每一筆裁定先寫是哪一項，輸出類型寫名稱（`historyItemLabel`、`historyLabel`）；標記員看別人的事件只有誰、什麼時候、做了什麼，其餘在資料層就拿掉（`maskHistoryForViewer`，`annotation-workspace.data.js`）；理由裡的 `[[段落標題]]` 只寫標題，標記清單的試標回饋才是連結（`reasonText`）；專案負責人處置例外時看得到這一筆全部標記員的事件（`historyTrail`，`annotation-workspace.config.js:2954`） |
| 標記區塊的順序 | 照任務設定的輸出類型清單排，整合區塊沒有例外（`orderOutputBlocks`，`annotation-workspace.config.js:771`） |
| 結果標籤（`:646`–`:648`）、`.sample-item.active` 與它的半透明主色框線（`:144`、`:946`、`:975`，原本寫死 rgba，原文見 G-10） | 結果標籤 #420 起改用 success／info／error 族（Q3），與 `annotation-list` 仍各寫一份；rgba 不在 #420 範圍，#442 起改成 `color-mix(in srgb, var(--color-primary) 20%, transparent)` → G-02、G-10 |

六個對話框全部接了 `modal-focus.js`：圖片（`annotation-workspace.config.js:8051`）、PDF（`:8075`）、Markdown（`:8265`）、審核流程抽屜（`:7374`）、指引閘門（`:8665`）、關閉審核頁籤（`#wsReviewCloseModal`，`:4604`），右欄抽屜由原生按鈕與 `aria-expanded` 控制 → G-23、G-43 在本頁不成立。但：

- 指引閘門原本把 `onClose` 設成 `hideGuidelineModal`，按 Esc 就能不確認直接開始；#423 改成空函式（`annotation-workspace.config.js:8667`），Esc 不關，另加「返回標記清單」鈕（`:8692`，走 `buildListReturnUrl`、不寫確認紀錄）；開啟時初始焦點在確認鈕 `confirmBtn`（`:8671`）→ G-46
- 審核流程抽屜的關閉鈕（`:1415`）有 `aria-label`「關閉流程與目前狀態」，跟著語言切換（`flowDrawerCloseAria`）；G-49 在本頁已修正（#422）
- 分頁按鈕沒有 `tablist`／`tab`／`aria-selected`，只能點（`setupGuidelineTabs`，`annotation-workspace.config.js:8511`–`:8529`）→ G-22

送出被擋時，未完成的輸出區塊加上 `data-error="true"`、一行錯誤文字「這一項還沒作答，完成後才能送出／Answer this item before submitting」（`.ws-output-error`，以 `aria-describedby` 綁到區塊），焦點捲到第一個未完成區塊（`markPanelError`，`annotation-workspace.config.js:3785`；`handleSubmit`，`:3977`）。框線是 `annotation-workspace.html:1259` 的 2px `--color-error` outline；輸出類型自己的錯誤（範圍超出原文、字數超過上限、預填分數不合法）改寫成各自的句子（`outputProblem`，`annotation-workspace.config.js:3772`）。區塊重繪時錯誤態一併清掉（`patchedRenderOutputPreview`）→ G-47（#423 修正）。

## 業務行為

連回規格 [`04-annotation/02-annotation-workspace.mdx`](../../../docs/specs/04-annotation/02-annotation-workspace.mdx)。UXC 落點：UXC-03（`annotation-workspace.config.js:2623`–`:2653`）、UXC-04 與 UXC-05（`:926`–`:980`、`:3985`–`:4016`）、UXC-06（提交的 `submitBusy`）、UXC-07（`:600`–`:620`）。鍵盤快捷鍵：審核鍵 a／b（`setupReviewShortcuts`，`:4771`）、Ctrl／Cmd＋S、Ctrl／Cmd＋Enter、Alt＋←／→（`setupActionShortcuts`，`:4795`）。
