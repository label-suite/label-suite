(function (global) {
  'use strict';

  var dashboard = global.LabelSuiteDashboard;
  if (!dashboard || !dashboard.data || !dashboard.i18n) return;
  if (!dashboard.data.roleLists
    || !dashboard.data.roleLists.annotator
    || !dashboard.data.roleLists.reviewer) return;

  var data = dashboard.data;
  var i18n = dashboard.i18n;
  var lang = global.LabelSuiteSharedSidebar.getStoredLang();
  var scenario = 'user';
  /* 示範開關：卡 A 不顯示、只剩卡 B、卡 C（規格 02-01 §還沒有任務角色的人看到什麼 第 9 條）。
     網址參數 card_a=off 或控制列的「卡 A 隱藏」按鈕切換；只影響「一般使用者」版面。 */
  var cardAHidden = new URL(global.location.href).searchParams.get('card_a') === 'off';
  /* 示範開關：四種有任務列表的版面一個任務都沒有（規格 02-01 §瀏覽與排序任務列 第 15、16、21 條、
     §邊界情況）。網址參數 tasks=empty 或控制列按鈕切換。 */
  var taskListsEmpty = new URL(global.location.href).searchParams.get('tasks') === 'empty';
  /* PROTOTYPE-ONLY：alerts=empty 讓「最近提醒」一筆都沒有（02-01-S24）。 */
  var alertsEmpty = new URL(global.location.href).searchParams.get('alerts') === 'empty';

  /* FR-018/FR-019: task_membership load simulation. Real duration is
     arbitrary (prototype has no backend); short enough to stay
     unobtrusive, long enough for the skeleton to be observable. */
  var MEMBERSHIP_LOAD_DELAY_MS = 400;
  var membershipState = 'loading';

  var RUN_TYPE_CLASS = {
    official_run: 'badge-official',
    dry_run: 'badge-dry-run',
  };
  /* issue label-suite/label-suite#179: keyed by PRD §共用狀態機's five states.
     The three classes reused here are byte-identical to task-list.html's
     badge-iaa / badge-in-progress / badge-completed, so the same state renders
     the same way on both screens; badge-draft and badge-dry-run-status are
     copied into dashboard.layout.css for the same reason. */
  var STATUS_CLASS = {
    draft: 'badge-draft',
    dry_run_in_progress: 'badge-dry-run-status',
    waiting_iaa_confirmation: 'badge-warning',
    official_run_in_progress: 'badge-info',
    completed: 'badge-success',
  };

  /* Issue singyichen/label-suite#187: sort control for the Annotator/Reviewer task lists.
     'progress' is the only structured numeric field the assignment seed
     model (dashboard.assignments.js) exposes -- there is no separate
     "last submission time" or "pending review count" field (those only
     ever appear embedded inside the localized `detail` text), so only a
     progress-based key is offered here. */
  var taskListSort = { annotator: 'default', reviewer: 'default' };

  /* 規格 02-01 §瀏覽與排序任務列 第 19、20 條：系統管理員與專案負責人的任務列表只收這三種狀態，
     依更新時間由新到舊，最多 5 筆，其餘走「查看全部」。 */
  var ADMIN_LIST_STATUSES = {
    dry_run_in_progress: true,
    waiting_iaa_confirmation: true,
    official_run_in_progress: true,
  };
  var ADMIN_LIST_LIMIT = 5;

  /* 規格 03-01 §頁面的內容 第 5 條補充條：提示 5 秒自動消失，錯誤不自動消失、只能手動關掉。 */
  var TOAST_DURATIONS = { info: 5000, error: 0 };
  var NAVIGATE_DELAY_MS = 220;
  var toastTimer = null;
  var toastKey = '';

  var SORT_COMPARATORS = {
    progress_desc: function (a, b) {
      return (Number(b.progress) || 0) - (Number(a.progress) || 0);
    },
    progress_asc: function (a, b) {
      return (Number(a.progress) || 0) - (Number(b.progress) || 0);
    },
  };

  function sortEntries(entries, sortKey) {
    var comparator = SORT_COMPARATORS[sortKey];
    return comparator ? entries.slice().sort(comparator) : entries;
  }

  /* The admin / project-leader list: running states only, newest update first,
     at most five. Selection is data-driven, so a draft or completed task in
     the seeds can never reach the screen however recent it is. */
  function selectAdminEntries(entries, taskMap) {
    function updatedTime(entry) {
      return new Date(taskMap[entry.exampleTaskId].updatedAt).getTime();
    }
    return entries
      .filter(function (entry) {
        return ADMIN_LIST_STATUSES[entry.status] && taskMap[entry.exampleTaskId];
      })
      .sort(function (a, b) { return updatedTime(b) - updatedTime(a); })
      .slice(0, ADMIN_LIST_LIMIT);
  }

  /* One decimal everywhere a rate is shown (規格 02-01 第 8 條、04-01 §任務資訊卡 第 7 條、brand.md). */
  function formatPercent(value) {
    return (Number(value) || 0).toFixed(1);
  }

  function localizedText(source) {
    return (source && (source[lang] || source.zh || source.en)) || '';
  }

  function t(key) {
    var dictionary = i18n[lang] || i18n.zh;
    return dictionary[key] || key;
  }

  function tNested(group, key) {
    var dictionary = i18n[lang] || i18n.zh;
    var nested = dictionary[group] || {};
    return nested[key] || key;
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function buildMap(items, keyName) {
    var map = Object.create(null);
    items.forEach(function (item) {
      if (item && item[keyName]) map[item[keyName]] = item;
    });
    return map;
  }

  function scenarioToSystemRole(scenarioKey) {
    return scenarioKey === 'super_admin_data' ? 'super_admin' : 'user';
  }

  function scenarioToAvatarLabel(scenarioKey) {
    var map = {
      user: 'U',
      super_admin_data: 'SA',
      project_leader: 'PL',
      annotator: 'A',
      reviewer: 'R',
    };
    return map[scenarioKey] || 'U';
  }

  function syncSidebarIdentity() {
    var roleLabel = t('scenarioPills')[scenario] || t('scenarioPills').user;
    global.LabelSuiteSharedSidebar.updateUserChip({
      roleLabel: roleLabel,
      avatarLabel: scenarioToAvatarLabel(scenario),
    });
  }

  function getOutputTypeLabel(meta) {
    return lang === 'en' ? meta.en : meta.zh;
  }

  function renderOutputTags(task, outputTypeMap) {
    var labels = [];
    var tags = task.outputTypes.map(function (outputType) {
      var meta = outputTypeMap[outputType];
      var label = meta ? getOutputTypeLabel(meta) : outputType;
      var badgeClass = meta
        ? meta.badgeClass
        : 'badge-task-type-default';
      labels.push(label);
      return '<span class="badge output-type-tag '
        + escapeHtml(badgeClass)
        + '">'
        + escapeHtml(label)
        + '</span>';
    }).join('');
    var typeSeparator = lang === 'en' ? ', ' : '、';
    var ariaLabel = t('outputTypeGroupAriaTpl')
      .replace('{types}', labels.join(typeSeparator));
    return '<div class="output-type-tags" role="group" aria-label="'
      + escapeHtml(ariaLabel)
      + '">'
      + tags
      + '</div>';
  }

  function getRunTypeText(entry) {
    return localizedText(entry.runTypeText)
      || tNested('runTypeLabel', entry.runType);
  }

  function getStatusText(entry) {
    return localizedText(entry.statusText)
      || tNested('statusLabel', entry.status);
  }

  function getActionText(entry, role) {
    return localizedText(entry.actionText)
      || tNested('actionLabel', role);
  }

  function getTaskTitle(task) {
    return lang === 'en' ? task.nameEn : task.nameZh;
  }

  /* 規格 02-01 第 8 條：「〈專案負責人姓名〉 · 〈人數〉 位審核員 · 〈人數〉 位標記員 · 完成率 〈百分比〉%」；
     專案負責人版面沒有姓名那一段。 */
  function formatManagementSummary(entry, role) {
    var parts = [];
    if (role === 'super_admin') parts.push(localizedText(entry.leader));
    parts.push(t('taskSummaryReviewersTpl').replace('{n}', String(entry.reviewers)));
    parts.push(t('taskSummaryAnnotatorsTpl').replace('{n}', String(entry.annotators)));
    parts.push(t('taskSummaryCompletionTpl').replace('{percent}', formatPercent(entry.progress)));
    return parts.join(' · ');
  }

  function createTaskCard(entry, task, role, index, outputTypeMap) {
    /* Every row opens something: the annotation list (annotator, reviewer) or
       the task detail (admin, project leader). Only the first two also carry a
       quick-action button. */
    var hasQuickAction = role === 'annotator' || role === 'reviewer';
    /* role=button + tabindex mirror the pending-IAA stat pattern
       (issue singyichen/label-suite#186): the row click must stay keyboard operable
       (issue singyichen/label-suite#311). aria-label gives the row an accessible name (the
       task title) without swallowing the inner quick-action button's
       own name into the row's computed name. */
    var interactiveAttributes = ' data-role="' + escapeHtml(role)
      + '" data-task-index="' + String(index) + '"'
      + ' role="button" tabindex="0"'
      + ' aria-label="' + escapeHtml(getTaskTitle(task)) + '"';
    var runTypeClass = entry.runTypeClass
      || RUN_TYPE_CLASS[entry.runType]
      || 'badge-dry-run';
    var statusClass = entry.statusClass
      || STATUS_CLASS[entry.status]
      || 'badge-info';
    var progress = Math.max(0, Math.min(100, Number(entry.progress) || 0));
    var progressText = formatPercent(progress);
    var isReviewCoverage = role === 'reviewer';
    var reviewDisputed = Math.max(0, Number(entry.reviewDisputed) || 0);
    var coverageUnresolved = isReviewCoverage && progress === 100 && reviewDisputed > 0;
    var actionMarkup = '';
    var progressMarkup = '';

    if (hasQuickAction) {
      actionMarkup =
        '<div class="task-item-actions">'
        + '<button class="btn btn-primary role-task-action-btn"'
        + ' data-role="' + escapeHtml(role) + '"'
        + ' data-task-index="' + String(index) + '">'
        + escapeHtml(getActionText(entry, role))
        + '</button>'
        + '</div>';
    }

    if (isReviewCoverage) {
      var coverageAriaValue = t('reviewCoverageAriaValueTpl')
        .replace('{percent}', progressText)
        .replace('{disputed}', String(reviewDisputed));
      progressMarkup = '<div class="review-coverage-heading">'
        + '<span class="review-coverage-label">' + escapeHtml(t('reviewCoverageLabel')) + '</span>'
        + '<span class="review-coverage-value">' + progressText + '%</span>'
        + '</div>'
        + '<div class="progress' + (coverageUnresolved ? ' coverage-unresolved' : '') + '"'
        + ' role="progressbar"'
        + ' aria-label="' + escapeHtml(t('reviewCoverageLabel')) + '"'
        + ' aria-valuemin="0" aria-valuemax="100"'
        + ' aria-valuenow="' + progressText + '"'
        + ' aria-valuetext="' + escapeHtml(coverageAriaValue) + '">'
        + '<span style="width: ' + progressText + '%;"></span>'
        + '</div>';
    } else {
      progressMarkup = '<div class="progress" style="margin-top: 10px;">'
        + '<span style="width: ' + progressText + '%;"></span>'
        + '</div>';
    }

    var summaryText = hasQuickAction
      ? localizedText(entry.detail)
      : formatManagementSummary(entry, role);

    return '<div class="list-item role-task-card"'
      + ' data-example-task-id="' + escapeHtml(task.id) + '"'
      + interactiveAttributes
      + '>'
      + '<div class="task-item-header">'
      + '<div class="task-item-summary">'
      + '<span class="list-item-title">'
      + escapeHtml(getTaskTitle(task))
      + '</span>'
      + '<span class="list-item-detail">'
      + escapeHtml(summaryText)
      + '</span>'
      + '</div>'
      + '<div class="task-item-meta">'
      + '<div class="task-item-badges">'
      + renderOutputTags(task, outputTypeMap)
      + '<span class="badge '
      + escapeHtml(runTypeClass) + '">'
      + escapeHtml(getRunTypeText(entry))
      + '</span>'
      + '<span class="badge '
      + escapeHtml(statusClass) + '">'
      + escapeHtml(getStatusText(entry))
      + '</span>'
      + '</div>'
      + actionMarkup
      + '</div>'
      + '</div>'
      + progressMarkup
      + '</div>';
  }

  /* Reviewer entries may pin a reviewer identity (review-flow demo tasks
     enter as the can_arbitrate reviewer, FR-060); annotation-list forwards
     it into every workspace link (FR-049). Absent -> param stays absent and
     both pages fall back to the same default roster identity. */
  /* Issue singyichen/label-suite#449: the reviewer quick-review target is DERIVED from the live
     review-unit state for the signed-in reviewer instead of the
     dashboard.assignments.js `latestUnfinishedSampleId` seed, which always
     pointed at the task's first dataset record -- already finalized on most
     tasks, so the CTA opened a read-only card. Priority and eligibility live
     in annotation-workspace.data.js (the same enumeration the card summary
     counts); this only forwards the signed-in reviewer. */
  function nextActionableUnit(entry) {
    var workspaceData = global.LabelSuiteAnnotationWorkspaceData;
    if (!workspaceData || !workspaceData.findNextActionableReviewUnit) return null;
    return workspaceData.findNextActionableReviewUnit(
      entry.exampleTaskId,
      entry.runType,
      entry.reviewerId || workspaceData.DEFAULT_REVIEWER_ID
    );
  }

  /* 規格 02-01 §標記員看到的兩個區塊與「快速繼續」第 6、7 條（S38、S39、S111），優先序照規格 04-01
     §兩種入口並存 第 5、10 條，和 annotation-list 的 findLatestUnfinishedSampleId() 相同：他自己那一份裡
     最後一筆待處理 → 最後一筆已儲存 → 都送出時是最後一筆。由提交狀態即時推導，不讀種子裡寫死的樣本。
     一筆都沒有時回傳空字串，呼叫端改去標記清單、不指定某一筆。 */
  function latestUnfinishedSampleId(entry) {
    var workspaceData = global.LabelSuiteAnnotationWorkspaceData;
    var items = workspaceData ? workspaceData.listRunItems(entry.exampleTaskId, entry.runType) : [];
    if (items.length === 0) return '';
    var lastPending = '';
    var lastSaved = '';
    items.forEach(function (item) {
      var status = workspaceData.getSampleStatus(
        entry.exampleTaskId, 'annotator', entry.runType, item.sampleId);
      if (status === 'pending') lastPending = item.sampleId;
      else if (status === 'saved') lastSaved = item.sampleId;
    });
    return lastPending || lastSaved || items[items.length - 1].sampleId;
  }

  function identityQuery(role, entry) {
    return role === 'reviewer' && entry.reviewerId
      ? '&reviewer_id=' + encodeURIComponent(entry.reviewerId)
      : '';
  }

  /* `notice` surfaces WHY the list was opened when the caller wanted the
     workspace but had nothing to open (issue singyichen/label-suite#449); annotation-list renders
     the matching empty state. Absent for a plain list click. */
  function openAnnotationList(role, entry, notice) {
    global.LabelSuiteAnalytics.track('prototype_cta_clicked', {
      cta: role === 'annotator'
        ? 'annotator_task_list_open'
        : 'reviewer_task_list_open',
      run_type: entry.runType,
      task_role: role,
      lang: lang,
      scenario: scenario,
    });
    /* task_type is the independent legacy routing compatibility field
       (spec 012 FR-010B1/FR-011B1, issue singyichen/label-suite#311): sourced from the
       annotationTaskType assignment seed, never derived from outputs[].
       annotation-list resolves the task from task_id and ignores it. */
    var listUrl = '../annotation/annotation-list.html?task_id='
      + encodeURIComponent(entry.exampleTaskId || '')
      + '&role=' + encodeURIComponent(role)
      + '&run_type=' + encodeURIComponent(entry.runType || '')
      + '&task_type=' + encodeURIComponent(entry.annotationTaskType || '')
      + identityQuery(role, entry)
      + (notice ? '&notice=' + encodeURIComponent(notice) : '');
    global.location.href = listUrl;
  }

  function openAnnotationWorkspace(role, entry) {
    global.LabelSuiteAnalytics.track('prototype_cta_clicked', {
      cta: role === 'annotator'
        ? 'annotator_quick_continue'
        : 'reviewer_quick_review',
      run_type: entry.runType,
      task_role: role,
      lang: lang,
      scenario: scenario,
    });
    var sampleId = '';
    var annotatorId = '';
    if (role === 'annotator') {
      sampleId = latestUnfinishedSampleId(entry);
    } else {
      var unit = nextActionableUnit(entry);
      /* Nothing this reviewer may act on: the list states that outright.
         Falling back to the task's first record would reopen the very
         read-only unit this CTA exists to skip past (issue singyichen/label-suite#449). */
      if (!unit) {
        openAnnotationList(role, entry, 'no_actionable_review');
        return;
      }
      sampleId = unit.sampleId;
      annotatorId = unit.annotatorId;
    }
    if (!sampleId) {
      openAnnotationList(role, entry);
      return;
    }
    var workspaceUrl = '../annotation/annotation-workspace.html?task_id='
      + encodeURIComponent(entry.exampleTaskId || '')
      + '&sample_id=' + encodeURIComponent(sampleId)
      + '&role=' + encodeURIComponent(role)
      + '&run_type=' + encodeURIComponent(entry.runType || '')
      + identityQuery(role, entry)
      /* A review unit is sample x annotator, so the annotator the target
         unit belongs to has to travel with it -- without it the workspace
         resolves the default annotator and opens a different unit. */
      + (annotatorId ? '&annotator_id=' + encodeURIComponent(annotatorId) : '');
    global.location.href = workspaceUrl;
  }

  /* 規格 02-01 §瀏覽與排序任務列 第 22、23 條，換頁前的提示與看不了詳情的處理照規格 03-01
     §點任務進入任務詳情 第 1、3 條。沒有任務詳情權限的列留在儀表板、不換頁。詳情頁沒帶 tab，
     停在概覽分頁。帶的是這個人在這個任務裡的角色（entry.taskRole），只有專案負責人與審核員看得了詳情，
     沒有角色或只是標記員就不換頁。 */
  function openTaskDetail(role, entry) {
    var allowed = entry.taskRole === 'project_leader' || entry.taskRole === 'reviewer';
    global.LabelSuiteAnalytics.track('prototype_cta_clicked', {
      cta: role === 'super_admin'
        ? 'admin_task_detail_open'
        : 'project_leader_task_detail_open',
      allowed: allowed,
      task_role: role,
      lang: lang,
      scenario: scenario,
    });
    if (!allowed) {
      showToast('toastNoPermission', 'error');
      return;
    }
    showToast('toastNavigating', 'info');
    global.setTimeout(function () {
      global.location.href = '../task-management/task-detail.html?task_id='
        + encodeURIComponent(entry.exampleTaskId)
        + '&task_role=' + encodeURIComponent(entry.taskRole);
    }, NAVIGATE_DELAY_MS);
  }

  function openTaskTarget(role, entry) {
    if (role === 'annotator' || role === 'reviewer') openAnnotationList(role, entry);
    else openTaskDetail(role, entry);
  }

  function hideToast() {
    document.getElementById('toast').classList.remove('show');
    global.clearTimeout(toastTimer);
    toastTimer = null;
  }

  /* One toast at a time; `key` is a dictionary key so a language switch can re-word it. */
  function showToast(key, variant) {
    var toast = document.getElementById('toast');
    toastKey = key;
    renderToastText();
    toast.classList.toggle('toast-error', variant === 'error');
    toast.classList.add('show');
    global.clearTimeout(toastTimer);
    toastTimer = null;
    if (TOAST_DURATIONS[variant] > 0) toastTimer = global.setTimeout(hideToast, TOAST_DURATIONS[variant]);
  }

  function renderToastText() {
    if (!toastKey) return;
    document.getElementById('toastMsg').textContent = t(toastKey);
    document.getElementById('toastCloseBtn').setAttribute('aria-label', t('toastCloseAria'));
  }

  function bindRoleTaskEvents(container, role, entries) {
    Array.prototype.forEach.call(
      container.querySelectorAll('.role-task-card'),
      function (card) {
        function openList() {
          var target = entries[Number(card.dataset.taskIndex)];
          if (target) openTaskTarget(role, target);
        }
        card.addEventListener('click', openList);
        card.addEventListener('keydown', function (event) {
          /* Only react to keys on the card itself: keydown bubbling up
             from the inner quick-action button must keep its native
             workspace routing (issue singyichen/label-suite#311). */
          if (event.target !== card) return;
          if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
            event.preventDefault();
            openList();
          }
        });
      }
    );
    Array.prototype.forEach.call(
      container.querySelectorAll('.role-task-action-btn'),
      function (button) {
        button.addEventListener('click', function (event) {
          event.stopPropagation();
          var target = entries[Number(button.dataset.taskIndex)];
          if (target) openAnnotationWorkspace(role, target);
        });
      }
    );
  }

  /* Issue singyichen/label-suite#450: a reviewer card's summary and progress bar are DERIVED from
     the live review-unit state (annotation-workspace.data.js
     computeReviewSummary -- the single formula source shared with
     annotation-list), so finishing a review updates the card instead of
     leaving the seed's prebuilt string contradicting the unit rows. Applied
     before sortEntries() so the progress sort orders by the same number the
     card shows.

     Issue singyichen/label-suite#501 dropped the `derivable` gate that used to hand a task with no
     stored review state back to its seeded string. Nothing was being
     protected: a task nobody has reviewed has a perfectly derivable summary
     -- every unit 待審, 0% covered -- and the thirteen tasks that took the
     fallback were the thirteen whose seeded numbers described no state that
     existed anywhere. 0% is the honest answer; an invented 34% is not. */
  function deriveReviewerEntry(entry) {
    var workspaceData = global.LabelSuiteAnnotationWorkspaceData;
    if (!workspaceData || !workspaceData.computeReviewSummary) return entry;
    var summary = workspaceData.computeReviewSummary(entry.exampleTaskId, entry.runType);
    var derived = {};
    Object.keys(entry).forEach(function (key) { derived[key] = entry[key]; });
    derived.detail = workspaceData.formatReviewSummary(summary, entry.iaa);
    /* The same ratio coveragePct rounds, kept unrounded so the row can show one decimal. */
    derived.progress = summary.total === 0 ? 0 : ((summary.total - summary.pending) / summary.total) * 100;
    derived.reviewDisputed = summary.disputed;
    return derived;
  }

  function renderTaskList(containerId, listKey, role, sortKey) {
    var container = document.getElementById(containerId);
    if (!container) return;
    var taskMap = buildMap(data.tasks, 'id');
    var outputTypeMap = buildMap(data.outputTypes, 'key');
    var sourceEntries = data.roleLists[listKey] || [];
    if (taskListsEmpty) sourceEntries = [];
    if (role === 'reviewer') sourceEntries = sourceEntries.map(deriveReviewerEntry);
    var isManagement = role === 'super_admin' || role === 'project_leader';
    var entries = isManagement
      ? selectAdminEntries(sourceEntries, taskMap)
      : sortEntries(sourceEntries, sortKey);
    var markup = entries.map(function (entry, index) {
      var task = taskMap[entry.exampleTaskId];
      if (!task || !Array.isArray(task.outputTypes)) return '';
      return createTaskCard(entry, task, role, index, outputTypeMap);
    }).join('');
    if (!markup) {
      /* 審核員有自己的句子（規格 02-01 §邊界情況 第 2 條）：他的區塊副標是「我的待審任務」，
         共用標記員的「目前沒有進行中的任務」語意對不上。系統管理員與專案負責人沿用標記員那一句
         （規格 02-01 第 21 條）。 */
      var emptyKey = role === 'reviewer' ? 'reviewerTaskListEmpty' : 'taskListEmpty';
      markup = '<p class="empty-state empty-state-compact" data-testid="task-list-empty">'
        + escapeHtml(t(emptyKey))
        + '</p>';
    }
    container.innerHTML = markup;
    bindRoleTaskEvents(container, role, entries);
  }

  function renderTaskLists() {
    renderTaskList('adminTaskList', 'admin', 'super_admin');
    renderTaskList(
      'plTaskList',
      'projectLeader',
      'project_leader'
    );
    renderTaskList(
      'annotatorTaskList',
      'annotator',
      'annotator',
      taskListSort.annotator
    );
    renderTaskList(
      'reviewerTaskList',
      'reviewer',
      'reviewer',
      taskListSort.reviewer
    );
  }

  function bindSortSelect(selectId, role) {
    var select = document.getElementById(selectId);
    if (!select) return;
    select.addEventListener('change', function () {
      taskListSort[role] = select.value;
      global.LabelSuiteAnalytics.track('prototype_cta_clicked', {
        cta: role === 'annotator'
          ? 'annotator_task_list_sorted'
          : 'reviewer_task_list_sorted',
        sort_key: select.value,
        task_role: role,
        lang: lang,
        scenario: scenario,
      });
      renderTaskLists();
    });
  }

  function openTaskList(taskRole, status, keyword) {
    var systemRole = taskRole === 'super_admin'
      ? 'super_admin'
      : 'user';
    global.LabelSuiteSharedSidebar.setSystemRole(systemRole);
    var url = '../task-management/task-list.html?task_role='
      + encodeURIComponent(taskRole);
    if (status) url += '&status=' + encodeURIComponent(status);
    if (keyword) url += '&keyword=' + encodeURIComponent(keyword);
    global.location.href = url;
  }

  function bindPendingIaaStatEvent(elementId, taskRole) {
    var element = document.getElementById(elementId);
    if (!element) return;
    function activate() {
      global.LabelSuiteAnalytics.track('prototype_cta_clicked', {
        cta: 'pending_iaa_stat_clicked',
        task_role: taskRole,
        lang: lang,
        scenario: scenario,
      });
      openTaskList(taskRole, 'waiting_iaa_confirmation');
    }
    element.addEventListener('click', activate);
    element.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
        event.preventDefault();
        activate();
      }
    });
  }

  function applyLang(language) {
    var nextLang = language === 'en' ? 'en' : 'zh';
    var dictionary = i18n[nextLang];
    lang = global.LabelSuiteSharedSidebar.applyGlobalLanguage(nextLang, {
      langToggleAria: dictionary.langToggleAria,
    });
    document.title = dictionary.pageTitle;

    ['logoutBtn', 'mobileLogoutBtn'].forEach(function (id) {
      var button = document.getElementById(id);
      if (!button) return;
      button.setAttribute('aria-label', dictionary.logoutAria);
      button.setAttribute('title', dictionary.logoutTitle);
    });

    syncSidebarIdentity();
    Array.prototype.forEach.call(
      document.querySelectorAll('.scenario-pill'),
      function (pill) {
        var key = pill.dataset.scenario;
        if (dictionary.scenarioPills[key]) {
          pill.textContent = dictionary.scenarioPills[key];
        }
      }
    );
    Object.keys(dictionary).forEach(function (key) {
      if (typeof dictionary[key] !== 'string') return;
      var element = document.getElementById(key);
      if (element) element.textContent = dictionary[key];
    });
    applyCardAVisibility();
    renderTaskLists();
    renderToastText();
  }

  /* 卡 A 顯示與否，以及跟著卡片數量換的副標（規格 02-01 §還沒有任務角色的人看到什麼 第 1、9 條、
     §已確認決議 Q25）。applyLang() 的逐 id 迴圈先填三張卡的副標，這裡再依狀態覆寫。 */
  function applyCardAVisibility() {
    var dictionary = i18n[lang === 'en' ? 'en' : 'zh'];
    var cardA = document.getElementById('workflowCardA');
    var grid = document.getElementById('workflowRoleGrid');
    var subtitle = document.getElementById('userWorkflowSubtitle');
    var toggle = document.getElementById('cardADemoToggle');
    if (cardA) cardA.classList.toggle('hidden', cardAHidden);
    if (grid) grid.classList.toggle('is-two-cards', cardAHidden);
    if (subtitle) {
      subtitle.textContent = cardAHidden
        ? dictionary.userWorkflowSubtitleTwoCards
        : dictionary.userWorkflowSubtitle;
    }
    if (toggle) toggle.setAttribute('aria-pressed', cardAHidden ? 'true' : 'false');
    var emptyToggle = document.getElementById('taskListEmptyDemoToggle');
    if (emptyToggle) emptyToggle.setAttribute('aria-pressed', taskListsEmpty ? 'true' : 'false');
  }

  function syncCardAToUrl() {
    var url = new URL(global.location.href);
    if (cardAHidden) {
      url.searchParams.set('card_a', 'off');
    } else {
      url.searchParams.delete('card_a');
    }
    global.history.replaceState(null, '', url.toString());
  }

  function handleLangToggle(source) {
    var previousLang = lang;
    applyLang(lang === 'zh' ? 'en' : 'zh');
    global.LabelSuiteAnalytics.track('prototype_lang_switched', {
      source: source,
      from_lang: previousLang,
      to_lang: lang,
      scenario: scenario,
    });
  }

  function applyScenario(nextScenario) {
    scenario = nextScenario;
    Array.prototype.forEach.call(
      document.querySelectorAll('.scenario-pill'),
      function (item) {
        item.classList.toggle(
          'active',
          item.dataset.scenario === scenario
        );
      }
    );
    global.LabelSuiteSharedSidebar.setSystemRole(
      scenarioToSystemRole(scenario)
    );
    syncSidebarIdentity();
    Array.prototype.forEach.call(
      document.querySelectorAll('.view'),
      function (view) {
        view.classList.remove('is-active');
      }
    );
    var targetView = document.getElementById('view-' + scenario);
    if (targetView) targetView.classList.add('is-active');
  }

  function syncScenarioToUrl() {
    var url = new URL(global.location.href);
    if (scenario === 'user') {
      url.searchParams.delete('scenario');
    } else {
      url.searchParams.set('scenario', scenario);
    }
    global.history.replaceState(null, '', url.toString());
  }

  /* FR-018/FR-019: toggles the Skeleton / error-state / real-content
     sections. Only one is ever visible; the real content stays hidden
     until membershipState reaches 'ready'. */
  function renderMembershipState() {
    var skeleton = document.getElementById('dashboardSkeleton');
    var errorState = document.getElementById('dashboardErrorState');
    var contentGrid = document.getElementById('contentGrid');
    if (!skeleton || !errorState || !contentGrid) return;

    /* Error-state text (#errorLoadTitle/#errorLoadDesc/#errorRetryLabel)
       is already set by applyLang()'s generic id-matching loop, called
       unconditionally at init -- no separate text assignment needed here. */
    skeleton.classList.toggle('hidden', membershipState !== 'loading');
    errorState.classList.toggle('hidden', membershipState !== 'error');
    contentGrid.classList.toggle('hidden', membershipState !== 'ready');
  }

  /* Runs the rest of init() once task_membership is confirmed ready --
     these steps depend on the scenario/task data becoming visible. */
  function onMembershipReady() {
    global.LabelSuiteSharedSidebar.setSystemRole(
      scenarioToSystemRole(scenario)
    );
    applyScenarioFromUrl();
    Array.prototype.forEach.call(
      document.querySelectorAll('.scenario-pill'),
      function (pill) {
        pill.disabled = false;
      }
    );
  }

  function loadMembership() {
    var requestedView = new URL(global.location.href).searchParams.get('view');
    membershipState = 'loading';
    renderMembershipState();

    if (requestedView === 'skeleton') return; /* stays loading forever, for deterministic testing */

    global.setTimeout(function () {
      membershipState = requestedView === 'error' ? 'error' : 'ready';
      renderMembershipState();
      if (membershipState === 'ready') onMembershipReady();
    }, MEMBERSHIP_LOAD_DELAY_MS);
  }

  function bindRetryButton() {
    var retryButton = document.getElementById('errorRetryLabel');
    if (!retryButton) return;
    retryButton.addEventListener('click', function () {
      global.LabelSuiteAnalytics.track('prototype_dashboard_membership_retry', {});
      /* Retry always succeeds (matches task-list.html's retry precedent --
         demonstrates recovery rather than re-running the same failure). */
      membershipState = 'ready';
      renderMembershipState();
      onMembershipReady();
    });
  }

  function applyScenarioFromUrl() {
    var requested = new URL(global.location.href)
      .searchParams.get('scenario');
    if (!requested || requested === scenario) return;
    if (!document.getElementById('view-' + requested)) return;
    applyScenario(requested);
  }

  function bindScenarioEvents() {
    Array.prototype.forEach.call(
      document.querySelectorAll('.scenario-pill'),
      function (pill) {
        pill.addEventListener('click', function () {
          var previousScenario = scenario;
          applyScenario(pill.dataset.scenario);
          syncScenarioToUrl();
          global.LabelSuiteAnalytics.track(
            'prototype_scenario_switched',
            {
              from_scenario: previousScenario,
              to_scenario: scenario,
              lang: lang,
            }
          );
        });
      }
    );
  }

  function bindStaticEvents() {
    document.getElementById('langToggle').addEventListener(
      'click',
      function () {
        handleLangToggle('desktop_toggle');
      }
    );
    document.getElementById('mobileLangToggle').addEventListener(
      'click',
      function () {
        handleLangToggle('mobile_toggle');
      }
    );
    document.getElementById('ctaLeaderBtn').addEventListener(
      'click',
      function () {
        global.LabelSuiteSharedSidebar.setSystemRole('user');
        /* 卡 A 的按鈕去任務管理模組的入口頁，也就是任務列表（規格 02-01 §還沒有任務角色的人看到什麼
           第 7 條、02-01-S20）；沒有任務時由那一頁顯示自己的空狀態。 */
        global.location.href = '../task-management/task-list.html';
      }
    );
    /* 卡 B、卡 C 沒有按鈕，不把人帶到任何一頁（規格 02-01 §還沒有任務角色的人看到什麼 第 3、10 條）。 */
    document.getElementById('cardADemoToggle').addEventListener(
      'click',
      function () {
        cardAHidden = !cardAHidden;
        applyCardAVisibility();
        syncCardAToUrl();
      }
    );
    document.getElementById('toastCloseBtn').addEventListener('click', hideToast);
    document.getElementById('taskListEmptyDemoToggle').addEventListener(
      'click',
      function () {
        taskListsEmpty = !taskListsEmpty;
        document.getElementById('taskListEmptyDemoToggle')
          .setAttribute('aria-pressed', taskListsEmpty ? 'true' : 'false');
        var url = new URL(global.location.href);
        if (taskListsEmpty) url.searchParams.set('tasks', 'empty');
        else url.searchParams.delete('tasks');
        global.history.replaceState(null, '', url.toString());
        renderTaskLists();
      }
    );
    document.getElementById('adminViewAllBtn').addEventListener(
      'click',
      function () {
        openTaskList('super_admin');
      }
    );
    document.getElementById('plViewAllBtn').addEventListener(
      'click',
      function () {
        openTaskList('project_leader');
      }
    );
    bindPendingIaaStatEvent('adminPendingIaaValue', 'super_admin');
    document.getElementById('adminAlertList').classList.toggle('hidden', alertsEmpty);
    document.getElementById('alertsEmpty').classList.toggle('hidden', !alertsEmpty);
    document.getElementById('adminIaaAlert').addEventListener('click', function () {
      global.LabelSuiteAnalytics.track('prototype_cta_clicked', {
        cta: 'recent_alert_iaa_clicked',
        lang: lang,
        scenario: scenario,
      });
    });
    bindPendingIaaStatEvent('plPendingIaaValue', 'project_leader');
    bindSortSelect('annotatorSortSelect', 'annotator');
    bindSortSelect('reviewerSortSelect', 'reviewer');
  }

  function getTrackingContext() {
    return { lang: lang, scenario: scenario };
  }

  function init() {
    global.LabelSuiteAnalytics.init({ page: 'dashboard' });
    bindScenarioEvents();
    bindStaticEvents();
    global.LabelSuiteAnalytics.bindClickTracks(
      [
        {
          id: 'ctaLeaderBtn',
          eventName: 'prototype_cta_clicked',
          extra: { cta: 'create_first_task' },
        },
        {
          id: 'adminViewAllBtn',
          eventName: 'prototype_cta_clicked',
          extra: { cta: 'admin_view_all_tasks' },
        },
        {
          id: 'plViewAllBtn',
          eventName: 'prototype_cta_clicked',
          extra: { cta: 'project_leader_view_all_tasks' },
        },
        {
          id: 'logoutBtn',
          eventName: 'prototype_logout_clicked',
          extra: { source: 'desktop' },
        },
        {
          id: 'mobileLogoutBtn',
          eventName: 'prototype_logout_clicked',
          extra: { source: 'mobile' },
        },
      ],
      getTrackingContext
    );
    global.LabelSuiteAnalytics.trackPageView(
      'dashboard',
      getTrackingContext
    );
    /* Static chrome (title, sidebar labels, hidden task lists) translates
       immediately so there's no flash of the wrong language once the
       skeleton clears; role/scenario setup waits for onMembershipReady. */
    applyLang(lang);
    bindRetryButton();
    loadMembership();
    /* 原型專用：`sim_invite_invalid=1` 是點了失效的邀請連結再登入。過期、已經重寄、已被移除都是同一句，不說是哪一種，
       也不說是哪個任務、誰邀請的（規格 03-03 §邀請的期限與重寄 第 5 條、03-03-S418）。 */
    if (new URLSearchParams(global.location.search).get('sim_invite_invalid') === '1') showToast('toastInviteInvalid', 'error');
  }

  dashboard.renderTaskLists = renderTaskLists;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
}(window));
