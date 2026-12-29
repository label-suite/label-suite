/* own-annotation.js
 * 審核員自己也被指派標記同一筆、還沒送出時，那一筆的審核單位先不能看、不能審
 * （規格 04-01 §自己還沒送出標記的那幾筆 第 89～94 條，04-02 §進不來的時候：導回清單 第 10、11 條）。
 *
 * 標記清單、標記工作區與任務詳情（規格 03-03 Q102、Q103）共用這一份判定與字面。annotation-workspace.data.js 也給凍結的新增任務頁用，
 * 所以規則不寫在那裡：這支檔案載入後，換掉它對外的兩個「可處理的單位」函式。
 * 必須在 annotation-workspace.data.js 之後載入。
 *
 * PROTOTYPE-ONLY：示範資料沒有「審核員也是標記員」的指派，由網址的 `sim_own_pending` 給，
 * 說明在 docs/prototype/navigation.mdx §模擬旗標。不帶這個參數時，兩頁的畫面都不變。
 */
(function (global) {
  'use strict';

  var data = global.LabelSuiteAnnotationWorkspaceData;
  var DEMO_PARAM = 'sim_own_pending';
  var assignedToSelf = (new URLSearchParams(global.location.search).get(DEMO_PARAM) || '').split(',').filter(Boolean);

  var LABELS = {
    zh: { submitFirst: '先送出自己的標記，才能審核這一筆', hidden: '送出後顯示' },
    en: { submitFirst: 'Submit your own annotation before reviewing this item', hidden: 'Shown after you submit' },
  };
  function labels(lang) { return LABELS[lang] || LABELS.zh; }

  function isAssigned(sampleId) { return assignedToSelf.indexOf(String(sampleId)) >= 0; }

  /* 只存草稿也算還沒送出；送出之後就照常。 */
  function isPending(taskId, runType, sampleId, viewerId) {
    return isAssigned(sampleId) &&
      !data.isSampleSubmitted(taskId, 'annotator', runType, sampleId, { annotatorId: viewerId });
  }

  var listEveryActionableUnit = data.listActionableReviewUnits;
  data.listActionableReviewUnits = function (taskId, runType, reviewerId) {
    return listEveryActionableUnit(taskId, runType, reviewerId).filter(function (entry) {
      return !isPending(taskId, runType, entry.unit.sampleId, reviewerId);
    });
  };
  data.findNextActionableReviewUnit = function (taskId, runType, reviewerId) {
    return data.listActionableReviewUnits(taskId, runType, reviewerId).reduce(function (best, entry) {
      return best === null || entry.rank < best.rank ? entry : best;
    }, null)?.unit || null;
  };

  /* 沒有可處理的單位時要寫的字，清單與定稿卡共讀：只剩自己還沒送出的那幾筆時，換成那一句、沒有標題。 */
  function noActionableLabels(taskId, runType, reviewerId, lang) {
    var onlyOwnLeft = data.listActionableReviewUnits(taskId, runType, reviewerId).length === 0 &&
      listEveryActionableUnit(taskId, runType, reviewerId).length > 0;
    if (onlyOwnLeft) return { title: '', message: labels(lang).submitFirst };
    return data.NO_ACTIONABLE_REVIEW_LABELS[lang] || data.NO_ACTIONABLE_REVIEW_LABELS.zh;
  }

  /* 兩頁之間的網址都帶著示範參數，指派才不會換頁就不見。 */
  function demoQuery() {
    var arbiter = new URLSearchParams(global.location.search).get('sim_arbiter_annotated');
    return (assignedToSelf.length ? '&' + DEMO_PARAM + '=' + encodeURIComponent(assignedToSelf.join(',')) : '') +
      (arbiter ? '&sim_arbiter_annotated=' + encodeURIComponent(arbiter) : '');
  }
  /* `sim_own_pending=later`：開著的那一筆，按下送出的時候才剛指派給他自己標（04-02-S388）。 */
  function assignOpenSampleIfLater(sampleId) {
    if (assignedToSelf[0] === 'later') assignedToSelf = [String(sampleId)];
  }

  global.LabelSuiteOwnAnnotation = {
    labels: labels,
    isAssigned: isAssigned,
    isPending: isPending,
    noActionableLabels: noActionableLabels,
    demoQuery: demoQuery,
    assignOpenSampleIfLater: assignOpenSampleIfLater,
  };
})(window);
