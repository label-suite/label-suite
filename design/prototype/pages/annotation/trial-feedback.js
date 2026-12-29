/* trial-feedback.js
 * 標記清單的試標歷史回饋（規格 04-01 §試標歷史回饋、§什麼時候才能揭露，Q51、Q52、Q55）：把一筆的審核、
 * 仲裁與例外處置，整理成逐輸出類型的「我的答案 → 定案結果」、定案的人與理由。只整理資料，畫面在 annotation-list.html。
 *
 * 哪一輪哪一回合可以揭露，仍由 annotation-workspace.data.js 的 getDryRunFeedback() 判斷。那支檔案也給凍結的新增任務頁用，
 * 所以這裡的規則不寫在那裡。必須在它之後載入。
 *
 * PROTOTYPE-ONLY：網址的 `sim_feedback` 換成一組示範資料，只在這一頁的記憶體裡；說明在
 * docs/prototype/navigation.mdx §模擬旗標。不帶參數時讀種子資料。
 */
(function (global) {
  'use strict';

  var data = global.LabelSuiteAnnotationWorkspaceData;
  var demo = new URLSearchParams(global.location.search).get('sim_feedback') || '';
  var demoUnits = null;

  /* 示範帳號的姓名，和任務詳情的成員清單相同；刪除的帳號寫短碼（規格 04-02 §審核員視角的左欄 第 17 條）。 */
  var NAMES = {
    reviewer_wang: '王小明', reviewer_li: '李大華', reviewer_chen: '陳美玲', reviewer_lin: '林佳蓉',
    'mandy@labelsuite.io': 'Iris Tsai',
  };
  function personName(id, lang) {
    if (id.charAt(0) === '#') return (lang === 'en' ? 'Deleted user ' : '已刪除的使用者 ') + id;
    return NAMES[id] || id;
  }

  /* 審核員和標記員不同的地方，一項一個爭議項；「無法裁決」與沒有改動的「修正」是整個輸出類型一項。 */
  function disputeItems(outKey, unit, mine) {
    var decision = (unit.reviewer.answers.decisions || {})[outKey];
    if (decision === 'bypass') return [outKey];
    var keys = data.compareOutputAnswer(outKey, mine, data.convertSubmissionAnswer(outKey, unit.reviewer.answers))
      .diffs.map(function (diff) { return diff.key; });
    return keys.length || decision !== 'modify' ? keys : [outKey];
  }

  /* 把一個爭議項的定案值放回答案。`value` 是 null 時，那一項從答案拿掉。 */
  function applyItem(outKey, answer, key, value) {
    if (key === outKey) return value;
    if (outKey === 'multi_dim') {
      var dims = Object.assign({}, answer);
      if (value == null) delete dims[key]; else dims[key] = value;
      return dims;
    }
    return answer.filter(function (item) { return data.itemMergeKey(outKey, item) !== key; })
      .concat(value == null ? [] : [value]);
  }

  /* 一種輸出類型的一段。還有爭議項沒定案就回傳 null。 */
  function describeOutput(outKey, unit) {
    var mine = data.convertSubmissionAnswer(outKey, unit.annotator);
    var finalized = mine;
    var excluded = 0;
    var undecidable = false;
    var deciders = [];
    var keys = disputeItems(outKey, unit, mine);
    var settled = keys.every(function (key) {
      var item = { outKey: outKey, key: key };
      var pool = data.exceptionPoolRecordFor(unit.pool, item);
      var ruling = unit.arbitration[outKey + '::' + key];
      if (pool && pool.action === 'exclude_from_dataset') {
        excluded += 1;
        deciders.push({ action: 'excluded', actorId: pool.resolver_id, reason: pool.reason });
      } else if (pool) {
        finalized = applyItem(outKey, finalized, key, pool.finalized_value);
        deciders.push({ action: 'exception_resolved', actorId: pool.resolver_id, reason: pool.reason });
      } else if (ruling && ruling.finalized_by) {
        finalized = applyItem(outKey, finalized, key, ruling.finalized_value);
        undecidable = key === outKey && ruling.finalized_value == null;
        var vote = ruling.votes.filter(function (v) { return v.arbiter_id === ruling.finalized_by; })[0];
        deciders.push({ action: 'adjudicated', actorId: ruling.finalized_by, reason: vote && vote.reason });
      }
      return !!pool || !!(ruling && ruling.finalized_by);
    });
    if (!settled) return null;
    var reviewer = { action: 'accepted', actorId: unit.reviewer.reviewerId, reason: (unit.reviewer.answers.reasons || {})[outKey] };
    if (!deciders.length) deciders = [reviewer];

    function once(list, keyOf) {
      var seen = {};
      return list.filter(function (entry) { return seen[keyOf(entry)] ? false : (seen[keyOf(entry)] = true); });
    }
    return {
      outKey: outKey,
      myAnswer: mine,
      finalizedAnswer: finalized,
      /* 排除的那一項沒有定案值，不算被修正（第 3 條）。 */
      modified: data.answerToken(outKey, mine) !== data.answerToken(outKey, finalized),
      excluded: excluded > 0,
      /* 整份答案就是被排除的那一項時，定案結果只寫「排除於資料集」。 */
      excludedWhole: excluded > 0 && keys[0] === outKey,
      undecidable: undecidable,
      deciders: once(deciders, function (d) { return d.action + ' ' + d.actorId; }),
      /* 審核員的在前，再來是定案的人；沒寫的不列。選「兩者皆非」的仲裁者沒有定案，不在 deciders 裡（Q52）。 */
      reasons: once([reviewer].concat(deciders).filter(function (d) { return (d.reason || '').trim(); }),
        function (d) { return d.actorId + ' ' + d.reason; }),
    };
  }

  /* 關係因為用到的實體不在最終答案裡而一起不列入，或跟著實體辨識變成「無法判定」（第 3 條，Q71）；
     照的是和工作區同一份結果。只列他自己標的關係。 */
  function applyLeftRelations(outputs, unit) {
    var relation = outputs.filter(function (output) { return output.outKey === 'relation_identification'; })[0];
    var entity = outputs.filter(function (output) { return output.outKey === 'entity_recognition'; })[0];
    if (!relation || !entity) return outputs;
    var result = data.settleUnit({
      outKeys: outputs.map(function (output) { return output.outKey; }),
      annotator: unit.annotator, reviewer: unit.reviewer.answers, arbitration: unit.arbitration, pool: unit.pool,
      items: outputs.reduce(function (all, output) {
        return all.concat(disputeItems(output.outKey, unit, output.myAnswer).map(function (key) { return { outKey: output.outKey, key: key }; }));
      }, []),
    });
    if (result.followsEntities) {
      Object.assign(relation, { undecidable: true, modified: true, followsEntities: true, deciders: entity.deciders, reasons: entity.reasons });
      return outputs;
    }
    var mine = relation.myAnswer.map(function (triple) { return data.itemMergeKey('relation_identification', triple); });
    relation.finalizedAnswer = result.answers.relation_identification;
    relation.leftOut = result.leftOut.filter(function (triple) {
      return mine.indexOf(data.itemMergeKey('relation_identification', triple)) !== -1;
    });
    if (relation.leftOut.length) relation.modified = true;
    return outputs;
  }

  function storedUnits(taskId, identity) {
    return data.getDryRunFeedback(taskId, 'dry_run', identity).map(function (row) {
      var reviews = data.readReviewerSubmissions(taskId, 'dry_run', row.sampleId, identity);
      var ownerId = data.getStickyReviewerId(taskId, 'dry_run', row.sampleId, identity);
      return {
        sampleId: row.sampleId, cycle: row.cycle, round: row.round,
        annotator: data.getSubmission(taskId, 'annotator', 'dry_run', row.sampleId, identity),
        reviewer: reviews.filter(function (review) { return review.reviewerId === ownerId; })[0] || reviews[0],
        arbitration: data.getArbitrationState(taskId, 'dry_run', row.sampleId, identity),
        pool: data.getExceptionPool(taskId, 'dry_run', row.sampleId, identity),
      };
    }).filter(function (unit) { return unit.annotator && unit.reviewer; });
  }

  /* 舊一輪的一筆，這次又分給他，而且還不能看（第 98 條）：試標等新的那一回合結束，正式標記等那一筆定稿。
     原型的清單沒有分人，所以目前這一份清單裡有它就算又分給他。 */
  function isRetake(profile, unit, identity) {
    if (unit.cycle >= data.getCurrentTrialCycle(profile.id)) return false;
    var runType = { dry_run_in_progress: 'dry_run', official_run_in_progress: 'official_run' }[profile.status];
    if (!runType || !data.listRunItems(profile.id, runType).some(function (item) { return item.sampleId === unit.sampleId; })) return false;
    return runType === 'dry_run' || data.getReviewUnitStatus(
      profile.id, runType, unit.sampleId, identity, profile.outputTypes) !== data.REVIEW_UNIT_STATUS.FINALIZED;
  }

  /* 由舊到新的回合：[{ cycle, round, modified, rows: [{ sampleId, position, record, hidden } 或再加 outputs] }]。
     收起來的那一筆只有編號與摘要，答案、定案的人與理由都不在回傳的資料裡；筆數照算。 */
  function listRounds(profile, identity) {
    var trialRounds = (global.LabelSuiteTaskDetailData.profiles[profile.id] || {}).trialRounds || [];
    var rounds = {};
    (demoUnits || storedUnits(profile.id, identity)).forEach(function (unit) {
      var outputs = profile.outputTypes.map(function (outKey) { return describeOutput(outKey, unit); });
      if (outputs.indexOf(null) >= 0) return;
      applyLeftRelations(outputs, unit);
      var key = unit.cycle + ':' + unit.round;
      var group = rounds[key] = rounds[key] || { cycle: unit.cycle, round: unit.round, modified: 0, rows: [] };
      var ids = trialRounds.filter(function (entry) {
        return (Number(entry.cycle) || 1) === unit.cycle && Number(entry.round) === unit.round && Array.isArray(entry.sampleIds);
      }).map(function (entry) { return entry.sampleIds; })[0] || profile.datasetRecords.map(data.getRecordId);
      var row = {
        sampleId: unit.sampleId,
        /* 那一回合清單裡的第幾筆，樣本編號用列號時顯示它。 */
        position: ids.indexOf(unit.sampleId) + 1,
        record: profile.datasetRecords.filter(function (record, i) { return data.getRecordId(record, i) === unit.sampleId; })[0],
        hidden: isRetake(profile, unit, identity),
      };
      if (!row.hidden) row.outputs = outputs;
      if (outputs.some(function (output) { return output.modified; })) group.modified += 1;
      group.rows.push(row);
    });
    return Object.keys(rounds).map(function (key) { return rounds[key]; }).sort(function (a, b) {
      return a.cycle - b.cycle || a.round - b.round;
    });
  }

  /* ── PROTOTYPE-ONLY：sim_feedback ─────────────────────────────────── */
  function label(value, extra) {
    return Object.assign({ previewState: { single_label: { selected: value } } }, extra);
  }
  function single(sampleId, mine, review, reviewerId, decision, reason, rest) {
    return Object.assign({
      sampleId: sampleId, cycle: 1, round: 1, annotator: label(mine), pool: {}, arbitration: {},
      reviewer: { reviewerId: reviewerId, answers: label(review, { decisions: { single_label: decision }, reasons: { single_label: reason } }) },
    }, rest);
  }
  function ruled(outKey, key, by, choice, value, reason) {
    var ruling = { votes: [{ arbiter_id: by, choice: choice, reason: reason }] };
    if (choice !== 'reject') Object.assign(ruling, { finalized_by: by, finalized_value: value });
    var out = {};
    out[outKey + '::' + key] = ruling;
    return out;
  }
  function disposed(key, action, value, reason) {
    var out = {};
    out[key] = { resolver_id: data.DEFAULT_PROJECT_LEADER_ID, action: action, reason: reason };
    if (action !== 'exclude_from_dataset') out[key].finalized_value = value;
    return out;
  }

  /* 逐輸出類型、好幾個人定案、理由與引用的各種組合（04-01-S164、S171、S172、S185～S189、S218）。 */
  function peopleUnits(ids) {
    function multi(sampleId, mine, review, extra) {
      function answers(a, more) {
        return Object.assign({
          previewState: { single_label: { selected: a.label }, free_text: { text: a.text } }, previewEntities: a.entities || [],
        }, more);
      }
      return Object.assign({
        sampleId: sampleId, cycle: 1, round: 1, annotator: answers(mine), arbitration: {}, pool: {},
        reviewer: { reviewerId: review.by, answers: answers(review, { decisions: review.decisions, reasons: review.reasons || {} }) },
      }, extra);
    }
    var food = { text: '餐點', type: 'ASPECT', start: 0, end: 2 };
    var staff = { text: '服務生', type: 'ASPECT', start: 7, end: 10 };
    var staffAsPerson = { text: '服務生', type: 'PERSON', start: 7, end: 10 };
    return [
      multi(ids[0], { label: 'neutral', text: '整體不錯' }, {
        by: 'reviewer_li', label: 'positive', text: '整體不錯', decisions: { single_label: 'modify' },
        reasons: { single_label: '依 [[正向（positive）的判準]]，整段以稱讚收尾；另見 [[審核員專用的判準]]。' },
      }, { arbitration: ruled('single_label', 'single_label', 'reviewer_chen', 'adopt_b', 'positive', '同意審核員，見 [[難以判定時的處理]]。') }),
      multi(ids[1], { label: 'positive', text: '有好有壞' }, {
        by: 'reviewer_li', label: 'neutral', text: '有好有壞', decisions: { single_label: 'modify' },
        reasons: { single_label: '前後兩句的評價相反，應判讀為中立。' },
      }, { arbitration: ruled('single_label', 'single_label', 'reviewer_chen', 'adopt_b', 'neutral', '') }),
      multi(ids[2], { label: 'neutral', text: '環境嘈雜' }, {
        by: '#k3f9q2', label: 'negative', text: '太吵了', decisions: { single_label: 'modify', free_text: 'modify' },
        reasons: { single_label: '抱怨的語氣很明確。' },
      }, {
        arbitration: Object.assign(ruled('single_label', 'single_label', 'reviewer_chen', 'reject', null, '兩個答案都不合判準。'),
          ruled('free_text', 'free_text', 'reviewer_chen', 'reject', null, '')),
        pool: Object.assign(disposed('single_label', 'adopt_reviewer', 'negative', '和 [[負向（negative）的判準]] 相符，採用審核員答案。'),
          disposed('free_text', 'exclude_from_dataset', null, '')),
      }),
      multi(ids[3], { label: 'positive', text: '好吃', entities: [food, staff] }, {
        by: 'reviewer_lin', label: 'positive', text: '好吃', entities: [staffAsPerson], decisions: { entity_recognition: 'modify' },
        reasons: { entity_recognition: '「餐點」不是實體，「服務生」是人。' },
      }, (function () {
        var key = function (entity) { return data.itemMergeKey('entity_recognition', entity); };
        return {
          arbitration: Object.assign(ruled('entity_recognition', key(food), 'reviewer_chen', 'adopt_b', null, '同意刪掉「餐點」。'),
            ruled('entity_recognition', key(staff), 'reviewer_chen', 'reject', null, ''),
            ruled('entity_recognition', key(staffAsPerson), 'reviewer_chen', 'reject', null, '')),
          pool: Object.assign(disposed('entity_recognition::' + key(staff), 'adopt_reviewer', null, '「服務生」照審核員的類型。'),
            disposed('entity_recognition::' + key(staffAsPerson), 'adopt_reviewer', staffAsPerson, '「服務生」照審核員的類型。')),
        };
      })()),
      multi(ids[4], { label: 'negative', text: '不會再來' }, {
        by: 'reviewer_wang', label: 'neutral', text: '不會再來', decisions: { single_label: 'modify' }, reasons: {},
      }, { arbitration: ruled('single_label', 'single_label', 'reviewer_chen', 'adopt_a', 'negative', '') }),
    ];
  }

  /* 關係跟著實體離開（04-01-S172 的 (2)），與跟著變成「無法判定」。 */
  function relationUnits(ids) {
    var entities = [
      { text: '左心耳', type: 'BODY', start: 1, end: 4 }, { text: '心房', type: 'BODY', start: 7, end: 9 }, { text: '淤滯', type: 'DISE', start: 42, end: 44 },
    ];
    function relation(verb, object) {
      return { subj: '左心耳 (1,4)', rel: verb, obj: object.text + ' (' + object.start + ',' + object.end + ')', relType: null,
        subjStart: 1, subjEnd: 4, objStart: object.start, objEnd: object.end };
    }
    var triples = [relation('位於', entities[1]), relation('產生', entities[2])];
    var key = data.itemMergeKey('entity_recognition', entities[1]);
    function unit(sampleId, reviewed, decision, arbitration) {
      return {
        sampleId: sampleId, cycle: 1, round: 1, pool: {}, arbitration: arbitration,
        annotator: { previewState: {}, previewEntities: entities, previewTriples: triples },
        reviewer: { reviewerId: 'reviewer_li', answers: { previewState: {}, previewEntities: reviewed, previewTriples: triples,
          decisions: { entity_recognition: decision, relation_identification: 'approve' }, reasons: {} } },
      };
    }
    return [
      unit(ids[0], [entities[0], entities[2]], 'modify', ruled('entity_recognition', key, 'reviewer_chen', 'adopt_b', null, '')),
      unit(ids[1], entities, 'bypass', ruled('entity_recognition', 'entity_recognition', 'reviewer_chen', 'adopt_b', null, '看不出範圍。')),
    ];
  }

  function manyUnits(ids) {
    return ids.map(function (id, i) {
      return i % 9 === 4
        ? single(id, 'neutral', 'positive', 'reviewer_li', 'modify', '依 [[正向（positive）的判準]] 改為正向。',
          { arbitration: ruled('single_label', 'single_label', 'reviewer_chen', 'adopt_b', 'positive', '') })
        : single(id, 'positive', 'positive', 'reviewer_wang', 'approve', '');
    });
  }

  /* 只改這一頁記憶體裡的種子，不寫進 localStorage。 */
  function applyDemo(taskId, runType) {
    var detail = global.LabelSuiteTaskDetailData.profiles[taskId];
    var entry = global.LabelSuiteTaskListData.tasks.filter(function (task) { return task.id === taskId; })[0];
    if (!detail || !entry || ['people', 'many', 'retake', 'retake_done', 'rejoined', 'relation'].indexOf(demo) < 0) return;
    var ids = detail.datasetRecords.map(data.getRecordId);
    if (ids.length < 5) return;
    var official = runType === 'official_run';
    entry.outputTypes = ['single_label'];
    entry.status = official ? 'official_run_in_progress' : 'waiting_iaa_confirmation';
    if (demo === 'rejoined') { demoUnits = []; return; }
    if (demo === 'relation') {
      entry.outputTypes = ['entity_recognition', 'relation_identification'];
      demoUnits = relationUnits(ids);
      return;
    }
    if (demo === 'people') {
      entry.outputTypes = ['single_label', 'free_text', 'entity_recognition'];
      demoUnits = peopleUnits(ids);
      return;
    }
    if (demo === 'many') {
      /* R1 有 45 筆，已結束；R2 進行中，是原本那 5 筆。 */
      var older = Array.from({ length: 45 }, function (_, i) {
        return Object.assign({}, detail.datasetRecords[i % ids.length], { id: 'r1-' + String(i + 1).padStart(2, '0') });
      });
      detail.datasetRecords = detail.datasetRecords.concat(older);
      detail.trialRounds = [{ cycle: 1, round: 1, sampleIds: older.map(data.getRecordId) }, { cycle: 1, round: 2, sampleIds: official ? [] : ids }];
      detail.materializedRuns = { dry_run: { round: 2, total: ids.length } };
      if (!official) entry.status = 'dry_run_in_progress';
      demoUnits = manyUnits(older.map(data.getRecordId));
      return;
    }
    /* 第 1 輪 R1 的 5 筆已揭露、第 3 筆被修正；退回草稿之後，第 3 筆又分給他：試標在新的 R1，正式標記在剩餘那一份。 */
    var again = ids[2];
    detail.trialCycle = 2;
    detail.trialRounds = [
      { cycle: 1, round: 1 }, /* 不寫 sampleIds：listRunItems() 會把每一輪抽過的都從正式標記扣掉，第 10 條只扣這一輪的 */
      { cycle: 2, round: 1, sampleIds: official ? ids.filter(function (id) { return id !== again; }) : [again] },
    ];
    detail.materializedRuns = { dry_run: { round: 1, total: 1 } };
    if (demo === 'retake' && !official) entry.status = 'dry_run_in_progress';
    if (demo === 'retake_done' && official) entry.status = 'completed';
    demoUnits = ids.map(function (id) {
      return id === again
        ? single(id, 'neutral', 'negative', 'reviewer_li', 'modify', '依 [[負向（negative）的判準]] 改為負向。',
          { arbitration: ruled('single_label', 'single_label', 'reviewer_chen', 'adopt_b', 'negative', '') })
        : single(id, 'positive', 'positive', 'reviewer_wang', 'approve', '');
    });
  }

  global.LabelSuiteTrialFeedback = { applyDemo: applyDemo, listRounds: listRounds, personName: personName };
})(window);
