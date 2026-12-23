/* task-detail.labeling.js
 * 任務詳情「標記設定」自己的規則：哪些輸出類型一律允許「無法判定」，以及預填看整份資料集。
 *
 * 共用引擎 task-config.*.js 也給新增任務頁（task-new.html）用，那一頁由維護者凍結，所以規則寫在這裡，
 * 載入後換掉引擎的全域函式；引擎本身一行不改，只有任務詳情會用到（做法同 annotation-workspace.spans.js）。
 * 必須在 task-config.engine.js 之後載入。文案在 task-detail.html 的 I18N。
 */
(function () {
  'use strict';

  /* ── 允許無法判定：這三種固定開啟（規格 03-02 §無法判定（Bypass） 第 10～12 條、Q51，03-03 Q101） ── */
  var ALWAYS_BYPASS = ['sequence_tagging', 'entity_recognition', 'relation_identification'];
  function isAlwaysBypass(outKey) { return ALWAYS_BYPASS.indexOf(outKey) >= 0; }

  /* 讀進來的設定都經過這裡，包含以前存下來的與「套用」的內容，所以關閉一律變成開啟。 */
  var engineNormalizeOutputConfig = normalizeOutputConfig;
  normalizeOutputConfig = function (outKey, config, lang) {
    var normalized = engineNormalizeOutputConfig(outKey, config, lang);
    if (isAlwaysBypass(outKey)) normalized[BYPASS_FIELD.key] = true;
    return normalized;
  };

  var engineRenderOutputTypeFields = renderOutputTypeFields;
  renderOutputTypeFields = function (container, outKey) {
    engineRenderOutputTypeFields(container, outKey);
    if (!isAlwaysBypass(outKey)) return;
    var wrap = container.querySelector('.schema-bypass-field');
    var input = wrap.querySelector('input');
    var note = document.createElement('p');
    note.className = 'field-hint';
    note.id = 'alwaysBypass-' + outKey;
    note.setAttribute('data-testid', 'always-bypass-note');
    note.textContent = t('bypassAlwaysAllowed');
    input.disabled = true;
    input.setAttribute('aria-describedby', note.id);
    wrap.querySelector('.schema-toggle-card').classList.add('is-fixed');
    wrap.appendChild(note);
  };

  /* 「套用」之前先看內容把哪幾種關掉了；套用成功之後要寫出來的那一句，沒有就是空字串。 */
  window.describeKeptBypass = function (code) {
    var outputs = (parseCodeDraft(code).parsed || {}).outputs;
    var types = (Array.isArray(outputs) ? outputs : []).filter(function (output) {
      return output && isAlwaysBypass(output.type) && (output.config || output)[BYPASS_FIELD.key] === false;
    }).map(function (output) { return getOutputTypeDisplayLabel(output.type); });
    return types.length ? interpolate(t('bypassKeptOnTpl'), { types: types.join(t('bypassTypeSeparator')) }) : '';
  };

  /* ── 預填：整份資料集每一筆都有值才帶入（規格 03-02 第 14～16 條、Q52、Q54） ────────── */
  /* 輸出欄位的空清單算有值：看過了，這一筆沒有。 */
  function hasOutputValue(value) { return Array.isArray(value) || !isEmptyCellValue(value); }
  function countWithoutValue(col) {
    return getAllDatasetRecords().filter(function (record) { return !hasOutputValue(record[col]); }).length;
  }

  /* 只有畫預覽的時候看不到不完整的欄位：從資料建出來的設定（標籤、維度、語意類型）照樣帶入（第 13 條）。 */
  var drawing = false;
  function gated(draw) {
    return function () {
      if (drawing) return draw.apply(this, arguments);
      var row = state.datasetRawFirstRow;
      var visible = Object.assign({}, row);
      getFieldsByRole('output').forEach(function (col) { if (countWithoutValue(col)) delete visible[col]; });
      drawing = true;
      state.datasetRawFirstRow = visible;
      try {
        return draw.apply(this, arguments);
      } finally {
        state.datasetRawFirstRow = row;
        drawing = false;
      }
    };
  }
  updateAnnotationPreview = gated(updateAnnotationPreview);
  renderOutputPreview = gated(renderOutputPreview);
  renderAbsaUnifiedPreview = gated(renderAbsaUnifiedPreview);

  /* 宣告的預填欄位可能同時是背景參考，照樣要顯示，所以只擋預填。 */
  var engineGetPrefillColumnValue = getPrefillColumnValue;
  getPrefillColumnValue = function (kind) {
    var col = state.prefillFields && state.prefillFields[kind];
    return drawing && col && countWithoutValue(col) ? undefined : engineGetPrefillColumnValue(kind);
  };

  /* 輸出欄位下方：覆蓋率與「不會預填」用同一個算法。 */
  var engineMakeFieldNote = makeFieldNote;
  makeFieldNote = function (col) {
    var note = engineMakeFieldNote(col);
    if (!note || state.fieldRoleMap[col] !== 'output') return note;
    var missing = countWithoutValue(col);
    var total = state.datasetTotalRecords;
    var text = note.lastChild;
    text.textContent = '';
    [t('fieldNotePreAnnotated').replace('{p}', total - missing).replace('{t}', total)]
      .concat(missing ? interpolate(t('fieldNoteNoPrefillTpl'), { n: missing }) : [])
      .forEach(function (sentence) {
        var line = document.createElement('span');
        line.style.display = 'block';
        line.textContent = sentence;
        text.appendChild(line);
      });
    return note;
  };
})();
