/* task-detail.config.js
 * Host-page glue between task-detail.html and the shared task-config engine
 * (task-config.data.js / .yaml.js / .dataset.js / .engine.js). Implements the
 * engine's required-globals contract and seeds the engine's Step 1/Step 2
 * state from the current task's profile (LabelSuiteTaskDetailData) whenever
 * the 基本資料 / 標記設定 edit surfaces are opened.
 *
 * Loaded after task-config.engine.js and before task-detail.html's own
 * inline <script>. That inline script defines `state`, `TASK_DATA`,
 * `showToast`, `trackEvent`, `isOverviewEditable`, `isSettingsEditable`,
 * `renderOverview`, etc. All cross-references below only run inside event
 * handlers / init(), i.e. after every script has finished loading, so the
 * load order between this file and the inline script does not matter — only
 * invocation order does.
 */

/* ── Legacy task-type key resolution (DOM-free) ────────────────
   Replicates task-config.engine.js's deriveTaskType() registryKey lookup
   without touching global `state` or the DOM, so TASK_DATA.taskTypeKey can
   be computed at resetTaskData() time — before the overview panel partial
   (and its chip containers) has been fetched into the page. Legacy,
   out-of-scope machinery (SAMPLING_DEFAULTS_BY_TYPE) still keys off this
   single-registryKey value; results and exports read outputs[] (#1149). */
function resolveLegacyTaskTypeKey(taskCategories, taskInputTypes, taskOutputTypes) {
  var cats = taskCategories || [];
  var inputs = taskInputTypes || [];
  var outputs = taskOutputTypes || [];
  if (!cats.length || !outputs.length) return '';
  var keys = {};
  Object.keys(TASK_TAXONOMY).forEach(function(catKey) {
    if (cats.indexOf(catKey) < 0) return;
    var catDef = TASK_TAXONOMY[catKey];
    Object.keys(catDef.granularities).forEach(function(granKey) {
      if (inputs.length && inputs.indexOf(granKey) < 0) return;
      var granDef = catDef.granularities[granKey];
      Object.keys(granDef.subtypes).forEach(function(subKey) {
        if (outputs.length && outputs.indexOf(subKey) < 0) return;
        var rk = granDef.subtypes[subKey].registryKey;
        if (rk) keys[rk] = true;
      });
    });
  });
  var resolved = Object.keys(keys);
  return resolved.length ? resolved[0] : '';
}

/* ── Required-globals shims for task-config.engine.js ─────────── */
function el(id) { return document.getElementById(id); }

function showFieldError(errId, show, msg) {
  var node = el(errId);
  if (!node) return;
  if (show) {
    node.textContent = msg || '';
    node.classList.add('show');
  } else {
    node.classList.remove('show');
  }
}

function markDirty() {
  if (state.overviewEditMode) state.overviewDirty = true;
  if (state.settingsEditMode) state.settingsDirty = true;
}

/* task-detail has no step wizard; the engine calls this after every field
   change, so the labeling settings refresh their errors here (#1159). Queued
   because the taxonomy editor calls this before it redraws its rows. */
function revalidateCurrentStep() { queueMicrotask(function() { if (state.settingsEditMode) validateLabelingEdit(); }); }

/* saveCodeToVisual() calls this on the outputs[] path; task-new defines the
   step validator, task-detail has none, so an undefined call aborted 套用
   after the backfill but before it could report success. */
function validateStep2() {}

function track(event, extra) {
  trackEvent(event, extra);
}

/* Mirrors task-new's own mock estimate (no live sampling wizard on this page). */
function getDatasetTotalEstimate() {
  return 10000;
}

/* ── Flat chip: called after any chip toggle (interactive edits only) ── */
function onChipSelectionChange() {
  state.codeDraftDirty = false;
  rebuildOutputChips();
  deriveTaskType();
  reconcileOutputConfigs();
  renderTemplateBtns();
  renderSchemaFields();
  markDirty();
  revalidateCurrentStep();
}

/* ── Dataset seeding: synchronously replay processFileQueue()'s single-file
   success branch against a profile's already-parsed datasetRecords, so the
   Step 1 dataset + field-role table render pre-filled without a real upload. */
function seedDatasetFromProfile(profile) {
  var records = Array.isArray(profile.datasetRecords) ? profile.datasetRecords : [];
  state._datasetRoots = records.length || profile.datasetFileName ? [records] : [];
  state.datasetFiles = [];
  state.fieldRoleMap = {};
  state._roleMapBySource = {};
  var candidates = collectRecordCandidates(records);
  state.datasetCandidates = candidates;
  state.datasetRecordPath = candidates.length ? candidates[0].path : '$';
  analyzeDataset();
  /* Apply the profile's known field-role mapping after analysis, since
     analyzeDataset() only prunes stale roles — it never assigns new ones. */
  state.fieldRoleMap = Object.assign({}, profile.fieldRoleMap || {});
  /* issue singyichen/label-suite#1338: the engine's own render-time revert rule validates this. */
  state.listTitleField = profile.list_title_field ?? null;
  state.listTitleReverted = false;
  if (state._datasetRoots.length) state.datasetFiles.push({ imported: true,
    name: profile.datasetFileName || 'dataset.json',
    size: JSON.stringify(records).length,
  });
  state._datasetVersion = (state._datasetVersion || 0) + 1;
  state.previewInited = false;
  state.previewEntities = [];
  state.previewTriples = [];
  state.activeEntityType = null;
}

/* §基本資料 第 5、6 條（#764 第 5、6 條）：上傳區一直看得到、可以分次追加多個檔，
   全部合併成同一個資料集。追加的檔案欄位必須和已有的相同（引擎的
   processFileQueue() 會擋）；要換成欄位不同的資料集，先把已有的檔案全部移除
   再上傳（Q68）。原本每次選檔都整組取代。
   全部移除之後再上傳是一份新的資料集：項目對名稱要依新欄位重新初始化
   （§標記設定 第 30 條），不得帶回前一份的名稱。 */
function appendDatasetFiles(fileList) {
  if (!state.datasetFiles.length) state._pendingItemPairLabels = null;
  addDatasetFiles(fileList);
}

/* ── Profile seeding orchestrator ──────────────────────────────
   Seeds the engine's chip/output-config/dataset state from TASK_DATA (the
   mutable, currently-active task record — see resetTaskData() in
   task-detail.html). Idempotent per taskId so switching between the
   basic-info and settings edit forms without saving does not clobber
   in-progress chip/config edits; startOverviewEdit()/startSettingsEdit()
   call this unconditionally, and cancelOverviewEdit()/cancelSettingsEdit()
   clear the guard so the next edit-open reseeds from the saved TASK_DATA. */
function ensureTaskConfigSeeded() {
  if (state._configSeededForTaskId === TASK_DATA.taskId) return;
  state.taskCategories = (TASK_DATA.taskCategories || []).slice();
  state.taskInputTypes = (TASK_DATA.taskInputTypes || []).slice();
  state.taskOutputTypes = (TASK_DATA.outputs || []).map(function(o) { return o.type; });
  initTaskTypeChips();
  /* buildChips() renders every chip unchecked (task-new starts blank);
     reflect the seeded selection into the chip DOM. */
  syncChipsFromState();
  deriveTaskType();
  state.outputConfigs = {};
  (TASK_DATA.outputs || []).forEach(function(out) {
    state.outputConfigs[out.type] = normalizeOutputConfig(out.type, out.config || {}, state.lang);
  });
  /* Load the task's stored dialogue_fields into the shared state (same field
     task-new uses) so the auto list title / dialogue preview resolve the
     first turn instead of the count text (singyichen/label-suite#1386). */
  state.dialogueFields = TASK_DATA.dialogue_fields ? Object.assign({}, TASK_DATA.dialogue_fields) : null;
  state.prefillFields = TASK_DATA.prefill_fields ? Object.assign({}, TASK_DATA.prefill_fields) : null;
  /* §基本資料 第 11 條（Q69，#764 第 11 條）：存成「沒有」的任務再進編輯時，對話串
     開關維持關閉，不自動打開也不預填；偵測得到對話串才顯示這一區。 */
  state.dialogueDeclined = !TASK_DATA.dialogue_fields;
  state.itemPairLabels = Array.isArray(TASK_DATA.itemPairLabels) ? TASK_DATA.itemPairLabels.slice() : null;
  /* seedDatasetFromProfile() below bumps _datasetVersion, so the next
     renderSchemaFields() runs its auto-population reset; the pending copy
     lets that reset restore the saved labels instead of wiping them. */
  state._pendingItemPairLabels = state.itemPairLabels ? state.itemPairLabels.slice() : null;
  seedDatasetFromProfile({
    datasetRecords: TASK_DATA.datasetRecords,
    datasetFileName: TASK_DATA.datasetFileName,
    fieldRoleMap: TASK_DATA.fieldRoleMap,
    list_title_field: TASK_DATA.list_title_field,
  });
  /* Q65：儲存時比對資料集有沒有換過（seedDatasetFromProfile() 已經把版本推進一次）。 */
  state._seededDatasetVersion = state._datasetVersion;
  state._pendingConfigFileName = null;
  state._appliedConfigFileName = null;
  state._configSeededForTaskId = TASK_DATA.taskId;
}

function resetTaskConfigSeedGuard() {
  state._configSeededForTaskId = null;
}

/* ── Generic (config-driven) output-config summary for the 標記設定 view ──
   Reads OUTPUT_TYPE_REGISTRY field definitions instead of any per-type
   branch, so a newly registered output type needs no changes here
   (constitution: Generalization-First). */
function getOutputTypeDisplayLabel(outKey) {
  /* Display labels come from TASK_TAXONOMY's subtype names (the Step 1
     output-chip labels, e.g. 單維度), matching task-list's 任務類型 column.
     OUTPUT_TYPE_REGISTRY labels are the Step 2 editor names (e.g.
     單維度回歸) and intentionally differ for the regression types. */
  var found = null;
  Object.keys(TASK_TAXONOMY).some(function(catKey) {
    var grans = TASK_TAXONOMY[catKey].granularities;
    return Object.keys(grans).some(function(granKey) {
      var subDef = grans[granKey].subtypes[outKey];
      if (subDef) { found = subDef; return true; }
      return false;
    });
  });
  if (!found) return outKey;
  return state.lang === 'en' ? found.en : found.zh;
}

/* Flat taxonomy-tree values (no node has children) keep the comma-joined text. */
function isHierarchicalTaxonomyField(config, field) {
  return field.type === 'taxonomy-tree' &&
    collectTaxonomyEntries(getOutputConfigFieldValue(config, field)).some(function(entry) { return entry.depth > 1; });
}

/* §標記設定 第 3 條（#764 第 14 條）：摘要讀起來是設定摘要，不是原始值。每個欄位寫成
   「欄位名稱：值」，欄位名稱、選項名稱都取自登錄表（OUTPUT_TYPE_REGISTRY 的
   zh / en 與 optionLabels），是非值用頁面的「是／否」，不在這裡另定文案。
   原本直接串原始值，例如 `character · true`。 */
function formatOutputConfigFieldValue(field, value) {
  if (typeof value === 'boolean') return t(value ? 'yes' : 'no');
  if (field.optionLabels && typeof value === 'string') {
    var labels = field.optionLabels[state.lang] || field.optionLabels.zh || {};
    if (labels[value]) return labels[value];
  }
  /* W9（#764 ui-design 文案第 7 項）：清單以「，」串起（英文 `, `）；維度寫成
     「{name} {min}–{max}」。 */
  if (Array.isArray(value)) {
    return value.map(function(item) {
      if (field.type === 'va-dimensions' && item && typeof item === 'object') {
        return item.name + ' ' + item.min + '–' + item.max;
      }
      if (item && typeof item === 'object') return item.name || item.label || JSON.stringify(item);
      return String(item);
    }).join(t('settingsTagSeparator'));
  }
  if (value && typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function summarizeOutputConfigForDisplay(outKey, config) {
  var outReg = OUTPUT_TYPE_REGISTRY[outKey];
  if (!outReg || !Array.isArray(outReg.fields)) return '';
  var parts = [];
  outReg.fields.forEach(function(field) {
    if (field.key === 'allow_bypass' || isHierarchicalTaxonomyField(config, field)) return;
    var value = getOutputConfigFieldValue(config, field);
    if (value === undefined || value === null || value === '') return;
    if (Array.isArray(value) && !value.length) return;
    var fieldLabel = field[state.lang] || field.zh || field.key;
    parts.push(fieldLabel + (state.lang === 'zh' ? '：' : ': ') + formatOutputConfigFieldValue(field, value));
  });
  return parts.join(' · ');
}

/* §標記設定 第 6 條（Q66，#764 第 13 條）：那個輸出類型至少有一個必填欄位，摘要列才加紅星。 */
function outputTypeHasRequiredField(outKey) {
  var outReg = OUTPUT_TYPE_REGISTRY[outKey];
  return Boolean(outReg && Array.isArray(outReg.fields) && outReg.fields.some(function(field) { return field.required; }));
}

/* Hierarchical (registry type 'taxonomy-tree') fields are shown as a read-only
   node list instead of text (FR-014i-1): depth-first pre-order, every node. */
function summarizeOutputTaxonomyNodes(outKey, config) {
  var outReg = OUTPUT_TYPE_REGISTRY[outKey];
  if (!outReg || !Array.isArray(outReg.fields)) return [];
  var nodes = [];
  outReg.fields.forEach(function(field) {
    if (!isHierarchicalTaxonomyField(config, field)) return;
    collectTaxonomyEntries(getOutputConfigFieldValue(config, field)).forEach(function(entry) {
      nodes.push({ name: entry.namePath[entry.namePath.length - 1], depth: entry.depth, path: entry.namePath });
    });
  });
  return nodes;
}

/* ── Event bindings for the Step 1 / Step 2 parity surfaces ────
   Called once from task-detail.html's init(), after the overview panel
   partial has been fetched into the DOM (see loadAllTabPanels()). */
var codeValidateTimer = null;
/* Drop a pending debounce so a stale run cannot re-enable 套用 after the Code
   panel is reset (settings edit cancelled). */
function cancelCodeValidation() { clearTimeout(codeValidateTimer); }

function bindTaskConfigEvents() {
  el('datasetUploadZone').addEventListener('click', function() { el('datasetFileInput').click(); });
  el('datasetUploadZone').addEventListener('keydown', function(e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el('datasetFileInput').click(); }
  });
  el('datasetUploadZone').addEventListener('dragover', function(e) { e.preventDefault(); el('datasetUploadZone').classList.add('dragover'); });
  el('datasetUploadZone').addEventListener('dragleave', function() { el('datasetUploadZone').classList.remove('dragover'); });
  el('datasetUploadZone').addEventListener('drop', function(e) {
    e.preventDefault();
    el('datasetUploadZone').classList.remove('dragover');
    if (e.dataTransfer.files.length) appendDatasetFiles(e.dataTransfer.files);
  });
  el('datasetFileInput').addEventListener('change', function() {
    if (this.files.length) appendDatasetFiles(this.files);
    this.value = '';
  });
  /* #datasetPreviewCloseBtn / #datasetPreviewModal close-on-backdrop-click
     bindings are already wired in task-detail.html's own init(). */

  el('taxonomyDeleteCancelBtn').addEventListener('click', hideTaxonomyDeleteModal);
  el('taxonomyDeleteConfirmBtn').addEventListener('click', function() {
    var cb = state.taxonomyDeleteCallback;
    hideTaxonomyDeleteModal();
    if (cb) cb();
  });
  el('taxonomyDeleteModal').addEventListener('click', function(e) {
    if (e.target === el('taxonomyDeleteModal')) hideTaxonomyDeleteModal();
  });
  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && el('taxonomyDeleteModal').classList.contains('show')) hideTaxonomyDeleteModal();
  });

  el('uploadConfigBtn').addEventListener('click', function() { el('configFileInput').click(); });
  el('configFileInput').addEventListener('change', function() {
    /* Q70（#764 第 12 條）：檔名要等「套用」並「儲存」之後才寫入。 */
    if (this.files && this.files[0]) {
      state._pendingConfigFileName = this.files[0].name;
      loadConfigFile(this.files[0]);
    }
    this.value = '';
  });
  /* #formatYamlBtn / #formatJsonBtn call setCodeFormat() via inline onclick
     in overview.html's markup, matching task-new.html's pattern. */
  /* Live validation (FR-026 (3), AC-3.62): syntax and schema checks without
     touching state, so Visual keeps the last valid config while the draft is
     invalid; 套用 stays disabled until it passes. */
  function validateCodeDraft() {
    var draft = parseCodeDraft(el('codeEditor').value);
    var message = draft.message
      || (Array.isArray(draft.parsed.outputs) ? validateCodeOutputsSchema(draft.parsed).error : '')
      || '';
    el('codeErrorBar').classList.toggle('hidden', !message);
    if (message) setText('codeErrorMsg', message);
    el('saveCodeBtn').disabled = Boolean(message);
  }
  el('codeEditor').addEventListener('input', function() {
    state.codeDraftDirty = true;
    markDirty();
    el('saveCodeBtn').disabled = false;
    clearTimeout(codeValidateTimer);
    codeValidateTimer = setTimeout(validateCodeDraft, 250);
  });
  el('saveCodeBtn').addEventListener('click', function() {
    clearTimeout(codeValidateTimer);
    /* Applying only backfills Visual; header 儲存 is the sole submit, so use
       the task-detail toast instead of the shared (task-new) toastCodeSaved. */
    var keptBypass = describeKeptBypass(el('codeEditor').value);
    if (saveCodeToVisual(false)) {
      if (state._pendingConfigFileName) state._appliedConfigFileName = state._pendingConfigFileName;
      showToast(t('settingsCodeAppliedToast') + (keptBypass ? '\n' + keptBypass : ''), keptBypass ? 'warning' : 'success');
    }
  });
}

/* ── 只有 1 位標記員（03-03 §抽樣設定 第 22、23 條、§概覽 第 36 條、Q124，#1405） ──
   那一句只是說明，不擋任何操作。示範：`sim_min_annotators=1` 存著的最少標記者數是 1；
   `sim_annotators=1` 啟用中的標記員只留第一位；等待 IAA 確認再加 `sim_iaa=one-annotator`。 */
function applySingleAnnotatorDemo(params) {
  if (params.get('sim_min_annotators') === '1') TASK_DATA.minAnnotators = 1;
  if (params.get('sim_annotators') !== '1') return;
  var kept = getActiveAnnotatorMembers()[0];
  TASK_MEMBERS = TASK_MEMBERS.filter(function(member) { return member.taskRole !== 'annotator' || member.status !== 'active' || member === kept; });
}

function renderSingleAnnotatorNote(id, value) {
  var single = Number(value) === 1;
  setText(id, single ? t('singleAnnotatorNote') : '');
  if (el(id)) el(id).classList.toggle('hidden', !single);
}

/* 只有自由文字的任務本來就沒有 IAA，照舊。 */
function hasMeasuredOutput(round) {
  return getRoundOutputs(round).some(function(out) { return out.measured; });
}

function isSingleAnnotatorDraft() {
  return Number(TASK_DATA.minAnnotators) === 1 && getActiveAnnotatorMembers().length === 1 && hasMeasuredOutput({});
}

/* 回合的「標記者」是 1，而且送出過標記的只有一位：好幾位各標不同筆時，那一句不成立。 */
function isSingleAnnotatorRound(round) {
  if (Number(round.annotators) !== 1 || !hasMeasuredOutput(round)) return false;
  var people = {};
  TASK_RUNS.filter(function(run) { return run.id === 'r' + Number(round.round); }).forEach(function(run) {
    run.samples.forEach(function(sample) {
      sample.annotations.forEach(function(annotation) { if (annotation.submittedAt) people[annotation.annotator] = true; });
    });
  });
  return Object.keys(people).length === 1;
}
