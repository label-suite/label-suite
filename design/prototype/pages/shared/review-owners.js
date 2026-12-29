/* review-owners.js
 * 一個回合裡，每一個審核單位歸哪一位審核員（規格 04-02 §審核指派；#1499、#1508），以及爭議中的單位誰可以裁定
 * （規格 04-01 §每列的動作：編輯或仲裁 第 27 條、03-03 §負責人裁定 第 1、2 條；#1513）。
 *
 * 成員管理、成員進度表、標記清單、標記工作區與儀表板的「快速審核」都用這一份。平台會存下每一次指派，原型沒有，
 * 所以照時間把發生過的事重演一遍：標記員第一次送出、審核員第一次送出審核、審核員離開或回來。
 * 每一次只動該動的單位，其他人手上的都不變（第 1 條）。只算歸屬，不讀儲存、不碰畫面。
 */
(function () {
  'use strict';

  /* 審核員清單裡，現在還在的人：最後一筆異動是離開的不算。 */
  function stillIn(roster, moves) {
    var isOut = {};
    (moves || []).forEach(function (move) { isOut[move.id] = move.out; });
    return roster.filter(function (id) { return !isOut[id]; });
  }

  /* 只有當時已經有的回合要重演；之後才開始的回合，一開始就照現在的名單。 */
  function movesOf(moves, cycle, stageId) {
    return (moves || []).filter(function (move) {
      return move.cycle === cycle && move.runs.indexOf(stageId) !== -1;
    });
  }

  function byText(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

  /* `units` 每一個是 { sampleId, annotatorId, arrivedAt, reviewer, reviewedAt }：標記員第一次送出的時間（空字串是一開始
     就有）、審的人與他第一次送出審核的時間。`moves` 是審核員的異動 { id, out, at, roster, order, arbiterIds }，
     後三個是異動之前的狀態：可以分派的人、審核設定那份清單的順序、仲裁者。`activeIds` 與 `arbiterIds` 是現在的。
     回傳和 `units` 一樣長的清單：審過的是審的那個人，其餘是現在歸誰，沒有人接手是空字串。 */
  function trace(input) {
    var units = input.units;
    var isTrial = input.runType === 'dry_run';
    var moves = (input.moves || []).slice().sort(function (a, b) { return byText(a.at || '', b.at || ''); });
    var first = moves[0];
    var present = (first ? first.roster : input.activeIds).slice();
    var order = ((first && first.order) || present).slice();
    var arbiterIds = (first && first.arbiterIds) || input.arbiterIds;
    var ownerOf = units.map(function () { return ''; });
    var stateOf = units.map(function () { return 'absent'; }); /* absent、waiting、reviewed */

    /* 試標一筆資料一起指派，正式標記一個單位一個（第 5 條）。 */
    function groupOf(i) { return isTrial ? units[i].sampleId : i; }
    function inGroup(group, state) {
      return units.reduce(function (found, unit, i) {
        return groupOf(i) === group && stateOf[i] === state ? found.concat(i) : found;
      }, []);
    }
    var lastReviewer = {}; /* 最後一位送出這一筆審核的人 */

    /* 可以分派的人：還在的審核員，扣掉仲裁者，照審核設定那份清單的順序（第 2～4 條）。 */
    function takers() {
      return order.filter(function (id) { return present.indexOf(id) !== -1 && arbiterIds.indexOf(id) === -1; });
    }
    /* 手上待審幾個單位（試標是幾筆）；他已經審過其中一部分的那一筆黏住他了，不算（第 3 條）。 */
    function loadOf(id) {
      var groups = {};
      units.forEach(function (unit, i) {
        if (stateOf[i] === 'waiting' && ownerOf[i] === id) groups[groupOf(i)] = true;
      });
      return Object.keys(groups).filter(function (group) {
        return !units.some(function (unit, i) {
          return String(groupOf(i)) === group && stateOf[i] === 'reviewed' && ownerOf[i] === id;
        });
      }).length;
    }
    /* 同一筆先給手上還有它待審的人，再來是最後一位審過它的人，再來是手上待審最少的人；都要還可以分派。
       一樣多時照清單由上到下，沒有人可以分派就先留著（第 3、8、10 條）。 */
    function give(list) {
      var able = takers();
      var group = groupOf(list[0]);
      var holder = inGroup(group, 'waiting').map(function (i) { return ownerOf[i]; }).filter(Boolean)[0];
      var known = [holder, lastReviewer[group]].filter(function (id) { return able.indexOf(id) !== -1; })[0];
      var taker = known || able.reduce(function (best, id) {
        return best && loadOf(best) <= loadOf(id) ? best : id;
      }, '');
      list.forEach(function (i) { ownerOf[i] = taker; });
    }

    function arrive(i) {
      stateOf[i] = 'waiting';
      give([i]);
    }
    /* 審過就黏住那個人（第 9 條）；試標的一筆第一次有人審，其他單位也跟著他（第 10 條）。 */
    function review(i) {
      var group = groupOf(i);
      stateOf[i] = 'reviewed';
      ownerOf[i] = units[i].reviewer;
      if (!lastReviewer[group] && present.indexOf(units[i].reviewer) !== -1) {
        inGroup(group, 'waiting').forEach(function (other) { ownerOf[other] = units[i].reviewer; });
      }
      lastReviewer[group] = units[i].reviewer;
    }

    var sorted = units.map(function (unit, i) { return i; }).sort(function (a, b) {
      return units[a].sampleId.localeCompare(units[b].sampleId) || units[a].annotatorId.localeCompare(units[b].annotatorId);
    });
    function handOver(isTheirs) {
      var list = sorted.filter(function (i) { return stateOf[i] === 'waiting' && isTheirs(ownerOf[i]); });
      list.forEach(function (i) { ownerOf[i] = ''; });
      var groups = [];
      list.forEach(function (i) { if (groups.indexOf(groupOf(i)) === -1) groups.push(groupOf(i)); });
      groups.forEach(function (group) { give(list.filter(function (i) { return groupOf(i) === group; })); });
    }
    /* 離開：手上待審的一筆一筆交出去，已經送出審核的不動（第 7、9 條）。 */
    function leave(id) {
      present = present.filter(function (other) { return other !== id; });
      handOver(function (owner) { return owner === id; });
    }
    /* 回來或新加入：只接還沒有人接手的，新的人排在清單最後（第 14 條）。 */
    function join(id) {
      if (order.indexOf(id) === -1) order.push(id);
      if (present.indexOf(id) === -1) present.push(id);
      handOver(function (owner) { return !owner; });
    }

    /* 照時間重演；同一個時間先送出、再審、再異動。審核的時間不會比送出早。 */
    var events = [];
    sorted.forEach(function (i, place) {
      var arrivedAt = String(units[i].arrivedAt || '');
      var reviewedAt = String(units[i].reviewedAt || '');
      events.push({ at: arrivedAt, kind: 0, place: place, run: function () { arrive(i); } });
      if (units[i].reviewer) {
        events.push({ at: reviewedAt > arrivedAt ? reviewedAt : arrivedAt, kind: 1, place: place, run: function () { review(i); } });
      }
    });
    moves.forEach(function (move, place) {
      events.push({ at: String(move.at || ''), kind: 2, place: place, run: function () {
        arbiterIds = move.arbiterIds || input.arbiterIds;
        (move.out ? leave : join)(move.id);
      } });
    });
    events.sort(function (a, b) { return byText(a.at, b.at) || a.kind - b.kind || a.place - b.place; });
    events.forEach(function (event) { event.run(); });

    /* 沒有記下來的異動（例如從審核設定改的名單），最後對齊現在的樣子。 */
    arbiterIds = input.arbiterIds;
    present.concat(ownerOf.filter(function (id, i) { return id && stateOf[i] === 'waiting'; })).forEach(function (id) {
      if (input.activeIds.indexOf(id) === -1) leave(id);
    });
    input.activeIds.forEach(function (id) { if (present.indexOf(id) === -1) join(id); });
    return ownerOf;
  }

  /* 同一個帳號：移除之後重新加入的人在原型裡是 `<代碼>_2`、`<代碼>_3`。 */
  function accountOf(id) { return String(id).replace(/_([2-9]|[1-9]\d+)$/, ''); }

  /* 誰可以裁定一個爭議中的單位。啟用中的仲裁者，扣掉標記過它的與審過它的（都看帳號）；一個都不剩時是專案負責人。
     `annotatorIdOf` 是仲裁者同時也是標記員時，他的標記員代碼。`leaderReason` 是空字串、`no_arbiter`（沒有啟用中的
     仲裁者）或 `all_involved`（啟用中的都標記過或審過）。 */
  function whoRules(input) {
    var able = input.activeArbiterIds.filter(function (id) {
      return (input.annotatorIdOf || {})[accountOf(id)] !== input.annotatorId &&
        !input.reviewedBy.some(function (other) { return accountOf(other) === accountOf(id); });
    });
    return { arbiterIds: able, leaderReason: able.length ? '' : input.activeArbiterIds.length ? 'all_involved' : 'no_arbiter' };
  }

  window.LabelSuiteReviewOwners = { accountOf: accountOf, whoRules: whoRules, trace: trace, stillIn: stillIn, movesOf: movesOf };
})();
