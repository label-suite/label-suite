/* annotation-workspace.demo.js
 * 標記工作區的示範資料：每個任務的操作指引，以及 `sim_state` 模擬的畫面狀態。
 * 必須在 annotation-workspace.data.js 之後、annotation-workspace.config.js 之前載入。
 */
(function () {
  'use strict';

  /* 每個示範任務自己的操作指引（規格 04-02 §右欄：說明與檔案、操作紀錄 第 6 條）。
     這裡只是資料：頁面讀任務帶著的內容，不看輸出類型。T018 刻意沒有設，右欄只顯示任務名稱。 */
  var TASK_BRIEFS = {
    T001: { zh: '先讀完全文再選。好壞都提到時，看整體比較偏哪一邊；兩邊差不多就選 neutral。', en: 'Read the whole text before choosing. When it is mixed, go with the side it leans to; choose neutral when neither side is stronger.' },
    T002: { zh: '只選文字看得出來的情緒，不要猜他沒說的。超過三個時，留下最強烈的三個。', en: 'Choose only the emotions the text shows; do not guess at others. If there are more than three, keep the strongest ones.' },
    T003: { zh: '盡量選到最下面一層。情緒和照護情境都有提到時，兩邊都要選。', en: 'Go down to the lowest level you can. When the text mentions both an emotion and a care situation, choose from both.' },
    T004: { zh: '1 分是很難懂，5 分是一讀就懂。專有名詞多、句子長，分數就低。', en: '1 is very hard to understand and 5 is clear at first reading. Many technical terms and long sentences lower the score.' },
    T005: { zh: '三個分數分開評，不要互相影響。先只看譯文評流暢度，再對照原文評另外兩個。', en: 'Score the three separately. Rate fluency from the translation alone, then check the source for the other two.' },
    T006: { zh: '圈選完整的名稱，不要包含職稱與標點。同一個名稱出現幾次就標幾次。', en: 'Select the full name without titles or punctuation. Mark a name every time it appears.' },
    T007: { zh: '產品標 target，面向標 aspect，看法標 opinion。看法只圈評價的字，不要連面向一起圈。', en: 'Use target for the product, aspect for the feature and opinion for the view. Select only the words of judgement as the opinion.' },
    T008: { zh: '只標文本明白寫出的關係。先選起因的一端，再選關係的字，最後選結果的一端。', en: 'Mark only the relations the text states. Select the source entity first, then the relation words, then the other entity.' },
    T009: { zh: '寫出主要的事實與數字，不要加自己的評論。背景參考只用來確認內容，不要照抄。', en: 'Keep the main facts and figures and leave out your own comments. Use the background reference to check facts, not to copy from.' },
    T010: { zh: '先標完所有實體，再建立關係。同一個實體出現幾次就標幾次；只連文本明白寫出的關係。', en: 'Mark all the entities before you build relations. Mark an entity every time it appears, and link only the relations the text states.' },
    T011: { zh: '能推論選 entailment，互相矛盾選 contradiction，看不出來選 neutral。只根據這兩段判斷。', en: 'Choose entailment if it follows, contradiction if they conflict, and neutral if you cannot tell. Use only these two texts.' },
    T012: { zh: '只寫背景參考裡有的內容。找不到答案時，直接寫資料沒有提到。', en: 'Use only what the background reference says. If the answer is not there, say that the material does not mention it.' },
    T013: { zh: '先標實體，再連關係，最後評 valence（正負）與 arousal（激動程度）。一次圈選不要跨兩則留言。', en: 'Mark the entities, link the relations, then score valence (negative to positive) and arousal (calm to excited). Keep each selection within one comment.' },
    T014: { zh: '判準寫在「情感分類標記判準.md」。拿不準時先看判準，不要憑感覺選。', en: 'The criteria are in “情感分類標記判準.md”. Check them when you are unsure; do not choose by feel.' },
    T015: { zh: '判準寫在「情感分類標記判準.md」。拿不準時先看判準，不要憑感覺選。', en: 'The criteria are in “情感分類標記判準.md”. Check them when you are unsure; do not choose by feel.' },
    T016: { zh: '判準寫在「情感分類標記判準.md」。拿不準時先看判準，不要憑感覺選。', en: 'The criteria are in “情感分類標記判準.md”. Check them when you are unsure; do not choose by feel.' },
    T019: { zh: '先選整體態度，再標面向與意見並連成三元組，最後標地點與時間。同一個詞在兩個區塊都要標時，兩邊各標一次。', en: 'Choose the overall attitude, mark aspects and opinions and link them, then mark places and times. When both parts need the same words, mark them in each.' },
  };

  /* 提供給審核員的那一組說明（第 11 條）。T018 刻意沒有設，右欄就沒有那一區。 */
  var REVIEWER_BRIEF = {
    zh: '只看標記員有沒有照指引選，不看你自己會怎麼選。指引沒寫到的情況選「無法裁決」。',
    en: 'Check only whether the annotator followed the guideline, not what you would have chosen. When the guideline does not cover the case, choose “Cannot adjudicate”.',
  };
  function withTaskBrief(profile) {
    var brief = TASK_BRIEFS[profile.id] || null;
    return Object.assign({}, profile, {
      brief: brief,
      reviewerBrief: brief && REVIEWER_BRIEF,
      reviewerGuidelineFiles: brief ? [{ name: '審核判準.pdf', type: 'pdf', url: '../../assets/guidelines/annotation-guideline-sample.pdf' }] : [],
    });
  }

  /* 示範帳號的姓名，審核員看到的只有姓名（規格 04-02 §審核員視角的左欄 第 17 條）。審核員的姓名和任務詳情的成員清單相同。 */
  var PEOPLE = {
    113450022: { name: '王小明' },
    kioleemg12: { name: '李小華' },
    tony0950127: { name: '陳怡君' },
    reviewer_wang: { name: '王小明' },
    reviewer_li: { name: '李大華' },
    reviewer_chen: { name: '陳美玲' },
    reviewer_lin: { name: '林佳蓉' },
    'mandy@labelsuite.io': { name: 'Iris Tsai' },
  };
  function people(profile) {
    /* 仲裁者自己也標記了（sim_arbiter_annotated）：那位標記員就是陳美玲。 */
    var annotated = new URLSearchParams(window.location.search).get('sim_arbiter_annotated');
    return Object.assign({}, PEOPLE, profile.people, annotated ? { [annotated]: { name: '陳美玲' } } : {});
  }
  /* 李小華改成和 113450022 同名，陳怡君的帳號已刪除（工作區 `sim_state=namesakes`、標記清單 `sim_people=1`）。 */
  var NAMESAKES = { kioleemg12: { name: '王小明' }, tony0950127: { deleted: true } };
  /* 只寫姓名；帳號已刪除，或同一筆（`siblingIds`）還有同名的標記員時才有短碼（規格 04-02 §審核員視角的左欄 第 17 條）。
     工作區與標記清單共用。回傳 { name, code }。 */
  function personParts(profile, id, siblingIds, deletedWord) {
    var everyone = people(profile);
    var person = everyone[id];
    if (!person) return { name: String(id), code: '' };
    if (person.deleted) return { name: deletedWord, code: '#' + accountCode(id) };
    var hasNamesake = siblingIds.some(function (sibling) {
      var other = everyone[sibling];
      return sibling !== id && other && !other.deleted && other.name === person.name;
    });
    return { name: person.name, code: hasNamesake ? '#' + accountCode(id) : '' };
  }
  /* 短碼由帳號算出來，不另外存，同一個帳號每次都相同；字母不用容易看錯的 0、1、I、L、O。 */
  function accountCode(id) {
    var alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
    var hash = 2166136261;
    var code = '';
    Array.from(String(id)).forEach(function (ch) { hash = Math.imul(hash ^ ch.codePointAt(0), 16777619) >>> 0; });
    for (var i = 0; i < 6; i += 1) {
      hash = Math.imul(hash ^ (hash >>> 13), 1274126177) >>> 0;
      code += alphabet[hash % alphabet.length];
    }
    return code;
  }

  /* ── sim_state：平常走不到的畫面狀態 ──────────────────────────────
     可以用逗號疊加，例如 `sim_state=pair,prefill_skipped`；每一種只對 SIM_ROLES 寫的角色有作用。
     不帶這個參數時，這一段什麼都不做。 */
  function inputColumn(profile) {
    return Object.keys(profile.fieldRoleMap).filter(function (col) { return profile.fieldRoleMap[col] === 'input'; })[0];
  }

  function isPositionedList(value) {
    return Array.isArray(value) && !!value[0] && (value[0].start != null || !!value[0].entity1);
  }

  function outputConfig(profile, type) {
    return (profile.outputs.filter(function (output) { return output.type === type; })[0] || {}).config || {};
  }

  /* 沒列在這裡的只對標記員視角有作用。 */
  var SIM_ROLES = {
    pair: ['annotator', 'reviewer'],
    guideline_gate: ['annotator', 'reviewer', 'project_leader'],
    guideline_links: ['annotator', 'reviewer'],
    finalized_mixed: ['reviewer'],
    dispute_items: ['reviewer'],
    pair_dispute: ['reviewer'],
    finalized_excluded: ['reviewer'],
    finalized_custom: ['reviewer'],
    vote_during_edit: ['reviewer'],
    rejoined: ['reviewer'],
    lead_time_unknown: ['reviewer'],
    draft_not_saved: ['reviewer'],
    draft_newer: ['reviewer'],
    answer_changed: ['reviewer'],
    namesakes: ['reviewer'],
    long_answers: ['reviewer'],
    exceptions_many: ['project_leader'],
    exception_excluded: ['project_leader'],
    exception_settled: ['project_leader'],
    exception_changed: ['project_leader'],
    leader_ruled: ['project_leader'],
    dispute_sources: ['reviewer'],
    ruled_waiting: ['reviewer'],
    ruled_items: ['reviewer'],
    leader_ruled_items: ['reviewer'],
    leader_finalized: ['reviewer'],
    leader_finalized_exception: ['reviewer'],
    ruled_meanwhile: ['reviewer'],
    finalized_meanwhile: ['reviewer'],
    review_changed: ['reviewer'],
    review_approved: ['reviewer'],
    choices_conflict: ['reviewer'],
    exception_conflict: ['project_leader'],
    relations_leave: ['reviewer'],
    relations_follow: ['reviewer'],
    exception_relation: ['project_leader'],
    entities_changed: ['project_leader'],
    bypass_off: ['annotator', 'project_leader'],
  };

  function pause() {
    var from = Date.now();
    while (Date.now() - from < 2) { /* 下一筆紀錄的時間要比較晚，操作紀錄才排得出先後 */ }
  }

  /* 同時有實體辨識與關係識別的任務：第一筆的前三個實體與前兩筆三元組，寫成標記員送出的樣子。 */
  function annotatedFirstSample(profile, entityCount, tripleCount) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var types = (outputConfig(profile, 'entity_recognition').entities || []).map(function (entity) { return entity.name; });
    if (!outputConfig(profile, 'relation_identification').relation_types) return null;
    var record = profile.datasetRecords[0];
    var sampleId = data.getRecordId(record, 0);
    /* 只有關係識別的任務（T008）沒有 types，實體是資料裡既有的。 */
    var lists = Object.keys(record).map(function (col) { return record[col]; }).filter(isPositionedList);
    function halfOpen(slot) { return { text: slot.text, start: slot.start, end: slot.start + slot.text.length }; }
    function named(slot) { return slot.text + ' (' + slot.start + ',' + slot.end + ')'; }
    var entities = lists.filter(function (list) { return !list[0].entity1; })[0].slice(0, entityCount).map(function (entity) {
      return Object.assign(halfOpen(entity), { type: entity.type });
    });
    var triples = lists.filter(function (list) { return list[0].entity1; })[0].slice(0, tripleCount).map(function (triple) {
      var e1 = halfOpen(triple.entity1), rel = halfOpen(triple.relation), e2 = halfOpen(triple.entity2);
      return {
        subj: named(e1), rel: named(rel), relStart: rel.start, relEnd: rel.end, obj: named(e2), relType: triple.relation_type,
        subjStart: e1.start, subjEnd: e1.end, objStart: e2.start, objEnd: e2.end,
      };
    });
    return { sampleId: sampleId, types: types, entities: entities, triples: triples };
  }

  /* 替這種任務準備第一筆的一個審核單位：標記員送出三個實體與兩筆三元組，審核員改掉一個實體的類型、刪掉一個。
     回傳爭議項。 */
  function seedReviewedUnit(profile, context, reviewerId, relationDecision) {
    var sample = annotatedFirstSample(profile, 3, 2);
    if (!sample) return null;
    var sampleId = sample.sampleId, types = sample.types, entities = sample.entities, triples = sample.triples;
    var retyped = Object.assign({}, entities[1], { type: types.filter(function (type) { return type !== entities[1].type; })[0] });
    return submitReviewedUnit(profile, context, sampleId, reviewerId,
      { previewState: {}, previewEntities: entities, previewTriples: triples },
      {
        previewState: {}, previewEntities: [entities[0], retyped], previewTriples: triples,
        decisions: { entity_recognition: 'modify', relation_identification: relationDecision },
        reasons: { entity_recognition: '第二個實體的類型標錯，第三個不是實體。', relation_identification: '' },
      });
  }

  function submitOpenAnswer(profile, context, sampleId, answer) {
    window.LabelSuiteAnnotationWorkspaceData.markSampleSubmitted(
      profile.id, 'annotator', context.runType, sampleId, answer, '', context.identity);
    pause();
  }

  /* 審核員送出開著的這一筆：正式標記全部通過就定稿，試標是審核中。 */
  function reviewOpenAnswer(profile, context, sampleId, answer) {
    var decisions = {};
    profile.outputs.forEach(function (output) { decisions[output.type] = 'approve'; });
    window.LabelSuiteAnnotationWorkspaceData.markSampleSubmitted(
      profile.id, 'reviewer', context.runType, sampleId, Object.assign({}, answer, { decisions: decisions }), '',
      { annotatorId: context.identity.annotatorId, reviewerId: 'reviewer_li' });
  }

  function submitReviewedUnit(profile, context, sampleId, reviewerId, answer, review) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var annotator = { annotatorId: context.identity.annotatorId };
    var reviewer = { annotatorId: context.identity.annotatorId, reviewerId: reviewerId };
    data.markSampleSubmitted(profile.id, 'annotator', context.runType, sampleId, answer, '', annotator);
    pause();
    data.markSampleSubmitted(profile.id, 'reviewer', context.runType, sampleId, review, '', reviewer);
    pause();
    return {
      sampleId: sampleId,
      identity: annotator,
      items: data.getDisputeItems(profile.id, context.runType, sampleId, annotator, profile.outputs.map(function (output) { return output.type; })),
    };
  }

  /* 三種輸出類型、八個爭議項的單位（04-02-S497）：只在一處的「台中」「台南」、在兩個位置的「台北」、改了類型的
     「高雄」（兩項）、多維度的「流暢度」與單一標籤。 */
  function seedEightItemUnit(profile, context, reviewerId) {
    var record = profile.datasetRecords[0];
    var text = '台中與台南的門市週六開幕，台北店與高雄店延長營業，台北店另外加開早班。';
    Object.keys(profile.fieldRoleMap).forEach(function (col) { if (profile.fieldRoleMap[col] === 'output') delete record[col]; });
    record[inputColumn(profile)] = text;
    profile.outputs = [
      { type: 'entity_recognition', config: { entities: [{ name: 'LOC', color: '#10B981' }, { name: 'ORG', color: '#0EA5E9' }] } },
      { type: 'multi_dim', config: { dimensions: [{ name: '流暢度', min: 1, max: 5, step: 1 }, { name: '正確度', min: 1, max: 5, step: 1 }] } },
      { type: 'single_label', config: { label_options: [{ name: 'positive', color: '#10B981' }, { name: 'neutral', color: '#F59E0B' }] } },
    ];
    /* 負責人裁定照任務清單上的輸出類型找爭議項；只改這一頁記憶體裡的那一份。 */
    window.LabelSuiteTaskListData.tasks.filter(function (task) { return task.id === profile.id; })[0].outputTypes =
      profile.outputs.map(function (output) { return output.type; });
    function mark(word, type, from) {
      var start = text.indexOf(word, from || 0);
      return { text: word, type: type, start: start, end: start + word.length };
    }
    function answer(entities, fluency, label) {
      return { previewEntities: entities, previewTriples: [], previewState: {
        multi_dim: { dims: { 流暢度: { value: fluency }, 正確度: { value: 4 } }, _seeded: true }, single_label: { selected: label, _seeded: true },
      } };
    }
    return submitReviewedUnit(profile, context, window.LabelSuiteAnnotationWorkspaceData.getRecordId(record, 0), reviewerId,
      answer([mark('台中', 'LOC'), mark('台南', 'LOC'), mark('台北', 'LOC'), mark('台北', 'LOC', 20), mark('高雄', 'LOC')], 3, 'positive'),
      Object.assign(answer([mark('高雄', 'ORG')], 4, 'neutral'), {
        decisions: { entity_recognition: 'modify', multi_dim: 'modify', single_label: 'modify' },
        reasons: { entity_recognition: '', multi_dim: '', single_label: '' },
      }));
  }

  /* 八項的裁定：「台中」、前一個「台北」與單一標籤採標記員，「台南」兩者皆非，其他採審核員。 */
  function eightItemChoice(item) {
    var value = item.annotatorValue;
    if (item.outKey === 'single_label' || (value && (value.text === '台中' || (value.text === '台北' && value.start < 20)))) return 'adopt_a';
    return value && value.text === '台南' ? 'reject' : 'adopt_b';
  }

  /* 專案負責人收尾一個爭議項，沒指定就是第二個。 */
  function settleException(profile, context, unit, action, item, value) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var target = item || unit.items[1];
    data.resolveExceptionPoolItem(profile.id, context.runType, unit.sampleId, unit.identity,
      data.exceptionPoolKeyFor(target), action, value || target.annotatorValue, '');
    pause();
  }

  /* 仲裁者對每個爭議項投一票；choose 回傳 { choice, reason }。 */
  function voteOnUnit(profile, context, unit, choose, arbiterId) {
    window.LabelSuiteAnnotationWorkspaceData.submitArbitration(
      profile.id, context.runType, unit.sampleId, { annotatorId: unit.identity.annotatorId, reviewerId: arbiterId || 'reviewer_chen' },
      unit.items.map(function (item, i) {
        var vote = choose(item, i);
        var reviewerValue = item.reviewerValues[Object.keys(item.reviewerValues)[0]];
        return {
          itemId: item.outKey + '::' + item.key, choice: vote.choice, reason: vote.reason || '',
          value: vote.choice === 'adopt_a' ? item.annotatorValue : vote.choice === 'adopt_b' ? reviewerValue : null,
        };
      }));
    pause();
  }

  /* 第一筆只有一種輸出類型、有兩個爭議項：審核員把前兩個字的範圍多圈一個字，或把最後一個標籤換掉。
     兩項都留下就不符合作答規則（範圍重疊，或標籤超過最多可選數量）。 */
  function seedConflictUnit(profile, context) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var record = profile.datasetRecords[0];
    var output = profile.outputs[0], config = output.config || {};
    var text = String(record[inputColumn(profile)]);
    var type = ((config.entities || [])[0] || {}).name;
    function answer(isChanged) {
      if (output.type === 'sequence_tagging') {
        var last = isChanged ? 3 : 2;
        return { sequence_tagging: { spans: [{ text: text.slice(0, last), start: 0, end: last, label: type }], prefillErrors: [], _seeded: true } };
      }
      if (output.type === 'multi_label') {
        var labels = config.label_options.map(function (option) { return option.name; });
        var max = Number(config.max_selections);
        return { multi_label: { selected: labels.slice(0, max - 1).concat(labels[isChanged ? max : max - 1]), _seeded: true } };
      }
      return {};
    }
    function payload(isChanged) {
      var end = isChanged ? 3 : 2;
      return { previewState: answer(isChanged), previewTriples: [],
        previewEntities: output.type === 'entity_recognition' ? [{ text: text.slice(0, end), start: 0, end: end, type: type }] : [] };
    }
    var decisions = {}, reasons = {};
    decisions[output.type] = 'modify';
    reasons[output.type] = '';
    return submitReviewedUnit(profile, context, data.getRecordId(record, 0), 'reviewer_wang', payload(false),
      Object.assign(payload(true), { decisions: decisions, reasons: reasons }));
  }

  /* 標記員標了三個實體與兩筆關係；審核員刪掉第二、第三個實體，兩筆關係照舊（`isBypass` 時改成對實體辨識選「無法裁決」）。
     第一筆關係用到第二個實體，第二筆的客體本來就對不到實體。 */
  function seedRelationUnit(profile, context, isBypass, annotatorId) {
    var sample = annotatedFirstSample(profile, 3, 2);
    if (!sample) return null;
    var reviewed = { previewState: {}, previewEntities: sample.entities.slice(0, isBypass ? 3 : 1), previewTriples: sample.triples };
    return submitReviewedUnit(profile, Object.assign({}, context, { identity: { annotatorId: annotatorId || context.identity.annotatorId } }),
      sample.sampleId, 'reviewer_wang', { previewState: {}, previewEntities: sample.entities, previewTriples: sample.triples },
      Object.assign(reviewed, {
        decisions: { entity_recognition: isBypass ? 'bypass' : 'modify', relation_identification: 'approve' },
        reasons: { entity_recognition: isBypass ? '' : '第三個不是實體。' },
      }));
  }

  /* 任務詳情的 `sim_leader_units`：`1` 兩個單位等負責人裁定，`long` 同上而題目很長，`many` 43 個單位、57 個例外項（只有正式標記）。
     前兩種試標與正式標記都有；都只在那一頁的記憶體。 */
  function seedLeaderUnits(profile, variant) {
    keepAnswersInMemory(profile.id);
    if (variant === 'many') {
      seedManyLeaderUnits(profile);
      return;
    }
    if (variant === 'long') {
      var column = inputColumn(profile);
      profile.datasetRecords[0][column] += '患者七十二歲，三天前開始胸悶與呼吸急促，活動後加劇，夜間需要墊高枕頭才能入睡；過去有高血壓、第二型糖尿病與陣發性心房顫動，規律服用抗凝血藥物，近一個月因為牙科處置自行停藥兩週。'.repeat(6);
    }
    ['dry_run', 'official_run'].forEach(function (runType) {
      /* 沒有關係識別的任務（T002、T006、T007）：一個單位，兩項都留下就合不起來（03-03-S511）。 */
      if (!annotatedFirstSample(profile, 3, 2)) {
        seedConflictUnit(profile, { runType: runType, identity: { annotatorId: '113450022' } });
        return;
      }
      seedRelationUnit(profile, { runType: runType, identity: {} }, false, '113450022');
      seedRelationUnit(profile, { runType: runType, identity: {} }, true, 'kioleemg12');
    });
  }

  /* 前 43 筆各有一個單位等裁定，後 19 筆的三項都已經由負責人裁為「兩者皆非」。 */
  function seedManyLeaderUnits(profile) {
    var first = profile.datasetRecords[0];
    for (var n = 1; n <= 62; n += 1) {
      var record = Object.assign({}, first, { id: 'demo-' + String(n).padStart(3, '0') });
      profile.datasetRecords.push(record);
      var one = Object.assign({}, profile, { datasetRecords: [record] });
      var context = { runType: 'official_run', identity: { annotatorId: n % 2 ? '113450022' : 'kioleemg12' } };
      if (n <= 43) {
        seedRelationUnit(one, context, n % 3 === 0);
        continue;
      }
      var unit = seedReviewedUnit(one, context, 'reviewer_wang', 'approve');
      window.LabelSuiteAnnotationWorkspaceData.submitLeaderAdjudication(profile.id, context.runType, unit.sampleId,
        unit.items.map(function (item) {
          return { annotatorId: context.identity.annotatorId, itemId: item.outKey + '::' + item.key, choice: 'reject', reason: '' };
        }), []);
    }
  }

  /* 任務詳情的 `sim_leader_event`：審核員在別的視窗又送出一次審核，改了理由，或改判為全部通過（單位因此定稿）。 */
  function changeLeaderReview(unit, isApproved) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var identity = { annotatorId: unit.annotatorId };
    identity.reviewerId = data.getStickyReviewerId(unit.taskId, unit.runType, unit.sampleId, identity);
    var review = JSON.parse(JSON.stringify(data.getSubmission(unit.taskId, 'reviewer', unit.runType, unit.sampleId, identity)));
    Object.keys(review.decisions).forEach(function (type) {
      if (isApproved) review.decisions[type] = 'approve';
      else if (review.decisions[type] !== 'approve') review.reasons = Object.assign({}, review.reasons, { [type]: '再看一次，還是覺得不對。' });
    });
    if (isApproved) Object.assign(review, JSON.parse(JSON.stringify(data.getSubmission(unit.taskId, 'annotator', unit.runType, unit.sampleId, identity))), { decisions: review.decisions, reasons: {} });
    data.markSampleSubmitted(unit.taskId, 'reviewer', unit.runType, unit.sampleId, review, '', identity);
  }

  /* 審核員在別的視窗又送出一次審核。 */
  function reviewAgain(profile, context, unit, change) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var identity = { annotatorId: unit.identity.annotatorId, reviewerId: 'reviewer_wang' };
    var review = JSON.parse(JSON.stringify(data.getSubmission(profile.id, 'reviewer', context.runType, unit.sampleId, identity)));
    data.markSampleSubmitted(profile.id, 'reviewer', context.runType, unit.sampleId, Object.assign(review, change(review)), '', identity);
    pause();
  }

  var SIM_STATES = {
    /* 任務設定沒有任何輸出類型。 */
    task_incomplete: function (profile) { profile.outputs = []; },

    /* 說明檔案清單裡的 PDF 打不開。 */
    guideline_broken: function (profile) {
      profile.guidelineFiles.forEach(function (file) { if (file.type === 'pdf') file.unavailable = true; });
    },

    /* 同上，但是連線中斷：沒有追蹤碼，也沒有那一行。 */
    guideline_offline: function (profile) {
      profile.guidelineFiles.forEach(function (file) { if (file.type === 'pdf') file.unavailable = 'offline'; });
    },

    /* 多一份 Markdown：平台自己的圖片、其他網站的圖片（有、沒有替代文字），同一份說明的標題連結（找得到、
       找不到），以及一般網址與信件位址。 */
    guideline_links: function (profile) {
      profile.guidelineFiles.push({
        name: '圖片與連結.md',
        type: 'markdown',
        content: '# 圖片與連結\n\n看不懂時先看[難例](#難例)；連結找不到標題時會[留在原處](#沒有這個標題)。\n\n## 圖片\n\n' +
          '![通用範例圖](../../assets/images/task-management/generic-guideline-example.svg)\n\n' +
          '![其他網站的示意圖](https://example.com/guideline.png)\n\n![](https://example.com/no-alt.png)\n\n## 難例\n\n' +
          '- [一般網址](https://example.com/)\n- [寫信詢問](mailto:guideline@example.com)\n- [不成立的網址](http://[)\n- ![不成立的圖片位址](http://[)',
      });
    },

    /* 任務要求先讀說明，只有標記員會看到。T014～T016 有兩份 Markdown。 */
    guideline_gate: function (profile) { profile.forceShowGuideline = true; },

    /* 要求先讀說明，但沒有說明內容也沒有檔案：不跳出視窗。 */
    guideline_none: function (profile) {
      profile.forceShowGuideline = true;
      profile.brief = null;
      profile.guidelineFiles = [];
    },

    /* 要求先讀說明，沒有說明內容也沒有 Markdown：退回檔名清單。 */
    guideline_names: function (profile) {
      profile.forceShowGuideline = true;
      profile.brief = null;
      profile.guidelineFiles = profile.guidelineFiles.filter(function (file) { return file.type !== 'markdown'; });
    },

    /* 單筆改成項目對：每一筆文字從中間切成兩段，預標記改記它在哪一段。 */
    pair: function (profile, context) {
      if (profile.taskInputTypes[0] === 'item_pair') return;
      var column = inputColumn(profile);
      if (typeof profile.datasetRecords[0][column] !== 'string') return;
      profile.taskInputTypes = ['item_pair'];
      profile.fieldRoleMap = Object.assign({ premise: 'input', hypothesis: 'input' }, profile.fieldRoleMap);
      delete profile.fieldRoleMap[column];
      profile.datasetRecords = profile.datasetRecords.map(function (record) {
        var text = record[column];
        var cut = text.indexOf('，', Math.floor(text.length / 3)) + 1 || Math.floor(text.length / 2);
        /* 切點落在某一筆預標記中間時，往前移到它的開頭，那一筆才完整落在第二段。 */
        Object.keys(record).forEach(function (key) {
          if (!isPositionedList(record[key])) return;
          record[key].forEach(function (slot) { if (slot.start < cut && cut <= slot.end) cut = slot.start; });
        });
        function place(slot) {
          if (!slot || slot.start == null) return slot;
          var second = slot.start >= cut;
          return Object.assign({}, slot, {
            segment: second ? 1 : 0, start: slot.start - (second ? cut : 0), end: slot.end - (second ? cut : 0),
          });
        }
        var out = Object.assign({}, record, { premise: text.slice(0, cut), hypothesis: text.slice(cut) });
        delete out[column];
        Object.keys(out).forEach(function (key) {
          if (!isPositionedList(out[key])) return;
          out[key] = out[key].map(function (item) {
            if (!item.entity1) return place(item);
            return Object.assign({}, item, { entity1: place(item.entity1), relation: place(item.relation), entity2: place(item.entity2) });
          });
        });
        if (context.role === 'reviewer') {
          /* 審核員的修正區要從兩段的文字去找位置，所以拿掉支架實體的位置。 */
          Object.keys(out).forEach(function (key) {
            if (!isPositionedList(out[key]) || out[key][0].entity1) return;
            out[key] = out[key].map(function (slot) { return { text: slot.text, type: slot.type }; });
          });
        }
        return out;
      });
    },

    /* 項目對的第一筆缺了第二段的內容。 */
    pair_incomplete: function (profile, context) {
      SIM_STATES.pair(profile, context);
      var second = Object.keys(profile.fieldRoleMap).filter(function (col) { return profile.fieldRoleMap[col] === 'input'; })[1];
      if (second) profile.datasetRecords[0][second] = '';
    },

    /* 第一筆的預填分數超出範圍；多維度的第二個維度是範圍內、不在級距上的小數。 */
    score_out_of_range: function (profile) {
      var record = profile.datasetRecords[0];
      Object.keys(profile.fieldRoleMap).forEach(function (col) {
        if (typeof record[col] === 'number') record[col] = 9;
        if (record[col] && typeof record[col] === 'object' && !Array.isArray(record[col])) {
          Object.keys(record[col]).forEach(function (name, i) { record[col][name] = [9, 3.4][i] || record[col][name]; });
        }
      });
    },

    /* 第一筆多了幾筆帶不進來的預標記：超出原文、起訖顛倒、和前面的相交；項目對另有
       沒記段落與段落不存在的。 */
    prefill_skipped: function (profile) {
      var record = profile.datasetRecords[0];
      var pair = profile.taskInputTypes[0] === 'item_pair';
      var length = record[inputColumn(profile)].length;
      Object.keys(profile.fieldRoleMap).forEach(function (column) {
        if (!isPositionedList(record[column])) return;
        var first = record[column][0];
        function broken(start, end, segment) {
          var slot = { text: '（示範）', start: start, end: end, segment: segment };
          return Object.assign({}, first, first.entity1 ? { entity2: slot } : slot);
        }
        var segment = pair ? 0 : null;
        var rows = [broken(length - 2, length + (first.entity1 ? 9 : 5), segment), broken(5, 3, segment)];
        if (!first.entity1) rows.push(broken(first.start + 1, first.start + 5, first.segment));
        if (pair) rows.push(broken(0, 2, null), broken(0, 2, 2));
        record[column] = record[column].concat(rows);
      });
    },

    /* 第一筆的預填和任務設定不符：標籤、實體類型或關係類型不在設定裡，超過最多可選數量，
       超過字數上限，少一個維度。 */
    prefill_mismatch: function (profile) {
      var record = profile.datasetRecords[0];
      Object.keys(profile.fieldRoleMap).filter(function (col) { return profile.fieldRoleMap[col] === 'output' || isPositionedList(record[col]); }).forEach(function (col) {
        var value = record[col];
        if (isPositionedList(value)) {
          var key = value[0].entity1 ? 'relation_type' : value[0].label != null ? 'label' : 'type';
          value[value.length - 1][key] = 'not_in_settings';
        } else if (Array.isArray(value)) {
          var max = Number(outputConfig(profile, 'multi_label').max_selections);
          record[col] = max ? outputConfig(profile, 'multi_label').label_options.slice(0, max + 1).map(function (label) { return label.id || label.name || label; }) : value.concat([['not_in_settings']]);
        } else if (value && typeof value === 'object') {
          delete value[Object.keys(value)[1]];
        } else if (typeof value === 'string' && outputConfig(profile, 'free_text').max_length) {
          outputConfig(profile, 'free_text').max_length = value.length - 1;
        } else if (typeof value === 'string') {
          record[col] = 'not_in_settings';
        }
      });
    },

    /* 第一筆的預填是空的清單（看過了，這裡沒有）：算有值，所以只有這一筆沒有實體可以連，其他筆照常預填。 */
    no_entities: function (profile) {
      var record = profile.datasetRecords[0];
      Object.keys(record).forEach(function (col) { if (isPositionedList(record[col])) record[col] = []; });
    },

    /* 第一筆沒有預填的那幾欄：整欄都不預填，每一筆都是空的；只有關係識別的任務，每一筆都沒有實體可以連。 */
    column_incomplete: function (profile) {
      var declared = Object.values(profile.prefillFields || {});
      Object.keys(profile.fieldRoleMap).forEach(function (col) {
        if (profile.fieldRoleMap[col] === 'output' || declared.indexOf(col) >= 0) delete profile.datasetRecords[0][col];
      });
    },

    /* 三元組清單的前兩筆只差關係類型：把第二筆改成和第一筆相同會被擋下。 */
    triple_twins: function (profile) {
      var record = profile.datasetRecords[0];
      var types = outputConfig(profile, 'relation_identification').relation_types || [];
      Object.keys(record).forEach(function (col) {
        if (!isPositionedList(record[col]) || !record[col][0].entity1) return;
        var first = record[col][0];
        record[col].splice(1, 0, Object.assign({}, first, {
          relation_type: types.filter(function (type) { return type !== first.relation_type; })[0],
        }));
      });
    },

    /* 任務以前存下來的設定把「無法判定」關掉。 */
    bypass_off: function (profile) {
      profile.outputs.forEach(function (output) { output.config = Object.assign({}, output.config, { allow_bypass: false }); });
    },

    /* 草稿裡有位置不合法的範圍；項目對是第一段的範圍超出第一段，另一筆記在不存在的段落。 */
    draft_invalid: function (profile, context) {
      var data = window.LabelSuiteAnnotationWorkspaceData;
      var record = profile.datasetRecords[0];
      var labels = outputConfig(profile, 'sequence_tagging').entities;
      if (!labels) return;
      var pair = profile.taskInputTypes[0] === 'item_pair';
      var length = record[inputColumn(profile)].length;
      var spans = [
        { start: 0, end: 3, label: labels[0].name },
        { start: length - 2, end: length + 4, label: labels[1].name },
      ];
      if (pair) {
        spans.forEach(function (span) { span.segment = 0; });
        spans.push({ start: 0, end: 2, label: labels[2].name, segment: 2 });
      }
      data.markSampleSaved(profile.id, 'annotator', context.runType, data.getRecordId(record, 0), {
        previewState: { sequence_tagging: { spans: spans, pendingSelection: null, prefillErrors: [], textKey: null, _seeded: true } },
      }, '', context.identity);
    },

    /* 第一筆已經送出、還可以修改。 */
    submitted: function (profile, context) {
      var data = window.LabelSuiteAnnotationWorkspaceData;
      var labels = outputConfig(profile, 'single_label').label_options;
      if (!labels) return;
      var first = labels[0];
      data.markSampleSubmitted(profile.id, 'annotator', context.runType, data.getRecordId(profile.datasetRecords[0], 0), {
        previewState: { single_label: { selected: first.name || first } },
      }, '', context.identity);
    },

    /* 開著的這一筆已經送出，而這一回合已經結束。 */
    round_closed: function (profile, context) {
      profile.afterLoad = function (sampleId, answer) {
        submitOpenAnswer(profile, context, sampleId, answer);
        profile.roundClosed = true;
        return true;
      };
    },

    /* 開著的這一筆已經送出，審核員也送出審核了：打開就是鎖住的樣子，任何一種任務都可以看。 */
    locked: function (profile, context) {
      profile.afterLoad = function (sampleId, answer) {
        submitOpenAnswer(profile, context, sampleId, answer);
        reviewOpenAnswer(profile, context, sampleId, answer);
        return true;
      };
    },

    /* 同上，但是打開之後審核員才送出：改一下再按「送出標記」，或切到別的頁籤再回來，才知道被鎖住。 */
    locked_while_open: function (profile, context) {
      profile.afterLoad = function (sampleId, answer) {
        submitOpenAnswer(profile, context, sampleId, answer);
        window.setTimeout(function () { reviewOpenAnswer(profile, context, sampleId, answer); }, 0);
        return true;
      };
    },

    /* 開著這一筆的時候，另一個分頁又存了一次。 */
    version_conflict: function (profile, context) {
      profile.afterLoad = function (sampleId) {
        window.LabelSuiteAnnotationWorkspaceData.markSampleSaved(
          profile.id, 'annotator', context.runType, sampleId, { previewState: {} }, '', context.identity);
      };
    },

    /* 對話串任務宣告了預填欄位：實體與三元組都帶著所屬發言。 */
    dialogue_prefill: function (profile) {
      if (!profile.dialogueFields) return;
      var record = profile.datasetRecords[0];
      var types = (outputConfig(profile, 'entity_recognition').entities || []).map(function (entity) { return entity.name; });
      var turns = record[inputColumn(profile)];
      function mark(turn, text, type) {
        var start = turns[turn][profile.dialogueFields.text].indexOf(text);
        return { text: text, type: type, utt_id: turns[turn][profile.dialogueFields.utt_id], start: start, end: start + text.length };
      }
      record.seed_marks = [mark(0, 'Note 10 plus', types[0]), mark(0, '過熱問題', types[1]), mark(1, '沒有這個問題', types[2])];
      record.seed_links = [{ e1: record.seed_marks[0], rel: '', e2: record.seed_marks[1] }, { e1: record.seed_marks[0], rel: '', e2: record.seed_marks[2] }];
      Object.assign(profile.fieldRoleMap, { seed_marks: 'unused', seed_links: 'unused' });
      profile.prefillFields = { entities: 'seed_marks', triples: 'seed_links' };
    },

    /* 已定稿的單位：實體辨識有三項曾經衝突、各自經仲裁採 B 或採 A，關係識別沒有衝突。 */
    finalized_mixed: function (profile, context) {
      var unit = seedReviewedUnit(profile, context, 'reviewer_wang', 'approve');
      if (unit) voteOnUnit(profile, context, unit, function (item, i) { return { choice: i === 1 ? 'adopt_a' : 'adopt_b' }; });
    },

    /* 爭議中、還沒有仲裁票：實體辨識三項，關係識別因為「無法裁決」整個是一項。
       以 `reviewer_id=reviewer_chen` 開啟是仲裁版面。 */
    dispute_items: function (profile, context) { seedReviewedUnit(profile, context, 'reviewer_wang', 'bypass'); },

    /* 仲裁版面的四種 B：修正有理由、無法裁決有理由、無法裁決沒寫理由、通過但改過答案（04-02-S250）。 */
    dispute_sources: function (profile, context) {
      var sample = annotatedFirstSample(profile, 2, 1);
      if (!sample) return;
      profile.outputs = profile.outputs.concat([
        { type: 'single_dim', config: { dimension_name: 'readability', min: 1, max: 5, step: 1 } },
        { type: 'free_text', config: { max_length: 100 } },
      ]);
      function answer(entities, text) {
        return { previewState: { single_dim: { value: 3, _seeded: true }, free_text: { text: text } },
          previewEntities: entities, previewTriples: sample.triples };
      }
      submitReviewedUnit(profile, context, sample.sampleId, 'reviewer_wang', answer(sample.entities, '左心耳容易產生淤滯。'),
        Object.assign(answer(sample.entities.slice(0, 1), '左心耳容易產生淤滯，形成血栓。'), {
          decisions: { entity_recognition: 'modify', relation_identification: 'bypass', single_dim: 'bypass', free_text: 'approve' },
          reasons: { entity_recognition: '第二個不是獨立的實體。', relation_identification: '原文沒有寫清楚誰造成誰，判斷不出方向。', single_dim: '' },
        }));
    },

    /* 已經裁定、還在等專案負責人：採 A、採 B、兩者皆非各一項（04-02-S481）。 */
    ruled_waiting: function (profile, context) {
      var unit = seedReviewedUnit(profile, context, 'reviewer_wang', 'approve');
      if (unit) voteOnUnit(profile, context, unit, function (item, i) {
        return i === 2 ? { choice: 'reject', reason: '兩邊的範圍都不對。' } : { choice: i ? 'adopt_b' : 'adopt_a' };
      });
    },

    /* 操作紀錄有八筆「仲裁定案」，每一種寫法都看得到（04-02-S497）；`leader_ruled_items` 由專案負責人裁定。 */
    ruled_items: function (profile, context) {
      voteOnUnit(profile, context, seedEightItemUnit(profile, context, 'reviewer_wang'), function (item) { return { choice: eightItemChoice(item) }; });
    },
    leader_ruled_items: function (profile, context) {
      var unit = seedEightItemUnit(profile, context, 'reviewer_chen');
      window.LabelSuiteAnnotationWorkspaceData.submitLeaderAdjudication(profile.id, context.runType, unit.sampleId,
        unit.items.map(function (item) {
          return { annotatorId: unit.identity.annotatorId, itemId: item.outKey + '::' + item.key, choice: eightItemChoice(item), reason: '' };
        }));
    },

    /* 由專案負責人裁定而定稿的單位：每一項都採一邊，或有一項「兩者皆非」又在最終例外池收尾（04-02-S496）。 */
    leader_finalized: function (profile, context, hasException) {
      var unit = seedReviewedUnit(profile, context, 'reviewer_chen', 'approve');
      if (!unit) return;
      window.LabelSuiteAnnotationWorkspaceData.submitLeaderAdjudication(profile.id, context.runType, unit.sampleId,
        unit.items.map(function (item, i) {
          return { annotatorId: unit.identity.annotatorId, itemId: item.outKey + '::' + item.key, reason: '',
            choice: hasException === true && i === 2 ? 'reject' : i ? 'adopt_b' : 'adopt_a' };
        }));
      pause();
      if (hasException === true) settleException(profile, context, unit, 'adopt_annotator', unit.items[2]);
    },
    leader_finalized_exception: function (profile, context) { SIM_STATES.leader_finalized(profile, context, true); },

    /* 仲裁版面開著的時候，另一位仲裁者先裁定了：一項兩者皆非，或全部採 A（單位已定稿）。 */
    ruled_meanwhile: function (profile, context, isFinal) {
      var unit = seedReviewedUnit(profile, context, 'reviewer_wang', 'approve');
      if (unit) profile.afterLoad = function () {
        voteOnUnit(profile, context, unit, function (item, i) {
          return { choice: i === 2 && isFinal !== true ? 'reject' : 'adopt_a' };
        }, 'reviewer_lin');
      };
    },
    finalized_meanwhile: function (profile, context) { SIM_STATES.ruled_meanwhile(profile, context, true); },

    /* 仲裁版面開著的時候，審核員按「修改我的審核」又送出：單位仍是爭議中，或改成全部通過（已定稿）。 */
    review_changed: function (profile, context) {
      var unit = seedReviewedUnit(profile, context, 'reviewer_wang', 'approve');
      if (unit) profile.afterLoad = function () {
        reviewAgain(profile, context, unit, function () { return { reasons: { entity_recognition: '再看一次，第二個實體的類型標錯。' } }; });
      };
    },
    review_approved: function (profile, context) {
      var unit = seedReviewedUnit(profile, context, 'reviewer_wang', 'approve');
      if (unit) profile.afterLoad = function () {
        var answer = window.LabelSuiteAnnotationWorkspaceData.getSubmission(
          profile.id, 'annotator', context.runType, unit.sampleId, unit.identity);
        reviewAgain(profile, context, unit, function () {
          return { previewEntities: answer.previewEntities, reasons: {}, decisions: { entity_recognition: 'approve', relation_identification: 'approve' } };
        });
      };
    },

    /* 兩個爭議項不能都留下（T002 標籤太多，T006、T007 範圍重疊；04-02-S472）。 */
    choices_conflict: function (profile, context) { seedConflictUnit(profile, context); },

    /* 同上，新的那一項仲裁採 B，舊的那一項落入例外池（04-02-S473）。 */
    exception_conflict: function (profile, context) {
      var unit = seedConflictUnit(profile, context);
      voteOnUnit(profile, context, unit, function (item) {
        return item.annotatorValue == null ? { choice: 'adopt_b' } : { choice: 'reject', reason: '' };
      });
    },

    /* 實體拿掉了，用到它的關係會一起離開；或實體辨識是「無法裁決」，採 B 時關係跟著是「無法判定」（04-02-S472 的 (3)、(4)）。 */
    relations_leave: function (profile, context) { seedRelationUnit(profile, context, false); },
    relations_follow: function (profile, context) { seedRelationUnit(profile, context, true); },

    /* 關係識別落入例外池；T008 沒有實體辨識，只有關係那一項：四個實體，兩個沒有爭議，一個仲裁採 B 拿掉了，一個兩者皆非還沒處置（04-02-S478 的 (3)）。 */
    exception_relation: function (profile, context) {
      var sample = annotatedFirstSample(profile, 4, 2);
      if (!sample) return null;
      var unit = submitReviewedUnit(profile, context, sample.sampleId, 'reviewer_wang',
        { previewState: {}, previewEntities: sample.entities, previewTriples: sample.triples }, {
          previewState: {}, previewEntities: sample.entities.slice(0, 2), previewTriples: sample.triples,
          decisions: { entity_recognition: 'modify', relation_identification: 'bypass' },
          reasons: { entity_recognition: '後兩個不是實體。', relation_identification: '' },
        });
      voteOnUnit(profile, context, unit, function (item, i) {
        return i === 0 && item.outKey === 'entity_recognition' ? { choice: 'adopt_b' } : { choice: 'reject', reason: '' };
      });
      return unit;
    },

    /* 同上；按下「確認處置」之前，別的視窗以自訂答案收尾實體辨識，裡面只留第一個實體（04-02-S357 的 (2)）。 */
    entities_changed: function (profile, context) {
      var unit = SIM_STATES.exception_relation(profile, context);
      if (!unit) return;
      var data = window.LabelSuiteAnnotationWorkspaceData;
      document.addEventListener('click', function change(event) {
        if (!event.target.closest('[data-testid="ws-exception-pool-confirm"]')) return;
        document.removeEventListener('click', change, true);
        var first = data.convertSubmissionAnswer('entity_recognition',
          data.getSubmission(profile.id, 'annotator', context.runType, unit.sampleId, unit.identity)).slice(0, 1);
        unit.items.filter(function (item) { return item.outKey === 'entity_recognition'; })
          .forEach(function (item) { settleException(profile, context, unit, 'custom_answer', item, first); });
      }, true);
    },

    /* 項目對、爭議中：審核員把一筆標記改到第二段同樣的起訖，三元組的客體也跟著改。 */
    pair_dispute: function (profile, context) {
      SIM_STATES.pair(profile, Object.assign({}, context, { role: 'annotator' }));
      var record = profile.datasetRecords[0];
      function mark(segment, start) {
        var column = ['premise', 'hypothesis'][segment];
        var text = record[column].slice(start, start + 2);
        return { text: text, start: start, end: start + 2, segment: segment, shown: text + ' ' + column + ' (' + start + ',' + (start + 2) + ')' };
      }
      var subject = mark(0, 0);
      function answer(object) {
        var out = { previewState: {}, decisions: {}, reasons: {} };
        function placed(slot, extra) {
          return Object.assign({ text: slot.text, start: slot.start, end: slot.end, segment: slot.segment }, extra);
        }
        profile.outputs.forEach(function (output) {
          out.decisions[output.type] = 'modify';
          var types = (output.config.entities || []).map(function (entity) { return entity.name; });
          if (output.type === 'sequence_tagging') {
            out.previewState.sequence_tagging = { spans: [placed(mark(object.segment, 0), { label: types[0] })], prefillErrors: [], _seeded: true };
          } else if (output.type === 'entity_recognition') {
            out.previewEntities = [placed(subject, { type: types[0] }), placed(object, { type: types[1] })];
          } else if (output.type === 'relation_identification') {
            var relation = output.config.relation_types[0];
            out.previewTriples = [{
              subj: subject.shown, rel: relation, obj: object.shown, relType: relation,
              subjStart: subject.start, subjEnd: subject.end, subjSegment: 0,
              objStart: object.start, objEnd: object.end, objSegment: object.segment,
            }];
          }
        });
        return out;
      }
      submitReviewedUnit(profile, context, window.LabelSuiteAnnotationWorkspaceData.getRecordId(record, 0),
        'reviewer_wang', answer(mark(0, 2)), answer(mark(1, 2)));
    },

    /* 同一個單位，以當事審核員開啟；按「修改我的審核」之後約半秒，仲裁者才投下第一張票。 */
    vote_during_edit: function (profile, context) {
      var unit = seedReviewedUnit(profile, context, context.identity.reviewerId, 'approve');
      if (!unit) return;
      document.addEventListener('click', function (event) {
        if (!event.target.closest('[data-testid="ws-review-edit-my-decision-btn"]')) return;
        /* 等畫面進到編輯之後才投票。 */
        setTimeout(function () { voteOnUnit(profile, context, unit, function () { return { choice: 'reject' }; }); }, 500);
      }, true);
    },

    /* 被移出名冊又重新加入的審核員：他審過的單位不再歸他。 */
    rejoined: function (profile, context) {
      profile.rejoinedReviewer = true;
      seedReviewedUnit(profile, context, context.identity.reviewerId, 'approve');
    },

    /* 標記員的登入狀態因為閒置而失效：有起算時間，算不出耗時。 */
    lead_time_unknown: function (profile, context) {
      var data = window.LabelSuiteAnnotationWorkspaceData;
      data.markSampleSubmitted(profile.id, 'annotator', context.runType, data.getRecordId(profile.datasetRecords[0], 0), {
        previewState: {}, timing: { startedAt: new Date().toISOString(), leadTime: null },
      }, '', context.identity);
    },

    /* 仲裁者把實體辨識的一項採 A，另外兩項與關係識別裁為「兩者皆非」。 */
    exceptions_many: function (profile, context) {
      var unit = seedReviewedUnit(profile, context, 'reviewer_wang', 'bypass');
      if (!unit) return null;
      voteOnUnit(profile, context, unit, function (item, i) {
        return i === 0 ? { choice: 'adopt_a' } : { choice: 'reject', reason: i === 1 ? '兩邊的範圍都不對。' : '' };
      });
      return unit;
    },

    /* 同上，實體辨識已經有一項排除於資料集。 */
    exception_excluded: function (profile, context) {
      var unit = SIM_STATES.exceptions_many(profile, context);
      if (unit) settleException(profile, context, unit, 'exclude_from_dataset');
    },

    /* 已定稿的單位：實體辨識採 A 一項、排除一項、例外池採標記員答案一項，關係識別也採標記員答案。 */
    finalized_excluded: function (profile, context) {
      var unit = SIM_STATES.exceptions_many(profile, context);
      if (!unit) return;
      unit.items.slice(1).forEach(function (item, i) {
        settleException(profile, context, unit, i ? 'adopt_annotator' : 'exclude_from_dataset', item);
      });
    },

    /* 有三項待處置的單位（exceptions_many），其中一項實體已經在例外池採用標記員答案。 */
    exception_settled: function (profile, context) {
      var unit = SIM_STATES.exceptions_many(profile, context);
      if (unit) settleException(profile, context, unit, 'adopt_annotator');
      return unit;
    },

    /* 已定稿的單位：同上，之後自訂答案取代整份實體，關係識別採標記員答案。 */
    finalized_custom: function (profile, context) {
      var unit = SIM_STATES.exception_settled(profile, context);
      if (!unit) return;
      var entities = unit.items.filter(function (item) { return item.outKey === 'entity_recognition'; });
      entities.forEach(function (item) { settleException(profile, context, unit, 'custom_answer', item, [entities[0].annotatorValue]); });
      settleException(profile, context, unit, 'adopt_annotator', unit.items[unit.items.length - 1]);
    },

    /* 有三項待處置的單位（exceptions_many），畫面開著的時候，另一個視窗把實體辨識的一項收尾了。 */
    exception_changed: function (profile, context) {
      var unit = SIM_STATES.exceptions_many(profile, context);
      if (unit) profile.afterLoad = function () { settleException(profile, context, unit, 'adopt_annotator'); };
    },

    /* 唯一的仲裁者就是審過這個單位的審核員，所以由負責人裁定，全部裁為「兩者皆非」。 */
    leader_ruled: function (profile, context) {
      var unit = seedReviewedUnit(profile, context, 'reviewer_chen', 'bypass');
      if (!unit) return;
      window.LabelSuiteAnnotationWorkspaceData.submitLeaderAdjudication(profile.id, context.runType, unit.sampleId,
        unit.items.map(function (item) {
          return { annotatorId: unit.identity.annotatorId, itemId: item.outKey + '::' + item.key, choice: 'reject', reason: '' };
        }));
    },

    /* 選了決策之後沒有存進去，那一行留在操作列上方；瀏覽器回報網路恢復（online 事件）時自動存好。 */
    draft_not_saved: function (profile) { profile.draftProblem = 'not_saved'; },

    /* 畫面開著的時候，另一個視窗在同一個單位存過較新的決策：這裡再選就不覆寫，也不再試。 */
    draft_newer: function (profile, context) {
      profile.draftProblem = 'newer';
      profile.afterLoad = function (sampleId) {
        var decisions = {};
        profile.outputs.forEach(function (output) { decisions[output.type] = { decision: 'bypass', corrected: false }; });
        window.LabelSuiteAnnotationWorkspaceData.saveReviewRowDecisionDraft(
          profile.id, context.runType, sampleId, decisions, context.identity);
      };
    },

    /* 審核員兩種輸出類型都選了「通過」之後，標記員刪掉一個實體再送出：實體辨識要重新決定，關係識別照舊。 */
    answer_changed: function (profile, context) {
      var data = window.LabelSuiteAnnotationWorkspaceData;
      var sample = annotatedFirstSample(profile, 3, 2);
      if (!sample) return;
      var annotator = { annotatorId: context.identity.annotatorId };
      function submit(entities) {
        var answer = { previewState: {}, previewEntities: entities, previewTriples: sample.triples };
        data.markSampleSubmitted(profile.id, 'annotator', context.runType, sample.sampleId, answer, '', annotator);
        pause();
        return answer;
      }
      var judged = submit(sample.entities);
      var decisions = {};
      ['entity_recognition', 'relation_identification'].forEach(function (type) {
        decisions[type] = {
          decision: 'approve', corrected: false, answer: data.answerToken(type, data.convertSubmissionAnswer(type, judged)),
        };
      });
      data.saveReviewRowDecisionDraft(profile.id, context.runType, sample.sampleId, decisions, context.identity);
      submit(sample.entities.slice(0, 2));
    },

    /* 同一筆有兩位同名的標記員，第三位的帳號已經刪除；要用一筆有三位標記員的任務。 */
    namesakes: function (profile) {
      profile.people = NAMESAKES;
    },

    /* 標記員的原答案很長：實體與關係是整份預填再加上原文每兩個字一個實體；自由文本是很多行。 */
    long_answers: function (profile, context) {
      var data = window.LabelSuiteAnnotationWorkspaceData;
      var annotator = { annotatorId: context.identity.annotatorId };
      var sample = annotatedFirstSample(profile, 100, 100);
      if (sample) {
        var text = profile.datasetRecords[0][inputColumn(profile)];
        for (var at = 0; at + 2 <= text.length; at += 2) {
          var end = at + 2;
          if (!sample.entities.some(function (entity) { return entity.start < end && at < entity.end; })) {
            sample.entities.push({ text: text.slice(at, end), start: at, end: end, type: sample.types[at / 2 % sample.types.length] });
          }
        }
        data.markSampleSubmitted(profile.id, 'annotator', context.runType, sample.sampleId,
          { previewState: {}, previewEntities: sample.entities, previewTriples: sample.triples }, '', annotator);
        return;
      }
      if (!profile.outputs.some(function (output) { return output.type === 'free_text'; })) return;
      profile.datasetRecords.forEach(function (record, i) {
        data.markSampleSubmitted(profile.id, 'annotator', context.runType, data.getRecordId(record, i), {
          previewState: { free_text: { text: Array.from({ length: 30 }, function (_, n) { return '第 ' + (n + 1) + ' 行：這是標記員寫的內容。'; }).join('\n') } },
          previewEntities: [], previewTriples: [],
        }, '', annotator);
      });
    },

    /* 自由文本的字數上限剛好等於預填的字數。 */
    text_limit: function (profile) {
      var column = Object.keys(profile.fieldRoleMap).filter(function (col) { return profile.fieldRoleMap[col] === 'output'; })[0];
      outputConfig(profile, 'free_text').max_length = profile.datasetRecords[0][column].length;
    },

    /* 實體辨識開啟「允許重疊標記」。 */
    overlap_allowed: function (profile) { outputConfig(profile, 'entity_recognition').allow_overlapping = true; },

    /* 關係類型清單是空的，預填是沒有寫關係的扁平觀點列。 */
    relation_untyped: function (profile) {
      outputConfig(profile, 'relation_identification').relation_types = [];
      profile.datasetRecords.forEach(function (record) {
        record.triples = (record.triples || []).filter(function (triple) { return triple.entity1; }).map(function (triple) {
          return { target_text: triple.entity1.text, aspect_text: triple.entity2.text };
        });
      });
    },

    /* 三種以上的輸出類型，清單順序是自由文本、評分，然後才是任務原本的那幾種。 */
    mixed_outputs: function (profile) {
      profile.outputs = [
        { type: 'free_text', config: { max_length: 100 } },
        { type: 'single_dim', config: { dimension_name: 'readability', min: 1, max: 5, step: 1 } },
      ].concat(profile.outputs);
      Object.assign(profile.fieldRoleMap, { gold_answer: 'output', gold_score: 'output' });
      profile.datasetRecords.forEach(function (record) {
        record.gold_answer = '這一筆的摘要。';
        record.gold_score = 4;
      });
    },
  };

  /* 模擬狀態裡存的草稿、送出、審核與仲裁只留在這一頁的記憶體，不寫進瀏覽器，免得影響平常的畫面。
     這個任務原有的作答不帶進來，每次載入都從模擬的樣子開始；語言、主題這類設定照常寫入。 */
  function keepAnswersInMemory(taskId) {
    var real = window.localStorage;
    var data = new Map();
    function isAnswerKey(key) {
      return /^labelsuite\.(wsSubmissions|wsReviewDecisionDrafts|wsArbitration|wsExceptionPool|prototypeDryRunProgress|guidelineModalSeen)/.test(key);
    }
    for (var i = 0; i < real.length; i += 1) {
      var key = real.key(i);
      if (!isAnswerKey(key) || key.indexOf(taskId) < 0) data.set(key, real.getItem(key));
    }
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        get length() { return data.size; },
        key: function (index) { return Array.from(data.keys())[index] || null; },
        getItem: function (key) { return data.has(key) ? data.get(key) : null; },
        setItem: function (key, value) {
          data.set(key, String(value));
          if (!isAnswerKey(key)) real.setItem(key, value);
        },
        removeItem: function (key) {
          data.delete(key);
          if (!isAnswerKey(key)) real.removeItem(key);
        },
      },
    });
  }

  function applySimState(profile, context) {
    var requested = (new URLSearchParams(window.location.search).get('sim_state') || '').split(',');
    var names = Object.keys(SIM_STATES).filter(function (name) {
      return requested.indexOf(name) >= 0 && (SIM_ROLES[name] || ['annotator']).indexOf(context.role) >= 0;
    });
    if (!names.length) return profile;
    keepAnswersInMemory(profile.id);
    var copy = JSON.parse(JSON.stringify(profile));
    names.forEach(function (name) { SIM_STATES[name](copy, context); });
    return copy;
  }

  window.LabelSuiteWorkspaceDemo = { withTaskBrief: withTaskBrief, applySimState: applySimState, people: people,
    personParts: personParts, accountCode: accountCode, seedLeaderUnits: seedLeaderUnits, changeLeaderReview: changeLeaderReview, NAMESAKES: NAMESAKES };
})();
