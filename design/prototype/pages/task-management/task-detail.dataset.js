/* task-detail.dataset.js
 * 任務詳情「基本資料」的資料集：已匯入與新檔案的分別、還沒有資料集的草稿、新檔案的欄位分類與個資審查、
 * 上傳時的等待說明，以及「下一步」卡片的測試集缺答案說明（#1409，照 #1200 的裁定）。
 *
 * 共用引擎 task-config.*.js 也給新增任務頁（task-new.html）用，那一頁由維護者凍結，所以做法同
 * task-detail.labeling.js：在它之後載入，換掉引擎的全域函式，引擎本身一行不改。
 * 分類的規則照規格 03-02 §逐欄選分類、§個資審查、§什麼時候才能離開欄位分類 與 03-03 §基本資料 第 14 條；
 * 發布被擋照 05-03 §誰讀得到什麼 第 6 條。
 *
 * 示範狀態（網址參數，不帶時畫面不變）：
 *   sim_new_files=1|2       按「編輯」時已經加好一個或兩個新檔案
 *   sim_no_dataset=1        還沒有資料集的草稿；和 sim_new_files 一起帶時，新檔案多一欄 split
 *   sim_upload_wait=1       帶著新檔案儲存之後停在上傳中
 *   sim_missing_answers=N   按「新增試標回合」被擋：測試集有 N 筆缺答案；annotator 是自己也是標記員
 */
(function () {
  'use strict';

  /* 字面逐字照前端的語言檔（taskNew.json 的 classification、taskDetail.json 的 settings.basic 與
     overview.publish.missingAnswers）；_one／_other 是英文的單複數。 */
  /* TEXT:begin */
  var TEXT = {
    zh: {
      'intro': '決定每一欄能不能給標記員看。標成受保護的欄位，標記員在任何地方都看不到；匯入之後，你也不能再從平台讀回它的內容。',
      'newFilesOnly': '只有這次新增的檔案要分類與審查，已匯入的檔案不用重做。',
      'status.joined': '{{classification}}・{{review}}',
      'status.classified_one': '{{n}} 欄都已分類',
      'status.classified_other': '{{n}} 欄都已分類',
      'status.unclassified_one': '{{n}} 欄未分類',
      'status.unclassified_other': '{{n}} 欄未分類',
      'status.conflict': '分類有問題',
      'status.reviewed': '審查完成',
      'status.notReviewed': '審查未完成',
      'summary.counts': '可公開 <num>{{public}}</num>・標準答案 <num>{{answer}}</num>・資料切分 <num>{{split}}</num>・個資或其他 <num>{{other}}</num>・<open>未分類 <openNum>{{unclassified}}</openNum></open>',
      'summary.markRest': '其餘都標成「個資或其他」',
      'summary.apply': '把這份分類套用到其他檔案',
      'table.column': '欄位',
      'table.first': '第一筆的內容',
      'table.firstShort': '第一筆',
      'table.role': '用途',
      'table.kind': '分類',
      'table.label': '欄位分類：{{name}}',
      'table.kindOf': '{{column}} 的分類',
      'table.viewContent': '看內容',
      'table.viewContentOf': '看內容：{{column}}',
      'kinds.none': '請選擇',
      'kinds.public': '可公開',
      'kinds.answer': '受保護：標準答案',
      'kinds.split': '受保護：資料切分',
      'kinds.other': '受保護：個資或其他',
      'roles.unused': '不使用',
      'roles.input': '輸入',
      'roles.evidence': '背景',
      'roles.output': '輸出',
      'hints.hasRole': '這一欄有用途，只能是可公開。',
      'hints.nested': '裡面的所有子欄位都會一起公開。',
      'hints.noAnswer': '這個檔案沒有標準答案欄位。',
      'hints.noAnswerWithTest': '這個檔案有測試集，但沒有標準答案欄位。可以建立任務，但不能發布試標。',
      'problems.unclassified': '還沒有分類，請選擇可公開或受保護。',
      'problems.unclassifiedIn': '{{file}} 的「{{column}}」還沒有分類，請選擇可公開或受保護。',
      'problems.roleAbove': '「{{column}}」的用途是{{role}}，不能受保護。請改成可公開，或在上方把用途改成不使用。',
      'problems.severalSplits': '一個檔案只能有一欄是資料切分。',
      'problems.splitValues_one': '「{{column}}」有 {{n}} 筆的值不是訓練、驗證或測試，請修正來源檔後重新上傳。',
      'problems.splitValues_other': '「{{column}}」有 {{n}} 筆的值不是訓練、驗證或測試，請修正來源檔後重新上傳。',
      'problems.outcome': '請選擇審查結果。',
      'problems.contradiction': '還沒有任何欄位標成受保護，請修改分類或審查結果。',
      'problems.basis': '請寫下審查依據。',
      'problems.basisTooLong': '審查依據最多 {{max}} 字，目前 {{n}} 字。',
      'notes.sourceChanged': '已換資料列來源，請重新分類。',
      'notes.titleReverted': '「{{column}}」標成受保護，清單標題已改回自動。',
      'notes.applied_one': '已套用到 {{n}} 個檔案，請逐一完成個資審查。',
      'notes.applied_other': '已套用到 {{n}} 個檔案，請逐一完成個資審查。',
      'notes.marked_one': '已把 {{n}} 欄標成「個資或其他」。',
      'notes.marked_other': '已把 {{n}} 欄標成「個資或其他」。',
      'contentDialog.title': '「{{column}}」第一筆的內容',
      'applyDialog.title': '套用到其他檔案？',
      'applyDialog.description_one': '「{{name}}」的分類會蓋掉其他 {{n}} 個檔案已經選的分類。個資審查不會複製。',
      'applyDialog.description_other': '「{{name}}」的分類會蓋掉其他 {{n}} 個檔案已經選的分類。個資審查不會複製。',
      'applyDialog.confirm': '套用',
      'review.title': '個資審查：{{name}}',
      'review.outcome': '審查結果',
      'review.outcomes.no_sensitive_content': '這個檔案沒有個資或敏感內容',
      'review.outcomes.sensitive_fields_protected': '有，相關欄位都已標成受保護',
      'review.outcomes.deidentified_before_upload': '有，上傳前已經去識別化',
      'review.basis': '審查依據',
      'review.basisHelp': '只寫依據，不要貼上資料裡的真實個資。最多 {{max}} 字。',
      'review.basisPlaceholder': '例：依哪一份同意書或去識別化程序、什麼時候、由誰檢查過',
      'review.evidence': '證明文件（選填）',
      'review.choose': '選擇檔案',
      'review.evidenceHelp': 'PDF、圖片（PNG、JPG、JPEG、WebP）或 Markdown。標記員與審核員看不到。',
      'review.evidenceTaken': '「{{name}}」沒有加入，這個檔案已經有一份證明文件。要換的話，請先移除原本的。',
      'uploading': '正在上傳並匯入資料集，檔案較大時可能要幾分鐘，請不要關閉這個分頁。',
      'title': '欄位分類',
      'fileGroup': '資料集',
      'prefixed': '「{{name}}」：{{message}}',
      'close': '關閉',
      'cancel': '取消',
      'review.rejected.format': '「{{name}}」不是支援的格式，沒有加入。附件只接受 PDF、圖片（PNG、JPG、JPEG、WebP）或 Markdown。',
      'review.rejected.size': '「{{name}}」超過 {{max}} MB，沒有加入。每個附件最多 {{max}} MB。',
      'removeEvidence': '移除「{{name}}」',
      'dataset.imported': '已匯入',
      'dataset.newFile': '新檔案',
      'dataset.none': '這個任務還沒有資料集。上傳檔案，再完成欄位分類與個資審查，就能補上。',
      'missing.title_one': '測試集有 {{n}} 筆沒有標準答案，不能發布試標。',
      'missing.title_other': '測試集有 {{n}} 筆沒有標準答案，不能發布試標。',
      'missing.fix': '請在來源檔補上答案，再到「設定」的「基本資料」移除原本的檔案、重新上傳。',
      'missing.listedFirst_one': '以下是前 {{n}} 筆。檔案順序和「基本資料」的檔案清單相同，筆數照檔案原本的位置數。',
      'missing.listedFirst_other': '以下是前 {{n}} 筆。檔案順序和「基本資料」的檔案清單相同，筆數照檔案原本的位置數。',
      'missing.listedAll_one': '以下是這 {{n}} 筆。檔案順序和「基本資料」的檔案清單相同，筆數照檔案原本的位置數。',
      'missing.listedAll_other': '以下是這 {{n}} 筆。檔案順序和「基本資料」的檔案清單相同，筆數照檔案原本的位置數。',
      'missing.file': '第 {{n}} 個檔案',
      'missing.rows_one': '第 {{rows}} 筆',
      'missing.rows_other': '第 {{rows}} 筆',
      'missing.separator': '、',
      'missing.annotator': '你也是這個任務的標記員，所以不列出是哪幾筆。'
    },
    en: {
      'intro': 'Decide whether annotators can see each column. Annotators never see a protected column anywhere, and after import you can\'t read its content back from the platform either.',
      'newFilesOnly': 'Only the files you added this time need classification and review. Imported files don\'t.',
      'status.joined': '{{classification}} · {{review}}',
      'status.classified_one': '{{n}} column classified',
      'status.classified_other': 'All {{n}} columns classified',
      'status.unclassified_one': '{{n}} column not classified',
      'status.unclassified_other': '{{n}} columns not classified',
      'status.conflict': 'Classification needs fixing',
      'status.reviewed': 'Review complete',
      'status.notReviewed': 'Review incomplete',
      'summary.counts': 'Public <num>{{public}}</num> · Ground truth <num>{{answer}}</num> · Data split <num>{{split}}</num> · Personal or other <num>{{other}}</num> · <open>Not classified <openNum>{{unclassified}}</openNum></open>',
      'summary.markRest': 'Mark the rest as "Personal data or other"',
      'summary.apply': 'Apply this classification to the other files',
      'table.column': 'Column',
      'table.first': 'First record',
      'table.firstShort': 'First record',
      'table.role': 'Role',
      'table.kind': 'Classification',
      'table.label': 'Column classification: {{name}}',
      'table.kindOf': 'Classification for {{column}}',
      'table.viewContent': 'View content',
      'table.viewContentOf': 'View content: {{column}}',
      'kinds.none': 'Choose',
      'kinds.public': 'Public',
      'kinds.answer': 'Protected: ground truth',
      'kinds.split': 'Protected: data split',
      'kinds.other': 'Protected: personal data or other',
      'roles.unused': 'Not used',
      'roles.input': 'Input',
      'roles.evidence': 'Evidence',
      'roles.output': 'Output',
      'hints.hasRole': 'This column has a role, so it can only be public.',
      'hints.nested': 'All fields inside it become public too.',
      'hints.noAnswer': 'This file has no ground truth column.',
      'hints.noAnswerWithTest': 'This file has a test set but no ground truth column. You can create the task, but you can\'t publish a trial round.',
      'problems.unclassified': 'Not classified yet. Choose public or protected.',
      'problems.unclassifiedIn': '"{{column}}" in {{file}} isn\'t classified yet. Choose public or protected.',
      'problems.roleAbove': '"{{column}}" has the role {{role}}, so it can\'t be protected. Make it public, or set its role to not used above.',
      'problems.severalSplits': 'A file can have only one data split column.',
      'problems.splitValues_one': '{{n}} record in "{{column}}" isn\'t train, validation or test. Fix the source file and upload it again.',
      'problems.splitValues_other': '{{n}} records in "{{column}}" aren\'t train, validation or test. Fix the source file and upload it again.',
      'problems.outcome': 'Choose a review result.',
      'problems.contradiction': 'No column is marked as protected yet. Change the classification or the review result.',
      'problems.basis': 'Write the basis for the review.',
      'problems.basisTooLong': 'The basis can be up to {{max}} characters. It has {{n}}.',
      'notes.sourceChanged': 'The record source changed. Classify the columns again.',
      'notes.titleReverted': '"{{column}}" is protected, so the list title was reset to auto.',
      'notes.applied_one': 'Applied to {{n}} file. Complete the review for each one.',
      'notes.applied_other': 'Applied to {{n}} files. Complete the review for each one.',
      'notes.marked_one': 'Marked {{n}} column as "Personal data or other".',
      'notes.marked_other': 'Marked {{n}} columns as "Personal data or other".',
      'contentDialog.title': 'First record of "{{column}}"',
      'applyDialog.title': 'Apply to the other files?',
      'applyDialog.description_one': 'The classification of "{{name}}" will replace what you chose for the other {{n}} file. The personal data review isn\'t copied.',
      'applyDialog.description_other': 'The classification of "{{name}}" will replace what you chose for the other {{n}} files. The personal data review isn\'t copied.',
      'applyDialog.confirm': 'Apply',
      'review.title': 'Personal data review: {{name}}',
      'review.outcome': 'Review result',
      'review.outcomes.no_sensitive_content': 'This file has no personal data or sensitive content',
      'review.outcomes.sensitive_fields_protected': 'It does, and those columns are marked as protected',
      'review.outcomes.deidentified_before_upload': 'It did, and it was de-identified before upload',
      'review.basis': 'Basis for the review',
      'review.basisHelp': 'Write only the basis. Don\'t paste real personal data from the file. Up to {{max}} characters.',
      'review.basisPlaceholder': 'Example: which consent form or de-identification procedure, when, and who checked it',
      'review.evidence': 'Evidence (optional)',
      'review.choose': 'Choose file',
      'review.evidenceHelp': 'PDF, image (PNG, JPG, JPEG, WebP) or Markdown. Annotators and reviewers can\'t see it.',
      'review.evidenceTaken': '"{{name}}" wasn\'t added because this file already has an evidence document. Remove it first to replace it.',
      'uploading': 'Uploading and importing the dataset. Large files can take a few minutes. Don\'t close this tab.',
      'title': 'Column classification',
      'fileGroup': 'Dataset',
      'prefixed': '"{{name}}": {{message}}',
      'close': 'Close',
      'cancel': 'Cancel',
      'review.rejected.format': '"{{name}}" wasn\'t added because its format isn\'t supported. Attachments must be PDF, images (PNG, JPG, JPEG, WebP), or Markdown.',
      'review.rejected.size': '"{{name}}" wasn\'t added because it\'s larger than {{max}} MB. Each attachment can be up to {{max}} MB.',
      'removeEvidence': 'Remove "{{name}}"',
      'dataset.imported': 'Imported',
      'dataset.newFile': 'New file',
      'dataset.none': 'This task has no dataset yet. Upload the files and complete the classification and review to add one.',
      'missing.title_one': '{{n}} test set record has no ground truth, so the trial round can\'t be published.',
      'missing.title_other': '{{n}} test set records have no ground truth, so the trial round can\'t be published.',
      'missing.fix': 'Add the answers to the source file, then go to Task basics in Settings, remove the original file and upload it again.',
      'missing.listedFirst_one': 'This is the first {{n}}. Files are in the same order as in Task basics, and records are counted by their position in the file.',
      'missing.listedFirst_other': 'These are the first {{n}}. Files are in the same order as in Task basics, and records are counted by their position in the file.',
      'missing.listedAll_one': 'This is the {{n}} record. Files are in the same order as in Task basics, and records are counted by their position in the file.',
      'missing.listedAll_other': 'These are the {{n}} records. Files are in the same order as in Task basics, and records are counted by their position in the file.',
      'missing.file': 'File {{n}}',
      'missing.rows_one': 'record {{rows}}',
      'missing.rows_other': 'records {{rows}}',
      'missing.separator': ', ',
      'missing.annotator': 'You are also an annotator on this task, so the records aren\'t listed.'
    }
  };
  /* TEXT:end */

  var KINDS = ['public', 'answer', 'split', 'other'];
  var OUTCOMES = ['no_sensitive_content', 'sensitive_fields_protected', 'deidentified_before_upload'];
  /* 資料切分接受的六種寫法，值是「是不是測試」。 */
  var SPLITS = { '訓練': false, train: false, '驗證': false, validation: false, '測試': true, test: true };
  var EVIDENCE_TYPES = ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'md'];
  var BASIS_MAX = 500;
  var EVIDENCE_MAX_MB = 20;
  var MISSING_LISTED_MAX = 50;
  var ICON_ALERT = '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>';
  var ICON_REMOVE = '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>';

  var params = new URLSearchParams(window.location.search);

  function tx(key, vars) {
    var dict = TEXT[state.lang === 'en' ? 'en' : 'zh'];
    var text = dict[key];
    if (text === undefined) text = dict[key + (vars && vars.count === 1 ? '_one' : '_other')];
    return text.replace(/\{\{(\w+)\}\}/g, function (match, name) { return vars && name in vars ? vars[name] : match; });
  }
  function num(value) { return new Intl.NumberFormat(state.lang === 'en' ? 'en' : 'zh-TW').format(value); }

  /* 建一個元素；attrs 的 on* 是事件，text 是文字，其餘是屬性，children 可以有 null。 */
  function h(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      var value = attrs[key];
      if (value === null || value === undefined || value === false) return;
      if (key === 'text') node.textContent = value;
      else if (key.slice(0, 2) === 'on') node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    });
    (children || []).forEach(function (child) { if (child) node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child); });
    return node;
  }
  function icon(paths, size) {
    var holder = document.createElement('span');
    holder.className = 'dsc-icon';
    holder.setAttribute('aria-hidden', 'true');
    holder.innerHTML = taxonomyIcon(paths, size); /* static markup */
    return holder;
  }
  function fill(host, children) {
    if (!host) return;
    clearChildren(host);
    children.forEach(function (child) { if (child) host.appendChild(child); });
  }
  function fieldError(id, message) {
    return h('div', { class: 'field-error-msg' + (message ? ' show' : ''), id: id, text: message || '' });
  }

  /* ── 新檔案的分類與審查 ─────────────────────────────────────────
     跟著檔案物件走：檔案移除、取消或存好之後就沒有了，不寫進瀏覽器，也不寫進紀錄。 */
  var filledByFile = new WeakMap();
  var ui = {};
  function resetUi() {
    ui = { selected: null, sourcePath: null, sourceChanged: false, revertedTitle: null };
  }
  resetUi();

  function blankFile() {
    return { kinds: new Map(), review: { outcome: null, basis: '', evidence: null, rejected: '' } };
  }
  function filledOf(file) {
    if (!filledByFile.has(file)) filledByFile.set(file, blankFile());
    return filledByFile.get(file);
  }
  function newFiles() {
    return state.datasetFiles.map(function (file, idx) { return { file: file, idx: idx }; })
      .filter(function (entry) { return !entry.file.imported; });
  }
  function recordsOf(entry) { return extractRecordsAtPath(state._datasetRoots[entry.idx], state.datasetRecordPath) || []; }
  function columnsOf(entry) { return buildFieldProfile(recordsOf(entry)).columns; }
  function roleOf(col) { var role = state.fieldRoleMap[col]; return role && role !== 'unused' ? role : ''; }

  function checkSplit(entry, col) {
    var result = { invalid: 0, hasTest: false };
    recordsOf(entry).forEach(function (record) {
      var value = record[col];
      if (isEmptyCellValue(value)) return;
      if (typeof value !== 'string' || !Object.prototype.hasOwnProperty.call(SPLITS, value)) result.invalid += 1;
      else if (SPLITS[value]) result.hasTest = true;
    });
    return result;
  }

  /* 一格只說一件事，順序：還沒分類、用途衝突、切分有兩欄、切分的值不合法。 */
  function columnProblem(entry, col, filled, splits) {
    var kind = filled.kinds.get(col);
    if (!kind) return { type: 'unclassified', text: tx('problems.unclassified') };
    if (kind === 'public') return null;
    if (roleOf(col)) return { type: 'role', text: tx('problems.roleAbove', { column: col, role: tx('roles.' + roleOf(col)) }) };
    if (kind !== 'split') return null;
    if (splits > 1) return { type: 'severalSplits', text: tx('problems.severalSplits') };
    var bad = checkSplit(entry, col).invalid;
    return bad ? { type: 'splitValues', text: tx('problems.splitValues', { column: col, count: bad, n: num(bad) }) } : null;
  }

  function checkFile(entry) {
    var filled = filledOf(entry.file);
    var columns = columnsOf(entry);
    var counts = { public: 0, answer: 0, split: 0, other: 0, unclassified: 0 };
    columns.forEach(function (col) { counts[filled.kinds.get(col) || 'unclassified'] += 1; });
    var problems = new Map();
    columns.forEach(function (col) {
      var problem = columnProblem(entry, col, filled, counts.split);
      if (problem) problems.set(col, problem);
    });
    var review = filled.review;
    var length = Array.from(review.basis.trim()).length;
    var outcomeError = review.outcome === null ? tx('problems.outcome')
      : review.outcome === 'sensitive_fields_protected' && !(counts.answer + counts.split + counts.other) ? tx('problems.contradiction') : '';
    var basisError = length === 0 ? tx('problems.basis')
      : length > BASIS_MAX ? tx('problems.basisTooLong', { max: num(BASIS_MAX), n: num(length) }) : '';
    var hasTest = columns.some(function (col) { return filled.kinds.get(col) === 'split' && checkSplit(entry, col).hasTest; });
    var reviewed = !outcomeError && !basisError;
    return {
      entry: entry, name: entry.file.name, columns: columns, counts: counts, problems: problems,
      outcomeError: outcomeError, basisError: basisError, reviewed: reviewed,
      classified: counts.unclassified === 0,
      conflict: Array.from(problems.values()).some(function (problem) { return problem.type !== 'unclassified'; }),
      complete: problems.size === 0 && reviewed,
      noAnswer: counts.answer || counts.unclassified ? '' : hasTest ? 'hints.noAnswerWithTest' : 'hints.noAnswer'
    };
  }
  function checkAll() { return newFiles().map(checkFile); }

  /* 整塊的第一個問題：逐檔，先照表格順序的欄位，再來是審查結果與依據。 */
  function firstProblem(checks) {
    var check = checks.filter(function (each) { return !each.complete; })[0];
    if (!check) return null;
    var col = check.problems.size ? Array.from(check.problems.keys())[0] : null;
    var message;
    if (col !== null) {
      var problem = check.problems.get(col);
      message = problem.type === 'unclassified' ? tx('problems.unclassifiedIn', { file: check.name, column: col }) : problem.text;
    } else {
      message = check.outcomeError || check.basisError;
      if (checks.length > 1) message = tx('prefixed', { name: check.name, message: message });
    }
    return { check: check, message: message, key: col !== null ? 'kind:' + col : check.outcomeError ? 'outcome:0' : 'basis' };
  }
  function selectedCheck(checks) {
    return checks.filter(function (check) { return check.entry.file === ui.selected; })[0] || checks[0];
  }

  /* 任何一個新檔案標成受保護的欄位，不能當清單標題。 */
  function isProtected(col) {
    return newFiles().some(function (entry) {
      var kind = filledOf(entry.file).kinds.get(col);
      return kind !== undefined && kind !== 'public';
    });
  }
  var engineListTitleCandidates = listTitleCandidates;
  listTitleCandidates = function () {
    return engineListTitleCandidates().filter(function (col) { return !isProtected(col); });
  };

  function changed() {
    if (state.listTitleField && isProtected(state.listTitleField)) ui.revertedTitle = state.listTitleField;
    if (ui.revertedTitle && !isProtected(ui.revertedTitle)) ui.revertedTitle = null;
    ui.sourceChanged = false;
    markDirty();
    renderInlineDatasetPreview();
  }
  function announce(text) {
    var live = el('dscAnnouncement');
    if (live) fill(live, [h('span', { text: text })]);
  }

  /* ── 畫面 ── */
  function renderFileButtons(checks, shown) {
    fill(el('dscFiles'), checks.map(function (check) {
      var total = check.columns.length;
      var columnsText = check.conflict ? tx('status.conflict')
        : check.classified ? tx('status.classified', { count: total, n: num(total) })
          : tx('status.unclassified', { count: check.counts.unclassified, n: num(check.counts.unclassified) });
      return h('button', {
        type: 'button', class: 'dsc-file', 'aria-pressed': String(check === shown),
        'data-testid': 'classification-file', 'data-complete': String(check.complete), 'data-fk': 'file:' + check.entry.idx,
        onclick: function () { ui.selected = check.entry.file; renderClassification(); }
      }, [
        h('span', { class: 'dsc-file-name', title: check.name, text: check.name }), ' ',
        h('span', { class: 'dsc-file-status', text: tx('status.joined', { classification: columnsText, review: tx(check.reviewed ? 'status.reviewed' : 'status.notReviewed') }) })
      ]);
    }));
  }

  /* 統計那一句的 <num>、<open> 是前端語言檔的標記，拆開後用節點組，不用 innerHTML。 */
  function countsLine(counts) {
    var values = {};
    Object.keys(counts).forEach(function (key) { values[key] = num(counts[key]); });
    var line = h('p', { class: 'dsc-counts', 'data-testid': 'classification-counts' });
    var target = line;
    tx('summary.counts', values).split(/(<\/?\w+>)/).forEach(function (part) {
      if (part === '<open>') {
        target = line.appendChild(h('span', { class: counts.unclassified ? 'dsc-open' : '' }));
      } else if (part === '</open>') {
        target = line;
      } else if (/^<\w+>$/.test(part)) {
        target = target.appendChild(document.createElement('strong'));
      } else if (/^<\//.test(part)) {
        target = target.parentNode;
      } else if (part) {
        target.appendChild(document.createTextNode(part));
      }
    });
    return line;
  }

  function renderSummary(checks, shown) {
    var filled = filledOf(shown.entry.file);
    var rest = shown.columns.filter(function (col) { return !filled.kinds.has(col) && !roleOf(col); });
    /* 沒有事可做的按鈕用 aria-disabled，不用 disabled：按完之後焦點還要留在上面。 */
    var markRest = h('button', {
      type: 'button', class: 'mini-btn', 'data-fk': 'rest', 'aria-disabled': rest.length ? null : 'true', text: tx('summary.markRest'),
      onclick: function () {
        if (!rest.length) return;
        rest.forEach(function (col) { filled.kinds.set(col, 'other'); });
        changed();
        announce(tx('notes.marked', { count: rest.length, n: num(rest.length) }));
      }
    });
    /* 只有一個檔案時沒有其他檔案可以套用，不畫這一顆。 */
    var apply = checks.length < 2 ? null : h('button', {
      type: 'button', class: 'mini-btn', 'data-fk': 'apply', 'aria-disabled': shown.classified ? null : 'true', text: tx('summary.apply'),
      onclick: function () { if (shown.classified) openApplyDialog(shown, checks); }
    });
    fill(el('dscSummary'), [countsLine(shown.counts), h('div', { class: 'dsc-actions' }, [markRest, apply])]);
  }

  function firstValueCell(entry, col) {
    var value = (recordsOf(entry)[0] || {})[col];
    var nested = value !== null && typeof value === 'object';
    var empty = value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
    return h('td', { role: 'cell' }, [
      h('span', { class: 'dsc-block-label', 'aria-hidden': 'true', text: tx('table.firstShort') }),
      h('span', { class: 'dsc-first', text: empty ? '—' : nested ? JSON.stringify(value) : String(value) }),
      nested ? h('button', {
        type: 'button', class: 'dsc-view-btn', 'data-fk': 'view:' + col, 'aria-label': tx('table.viewContentOf', { column: col }), text: tx('table.viewContent'),
        onclick: function (event) { openContentDialog(col, value, event.currentTarget); }
      }) : null
    ]);
  }

  function kindCell(shown, col, row) {
    var entry = shown.entry;
    var filled = filledOf(entry.file);
    var kind = filled.kinds.get(col);
    var problem = shown.problems.get(col);
    var first = (recordsOf(entry)[0] || {})[col];
    var id = 'dscKind' + row;
    var hints = [
      roleOf(col) && !(problem && problem.type === 'role') ? tx('hints.hasRole') : null,
      kind === 'public' && first !== null && typeof first === 'object' ? tx('hints.nested') : null
    ].filter(Boolean);
    var describedBy = hints.map(function (hint, idx) { return id + 'Hint' + idx; }).concat(problem ? [id + 'Error'] : []);
    var select = h('select', {
      class: 'inline-list-title-select dsc-kind' + (problem ? ' error' : ''), 'data-fk': 'kind:' + col,
      'aria-label': tx('table.kindOf', { column: col }), 'aria-invalid': problem ? 'true' : null, 'aria-describedby': describedBy.join(' ') || null,
      onchange: function (event) { filled.kinds.set(col, event.target.value); changed(); }
    }, [h('option', { value: '', disabled: true, text: tx('kinds.none') })].concat(KINDS.map(function (value) {
      return h('option', { value: value, disabled: Boolean(roleOf(col)) && value !== 'public', text: tx('kinds.' + value) });
    })));
    select.value = kind || '';
    return h('td', { role: 'cell' }, [select].concat(
      hints.map(function (hint, idx) { return h('span', { class: 'dsc-hint', id: id + 'Hint' + idx, text: hint }); }),
      problem ? [fieldError(id + 'Error', problem.text)] : []
    ));
  }

  function renderTable(shown) {
    var kinds = filledOf(shown.entry.file).kinds;
    var profile = buildFieldProfile(recordsOf(shown.entry)).profile;
    var typeLabel = function (col) {
      var types = Object.keys(profile[col].types);
      return types.length === 0 ? t('typeEmpty') : types.length > 1 ? t('typeMixed') : t(types[0]);
    };
    var head = ['table.column', 'table.first', 'table.role', 'table.kind'].map(function (key) {
      return h('th', { scope: 'col', role: 'columnheader', text: tx(key) });
    });
    fill(el('dscTable'), [h('table', { role: 'table', class: 'inline-preview-table dsc-table', 'aria-label': tx('table.label', { name: shown.name }) }, [
      h('thead', { role: 'rowgroup' }, [h('tr', { role: 'row' }, head)]),
      h('tbody', { role: 'rowgroup' }, shown.columns.map(function (col, row) {
        return h('tr', { role: 'row', class: kinds.has(col) ? '' : 'is-unclassified', 'data-testid': 'classification-row' }, [
          h('th', { scope: 'row', role: 'rowheader' }, [
            h('span', { class: 'dsc-col-name', title: col, text: col }),
            h('span', { class: 'inline-preview-type-badge', text: typeLabel(col) })
          ]),
          firstValueCell(shown.entry, col),
          h('td', { role: 'cell' }, [
            h('span', { class: 'dsc-block-label', 'aria-hidden': 'true', text: tx('table.role') }),
            h('span', { text: roleOf(col) ? FIELD_ROLE_LABELS[state.lang][roleOf(col)] : tx('roles.unused') })
          ]),
          kindCell(shown, col, row)
        ]);
      }))
    ])]);
    fill(el('dscNoAnswer'), shown.noAnswer
      ? [h('div', { class: 'dsc-alert ' + (shown.noAnswer === 'hints.noAnswer' ? 'is-info' : 'is-warning'), role: 'note', text: tx(shown.noAnswer) })] : []);
  }

  function addEvidence(review, file) {
    var ext = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase();
    if (EVIDENCE_TYPES.indexOf(ext) < 0) review.rejected = tx('review.rejected.format', { name: file.name });
    else if (file.size > EVIDENCE_MAX_MB * 1048576) review.rejected = tx('review.rejected.size', { name: file.name, max: EVIDENCE_MAX_MB });
    else if (review.evidence) review.rejected = tx('review.evidenceTaken', { name: file.name });
    else { review.evidence = file; review.rejected = ''; markDirty(); }
  }

  function renderReview(shown) {
    var review = filledOf(shown.entry.file).review;
    var required = function () { return h('span', { class: 'dsc-required', 'aria-hidden': 'true', text: '*' }); };
    var outcome = h('fieldset', { class: 'dsc-outcome', 'aria-describedby': shown.outcomeError ? 'dscOutcomeError' : null }, [
      h('legend', { class: 'field-label' }, [tx('review.outcome'), required()])
    ].concat(OUTCOMES.map(function (value, idx) {
      var radio = h('input', {
        type: 'radio', name: 'dscOutcome', value: value, 'data-fk': 'outcome:' + idx,
        onchange: function () { review.outcome = value; markDirty(); renderClassification(); }
      });
      radio.checked = review.outcome === value;
      return h('label', { class: 'dsc-radio' }, [radio, h('span', { text: tx('review.outcomes.' + value) })]);
    }), [fieldError('dscOutcomeError', shown.outcomeError)]));

    var basis = h('textarea', {
      class: 'input-textarea' + (shown.basisError ? ' error' : ''), id: 'dscBasis', rows: 3, 'data-fk': 'basis', 'aria-required': 'true',
      placeholder: tx('review.basisPlaceholder'), 'aria-describedby': 'dscBasisHelp dscBasisError', 'aria-invalid': shown.basisError ? 'true' : null,
      /* 打字時只換訊息與檔案按鈕，不重畫這一格，注音輸入才不會中斷。 */
      oninput: function (event) {
        review.basis = event.target.value;
        markDirty();
        var checks = checkAll();
        var current = selectedCheck(checks);
        event.target.classList.toggle('error', Boolean(current.basisError));
        if (current.basisError) event.target.setAttribute('aria-invalid', 'true'); else event.target.removeAttribute('aria-invalid');
        showFieldError('dscBasisError', Boolean(current.basisError), current.basisError);
        renderBanner(checks);
        renderFileButtons(checks, current);
      }
    });
    basis.value = review.basis;

    var input = h('input', {
      type: 'file', accept: EVIDENCE_TYPES.map(function (ext) { return '.' + ext; }).join(','), tabindex: '-1', 'aria-hidden': 'true', class: 'hidden',
      'data-testid': 'review-evidence-input',
      onchange: function (event) {
        if (event.target.files.length) addEvidence(review, event.target.files[0]);
        renderClassification();
      }
    });
    var evidence = h('div', { class: 'dsc-field' }, [
      h('span', { class: 'field-label', id: 'dscEvidenceLabel', text: tx('review.evidence') }),
      h('button', {
        type: 'button', class: 'mini-btn', id: 'dscEvidenceBtn', 'data-fk': 'evidence', 'aria-labelledby': 'dscEvidenceBtn dscEvidenceLabel',
        'aria-describedby': 'dscEvidenceHelp', text: tx('review.choose'), onclick: function () { input.click(); }
      }),
      input,
      h('span', { class: 'dsc-hint', id: 'dscEvidenceHelp', text: tx('review.evidenceHelp') }),
      review.evidence ? h('div', { class: 'upload-file-preview is-imported' }, [
        h('span', { class: 'upload-file-name', title: review.evidence.name, text: review.evidence.name }),
        h('span', { class: 'upload-file-size', text: formatBytes(review.evidence.size) }),
        h('button', {
          type: 'button', class: 'upload-file-remove', 'aria-label': tx('removeEvidence', { name: review.evidence.name }),
          onclick: function () { review.evidence = null; review.rejected = ''; markDirty(); renderClassification(); el('dscEvidenceBtn').focus(); }
        }, [icon(ICON_REMOVE, 14)])
      ]) : null,
      h('span', { class: 'dsc-rejected', role: 'status', text: review.rejected })
    ]);

    fill(el('dscReview'), [
      h('h4', { class: 'dsc-review-title', id: 'dscReviewTitle', text: tx('review.title', { name: shown.name }) }),
      h('div', { class: 'dsc-review-box' }, [
        outcome,
        h('div', { class: 'dsc-field' }, [
          h('label', { class: 'field-label', for: 'dscBasis' }, [tx('review.basis'), required()]),
          basis,
          h('span', { class: 'dsc-hint', id: 'dscBasisHelp', text: tx('review.basisHelp', { max: num(BASIS_MAX) }) }),
          fieldError('dscBasisError', shown.basisError)
        ]),
        evidence
      ])
    ]);
  }

  function renderBanner(checks) {
    var problem = firstProblem(checks);
    fill(el('dscBanner'), problem
      ? [h('div', { class: 'dsc-alert is-error', role: 'note' }, [icon(ICON_ALERT, 16), h('span', { text: problem.message })])] : []);
  }

  /* 固定的外框只建一次：朗讀區要一直在，內容換掉時才會唸。 */
  function buildFrame(section) {
    if (el('dscBanner')) return;
    fill(section, [
      h('h3', { class: 'inline-dataset-preview-title', id: 'dscTitle' }),
      h('div', { id: 'dscBanner', 'aria-live': 'polite' }),
      h('div', {}, [
        h('div', { class: 'dsc-alert is-info', role: 'note', id: 'dscIntro' }),
        h('p', { class: 'dsc-hint', id: 'dscNewFilesOnly' }),
        h('div', { id: 'dscNotes', 'aria-live': 'polite' }),
        h('span', { class: 'sr-only', id: 'dscAnnouncement', 'aria-live': 'polite' })
      ]),
      h('div', { id: 'dscFiles', class: 'dsc-files', role: 'group' }),
      h('div', { id: 'dscSummary', class: 'dsc-summary' }),
      h('div', { id: 'dscTable', class: 'inline-dataset-preview-wrap' }),
      h('div', { id: 'dscNoAnswer' }),
      h('section', { id: 'dscReview', class: 'dsc-review', 'aria-labelledby': 'dscReviewTitle' })
    ]);
  }

  function renderClassification() {
    var section = el('datasetClassification');
    if (!section) return;
    var files = newFiles();
    section.classList.toggle('hidden', !files.length);
    if (!files.length) return;
    buildFrame(section);

    /* 換了資料列來源：每個新檔案重新分類；本來有填過才說。 */
    if (ui.sourcePath !== null && ui.sourcePath !== state.datasetRecordPath) {
      ui.sourceChanged = files.some(function (entry) { return filledByFile.has(entry.file) && filledOf(entry.file).kinds.size > 0; });
      files.forEach(function (entry) { filledByFile.delete(entry.file); });
      ui.revertedTitle = null;
    }
    ui.sourcePath = state.datasetRecordPath;

    var focused = section.contains(document.activeElement) ? document.activeElement.getAttribute('data-fk') : null;
    var checks = checkAll();
    var shown = selectedCheck(checks);
    setText('dscTitle', tx('title'));
    setText('dscIntro', tx('intro'));
    setText('dscNewFilesOnly', tx('newFilesOnly'));
    el('dscFiles').setAttribute('aria-label', tx('fileGroup'));
    renderBanner(checks);
    var notes = [];
    if (ui.sourceChanged) notes.push(h('div', { text: tx('notes.sourceChanged') }));
    if (ui.revertedTitle) notes.push(h('div', { text: tx('notes.titleReverted', { column: ui.revertedTitle }) }));
    fill(el('dscNotes'), notes.length ? [h('div', { class: 'dsc-alert is-warning', role: 'note' }, notes)] : []);
    renderFileButtons(checks, shown);
    renderSummary(checks, shown);
    renderTable(shown);
    renderReview(shown);
    if (focused) focusKey(focused);
  }
  function focusKey(key) {
    var target = Array.from(el('datasetClassification').querySelectorAll('[data-fk]'))
      .filter(function (node) { return node.getAttribute('data-fk') === key; })[0];
    if (target) target.focus({ preventScroll: true });
    return target;
  }

  /* ── 兩個視窗：看內容、套用到其他檔案 ── */
  function openDialog(modal, trigger) {
    var close = function () {
      modal.classList.remove('show');
      window.LabelSuiteModalFocus.close(modal);
      modal.remove();
    };
    modal.addEventListener('click', function (event) {
      if (event.target === modal || event.target.closest('[data-close]')) close();
    });
    document.body.appendChild(modal);
    modal.classList.add('show');
    window.LabelSuiteModalFocus.open(modal, { trigger: trigger, onClose: close });
    return close;
  }
  function openContentDialog(col, value, trigger) {
    openDialog(h('div', { class: 'modal-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dscContentTitle' }, [
      h('div', { class: 'modal modal-xl' }, [
        h('div', { class: 'modal-xl-header' }, [
          h('h2', { id: 'dscContentTitle', class: 'dsc-wrap', text: tx('contentDialog.title', { column: col }) }),
          h('button', { class: 'modal-close', type: 'button', 'data-close': true, 'aria-label': tx('close') }, [icon(ICON_REMOVE, 16)])
        ]),
        h('div', { class: 'preview-json-wrap' }, [h('pre', { class: 'preview-json', text: JSON.stringify(value, null, 2) })])
      ])
    ]), trigger);
  }
  function openApplyDialog(shown, checks) {
    var others = checks.filter(function (check) { return check !== shown; });
    var close = openDialog(h('div', { class: 'modal-overlay', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'dscApplyTitle', 'aria-describedby': 'dscApplyDesc' }, [
      h('div', { class: 'modal' }, [
        h('h2', { id: 'dscApplyTitle', text: tx('applyDialog.title') }),
        h('p', { id: 'dscApplyDesc', class: 'dsc-wrap', text: tx('applyDialog.description', { name: shown.name, count: others.length, n: num(others.length) }) }),
        h('div', { class: 'modal-actions' }, [
          h('button', { class: 'btn btn-secondary', type: 'button', 'data-close': true, text: tx('cancel') }),
          h('button', {
            class: 'btn btn-primary', type: 'button', text: tx('applyDialog.confirm'),
            onclick: function () {
              var kinds = filledOf(shown.entry.file).kinds;
              others.forEach(function (check) {
                filledOf(check.entry.file).kinds = new Map(Array.from(kinds).filter(function (pair) { return check.columns.indexOf(pair[0]) >= 0; }));
              });
              close();
              changed();
              focusKey('apply');
              announce(tx('notes.applied', { count: others.length, n: num(others.length) }));
            }
          })
        ])
      ])
    ]), focusKey('apply'));
  }

  /* ── 檔案清單：已匯入的是灰底，兩種都在大小旁邊寫出來源 ── */
  var engineMakeDatasetFileItem = makeDatasetFileItem;
  makeDatasetFileItem = function (file, idx) {
    var item = engineMakeDatasetFileItem(file, idx);
    item.classList.toggle('is-imported', Boolean(file.imported));
    item.setAttribute('data-testid', file.imported ? 'imported-file-row' : 'dataset-file-row');
    item.querySelector('.upload-file-name').title = file.name;
    item.querySelector('.upload-file-size').after(h('span', { class: 'upload-file-size', text: tx(file.imported ? 'dataset.imported' : 'dataset.newFile') }));
    return item;
  };

  /* ── 還沒有資料集的草稿 ── */
  function hasNoDataset() { return !TASK_DATA.datasetFileName && !(TASK_DATA.datasetRecords || []).length; }
  var engineRenderDatasetFileList = renderDatasetFileList;
  renderDatasetFileList = function () {
    engineRenderDatasetFileList();
    fill(el('datasetNoneNote'), hasNoDataset() ? [h('div', { class: 'dsc-alert is-info', role: 'note', text: tx('dataset.none') })] : []);
    renderUploadNote();
  };
  var engineRenderInlineDatasetPreview = renderInlineDatasetPreview;
  renderInlineDatasetPreview = function () {
    engineRenderInlineDatasetPreview();
    renderClassification();
  };

  /* ── 示範狀態：按「編輯」時已經加好的新檔案，內容是任務自己的紀錄 ── */
  var demoRecords = [];
  var demoDone = false;
  var hostEnsureSeeded = ensureTaskConfigSeeded;
  ensureTaskConfigSeeded = function () {
    hostEnsureSeeded();
    var count = { 1: 1, 2: 2 }[params.get('sim_new_files')];
    if (!count || demoDone || !state.overviewEditMode || !demoRecords.length) return;
    demoDone = true;
    var empty = hasNoDataset();
    var records = cloneData(demoRecords);
    if (empty) records.forEach(function (record, idx) { record.split = ['train', 'validation', 'test'][idx % 3]; });
    var names = ['new-records-1.json', 'new-records-2.json'];
    if (names.some(function (name) { return String(TASK_DATA.datasetFileName).indexOf(name) >= 0; })) return;
    names.slice(0, count).forEach(function (name) {
      state._datasetRoots.push(cloneData(records));
      state.datasetFiles.push({ name: name, size: JSON.stringify(records).length });
    });
    if (empty) {
      state.datasetCandidates = collectRecordCandidates(records);
      state.datasetRecordPath = state.datasetCandidates[0].path;
    }
    analyzeDataset();
    if (empty) state.fieldRoleMap = Object.assign({}, TASK_DATA.fieldRoleMap);
    state._datasetVersion += 1;
    markDirty();
  };
  var hostResetSeedGuard = resetTaskConfigSeedGuard;
  resetTaskConfigSeedGuard = function () {
    hostResetSeedGuard();
    demoDone = false;
    resetUi();
    endUpload();
  };

  /* ── 上傳時的等待說明 ── */
  var uploading = false;
  function renderUploadNote() { setText('datasetUploadNote', uploading ? tx('uploading') : ''); }
  function setUploading(on) {
    uploading = on;
    renderUploadNote();
    el('overviewEditForm').inert = on;
    el('overviewCancelBtn').disabled = on;
  }
  function endUpload() { if (uploading) { setUploading(false); el('overviewSaveBtn').disabled = false; el('overviewSaveBtn').removeAttribute('aria-busy'); setText('overviewSaveBtn', t('overviewSaveBtn')); } }

  /* ── 「下一步」卡片：測試集缺答案 ── */
  var missingShown = false;
  function missingDemo() {
    var value = params.get('sim_missing_answers');
    var total = value === 'annotator' ? 60 : /^\d{1,4}$/.test(value || '') ? Number(value) : 0;
    return total ? { total: total, hidden: value === 'annotator' } : null;
  }
  /* 平台只給前 50 筆的位置，依檔案順序；示範時第一個檔案放 35 筆，其餘在第二個。 */
  function missingFiles(demo) {
    if (demo.hidden) return [];
    var rows = Array.from({ length: Math.min(demo.total, MISSING_LISTED_MAX) }, function (each, idx) { return idx; });
    return [rows.slice(0, 35).map(function (idx) { return 3 + idx * 7; }), rows.slice(35).map(function (idx) { return 5 + (idx - 35) * 11; })]
      .map(function (list, idx) { return { ordinal: idx + 1, rows: list }; })
      .filter(function (file) { return file.rows.length; });
  }
  function renderMissingAnswers() {
    var demo = missingShown && TASK_DATA.status === 'draft' ? missingDemo() : null;
    if (!demo) { fill(el('nextStepAlert'), []); return; }
    var files = missingFiles(demo);
    var listed = files.reduce(function (sum, file) { return sum + file.rows.length; }, 0);
    var title = tx('missing.title', { count: demo.total, n: num(demo.total) });
    fill(el('nextStepAlert'), [h('div', { class: 'dsc-alert is-error', role: 'group', 'aria-label': title, 'data-testid': 'missing-answer-alert' }, [
      icon(ICON_ALERT, 16),
      h('div', { class: 'dsc-missing' }, [
        h('p', { class: 'dsc-missing-title', role: 'alert', text: title }),
        h('p', { text: tx('missing.fix') }),
        h('p', { text: !listed ? tx('missing.annotator') : tx(listed === demo.total ? 'missing.listedAll' : 'missing.listedFirst', { count: listed, n: num(listed) }) }),
        files.length ? h('ul', {}, files.map(function (file) {
          return h('li', {}, [
            h('span', { class: 'dsc-missing-file', text: tx('missing.file', { n: num(file.ordinal) }) }),
            h('span', { class: 'dsc-missing-rows', text: tx('missing.rows', { count: file.rows.length, rows: file.rows.map(num).join(tx('missing.separator')) }) })
          ]);
        })) : null
      ])
    ])]);
  }

  /* task-detail.html 呼叫的入口。 */
  window.LabelSuiteTaskDataset = {
    /* applyDemoSettings()：示範參數改記憶體裡的任務資料，不寫進瀏覽器。 */
    applyDemo: function (profile) {
      demoRecords = cloneData(TASK_DATA.datasetRecords);
      if (missingDemo()) profile.datasetTotal = 400;
      if (params.get('sim_no_dataset') !== '1') return;
      TASK_DATA.datasetRecords = [];
      TASK_DATA.datasetFileName = '';
      profile.datasetTotal = 0;
    },
    /* 「儲存」：分類或審查沒完成就不送出，焦點到第一個有問題的控制項。 */
    validate: function () {
      var problem = firstProblem(checkAll());
      if (!problem) return true;
      ui.selected = problem.check.entry.file;
      renderClassification();
      var target = focusKey(problem.key);
      if (target) target.scrollIntoView({ block: 'center' });
      return false;
    },
    /* 帶著新檔案儲存時顯示等待說明；回傳 true 表示示範停在這裡。 */
    startUpload: function (buttonId) {
      if (buttonId !== 'overviewSaveBtn' || !newFiles().length) return false;
      setUploading(true);
      return params.get('sim_upload_wait') === '1';
    },
    endUpload: endUpload,
    /* 草稿不能發布的條件只剩資料集那一項時，是哪一種；沒有就是 null（03-03 §概覽 第 18 條）。 */
    publishBlockKey: function () { return hasNoDataset() ? 'noDatasetReason' : missingDemo() ? 'datasetNotReadyReason' : null; },
    showMissingAnswers: function () { missingShown = true; renderMissingAnswers(); },
    clearMissingAnswers: function () { missingShown = false; renderMissingAnswers(); },
    renderMissingAnswers: renderMissingAnswers
  };
})();
