(function (global) {
  'use strict';

  /*
   * 品質監控的逐型 IAA 報告（規格 05-02 §看逐型 IAA 報告、§任務層級的達標徽章）。
   * 每一型只算一次結果（resolve），卡片與任務層級的徽章都讀那一份，不另外寫死達標與否。
   * 判定用的預設門檻只來自 OUTPUT_TYPE_IAA_REGISTRY（task-config.data.js）；負責人填了目標門檻就用填的。
   */

  /* 只顯示、不參與判定的另一階與參考線。 */
  var SINGLE_DIM_STRICT = 0.8;
  var MULTI_DIM_RECOMMENDED = 0.75;
  var ENTITY_RELAXED_REFERENCE = 0.7;
  var RELATION_HIGH_QUALITY_REFERENCE = 0.8;

  var RARE_LABEL_MINIMUM = 5;
  var SMALL_SAMPLE_MINIMUM = 5;
  var MINIMUM_UNITS = 2;

  /* 沒有自動指標（自由文字）與還沒有門檻（序列標註）的型別都不進分母，但原因不同，文案不共用。 */
  var NOT_GATED = ['free_text', 'sequence_tagging'];

  var STAR_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
  var CHEVRON_ICON = '<svg class="alt-toggle-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /* 用原值比，不先四捨五入；只容許浮點加總的誤差。 */
  function meets(value, threshold) { return value + 1e-9 >= threshold; }

  /* ── 結果 ──────────────────────────────────────────────────────── */

  function shortageOf(data) {
    if (data.n !== undefined && data.n < MINIMUM_UNITS) return 'annotators';
    if (data.samples !== undefined && data.samples < MINIMUM_UNITS) return 'samples';
    return null;
  }

  /* 單一標籤的值、標記員數與樣本數都從標記資料算，三個一起換；那份資料還沒有這個任務時才用示範值。 */
  function withComputedAlpha(data, computed) {
    if (!computed) return data;
    if (computed.computable && computed.units >= MINIMUM_UNITS) {
      return { value: computed.alpha, n: computed.raters, samples: computed.units };
    }
    return data;
  }

  function resolveDimensions(data, dimensions) {
    return dimensions.map(function (dimension, index) {
      var entry = data.dimensions[index] || {};
      var reason = shortageOf(entry);
      return { name: dimension.name, value: reason ? null : entry.value, reason: reason };
    });
  }

  /* 回傳 null 表示這一型還沒有試標資料。 */
  function resolve(type, context) {
    var data = (context.meta.iaaData || {})[type];
    if (type === 'single_label') data = withComputedAlpha(data, context.computeAlpha());
    if (!data) return null;

    var targets = context.meta.targetThresholds || {};
    var result = {
      type: type,
      n: data.n,
      value: null,
      reason: shortageOf(data),
      threshold: targets[type] !== undefined ? targets[type] : context.registry[type].defaultThreshold,
      gated: NOT_GATED.indexOf(type) === -1,
      excludedLabels: [],
    };

    if (!result.reason && type === 'multi_dim') {
      result.dimensions = resolveDimensions(data, context.config(type).dimensions || []);
      var usable = result.dimensions.filter(function (dimension) { return dimension.value !== null; });
      if (usable.length) {
        result.value = usable.reduce(function (sum, dimension) { return sum + dimension.value; }, 0) / usable.length;
      }
    } else if (!result.reason) {
      result.value = data.value === undefined ? null : data.value;
    }

    if (type === 'multi_label') {
      var labels = context.labelCounts();
      result.excludedLabels = labels
        .filter(function (label) { return label.count < RARE_LABEL_MINIMUM; })
        .map(function (label) { return label.name; });
      if (labels.length && result.excludedLabels.length === labels.length) result.value = null;
    }

    result.pass = result.gated && result.value !== null && meets(result.value, result.threshold);
    return result;
  }

  function resolveAll(outputs, context) {
    var results = {};
    outputs.forEach(function (type) { results[type] = type === 'free_text' ? null : resolve(type, context); });
    return results;
  }

  function gatedTypes(outputs) {
    return outputs.filter(function (type, index) {
      return outputs.indexOf(type) === index && NOT_GATED.indexOf(type) === -1;
    });
  }

  /* 有型別要判定、卻還沒有它的試標資料，就是試標還沒完成。 */
  function isPending(outputs, results) {
    return gatedTypes(outputs).some(function (type) { return !results[type]; });
  }

  function summaryBadge(outputs, results, context) {
    var gated = gatedTypes(outputs);
    var distinct = outputs.filter(function (type, index) { return outputs.indexOf(type) === index; });
    if (!gated.length) return { tone: 'neutral', text: context.t('iaaNotApplicableBadge') };
    if (isPending(outputs, results)) {
      return { tone: 'neutral', text: context.fmt(context.t('iaaPendingBadgeFmt'), { y: gated.length }) };
    }
    var passed = gated.filter(function (type) { return results[type].pass; }).length;
    var excluded = distinct.length - gated.length;
    return {
      tone: passed === gated.length ? 'pass' : 'fail',
      text: context.fmt(context.t('iaaCompositeBadgeFmt'), { x: passed, y: gated.length })
        + (excluded > 0 ? context.fmt(context.t('iaaExcludedSuffixFmt'), { N: excluded }) : ''),
    };
  }

  /* ── 分數卡 ────────────────────────────────────────────────────── */

  function toneOf(value, threshold) {
    if (value === null || threshold === null || threshold === undefined) return '';
    return meets(value, threshold) ? 'pass' : 'fail';
  }

  /* row: { key, threshold, judged, decides }。judged 為 false 的是參考線，不寫通過或未達。 */
  function thresholdItem(row, value, context) {
    var tone = row.judged ? toneOf(value, row.threshold) : '';
    var item = el('span', 'iaa-threshold-item');
    item.appendChild(el('span', 't-dot t-dot-' + (tone || 'neutral')));
    var label = context.fmt(context.t('iaaReport.' + row.key), { threshold: row.threshold.toFixed(2) })
      + (row.decides ? context.t('iaaReport.decides') : '');
    var text = el('span', '', label);
    if (tone) {
      text.appendChild(document.createTextNode(/）$/.test(label) ? '— ' : ' — '));
      text.appendChild(el('strong', 't-' + tone, context.t(tone === 'pass' ? 'tPass' : 'tFail')));
    }
    item.appendChild(text);
    return item;
  }

  function uncomputableText(reason, context) {
    if (reason === 'annotators') return context.t('iaaReport.tooFewAnnotators');
    if (reason === 'samples') return context.t('iaaReport.tooFewSamples');
    return context.t('iaaNotComputable');
  }

  function scoreCard(view, context) {
    var hasValue = view.value !== null;
    var tone = toneOf(view.value, view.threshold);
    var card = el('div', 'iaa-score-card' + (tone ? ' card-' + tone : ''));
    card.appendChild(el('div', 'iaa-card-label', view.label));
    card.appendChild(el('div', 'iaa-card-value' + (tone ? ' ' + tone : '') + (hasValue ? '' : ' is-text'),
      hasValue ? view.value.toFixed(2) : uncomputableText(view.reason, context)));
    card.appendChild(el('div', 'iaa-card-calc', view.calc));
    if (hasValue) {
      var track = el('div', 'iaa-bar-wrap');
      var fill = el('div', 'iaa-bar-fill' + (tone ? ' ' + tone : ''));
      fill.style.width = Math.max(0, Math.min(1, view.value)) * 100 + '%';
      track.appendChild(fill);
      card.appendChild(track);
    }
    var row = el('div', 'iaa-threshold-row');
    (view.rows || []).forEach(function (item) { row.appendChild(thresholdItem(item, view.value, context)); });
    if (hasValue && view.n !== undefined && view.n < SMALL_SAMPLE_MINIMUM) {
      row.appendChild(el('span', 'badge badge-neutral small-sample-badge', context.t('iaaSmallSampleBadge')));
    }
    if (row.childNodes.length) card.appendChild(row);
    return card;
  }

  function grid(cards) {
    var node = el('div', 'iaa-score-grid' + (cards.length === 1 ? ' iaa-score-grid-1' : ''));
    cards.forEach(function (card) { node.appendChild(card); });
    return node;
  }

  /* 維度名稱的第一個字母彼此不同就用字母，否則用全名。 */
  function shortNames(dimensions) {
    var letters = dimensions.map(function (dimension) { return dimension.name.charAt(0).toUpperCase(); });
    var distinct = letters.every(function (letter, index) { return letters.indexOf(letter) === index; });
    return distinct ? letters : dimensions.map(function (dimension) { return dimension.name; });
  }

  function multiDimGrid(result, rows, context) {
    var dimensions = result.dimensions || [];
    var names = shortNames(dimensions);
    var cards = dimensions.map(function (dimension, index) {
      return scoreCard({
        label: names[index] === dimension.name ? dimension.name
          : context.fmt(context.t('iaaReport.dimensionFmt'), { name: dimension.name, short: names[index] }),
        calc: 'ICC', value: dimension.value, reason: dimension.reason, threshold: result.threshold, rows: rows,
      }, context);
    });
    var used = names.filter(function (_, index) { return dimensions[index].value !== null; });
    if (!used.length) used = names;
    cards.push(scoreCard({
      label: context.t('iaaReport.overall'),
      calc: used.length ? context.fmt(context.t('iaaReport.macroFmt'), { names: used.join(' + '), count: used.length }) : 'ICC',
      value: result.value, reason: result.reason, threshold: result.threshold, rows: rows, n: result.n,
    }, context));
    return grid(cards);
  }

  /* 每一型的門檻列；判定那一列一律是生效門檻。 */
  function thresholdRows(result) {
    var effective = { threshold: result.threshold, judged: true };
    if (result.type === 'single_dim') {
      var rows = [Object.assign({ key: 'recommended', decides: true }, effective)];
      /* 目標門檻填到嚴格階以上時，嚴格階那一列不顯示（05-02-S213）。 */
      if (result.threshold < SINGLE_DIM_STRICT) rows.push({ key: 'strict', threshold: SINGLE_DIM_STRICT, judged: true });
      return rows;
    }
    if (result.type === 'multi_dim') {
      return [
        { key: 'recommended', threshold: MULTI_DIM_RECOMMENDED, judged: true },
        Object.assign({ key: 'strict', decides: true }, effective),
      ];
    }
    if (result.type === 'relation_identification') {
      return [
        Object.assign({ key: 'threshold' }, effective),
        { key: 'highQuality', threshold: RELATION_HIGH_QUALITY_REFERENCE, judged: false },
      ];
    }
    if (result.type === 'sequence_tagging') return [];
    return [Object.assign({ key: result.type === 'entity_recognition' ? 'strictMatch' : 'threshold' }, effective)];
  }

  /* ── 輔助指標：只照規格主表，offset 是示範值和主指標的差 ─────────── */

  function auxiliaryMetrics(result) {
    if (result.type === 'single_label') {
      return result.n === 2 ? [["Cohen's Kappa", '', -0.02]] : [["Fleiss' Kappa", '', -0.04]];
    }
    if (result.type === 'single_dim') {
      return [["Krippendorff's Alpha", 'interval', -0.03], ['Pearson Correlation', '', 0.05], ['Spearman Correlation', '', 0.02]];
    }
    if (result.type === 'relation_identification') return [['Entity-level F1', '', 0.06]];
    return [];
  }

  function relaxedValue(result) {
    return result.value === null ? null : Math.min(1, result.value + 0.06);
  }

  function shiftedText(result, offset, context) {
    if (result.value === null) return context.t('iaaNotComputable');
    return Math.max(0, Math.min(1, result.value + offset)).toFixed(2);
  }

  function tableRow(cells) {
    var row = el('tr');
    cells.forEach(function (cell) {
      var node = el('td');
      if (typeof cell === 'string') node.textContent = cell;
      else node.appendChild(cell);
      row.appendChild(node);
    });
    return row;
  }

  function metricName(name, note, context) {
    var wrap = el('span', 'alt-metric-name', name);
    if (note) {
      wrap.appendChild(document.createTextNode(' '));
      wrap.appendChild(el('span', 'alt-metric-note', context.fmt(context.t('iaaReport.noteFmt'), { note: note })));
    }
    return wrap;
  }

  function collapsible(result, title, headers, rows, context) {
    var bodyId = 'iaaAltBody__' + result.type;
    var button = el('button', 'alt-toggle-btn');
    button.type = 'button';
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', bodyId);
    button.innerHTML = CHEVRON_ICON;
    button.appendChild(el('span', '', title));
    var body = el('div', 'alt-metrics-body');
    body.id = bodyId;
    body.setAttribute('aria-hidden', 'true');
    var scroller = el('div', 'table-scroll');
    var table = el('table', 'alt-table');
    table.setAttribute('aria-label', title);
    var head = el('thead');
    var headRow = el('tr');
    headers.forEach(function (header) { headRow.appendChild(el('th', '', header)); });
    head.appendChild(headRow);
    var tbody = el('tbody');
    rows.forEach(function (row) { tbody.appendChild(row); });
    table.appendChild(head);
    table.appendChild(tbody);
    scroller.appendChild(table);
    body.appendChild(scroller);
    return [button, body];
  }

  function matchComparison(result, context) {
    var tone = toneOf(result.value, result.threshold);
    var strictVerdict = tone ? context.t(tone === 'pass' ? 'tPass' : 'tFail') : context.t('iaaNotComputable');
    var relaxed = relaxedValue(result);
    return collapsible(result, context.t('iaaReport.matchComparison'),
      ['matchMode', 'value', 'matchThreshold', 'matchResult'].map(function (key) { return context.t('iaaReport.' + key); }),
      [
        tableRow([context.t('matchStrict'), shiftedText(result, 0, context),
          context.fmt(context.t('iaaReport.strictMatch'), { threshold: result.threshold.toFixed(2) }),
          el('span', 'badge badge-' + (tone || 'neutral'), strictVerdict)]),
        tableRow([context.t('matchPartial'), relaxed === null ? context.t('iaaNotComputable') : relaxed.toFixed(2),
          context.fmt(context.t('iaaReport.relaxed'), { threshold: ENTITY_RELAXED_REFERENCE.toFixed(2) }),
          el('span', 'badge badge-neutral', context.t('iaaReport.notJudged'))]),
      ], context);
  }

  /* ── 整份報告 ──────────────────────────────────────────────────── */

  function matchToggle(context) {
    var group = el('div', 'match-toggle');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Match mode');
    [['matchStrict', 'strict'], ['matchPartial', 'partial']].forEach(function (option) {
      var button = el('button', 'match-btn', context.t(option[0]));
      button.id = option[0];
      button.type = 'button';
      button.setAttribute('data-match-mode', option[1]);
      group.appendChild(button);
    });
    return group;
  }

  function excludedLabels(result, context) {
    var box = el('div', 'iaa-excluded');
    box.appendChild(el('p', 'iaa-excluded-title', context.t('iaaReport.excludedLabels')));
    var list = el('ul');
    result.excludedLabels.forEach(function (name) { list.appendChild(el('li', '', name)); });
    box.appendChild(list);
    return box;
  }

  function fillReport(section, result, context) {
    var type = result.type;
    var rows = thresholdRows(result);
    var headerRow = el('div', 'iaa-method-row');
    var star = el('span', 'iaa-primary-star');
    star.setAttribute('role', 'img');
    star.setAttribute('aria-label', context.t('iaaPrimaryAria'));
    star.innerHTML = STAR_ICON;
    headerRow.appendChild(star);
    headerRow.appendChild(el('span', 'iaa-method-name', context.t('iaaReport.method.' + type)));
    headerRow.appendChild(el('span', 'iaa-method-suffix',
      context.t(type === 'sequence_tagging' ? 'sequenceTaggingQuality.methodSuffix' : 'iaaMethodSuffix')));
    section.appendChild(headerRow);

    var main = {
      label: context.t('iaaReport.label.' + type), calc: context.t('iaaReport.calc.' + type),
      value: result.value, reason: result.reason, n: result.n, rows: rows,
      threshold: result.gated ? result.threshold : null,
    };
    if (type === 'multi_dim') {
      section.appendChild(multiDimGrid(result, rows, context));
    } else if (type === 'entity_recognition') {
      section.appendChild(matchToggle(context));
      var strictBox = el('div');
      strictBox.id = 'seqStrictCard';
      strictBox.appendChild(grid([scoreCard(main, context)]));
      var partialBox = el('div', 'hidden');
      partialBox.id = 'seqPartialCard';
      partialBox.appendChild(grid([scoreCard(Object.assign({}, main, {
        label: context.t('iaaReport.label.entity_recognition_partial'), value: relaxedValue(result), threshold: null,
        rows: [{ key: 'relaxed', threshold: ENTITY_RELAXED_REFERENCE, judged: false }],
      }), context)]));
      section.appendChild(strictBox);
      section.appendChild(partialBox);
    } else {
      section.appendChild(grid([scoreCard(main, context)]));
    }

    if (result.excludedLabels.length) section.appendChild(excludedLabels(result, context));
    if (type === 'sequence_tagging') {
      section.appendChild(el('p', 'group-avg-note', context.t('sequenceTaggingQuality.calibrationNote')));
    }
    var metrics = auxiliaryMetrics(result);
    var extra = [];
    if (type === 'entity_recognition') {
      extra = matchComparison(result, context);
    } else if (metrics.length) {
      extra = collapsible(result, context.t('iaaReport.auxiliary'), [context.t('iaaReport.metric'), context.t('iaaReport.value')],
        metrics.map(function (metric) {
          return tableRow([metricName(metric[0], metric[1], context), shiftedText(result, metric[2], context)]);
        }), context);
    }
    extra.forEach(function (node) { section.appendChild(node); });
  }

  /* 部分重疊只是參考顯示：星號收起、後綴改「— 參考顯示」；切回嚴格比對時還原（規格 05-02 §逐型 IAA 報告的版面 第 3 條）。 */
  function syncMatchMode(root, mode, context) {
    var section = root.querySelector('[data-iaa-report="entity_recognition"]');
    if (!section || !section.querySelector('.match-toggle')) return;
    var isPartial = mode === 'partial';
    Array.prototype.forEach.call(section.querySelectorAll('.match-btn'), function (button) {
      var selected = (button.getAttribute('data-match-mode') === 'partial') === isPartial;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    section.querySelector('#seqStrictCard').classList.toggle('hidden', isPartial);
    section.querySelector('#seqPartialCard').classList.toggle('hidden', !isPartial);
    section.querySelector('.iaa-primary-star').classList.toggle('hidden', isPartial);
    section.querySelector('.iaa-method-name').textContent =
      context.t('iaaReport.' + (isPartial ? 'label.entity_recognition_partial' : 'method.entity_recognition'));
    section.querySelector('.iaa-method-suffix').textContent = context.t(isPartial ? 'iaaMethodSuffixRef' : 'iaaMethodSuffix');
  }

  function toggleCollapsible(button) {
    var body = document.getElementById(button.getAttribute('aria-controls'));
    if (!body) return;
    var open = body.classList.toggle('open');
    button.classList.toggle('open', open);
    button.setAttribute('aria-expanded', String(open));
    body.setAttribute('aria-hidden', String(!open));
  }

  global.LabelSuiteDatasetDetailIaa = {
    resolveAll: resolveAll,
    isPending: isPending,
    summaryBadge: summaryBadge,
    fillReport: fillReport,
    syncMatchMode: syncMatchMode,
    toggleCollapsible: toggleCollapsible,
  };
}(window));
