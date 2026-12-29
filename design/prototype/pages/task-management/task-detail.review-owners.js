/* task-detail.review-owners.js
 * 一個回合裡，每一個還沒審的單位現在歸哪一位審核員（規格 04-02 §審核指派；#1258 D10、#1499）。
 *
 * 一開始用三頁共用的派法（annotation-workspace.data.js 的 getReviewAssignments()），之後照順序重演
 * 審核員的異動：離開的人手上待審的交給別人，回來或新加入的人只接還沒有人接手的，其他人手上的都不動。
 * 只算歸屬，不碰畫面。必須在 annotation-workspace.data.js 之後載入。
 */
(function () {
  'use strict';

  /* `units` 每一個是 { sampleId, annotatorId, reviewer, reviewedAt }，沒有審過的 `reviewer` 是空的。
     `roster` 是派的時候的審核員清單（照審核設定的順序），`moves` 是之後的異動 { id, out, arbiterIds }，
     仲裁者用每一筆當時的那份；`activeIds` 與 `arbiterIds` 是現在的。
     回傳和 `units` 一樣長的清單：審過的是審的那個人，其餘是現在歸誰，沒有人接手是空字串。 */
  function trace(input) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var isTrial = input.runType === 'dry_run';
    /* 試標一筆資料一起指派，正式標記一個單位一個（第 5 條）。 */
    function groupOf(unit) { return isTrial ? unit.sampleId : unit.sampleId + '\u0000' + unit.annotatorId; }

    /* 試標的一筆只要有人審過，其他單位都跟著最後一位送出這一筆審核的人（第 9、10 條）。 */
    var stuckTo = {}, stuckAt = {};
    input.units.forEach(function (unit) {
      var group = groupOf(unit);
      if (!unit.reviewer || (stuckTo[group] && stuckAt[group] >= String(unit.reviewedAt || ''))) return;
      stuckTo[group] = unit.reviewer;
      stuckAt[group] = String(unit.reviewedAt || '');
    });

    var moves = input.moves || [];
    var arbiterIds = (moves[0] && moves[0].arbiterIds) || input.arbiterIds;
    var present = input.roster.slice();
    var order = input.roster.slice();
    function takers() {
      return data.reviewAssignmentRoster(order.filter(function (id) { return present.indexOf(id) !== -1; }), arbiterIds);
    }

    var sticky = {};
    input.units.forEach(function (unit) {
      if (stuckTo[groupOf(unit)]) sticky[unit.sampleId + '\u0000' + unit.annotatorId] = stuckTo[groupOf(unit)];
    });
    var ownerOf = {}; /* 還有待審單位的那幾組現在歸誰 */
    var groups = [];
    input.units.forEach(function (unit) {
      var group = groupOf(unit);
      if (!unit.reviewer && ownerOf[group] === undefined) { ownerOf[group] = ''; groups.push(group); }
    });
    data.getReviewAssignments(input.runType, input.units.map(function (unit) {
      return { sample_id: unit.sampleId, annotator_id: unit.annotatorId };
    }), takers(), sticky).forEach(function (dealt) {
      var group = groupOf({ sampleId: dealt.sample_id, annotatorId: dealt.annotator_id });
      if (ownerOf[group] !== undefined) ownerOf[group] = dealt.reviewer_id;
    });
    groups.sort(function (a, b) { return a.localeCompare(b); });

    /* 手上待審幾組；已經黏住他的不算（第 3 條）。 */
    function loadOf(id) {
      return groups.filter(function (group) { return ownerOf[group] === id && stuckTo[group] !== id; }).length;
    }
    /* 先給審過這一筆、而且還可以分派的人，再來給手上待審最少的人，一樣多時照清單由上到下（第 3、10 條）。 */
    function give(group) {
      var able = takers();
      ownerOf[group] = able.indexOf(stuckTo[group]) !== -1 ? stuckTo[group] : able.reduce(function (best, id) {
        return best && loadOf(best) <= loadOf(id) ? best : id;
      }, '');
    }
    /* 離開：他手上待審的一組一組交出去，已經送出審核的不動（第 7、9 條）；沒有人可以分派就先留著（第 8 條）。 */
    function leave(id) {
      present = present.filter(function (other) { return other !== id; });
      var left = groups.filter(function (group) { return ownerOf[group] === id; });
      left.forEach(function (group) { ownerOf[group] = ''; });
      left.forEach(give);
    }
    /* 回來或新加入：只接還沒有人接手的，新的人排在清單最後（第 14 條）。 */
    function join(id) {
      if (order.indexOf(id) === -1) order.push(id);
      if (present.indexOf(id) === -1) present.push(id);
      groups.filter(function (group) { return !ownerOf[group]; }).forEach(give);
    }

    moves.forEach(function (move) {
      arbiterIds = move.arbiterIds || input.arbiterIds;
      (move.out ? leave : join)(move.id);
    });
    arbiterIds = input.arbiterIds;
    /* 沒有記下來的異動（例如從審核設定改的名單），最後對齊現在的樣子。 */
    present.concat(Object.keys(ownerOf).map(function (group) { return ownerOf[group]; })).forEach(function (id) {
      if (id && input.activeIds.indexOf(id) === -1) leave(id);
    });
    input.activeIds.forEach(function (id) { if (present.indexOf(id) === -1) join(id); });

    return input.units.map(function (unit) { return unit.reviewer || ownerOf[groupOf(unit)]; });
  }

  window.LabelSuiteReviewOwners = { trace: trace };
})();
