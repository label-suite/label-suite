/* annotation-workspace.config.js
 * Host glue for the Annotation Workspace page (spec 015 v2.0.0). Mounts the
 * shared task-config engine (task-config.{data,yaml,dataset,engine}.js) the
 * same way task-detail.config.js does for the task-detail page: supplies
 * the required globals (state, t, el, setText, ...), seeds engine state
 * from a resolved TaskProfile, and renders the outputs[]-driven annotation
 * preview via updateAnnotationPreview()/renderOutputPreview().
 *
 * Every output-type panel the engine renders is registry-driven; this file
 * only *relabels* (data-testid/aria-pressed/data-value-set) the DOM the
 * engine already produced -- it never hardcodes per-task_id branches
 * (constitution: Generalization-First).
 */
(function () {
  'use strict';

  /* ── i18n ─────────────────────────────────────────────────────── */
  var I18N = {
    zh: {
      sampleListTitle: '標記清單',
      submitLabel: '送出標記',
      saveLabel: '儲存草稿',
      wsSaveSuccess: '已儲存',
      /* issue singyichen/label-suite#1082 (AC-2.29/FR-089 v10.0.0): the Bypass checkbox's own
         required reason field, replacing the retired skip control's. */
      bypassReasonRequired: '請填寫無法判定的理由',
      bypassReasonHelper: '理由會隨標記送出寫入歷程，審核員可見',
      bypassReasonLabel: '無法判定的理由',
      wsAlreadySubmitted: '這一筆已經送出。要修改的話，改好之後再按一次「送出標記」。',
      bypassLinked: '關係識別一併記為無法判定，共用實體辨識的理由。',
      bypassLinkedCleared: '關係識別一併記為無法判定，共用實體辨識的理由；已建立的 {n} 筆三元組已清除。',
      wsVersionConflict: '這一筆在其他分頁已有較新的儲存，這次沒有存入。請重新載入，比對後再手動合併你的修改。',
      toastBypassReasonRequired: '請填寫以下輸出類型「無法判定」的理由：{list}',
      arbitrationReasonPlaceholder: '裁定理由（選填）',
      wsPrevBtnLabel: '上一筆',
      wsNextBtnLabel: '下一筆',
      wsProgressText: '{done} / {total} 已送出',
      wsProgressTextReview: '我已送出審核 {done} / {total} 個審核單位',
      wsAutosaveInitial: '尚未儲存',
      wsAutosaveDirty: '尚未儲存的變更',
      wsAutosaveSavedAt: '上次儲存於 {time}',
      wsTabGuideline: '說明與檔案',
      wsTabHistory: '操作紀錄',
      wsStatusSubmitted: '已送出',
      wsStatusSaved: '已儲存',
      wsStatusPending: '待標記',
      wsHistoryEmpty: '這一筆還沒有操作紀錄',
      wsHistoryAdoptAnnotator: '{item}：採標記員答案',
      wsHistoryAdoptReviewer: '{item}：採審核員答案',
      wsHistoryNeither: '兩者皆非，移入最終例外池',
      wsHistoryLeadTimeUnknown: '未知',
      wsHistoryRoleAnnotator: '標記員',
      wsHistoryRoleReviewer: '審核員',
      wsHistoryRoleArbiter: '仲裁者',
      wsHistoryReasonLabel: '理由：',
      wsHistoryLeadTimeLabel: '耗時：',
      wsHistoryDiffAdded: '新增',
      wsHistoryDiffRemoved: '刪除',
      wsHistoryDiffBoundary: '邊界變更',
      guidelineModalTitle: '請先閱讀任務說明',
      guidelineModalConfirm: '我已閱讀，開始標記',
      guidelineModalBack: '返回標記清單',
      guidelineSummaryTitle: '任務說明',
      guidelineFileActionPreview: '預覽',
      mobileDrawerTitle: '說明與檔案',
      guidelineCollapse: '收合說明區',
      guidelineExpand: '展開說明區',
      guidelineImageModalCloseAria: '關閉圖片預覽',
      guidelinePdfModalCloseAria: '關閉 PDF 預覽',
      guidelineMdModalCloseAria: '關閉 Markdown 預覽',
      wsSubmitIncomplete: '請完成所有標記項目後再送出',
      wsOutputIncomplete: '這一項還沒作答，完成後才能送出',
      wsTaskIncomplete: '任務設定不完整，沒有可作答的項目，暫時無法送出標記。請聯絡專案負責人。',
      wsPairFieldMissing: '這筆資料缺少「{field}」的內容，無法送出，請回報專案負責人',
      wsScoreUnscored: '尚未評分',
      wsScorePrefillInvalid: '預填的分數 {v} 不在 {min}–{max} 內，請重新評分',
      wsSpanOutOfText: '第 {i} 筆〈{label}〉的位置超出原始文本，請刪除後重標',
      wsSpanOutOfSegment: '第 {i} 筆〈{label}〉的位置超出〈{segment}〉的文字範圍，請刪除後重標',
      wsSpanUnknownSegment: '第 {i} 筆〈{label}〉記的段落不存在，請刪除後重標',
      wsSpanOverlap: '新圈選的範圍與既有標記相交：{list}，請重新圈選',
      wsPrefillOutOfText: '預標記（{s}–{e}）超出原始文本範圍，未帶入',
      wsPrefillOutOfTextInItem: '「{name}」的預標記（{s}–{e}）超出原始文本範圍，未帶入',
      wsPrefillMismatch: '有 {n} 個預標記和任務設定不符，未帶入',
      wsNoEntities: '這筆資料沒有可以連的實體，請勾選「無法判定 (Bypass)」。',
      wsTripleDuplicate: '這一筆已經在清單裡', wsEntityCascade: '已一併刪除用到它的 {n} 筆三元組', wsKeyboardHelp: '用方向鍵移動，按住 Shift 選取，按 Enter 完成，按 Esc 取消。',
      wsPrefillOverlap: '預標記（{s}–{e}）與前面的預標記相交，未帶入',
      wsPrefillBadRange: '預標記 offset ({s}, {e}) 超出文本範圍，已略過該筆。',
      wsPrefillBadRangeInItem: '「{name}」的預標記 offset ({s}, {e}) 超出文本範圍，已略過該筆。',
      wsPrefillMissingSegment: '預標記 offset ({s}, {e}) 沒有記是哪一段文字，已略過該筆。',
      wsPrefillUnknownSegment: '預標記 offset ({s}, {e}) 記的段落不存在，已略過該筆。',
      wsTextLimit: '已達字數上限 {max} 字',
      wsMultiLabelLimit: '已達最多可選數量（{n}），請先移除一個再選',
      taskInstructionsTitle: '操作指引',
      guidelineExternalImage: '在新分頁開啟圖片',
      guidelineFileBroken: '無法開啟「{name}」。標記可以照常進行。',
      wsSubmitSuccess: '標記已送出',
      reviewSubmitLabel: '送出審核',
      reviewApproveLabel: '通過',
      reviewModifyLabel: '修正',
      reviewBypassLabel: window.LabelSuiteSharedSidebar.BYPASS_WORDING.zh.decision,
      wsReviewSubmitSuccess: '審核已送出',
      reviewNoAnswer: '（無）',
      reviewNoItem: '不標這一項',
      reviewOriginalAnswerBypass: window.LabelSuiteSharedSidebar.BYPASS_WORDING.zh.answer,
      reviewNote: '通過：該項直接定稿，正式標記中即成為最終答案。修正：你的修正不會立即生效，該項進入爭議池待仲裁。無法裁決：同樣進入爭議池，仲裁者採用審核員側即定案為無法判定。試標與正式標記皆不會將樣本送回給標記員重做。',
      reviewNoteDryRunExtra: '試標的定稿只彙總一致性與被修改率，不產生最終答案。',
      reviewNoteTriggerLabel: '審核決策說明',
      reviewSubmitConsequencePending: '尚未選擇決策',
      reviewSubmitConsequenceDisputed: '送出後進入爭議池，待仲裁定案',
      reviewSubmitConsequenceFinalized: '送出後即定稿，成為最終答案',
      reviewSubmitConsequenceFinalizedDryRunSuffix: '（試標不產生最終答案，僅計入一致性統計）',
      reviewReasonLabel: '理由（選填）',
      reviewReasonPlaceholder: '請說明理由',
      reviewReasonVisible: '這一回合結束後，標記員看得到你的姓名和這段理由。請不要寫出其他標記員的答案。',
      reviewReasonLimit: '已達字數上限 500 字',
      reviewDraftNotSaved: '剛才的決策沒有存下來，重新整理會不見。',
      reviewDraftNewer: '這個單位在其他分頁已有較新的決策，這次沒有存下來。請重新載入。',
      toastReviewAnswerChanged: '標記員改過答案，有 {n} 項決策要重新做。',
      reviewCloseTitle: '放棄還沒存下來的審核內容？',
      reviewCloseDesc: '還沒存下來的有 {n} 個審核單位：{list}。關閉後這些內容就沒了。',
      exceptionCloseDesc: '還沒存下來的有 {n} 項例外：{list}。關閉後這些內容就沒了。',
      reviewCloseMore: ' 等',
      reviewCloseCancel: '取消',
      reviewCloseDiscard: '放棄變更',
      deletedAnnotator: '已刪除的使用者',
      guideForAnnotators: '提供給標記員',
      guideForReviewers: '提供給審核員',
      toastAnswerRequired: '以下輸出類型選了「修正」但修正後答案為空，請填寫答案：{list}',
      reviewCorrectionTitle: '直接修正（審核員修正後答案）',
      toastSelectDecision: '請完成以下輸出類型的審核決策：{list}',
      toastReviewCorrectionReset: '偵測到直接修正的內容因重新整理而遺失，對應的審核決策已重置，請重新確認後再送出',
      toastResolveDivergent: '請先裁定所有分歧項目',
      arbitrationTitle: '爭議仲裁',
      arbitrationNote: '此審核單位已進入爭議池。請逐項裁定採用 A（標記員）、B（審核員）或兩者皆非；仲裁不重新標記，僅逐爭議項選定定稿值。',
      arbitrationAgreedTitle: '標記內容（唯讀）',
      arbitrationSubmitLabel: '送出仲裁',
      toastArbitrationIncomplete: '請完成所有爭議項目的裁定',
      wsArbitrationSubmitSuccess: '仲裁已送出',
      arbitrationRuledNote: '這個單位已經裁定，還有 {n} 項等專案負責人處置。',
      arbitrationAwaitingLeader: '兩者皆非，等專案負責人處置',
      arbitrationTakenByOther: '這個單位已經有人裁定，這次沒有送出。',
      arbitrationReviewChanged: '審核員剛才改了審核，這次沒有送出。請重新載入，看過新的審核再裁定。',
      rulingConflict: '這幾項合起來不符合作答規則：{reason}。請改選其中一項。',
      rulingConflictOverlap: '選的範圍互相重疊',
      rulingConflictTooMany: '選的標籤超過最多可選數量（{n}）',
      arbitrationChoiceA: 'A · 標記員：{value}',
      arbitrationChoiceB: 'B · 審核員：{value}',
      arbitrationChoiceReject: '兩者皆非',
      arbitrationReviewerReason: '審核員理由：{reason}',
      reviewFrozenByVote: '這個單位已有仲裁票，無法再修改你的審核。',
      historyActionOverridden: '已覆寫',
      historyActionGoldConfirmed: '已確認標準答案',
      historyActionGoldReopened: '重新開放標準答案',
      unitCtxRunDry: '試標',
      unitCtxRunDryRound: '試標 R{round}',
      unitCtxRunOfficial: '正式標記',
      crumbWorkAreaReviewer: '審核作業',
      crumbWorkAreaAnnotator: '標記作業',
      crumbWorkAreaProjectLeader: '例外處置',
      crumbTaskTpl: '{name}（{run}）',
      crumbUnitTpl: '審核單位 {sample} · {annotator}',
      crumbExceptionUnitTpl: '例外項目 {sample} · {annotator}',
      crumbSamplePosTpl: '樣本 {i} / {n}',
      wsSampleGroupCount: '{n} 位標記員',
      wsSampleGroupAria: '樣本 {sample}，{n} 位標記員',
      wsSampleUnitAria: '樣本 {sample}，標記員 {annotator}，{state}',
      unitStatePending: '待審',
      unitStateDisputed: '爭議中',
      unitStateFinalized: '已定稿',
      unitStateNone: '尚無已送出的標記',
      reviewEmptyUnitNote: '此標記員尚未送出此樣本，暫無可審核的內容。',
      reviewOffRosterNote: '你已不在本任務的審核員名冊中，可檢視自己審核過的內容與歷程，但無法再送出審核決策。',
      reviewNotAssignedNote: '這個審核單位未指派給你，可檢視內容但無法送出審核決策。',
      reviewOffRosterTitle: '無法送出審核決策',
      reviewNotAssignedTitle: '無法送出審核決策',
      reviewAnnotatedNote: '你標記過這個單位，不能仲裁。',
      reviewEmptyUnitTitle: '暫無可審核內容',
      reviewFinalizedTitle: '審核已定稿',
      reviewFinalizedNote: '此審核單位已定稿，結果為唯讀。',
      reviewFinalizedRemaining: '本任務你還有 {n} 個可處理的審核單位。',
      reviewFinalizedBackToList: '回到審核清單',
      reviewSubmittedTitle: '你已送出此單位的審核決策',
      reviewSubmittedNote: '你的審核有修正、無法裁決或改過答案的項目，這個單位已進入爭議中。以下是你送出的決策與修正內容，唯讀顯示。',
      reviewSubmittedDecisionLabel: '你的審核決策',
      reviewSubmittedValueLabel: '修正值',
      reviewEditMyDecisionBtn: '修改我的審核',
      reviewCancelEditBtn: '取消，維持原決策',
      finalizedOriginalLabel: '標記員原答案',
      finalizedResultLabel: '最終結果',
      finalizedBasisLabel: '定稿依據',
      conflictTraceLabel: '衝突歷程',
      traceAnnotator: '標記 A',
      traceReviewer: '審核 B（{decision}）',
      traceArbiter: '仲裁 {choice}',
      traceLeader: '負責人裁定 {choice}',
      traceException: '例外收尾（{action}）',
      finalizedBasisArbitrationAnnotator: '仲裁採用標記員答案',
      finalizedBasisArbitrationReviewer: '仲裁採用審核員答案',
      finalizedBasisLeaderAnnotator: '負責人裁定採用標記員答案（{why}）',
      finalizedBasisLeaderReviewer: '負責人裁定採用審核員答案（{why}）',
      leaderWhyNoArbiter: '無指定仲裁者',
      leaderWhyAllInvolved: '仲裁者都標記過或審過這個單位',
      finalizedBasisExceptionAnnotator: '例外池採用標記員答案',
      finalizedBasisExceptionReviewer: '例外池採用審核員答案',
      finalizedBasisExceptionCustom: '例外池採用自訂答案',
      exceptionActionAdoptAnnotator: '採用標記員答案',
      exceptionActionAdoptReviewer: '採用審核員答案',
      exceptionActionCustomAnswer: '自訂答案',
      exceptionActionExcludeFromDataset: '排除於資料集',
      wsExceptionPoolTitle: '例外池收尾',
      wsExceptionPoolNote: '裁定為兩者皆非的爭議項，由專案負責人逐項決定最終處置。',
      exceptionPoolContextTpl: '標記員：{a} · 審核員：{b}',
      exceptionPoolReasonPlaceholder: '處置理由（選填）',
      exceptionPoolConfirmLabel: '確認處置',
      exceptionPoolOriginTpl: '仲裁者：{arbiter} · 兩者皆非理由：{reason}',
      exceptionPoolOriginLeaderTpl: '負責人裁定（無指定仲裁者） · 兩者皆非理由：{reason}',
      exceptionPoolOriginAllReviewedTpl: '負責人裁定（仲裁者都標記過或審過這個單位） · 兩者皆非理由：{reason}',
      customAnswerScope: '這個答案會取代「{output}」的整份答案。',
      customAnswerScopeOthers: '這個答案會取代「{output}」的整份答案，並一併收尾同一個審核單位的另外 {n} 項：{list}',
      customAnswerScopeSettled: '已經定案的 {m} 項也會被取代：{list}',
      customAnswerBlocked: '這個單位的「{output}」已經有項目排除於資料集，不能再用自訂答案取代整份答案。',
      exceptionPoolChanged: '這個審核單位的處置在你開啟之後有變動，這次沒有存入。請重新載入後再處置。',
      exceptionEntitiesChanged: '用到的實體在你開啟之後有變動，這次沒有存入。清單已經更新，請看過再確認一次。',
      reasonNotProvided: '未填寫理由',
    exceptionPoolNoSelectionLabel: '尚未選擇最終處置',
      exceptionPoolSummaryTpl: '已選擇：{action}',
      exceptionPoolSummaryWithValueTpl: '已選擇：{action}，定稿值：{value}',
      exceptionQueueTitle: '最終例外池',
      exceptionQueueProgressText: '待處置例外 {total} 項',
      wsExceptionPoolResolveSuccess: '已完成處置',
      wsHistoryRoleProjectLeader: '專案負責人',
      unitStateDisputedNote: '未定稿，待仲裁',
      unitStateRuledNote: '未定稿，待專案負責人處置',
      trackAria: '審核單位狀態',
      trackMarker: '目前：',
      trackBranchSame: '審核通過',
      trackBranchDiffering: '修正或無法裁決',
      trackBranchArbitrated: '仲裁後',
      trackBranchLeader: '負責人裁定後',
      flowDrawerOpen: '流程與目前狀態',
      flowDrawerTitle: '流程與目前狀態',
      flowDrawerCloseAria: '關閉流程與目前狀態',
      flowDrawerDescription: '顯示此審核單位目前所在階段與可能路線',
      flowRoutePending: '此單位目前待審，尚未決定後續路線。',
      flowRouteSameFinalized: '此單位經由「審核通過」直接定稿。',
      flowRouteDifferingDisputed: '此單位經由「修正或無法裁決」進入爭議，等待仲裁或例外池處置。',
      flowRouteDifferingArbitrated: '此單位經由「修正或無法裁決」進入爭議，仲裁後定稿。',
      flowRouteDifferingLeader: '此單位經由「修正或無法裁決」進入爭議，專案負責人裁定後定稿。',
      flowRouteRevised: '此單位經由「修正或無法裁決」進入爭議，審核員改判為全部通過後定稿。',
      flowRouteDifferingException: '此單位經由「修正或無法裁決」進入爭議，例外池收尾後定稿。',
      unitStateFinalizedNote: '已鎖定',
      unitStateAria: '審核單位狀態：{state}',
      unitStateAriaFinalized: '審核單位狀態：{state}，內容已鎖定',
      reviewOriginalAnswerLabel: '標記員原答案：',
      reviewCorrectedAnswerLabel: '審核員修正後答案：',
      toastReviewDecisionResetOnEdit: '直接修正的值已變更，對應的審核決策已重置，請重新確認後再送出',
      annotatorFinalizedNoticeTitle: '此標記結果已定稿',
      annotatorFinalizedNoticeDesc: '作答內容已鎖定，無法再修改或送出。如有問題請聯絡專案負責人。',
      annotatorFinalizedToast: '此標記結果已定稿，無法再修改或送出',
      wsAutosaveFinalized: '已定稿，不再自動儲存',
      annotatorUnderReviewNoticeTitle: '此標記已進入審核',
      annotatorUnderReviewNoticeDesc: '審核員已開始處理這筆作答，內容已鎖定，無法再修改或送出。',
      annotatorUnderReviewToast: '此標記已進入審核，無法再修改或送出',
      wsAutosaveUnderReview: '審核中，不再自動儲存',
      annotatorLockNotStored: '{refused}。剛才的內容沒有存入。',
      wsRoundClosed: '這一回合已經結束，不能再修改或送出。',
      wsAnswerChosen: '已選取',
      wsExceptionSampleGroupAria: '樣本 {sample}，{n} 項待處置例外',
      wsExceptionSampleGroupCount: '{n} 項例外',
      wsExceptionQueueItemAria: '標記員 {annotator}，{output}，{status}',
      wsExceptionQueueStatusPending: '待處置',
    },
    en: {
      sampleListTitle: 'Samples',
      submitLabel: 'Submit',
      saveLabel: 'Save draft',
      wsSaveSuccess: 'Saved',
      bypassReasonRequired: 'Give a reason for marking this undecidable',
      bypassReasonHelper: 'This reason is written into the history on submit, visible to the reviewer.',
      bypassReasonLabel: 'Reason for marking this undecidable',
      wsAlreadySubmitted: 'This item has been submitted. To change it, edit your answer and press “Submit” again.',
      bypassLinked: 'Relation identification is marked undecidable too and shares the reason given for entity recognition.',
      bypassLinkedCleared: 'Relation identification is marked undecidable too and shares the reason given for entity recognition. The {n} triples you built were cleared.',
      wsVersionConflict: 'This item has a newer save from another tab, so nothing was saved this time. Reload, compare, and merge your changes by hand.',
      toastBypassReasonRequired: 'Please give a reason for marking the following output types undecidable: {list}',
      arbitrationReasonPlaceholder: 'Reason for this decision (optional)',
      wsPrevBtnLabel: 'Previous',
      wsNextBtnLabel: 'Next',
      wsProgressText: '{done} / {total} submitted',
      wsProgressTextReview: 'My review submissions {done} / {total} review units',
      wsAutosaveInitial: 'Not saved yet',
      wsAutosaveDirty: 'Unsaved changes',
      wsAutosaveSavedAt: 'Last saved at {time}',
      wsTabGuideline: 'Guidelines & Files',
      wsTabHistory: 'Activity log',
      wsStatusSubmitted: 'Submitted',
      wsStatusSaved: 'Saved',
      wsStatusPending: 'Pending',
      wsHistoryEmpty: 'This item has no activity yet',
      wsHistoryAdoptAnnotator: '{item}: adopted the annotator answer',
      wsHistoryAdoptReviewer: '{item}: adopted the reviewer answer',
      wsHistoryNeither: 'Neither side adopted, moved to the final exception pool',
      wsHistoryLeadTimeUnknown: 'Unknown',
      wsHistoryRoleAnnotator: 'Annotator',
      wsHistoryRoleReviewer: 'Reviewer',
      wsHistoryRoleArbiter: 'Arbiter',
      wsHistoryReasonLabel: 'Reason: ',
      wsHistoryLeadTimeLabel: 'Time spent: ',
      wsHistoryDiffAdded: 'Added',
      wsHistoryDiffRemoved: 'Removed',
      wsHistoryDiffBoundary: 'Boundary',
      guidelineModalTitle: 'Please read the task guideline first',
      guidelineModalConfirm: "I've read it, start annotating",
      guidelineModalBack: 'Back to annotation list',
      guidelineSummaryTitle: 'Task Guideline',
      guidelineFileActionPreview: 'Preview',
      mobileDrawerTitle: 'Guidelines & Files',
      guidelineCollapse: 'Collapse guidelines',
      guidelineExpand: 'Expand guidelines',
      guidelineImageModalCloseAria: 'Close image preview',
      guidelinePdfModalCloseAria: 'Close PDF preview',
      guidelineMdModalCloseAria: 'Close Markdown preview',
      wsSubmitIncomplete: 'Please answer every output before submitting',
      wsOutputIncomplete: 'Answer this item before submitting',
      wsTaskIncomplete: 'The task settings are incomplete. There is nothing to answer, so you cannot submit for now. Contact the project leader.',
      wsPairFieldMissing: 'This item has no content in “{field}”, so it cannot be submitted. Tell the project leader.',
      wsScoreUnscored: 'Not scored yet',
      wsScorePrefillInvalid: 'The prefilled score {v} is not within {min}–{max}. Score it again.',
      wsSpanOutOfText: 'Item {i} “{label}” falls outside the text. Delete it and mark it again.',
      wsSpanOutOfSegment: 'Item {i} “{label}” falls outside the text of “{segment}”. Delete it and mark it again.',
      wsSpanUnknownSegment: 'Item {i} “{label}” refers to a text that does not exist. Delete it and mark it again.',
      wsSpanOverlap: 'The new selection overlaps existing marks: {list}. Select again.',
      wsPrefillOutOfText: 'Pre-annotation ({s}–{e}) falls outside the text and was not loaded.',
      wsPrefillOutOfTextInItem: 'Pre-annotation ({s}–{e}) in "{name}" falls outside the text and was not loaded.',
      wsPrefillMismatch: 'Pre-annotations that do not match the task settings and were not loaded: {n}',
      wsNoEntities: 'This item has no entities to connect. Select "Unable to determine (Bypass)".',
      wsTripleDuplicate: 'This triple is already in the list', wsEntityCascade: 'Triples deleted because they used it: {n}', wsKeyboardHelp: 'Move with the arrow keys, hold Shift to select, press Enter to finish or Esc to cancel.',
      wsPrefillOverlap: 'Pre-annotation ({s}–{e}) overlaps an earlier one and was not loaded.',
      wsPrefillBadRange: 'Pre-annotation offset ({s}, {e}) falls outside the text and was skipped.',
      wsPrefillBadRangeInItem: 'Pre-annotation offset ({s}, {e}) in "{name}" falls outside the text and was skipped.',
      wsPrefillMissingSegment: 'Pre-annotation offset ({s}, {e}) does not say which text it belongs to and was skipped.',
      wsPrefillUnknownSegment: 'Pre-annotation offset ({s}, {e}) refers to a text that does not exist and was skipped.',
      wsTextLimit: 'You have reached the {max}-character limit',
      wsMultiLabelLimit: 'You have selected the maximum of {n}. Remove one before adding another.',
      taskInstructionsTitle: 'Instructions',
      guidelineExternalImage: 'Open image in a new tab',
      guidelineFileBroken: 'Cannot open “{name}”. You can keep annotating.',
      wsSubmitSuccess: 'Submitted',
      reviewSubmitLabel: 'Submit review',
      reviewApproveLabel: 'Approve',
      reviewModifyLabel: 'Modify',
      reviewBypassLabel: window.LabelSuiteSharedSidebar.BYPASS_WORDING.en.decision,
      wsReviewSubmitSuccess: 'Review submitted',
      reviewNoAnswer: '(none)',
      reviewNoItem: "Don't mark this item",
      reviewOriginalAnswerBypass: window.LabelSuiteSharedSidebar.BYPASS_WORDING.en.answer,
      reviewNote: 'Approve: the item is finalized as it stands, and in an official run that value becomes the final answer. Modify: your correction does not take effect immediately; the item enters the dispute pool for arbitration. Cannot adjudicate: the item also enters the dispute pool, and an arbiter adopting the reviewer side settles it as undecidable. Neither a dry run nor an official run sends the sample back to the annotator to redo it.',
      reviewNoteDryRunExtra: ' A dry-run finalization produces no final answer; it only aggregates agreement and the modification rate.',
      reviewNoteTriggerLabel: 'Review decision guidance',
      reviewSubmitConsequencePending: 'No decision selected yet',
      reviewSubmitConsequenceDisputed: 'Submitting sends this item to the dispute pool for arbitration',
      reviewSubmitConsequenceFinalized: 'Submitting finalizes this item as the final answer',
      reviewSubmitConsequenceFinalizedDryRunSuffix: ' (a dry run produces no final answer -- it only counts toward agreement statistics)',
      reviewReasonLabel: 'Reason (optional)',
      reviewReasonPlaceholder: 'Explain the reason',
      reviewReasonVisible: "After this round ends, the annotator can see your name and this reason. Please don't mention other annotators' answers.",
      reviewReasonLimit: 'You have reached the 500-character limit',
      reviewDraftNotSaved: "Your last decision wasn't saved and will be lost if you reload.",
      reviewDraftNewer: 'This unit has newer decisions from another tab, so nothing was saved this time. Please reload.',
      toastReviewAnswerChanged: 'The annotator has changed this answer. Decisions to redo: {n}',
      reviewCloseTitle: 'Discard unsaved review changes?',
      reviewCloseDesc: 'Review units with unsaved changes: {n} ({list}). These changes will be lost if you close this tab.',
      exceptionCloseDesc: 'Exceptions with unsaved changes: {n} ({list}). These changes will be lost if you close this tab.',
      reviewCloseMore: ' and more',
      reviewCloseCancel: 'Cancel',
      reviewCloseDiscard: 'Discard changes',
      deletedAnnotator: 'Deleted user',
      guideForAnnotators: 'For annotators',
      guideForReviewers: 'For reviewers',
      toastAnswerRequired: 'The following output types are marked Modify but the corrected answer is empty: {list}',
      reviewCorrectionTitle: "Direct correction (reviewer's corrected answer)",
      toastSelectDecision: 'Please decide on the following output types before submitting: {list}',
      toastReviewCorrectionReset: 'The direct correction was lost on reload, so the matching review decision was reset -- please re-confirm before submitting',
      toastResolveDivergent: 'Please resolve every divergent item first',
      arbitrationTitle: 'Dispute arbitration',
      arbitrationNote: 'This review unit is in the dispute pool. Decide each item as A (annotator), B (reviewer), or neither; arbitration does not re-annotate, it only settles a final value per disputed item.',
      arbitrationAgreedTitle: 'Annotation (read-only)',
      arbitrationSubmitLabel: 'Submit arbitration',
      toastArbitrationIncomplete: 'Please decide every dispute item first',
      wsArbitrationSubmitSuccess: 'Arbitration submitted',
      arbitrationRuledNote: 'This unit has been ruled on. Items awaiting the project leader: {n}.',
      arbitrationAwaitingLeader: 'Neither, awaiting the project leader',
      arbitrationTakenByOther: 'Someone has already ruled on this unit, so your ruling was not submitted.',
      arbitrationReviewChanged: 'The reviewer has just changed this review, so your ruling was not submitted. Reload and read it before you decide.',
      rulingConflict: "These choices don't work together: {reason}. Change one of them.",
      rulingConflictOverlap: 'the selected ranges overlap',
      rulingConflictTooMany: 'more than {n} labels are selected',
      arbitrationChoiceA: 'A · Annotator: {value}',
      arbitrationChoiceB: 'B · Reviewer: {value}',
      arbitrationChoiceReject: 'Neither (reject both)',
      arbitrationReviewerReason: "Reviewer's reason: {reason}",
      reviewFrozenByVote: 'This unit already has an arbitration vote, so you can no longer change your review.',
      historyActionOverridden: 'Overridden',
      historyActionGoldConfirmed: 'Gold confirmed',
      historyActionGoldReopened: 'Gold reopened',
      unitCtxRunDry: 'Dry Run',
      unitCtxRunDryRound: 'Dry Run R{round}',
      unitCtxRunOfficial: 'Official Run',
      crumbWorkAreaReviewer: 'Review',
      crumbWorkAreaAnnotator: 'Annotate',
      crumbWorkAreaProjectLeader: 'Exception Disposition',
      crumbTaskTpl: '{name} ({run})',
      crumbUnitTpl: 'Review unit {sample} · {annotator}',
      crumbExceptionUnitTpl: 'Exception item {sample} · {annotator}',
      crumbSamplePosTpl: 'Sample {i} of {n}',
      wsSampleGroupCount: '{n} annotators',
      wsSampleGroupAria: 'Sample {sample}, {n} annotators',
      wsSampleUnitAria: 'Sample {sample}, annotator {annotator}, {state}',
      unitStatePending: 'Pending review',
      unitStateDisputed: 'Disputed',
      unitStateFinalized: 'Finalized',
      unitStateNone: 'No submission yet',
      reviewEmptyUnitNote: 'This annotator has not submitted this sample yet; there is nothing to review.',
      reviewOffRosterNote: 'You are no longer on this task\'s reviewer roster. You can still view the units and history you reviewed, but you can no longer submit review decisions.',
      reviewNotAssignedNote: 'This review unit is not assigned to you. You can view its content, but you cannot submit a review decision.',
      reviewOffRosterTitle: 'Cannot submit review',
      reviewNotAssignedTitle: 'Cannot submit review',
      reviewAnnotatedNote: 'You annotated this unit, so you cannot arbitrate it.',
      reviewEmptyUnitTitle: 'Nothing to review yet',
      reviewFinalizedTitle: 'Review finalized',
      reviewFinalizedNote: 'This review unit is finalized; results are read-only.',
      reviewFinalizedRemaining: 'You have {n} actionable review units left on this task.',
      reviewFinalizedBackToList: 'Back to review list',
      reviewSubmittedTitle: 'You already submitted a decision on this unit',
      reviewSubmittedNote: 'Your review has items that were modified, could not be adjudicated, or changed, so this unit is now disputed. The decisions and corrections below are what you submitted, shown read-only.',
      reviewSubmittedDecisionLabel: 'Your decision',
      reviewSubmittedValueLabel: 'Corrected value',
      reviewEditMyDecisionBtn: 'Edit my decision',
      reviewCancelEditBtn: 'Cancel, keep original decision',
      finalizedOriginalLabel: 'Annotator original',
      finalizedResultLabel: 'Final result',
      finalizedBasisLabel: 'Finalization basis',
      conflictTraceLabel: 'Conflict history',
      traceAnnotator: 'Annotated A',
      traceReviewer: 'Reviewed B ({decision})',
      traceArbiter: 'Arbitrated {choice}',
      traceLeader: 'Leader adjudication {choice}',
      traceException: 'Exception settled ({action})',
      finalizedBasisArbitrationAnnotator: 'Arbitration adopted the annotator answer',
      finalizedBasisArbitrationReviewer: 'Arbitration adopted the reviewer answer',
      finalizedBasisLeaderAnnotator: 'Leader adjudication adopted the annotator answer ({why})',
      finalizedBasisLeaderReviewer: 'Leader adjudication adopted the reviewer answer ({why})',
      leaderWhyNoArbiter: 'no arbiter designated',
      leaderWhyAllInvolved: 'every arbiter annotated or reviewed this unit',
      finalizedBasisExceptionAnnotator: 'Exception pool adopted the annotator answer',
      finalizedBasisExceptionReviewer: 'Exception pool adopted the reviewer answer',
      finalizedBasisExceptionCustom: 'Exception pool adopted a custom answer',
      exceptionActionAdoptAnnotator: 'Adopt annotator answer',
      exceptionActionAdoptReviewer: 'Adopt reviewer answer',
      exceptionActionCustomAnswer: 'Custom answer',
      exceptionActionExcludeFromDataset: 'Exclude from dataset',
      wsExceptionPoolTitle: 'Exception pool disposition',
      wsExceptionPoolNote: 'Disputed items ruled "Neither", decided one at a time by a project leader.',
      exceptionPoolContextTpl: 'Annotator: {a} · Reviewer: {b}',
      exceptionPoolReasonPlaceholder: 'Reason for this disposition (optional)',
      exceptionPoolConfirmLabel: 'Confirm disposition',
      exceptionPoolOriginTpl: 'Arbiter: {arbiter} · Rejected because: {reason}',
      exceptionPoolOriginLeaderTpl: 'Leader adjudication (no arbiter designated) · Rejected because: {reason}',
      exceptionPoolOriginAllReviewedTpl: 'Leader adjudication (every arbiter annotated or reviewed this unit) · Rejected because: {reason}',
      customAnswerScope: 'This answer replaces the whole {output} answer.',
      customAnswerScopeOthers: 'This answer replaces the whole {output} answer and also settles {n} other items of this review unit: {list}',
      customAnswerScopeSettled: '{m} items already settled will also be replaced: {list}',
      customAnswerBlocked: 'An item of this {output} answer is already excluded from the dataset, so a custom answer cannot replace the whole answer.',
      exceptionPoolChanged: 'Something in this review unit changed after you opened it, so nothing was saved. Reload and decide again.',
      exceptionEntitiesChanged: 'The entities used here changed after you opened this, so nothing was saved. The list is up to date now; check it and confirm again.',
      reasonNotProvided: 'No reason given',
    exceptionPoolNoSelectionLabel: 'No final disposition selected yet',
      exceptionPoolSummaryTpl: 'Selected: {action}',
      exceptionPoolSummaryWithValueTpl: 'Selected: {action} · Final value: {value}',
      exceptionQueueTitle: 'Final exception pool',
      exceptionQueueProgressText: '{total} exceptions awaiting disposition',
      wsExceptionPoolResolveSuccess: 'Disposition recorded',
      wsHistoryRoleProjectLeader: 'Project leader',
      unitStateDisputedNote: 'not finalized, awaiting arbitration',
      unitStateRuledNote: 'not finalized, awaiting the project leader',
      trackAria: 'Review unit status',
      trackMarker: 'Now:',
      trackBranchSame: 'Review approved',
      trackBranchDiffering: 'Modified or cannot adjudicate',
      trackBranchArbitrated: 'After arbitration',
      trackBranchLeader: 'After leader ruling',
      flowDrawerOpen: 'Flow & current status',
      flowDrawerTitle: 'Flow & current status',
      flowDrawerCloseAria: 'Close flow and current status',
      flowDrawerDescription: 'Shows this review unit’s current stage and possible routes.',
      flowRoutePending: 'This unit is pending review; its next route has not been determined.',
      flowRouteSameFinalized: 'This unit was finalized directly through “Review approved”.',
      flowRouteDifferingDisputed: 'This unit entered a dispute through “Modified or cannot adjudicate” and is awaiting arbitration or exception-pool disposition.',
      flowRouteDifferingArbitrated: 'This unit entered a dispute through “Modified or cannot adjudicate” and was finalized after arbitration.',
      flowRouteDifferingLeader: 'This unit entered a dispute through “Modified or cannot adjudicate” and was finalized after the project leader ruled on it.',
      flowRouteRevised: 'This unit entered a dispute through “Modified or cannot adjudicate” and was finalized after the reviewer changed it to approve everything.',
      flowRouteDifferingException: 'This unit entered a dispute through “Modified or cannot adjudicate” and was finalized through exception-pool disposition.',
      unitStateFinalizedNote: 'locked',
      unitStateAria: 'Review unit status: {state}',
      unitStateAriaFinalized: 'Review unit status: {state}, locked',
      wsExceptionSampleGroupAria: 'Sample {sample}, {n} pending exceptions',
      wsExceptionSampleGroupCount: '{n} exceptions',
      wsExceptionQueueItemAria: 'Annotator {annotator}, {output}, {status}',
      wsExceptionQueueStatusPending: 'Awaiting disposition',
      reviewOriginalAnswerLabel: "Annotator's original answer: ",
      reviewCorrectedAnswerLabel: "Reviewer's corrected answer: ",
      toastReviewDecisionResetOnEdit: 'The direct correction changed, so the matching review decision was reset -- please re-confirm before submitting',
      annotatorFinalizedNoticeTitle: 'This annotation is finalized',
      annotatorFinalizedNoticeDesc: 'Answers are locked and can no longer be edited or submitted. Contact the project leader if you have a question.',
      annotatorFinalizedToast: 'This annotation is finalized and can no longer be edited or submitted.',
      wsAutosaveFinalized: 'Finalized — autosave stopped.',
      annotatorUnderReviewNoticeTitle: 'This annotation is under review',
      annotatorUnderReviewNoticeDesc: 'A reviewer has started working on this answer. The content is locked and can no longer be edited or submitted.',
      annotatorUnderReviewToast: 'This annotation is under review and can no longer be edited or submitted.',
      wsAutosaveUnderReview: 'Under review — autosave stopped.',
      annotatorLockNotStored: '{refused} Your latest input was not saved.',
      wsRoundClosed: 'This round has ended. You can no longer change or submit this item.',
      wsAnswerChosen: 'Selected',
    },
  };
  if (window.TASK_CONFIG_I18N) {
    Object.assign(I18N.zh, window.TASK_CONFIG_I18N.zh);
    Object.assign(I18N.en, window.TASK_CONFIG_I18N.en);
  }

  /* ── shared engine state (see task-config.engine.js header comment for
     the full list of fields the engine reads) ────────────────────── */
  var state = {
    lang: 'zh',
    selectedOutputTypes: [],
    outputConfigs: {},
    previewState: {},
    previewEntities: [],
    previewTriples: [],
    /* 沒有帶入的預標記（annotation-workspace.spans.js 填），依輸出類型分開記。 */
    prefillErrors: {},
    /* 預填和任務設定不符、沒有帶入的個數，依輸出類型分開記（同上）。 */
    prefillMismatch: {},
    /* 宣告的預填欄位裡，整份資料集有一筆以上沒有值的那幾欄。 */
    incompletePrefillColumns: {},
    previewBypass: {},
    /* issue singyichen/label-suite#1082 (AC-2.29/FR-089 v10.0.0): per-outKey Bypass reason text,
       keyed the same way as previewBypass but kept as a separate map -- the
       engine (task-config.engine.js) owns previewBypass's reset sites and
       is never touched by this change, so the reason text must not live
       inside that object. */
    bypassReasons: {},
    /* 勾選實體辨識的「無法判定」時一併清掉的三元組筆數，只供說明那一行使用。 */
    linkedClearedTriples: 0,
    relDraft: { e1: null, rel: null, e2: null },
    /* 剛被擋下的重複三元組：'add' 或清單裡的第幾列，只供焦點放回去使用。 */
    relRefusedAt: null,
    activeEntityType: null,
    previewInited: false,
    datasetParsedColumns: [],
    datasetFieldProfile: {},
    datasetRawFirstRow: {},
    datasetPreviewRawRows: [],
    datasetParsedRows: [],
    datasetColumnUniqueValues: {},
    datasetTotalRecords: 0,
    fieldRoleMap: {},
    columnOutputTypeMap: {},
    itemPairLabels: null,
    taskInputTypes: ['single_item'],
    codeDraftDirty: false,
    _datasetRoots: [],
    datasetFiles: [],
    datasetRecordPath: '$',
  };

  /* ── required engine host globals ────────────────────────────────
     (task-config.engine.js header comment: state, t, el, setText,
     markDirty, revalidateCurrentStep, showFieldError, showToast, track,
     onChipSelectionChange, showTaxonomyDeleteModal/hideTaxonomyDeleteModal,
     getDatasetTotalEstimate).
     engine.js is a plain (non-module) top-level script: its functions close
     over the *true* global scope, not this IIFE's local scope, so every
     name on that contract must be attached to `window` explicitly -- a
     bare `var`/`function` declaration in here is invisible to it. */
  function t(key) {
    return (I18N[state.lang] || I18N.zh)[key] || key;
  }
  function el(id) {
    return document.getElementById(id);
  }
  function setText(id, value) {
    var node = document.getElementById(id);
    if (node) node.textContent = value;
  }
  function markDirty() {}
  function revalidateCurrentStep() {}
  function showFieldError() {}
  var toastTimer = null;
  /* Auto-dismiss per UXC-07: Error never auto-dismisses (manual close only). */
  var TOAST_DURATIONS = { success: 3000, info: 5000, warning: 8000, error: 0 };
  /* msg 可以是函式：不會自己消失的通知要跟著語言切換重寫。 */
  var toastText = null;
  /* traceId：錯誤帶有追蹤碼時，句子下方加全站共用的那一行（規格 07-01 Q26）。 */
  function showToast(msg, variant, traceId) {
    toastText = typeof msg === 'function' ? msg : null;
    var toast = document.getElementById('toast');
    var toastMsg = document.getElementById('toastMsg');
    if (!toast || !toastMsg) return;
    var v = TOAST_DURATIONS.hasOwnProperty(variant) ? variant : 'success';
    toast.className = 'toast toast-' + v + ' visible';
    toastMsg.textContent = (toastText ? toastText() : msg) || '';
    if (traceId) toastMsg.appendChild(window.LabelSuiteIssueReport.renderTraceLine(traceId));
    clearTimeout(toastTimer);
    if (TOAST_DURATIONS[v] > 0) {
      toastTimer = setTimeout(function () {
        toast.classList.remove('visible');
      }, TOAST_DURATIONS[v]);
    }
  }
  function hideToast() {
    var toast = document.getElementById('toast');
    if (toast) toast.classList.remove('visible');
    clearTimeout(toastTimer);
  }
  var toastCloseBtn = document.getElementById('toastClose');
  if (toastCloseBtn) toastCloseBtn.addEventListener('click', hideToast);
  function track() {}
  function onChipSelectionChange() {}
  function showTaxonomyDeleteModal(descendantCount, onConfirm) {
    if (typeof onConfirm === 'function') onConfirm();
  }
  function hideTaxonomyDeleteModal() {}
  function getDatasetTotalEstimate() {
    return currentProfile ? currentProfile.datasetRecords.length : 0;
  }

  window.state = state;
  window.t = t;
  window.el = el;
  window.setText = setText;
  window.markDirty = markDirty;
  window.revalidateCurrentStep = revalidateCurrentStep;
  window.showFieldError = showFieldError;
  window.showToast = showToast;
  window.renderMarkdown = renderMarkdown;
  window.track = track;
  window.onChipSelectionChange = onChipSelectionChange;
  window.showTaxonomyDeleteModal = showTaxonomyDeleteModal;
  window.hideTaxonomyDeleteModal = hideTaxonomyDeleteModal;
  window.getDatasetTotalEstimate = getDatasetTotalEstimate;

  /* ── testid-patch monkeypatch of renderOutputPreview ─────────────
     Captured BEFORE the override assignment below (var-hoisting of a
     later `function renderOutputPreview(){}` declaration in this same
     script would otherwise clobber the engine's original before this
     line runs -- using a plain assignment to a *new* name sidesteps
     that hoisting hazard entirely). */
  var originalRenderOutputPreview = renderOutputPreview;
  function patchedRenderOutputPreview(container, outKey) {
    container.setAttribute('data-testid', 'ws-output-panel-' + outKey);
    container.setAttribute('data-output-key', outKey);
    seedScores(outKey);
    /* 重繪會清掉區塊內容（含送出被擋時加的錯誤文字），錯誤態一併清掉，
       免得框線還在、aria-describedby 卻指向不存在的元素（UXC-05；#423, G-47）。 */
    container.removeAttribute('data-error');
    container.removeAttribute('aria-describedby');
    container.removeAttribute('tabindex');
    originalRenderOutputPreview(container, outKey);
    patchOutputPanel(outKey, container);
    /* relation_identification's bypass chip lives inside the unified
       entity+relation preview (patched separately by the
       renderAbsaUnifiedPreview monkeypatch below), not in this container. */
    if (outKey !== 'relation_identification') patchBypassChip(container, outKey);
    placePrefillMismatch();
  }
  renderOutputPreview = patchedRenderOutputPreview;

  /* ── card-regrouping monkeypatch of updateAnnotationPreview ──────
     The engine re-runs updateAnnotationPreview() from its own interaction
     handlers (chip clicks, taxonomy picks, ...), each time rebuilding
     #annotationPreview as flat siblings. The question-vs-annotation card
     split (spec 015 v2.3.0, 區塊 B) must therefore live on the patched
     function itself -- patching only renderWorkspace() would lose the
     cards on the first in-panel interaction. */
  var originalUpdateAnnotationPreview = updateAnnotationPreview;
  function patchedUpdateAnnotationPreview() {
    originalUpdateAnnotationPreview();
    if (!currentProfile || currentRole === 'reviewer') return;
    patchEvidenceAndInputContent();
    showFullQuestionText();
    renderEvidenceReferenceCard();
    patchItemPairLayout();
    wrapAnnotatorCards();
    orderOutputBlocks();
    placePrefillMismatch();
  }
  updateAnnotationPreview = patchedUpdateAnnotationPreview;

  /* 預填和任務設定不符的那一句（規格 04-02 §預填 第 15 條）：整筆只寫一次，接在錯誤清單後面；
     沒有錯誤清單時寫在題目下方，和錯誤清單同一個位置。局部重畫會清掉它，所以每次重畫都重放。 */
  function placePrefillMismatch() {
    var preview = document.getElementById('annotationPreview');
    var old = preview.querySelector('[data-testid="ws-prefill-mismatch"]');
    if (old) (old.tagName === 'P' && old.parentNode.children.length === 1 ? old.parentNode : old).remove();
    if (currentRole !== 'annotator') return;
    var count = state.selectedOutputTypes.reduce(function (sum, outKey) {
      return sum + (isOutputBypassed(outKey) ? 0 : state.prefillMismatch[outKey] || 0);
    }, 0);
    var source = preview.querySelector('.annotation-preview-pair, .ws-span-area, [data-testid="ws-input-content"]');
    if (!count || !source) return;
    var box = window.LabelSuiteWorkspaceSpans.alertBox('sequence-span-prefill-error', 'status', [
      t('wsPrefillMismatch').replace('{n}', count),
    ]);
    box.firstChild.setAttribute('data-testid', 'ws-prefill-mismatch');
    var list = preview.querySelector('[data-testid="sequence-span-prefill-error"]');
    if (list) list.appendChild(box.firstChild);
    else source.parentNode.insertBefore(box, source.nextSibling);
  }

  /* Regroup the engine's flat sibling output into two content-cards: the
     question block (evidence + input text) and the annotation block (all
     output-type panels). The boundary is found structurally -- the first
     .preview-unified wrap or ws-output-panel-* container, stepping back
     over the title/divider the engine renders immediately before it --
     never by task_id or output-type name (Generalization-First). */
  function wrapAnnotatorCards() {
    var preview = document.getElementById('annotationPreview');
    if (!preview || preview.children.length === 0) return;
    var first = preview.children[0];
    if (first.getAttribute && /^ws-(question|annotation)-card$/.test(first.getAttribute('data-testid') || '')) return;
    var children = Array.prototype.slice.call(preview.children);
    var boundary = children.length;
    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      var testid = (child.getAttribute && child.getAttribute('data-testid')) || '';
      if ((child.classList && child.classList.contains('preview-unified')) || /^ws-output-panel-/.test(testid)) {
        boundary = i;
        break;
      }
    }
    while (boundary > 0) {
      var prev = children[boundary - 1];
      var isTitleOrDivider =
        prev.classList &&
        (prev.classList.contains('annotation-preview-task-title') ||
          prev.classList.contains('annotation-preview-divider'));
      if (!isTitleOrDivider) break;
      boundary--;
    }
    var questionEls = children.slice(0, boundary);
    var outputEls = children.slice(boundary);
    if (questionEls.length > 0) {
      var questionCard = document.createElement('div');
      questionCard.className = 'content-card';
      questionCard.setAttribute('data-testid', 'ws-question-card');
      questionEls.forEach(function (node) { questionCard.appendChild(node); });
      preview.appendChild(questionCard);
    }
    if (outputEls.length > 0) {
      var annotationCard = document.createElement('div');
      annotationCard.className = 'content-card';
      annotationCard.setAttribute('data-testid', 'ws-annotation-card');
      outputEls.forEach(function (node) { annotationCard.appendChild(node); });
      preview.appendChild(annotationCard);
    }
  }

  /* 標記區塊照凍結清單的順序排（§作答區塊由任務設定驅動 第 1 條）。引擎依「自己會不會畫題目」
     重排，整合區塊一律在最前面；這裡依清單排回來，整合區塊算在它最前面的那一種。 */
  function orderOutputBlocks() {
    var card = document.querySelector('#annotationPreview [data-testid="ws-annotation-card"]');
    if (!card) return;
    var blocks = [];
    var nodes = [];
    Array.prototype.forEach.call(card.children, function (node) {
      nodes.push(node);
      var unified = node.classList.contains('preview-unified');
      if (!unified && !node.hasAttribute('data-output-key')) return;
      var keys = unified ? ['entity_recognition', 'relation_identification'] : [node.getAttribute('data-output-key')];
      blocks.push({
        nodes: nodes,
        position: Math.min.apply(null, keys.map(function (key) { return state.selectedOutputTypes.indexOf(key); })),
      });
      nodes = [];
    });
    blocks.sort(function (a, b) { return a.position - b.position; }).forEach(function (block, i) {
      block.nodes.filter(function (node) { return !node.classList.contains('annotation-preview-divider'); })[0].classList.toggle('ws-block-gap', i > 0); block.nodes.forEach(function (node) { card.appendChild(node); });
    });
  }

  /* 題目與背景參考全文呈現（Q30）：引擎的預覽會截到 300 或 500 字，對話最多列 20 則。 */
  function showFullQuestionText() {
    var preview = document.getElementById('annotationPreview');
    var record = state.datasetRawFirstRow || {};
    function fullText(value) {
      return value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
    }
    var evidence = preview.querySelectorAll('[data-testid="ws-evidence-card"] .annotation-preview-sample');
    getFieldsByRole('evidence').forEach(function (col, i) {
      if (evidence[i]) evidence[i].textContent = fullText(record[col]);
    });
    var question = preview.querySelector('[data-testid="free-text-input-content"]');
    if (question) {
      question.textContent = getDatasetPreviewText() || '';
      return;
    }
    var thread = preview.querySelector(':scope > [data-testid="dialogue-thread-preview"]');
    var inputValue = record[getFieldsByRole('input')[0]];
    if (thread) {
      thread.textContent = '';
      renderDialogueThread(thread, inputValue, state.dialogueFields, { noLimit: true });
      return;
    }
    var input = preview.querySelector(':scope > .annotation-preview-sample');
    if (input) input.textContent = fullText(inputValue);
  }

  function patchOutputPanel(outKey, container) {
    if (outKey === 'single_label') patchSingleLabelPanel(container);
    else if (outKey === 'single_dim') patchSingleDimPanel(container);
    else if (outKey === 'free_text') patchFreeTextPanel(container);
    else if (outKey === 'multi_label') patchMultiLabelPanel(container);
    else if (outKey === 'multi_dim') patchMultiDimPanel(container);
    else if (outKey === 'sequence_tagging') patchSequenceTaggingPanel(container);
    else if (outKey === 'entity_recognition') patchSpanOnlyPanel(container);
    /* relation_identification routes entirely through
       renderAbsaUnifiedPreview -- patched by its own monkeypatch. */
  }

  /* ── shared bypass-chip patching (all output types) ──────────────
     makeBypassChip()/appendBypassControl() (task-config.engine.js) always
     emit the same fixed bilingual label text, so it's found the same way
     for every output type -- no per-type lookup needed. Playwright's
     .check()/.uncheck() require a native checkbox/radio input OR an ARIA
     checkbox/radio/switch role with aria-checked; the engine's chip is a
     plain <button aria-pressed>, so role+aria-checked are added here,
     mirroring aria-pressed on every render (the chip is recreated fresh
     each render, so this must re-run every time, not just once). */
  var BYPASS_LABEL_ZH = window.LabelSuiteSharedSidebar.BYPASS_WORDING.zh.answer;
  var BYPASS_LABEL_EN = window.LabelSuiteSharedSidebar.BYPASS_WORDING.en.answer;
  function findBypassChip(container) {
    var buttons = container.querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) {
      /* Use substring match, not exact equality: makeBypassChip() prepends
         a "✓" glyph to the chip's own textContent once active/bypassed, so
         an exact-equality check would only match the chip on its very
         first (never-yet-bypassed) render and silently miss it afterward. */
      var text = buttons[i].textContent.trim();
      if (text.indexOf(BYPASS_LABEL_ZH) >= 0 || text.indexOf(BYPASS_LABEL_EN) >= 0) return buttons[i];
    }
    return null;
  }
  /* Native `.disabled` on every interactive descendant except the bypass
     chip itself (which must stay clickable so the annotator can un-bypass).
     The engine's own disableBypassedArea() only sets CSS opacity/
     pointerEvents, never the native `disabled` property Playwright's
     toBeDisabled() checks. */
  function applyBypassDisabledState(container, excludeEl) {
    var interactive = container.querySelectorAll('button, input, select, textarea');
    Array.prototype.forEach.call(interactive, function (node) {
      if (node === excludeEl) return;
      node.disabled = true;
    });
  }
  function patchBypassChip(container, outKey) {
    var chip = findBypassChip(container);
    if (!chip) return;
    chip.setAttribute('data-testid', 'ws-bypass-' + outKey);
    chip.setAttribute('role', 'checkbox');
    chip.setAttribute('aria-checked', chip.getAttribute('aria-pressed') === 'true' ? 'true' : 'false');
    /* The taxonomy selector dialog (multi_label) is absolutely positioned
       with z-index:40 and overlays whatever renders after it in the same
       container (the bypass control included) while open -- the same
       visual contract as task-new Step 2. Do NOT lift the bypass row above
       it: the engine's outside-click handler already closes the dialog on
       the first click outside the selector, so the control is reachable by
       simply dismissing the dialog first. */
    if (state.previewBypass[outKey]) applyBypassDisabledState(container, chip);
    patchBypassReasonGroup(chip, outKey);
  }

  /* ── Bypass reason field (issue singyichen/label-suite#1082, AC-2.29/FR-089 v10.0.0) ───────
     Each bypassed output type gets its own required reason field, docked
     as a sibling of its chip inside the SAME .preview-bypass-row -- called
     once per chip, so the ABSA unified preview's two-chips-in-one-row case
     (entity_recognition + relation_identification) gets two independent
     groups the same way a single-chip row gets one. The row is rebuilt
     from scratch by the chip's own click handler (makeBypassChip's
     refresh()), so this only needs to run on every render, never diff
     against a previous DOM. */
  var BYPASS_REASON_MAX_LENGTH = 500;
  /* 字數算法同 §自由文本：一個表情算一個字，不是兩個 UTF-16 單位。`next` 太長時只截掉剛放進 `before` 的
     那一段，前後原有的字都留著（和前端的 fitted() 相同）。 */
  function fitText(before, next, max) {
    var old = Array.from(before);
    var now = Array.from(next);
    if (now.length <= max) return next;
    var head = 0;
    while (head < old.length && old[head] === now[head]) head += 1;
    var tail = 0;
    while (tail < old.length - head && old[old.length - 1 - tail] === now[now.length - 1 - tail]) tail += 1;
    var put = now.slice(head, now.length - tail).slice(0, Math.max(0, max - head - tail));
    return now.slice(0, head).concat(put, now.slice(now.length - tail)).slice(0, max).join('');
  }
  function patchBypassReasonGroup(chip, outKey) {
    var row = chip.parentNode;
    if (!row) return;
    if (!state.previewBypass[outKey]) {
      /* Not bypassed (including just-unchecked): no field, and no stale
         text left to resurrect on a later re-check. */
      delete state.bypassReasons[outKey];
      return;
    }
    /* 審核員在修正區勾「無法判定」是在改答案，要說明就寫在決策的理由欄（規格 04-02 Q93，04-02-S211）。 */
    /* 專案負責人的自訂答案勾「無法判定」也不必另外寫理由（§最終例外池 第 12 條）。 */
    if (currentRole !== 'annotator') return;
    var group = document.createElement('div');
    group.className = 'ws-bypass-reason-group';

    var label = document.createElement('label');
    label.className = 'ws-bypass-reason-label';
    label.textContent = t('bypassReasonLabel');
    label.setAttribute('for', 'wsBypassReason-' + outKey);

    var input = document.createElement('textarea');
    input.rows = 2;
    input.id = 'wsBypassReason-' + outKey;
    input.className = 'input-textarea';
    input.setAttribute('data-testid', 'ws-bypass-reason-' + outKey);
    input.setAttribute('aria-describedby', input.id + '-helper ' + input.id + '-error');
    input.value = state.bypassReasons[outKey] || '';

    var error = document.createElement('div');
    error.className = 'ws-bypass-reason-error hidden';
    error.id = input.id + '-error';
    error.setAttribute('data-testid', 'ws-bypass-reason-error-' + outKey);
    error.textContent = t('bypassReasonRequired');

    var helper = document.createElement('div');
    helper.className = 'ws-bypass-reason-helper';
    helper.id = input.id + '-helper';
    helper.setAttribute('data-testid', 'ws-bypass-reason-helper-' + outKey);
    helper.textContent = t('bypassReasonHelper');

    var limit = document.createElement('div');
    limit.className = 'ws-bypass-reason-helper';
    limit.setAttribute('role', 'status');
    limit.setAttribute('data-testid', 'ws-bypass-reason-limit-' + outKey);
    function showLimit() {
      limit.textContent = Array.from(input.value).length >= BYPASS_REASON_MAX_LENGTH ? t('wsTextLimit').replace('{max}', BYPASS_REASON_MAX_LENGTH) : '';
    }

    /* UXC-04/UXC-05: no validation on check (nothing submitted yet); typing
       clears a blocked-submit error immediately. */
    function syncOnInput(event) {
      if (event.isComposing) return; /* 輸入法選好字才算 */
      var fitted = fitText(state.bypassReasons[outKey] || '', input.value, BYPASS_REASON_MAX_LENGTH);
      if (fitted !== input.value) {
        var at = Math.max(0, input.selectionStart - (input.value.length - fitted.length));
        input.value = fitted;
        input.setSelectionRange(at, at);
      }
      state.bypassReasons[outKey] = fitted;
      if (fitted.trim()) {
        error.classList.add('hidden');
        input.removeAttribute('aria-invalid');
      }
      showLimit();
    }
    input.addEventListener('input', syncOnInput);
    input.addEventListener('compositionend', syncOnInput);
    showLimit();

    group.appendChild(label);
    group.appendChild(input);
    group.appendChild(error);
    group.appendChild(limit);
    group.appendChild(helper);
    row.appendChild(group);
  }

  function patchSingleLabelPanel(container) {
    var ps = state.previewState.single_label || {};
    var buttons = container.querySelectorAll('button');
    Array.prototype.forEach.call(buttons, function (chip) {
      /* The bypass chip already sets its own aria-pressed (makeBypassChip);
         leave it alone here -- it gets its ws-bypass-{type} testid in
         Phase 2. */
      if (chip.hasAttribute('aria-pressed')) return;
      var label = chip.textContent.trim();
      if (!label) return;
      chip.setAttribute('data-testid', 'ws-single-label-chip-' + label);
      chip.setAttribute('aria-pressed', ps.selected === label ? 'true' : 'false');
    });
  }

  /* 評分的預填由工作區自己帶入，不經引擎：引擎會把值吸附到級距上、超出範圍時默默略過；
     規格 04-02 §單一維度評分 第 7 條要照原值帶入，超出範圍的留給標記員重新評分。 */
  function scoreRange(cfg, defaultMax) {
    return { min: cfg.min != null ? cfg.min : 1, max: cfg.max != null ? cfg.max : defaultMax };
  }
  function multiDimensions() {
    var cfg = state.outputConfigs.multi_dim || {};
    return Array.isArray(cfg.dimensions) ? cfg.dimensions : Array.isArray(cfg.va_dimensions) ? cfg.va_dimensions : [];
  }
  function seedScores(outKey) {
    if (state.previewState[outKey] || state.previewBypass[outKey]) return;
    if (outKey === 'single_dim') {
      var cfg = state.outputConfigs.single_dim || {};
      var range = scoreRange(cfg, 5);
      var step = cfg.step || 1;
      var score = parseFloat(getOutputFieldValue(outKey));
      var inRange = score >= range.min && score <= range.max;
      state.previewState.single_dim = {
        value: inRange ? score : range.min + Math.round((range.max - range.min) / 2 / step) * step,
        _seeded: inRange,
        invalidPrefill: isNaN(score) || inRange ? null : score,
      };
    } else if (outKey === 'multi_dim') {
      var ps = state.previewState.multi_dim = { dims: {}, invalidPrefill: {} };
      var record = state.datasetRawFirstRow || {};
      var column = getOutputFieldName(outKey);
      var scores = column && record[column] && typeof record[column] === 'object' ? record[column] : {};
      multiDimensions().forEach(function (dim) {
        var value = parseFloat(scores[dim.name]);
        var bounds = scoreRange(dim, 9);
        if (isNaN(value)) return;
        if (value >= bounds.min && value <= bounds.max) ps.dims[dim.name] = { value: value, touched: true };
        else ps.invalidPrefill[dim.name] = value;
      });
    }
  }
  /* 還沒評分的小標掛在數值標籤裡：標記員一動滑桿或輸入框，引擎就重寫標籤的文字，小標跟著消失。 */
  function markUnscored(valueEl) {
    var tag = document.createElement('span');
    tag.className = 'ws-unscored';
    tag.setAttribute('data-testid', 'ws-unscored');
    tag.textContent = t('wsScoreUnscored');
    valueEl.appendChild(tag);
  }
  function appendScoreError(host, value, range) {
    var alert = window.LabelSuiteWorkspaceSpans.alertBox('ws-score-prefill-error', 'alert', [
      t('wsScorePrefillInvalid').replace('{v}', value).replace('{min}', range.min).replace('{max}', range.max),
    ]);
    host.appendChild(alert);
    return alert;
  }

  function patchSingleDimPanel(container) {
    var slider = container.querySelector('[data-testid="single-dim-slider"]');
    if (!slider) return;
    var valueEl = container.querySelector('[data-testid="single-dim-value-tooltip"]');
    var input = container.querySelector('[data-testid="single-dim-value-input"]');
    slider.setAttribute('data-testid', 'ws-single-dim-slider');
    if (valueEl) valueEl.setAttribute('data-testid', 'ws-single-dim-value');
    if (input) input.setAttribute('data-testid', 'ws-single-dim-input');

    var ps = state.previewState.single_dim || {};
    /* The value label always mirrors the slider's current number (prefill
       per FR-024M, or the engine's midpoint start position), matching the
       number input beside it -- the engine's own task-new Step 2 behavior.
       "Unanswered" is enforced at the submit gate (isOutputAnswered reads
       ps._touched/ps._seeded), not by dashing the display. The one state
       that dashes the label is bypass: the answer is explicitly cleared,
       so no number may show. */
    if (state.previewBypass.single_dim) {
      slider.dataset.valueSet = 'false';
      if (valueEl) valueEl.textContent = '—';
    } else {
      slider.dataset.valueSet = 'true';
    }

    var answered = ps._touched || ps._seeded || state.previewBypass.single_dim;
    if (!answered && valueEl) markUnscored(valueEl);
    var prefillError = !answered && ps.invalidPrefill != null
      ? appendScoreError(slider.closest('.regression-slider-control'), ps.invalidPrefill, scoreRange(state.outputConfigs.single_dim || {}, 5))
      : null;
    function markTouched() {
      if (input && input.value.trim() === '') return;
      ps._touched = true;
      slider.dataset.valueSet = 'true';
      if (prefillError) prefillError.remove();
    }
    slider.addEventListener('input', markTouched);
    if (input) input.addEventListener('input', markTouched);
  }

  function patchFreeTextPanel(container) {
    /* free_text is the only current output type with rendersInputPreview:true,
       so its container embeds the input-preview block ahead of the actual
       answer control. Tag it directly (engine.js ~3199-3201 always renders
       generation-input-preview inside this same container when free_text
       owns the input preview) instead of depending on the annotator-only
       patchEvidenceAndInputContent() -- buildReviewRow() reuses this same
       renderOutputPreview() dispatch for the reviewer's correction control,
       which never calls that annotator-only patch. Move the
       ws-output-panel-free_text testid off the container (which would
       otherwise start at the same y as the input preview it wraps) onto the
       response-area sub-tree, so it represents only the answer control --
       matching every other output type, whose container IS the answer
       control since they don't own an input preview. */
    var inputPreview = container.querySelector('[data-testid="generation-input-preview"]');
    if (inputPreview) inputPreview.setAttribute('data-testid', 'ws-input-content');
    var responseArea = container.querySelector('[data-testid="free-text-response-area"]');
    if (responseArea) {
      container.removeAttribute('data-testid');
      responseArea.setAttribute('data-testid', 'ws-output-panel-free_text');
    }
    var textarea = container.querySelector('[data-testid="generation-answer-input"]');
    if (!textarea) return;
    textarea.setAttribute('data-testid', 'ws-free-text-input');
    /* Engine styles this textarea inline for the task-new preview; the
       workspace adopts the shared input vocabulary instead (issue singyichen/label-suite#1447). */
    textarea.removeAttribute('style');
    textarea.classList.add('input-textarea');
    var counter = textarea.nextElementSibling;
    if (!counter) return;
    counter.setAttribute('data-testid', 'ws-free-text-counter');
    var cfg = state.outputConfigs.free_text || {};
    var maxLen = cfg.max_length || 512;
    var limit = document.createElement('div');
    limit.className = 'field-hint';
    limit.setAttribute('role', 'status');
    limit.setAttribute('data-testid', 'ws-free-text-limit');
    counter.parentNode.appendChild(limit);
    function refreshCounter() {
      counter.textContent = textarea.value.length + '/' + maxLen;
      limit.textContent = textarea.value.length >= maxLen ? t('wsTextLimit').replace('{max}', maxLen) : '';
    }
    refreshCounter();
    textarea.addEventListener('input', refreshCounter);
  }

  /* multi_label: the trigger+dialog UI is reused verbatim from task-new
     Step 2's preview (see claude-progress.md 裁決 2026-08-07) -- this only
     relabels testids on the engine-produced DOM, it never builds a custom
     chip bar. ws-multi-label-chip-{id} is the *selected-path* chip
     (taxonomy-selected-path), not a standalone toggle. */
  function patchMultiLabelPanel(container) {
    var ps = state.previewState.multi_label || {};
    var selected = Array.isArray(ps.selected) ? ps.selected : [];

    function tagOptions() {
      var options = container.querySelectorAll('[data-testid="taxonomy-preview-option"]');
      Array.prototype.forEach.call(options, function (option) {
        var nodeId = option.getAttribute('data-node-id');
        if (nodeId != null) option.setAttribute('data-testid', 'ws-multi-label-node-' + nodeId);
      });
    }
    tagOptions();

    var trigger = container.querySelector('[data-testid="taxonomy-selector-trigger"]');
    if (trigger) {
      trigger.setAttribute('data-testid', 'ws-multi-label-selector-toggle');
      /* Opening the dialog calls the engine's own renderChoices() directly
         (not refreshOutputPreview), rebuilding every option node without
         going through this monkeypatch -- re-tag after the engine's own
         (synchronously-registered-first) click handler has already run. */
      trigger.addEventListener('click', tagOptions);
    }

    /* Selected-path chips render in the same order as ps.selected; the leaf
       id (last entry of each idPath) is the chip's testid suffix. */
    var chips = container.querySelectorAll('[data-testid="taxonomy-selected-path"]');
    Array.prototype.forEach.call(chips, function (chip, idx) {
      var path = selected[idx];
      var leafId = Array.isArray(path) && path.length ? path[path.length - 1] : null;
      if (leafId != null) chip.setAttribute('data-testid', 'ws-multi-label-chip-' + leafId);
    });

    /* The engine proactively aria-disables options once max_selections is
       reached (no native "limit hit" hint) -- surface one here so the
       annotator gets the same feedback the disabled state implies. */
    var cfg = state.outputConfigs.multi_label || {};
    var maxSetting = Number(cfg.max_selections) || 0;
    if (maxSetting > 0 && selected.length >= maxSetting) {
      var hint = document.createElement('div');
      hint.className = 'field-hint';
      hint.setAttribute('data-testid', 'ws-multi-label-limit-hint');
      hint.textContent = t('wsMultiLabelLimit').replace('{n}', maxSetting);
      container.appendChild(hint);
      /* 選擇器展開時會蓋住下面那一行，所以選擇器頂端也放一份。 */
      var sticky = container.querySelector('.taxonomy-selector-sticky');
      if (sticky) sticky.appendChild(hint.cloneNode(true)).setAttribute('data-testid', 'ws-multi-label-limit-hint-open');
    }
  }

  /* renderMultiDimPreview() (engine.js ~1772-1821) gives every dimension's
     slider/value/numeric-input the SAME fixed testid ('multi-dim-slider' /
     'multi-dim-value-tooltip' / 'multi-dim-value-input') and re-seeds every
     slider from the gold output column (or the range midpoint) on every
     render -- it owns no per-dimension previewState of its own, unlike
     single_dim/single_label. Positional zip against state.outputConfigs
     .multi_dim's dims array (same order the engine iterated in) gives each
     control its per-dimension testid, and ps.dims{} (this host's own nested
     previewState, persisted/restored generically like any other output
     type's previewState) tracks which dimensions have a score, from the
     prefill (seedScores) or from the annotator -- the submit gate (isOutputAnswered) needs that distinction;
     the value label itself keeps the engine's always-numeric display
     (prefill or midpoint), dashing only while bypassed. */
  function patchMultiDimPanel(container) {
    var dims = multiDimensions();
    /* Unlike single_dim/single_label, the engine never calls its own
       ensurePreviewState('multi_dim', ...) -- `|| {}` here would otherwise
       build a throwaway object every render, silently discarding ps.dims
       on the very next re-render. Assign back explicitly so this host's
       own multi_dim state is the one persisted/restored by
       snapshotCurrentSample()/restoreSample() like every other output
       type's previewState entry. */
    if (!state.previewState.multi_dim) state.previewState.multi_dim = {};
    var ps = state.previewState.multi_dim;
    ps.dims = ps.dims || {};

    var controls = container.querySelectorAll('[data-testid="multi-dim-control"]');
    Array.prototype.forEach.call(controls, function (control, idx) {
      var dim = dims[idx];
      var name = dim && dim.name;
      if (!name) return;
      var slider = control.querySelector('[data-testid="multi-dim-slider"]');
      var valueEl = control.querySelector('[data-testid="multi-dim-value-tooltip"]');
      var input = control.querySelector('[data-testid="multi-dim-value-input"]');
      if (slider) slider.setAttribute('data-testid', 'ws-multi-dim-slider-' + name);
      if (valueEl) valueEl.setAttribute('data-testid', 'ws-multi-dim-value-' + name);
      if (input) input.setAttribute('data-testid', 'ws-multi-dim-value-input-' + name);

      var saved = ps.dims[name];
      if (saved && saved.touched) {
        slider.value = saved.value;
        syncRegressionSliderValue(slider, valueEl, input);
      } else if (state.previewBypass.multi_dim && valueEl) {
        /* Bypass clears the answer (ps.dims included), so the label may not
           show a number; every other state keeps the engine's numeric
           display -- see the block comment above. */
        valueEl.textContent = '—';
      } else if (valueEl) {
        markUnscored(valueEl);
      }
      var invalid = ps.invalidPrefill && ps.invalidPrefill[name];
      var prefillError = invalid != null && !saved && !state.previewBypass.multi_dim
        ? appendScoreError(control, invalid, scoreRange(dim, 9))
        : null;

      function markTouched() {
        if (input && input.value.trim() === '') return;
        ps.dims[name] = { value: slider ? slider.value : null, touched: true };
        if (prefillError) prefillError.remove();
      }
      if (slider) slider.addEventListener('input', markTouched);
      if (input) input.addEventListener('input', markTouched);
    });
  }

  /* renderSpanTaggingPreview() (annotation-workspace.spans.js) implements the
     whole span interaction the workspace needs -- drag over the untokenized text,
     pick a label type, undo from the marked-span list -- so this host only
     relabels its anchors, exactly as patchSpanOnlyPanel does for
     entity_recognition. Nothing here re-binds a listener: cloning a node to
     strip one (what the retired token-grid patch did) would also strip the
     span handlers. */
  function patchSequenceTaggingPanel(container) {
    /* sequence_tagging (registry: rendersInputPreview:true, same as
       entity_recognition) suppresses updateAnnotationPreview()'s generic
       top-level input block, but renderSpanTaggingPreview() tags its own raw
       text element with data-testid="sequence-source-text". Relabel that
       testid'd element in place. */
    var textEl = container.querySelector('[data-testid="sequence-source-text"]');
    if (textEl) textEl.setAttribute('data-testid', 'ws-input-content');

    var chips = container.querySelectorAll('[data-testid="sequence-label-option"]');
    Array.prototype.forEach.call(chips, function (chip) {
      chip.setAttribute('data-testid', 'ws-seq-label-btn-' + chip.textContent.trim());
    });

    var rows = container.querySelectorAll('[data-testid="sequence-span-item"]');
    Array.prototype.forEach.call(rows, function (row) {
      row.setAttribute('data-testid', 'ws-seq-span-item');
      var del = row.querySelector('[data-testid="sequence-span-item-delete"]');
      if (del) del.setAttribute('data-testid', 'ws-seq-span-delete');
    });

    /* FR-024A-1: word snapping is a landing-point aid the browser may not be
       able to provide. snapSelectionToWordBoundaries() already falls back to
       the raw offsets, which is silent -- say it out loud instead, so an
       annotator on such a browser reads the unsnapped result as expected
       behaviour. The task's snap_unit is reported, never rewritten. */
    var snapUnit = (state.outputConfigs.sequence_tagging || {}).snap_unit;
    var segmenterMissing = typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function';
    if (snapUnit === 'word' && segmenterMissing) {
      var notice = document.createElement('div');
      notice.setAttribute('data-testid', 'ws-seq-snap-degraded');
      notice.setAttribute('role', 'note');
      notice.style.cssText = 'margin-top:8px;font-size:0.78rem;line-height:1.5;color:var(--color-text-soft);';
      notice.textContent = state.lang === 'zh'
        ? '此瀏覽器不支援詞界判定，圈選會停在放開滑鼠的位置，請自行對齊詞的起訖。'
        : 'This browser cannot detect word boundaries, so a selection stops where you release it -- align it to the word yourself.';
      container.appendChild(notice);
    }
  }

  /* entity_recognition (registry: rendersInputPreview:true, task-config.data.js)
     already suppresses updateAnnotationPreview()'s generic top-level input
     block, but renderSpanOnlyPreview() (engine.js) never tags its own
     equivalent text element with a testid the way renderFreeTextPreview()
     does for free_text -- so patchEvidenceAndInputContent()'s lookup finds
     nothing and ws-input-content would never exist. Relabel the panel's own
     text element directly instead (annotation-workspace.spans.js owns the span
     selection and the entity type buttons). Buttons are told apart by
     textContent against the configured entity type names, not DOM position,
     since the entity list (and its own delete buttons) only renders once at
     least one entity exists. */
  function patchSpanOnlyPanel(container) {
    var cfg = state.outputConfigs.entity_recognition || {};
    var typeNames = {};
    (Array.isArray(cfg.entities) ? cfg.entities : []).forEach(function (e) {
      if (e && e.name) typeNames[e.name] = true;
    });

    /* In reviewer mode buildReviewRow() renders one independent row per
       selected output type, so when relation_identification is ALSO
       selected, renderOutputPreview('relation_identification') separately
       renders the full integrated absa-unified preview (patchAbsaUnifiedPreview
       already tags its own ws-input-content there) -- skip the duplicate
       tag here so only one ws-input-content locator exists on the page.
       (In annotator mode this branch never runs for the composed case at
       all -- updateAnnotationPreview() bypasses renderSpanOnlyPreview
       entirely and calls the unified preview directly -- so this check is a
       no-op there.) */
    var relAlsoSelected = state.selectedOutputTypes.indexOf('relation_identification') >= 0;
    var textEl = container.firstElementChild;
    if (textEl && !relAlsoSelected) textEl.setAttribute('data-testid', 'ws-input-content');

    /* The engine's own bypass-chip append (originalRenderOutputPreview's
       tail, part of the untouched engine render) already ran by this point
       -- exclude it from the button classification below, or it gets
       misread as a stray entity-list delete button. */
    var bypassChip = findBypassChip(container);

    var buttons = container.querySelectorAll('button');
    Array.prototype.forEach.call(buttons, function (btn) {
      if (btn === bypassChip) return;
      var text = btn.textContent.trim();
      if (typeNames[text]) {
        btn.setAttribute('data-testid', 'ws-er-type-btn-' + text);
        return;
      }
      /* Not a type chip -> the per-entity delete button inside an entity
         list row; tag the row itself and the button. */
      var row = btn.parentElement;
      if (row) row.setAttribute('data-testid', 'ws-er-entity-item');
      btn.setAttribute('data-testid', 'ws-er-entity-delete');
    });
  }

  /* ── relation_identification (pure & integrated-with-entity_recognition
     modes) ──────────────────────────────────────────────────────────
     Both modes render through the SAME shared renderAbsaUnifiedPreview()
     (task-config.engine.js): pure mode reaches it via renderOutputPreview's
     per-type dispatch (patched above), integrated mode is called DIRECTLY
     from updateAnnotationPreview()'s dependency-chain branch, bypassing that
     dispatch entirely. A second, separate monkeypatch is required for that
     reason -- captured the same way as originalRenderOutputPreview above,
     and for the same reason (top-level script global closure). */
  var originalRenderAbsaUnifiedPreview = renderAbsaUnifiedPreview;
  /* 例外處置的關係識別自訂答案：給目前已經定案的實體，只能看，所以照只有關係識別的任務那樣畫（§最終例外池 第 12 條，
     Q125、Q126），沒有實體的清單、類型按鈕與「無法判定」。 */
  var isEntityReadOnly = false;
  function patchedRenderAbsaUnifiedPreview(container) {
    if (!isEntityReadOnly) return drawAbsaUnifiedPreview(container);
    var types = state.selectedOutputTypes;
    state.selectedOutputTypes = ['relation_identification'];
    try { drawAbsaUnifiedPreview(container); } finally { state.selectedOutputTypes = types; }
  }
  function drawAbsaUnifiedPreview(container) {
    /* 連帶期間關係識別自己的勾選不另外記：它跟著實體辨識一起成立、一起取消。 */
    if (isBypassLinked()) {
      delete state.previewBypass.relation_identification;
      delete state.bypassReasons.relation_identification;
    } else {
      state.linkedClearedTriples = 0;
    }
    originalRenderAbsaUnifiedPreview(container);
    patchAbsaUnifiedPreview(container);
    placePrefillMismatch();
  }

  /* 整合模式勾了實體辨識的「無法判定」：關係識別一併記為無法判定、共用同一段理由
     （規格 04-02 §「無法判定」第 11～14 條）。 */
  function isBypassLinked() {
    return !!state.previewBypass.entity_recognition
      && state.selectedOutputTypes.indexOf('entity_recognition') >= 0
      && state.selectedOutputTypes.indexOf('relation_identification') >= 0;
  }
  function isOutputBypassed(outKey) {
    return !!state.previewBypass[outKey] || (outKey === 'relation_identification' && isBypassLinked());
  }
  renderAbsaUnifiedPreview = patchedRenderAbsaUnifiedPreview;

  /* The same place as in the merge key, so an entity with the same words in
     another segment or utterance keeps its triples. */
  function tripleReferencesEntity(triple, ent) {
    var placeKey = window.LabelSuiteAnnotationWorkspaceData.placeKey;
    var key = placeKey(ent.text, ent.start, ent.end, ent.segment, ent.utt_id);
    return placeKey(triple.subj, triple.subjStart, triple.subjEnd, triple.subjSegment, triple.subjUttId) === key ||
      placeKey(triple.obj, triple.objStart, triple.objEnd, triple.objSegment, triple.objUttId) === key;
  }

  /* Entity type legend chips + entity list rows only render when
     entity_recognition is also selected (allowEntityEditing, i.e. this IS
     the integrated mode) -- pure relation_identification never groups an
     entity region at all. Cascade-deletes any triple that referenced the
     removed entity, since the engine's own delete handler only removes the
     entity itself -- replacing (not stacking onto) its click listener keeps
     entity-splice + triple-cascade + refresh as a single atomic step. */
  function patchAbsaEntityRegion(container, entityWrap) {
    var tc = getPreviewTypeColorMap();
    var typeNames = {};
    (tc.order || []).forEach(function (name) {
      typeNames[name] = true;
    });
    var buttons = entityWrap.querySelectorAll('button');
    Array.prototype.forEach.call(buttons, function (btn) {
      var text = btn.textContent.trim();
      if (typeNames[text]) {
        btn.setAttribute('data-testid', 'ws-er-type-btn-' + text);
        return;
      }
      var row = btn.parentElement;
      if (!row || !row.parentElement) return;
      row.setAttribute('data-testid', 'ws-er-entity-item');
      var idx = Array.prototype.indexOf.call(row.parentElement.children, row);
      var deletedEntity = state.previewEntities[idx];
      var newBtn = btn.cloneNode(true);
      newBtn.setAttribute('data-testid', 'ws-er-entity-delete');
      btn.parentNode.replaceChild(newBtn, btn);
      newBtn.addEventListener('click', function () {
        var i = state.previewEntities.indexOf(deletedEntity);
        if (i < 0) return; if (window.LabelSuiteWorkspaceAnswering.isAnnotator()) { window.LabelSuiteWorkspaceAnswering.deleteEntity(container, i); return; }
        state.previewEntities.splice(i, 1);
        state.previewTriples = state.previewTriples.filter(function (tr) {
          return !tripleReferencesEntity(tr, deletedEntity);
        });
        renderAbsaUnifiedPreview_refresh(container);
      });
    });
  }

  /* The relation builder itself is the engine's own sequential state
     machine (buildRelationStateMachine: passage selection → E1/Arg1 →
     Relation → E2/Arg2 → 退回/新增, plus the per-row 類型/刪除 controls on
     the triple list) — the exact control task-new Step 2 and task-detail
     標記設定 render. The workspace only relabels it with the ws-ri-*
     testid contract; it must not swap in a different builder UI.
     state.previewEntities/previewTriples/relDraft stay the single source
     of truth, so cross-sample persistence keeps working via the existing
     snapshotCurrentSample()/restoreSample() deep-clone mechanism. */
  function patchRelationSection(relSection) {
    var relList = relSection.querySelector('.absa-relation-list');

    /* Draft status chips render in fixed order E1 / Rel / E2 ahead of the
       button row (buildRelationStateMachine's status div) -- located by the
       'E1：' chip text rather than child position. */
    var statusEl = Array.prototype.find.call(relSection.children, function (child) {
      var first = child.firstElementChild;
      return first && first.tagName === 'SPAN' && first.textContent.indexOf('E1') === 0;
    });
    if (statusEl && statusEl.children.length >= 3) {
      ['e1', 'rel', 'e2'].forEach(function (key, i) {
        statusEl.children[i].setAttribute('data-testid', 'ws-ri-slot-' + key);
      });
    }

    var builderBtnIds = {};
    builderBtnIds['E1/Arg1'] = 'ws-ri-e1-btn';
    builderBtnIds['Relation'] = 'ws-ri-relation-btn';
    builderBtnIds['E2/Arg2'] = 'ws-ri-e2-btn';
    builderBtnIds[state.lang === 'zh' ? '退回' : 'Undo'] = 'ws-ri-undo-btn';
    builderBtnIds[state.lang === 'zh' ? '新增' : 'Add'] = 'ws-ri-add-btn';
    Array.prototype.forEach.call(relSection.querySelectorAll('button'), function (btn) {
      if (relList && relList.contains(btn)) return;
      var id = builderBtnIds[btn.textContent.trim()];
      if (!id) return;
      btn.setAttribute('data-testid', id);
      if (id === 'ws-ri-undo-btn') {
        btn.setAttribute('aria-label', state.lang === 'zh' ? '撤銷' : 'Undo');
      }
    });

    if (relList) {
      Array.prototype.forEach.call(relList.children, function (row) {
        if (!row.classList || !row.classList.contains('absa-relation-row')) return;
        row.setAttribute('data-testid', 'ws-ri-triple-item');
        Array.prototype.forEach.call(row.querySelectorAll('button'), function (btn) {
          var text = btn.textContent.trim();
          if (text === '類型' || text === 'type') {
            btn.setAttribute('data-testid', 'ws-ri-triple-type-btn');
          } else if (text === '刪除' || text === 'Del') {
            btn.setAttribute('data-testid', 'ws-ri-triple-delete');
          }
        });
      });
    }

    /* 已經在清單裡而被擋下時，重畫會把剛按的按鈕換掉：說明要讀得出來，焦點放回那一顆。 */
    if (state.relRefusedAt == null) return;
    Array.prototype.forEach.call(relSection.children, function (child) {
      if (child.textContent !== state.relMsg) return;
      child.setAttribute('role', 'alert');
      child.setAttribute('data-testid', 'ws-ri-duplicate');
    });
    var refused = state.relRefusedAt === 'add'
      ? relSection.querySelector('[data-testid="ws-ri-add-btn"]')
      : relSection.querySelectorAll('[data-testid="ws-ri-triple-type-btn"]')[state.relRefusedAt];
    state.relRefusedAt = null;
    if (refused) refused.focus({ preventScroll: true });
  }

  /* Bypass chips for this unified view are appended last, one per selected
     output type sharing it, in push order entity_recognition then
     relation_identification (renderAbsaUnifiedPreview's own bypassChips
     array) -- reused here to assign testids positionally rather than by
     text match, since both chips can share the exact same label text when
     only one output type is present. */
  function patchAbsaBypassChips(container, entityWrap, relSection, hasSpanOut, hasRelOut) {
    var last = container.lastElementChild;
    if (!last || last === entityWrap || last === relSection) return;
    var buttons = last.querySelectorAll('button');
    if (buttons.length === 0) return;
    var isBypassWrap = Array.prototype.some.call(buttons, function (b) {
      var text = b.textContent.trim();
      return text.indexOf(BYPASS_LABEL_ZH) >= 0 || text.indexOf(BYPASS_LABEL_EN) >= 0;
    });
    if (!isBypassWrap) return;
    var order = [];
    if (hasSpanOut && isBypassAllowed('entity_recognition')) order.push('entity_recognition');
    if (hasRelOut && isBypassAllowed('relation_identification')) order.push('relation_identification');
    Array.prototype.forEach.call(buttons, function (btn, i) {
      var outKey = order[i];
      if (!outKey) return;
      btn.setAttribute('data-testid', 'ws-bypass-' + outKey);
      btn.setAttribute('role', 'checkbox');
      if (outKey === 'relation_identification' && isBypassLinked()) {
        btn.setAttribute('aria-pressed', 'true');
        btn.classList.add('is-active');
        btn.querySelector('.chip-mark').innerHTML = taxonomyIcon(LUCIDE_CHECK, 10); /* static markup */
        btn.disabled = true;
      }
      btn.setAttribute('aria-checked', btn.getAttribute('aria-pressed') === 'true' ? 'true' : 'false');
      if (outKey === 'entity_recognition' && hasRelOut && !isBypassLinked()) {
        /* 引擎的處理常式會清空三元組，所以先數。 */
        btn.addEventListener('click', function () { state.linkedClearedTriples = state.previewTriples.length; }, true);
      }
      patchBypassReasonGroup(btn, outKey);
    });
  }

  function appendLinkedBypassNote(container, relSection) {
    var note = document.createElement('p');
    note.className = 'ws-bypass-linked';
    note.setAttribute('role', 'status');
    note.setAttribute('data-testid', 'ws-bypass-linked');
    note.textContent = state.linkedClearedTriples
      ? t('bypassLinkedCleared').replace('{n}', state.linkedClearedTriples)
      : t('bypassLinked');
    container.insertBefore(note, relSection);
  }

  /* 只有關係識別、這筆資料又沒有任何既有實體：原始文本上方說明要勾「無法判定」，建構器照樣顯示
     （規格 04-02 §關係識別 第 16 條，Q70）。審核員的修正區沒有「無法判定」可勾，不寫這一句。 */
  function appendNoEntitiesNote(source) {
    if (currentRole !== 'annotator' || state.previewEntities.length) return;
    if (state.selectedOutputTypes.indexOf('entity_recognition') >= 0) return;
    var note = document.createElement('p');
    note.className = 'ws-bypass-linked';
    note.setAttribute('role', 'status');
    note.setAttribute('data-testid', 'ws-no-entities');
    note.textContent = t('wsNoEntities');
    source.parentNode.insertBefore(note, source);
  }

  function patchAbsaUnifiedPreview(container) {
    /* renderAbsaUnifiedPreview() (engine.js ~2076) never tags its own raw-text
       node with a testid at all (unlike free_text's generation-input-preview
       or sequence_tagging's sequence-source-text) -- relabel it directly by
       its fixed CSS class, the same shape it renders in both pure
       relation_identification and integrated entity_recognition+
       relation_identification modes. */
    var textEl = container.querySelector('.absa-preview-text');
    if (textEl) textEl.setAttribute('data-testid', 'ws-input-content');
    if (textEl) appendNoEntitiesNote(textEl.closest('.ws-span-area') || textEl);

    var hasSpanOut = state.selectedOutputTypes.indexOf('entity_recognition') >= 0;
    var hasRelOut = state.selectedOutputTypes.indexOf('relation_identification') >= 0;

    var relListEl = container.querySelector('.absa-relation-list');
    var relSection = relListEl ? relListEl.parentElement : null;

    /* Group the shared text + (when present) entity legend/list into their
       own ws-output-panel-entity_recognition region -- only meaningful when
       entity_recognition is actually composed alongside relation_identification
       (i.e. this IS the integrated mode); pure relation_identification never
       renders that region at all, and its own ws-output-panel-* testid
       already comes from the outer renderOutputPreview dispatch instead. */
    var entityWrap = null;
    if (hasSpanOut) {
      var divider = container.querySelector('.annotation-preview-divider');
      if (divider) {
        entityWrap = document.createElement('div');
        entityWrap.setAttribute('data-testid', 'ws-output-panel-entity_recognition');
        var node = container.firstChild;
        while (node && node !== divider) {
          var next = node.nextSibling;
          entityWrap.appendChild(node);
          node = next;
        }
        container.insertBefore(entityWrap, divider);
      }
      patchAbsaEntityRegion(container, entityWrap || container);
      if (relSection) relSection.setAttribute('data-testid', 'ws-output-panel-relation_identification');
    }

    if (relSection && hasRelOut) patchRelationSection(relSection);

    patchAbsaBypassChips(container, entityWrap, relSection, hasSpanOut, hasRelOut);
    if (relSection && isBypassLinked()) appendLinkedBypassNote(container, relSection); window.LabelSuiteWorkspaceAnswering.appendCascadeNote(entityWrap || container);
  }

  /* Rename the evidence-card / generic input-content wraps that
     updateAnnotationPreview() builds directly (i.e. outside of the
     per-output-type renderOutputPreview dispatch patched above). */
  function patchEvidenceAndInputContent() {
    var preview = document.getElementById('annotationPreview');
    if (!preview) return;

    var evidence = preview.querySelector('[data-testid="generation-evidence-preview"]');
    if (evidence) evidence.setAttribute('data-testid', 'ws-evidence-card');

    var inputPreview = preview.querySelector('[data-testid="generation-input-preview"]');
    if (inputPreview) {
      inputPreview.setAttribute('data-testid', 'ws-input-content');
      return;
    }
    /* No output type owns rendersInputPreview/rendersEvidencePreview (e.g.
       plain single_label): updateAnnotationPreview()'s generic input block
       renders without a testid in that configuration. Tag its direct-child
       .annotation-preview-sample structurally instead of hardcoding a
       task_id branch. */
    var fallback = Array.prototype.find.call(preview.children, function (child) {
      return (
        child.classList &&
        child.classList.contains('annotation-preview-sample') &&
        !child.hasAttribute('data-testid')
      );
    });
    if (fallback) fallback.setAttribute('data-testid', 'ws-input-content');
  }

  /* ── evidence-role reference card, general fallback (FR-024N, issue singyichen/label-suite#89) ──
     task-config.engine.js's updateAnnotationPreview() only builds the
     generation-evidence-preview wrap (renamed to ws-evidence-card above)
     when the selected output type's registry entry declares
     rendersEvidencePreview: true -- today only free_text (FR-024H,
     AC-2B.3). task-new Step 2 preview intentionally suppresses Evidence for
     every other output type (013 FR-003g-2) and defers its display to this
     workspace instead (013 v3.1.0 changelog) -- that promise has no landing
     spot for the other 7 OUTPUT_TYPE_KEYS without this patch. Left as a
     patch here rather than a change to the shared engine gate, since that
     gate must stay untouched for task-new's own preview. Read-only: plain
     text nodes only, no input/editable control. */
  function renderEvidenceReferenceCard() {
    var preview = document.getElementById('annotationPreview');
    if (!preview) return;
    if (preview.querySelector('[data-testid="ws-evidence-card"]')) return;
    var evidenceCols = getFieldsByRole('evidence');
    if (evidenceCols.length === 0) return;

    var evidenceWrap = document.createElement('div');
    evidenceWrap.setAttribute('data-testid', 'ws-evidence-card');

    var heading = document.createElement('div');
    heading.className = 'annotation-preview-task-title';
    heading.style.marginBottom = '8px';
    heading.textContent = t('previewEvidenceHeading');
    evidenceWrap.appendChild(heading);

    evidenceCols.forEach(function (col) {
      if (evidenceCols.length > 1) {
        var label = document.createElement('div');
        label.className = 'annotation-preview-pair-label';
        label.textContent = col;
        evidenceWrap.appendChild(label);
      }
      var raw = state.datasetRawFirstRow ? state.datasetRawFirstRow[col] : undefined;
      var text = raw === undefined || raw === null ? '' : (typeof raw === 'object' ? JSON.stringify(raw) : String(raw));
      var content = document.createElement('div');
      content.className = 'annotation-preview-sample';
      content.textContent = text;
      evidenceWrap.appendChild(content);
    });

    preview.insertBefore(evidenceWrap, preview.firstChild);
  }

  /* ── item_pair input layout (FR-024K / US2B) ─────────────────────
     taskInputTypes:['item_pair'] tasks (e.g. NLI: Premise/Hypothesis) show
     the two 'input'-role columns side by side instead of the single joined
     text block updateAnnotationPreview() renders generically. The two
     columns are picked by fieldRoleMap declaration order (not by hardcoded
     column names), and their display labels come from the task-creator's
     itemPairLabels when set, else fall back to the raw column names. */
  function buildItemPairColumn(label, value, testidPrefix) {
    var wrap = document.createElement('div');
    wrap.className = 'item-pair-column';
    var labelEl = document.createElement('div');
    labelEl.className = 'item-pair-label';
    labelEl.setAttribute('data-testid', testidPrefix + '-label');
    labelEl.textContent = label;
    wrap.appendChild(labelEl);
    var contentEl = document.createElement('div');
    contentEl.className = 'item-pair-content';
    contentEl.setAttribute('data-testid', testidPrefix);
    contentEl.textContent = value != null ? String(value) : '';
    wrap.appendChild(contentEl);
    return wrap;
  }
  function patchItemPairLayout() {
    if (state.taskInputTypes.indexOf('item_pair') < 0) return;
    /* updateAnnotationPreview() renders item_pair input as its own
       .annotation-preview-pair wrapper (a sibling structure to the generic
       single-field block patchEvidenceAndInputContent()'s fallback looks
       for), so it's located directly rather than through ws-input-content. */
    var container = document.querySelector('#annotationPreview .annotation-preview-pair');
    if (!container) return;
    var inputCols = Object.keys(state.fieldRoleMap).filter(function (col) {
      return state.fieldRoleMap[col] === 'input';
    });
    var leftCol = inputCols[0];
    var rightCol = inputCols[1];
    if (!leftCol || !rightCol) return;
    var labels = window.LabelSuiteWorkspaceSpans.itemPairNames();
    while (container.firstChild) container.removeChild(container.firstChild);
    if (window.LabelSuiteWorkspaceSpans.missingPairFields().length) {
      container.appendChild(window.LabelSuiteWorkspaceSpans.missingPairAlert());
      return;
    }
    var leftColumn = buildItemPairColumn(labels[0], state.datasetRawFirstRow[leftCol], 'ws-item-pair-left');
    /* The generic dashboard sweep (dashboard-output-types.spec.ts) looks up
       a single ws-input-content locator for every task regardless of input
       layout -- tag the wrap (not the inner ws-item-pair-left content node,
       which the item_pair-specific spec already owns) so both testids
       resolve to distinct elements without a data-testid collision. */
    leftColumn.setAttribute('data-testid', 'ws-input-content');
    container.appendChild(leftColumn);
    container.appendChild(
      buildItemPairColumn(labels[1], state.datasetRawFirstRow[rightCol], 'ws-item-pair-right')
    );
  }

  /* ── Data Fairness exception: output-role prefill (013 FR-003g-5) ────
     sanitizeRecordForAnnotator() (data.js) is the actual enforcement
     boundary: it strips every field that is NOT declared in
     profile.fieldRoleMap at all, hiding any undeclared ground truth from
     the annotator/reviewer. That stays unconditional.
     Fields that ARE explicitly declared 'output' role are, by definition,
     annotator-visible preannotation scaffolding, not held-out ground
     truth -- 013 FR-003g-5 requires this to prefill the corresponding
     input UI for every output type ("single_label 預選匹配的標籤；
     single_dim 滑桿設於實際分數值"), mirroring task-new Step 2's own
     preview via the shared engine's initPreviewState()
     (task-config.engine.js:1824). This applies uniformly across all 8
     output types -- entity_recognition/relation_identification's
     list-of-object columns, free_text/single_label's scalar columns, and
     single_dim/multi_label/multi_dim/sequence_tagging alike -- keyed
     purely off fieldRoleMap, never off task_id or output-type name.
     ANNOTATOR ONLY (issue singyichen/label-suite#161). The reviewer reviews one annotator's
     submitted answer, and FR-044a's seed precedence has no dataset-column
     term at all -- but every engine renderer default-merges from
     getOutputFieldValue(), which reads these very columns off
     datasetRawFirstRow. Re-injecting them for a reviewer therefore let the
     creator's gold value win wherever the annotator's own answer did not
     fill the slot: on T001/sent-001 the panel showed `positive` while the
     reviewed annotator had submitted `negative`, so the reviewer approved
     an answer nobody gave and FR-051/FR-052's review-unit status was
     computed off that wrong comparison (AC-3.35). Withholding the columns
     at the record boundary fixes every output type at once, because all
     nine prefill readers funnel through getOutputFieldValue(); a per-type
     guard would have to be re-added for each new type. */
  function buildAnnotatorRecord(record, profile) {
    var sanitized = window.LabelSuiteAnnotationWorkspaceData.sanitizeRecordForAnnotator(
      record,
      profile.fieldRoleMap
    );
    if (currentRole !== 'reviewer') {
      Object.keys(profile.fieldRoleMap || {}).forEach(function (col) {
        if (profile.fieldRoleMap[col] !== 'output') return;
        if (record[col] === undefined) return;
        /* 整份資料集有任何一筆沒有值，整欄都不預填；空的清單算有值（規格 04-02 §預填 第 12 條，Q68）。 */
        if (!window.LabelSuiteWorkspaceSpans.isCompleteColumn(profile.datasetRecords, col)) return;
        sanitized[col] = deepClone(record[col]);
      });
    }
    return window.LabelSuiteWorkspaceSpans.toHalfOpenRecord(sanitized);
  }

  /* ── TaskProfile / sample state ──────────────────────────────────── */
  var currentProfile = null;
  var currentRole = 'annotator';
  var currentRunType = 'dry_run';
  /* {annotatorId, reviewerId} resolved from the query params in boot();
     every submission-store call carries it so the workspace and the list it
     came from address the same bucket (spec 015 v3.8.0, FR-049). */
  var currentIdentity = null;
  var currentSampleId = null;
  var sampleAnswers = {};

  function deepClone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  /* The in-memory answer snapshot is keyed by REVIEW UNIT, not by sample
     (spec 015 v4.3.0, FR-056): a reviewer moving from sent-001 × kioleemg12
     to sent-001 × 113450022 stays on the same sample_id, so a sample-keyed
     map handed the second annotator the corrections made to the first --
     the reviewer would see their own edit attributed to someone who never
     gave it. For annotators the two keys are identical by construction
     (one unit per record), so their behaviour is unchanged. */
  function unitKey(sampleId, annotatorId) {
    if (currentRole !== 'reviewer') return String(sampleId);
    return String(sampleId) + '::' + (annotatorId || currentAnnotatorId());
  }

  /* 審核員與專案負責人看到的人只有姓名（規格 04-02 §審核員視角的左欄 第 17 條，Q89；§例外處置畫面的外殼 第 9 條）；標記員照舊。
     回傳 { name, code }：帳號已刪除、或同一筆還有同名的標記員時才有短碼。 */
  function personParts(id, sampleId, otherIds) {
    if (currentRole === 'annotator') return { name: String(id), code: '' };
    var siblingIds = sampleId == null ? [] : window.LabelSuiteAnnotationWorkspaceData.getReviewUnitRows(
      currentProfile.id, currentRunType, String(sampleId), state.selectedOutputTypes
    ).map(function (row) { return row.annotator; });
    return window.LabelSuiteWorkspaceDemo.personParts(currentProfile, id, siblingIds.concat(otherIds || []), t('deletedAnnotator'));
  }
  /* 標記員、審核員與裁定的人寫在一起的地方（例外處置、衝突歷程、操作紀錄）：不同角色的人同名時，兩邊都加短碼。 */
  function partyLabel(id) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var others = data.getReviewUnitRows(currentProfile.id, currentRunType, currentSampleId, state.selectedOutputTypes)
      .reduce(function (ids, row) {
        return ids.concat(data.readReviewerSubmissions(currentProfile.id, currentRunType, currentSampleId, { annotatorId: row.annotator })
          .map(function (submission) { return submission.reviewerId; }));
      }, data.taskArbiterRoster(currentProfile.id)).filter(function (other) { return !data.isSamePerson(currentProfile.id, other, id); });
    var parts = personParts(id, currentSampleId, others);
    return parts.code ? parts.name + ' ' + parts.code : parts.name;
  }
  function annotatorLabel(id, sampleId) {
    var parts = personParts(id, sampleId);
    return parts.code ? parts.name + ' ' + parts.code : parts.name;
  }

  function snapshotCurrentSample() {
    if (!currentSampleId) return;
    sampleAnswers[unitKey(currentSampleId)] = {
      previewState: deepClone(state.previewState),
      previewEntities: deepClone(state.previewEntities),
      previewTriples: deepClone(state.previewTriples),
      prefillErrors: deepClone(state.prefillErrors),
      prefillMismatch: deepClone(state.prefillMismatch),
      previewBypass: deepClone(state.previewBypass),
      bypassReasons: deepClone(state.bypassReasons),
      linkedClearedTriples: state.linkedClearedTriples,
      relDraft: deepClone(state.relDraft),
      activeEntityType: state.activeEntityType,
      previewInited: state.previewInited,
    };
  }

  function restoreSample(sampleId) {
    /* 圈選到一半的範圍屬於上一筆的文本，不帶到下一筆。 */
    state.relSel = null;
    state.relMsg = '';
    var snap = sampleAnswers[unitKey(sampleId)];
    /* FR-026 cross-visit restore: with no in-memory snapshot (fresh page
       load), an annotator's persisted answers -- saved draft or earlier
       submission -- seed the controls instead of a blank state.
       Annotator-only: reviewer mode seeds from the annotator's submission
       via seedReviewState(), never from the reviewer's own bucket. */
    if (!snap && currentRole === 'annotator') {
      var stored = window.LabelSuiteAnnotationWorkspaceData.getSampleAnswers(
        currentProfile.id,
        currentRole,
        currentRunType,
        sampleId,
        currentIdentity
      );
      if (stored && stored.previewState) {
        snap = {
          previewState: stored.previewState,
          previewEntities: stored.previewEntities || [],
          previewTriples: stored.previewTriples || [],
          previewBypass: stored.previewBypass || {},
          bypassReasons: stored.bypassReasons || {},
          relDraft: { e1: null, rel: null, e2: null },
          activeEntityType: null,
          /* Restored answers must not be overwritten by the engine's
             prefill re-seed on first render. */
          previewInited: true,
        };
      }
    }
    if (snap) {
      state.previewState = deepClone(snap.previewState);
      state.previewEntities = deepClone(snap.previewEntities);
      state.previewTriples = deepClone(snap.previewTriples);
      state.prefillErrors = deepClone(snap.prefillErrors || {});
      state.prefillMismatch = deepClone(snap.prefillMismatch || {});
      state.previewBypass = deepClone(snap.previewBypass);
      state.bypassReasons = deepClone(snap.bypassReasons || {});
      state.linkedClearedTriples = snap.linkedClearedTriples || 0;
      state.relDraft = deepClone(snap.relDraft);
      state.activeEntityType = snap.activeEntityType;
      state.previewInited = snap.previewInited;
    } else {
      state.previewState = {};
      state.previewEntities = [];
      state.previewTriples = [];
      state.prefillErrors = {};
      state.prefillMismatch = currentRole === 'annotator' ? window.LabelSuiteWorkspaceSpans.prefillMismatches() : {};
      state.previewBypass = {};
      state.bypassReasons = {};
      state.linkedClearedTriples = 0;
      state.relDraft = { e1: null, rel: null, e2: null };
      state.activeEntityType = null;
      state.previewInited = false;
    }
  }

  function seedEngineState(profile) {
    state.lang = state.lang || 'zh';
    state.selectedOutputTypes = profile.outputs.map(function (out) {
      return out.type;
    });
    state.outputConfigs = {};
    profile.outputs.forEach(function (out) {
      state.outputConfigs[out.type] = normalizeOutputConfig(out.type, out.config || {}, state.lang);
    });
    state.taskInputTypes = profile.taskInputTypes || ['single_item'];
    state.itemPairLabels = profile.itemPairLabels || null;
    state.columnOutputTypeMap = {};
    state.datasetFiles = [{ name: profile.datasetFileName || 'dataset.json' }];

    var sanitizedRecords = profile.datasetRecords.map(function (record) {
      return buildAnnotatorRecord(record, profile);
    });
    state._datasetRoots = [sanitizedRecords];
    state.datasetRecordPath = '$';
    state.fieldRoleMap = {};
    analyzeDataset();
    /* Wholesale-assign the profile's declared roles; getFieldsByRole()
       only ever consults roles for columns present in
       datasetParsedColumns, so a role entry pointing at a column that was
       stripped out during sanitization (i.e. any 'output'-role column) is
       simply never visited -- see task-config.engine.js:getFieldsByRole. */
    state.fieldRoleMap = Object.assign({}, profile.fieldRoleMap);
    /* getDatasetPreviewText() (engine.js) joins every 'input'-role column's
       String(value) into one preview-text blob. That's only meaningful for
       scalar (string-able) columns; an 'input'-role column whose value is
       a plain object or a pure-value array (e.g. sequence_tagging's sibling
       pre-tokenized `tokens` column, kept alongside `text`) gets
       Array#toString()'d into comma-joined garbage and silently corrupts the
       token count. Demote any 'input' role whose first record's value is
       such a non-scalar so it's excluded from that join -- a generic guard
       (not just `tokens`) affecting only getFieldsByRole('input')/preview-text
       joining; datasetRawFirstRow and datasetParsedColumns are unaffected.
       An object array (e.g. a dialogue's `utterances`) is exempt: the engine
       renders it per element (dialogue thread or raw JSON, issue singyichen/label-suite#1341 D6)
       and its joined text comes from dialogueJoinedText, never String(). */
    var firstRawRow = state.datasetRawFirstRow || {};
    Object.keys(state.fieldRoleMap).forEach(function (col) {
      if (state.fieldRoleMap[col] !== 'input') return;
      var v = firstRawRow[col];
      if (v !== null && typeof v === 'object' && !isObjectArrayValue(v)) delete state.fieldRoleMap[col];
    });
    state.dialogueFields = profile.dialogueFields || null;
    state.prefillFields = profile.prefillFields || null;
    state.incompletePrefillColumns = {};
    Object.values(profile.prefillFields || {}).forEach(function (col) {
      if (!window.LabelSuiteWorkspaceSpans.isCompleteColumn(profile.datasetRecords, col)) state.incompletePrefillColumns[col] = true;
    });
  }

  /*
   * Entry breadcrumb (issue singyichen/label-suite#456, FR-080). The workspace shell carries no
   * page header, so without this nothing on screen names the task or the
   * run: FR-064's context banner is scoped to one review unit and never
   * carries the task name, leaving two deep-linked demo tasks visually
   * identical. Every level is derived from the URL context, so a cold deep
   * link renders the same trail as an in-app navigation (FR-080 AC-4.31).
   *
   * Level 1 links to the dashboard rather than to a task-less
   * annotation-list.html, because that URL is a not-found state whose own
   * recovery CTA already points at the dashboard.
   */
  /* FR-081 (issue singyichen/label-suite#456 AC-4): annotation-list.html's UXC-11 view state rides
     in on the URL and has to ride back out, or a return link drops the user
     on an unfiltered page 1 -- exactly the page someone who filtered their
     way to this unit does not want. The other two return paths (the sidebar's
     標記作業 link and boot()'s unknown-task_id redirect) forward
     window.location.search verbatim and inherit it for free; the paths that
     rebuild their query from scratch all come through here, so every
     "back to the list" on screen resolves to the same place. */
  var LIST_VIEW_STATE_KEYS = ['status', 'q', 'limit', 'page'];
  /* FR-049 (issue singyichen/label-suite#545): the identity pair is what decides WHICH SUBMISSION
     BUCKET each page reads, so it has to make the return trip for the same
     reason the view state above does -- a visitor who is not the default
     roster identity would otherwise land on a list computing someone else's
     progress under their own name. Forwarded, never stamped: FR-049 gives an
     absent param the meaning "fall back to the default identity", and the
     two pages only agree on that while the absence is preserved. */
  var LIST_IDENTITY_KEYS = ['annotator_id', 'reviewer_id'];

  function buildListReturnUrl() {
    var listParams = new URLSearchParams();
    listParams.set('task_id', currentProfile.id);
    listParams.set('role', currentRole);
    listParams.set('run_type', currentRunType);
    var incoming = new URLSearchParams(window.location.search);
    LIST_VIEW_STATE_KEYS.concat(LIST_IDENTITY_KEYS).forEach(function (key) {
      var value = incoming.get(key);
      if (value) listParams.set(key, value);
    });
    return 'annotation-list.html?' + listParams.toString() + window.LabelSuiteOwnAnnotation.demoQuery();
  }

  /* 自己也被指派標記這一筆、還沒送出（規格 04-02 §進不來的時候：導回清單 第 10 條）。負責人的例外處置照同一條。 */
  function isOwnAnnotationPending(sampleId) {
    return currentRole !== 'annotator' && window.LabelSuiteOwnAnnotation.isPending(currentProfile.id, currentRunType, sampleId,
      currentRole === 'reviewer' ? currentIdentity.reviewerId : window.LabelSuiteAnnotationWorkspaceData.DEFAULT_PROJECT_LEADER_ID);
  }

  function buildOwnAnnotationFirstUrl() {
    return currentRole === 'project_leader' ? buildExceptionPoolUrl(currentProfile.id) : buildListReturnUrl() + '&notice=own_annotation_first';
  }

  /* 開著的時候才輪到自己標（第 11 條）：送出被拒絕、什麼都不寫入，選好的決策留在草稿裡。 */
  function refuseSubmitForOwnAnnotation() {
    window.LabelSuiteOwnAnnotation.assignOpenSampleIfLater(currentSampleId);
    if (!isOwnAnnotationPending(currentSampleId)) return false;
    clearUnsaved();
    discardReviewEdits();
    window.location.href = buildOwnAnnotationFirstUrl();
    return true;
  }

  /* One place for the FR-099 §5 no-actionable exit URL, shared by the
     auto-advance exit and the finalized card's zero-state link (FR-100 §4). */
  function buildNoActionableListUrl() {
    return buildListReturnUrl() + '&notice=no_actionable_review';
  }

  /* 專案負責人進不了標記清單，他的來處是任務詳情的最終例外池（規格 04-02 §入口麵包屑的第三層 第 8 條）。 */
  function buildExceptionPoolUrl(taskId) {
    return '../task-management/task-detail.html?task_id=' + encodeURIComponent(taskId)
      + '&task_role=project_leader&tab=annotation-progress' + window.LabelSuiteOwnAnnotation.demoQuery() + '#final-exception-pool';
  }

  function renderEntryBreadcrumb() {
    var nav = document.getElementById('entryBreadcrumb');
    if (!nav) return;
    nav.innerHTML = '';

    /* FR-095 (issue singyichen/label-suite#994; gap closed by issue singyichen/label-suite#922 for the THIRD segment
       only): a project leader on this screen is doing FR-095's final
       exception disposition, not annotation, so this FIRST segment's
       work-area label must not fall into the annotator else-branch either. */
    var workAreaKey = currentRole === 'reviewer'
      ? 'crumbWorkAreaReviewer'
      : currentRole === 'project_leader'
        ? 'crumbWorkAreaProjectLeader'
        : 'crumbWorkAreaAnnotator';
    appendCrumbLink(nav, '../dashboard/dashboard.html', t(workAreaKey));
    appendCrumbSep(nav);
    appendCrumbLink(nav, currentRole === 'project_leader' ? buildExceptionPoolUrl(currentProfile.id) : buildListReturnUrl(),
      /* 任務名稱只有一個，切換語言時不變（規格 04-02 §入口麵包屑的第三層 第 4 條）。 */
      t('crumbTaskTpl')
        .replace('{name}', currentProfile.nameZh)
        .replace('{run}', t(currentRunType === 'official_run' ? 'unitCtxRunOfficial' : 'unitCtxRunDry')));
    nav.lastChild.className = 'breadcrumb-task';
    nav.lastChild.title = nav.lastChild.textContent;
    appendCrumbSep(nav);

    /* An annotator IS the annotator, so naming them back at themselves adds
       a level that carries no information. They also get a QUEUE POSITION
       rather than the raw record id: on seeds like T011/T012 the id field is
       unassigned metadata (`ID`, `article_id`), and Data Fairness forbids
       unassigned fields from reaching annotator-facing DOM (FR-023/FR-024M).
       A reviewer addresses a named unit and is not under that restriction. */
    var current = document.createElement('span');
    current.setAttribute('aria-current', 'page');
    if (currentRole === 'reviewer') {
      current.textContent = t('crumbUnitTpl')
        .replace('{sample}', currentSampleId)
        .replace('{annotator}', annotatorLabel(currentAnnotatorId(), currentSampleId));
    } else if (currentRole === 'project_leader') {
      /* FR-095 (issue singyichen/label-suite#907; gap closed by issue singyichen/label-suite#922): a project leader on
         this screen addresses the same (sample, annotator) pair
         pendingExceptionQueue()/renderExceptionQueueList() key their rows by
         -- never a dataset record position, which is the ANNOTATOR's
         workload shape this role has none of. */
      current.textContent = t('crumbExceptionUnitTpl')
        .replace('{sample}', currentSampleId)
        .replace('{annotator}', annotatorLabel(currentAnnotatorId(), currentSampleId));
    } else {
      var records = currentProfile.datasetRecords || [];
      var idx = 0;
      for (var i = 0; i < records.length; i += 1) {
        if (window.LabelSuiteAnnotationWorkspaceData.getRecordId(records[i], i) === currentSampleId) {
          idx = i;
          break;
        }
      }
      current.textContent = t('crumbSamplePosTpl')
        .replace('{i}', String(idx + 1))
        .replace('{n}', String(records.length));
    }
    nav.appendChild(current);
  }

  function appendCrumbLink(nav, href, text) {
    var link = document.createElement('a');
    link.href = href;
    link.textContent = text;
    nav.appendChild(link);
  }

  function appendCrumbSep(nav) {
    var sep = document.createElement('span');
    sep.className = 'breadcrumb-sep';
    sep.setAttribute('aria-hidden', 'true');
    sep.textContent = '\u203A';
    nav.appendChild(sep);
  }

  /* 打開這一筆時讀到的原因，先後照規格 04-02 §作答被鎖住的兩種情況 第 3、14 條：'finalized'（已定稿，只有正式標記）、
     'round_closed'（這一回合已經結束）、'under_review'（審核中），沒有是 null。
     開著的時候才被鎖住的不會自己知道：按儲存、送出或切回頁籤時才重讀（第 17 條，refreshLock()）。 */
  var openedLockReason = null;
  function readLockReason() {
    if (currentRole !== 'annotator') return null;
    var reason = window.LabelSuiteAnnotationWorkspaceData.getAnnotatorLockReason(
      currentProfile.id, currentRunType, currentSampleId, currentIdentity
    );
    /* PROTOTYPE-ONLY（sim_state=round_closed）：示範任務沒有「回合已經結束、還沒開始下一回合」的狀態。 */
    return currentProfile.roundClosed && reason !== 'finalized' ? 'round_closed' : reason;
  }
  function getCurrentSampleLockReason() { return openedLockReason; }
  /* 兩種鎖有鎖定提示；回合已經結束只有操作列上方那一行。 */
  function isCurrentSampleAnnotatorLocked() {
    return openedLockReason === 'finalized' || openedLockReason === 'under_review';
  }

  /* 按快捷鍵或沒有寫入時的通知，色調同鎖定提示（第 2 條）；沒存的內容被清掉時多接一句（第 17 條）。 */
  function showLockToast(lostInput) {
    var isReview = openedLockReason === 'under_review';
    var key = isReview ? 'annotatorUnderReviewToast' : 'annotatorFinalizedToast';
    showToast(function () { return lostInput ? t('annotatorLockNotStored').replace('{refused}', t(key)) : t(key); }, isReview ? 'warning' : 'info');
  }

  /* 開啟之後有沒有改過這一筆。只比答案、「無法判定」與它的理由；選單開著、搜尋的字、圈選到一半的範圍都不算作答。 */
  var openedAnswer = '';
  var unsavedSamples = {};
  function answerText() {
    var payload = collectAnswerPayload();
    return JSON.stringify(state.selectedOutputTypes.map(function (outKey) {
      return [
        window.LabelSuiteAnnotationWorkspaceData.convertSubmissionAnswer(outKey, payload),
        !!payload.previewBypass[outKey],
        payload.bypassReasons[outKey] || '',
      ];
    }));
  }
  function hasUnsavedAnswer() {
    return unsavedSamples[unitKey(currentSampleId)] === true || answerText() !== openedAnswer;
  }
  function forgetUnsavedAnswer() {
    delete unsavedSamples[unitKey(currentSampleId)];
    openedAnswer = answerText();
  }

  /* 重讀鎖定的原因；剛剛才被鎖住時換成只能看的樣子並回傳 true，按下的動作就不再寫入（第 17 條）。 */
  function refreshLock(isSubmit) {
    var reason = readLockReason();
    if (currentRole !== 'annotator' || reason === openedLockReason) return false;
    var isEdited = hasUnsavedAnswer();
    openedLockReason = reason;
    if (reason === null) return false;
    /* 回合已經結束：沒存的內容還看得到，不清掉、不跳通知（第 14 條）。 */
    if (reason !== 'round_closed') {
      if (!isEdited && isSubmit) {
        clearUnsaved();
        goToNextUnit();
        return true;
      }
      delete sampleAnswers[unitKey(currentSampleId)];
      restoreSample(currentSampleId);
      delete unsavedSamples[unitKey(currentSampleId)];
      clearUnsaved();
    }
    renderWorkspace();
    if (reason !== 'round_closed') {
      openedAnswer = answerText();
      if (isEdited) showLockToast(true);
    }
    return true;
  }

  /* This function's two callers
     (wsSaveBtn, wsSubmitBtn) are static page-level elements this lock is the
     SOLE owner of `disabled` for -- confirmed by inspecting every other
     write site in this file: neither button has any other persistent
     disabled-setting logic (wsSubmitBtn's busy-flag toggle in handleSubmit()
     sets disabled=true then always resets it to false before every return,
     synchronously, so it never survives past that one call). Because these
     two elements are never recreated (no engine rebuilds them the way
     #annotationPreview's subtree is rebuilt every render), restoring
     disabled=false on unlock is required, not optional -- without it, a
     button left disabled=true by a locked sample would stay stuck disabled
     forever after navigating to an unlocked sample, since nothing else
     would ever flip it back. */
  function setControlLocked(elementId, locked) {
    var el = document.getElementById(elementId);
    if (!el) return;
    el.disabled = locked;
    if (locked) el.setAttribute('aria-disabled', 'true');
    else el.removeAttribute('aria-disabled');
  }

  /* Lucide `lock` (ADR-030); static markup, no user data interpolated. */
  var LOCK_SVG = '<svg class="ws-lock-icon" width="{size}" height="{size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';

  var LOCK_NOTICE_ID = 'wsLockNotice';
  function renderAnnotatorFinalizedLock() {
    var scroll = document.getElementById('contentScroll');
    var preview = document.getElementById('annotationPreview');
    var existingNotice = document.querySelector('[data-testid="ws-annotator-finalized-notice"]');
    if (existingNotice) existingNotice.remove();

    var lockReason = getCurrentSampleLockReason();
    if (isCurrentSampleAnnotatorLocked() && scroll && preview) {
      var noticeKey = lockReason === 'under_review' ? 'annotatorUnderReviewNotice' : 'annotatorFinalizedNotice';
      var notice = document.createElement('div');
      notice.setAttribute('data-testid', 'ws-annotator-finalized-notice');
      notice.setAttribute('data-lock-reason', lockReason);
      notice.id = LOCK_NOTICE_ID;
      notice.className = 'content-card ws-finalized-notice';
      notice.innerHTML = LOCK_SVG.replace(/\{size\}/g, '18')
        + '<div><div class="ws-finalized-notice-title"></div>'
        + '<div class="ws-finalized-notice-desc"></div></div>';
      notice.querySelector('.ws-finalized-notice-title').textContent = t(noticeKey + 'Title');
      notice.querySelector('.ws-finalized-notice-desc').textContent = t(noticeKey + 'Desc');
      scroll.insertBefore(notice, preview);
    }

    setControlLocked('wsSaveBtn', lockReason !== null);
    setControlLocked('wsSubmitBtn', lockReason !== null);
    window.LabelSuiteWorkspaceReadOnly.set(preview, lockReason !== null, t('wsAnswerChosen'));
  }

  /* 任務設定讀到了，但沒有輸出類型，或某一種必填的清單是空的（標籤、實體類型、維度）。 */
  function isTaskIncomplete() {
    return state.selectedOutputTypes.length === 0 || state.selectedOutputTypes.some(function (outKey) {
      var config = state.outputConfigs[outKey] || {};
      return ['label_options', 'entities', 'dimensions'].some(function (key) {
        return Array.isArray(config[key]) && config[key].length === 0;
      });
    });
  }

  function renderTaskIncomplete() {
    var preview = document.getElementById('annotationPreview');
    preview.textContent = '';
    preview.appendChild(window.LabelSuiteWorkspaceSpans.alertBox('ws-task-incomplete', 'alert', [t('wsTaskIncomplete')]));
  }

  function renderWorkspace() {
    renderEntryBreadcrumb();
    if (currentRole === 'reviewer') {
      renderReviewerWorkspace();
    } else if (currentRole === 'project_leader') {
      renderExceptionPoolScreen();
    } else if (isTaskIncomplete()) {
      renderTaskIncomplete();
    } else {
      /* patched: original render + testid patches + question/annotation
         card regrouping (patchedUpdateAnnotationPreview above) */
      updateAnnotationPreview();
      renderAnnotatorFinalizedLock();
    }
    renderSampleList();
    renderSampleNav();
    renderHistoryPanel();
    renderAutosaveStatus();
  }

  /* The unit the left column, the nav and the review card all address
     (spec 015 v4.3.0, FR-056). For a reviewer it is sample × annotator --
     the same flattening annotation-list.html applies, off the same
     getReviewUnitRows() roster (issue singyichen/label-suite#792, design.md D1: mock rows plus
     any annotator who submitted for real but has no mock row), so the two
     pages can never disagree on how many units a task holds. For an
     annotator the record IS the unit, which is why every annotator-facing
     behaviour below is unchanged.
     issue singyichen/label-suite#956: this is the FULL, unfiltered unit universe -- do not narrow
     it here. isCurrentUnitAssigned() below feeds this same universe into
     getAssignedReviewUnits(), and how many units someone holds decides who
     gets the next one, so a pre-filtered universe would corrupt its answer
     for everyone. buildUnits() (below) is the one that narrows the reviewer's
     own left column/nav, via filterUnitsToAssigned(). */
  function enumerateReviewUnits() {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var units = [];
    currentProfile.datasetRecords.forEach(function (record, idx) {
      var recordId = data.getRecordId(record, idx);
      if (currentRole !== 'reviewer') {
        units.push({ record: record, recordId: recordId, annotatorId: currentAnnotatorId() });
        return;
      }
      data.getReviewUnitRows(currentProfile.id, currentRunType, recordId, state.selectedOutputTypes).forEach(function (row) {
        units.push({ record: record, recordId: recordId, annotatorId: row.annotator });
      });
    });
    return units;
  }

  /* issue singyichen/label-suite#956 (FR-093): mirrors annotation-list.html's
     filterToAssignedUnits() -- a reviewer's left column/nav carries only the
     units the system assigned to THEM, not every unit in the task. Must be
     called with the FULL unit universe (enumerateReviewUnits()'s output),
     never a pre-filtered one; see that function's comment for why. */
  function filterUnitsToAssigned(units) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var assigned = data.getAssignedReviewUnits(
      currentProfile.id, currentRunType, currentIdentity.reviewerId,
      units.map(function (unit) {
        return { sample_id: unit.recordId, annotator_id: unit.annotatorId };
      }));
    /* NUL-joined: no sample or annotator id can contain one, so two
       different units can never collide onto the same key (matches
       annotation-list.html's filterToAssignedUnits()). */
    var mine = {};
    assigned.forEach(function (unit) {
      mine[unit.sample_id + '\u0000' + unit.annotator_id] = true;
    });
    return units.filter(function (unit) {
      if (mine[unit.recordId + '\u0000' + unit.annotatorId] === true) return true;
      /* FR-060: an eligible arbiter for a disputed unit is never that
         unit's FR-093 assignee (the assignee is exactly who holds the
         submission the arbiter must not have), so filtering to assignees
         alone would hide every unit this reviewer could arbitrate. Mirrors
         annotation-list.html's `arbiterEntry` disjunct. */
      if (reviewUnitState(unit) === data.REVIEW_UNIT_STATUS.DISPUTED &&
        data.isArbiterCandidate(currentProfile.id, currentRunType, unit.recordId, unitIdentity(unit))) {
        return true;
      }
      /* issue singyichen/label-suite#956 sticky visibility (issue singyichen/label-suite#1000: promoted to permanent
         sticky, superseding the isCurrentUnit() scoping this disjunct used
         to carry): the moment this arbiter submits their arbitration vote
         on a unit, the unit's status moves off DISPUTED (or is already
         voted on by this arbiter), so the disjunct above stops matching and
         the unit would silently drop out of this arbiter's own left
         column -- breaking issue singyichen/label-suite#722's progress counter, whose
         denominator is this same enumerated list. issue singyichen/label-suite#956 originally
         scoped this disjunct to isCurrentUnit(): only the unit the arbiter
         had open right now stuck, and every OTHER unit this arbiter had
         ever voted on (e.g. T015's ofs-03-arbitrated-gold, from a past,
         already-closed dispute) went back to being filtered out the
         instant the arbiter navigated away. issue singyichen/label-suite#1000 overturns that
         scoping as too narrow -- any unit this arbiter has ever submitted
         an arbitration vote for now stays in their left column
         permanently, current unit or not. isArbitrationSubmitted() itself
         is still what keeps this from over-matching: a roster-wide arbiter
         merely `isArbiterCandidate()`-eligible for a unit they never
         actually voted on gets `false` here (that unit is only visible
         while still DISPUTED, via the disjunct above), and an ordinary
         reviewer -- never an arbiter, never a voter on any dispute -- gets
         `false` for every unit, so this disjunct never fires for them at
         all. Reuses isArbitrationSubmitted() (same call already used by
         countSubmittedUnits() above) rather than re-deriving "has this
         arbiter voted" here. */
      return data.isArbitrationSubmitted(
        currentProfile.id, currentRunType, unit.recordId, unitIdentity(unit), state.selectedOutputTypes);
    });
  }

  function buildUnits() {
    var units = enumerateReviewUnits();
    return currentRole === 'reviewer' ? filterUnitsToAssigned(units) : units;
  }

  function unitIdentity(unit) {
    if (currentRole !== 'reviewer') return currentIdentity;
    return { annotatorId: unit.annotatorId, reviewerId: currentIdentity.reviewerId };
  }

  /* REVIEW_UNIT_STATUS -> i18n key, shared by the context banner (FR-064)
     and the reviewer left column (issue singyichen/label-suite#309): both must speak the same
     vocabulary annotation-list settled on. issue singyichen/label-suite#596 narrowed that
     vocabulary to THREE states -- 已同意／已修改 only ever described a unit
     waiting for more reviewers to reach a quorum, and FR-093 gives every
     unit exactly one reviewer, so there is nothing left for them to name. */
  var REVIEW_STATE_I18N_KEYS = {
    pending: 'unitStatePending',
    disputed: 'unitStateDisputed',
    finalized: 'unitStateFinalized',
  };

  /* Mirrors annotation-list's buildReviewUnitRows(): getReviewUnitStatus
     returns null while the annotator has no STORED submission, but the mock
     row IS that annotator's answer, so an un-stored unit is still awaiting
     review (pending), not absent. */
  function reviewUnitState(unit) {
    var rawStatus = window.LabelSuiteAnnotationWorkspaceData.getReviewUnitStatus(
      currentProfile.id,
      currentRunType,
      unit.recordId,
      unitIdentity(unit),
      state.selectedOutputTypes
    );
    /* issue singyichen/label-suite#910: single source of truth with reviewUnitBlockReason()'s EMPTY
       check -- see deriveDisplayedReviewUnitStatus(). `|| 'pending'` stays as
       a defensive fallback only; every enumerated unit here already has
       either a real submission or a demo row. */
    return deriveDisplayedReviewUnitStatus(rawStatus, unit.recordId, unit.annotatorId) || 'pending';
  }

  function isCurrentUnit(unit) {
    if (unit.recordId !== String(currentSampleId)) return false;
    return currentRole !== 'reviewer' || unit.annotatorId === currentAnnotatorId();
  }

  function currentUnitIndex(units) {
    for (var i = 0; i < units.length; i++) {
      if (isCurrentUnit(units[i])) return i;
    }
    return 0;
  }

  /* Submissions live in per-identity buckets, so a reviewer walking three
     annotators of one sample has three buckets to consult -- the single
     getSubmittedSampleCount() call the annotator path uses would only ever
     see the annotator the URL happened to open on. */
  function countSubmittedUnits(units) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    if (currentRole !== 'reviewer') {
      /* issue singyichen/label-suite#858: dry_run's nav progress must scope to the CURRENT trial
         round (same round-scoping getCurrentRoundSubmittedCount() already
         applies for task-detail.html, issue singyichen/label-suite#850) -- submissionBucketKey()
         carries no round dimension, so getSubmittedSampleCount() would keep
         counting a prior round's leftover 'submitted' entries once a new
         round starts. official_run submissions carry no trialRound stamp
         at all, so they stay on the unscoped count. */
      if (currentRunType === 'dry_run') {
        return data.getCurrentRoundSubmittedCount(currentProfile.id, currentRole, currentRunType, currentIdentity);
      }
      return data.getSubmittedSampleCount(currentProfile.id, currentRole, currentRunType, currentIdentity);
    }
    return units.filter(function (unit) {
      var identity = unitIdentity(unit);
      /* issue singyichen/label-suite#722: a disputed unit is reviewed by arbitration instead of
         the normal review submit, so an arbiter's progress must also count
         via isArbitrationSubmitted() -- isSampleSubmitted() alone is blind
         to that write path and left arbiter-only participants stuck at 0. */
      return (
        data.isSampleSubmitted(currentProfile.id, 'reviewer', currentRunType, unit.recordId, identity) ||
        data.isArbitrationSubmitted(currentProfile.id, currentRunType, unit.recordId, identity, state.selectedOutputTypes)
      );
    }).length;
  }

  /* Top-of-column sample nav (區塊 B 上方導覽列): prev/next + submitted
     progress. Progress counts THIS role+run's submissions over the seeded
     unit list, matching what the prev/next buttons can actually reach. */
  function renderSampleNav() {
    /* FR-095 (issue singyichen/label-suite#907): a project leader never submits here, so the
       annotator's "{done} / {total} 已送出" counts a write this role cannot
       make. Its nav addresses the exception queue instead: the remaining
       item count, with no progress bar -- the disposed items are already
       gone from the queue, so no honest denominator exists to fill one. */
    if (currentRole === 'project_leader') {
      renderExceptionQueueNav();
      return;
    }
    var units = buildUnits();
    var total = units.length;
    var done = countSubmittedUnits(units);
    if (done > total) done = total;
    /* issue singyichen/label-suite#309: a reviewer's count is reviewed units, not their own
       submissions -- the annotator's N 已送出 wording is wrong for them. */
    setText(
      'wsProgressText',
      t(currentRole === 'reviewer' ? 'wsProgressTextReview' : 'wsProgressText')
        .replace('{done}', String(done))
        .replace('{total}', String(total))
    );
    var pct = total > 0 ? Math.round((done / total) * 100) : 0;
    var fill = document.getElementById('wsProgressFill');
    if (fill) fill.style.width = pct + '%';
    var track = document.getElementById('wsProgressTrack');
    if (track) track.setAttribute('aria-valuenow', String(pct));
    var idx = currentUnitIndex(units);
    var prevBtn = document.getElementById('wsPrevBtn');
    var nextBtn = document.getElementById('wsNextBtn');
    if (prevBtn) prevBtn.disabled = !unitBeside(units, idx, -1);
    if (nextBtn) nextBtn.disabled = !unitBeside(units, idx, 1);
  }

  /* 上一個或下一個開得了的單位：自己還沒送出標記的那幾筆跳過（規格 04-02 §審核員的導覽單位 第 14 條）。
     審核單位用 recordId，例外佇列用 sampleId。 */
  function unitBeside(units, at, delta) {
    for (var i = at + delta; units[i]; i += delta) {
      if (!isOwnAnnotationPending(units[i].recordId || units[i].sampleId)) return units[i];
    }
    return null;
  }

  function exceptionQueueIndex(queue) {
    for (var i = 0; i < queue.length; i++) {
      if (queue[i].sampleId === String(currentSampleId) && queue[i].annotatorId === currentAnnotatorId()) {
        return i;
      }
    }
    return 0;
  }

  function renderExceptionQueueNav() {
    var queue = pendingExceptionQueue();
    setText('wsProgressText', t('exceptionQueueProgressText').replace('{total}', String(queue.length)));
    var track = document.getElementById('wsProgressTrack');
    if (track) track.classList.add('hidden');
    var idx = exceptionQueueIndex(queue);
    var prevBtn = document.getElementById('wsPrevBtn');
    var nextBtn = document.getElementById('wsNextBtn');
    if (prevBtn) prevBtn.disabled = !unitBeside(queue, idx, -1);
    if (nextBtn) nextBtn.disabled = !unitBeside(queue, idx, 1);
  }

  /* Bottom-bar autosave indicator (issue singyichen/label-suite#470): three honest, per-sample
     states -- INITIAL (never saved/submitted, no edit since load), DIRTY
     (edited since load, not yet persisted) and SAVED (the time of an
     actual persisted write, read back via getSampleSavedAt -- never a
     fabricated flash). currentSampleDirty tracks only the CURRENTLY
     DISPLAYED sample so a sample switch cannot carry over another
     sample's dirty state or timestamp; the tab-scoped hasUnsavedChanges
     flag below keeps its own separate UXC-03 navigation-guard meaning.
     Hidden entirely for role=reviewer, who has no 儲存草稿 button and
     persists through persistReviewDraft() instead. */
  var currentSampleDirty = false;
  /* 已經送出、還可以改的那一筆：操作列上方寫明再按一次「送出標記」就是修改（#1442）；兩顆按鈕也用這一行說明。
     「儲存草稿」停用（§儲存草稿與提交 第 8 條）。回合已經結束時這一行寫不能再改，兩顆都停用（§作答被鎖住的兩種情況
     第 14 條）。作答被鎖住時另有鎖定的說明，不寫這一行，兩顆按鈕用鎖定提示說明。 */
  function renderSubmittedNote() {
    var isClosed = getCurrentSampleLockReason() === 'round_closed';
    var isLocked = isCurrentSampleAnnotatorLocked();
    var shown = isClosed || (currentRole === 'annotator' && !isLocked &&
      window.LabelSuiteAnnotationWorkspaceData.isSampleSubmitted(currentProfile.id, currentRole, currentRunType, currentSampleId, currentIdentity));
    var note = document.getElementById('wsActionNote');
    note.textContent = shown ? t(isClosed ? 'wsRoundClosed' : 'wsAlreadySubmitted') : '';
    note.classList.toggle('hidden', !shown);
    document.getElementById('wsActionBar').classList.toggle('has-note', shown);
    if (currentRole === 'annotator') setControlLocked('wsSaveBtn', shown || isLocked);
    ['wsSaveBtn', 'wsSubmitBtn'].forEach(function (id) {
      if (shown || isLocked) document.getElementById(id).setAttribute('aria-describedby', shown ? note.id : LOCK_NOTICE_ID);
      else document.getElementById(id).removeAttribute('aria-describedby');
    });
  }

  function renderAutosaveStatus() {
    renderSubmittedNote();
    var statusEl = document.querySelector('.autosave-status');
    /* FR-095 (issue singyichen/label-suite#907): a project leader persists through
       resolveExceptionPoolItem(), never through 儲存草稿 -- leaving this row
       visible pinned it at 尚未儲存 forever, since getSampleSavedAt() has no
       project_leader submission to read back. Same reason as the reviewer. */
    if (currentRole === 'reviewer' || currentRole === 'project_leader') {
      if (statusEl) statusEl.classList.add('hidden');
      return;
    }
    if (statusEl) statusEl.classList.remove('hidden');
    var dot = document.getElementById('wsAutosaveDot');
    if (!dot) return;
    /* issue singyichen/label-suite#1247: the locked branch replaces the dot with a lock icon; any
       other state must bring the dot back (navigating to an unlocked sample). */
    var lockIcon = statusEl && statusEl.querySelector('.autosave-lock');
    if (lockIcon) lockIcon.remove();
    dot.classList.remove('hidden');
    /* FR-101 (issue singyichen/label-suite#908): finalized takes precedence over dirty/saved/
       initial -- a locked sample never shows an "unsaved changes" or "saved
       at" state again, since no further write can land. */
    if (isCurrentSampleAnnotatorLocked()) {
      dot.className = 'autosave-dot hidden';
      dot.insertAdjacentHTML('afterend', LOCK_SVG.replace(/\{size\}/g, '14').replace('class="ws-lock-icon"', 'class="autosave-lock"'));
      statusEl.setAttribute('data-lock-reason', getCurrentSampleLockReason());
      setText('wsAutosaveLabel', t(getCurrentSampleLockReason() === 'under_review' ? 'wsAutosaveUnderReview' : 'wsAutosaveFinalized'));
      return;
    }
    if (currentSampleDirty) {
      dot.className = 'autosave-dot dirty';
      setText('wsAutosaveLabel', t('wsAutosaveDirty'));
      return;
    }
    var savedAt = window.LabelSuiteAnnotationWorkspaceData.getSampleSavedAt(
      currentProfile.id,
      currentRole,
      currentRunType,
      currentSampleId,
      currentIdentity
    );
    if (savedAt) {
      dot.className = 'autosave-dot saved';
      setText('wsAutosaveLabel', t('wsAutosaveSavedAt').replace('{time}', formatHistoryTime(savedAt)));
    } else {
      dot.className = 'autosave-dot initial';
      setText('wsAutosaveLabel', t('wsAutosaveInitial'));
    }
  }

  /* UXC-03: browser-navigation guard while the work column holds edits
     that 儲存草稿/送出標記 has not persisted (see renderAutosaveStatus for the
     honest, per-sample visible indicator this flag no longer doubles as).
     Any interaction inside .col-content counts as an edit signal; the
     three persistence paths clear it. */
  var hasUnsavedChanges = false;
  function markUnsaved(event) {
    /* 換筆與收合說明不是作答。 */
    if (event.target.closest('.sample-nav') || window.LabelSuiteWorkspaceReadOnly.isOn()) return;
    hasUnsavedChanges = true;
    /* issue singyichen/label-suite#470: the visible indicator must flip to DIRTY on the same
       interaction that arms the navigation guard, not lag behind it. */
    currentSampleDirty = true;
    renderAutosaveStatus();
  }
  /* 這一筆沒有未儲存的了；別筆還留著沒存的，離開時照樣要問。 */
  function clearUnsaved() {
    hasUnsavedChanges = Object.keys(unsavedSamples).length > 0;
    currentSampleDirty = false;
  }
  var workColumn = document.querySelector('.col-content');
  if (workColumn) {
    workColumn.addEventListener('input', markUnsaved, true);
    workColumn.addEventListener('change', markUnsaved, true);
    workColumn.addEventListener('click', markUnsaved, true);
  }
  window.addEventListener('beforeunload', function (event) {
    if (!losesUnsavedWork()) return;
    event.preventDefault();
    event.returnValue = '';
  });
  /* 審核卡的決策會存成草稿，會不見的只有修正內容、沒存下來的決策、還沒送出的裁定（規格 04-02 §決策草稿 第 10 條、
     §仲裁版面 第 20 條）與還沒確認的例外處置（§例外處置畫面的外殼 第 8 條）；「修改我的審核」照舊。 */
  function losesUnsavedWork() {
    if (reviewWorkDiscarded) return false;
    if (currentRole === 'project_leader') return unsavedExceptions().length > 0;
    if (currentRole !== 'reviewer') return hasUnsavedChanges;
    return unsavedReviewUnits().length > 0 || (hasUnsavedChanges && reviewSubmittedEditMode);
  }
  var reviewWorkDiscarded = false;
  window.LabelSuiteSharedSidebar.registerWorkspaceCloseGuard(function (proceed, beforeAsk) {
    var isLeader = currentRole === 'project_leader';
    var names = isLeader ? unsavedExceptions().map(function (item) {
      return item.sampleId + ' · ' + annotatorLabel(item.annotatorId, item.sampleId) + ' · ' + outputLabel(item.outputType);
    }) : currentRole === 'reviewer' ? unsavedReviewUnits().map(function (unit) {
      return unit.recordId + ' · ' + annotatorLabel(unit.annotatorId, unit.recordId);
    }) : [];
    if (!names.length) return true;
    beforeAsk();
    openReviewCloseDialog(names, isLeader ? 'exceptionCloseDesc' : 'reviewCloseDesc', function () {
      reviewWorkDiscarded = true; /* 已經問過了，離開時瀏覽器不再問一次 */
      discardReviewEdits();
      clearUnsaved();
      proceed();
    });
    return false;
  }, losesUnsavedWork);
  /* FR-012 (issue singyichen/label-suite#1075 G2c-1): report this flag into the workspace tab
     bar so a background tab's last-known unsaved state survives after this
     page itself is gone (see sidebar.js's registerWorkspaceUnsavedPredicate). */
  window.LabelSuiteSharedSidebar.registerWorkspaceUnsavedPredicate(function () {
    return currentRole === 'reviewer' ? losesUnsavedWork() || hasUnsentDecisions() : losesUnsavedWork();
  });
  /* 存好的決策草稿關了不會不見，但還沒送出，所以頁籤仍然不會被自動淘汰（規格 04-02 §決策草稿 第 10 條）。
     看存著的草稿，不看有沒有點過畫面。 */
  function hasUnsentDecisions() {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    return buildUnits().some(function (unit) {
      var identity = unitIdentity(unit);
      return !data.getSubmission(currentProfile.id, 'reviewer', currentRunType, unit.recordId, identity) &&
        Object.keys(data.getReviewRowDecisionDraft(currentProfile.id, currentRunType, unit.recordId, identity) || {}).length > 0;
    });
  }

  /* Right-column 歷程 tab (FR-016 / AC-3.8): renders the merged
     annotator+reviewer event chain for the current sample. */
  function formatHistoryTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    function pad(n) { return n < 10 ? '0' + n : String(n); }
    return pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  /* FR-087: an event's answer is shown against the one before it -- the
     first snapshot in a trail has nothing to compare to and reads as whole
     content, every later one reads as before → after for the output types
     that actually changed. Built in a forward pass because the panel paints
     newest-first, and returned by event index so the render loop stays a
     plain map from event to block. Only plain-value output types diff here;
     the position-type comparator is registry-driven and lands with FR-087's
     position half. */
  /* 審核的事件一種輸出類型一筆，只比那一種；其他事件比整份。每一種都和它自己前一次的答案比。 */
  function buildHistoryAnswerBlocks(events) {
    var last = {};
    var hasFirst = false;
    return events.map(function (event) {
      var after = event.result_snapshot;
      if (!after) return null;
      var keys = event.outKey ? [event.outKey] : historyOutputKeys(after).concat(Object.keys(last))
        .filter(function (key, i, all) { return all.indexOf(key) === i; });
      var block = hasFirst ? buildHistoryDiff(keys, last, after) : buildHistorySnapshot(after);
      (hasFirst ? keys : historyOutputKeys(after)).forEach(function (key) { last[key] = after; });
      hasFirst = true;
      return block;
    });
  }

  function historyOutputKeys() {
    var seen = {};
    return Array.prototype.slice.call(arguments).reduce(function (keys, snapshot) {
      /* 實體與三元組不在 previewState 裡，有內容就算這一筆作答的一部分。 */
      Object.keys((snapshot && snapshot.previewState) || {}).concat(
        snapshot && (snapshot.previewEntities || []).length ? 'entity_recognition' : [],
        snapshot && (snapshot.previewTriples || []).length ? 'relation_identification' : []
      ).forEach(function (outKey) {
        if (seen[outKey]) return;
        seen[outKey] = true;
        keys.push(outKey);
      });
      return keys;
    }, []);
  }

  function buildHistorySnapshot(snapshot) {
    var lines = historyOutputKeys(snapshot)
      .map(function (outKey) {
        var described = describeOutputAnswer(outKey, snapshot);
        return described ? historyLabel(outKey) + described : '';
      })
      .filter(Boolean);
    if (!lines.length) return null;
    var block = document.createElement('div');
    block.className = 'history-snapshot';
    block.textContent = lines.join('\n');
    return block;
  }

  var DIFF_KIND_LABELS = {
    added: 'wsHistoryDiffAdded',
    removed: 'wsHistoryDiffRemoved',
    boundary: 'wsHistoryDiffBoundary',
  };

  /* `kind` is null for plain-value diffs: those read as one before/after
     line and have no add/delete/boundary distinction to name. */
  function diffItem(kind, text) {
    var item = document.createElement('div');
    item.className = 'history-diff-item';
    if (kind) {
      var marker = document.createElement('span');
      marker.className = 'history-diff-kind';
      marker.setAttribute('data-diff-kind', kind);
      marker.textContent = t(DIFF_KIND_LABELS[kind]) + ' ';
      item.appendChild(marker);
    }
    var body = document.createElement('span');
    body.textContent = text;
    item.appendChild(body);
    return item;
  }

  /* FR-087: position-bearing types list one row per item, so a boundary that
     moved is visible even when the item count did not change. The comparison
     itself is the shared one -- this only decides how a change reads. */
  function positionalDiffItems(outKey, changes) {
    return changes.map(function (change) {
      var item = change.item;
      if (outKey === 'relation_identification') {
        return diffItem(change.kind, historyLabel(outKey) + (change.from ? tripleWithType(change.from, ' → ') + ' ➔ ' : '')
          + tripleWithType(item, ' → '));
      }
      return diffItem(change.kind, historyLabel(outKey) + (item.type || item.label) + ' '
        + (item.text || window.LabelSuiteWorkspaceSpans.spanText(item)) + ' '
        + (change.from ? placeText(change.from) + ' → ' : '') + placeText(item));
    });
  }

  /* 一個位置的寫法只有這一種，和三元組列表相同：段落的名稱或 `#發言`，加起訖。沒有起訖、
     只記了發言的，寫是哪一則；都沒有就是空字串。 */
  function placeText(slot) {
    if (slot.start == null || slot.end == null) return slot.utt_id != null ? '(#' + slot.utt_id + ')' : '';
    var word = '_ ';
    return fmtRelSpan(Object.assign({}, slot, { text: word })).slice(word.length).trim();
  }

  /* 三元組三個部分各寫文字加位置。存下來的文字可能已經帶著位置，先拿掉再依記下的位置寫，才不會寫兩次或漏寫。 */
  function tripleText(triple, separator) {
    return ['subj', 'rel', 'obj'].map(function (part) {
      var place = placeText({
        start: triple[part + 'Start'], end: triple[part + 'End'], segment: triple[part + 'Segment'], utt_id: triple[part + 'UttId'],
      });
      var word = String(triple[part] == null ? '' : triple[part]);
      if (place && word.slice(-place.length) === place) word = word.slice(0, -place.length).trim();
      return [word, place].filter(Boolean).join(' ');
    }).join(separator);
  }

  /* 逐筆比較的地方要連關係類型一起寫：只差類型的兩筆才看得出不同。 */
  function tripleWithType(triple, separator) {
    return tripleText(triple, separator) + (triple.relType ? ' · ' + triple.relType : '');
  }

  function buildHistoryDiff(outKeys, last, after) {
    var items = [];
    outKeys.forEach(function (outKey) {
      var before = last[outKey];
      var from = describeOutputAnswer(outKey, before);
      var to = describeOutputAnswer(outKey, after);
      /* FR-098 §6: when both snapshots answer but one of them records no place
         at all (gold-shaped plain-string triples), the pair falls back to the
         plain-value line below -- unless that line would read the same on both
         sides although the items differ, such as a changed relation type. */
      var history = window.LabelSuiteAnnotationHistory;
      var changes = history.diffPositional(outKey, before, after);
      var data = window.LabelSuiteAnnotationWorkspaceData;
      if (data.answerToken(outKey, data.convertSubmissionAnswer(outKey, before || {})) ===
          data.answerToken(outKey, data.convertSubmissionAnswer(outKey, after || {}))) return;
      if (changes && (!from || !to || from === to || history.hasComparablePositions(outKey, before, after))) {
        items = items.concat(positionalDiffItems(outKey, changes));
        return;
      }
      if (from === to) return;
      items.push(diffItem(null, historyLabel(outKey) + (from || t('reviewNoAnswer')) + ' → ' + (to || t('reviewNoAnswer'))));
    });
    if (!items.length) return null;
    var block = document.createElement('div');
    block.className = 'history-diff';
    items.forEach(function (item) {
      block.appendChild(item);
    });
    return block;
  }

  /* issue singyichen/label-suite#881: `reason` became a structured history field in FR-089, but
     records written before this fix may still repeat the same text inside
     `summary`. Keep those append-only records intact and normalize only the
     display value. Every known structured reason is removed because one
     reviewer submit can emit multiple per-outKey events that share the same
     legacy summary. The arbitration writer also used an implementation-only
     marker as its summary; it is not user-facing history content. */
  function reasonText(reason) { return window.LabelSuiteAnnotationWorkspaceData.reasonText(reason); }

  /* 操作紀錄寫輸出類型的名稱，不寫鍵名。 */
  function historyLabel(outKey) { return outputLabel(outKey) + (state.lang === 'en' ? ': ' : '：'); }

  /* 事件裁的是哪一項；操作紀錄可能有好幾位標記員的單位，要從那一位的爭議項裡找。 */
  function historyItems(annotatorId) {
    return window.LabelSuiteAnnotationWorkspaceData.getDisputeItems(
      currentProfile.id, currentRunType, currentSampleId, { annotatorId: annotatorId }, state.selectedOutputTypes);
  }

  function historyItem(items, itemId) {
    var outKey = itemId.split('::')[0];
    return items.filter(function (item) { return disputeItemId(item) === itemId; })[0]
      || { outKey: outKey, key: itemId === outKey ? outKey : itemId.slice(outKey.length + 2) };
  }

  function historyItemLabel(itemId, annotatorId) {
    return disputeItemLabel(historyItem(historyItems(annotatorId), itemId));
  }

  /* 「仲裁定案」寫的項目（§操作紀錄裡的每一筆事件 第 11 條）：標記的一段文字只寫那段文字，其他和仲裁版面的標題相同；
     同一個單位有兩項會寫成一樣時，那幾項改用完整標題。 */
  function ruledItemLabel(itemId, annotatorId) {
    var items = historyItems(annotatorId);
    var item = historyItem(items, itemId);
    function shortLabel(other) {
      var value = disputeItemValue(other);
      var isSpan = other.key !== other.outKey && value && value.text != null;
      return isSpan ? outputLabel(other.outKey) + ' · ' + value.text : disputeItemLabel(other);
    }
    var label = shortLabel(item);
    return items.filter(function (other) { return shortLabel(other) === label; }).length > 1 ? disputeItemLabel(item) : label;
  }

  var RULING_SUMMARY_KEYS = { adopt_a: 'wsHistoryAdoptAnnotator', adopt_b: 'wsHistoryAdoptReviewer' };

  function historySummaryForDisplay(event, structuredReasons, annotatorId) {
    var summary = event.summary || '';
    if (event.is_masked) return '';
    if (event.action === 'adjudicated') {
      if (summary.indexOf('arbitration finalized:') === 0) return '';
      /* 仲裁者與專案負責人的裁定寫法相同，是誰裁定的看角色（第 11 條）；舊事件沒有記是哪一項、選了哪一邊就不寫。 */
      var ruledId = event.item_id || (summary.indexOf('leader adjudication: ') === 0 ? summary.slice('leader adjudication: '.length) : '');
      var ruledItem = ruledId ? ruledItemLabel(ruledId, annotatorId) : '';
      if (ruledItem && RULING_SUMMARY_KEYS[event.choice]) return t(RULING_SUMMARY_KEYS[event.choice]).replace('{item}', function () { return ruledItem; });
      /* 兩者皆非沒有定案值，所以沒有結果快照：先一行寫是哪一項，再寫這一句（第 9 條）。 */
      return [ruledItem, event.result_snapshot ? '' : t('wsHistoryNeither')].filter(Boolean).join('\n');
    }
    if (summary.indexOf('exception pool resolved: ') === 0) {
      return historyItemLabel(summary.slice('exception pool resolved: '.length), annotatorId);
    }
    structuredReasons.forEach(function (reason) {
      summary = summary.split(' — ' + reason).join('');
    });
    /* issue singyichen/label-suite#992: translate the "outKey · actorId: decision" line(s) for
       display only -- the persisted event.summary keeps its old internal
       format so existing localStorage data needs no migration. actorId is
       never translated; any line not in this exact shape (e.g. the
       buildHistorySummary() "outKey: describedAnswer" line) passes through
       unchanged. */
    summary = summary.split('\n').map(function (line) {
      var match = /^(.+) · (.+): (approve|modify|bypass)$/.exec(line);
      if (!match) {
        /* 「鍵名: 作答摘要」那一行：存著的格式不變，顯示時換成名稱。 */
        var described = /^([a-z_]+): ([\s\S]*)$/.exec(line);
        return described && window.OUTPUT_TYPE_REGISTRY[described[1]] ? historyLabel(described[1]) + described[2] : line;
      }
      var outKey = match[1];
      var actorId = match[2];
      var decision = match[3];
      var outReg = window.OUTPUT_TYPE_REGISTRY && window.OUTPUT_TYPE_REGISTRY[outKey];
      var outLabel = (outReg && outReg[state.lang]) || outKey;
      var decisionLabel = t(REVIEW_DECISION_LABEL_KEYS[decision]);
      var colon = state.lang === 'zh' ? '：' : ': ';
      return outLabel + ' · ' + partyLabel(actorId) + colon + decisionLabel;
    }).join('\n');
    return summary.trim();
  }

  /* 可以附理由的動作：修正、無法裁決、仲裁與例外池的收尾。 */
  var REASONED_ACTIONS = { modified: true, bypassed: true, adjudicated: true, exception_resolved: true, excluded: true };

  /* 仲裁事件存的角色是審核員，畫面上寫他當時的角色「仲裁者」。 */
  function historyRoleKey(event) {
    if (event.role === 'project_leader') return 'wsHistoryRoleProjectLeader';
    if (event.role !== 'reviewer') return 'wsHistoryRoleAnnotator';
    return event.action === 'adjudicated' ? 'wsHistoryRoleArbiter' : 'wsHistoryRoleReviewer';
  }

  /* 這一筆的事件與各自的答案區塊，舊的在前。專案負責人處置例外、仲裁者看爭議單位時，看得到這一筆
     全部標記員的事件（規格 04-02 §歷程的分層遮蔽 第 2 條，Q47）；差異只在同一個審核單位裡相鄰比對。 */
  function historyTrail() {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var viewer = {
      role: currentRole,
      actorId: currentRole === 'reviewer' ? (currentIdentity && currentIdentity.reviewerId) : currentAnnotatorId(),
    };
    var seesWholeSample = currentRole === 'project_leader' || (currentRole === 'reviewer' &&
      currentReviewUnitStatus() === data.REVIEW_UNIT_STATUS.DISPUTED &&
      data.isArbiterCandidate(currentProfile.id, currentRunType, currentSampleId, currentIdentity));
    var annotatorIds = [currentAnnotatorId()];
    if (seesWholeSample) {
      data.getReviewUnitRows(currentProfile.id, currentRunType, currentSampleId, state.selectedOutputTypes).forEach(function (row) {
        if (annotatorIds.indexOf(row.annotator) < 0) annotatorIds.push(row.annotator);
      });
    }
    var trail = [];
    annotatorIds.forEach(function (annotatorId) {
      var events = window.LabelSuiteAnnotationHistory.collapseHistory(data.getSampleHistory(
        currentProfile.id, currentRunType, currentSampleId, Object.assign({}, currentIdentity, { annotatorId: annotatorId }), viewer));
      var blocks = buildHistoryAnswerBlocks(events);
      var entries = events.map(function (event, i) { return { event: event, annotatorId: annotatorId, answer: blocks[i], leftRelations: [] }; });
      addLeftRelations(entries, annotatorId);
      trail = trail.concat(entries);
    });
    return trail.sort(function (a, b) { return String(a.event.at).localeCompare(String(b.event.at)); });
  }

  /* 讓單位定稿的那一筆事件，摘要後面每一筆一起不列入的關係多一列，字和衝突歷程相同（§操作紀錄裡的每一筆事件
     第 10 條）。那是答案內容，標記員看不到（§歷程的分層遮蔽 第 2 條），他在試標的那一份寫在標記清單的回饋裡。 */
  function addLeftRelations(entries, annotatorId) {
    if (currentRole === 'annotator') return;
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var identity = { annotatorId: annotatorId };
    var types = state.selectedOutputTypes;
    if (data.getReviewUnitStatus(currentProfile.id, currentRunType, currentSampleId, identity, types) !== data.REVIEW_UNIT_STATUS.FINALIZED) return;
    var last = entries.filter(function (entry) {
      return ['adjudicated', 'exception_resolved', 'excluded'].indexOf(entry.event.action) !== -1;
    }).pop();
    if (last) last.leftRelations = data.listLeftRelations(
      data.getUnitResult(currentProfile.id, currentRunType, currentSampleId, identity, types), state.lang);
  }

  function renderHistoryPanel() {
    var container = document.getElementById('wsHistoryContainer');
    if (!container) return;
    while (container.firstChild) container.removeChild(container.firstChild);
    /* FR-090: the viewer is an argument to the data supply layer, not a
       render flag -- a masked event must never reach this function at all. */
    /* issue singyichen/label-suite#601: the reviewer's envelope `submitted` event is folded away
       when their own next act was a decision, so the trail reads as one card
       per thing that happened rather than a bare 送出 beside the decision
       that carries the result. Applied before the answer blocks are built:
       those are indexed by event, and the folded event carries no snapshot
       (the data layer omits it precisely because the decision events hold
       it), so no diff chain is affected. */
    var trail = historyTrail();
    var events = trail.map(function (entry) { return entry.event; });
    if (events.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'empty-state empty-state-compact';
      empty.textContent = t('wsHistoryEmpty');
      container.appendChild(empty);
      return;
    }
    var structuredReasons = events.map(function (event) { return event.reason; }).filter(Boolean);
    var list = document.createElement('div');
    list.className = 'history-list';
    events.slice().reverse().forEach(function (event, reversedIdx) {
      var entry = trail[events.length - 1 - reversedIdx];
      var answer = entry.answer;
      var card = document.createElement('div');
      card.className = 'history-item';
      var header = document.createElement('div');
      header.className = 'history-item-header';
      var actor = document.createElement('span');
      actor.className = 'history-actor';
      /* FR-050: the role alone never answered "who did this" -- an official_run
         trail read 標記員 / 審核員 with no way to tell two reviewers apart.
         Events written before v3.8.0 carry no actorId, so the role stands alone. */
      var roleLabel = t(historyRoleKey(event));
      actor.textContent = event.actorId ? roleLabel + ' · ' + partyLabel(event.actorId) : roleLabel;
      var meta = document.createElement('div');
      meta.className = 'history-meta';
      var time = document.createElement('span');
      time.className = 'history-time';
      time.textContent = formatHistoryTime(event.at);
      var badge = document.createElement('span');
      /* FR-086: the modifier comes from the shared action table, never from a
         render-site branch -- the ternary this replaces mapped every value it
         did not name onto the `submitted` badge, so a `skipped` event read as
         a submission. An action outside the set resolves to '' and keeps the
         neutral base badge. */
      var badgeModifier = window.LabelSuiteAnnotationHistory.badgeClassFor(event.action);
      badge.className = 'history-action-badge' + (badgeModifier ? ' ' + badgeModifier : '');
      badge.setAttribute('data-action', event.action);
      badge.textContent = window.LabelSuiteAnnotationHistory.actionLabelFor(event.action);
      meta.appendChild(time);
      meta.appendChild(badge);
      header.appendChild(actor);
      header.appendChild(meta);
      card.appendChild(header);
      var visibleSummary = historySummaryForDisplay(event, structuredReasons, entry.annotatorId);
      /* issue singyichen/label-suite#901: a modified event's structured diff already names the
         output key, decision result and before/after values. Keep summary in
         storage, but render it only as a compatibility fallback when that
         diff cannot be produced. Other actions keep their existing rules. */
      var hasStructuredDiff = answer && answer.classList.contains('history-diff');
      if (visibleSummary && !(event.action === 'modified' && hasStructuredDiff)) {
        var summary = document.createElement('div');
        summary.className = 'history-summary';
        summary.textContent = visibleSummary;
        card.appendChild(summary);
      }
      entry.leftRelations.forEach(function (text) {
        var left = document.createElement('div');
        left.className = 'history-summary';
        left.setAttribute('data-testid', 'ws-history-left-relation');
        left.textContent = text;
        card.appendChild(left);
      });
      if (answer) card.appendChild(answer);
      /* FR-088 visibility: the annotator must never see a duration. Seeing
         a running score changes how people answer, and this number is meant
         to measure sample difficulty, not to be optimised against. The
         reviewer and the task-level statistics are where it belongs. */
      /* 有起算時間、卻算不出耗時：顯示「未知」，不推估（04-02-S41）；連起算時間都沒有的舊事件不顯示這一列。 */
      var hasLeadTime = typeof event.lead_time === 'number';
      if (currentRole !== 'annotator' && (hasLeadTime || event.started_at)) {
        var leadTime = document.createElement('div');
        leadTime.className = 'history-lead-time';
        leadTime.setAttribute('data-testid', 'ws-history-lead-time');
        leadTime.textContent = t('wsHistoryLeadTimeLabel') + (hasLeadTime
          ? window.LabelSuiteAnnotationHistory.formatLeadTime(event.lead_time) : t('wsHistoryLeadTimeUnknown'));
        card.appendChild(leadTime);
      }
      /* FR-089: the reason the actor typed, on the event it justifies. 可以附理由的動作留白時
         寫「未填寫理由」（04-02-S273）；沒有理由欄位的舊事件不補。 */
      if (event.reason || (event.reason === '' && REASONED_ACTIONS[event.action])) {
        var reason = document.createElement('div');
        reason.className = 'history-reason';
        reason.textContent = t('wsHistoryReasonLabel') + (reasonText(event.reason) || t('reasonNotProvided'));
        card.appendChild(reason);
      }
      list.appendChild(card);
    });
    container.appendChild(list);
  }

  /* FR-088: `lead_time` is accumulated page-visible time, never the
     wall-clock gap between `started_at` and `at`. The number exists to feed
     difficulty analysis, and a sample left open in a background tab would
     otherwise read as the hardest sample in the set. Both signals are
     observed because they answer different questions: `visibilitychange`
     covers a tab switch, `blur`/`focus` covers the window losing focus
     while the tab stays visible.

     `since` is null exactly when the clock is paused, so pause and resume
     are both idempotent -- the two signals commonly fire together. */
  var leadTimer = { startedAt: null, accumulated: 0, since: null };

  function startLeadTimer() {
    leadTimer = {
      startedAt: new Date().toISOString(),
      accumulated: 0,
      since: document.visibilityState === 'hidden' ? null : Date.now(),
    };
  }

  function pauseLeadTimer() {
    if (leadTimer.since == null) return;
    leadTimer.accumulated += Date.now() - leadTimer.since;
    leadTimer.since = null;
  }

  function resumeLeadTimer() {
    if (leadTimer.startedAt && leadTimer.since == null) leadTimer.since = Date.now();
  }

  /* Reads the accumulator without stopping it: a save is a checkpoint in the
     middle of the sample, not the end of it. Returns null before any sample
     has been opened, so the caller writes no timing fields at all rather
     than a zero that would read as "answered instantly". */
  function readLeadTiming() {
    if (!leadTimer.startedAt) return null;
    var elapsed = leadTimer.accumulated + (leadTimer.since == null ? 0 : Date.now() - leadTimer.since);
    return { startedAt: leadTimer.startedAt, leadTime: elapsed };
  }

  function bindLeadTimerSignals() {
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') pauseLeadTimer();
      else {
        resumeLeadTimer();
        refreshLock(false);
      }
    });
    window.addEventListener('blur', pauseLeadTimer);
    window.addEventListener('focus', resumeLeadTimer);
  }

  function findRecordById(sampleId) {
    return currentProfile.datasetRecords.find(function (record, idx) {
      return window.LabelSuiteAnnotationWorkspaceData.getRecordId(record, idx) === String(sampleId);
    });
  }

  /* `annotatorId` is the second half of the review unit (FR-056); omitted,
     the currently reviewed annotator is kept, which is what every annotator
     call site and the boot call rely on. Snapshotting happens BEFORE the
     identity moves so the outgoing unit's answers are filed under it. */
  function selectSample(sampleId, annotatorId) {
    var record = findRecordById(sampleId) || currentProfile.datasetRecords[0];
    if (!record) return;
    var recordIdx = currentProfile.datasetRecords.indexOf(record);
    captureReviewEdit();
    if (currentRole === 'annotator' && currentSampleId && openedAnswer && !isCurrentSampleAnnotatorLocked() && hasUnsavedAnswer()) {
      unsavedSamples[unitKey(currentSampleId)] = true;
    }
    snapshotCurrentSample();
    currentSampleId = window.LabelSuiteAnnotationWorkspaceData.getRecordId(record, recordIdx);
    /* 鎖住的那一筆只看得到先前送出的；離開之後才被鎖住的，沒存的內容清掉（第 17 條）。 */
    openedLockReason = readLockReason();
    var lostInput = isCurrentSampleAnnotatorLocked() && unsavedSamples[unitKey(currentSampleId)] === true;
    if (isCurrentSampleAnnotatorLocked()) {
      delete sampleAnswers[unitKey(currentSampleId)];
      delete unsavedSamples[unitKey(currentSampleId)];
    }
    /* FR-088: the timer is per sample -- moving to the next sample starts a
       fresh measurement rather than carrying the previous one forward. */
    startLeadTimer();
    /* issue singyichen/label-suite#470: the autosave indicator is derived PER SAMPLE -- a fresh
       selection starts undirtied regardless of the outgoing sample's
       state; renderWorkspace() below recomputes INITIAL/SAVED for the
       newly loaded sample from persisted data. */
    currentSampleDirty = false;
    /* issue singyichen/label-suite#924: #wsReviewHistory only ever accumulates confirmation text
       across submits (appendReviewHistoryEntry() never clears it) -- every
       sample switch must start the newly loaded sample with an empty,
       hidden history card rather than the previous sample's stale one. */
    var reviewHistory = document.getElementById('wsReviewHistory');
    if (reviewHistory) {
      while (reviewHistory.firstChild) reviewHistory.removeChild(reviewHistory.firstChild);
      reviewHistory.classList.add('hidden');
    }
    /* issue singyichen/label-suite#907: the project leader's exception queue spans annotators the
       same way a reviewer's unit list does, so its rows must be able to move
       the identity too -- an annotator addresses only their own records. */
    if (annotatorId && currentRole !== 'annotator') currentIdentity.annotatorId = annotatorId;
    reviewRowSeeded = {};
    reviewRowOriginalTokens = {};
    reviewRowOriginalAnswers = {};
    reviewSubmittedEditMode = false;
    /* 換回留著修正內容的單位：修正區照離開時的樣子，不再從標記員的答案重新帶入（§決策草稿 第 9 條）。 */
    var kept = currentRole === 'reviewer' && reviewEdits[unitKey(currentSampleId)];
    if (kept) {
      state.selectedOutputTypes.forEach(function (outKey) { reviewRowSeeded[outKey] = true; });
      Object.assign(reviewRowOriginalTokens, kept.originalTokens);
      Object.assign(reviewRowOriginalAnswers, kept.originalAnswers);
    }
    state.datasetRawFirstRow = buildAnnotatorRecord(record, currentProfile);
    /* The engine only rebuilds columnOutputTypeMap inside its own
       renderSchemaFields() (a task-new Step 2 path this host never runs);
       without it getOutputFieldValue(outKey) falls back to the first
       output column whenever a task maps several, mis-seeding prefill on
       multi-output tasks. */
    rebuildColumnOutputTypeMap();
    loadedVersion = storedVersion();
    restoreSample(currentSampleId);
    syncUrlToUnit();
    renderWorkspace();
    if (currentRole === 'annotator') openedAnswer = answerText();
    if (lostInput) {
      hasUnsavedChanges = Object.keys(unsavedSamples).length > 0;
      showLockToast(true);
    }
    /* 新的一筆從頭看；左欄捲到看得見目前那一列。 */
    document.getElementById('contentScroll').scrollTop = 0;
    var activeRow = document.querySelector('.sample-item.active');
    if (activeRow) activeRow.scrollIntoView({ block: 'nearest' });
  }

  /* A workspace URL addresses one REVIEW UNIT, so every switch writes the
     displayed unit back into the address bar (issue singyichen/label-suite#151); the page read
     `sample_id` at boot and never wrote it, leaving reload / bookmark /
     shared link pinned to whichever record the visitor entered on.

     `replaceState`, not `pushState`: stepping through T001's 15 reviewer
     units would otherwise bury the list page under 15 Backs.

     The query string is mutated in place rather than rebuilt from known
     keys, so any param this page does not read survives the rewrite. */
  function syncUrlToUnit() {
    var params = new URLSearchParams(window.location.search);
    params.set('sample_id', currentSampleId);
    /* Only a reviewer's annotator moves while stepping (FR-056). Writing it
       for an annotator would add a param their entry link never carried. */
    if (currentRole === 'reviewer') params.set('annotator_id', currentAnnotatorId());
    /* Keep an incoming guideline fragment alive until boot can open and
       focus it (issue singyichen/label-suite#620). Unit synchronization owns query state only. */
    window.history.replaceState(
      null,
      '',
      window.location.pathname + '?' + params.toString() + window.location.hash
    );
  }

  /* FR-106 clause 6: one small tag per getRecordSummaryTags() entry, beside the summary. */
  function appendSummaryTags(container, record) {
    window.LabelSuiteAnnotationWorkspaceData.getRecordSummaryTags(
      record,
      currentProfile.fieldRoleMap,
      currentProfile.listTitleField,
      state.lang,
      currentProfile.dialogueFields
    ).forEach(function (label) {
      var tag = document.createElement('span');
      tag.className = 'sample-summary-tag';
      tag.setAttribute('data-testid', 'ws-summary-tag');
      tag.textContent = label;
      container.appendChild(tag);
    });
  }

  /* Reviewer-only sample group wrapper (issue singyichen/label-suite#455). One review unit per
     row (FR-056) means a 3-annotator sample renders three rows whose ONLY
     difference is the annotator account -- the record snippet above it is
     byte-identical three times over, and in a 256px column it is the
     snippet that wins the reviewer's attention. Hoisting the sample
     identity plus the shared snippet into one header per sample lets each
     row below it carry only what actually differs (annotator + review
     state), and gives the sample boundary a structural marker instead of
     asking the reviewer to diff three lines of small print.
     `role="group"` + `aria-label` names the partition, so the grouping is exposed to AT rather than being purely
     visual (the annotation-list counterpart, FR-067, only had table rows to
     work with and had to settle for a border + de-emphasis). */
  /* 英文一位是 `1 annotator`。 */
  function annotatorCount(n) {
    return state.lang === 'en' && n === 1 ? '1 annotator' : t('wsSampleGroupCount').replace('{n}', String(n));
  }

  function buildSampleGroup(record, recordId, unitCount) {
    var group = document.createElement('div');
    group.className = 'sample-group';
    group.setAttribute('role', 'group');
    group.setAttribute('data-testid', 'ws-sample-group');
    group.setAttribute('data-sample-id', recordId);
    group.setAttribute(
      'aria-label',
      t('wsSampleGroupAria').replace('{sample}', recordId).replace('{n} annotators', annotatorCount(unitCount)).replace('{n}', String(unitCount))
    );

    var header = document.createElement('div');
    header.className = 'sample-group-header';

    var title = document.createElement('div');
    title.className = 'sample-group-title';
    var idEl = document.createElement('span');
    idEl.className = 'sample-group-id';
    idEl.setAttribute('data-testid', 'ws-sample-group-id');
    /* The column is narrow enough to ellipsise a realistic sample_id, so the
       full value has to stay reachable without leaving the page. */
    idEl.setAttribute('title', recordId);
    idEl.textContent = recordId;
    var countEl = document.createElement('span');
    countEl.className = 'sample-group-count';
    countEl.setAttribute('data-testid', 'ws-sample-group-count');
    countEl.textContent = annotatorCount(unitCount);
    title.appendChild(idEl);
    title.appendChild(countEl);
    header.appendChild(title);

    var snippet = document.createElement('div');
    snippet.className = 'sample-group-snippet';
    snippet.setAttribute('data-testid', 'ws-sample-group-snippet');
    snippet.textContent = window.LabelSuiteAnnotationWorkspaceData.getRecordSummaryText(
      record,
      currentProfile.fieldRoleMap,
      currentProfile.listTitleField,
      state.lang,
      currentProfile.dialogueFields
    );
    header.appendChild(snippet);
    appendSummaryTags(header, record);

    group.appendChild(header);
    return group;
  }

  /* FR-095 (issue singyichen/label-suite#907): the project leader's queue for this task+run is the
     final exception pool -- the same listReviewPoolItems() the review-pool
     summary reads -- not buildUnits(), whose one-row-per-dataset-record
     shape is the ANNOTATOR's workload. */
  function pendingExceptionQueue() {
    return window.LabelSuiteAnnotationWorkspaceData
      .listReviewPoolItems(currentProfile.id, currentRunType).pendingExceptions;
  }

  /* Exception-pool-only sample group wrapper (issue singyichen/label-suite#1060, FR-095 v9.1.0).
     Same rationale as buildSampleGroup() (issue singyichen/label-suite#455) -- hoist the sample
     identity and preview snippet so they render once per sample instead of
     once per pending exception -- but kept as its own function/testid
     because this queue is pendingExceptions (counted per exception), not
     review units (counted per annotator roster slot); reusing `ws-sample-
     group` would conflate two structurally different counts reviewers and
     project leaders each rely on staying distinct. Reuses the reviewer
     group's exact CSS classes (`.sample-group*`), since the visual shape is
     identical -- only the testids and the row content beneath the header
     differ. */
  function buildExceptionSampleGroup(sampleId, exceptionCount) {
    var group = document.createElement('div');
    group.className = 'sample-group';
    group.setAttribute('role', 'group');
    group.setAttribute('data-testid', 'ws-exception-sample-group');
    group.setAttribute('data-sample-id', sampleId);
    group.setAttribute(
      'aria-label',
      t('wsExceptionSampleGroupAria').replace('{sample}', sampleId).replace('{n}', String(exceptionCount))
    );

    var header = document.createElement('div');
    header.className = 'sample-group-header';

    var title = document.createElement('div');
    title.className = 'sample-group-title';
    var idEl = document.createElement('span');
    idEl.className = 'sample-group-id';
    idEl.setAttribute('data-testid', 'ws-exception-sample-group-id');
    idEl.setAttribute('title', sampleId);
    idEl.textContent = sampleId;
    var countEl = document.createElement('span');
    countEl.className = 'sample-group-count';
    countEl.setAttribute('data-testid', 'ws-exception-sample-group-count');
    countEl.textContent = t('wsExceptionSampleGroupCount').replace('{n}', String(exceptionCount));
    title.appendChild(idEl);
    title.appendChild(countEl);
    header.appendChild(title);

    /* FR-095 v9.1.0: the preview snippet is omitted, never fabricated, when
       the record cannot be resolved -- findRecordById() returning nothing
       (or the profile's own preview text being empty) is the caller's
       signal to skip the node entirely rather than substitute other data
       or a ground-truth field (Data Fairness). */
    var record = findRecordById(sampleId);
    var previewText = record
      ? window.LabelSuiteAnnotationWorkspaceData.getRecordSummaryText(record, currentProfile.fieldRoleMap, currentProfile.listTitleField, state.lang, currentProfile.dialogueFields)
      : '';
    if (previewText) {
      var snippet = document.createElement('div');
      snippet.className = 'sample-group-snippet';
      snippet.setAttribute('data-testid', 'ws-exception-sample-group-snippet');
      snippet.textContent = previewText;
      header.appendChild(snippet);
      appendSummaryTags(header, record);
    }

    group.appendChild(header);
    return group;
  }

  /* Left column for role=project_leader: one row per pending exception,
     addressed by the same sample × annotator pair the disposition screen
     resolves, so clicking a row opens exactly the item it names. Deliberately
     NOT `ws-sample-item`: a project leader has no annotation workload, and
     reusing sample-navigation semantics is the defect issue singyichen/label-suite#907 reports.
     Rows are grouped by sampleId (issue singyichen/label-suite#1060, FR-095 v9.1.0); the top count
     stays at exception-item granularity (issue singyichen/label-suite#907's existing contract),
     the group headers carry the sample-level count instead. */
  function renderExceptionQueueList(listEl, countEl) {
    setText('sampleListTitle', t('exceptionQueueTitle'));
    var queue = pendingExceptionQueue();
    if (countEl) countEl.textContent = queue.length + (state.lang === 'zh' ? ' 項' : ' items');

    /* Grouped by sampleId regardless of adjacency in `queue` -- two pending
       exceptions on the same sample must land in one group even if a
       different sample's exception happens to sit between them. */
    var groupOrder = [];
    var groupsBySampleId = {};
    queue.forEach(function (poolItem) {
      var group = groupsBySampleId[poolItem.sampleId];
      if (!group) {
        group = [];
        groupsBySampleId[poolItem.sampleId] = group;
        groupOrder.push(poolItem.sampleId);
      }
      group.push(poolItem);
    });

    var globalIdx = 0;
    groupOrder.forEach(function (sampleId) {
      var items = groupsBySampleId[sampleId];
      var groupEl = buildExceptionSampleGroup(sampleId, items.length);

      items.forEach(function (poolItem) {
        globalIdx += 1;
        var isActive = poolItem.sampleId === String(currentSampleId)
          && poolItem.annotatorId === currentAnnotatorId();
        var item = buildSampleRow(poolItem.sampleId, poolItem.annotatorId, isActive);
        item.setAttribute('data-testid', 'ws-exception-queue-item');
        item.setAttribute('data-sample-id', poolItem.sampleId);
        item.setAttribute('data-annotator-id', poolItem.annotatorId);

        var outReg = window.OUTPUT_TYPE_REGISTRY && window.OUTPUT_TYPE_REGISTRY[poolItem.outKey];
        var outLabel = (outReg && outReg[state.lang]) || poolItem.outKey;
        var statusLabel = t('wsExceptionQueueStatusPending');
        item.setAttribute(
          'aria-label',
          t('wsExceptionQueueItemAria')
            .replace('{annotator}', annotatorLabel(poolItem.annotatorId, poolItem.sampleId))
            .replace('{output}', outLabel)
            .replace('{status}', statusLabel)
        );

        var indexBadge = document.createElement('span');
        indexBadge.className = 'sample-index';
        indexBadge.textContent = String(globalIdx);
        item.appendChild(indexBadge);

        var meta = document.createElement('div');
        meta.className = 'sample-meta';
        /* Primary info: the annotator account -- the sample ID already sits
           once in the group header above (same "one dimension that varies
           inside a group" pattern buildSampleGroup()'s rows use). */
        var unitLine = document.createElement('div');
        unitLine.className = 'sample-unit-line';
        var unitAnnotator = document.createElement('span');
        unitAnnotator.className = 'sample-unit-annotator';
        unitAnnotator.setAttribute('title', annotatorLabel(poolItem.annotatorId, poolItem.sampleId));
        unitAnnotator.textContent = annotatorLabel(poolItem.annotatorId, poolItem.sampleId);
        unitLine.appendChild(unitAnnotator);
        meta.appendChild(unitLine);

        /* Secondary info: human-readable output type (never the raw outKey
           key name) plus a textual pending-status label, distinct from the
           tri-state annotation-progress labels. */
        var metaRow = document.createElement('div');
        metaRow.className = 'sample-exception-meta-row';
        var outLabelEl = document.createElement('span');
        outLabelEl.className = 'sample-status-label';
        outLabelEl.setAttribute('data-testid', 'ws-exception-queue-output');
        outLabelEl.textContent = outLabel;
        metaRow.appendChild(outLabelEl);
        var statusEl = document.createElement('span');
        statusEl.className = 'sample-status-label status-pending-exception';
        statusEl.setAttribute('data-testid', 'ws-exception-queue-status');
        statusEl.textContent = statusLabel;
        metaRow.appendChild(statusEl);
        meta.appendChild(metaRow);

        item.appendChild(meta);

        appendSampleRow(groupEl, item);
      });

      listEl.appendChild(groupEl);
    });
  }

  /* 左欄三種角色共用的一列：連結，網址就是那一筆。直接點在原頁換筆；按住 Ctrl、⌘ 或 Shift
     照瀏覽器的方式另開。 */
  function buildSampleRow(sampleId, annotatorId, isActive) {
    var params = new URLSearchParams(window.location.search);
    params.set('sample_id', sampleId);
    if (currentRole !== 'annotator') params.set('annotator_id', annotatorId);
    var row = document.createElement('a');
    row.className = 'sample-item' + (isActive ? ' active' : '');
    row.tabIndex = -1;
    /* 自己還沒送出標記的那一筆：照樣列出、方向鍵停得到，但沒有網址可以開；原因由呼叫端用 appendOwnPendingReason() 寫進去。 */
    if (isOwnAnnotationPending(sampleId)) {
      row.setAttribute('role', 'link');
      row.setAttribute('aria-disabled', 'true');
      return row;
    }
    row.href = window.location.pathname + '?' + params.toString();
    row.addEventListener('click', function (e) {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      row.focus({ preventScroll: true }); /* Safari 點連結不會給焦點 */
      selectSample(sampleId, annotatorId);
    });
    return row;
  }

  function appendOwnPendingReason(row, host) {
    if (row.getAttribute('aria-disabled') !== 'true') return;
    var reason = document.createElement('span');
    reason.className = 'sample-own-pending';
    reason.setAttribute('data-testid', 'ws-own-pending-reason');
    reason.textContent = window.LabelSuiteOwnAnnotation.labels(state.lang).submitFirst;
    host.appendChild(reason);
  }

  function appendSampleRow(container, row) {
    var list = container.lastElementChild;
    if (!list || !list.classList.contains('sample-rows')) {
      list = document.createElement('ol');
      list.className = 'sample-rows';
      /* list-style: none 會讓部分瀏覽器不再把它當清單 */
      list.setAttribute('role', 'list');
      container.appendChild(list);
    }
    var entry = document.createElement('li');
    entry.appendChild(row);
    list.appendChild(entry);
  }

  /* 整份清單只有一個 Tab 停留點；重畫之後，原本停在清單裡的焦點留在目前那一列。 */
  function renderSampleList() {
    var listEl = document.getElementById('sampleList');
    var focusedAt = Array.from(listEl.querySelectorAll('.sample-item')).indexOf(document.activeElement);
    var scrollTop = listEl.scrollTop;
    listEl.textContent = '';
    renderSampleRows(listEl);
    listEl.scrollTop = scrollTop;
    var rows = listEl.querySelectorAll('.sample-item');
    /* 例外處置的同一個單位可能佔好幾列，焦點留在他剛按的那一列。 */
    var stop = focusedAt >= 0 && rows[focusedAt] && rows[focusedAt].classList.contains('active')
      ? rows[focusedAt]
      : listEl.querySelector('.sample-item.active') || rows[0];
    if (!stop) return;
    stop.tabIndex = 0;
    if (stop.classList.contains('active')) stop.setAttribute('aria-current', 'true');
    if (focusedAt >= 0) stop.focus({ preventScroll: true });
  }

  function setupSampleListKeys() {
    document.getElementById('sampleList').addEventListener('keydown', function (e) {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      var rows = Array.from(this.querySelectorAll('.sample-item'));
      var at = rows.indexOf(document.activeElement);
      var next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key];
      if (at < 0 || next === undefined) return;
      e.preventDefault();
      if (!rows[next]) return;
      rows[at].tabIndex = -1;
      rows[next].tabIndex = 0;
      rows[next].focus();
    });
  }

  function renderSampleRows(listEl) {
    var countEl = document.getElementById('sampleListCount');
    if (currentRole === 'project_leader') {
      renderExceptionQueueList(listEl, countEl);
      return;
    }
    var units = buildUnits();
    /* 筆數是自己那一份：標記員算樣本、審核員算審核單位，和列出來的列、進度與「樣本 i / n」
       同一個數字（規格 04-02 §左欄 第 3、5 條）。 */
    if (countEl) countEl.textContent = units.length + (state.lang === 'zh' ? ' 筆' : ' items');

    /* Group size is the roster size of that sample, counted off the same
       flattened `units` the rows come from -- never re-derived from the
       profile, so the header can never disagree with the rows under it. */
    var unitsPerSample = {};
    units.forEach(function (unit) {
      unitsPerSample[unit.recordId] = (unitsPerSample[unit.recordId] || 0) + 1;
    });
    var openGroupId = null;
    var openGroupEl = null;

    units.forEach(function (unit, idx) {
      var record = unit.record;
      var recordId = unit.recordId;
      /* Tri-state per sample (submitted / saved / pending) drives both the
         index-badge tint and the text status label under the snippet. */
      var status = window.LabelSuiteAnnotationWorkspaceData.getSampleStatus(
        currentProfile.id,
        currentRole,
        currentRunType,
        recordId,
        unitIdentity(unit)
      );
      var isActive = isCurrentUnit(unit);
      var item = buildSampleRow(recordId, unit.annotatorId, isActive);
      if (status === 'submitted') item.classList.add('status-submitted');
      else if (status === 'saved') item.classList.add('status-saved');
      item.setAttribute('data-testid', 'ws-sample-item');
      item.setAttribute('data-submitted', status === 'submitted' ? 'true' : 'false');
      /* Both halves of the review unit are addressable on the entry itself
         (issue singyichen/label-suite#455), so "which unit am I on" no longer depends on reading
         two truncated text spans. */
      item.setAttribute('data-sample-id', recordId);
      item.setAttribute('data-annotator-id', unit.annotatorId);

      var indexBadge = document.createElement('span');
      indexBadge.className = 'sample-index';
      indexBadge.textContent = String(idx + 1);
      item.appendChild(indexBadge);

      var meta = document.createElement('div');
      meta.className = 'sample-meta';
      /* Reviewer entries drop the snippet: it is identical for every unit of
         the sample and now lives once in the group header (issue singyichen/label-suite#455).
         Annotator entries keep it -- one entry per record, nothing repeats. */
      if (currentRole !== 'reviewer') {
        var snippet = document.createElement('div');
        snippet.className = 'sample-snippet';
        snippet.textContent = window.LabelSuiteAnnotationWorkspaceData.getRecordSummaryText(
          record,
          currentProfile.fieldRoleMap,
          currentProfile.listTitleField,
          state.lang,
          currentProfile.dialogueFields
        );
        meta.appendChild(snippet);
        appendSummaryTags(meta, record);
      } else {
        /* Only the annotator: it is the one dimension that varies inside a
           group. The sample ID already sits once in the group header, and
           the entry's data-sample-id / aria-label keep it addressable and
           readable out of context (issue singyichen/label-suite#557 dropped the muted echo that
           repeated it on every row). */
        var unitLine = document.createElement('div');
        unitLine.className = 'sample-unit-line';
        var unitAnnotator = document.createElement('span');
        unitAnnotator.className = 'sample-unit-annotator';
        unitAnnotator.setAttribute('data-testid', 'ws-sample-annotator');
        var person = personParts(unit.annotatorId, recordId);
        unitAnnotator.setAttribute('title', annotatorLabel(unit.annotatorId, recordId));
        unitAnnotator.textContent = person.name;
        unitLine.appendChild(unitAnnotator);
        if (person.code) {
          var code = document.createElement('span');
          code.className = 'sample-unit-code';
          code.textContent = person.code;
          unitLine.appendChild(code);
        }
        meta.appendChild(unitLine);
      }
      var statusLabel = document.createElement('span');
      statusLabel.className = 'sample-status-label status-color-' + status;
      statusLabel.setAttribute('data-testid', 'ws-sample-status');
      /* issue singyichen/label-suite#309: a reviewer's entry is a review unit, so its label is the
         REVIEW_UNIT_STATUS five-state (待審/已同意/已修改/爭議中/已定稿),
         never the annotator tri-state. The tri-state keeps driving the badge
         tint / data-submitted above for both roles. */
      statusLabel.textContent =
        currentRole === 'reviewer'
          ? t(REVIEW_STATE_I18N_KEYS[reviewUnitState(unit)])
          : status === 'submitted' ? t('wsStatusSubmitted') : status === 'saved' ? t('wsStatusSaved') : t('wsStatusPending');
      meta.appendChild(statusLabel);
      appendOwnPendingReason(item, meta);
      item.appendChild(meta);
      /* The visible entry no longer repeats the snippet, so its accessible
         name is spelled out rather than left to concatenated text nodes --
         a screen-reader user must still hear the full sample AND annotator,
         neither of which is guaranteed to be untruncated on screen. */
      if (currentRole === 'reviewer') {
        item.setAttribute(
          'aria-label',
          t('wsSampleUnitAria')
            .replace('{sample}', recordId)
            .replace('{annotator}', annotatorLabel(unit.annotatorId, recordId))
            .replace('{state}', [statusLabel].concat(Array.from(item.querySelectorAll('.sample-own-pending')))
              .map(function (part) { return part.textContent; }).join(state.lang === 'en' ? ', ' : '，'))
        );
      }

      if (currentRole !== 'reviewer') {
        appendSampleRow(listEl, item);
        return;
      }
      if (openGroupId !== recordId) {
        openGroupId = recordId;
        openGroupEl = buildSampleGroup(record, recordId, unitsPerSample[recordId]);
        listEl.appendChild(openGroupEl);
      }
      if (isActive) {
        openGroupEl.classList.add('has-active');
        openGroupEl.setAttribute('aria-current', 'true');
      }
      appendSampleRow(openGroupEl, item);
    });
  }

  /* ── submit ───────────────────────────────────────────────────────── */
  /* Spec 015 AC-2A.10: every outputs[] entry must be answered or bypassed
     before submit. FR-024M output-role prefill counts as answered for
     every type: seedScores() and the engine's own seeding put it in
     previewState / previewEntities / previewTriples. */
  function isOutputAnswered(outKey) {
    if (isOutputBypassed(outKey)) return true;
    var ps = state.previewState[outKey];
    switch (outKey) {
      case 'single_label':
        return !!(ps && ps.selected);
      case 'multi_label':
        return !!(ps && Array.isArray(ps.selected) && ps.selected.length > 0);
      case 'single_dim':
        return !!(ps && (ps._touched || ps._seeded));
      case 'multi_dim': {
        var dims = (ps && ps.dims) || {};
        return multiDimensions().every(function (dim) { return dims[dim.name] && dims[dim.name].touched; });
      }
      case 'sequence_tagging':
        /* Any marked span (the annotator's own or a well-formed prefill)
           counts as answered; an out-of-range prefill is not one, since the
           engine routes it to prefillErrors rather than into spans[]. */
        return !!(ps && Array.isArray(ps.spans) && ps.spans.length > 0);
      case 'entity_recognition':
        return state.previewEntities.length > 0;
      case 'relation_identification':
        return state.previewTriples.length > 0;
      case 'free_text':
        return !!(ps && ps.text && ps.text.trim().length > 0);
      default:
        return true;
    }
  }

  /* 送出被擋時的區塊提示（#423, design-gaps G-47；規格 04-02 §作答完整性與提交阻擋 第 2、4 條）：
     框線換錯誤色（CSS 選 [data-error="true"]）、區塊內一行錯誤文字並以 aria-describedby 綁定，
     焦點捲到第一個未完成的區塊。作答時引擎會重繪區塊，錯誤標記隨之消失（UXC-05）。 */
  function outputErrorId(outKey) {
    return 'ws-output-error-' + outKey;
  }

  /* 各輸出類型自己的驗證錯誤（§作答完整性與提交阻擋 第 4 條）；沒有就回傳空字串。 */
  function outputProblem(outKey) {
    var invalidSpan = window.LabelSuiteWorkspaceSpans.invalidSpanText(outKey);
    if (invalidSpan) return invalidSpan;
    var scoreError = document.querySelector('[data-testid="ws-output-panel-' + outKey + '"] [data-testid="ws-score-prefill-error"]');
    if (scoreError) return scoreError.textContent;
    if (outKey === 'free_text') {
      var max = (state.outputConfigs.free_text || {}).max_length || 512;
      var answer = (state.previewState.free_text || {}).text || '';
      if (answer.length > max) return t('wsTextLimit').replace('{max}', max);
    }
    return '';
  }

  function markPanelError(panel, outKey, message) {
    panel.setAttribute('data-error', 'true');
    panel.setAttribute('tabindex', '-1');
    /* 預填分數不合法時，區塊裡已經寫著原因，不再疊一行。 */
    var scoreError = panel.querySelector('[data-testid="ws-score-prefill-error"]');
    if (scoreError) {
      scoreError.id = 'ws-score-error-' + outKey;
      panel.setAttribute('aria-describedby', scoreError.id);
      return;
    }
    var error = document.createElement('p');
    error.className = 'ws-output-error';
    error.id = outputErrorId(outKey);
    error.setAttribute('data-testid', 'ws-output-error-' + outKey);
    error.textContent = message || t('wsOutputIncomplete');
    panel.appendChild(error);
    panel.setAttribute('aria-describedby', error.id);
  }

  function clearAllPanelErrors() {
    state.selectedOutputTypes.forEach(function (outKey) {
      var panel = document.querySelector('[data-testid="ws-output-panel-' + outKey + '"]');
      if (!panel) return;
      panel.removeAttribute('data-error');
      panel.removeAttribute('aria-describedby');
      panel.removeAttribute('tabindex');
      var error = document.getElementById(outputErrorId(outKey));
      if (error) error.remove();
    });
  }

  /* The persisted OutputAnswer payload -- same shape for submit, draft
     save (AC-2.3), and the reviewer decision write, and the same fields
     snapshotCurrentSample()/restoreSample() round-trip in memory. */
  function collectAnswerPayload() {
    var previewState = deepClone(state.previewState);
    /* FR-024A-3: snap_unit travels inside the sequence_tagging answer
       instead of being read back from the task config, so a stored payload
       still says which landing rule produced its offsets after the task is
       reconfigured. The engine owns the rest of the entry; only this one
       field is a property of the submission rather than of the preview. */
    if (previewState.sequence_tagging) {
      previewState.sequence_tagging.snap_unit =
        (state.outputConfigs.sequence_tagging || {}).snap_unit === 'word' ? 'word' : 'character';
    }
    var previewBypass = deepClone(state.previewBypass);
    var bypassReasons = deepClone(state.bypassReasons);
    if (isBypassLinked()) {
      previewBypass.relation_identification = true;
      bypassReasons.relation_identification = bypassReasons.entity_recognition || '';
    }
    return {
      previewState: previewState,
      previewEntities: deepClone(state.previewEntities),
      previewTriples: deepClone(state.previewTriples),
      previewBypass: previewBypass,
      /* issue singyichen/label-suite#1082 (AC-3.66): the annotator's own Bypass reason text, kept
         alongside previewBypass rather than merged into it so legacy
         (pre-v10.0.0) stored answers -- previewBypass set, no reason field
         at all -- read back as "no reason" (bypassReasons undefined/empty),
         never a rendered-but-empty string. */
      bypassReasons: bypassReasons,
      /* FR-088: how long this answer took, travelling with the answer it
         describes. The data layer lifts it onto the history event; the
         result snapshot's whitelist deliberately does not pick it up. */
      timing: readLeadTiming(),
    };
  }

  /* Per-output textual answer summary attached to every history event
     (FR-016 對應輸出類型 + 修改內容), reusing the reviewer diff's own
     describeOutputAnswer() rather than a second formatter. */
  function buildHistorySummary() {
    return state.selectedOutputTypes
      .map(function (outKey) {
        var described = describeOutputAnswer(outKey, {
          previewState: state.previewState,
          previewEntities: state.previewEntities,
          previewTriples: state.previewTriples,
        });
        return outKey + ': ' + (described || t('reviewNoAnswer'));
      })
      .join('\n');
  }

  function isButtonLockDisabled(id) {
    var el = document.getElementById(id);
    return !!el && el.getAttribute('aria-disabled') === 'true';
  }

  /* 版本檢查（§版本衝突，04-02-S169）：開啟這一筆之後，別的分頁又寫過一次，就不覆寫。
     版本用儲存與送出的時間認；自己寫入之後重新記一次。 */
  var loadedVersion = null;
  function storedVersion() {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    return [data.getSampleSavedAt, data.getSampleSubmittedAt].map(function (read) {
      return read(currentProfile.id, currentRole, currentRunType, currentSampleId, currentIdentity) || '';
    }).join('|');
  }
  function hasNewerStoredVersion() {
    if (currentRole !== 'annotator' || storedVersion() === loadedVersion) return false;
    showToast(function () { return t('wsVersionConflict'); }, 'error');
    return true;
  }

  function handleSave() {
    /* issue singyichen/label-suite#1247: a click that reaches this handler while the lock owns the
       button (aria-disabled) stays silent; only the shortcut explains it. */
    if (isButtonLockDisabled('wsSaveBtn')) return;
    if (refreshLock(false) || hasNewerStoredVersion()) return;
    var saved = window.LabelSuiteAnnotationWorkspaceData.markSampleSaved(
      currentProfile.id,
      currentRole,
      currentRunType,
      currentSampleId,
      collectAnswerPayload(),
      buildHistorySummary(),
      currentIdentity
    );
    if (saved === false) return;
    forgetUnsavedAnswer();
    loadedVersion = storedVersion();
    clearUnsaved();
    renderAutosaveStatus();
    renderSampleList();
    renderHistoryPanel();
    showToast(t('wsSaveSuccess'));
  }

  /* FR-022A / SUBMIT_DEFAULT_ACTION = go-to-next-sample: the sample to land
     on after a submit is deliberately NOT units[i+1]. An annotator who
     works out of order (or resumes a half-finished task) has submitted
     neighbours, and stepping onto one drops them on a finished sample with
     nothing to do -- the same reasoning issue singyichen/label-suite#456 recorded for the
     reviewer side. The scan therefore walks forward past submitted units
     and wraps around once; `null` means every unit is submitted, which is
     FR-022C's redirect condition. The current unit is reached last and is
     already submitted by the time this runs, so it never self-selects. */
  function findNextPendingUnit(units) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var start = currentUnitIndex(units);
    for (var step = 1; step <= units.length; step += 1) {
      var unit = units[(start + step) % units.length];
      if (!data.isSampleSubmitted(currentProfile.id, currentRole, currentRunType, unit.recordId, unitIdentity(unit))) {
        return unit;
      }
    }
    return null;
  }

  function handleSubmit() {
    /* issue singyichen/label-suite#1247: a click that reaches this handler while the lock owns the
       button (aria-disabled) stays silent; only the shortcut explains it. */
    if (isButtonLockDisabled('wsSubmitBtn')) return;
    if (refreshLock(true) || hasNewerStoredVersion()) return;
    /* 標記員自己補不了的問題（任務設定不完整、項目對缺一邊）：原因已經寫在作業區，帶他過去。 */
    var blocker = document.querySelector('[data-testid="ws-task-incomplete"], [data-testid="ws-pair-missing"]');
    if (blocker) {
      blocker.setAttribute('tabindex', '-1');
      blocker.focus({ preventScroll: true });
      blocker.scrollIntoView({ block: 'center' });
      showToast(blocker.textContent, 'warning');
      return;
    }
    /* Double-click guard (issue singyichen/label-suite#201 / w6 DUP-01): a busy flag plus a
       temporary native disable so a rapid second click is inert instead of
       re-running the submit flow (backed by the appendHistoryEvent dedupe
       in annotation-workspace.data.js, which catches any click that still
       slips through). */
    if (state.submitBusy) return;
    state.submitBusy = true;
    var submitBtnEl = document.getElementById('wsSubmitBtn');
    if (submitBtnEl) submitBtnEl.disabled = true;

    clearAllPanelErrors();
    var allAnswered = true;
    var firstIncompletePanel = null;
    var firstProblem = '';
    state.selectedOutputTypes.forEach(function (outKey) {
      var problem = isOutputBypassed(outKey) ? '' : outputProblem(outKey);
      if (problem || !isOutputAnswered(outKey)) {
        allAnswered = false;
        if (!firstProblem) firstProblem = problem;
        var panel = document.querySelector('[data-testid="ws-output-panel-' + outKey + '"]');
        if (panel) {
          markPanelError(panel, outKey, problem);
          if (!firstIncompletePanel) firstIncompletePanel = panel;
        }
      }
    });
    if (!allAnswered) {
      if (firstIncompletePanel) {
        firstIncompletePanel.focus({ preventScroll: true });
        firstIncompletePanel.scrollIntoView({ block: 'center' });
      }
      showToast(firstProblem || t('wsSubmitIncomplete'), 'warning');
      state.submitBusy = false;
      if (submitBtnEl) submitBtnEl.disabled = false;
      return;
    }
    /* issue singyichen/label-suite#1082 (AC-2.29/FR-089 v10.0.0): validated on submit, not on
       check (UXC-04) -- mirrors the allAnswered loop above, one inline
       error per bypassed-but-reason-less outKey plus a single toast naming
       all of them (same pendingOutputLabels pattern handleReviewSubmit()
       already uses). */
    var missingBypassReasonKeys = state.selectedOutputTypes.filter(function (outKey) {
      return !!state.previewBypass[outKey] && !(state.bypassReasons[outKey] || '').trim();
    });
    state.selectedOutputTypes.forEach(function (outKey) {
      if (!state.previewBypass[outKey]) return;
      var isMissing = missingBypassReasonKeys.indexOf(outKey) >= 0;
      var errorEl = document.querySelector('[data-testid="ws-bypass-reason-error-' + outKey + '"]');
      if (errorEl) errorEl.classList.toggle('hidden', !isMissing);
      var reasonEl = document.getElementById('wsBypassReason-' + outKey);
      if (reasonEl && isMissing) reasonEl.setAttribute('aria-invalid', 'true');
    });
    if (missingBypassReasonKeys.length) {
      var missingBypassReasonLabels = missingBypassReasonKeys.map(function (outKey) {
        var outReg = window.OUTPUT_TYPE_REGISTRY && window.OUTPUT_TYPE_REGISTRY[outKey];
        return (outReg && outReg[state.lang]) || outKey;
      });
      /* 和沒作答的區塊一樣，焦點到第一個缺理由的欄位並捲到看得見。 */
      var firstReason = document.getElementById('wsBypassReason-' + missingBypassReasonKeys[0]);
      if (firstReason) {
        firstReason.focus({ preventScroll: true });
        firstReason.scrollIntoView({ block: 'center' });
      }
      showToast(t('toastBypassReasonRequired').replace('{list}', missingBypassReasonLabels.join('、')), 'warning');
      state.submitBusy = false;
      if (submitBtnEl) submitBtnEl.disabled = false;
      return;
    }
    var submitted = window.LabelSuiteAnnotationWorkspaceData.markSampleSubmitted(currentProfile.id, currentRole, currentRunType, currentSampleId, collectAnswerPayload(), buildHistorySummary(), currentIdentity);
    if (submitted === false) {
      state.submitBusy = false;
      if (submitBtnEl) submitBtnEl.disabled = false;
      return;
    }
    forgetUnsavedAnswer();
    clearUnsaved();
    /* task-detail.html's dry-run status sync (waiting_iaa_confirmation once
       every sample is submitted) reads this key -- see
       annotation-workspace.data.js's syncDryRunProgress() doc comment. */
    window.LabelSuiteAnnotationWorkspaceData.syncDryRunProgress(
      currentProfile.id,
      currentRole,
      currentRunType,
      currentProfile.datasetRecords.length,
      currentIdentity
    );
    renderSampleList();
    renderSampleNav();
    renderHistoryPanel();
    /* issue singyichen/label-suite#470: a submit is a real persisted write too (getSampleSavedAt
       falls back to submittedAt), so the indicator must reflect it even
       when the annotator submits without ever clicking 儲存草稿 first. */
    renderAutosaveStatus();
    showToast(t('wsSubmitSuccess'));
    state.submitBusy = false;
    if (submitBtnEl) submitBtnEl.disabled = false;

    /* issue singyichen/label-suite#514: the submit had no follow-through at all until now. Both
       destinations are spec constants (SUBMIT_DEFAULT_ACTION /
       SUBMIT_ALL_DONE_ACTION), and the busy flag is released above first so
       the next sample loads with a live submit button.
       buildListReturnUrl() is the single writer FR-081's breadcrumb already
       goes through, so the all-done return lands on the same filtered list
       page the annotator came from rather than an unfiltered page 1. */
    goToNextUnit();
  }

  function goToNextUnit() {
    var nextUnit = findNextPendingUnit(buildUnits());
    if (nextUnit) {
      selectSample(nextUnit.recordId);
    } else {
      window.location.href = buildListReturnUrl();
    }
  }

  /* ── reviewer mode (Phase 3, FR-024L / FR-024L-1 / FR-014A-C) ────────
     Registry-driven, one row per state.selectedOutputTypes entry -- no
     per-task_id branching. Each row's correction control is the EXACT
     annotator control (renderOutputPreview(container, outKey), the same
     dispatcher/testid-patch chain every annotator panel already goes
     through), seeded from the annotator's own submitted OutputAnswer
     instead of the dataset row, satisfying FR-024L-1's "reuse the
     annotator control, do not build a dedicated correction UI" mandate. */
  var reviewRowDecisions = {};
  var reviewRowOriginals = {};
  var reviewRowOriginalTokens = {};
  /* issue singyichen/label-suite#809: reviewRowOriginals is a raw-value cache (isRowCorrected()
     and issue-453's pre-submit-summary spec diff/assert against it), so the
     annotator's previewBypass flag -- an explicit "I cannot judge this
     output" decision, distinct from the reviewer's own bypass DECISION
     value that issue singyichen/label-suite#811 renames -- cannot be stuffed into that string.
     This parallel map carries the same per-outKey signal for display only,
     seeded in seedReviewRow() exactly where reviewRowOriginals itself is. */
  var reviewRowOriginalBypass = {};
  /* issue singyichen/label-suite#1082 (AC-3.66): the annotator's own Bypass reason text, seeded
     alongside reviewRowOriginalBypass for the same display-only reason --
     absent (not an empty string) for legacy pre-v10.0.0 data with no
     bypassReasons field at all, so appendCorrectionControl() below can tell
     "no reason recorded" apart from "recorded as empty". */
  var reviewRowOriginalBypassReason = {};
  /* 同一份原答案的資料，寫成帶類型與位置的文字用；和 reviewRowOriginalTokens 一樣，換單位才清掉。 */
  var reviewRowOriginalAnswers = {};
  /* Every decision pair currently on screen, so the A/R shortcuts below can
     redraw them all after deciding the unit in one go. Rebuilt alongside
     reviewRowDecisions on each renderReviewerWorkspace(). */
  var reviewDecisionRefreshers = [];
  /* Per-outKey guard, sample-scoped (reset in selectSample only, NOT on
     every renderReviewerWorkspace() re-render): seedReviewState() must only
     run once per sample per outKey. buildReviewRow's decision handlers
     trigger a full renderReviewerWorkspace() re-render of every row;
     without this guard, that rebuild would call
     seedReviewState() again on EVERY row (not just the one interacted
     with), silently discarding any live correction the reviewer already
     made on other output types. */
  var reviewRowSeeded = {};
  /* issue singyichen/label-suite#1053 (FR-103): sample-scoped like reviewRowSeeded above (reset in
     selectSample only) -- toggled true by the SUBMITTED_DISPUTED read-only
     card's "修改我的審核" button, false by the edit card's "取消，維持原決策"
     button, each followed by a renderReviewerWorkspace() re-render. */
  var reviewSubmittedEditMode = false;

  function describeOutputAnswer(outKey, src) {
    src = src || {};
    var ps = (src.previewState && src.previewState[outKey]) || {};
    switch (outKey) {
      case 'single_label':
        return ps.selected || '';
      case 'multi_label':
        return (Array.isArray(ps.selected) ? ps.selected : [])
          .map(function (path) {
            return Array.isArray(path) ? path[path.length - 1] : String(path);
          })
          .join(', ');
      case 'single_dim':
        return ps.value != null && (ps._touched || ps._seeded) ? String(ps.value) : '';
      case 'multi_dim':
        return Object.keys(ps.dims || {})
          .map(function (name) {
            return name + '=' + ps.dims[name].value;
          })
          .join(', ');
      case 'sequence_tagging':
        return buildSequencePairsFromSpans(ps.spans)
          .map(function (span) { return span.text + '/' + span.label; })
          .join(' ');
      case 'entity_recognition':
        return (src.previewEntities || []).map(function (e) { return e.text; }).join(', ');
      case 'relation_identification':
        return (src.previewTriples || [])
          .map(function (tr) { return tripleText(tr, ' -> '); })
          .join('\n');
      case 'free_text':
        return ps.text || '';
      default:
        return '';
    }
  }

  /* Same stringification as describeOutputAnswer, but reading directly off
     a CompactAnswer value instead of engine state -- used to snapshot the
     reviewed annotator's seed for the review history diff. */
  function describeCompactAnswer(outKey, answer) {
    switch (outKey) {
      case 'single_label':
        return answer || '';
      case 'multi_label':
        return (Array.isArray(answer) ? answer : []).join(', ');
      case 'single_dim':
        return answer != null ? String(answer) : '';
      case 'multi_dim':
        return Object.keys(answer || {}).map(function (name) { return name + '=' + answer[name]; }).join(', ');
      case 'sequence_tagging':
        return (Array.isArray(answer) ? answer : []).map(function (p) { return p.text + '/' + p.label; }).join(' ');
      case 'entity_recognition':
        return (Array.isArray(answer) ? answer : []).map(function (e) { return e.text; }).join(', ');
      case 'relation_identification':
        return (Array.isArray(answer) ? answer : []).map(function (tr) { return tripleText(tr, ' -> '); }).join('\n');
      case 'free_text':
        return answer || '';
      default:
        return '';
    }
  }

  /* ── FR-014 aggregate review card (spec 015 v2.5.0) ──────────────────
     Replaces the old per-outKey approve/reject pair with a legacy-parity
     multi-annotator comparison: a stats box, a bulk approve/reject bar,
     and one decision row per annotator. reviewRowDecisions is now keyed
     `${outKey}::${annotatorName}` (annotatorName is the real annotator id
     since v3.8.0 -- it was the literal 'current') instead of just outKey. */
  function decisionKey(outKey, rowName) {
    return outKey + '::' + rowName;
  }

  /* Converts the live annotator's engine-shape submission (previewState /
     previewEntities / previewTriples) into the SAME CompactAnswer shape
     annotation-workspace.data.js's REVIEWER_MOCK_ROWS ships, so the mock
     rows and the prepended "current" row can share one answer renderer.
     FR-052: `(start, end)` is the authoritative pair and `text` is the
     denormalized slice of the source text at those offsets -- carried only
     because the review list and review card read it directly and their rows
     do not always travel with the source text. */
  function buildSequencePairsFromSpans(spans) {
    return (Array.isArray(spans) ? spans : []).map(function (span) {
      return {
        text: window.LabelSuiteWorkspaceSpans.spanText(span),
        label: span.label,
        start: span.start,
        end: span.end,
      };
    });
  }

  /* Shared with annotation-list.html's official_run single-row rendering
     (annotation-workspace.data.js), which slices each span's text out of
     the source text the answer carries -- so this is a plain delegation. */
  function convertSubmissionAnswer(outKey, submission) {
    return window.LabelSuiteAnnotationWorkspaceData.convertSubmissionAnswer(outKey, submission);
  }

  /* A review reads the annotator's own submission, which only ever exists in
     this browser's localStorage -- so a prototype visitor arriving from the
     dashboard's 快速審核 without having annotated anything first got an empty
     review panel on every output type, while the list beside it promised
     待審 N 筆. Fall back to the REVIEWER_MOCK_ROWS entry for THAT annotator
     (v4.0.0: the review unit is sample × annotator, so the stand-in must name
     the same person the card claims to review), or the group's first row when
     the roster has no entry for them. No dataset gold column is read. A real
     submission always wins over it. */
  function demoAnnotatorRow(sampleId, annotatorId) {
    if (sampleId === undefined) sampleId = currentSampleId;
    if (annotatorId === undefined) annotatorId = currentAnnotatorId();
    var rows = window.LabelSuiteAnnotationWorkspaceData.getReviewerMockRows(
      currentProfile.id,
      sampleId
    ) || [];
    var own = rows.filter(function (row) { return row.annotator === annotatorId; });
    if (own.length) return own[0];
    return rows.length ? rows[0] : null;
  }

  /* issue singyichen/label-suite#910: reviewUnitState() (left column) and the top banner both read
     getReviewUnitStatus(), which stays null forever for an FR-044a orphan
     unit (a REVIEWER_MOCK_ROWS stand-in with no real stored submission) --
     but the two call sites disagreed on what null means there, showing 待審
     beside 尚無已送出的標記 for the same unit. reviewUnitBlockReason()'s EMPTY
     check already draws the correct line (null + no demo row = truly empty;
     null + a demo row = still awaiting review), so this mirrors that exact
     check as the single source of truth for both call sites instead of
     re-deriving a second fallback rule. */
  function deriveDisplayedReviewUnitStatus(rawStatus, sampleId, annotatorId) {
    if (rawStatus !== null) return rawStatus;
    return demoAnnotatorRow(sampleId, annotatorId)
      ? window.LabelSuiteAnnotationWorkspaceData.REVIEW_UNIT_STATUS.PENDING
      : null;
  }

  function getAnnotatorSubmission() {
    return window.LabelSuiteAnnotationWorkspaceData.getSubmission(
      currentProfile.id,
      'annotator',
      currentRunType,
      currentSampleId,
      currentIdentity
    );
  }

  /* issue singyichen/label-suite#1053 (FR-103): the current reviewer's own prior submission on
     this unit, read the same shape getAnnotatorSubmission() above reads for
     the annotator -- the SUBMITTED_DISPUTED read-only summary and its
     edit-entry path both source from this, never getAnnotatorSubmission(). */
  function getReviewerOwnSubmission() {
    return window.LabelSuiteAnnotationWorkspaceData.getSubmission(
      currentProfile.id,
      'reviewer',
      currentRunType,
      currentSampleId,
      currentIdentity
    );
  }

  /* The one annotator a review row belongs to (FR-049). Both branches below
     name the SAME person on purpose: DEFAULT_ANNOTATOR_ID is the first
     annotator of each REVIEWER_MOCK_ROWS group, so a real submission and the
     FR-044a demo fallback that stands in for it produce one continuous review
     trail rather than splitting across two ids. */
  function currentAnnotatorId() {
    return (
      (currentIdentity && currentIdentity.annotatorId) ||
      window.LabelSuiteAnnotationWorkspaceData.DEFAULT_ANNOTATOR_ID
    );
  }

  /* spec 015 v4.0.0 (FR-051, BREAKING): exactly ONE row -- the reviewed
     annotator's -- for BOTH run types. dry_run no longer merges the whole
     roster into a consensus the reviewer adjudicates; it reviews one person's
     answer at a time, identically to official_run. */
  function getReviewerRows(outKey) {
    var annotatorId = currentAnnotatorId();
    var submission = getAnnotatorSubmission();
    if (submission) {
      return [{
        name: annotatorId,
        displayName: annotatorId,
        answer: convertSubmissionAnswer(outKey, submission),
        bypass: !!(submission.previewBypass && submission.previewBypass[outKey]),
      }];
    }
    var demoRow = demoAnnotatorRow();
    if (!demoRow) return [];
    return [{
      name: annotatorId,
      displayName: annotatorId,
      answer: demoRow.answers ? demoRow.answers[outKey] : undefined,
      bypass: !!(demoRow.bypass && demoRow.bypass[outKey]),
    }];
  }

  /* Applies a CompactAnswer into the live engine state, mirroring
     convertSubmissionAnswer's shape in reverse -- the seed path for a review
     row whose source is the demo annotator row rather than a real submission
     (which carries full engine state and seeds directly). free_text is
     excluded entirely: its correction entry is the draft text itself, so
     there is nothing to pre-apply. */
  /* A CompactAnswer entity carries only {text, type}: the mock annotator rows
     model what an annotator answered, not the character offsets the marking
     flow records alongside it. The engine highlights an entity in the passage
     only when it has a start offset, so resolve one here -- first occurrence
     not yet taken by an earlier entity, `end` exclusive like every other
     position on this page. Offsets come from the passage the panel already
     renders, never from the record's entity column (Constitution: Data
     Fairness); an entity whose text no longer occurs stays position-less and
     simply does not highlight, exactly as before. */
  function placeCompactEntities(entities) {
    var turns = getObjectArrayInput();
    if (turns) return placeCompactEntitiesInTurns(entities, turns);
    var placed = [];
    entities.forEach(function (entity) {
      if (entity.start != null) { placed.push(entity); return; }
      /* 項目對的兩段各找一次，兩段都找到就各建一個；都找不到就維持沒有位置
         （規格 04-02 §項目對任務的位置 第 13 條，04-02-S308、S309、S311）。 */
      var found = window.LabelSuiteWorkspaceSpans.sourceTexts().map(function (source) {
        for (var start = entity.text ? source.text.indexOf(entity.text) : -1; start >= 0; start = source.text.indexOf(entity.text, start + 1)) {
          var slot = { text: entity.text, type: entity.type, start: start, end: start + entity.text.length };
          if (source.segment !== null) slot.segment = source.segment;
          var taken = placed.some(function (p) { return p.start != null && sameUttId(p, slot) && slot.start < p.end && slot.end > p.start; });
          if (!taken) return slot;
        }
        return null;
      }).filter(Boolean);
      placed = placed.concat(found.length ? found : [{ text: entity.text, type: entity.type }]);
    });
    return placed;
  }

  /* Dialogue-thread variant (issue singyichen/label-suite#1341 D7, singyichen/label-suite#1358): a coordinate-less entity is placed
     only at its single occurrence across the turns; coordinates are half-open [start,end) inside that
     turn. Without a confirmed text sub-field there is nothing to place against. */
  function placeCompactEntitiesInTurns(entities, turns) {
    var cfg = state.dialogueFields;
    var placed = [];
    entities.forEach(function (entity) {
      var out = { text: entity.text, type: entity.type };
      /* Stored coordinates are authoritative (FR-107 (2)); no text search. */
      if (entity.utt_id != null && entity.start != null && entity.end != null) {
        out.utt_id = entity.utt_id; out.start = entity.start; out.end = entity.end;
        placed.push(out);
        return;
      }
      /* Place only when the text occurs exactly once across all turns; an ambiguous or
         absent text stays unplaced rather than guessing the first occurrence (singyichen/label-suite#1358). */
      var hits = [];
      for (var i = 0; cfg && cfg.text && entity.text && i < turns.length; i++) {
        var uttText = turns[i] && typeof turns[i][cfg.text] === 'string' ? turns[i][cfg.text] : '';
        for (var from = uttText.indexOf(entity.text); from >= 0; from = uttText.indexOf(entity.text, from + 1)) {
          hits.push({ utt_id: dialogueUttIdOf(turns[i], i, cfg), start: from });
        }
      }
      if (hits.length === 1) {
        out.utt_id = hits[0].utt_id; out.start = hits[0].start; out.end = hits[0].start + entity.text.length;
      }
      placed.push(out);
    });
    return placed;
  }

  function applyCompactAnswerToState(outKey, mergedValue) {
    switch (outKey) {
      case 'single_label':
        state.previewState[outKey] = state.previewState[outKey] || {};
        state.previewState[outKey].selected = mergedValue;
        break;
      case 'multi_label':
        state.previewState[outKey] = state.previewState[outKey] || {};
        state.previewState[outKey].selected = (mergedValue || []).map(function (label) { return [label]; });
        break;
      case 'single_dim':
        state.previewState[outKey] = state.previewState[outKey] || {};
        state.previewState[outKey].value = mergedValue;
        state.previewState[outKey]._touched = true;
        break;
      case 'multi_dim': {
        state.previewState[outKey] = state.previewState[outKey] || {};
        var dims = state.previewState[outKey].dims || {};
        Object.keys(mergedValue || {}).forEach(function (name) {
          dims[name] = { value: mergedValue[name], touched: true };
        });
        state.previewState[outKey].dims = dims;
        break;
      }
      case 'entity_recognition':
        state.previewEntities = placeCompactEntities(mergedValue || []);
        state.previewInited = true;
        break;
      case 'relation_identification':
        /* FR-098 §4: rehydrate the four offset fields plus relType
         * alongside the existing display strings, symmetric with the
         * serialization side (annotation-workspace.data.js:1671-1680,
         * tasks.md 2.2). `!= null` (not `||`) because `subjStart`/`objStart`
         * legitimately land on 0, and a missing source key MUST still come
         * out as an explicit `null`, not `undefined`. */
        state.previewTriples = (mergedValue || []).map(function (tr) {
          var out = {
            subj: tr.subj,
            rel: tr.rel,
            obj: tr.obj,
            relType: tr.relType != null ? tr.relType : null,
            subjStart: tr.subjStart != null ? tr.subjStart : null,
            subjEnd: tr.subjEnd != null ? tr.subjEnd : null,
            objStart: tr.objStart != null ? tr.objStart : null,
            objEnd: tr.objEnd != null ? tr.objEnd : null,
          };
          if (tr.subjUttId != null || tr.objUttId != null) {
            out.subjUttId = tr.subjUttId != null ? tr.subjUttId : null;
            out.objUttId = tr.objUttId != null ? tr.objUttId : null;
          }
          ['subjSegment', 'objSegment', 'relStart', 'relEnd', 'relSegment', 'relUttId'].forEach(function (field) {
            if (tr[field] != null) out[field] = tr[field];
          });
          return out;
        });
        state.previewInited = true;
        break;
      /* FR-052: offsets are authoritative, so each span is restored to the
         `(start, end)` it carries. The retired reconstruction walked the
         token list consuming pairs by text left to right, which silently
         moved a span whenever its text repeated in the sentence. */
      case 'sequence_tagging':
        /* Written as a whole slice, with `textKey` left at the engine's own
           null default: seedSpanTaggingPreview() reads any other value as a
           text change and re-seeds from the dataset column, which would drop
           the answer restored here before the panel ever renders it. */
        state.previewState[outKey] = {
          spans: (mergedValue || []).map(function (span) {
            var out = { start: span.start, end: span.end, label: span.label };
            if (span.segment != null) out.segment = span.segment;
            return out;
          }),
          pendingSelection: null,
          prefillErrors: [],
          textKey: null,
          _seeded: true,
        };
        break;
      default:
        break;
    }
  }

  /* Builds a small icon-only span. `icon` is one of the static Lucide path
     strings in REVIEW_DECISION_ICONS (never user data), so the markup handed
     to taxonomyIcon is fixed at authoring time. */
  function buildIconSpan(icon) {
    var span = document.createElement('span');
    span.className = 'rv-btn-icon';
    span.innerHTML = taxonomyIcon(icon, 14); /* static markup */
    return span;
  }

  /* issue singyichen/label-suite#453 (AC-3.42): issue singyichen/label-suite#399 gave the decision buttons an
     aria-label, which fixed the screen-reader path only -- for a sighted
     reviewer the meaning still rode entirely on a '✕' / '✓' glyph. The
     visible label is the same string as the accessible name, so aria-label
     keeps winning the accessible-name computation and issue singyichen/label-suite#399's
     getByRole('button', { name }) contract is unchanged. */
  function buildLabelSpan(text) {
    var span = document.createElement('span');
    span.className = 'rv-btn-text';
    span.textContent = text;
    return span;
  }

  /* The reviewer's live answer for outKey, read off the same engine state
     the correction control writes to. */
  function currentRowAnswer(outKey) {
    return describeOutputAnswer(outKey, {
      previewState: state.previewState,
      previewEntities: state.previewEntities,
      previewTriples: state.previewTriples,
    });
  }

  /* issue singyichen/label-suite#398: whether outKey's current correction control value differs
     from the reviewed annotator's original answer. FR-014S deliberately
     does NOT persist the correction's own value across a reload -- it
     always reseeds from the original (seedReviewRow()) -- so a decision
     recorded while this is true cannot be trusted to still match what is
     on screen after a reload; see restoreReviewDraft() below. */
  function isRowCorrected(outKey) {
    return currentAnswerToken(outKey) !== reviewRowOriginalTokens[outKey];
  }

  /* 兩份答案一不一樣，由資料層的標準形式決定，這裡只把引擎的狀態交過去。 */
  function answerToken(outKey, src) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    return data.answerToken(outKey, data.convertSubmissionAnswer(outKey, src));
  }

  function currentAnswerToken(outKey) { return answerToken(outKey, state); }

  /* Reviewer draft persistence (issue singyichen/label-suite#196, CONT-03 / role symmetry with the
     annotator's markSampleSaved): every row-decision change writes the
     review unit's current decisions into a dedicated localStorage draft
     bucket (annotation-workspace.data.js's saveReviewRowDecisionDraft), so
     an in-progress (pre-submit) approve/reject choice survives a reload
     instead of only living in the module-level reviewRowDecisions var.
     Each entry also records whether the correction was edited at the time
     of the decision (issue singyichen/label-suite#398) -- not the correction's value itself,
     which stays outside FR-014S's persistence scope. */
  /* issue singyichen/label-suite#596 (design.md D2): REVIEW_DECISIONS = approve | modify | bypass,
     a closed vocabulary this file MUST render from, never hardcode as a
     per-value branch set (Generalization-First). `approve` is the sole
     decision that gets no reason field at all -- deriving the subset that
     offers one by excluding it (rather than listing modify/bypass by hand)
     keeps that single rule as the only literal.
     label-suite/label-suite#187: this says which decisions OFFER a reason
     field, not which ones demand one. Spec 04-02 §審核員送出被擋 point 7 made
     every review-side reason optional, so the name says `Offers`. */
  var REVIEW_REASON_OFFERED_DECISIONS = window.LabelSuiteAnnotationWorkspaceData.REVIEW_DECISIONS.filter(
    function (decision) { return decision !== 'approve'; }
  );
  function reviewDecisionOffersReason(decision) {
    return REVIEW_REASON_OFFERED_DECISIONS.indexOf(decision) >= 0;
  }

  /* 還沒存下來的審核內容，一個單位一份，只在這個頁籤的記憶體（§決策草稿 第 9、10、12、13 條）：
     reviewEdits 是改過的修正內容或沒存下來的決策，reviewDraftProblems 是決策草稿為什麼沒存下來
     （`not_saved` 沒有存進去、`newer` 另一個視窗存過較新的）。鍵同 unitKey()。 */
  var reviewEdits = {};
  var reviewDraftProblems = {};
  /* 「標記員改過答案」只說一次，切換語言重畫時不再說。 */
  var reviewOutdatedTold = {};

  function captureReviewEdit() {
    if (currentRole !== 'reviewer' || !currentSampleId || reviewSubmittedEditMode || !isReviewCardInteractive()) return;
    var key = unitKey(currentSampleId);
    /* 已經送出過的就不算；示範的標記員列沒有真的送出紀錄，送出審核之後畫面仍是可互動的卡。 */
    if (getReviewerOwnSubmission()) return;
    if (!reviewDraftProblems[key] && !state.selectedOutputTypes.some(isRowCorrected)) {
      delete reviewEdits[key];
      return;
    }
    snapshotCurrentSample();
    reviewEdits[key] = {
      identity: Object.assign({}, currentIdentity),
      sampleId: currentSampleId,
      draft: buildReviewDraft(),
      decisions: Object.assign({}, reviewRowDecisions),
      reasons: Object.assign({}, reviewRowReasons),
      decisionAnswers: Object.assign({}, reviewDecisionAnswers),
      originalTokens: Object.assign({}, reviewRowOriginalTokens),
      originalAnswers: Object.assign({}, reviewRowOriginalAnswers),
    };
  }

  function discardReviewEdits() {
    reviewEdits = {};
    reviewDraftProblems = {};
    arbitrationEdits = {};
    exceptionEdits = {};
  }

  /* 照左欄的順序。 */
  function unsavedReviewUnits() {
    captureReviewEdit();
    return buildUnits().filter(function (unit) {
      var key = unitKey(unit.recordId, unit.annotatorId);
      return reviewEdits[key] || arbitrationEdits[key];
    });
  }

  /* 還沒確認的例外處置，照左側清單的順序。 */
  function unsavedExceptions() {
    return pendingExceptionQueue().filter(function (item) {
      return exceptionEdits[exceptionEditKey(item.sampleId, item.annotatorId, item)];
    });
  }

  function openReviewCloseDialog(names, descKey, onDiscard) {
    var modal = document.getElementById('wsReviewCloseModal');
    var cancelBtn = document.getElementById('wsReviewCloseCancel');
    var discardBtn = document.getElementById('wsReviewCloseDiscard');
    var list = names.slice(0, 5).join(state.lang === 'en' ? ', ' : '、') + (names.length > 5 ? t('reviewCloseMore') : '');
    setText('wsReviewCloseTitle', t('reviewCloseTitle'));
    setText('wsReviewCloseDesc', t(descKey).replace('{n}', String(names.length)).replace('{list}', function () { return list; }));
    cancelBtn.textContent = t('reviewCloseCancel');
    discardBtn.textContent = t('reviewCloseDiscard');
    function close() {
      modal.classList.remove('show');
      window.LabelSuiteModalFocus.close(modal);
    }
    cancelBtn.onclick = close;
    discardBtn.onclick = function () { close(); onDiscard(); };
    modal.classList.add('show');
    window.LabelSuiteModalFocus.open(modal, { trigger: document.activeElement, onClose: close });
  }

  /* 操作列上方的那一行；一個單位一句，換單位就看那個單位的。 */
  function renderReviewDraftNote() {
    var note = document.getElementById('wsReviewDraftNote');
    var problem = currentRole === 'reviewer' && isReviewCardInteractive() && reviewDraftProblems[unitKey(currentSampleId)];
    var text = problem ? t(problem === 'newer' ? 'reviewDraftNewer' : 'reviewDraftNotSaved') : '';
    if (note.textContent !== text) note.textContent = text;
  }

  /* 網路恢復：把沒有存進去的都再存一次。別的視窗較新的不再試。 */
  window.addEventListener('online', function () {
    if (!currentProfile || currentProfile.draftProblem !== 'not_saved') return;
    currentProfile.draftProblem = null;
    captureReviewEdit();
    Object.keys(reviewDraftProblems).forEach(function (key) {
      if (reviewDraftProblems[key] !== 'not_saved') return;
      delete reviewDraftProblems[key];
      var edit = reviewEdits[key];
      window.LabelSuiteAnnotationWorkspaceData.saveReviewRowDecisionDraft(
        currentProfile.id, currentRunType, edit.sampleId, edit.draft, edit.identity);
    });
    captureReviewEdit();
    renderReviewDraftNote();
  });

  function persistReviewDraft() {
    var key = unitKey(currentSampleId);
    /* 沒有存下來的情況由示範資料給（sim_state=draft_not_saved、draft_newer）。 */
    var problem = reviewDraftProblems[key] === 'newer' ? 'newer' : currentProfile.draftProblem;
    if (problem) {
      reviewDraftProblems[key] = problem;
    } else {
      window.LabelSuiteAnnotationWorkspaceData.saveReviewRowDecisionDraft(
        currentProfile.id, currentRunType, currentSampleId, buildReviewDraft(), currentIdentity
      );
    }
    captureReviewEdit();
    renderReviewDraftNote();
  }

  function buildReviewDraft() {
    var annotatorId = currentAnnotatorId();
    var decisions = {};
    state.selectedOutputTypes.forEach(function (outKey) {
      var key = decisionKey(outKey, annotatorId);
      var decision = reviewRowDecisions[key];
      if (!decision) return;
      /* `answer` 是這個決策看的那一份標記員答案；之後他改過，就不還原（§決策草稿 第 8 條）。 */
      decisions[outKey] = { decision: decision, corrected: isRowCorrected(outKey), answer: reviewRowOriginalTokens[outKey] };
      /* issue singyichen/label-suite#552 (FR-016A, issue singyichen/label-suite#596 D2): the modify/bypass reason is part
         of the decision it explains, so it rides the same draft entry. */
      if (reviewDecisionOffersReason(decision) && reviewRowReasons[key]) decisions[outKey].reason = reviewRowReasons[key];
    });
    return decisions;
  }

  /* issue singyichen/label-suite#596 (FR-014B/FR-092, design.md D2): three-way toggle -- clicking
     the already-active decision cancels it back to undecided. One button per
     REVIEW_DECISIONS entry, in that constant's order; there is no `退回`
     control (FR-014B: MUST NOT render). Returns {el, refresh} so the bulk
     bar can force every row's buttons to redraw after a bulk decision. */
  var REVIEW_DECISION_LABEL_KEYS = {
    approve: 'reviewApproveLabel',
    modify: 'reviewModifyLabel',
    bypass: 'reviewBypassLabel',
  };
  /* Lucide check / pencil / minus path data (brand.md: no glyph icons). */
  var REVIEW_DECISION_ICONS = {
    approve: LUCIDE_CHECK,
    modify: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
    bypass: '<path d="M5 12h14"/>',
  };
  function buildRowDecisionButtons(outKey, rowName, onChange) {
    var wrap = document.createElement('div');
    wrap.className = 'rv-choice-group';

    var buttons = window.LabelSuiteAnnotationWorkspaceData.REVIEW_DECISIONS.map(function (decision) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mini-btn mini-btn-' + decision;
      btn.setAttribute('data-testid', 'ws-review-row-' + decision);
      /* issue singyichen/label-suite#399 (WCAG 2.1 SC 4.1.2): the icon-only glyph left the button
         with no accessible name at all -- give it one. */
      var label = t(REVIEW_DECISION_LABEL_KEYS[decision]);
      btn.setAttribute('aria-label', label);
      btn.appendChild(buildIconSpan(REVIEW_DECISION_ICONS[decision]));
      btn.appendChild(buildLabelSpan(label));
      /* issue singyichen/label-suite#453 (AC-3.42): snapshot the answer the decision was made
         against, so syncDecisionsWithCorrections() can tell a later edit of
         that answer apart from an untouched one. */
      /* issue singyichen/label-suite#552/singyichen/label-suite#596: run EVERY refresher, not just this group's -- the
         row's reason field (buildReviewReasonField) follows the same
         decision and lives in the same list. */
      btn.addEventListener('click', function () {
        if (leaveEditingWhenVoted()) return;
        var key = decisionKey(outKey, rowName);
        reviewRowDecisions[key] = reviewRowDecisions[key] === decision ? null : decision;
        reviewDecisionAnswers[key] = currentAnswerToken(outKey);
        reviewDecisionRefreshers.forEach(function (refreshRow) { refreshRow(); });
        persistReviewDraft();
        if (onChange) onChange();
      });
      return { decision: decision, el: btn };
    });

    function refresh() {
      var decision = reviewRowDecisions[decisionKey(outKey, rowName)];
      buttons.forEach(function (entry) {
        var active = entry.decision === decision;
        entry.el.setAttribute('aria-pressed', active ? 'true' : 'false');
        entry.el.classList.toggle('mini-btn-active-' + entry.decision, active);
      });
    }
    refresh();
    reviewDecisionRefreshers.push(refresh);

    buttons.forEach(function (entry) { wrap.appendChild(entry.el); });
    return { el: wrap, refresh: refresh };
  }

  /* FR-054: the shared sidebar has advertised A / R since spec 008 without
     either ever being wired up. v4.0.0 made a review unit one annotator, so
     the two batch shortcuts it also advertised (Shift+A / Shift+R) have no
     set left to act on and are retired; what survives applies to the whole
     unit. A unit can carry several output types -- handleReviewSubmit()
     requires every one of them decided and nothing marks one as focused --
     so a keystroke decides them all, and repeating it cancels back to
     undecided exactly like clicking an already-active button does. */
  function setReviewUnitDecision(decision) {
    if (leaveEditingWhenVoted()) return;
    var rowName = currentAnnotatorId();
    var keys = state.selectedOutputTypes.map(function (outKey) {
      return decisionKey(outKey, rowName);
    });
    if (!keys.length) return;
    var cancels = keys.every(function (key) {
      return reviewRowDecisions[key] === decision;
    });
    state.selectedOutputTypes.forEach(function (outKey) {
      var key = decisionKey(outKey, rowName);
      reviewRowDecisions[key] = cancels ? null : decision;
      /* Same AC-3.42 snapshot the click handlers take -- the shortcut is
         the other way to reach the exact same decision. */
      reviewDecisionAnswers[key] = currentAnswerToken(outKey);
    });
    reviewDecisionRefreshers.forEach(function (refresh) {
      refresh();
    });
    persistReviewDraft();
  }

  /* free_text corrections are typed, so `a` and `b` are ordinary input the
     moment a field holds focus; a <select> consumes them as type-ahead. */
  function isTypingTarget(target) {
    var element = target && target.nodeType === 1 ? target : null;
    if (!element) return false;
    if (element.isContentEditable) return true;
    var tag = element.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  /* FR-054 v5.0.0 (design.md 已確認決策 #1): `R` (退回) is retired outright --
     the rollback channel it drove no longer exists -- so only `A` (通過) and
     `B` (無法判定) remain. 修正 stays unbound: its replacement value differs
     per outKey, so a single key cannot express it. */
  function setupReviewShortcuts() {
    document.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (isTypingTarget(e.target)) return;
      var key = String(e.key).toLowerCase();
      if (key !== 'a' && key !== 'b') return;
      /* 六個分支任一成立時畫面上沒有決策可選，草稿也不得寫入（Q41，04-02-S205、S337）。 */
      if (!isReviewCardInteractive()) return;
      e.preventDefault();
      setReviewUnitDecision(key === 'a' ? 'approve' : 'bypass');
    });
  }

  /* The four action shortcuts the sidebar panel advertises (issue singyichen/label-suite#152).
     Each one dispatches the click of the button it duplicates instead of
     calling the handler directly: the button already carries the role wiring
     (a reviewer's 儲存草稿 is hidden and has no listener) and the
     first/last-unit disabled state, and re-deriving either here would be a
     second source of truth that drifts.

     These stay live while typing, unlike the bare `a`/`r` review keys above:
     a modifier combo produces no text, and 儲存草稿 is wanted most in the
     middle of a free_text answer.

     preventDefault is load-bearing, not tidiness -- Ctrl/Cmd+S opens the
     browser's own save dialog and Alt+← is Back, so an unhandled combo would
     leave the workspace. It fires before the availability check so a hidden
     or disabled target still swallows the browser default. */
  function setupActionShortcuts() {
    document.addEventListener('keydown', function (e) {
      var mod = e.ctrlKey || e.metaKey;
      var id = null;
      if (mod && String(e.key).toLowerCase() === 's') id = 'wsSaveBtn';
      else if (mod && e.key === 'Enter') id = currentRole === 'reviewer' ? 'wsReviewSubmitBtn' : 'wsSubmitBtn';
      else if (e.altKey && e.key === 'ArrowLeft') id = 'wsPrevBtn';
      else if (e.altKey && e.key === 'ArrowRight') id = 'wsNextBtn';
      if (!id) return;
      e.preventDefault();
      var btn = document.getElementById(id);
      /* issue singyichen/label-suite#1247: direct clicks on a greyed-out button stay silent, so the
         shortcut is the one path that explains the lock. */
      if (btn && btn.disabled && (id === 'wsSaveBtn' || id === 'wsSubmitBtn') && isCurrentSampleAnnotatorLocked()) {
        showLockToast(false);
        return;
      }
      if (btn && !btn.disabled && !btn.classList.contains('hidden')) btn.click();
    });
  }

  /* Seeds the shared engine state so renderOutputPreview(container, outKey)
     -- the exact same dispatcher every annotator panel already goes through
     -- renders the correction control pre-filled with `value` instead of
     the dataset's default/prefilled value. `value` is either a real
     OutputAnswer submission (FR-044) or the CompactAnswer of the demo
     annotator row standing in for one (FR-044a); both paths go through the
     SAME assignment logic below. */
  /* A task whose outputs[] carries no entity_recognition treats the dataset's
     entity spans as scaffolding (evidence role, T008): the annotator picks
     relations out of them but never marks or submits an entity list, so a
     review panel seeded purely from the submission starts with none -- and the
     engine's relation builder then rejects every passage pick, because
     findEntitySlot() only accepts spans present in state.previewEntities.
     Re-seed from the dataset record, exactly as initPreviewState() does for
     the annotator.
     Conditioned on composition, not on emptiness alone: when
     entity_recognition IS an output type those spans are the answer under
     review, and injecting the dataset's own column would hand the reviewer a
     gold answer nobody submitted (Constitution: Data Fairness). */
  function scaffoldingEntities() {
    if (state.selectedOutputTypes.indexOf('entity_recognition') >= 0) return [];
    var declared = getPrefillColumnValue('entities');
    return Array.isArray(declared) ? placeCompactEntities(deepClone(declared)) : [];
  }

  function seedReviewState(outKey, value, isCompactAnswer) {
    if (isCompactAnswer) {
      delete state.previewState[outKey];
      /* Reset ONLY the slice this output type owns. previewEntities and
         previewTriples are shared engine state, not per-type slots like
         previewState[outKey], and the reviewer workspace seeds them once per
         output type: the merged span card seeds entity_recognition and then
         relation_identification (T010/T013), and T013 seeds a third card
         afterwards. Clearing both arrays on every seed therefore wiped the
         sibling that had just been seeded -- the correction panel lost its
         entity highlights, and in T013 its relations too. */
      if (outKey === 'entity_recognition') state.previewEntities = [];
      if (outKey === 'relation_identification') {
        state.previewTriples = [];
        /* Empty unless the task has no entity_recognition output, in which
           case this is the only seed the panel's entities ever get. */
        var scaffolding = scaffoldingEntities();
        if (scaffolding.length) state.previewEntities = scaffolding;
      }
      state.previewBypass[outKey] = false;
      if (value != null) applyCompactAnswerToState(outKey, value);
      state.previewInited = true;
      return;
    }
    var submission = value;
    var savedPs = (submission.previewState && submission.previewState[outKey]) || null;
    /* Only assign when a real saved value exists -- ensurePreviewState()
       (task-config.engine.js) only merges in its own per-type defaults when
       state.previewState[outKey] is still falsy (undefined/null); pre-setting
       a truthy {} placeholder here (e.g. when the annotator never submitted
       an answer for this type) would silently defeat that default-merge and
       crash renderers that assume a fully-defaulted shape (e.g.
       renderFreeTextPreview's ps.text.length). */
    if (savedPs) {
      state.previewState[outKey] = deepClone(savedPs);
    } else {
      delete state.previewState[outKey];
    }
    if (outKey === 'multi_label' && state.previewState[outKey]) {
      /* selectorOpen is transient annotator UI state (whether the taxonomy
         dialog happened to be open at submit time), not part of the actual
         answer -- carrying it over would silently reopen the floating
         dialog on top of the review row's decision buttons (position:
         absolute, .taxonomy-selector-dialog in task-config.css:217). Each
         review row starts with the dialog closed, same as a fresh render. */
      state.previewState[outKey].selectorOpen = false;
    }
    state.previewBypass[outKey] = !!(submission.previewBypass && submission.previewBypass[outKey]);
    if (outKey === 'entity_recognition' || outKey === 'relation_identification') {
      var submitted = deepClone(submission.previewEntities || []);
      state.previewEntities = submitted.length ? submitted : scaffoldingEntities();
      state.previewTriples = deepClone(submission.previewTriples || []);
      state.previewInited = true;
    }
  }

  /* title is null for every review row (FR-014P): that card carries nothing
     but the correction panel, which already shows what is under review, so a
     header repeating the output-type key is noise -- the whole header row
     goes away with it. */
  function buildReviewRowShell(title) {
    var row = document.createElement('div');
    row.className = 'content-card';
    row.setAttribute('data-testid', 'ws-review-row');
    if (!title) return row;

    var header = document.createElement('div');
    header.className = 'review-row-header';
    var titleEl = document.createElement('div');
    titleEl.className = 'content-card-title';
    titleEl.textContent = title;
    header.appendChild(titleEl);
    row.appendChild(header);
    return row;
  }

  /* 標記員原答案寫成文字：範圍帶類型與位置，關係一筆一行。無法判定時寫那個標籤與他的理由。 */
  function originalAnswerParts(outKey) {
    var answer = reviewRowOriginalAnswers[outKey];
    var en = state.lang === 'en';
    var joiner = en ? ', ' : '、';
    if (answer == null || answer === '') return [];
    if (typeof answer !== 'object') return [String(answer)];
    if (!Array.isArray(answer)) {
      var dims = Object.keys(answer).map(function (name) { return name + ' ' + answer[name]; });
      return dims.length ? [dims.join(joiner)] : [];
    }
    if (!answer.length) return [];
    if (typeof answer[0] === 'string') return [answer.join(joiner)];
    return answer.map(function (item) {
      if (item.subj != null) {
        var type = item.relType && item.relType !== item.rel ? (en ? ' (' + item.relType + ')' : '（' + item.relType + '）') : '';
        return tripleText(item, ' → ') + type;
      }
      return (item.type || item.label) + (en ? ' “' + item.text + '” ' : '「' + item.text + '」') + placeText(item).replace(',', ', ');
    });
  }

  function buildOriginalAnswer(outKey, named) {
    var origin = document.createElement('div');
    origin.className = 'rv-answer-origin';
    origin.setAttribute('data-testid', 'ws-review-original-answer');
    origin.setAttribute('data-outkey', outKey);
    origin.setAttribute('data-answer', reviewRowOriginals[outKey] || '');
    var labelText = (named ? outputLabel(outKey) + '\u3000' : '') + t('reviewOriginalAnswerLabel');
    var label = document.createElement('span');
    label.textContent = labelText;
    origin.appendChild(label);

    var parts = originalAnswerParts(outKey);
    var isBypass = !parts.length && !!reviewRowOriginalBypass[outKey];
    var outReg = window.OUTPUT_TYPE_REGISTRY && window.OUTPUT_TYPE_REGISTRY[outKey];
    if (parts.length && outReg && outReg.rendersInputPreview) {
      var box = document.createElement('div');
      box.className = 'rv-answer-list';
      parts.forEach(function (part, i) {
        var item = document.createElement('span');
        var line = reviewRowOriginalAnswers[outKey][i] && reviewRowOriginalAnswers[outKey][i].subj != null;
        item.className = 'rv-answer-item' + (line ? ' rv-answer-item--line' : '');
        item.textContent = part;
        box.appendChild(item);
        box.appendChild(document.createTextNode(' '));
      });
      origin.appendChild(box);
      /* 捲得動才是停留點，用鍵盤也捲得到。 */
      window.requestAnimationFrame(function () {
        if (box.scrollHeight <= box.clientHeight) return;
        box.tabIndex = 0;
        box.setAttribute('role', 'region');
        box.setAttribute('aria-label', labelText);
      });
    } else {
      origin.appendChild(document.createTextNode(parts[0] || t(isBypass ? 'reviewOriginalAnswerBypass' : 'reviewNoAnswer')));
    }

    /* 理由是另外一行；沒有理由就什麼都不寫，不留空的（§審核卡 第 10、11 條）。 */
    var bypassReason = isBypass ? reviewRowOriginalBypassReason[outKey] : '';
    if (bypassReason) {
      var reasonEl = document.createElement('div');
      reasonEl.className = 'rv-answer-origin-reason';
      reasonEl.setAttribute('data-testid', 'ws-review-bypass-reason');
      reasonEl.setAttribute('data-outkey', outKey);
      reasonEl.textContent = bypassReason;
      origin.appendChild(reasonEl);
    }
    return origin;
  }

  /* 看得到但不能審的單位：說明下面是題目，再來是標記員的原答案，沒有修正區與決策
     （§兩種情況下整張審核卡換成別的東西 第 7、8 條）。 */
  function buildReadonlyAnswers(submission) {
    var card = document.createElement('div');
    card.className = 'content-card rv-readonly-answers';
    card.setAttribute('data-testid', 'ws-review-readonly-answers');
    state.selectedOutputTypes.forEach(function (outKey) { seedReviewRow(outKey, submission); });
    state.selectedOutputTypes.forEach(function (outKey) {
      card.appendChild(buildOriginalAnswer(outKey, state.selectedOutputTypes.length > 1));
    });
    return card;
  }

  /* testidSuffix defaults to outKey; the merged span card passes 'span'
     because its single panel stands in for both of its output types. */
  function appendCorrectionControl(row, outKey, testidSuffix, originKeys) {
    /* 合成一張時有兩段原答案，前面各寫出是哪一種（§審核卡 第 9 條）。 */
    (originKeys || [outKey]).forEach(function (originKey) { row.appendChild(buildOriginalAnswer(originKey, !!originKeys)); });

    /* issue singyichen/label-suite#453 (AC-3.42): the correction control is display AND editor in
       one, so the moment a reviewer edits it the annotator's original
       answer is nowhere on screen and "what am I approving?" has no answer.
       Name the original next to the editor, and name the editor as the
       reviewer's corrected answer. originKeys covers the FR-014N merged
       span card, where one panel stands in for two output types. */
    var correctionTitle = document.createElement('div');
    correctionTitle.className = 'rv-correction-title';
    correctionTitle.setAttribute('data-testid', 'ws-review-corrected-answer-title');
    correctionTitle.textContent = t('reviewCorrectionTitle');
    row.appendChild(correctionTitle);

    var correction = document.createElement('div');
    correction.setAttribute('data-testid', 'ws-review-correct-' + (testidSuffix || outKey));
    var panelMount = document.createElement('div');
    correction.appendChild(panelMount);
    renderOutputPreview(panelMount, outKey);
    row.appendChild(correction);
    return correction;
  }

  /* issue singyichen/label-suite#399: this explains what the three-way decision (issue singyichen/label-suite#596,
     design.md D2: approve/modify/bypass) actually does, but was defined in
     I18N and never rendered anywhere -- render it so reviewers can actually
     read it before deciding. issue singyichen/label-suite#451/singyichen/label-suite#515/#520 kept it as ONE
     run-type-invariant sentence deferring the submit consequence to a
     separate pre-submit confirmation area, mounted once per review unit
     above the whole card stack (not inside any ws-review-row) so AC-3.33's
     ban on a run_type branch INSIDE a review card never applied to it.
     issue singyichen/label-suite#550 (FR-070 points 2/3 revoked, FR-077/AC-3.42/AC-3.44 revoked;
     spec 015 v4.55.0) folded that confirmation area's consequence into THIS
     element instead of a second element below the cards. issue singyichen/label-suite#596 retired
     FR-014I's official_run-only rollback and rewrote the copy around the
     three-way decision: the shared `reviewNote` explains what 通過／修正／
     無法判定 do, and a dry run appends one sentence saying its finalization
     produces no final answer (AC-3.40) -- so the bubble is run-type-aware
     again and `data-run-type` labels which copy is on screen. It renders as a MASTER.md Tooltip
     (design/system/MASTER.md:1423-1482) reusing task-config.css's
     .tooltip-wrap / .field-help-tooltip / .tooltip-bubble -- this page
     already links that stylesheet for the shared task-config engine. A real
     <button> triggers it (never the native title attribute, MASTER.md:1482)
     with an aria-describedby-linked role="tooltip" bubble, so hover and
     keyboard focus both work. Once-per-unit count and DOM order (before the
     first card) are unchanged from issue singyichen/label-suite#520; the mount point moved on the
     maintainer's review of singyichen/label-suite#550: it sits in the FR-064 unit-context banner
     right after the 了解審核流程 trigger, so the two "what does this unit
     mean" entry points share one row instead of one floating between the
     banner and the card stack. */
  var REVIEW_NOTE_RUN_SUFFIX_I18N_KEYS = { dry_run: 'reviewNoteDryRunExtra' };

  function appendReviewNoteTooltip(host) {
    var wrap = document.createElement('div');
    wrap.className = 'rv-review-note';
    wrap.setAttribute('data-testid', 'ws-review-note');

    var tooltipWrap = document.createElement('span');
    tooltipWrap.className = 'tooltip-wrap';

    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'rv-flow-trigger';
    trigger.textContent = t('reviewNoteTriggerLabel');
    trigger.setAttribute('data-testid', 'ws-review-note-trigger');
    trigger.setAttribute('aria-describedby', 'wsReviewNoteBubble');
    /* 滑過、聚焦、點一下都會出現（有些瀏覽器點按鈕不給焦點），Esc 收起。 */
    function show(open) { wrap.classList.toggle('is-open', open); }
    trigger.addEventListener('mouseenter', function () { show(true); });
    trigger.addEventListener('mouseleave', function () { show(document.activeElement === trigger); });
    trigger.addEventListener('focus', function () { show(true); });
    trigger.addEventListener('blur', function () { show(false); });
    trigger.addEventListener('click', function () { trigger.focus(); show(true); });
    trigger.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !wrap.classList.contains('is-open')) return;
      e.stopPropagation();
      show(false);
    });

    var bubble = document.createElement('p');
    bubble.className = 'tooltip-bubble';
    bubble.id = 'wsReviewNoteBubble';
    bubble.setAttribute('role', 'tooltip');
    bubble.setAttribute('data-testid', 'ws-review-note-bubble');
    bubble.setAttribute('data-run-type', currentRunType);
    /* AC-3.40: both run types read the SAME explanation of the three-way
       decision; a dry run appends ONE sentence about what its finalization
       does NOT produce. Expressed as a lookup rather than an if, so the
       shared sentence can never drift between the two copies and adding a
       run type is a data change (Generalization-First). */
    var suffixKey = REVIEW_NOTE_RUN_SUFFIX_I18N_KEYS[currentRunType];
    bubble.textContent = t('reviewNote') + (suffixKey ? t(suffixKey) : '');

    tooltipWrap.appendChild(trigger);
    tooltipWrap.appendChild(bubble);
    wrap.appendChild(tooltipWrap);
    host.appendChild(wrap);
  }

  /* spec 015 v4.0.0 (US3/US6, FR-044/FR-014P, BREAKING): ONE review card
     shape for both run types -- no title row, no stats box, no consensus
     badge, no apply-majority, no annotator list, no deviation coloring; just
     the reviewed annotator's answer in the correction panel, closing on one
     decision pair. dry_run's consensus/gold adjudication model (FR-030/
     FR-039~FR-042) is gone with the merge it read from. */
  /* issue singyichen/label-suite#926/singyichen/label-suite#927 (FR-014P revision): decision buttons used to be docked
     inside the correction panel's Bypass row (dockDecisionsOnBypassRow(),
     removed) so they would survive the shared engine wholesale-rebuilding
     that panel. They now live in their own `.rv-decision-row` sibling,
     appended alongside the panel instead of inside it -- a sibling the
     engine never touches, so no re-attach mechanism is needed at all. */
  /* A real submission carries the annotator's own engine state (exact spans
     included), so it seeds through the OutputAnswer path. The demo fallback
     only has a CompactAnswer and takes the compact path -- entity offsets get
     resolved against the passage there (placeCompactEntities). */
  /* issue singyichen/label-suite#1053 (FR-103): `correctionSource`, when given, seeds the
     correction panel's engine state (seedReviewState()) instead of
     `submission` -- the FR-103 edit-entry path's own reviewer submission,
     not the annotator's. `reviewRowOriginals` (the "原答案：" comparison
     display) always stays on `submission` regardless, matching FR-103's
     "two uses, two sources" requirement. Omitted, behavior is unchanged:
     the unconditional interactive-branch call site below seeds both from
     `submission`, exactly as before. */
  function seedReviewRow(outKey, submission, correctionSource) {
    if (submission) {
      reviewRowOriginals[outKey] = describeOutputAnswer(outKey, submission);
      reviewRowOriginalTokens[outKey] = answerToken(outKey, submission);
      reviewRowOriginalAnswers[outKey] = convertSubmissionAnswer(outKey, submission);
      reviewRowOriginalBypass[outKey] = !!(submission.previewBypass && submission.previewBypass[outKey]);
      reviewRowOriginalBypassReason[outKey] = (submission.bypassReasons && submission.bypassReasons[outKey]) || '';
      if (!reviewRowSeeded[outKey]) {
        seedReviewState(outKey, correctionSource || submission, false);
        reviewRowSeeded[outKey] = true;
      }
      return;
    }
    var demoRow = demoAnnotatorRow();
    var answer = demoRow && demoRow.answers ? demoRow.answers[outKey] : null;
    reviewRowOriginals[outKey] = answer != null ? describeCompactAnswer(outKey, answer) : '';
    reviewRowOriginalBypass[outKey] = !!(demoRow && demoRow.bypass && demoRow.bypass[outKey]);
    /* The synthetic demo row (no real stored submission) never carries a
       Bypass reason -- unlike previewBypass/bypass, demoAnnotatorRow() has
       no equivalent field to read one from. */
    reviewRowOriginalBypassReason[outKey] = '';
    if (!reviewRowSeeded[outKey]) {
      seedReviewState(outKey, answer, true);
      reviewRowSeeded[outKey] = true;
      /* 示範答案沒有位置，放進修正區時才找出位置，所以拿放好的那一份當原答案。 */
      reviewRowOriginalTokens[outKey] = currentAnswerToken(outKey);
      reviewRowOriginalAnswers[outKey] = reviewRowOriginalBypass[outKey] ? null : deepClone(convertSubmissionAnswer(outKey, state));
    }
  }

  /* issue singyichen/label-suite#552/singyichen/label-suite#596 (FR-016A, design.md D2): `modify`/`bypass` must say why
     -- `approve` never does. The field is a direct child of the review card,
     AFTER the correction panel rather than inside it: the shared engine
     rebuilds that panel wholesale (FR-014P point 3), and anything nested
     inside it would be wiped on the next rebuild -- outside it, the field
     just stays. Visibility follows the row's decision through the same
     refresher list the decision buttons use, so shortcuts (FR-054) and
     draft restores drive it too. */
  var reviewRowReasons = {};

  function reviewRowReason(outKey, rowName) {
    return (reviewRowReasons[decisionKey(outKey, rowName)] || '').trim();
  }

  /* label-suite/label-suite#187: a modify/bypass decision may be submitted
     with no reason at all, so this field carries no `required` and the footer
     button carries no blocked look. The two blockers that remain (an
     undecided output type, a modify with an empty corrected answer) still
     reach handleReviewSubmit() unimpeded, which is what FR-083 needs so the
     toast can name the outKeys. */
  /* 審核、裁定與處置的理由欄是同一種：多行、最多 500 字，到上限時說一句；試標時標記員之後看得到，欄位下方一直有那一行，
     正式標記沒有（§修正與無法裁決要附理由 第 8、9 條，Q91、Q118）。 */
  function limitReason(input, testid, noteId) {
    input.rows = 2;
    input.className = 'input-textarea';
    input.maxLength = 500;
    var visible = document.createElement('p');
    visible.className = 'rv-review-reason-hint';
    visible.id = input.id + '-visible';
    visible.setAttribute('data-testid', testid + '-visible');
    if (currentRunType === 'dry_run' && !noteId) visible.textContent = t('reviewReasonVisible');
    var limit = document.createElement('p');
    limit.className = 'rv-review-reason-hint';
    limit.id = input.id + '-limit';
    limit.setAttribute('role', 'status');
    limit.setAttribute('data-testid', testid + '-limit');
    input.setAttribute('aria-describedby', (noteId || visible.id) + ' ' + limit.id);
    function sync() { limit.textContent = input.value.length >= input.maxLength ? t('reviewReasonLimit') : ''; }
    input.addEventListener('input', sync);
    sync();
    return { visible: visible, limit: limit, sync: sync };
  }

  /* 裁定與處置的理由欄：沒有標題，提示就是名稱。`noteId` 是整張卡只寫一次的那一行（仲裁版面，Q124），欄位下方就不再寫。 */
  function buildRulingReasonField(id, testid, placeholder, value, onInput, noteId) {
    var wrap = document.createElement('div');
    wrap.className = 'rv-review-reason';
    var input = document.createElement('textarea');
    input.id = id;
    input.setAttribute('data-testid', testid);
    input.setAttribute('placeholder', placeholder);
    input.setAttribute('aria-label', placeholder);
    input.value = value || '';
    var hints = limitReason(input, testid, noteId);
    input.addEventListener('input', function () { onInput(input.value); });
    wrap.append(input, hints.visible, hints.limit);
    return wrap;
  }

  function buildReviewReasonField(outKey, rowName) {
    var key = decisionKey(outKey, rowName);
    var wrap = document.createElement('div');
    wrap.className = 'rv-review-reason hidden';

    var label = document.createElement('label');
    label.className = 'rv-review-reason-label';
    label.textContent = t('reviewReasonLabel');
    var inputId = 'wsReviewReason-' + outKey;
    label.setAttribute('for', inputId);

    var input = document.createElement('textarea');
    input.id = inputId;
    input.setAttribute('data-testid', 'ws-review-reason');
    input.setAttribute('data-outkey', outKey);
    input.setAttribute('placeholder', t('reviewReasonPlaceholder'));
    var hints = limitReason(input, 'ws-review-reason');
    input.addEventListener('input', function () {
      if (leaveEditingWhenVoted()) return;
      reviewRowReasons[key] = input.value;
      persistReviewDraft();
    });

    /* Mounted only while the row's decision offers a reason (FR-016A:
       通過時不出現); the typed text lives in reviewRowReasons, so a re-mount
       restores it. */
    function refresh() {
      var offersReason = reviewDecisionOffersReason(reviewRowDecisions[key]);
      wrap.classList.toggle('hidden', !offersReason);
      if (offersReason && input.parentNode !== wrap) {
        input.value = reviewRowReasons[key] || '';
        wrap.append(label, input, hints.visible, hints.limit);
        hints.sync();
      } else if (!offersReason && input.parentNode === wrap) {
        wrap.replaceChildren();
      }
    }
    refresh();
    reviewDecisionRefreshers.push(refresh);
    return wrap;
  }

  function buildReviewRow(outKey, submission, correctionSource) {
    var row = buildReviewRowShell(null);

    seedReviewRow(outKey, submission, correctionSource);
    appendCorrectionControl(row, outKey);
    var decisionRow = document.createElement('div');
    decisionRow.className = 'rv-decision-row';
    decisionRow.appendChild(buildRowDecisionButtons(outKey, currentAnnotatorId(), null).el);
    row.appendChild(decisionRow);
    row.appendChild(buildReviewReasonField(outKey, currentAnnotatorId()));
    return row;
  }

  /* spec 015 FR-077/AC-3.42 (issue singyichen/label-suite#453) used to pair this with a pre-submit
     summary that restated, per output type, the original answer, the
     corrected answer, the decision and the submit consequence -- issue singyichen/label-suite#550
     revoked that summary (see the v4.55.0 Changelog entry). What survives:
     every decision records the answer it was made against, so a later edit
     of that answer invalidates it instead of silently riding along -- the
     live-edit twin of issue singyichen/label-suite#398's reload path (which stays as-is:
     FR-014S/AC-6.10 still excludes the correction's own value from draft
     persistence). */
  var reviewDecisionAnswers = {};

  /* AC-3.42: a decision must never outlive the value it judged. A restored
     FR-014S draft (AC-6.10) carries no snapshot, and is only ever restored
     when its correction was untouched -- so the freshly seeded answer IS
     the value it was made against; adopt it rather than resetting it. */
  function syncDecisionsWithCorrections() {
    var rowName = currentAnnotatorId();
    var reset = false;
    var quietRefresh = false;
    state.selectedOutputTypes.forEach(function (outKey) {
      var key = decisionKey(outKey, rowName);
      var decision = reviewRowDecisions[key];
      if (!decision) return;
      var answer = currentAnswerToken(outKey);
      if (!(key in reviewDecisionAnswers)) {
        reviewDecisionAnswers[key] = answer;
        return;
      }
      if (reviewDecisionAnswers[key] === answer) return;
      /* issue singyichen/label-suite#925: a `modify` decision's whole point IS changing the
         answer -- resetting it here would punish the exact action it
         represents. Keep the decision, re-anchor the snapshot to the new
         answer, and still refresh dependent UI (e.g. the quick-submit
         control's completion check) so it reflects the still-active
         decision -- just without the reset toast. approve/bypass are
         unaffected: their "this answer is fine as-is" / "cannot
         adjudicate" claim really does stop holding once the answer
         changes, so they still reset below. */
      if (decision === 'modify') {
        reviewDecisionAnswers[key] = answer;
        quietRefresh = true;
        return;
      }
      reviewRowDecisions[key] = null;
      delete reviewDecisionAnswers[key];
      reset = true;
    });
    if (!reset && !quietRefresh) return;
    reviewDecisionRefreshers.forEach(function (refresh) {
      refresh();
    });
    persistReviewDraft();
    if (!reset) return;
    showToast(t('toastReviewDecisionResetOnEdit'), 'warning');
  }

  /* issue singyichen/label-suite#515 (2-a) established these three functions as the single source
     for "is this review unit interactive" (not arbitration, not finalized,
     not empty); renderReviewerWorkspace()'s three early returns are the
     sole consumer since issue singyichen/label-suite#550 removed the summary's own duplicate
     interactivity re-renders (see the v4.55.0 Changelog entry). */
  var REVIEW_UNIT_BLOCK = {
    ARBITRATION: 'arbitration',
    /* issue singyichen/label-suite#1053 (FR-103): the DISPUTED unit's ARBITRATION branch above
       only catches an eligible arbiter; the reviewer who is the one who
       already submitted a decision on it (isArbiterCandidate() false for
       them precisely because they have a submission) falls through here
       instead of the interactive card. */
    SUBMITTED_DISPUTED: 'submitted_disputed',
    FINALIZED: 'finalized',
    /* issue singyichen/label-suite#824 (FR-093 本版修訂 4): a reviewer dropped from the task's
       reviewer_ids keeps read-only access to the units they reviewed, but
       may no longer submit a decision on anything. */
    OFF_ROSTER: 'off_roster',
    /* issue singyichen/label-suite#921 (FR-093): an in-roster reviewer who was not dealt THIS
       unit by the round-robin assignment (another roster reviewer holds
       it) may view it but not submit. */
    NOT_ASSIGNED: 'not_assigned',
    EMPTY: 'empty',
  };

  function currentReviewUnitStatus() {
    return window.LabelSuiteAnnotationWorkspaceData.getReviewUnitStatus(
      currentProfile.id, currentRunType, currentSampleId, currentIdentity, state.selectedOutputTypes
    );
  }

  /* Returns null when the unit IS interactive. */
  function reviewUnitBlockReason(unitStatus) {
    var workspaceData = window.LabelSuiteAnnotationWorkspaceData;
    /* 具仲裁資格的人，或裁定過這個單位的人（§審核員視角的六個互斥分支 第 1 條）。 */
    if (
      unitStatus === workspaceData.REVIEW_UNIT_STATUS.DISPUTED &&
      (workspaceData.isArbiterCandidate(currentProfile.id, currentRunType, currentSampleId, currentIdentity) ||
        workspaceData.isArbitrationSubmitted(
          currentProfile.id, currentRunType, currentSampleId, currentIdentity, state.selectedOutputTypes))
    ) {
      return REVIEW_UNIT_BLOCK.ARBITRATION;
    }
    /* issue singyichen/label-suite#1053 (FR-103): same DISPUTED gate as ARBITRATION above, but for
       the submitting reviewer instead of an arbiter -- reuses getSubmission()
       in the exact call shape isArbiterCandidate() itself uses internally
       (annotation-workspace.data.js:2581), not a second lookup. Checked
       after ARBITRATION (an eligible arbiter always takes that branch
       instead) and before FINALIZED, per FR-103's required position -- which
       means the OFF_ROSTER/NOT_ASSIGNED guards those later branches apply
       (isRosterReviewer()/isCurrentUnitAssigned()) MUST be repeated here too:
       FR-103 explicitly forbids changing OFF_ROSTER or NOT_ASSIGNED
       behavior, and a reviewer dropped from the roster (or reassigned away
       from this unit) after submitting on a since-disputed unit would
       otherwise be caught here first instead of falling through to those
       branches as before this change. */
    if (
      unitStatus === workspaceData.REVIEW_UNIT_STATUS.DISPUTED &&
      workspaceData.isRosterReviewer(currentProfile.id, currentIdentity.reviewerId) &&
      isCurrentUnitAssigned() &&
      workspaceData.getSubmission(currentProfile.id, 'reviewer', currentRunType, currentSampleId, currentIdentity)
    ) {
      return REVIEW_UNIT_BLOCK.SUBMITTED_DISPUTED;
    }
    if (unitStatus === workspaceData.REVIEW_UNIT_STATUS.FINALIZED) return REVIEW_UNIT_BLOCK.FINALIZED;
    /* issue singyichen/label-suite#824: after arbitration and finalization, never before them.
       Arbiter eligibility is judged against the task's arbiter_ids
       (isArbiterCandidate, FR-060) -- a different roster from the task's
       reviewer_ids -- so gating earlier would shut the arbitration entry
       for a legitimate arbiter who was never a checked reviewer. And a
       finalized unit is read-only for everyone already; its finalized card
       (FR-094) tells an off-roster viewer strictly more than this note. */
    if (!workspaceData.isRosterReviewer(currentProfile.id, currentIdentity.reviewerId)) {
      return REVIEW_UNIT_BLOCK.OFF_ROSTER;
    }
    /* issue singyichen/label-suite#921: EMPTY is checked before NOT_ASSIGNED, not after. A truly
       empty unit (no annotator submission, no demo mock row) contributes no
       entry to getAssignedReviewUnits()'s input universe at all (see
       isCurrentUnitAssigned() below), so it has NO assigned reviewer for
       ANYONE yet -- isCurrentUnitAssigned() would be false regardless of
       who is asking, including the reviewer this unit will eventually
       round-robin to once it exists. Checking assignment first would tell
       that future assignee "not assigned to you", which is false (no
       assignment has happened yet); "nothing submitted yet" (EMPTY, issue
       singyichen/label-suite#307) is the accurate message. Once a submission lands the unit
       enters the enumeration and NOT_ASSIGNED becomes the correct gate for
       anyone but its actual assignee. */
    if (unitStatus === null && !demoAnnotatorRow()) return REVIEW_UNIT_BLOCK.EMPTY;
    /* issue singyichen/label-suite#921: closes the gate annotation-list already enforces
       (filterToAssignedUnits(), issue singyichen/label-suite#824) -- checked after ARBITRATION so
       a disputed unit this reviewer may arbitrate is never blocked here
       (FR-060's roster is separate from the assignment roster), and after
       OFF_ROSTER so a fully off-roster reviewer keeps that more specific
       note. */
    if (!isCurrentUnitAssigned()) {
      return REVIEW_UNIT_BLOCK.NOT_ASSIGNED;
    }
    return null;
  }

  /* 畫面上是不是可互動的審核卡；當事審核員按了「修改我的審核」之後也算。 */
  function isReviewCardInteractive() {
    var reason = reviewUnitBlockReason(currentReviewUnitStatus());
    return reason === null || (reason === REVIEW_UNIT_BLOCK.SUBMITTED_DISPUTED && reviewSubmittedEditMode);
  }

  /* issue singyichen/label-suite#921 (FR-093): is the CURRENT review unit assigned to the current
     reviewer? Feeds getAssignedReviewUnits() the full, unfiltered unit
     universe from enumerateReviewUnits() -- NOT buildUnits(), which (since
     issue singyichen/label-suite#956) already narrows to the reviewer's own units -- and checks
     membership for just this one unit; no second assignment derivation.
     Using buildUnits()'s filtered output here would leave out what the
     others hold and corrupt this answer. By the time this runs, the
     ARBITRATION branch above has already caught any disputed unit this
     reviewer may arbitrate, so no separate carve-out is needed here. */
  function isCurrentUnitAssigned() {
    /* PROTOTYPE-ONLY（sim_state=rejoined）：被移出名冊又重新加入，以前的單位都不再歸他。 */
    if (currentProfile.rejoinedReviewer) return false;
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var units = enumerateReviewUnits().map(function (unit) {
      return { sample_id: unit.recordId, annotator_id: unit.annotatorId };
    });
    var assigned = data.getAssignedReviewUnits(currentProfile.id, currentRunType, currentIdentity.reviewerId, units);
    return assigned.some(function (unit) {
      return unit.sample_id === String(currentSampleId) && unit.annotator_id === currentAnnotatorId();
    });
  }

  /* The shared engine owns every correction control and exposes no change
     hook, so mirror markUnsaved()'s delegated-capture approach on the
     preview root and re-derive on the next tick, after the engine's own
     handler has written the new value into state -- decision clicks land
     here too, which is what keeps a decision from outliving the answer it
     judged (syncDecisionsWithCorrections(), AC-3.42 point 2). */
  (function watchReviewEdits() {
    var previewRoot = document.getElementById('annotationPreview');
    if (!previewRoot) return;
    var queued = false;
    function schedule() {
      if (currentRole !== 'reviewer' || queued) return;
      queued = true;
      setTimeout(function () {
        queued = false;
        if (leaveEditingWhenVoted()) return;
        syncDecisionsWithCorrections();
        captureReviewEdit();
      }, 0);
    }
    ['input', 'change', 'click'].forEach(function (eventName) {
      previewRoot.addEventListener(eventName, schedule, true);
    });
  })();

  /* FR-014N: entity_recognition and relation_identification are two stages
     of ONE annotation action (mark the spans, then link them), and the
     engine already models them that way -- the relation panel it mounts is
     a superset that renders the raw text, the entity type selector, both
     bypass toggles and the relation builder. Giving each output type its
     own correction control therefore painted the same sample text twice on
     one screen (three times with the 原始文本 card on top), all copies
     visually identical, so nothing told the reviewer which one was
     interactive. A task shipping both collapses them into a single card:
     exactly one 直接修正 panel mounted from relation_identification, closing
     on one labeled decision pair per output type. Decisions stay keyed by
     output type, so the submit gate is unaffected. */
  var SPAN_OUTPUT_KEYS = ['entity_recognition', 'relation_identification'];

  function mergedSpanKeys() {
    var keys = SPAN_OUTPUT_KEYS.filter(function (outKey) {
      return state.selectedOutputTypes.indexOf(outKey) >= 0;
    });
    return keys.length === SPAN_OUTPUT_KEYS.length ? keys : null;
  }

  function buildSectionLabel(outKey) {
    var label = document.createElement('div');
    label.className = 'rv-section-label';
    label.setAttribute('data-testid', 'ws-review-section-label');
    label.textContent = outputLabel(outKey);
    return label;
  }

  function buildMergedSpanReviewRow(outKeys, submission, correctionSource) {
    /* One panel stands in for both output types, so each decision pair keeps
       its type label -- unlike a single-type card, where the pair is
       unambiguous on its own (FR-014P). */
    var decisionEls = outKeys.map(function (outKey) {
      var group = document.createElement('div');
      group.className = 'rv-merged-decision';
      group.appendChild(buildSectionLabel(outKey));
      group.appendChild(buildRowDecisionButtons(outKey, currentAnnotatorId(), null).el);
      group.appendChild(buildReviewReasonField(outKey, currentAnnotatorId()));
      return group;
    });
    var row = buildReviewRowShell(null);

    outKeys.forEach(function (outKey) {
      seedReviewRow(outKey, submission, correctionSource);
    });

    appendCorrectionControl(row, 'relation_identification', 'span', outKeys);
    var decisionRow = document.createElement('div');
    decisionRow.className = 'rv-decision-row';
    decisionEls.forEach(function (el) { decisionRow.appendChild(el); });
    row.appendChild(decisionRow);
    return row;
  }

  /* Reviewer and annotator share the same sample-source contract (spec 015
     v2.0.0 US3 行為規則: "Reviewer 與 Annotator 共用相同樣本來源契約與導覽
     骨架，避免視圖不一致") -- the reviewer must also see the original
     source text, not only the review rows. Data Fairness still applies:
     only fieldRoleMap 'input' fields are ever surfaced here (same Input-only
     rule as getRecordSummaryText in annotation-workspace.data.js); non-string input-role
     fields (e.g. absa_va's structured `utterances` column) are skipped in
     favor of their scalar sibling ('text'), same generalized rule 裁決6
     applied to the dashboard test helper. */
  function buildReviewerInputText(record, fieldRoleMap) {
    var inputKeys = Object.keys(fieldRoleMap || {}).filter(function (key) {
      return fieldRoleMap[key] === 'input';
    });
    return inputKeys
      .map(function (key) {
        var value = record[key];
        if (typeof value === 'string') return value;
        return isObjectArrayValue(value) ? dialogueJoinedText(value) : null;
      })
      .filter(Boolean)
      .join('\n\n');
  }
  /* ---- Arbitration layout (spec 015 v5.0.0 FR-061, issue singyichen/label-suite#596 task 3.2) --
     A DISPUTED unit opened by an arbiter candidate (FR-060) swaps the whole
     review card for this layout: the annotator's answers stay read-only for
     context, and every still-open dispute item offers the FR-061 three-exit
     choice -- 採 A（標記員）／採 B（審核員）／兩者皆非. Correction controls
     and the ✕/✓ row decisions never render — an arbiter picks a side (or
     rejects both), they do not re-annotate.

     v5.0.0 removal: the former per-item majority-vote convergence
     (resolveDisputeConvergence) is gone -- FR-093 assigns exactly one
     reviewer per unit, so there is no vote to tally and every dispute item
     is decided by the arbiter, not auto-converged. */
  var arbitrationChoices = {};
  /* issue singyichen/label-suite#568: dispute item ids still open on the rendered unit, read by
     the action-bar submit (handleArbitrationSubmit). */
  var arbitrationOpenItemIds = [];
  /* FR-089 / AC-3.50: one reason per OPEN dispute item, keyed the same way
     the choices are. Per item rather than per submit because a card can
     finalize several items at once and one shared sentence would not say
     why any single one went the way it did. */
  var arbitrationReasons = {};
  /* 還沒送出的裁定，一個單位一份，只在這個頁籤的記憶體（§仲裁版面 第 20 條）：{ choices, reasons, opened }。
     `opened` 是開啟時的票與審核；裁定要看的東西變了，留著的就不再使用。 */
  var arbitrationEdits = {};
  var arbitrationOpened = null;
  /* 還沒確認的例外處置，一項一份（§例外處置畫面的外殼 第 8 條）：{ action, reason, custom }。 */
  var exceptionEdits = {};

  function exceptionEditKey(sampleId, annotatorId, item) {
    return [sampleId, annotatorId, item.outKey, item.key].join('\u0000');
  }

  function keepArbitrationEdit() {
    var key = unitKey(currentSampleId);
    var isEmpty = !Object.keys(arbitrationChoices).length &&
      !Object.keys(arbitrationReasons).some(function (id) { return arbitrationReasons[id].trim(); });
    if (isEmpty) delete arbitrationEdits[key];
    else arbitrationEdits[key] = { choices: arbitrationChoices, reasons: arbitrationReasons, opened: arbitrationOpened };
  }

  /* 裁定時依據的東西：這個單位的票，與審核員送出的審核。 */
  function readArbitrationBasis() {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var arbState = data.getArbitrationState(currentProfile.id, currentRunType, currentSampleId, currentIdentity);
    return {
      votes: JSON.stringify(Object.keys(arbState).sort().map(function (id) { return [id, arbState[id].votes]; })),
      review: JSON.stringify(data.readReviewerSubmissions(currentProfile.id, currentRunType, currentSampleId, currentIdentity)),
    };
  }

  /* label-suite/label-suite#187: no reason-based blocker lives here any more.
     Spec 04-02 §仲裁版面 point 7 makes the 兩者皆非 reason OPTIONAL and point 9
     names "every dispute item decided" as the ONLY thing that stops a submit,
     so neither the submit guard nor the blocked-look marker that went with it
     has anything left to express. */

  /* 爭議項的值寫成人看得懂的字：整份答案逐筆列出，單一筆帶類型。 */
  function formatDisputeValue(value) {
    if (value == null || value === '' || (Array.isArray(value) && !value.length)) return t('reviewNoAnswer');
    if (Array.isArray(value)) return value.map(formatDisputeValue).join('、');
    if (typeof value !== 'object') return String(value);
    if (value.subj != null) return tripleWithType(value, ' → ');
    if (value.text != null) return value.text + ' · ' + (value.type || value.label);
    return Object.keys(value).map(function (name) { return name + '=' + value[name]; }).join('、');
  }

  /* 爭議項某一側的值。逐項的爭議，沒有標它的那一側寫「不標這一項」，不寫「（無）」（Q123）；
     整個輸出類型一項而標記員自己勾了「無法判定」的，照寫「無法判定」。 */
  function disputeSideText(item, value) {
    if (value !== null && value !== undefined) return formatDisputeValue(value);
    if (item.key !== item.outKey) return t('reviewNoItem');
    var submission = getAnnotatorSubmission();
    return t(submission && (submission.previewBypass || {})[item.outKey] ? 'reviewOriginalAnswerBypass' : 'reviewNoAnswer');
  }

  /* B 側的值；審核員選「無法裁決」時寫決策，不寫值。 */
  function reviewerSideText(item, reviewerSubmission) {
    var decisions = (reviewerSubmission && reviewerSubmission.answers.decisions) || {};
    var value = reviewerSubmission ? item.reviewerValues[reviewerSubmission.reviewerId] : undefined;
    return decisions[item.outKey] === 'bypass' ? t('reviewBypassLabel') : disputeSideText(item, value);
  }

  function disputeItemId(item) {
    return item.outKey + '::' + item.key;
  }

  /* issue singyichen/label-suite#408: compareOutputAnswer()'s default branch (single_label /
     single_dim / free_text -- any output type with no merge-key concept)
     sets diff.key = outKey, so item.key === item.outKey for every dispute
     item on those output types. Rendering both unconditionally duplicated
     the outKey ("single_label · single_label"); only append the key when
     it actually adds information beyond the outKey. */
  function disputeItemLabel(item) {
    if (item.key === item.outKey) return outputLabel(item.outKey);
    return outputLabel(item.outKey) + ' · ' + disputeItemName(item);
  }

  /* 一項的內容：標記員標的，他沒有標就是審核員的。 */
  function disputeItemValue(item) {
    return item.annotatorValue || Object.keys(item.reviewerValues || {}).map(function (id) {
      return item.reviewerValues[id];
    })[0];
  }

  /* 鍵裡是起訖的數字，畫面寫成文字加它在哪一段、從哪到哪。 */
  function disputeItemName(item) {
    var value = disputeItemValue(item);
    if (value && value.subj != null) return tripleWithType(value, ' / ');
    if (value && value.text != null) return fmtRelSpan(value) + ' / ' + (value.type || value.label);
    return String(item.key).split('::').join(' / ');
  }

  /* 這個單位目前的結果；`pending` 是還沒送出的選擇（見 getUnitResult()）。 */
  function currentUnitResult(pending) {
    return window.LabelSuiteAnnotationWorkspaceData.getUnitResult(
      currentProfile.id, currentRunType, currentSampleId, currentIdentity, state.selectedOutputTypes, pending);
  }

  function currentDisputeItems() {
    return window.LabelSuiteAnnotationWorkspaceData.getDisputeItems(
      currentProfile.id, currentRunType, currentSampleId, currentIdentity, state.selectedOutputTypes
    );
  }

  /* 輸出類型在畫面上的名稱，不顯示內部的鍵名。 */
  function outputLabel(outKey) {
    var outReg = window.OUTPUT_TYPE_REGISTRY && window.OUTPUT_TYPE_REGISTRY[outKey];
    return (outReg && outReg[state.lang]) || outKey;
  }

  function buildArbitrationChoiceButton(testid, text, onSelect) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mini-btn';
    btn.setAttribute('data-testid', testid);
    btn.setAttribute('aria-pressed', 'false');
    btn.textContent = text;
    btn.addEventListener('click', onSelect);
    return btn;
  }

  /* FR-061 point 2 / AC-4.54: B's wording follows the assigned reviewer's
     DECISION for this outKey, never whether a value happens to be stored.
     The older reading ran design.md D2's "bypass 不存值" rule backwards --
     "a `modify` always carries a real replacement value" -- and the submit
     path falsifies that: it stores currentRowAnswer() unconditionally
     (:4866), so a reviewer who clears the answer panel and chooses 修正
     persists an empty `modify` and was reported to the arbiter as
     無法判定 -- a decision they never made, under a B option that exists
     to represent that decision. Same move getDisputeItems() already made for
     the opposite direction in issue singyichen/label-suite#753 (data.js :2238, "`bypass` is
     decided by the DECISION, never by the diff"). */
  function arbitrationBChoiceText(item, reviewerSubmission) {
    return t('arbitrationChoiceB').replace('{value}', reviewerSideText(item, reviewerSubmission));
  }

  /* issue singyichen/label-suite#913: readReviewerSubmissions() returns bucket-key sort order
     (data.js listSubmissionBucketKeys()), not the FR-093 sticky owner --
     taking [0] silently picked whichever reviewer id sorted first among
     leftover submissions from a pre-singyichen/label-suite#921 assignment-gate gap. Both callers
     that need "the" reviewer submission for a unit (renderArbitrationCard's
     B side, buildExceptionPoolItemRow's 採審核員答案) go through here so
     they agree with getStickyReviewerId()/data.js's own sticky derivation
     instead of each re-deriving it. Falls back to [0] only when no
     submission is tagged sticky (should not happen -- every submitted
     reviewerSubmission is also scanned into getStickyReviewers() -- kept
     for a null result rather than dropping the row entirely). */
  function resolveStickyReviewerSubmission(taskId, runType, sampleId, identity) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var submissions = data.readReviewerSubmissions(taskId, runType, sampleId, identity);
    var stickyReviewerId = data.getStickyReviewerId(taskId, runType, sampleId, identity);
    if (stickyReviewerId) {
      var sticky = submissions.filter(function (s) { return s.reviewerId === stickyReviewerId; })[0];
      if (sticky) return sticky;
    }
    return submissions[0] || null;
  }

  /* `reviewerSubmission` is the unit's ONE assigned reviewer (FR-093) --
     there is exactly one B value per item, never a per-reviewer list to
     dedup (design.md D2 point 2: "MUST NOT 出現多個 B"). */
  function buildArbitrationItemRow(item, reviewerSubmission, index) {
    var itemId = disputeItemId(item);
    var row = document.createElement('div');
    row.setAttribute('data-testid', 'ws-arbitration-item');
    row.setAttribute('data-item-id', itemId);
    row.style.cssText = 'padding:10px 0;border-top:1px solid var(--color-border);';

    var label = document.createElement('div');
    label.style.cssText = 'font-size:12px;font-weight:600;margin-bottom:6px;';
    label.textContent = disputeItemLabel(item);
    row.appendChild(label);

    /* B 是修正或「無法裁決」時附上審核員的理由；通過但改過答案的沒有那一行（04-02-S250，Q119）。 */
    var answers = (reviewerSubmission && reviewerSubmission.answers) || {};
    if (reviewDecisionOffersReason((answers.decisions || {})[item.outKey] || 'approve')) {
      var why = document.createElement('div');
      why.setAttribute('data-testid', 'ws-arbitration-reviewer-reason');
      why.style.cssText = 'font-size:12px;color:var(--color-text-soft);margin-bottom:6px;white-space:pre-line;';
      why.textContent = t('arbitrationReviewerReason')
        .replace('{reason}', reasonText((answers.reasons || {})[item.outKey]) || t('reasonNotProvided'));
      row.appendChild(why);
    }

    /* Before the choice buttons, not after: the reason is what makes the
       choice legible later, and a field below the control you just pressed
       reads as an afterthought. Optional for all three choices (Q45). */
    var reasonField = buildRulingReasonField('wsArbitrationReason-' + index, 'ws-arbitration-reason',
      t('arbitrationReasonPlaceholder'), arbitrationReasons[itemId], function (value) {
        arbitrationReasons[itemId] = value;
        keepArbitrationEdit();
      }, 'wsArbitrationReasonVisible');
    reasonField.firstChild.setAttribute('data-item-id', itemId);
    reasonField.style.margin = '0 0 8px';
    row.appendChild(reasonField);

    var group = document.createElement('div');
    group.className = 'rv-choice-group rv-choice-group--wrap';
    var buttons = [];
    function press(btn) {
      buttons.forEach(function (b) {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
        b.classList.toggle('mini-btn-active-approve', b === btn);
      });
    }
    function select(choice, value, btn) {
      arbitrationChoices[itemId] = { itemId: itemId, choice: choice, value: value };
      keepArbitrationEdit();
      clearRulingConflicts();
      press(btn);
      renderLeavingRelations();
    }

    var aBtn = buildArbitrationChoiceButton(
      'ws-arbitration-choose-a', t('arbitrationChoiceA').replace('{value}', disputeSideText(item, item.annotatorValue)),
      function () { select('adopt_a', item.annotatorValue, aBtn); }
    );
    buttons.push(aBtn);
    group.appendChild(aBtn);

    var bValue = reviewerSubmission ? item.reviewerValues[reviewerSubmission.reviewerId] : undefined;
    var bBtn = buildArbitrationChoiceButton(
      'ws-arbitration-choose-b', arbitrationBChoiceText(item, reviewerSubmission),
      function () { select('adopt_b', bValue, bBtn); }
    );
    buttons.push(bBtn);
    group.appendChild(bBtn);

    /* FR-061 point 3: the third exit -- neither side is adoptable. Carries
       no finalized value of its own; a completed submission lands the item
       in the final exception pool (FR-095) instead of the arbitration
       store. */
    var rejectBtn = buildArbitrationChoiceButton(
      'ws-arbitration-choose-reject', t('arbitrationChoiceReject'),
      function () { select('reject', null, rejectBtn); }
    );
    buttons.push(rejectBtn);
    group.appendChild(rejectBtn);
    var kept = arbitrationChoices[itemId];
    if (kept) press({ adopt_a: aBtn, adopt_b: bBtn, reject: rejectBtn }[kept.choice]);

    row.appendChild(group);
    return row;
  }

  /* 照現在選的算，有關係會因為用到的實體不在而一起不列入時，按下之前先說是哪幾筆（§仲裁版面 第 22 條）。 */
  function renderLeavingRelations() {
    var note = document.querySelector('[data-testid="ws-relations-leaving"]');
    if (!note) return;
    var text = window.LabelSuiteAnnotationWorkspaceData.describeLeavingRelations(currentUnitResult({ votes: arbitrationChoices }), state.lang);
    if (note.textContent !== text) note.textContent = text;
  }

  /* 選的各項合起來不符合作答規則（§仲裁版面 第 19 條）：每一項旁邊都寫同一句。仲裁與例外處置共用。 */
  function clearRulingConflicts() {
    document.querySelectorAll('[data-testid="ws-ruling-conflict"]').forEach(function (note) { note.remove(); });
  }
  function rulingConflictText(conflict) {
    return t('rulingConflict').replace('{reason}',
      t(conflict.reason === 'overlap' ? 'rulingConflictOverlap' : 'rulingConflictTooMany').replace('{n}', String(conflict.max)));
  }
  /* 回傳有沒有擋下。`chosen` 是 [{ item, value }]。 */
  function showRulingConflicts(chosen) {
    clearRulingConflicts();
    var conflicts = window.LabelSuiteAnnotationWorkspaceData.findRulingConflicts(
      currentProfile.id, currentRunType, currentSampleId, currentIdentity, currentProfile.outputs, chosen);
    var first = null;
    conflicts.forEach(function (conflict) {
      document.querySelectorAll('#annotationPreview [data-item-id]').forEach(function (row) {
        if (row.tagName === 'TEXTAREA' || conflict.itemIds.indexOf(row.getAttribute('data-item-id')) === -1) return;
        var note = document.createElement('p');
        note.className = 'rv-ruling-conflict';
        note.setAttribute('role', 'alert');
        note.setAttribute('data-testid', 'ws-ruling-conflict');
        note.textContent = rulingConflictText(conflict);
        row.querySelector('.rv-choice-group').after(note);
        first = first || row;
      });
    });
    if (first) (first.querySelector('[aria-pressed="true"]') || first).focus();
    return conflicts.length > 0;
  }

  /* 裁定過的一項寫成一行：定案值與依據；兩者皆非而還沒處置的寫等誰（§仲裁版面 第 21 條）。 */
  function buildRuledRow(item, arbState, exceptionPool) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var stored = arbState[disputeItemId(item)];
    var record = data.exceptionPoolRecordFor(exceptionPool, item);
    var row = document.createElement('div');
    row.className = 'rv-ruled-item';
    var text;
    if (record && record.action === 'exclude_from_dataset') {
      text = t('exceptionActionExcludeFromDataset');
    } else if (record && data.hasLegitimateFinalizedValue(record)) {
      text = finalValueText(record.finalized_value, record.is_bypass || item.key === item.outKey) + '（' + t(EXCEPTION_BASIS_I18N_KEYS[record.action]) + '）';
    } else if (stored && stored.finalized_by) {
      text = finalValueText(stored.finalized_value, item.key === item.outKey) + '（' + rulingBasis(stored) + '）';
    } else {
      text = t('arbitrationAwaitingLeader');
    }
    row.setAttribute('data-testid', text === t('arbitrationAwaitingLeader') ? 'ws-arbitration-awaiting' : 'ws-arbitration-finalized');
    row.textContent = disputeItemLabel(item) + '：' + text;
    return row;
  }
  /* 「無法裁決」採 B、或自訂答案勾了「無法判定」，整個輸出類型的定案值是空的，寫「無法判定」；
     逐項的爭議採了沒有標它的一側，寫「不標這一項」。 */
  function finalValueText(value, isWholeOutput) {
    if (value !== null && value !== undefined) return formatDisputeValue(value);
    return t(isWholeOutput ? 'reviewOriginalAnswerBypass' : 'reviewNoItem');
  }
  function rulingBasis(stored) {
    var vote = (stored.votes || []).filter(function (entry) { return entry.arbiter_id === stored.finalized_by; }).pop() || {};
    if (vote.source !== 'leader') return t(ARBITRATION_BASIS_I18N_KEYS[vote.choice]);
    return t(vote.choice === 'adopt_a' ? 'finalizedBasisLeaderAnnotator' : 'finalizedBasisLeaderReviewer')
      .replace('{why}', t(leaderReason(vote) === 'all_involved' ? 'leaderWhyAllInvolved' : 'leaderWhyNoArbiter'));
  }
  /* 為什麼由負責人裁定；票或歷程事件上有寫就照寫的。 */
  function leaderReason(record) {
    return record.leader_reason || window.LabelSuiteAnnotationWorkspaceData.getUnitRulers(
      currentProfile.id, currentRunType, currentSampleId, currentAnnotatorId()).leaderReason;
  }
  /* 這個單位逐項的裁定結果；還沒裁定的不寫。 */
  function appendRuledRows(card) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var arbState = data.getArbitrationState(currentProfile.id, currentRunType, currentSampleId, currentIdentity);
    var pool = data.getExceptionPool(currentProfile.id, currentRunType, currentSampleId, currentIdentity);
    currentDisputeItems().forEach(function (item) {
      if (((arbState[disputeItemId(item)] || {}).votes || []).length) card.appendChild(buildRuledRow(item, arbState, pool));
    });
  }

  /* What source supplied a finalized answer, named on the finalized card. */
  var ARBITRATION_BASIS_I18N_KEYS = {
    adopt_a: 'finalizedBasisArbitrationAnnotator',
    adopt_b: 'finalizedBasisArbitrationReviewer',
  };
  var EXCEPTION_BASIS_I18N_KEYS = {
    adopt_annotator: 'finalizedBasisExceptionAnnotator',
    adopt_reviewer: 'finalizedBasisExceptionReviewer',
    custom_answer: 'finalizedBasisExceptionCustom',
  };
  /* Shared by the still-interactive exception-pool action buttons. This is
   * deliberately separate from the finalized-card basis wording above:
   * one names an available action, the other explains an outcome. */
  var EXCEPTION_ACTION_I18N_KEYS = {
    adopt_annotator: 'exceptionActionAdoptAnnotator',
    adopt_reviewer: 'exceptionActionAdoptReviewer',
    custom_answer: 'exceptionActionCustomAnswer',
    exclude_from_dataset: 'exceptionActionExcludeFromDataset',
  };

  /* 被排除的項目沒有定案值，最終結果照寫這一項已排除（§定稿結果卡 第 9 條，S372）。 */
  function buildFinalizedAnswerSection(testId, labelKey, answers, excludedItems, bypassed) {
    var section = document.createElement('div');
    section.className = 'rv-finalized-summary';
    section.setAttribute('data-testid', testId);

    var label = document.createElement('span');
    label.className = 'rv-finalized-summary-label';
    label.textContent = t(labelKey) + '：';
    section.appendChild(label);

    var values = document.createElement('span');
    values.className = 'rv-finalized-summary-values';
    function addLine(text) {
      var line = document.createElement('span');
      line.className = 'rv-finalized-summary-value';
      line.textContent = text;
      values.appendChild(line);
    }
    state.selectedOutputTypes.forEach(function (outKey) {
      var excluded = (excludedItems || []).filter(function (item) { return item.outKey === outKey; });
      var described = describeCompactAnswer(outKey, answers[outKey]);
      if (described || !excluded.length) {
        addLine(outputLabel(outKey) + '：' + (described || t((bypassed || {})[outKey] ? 'reviewOriginalAnswerBypass' : 'reviewNoAnswer')));
      }
      excluded.forEach(function (item) { addLine(disputeItemLabel(item) + '：' + t('exceptionActionExcludeFromDataset')); });
    });
    section.appendChild(values);
    return section;
  }

  function finalizedBasisLabels(arbState, exceptionPool) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var labels = [];
    function pushText(label) { if (labels.indexOf(label) === -1) labels.push(label); }
    function pushLabel(key) { if (key) pushText(t(key)); }
    /* 自訂答案取代整個輸出類型的答案，先前逐項定案的依據就不再算數（Q52）。 */
    var replaced = {};
    state.selectedOutputTypes.forEach(function (outKey) {
      replaced[outKey] = data.exceptionPoolEntries(exceptionPool, outKey).some(function (entry) {
        return entry.record.action === 'custom_answer' && data.hasLegitimateFinalizedValue(entry.record);
      });
    });
    Object.keys(arbState).forEach(function (itemId) {
      var stored = arbState[itemId];
      if (replaced[itemId.split('::')[0]]) return;
      if (!stored || !stored.finalized_by || !data.hasLegitimateFinalizedValue(stored)) return;
      pushText(rulingBasis(stored));
    });
    Object.keys(exceptionPool).forEach(function (outKey) {
      var record = exceptionPool[outKey];
      if (!record) return;
      if (record.action !== 'exclude_from_dataset' && !data.hasLegitimateFinalizedValue(record)) return;
      pushLabel(EXCEPTION_BASIS_I18N_KEYS[record.action]);
    });
    return labels;
  }

  function buildFinalizedBasis(labels) {
    var section = document.createElement('div');
    section.className = 'rv-finalized-summary rv-finalized-basis';
    section.setAttribute('data-testid', 'ws-finalized-basis');
    var label = document.createElement('span');
    label.className = 'rv-finalized-summary-label';
    label.textContent = t('finalizedBasisLabel') + '：';
    section.appendChild(label);
    section.appendChild(document.createTextNode(labels.join('；')));
    return section;
  }

  /* 微型衝突歷程（規格 04-02 §定稿結果卡 第 4～6 條）：每個曾衝突的項目一列責任鏈，
     停留或聚焦時展開完整帳號與時間。時間與帳號讀自送出紀錄、仲裁票、收尾紀錄與歷程事件，不另存一份。 */
  function conflictTraceSteps(item, arbState, poolVersions) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    /* 沒有標那一項的那一側寫出來（§定稿結果卡 第 4 條）。 */
    var isWhole = item.key === item.outKey;
    var colon = state.lang === 'en' ? ': ' : '：';
    function sideNote(value) { return !isWhole && (value === null || value === undefined) ? colon + t('reviewNoItem') : ''; }
    var steps = [{
      text: t('traceAnnotator') + sideNote(item.annotatorValue), role: 'wsHistoryRoleAnnotator', actor: currentAnnotatorId(),
      at: data.getSampleSubmittedAt(currentProfile.id, 'annotator', currentRunType, currentSampleId, currentIdentity),
    }];
    var review = resolveStickyReviewerSubmission(currentProfile.id, currentRunType, currentSampleId, currentIdentity);
    if (review) {
      var decision = (review.answers.decisions || {})[item.outKey];
      steps.push({
        text: t('traceReviewer').replace('{decision}', t(REVIEW_DECISION_LABEL_KEYS[decision] || 'reviewModifyLabel')) +
          sideNote(item.reviewerValues[review.reviewerId]),
        role: 'wsHistoryRoleReviewer', actor: review.reviewerId,
        at: data.getSampleSubmittedAt(currentProfile.id, 'reviewer', currentRunType, currentSampleId,
          { annotatorId: currentAnnotatorId(), reviewerId: review.reviewerId }),
      });
    }
    var vote = ((arbState[disputeItemId(item)] || {}).votes || []).slice(-1)[0];
    if (vote) {
      var choice = { adopt_a: 'A', adopt_b: 'B' }[vote.choice] || t('arbitrationChoiceReject');
      steps.push({
        text: t(vote.source === 'leader' ? 'traceLeader' : 'traceArbiter').replace('{choice}', choice),
        role: vote.source === 'leader' ? 'wsHistoryRoleProjectLeader' : 'wsHistoryRoleArbiter',
        actor: vote.arbiter_id, at: vote.voted_at,
      });
    }
    data.exceptionPoolVersionsFor(poolVersions, item).forEach(function (settled) {
      steps.push({
        text: t('traceException').replace('{action}', t(EXCEPTION_ACTION_I18N_KEYS[settled.action])),
        role: 'wsHistoryRoleProjectLeader', actor: settled.resolver_id, at: settled.resolved_at,
      });
    });
    return steps;
  }

  function buildConflictTrace(items, arbState, poolVersions, leftRelations) {
    var section = document.createElement('div');
    section.className = 'rv-finalized-summary';
    section.setAttribute('data-testid', 'ws-finalized-trace');
    var label = document.createElement('span');
    label.className = 'rv-finalized-summary-label';
    label.textContent = t('conflictTraceLabel') + '：';
    section.appendChild(label);
    var rows = document.createElement('div');
    rows.className = 'rv-finalized-summary-values';
    items.forEach(function (item, i) {
      var steps = conflictTraceSteps(item, arbState, poolVersions);
      var row = document.createElement('div');
      row.className = 'rv-trace-row';
      row.tabIndex = 0;
      row.setAttribute('role', 'group');
      row.setAttribute('data-testid', 'ws-finalized-trace-row');
      row.setAttribute('aria-describedby', 'wsTraceDetail' + i);
      var line = document.createElement('span');
      line.textContent = disputeItemLabel(item) + '：' + steps.map(function (step) { return step.text; }).join(' ➔ ');
      row.appendChild(line);
      var detail = document.createElement('span');
      detail.className = 'rv-trace-detail';
      detail.id = 'wsTraceDetail' + i;
      detail.setAttribute('role', 'tooltip');
      detail.textContent = steps.map(function (step) {
        return t(step.role) + ' · ' + partyLabel(step.actor) + (step.at ? ' · ' + formatHistoryTime(step.at) : '');
      }).join('\n');
      row.appendChild(detail);
      rows.appendChild(row);
    });
    /* 用到的實體不在最終答案裡而一起不列入的關係，不論有沒有衝突，一筆一列（§定稿結果卡 第 6 條）。 */
    leftRelations.forEach(function (text) {
      var row = document.createElement('div');
      row.setAttribute('data-testid', 'ws-finalized-left-relation');
      row.textContent = text;
      rows.appendChild(row);
    });
    section.appendChild(rows);
    return section;
  }

  function renderArbitrationCard(preview, submission) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    arbitrationOpened = readArbitrationBasis();
    var kept = arbitrationEdits[unitKey(currentSampleId)];
    if (kept && JSON.stringify(kept.opened) !== JSON.stringify(arbitrationOpened)) {
      delete arbitrationEdits[unitKey(currentSampleId)];
      kept = null;
    }
    arbitrationChoices = kept ? kept.choices : {};
    arbitrationReasons = kept ? kept.reasons : {};
    var canRule = data.isArbiterCandidate(currentProfile.id, currentRunType, currentSampleId, currentIdentity);

    var card = document.createElement('div');
    card.className = 'content-card';
    card.setAttribute('data-testid', 'ws-arbitration-card');

    var title = document.createElement('h3');
    title.style.cssText = 'font-size:14px;margin:0 0 4px;';
    title.textContent = t('arbitrationTitle');
    card.appendChild(title);

    var note = document.createElement('p');
    note.style.cssText = 'font-size:12px;color:var(--color-text-soft);margin:0 0 10px;';
    note.textContent = t('arbitrationNote');
    card.appendChild(note);

    if (currentRunType === 'dry_run') {
      var visible = document.createElement('p');
      visible.className = 'rv-review-reason-hint';
      visible.id = 'wsArbitrationReasonVisible';
      visible.style.margin = '0 0 10px';
      visible.setAttribute('data-testid', 'ws-arbitration-reason-visible');
      visible.textContent = t('reviewReasonVisible');
      card.appendChild(visible);
    }

    var ruled = document.createElement('p');
    ruled.className = 'rv-ruled-note';
    ruled.setAttribute('data-testid', 'ws-arbitration-ruled-note');

    /* Read-only context: the annotator's full answers, so the arbiter sees
       the agreed parts around each disputed value. */
    var agreedTitle = document.createElement('div');
    agreedTitle.style.cssText = 'font-size:12px;font-weight:600;margin-bottom:4px;';
    agreedTitle.textContent = t('arbitrationAgreedTitle');
    card.appendChild(agreedTitle);
    state.selectedOutputTypes.forEach(function (outKey) {
      var line = document.createElement('div');
      line.style.cssText = 'font-size:12px;white-space:pre-line;margin-bottom:2px;';
      line.textContent = outputLabel(outKey) + '：'
        + (describeCompactAnswer(outKey, data.convertSubmissionAnswer(outKey, submission)) || t('reviewNoAnswer'));
      card.appendChild(line);
    });

    /* FR-093: exactly one reviewer is ever assigned to a unit -- the same
       submission both produced the dispute items (getDisputeItems) and
       decides how each item's B side renders (arbitrationBChoiceText).
       issue singyichen/label-suite#913: resolved via resolveStickyReviewerSubmission() -- the
       sticky owner, not bucket-key sort order -- for the shape FR-093
       forbids but a pre-singyichen/label-suite#921 assignment-gate gap could still leave behind. */
    var reviewerSubmission = resolveStickyReviewerSubmission(
      currentProfile.id, currentRunType, currentSampleId, currentIdentity
    );

    var items = currentDisputeItems();
    var arbState = data.getArbitrationState(currentProfile.id, currentRunType, currentSampleId, currentIdentity);
    var openItemIds = [];
    var awaiting = 0;
    var exceptionPool = data.getExceptionPool(currentProfile.id, currentRunType, currentSampleId, currentIdentity);
    items.forEach(function (item, index) {
      if (((arbState[disputeItemId(item)] || {}).votes || []).length) {
        var row = buildRuledRow(item, arbState, exceptionPool);
        if (row.getAttribute('data-testid') === 'ws-arbitration-awaiting') awaiting += 1;
        card.appendChild(row);
      } else if (canRule) {
        openItemIds.push(disputeItemId(item));
        card.appendChild(buildArbitrationItemRow(item, reviewerSubmission, index));
      }
    });
    /* 全部裁定過就只能看：說明換成還有幾項在等專案負責人（Q120）。 */
    if (!openItemIds.length) {
      ruled.textContent = t('arbitrationRuledNote').replace('{n}', String(awaiting));
      note.replaceWith(ruled);
      if (visible) visible.remove();
    }

    /* issue singyichen/label-suite#568: the submit lives in the fixed action bar
       (#wsArbitrationSubmitBtn, bound once in init to handleArbitrationSubmit)
       so it sits where 送出審核 sits instead of scrolling with the card.
       renderReviewer() hides it before branching; only an open item shows it. */
    arbitrationOpenItemIds = openItemIds;
    var arbitrationSubmitBtn = document.getElementById('wsArbitrationSubmitBtn');
    if (arbitrationSubmitBtn && openItemIds.length) arbitrationSubmitBtn.classList.remove('hidden');

    var leaving = document.createElement('p');
    leaving.className = 'rv-relations-leaving';
    leaving.setAttribute('role', 'status');
    leaving.setAttribute('data-testid', 'ws-relations-leaving');
    if (openItemIds.length) card.appendChild(leaving);

    preview.appendChild(card);
    renderLeavingRelations();
  }

  function refreshAfterRuling() {
    clearUnsaved();
    renderSampleList();
    renderReviewerWorkspace();
    renderSampleNav();
    renderHistoryPanel();
  }

  function handleArbitrationSubmit() {
    if (refuseSubmitForOwnAnnotation()) return;
    var decisions = arbitrationOpenItemIds.map(function (id) { return arbitrationChoices[id]; });
    if (!decisions.length) return;
    /* 晚了一步就不寫入（§跨回合、凍結與併發 第 5 條）：別人已經裁定的換成現在的樣子；審核剛改過的留在原地，選的還在，
       只有改判讓單位定稿時才換成定稿卡。 */
    var basis = readArbitrationBasis();
    if (basis.votes !== arbitrationOpened.votes) {
      delete arbitrationEdits[unitKey(currentSampleId)];
      refreshAfterRuling();
      showToast(function () { return t('arbitrationTakenByOther'); }, 'error');
      return;
    }
    if (basis.review !== arbitrationOpened.review) {
      if (currentReviewUnitStatus() === window.LabelSuiteAnnotationWorkspaceData.REVIEW_UNIT_STATUS.FINALIZED) {
        delete arbitrationEdits[unitKey(currentSampleId)];
        refreshAfterRuling();
      }
      showToast(function () { return t('arbitrationReviewChanged'); }, 'error');
      return;
    }
    if (decisions.some(function (decision) { return !decision; })) {
      showToast(t('toastArbitrationIncomplete'), 'warning');
      return;
    }
    if (showRulingConflicts(currentDisputeItems().map(function (item) {
      return { item: item, choice: arbitrationChoices[disputeItemId(item)] };
    }).filter(function (entry) { return entry.choice && entry.choice.choice !== 'reject'; }).map(function (entry) {
      return { item: entry.item, value: entry.choice.value };
    }))) return;
    /* FR-061 point 4 / design.md D2: every decision -- including 兩者皆非 --
       is an ARBITRATION record (a vote plus its reason). submitArbitration()
       itself withholds finalized_value/finalized_by for `reject` (D2:
       absent field is the sentinel), so a reject vote reads as unresolved
       via getReviewUnitStatus() without landing in the D2 exceptionPool --
       that record is the project leader's later resolution (task 6.2),
       never written here. */
    window.LabelSuiteAnnotationWorkspaceData.submitArbitration(
      currentProfile.id, currentRunType, currentSampleId, currentIdentity,
      decisions.map(function (decision) {
        return {
          itemId: decision.itemId,
          choice: decision.choice,
          value: decision.value,
          reason: (arbitrationReasons[decision.itemId] || '').trim(),
        };
      })
    );
    clearUnsaved();
    delete arbitrationEdits[unitKey(currentSampleId)];
    showToast(t('wsArbitrationSubmitSuccess'));
    renderSampleList();
    renderReviewerWorkspace();
    /* issue singyichen/label-suite#722: every other submit path (annotator/reviewer) repaints the
       nav's progress counter; arbitration's own submit was the one path
       that skipped it, so an arbiter's count never advanced until some
       unrelated action (e.g. prev/next) happened to re-render it. */
    renderSampleNav();
    /* issue singyichen/label-suite#719: shares the exact same "where next" step as
       handleReviewSubmit() -- every early return above (no open items, an
       incomplete decision) is guaranteed to have exited before
       submitArbitration() runs, so this line is only reached once that write
       has landed. label-suite/label-suite#187 removed the third early return,
       the one for a reject with no reason. */
    advanceToNextActionableReviewUnit();
  }

  /* FR-095 final exception pool disposition screen (issue singyichen/label-suite#596, task 6.3).
     Queue = dispute items an arbiter voted 兩者皆非 (`reject`) on -- present
     in getArbitrationState() with no finalized_by (design.md D2's sentinel
     for a reject vote) -- that have no exceptionPool record yet. Mirrors
     renderArbitrationCard()'s open-item filter, one step later in the
     pipeline: arbitration hands off exactly what it could not close. */
  function exceptionPoolQueue() {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var pool = data.getExceptionPool(currentProfile.id, currentRunType, currentSampleId, currentIdentity);
    var arbState = data.getArbitrationState(currentProfile.id, currentRunType, currentSampleId, currentIdentity);
    var items = currentDisputeItems();
    return items.filter(function (item) {
      var stored = arbState[disputeItemId(item)];
      var poolRecord = data.exceptionPoolRecordFor(pool, item);
      var disposed = !!poolRecord
        && (poolRecord.action === 'exclude_from_dataset' || data.hasLegitimateFinalizedValue(poolRecord));
      return !!(stored && !stored.finalized_by) && !disposed;
    });
  }

  /* The latest `reject` vote on this dispute item -- the same
     getArbitrationState() record exceptionPoolQueue() filters the queue on,
     read one field deeper for the arbiter and reason FR-095 shows in place. */
  function exceptionPoolRejectVote(item) {
    var arbState = window.LabelSuiteAnnotationWorkspaceData.getArbitrationState(
      currentProfile.id, currentRunType, currentSampleId, currentIdentity
    );
    var stored = arbState[disputeItemId(item)];
    if (!stored) return null;
    return (stored.votes || []).filter(function (vote) {
      return vote.choice === 'reject';
    }).pop() || null;
  }

  /* issue singyichen/label-suite#920 (design.md D1/D4, FR-095 v7.0.0): selecting `custom_answer`
     still mounts the exact config-driven answer control every other role
     already goes through (renderOutputPreview -> e.g.
     renderSingleLabelPreview) -- Generalization-First forbids a second,
     bespoke answer UI for this screen. clearOutputPreviewState() resets the
     shared previewState slot to a blank, already-`_seeded` shape first so
     the panel never opens pre-selected on whatever the dataset's output
     column happens to hold (renderSingleLabelPreview's own ground-truth
     auto-seed only fires when `_seeded` is still falsy) -- the project
     leader picks an answer explicitly, the same as every other outlet
     reusing this control. Selecting the action (or a value inside the
     expanded control) only updates local selection state -- it MUST NOT
     call `resolveFn`; `host` is `expandHost`, the item's fixed D2 block 2
     mount point, cleared and (for `custom_answer`) refilled on every
     selection change. */
  function expandExceptionPoolAction(item, host, action, kept) {
    while (host.firstChild) host.removeChild(host.firstChild);
    if (!action) isEntityReadOnly = false;
    if (action !== 'custom_answer') return;
    var panel = document.createElement('div');
    panel.setAttribute('data-testid', 'ws-exception-pool-custom-answer');
    var panelMount = document.createElement('div');
    panel.appendChild(panelMount);
    clearOutputPreviewState(item.outKey);
    delete state.previewBypass[item.outKey];
    state.previewInited = true;
    /* 評分一開始是還沒評分，不是中點，也不帶資料集的分數。 */
    if (item.outKey === 'single_dim') state.previewState.single_dim._seeded = false;
    if (item.outKey === 'multi_dim') state.previewState.multi_dim = { dims: {}, invalidPrefill: {} };
    /* 三元組要從實體挑兩端：給目前已經定案的，還沒定案的不給（Q126）。 */
    isEntityReadOnly = item.outKey === 'relation_identification' && state.selectedOutputTypes.indexOf('entity_recognition') >= 0;
    if (isEntityReadOnly) {
      state.previewEntities = deepClone(currentUnitResult().settledEntities);
    } else if (item.outKey === 'relation_identification') {
      /* 不含實體辨識的任務沒有實體的裁定，用標記員送出的那幾個。 */
      state.previewEntities = deepClone((getAnnotatorSubmission() || {}).previewEntities || []);
    }
    /* 之前填到一半的那一份還在（§例外處置畫面的外殼 第 8 條）。 */
    if (kept) {
      if (kept.previewState) state.previewState[item.outKey] = deepClone(kept.previewState);
      if (!isEntityReadOnly) state.previewEntities = deepClone(kept.previewEntities);
      state.previewTriples = deepClone(kept.previewTriples);
      if (kept.isBypass) state.previewBypass[item.outKey] = true;
    }
    renderOutputPreview(panelMount, item.outKey);
    host.appendChild(panel);
  }

  /* issue singyichen/label-suite#920 (design.md D1-D4, FR-095 v7.0.0 BREAKING): all four
     dispositions are now select-then-confirm. Clicking a
     `ws-exception-pool-action-<action>` button only marks that action
     selected (`aria-pressed`) and never calls `resolveFn`; `custom_answer`
     additionally mounts its reused answer control via
     expandExceptionPoolAction(), and picking a value inside it is likewise
     only a selection (design.md D4's delegated `expandHost` click listener
     below just refreshes the summary line, it does not write). The reason
     field and the unified `ws-exception-pool-confirm` button are now always
     rendered and shared by all four actions (previously only
     custom_answer/exclude_from_dataset expanded a reason + confirm pair,
     and adopt_annotator/adopt_reviewer wrote immediately with `reason: ''`
     -- issue singyichen/label-suite#913). dry_run never offers custom_answer (AC-4.57 -- no free
     re-annotation channel outside official_run). */
  /* 自訂答案的作答控件共用同一份作答狀態，所以同時只展開一項；開新的就把前一項收起來，選的與填的都還在，
     再按一次「自訂答案」就展開。 */
  var collapseCustomAnswer = null;

  /* 展開的作答控件現在的答案；沒作答或位置不合法都不算合法答案。勾了「無法判定」是合法的答案，值是空的
     （§最終例外池 第 12 條，Q117）。回傳 null 或 { value }。 */
  function customAnswerValue(outKey) {
    if (isOutputBypassed(outKey)) return { value: null };
    if (!isOutputAnswered(outKey) || outputProblem(outKey)) return null;
    return { value: window.LabelSuiteAnnotationWorkspaceData.convertSubmissionAnswer(outKey, {
      previewState: state.previewState, previewEntities: state.previewEntities, previewTriples: state.previewTriples,
    }) };
  }

  /* 同一個單位、同一個輸出類型的爭議項，依目前的處置分成待處置、已定案與已排除。 */
  function siblingItems(item) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var pool = data.getExceptionPool(currentProfile.id, currentRunType, currentSampleId, currentIdentity);
    var pendingIds = exceptionPoolQueue().map(disputeItemId);
    var groups = { pending: [], settled: [], excluded: [] };
    data.getDisputeItems(currentProfile.id, currentRunType, currentSampleId, currentIdentity, [item.outKey]).forEach(function (other) {
      var record = data.exceptionPoolRecordFor(pool, other);
      if (record && record.action === 'exclude_from_dataset') groups.excluded.push(other);
      else if (disputeItemId(other) === disputeItemId(item)) return;
      else groups[pendingIds.indexOf(disputeItemId(other)) >= 0 ? 'pending' : 'settled'].push(other);
    });
    return groups;
  }

  /* 這個單位在某個輸出類型的票與收尾紀錄；和開啟時不同就是有人先處置了。 */
  function dispositionVersion(outKey) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var arbState = data.getArbitrationState(currentProfile.id, currentRunType, currentSampleId, currentIdentity);
    var votes = Object.keys(arbState).filter(function (itemId) { return itemId.indexOf(outKey + '::') === 0; }).sort()
      .map(function (itemId) { return [itemId, arbState[itemId]]; });
    var pool = data.exceptionPoolEntries(
      data.getExceptionPool(currentProfile.id, currentRunType, currentSampleId, currentIdentity), outKey);
    return JSON.stringify([votes, pool]);
  }

  function buildExceptionPoolItemRow(item, runType, resolveFn, index) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var row = document.createElement('div');
    row.setAttribute('data-testid', 'ws-exception-pool-item');
    row.setAttribute('data-item-id', disputeItemId(item));
    row.style.cssText = 'padding:10px 0;border-top:1px solid var(--color-border);';

    var label = document.createElement('div');
    label.style.cssText = 'font-size:12px;font-weight:600;margin-bottom:6px;';
    label.textContent = disputeItemLabel(item);
    row.appendChild(label);

    /* FR-093: exactly one reviewer per unit -- same single-B assumption
       buildArbitrationItemRow's arbitrationBChoiceText relies on.
       issue singyichen/label-suite#913: resolved via resolveStickyReviewerSubmission() -- see
       that function for why [0] was wrong. */
    var reviewerSubmission = resolveStickyReviewerSubmission(
      currentProfile.id, currentRunType, currentSampleId, currentIdentity
    );
    var reviewerValue = reviewerSubmission ? item.reviewerValues[reviewerSubmission.reviewerId] : undefined;

    var context = document.createElement('div');
    context.style.cssText = 'font-size:12px;color:var(--color-text-soft);margin-bottom:8px;';
    context.setAttribute('data-testid', 'ws-exception-pool-people');
    context.textContent = t('exceptionPoolContextTpl')
      .replace('{a}', partyLabel(currentAnnotatorId()))
      .replace('{b}', reviewerSubmission ? partyLabel(reviewerSubmission.reviewerId) : '');
    row.appendChild(context);
    /* 兩邊的答案，字和仲裁的選項相同。 */
    [t('arbitrationChoiceA').replace('{value}', function () { return disputeSideText(item, item.annotatorValue); }),
      arbitrationBChoiceText(item, reviewerSubmission)].forEach(function (text) {
      var side = document.createElement('div');
      side.className = 'rv-exception-side';
      side.setAttribute('data-testid', 'ws-exception-pool-side');
      side.textContent = text;
      row.appendChild(side);
    });

    /* FR-095 (issue singyichen/label-suite#907): the reject vote that pushed this item here is the
       only record of WHY arbitration could not close it. Reading it required
       leaving the screen for the history panel; it belongs beside the four
       dispositions it is the evidence for. */
    var rejectVote = exceptionPoolRejectVote(item);
    if (rejectVote) {
      var origin = document.createElement('div');
      origin.setAttribute('data-testid', 'ws-exception-pool-origin');
      origin.style.cssText = 'font-size:12px;color:var(--color-text-soft);margin-bottom:8px;';
      var originKey = rejectVote.source !== 'leader' ? 'exceptionPoolOriginTpl'
        : leaderReason(rejectVote) === 'all_involved' ? 'exceptionPoolOriginAllReviewedTpl' : 'exceptionPoolOriginLeaderTpl';
      origin.textContent = t(originKey)
        .replace('{arbiter}', partyLabel(rejectVote.arbiter_id || ''))
        .replace('{reason}', reasonText(rejectVote.reason) || t('reasonNotProvided'));
      row.appendChild(origin);
    }

    var siblings = siblingItems(item);
    var openedVersion = dispositionVersion(item.outKey);
    /* 還沒確認就換到別項或別筆，選的、自訂答案與理由都還在（§例外處置畫面的外殼 第 8 條）。 */
    var editKey = exceptionEditKey(currentSampleId, currentAnnotatorId(), item);
    var edit = Object.assign({ action: null, reason: '', custom: null }, exceptionEdits[editKey]);
    if (edit.action === 'custom_answer' && siblings.excluded.length) edit.action = null;
    /* 重畫之後，原本展開的自訂答案照樣展開；要等這一列放進畫面。 */
    if (edit.isOpen) setTimeout(function () { if (row.isConnected && !isExpanded) actionButtons.custom_answer.click(); }, 0);
    function keepEdit() {
      if (edit.action || edit.reason.trim()) exceptionEdits[editKey] = edit;
      else delete exceptionEdits[editKey];
    }
    var selectedAction = edit.action;
    var isExpanded = false;
    var actionButtons = {};
    var expandHost = document.createElement('div');

    /* The action's would-be finalized value -- `undefined` for
       `exclude_from_dataset` (D2/FR-095 point 4: it never carries one).
       Shared by the summary line (D4) and the confirm click handler so
       both read the exact same computation (DRY). */
    function selectedActionValue() {
      if (selectedAction === 'adopt_annotator') return item.annotatorValue;
      if (selectedAction === 'adopt_reviewer') return reviewerValue;
      return undefined;
    }
    /* 照現在選的，哪幾筆關係會一起不列入（§仲裁版面 第 22 條）。`shownRelations` 是他看到的那一份，
       和確認時算出來的不同，就是別的視窗動過（Q128）。 */
    var isAboutRelations = item.outKey === 'entity_recognition' || item.outKey === 'relation_identification';
    var shownRelations = '';
    function describeRelations() {
      var custom = selectedAction === 'custom_answer' ? customAnswer() : null;
      var pool = {};
      if (custom || (selectedAction && selectedAction !== 'custom_answer')) {
        (custom ? [item].concat(siblings.pending, siblings.settled) : [item]).forEach(function (target) {
          var record = { action: selectedAction, offered_entities: edit.custom && edit.custom.offered };
          if (selectedAction !== 'exclude_from_dataset') {
            record.finalized_value = custom ? custom.value : selectedActionValue();
            if (record.finalized_value === undefined) record.finalized_value = null;
          }
          if (custom && custom.value === null) record.is_bypass = true;
          pool[data.exceptionPoolKeyFor(target)] = record;
        });
      }
      return data.describeLeavingRelations(currentUnitResult({ pool: pool }), state.lang);
    }
    /* 自訂答案現在填的；收起來的看留著的那一份。 */
    function customAnswer() {
      if (isExpanded) {
        var answer = customAnswerValue(item.outKey);
        edit.custom = {
          /* 給他選過的實體都記著：之後才不在的，用到它的那一筆看得出來。 */
          offered: isEntityReadOnly ? state.previewEntities.concat((edit.custom && edit.custom.offered) || []) : null,
          answer: answer, isBypass: isOutputBypassed(item.outKey),
          previewState: deepClone(state.previewState[item.outKey] || null),
          previewEntities: deepClone(state.previewEntities || []), previewTriples: deepClone(state.previewTriples || []),
        };
        keepEdit();
      }
      return edit.custom && edit.custom.answer;
    }

    var reasonField = buildRulingReasonField('wsExceptionReason-' + index, 'ws-exception-pool-reason',
      t('exceptionPoolReasonPlaceholder'), edit.reason, function (value) {
        edit.reason = value;
        keepEdit();
      });
    reasonField.style.margin = '8px 0';

    var summary = document.createElement('div');
    summary.setAttribute('data-testid', 'ws-exception-pool-summary');
    summary.style.cssText = 'font-size:12px;color:var(--color-text-soft);margin:0 0 8px;white-space:pre-line;overflow-wrap:anywhere;';
    summary.setAttribute('role', 'status');

    var confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'mini-btn';
    confirmBtn.setAttribute('data-testid', 'ws-exception-pool-confirm');
    confirmBtn.textContent = t('exceptionPoolConfirmLabel');
    confirmBtn.disabled = true;

    /* design.md D4: no selection yet, adopt_annotator/adopt_reviewer always
       have a value, custom_answer only once a legal value is chosen
       (data.js's own `hasLegitimateFinalizedValue` sentinel: a converted
       `null` means "no answer picked"), exclude_from_dataset never does. */
    function refreshSummary() {
      if (!selectedAction) {
        summary.textContent = t('exceptionPoolNoSelectionLabel');
        return;
      }
      var actionLabel = t(EXCEPTION_ACTION_I18N_KEYS[selectedAction]);
      var custom = selectedAction === 'custom_answer' ? customAnswer() : null;
      var hasValue = selectedAction === 'adopt_annotator' || selectedAction === 'adopt_reviewer' || !!custom;
      var valueText = selectedAction === 'adopt_reviewer' ? reviewerSideText(item, reviewerSubmission)
        : custom ? finalValueText(custom.value, true) : disputeSideText(item, selectedActionValue());
      var lines = [hasValue
        ? t('exceptionPoolSummaryWithValueTpl').replace('{action}', actionLabel).replace('{value}', valueText)
        : t('exceptionPoolSummaryTpl').replace('{action}', actionLabel)];
      if (selectedAction === 'custom_answer') lines = lines.concat(customAnswerScopeLines());
      shownRelations = describeRelations();
      if (shownRelations && isAboutRelations) lines.push(shownRelations);
      summary.textContent = lines.join('\n');
    }

    /* 按「確認處置」之前就看得到哪幾項會一併收尾、哪幾項已經定案而會被取代。 */
    function customAnswerScopeLines() {
      function list(items) { return items.map(disputeItemLabel).join(state.lang === 'en' ? ', ' : '、'); }
      var lines = [t(siblings.pending.length ? 'customAnswerScopeOthers' : 'customAnswerScope')
        .replace('{output}', outputLabel(item.outKey))
        .replace('{n}', siblings.pending.length).replace('{list}', list(siblings.pending))];
      if (siblings.settled.length) {
        lines.push(t('customAnswerScopeSettled').replace('{m}', siblings.settled.length).replace('{list}', list(siblings.settled)));
      }
      return lines;
    }

    /* label-suite/label-suite#187: the only thing that disables Confirm is
       having picked no disposition. Spec 04-02 §例外處置畫面的外殼 point 4 makes
       all four dispositions' reasons optional and point 5 says the disabled
       condition must no longer read the reason field at all. The maintainer
       confirmed on 2026-11-12 that those clauses supersede the earlier
       2026-09-24 ruling they were written against.
       The protection that went with the old formula -- re-disabling Confirm
       after an action switch so a reason typed for the previous one could not
       carry over silently -- goes with it: point 3 forbids clearing the typed
       reason on a switch, so there is no spec-legal way left to express it,
       and the maintainer accepted that on 2026-11-12. */
    function refreshConfirmDisabled() {
      confirmBtn.disabled = !selectedAction;
    }

    /* design.md D4: `custom_answer`'s expanded control is the shared
       config-driven renderOutputPreview() engine (Generalization-First) --
       this listens for its bubbled click instead of modifying that engine,
       so picking a chip refreshes the summary line without touching any
       shared rendering code. Native click bubbling guarantees this runs
       after the control's own handler has already updated
       `state.previewState`. */
    ['click', 'input', 'mouseup'].forEach(function (eventName) {
      expandHost.addEventListener(eventName, function () {
        if (selectedAction === 'custom_answer') setTimeout(refreshSummary, 0);
      });
    });

    var actionsWrap = document.createElement('div');
    actionsWrap.className = 'rv-choice-group rv-choice-group--wrap';
    data.EXCEPTION_POOL_ACTIONS
      .filter(function (action) {
        return action !== 'custom_answer' || (runType === 'official_run' && !siblings.excluded.length);
      })
      .forEach(function (action) {
        var btn = document.createElement('button');
        btn.type = 'button';
        /* FR-095 (issue singyichen/label-suite#907): the other three dispositions adopt an answer;
           exclude_from_dataset drops the sample out of the dataset entirely,
           so it may not look like a fourth interchangeable choice. */
        btn.className = action === 'exclude_from_dataset' ? 'mini-btn mini-btn-danger' : 'mini-btn';
        btn.setAttribute('data-testid', 'ws-exception-pool-action-' + action);
        btn.setAttribute('aria-pressed', 'false');
        btn.textContent = t(EXCEPTION_ACTION_I18N_KEYS[action]);
        btn.addEventListener('click', function () {
          if (action === 'custom_answer') {
            if (isExpanded) return;
            if (collapseCustomAnswer) collapseCustomAnswer();
            collapseCustomAnswer = collapse;
          } else if (isExpanded) {
            collapseCustomAnswer = null;
            collapse();
          }
          choose(action);
        });
        actionButtons[action] = btn;
        actionsWrap.appendChild(btn);
      });
    /* 選的那一個看得出來，樣子和仲裁的選項相同。 */
    function markSelected() {
      Object.keys(actionButtons).forEach(function (action) {
        var isSelected = action === selectedAction;
        actionButtons[action].setAttribute('aria-pressed', String(isSelected));
        actionButtons[action].classList.toggle('mini-btn-active-approve', isSelected && action !== 'exclude_from_dataset');
      });
    }
    function collapse() {
      customAnswer();
      isExpanded = false;
      edit.isOpen = false;
      expandExceptionPoolAction(item, expandHost, null);
    }
    function choose(action) {
      clearRulingConflicts();
      selectedAction = action;
      edit.action = action;
      keepEdit();
      markSelected();
      expandExceptionPoolAction(item, expandHost, action, edit.custom);
      isExpanded = action === 'custom_answer';
      edit.isOpen = isExpanded;
      refreshSummary();
      refreshConfirmDisabled();
    }
    row.appendChild(actionsWrap);
    if (runType === 'official_run' && siblings.excluded.length) {
      var blocked = document.createElement('p');
      blocked.className = 'field-hint';
      blocked.setAttribute('data-testid', 'ws-exception-pool-custom-blocked');
      blocked.textContent = t('customAnswerBlocked').replace('{output}', outputLabel(item.outKey));
      row.appendChild(blocked);
    }
    row.appendChild(expandHost);
    row.appendChild(reasonField);
    row.appendChild(summary);
    row.appendChild(confirmBtn);

    confirmBtn.addEventListener('click', function () {
      /* label-suite/label-suite#187: the reason is optional, so only a missing
         disposition stops a write here. Guarding on the reason too would make
         an enabled button that silently does nothing. */
      if (!selectedAction || refuseSubmitForOwnAnnotation()) return;
      if (dispositionVersion(item.outKey) !== openedVersion) {
        showToast(function () { return t('exceptionPoolChanged'); }, 'error');
        return;
      }
      /* 會一起不列入的關係，或給他選的實體，在他看到之後有變動：什麼都不寫，換成現在的樣子再請他確認（第 11 條）。 */
      var given = isExpanded && isEntityReadOnly
        && JSON.stringify(state.previewEntities) !== JSON.stringify(currentUnitResult().settledEntities);
      if (given || describeRelations() !== shownRelations) {
        renderWorkspace();
        showToast(function () { return t('exceptionEntitiesChanged'); }, 'error');
        return;
      }
      var custom = selectedAction === 'custom_answer' ? customAnswer() : null;
      var value = custom ? custom.value : selectedActionValue();
      if (selectedAction === 'custom_answer' && !custom) {
        /* 沒有合法答案就不寫入，這一項維持待處置（04-02-S259）。 */
        showToast(outputProblem(item.outKey) || t('wsOutputIncomplete'), 'warning');
        return;
      }
      /* 採用任一方的答案也要和已經定案的項目合得起來；排除不受限制（§最終例外池 第 12 條）。 */
      if (/^adopt_/.test(selectedAction) && showRulingConflicts([{ item: item, value: value }])) return;
      var targets = selectedAction === 'custom_answer' ? [item].concat(siblings.pending, siblings.settled) : [item];
      resolveFn(targets, selectedAction, value, edit.reason.trim(), custom && edit.custom.offered);
    });

    markSelected();
    refreshSummary();
    refreshConfirmDisabled();
    return row;
  }

  /* Renders only when the queue is non-empty (design.md: no navigation entry
     point, no redirect/error for a project leader with nothing to do here --
     the screen is simply absent, same as any other role-gated render being a
     no-op). renderWorkspace() re-invokes this on every resolve, so the
     screen naturally clears once the last item resolves. */
  function renderExceptionPoolScreen() {
    var preview = document.getElementById('annotationPreview');
    if (!preview) return;
    while (preview.firstChild) preview.removeChild(preview.firstChild);

    var queue = exceptionPoolQueue();
    collapseCustomAnswer = null;
    isEntityReadOnly = false;
    if (!queue.length) return;

    var card = document.createElement('div');
    card.className = 'content-card';
    card.setAttribute('data-testid', 'ws-exception-pool');

    var title = document.createElement('h3');
    title.style.cssText = 'font-size:14px;margin:0 0 4px;';
    title.textContent = t('wsExceptionPoolTitle');
    card.appendChild(title);

    var note = document.createElement('p');
    note.style.cssText = 'font-size:12px;color:var(--color-text-soft);margin:0 0 10px;';
    note.textContent = t('wsExceptionPoolNote');
    card.appendChild(note);

    /* 自訂答案給的是整個輸出類型的答案，所以一次收尾好幾項；每一項各有一筆紀錄與事件，定案值與理由相同。 */
    function resolve(items, action, value, reason, offered) {
      var data = window.LabelSuiteAnnotationWorkspaceData;
      items.forEach(function (item) {
        data.resolveExceptionPoolItem(
          currentProfile.id, currentRunType, currentSampleId, currentIdentity,
          data.exceptionPoolKeyFor(item), action, value, reason, offered
        );
        delete exceptionEdits[exceptionEditKey(currentSampleId, currentAnnotatorId(), item)];
      });
      clearUnsaved();
      showToast(t('wsExceptionPoolResolveSuccess'));
      var remaining = pendingExceptionQueue().filter(function (item) { return !isOwnAnnotationPending(item.sampleId); });
      if (!remaining.length) {
        /* 全部收尾完，回到他進來的地方（規格 04-02 §最終例外池是最後一道出口 第 9 條）。 */
        window.location.href = buildExceptionPoolUrl(currentProfile.id);
        return;
      }
      /* 這個單位還有就留著，沒有就換到下一個還有待處置項的單位。 */
      if (exceptionPoolQueue().length) renderWorkspace();
      else selectSample(remaining[0].sampleId, remaining[0].annotatorId);
    }

    queue.forEach(function (item, index) {
      card.appendChild(buildExceptionPoolItemRow(item, currentRunType, resolve, index));
    });

    preview.appendChild(card);
  }

  /* FR-100 (issue singyichen/label-suite#766): how many units this reviewer can still act on in
     this task. The count is the length of the data layer's actionable list
     -- the same per-unit judgement the next-actionable lookup reads --
     so "0 remaining" and "no next unit" cannot disagree. At zero the wording
     is the list page's shared empty-state definition plus one anchor to the
     same list-return URL the no-actionable exit uses. Plain text and a
     navigation link only: no button, no auto-navigation (FR-099 §7). */
  function buildFinalizedRemaining(data) {
    var box = document.createElement('div');
    box.setAttribute('data-testid', 'ws-finalized-remaining');
    /* Same live-region role as the list page's no-actionable notice: the
       zero state can replace the count in place after an arbitration submit
       (FR-099 §7), with no navigation to announce it. */
    box.setAttribute('role', 'status');
    box.style.cssText = 'font-size:12px;margin:0 0 10px;';
    var count = data.listActionableReviewUnits(
      currentProfile.id, currentRunType, currentIdentity.reviewerId
    ).length;
    if (count > 0) {
      box.textContent = t('reviewFinalizedRemaining').replace('{n}', String(count));
      return box;
    }
    /* 只剩自己還沒送出標記而不能審的單位時，沒有標題，只有那一句（規格 04-02 §定稿卡上的剩餘可處理量 第 8 條）。 */
    var labels = window.LabelSuiteOwnAnnotation.noActionableLabels(
      currentProfile.id, currentRunType, currentIdentity.reviewerId, state.lang);
    var title = document.createElement('strong');
    title.style.display = 'block';
    title.setAttribute('data-testid', 'ws-finalized-remaining-title');
    title.textContent = labels.title;
    var message = document.createElement('span');
    message.style.display = 'block';
    message.setAttribute('data-testid', 'ws-finalized-remaining-message');
    message.textContent = labels.message;
    var link = document.createElement('a');
    link.setAttribute('data-testid', 'ws-finalized-back-to-list');
    link.href = buildNoActionableListUrl();
    /* The page resets anchors to inherited color with no underline, so the
       link needs its own affordance; 44px keeps it a usable touch target. */
    link.style.cssText = 'display:inline-flex;align-items:center;min-height:44px;'
      + 'color:var(--color-primary-strong);text-decoration:underline;';
    link.textContent = t('reviewFinalizedBackToList');
    if (labels.title) box.appendChild(title);
    box.appendChild(message);
    box.appendChild(link);
    return box;
  }

  /* Finalized unit lock (issue singyichen/label-suite#308): a FINALIZED unit renders this
     read-only results card instead of the interactive review card -- no
     ✕/✓ rows, no correction controls, no submit path. issue singyichen/label-suite#880 keeps the
     direct-approval path focused on the final result; a differing path also
     shows the annotator's original answer, a data-derived finalization
     basis and one responsibility chain per conflicting item. The FR-016A
     reopen-with-audit-reason flow is deferred to the backend phase, so the
     notice deliberately offers no way out of the lock. `submission` is
     never null here: getReviewUnitStatus() cannot return FINALIZED without
     a stored annotator submission. */
  function renderFinalizedCard(preview, submission) {
    var data = window.LabelSuiteAnnotationWorkspaceData;

    var card = document.createElement('div');
    card.className = 'content-card';
    card.setAttribute('data-testid', 'ws-review-finalized-card');

    var title = document.createElement('h3');
    title.style.cssText = 'font-size:14px;margin:0 0 4px;';
    title.textContent = t('reviewFinalizedTitle');
    card.appendChild(title);

    var note = document.createElement('p');
    note.style.cssText = 'font-size:12px;color:var(--color-text-soft);margin:0 0 10px;';
    note.textContent = t('reviewFinalizedNote');
    card.appendChild(note);

    card.appendChild(buildFinalizedRemaining(data));

    var arbState = data.getArbitrationState(currentProfile.id, currentRunType, currentSampleId, currentIdentity);
    var exceptionPool = data.getExceptionPool(
      currentProfile.id, currentRunType, currentSampleId, currentIdentity
    );
    var disputeItems = currentDisputeItems();
    var result = currentUnitResult();
    var lane = data.getReviewUnitLane(
      currentProfile.id, currentRunType, currentSampleId, currentIdentity, state.selectedOutputTypes
    );
    var originalAnswers = {};
    state.selectedOutputTypes.forEach(function (outKey) {
      originalAnswers[outKey] = data.convertSubmissionAnswer(outKey, submission);
    });

    if (lane === 'differing') {
      card.appendChild(buildFinalizedAnswerSection(
        'ws-finalized-original', 'finalizedOriginalLabel', originalAnswers
      ));
    }
    card.appendChild(buildFinalizedAnswerSection(
      'ws-finalized-result', 'finalizedResultLabel',
      result.answers,
      result.excluded,
      result.bypassed
    ));

    var basis = finalizedBasisLabels(arbState, exceptionPool);
    if (lane === 'differing' && basis.length) card.appendChild(buildFinalizedBasis(basis));
    if (disputeItems.length) {
      card.appendChild(buildConflictTrace(disputeItems, arbState,
        data.getExceptionPoolVersions(currentProfile.id, currentRunType, currentSampleId, currentIdentity),
        data.listLeftRelations(result, state.lang)));
    }

    preview.appendChild(card);
  }

  /* issue singyichen/label-suite#1053 (FR-103): per-outKey decision/value/reason section for the
     SUBMITTED_DISPUTED read-only summary, all three read from `mySubmission`
     (the current reviewer's own prior submission) so they can never drift
     from getSubmission()'s actual stored values (AC-4.81). Reuses the
     `.rv-finalized-summary` vocabulary buildFinalizedAnswerSection() already
     established -- MUST NOT introduce a second summary style. Not built with
     buildFinalizedAnswerSection() itself: that helper renders exactly one
     CompactAnswer value per line, and this needs a decision label plus an
     optional corrected value plus an optional reason on the same line. */
  function buildReviewSubmittedDecisionSection(mySubmission) {
    var section = document.createElement('div');
    section.className = 'rv-finalized-summary';
    section.setAttribute('data-testid', 'ws-review-submitted-decision');

    var label = document.createElement('span');
    label.className = 'rv-finalized-summary-label';
    label.textContent = t('reviewSubmittedDecisionLabel') + '：';
    section.appendChild(label);

    var values = document.createElement('span');
    values.className = 'rv-finalized-summary-values';
    var reasonsByOutKey = {};
    state.selectedOutputTypes.forEach(function (outKey) {
      var decision = mySubmission.decisions && mySubmission.decisions[outKey];
      var line = document.createElement('span');
      line.className = 'rv-finalized-summary-value';
      var text = outputLabel(outKey) + '：' + (decision ? t(REVIEW_DECISION_LABEL_KEYS[decision]) : t('reviewNoAnswer'));
      if (decision === 'modify') {
        text += '（' + t('reviewSubmittedValueLabel') + '：' + describeOutputAnswer(outKey, mySubmission) + '）';
      }
      var reason = mySubmission.reasons && mySubmission.reasons[outKey];
      /* label-suite/label-suite#187: the row is rendered whenever the decision
         offers a reason -- a blank one shows 未填寫理由 (spec 04-02 §責任鏈
         point 5), it does not make the row disappear. */
      if (reviewDecisionOffersReason(decision)) {
        reasonsByOutKey[outKey] = reasonText(reason) || t('reasonNotProvided');
      }
      line.textContent = text;
      values.appendChild(line);
    });
    section.appendChild(values);

    var reasonOutKeys = Object.keys(reasonsByOutKey);
    if (reasonOutKeys.length > 0) {
      var reasonLabel = document.createElement('span');
      reasonLabel.className = 'rv-finalized-summary-label';
      reasonLabel.textContent = t('reviewReasonLabel') + '：';
      section.appendChild(reasonLabel);

      var reasonValue = document.createElement('span');
      reasonValue.className = 'rv-finalized-summary-value';
      reasonValue.textContent =
        reasonOutKeys.length === 1
          ? reasonsByOutKey[reasonOutKeys[0]]
          : reasonOutKeys.map(function (outKey) {
              return outputLabel(outKey) + '：' + reasonsByOutKey[outKey];
            }).join('\n');
      section.appendChild(reasonValue);
    }

    return section;
  }

  /* issue singyichen/label-suite#1053 (FR-103): "修改我的審核" -- switches this same unit into the
     existing FR-053 interactive card, seeded from the reviewer's OWN
     submission (reviewSubmittedEditMode true, read by renderReviewerWorkspace()
     below) rather than a second card-building path. */
  function buildReviewEditMyDecisionBtn() {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mini-btn';
    btn.setAttribute('data-testid', 'ws-review-edit-my-decision-btn');
    btn.textContent = t('reviewEditMyDecisionBtn');
    btn.addEventListener('click', function () {
      reviewSubmittedEditMode = true;
      if (!leaveEditingWhenVoted()) renderReviewerWorkspace();
    });
    return btn;
  }

  /* 整個單位只要有一張仲裁票，當事審核員就不能再改判（規格 04-02 §當事審核員重入爭議單位 第 12、13 條）。 */
  function hasArbitrationVote() {
    var arbState = window.LabelSuiteAnnotationWorkspaceData.getArbitrationState(
      currentProfile.id, currentRunType, currentSampleId, currentIdentity);
    return Object.keys(arbState).some(function (itemId) { return (arbState[itemId].votes || []).length > 0; });
  }

  /* 改判到一半才出現第一張仲裁票：這一下不算，退回唯讀摘要。每一個做決定的入口都先問這一句。 */
  function leaveEditingWhenVoted() {
    if (!reviewSubmittedEditMode || !hasArbitrationVote()) return false;
    reviewSubmittedEditMode = false;
    clearUnsaved();
    renderReviewerWorkspace();
    showToast(t('reviewFrozenByVote'), 'warning');
    return true;
  }

  /* issue singyichen/label-suite#1053 (FR-103): "取消，維持原決策" -- returns to the read-only
     summary without calling any submit/persist function (no write path). */
  function buildReviewCancelEditBtn() {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mini-btn';
    btn.setAttribute('data-testid', 'ws-review-cancel-edit-btn');
    btn.textContent = t('reviewCancelEditBtn');
    btn.addEventListener('click', function () {
      reviewSubmittedEditMode = false;
      renderReviewerWorkspace();
    });
    return btn;
  }

  /* issue singyichen/label-suite#1053 (FR-103): the submitting reviewer's read-only summary for a
     unit that later became DISPUTED via a peer's differing review --
     SUBMITTED_DISPUTED's card, rendered in place of the blank interactive
     one so an accidental submit can never silently overwrite the decision
     this reviewer already sent. `submission` is the annotator's (context,
     same variable renderArbitrationCard()/renderFinalizedCard() already take
     by that name); `mySubmission` is this reviewer's own -- getSubmission()
     cannot return SUBMITTED_DISPUTED without one (reviewUnitBlockReason()
     above already required it non-empty). */
  function renderReviewSubmittedCard(preview, submission, mySubmission, readOnly) {
    var data = window.LabelSuiteAnnotationWorkspaceData;

    var card = document.createElement('div');
    card.className = 'content-card';
    card.setAttribute('data-testid', 'ws-review-submitted-card');

    var title = document.createElement('h3');
    title.style.cssText = 'font-size:14px;margin:0 0 4px;';
    title.textContent = t('reviewSubmittedTitle');
    card.appendChild(title);

    var note = document.createElement('p');
    note.style.cssText = 'font-size:12px;color:var(--color-text-soft);margin:0 0 10px;';
    note.textContent = t('reviewSubmittedNote');
    card.appendChild(note);

    var originalAnswers = {};
    state.selectedOutputTypes.forEach(function (outKey) {
      originalAnswers[outKey] = data.convertSubmissionAnswer(outKey, submission);
    });
    card.appendChild(buildFinalizedAnswerSection(
      'ws-review-submitted-original', 'finalizedOriginalLabel', originalAnswers
    ));
    card.appendChild(buildReviewSubmittedDecisionSection(mySubmission));

    if (!readOnly && hasArbitrationVote()) {
      var frozen = document.createElement('p');
      frozen.className = 'rv-review-frozen';
      frozen.setAttribute('data-testid', 'ws-review-frozen-by-vote');
      frozen.textContent = t('reviewFrozenByVote');
      card.appendChild(frozen);
      appendRuledRows(card);
    } else if (!readOnly) {
      card.appendChild(buildReviewEditMyDecisionBtn());
    } else {
      appendRuledRows(card);
    }

    preview.appendChild(card);
  }

  /* 不在名冊上或單位不歸他的審核員：以前審過而且還在爭議中，看得到自己送出的那一份，沒有按鈕
     （04-02-S332，#1229、#1491）；其他人只看得到標記員的答案。 */
  function appendReadonlyReview(preview, submission, unitStatus) {
    var mySubmission = getReviewerOwnSubmission();
    if (unitStatus === 'disputed' && mySubmission) renderReviewSubmittedCard(preview, submission, mySubmission, true);
    else preview.appendChild(buildReadonlyAnswers(submission));
  }

  /* Read-only review-gate callout (issue singyichen/label-suite#988): OFF_ROSTER, NOT_ASSIGNED and
     EMPTY all append a "why can't I submit" note below the reviewed data
     card. Before this helper, each gate built its own `.content-card` --
     the same class as (and therefore visually indistinguishable from) the
     data card directly above it, with no heading and no semantic color.
     Reuses the `.guideline-summary` soft-blue/ⓘ token (already a real
     component on this page, see annotation-workspace.html's guideline
     panel) instead of introducing a new global pattern. One helper, three
     call sites -- DRY per issue singyichen/label-suite#988's own instruction. */
  function buildReviewBlockedNote(preview, testid, titleKey, bodyKey) {
    var card = document.createElement('div');
    card.className = 'review-blocked-note';
    card.setAttribute('data-testid', testid);

    var title = document.createElement('div');
    title.className = 'review-blocked-note-title';
    title.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
      + 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
      + '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/>'
      + '<line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
    var titleText = document.createElement('span');
    titleText.textContent = t(titleKey);
    title.appendChild(titleText);
    card.appendChild(title);

    var body = document.createElement('p');
    body.className = 'review-blocked-note-text';
    body.textContent = t(bodyKey);
    card.appendChild(body);

    preview.appendChild(card);
    return card;
  }

  /* Review-unit context banner (issue singyichen/label-suite#302): FR-051 renders the SAME
     review card for every review model, so run type and the unit's state
     pill are the only way a reviewer can tell one review model from another
     inside the workspace. Rendered above the card in every reviewer path,
     including the arbitration branch. issue singyichen/label-suite#596 removed the quorum chip
     and the reviewed-progress reading with the threshold they counted
     against (AC-4.37). */
  /* FR-051's three states as a route, per lane. FINALIZED is reachable from
     BOTH lanes, which is exactly why the track needs getReviewUnitLane() and
     not just the status.

     issue singyichen/label-suite#596: there is no longer a per-lane quorum column. Every unit has
     exactly ONE reviewer (FR-093), so the two interim states that meant "a
     reviewer answered, but the quorum is not reached yet" cannot occur under
     ANY task configuration -- including a task whose stored profile still
     carries the retired reviewer-count field. Keying the route off that
     field would let retired data resurrect retired states, so the field is
     no longer read here at all. */
  var REVIEW_TRACK_ROUTES = {
    same: ['pending', 'finalized'],
    differing: ['pending', 'disputed', 'finalized'],
  };

  /* `unconverged` went with the quorum column: the rail it labelled sat
     between 已修改 and 爭議中, and neither end exists any more. */
  var TRACK_BRANCH_I18N_KEYS = {
    same: 'trackBranchSame',
    differing: 'trackBranchDiffering',
    arbitrated: 'trackBranchArbitrated',
  };

  var TRACK_BORDER = 'var(--color-border)';
  var TRACK_TAKEN = 'var(--color-cta)';

  /* `taken` widens the stroke as well as recolouring it: the route a unit
     actually walked must not be a colour-only signal (AC-7's reasoning,
     applied to the connectors rather than only to the current node). */
  function trackFork(paths) {
    var span = document.createElement('span');
    span.className = 'review-track-fork';
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML =
      '<svg width="28" height="68" viewBox="0 0 28 68" fill="none">' +
      paths.map(function (p) {
        return '<path d="' + p.d + '" stroke="' + (p.taken ? TRACK_TAKEN : TRACK_BORDER) +
          '" stroke-width="' + (p.taken ? 3 : 2) + '"/>';
      }).join('') +
      '</svg>';
    return span;
  }

  /* Builds the §Review Status Track for one unit. `lane` is null until the
     reviewer submits, in which case only 待審 is on the route.

     `done` means "this node is on the unit's route, before its current
     position". It is a ROUTE, not an event log: the prototype derives
     REVIEW_UNIT_STATUS on every render and stores no history, so a unit can
     reach 已定稿 without ever having been rendered as 爭議中. Marking the
     lane keeps the branch legible; claiming a timestamped visit would be a
     claim the data cannot support. */
  /* 審核員先送過「修正」或「無法裁決」，還沒有仲裁票時改判為全部通過而定稿的單位（規格 04-02 §審核狀態軌 第 2 條）。
     最後的答案和標記員相同，所以車道是 'same'，要從歷程才看得出它經過爭議（#1229、#1491）。 */
  function wasRevisedToApprove(unitStatus, lane) {
    return unitStatus === 'finalized' && lane === 'same' &&
      window.LabelSuiteAnnotationWorkspaceData.getSampleHistory(
        currentProfile.id, currentRunType, currentSampleId, currentIdentity, { role: 'project_leader' }
      ).some(function (event) {
        return event.role === 'reviewer' && (event.action === 'modified' || event.action === 'bypassed');
      });
  }

  /* 這個單位是專案負責人裁定的（一次裁定整個單位，所以看有沒有他的票；規格 04-02 §審核狀態軌 第 3、8 條）。 */
  function isRuledByLeader() {
    var arbState = window.LabelSuiteAnnotationWorkspaceData.getArbitrationState(currentProfile.id, currentRunType, currentSampleId, currentIdentity);
    return Object.keys(arbState).some(function (itemId) {
      return (arbState[itemId].votes || []).some(function (vote) { return vote.source === 'leader'; });
    });
  }

  function buildReviewStatusTrack(unitStatus, lane) {
    var revised = wasRevisedToApprove(unitStatus, lane);
    if (revised) lane = 'differing';
    var route = REVIEW_TRACK_ROUTES[lane] || ['pending'];
    var position = route.indexOf(unitStatus);

    function nodeClass(status) {
      if (status === unitStatus) return 'review-track-node current';
      var at = route.indexOf(status);
      return 'review-track-node' + (at !== -1 && position !== -1 && at < position ? ' done' : '');
    }

    var track = document.createElement('div');
    track.className = 'review-track';
    track.setAttribute('role', 'list');
    track.setAttribute('aria-label', t('trackAria'));

    function addNode(status, gridStyle) {
      var node = document.createElement('span');
      node.className = nodeClass(status);
      node.setAttribute('role', 'listitem');
      node.setAttribute('style', gridStyle);
      if (status === unitStatus) {
        node.setAttribute('aria-current', 'step');
        var marker = document.createElement('span');
        marker.className = 'review-track-marker';
        marker.textContent = t('trackMarker');
        node.appendChild(marker);
      }
      node.appendChild(document.createTextNode(t(REVIEW_STATE_I18N_KEYS[status])));
      track.appendChild(node);
    }

    /* The branch condition used to live only in the fork's geometry, and the
       fork is aria-hidden -- so it reached assistive tech through nothing at
       all. These captions are therefore NOT hidden. They carry no `listitem`
       role, so the node list the track exposes is unchanged. */
    function branchLabel(branchKey, taken) {
      var label = document.createElement('span');
      /* 改判定稿的沒有經過仲裁：線走過，「仲裁後」三個字不標。 */
      label.className = 'review-track-branch' + (taken && !(revised && branchKey === 'arbitrated') ? ' done' : '');
      label.setAttribute('data-branch', branchKey);
      label.textContent = t(branchKey === 'arbitrated' && isRuledByLeader() ? 'trackBranchLeader' : TRACK_BRANCH_I18N_KEYS[branchKey]);
      return label;
    }

    function addBranch(branchKey, taken, gridStyle) {
      var label = branchLabel(branchKey, taken);
      label.setAttribute('style', gridStyle);
      track.appendChild(label);
    }

    function addRail(gridStyle, taken, branchKey) {
      var rail = document.createElement('span');
      rail.className = 'review-track-rail' + (taken ? ' done' : '');
      rail.setAttribute('style', gridStyle);
      if (branchKey) rail.appendChild(branchLabel(branchKey, taken));
      track.appendChild(rail);
    }

    function addFork(fork, gridStyle) {
      fork.setAttribute('style', gridStyle);
      track.appendChild(fork);
    }

    var finalized = unitStatus === 'finalized';
    addNode('pending', 'grid-column:1;grid-row:1/3');
    addFork(trackFork([
      { d: 'M0 34 H12 V17 H28', taken: lane === 'same' },
      { d: 'M0 34 H12 V51 H28', taken: lane === 'differing' },
    ]), 'grid-column:2;grid-row:1/3');
    addBranch('same', lane === 'same', 'grid-column:3;grid-row:1');
    addBranch('differing', lane === 'differing', 'grid-column:3;grid-row:2');
    /* No interim node to pass through: the approved lane runs straight from
       the fork to 已定稿, and the differing lane straight to 爭議中. */
    addRail('grid-column:4/6;grid-row:1', lane === 'same' && finalized);
    addNode('disputed', 'grid-column:4;grid-row:2');
    addRail('grid-column:5;grid-row:2', lane === 'differing' && finalized, 'arbitrated');
    var joinColumn = 6;
    addFork(trackFork([
      { d: 'M0 17 H16 V34 H28', taken: lane === 'same' && finalized },
      { d: 'M0 51 H16 V34 H28', taken: lane === 'differing' && finalized },
    ]), 'grid-column:' + joinColumn + ';grid-row:1/3');
    addNode('finalized', 'grid-column:' + (joinColumn + 1) + ';grid-row:1/3');
    return track;
  }

  function buildReviewUnitContext(unitStatus) {
    var workspaceData = window.LabelSuiteAnnotationWorkspaceData;

    var banner = document.createElement('div');
    banner.className = 'rv-unit-context';
    banner.setAttribute('data-testid', 'ws-review-unit-context');

    function chip(text, extraClass) {
      var node = document.createElement('span');
      node.className = 'rv-unit-chip' + (extraClass ? ' ' + extraClass : '');
      node.textContent = text;
      banner.appendChild(node);
    }

    /* issue singyichen/label-suite#525 PR-B: an official run is the only one of its kind, but a
       dry run is one of SEVERAL rounds -- an unnumbered 試標 chip leaves a
       reviewer comparing R1 and R2 results with no way to tell from the
       workspace which round is on screen. The round and its fallback come
       from the same expression annotation-list.html:1866 already uses, so
       the list and the workspace can never name different rounds. The
       breadcrumb keeps the unnumbered `unitCtxRunDry`: crumbTaskTpl
       substitutes that string into `{run}` and would carry a `{round}`
       token past every replace() into the DOM. */
    var runLabel;
    if (currentRunType === 'official_run') {
      runLabel = t('unitCtxRunOfficial');
    } else {
      var dryRunCtx = currentProfile.materializedRuns && currentProfile.materializedRuns.dry_run;
      var dryRunRound = dryRunCtx && dryRunCtx.round != null ? dryRunCtx.round : 1;
      runLabel = t('unitCtxRunDryRound').replace('{round}', String(dryRunRound));
    }
    chip(runLabel, 'rv-unit-run');
    /* issue singyichen/label-suite#515: no identity chip here. "Who am I reviewing" is already
       answered twice -- breadcrumb level 3 (審核單位 {sample} · {annotator},
       FR-080) and the left column's group header ({n} 位標記員, FR-071) --
       and this banner's subject is the review MODEL: run type, finalize
       threshold, state, state track. A third copy only raised the density. */

    /* issue singyichen/label-suite#910: the pill's TEXT/color must agree with the left column's
       reviewUnitState() for an FR-044a orphan unit (demo row present, no
       real submission) -- but everything else this function gates off
       `unitStatus` (drawer trigger, status track, terminal/disputed note)
       must keep reading the RAW status: those describe a real submission's
       lane/history, which genuinely does not exist for an orphan unit. */
    var pillStatus = deriveDisplayedReviewUnitStatus(unitStatus, currentSampleId, currentAnnotatorId());
    var statePill = document.createElement('span');
    statePill.className =
      'rv-unit-state' + (pillStatus ? ' rv-unit-state-' + pillStatus : '');
    var stateText = t(REVIEW_STATE_I18N_KEYS[pillStatus] || 'unitStateNone');
    /* FINALIZED is the ONLY terminal state (issue singyichen/label-suite#452): disputed is decided
       but unresolved, so the non-terminal pill carries a note saying so in
       words. Colour alone must not be the difference -- `data-terminal`
       exposes the same split to assistive tech and tests. issue singyichen/label-suite#596: the
       third branch went with the interim states -- 待審 means "the reviewer
       has not answered", which needs no progress note, and there is no
       state left between it and a decided unit. */
    var terminal = unitStatus === workspaceData.REVIEW_UNIT_STATUS.FINALIZED;
    var note = '';
    if (terminal) {
      note = t('unitStateFinalizedNote');
    } else if (unitStatus === workspaceData.REVIEW_UNIT_STATUS.DISPUTED) {
      /* 每一項都裁定過、只等專案負責人處置例外時換一句（§審核單位脈絡橫幅 第 13 條，Q121）。 */
      note = t(workspaceData.hasOpenDispute(currentProfile.id, currentRunType, currentSampleId, currentIdentity, state.selectedOutputTypes)
        ? 'unitStateDisputedNote' : 'unitStateRuledNote');
    }
    /* issue singyichen/label-suite#572: the 目前： prefix from issue singyichen/label-suite#525 PR-B is gone -- the
       pill sits between the run-type badge and the quorum chip, so it
       already reads as the unit's state, not as an action. */
    statePill.textContent = note ? stateText + ' · ' + note : stateText;
    if (unitStatus !== null) {
      statePill.setAttribute('data-terminal', terminal ? 'true' : 'false');
      statePill.setAttribute(
        'aria-label',
        t(terminal ? 'unitStateAriaFinalized' : 'unitStateAria')
          .replace('{state}', stateText)
      );
    }
    banner.appendChild(statePill);

    /* issue singyichen/label-suite#596 (AC-4.37): the finalize-threshold chip is gone. It read
       「定稿門檻 {x} / {n} 位審核員」 against a threshold that no longer
       exists -- one reviewer owns the unit and their decision closes it or
       sends it to arbitration, so there is no count to make progress
       against and nothing the chip could truthfully say. */

    /* The pill answers "what state"; the track answers "by which route, and
       what is left". Both stay: the pill carries the terminal/interim note
       and the aria-label the track has no place for.
       issue singyichen/label-suite#525 PR-A: the track no longer sits in the banner. Only the
       question "what state" is worth permanent space -- "by which route" is
       asked once, so it moved into an on-demand drawer and the banner keeps
       only the way in. A null status has no unit yet, so there is no route
       to draw and no reason to offer the trigger either. */
    /* 有沒有這一顆，和 pill 看同一個判定（§審核單位脈絡橫幅 第 8 條）：示範的標記員列也當作送出過。 */
    syncReviewFlowDrawer(pillStatus);
    if (pillStatus !== null) banner.appendChild(buildReviewFlowTrigger());
    return banner;
  }

  /* ── Review-flow drawer (issue singyichen/label-suite#525 PR-A) ──────────────────────────
     The panel itself is static markup in annotation-workspace.html; this
     block owns its content and its open/close state. Focus trap, Esc and
     focus return come from LabelSuiteModalFocus, the same shared helper the
     guideline modals use -- a second focus implementation would be a second
     thing to keep correct. */
  var FLOW_DRAWER_ID = 'wsReviewFlowDrawer';

  function buildReviewFlowTrigger() {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rv-flow-trigger';
    btn.setAttribute('data-testid', 'ws-review-flow-trigger');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', FLOW_DRAWER_ID);
    btn.textContent = t('flowDrawerOpen');
    btn.addEventListener('click', function () { openReviewFlowDrawer(btn); });
    return btn;
  }

  function openReviewFlowDrawer(trigger) {
    var drawer = document.getElementById(FLOW_DRAWER_ID);
    if (!drawer) return;
    drawer.classList.add('show');
    trigger.setAttribute('aria-expanded', 'true');
    if (window.LabelSuiteModalFocus) {
      window.LabelSuiteModalFocus.open(drawer, {
        trigger: trigger,
        onClose: closeReviewFlowDrawer,
      });
    }
  }

  function closeReviewFlowDrawer() {
    var drawer = document.getElementById(FLOW_DRAWER_ID);
    if (!drawer || !drawer.classList.contains('show')) return;
    drawer.classList.remove('show');
    var trigger = document.querySelector('[data-testid="ws-review-flow-trigger"]');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    if (window.LabelSuiteModalFocus) window.LabelSuiteModalFocus.close(drawer);
  }

  function reviewFlowRouteSummaryKey(unitStatus, lane, exceptionPool) {
    if (wasRevisedToApprove(unitStatus, lane)) return 'flowRouteRevised';
    if (lane === 'same' && unitStatus === 'finalized') return 'flowRouteSameFinalized';
    if (lane === 'differing' && unitStatus === 'finalized') {
      return Object.keys(exceptionPool).length ? 'flowRouteDifferingException'
        : isRuledByLeader() ? 'flowRouteDifferingLeader' : 'flowRouteDifferingArbitrated';
    }
    if (lane === 'differing') return 'flowRouteDifferingDisputed';
    return 'flowRoutePending';
  }

  /* Refills the drawer from the unit the banner is describing. Closing first
     is not cosmetic: every render replaces the banner, so the trigger that an
     open drawer would return focus to is a detached node by the time the
     reviewer presses Esc. */
  function syncReviewFlowDrawer(unitStatus) {
    closeReviewFlowDrawer();
    var body = document.getElementById('wsReviewFlowDrawerBody');
    if (!body) return;
    while (body.firstChild) body.removeChild(body.firstChild);
    if (unitStatus === null) return;
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var lane = data.getReviewUnitLane(
      currentProfile.id, currentRunType, currentSampleId, currentIdentity,
      state.selectedOutputTypes
    );
    var exceptionPool = data.getExceptionPool(
      currentProfile.id, currentRunType, currentSampleId, currentIdentity
    );

    var description = document.createElement('p');
    description.className = 'rv-flow-description';
    description.setAttribute('data-testid', 'ws-review-flow-description');
    description.textContent = t('flowDrawerDescription');
    body.appendChild(description);

    var trackWrap = document.createElement('div');
    trackWrap.className = 'rv-flow-track';
    trackWrap.appendChild(buildReviewStatusTrack(unitStatus, lane));
    body.appendChild(trackWrap);

    var summary = document.createElement('p');
    summary.className = 'rv-flow-route-summary';
    summary.setAttribute('data-testid', 'ws-review-flow-route-summary');
    summary.textContent = t(reviewFlowRouteSummaryKey(unitStatus, lane, exceptionPool));
    body.appendChild(summary);
  }

  function setupReviewFlowDrawer() {
    var drawer = document.getElementById(FLOW_DRAWER_ID);
    var closeBtn = document.getElementById('wsReviewFlowDrawerClose');
    if (closeBtn) closeBtn.addEventListener('click', closeReviewFlowDrawer);
    if (drawer) {
      drawer.addEventListener('click', function (e) {
        if (e.target === drawer) closeReviewFlowDrawer();
      });
    }
    /* Escape-to-close comes from the LabelSuiteModalFocus trap registered in
       openReviewFlowDrawer(), same as the guideline modals. */
  }

  function renderReviewerWorkspace() {
    renderReviewUnit();
    renderReviewDraftNote();
    /* 沒有可以送出的東西時沒有操作列，中欄直接到底。 */
    document.getElementById('wsActionBar').classList.toggle('hidden',
      ['wsReviewSubmitBtn', 'wsArbitrationSubmitBtn'].every(function (id) { return document.getElementById(id).classList.contains('hidden'); }));
  }

  function renderReviewUnit() {
    var preview = document.getElementById('annotationPreview');
    if (!preview) return;
    while (preview.firstChild) preview.removeChild(preview.firstChild);
    reviewRowDecisions = {};
    reviewRowOriginals = {};
    reviewRowOriginalBypass = {};
    reviewDecisionRefreshers = [];
    reviewDecisionAnswers = {};
    reviewRowReasons = {};
    /* issue singyichen/label-suite#196 (CONT-03): restore any in-progress decisions persisted by
       persistReviewDraft() before this render -- a reload must not silently
       undecide rows the reviewer already chose.
       issue singyichen/label-suite#398: EXCEPT a decision recorded while its correction was
       edited -- the correction control itself reseeds from the annotator's
       original answer on this same render (seedReviewRow(), outside
       FR-014S's persistence scope), so restoring that decision would keep
       it "approved"/"rejected" against a value the reviewer never actually
       confirmed. Reset those instead and tell the reviewer why. */
    /* null, not {}: seedReviewRow() branches on whether a real submission
       exists at all. */
    var submission = getAnnotatorSubmission();
    (function restoreReviewDraft() {
      /* 這個頁籤裡還留著的那一份比存著的草稿新，修正內容也在，所以整份照它，不提示。 */
      var kept = reviewEdits[unitKey(currentSampleId)];
      if (kept) {
        Object.assign(reviewRowDecisions, kept.decisions);
        Object.assign(reviewRowReasons, kept.reasons);
        Object.assign(reviewDecisionAnswers, kept.decisionAnswers);
        return;
      }
      var draft = window.LabelSuiteAnnotationWorkspaceData.getReviewRowDecisionDraft(
        currentProfile.id, currentRunType, currentSampleId, currentIdentity
      );
      if (!draft) return;
      var annotatorId = currentAnnotatorId();
      var correctionLost = false;
      var outdated = 0;
      Object.keys(draft).forEach(function (outKey) {
        var entry = draft[outKey];
        /* 標記員之後改過答案的那幾種不還原，要重新決定（§決策草稿 第 8 條）。 */
        if (submission && entry.answer && entry.answer !== answerToken(outKey, submission)) {
          outdated += 1;
          return;
        }
        if (entry.corrected) {
          correctionLost = true;
          return;
        }
        reviewRowDecisions[decisionKey(outKey, annotatorId)] = entry.decision;
        if (entry.reason) reviewRowReasons[decisionKey(outKey, annotatorId)] = entry.reason;
      });
      if (correctionLost) showToast(t('toastReviewCorrectionReset'), 'warning');
      if (outdated && !reviewOutdatedTold[unitKey(currentSampleId)]) {
        reviewOutdatedTold[unitKey(currentSampleId)] = true;
        showToast(function () { return t('toastReviewAnswerChanged').replace('{n}', String(outdated)); }, 'info');
      }
    })();

    var rawRecord = findRecordById(currentSampleId) || {};

    var reviewSubmitBtn = document.getElementById('wsReviewSubmitBtn');
    /* issue singyichen/label-suite#930 (FR-102): visibility mirrors reviewSubmitBtn exactly -- one
       added line next to every existing add('hidden')/remove('hidden') call
       on reviewSubmitBtn below, not a second visibility rule. */
    var reviewSubmitConsequenceEl = document.getElementById('wsReviewSubmitConsequence');
    /* issue singyichen/label-suite#568: hidden by default; renderArbitrationCard() reveals it only
       while this unit still has an open dispute item. */
    var arbitrationSubmitBtn = document.getElementById('wsArbitrationSubmitBtn');
    if (arbitrationSubmitBtn) arbitrationSubmitBtn.classList.add('hidden');
    arbitrationOpenItemIds = [];
    var unitStatus = currentReviewUnitStatus();
    preview.appendChild(buildReviewUnitContext(unitStatus));
    /* issue singyichen/label-suite#515: the three early returns below and the summary's own guard
       read one and the same answer, so they cannot disagree about whether
       this unit is interactive. */
    var blockReason = reviewUnitBlockReason(unitStatus);
    if (blockReason === REVIEW_UNIT_BLOCK.ARBITRATION) {
      /* The fixed footer submit drives handleReviewSubmit(); arbitration has
         its own in-card submit instead. */
      if (reviewSubmitBtn) reviewSubmitBtn.classList.add('hidden');
      if (reviewSubmitConsequenceEl) reviewSubmitConsequenceEl.classList.add('hidden');
      var inputCard = document.createElement('div');
      inputCard.className = 'content-card';
      inputCard.setAttribute('data-testid', 'ws-input-content');
      inputCard.textContent = buildReviewerInputText(rawRecord, currentProfile.fieldRoleMap);
      preview.appendChild(inputCard);
      renderArbitrationCard(preview, submission);
      return;
    }
    /* issue singyichen/label-suite#1053 (FR-103): the reviewer who already submitted a decision on
       this now-disputed unit is not the arbiter (ARBITRATION above already
       claimed that case) -- reopening it must replay their own decision
       read-only instead of the blank interactive card, or an accidental
       submit silently overwrites what they already sent. reviewSubmittedEditMode
       (toggled by the card's own "修改我的審核"/"取消，維持原決策" buttons, each
       followed by a re-render) is what lets this SAME blockReason fall
       through to the ordinary interactive rendering below instead of
       returning here. */
    if (blockReason === REVIEW_UNIT_BLOCK.SUBMITTED_DISPUTED && !reviewSubmittedEditMode) {
      if (reviewSubmitBtn) reviewSubmitBtn.classList.add('hidden');
      if (reviewSubmitConsequenceEl) reviewSubmitConsequenceEl.classList.add('hidden');
      var submittedInputCard = document.createElement('div');
      submittedInputCard.className = 'content-card';
      submittedInputCard.setAttribute('data-testid', 'ws-input-content');
      submittedInputCard.textContent = buildReviewerInputText(rawRecord, currentProfile.fieldRoleMap);
      preview.appendChild(submittedInputCard);
      renderReviewSubmittedCard(preview, submission, getReviewerOwnSubmission());
      return;
    }
    /* Finalized unit lock (issue singyichen/label-suite#308): both finalize paths -- quorum
       convergence and arbitration resolution -- land here, replacing the
       interactive review card with the read-only results card. Without
       this branch a reviewer could reject + submit on a finalized
       official_run unit, and markSampleRejected() would roll the
       annotator's sample back to pending, erasing the finalized unit.
       Hiding the footer submit also blocks the FR-058 Ctrl/Cmd+Enter
       shortcut (setupActionShortcuts skips hidden buttons). Mutually
       exclusive with the arbitration branch above (disputed ≠ finalized)
       and the empty gate below (finalized requires a submission). */
    if (blockReason === REVIEW_UNIT_BLOCK.FINALIZED) {
      if (reviewSubmitBtn) reviewSubmitBtn.classList.add('hidden');
      if (reviewSubmitConsequenceEl) reviewSubmitConsequenceEl.classList.add('hidden');
      var lockedInputCard = document.createElement('div');
      lockedInputCard.className = 'content-card';
      lockedInputCard.setAttribute('data-testid', 'ws-input-content');
      lockedInputCard.textContent = buildReviewerInputText(rawRecord, currentProfile.fieldRoleMap);
      preview.appendChild(lockedInputCard);
      renderFinalizedCard(preview, submission);
      return;
    }
    /* Off-roster read-only gate (issue singyichen/label-suite#824, FR-093 本版修訂 4): the unit is
       still reachable -- getAssignedReviewUnits() keeps it listed for the
       reviewer who submitted on it -- but no submittable control may be
       rendered. Hiding the footer submit also closes the FR-058
       Ctrl/Cmd+Enter path (setupActionShortcuts skips hidden buttons).
       The history tab is not gated here: it is a separate tab reading
       getSampleHistory(), which FR-097's chain of responsibility needs to
       stay open. */
    if (blockReason === REVIEW_UNIT_BLOCK.OFF_ROSTER) {
      if (reviewSubmitBtn) reviewSubmitBtn.classList.add('hidden');
      if (reviewSubmitConsequenceEl) reviewSubmitConsequenceEl.classList.add('hidden');
      buildReviewBlockedNote(preview, 'ws-review-off-roster', 'reviewOffRosterTitle', 'reviewOffRosterNote');
      var offRosterInputCard = document.createElement('div');
      offRosterInputCard.className = 'content-card';
      offRosterInputCard.setAttribute('data-testid', 'ws-input-content');
      offRosterInputCard.textContent = buildReviewerInputText(rawRecord, currentProfile.fieldRoleMap);
      preview.appendChild(offRosterInputCard);
      appendReadonlyReview(preview, submission, unitStatus);
      return;
    }
    /* Unassigned read-only gate (issue singyichen/label-suite#921, FR-093): mirrors the OFF_ROSTER
       branch above -- content still renders, no submittable control does.
       Checked after OFF_ROSTER (a fully off-roster reviewer gets that more
       specific note instead) and before the EMPTY gate below (an unassigned
       reviewer should not see the "come back later" empty-state wording for
       a unit that was never theirs). Hiding the footer submit also closes
       the FR-058 Ctrl/Cmd+Enter path (setupActionShortcuts skips hidden
       buttons). */
    if (blockReason === REVIEW_UNIT_BLOCK.NOT_ASSIGNED) {
      if (reviewSubmitBtn) reviewSubmitBtn.classList.add('hidden');
      if (reviewSubmitConsequenceEl) reviewSubmitConsequenceEl.classList.add('hidden');
      buildReviewBlockedNote(preview, 'ws-review-not-assigned', 'reviewNotAssignedTitle',
        /* 不能裁是因為他標記過，不是因為沒有指派（Q122）。 */
        unitStatus === 'disputed' && window.LabelSuiteAnnotationWorkspaceData.isAnnotatingArbiter(
          currentProfile.id, currentRunType, currentSampleId, currentIdentity) ? 'reviewAnnotatedNote' : 'reviewNotAssignedNote');
      var notAssignedInputCard = document.createElement('div');
      notAssignedInputCard.className = 'content-card';
      notAssignedInputCard.setAttribute('data-testid', 'ws-input-content');
      notAssignedInputCard.textContent = buildReviewerInputText(rawRecord, currentProfile.fieldRoleMap);
      preview.appendChild(notAssignedInputCard);
      appendReadonlyReview(preview, submission, unitStatus);
      return;
    }
    /* Empty review unit gate (issue singyichen/label-suite#307): "truly empty" reuses the exact
       two sources the FR-064 banner and the FR-044a fallback already read —
       no stored annotator submission (unitStatus === null) AND no
       REVIEWER_MOCK_ROWS stand-in for this group (demoAnnotatorRow() null;
       T015's ofs-05-not-submitted is the seeded demo point). Without the
       gate getReviewerRows() returns [] here, so the review card rendered
       submit-able chrome whose all-decided validation passed vacuously and
       an empty review could be filed against nothing. Keeping the footer
       submit hidden also blocks the FR-058 Ctrl/Cmd+Enter path
       (setupActionShortcuts skips hidden buttons). */
    if (blockReason === REVIEW_UNIT_BLOCK.EMPTY) {
      if (reviewSubmitBtn) reviewSubmitBtn.classList.add('hidden');
      if (reviewSubmitConsequenceEl) reviewSubmitConsequenceEl.classList.add('hidden');
      buildReviewBlockedNote(preview, 'ws-review-empty-unit', 'reviewEmptyUnitTitle', 'reviewEmptyUnitNote');
      return;
    }
    if (reviewSubmitBtn) reviewSubmitBtn.classList.remove('hidden');
    if (reviewSubmitConsequenceEl) reviewSubmitConsequenceEl.classList.remove('hidden');
    /* issue singyichen/label-suite#930 (FR-102): text/data-consequence/data-run-type only -- the
       visibility mirroring above already tracks reviewSubmitBtn. */
    function refreshReviewSubmitConsequence() {
      applyReviewSubmitConsequence(reviewSubmitConsequenceEl, currentAnnotatorId());
    }
    refreshReviewSubmitConsequence();
    reviewDecisionRefreshers.push(refreshReviewSubmitConsequence);

    /* Output types whose registry entry declares rendersInputPreview:true
       (free_text/entity_recognition/relation_identification/sequence_tagging)
       already embed their own ws-input-content-taggable element inside the
       reused annotator control buildReviewRow() below renders -- same
       registry check updateAnnotationPreview() itself uses
       (task-config.engine.js), reused here rather than a hardcoded type
       list. Only add this standalone source-text card when nothing else on
       the page already owns that testid. */
    var hasOutputOwnedInputPreview = state.selectedOutputTypes.some(function (outKey) {
      var outReg = window.OUTPUT_TYPE_REGISTRY && window.OUTPUT_TYPE_REGISTRY[outKey];
      return outReg && outReg.rendersInputPreview === true;
    });
    if (!hasOutputOwnedInputPreview) {
      var inputCard = document.createElement('div');
      inputCard.className = 'content-card';
      inputCard.setAttribute('data-testid', 'ws-input-content');
      inputCard.textContent = buildReviewerInputText(rawRecord, currentProfile.fieldRoleMap);
      preview.appendChild(inputCard);
    }

    /* The legacy 原始文本 card (FR-014L/FR-014O) is gone with the consensus
       model that justified it: it earned its place by showing the UNION of
       entity spans ACROSS annotators, which the merge-seeded correction panel
       below could not. A card reviewing ONE annotator has no union to show --
       that panel already renders exactly this annotator's spans, so the card
       would be a pixel-identical second copy of the sample text. */
    /* issue singyichen/label-suite#520: one decision note for the whole unit, above the card
       stack whose 通過/修正/無法判定 decisions it explains (issue singyichen/label-suite#596); issue
       singyichen/label-suite#550 docked it as a tooltip in the unit-context banner beside the
       review-flow trigger (still once, still before the first
       card). The banner is built above, before the non-interactive early
       returns, so the note only lands on units that actually show
       decisions. */
    appendReviewNoteTooltip(
      preview.querySelector('[data-testid="ws-review-unit-context"]') || preview
    );

    /* issue singyichen/label-suite#1053 (FR-103): reached here with blockReason still
       SUBMITTED_DISPUTED only via reviewSubmittedEditMode -- the edit-entry
       path. Its correction panel, decision buttons and reason field MUST
       seed from the reviewer's own prior submission, not the annotator's
       (`submission`, used by every other caller of buildReviewRow() below).
       Decision buttons/reason field read a SEPARATE map (reviewRowDecisions/
       reviewRowReasons) that seedReviewRow() never touches, so they are set
       here, before buildReviewRow() builds and synchronously paints them. */
    var correctionSource;
    if (blockReason === REVIEW_UNIT_BLOCK.SUBMITTED_DISPUTED) {
      var mySubmission = getReviewerOwnSubmission();
      correctionSource = mySubmission;
      state.selectedOutputTypes.forEach(function (outKey) {
        var key = decisionKey(outKey, currentAnnotatorId());
        reviewRowDecisions[key] = mySubmission.decisions && mySubmission.decisions[outKey];
        var reason = mySubmission.reasons && mySubmission.reasons[outKey];
        if (reason) reviewRowReasons[key] = reason;
      });
    }

    var spanKeys = mergedSpanKeys();
    var spanRowRendered = false;
    state.selectedOutputTypes.forEach(function (outKey) {
      if (spanKeys && spanKeys.indexOf(outKey) >= 0) {
        if (spanRowRendered) return;
        spanRowRendered = true;
        preview.appendChild(buildMergedSpanReviewRow(spanKeys, submission, correctionSource));
        return;
      }
      preview.appendChild(buildReviewRow(outKey, submission, correctionSource));
    });

    /* issue singyichen/label-suite#1053 (FR-103): the edit-entry path's own way back to the
       read-only summary -- writes nothing (no submit/persist call). */
    if (blockReason === REVIEW_UNIT_BLOCK.SUBMITTED_DISPUTED) {
      preview.appendChild(buildReviewCancelEditBtn());
    }
  }

  function appendReviewHistoryEntry(history, text) {
    var entry = document.createElement('div');
    entry.style.cssText = 'font-size:12px;white-space:pre-line;padding:6px 0;border-top:1px solid var(--color-border);';
    entry.textContent = text;
    history.appendChild(entry);
    history.classList.remove('hidden');
  }

  /* FR-044/AC-6.3: one decision per outKey, for both run types --
     getReviewerRows() narrows to exactly one row, the reviewed annotator's
     (v4.0.0: the review unit is sample × annotator). */
  /* issue singyichen/label-suite#550 (FR-070 new point, spec 015 v4.55.0): with the pre-submit
     confirmation area's summaryPending list gone (FR-077 revoked), nothing
     on screen named WHICH output type was still blocking submit on a
     multi-output task -- only the generic toastSelectDecision. This is the
     sole surviving "still undecided" derivation in the file; the submit
     guard below is its only caller. */
  /* issue singyichen/label-suite#552/singyichen/label-suite#596 (FR-083): the ONE per-outKey answer to "does
     this row block submit, and why" -- null, 'undecided', or 'answer'
     (issue singyichen/label-suite#818: modify whose corrected answer is empty -- bypass stores
     no value by design, so it is never checked). pendingReviewOutputKeys()
     and the blocking toast both read it; nothing else recomputes it.
     label-suite/label-suite#187: a missing reason is NOT one of the answers.
     Spec 04-02 §審核員送出被擋 point 7 says the reason stopped being a blocking
     cause once modify/bypass reasons became optional, and §卡控機制 repeats it
     twice ("不是阻擋原因", "不得阻擋送出"). */
  function reviewRowBlocker(outKey, rowName) {
    var decision = reviewRowDecisions[decisionKey(outKey, rowName)];
    if (!decision) return 'undecided';
    if (decision === 'modify' && !currentRowAnswer(outKey)) return 'answer';
    return null;
  }

  function pendingReviewOutputKeys(rowName) {
    var pendingKeys = [];
    state.selectedOutputTypes.forEach(function (outKey) {
      if (reviewRowBlocker(outKey, rowName)) pendingKeys.push(outKey);
    });
    return pendingKeys;
  }

  /* issue singyichen/label-suite#930 (FR-102): a preview-only, not-yet-submitted-draft equivalent
     of getReviewUnitStatus()/anyReviewerChanged() (annotation-workspace.
     data.js) -- MUST reuse the same "any modify/bypass -> disputed, else
     all approve -> finalized, else pending" rule those already apply to a
     stored submission, not a second dispute-forcing table. Reads the same
     reviewRowDecisions[decisionKey(outKey, rowName)] lookup reviewRowBlocker()
     above uses; writes nothing. */
  function reviewSubmitConsequenceStatus(rowName) {
    var workspaceData = window.LabelSuiteAnnotationWorkspaceData;
    var decisions = state.selectedOutputTypes.map(function (outKey) {
      return reviewRowDecisions[decisionKey(outKey, rowName)];
    });
    /* Mirrors anyReviewerChanged() (annotation-workspace.data.js:2177): a
       decided outKey disputes either because its decision is dispute-forcing
       (modify/bypass), OR -- coordinator finding, issue singyichen/label-suite#930 -- because the
       reviewer's current draft answer already differs from the annotator's
       original for that outKey, even under an `approve` decision. An
       undecided outKey (no decision yet) never contributes here; FR-083
       already blocks submission entirely until every outKey is decided. */
    var annotatorSubmission = getAnnotatorSubmission();
    var reviewerDraft = {
      previewState: state.previewState,
      previewEntities: state.previewEntities,
      previewTriples: state.previewTriples,
    };
    var hasDispute = state.selectedOutputTypes.some(function (outKey) {
      var decision = reviewRowDecisions[decisionKey(outKey, rowName)];
      if (!decision) return false;
      if (decision !== 'approve') return true;
      if (!annotatorSubmission) return false;
      return !workspaceData.compareOutputAnswer(
        outKey,
        convertSubmissionAnswer(outKey, annotatorSubmission),
        convertSubmissionAnswer(outKey, reviewerDraft)
      ).equal;
    });
    if (hasDispute) return workspaceData.REVIEW_UNIT_STATUS.DISPUTED;
    var allApproved = decisions.length > 0 && decisions.every(function (decision) {
      return decision === 'approve';
    });
    if (allApproved) return workspaceData.REVIEW_UNIT_STATUS.FINALIZED;
    return workspaceData.REVIEW_UNIT_STATUS.PENDING;
  }

  /* Same dry_run-suffix lookup pattern as REVIEW_NOTE_RUN_SUFFIX_I18N_KEYS
     (~:3652), applied to the finalized branch's copy instead of the
     always-rendered FR-070 note. */
  var REVIEW_SUBMIT_CONSEQUENCE_FINALIZED_RUN_SUFFIX_I18N_KEYS = { dry_run: 'reviewSubmitConsequenceFinalizedDryRunSuffix' };

  /* Single source of copy for ws-review-submit-consequence (footer) --
     FR-102 point 5 forbids the entry point from carrying a second
     derivation or a second i18n source. */
  function reviewSubmitConsequenceCopy(rowName) {
    var workspaceData = window.LabelSuiteAnnotationWorkspaceData;
    var status = reviewSubmitConsequenceStatus(rowName);
    if (status === workspaceData.REVIEW_UNIT_STATUS.DISPUTED) {
      return { text: t('reviewSubmitConsequenceDisputed'), consequence: 'disputed', runType: null };
    }
    if (status === workspaceData.REVIEW_UNIT_STATUS.FINALIZED) {
      var suffixKey = REVIEW_SUBMIT_CONSEQUENCE_FINALIZED_RUN_SUFFIX_I18N_KEYS[currentRunType];
      return {
        text: t('reviewSubmitConsequenceFinalized') + (suffixKey ? t(suffixKey) : ''),
        consequence: 'finalized',
        runType: currentRunType,
      };
    }
    return { text: t('reviewSubmitConsequencePending'), consequence: 'pending', runType: null };
  }

  function applyReviewSubmitConsequence(el, rowName) {
    if (!el) return;
    var copy = reviewSubmitConsequenceCopy(rowName);
    el.textContent = copy.text;
    el.setAttribute('data-consequence', copy.consequence);
    if (copy.runType) {
      el.setAttribute('data-run-type', copy.runType);
    } else {
      el.removeAttribute('data-run-type');
    }
  }

  /* issue singyichen/label-suite#719 (FR-099, SC-004Y clause 2): the single shared "what's next
     for this reviewer" step, called once each from the tail of
     handleReviewSubmit() and handleArbitrationSubmit() -- both call sites
     sit after their own write has already landed, so every earlier guard
     that returns before the write (issue singyichen/label-suite#307 empty unit, issue singyichen/label-suite#308
     finalized, FR-083 pending decisions, an incomplete arbitration) is
     guaranteed to have exited before this ever runs. FR-099 §7 / AC-3.39 /
     FR-053: a submit that finalizes the unit locally must stay put and show
     the read-only finalized card instead of advancing, so this re-checks
     the SAME derivation (currentReviewUnitStatus(), the existing wrapper
     around getReviewUnitStatus()) that decides the finalized card renders
     at all -- there is no second finalize judgement here. "Which unit is
     actionable" defers entirely to the data layer's own next-actionable
     lookup, called below; selectSample() takes BOTH halves of the
     review-unit identity (sample_id AND annotator_id) since the unit is
     addressed by that pair, not sample_id alone. */
  function advanceToNextActionableReviewUnit() {
    var workspaceData = window.LabelSuiteAnnotationWorkspaceData;
    if (currentReviewUnitStatus() === workspaceData.REVIEW_UNIT_STATUS.FINALIZED) return;
    var next = workspaceData.findNextActionableReviewUnit(currentProfile.id, currentRunType, currentIdentity.reviewerId);
    if (next) {
      selectSample(next.sampleId, next.annotatorId);
    } else {
      window.location.href = buildNoActionableListUrl();
    }
  }

  function handleReviewSubmit() {
    var history = document.getElementById('wsReviewHistory');
    if (!history) return;
    if (refuseSubmitForOwnAnnotation()) return;
    /* issue singyichen/label-suite#307: a truly empty unit (no stored submission, no mock-row
       stand-in) yields zero review rows, so the all-decided check below
       would pass vacuously and submit an empty review. The render path
       already hides the submit button; this guard keeps any residual
       invocation path inert. */
    if (!getAnnotatorSubmission() && !demoAnnotatorRow()) return;
    /* issue singyichen/label-suite#308: finalized units are fully read-only. The render path
       already replaces the card and hides the submit button; this guard
       keeps any residual invocation path inert. Evaluated at entry, so the
       submit that CAUSES the finalize still goes through. */
    var lockedStatus = window.LabelSuiteAnnotationWorkspaceData.getReviewUnitStatus(
      currentProfile.id, currentRunType, currentSampleId, currentIdentity, state.selectedOutputTypes
    );
    if (lockedStatus === window.LabelSuiteAnnotationWorkspaceData.REVIEW_UNIT_STATUS.FINALIZED) return;
    /* issue singyichen/label-suite#1053 (AC-4.82): the render path already hides the submit
       button and replaces the card with a read-only summary once a
       disputed unit's own reviewer has already submitted -- this guard
       keeps any residual invocation path (e.g. a raw click on the
       still-listening #wsReviewSubmitBtn) inert instead of silently
       resubmitting and erasing the reviewer's own disputed decision. MUST
       NOT fire while reviewSubmittedEditMode is true: that is FR-103's own
       "修改我的審核" re-adjudication entry point, which must keep submitting
       normally. */
    if (
      lockedStatus === window.LabelSuiteAnnotationWorkspaceData.REVIEW_UNIT_STATUS.DISPUTED &&
      getReviewerOwnSubmission()
    ) {
      if (!reviewSubmittedEditMode) return;
      if (leaveEditingWhenVoted()) return;
    }
    var rowsByOutKey = {};
    var annotatorId = currentAnnotatorId();
    state.selectedOutputTypes.forEach(function (outKey) {
      rowsByOutKey[outKey] = getReviewerRows(outKey);
    });
    var pendingOutputKeys = pendingReviewOutputKeys(annotatorId);
    if (pendingOutputKeys.length) {
      /* issue singyichen/label-suite#552/singyichen/label-suite#596/#818: same list either way; the wording only
         switches to a specific copy once every blocker is the same kind
         (all reason-less, or all empty-answer modify). Any mix falls back
         to the generic decision copy. */
      var kinds = pendingOutputKeys.map(function (outKey) {
        return reviewRowBlocker(outKey, annotatorId);
      });
      var sameKind = kinds.every(function (kind) { return kind === kinds[0]; }) ? kinds[0] : null;
      var toastKey = { answer: 'toastAnswerRequired' }[sameKind] || 'toastSelectDecision';
      var pendingOutputLabels = pendingOutputKeys.map(function (outKey) {
        var outReg = window.OUTPUT_TYPE_REGISTRY && window.OUTPUT_TYPE_REGISTRY[outKey];
        return (outReg && outReg[state.lang]) || outKey;
      });
      showToast(t(toastKey).replace('{list}', pendingOutputLabels.join('、')), 'warning');
      return;
    }

    var decisionLines = [];
    var reviewHistoryLines = [];
    var reasons = {};
    var values = {};
    state.selectedOutputTypes.forEach(function (outKey) {
      rowsByOutKey[outKey].forEach(function (row) {
        var decision = reviewRowDecisions[decisionKey(outKey, row.name)];
        var line = outKey + ' · ' + row.name + ': ' + decision;
        var reviewHistoryLine = outKey + ' · ' + annotatorLabel(row.name, currentSampleId) + ': ' + decision;
        if (row.name === annotatorId) {
          /* issue singyichen/label-suite#596 (design.md D2): `values[outKey]` only exists for a
             `modify` decision -- `bypass` deliberately stores no value
             ("bypass 不存值"). */
          if (decision === 'modify') values[outKey] = currentRowAnswer(outKey);
          /* issue singyichen/label-suite#881: keep the detailed in-workspace review note, while
             the persisted right-side history stores the same explanation
             only in its structured `reason` field. */
          if (reviewDecisionOffersReason(decision)) {
            reasons[outKey] = reviewRowReason(outKey, annotatorId);
            /* label-suite/label-suite#187: spec 04-02 §責任鏈 point 5 -- a blank
               reason shows 未填寫理由, never a bare trailing dash. */
            reviewHistoryLine += ' — ' + (reasons[outKey] || t('reasonNotProvided'));
          }
        }
        decisionLines.push(line);
        reviewHistoryLines.push(reviewHistoryLine);
      });
    });
    var correctionLines = state.selectedOutputTypes.map(function (outKey) {
      var corrected = describeOutputAnswer(outKey, {
        previewState: state.previewState,
        previewEntities: state.previewEntities,
        previewTriples: state.previewTriples,
      });
      var original = reviewRowOriginals[outKey] || '';
      return outKey + ': ' + original + ' -> ' + corrected;
    });
    appendReviewHistoryEntry(history, reviewHistoryLines.concat(correctionLines).join('\n'));

    var summary = buildHistorySummary() + '\n' + decisionLines.join('\n');
    /* issue singyichen/label-suite#551/singyichen/label-suite#596: the decision itself must survive into storage, not
       just its free-text history line -- getReviewUnitStatus()/
       getDisputeItems() need it, and a same-value answer alone cannot say
       which decision produced it. */
    var submitPayload = collectAnswerPayload();
    submitPayload.decisions = {};
    state.selectedOutputTypes.forEach(function (outKey) {
      submitPayload.decisions[outKey] = reviewRowDecisions[decisionKey(outKey, annotatorId)];
    });
    /* issue singyichen/label-suite#552/singyichen/label-suite#596 (FR-016A / design.md D2): modify/bypass reasons and
       modify's corrected value persist next to the decisions they explain. */
    submitPayload.reasons = reasons;
    submitPayload.values = values;
    window.LabelSuiteAnnotationWorkspaceData.markSampleSubmitted(
      currentProfile.id,
      currentRole,
      currentRunType,
      currentSampleId,
      submitPayload,
      summary,
      currentIdentity
    );
    clearUnsaved();
    delete reviewEdits[unitKey(currentSampleId)];
    delete reviewDraftProblems[unitKey(currentSampleId)];
    /* issue singyichen/label-suite#196: the draft's job ends at submit -- the decision is now
       recorded in the real submission bucket, so leaving the draft behind
       would only resurface stale per-row state if this unit ever becomes
       interactively reviewable again. */
    window.LabelSuiteAnnotationWorkspaceData.clearReviewRowDecisionDraft(
      currentProfile.id, currentRunType, currentSampleId, currentIdentity
    );
    /* issue singyichen/label-suite#596: FR-014I's reject -> pending rollback is retired -- the
       single-owner relay model has no "退回個人重標" channel in either
       run_type any more (design.md D1/D2); a disputed unit now routes to
       arbitration/the exception pool instead of back to the annotator. */

    renderSampleList();
    renderSampleNav();
    renderHistoryPanel();
    /* issue singyichen/label-suite#401: submitting can finalize the unit (e.g. the first review on
       a min_reviewers=1 unit) -- without re-rendering, the context banner and
       card stay on their pre-submit state until a manual reload, and a
       second click on the now-stale submit button silently no-ops against
       the FINALIZED guard above with no feedback at all. */
    renderReviewerWorkspace();
    showToast(t('wsReviewSubmitSuccess'));
    /* issue singyichen/label-suite#719: hand off to the shared "where next" step -- the write
       above already landed, so every early return earlier in this function
       (issue singyichen/label-suite#307 empty unit, issue singyichen/label-suite#308 finalized, FR-083 pending
       decisions) is guaranteed to have exited before this line runs. */
    advanceToNextActionableReviewUnit();
  }


  /* ── guideline panel (spec 015 v2.0.0 AC-5.1-5.3, 區塊 C) ────────────
     Rendered exactly once per task load (called from boot(), never from
     selectSample()/renderWorkspace()) because guidelineFiles is task-level
     data, not sample-level -- this is what makes AC-5.1 ("切換下一筆，右
     欄說明不收起且內容不重置") and AC-5.2 ("切換下一筆，抽屜維持目前開合
     狀態") hold for free: nothing here ever re-runs on sample switch. */
  function openGuidelineImageModal(src, altText, triggerEl) {
    var modal = document.getElementById('wsGuidelineImageModal');
    var image = document.getElementById('wsGuidelineImageModalPreview');
    if (!modal || !image) return;
    image.src = src;
    image.alt = altText || '';
    modal.classList.add('show');
    if (window.LabelSuiteModalFocus) {
      window.LabelSuiteModalFocus.open(modal, {
        trigger: triggerEl || document.activeElement,
        onClose: closeGuidelineImageModal
      });
    }
  }
  function closeGuidelineImageModal() {
    var modal = document.getElementById('wsGuidelineImageModal');
    if (modal) modal.classList.remove('show');
    if (window.LabelSuiteModalFocus) window.LabelSuiteModalFocus.close(modal);
  }
  /* issue singyichen/label-suite#353 (spec 015 AC-5.3 / SC-005C): PDF guideline files preview in
     an in-page modal (mirroring the image modal's interaction contract)
     instead of window.open(..., '_blank'). The modal title carries the file
     name -- single-language source data, not UI chrome, so it is set here
     rather than in applyI18n(). */
  function openGuidelinePdfModal(src, name, triggerEl) {
    var modal = document.getElementById('wsGuidelinePdfModal');
    var frame = document.getElementById('wsGuidelinePdfModalPreview');
    if (!modal || !frame) return;
    frame.src = src;
    setText('wsGuidelinePdfModalTitleText', name || '');
    modal.classList.add('show');
    if (window.LabelSuiteModalFocus) {
      window.LabelSuiteModalFocus.open(modal, {
        trigger: triggerEl || document.activeElement,
        onClose: closeGuidelinePdfModal
      });
    }
  }
  function closeGuidelinePdfModal() {
    var modal = document.getElementById('wsGuidelinePdfModal');
    if (modal) modal.classList.remove('show');
    if (window.LabelSuiteModalFocus) window.LabelSuiteModalFocus.close(modal);
  }
  /* issue singyichen/label-suite#527 (spec 015 AC-5.3 / FR-020D / SC-005D): Markdown guideline
     files preview in an in-page modal (same contract as the PDF modal) with
     the source rendered to HTML. Minimal renderer -- headings, paragraphs,
     unordered/ordered lists, bold/italic, inline code, links -- with every
     fenced code blocks, tables, images -- with every text run
     HTML-escaped first and link href / image src restricted to http(s)/
     mailto/relative paths, so raw HTML or javascript: URLs in the source
     can never reach innerHTML unescaped (issue singyichen/label-suite#527 decision record). */
  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function isSafeMarkdownUrl(url) {
    return /^(https?:\/\/|mailto:|\.{0,2}\/|#)/i.test(url) && URL.canParse(url, window.location.href);
  }
  /* 圖片只直接顯示平台自己網站的；其他網站的不載入，改成開新分頁的連結（規格 04-02 §說明檔案的三種預覽 第 6 條）。
     `src` 與 `alt` 進來之前都已經跳脫。 */
  function markdownImage(src, alt) {
    if (new URL(src, window.location.href).origin === window.location.origin) return '<img src="' + src + '" alt="' + alt + '">';
    return '<a href="' + src + '" target="_blank" rel="noopener noreferrer">' + (alt.trim() || t('guidelineExternalImage')) + '</a>';
  }
  /* 連結開新分頁，兩種例外：同一份說明的標題在視窗裡捲過去（scrollToGuidelineHeading），信件位址交給信件程式。 */
  function markdownLink(href, label) {
    var newTab = /^(#|mailto:)/i.test(href) ? '' : ' target="_blank" rel="noopener noreferrer"';
    return '<a href="' + href + '"' + newTab + '>' + label.replace(/<\/?a\b[^>]*>/g, '') + '</a>';
  }
  /* 找不到那個標題時留在原處，不換網址，也不另開一個工作區（Q72）。
     進場的視窗接了好幾份說明，錨點只在自己那一份裡找。 */
  function scrollToGuidelineHeading(event) {
    var link = event.target.closest('a[href^="#"]');
    if (!link) return;
    event.preventDefault();
    var id = link.getAttribute('href').slice(1);
    try { id = decodeURIComponent(id); } catch (e) { /* 照原樣找 */ }
    var heading = guidelineElementById(link.closest('[data-guideline-doc]') || event.currentTarget, id);
    if (!heading) return;
    heading.setAttribute('tabindex', '-1');
    heading.scrollIntoView({ block: 'start' });
    heading.focus({ preventScroll: true });
  }
  /* Anchor ids for headings (issue singyichen/label-suite#620, FR-096/FR-020D): derived from the
     heading text itself, not the heading's position in the document, so a
     stable id survives paragraph insertions elsewhere in the same source.
     Non-word characters (including CJK, which \w does not cover) collapse to
     '-'; an all-non-word heading falls back to a fixed literal rather than
     an empty id. Callers pass a per-render `used` set so every allocated id,
     including generated suffixes, is reserved within that renderMarkdown()
     call without leaking state across separate guidelines or reopens. */
  function slugifyHeading(text) {
    var slug = String(text)
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '');
    return slug || 'section';
  }
  function headingAnchorId(text, used) {
    var base = slugifyHeading(text);
    var candidate = base;
    var suffix = 2;
    while (used.has(candidate)) {
      candidate = base + '-' + suffix;
      suffix += 1;
    }
    used.add(candidate);
    return candidate;
  }
  function renderMarkdownInline(text) {
    var out = escapeHtml(text);
    out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
    out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, function (_m, alt, src) {
      return isSafeMarkdownUrl(src) ? markdownImage(src, alt) : alt;
    });
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_m, label, href) {
      return isSafeMarkdownUrl(href) ? markdownLink(href, label) : label;
    });
    return out;
  }
  function renderMarkdown(source) {
    var lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
    var html = '';
    var list = null;
    var para = [];
    var seenHeadingIds = new Set();
    function flushPara() {
      if (para.length) html += '<p>' + renderMarkdownInline(para.join(' ')) + '</p>';
      para = [];
    }
    function flushList() {
      if (list) html += '</' + list + '>';
      list = null;
    }
    var fence = null;
    var table = null;
    function flushTable() {
      if (table) html += '</tbody></table>';
      table = null;
    }
    function splitTableRow(line) {
      return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (cell) {
        return cell.trim();
      });
    }
    lines.forEach(function (line, index) {
      if (fence) {
        if (/^\s*```/.test(line)) {
          html += '<pre><code>' + escapeHtml(fence.join('\n')) + '</code></pre>';
          fence = null;
        } else {
          fence.push(line);
        }
        return;
      }
      if (/^\s*```/.test(line)) {
        flushPara(); flushList(); flushTable();
        fence = [];
        return;
      }
      var isTableRow = /^\s*\|.*\|\s*$/.test(line);
      if (isTableRow) {
        flushPara(); flushList();
        if (!table) {
          /* A table starts only with a header row followed by a |---| rule. */
          if (!/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(lines[index + 1] || '')) {
            para.push(line.trim());
            return;
          }
          table = { headerDone: false };
          html += '<table><thead><tr>' + splitTableRow(line).map(function (cell) {
            return '<th>' + renderMarkdownInline(cell) + '</th>';
          }).join('') + '</tr></thead><tbody>';
          return;
        }
        if (!table.headerDone) { table.headerDone = true; return; }
        html += '<tr>' + splitTableRow(line).map(function (cell) {
          return '<td>' + renderMarkdownInline(cell) + '</td>';
        }).join('') + '</tr>';
        return;
      }
      flushTable();
      var heading = /^(#{1,3})\s+(.+)$/.exec(line);
      var bullet = /^\s*[-*]\s+(.+)$/.exec(line);
      var ordered = /^\s*\d+\.\s+(.+)$/.exec(line);
      if (heading) {
        flushPara(); flushList();
        var level = heading[1].length;
        var anchorId = headingAnchorId(heading[2], seenHeadingIds);
        html += '<h' + level + ' id="' + escapeHtml(anchorId) + '">' + renderMarkdownInline(heading[2]) + '</h' + level + '>';
      } else if (bullet || ordered) {
        flushPara();
        var tag = bullet ? 'ul' : 'ol';
        if (list !== tag) { flushList(); list = tag; html += '<' + tag + '>'; }
        html += '<li>' + renderMarkdownInline((bullet || ordered)[1]) + '</li>';
      } else if (!line.trim()) {
        flushPara(); flushList();
      } else {
        flushList();
        para.push(line.trim());
      }
    });
    if (fence) html += '<pre><code>' + escapeHtml(fence.join('\n')) + '</code></pre>';
    flushPara(); flushList(); flushTable();
    return html;
  }
  function openGuidelineMdModal(content, name, triggerEl) {
    var modal = document.getElementById('wsGuidelineMdModal');
    var body = document.getElementById('wsGuidelineMdModalBody');
    if (!modal || !body) return;
    /* innerHTML only ever receives renderMarkdown() output, whose text
       runs are escaped and whose only tags are the fixed allowlist above. */
    body.innerHTML = renderMarkdown(content);
    setText('wsGuidelineMdModalTitleText', name || '');
    modal.classList.add('show');
    if (window.LabelSuiteModalFocus) {
      window.LabelSuiteModalFocus.open(modal, {
        trigger: triggerEl || document.activeElement,
        onClose: closeGuidelineMdModal
      });
    }
  }
  function guidelineElementById(container, id) {
    if (!container) return null;
    var elements = container.querySelectorAll('[id]');
    for (var i = 0; i < elements.length; i += 1) {
      if (elements[i].id === id) return elements[i];
    }
    return null;
  }
  /* Issue singyichen/label-suite#620 / FR-096 point 4: a feedback citation navigates to the
     workspace with the rendered heading id as its fragment. Find the
     Markdown file that actually owns that id, open it, then focus and mark
     the heading. Invalid/manual fragments fall through to the normal
     first-visit guideline behavior instead of opening a blank modal. */
  function openGuidelineSectionFromHash() {
    var rawHash = window.location.hash ? window.location.hash.slice(1) : '';
    if (!rawHash || !currentProfile) return false;
    var anchorId = rawHash;
    try {
      anchorId = decodeURIComponent(rawHash);
    } catch (e) {
      return false;
    }

    var files = currentProfile.guidelineFiles || [];
    var matchedFile = null;
    for (var i = 0; i < files.length; i += 1) {
      if (files[i].type !== 'markdown') continue;
      var probe = document.createElement('div');
      probe.innerHTML = renderMarkdown(files[i].content);
      if (guidelineElementById(probe, anchorId)) {
        matchedFile = files[i];
        break;
      }
    }
    if (!matchedFile) return false;

    openGuidelineMdModal(matchedFile.content, matchedFile.name, document.getElementById('wsRoot'));
    var body = document.getElementById('wsGuidelineMdModalBody');
    var target = guidelineElementById(body, anchorId);
    if (!target) return false;
    target.setAttribute('data-guideline-anchor-target', 'true');
    target.setAttribute('aria-current', 'location');
    target.setAttribute('tabindex', '-1');
    target.style.backgroundColor = 'var(--color-warning-bg)';
    target.style.outline = '2px solid var(--color-warning)';
    target.style.outlineOffset = '4px';
    target.style.borderRadius = 'var(--radius-sm, 4px)';
    target.style.scrollMarginTop = '24px';
    window.requestAnimationFrame(function () {
      target.scrollIntoView({ block: 'center', behavior: 'auto' });
      target.focus({ preventScroll: true });
    });
    return true;
  }
  function closeGuidelineMdModal() {
    var modal = document.getElementById('wsGuidelineMdModal');
    if (modal) modal.classList.remove('show');
    if (window.LabelSuiteModalFocus) window.LabelSuiteModalFocus.close(modal);
  }
  var GUIDELINE_FILE_ICON_SVG = {
    pdf: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    image: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>',
    markdown: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>'
  };
  var GUIDELINE_FILE_ICON_CLASS = { pdf: 'pdf', image: 'img', markdown: 'md' };
  function renderGuidelineFileList(container, files, taggedForTest) {
    if (!container) return;
    while (container.firstChild) container.removeChild(container.firstChild);
    files.forEach(function (file) {
      var item = document.createElement('button');
      item.type = 'button';
      item.className = 'guideline-file-item';
      if (taggedForTest) item.setAttribute('data-testid', 'ws-guideline-file-item');
      var icon = document.createElement('div');
      icon.className = 'guideline-file-icon ' + (GUIDELINE_FILE_ICON_CLASS[file.type] || 'md');
      icon.setAttribute('aria-hidden', 'true');
      /* innerHTML must only ever receive the static GUIDELINE_FILE_ICON_SVG
         constants above -- file-derived strings (name, url) stay on
         textContent paths */
      icon.innerHTML = GUIDELINE_FILE_ICON_SVG[file.type] || GUIDELINE_FILE_ICON_SVG.markdown;
      item.appendChild(icon);
      var name = document.createElement('span');
      name.className = 'guideline-file-name';
      name.textContent = file.name;
      item.appendChild(name);
      var action = document.createElement('span');
      action.className = 'guideline-file-action';
      /* All three types preview in-page since issue singyichen/label-suite#353 (PDF used to say
         新分頁 and open a new tab). */
      action.textContent = t('guidelineFileActionPreview');
      item.appendChild(action);
      item.addEventListener('click', function () {
        if (file.unavailable) {
          reportBrokenGuideline(file.name, file.unavailable === 'offline');
        } else if (file.type === 'pdf') {
          openGuidelinePdfModal(file.url, file.name, item);
        } else if (file.type === 'image') {
          openGuidelineImageModal(file.url, file.name, item);
        } else if (file.type === 'markdown') {
          openGuidelineMdModal(file.content, file.name, item);
        }
      });
      container.appendChild(item);
    });
  }
  /* 說明檔案打不開不影響標記：只給一則錯誤訊息，留到使用者自己關掉。連線中斷時沒有追蹤碼，也就沒有那一行。 */
  function reportBrokenGuideline(name, offline) {
    var traceId = offline ? '' : Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0');
    showToast(function () {
      return t('guidelineFileBroken').replace('{name}', name);
    }, 'error', traceId);
  }
  /* 操作指引，帶小標；任務沒有設就不顯示。沒有「任務目標」（規格 04-02 §右欄 第 6 條，Q65）。 */
  function renderTaskBrief() {
    var brief = currentProfile.brief;
    ['wsTaskBrief', 'wsMobileTaskBrief'].forEach(function (id) {
      var host = document.getElementById(id);
      host.textContent = '';
      if (!brief) return;
      var title = document.createElement('h2');
      title.className = 'guideline-brief-title';
      title.textContent = t('taskInstructionsTitle');
      var text = document.createElement('p');
      text.className = 'guideline-summary-text';
      text.textContent = brief[state.lang];
      host.appendChild(title);
      host.appendChild(text);
    });
  }
  /* 審核員看得到兩組說明，分成兩區；沒有內容也沒有檔案的那一區不出現（§右欄 第 11、12 條，Q59）。 */
  function renderReviewerGuides(hostId, taggedForTest) {
    var host = document.getElementById(hostId);
    host.replaceChildren();
    var name = document.createElement('p');
    name.className = 'guideline-task-name';
    name.textContent = currentProfile.nameZh;
    host.appendChild(name);
    [
      { title: 'guideForAnnotators', brief: currentProfile.brief, files: currentProfile.guidelineFiles || [] },
      { title: 'guideForReviewers', brief: currentProfile.reviewerBrief, files: currentProfile.reviewerGuidelineFiles || [] },
    ].forEach(function (guide) {
      if (!guide.brief && !guide.files.length) return;
      var group = document.createElement('section');
      group.className = 'guideline-group';
      group.setAttribute('data-testid', 'ws-guideline-group');
      var title = document.createElement('h2');
      title.className = 'guideline-group-title';
      title.id = hostId + '-' + guide.title;
      title.textContent = t(guide.title);
      group.setAttribute('aria-labelledby', title.id);
      group.appendChild(title);
      if (guide.brief) {
        var box = document.createElement('div');
        box.className = 'guideline-summary';
        var boxTitle = document.createElement('h3');
        boxTitle.className = 'guideline-summary-title';
        boxTitle.innerHTML = taxonomyIcon('<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>', 14); /* static markup */
        boxTitle.appendChild(document.createTextNode(t('taskInstructionsTitle')));
        var text = document.createElement('p');
        text.className = 'guideline-summary-text';
        text.textContent = guide.brief[state.lang];
        box.appendChild(boxTitle);
        box.appendChild(text);
        group.appendChild(box);
      }
      var list = document.createElement('div');
      list.className = 'guideline-file-list';
      renderGuidelineFileList(list, guide.files, taggedForTest);
      group.appendChild(list);
      host.appendChild(group);
    });
  }
  function renderGuidelinePanel() {
    if (currentRole === 'reviewer') {
      ['wsGuidelineFileList', 'wsGuidelineFileListMobile', 'wsMobileTaskBrief', 'wsMobileGuidelineSummaryText'].forEach(function (id) {
        document.getElementById(id).classList.add('hidden');
      });
      document.getElementById('guidelineSummaryText').parentNode.classList.add('hidden');
      renderReviewerGuides('wsGuidelineGroups', true);
      renderReviewerGuides('wsMobileGuidelineGroups', false);
      return;
    }
    var files = (currentProfile && currentProfile.guidelineFiles) || [];
    renderGuidelineFileList(document.getElementById('wsGuidelineFileList'), files, true);
    renderGuidelineFileList(document.getElementById('wsGuidelineFileListMobile'), files, false);
  }
  function setupGuidelineImageModal() {
    var modal = document.getElementById('wsGuidelineImageModal');
    var closeBtn = document.getElementById('wsGuidelineImageModalClose');
    if (closeBtn) closeBtn.addEventListener('click', closeGuidelineImageModal);
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeGuidelineImageModal();
      });
    }
    /* Escape-to-close is now handled by the LabelSuiteModalFocus trap
       registered in openGuidelineImageModal() (issue singyichen/label-suite#195). */
  }
  function setupGuidelinePdfModal() {
    var modal = document.getElementById('wsGuidelinePdfModal');
    var closeBtn = document.getElementById('wsGuidelinePdfModalClose');
    if (closeBtn) closeBtn.addEventListener('click', closeGuidelinePdfModal);
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeGuidelinePdfModal();
      });
    }
    /* Escape-to-close comes from the LabelSuiteModalFocus trap registered
       in openGuidelinePdfModal(), same as the image modal. */
  }
  function setupGuidelineMdModal() {
    var modal = document.getElementById('wsGuidelineMdModal');
    var closeBtn = document.getElementById('wsGuidelineMdModalClose');
    document.getElementById('wsGuidelineMdModalBody').addEventListener('click', scrollToGuidelineHeading);
    if (closeBtn) closeBtn.addEventListener('click', closeGuidelineMdModal);
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeGuidelineMdModal();
      });
    }
    /* Escape-to-close comes from the LabelSuiteModalFocus trap registered
       in openGuidelineMdModal(), same as the PDF modal. */
  }
  function setupGuidelineCollapse() {
    var btn = document.getElementById('wsGuidelineCollapseBtn');
    var body = document.getElementById('workspaceBody');
    if (!btn || !body) return;
    btn.addEventListener('click', function () {
      var collapsed = body.classList.toggle('guideline-collapsed');
      btn.setAttribute('aria-expanded', String(!collapsed));
      labelGuidelineCollapse();
    });
  }
  function labelGuidelineCollapse() {
    var btn = document.getElementById('wsGuidelineCollapseBtn');
    btn.setAttribute('aria-label', t(btn.getAttribute('aria-expanded') === 'true' ? 'guidelineCollapse' : 'guidelineExpand'));
  }
  /* 說明與檔案 / 歷程 tab switching (區塊 C): tab state is page-level and
     never re-rendered on sample switch, so the active tab survives
     navigation (AC-5.1); only the history CONTENT re-renders per sample. */
  function setupGuidelineTabs() {
    var tabGuideline = document.getElementById('wsTabGuideline');
    var tabHistory = document.getElementById('wsTabHistory');
    var guidelinePanel = document.getElementById('wsGuidelinePanel');
    var historyPanel = document.getElementById('wsHistoryPanel');
    if (!tabGuideline || !tabHistory || !guidelinePanel || !historyPanel) return;
    tabGuideline.addEventListener('click', function () {
      tabGuideline.classList.add('active');
      tabHistory.classList.remove('active');
      guidelinePanel.classList.remove('hidden');
      historyPanel.classList.add('hidden');
    });
    tabHistory.addEventListener('click', function () {
      tabHistory.classList.add('active');
      tabGuideline.classList.remove('active');
      historyPanel.classList.remove('hidden');
      guidelinePanel.classList.add('hidden');
      renderHistoryPanel();
    });
  }

  function setupSampleNav() {
    var prevBtn = document.getElementById('wsPrevBtn');
    var nextBtn = document.getElementById('wsNextBtn');
    /* Steps one REVIEW UNIT at a time (FR-056), so a reviewer reaches every
       annotator of a sample before the sample changes. */
    function step(delta) {
      /* FR-095 (issue singyichen/label-suite#907): the project leader steps the exception queue
         renderExceptionQueueNav() enabled these buttons against, never the
         dataset records buildUnits() would hand back for this role. */
      if (currentRole === 'project_leader') {
        var queue = pendingExceptionQueue();
        var at = exceptionQueueIndex(queue);
        var nextItem = unitBeside(queue, at, delta);
        if (!nextItem) return;
        selectSample(nextItem.sampleId, nextItem.annotatorId);
        return;
      }
      var units = buildUnits();
      var next = unitBeside(units, currentUnitIndex(units), delta);
      if (!next) return;
      selectSample(next.recordId, next.annotatorId);
    }
    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        step(-1);
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        step(1);
      });
    }
  }

  function setupMobileDrawer() {
    var drawer = document.getElementById('wsMobileDrawer');
    var handle = document.getElementById('wsMobileDrawerHandle');
    if (!drawer || !handle) return;
    function toggle() {
      var open = drawer.classList.toggle('open');
      handle.setAttribute('aria-expanded', String(open));
    }
    /* Native <button>: Enter/Space activation comes for free, no keydown shim. */
    handle.addEventListener('click', toggle);
    /* 題目區要留多少底部空間，看抽屜實際多高。 */
    new ResizeObserver(function () {
      document.getElementById('wsRoot').style.setProperty('--drawer-height', drawer.offsetHeight + 'px');
    }).observe(drawer);
  }

  /* ── guideline modal ──────────────────────────────────────────────── */
  /* Gate depends on the task's own "開始標記前強制顯示" setting
     (currentProfile.forceShowGuideline, task-detail.panels/overview.html
     #editForceGuidelineToggle) -- tasks that don't enable it never show
     the modal (issue singyichen/label-suite#184). The seen-flag is keyed per taskId so
     confirming it for one task never suppresses it for another, and
     switching tasks (a fresh page load with a different task_id)
     re-evaluates against that task's own setting from scratch. */
  /* 規格 04-02 §指引閘門：確認紀錄要同時比對三件事。
     第 3、8 條（Q3，2026-11-09 裁定）綁**帳號**不綁裝置——共用電腦的第二個人照樣要讀，
     所以 key 帶上目前這個人；第 7 條要比對**當前回合釘住的指引版本**，而且明寫
     「歷史回合的版本不得從任務的當前版本、最後一個試標回合或相同的回合顯示號去猜」，
     所以版本是從回合讀出來的，不是推導的。版本進 key 讓兩個要求同時成立：
     遇到新版本就是新 key（必須重新確認），而舊版本的 key 還在（舊確認不失效）。
     原型沒有後端，localStorage 仍是唯一的儲存體，Q3 的語意在 key 的層級滿足。 */
  function currentGuidelineVersionId() {
    var runs = currentProfile && currentProfile.materializedRuns;
    var run = runs && runs[currentRunType];
    return run && run.guidelineVersionId ? run.guidelineVersionId : null;
  }
  function guidelineModalStorageKey(taskId, actorId, versionId) {
    return 'labelsuite.guidelineModalSeen.' + actorId + '.' + taskId + '.' + versionId;
  }
  function setupGuidelineModal() {
    var modal = document.getElementById('wsGuidelineModal');
    var confirmBtn = document.getElementById('wsGuidelineModalConfirm');
    var backBtn = document.getElementById('wsGuidelineModalBack');
    var body = document.getElementById('wsGuidelineModalBody');
    if (!modal || !confirmBtn) return;
    var brief = currentProfile && currentProfile.brief;
    var files = (currentProfile && currentProfile.guidelineFiles) || [];
    /* 只有標記員要先讀說明；開關開著、但沒有說明內容也沒有檔案時也不跳（第 1、2 條，Q61）。 */
    if (!currentProfile || !currentProfile.forceShowGuideline || currentRole !== 'annotator' || (!brief && !files.length)) {
      modal.classList.remove('show');
      return;
    }
    var versionId = currentGuidelineVersionId();
    var actorId = currentAnnotatorId();
    var storageKey = versionId && actorId
      ? guidelineModalStorageKey(currentProfile.id, actorId, versionId)
      : null;
    var seen = null;
    if (storageKey) {
      try {
        seen = window.localStorage.getItem(storageKey);
      } catch (e) {
        /* treat blocked storage as not-seen: showing the modal again is safe */
      }
    }
    /* 這個回合沒有釘版本（或認不出是誰）時一律顯示：第 7 條禁止用別的版本去猜，
       而重看一次說明是安全的那一側。 */
    function hideGuidelineModal() {
      modal.classList.remove('show');
      if (body) body.textContent = '';
      if (window.LabelSuiteModalFocus) window.LabelSuiteModalFocus.close(modal);
    }
    if (!seen) {
      if (body) {
        /* 和右欄「說明與檔案」同一個來源：先放說明內容（純文字、保留換行），再放 Markdown 檔案的全文（第 4 條）。 */
        var mdFiles = files.filter(function (file) {
          return file.type === 'markdown';
        });
        if (brief || mdFiles.length) {
          /* 依右欄檔案清單的順序全部接起來，每一份前面加檔名，只有一份時也有（Q24）。
             innerHTML only receives escapeHtml() / renderMarkdown() output (issue singyichen/label-suite#527). */
          body.innerHTML = (brief ? '<p class="guideline-gate-brief" data-testid="ws-guideline-modal-brief">' + escapeHtml(brief[state.lang]) + '</p>' : '')
            + mdFiles.map(function (file) {
              return '<section data-guideline-doc><div class="guideline-md-file-name">' + escapeHtml(file.name) + '</div>'
                + renderMarkdown(file.content) + '</section>';
            }).join('');
          body.addEventListener('click', scrollToGuidelineHeading);
        } else {
          body.innerHTML = '<ul>' + files.map(function (file) { return '<li>' + escapeHtml(file.name) + '</li>'; }).join('') + '</ul>';
        }
      }
      modal.classList.add('show');
      if (window.LabelSuiteModalFocus) {
        /* No user click triggers this modal (shown automatically on first
           visit), so focus returns to the workspace root landmark on close
           rather than to a trigger element. */
        /* 閘門忽略 Esc（#423, design-gaps G-46）：規格 §指引閘門 第 3 條「按確認按鈕才開始」，
           所以 onClose 是空函式，modal-focus.js 收到 Esc 只取消預設動作、不關彈窗。
           不想確認的人走「返回標記清單」離開。 */
        window.LabelSuiteModalFocus.open(modal, {
          trigger: document.getElementById('wsRoot'),
          onClose: function () {}
        });
        /* 初始焦點放在確認鈕（維護者裁定 2026-11-18，#423）：modal-focus.js 預設聚焦第一個
           可聚焦元素，也就是左邊的返回鈕，這裡改回主要動作。 */
        confirmBtn.focus();
      }
    } else {
      modal.classList.remove('show');
      if (body) body.textContent = '';
    }
    confirmBtn.addEventListener('click', function () {
      /* 沒有 key 就不寫：這個回合沒釘版本（或認不出是誰）時記不得，
         下次照樣顯示，而不是寫出一個叫 "null" 的鍵。 */
      if (storageKey) {
        try {
          window.localStorage.setItem(storageKey, '1');
        } catch (e) {
          /* ignore quota/serialization errors in the prototype */
        }
      }
      hideGuidelineModal();
    });
    if (backBtn) {
      /* 不寫確認紀錄：沒確認就離開，下次進來照樣顯示閘門。 */
      backBtn.addEventListener('click', function () {
        window.location.href = buildListReturnUrl();
      });
    }
  }

  /* ── Language toggle (spec 015 v2.2.0): the workspace no longer renders
     its own task-title card / in-card toggle -- language switching binds to
     the shared sidebar's lang-toggle buttons, same as every other page.
     Reuses the SAME localStorage key the shared sidebar already writes
     (pages/shared/sidebar.js LANG_STORAGE_KEY) so a language choice made
     anywhere in the app is honored on the next workspace load. */
  var LANG_STORAGE_KEY = 'labelsuite.lang';
  function readStoredLang() {
    try {
      var value = window.localStorage.getItem(LANG_STORAGE_KEY);
      return value === 'en' ? 'en' : 'zh';
    } catch (e) {
      return 'zh';
    }
  }
  function persistLang(lang) {
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch (e) {
      /* ignore quota/serialization errors in the prototype */
    }
  }
  function applyDocumentLang() {
    document.documentElement.lang = state.lang === 'zh' ? 'zh-TW' : 'en';
  }
  function applyStaticI18nText() {
    setText('sampleListTitle', t('sampleListTitle'));
    var submitBtn = document.getElementById('wsSubmitBtn');
    var reviewSubmitBtn = document.getElementById('wsReviewSubmitBtn');
    if (currentRole === 'reviewer') {
      if (reviewSubmitBtn) setText('wsReviewSubmitLabel', t('reviewSubmitLabel'));
      setText('wsArbitrationSubmitLabel', t('arbitrationSubmitLabel'));
    } else if (submitBtn) {
      setText('wsSubmitLabel', t('submitLabel'));
      setText('wsSaveLabel', t('saveLabel'));
    }
    setText('wsPrevBtnLabel', t('wsPrevBtnLabel'));
    setText('wsNextBtnLabel', t('wsNextBtnLabel'));
    setText('wsTabGuidelineLabel', t('wsTabGuideline'));
    setText('wsTabHistoryLabel', t('wsTabHistory'));
    setText('wsGuidelineModalTitleText', t('guidelineModalTitle'));
    setText('wsGuidelineModalConfirm', t('guidelineModalConfirm'));
    setText('wsGuidelineModalBack', t('guidelineModalBack'));
    setText('guidelineSummaryTitle', t('guidelineSummaryTitle'));
    setText('wsGuidelineImageModalTitleText', t('guidelineSummaryTitle'));
    setText('wsMobileDrawerTitle', t('mobileDrawerTitle'));
    labelGuidelineCollapse();
    var closeBtn = document.getElementById('wsGuidelineImageModalClose');
    if (closeBtn) closeBtn.setAttribute('aria-label', t('guidelineImageModalCloseAria'));
    var pdfCloseBtn = document.getElementById('wsGuidelinePdfModalClose');
    if (pdfCloseBtn) pdfCloseBtn.setAttribute('aria-label', t('guidelinePdfModalCloseAria'));
    var mdCloseBtn = document.getElementById('wsGuidelineMdModalClose');
    if (mdCloseBtn) mdCloseBtn.setAttribute('aria-label', t('guidelineMdModalCloseAria'));
    setText('wsReviewFlowDrawerTitle', t('flowDrawerTitle'));
    var flowCloseBtn = document.getElementById('wsReviewFlowDrawerClose');
    if (flowCloseBtn) flowCloseBtn.setAttribute('aria-label', t('flowDrawerCloseAria'));
    var taskName = currentProfile ? currentProfile.nameZh : '';
    setText('guidelineSummaryText', taskName);
    setText('wsMobileGuidelineSummaryText', taskName);
    if (currentProfile) renderTaskBrief();
    ['langLabel', 'mobileLangLabel'].forEach(function (id) {
      var langLabel = document.getElementById(id);
      if (langLabel) langLabel.textContent = state.lang === 'zh' ? 'ZH' : 'EN';
    });
  }
  function setupLangToggle() {
    ['langToggle', 'mobileLangToggle'].forEach(function (id) {
      var toggle = document.getElementById(id);
      if (!toggle) return;
      toggle.addEventListener('click', function () {
        state.lang = state.lang === 'zh' ? 'en' : 'zh';
        persistLang(state.lang);
        /* 側欄有自己的一批標籤（L0 導覽、系統管理子選單、快捷鍵說明、角色標示），
           只有 applyGlobalLanguage 會重新解析它們。這一頁原本沒有呼叫它，所以切成
           英文之後側欄仍是中文——FR-018C1 禁止的中英混用。
           兩邊的 LANG_STORAGE_KEY 都是 'labelsuite.lang'，persistLang 重複寫同一個值。 */
        if (window.LabelSuiteSharedSidebar) {
          window.LabelSuiteSharedSidebar.applyGlobalLanguage(state.lang);
        }
        applyDocumentLang();
        applyStaticI18nText();
        /* file-action labels (新分頁/預覽) are i18n text rendered into the
           list items, so the list must re-render on language switch; this
           is not a sample switch, so AC-5.1/5.2 persistence is unaffected */
        renderGuidelinePanel();
        renderWorkspace();
        if (toastText) document.getElementById('toastMsg').firstChild.nodeValue = toastText(); /* 下方可能還有追蹤碼那一行 */
      });
    });
  }

  /* ── boot ─────────────────────────────────────────────────────────── */
  function boot() {
    var params = new URLSearchParams(window.location.search);
    var taskId = params.get('task_id');
    var sampleId = params.get('sample_id');
    /* FR-006: missing/unsupported role or run_type fall back to the
       defaults (annotator / dry_run) -- same normalization annotation-list's
       parseContext() applies, so both pages resolve an identical context. */
    currentRole =
      params.get('role') === 'reviewer'
        ? 'reviewer'
        : params.get('role') === 'project_leader'
          ? 'project_leader'
          : 'annotator';
    document.getElementById('wsRoot').dataset.role = currentRole;
    currentRunType = params.get('run_type') === 'official_run' ? 'official_run' : 'dry_run';
    currentIdentity = window.LabelSuiteAnnotationWorkspaceData.resolveIdentity(params);

    currentProfile = window.LabelSuiteAnnotationWorkspaceData.resolveTaskProfile(taskId);
    if (!currentProfile) {
      window.location.href = 'annotation-list.html' + window.location.search;
      return;
    }
    /* 網址沒帶要處理的那一筆：不載入作業區（規格 04-02 §進不來的時候：導回清單 第 3 條）。
       專案負責人進不了標記清單，回到他的最終例外池。 */
    if (!sampleId) {
      window.location.href = currentRole === 'project_leader' ? buildExceptionPoolUrl(taskId) : buildListReturnUrl();
      return;
    }
    /* 自己還沒送出這一筆的標記：待審、爭議中與已定稿的單位都一樣開不了，先於其他判斷（第 10 條）。 */
    if (isOwnAnnotationPending(sampleId)) {
      window.location.href = buildOwnAnnotationFirstUrl();
      return;
    }
    currentProfile = window.LabelSuiteWorkspaceDemo.applySimState(window.LabelSuiteWorkspaceDemo.withTaskBrief(currentProfile), {
      role: currentRole, runType: currentRunType, identity: currentIdentity,
    });

    state.lang = readStoredLang();
    applyDocumentLang();
    applyStaticI18nText();
    /* Bound once for the page's lifetime; selectSample() below only resets
       the accumulator, it does not rebind. */
    bindLeadTimerSignals();

    var submitBtn = document.getElementById('wsSubmitBtn');
    var saveBtn = document.getElementById('wsSaveBtn');
    var reviewSubmitBtn = document.getElementById('wsReviewSubmitBtn');
    if (currentRole === 'reviewer') {
      if (submitBtn) submitBtn.classList.add('hidden');
      if (saveBtn) saveBtn.classList.add('hidden');
      if (reviewSubmitBtn) {
        reviewSubmitBtn.classList.remove('hidden');
        reviewSubmitBtn.addEventListener('click', handleReviewSubmit);
      }
      var arbitrationSubmitBtn = document.getElementById('wsArbitrationSubmitBtn');
      if (arbitrationSubmitBtn) arbitrationSubmitBtn.addEventListener('click', handleArbitrationSubmit);
      setupReviewShortcuts();
    } else if (currentRole === 'project_leader') {
      /* The exception pool screen resolves items via its own in-card
         confirm controls (see renderExceptionPoolScreen); the shared
         submit/save buttons have no role here. */
      if (submitBtn) submitBtn.classList.add('hidden');
      if (saveBtn) saveBtn.classList.add('hidden');
    } else {
      if (submitBtn) submitBtn.addEventListener('click', handleSubmit);
      if (saveBtn) saveBtn.addEventListener('click', handleSave);
    }
    setupActionShortcuts();

    seedEngineState(currentProfile);
    selectSample(sampleId);
    if (currentProfile.afterLoad && currentProfile.afterLoad(currentSampleId, collectAnswerPayload()) === true) selectSample(sampleId);
    renderGuidelinePanel();
    setupGuidelineImageModal();
    setupGuidelinePdfModal();
    setupGuidelineMdModal();
    setupReviewFlowDrawer();
    setupGuidelineCollapse();
    setupGuidelineTabs();
    setupSampleNav();
    setupSampleListKeys();
    setupMobileDrawer();
    if (!openGuidelineSectionFromHash()) setupGuidelineModal();
    setupLangToggle();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
