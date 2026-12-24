/* 標記進度、標記結果與工時紀錄的篩選按鈕與表頭排序（規格 03-03 §標記進度 第 10 條、§標記結果 第 1、8、
 * 40～43 條、§工時紀錄 第 1、18、25 條；共用規則 03-01 §篩選按鈕、§表頭排序；#1432）。
 * 按鈕與面板由 shared/list-controls.js 畫，這裡只寫每一張表有哪些篩選、哪些欄位、同分時怎麼排。
 * 同分只比畫面上看得到的內容，不用受保護的欄位，也不用資料在來源檔裡的順序（AGENTS.md Hard Rule 6）。
 */
var DEFAULT_PROGRESS_SORT = 'completed.desc';
var DEFAULT_RESULTS_SORT = 'completed_at.desc';
var DEFAULT_WORK_LOG_SORT = 'date.desc';

/* 審核員的數字等 #1229，每一格都是「—」，所以每一欄都沒有值，排在標記員後面。 */
function getProgressFigure(field) {
  return function(member) { return member.role === 'reviewer' ? null : member[field]; };
}
var PROGRESS_SORT_COLUMNS = [
  { key: 'completed', th: 'thProgressCompleted', kind: 'number', label: function() { return t('thProgressCompleted'); }, value: getProgressFigure('completed') },
  { key: 'pending', th: 'thProgressPending', kind: 'number', label: function() { return t('thProgressPending'); }, value: getProgressFigure('pending') },
  { key: 'speed', th: 'thProgressSpeed', kind: 'rate', label: function() { return t('thProgressSpeed'); },
    value: function(member) { return member.avgSpeed > 0 ? member.avgSpeed : null; },
    /* 標記速度和審核速度的單位不同，不放在一起比。 */
    group: getProgressRoleOrder },
  { key: 'last_submitted', th: 'thProgressLastSubmitted', kind: 'date', label: function() { return t('thProgressLastSubmitted'); },
    value: function(member) { return Date.parse(member.lastSubmitted) ? member.lastSubmitted : null; } }
];
var RESULTS_SORT_COLUMNS = [
  { key: 'sample_id', th: 'thArSampleId', kind: 'id', label: function() { return t('thArSampleId'); }, value: getResultSampleLabel },
  { key: 'completed_at', th: 'thArCompletedAt', kind: 'date', label: function() { return t('thArCompletedAt'); },
    value: function(sample) { return sample.completedAt || null; } }
];
var WORK_LOG_SORT_COLUMNS = [
  { key: 'date', th: 'thWorkLogDate', kind: 'date', label: function() { return t('thWorkLogDate'); }, value: function(entry) { return entry.date; } },
  { key: 'member', th: 'thWorkLogMember', kind: 'name', label: function() { return t('thWorkLogMember'); }, value: function(entry) { return entry.memberName; } },
  { key: 'duration', th: 'thWorkLogDuration', kind: 'duration', label: function() { return t('thWorkLogDuration'); },
    value: function(entry) { return hasTrustedDuration(entry) ? entry.durationHours : null; } }
];

/* 審核員只看得到自己，「成員」對他不能排序（第 25 條）。 */
function getWorkLogSortColumns() {
  return WORK_LOG_SORT_COLUMNS.filter(function(column) { return column.key !== 'member' || state.taskRole === 'project_leader'; });
}

function getSortValues(columns) {
  return columns.reduce(function(all, column) { return all.concat(column.key + '.asc', column.key + '.desc'); }, []);
}

/* 依網址上的那個排序排好；`tie` 只比畫面上看得到的內容。 */
function sortForScreen(rows, columns, current, tie) {
  var sort = window.LabelSuiteListControls.readSort(current, columns);
  var column = columns.filter(function(item) { return item.key === sort.key; })[0];
  return window.LabelSuiteListControls.sortRows(rows, { kind: column.kind, dir: sort.dir, value: column.value, group: column.group, tie: tie });
}

function compareText(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

/* ── 標記進度 › 成員進度表 ───────────────────────────────────── */
function getProgressRoleOrder(member) { return member.role === 'reviewer' ? 1 : 0; }

/* 那一列其他格子寫的字；審核員的數字畫面上是「—」。 */
function getShownProgress(member) {
  if (member.role === 'reviewer') return '';
  return [member.completed, member.pending, formatProgressSpeed(member.avgSpeed), Date.parse(member.lastSubmitted) ? member.lastSubmitted : '—', getQualityLabel(member)].join('|');
}

function getSortedProgressMembers(members) {
  return sortForScreen(members, PROGRESS_SORT_COLUMNS, state.progressSort, function(a, b) {
    return getProgressRoleOrder(a) - getProgressRoleOrder(b) || window.LabelSuiteListControls.compareNames(a.name, b.name) ||
      compareText(getShownProgress(a), getShownProgress(b));
  });
}

/* ── 標記結果 ───────────────────────────────────────────────── */
/* 畫面上的樣本 ID：`id`，或這一回合清單裡的列號（規格 04-01 §標記員視圖的清單 第 1、31 條）。
   原型專用：`sim_row_number=1` 當作 `id` 是受保護的欄位，整張都用列號。 */
function getResultSampleLabel(sample) {
  return new URLSearchParams(window.location.search).get('sim_row_number') === '1' ? String(sample.rowNumber) : String(sample.sampleId);
}

function getSortedResults(samples) {
  return sortForScreen(samples, RESULTS_SORT_COLUMNS, state.arSort, function(a, b) {
    return window.LabelSuiteListControls.compareIds(getResultSampleLabel(a), getResultSampleLabel(b)) ||
      compareText(b.stage, a.stage) || compareText(b.completedAt, a.completedAt) ||
      compareText(a.status, b.status) || compareText(getSampleText(a), getSampleText(b));
  });
}

/* 原型專用：`sim_many=1` 多 22 個樣本，`id` 有數字也有文字，有幾個的完成時間相同，3 個還沒完成。
   只加在結果表，進度、工時與匯出的數字不變。 */
function addDemoResults(samples) {
  var source = samples.filter(function(sample) { return sample.completedAt; });
  if (new URLSearchParams(window.location.search).get('sim_many') !== '1' || !source.length) return samples;
  var ids = ['10', '2', 'b1', 'A3', '21', '3', 'c2', '100', '11', 'a12', '7'];
  return samples.concat(Array.from({ length: 22 }, function(_, index) {
    var sample = cloneData(source[index % source.length]);
    var completedAt = '2026-05-0' + (3 + index % 4) + ' ' + (index % 3 ? '10:15' : '14:40');
    var waiting = index % 8 === 7;
    sample.sampleId = ids[index] || 'item-' + (index + 1);
    sample.rowNumber = samples.length + index + 1;
    sample.ownPending = false;
    sample.annotations.forEach(function(annotation) {
      annotation.submittedAt = waiting ? '' : completedAt;
      if (waiting) annotation.reviews = [];
    });
    sample.status = waiting ? 'pending' : 'submitted';
    sample.completedAt = waiting ? '' : completedAt;
    return sample;
  }).filter(function(sample) { return sample.annotations.length; }));
}

/* ── 工時紀錄 ───────────────────────────────────────────────── */
/* 那一列其他格子寫的字；全部相同的列沒有先後可言。 */
function getShownWorkLog(entry) {
  return [getTaskRoleLabel(getTaskRoleByEmail(entry.memberEmail)), formatWorkLogLoginLogout(entry), formatWorkLogOnlineDuration(entry),
    formatWorkLogDuration(entry.durationHours), formatWorkLogCount(entry.annotatedCount), formatWorkLogCount(entry.reviewedCount),
    formatWorkLogCount(entry.arbitratedCount), formatWorkLogSpeedLines(entry).join(), getWorkLogStageLabel(entry.stage)].join('|');
}

function getSortedWorkLog(entries) {
  return sortForScreen(entries, getWorkLogSortColumns(), state.workLogSort, function(a, b) {
    return compareText(b.date, a.date) || compareText(b.loginAt || '', a.loginAt || '') ||
      window.LabelSuiteListControls.compareNames(a.memberName, b.memberName) ||
      compareText(getShownWorkLog(a), getShownWorkLog(b));
  });
}

/* 原型專用：`sim_many=1` 多 45 列工時，每 9 列有一列的工作時長「未知」。 */
function addDemoWorkLog() {
  if (new URLSearchParams(window.location.search).get('sim_many') !== '1') return;
  var people = TASK_MEMBERS.filter(function(member) { return member.taskRole === 'annotator' && member.name; });
  for (var i = 0; people.length && i < 45; i++) {
    var member = people[i % people.length];
    var hour = String(8 + i % 9).padStart(2, '0');
    WORK_LOG_ENTRIES.push({
      date: '2026-04-' + String(1 + i % 18).padStart(2, '0'), memberEmail: member.email, memberName: member.name,
      loginAt: hour + ':05', logoutAt: hour + ':55', durationHours: i % 9 === 4 ? null : 0.3 + (i * 7 % 6) / 10,
      annotatedCount: 5 + i % 6, reviewedCount: null, arbitratedCount: null, stage: i % 3 ? 'official' : 'dry'
    });
  }
}

/* ── 畫按鈕與表頭 ────────────────────────────────────────────── */
/* 分頁的內容載入之後才有位置可以畫，所以第一次重畫那個分頁時才建立。 */
var tabListControls = {};
function drawListControls(tab, build) {
  if (!tabListControls[tab]) tabListControls[tab] = build();
  tabListControls[tab].forEach(function(control) { control.render(); });
}

function getListLang() { return state.lang; }

function sortingOf(field, columns, host, table, render, event) {
  return window.LabelSuiteListControls.sorting({
    columns: columns, host: document.getElementById(host), table: document.getElementById(table), lang: getListLang,
    get: function() { return window.LabelSuiteListControls.readSort(state[field], columns); },
    set: function(sort) {
      state[field] = window.LabelSuiteListControls.writeSort(sort);
      render();
      trackEvent(event, { sort_by: state[field] });
    }
  });
}

/* 沒有選的單選篩選，頁面的狀態與網址用 `all`，按鈕用空字串。 */
function choiceOf(host, labelKey, field, options, apply) {
  return window.LabelSuiteListControls.filter(document.getElementById(host), {
    lang: getListLang,
    label: function() { return t(labelKey); },
    options: options,
    get: function() { return state[field] === 'all' ? '' : state[field]; },
    set: function(value) { state[field] = value || 'all'; apply(state[field]); }
  });
}

function optionsOf(labelKeys) {
  return function() {
    return Object.keys(labelKeys).map(function(value) { return { value: value, label: t(labelKeys[value]) }; });
  };
}

function renderProgressControls() {
  drawListControls('progress', function() {
    return [sortingOf('progressSort', PROGRESS_SORT_COLUMNS, 'progressSortMenu', 'memberProgressTable', renderAnnotationProgress, 'prototype_progress_sort_changed')];
  });
}

function renderResultsControls() {
  function refresh() { state.arPage = 1; renderAnnotationResults(); }
  function apply(filter) {
    return function(value) {
      refresh();
      trackEvent('prototype_ar_filter_changed', { filter: filter, value: value });
    };
  }
  drawListControls('results', function() {
    return [
      choiceOf('arStageFilter', 'arStageFilterLabel', 'arStage', optionsOf({ dry: 'arStageDry', official: 'arStageOfficial' }), apply('stage')),
      choiceOf('arStatusFilter', 'arStatusFilterLabel', 'arStatus',
        optionsOf({ submitted: 'arStatusSubmitted', draft: 'arStatusDraft', pending: 'arStatusPending' }), apply('status')),
      window.LabelSuiteListControls.filter(document.getElementById('arAnnotatorFilter'), {
        multi: true, lang: getListLang,
        label: function() { return t('arAnnotatorFilterLabel'); },
        options: function() { return getArAnnotators().map(function(name) { return { value: name, label: name }; }); },
        get: function() { return state.arAnnotator; },
        set: function(names) { state.arAnnotator = names; apply('annotator')(names.join(',') || 'all'); }
      }),
      choiceOf('arReviewerFilter', 'arReviewerFilterLabel', 'arReviewer', function() {
        return getArReviewers().map(function(id) { return { value: id, label: reviewerDisplayName(id) }; });
      }, apply('reviewer')),
      choiceOf('arReviewStatusFilter', 'arReviewStatusFilterLabel', 'arReviewStatus', function() {
        return AR_REVIEW_STATUS_ORDER.map(function(status) { return { value: status, label: t(AR_REVIEW_STATUS_LABEL_KEYS[status]) }; });
      }, apply('review_status')),
      sortingOf('arSort', RESULTS_SORT_COLUMNS, 'arSortMenu', 'arResultTable', refresh, 'prototype_ar_sort_changed')
    ];
  });
}

function renderWorkLogControls() {
  function refresh() { state.wlPage = 1; renderWorkLog(); }
  /* 審核員沒有成員篩選；選到的人已經不在名冊上時，也回到不篩選。 */
  if (state.taskRole !== 'project_leader' || !TASK_MEMBERS.some(function(member) { return member.id === state.workLogMember; })) state.workLogMember = 'all';
  function apply(filter) {
    return function(value) {
      refresh();
      trackEvent('prototype_work_log_filter_changed', { filter: filter, value: value });
    };
  }
  drawListControls('workLog', function() {
    var controls = [
      window.LabelSuiteListControls.dateRange(document.getElementById('workLogDateFilter'), {
        lang: getListLang,
        label: function() { return t('workLogDateRangeLabel'); },
        get: function() { return { from: state.workLogDateFrom, to: state.workLogDateTo }; },
        set: function(range) {
          state.workLogDateFrom = range.from;
          state.workLogDateTo = range.to;
          apply('date_range')();
        }
      }),
      choiceOf('workLogStageFilter', 'workLogStageLabel', 'workLogStage', optionsOf({ dry: 'workLogStageDry', official: 'workLogStageOfficial' }), apply('run_stage')),
      sortingOf('workLogSort', getWorkLogSortColumns(), 'workLogSortMenu', 'workLogTable', refresh, 'prototype_work_log_sort_changed')
    ];
    if (state.taskRole === 'project_leader') {
      controls.push(choiceOf('workLogMemberFilter', 'workLogMemberLabel', 'workLogMember', getWorkLogMemberOptions, apply('member')));
    }
    return controls;
  });
}

/* 一人兩個角色是兩列名冊（§成員管理 第 8 條），篩選只列一次這個人。 */
function getWorkLogMemberOptions() {
  return TASK_MEMBERS.filter(function(member, index, all) {
    return all.findIndex(function(item) { return item.id === member.id; }) === index;
  }).map(function(member) { return { value: member.id, label: getMemberDisplayName(member) }; });
}
