(function (global) {
  'use strict';

  /*
   * 品質監控的示範標記。每個任務、每一型各有自己的一份：誰標了哪幾筆、答案是什麼、每句花幾秒。
   * 這裡只放「標記」，不放任何算出來的數字；IAA、清單、排名、風險都由 quality-calc.js 算。
   * 產生方式固定（同一個 seed 永遠得到同一份），所以換語言、重新整理數字都不變。
   * 答案只用來計算，不會出現在畫面上；唯一的例外是邊界分歧的代表範例（規格 05-02 §邊界分歧分析 第 7 條）。
   */

  var PEOPLE = ['Iris Tsai', 'Avery Lin', 'Jordan Wu', 'Morgan Chen', 'Riley Huang', 'Casey Lee'];
  var USUAL_SECONDS = [31, 35, 28, 33, 30, 36];

  /* 每個主題有兩組詞；兩兩組合成一句，兩個詞的位置就是片段的正確位置。 */
  var THEMES = {
    medical: { a: ['阿斯匹靈', '二甲雙胍', '普拿疼', '降血壓藥', '抗組織胺'], b: ['胃出血', '低血糖', '頭暈', '皮膚起疹', '持續咳嗽', '疲倦無力', '食慾下降', '心跳加快'],
      text: ['病人服用', '之後出現', '，已回報主治醫師。'], labels: ['DRUG', 'SYMPTOM'], relation: 'causes' },
    news: { a: ['台積電', '聯發科', '鴻海', '中華電信', '長榮海運'], b: ['新竹園區', '台南市區', '高雄港', '桃園機場', '台中廠區', '花蓮分部', '基隆碼頭', '嘉義據點'],
      text: ['', '宣布將在', '擴大徵才，預計年底前完成。'], labels: ['ORG', 'LOC'], relation: 'located_in' },
    service: { a: ['退款流程', '客服電話', '配送速度', '帳號登入', '發票開立'], b: ['等待太久', '說明不清楚', '處理很快', '一直失敗', '態度親切', '還算順利', '重複確認', '沒有回覆'],
      text: ['客戶反映', '', '，請協助確認後續。'], labels: ['Topic', 'Opinion'], relation: 'has_opinion' },
    review: { a: ['散熱設計', '音質表現', '電池續航', '螢幕亮度', '按鍵手感'], b: ['相當出色', '不如預期', '普普通通', '比上一代好', '讓人失望', '值得推薦', '偶爾不穩', '符合價格'],
      text: ['這款產品的', '', '，用了兩週之後的心得。'], labels: ['Aspect', 'Opinion'], relation: 'has_opinion' },
    translation: { a: ['慢性腎臟病', '隨機對照試驗', '免疫反應', '術後照護', '藥物劑量'], b: ['定義', '流程', '主要風險', '長期效果', '適用對象', '使用限制', '判讀方式', '注意事項'],
      text: ['這段譯文說明', '的', '，語氣和原文大致相同。'], labels: ['Term', 'Topic'], relation: 'describes' },
  };

  function randomFrom(seed) {
    var state = seed >>> 0;
    return function () {
      state = (state + 0x6D2B79F5) >>> 0;
      var value = Math.imul(state ^ (state >>> 15), 1 | state);
      value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }
  function pick(random, list) { return list[Math.floor(random() * list.length)]; }

  function pad(number) { return '#' + (number < 10 ? '0' : '') + number; }

  function buildSamples(theme, count) {
    var source = THEMES[theme];
    var samples = [];
    for (var i = 0; i < count; i += 1) {
      var a = source.a[i % source.a.length];
      var b = source.b[(i + Math.floor(i / source.a.length)) % source.b.length];
      var start = source.text[0].length;
      var second = start + a.length + source.text[1].length;
      samples.push({
        id: pad(i + 1),
        text: source.text[0] + a + source.text[1] + b + source.text[2],
        first: { start: start, end: start + a.length, label: source.labels[0] },
        second: { start: second, end: second + b.length, label: source.labels[1] },
        relation: source.relation,
      });
    }
    return samples;
  }

  function copySpan(span) { return { start: span.start, end: span.end, label: span.label }; }

  /* 標錯一個片段：少標、多標、整段位移或換標籤。 */
  function alterSpan(random, span, theme) {
    var changed = copySpan(span);
    var kind = random();
    if (kind < 0.35) changed.end -= 1;
    else if (kind < 0.65) changed.end += 1;
    else if (kind < 0.8) { changed.start += 1; changed.end += 1; }
    else changed.label = THEMES[theme].labels[span.label === THEMES[theme].labels[0] ? 1 : 0];
    return changed;
  }

  var ANSWERS = {
    single_label: {
      gold: function (random, sample, context) { return pick(random, context.choices); },
      slip: function (random, gold, context) { return pick(random, context.choices.filter(function (choice) { return choice !== gold; })); },
    },
    multi_label: {
      gold: function (random, sample, context) {
        var first = pick(random, context.choices);
        var second = pick(random, context.choices);
        return random() < 0.4 && second !== first ? [first, second] : [first];
      },
      slip: function (random, gold, context) {
        var other = pick(random, context.choices.filter(function (choice) { return gold.indexOf(choice) === -1; }));
        return gold.length > 1 || random() < 0.5 ? gold.slice(1).concat(random() < 0.6 ? other : []) : gold.concat(other);
      },
    },
    single_dim: {
      gold: function (random, sample, context) { return context.scale.min + Math.floor(random() * (context.scale.max - context.scale.min + 1)); },
      slip: function (random, gold, context) { return ANSWERS.single_dim.gold(random, null, context); },
    },
    multi_dim: {
      gold: function (random, sample, context) {
        return context.dimensions.map(function () { return ANSWERS.single_dim.gold(random, sample, context); });
      },
      slip: function (random, gold, context) {
        return gold.map(function (value) { return ANSWERS.single_dim.slip(random, value, context); });
      },
    },
    entity_recognition: {
      gold: function (random, sample) { return [copySpan(sample.first), copySpan(sample.second)]; },
      slip: function (random, gold, context) {
        var index = random() < 0.5 ? 0 : 1;
        if (random() < 0.2) return gold.filter(function (_, i) { return i !== index; });
        return gold.map(function (span, i) { return i === index ? alterSpan(random, span, context.theme) : copySpan(span); });
      },
    },
    relation_identification: {
      gold: function (random, sample) { return [{ subject: copySpan(sample.first), relation: sample.relation, object: copySpan(sample.second) }]; },
      slip: function (random, gold, context) {
        var triple = gold[0];
        if (random() < 0.4) return [{ subject: triple.subject, relation: 'associated_with', object: triple.object }];
        return [{ subject: triple.subject, relation: triple.relation, object: alterSpan(random, triple.object, context.theme) }];
      },
    },
    free_text: {
      gold: function () { return true; },
      slip: function () { return true; },
    },
  };
  ANSWERS.sequence_tagging = ANSWERS.entity_recognition;

  function clamp(value, scale) { return Math.max(scale.min, Math.min(scale.max, value)); }

  /*
   * plan: { seed, slip, samples, people, short, seconds, bias, outliers, choices }
   *   slip 每個人標得不一樣的機率；分數型改成「有幾成的樣本難評」，難評的那幾筆大家的分數才散開；short { 第幾人: 只標前幾筆 }；
   *   bias { 第幾人: 每個分數加多少 }；outliers [[第幾筆, 第幾人, 差多少]]。
   */
  function buildDataset(type, theme, plan, context) {
    var random = randomFrom(plan.seed);
    var samples = buildSamples(theme, plan.samples || 24);
    var people = PEOPLE.slice(0, plan.people || PEOPLE.length);
    var builder = ANSWERS[type];
    var scope = Object.assign({ theme: theme }, context);
    var marks = {};
    people.forEach(function (name) { marks[name] = {}; });
    samples.forEach(function (sample, index) {
      var gold = builder.gold(random, sample, scope);
      var chance = plan.slip;
      if (scope.scale) chance = random() < plan.slip ? 1 : 0;
      people.forEach(function (name, person) {
        var answer = random() < chance ? builder.slip(random, gold, scope) : gold;
        var limit = plan.short && plan.short[person] !== undefined ? plan.short[person] : samples.length;
        if (index >= limit) return;
        var shift = (plan.bias && plan.bias[person]) || 0;
        (plan.outliers || []).forEach(function (outlier) {
          if (outlier[0] === index && outlier[1] === person) shift += answerValue(gold) > (scope.scale.min + scope.scale.max) / 2 ? -outlier[2] : outlier[2];
        });
        if (shift) answer = Array.isArray(answer) ? [clamp(answer[0] + shift, scope.scale)].concat(answer.slice(1)) : clamp(answer + shift, scope.scale);
        marks[name][index] = answer;
      });
    });
    return {
      type: type, samples: samples, marks: marks, labels: scope.labels || [], dimensions: scope.dimensions || [],
      annotators: people.map(function (name, person) { return { id: name, name: name, seconds: (plan.seconds || USUAL_SECONDS)[person] }; }),
    };
  }
  function answerValue(gold) { return Array.isArray(gold) ? gold[0] : gold; }

  /* ── 規格的算例：三個人、十筆，前九筆完全相同，只有第十筆的第三人不同 ── */

  function workedExample(type, context) {
    var dataset = buildDataset(type, 'review', { seed: 11, slip: 0, samples: 10, people: 3, seconds: [30, 32, 34] }, context);
    var third = dataset.marks[PEOPLE[2]];
    if (type === 'single_label') {
      PEOPLE.slice(0, 2).forEach(function (name) { dataset.marks[name][9] = 'positive'; });
      third[9] = 'negative';
    } else if (type === 'multi_label') {
      PEOPLE.slice(0, 2).forEach(function (name) { dataset.marks[name][9] = [context.choices[0], context.choices[1]]; });
      third[9] = [context.choices[0]];
    } else {
      var only = copySpan(dataset.samples[9].first);
      PEOPLE.slice(0, 2).forEach(function (name) { dataset.marks[name][9] = [copySpan(only)]; });
      third[9] = [copySpan(dataset.samples[9].second)];
    }
    return dataset;
  }

  /* 只有一個人標了 5 筆；兩個人都標、但只有 1 筆；其中一個維度只有 1 筆。 */
  function keepOnly(dataset, keep) {
    dataset.annotators.forEach(function (annotator) {
      Object.keys(dataset.marks[annotator.id]).forEach(function (index) { if (Number(index) >= keep) delete dataset.marks[annotator.id][index]; });
    });
    return dataset;
  }
  function withoutDimension(dataset, dimension) {
    dataset.annotators.forEach(function (annotator) {
      Object.keys(dataset.marks[annotator.id]).forEach(function (index) {
        if (Number(index) > 0) dataset.marks[annotator.id][index] = dataset.marks[annotator.id][index].map(function (value, i) { return i === dimension ? null : value; });
      });
    });
    return dataset;
  }

  function rareLabelExample(context, plan) {
    var refund = context.choices.filter(function (key) { return /refund$/.test(key); })[0];
    var common = context.choices.filter(function (key) { return key !== refund && key !== 'quality'; });
    var dataset = buildDataset('multi_label', 'review', plan, Object.assign({}, context, { choices: common }));
    PEOPLE.slice(0, 4).forEach(function (name) { dataset.marks[name][3] = dataset.marks[name][3].concat(refund); });
    return dataset;
  }

  /* 每個任務的示範標記。seed 與 slip 是挑過的，讓結果和分析列表的 IAA 狀態一致；改數字之前先看算出來的結果。 */
  var PLANS = {
    /* 第三位標得太快、最後一位只標了 8 筆 */
    T001: { theme: 'medical', types: {
      single_label: { seed: 39, slip: 0.04, seconds: [31, 35, 12, 33, 30, 36], short: { 5: 8 } },
    } },
    /* 試標 R1 已完成、但只有 1 筆，IAA 無法判定（和 task-detail.data.js 一致） */
    T002: { theme: 'medical', types: {
      multi_label: { seed: 1, slip: 0, samples: 1, people: 3 },
    } },
    /* 第五位只標了 9 筆 */
    T007: { theme: 'review', types: {
      entity_recognition: { seed: 14, slip: 0.1, short: { 4: 9 } },
    } },
    T008: { theme: 'medical', types: {
      relation_identification: { seed: 8, slip: 0.14, seconds: [65, 72, 25, 60, 68, 70] },
    } },
    /* 關係識別還沒有試標資料，所以整頁是空狀態 */
    T010: { theme: 'medical', types: {
      entity_recognition: { seed: 23, slip: 0.16 },
    } },
    T013: { theme: 'review', types: {
      entity_recognition: { seed: 339, slip: 0.14 },
      relation_identification: { seed: 12, slip: 0.12, seconds: [65, 72, 25, 60, 68, 70] },
      multi_dim: { seed: 10, slip: 0.18, seconds: [[16, 18], [17, 19], [15, 17], [16, 17], [18, 18], [15, 16]] },
    } },
    /* 最後一位只標了 3 筆 */
    T101: { theme: 'news', types: {
      multi_label: { seed: 20, slip: 0.14, short: { 5: 3 } },
    } },
    T102: { theme: 'review', types: {
      multi_dim: { seed: 17, slip: 0.18, seconds: [[16, 18], [17, 19], [6, 6], [16, 17], [18, 18], [15, 16]], outliers: [[6, 3, 4]] },
    } },
    T103: { theme: 'news', types: {
      sequence_tagging: { seed: 2, slip: 0.54, seconds: [52, 60, 20, 48, 50, 54] },
    } },
    T104: { theme: 'medical', types: {
      relation_identification: { seed: 206, slip: 0.12 },
    } },
    /* 四位各送出 40 筆，每句 10、30、30、30 秒（05-02-S218） */
    T105: { theme: 'service', types: {
      single_label: { seed: 9, slip: 0.04, people: 4, samples: 40, seconds: [10, 30, 30, 30] },
    } },
    T106: { theme: 'news', types: {
      entity_recognition: { seed: 1, slip: 0.26, seconds: [52, 60, 20, 48, 50, 54] },
    } },
    T107: { theme: 'service', types: {
      entity_recognition: { seed: 111, slip: 0.26 },
      single_label: { seed: 19, slip: 0.04, people: 4, short: { 3: 9 } },
      free_text: { seed: 1, slip: 0 },
    } },
    T108: { theme: 'translation', types: {
      single_dim: { seed: 37, slip: 0.14, people: 3, outliers: [[6, 2, 3]] },
    } },
    T109: { theme: 'service', types: { free_text: { seed: 1, slip: 0 } } },
    T113: { theme: 'translation', types: {
      multi_dim: { seed: 22, slip: 0.06, seconds: [[31], [35], [28], [33], [30], [36]] },
    } },
    T114: { theme: 'translation', types: {
      multi_dim: { seed: 14, slip: 0.18, seconds: [[10, 11, 12], [12, 12, 13], [9, 10, 9], [11, 11, 12], [10, 10, 11], [12, 13, 12]] },
    } },
    /* 第四位的 Fluency 一律偏高、Style 特別慢（05-02-S151） */
    T115: { theme: 'translation', types: {
      multi_dim: { seed: 28, slip: 0.18, seconds: [[8, 8, 9, 9], [9, 9, 9, 8], [8, 7, 8, 8], [8, 9, 9, 30], [9, 8, 8, 8], [8, 8, 9, 9]], bias: { 3: 3 }, samples: 14 },
    } },
    T116: { theme: 'medical', types: {
      single_label: { seed: 12, slip: 0.02, people: 2 },
    } },
    /* 八型都有 */
    T117: { theme: 'service', types: {
      single_label: { seed: 15, slip: 0.04 },
      multi_label: { seed: 34, slip: 0.08 },
      single_dim: { seed: 11, slip: 0.3, outliers: [[9, 1, 3]] },
      multi_dim: { seed: 8, slip: 0.14, seconds: [[16, 18], [17, 19], [15, 17], [16, 17], [18, 18], [15, 16]] },
      sequence_tagging: { seed: 478, slip: 0.54, people: 4, short: { 3: 4 } },
      entity_recognition: { seed: 207, slip: 0.24 },
      relation_identification: { seed: 327, slip: 0.16 },
      free_text: { seed: 1, slip: 0 },
    } },
    /* 「服務 › 退換貨」只被選了 4 次，「品質」一次都沒有（05-02-S93、S94） */
    T118: { theme: 'review', types: { multi_label: { build: function (context) { return rareLabelExample(context, { seed: 16, slip: 0.1 }); } } } },
    T119: { theme: 'review', types: {
      single_label: { seed: 136, slip: 0.1 },
      single_dim: { seed: 22, slip: 0.26 },
      multi_dim: { seed: 28, slip: 0.22, seconds: [[16, 18], [17, 19], [15, 17], [16, 17], [18, 18], [15, 16]] },
      relation_identification: { seed: 5, slip: 0.14 },
    } },
    /* 最後一位特別慢 */
    T120: { theme: 'translation', types: {
      single_dim: { seed: 9, slip: 0.1, seconds: [30, 30, 30, 30, 30, 130] },
    } },
    /* 無法計算的兩種原因，以及多維度少一個維度 */
    T121: { theme: 'translation', types: {
      single_label: { build: function (context) { return keepOnly(buildDataset('single_label', 'translation', { seed: 3, slip: 0, samples: 5, people: 1 }, context), 5); } },
      sequence_tagging: { build: function (context) { return keepOnly(buildDataset('sequence_tagging', 'translation', { seed: 4, slip: 0, samples: 5, people: 2 }, context), 1); } },
      multi_dim: { build: function (context) {
        return withoutDimension(buildDataset('multi_dim', 'translation', { seed: 9, slip: 0.06, seconds: [[10, 11, 12], [12, 12, 13], [9, 10, 9], [11, 11, 12], [10, 10, 11], [12, 13, 12]] }, context), 1);
      } },
    } },
    T122: { theme: 'review', types: {
      single_label: { build: function (context) { return workedExample('single_label', context); } },
      multi_label: { build: function (context) { return workedExample('multi_label', context); } },
      entity_recognition: { build: function (context) { return workedExample('entity_recognition', context); } },
    } },
  };

  /* 標記作業區有真的標記時（T014），直接用那一份，不另外編。 */
  function fromWorkspace(taskId, type) {
    var api = global.LabelSuiteAnnotationWorkspaceData;
    var profile = api && api.resolveTaskProfile(taskId);
    if (type !== 'single_label' || !profile) return null;
    var units = api.listReviewUnits(taskId, 'dry_run');
    var ids = [];
    var people = [];
    var marks = {};
    units.forEach(function (unit) {
      if (ids.indexOf(unit.sampleId) === -1) ids.push(unit.sampleId);
      if (people.indexOf(unit.annotatorId) === -1) { people.push(unit.annotatorId); marks[unit.annotatorId] = {}; }
      var submission = api.getSubmission(taskId, 'annotator', 'dry_run', unit.sampleId, { annotatorId: unit.annotatorId });
      var selected = submission && submission.previewState && submission.previewState[type] && submission.previewState[type].selected;
      if (selected) marks[unit.annotatorId][ids.indexOf(unit.sampleId)] = selected;
    });
    if (!people.some(function (id) { return Object.keys(marks[id]).length; })) return null;
    return {
      type: type, labels: [], dimensions: [], marks: marks,
      samples: ids.map(function (id) {
        var record = profile.datasetRecords.filter(function (item, index) { return api.getRecordId(item, index) === id; })[0];
        return { id: id, text: textOf(record) };
      }),
      annotators: people.map(function (id, index) { return { id: id, name: id, seconds: USUAL_SECONDS[index] }; }),
    };
  }
  function textOf(record) { return (record && record.text) || ''; }

  function forTask(taskId, type, context) {
    var plan = PLANS[taskId];
    if (!plan) return fromWorkspace(taskId, type);
    var own = plan.types[type];
    if (!own) return null;
    if (own.build) return own.build(context);
    return buildDataset(type, plan.theme, own, context);
  }

  /* 審核紀錄的示範：每一型改過答案的樣本。後面的人還沒全部審完，最後一位完全沒審過。 */
  function reviewsFor(taskId, datasets) {
    var random = randomFrom(Object.keys(PLANS).indexOf(taskId) + 101);
    var share = [1, 0.9, 0.75, 0.6, 0.5, 0];
    var people = [];
    Object.keys(datasets).forEach(function (type) {
      datasets[type].annotators.forEach(function (annotator) { if (people.indexOf(annotator.id) === -1) people.push(annotator.id); });
    });
    return people.map(function (id, person) {
      var types = Object.keys(datasets).filter(function (type) { return Object.keys(datasets[type].marks[id] || {}).length; });
      var completed = Math.max.apply(null, types.map(function (type) { return Object.keys(datasets[type].marks[id]).length; }).concat(0));
      var isLast = people.length > 2 && person === people.length - 1;
      var reviewed = isLast ? 0 : Math.round(completed * share[person]);
      var perType = {};
      var any = {};
      types.forEach(function (type) {
        var count = Math.min(reviewed, Object.keys(datasets[type].marks[id]).length);
        perType[type] = { modified: 0, reviewed: count };
        for (var i = 0; i < count; i += 1) if (random() < 0.12) { perType[type].modified += 1; any[i] = true; }
      });
      return { id: id, completed: completed, reviewed: reviewed, types: perType, total: Object.keys(any).length };
    });
  }

  function hasPlan(taskId) { return Object.prototype.hasOwnProperty.call(PLANS, taskId); }

  global.LabelSuiteDatasetQualityData = { forTask: forTask, reviewsFor: reviewsFor, hasPlan: hasPlan, buildDataset: buildDataset };
}(window));
