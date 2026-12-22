/* annotation-workspace.demo.js
 * 標記工作區的示範資料：每個任務的任務目標與操作指引，以及 `sim_state` 模擬的畫面狀態。
 * 必須在 annotation-workspace.data.js 之後、annotation-workspace.config.js 之前載入。
 */
(function () {
  'use strict';

  /* 右欄「任務說明」的內容（規格 04-02 §右欄：說明與檔案、操作紀錄 第 6 條）。 */
  var BRIEF_BY_OUTPUT_TYPE = {
    single_label: {
      goal: { zh: '替每一筆文本選出最符合的一個標籤。', en: 'Give each text the one label that fits it best.' },
      instructions: { zh: '先讀完全文再選。只看文本寫到的內容，不要用自己的經驗推測。', en: 'Read the whole text before choosing. Judge only what the text says, not your own experience.' },
    },
    multi_label: {
      goal: { zh: '替每一筆文本找出所有符合的標籤。', en: 'Find every label that fits each text.' },
      instructions: { zh: '同時符合好幾個標籤時都要選。拿不準的標籤不要選。', en: 'Choose all the labels that fit. Leave out any label you are unsure about.' },
    },
    single_dim: {
      goal: { zh: '替每一筆文本評一個分數。', en: 'Give each text one score.' },
      instructions: { zh: '分數越高代表程度越高。同一批資料請用同一把尺。', en: 'A higher score means a higher degree. Use the same scale for the whole batch.' },
    },
    multi_dim: {
      goal: { zh: '替每一筆文本的每個維度各評一個分數。', en: 'Score each text on every dimension.' },
      instructions: { zh: '每個維度分開判斷，一個維度的分數不影響另一個。', en: 'Judge each dimension on its own. One score does not affect another.' },
    },
    sequence_tagging: {
      goal: { zh: '標出文本裡的每一個名稱，並選出它的類型。', en: 'Mark every name in the text and choose its type.' },
      instructions: { zh: '圈選完整的名稱，不要包含前後的標點。同一個名稱出現幾次就標幾次。', en: 'Select the full name without the punctuation around it. Mark a name every time it appears.' },
    },
    entity_recognition: {
      goal: { zh: '標出文本裡的每一個實體，並選出它的類型。', en: 'Mark every entity in the text and choose its type.' },
      instructions: { zh: '圈選完整的實體，不要包含前後的標點。同一個實體出現幾次就標幾次。', en: 'Select the full entity without the punctuation around it. Mark an entity every time it appears.' },
    },
    relation_identification: {
      goal: { zh: '找出實體之間的關係，建立三元組。', en: 'Find how the entities are related and build triples.' },
      instructions: { zh: '只標文本明白寫出的關係。沒有寫出來的關係不要補。', en: 'Mark only the relations the text states. Do not add relations it does not state.' },
    },
    free_text: {
      goal: { zh: '依題目內容寫出一段回答。', en: 'Write an answer based on the content.' },
      instructions: { zh: '用完整的句子回答。只寫題目與背景參考裡有的內容。', en: 'Answer in full sentences. Use only what the content and the background reference say.' },
    },
  };

  function taskBrief(profile) {
    var keys = (profile.outputs || []).map(function (output) { return output.type; });
    /* 有好幾種輸出類型時，取最後一種：它是前面幾種的結果。 */
    return BRIEF_BY_OUTPUT_TYPE[keys[keys.length - 1]] || null;
  }

  /* ── sim_state：平常走不到的畫面狀態 ──────────────────────────────
     可以用逗號疊加，例如 `sim_state=pair,prefill_skipped`；只對標記員視角有作用。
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
    pair: function (profile) {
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
        return out;
      });
    },

    /* 項目對的第一筆缺了第二段的內容。 */
    pair_incomplete: function (profile) {
      SIM_STATES.pair(profile);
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
        var rows = [broken(length - 2, length + 5, segment), broken(5, 3, segment)];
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
      delete profile.fieldRoleMap.relation_types;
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

  /* 模擬狀態裡存的草稿與送出只留在這一頁的記憶體，不寫進瀏覽器，免得影響平常的畫面。 */
  function keepAnswersInMemory() {
    var memory = {};
    var realGet = Storage.prototype.getItem;
    var realSet = Storage.prototype.setItem;
    function isAnswerKey(key) { return /^labelsuite\.(wsSubmissions|prototypeDryRunProgress|guidelineModalSeen)/.test(key); }
    Storage.prototype.getItem = function (key) {
      if (!isAnswerKey(key)) return realGet.call(this, key);
      return Object.prototype.hasOwnProperty.call(memory, key) ? memory[key] : null;
    };
    Storage.prototype.setItem = function (key, value) {
      if (isAnswerKey(key)) memory[key] = String(value);
      else realSet.call(this, key, value);
    };
  }

  function applySimState(profile, context) {
    var requested = (new URLSearchParams(window.location.search).get('sim_state') || '').split(',');
    var names = Object.keys(SIM_STATES).filter(function (name) { return requested.indexOf(name) >= 0; });
    if (!names.length || context.role !== 'annotator') return profile;
    keepAnswersInMemory();
    var copy = JSON.parse(JSON.stringify(profile));
    names.forEach(function (name) { SIM_STATES[name](copy, context); });
    return copy;
  }

  window.LabelSuiteWorkspaceDemo = { taskBrief: taskBrief, applySimState: applySimState };
})();
