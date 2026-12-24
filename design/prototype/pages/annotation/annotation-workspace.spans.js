/* annotation-workspace.spans.js
 * 標記工作區自己的文字圈選：序列標記、實體辨識、關係識別三種作答控制項的原文區。
 *
 * 共用引擎 task-config.engine.js 也畫「新增任務」的標記預覽，那一頁由維護者凍結，
 * 所以工作區和它不同的規則都寫在這裡，載入後換掉引擎的全域函式；引擎本身一行不改，
 * 只有載入這支檔案的頁面會用到。必須在引擎之後、annotation-workspace.config.js 之前載入。
 *
 * 規格 04-02 §序列標記、§實體辨識、§關係識別、§項目對任務的位置、§預填：兩道方向相反的守門。
 * 位置一律是半開區間 [start, end)；項目對任務的位置另記 segment（輸入欄位的索引，從 0 起算），
 * 單筆任務不記。畫面上不顯示段落的編號，只顯示項目對名稱。
 */
(function () {
  'use strict';

  /* ── 題目的一段或兩段文字 ─────────────────────────────────────── */
  function inputColumns() {
    return Object.keys(state.fieldRoleMap).filter(function (col) {
      return state.fieldRoleMap[col] === 'input';
    });
  }

  function isItemPair() {
    return state.taskInputTypes.indexOf('item_pair') >= 0 && inputColumns().length >= 2;
  }

  /* 項目對名稱；沒有設定的那一側退回輸入欄位的原始名稱。 */
  function itemPairNames() {
    var labels = state.itemPairLabels || [];
    return inputColumns().slice(0, 2).map(function (col, i) {
      return (typeof labels[i] === 'string' && labels[i].trim()) || col;
    });
  }

  function sourceTexts() {
    if (!isItemPair()) return [{ segment: null, name: null, text: getDatasetPreviewText() || '' }];
    var names = itemPairNames();
    return inputColumns().slice(0, 2).map(function (col, i) {
      var value = state.datasetRawFirstRow[col];
      return { segment: i, name: names[i], text: value == null ? '' : String(value) };
    });
  }

  function textOfSegment(segment) {
    var found = sourceTexts().filter(function (source) {
      return source.segment === (segment == null ? null : segment);
    })[0];
    return found ? found.text : null;
  }

  /* 項目對任務缺內容的輸入欄位（04-02-S75）。 */
  function missingPairFields() {
    if (!isItemPair()) return [];
    return inputColumns().slice(0, 2).filter(function (col) {
      var value = state.datasetRawFirstRow[col];
      return value == null || String(value).trim() === '';
    });
  }

  /* ── 位置 ─────────────────────────────────────────────────────── */
  function sameSource(a, b) {
    return sameUttId(a, b);
  }

  function intersects(a, b) {
    return a.start != null && b.start != null && sameSource(a, b) && a.start < b.end && b.start < a.end;
  }

  function entitiesMayOverlap() {
    return (state.outputConfigs.entity_recognition || {}).allow_overlapping === true;
  }

  /* 原型的資料集把實體的 end 記成最後一個字元；工作區照規格用半開區間，讀進來時換算。
     已經是半開區間的（end - start 等於字數）不動。 */
  function toHalfOpenSlot(slot) {
    if (!slot || typeof slot !== 'object' || typeof slot.text !== 'string') return slot;
    if (typeof slot.start !== 'number' || slot.end - slot.start !== slot.text.length - 1) return slot;
    return Object.assign({}, slot, { end: slot.end + 1 });
  }

  function toHalfOpenRecord(record) {
    var out = {};
    Object.keys(record).forEach(function (col) {
      var value = record[col];
      out[col] = !isObjectArrayValue(value) ? value : value.map(function (item) {
        if (!item.entity1) return toHalfOpenSlot(item);
        return Object.assign({}, item, {
          entity1: toHalfOpenSlot(item.entity1),
          relation: toHalfOpenSlot(item.relation),
          entity2: toHalfOpenSlot(item.entity2),
        });
      });
    });
    return out;
  }

  /* 引擎的關係建構器用這幾個小函式搬運與比對位置；項目對任務多帶一個段落。 */
  var engineSpanSlot = spanSlot;
  spanSlot = function (source) {
    var slot = engineSpanSlot(source);
    if (source.segment != null) slot.segment = source.segment;
    return slot;
  };
  var engineSameUttId = sameUttId;
  sameUttId = function (a, b) {
    return engineSameUttId(a, b) && String(a.segment == null ? '' : a.segment) === String(b.segment == null ? '' : b.segment);
  };
  var engineFmtRelSpan = fmtRelSpan;
  fmtRelSpan = function (slot) {
    if (!slot || slot.segment == null || slot.start == null) return engineFmtRelSpan(slot);
    return slot.text + ' ' + itemPairNames()[slot.segment] + ' (' + slot.start + ',' + slot.end + ')';
  };
  /* 關係觸發詞和主體、客體一樣，記下自己的起訖與所在的段落或發言；沒有的就不記（§關係識別 第 13、14 條）。 */
  function triggerPlace(slot) {
    var place = {};
    if (slot.start != null && slot.end != null) { place.relStart = slot.start; place.relEnd = slot.end; }
    if (slot.segment != null) place.relSegment = slot.segment;
    if (slot.utt_id != null) place.relUttId = slot.utt_id;
    return place;
  }
  var engineBuildRelationStateMachine = buildRelationStateMachine;
  buildRelationStateMachine = function (container, relationTypes, refresh, allowEntityEditing) {
    var draft = state.relDraft;
    var count = state.previewTriples.length;
    engineBuildRelationStateMachine(container, relationTypes, function () {
      var added = state.previewTriples[count];
      if (added && draft.e1 && draft.e1.segment != null) added.subjSegment = draft.e1.segment;
      if (added && draft.e2 && draft.e2.segment != null) added.objSegment = draft.e2.segment;
      if (added && draft.rel) Object.assign(added, triggerPlace(draft.rel));
      if (added && tripleExists(added, added)) {
        state.previewTriples.pop();
        state.relDraft = draft; /* 三格的內容留著 */
        state.relMsg = t('wsTripleDuplicate');
        state.relRefusedAt = 'add';
      }
      refresh();
    }, allowEntityEditing);
  };

  /* 三元組已經在清單裡：不新增、不改類型，說明寫在建構器下方（§關係識別 第 17 條，Q70）。
     「同一筆」沿用合併鍵：主體、觸發詞、客體與類型，有位置的連位置、段落與所屬發言一起比。 */
  function tripleExists(candidate, self) {
    var keyOf = window.LabelSuiteAnnotationWorkspaceData.itemMergeKey.bind(null, 'relation_identification');
    return state.previewTriples.some(function (other) { return other !== self && keyOf(other) === keyOf(candidate); });
  }
  var engineBuildRelationTripleRow = buildRelationTripleRow;
  buildRelationTripleRow = function (triple, allRelTypes, options) {
    var wrapped = Object.assign({}, options);
    if (options && options.onSetType) {
      wrapped.onSetType = function (type) {
        var taken = tripleExists(Object.assign({}, triple, { relType: type }), triple);
        state.relMsg = taken ? t('wsTripleDuplicate') : '';
        state.relRefusedAt = taken ? state.previewTriples.indexOf(triple) : null;
        options.onSetType(taken ? triple.relType : type);
      };
    }
    if (options && options.onDelete) {
      wrapped.onDelete = function () { state.relMsg = ''; options.onDelete(); };
    }
    return engineBuildRelationTripleRow(triple, allRelTypes, wrapped);
  };

  /* 清單的每一列：項目對任務在位置前面多寫這一筆在哪一段（段落的名稱）。 */
  var engineBuildEntityListRow = buildEntityListRow;
  buildEntityListRow = function (entity, color, options) {
    var row = engineBuildEntityListRow(entity, color, options);
    if (entity.segment == null || !itemPairNames()[entity.segment]) return row;
    var name = document.createElement('span');
    name.className = 'ws-segment-name';
    name.textContent = itemPairNames()[entity.segment];
    row.insertBefore(name, row.children[2]);
    return row;
  };

  /* ── 預填：不合法或相交的那一筆不帶入，列在錯誤清單 ───────────── */
  function prefillProblem(slot, texts) {
    var source = texts[0];
    if (texts.length > 1) {
      if (slot.segment == null) return 'missing_segment';
      source = texts[slot.segment];
      if (!source) return 'unknown_segment';
    }
    if (slot.end > source.text.length) return 'out_of_text';
    if (!Number.isInteger(slot.start) || !Number.isInteger(slot.end)) return 'bad_range';
    return slot.start < 0 || slot.start >= slot.end ? 'bad_range' : null;
  }

  function takePrefilledSpans(spans, mayOverlap, errors) {
    var texts = sourceTexts();
    var taken = [];
    spans.forEach(function (span) {
      if (span.start == null) { taken.push(span); return; }
      var reason = prefillProblem(span, texts);
      if (!reason && !mayOverlap && taken.some(function (other) { return intersects(other, span); })) reason = 'overlap';
      if (reason) errors.push({ reason: reason, start: span.start, end: span.end, segment: span.segment });
      else taken.push(span);
    });
    return taken;
  }

  var PREFILL_ERROR_KEYS = {
    out_of_text: 'wsPrefillOutOfText',
    overlap: 'wsPrefillOverlap',
    missing_segment: 'wsPrefillMissingSegment',
    unknown_segment: 'wsPrefillUnknownSegment',
  };
  function prefillErrorText(error) {
    var named = error.segment != null ? itemPairNames()[error.segment] : null;
    var key = PREFILL_ERROR_KEYS[error.reason] || (named ? 'wsPrefillBadRangeInItem' : 'wsPrefillBadRange');
    if (named && error.reason === 'out_of_text') key = 'wsPrefillOutOfTextInItem';
    return t(key).replace('{name}', named || '').replace('{s}', error.start).replace('{e}', error.end);
  }

  /* 某個輸出類型自己的「輸出」欄位；一筆資料可以有好幾個輸出欄位，依內容的形狀認
     （引擎的 rebuildColumnOutputTypeMap）。沒有形狀相符的就是沒有預填，不拿別的欄位頂替。 */
  function outputColumn(outKey) {
    return getFieldsByRole('output').filter(function (col) {
      return (state.columnOutputTypeMap[col] || []).indexOf(outKey) >= 0;
    })[0];
  }
  function outputRows(outKey) {
    var column = outputColumn(outKey);
    return column ? state.datasetRawFirstRow[column] : [];
  }

  /* 整份資料集每一筆都有值，那一欄才拿來預填（§預填 第 12 條，Q68；沒有這個鍵、空值與空的文字
     、空物件
     才算沒有值；空的清單是「看過了，這裡沒有」，算有值，規格 03-02 Q54、04-02 Q74）。用途是輸出的欄位由工作區在讀資料時整欄拿掉，
     宣告的預填欄位可能同時是題目，不能拿掉，所以在取值的地方擋。 */
  function hasValue(value) {
    if (value == null || Array.isArray(value)) return value != null;
    if (typeof value === 'string') return value.trim() !== '';
    return typeof value !== 'object' || Object.keys(value).length > 0;
  }
  function isCompleteColumn(records, column) {
    return records.every(function (record) { return hasValue(record[column]); });
  }
  var engineGetPrefillColumnValue = getPrefillColumnValue;
  getPrefillColumnValue = function (kind) {
    return state.incompletePrefillColumns[state.prefillFields && state.prefillFields[kind]] ? undefined : engineGetPrefillColumnValue(kind);
  };

  /* 預填和任務設定不符的不帶入（§預填 第 14 條，Q70）。這裡管標籤、分數與文字：`value` 是可以帶入的值，
     `dropped` 是沒有帶入的個數；帶位置的三種在各自取預填的地方濾掉。 */
  function namesOf(list) {
    return (Array.isArray(list) ? list : []).map(function (item) { return item && item.name; }).filter(Boolean);
  }
  var engineGetOutputFieldValue = getOutputFieldValue;
  function fitOutputValue(outKey) {
    /* 這一筆自己的欄位是空的清單時，認不出形狀，也不拿別的輸出欄位頂替。 */
    var value = outputColumn(outKey) ? engineGetOutputFieldValue(outKey) : undefined;
    var config = state.outputConfigs[outKey] || {};
    if (value === undefined) return { value: value, dropped: 0 };
    if (outKey === 'single_label' && namesOf(config.label_options).indexOf(value) < 0) return { value: undefined, dropped: 1 };
    if (outKey === 'free_text' && value.length > (config.max_length || 512)) return { value: undefined, dropped: 1 };
    if (outKey === 'multi_dim') {
      var scores = JSON.parse(value);
      return { value: value, dropped: (config.dimensions || config.va_dimensions || []).filter(function (dim) { return scores[dim.name] == null; }).length };
    }
    if (outKey === 'multi_label') {
      var labels = JSON.parse(value);
      var nested = labels.filter(Array.isArray).length;
      if (nested && nested !== labels.length) return { value: value, dropped: 0 }; /* 混用兩種格式，引擎自己會擋 */
      var known = collectTaxonomyEntries(normalizeTaxonomyNodes(config.label_options)).map(function (entry) { return taxonomyPathKey(entry.idPath); });
      var fitting = labels.filter(function (label) { return known.indexOf(taxonomyPathKey([].concat(label).map(String))) >= 0; });
      var tooMany = Number(config.max_selections) > 0 && fitting.length > Number(config.max_selections);
      return { value: JSON.stringify(tooMany ? [] : fitting), dropped: tooMany ? 1 : labels.length - fitting.length };
    }
    return { value: value, dropped: 0 };
  }
  getOutputFieldValue = function (outKey) {
    return outKey ? fitOutputValue(outKey).value : engineGetOutputFieldValue();
  };

  function hasLabel(outKey, name) {
    var names = namesOf((state.outputConfigs[outKey] || {}).entities);
    return !names.length || names.indexOf(name) >= 0;
  }
  function hasRelationType(type) {
    return !type || ((state.outputConfigs.relation_identification || {}).relation_types || []).indexOf(type) >= 0;
  }
  function misfitCount(outKey) {
    if (outKey === 'sequence_tagging') {
      return outputRows(outKey).filter(function (span) { return span && !hasLabel(outKey, span.label); }).length;
    }
    if (outKey === 'entity_recognition') {
      return declaredEntities().filter(function (entity) { return !hasLabel(outKey, entity.type); }).length;
    }
    if (outKey === 'relation_identification') {
      return prefilledTriples().filter(function (triple) { return !hasRelationType(triple.relType); }).length;
    }
    return fitOutputValue(outKey).dropped;
  }
  function prefillMismatches() {
    var counts = {};
    state.selectedOutputTypes.forEach(function (outKey) { counts[outKey] = misfitCount(outKey); });
    return counts;
  }
  /* 取消「無法判定」會重新預填，個數也重新算；實體與關係一起重來。 */
  var engineResetOutputPreviewState = resetOutputPreviewState;
  resetOutputPreviewState = function (outKey) {
    engineResetOutputPreviewState(outKey);
    var spans = ['entity_recognition', 'relation_identification'];
    (spans.indexOf(outKey) >= 0 ? spans : [outKey]).forEach(function (key) {
      if (state.selectedOutputTypes.indexOf(key) >= 0) state.prefillMismatch[key] = misfitCount(key);
    });
  };

  /* 這三種的文字裡可能沒有東西可標，一律允許「無法判定」；以前存下來的設定把它關掉的也一樣
     （§「無法判定」 第 14 條，Q67）。 */
  var engineIsBypassAllowed = isBypassAllowed;
  isBypassAllowed = function (outKey) {
    return ['sequence_tagging', 'entity_recognition', 'relation_identification'].indexOf(outKey) >= 0 || engineIsBypassAllowed(outKey);
  };

  /* 實體與三元組的預填來源（§對話串資料的整合預覽 第 19～21 條）：任務宣告了預填欄位就只看
     那一欄，沒通過用途的守門就不預填，也不改用輸出欄位（Q48）；輸入是物件陣列時只能用宣告的。 */
  function prefillRows(kind, outKey) {
    if (state.prefillFields && state.prefillFields[kind]) {
      var declared = getPrefillColumnValue(kind);
      return Array.isArray(declared) ? declared : [];
    }
    return getObjectArrayInput() ? [] : outputRows(outKey);
  }

  function declaredEntities() {
    var source = prefillRows('entities', 'entity_recognition');
    if (!source[0] || !source[0].text) return [];
    return source.map(function (entity) {
      return Object.assign(spanSlot(entity), { type: entity.type });
    });
  }

  /* 純關係識別的既有實體沒有類型設定可以比，全部帶入。 */
  function prefilledEntities() {
    if (state.selectedOutputTypes.indexOf('entity_recognition') < 0) return declaredEntities();
    return declaredEntities().filter(function (entity) { return hasLabel('entity_recognition', entity.type); });
  }

  /* 一筆三元組的三個部分，依內容認，不看它放在哪個欄位：每個部分是帶文字的物件，或只有文字。 */
  function tripleParts(item) {
    function slot(value) { return value && typeof value === 'object' ? spanSlot(value) : value ? { text: String(value) } : {}; }
    var first = item.entity1 || item.e1 || item.subj;
    if (!first) return null;
    return {
      e1: slot(first), rel: slot(item.relation || item.rel), e2: slot(item.entity2 || item.e2 || item.obj),
      relType: item.relation_type || null,
    };
  }

  /* 三種資料形狀都只帶資料裡有的內容：扁平的觀點列沒有寫關係是什麼，就留未知，
     不補寫死的類型，也不依設定的順序猜（§關係識別 第 11、15 條）。 */
  function prefilledTriples() {
    var triples = [];
    prefillRows('triples', 'relation_identification').forEach(function (item) {
      if (!item || typeof item !== 'object') return;
      var parts = tripleParts(item);
      if (parts) {
        triples.push(parts);
      } else {
        [item.aspect_text, item.opinion_text].forEach(function (text) {
          if (item.target_text && text) triples.push({ e1: { text: item.target_text }, rel: {}, e2: { text: text }, relType: null });
        });
      }
    });
    return triples;
  }

  function takePrefilledTriples(errors, inTurns) {
    var texts = sourceTexts();
    return prefilledTriples().filter(function (triple) {
      if (inTurns) return true;
      return ![triple.e1, triple.rel, triple.e2].some(function (slot) {
        var reason = slot.start == null ? null : prefillProblem(slot, texts);
        if (reason) errors.push({ reason: reason, start: slot.start, end: slot.end, segment: slot.segment });
        return reason;
      });
    }).map(function (triple) {
      function offset(slot, key) { return slot[key] != null ? slot[key] : null; }
      var out = {
        subj: fmtRelSpan(triple.e1), rel: fmtRelSpan(triple.rel), obj: fmtRelSpan(triple.e2),
        relType: hasRelationType(triple.relType) ? triple.relType : null,
        subjStart: offset(triple.e1, 'start'), subjEnd: offset(triple.e1, 'end'),
        objStart: offset(triple.e2, 'start'), objEnd: offset(triple.e2, 'end'),
      };
      if (triple.e1.segment != null) out.subjSegment = triple.e1.segment;
      if (triple.e2.segment != null) out.objSegment = triple.e2.segment;
      if (triple.e1.utt_id != null) out.subjUttId = triple.e1.utt_id;
      if (triple.e2.utt_id != null) out.objUttId = triple.e2.utt_id;
      return Object.assign(out, triggerPlace(triple.rel));
    });
  }

  var engineInitPreviewState = initPreviewState;
  initPreviewState = function () {
    engineInitPreviewState();
    state.prefillErrors = { entity_recognition: [], relation_identification: [] };
    if (getObjectArrayInput()) {
      /* 對話串的位置從所屬發言算起，照帶著的座標放，不和整份文字的長度比。 */
      state.previewEntities = prefilledEntities();
      state.previewTriples = takePrefilledTriples([], true);
      return;
    }
    var editable = state.selectedOutputTypes.indexOf('entity_recognition') >= 0;
    state.previewEntities = takePrefilledSpans(
      prefilledEntities(), !editable || entitiesMayOverlap(), state.prefillErrors.entity_recognition);
    state.previewTriples = takePrefilledTriples(state.prefillErrors.relation_identification);
  };

  /* ── 原文區 ───────────────────────────────────────────────────── */
  function alertBox(testid, role, messages) {
    var box = document.createElement('div');
    box.className = 'ws-alert';
    box.setAttribute('role', role);
    box.setAttribute('data-testid', testid);
    messages.forEach(function (message) {
      var line = document.createElement('p');
      line.textContent = message;
      box.appendChild(line);
    });
    return box;
  }

  function missingPairAlert() {
    return alertBox('ws-pair-missing', 'alert', missingPairFields().map(function (field) {
      return t('wsPairFieldMissing').replace('{field}', field);
    }));
  }

  function paintText(block, source, marks, selection) {
    var length = source.text.length;
    var cuts = [0, length];
    marks.concat(selection || []).forEach(function (range) {
      cuts.push(Math.max(0, Math.min(length, range.start)), Math.max(0, Math.min(length, range.end)));
    });
    cuts.sort(function (a, b) { return a - b; });
    for (var i = 1; i < cuts.length; i += 1) {
      var from = cuts[i - 1], to = cuts[i];
      if (to === from) continue;
      var covering = marks.filter(function (mark) { return mark.start <= from && from < mark.end; });
      /* 允許重疊時，短的畫在上面，包在長標記裡的那一筆才看得到。 */
      var mark = covering.sort(function (a, b) { return (a.end - a.start) - (b.end - b.start); })[0];
      var selected = !!selection && selection.start <= from && from < selection.end;
      var piece = document.createElement('span');
      piece.textContent = source.text.substring(from, to);
      if (mark) {
        piece.className = 'absa-span-highlight' + (selected && !selection.refused ? ' rel-sel-highlight' : '');
        piece.setAttribute('data-testid', 'sequence-span');
        piece.setAttribute('data-start', String(mark.start));
        piece.setAttribute('data-end', String(mark.end));
        piece.setAttribute('data-label', mark.label);
        piece.title = mark.label;
        piece.style.background = entityWashColor(mark.color);
        piece.style.borderBottom = '2px solid ' + entityPaintColor(mark.color);
        piece.style.color = entityPaintColor(mark.color);
        /* 相交的標記會被切成幾塊：只在真正的起訖留內距，字才不會被拆開。 */
        if (from !== mark.start) piece.style.paddingLeft = '0';
        if (to !== mark.end) piece.style.paddingRight = '0';
        if (selection && selection.refused && covering.some(function (each) { return intersects(each, selection); })) {
          piece.setAttribute('data-overlap-blocked', 'true');
          piece.classList.add('ws-span-blocking');
        }
      } else if (selected) {
        piece.className = selection.refused ? 'ws-span-refused' : 'rel-sel-highlight';
        piece.setAttribute('data-testid', selection.refused ? 'sequence-span-selection-error' : 'sequence-span-pending');
      }
      block.appendChild(piece);
    }
  }

  /* 目前的反白落在哪一塊、那一塊裡的起訖；跨到另一塊就回傳 null（§項目對任務的位置 第 11 條）。 */
  function selectedRange(blocks) {
    var selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
    var range = selection.getRangeAt(0);
    var touched = [];
    blocks.forEach(function (entry) {
      var inside = document.createRange();
      inside.selectNodeContents(entry.block);
      if (range.compareBoundaryPoints(Range.START_TO_START, inside) > 0) inside.setStart(range.startContainer, range.startOffset);
      if (range.compareBoundaryPoints(Range.END_TO_END, inside) < 0) inside.setEnd(range.endContainer, range.endOffset);
      var raw = inside.toString();
      var text = raw.trim();
      if (!text) return;
      var before = document.createRange();
      before.selectNodeContents(entry.block);
      before.setEnd(inside.startContainer, inside.startOffset);
      var start = before.toString().length + raw.indexOf(text);
      var found = { text: text, start: start, end: start + text.length };
      if (entry.source.segment !== null) found.segment = entry.source.segment;
      touched.push(found);
    });
    selection.removeAllRanges();
    return touched.length === 1 ? touched[0] : null;
  }

  /* 單筆是一塊，項目對是上下兩塊、各帶自己的名稱。 */
  function buildSourceArea(marks, selection, onSelect) {
    var area = document.createElement('div');
    area.className = 'ws-span-area';
    if (missingPairFields().length) {
      area.appendChild(missingPairAlert());
      return area;
    }
    var blocks = sourceTexts().map(function (source, i) {
      var block = document.createElement('div');
      block.className = 'absa-preview-text ws-span-text';
      block.setAttribute('data-testid', 'sequence-source-text');
      function here(slot) { return slot.start != null && sameSource(slot, { segment: source.segment }); }
      paintText(block, source, marks.filter(here), selection && here(selection) ? selection : null);
      var parent = area;
      if (source.name !== null) {
        block.setAttribute('data-segment', String(source.segment));
        parent = document.createElement('div');
        parent.setAttribute('role', 'group');
        var name = document.createElement('div');
        name.className = 'item-pair-label';
        name.id = 'wsSourceName' + i;
        name.textContent = source.name;
        parent.setAttribute('aria-labelledby', name.id);
        parent.appendChild(name);
        area.appendChild(parent);
      }
      parent.appendChild(block);
      return window.LabelSuiteWorkspaceAnswering.addKeyboard({ source: source, block: block }, parent, t('previewSourceTextTitle') + (source.name === null ? '' : ' ' + source.name), function (keyboard) { paintText(block, source, marks.filter(here), keyboard || (selection && here(selection) ? selection : null)); }, onSelect);
    });
    area.addEventListener('mouseup', function () {
      var found = selectedRange(blocks);
      if (found) onSelect(found);
    });
    return area;
  }

  /* 圈選被拒絕與沒有帶入的預填，依序排在原文下面。 */
  function sourceNotices(marks, selection, errors) {
    var notices = [];
    if (selection && selection.refused) {
      var blocking = marks.filter(function (mark) { return intersects(mark, selection); }).map(function (mark) {
        return state.lang === 'en' ? mark.label + ' “' + mark.text + '”' : mark.label + '「' + mark.text + '」';
      });
      notices.push(alertBox('sequence-span-overlap-error', 'alert', [
        t('wsSpanOverlap').replace('{list}', blocking.join(state.lang === 'en' ? ', ' : '、')),
      ]));
    }
    /* 缺一段內容時整筆都不能送出，不再列那一段的預標記。 */
    if (errors.length && !missingPairFields().length) notices.push(alertBox('sequence-span-prefill-error', 'status', errors.map(prefillErrorText)));
    return notices;
  }

  /* ── 序列標記 ─────────────────────────────────────────────────── */
  function sequenceState(outKey) {
    var ps = ensurePreviewState(outKey, { spans: [], pendingSelection: null, prefillErrors: [], textKey: null, _seeded: false });
    /* 作答帶著原始文本走：清單、差異比對與仲裁都用它取出範圍的文字。 */
    ps.textKey = getDatasetPreviewText() || '';
    if (ps._seeded || state.previewBypass[outKey]) return ps;
    ps._seeded = true;
    ps.prefillErrors = [];
    ps.spans = takePrefilledSpans(outputRows(outKey).filter(function (raw) {
      return raw && typeof raw === 'object' && hasLabel(outKey, raw.label);
    }).map(function (raw) {
      var span = { start: Number(raw.start), end: Number(raw.end), label: String(raw.label == null ? '' : raw.label) };
      if (raw.segment != null) span.segment = raw.segment;
      return span;
    }), false, ps.prefillErrors).sort(byPosition);
    return ps;
  }

  function byPosition(a, b) {
    return (a.segment || 0) - (b.segment || 0) || a.start - b.start;
  }

  function spanText(span) {
    return (textOfSegment(span.segment) || '').substring(span.start, span.end);
  }

  function sectionTitle(text) {
    var title = document.createElement('div');
    title.className = 'annotation-preview-task-title';
    title.style.marginBottom = '6px';
    title.textContent = text;
    return title;
  }

  renderSpanTaggingPreview = function (container, outKey) {
    var cfg = state.outputConfigs[outKey] || {};
    var labels = (Array.isArray(cfg.entities) ? cfg.entities : []).filter(function (label) { return label && label.name; });
    var ps = sequenceState(outKey);
    /* 項目對的起訖從自己那一段算起，離開這一頁就查不回文字，所以跟著範圍記下來。 */
    ps.spans.forEach(function (span) { if (span.segment != null) span.text = spanText(span); });
    var colors = {};
    labels.forEach(function (label, i) { colors[label.name] = safeCssColor(label.color, ENTITY_COLORS[i % ENTITY_COLORS.length]); });
    var marks = ps.spans.map(function (span) {
      return Object.assign({}, span, { text: spanText(span), color: colors[span.label] || ENTITY_COLORS[0] });
    });
    function refresh() { refreshOutputPreview(container, outKey); }

    var heading = sectionTitle(t('previewSourceTextTitle'));
    heading.setAttribute('data-testid', 'sequence-source-text-label');
    container.appendChild(heading);
    container.appendChild(buildSourceArea(marks, ps.pendingSelection, function (found) {
      if (cfg.snap_unit === 'word') {
        Object.assign(found, snapSelectionToWordBoundaries(textOfSegment(found.segment), found.start, found.end));
      }
      /* 序列標記一律不得相交，所以放開滑鼠就拒絕，不等到點標籤類型。 */
      if (ps.spans.some(function (span) { return intersects(span, found); })) found.refused = true;
      ps.pendingSelection = found;
      refresh();
    }));
    sourceNotices(marks, ps.pendingSelection, ps.prefillErrors).forEach(function (notice) { container.appendChild(notice); });

    container.appendChild(sectionTitle(state.lang === 'zh' ? '標籤類型' : 'Label types'));
    var chips = document.createElement('div');
    chips.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;';
    labels.forEach(function (label) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.setAttribute('data-testid', 'sequence-label-option');
      chip.style.setProperty('--chip-color', entityPaintColor(colors[label.name]));
      chip.textContent = label.name;
      chip.addEventListener('click', function () {
        var selected = ps.pendingSelection;
        /* 被拒絕的圈選留在畫面上，直到重新圈選才消失。 */
        if (!selected || selected.refused) return;
        var span = { start: selected.start, end: selected.end, label: label.name };
        if (selected.segment != null) span.segment = selected.segment;
        ps.pendingSelection = null;
        ps.spans.push(span);
        ps.spans.sort(byPosition);
        refresh();
      });
      chips.appendChild(chip);
    });
    container.appendChild(chips);

    if (ps.spans.length === 0) return;
    container.appendChild(sectionTitle(state.lang === 'zh' ? '已標記清單' : 'Marked spans'));
    var list = document.createElement('div');
    list.style.cssText = 'max-height:160px;overflow-y:auto;';
    marks.forEach(function (mark, i) {
      list.appendChild(buildEntityListRow(Object.assign({ type: mark.label }, mark), mark.color, {
        lang: state.lang,
        testid: 'sequence-span-item',
        deleteTestid: 'sequence-span-item-delete',
        onDelete: function () { ps.spans.splice(i, 1); refresh(); },
      }));
    });
    container.appendChild(list);
  };

  /* ── 實體辨識與關係識別 ───────────────────────────────────────── */
  function addEntity(slot, type) {
    var entity = Object.assign(spanSlot(slot), { type: type });
    if (!entitiesMayOverlap() && state.previewEntities.some(function (other) { return intersects(other, entity); })) return false;
    var keyOf = window.LabelSuiteAnnotationWorkspaceData.itemMergeKey.bind(null, 'entity_recognition');
    var known = state.previewEntities.some(function (other) { return keyOf(other) === keyOf(entity); });
    if (!known) state.previewEntities.push(entity);
    return true;
  }

  /* 引擎畫完之後，把原文區與類型按鈕換成工作區的版本；清單、關係建構器與「無法判定」
     沿用引擎的。selection 讀寫目前的圈選：單獨的實體辨識記在 previewState，和關係識別
     共用一份文本時記在 relSel，同一次圈選也給關係建構器用。 */
  function replaceEntityControls(container, selection, refresh) {
    var editable = state.selectedOutputTypes.indexOf('entity_recognition') >= 0;
    var current = selection.get();
    var colors = getPreviewTypeColorMap().map;
    var marks = state.previewEntities.map(function (entity) {
      return Object.assign({}, entity, { label: entity.type, color: colors[entity.type] || ENTITY_COLORS[0] });
    });

    function select(found) {
      var type = editable && (selection.entityOnly || !window.LabelSuiteWorkspaceAnswering.isMarkedAgain(found, state.previewEntities)) ? state.activeEntityType : null;
      if (type) {
        if (addEntity(found, type)) found = null;
        else found.refused = true;
      } else if (selection.entityOnly && !entitiesMayOverlap()) {
        found.refused = state.previewEntities.some(function (other) { return intersects(other, found); });
      }
      selection.set(found);
      refresh();
    }

    var engineText = container.querySelector('.absa-preview-text');
    var anchor = engineText;
    if (!getObjectArrayInput()) {
      anchor = buildSourceArea(marks, current, select);
      anchor.style.opacity = engineText.style.opacity;
      anchor.style.pointerEvents = engineText.style.pointerEvents;
      engineText.parentNode.replaceChild(anchor, engineText);
    }
    var errors = ['entity_recognition', 'relation_identification'].reduce(function (all, outKey) {
      if (state.selectedOutputTypes.indexOf(outKey) >= 0 && state.previewBypass[outKey]) return all;
      return all.concat(state.prefillErrors[outKey] || []);
    }, []);
    sourceNotices(marks, current, errors).reverse().forEach(function (notice) {
      anchor.parentNode.insertBefore(notice, anchor.nextSibling);
    });

    if (!editable) return;
    Array.prototype.forEach.call(container.querySelectorAll('button.chip:not(.chip--bypass)'), function (engineChip) {
      var type = engineChip.textContent;
      var chip = engineChip.cloneNode(true);
      engineChip.parentNode.replaceChild(chip, engineChip);
      chip.addEventListener('click', function () {
        var found = selection.get();
        /* 沒有圈選就點類型＝先選定（或取消）那個類型，不報錯、不建立實體（Q26）。 */
        if (!found) {
          state.activeEntityType = state.activeEntityType === type ? null : type;
        } else if (addEntity(found, type)) {
          selection.set(null);
          state.activeEntityType = type;
        } else {
          selection.set(Object.assign({}, found, { refused: true }));
        }
        refresh();
      });
    });
  }

  var engineRenderSpanOnlyPreview = renderSpanOnlyPreview;
  renderSpanOnlyPreview = function (container, outKey) {
    engineRenderSpanOnlyPreview(container, outKey);
    var ps = state.previewState[outKey];
    replaceEntityControls(container, {
      entityOnly: true,
      get: function () { return ps.pendingSelection; },
      set: function (slot) { ps.pendingSelection = slot; },
    }, function () { refreshOutputPreview(container, outKey); });
  };

  var engineRenderUnifiedPreview = renderAbsaUnifiedPreview;
  renderAbsaUnifiedPreview = function (container) {
    engineRenderUnifiedPreview(container);
    replaceEntityControls(container, {
      entityOnly: false,
      get: function () { return state.relSel; },
      set: function (slot) { state.relSel = slot; state.relMsg = ''; },
    }, function () { renderAbsaUnifiedPreview_refresh(container); });
  };

  /* 對話串由引擎自己圈選；先選了類型再圈選時，不允許重疊的任務同樣要拒絕。 */
  var engineRenderDialogueInput = renderDialogueInput;
  renderDialogueInput = function (textEl, turns, allowEntityEditing, refresh) {
    var count = state.previewEntities.length;
    engineRenderDialogueInput(textEl, turns, allowEntityEditing, function () {
      var added = state.previewEntities[count];
      if (added && window.LabelSuiteWorkspaceAnswering.isAnnotator()) state.relSel = null; if (added && window.LabelSuiteWorkspaceAnswering.isMarkedAgain(added, state.previewEntities.slice(0, count))) { state.previewEntities.pop(); state.relSel = spanSlot(added); } else if (added && !entitiesMayOverlap() && state.previewEntities.slice(0, count).some(function (other) { return intersects(other, added); })) {
        state.previewEntities.pop();
        state.relSel = Object.assign(spanSlot(added), { refused: true });
      }
      refresh();
    });
  };

  /* ── 送出前的位置驗證（04-02-S102、S293、S297）────────────────── */
  function spansToCheck(outKey) {
    if (getObjectArrayInput()) return [];
    if (outKey === 'sequence_tagging') return ((state.previewState[outKey] || {}).spans || []).map(function (span) { return [span]; });
    if (outKey === 'entity_recognition') return state.previewEntities.map(function (entity) { return [entity]; });
    if (outKey !== 'relation_identification') return [];
    return state.previewTriples.map(function (triple) {
      var label = triple.subj + ' → ' + triple.obj;
      return [
        { start: triple.subjStart, end: triple.subjEnd, segment: triple.subjSegment, label: label },
        { start: triple.relStart, end: triple.relEnd, segment: triple.relSegment, label: label },
        { start: triple.objStart, end: triple.objEnd, segment: triple.objSegment, label: label },
      ];
    });
  }

  /* 第一筆位置不合法的作答要顯示的句子；都合法就回傳空字串。 */
  function invalidSpanText(outKey) {
    var texts = sourceTexts();
    var message = '';
    spansToCheck(outKey).some(function (slots, i) {
      return slots.some(function (slot) {
        var reason = slot.start == null ? null : prefillProblem(slot, texts);
        if (!reason) return false;
        var noSegment = reason === 'missing_segment' || reason === 'unknown_segment';
        var key = noSegment ? 'wsSpanUnknownSegment' : texts.length > 1 ? 'wsSpanOutOfSegment' : 'wsSpanOutOfText';
        message = t(key).replace('{i}', i + 1).replace('{label}', slot.label || slot.type)
          .replace('{segment}', noSegment || texts.length < 2 ? '' : texts[slot.segment].name);
        return true;
      });
    });
    return message;
  }

  window.LabelSuiteWorkspaceSpans = {
    itemPairNames: itemPairNames,
    sourceTexts: sourceTexts,
    missingPairFields: missingPairFields,
    missingPairAlert: missingPairAlert,
    alertBox: alertBox,
    toHalfOpenRecord: toHalfOpenRecord,
    spanText: spanText,
    invalidSpanText: invalidSpanText,
    isCompleteColumn: isCompleteColumn,
    prefillMismatches: prefillMismatches,
  };
})();
