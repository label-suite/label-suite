/* annotation-workspace.demo.js
 * 標記工作區的示範資料：每個任務的任務目標與操作指引，以及 `sim_state` 模擬的畫面狀態。
 * 必須在 annotation-workspace.data.js 之後、annotation-workspace.config.js 之前載入。
 */
(function () {
  'use strict';

  /* 每個示範任務自己的任務目標與操作指引（規格 04-02 §右欄：說明與檔案、操作紀錄 第 6 條）。
     這裡只是資料：頁面讀任務帶著的內容，不看輸出類型。T018 刻意沒有設，右欄只顯示任務名稱。 */
  var TASK_BRIEFS = {
    T001: {
      goal: { zh: '判斷每一則就醫回饋對醫療服務的態度，選出一個標籤。', en: 'Judge how each piece of patient feedback feels about the care, and choose one label.' },
      instructions: { zh: '先讀完全文再選。好壞都提到時，看整體比較偏哪一邊；兩邊差不多就選 neutral。', en: 'Read the whole text before choosing. When it is mixed, go with the side it leans to; choose neutral when neither side is stronger.' },
    },
    T002: {
      goal: { zh: '找出病友在癌症歷程裡表達的情緒，最多選三個。', en: 'Find the emotions a patient expresses during cancer care. Choose up to three.' },
      instructions: { zh: '只選文字看得出來的情緒，不要猜他沒說的。超過三個時，留下最強烈的三個。', en: 'Choose only the emotions the text shows; do not guess at others. If there are more than three, keep the strongest ones.' },
    },
    T003: {
      goal: { zh: '從標籤樹選出病人的情緒，以及這段文字發生的照護情境。', en: 'From the label tree, choose the patient’s emotions and the care situation the text describes.' },
      instructions: { zh: '盡量選到最下面一層。情緒和照護情境都有提到時，兩邊都要選。', en: 'Go down to the lowest level you can. When the text mentions both an emotion and a care situation, choose from both.' },
    },
    T004: {
      goal: { zh: '評估一般民眾讀這段衛教文字有多容易懂。', en: 'Rate how easy this health text is for the general public to read.' },
      instructions: { zh: '1 分是很難懂，5 分是一讀就懂。專有名詞多、句子長，分數就低。', en: '1 is very hard to understand and 5 is clear at first reading. Many technical terms and long sentences lower the score.' },
    },
    T005: {
      goal: { zh: '比對原文和譯文，分別評流暢度、忠實度與連貫性。', en: 'Compare the translation with its source and score fluency, adequacy and coherence.' },
      instructions: { zh: '三個分數分開評，不要互相影響。先只看譯文評流暢度，再對照原文評另外兩個。', en: 'Score the three separately. Rate fluency from the translation alone, then check the source for the other two.' },
    },
    T006: {
      goal: { zh: '標出新聞句子裡的人名、組織、地點與時間。', en: 'Mark the people, organisations, places and times in each news sentence.' },
      instructions: { zh: '圈選完整的名稱，不要包含職稱與標點。同一個名稱出現幾次就標幾次。', en: 'Select the full name without titles or punctuation. Mark a name every time it appears.' },
    },
    T007: {
      goal: { zh: '標出評論談的產品、它的哪一個面向，以及評論者的看法。', en: 'Mark the product a review talks about, the aspect it mentions, and the opinion.' },
      instructions: { zh: '產品標 target，面向標 aspect，看法標 opinion。看法只圈評價的字，不要連面向一起圈。', en: 'Use target for the product, aspect for the feature and opinion for the view. Select only the words of judgement as the opinion.' },
    },
    T008: {
      goal: { zh: '從已標好的醫療實體裡找出關係，例如哪個疾病導致哪個症狀。', en: 'Find the relations between the medical entities already marked, such as which disease causes which symptom.' },
      instructions: { zh: '只標文本明白寫出的關係。先選起因的一端，再選關係的字，最後選結果的一端。', en: 'Mark only the relations the text states. Select the source entity first, then the relation words, then the other entity.' },
    },
    T009: {
      goal: { zh: '把醫療新聞寫成一段摘要。', en: 'Write a short summary of each medical news text.' },
      instructions: { zh: '寫出主要的事實與數字，不要加自己的評論。背景參考只用來確認內容，不要照抄。', en: 'Keep the main facts and figures and leave out your own comments. Use the background reference to check facts, not to copy from.' },
    },
    T010: {
      goal: { zh: '標出醫療文本裡的實體，再把有關係的兩個實體連成三元組。', en: 'Mark the entities in each medical text, then link the related ones into triples.' },
      instructions: { zh: '先標完所有實體，再建立關係。同一個實體出現幾次就標幾次；只連文本明白寫出的關係。', en: 'Mark all the entities before you build relations. Mark an entity every time it appears, and link only the relations the text states.' },
    },
    T011: {
      goal: { zh: '判斷第一段能不能推論出第二段。', en: 'Judge whether the second text follows from the first.' },
      instructions: { zh: '能推論選 entailment，互相矛盾選 contradiction，看不出來選 neutral。只根據這兩段判斷。', en: 'Choose entailment if it follows, contradiction if they conflict, and neutral if you cannot tell. Use only these two texts.' },
    },
    T012: {
      goal: { zh: '根據背景參考，回答病友的問題。', en: 'Answer the patient’s question from the background reference.' },
      instructions: { zh: '只寫背景參考裡有的內容。找不到答案時，直接寫資料沒有提到。', en: 'Use only what the background reference says. If the answer is not there, say that the material does not mention it.' },
    },
    T013: {
      goal: { zh: '在留言串裡標出評論對象、面向與意見，連成三元組，再評整串的情緒分數。', en: 'In each comment thread, mark the target, aspect and opinion, link them into triples, then score the emotion of the whole thread.' },
      instructions: { zh: '先標實體，再連關係，最後評 valence（正負）與 arousal（激動程度）。一次圈選不要跨兩則留言。', en: 'Mark the entities, link the relations, then score valence (negative to positive) and arousal (calm to excited). Keep each selection within one comment.' },
    },
    T014: {
      goal: { zh: '判斷每一則餐廳評論的態度，選出一個標籤。', en: 'Judge the attitude of each restaurant review and choose one label.' },
      instructions: { zh: '判準寫在「情感分類標記判準.md」。拿不準時先看判準，不要憑感覺選。', en: 'The criteria are in “情感分類標記判準.md”. Check them when you are unsure; do not choose by feel.' },
    },
    T015: {
      goal: { zh: '判斷每一則餐廳評論的態度，選出一個標籤。', en: 'Judge the attitude of each restaurant review and choose one label.' },
      instructions: { zh: '判準寫在「情感分類標記判準.md」。拿不準時先看判準，不要憑感覺選。', en: 'The criteria are in “情感分類標記判準.md”. Check them when you are unsure; do not choose by feel.' },
    },
    T016: {
      goal: { zh: '判斷每一則餐廳評論的態度，選出一個標籤。', en: 'Judge the attitude of each restaurant review and choose one label.' },
      instructions: { zh: '判準寫在「情感分類標記判準.md」。拿不準時先看判準，不要憑感覺選。', en: 'The criteria are in “情感分類標記判準.md”. Check them when you are unsure; do not choose by feel.' },
    },
    T019: {
      goal: { zh: '判斷每一則餐廳評論的態度，再標出它談到的面向、意見、地點與時間。', en: 'Judge the attitude of each restaurant review, then mark the aspects, opinions, places and times it mentions.' },
      instructions: { zh: '先選整體態度，再標面向與意見並連成三元組，最後標地點與時間。同一個詞在兩個區塊都要標時，兩邊各標一次。', en: 'Choose the overall attitude, mark aspects and opinions and link them, then mark places and times. When both parts need the same words, mark them in each.' },
    },
  };

  function withTaskBrief(profile) {
    return Object.assign({}, profile, { brief: TASK_BRIEFS[profile.id] || null });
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
    finalized_mixed: ['reviewer'],
    dispute_items: ['reviewer'],
    pair_dispute: ['reviewer'],
    finalized_excluded: ['reviewer'],
    finalized_custom: ['reviewer'],
    vote_during_edit: ['reviewer'],
    lead_time_unknown: ['reviewer'],
    exceptions_many: ['project_leader'],
    exception_excluded: ['project_leader'],
    exception_settled: ['project_leader'],
    exception_changed: ['project_leader'],
    leader_ruled: ['project_leader'],
  };

  function pause() {
    var from = Date.now();
    while (Date.now() - from < 2) { /* 下一筆紀錄的時間要比較晚，操作紀錄才排得出先後 */ }
  }

  /* 替同時有實體辨識與關係識別的任務準備第一筆的一個審核單位：標記員送出三個實體與兩筆
     三元組，審核員改掉一個實體的類型、刪掉一個。回傳爭議項。 */
  function seedReviewedUnit(profile, context, reviewerId, relationDecision) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var types = (outputConfig(profile, 'entity_recognition').entities || []).map(function (entity) { return entity.name; });
    if (!types.length || !outputConfig(profile, 'relation_identification').relation_types) return null;
    var record = profile.datasetRecords[0];
    var sampleId = data.getRecordId(record, 0);
    var lists = Object.keys(record).map(function (col) { return record[col]; }).filter(isPositionedList);
    function halfOpen(slot) { return { text: slot.text, start: slot.start, end: slot.start + slot.text.length }; }
    function named(slot) { return slot.text + ' (' + slot.start + ',' + slot.end + ')'; }
    var entities = lists.filter(function (list) { return !list[0].entity1; })[0].slice(0, 3).map(function (entity) {
      return Object.assign(halfOpen(entity), { type: entity.type });
    });
    var triples = lists.filter(function (list) { return list[0].entity1; })[0].slice(0, 2).map(function (triple) {
      var e1 = halfOpen(triple.entity1), rel = halfOpen(triple.relation), e2 = halfOpen(triple.entity2);
      return {
        subj: named(e1), rel: named(rel), relStart: rel.start, relEnd: rel.end, obj: named(e2), relType: triple.relation_type,
        subjStart: e1.start, subjEnd: e1.end, objStart: e2.start, objEnd: e2.end,
      };
    });
    var retyped = Object.assign({}, entities[1], { type: types.filter(function (type) { return type !== entities[1].type; })[0] });
    return submitReviewedUnit(profile, context, sampleId, reviewerId,
      { previewState: {}, previewEntities: entities, previewTriples: triples },
      {
        previewState: {}, previewEntities: [entities[0], retyped], previewTriples: triples,
        decisions: { entity_recognition: 'modify', relation_identification: relationDecision },
        reasons: { entity_recognition: '第二個實體的類型標錯，第三個不是實體。', relation_identification: '' },
      });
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

  /* 專案負責人收尾一個爭議項，沒指定就是第二個。 */
  function settleException(profile, context, unit, action, item, value) {
    var data = window.LabelSuiteAnnotationWorkspaceData;
    var target = item || unit.items[1];
    data.resolveExceptionPoolItem(profile.id, context.runType, unit.sampleId, unit.identity,
      data.exceptionPoolKeyFor(target), action, value || target.annotatorValue, '');
    pause();
  }

  /* 仲裁者對每個爭議項投一票；choose 回傳 { choice, reason }。 */
  function voteOnUnit(profile, context, unit, choose) {
    window.LabelSuiteAnnotationWorkspaceData.submitArbitration(
      profile.id, context.runType, unit.sampleId, { annotatorId: unit.identity.annotatorId, reviewerId: 'reviewer_chen' },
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

  var SIM_STATES = {
    /* 任務設定沒有任何輸出類型。 */
    task_incomplete: function (profile) { profile.outputs = []; },

    /* 說明檔案清單裡的 PDF 打不開。 */
    guideline_broken: function (profile) {
      profile.guidelineFiles.forEach(function (file) { if (file.type === 'pdf') file.unavailable = true; });
    },

    /* 任務要求先讀說明。T014～T016 有兩份 Markdown。 */
    guideline_gate: function (profile) { profile.forceShowGuideline = true; },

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
        }), []);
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

  window.LabelSuiteWorkspaceDemo = { withTaskBrief: withTaskBrief, applySimState: applySimState };
})();
