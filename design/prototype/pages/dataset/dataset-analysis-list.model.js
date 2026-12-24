(function (global) {
  'use strict';

  var IAA_BADGE_CLS = {
    pass: 'badge-iaa-pass',
    pending: 'badge-iaa-pending',
    fail: 'badge-iaa-fail',
    not_started: 'badge-iaa-not-started',
    not_applicable: 'badge-iaa-not-applicable',
  };
  var VALID_IAA_STATUSES = Object.keys(IAA_BADGE_CLS);
  /* 資料上的任務角色可以是這三種，一個任務也可以身兼兩種（資料一律是陣列）。 */
  var KNOWN_MEMBERSHIP_ROLES = ['project_leader', 'reviewer', 'annotator'];
  /* 列表只列使用者擔任專案負責人的任務（規格 05-01 §使用角色、§已確認決議 Q5）；審核員、標記員的
     任務不出現（05-01-S44）。列表上的任務都是他負責的，所以不再顯示成員角色欄（Q6）。 */
  var LISTED_MEMBERSHIP_ROLE = 'project_leader';

  function membershipRoles(task) {
    return Array.isArray(task.membershipRole) ? task.membershipRole : [];
  }

  var VALID_LIMITS = [20, 50, 100];
  var DEMO_VIEWS = ['empty', 'skeleton'];

  function isNonEmptyString(value) {
    return typeof value === 'string' && value.trim().length > 0;
  }

  function isValidOutputType(item) {
    return item
      && isNonEmptyString(item.key)
      && isNonEmptyString(item.zh)
      && isNonEmptyString(item.en)
      && (typeof item.badgeClass === 'undefined' || typeof item.badgeClass === 'string');
  }

  function buildOutputTypeMap(outputTypes) {
    var map = Object.create(null);
    for (var index = 0; index < outputTypes.length; index += 1) {
      var item = outputTypes[index];
      if (!isValidOutputType(item) || map[item.key]) return null;
      map[item.key] = item;
    }
    return map;
  }

  function isValidTask(task, outputTypeMap) {
    return task
      && isNonEmptyString(task.id)
      && isNonEmptyString(task.nameZh)
      && isNonEmptyString(task.nameEn)
      && isNonEmptyString(task.sourceFile)
      && Array.isArray(task.outputTypes)
      && task.outputTypes.length > 0
      && task.outputTypes.every(function (outputType) {
        return isNonEmptyString(outputType) && !!outputTypeMap[outputType];
      })
      && typeof task.completionRate === 'number'
      && Number.isFinite(task.completionRate)
      && task.completionRate >= 0
      && task.completionRate <= 100
      && VALID_IAA_STATUSES.indexOf(task.iaaStatus) !== -1
      && Array.isArray(task.membershipRole)
      && task.membershipRole.length > 0
      && task.membershipRole.every(function (role) {
        return KNOWN_MEMBERSHIP_ROLES.indexOf(role) !== -1;
      });
  }

  function cloneOutputType(item) {
    return {
      key: item.key,
      zh: item.zh,
      en: item.en,
      badgeClass: item.badgeClass || 'badge-task-type-default',
    };
  }

  function cloneTask(task) {
    return {
      id: task.id,
      nameZh: task.nameZh,
      nameEn: task.nameEn,
      sourceFile: task.sourceFile,
      outputTypes: task.outputTypes.slice(),
      completionRate: task.completionRate,
      iaaStatus: task.iaaStatus,
      membershipRole: task.membershipRole.slice(),
    };
  }

  var sourceData = global.LabelSuiteDatasetAnalysisListData;
  var outputTypeMap = sourceData && Array.isArray(sourceData.outputTypes)
    && sourceData.outputTypes.length > 0
    ? buildOutputTypeMap(sourceData.outputTypes)
    : null;
  var dataReady = !!outputTypeMap
    && Array.isArray(sourceData.tasks)
    && sourceData.tasks.every(function (task) {
      return isValidTask(task, outputTypeMap);
    });
  var outputTypes = dataReady
    ? sourceData.outputTypes.map(cloneOutputType)
    : [];

  if (dataReady) {
    outputTypeMap = buildOutputTypeMap(outputTypes);
  } else {
    outputTypeMap = Object.create(null);
  }

  /* 規格 05-01 §分頁 第 6 條、Q11；共用規則 03-01 §表頭排序。完成率照上游的摘要排，不另外計算，
     畫面上寫成同一個數字的就是相同；IAA 狀態不能排序。 */
  var listControls = global.LabelSuiteListControls;
  var SORT_COLUMNS = [
    { key: 'task_name', kind: 'name', value: getTaskName },
    { key: 'completion', kind: 'rate', value: function (task) { return Number(getCompletionText(task)); } },
  ];
  var DEFAULT_SORT = { key: 'task_name', dir: 'asc' };

  function getTaskName(task) { return state.lang === 'en' ? task.nameEn : task.nameZh; }

  /* 百分比一律小數一位（brand.md §標點與格式）。 */
  function getCompletionText(task) { return task.completionRate.toFixed(1); }

  var state = {
    lang: 'zh',
    tasks: dataReady ? sourceData.tasks.map(cloneTask) : [],
    keyword: '',
    outputType: '',
    iaaStatus: '',
    sort: DEFAULT_SORT,
    limit: 20,
    offset: 0,
    pageFromUrl: false,
    loadFailed: !dataReady,
    loading: false,
    demoView: '',
    demoMany: false,
  };

  function getOutputTypeMeta(outputType) {
    return outputTypeMap[outputType] || null;
  }

  function getOutputTypeLabel(outputType) {
    var meta = getOutputTypeMeta(outputType);
    if (!meta) return outputType;
    return state.lang === 'en' ? meta.en : meta.zh;
  }

  function getTaskSearchText(task, translateNested) {
    var outputKeys = Array.isArray(task.outputTypes) ? task.outputTypes : [];
    var outputLabels = outputKeys.map(getOutputTypeLabel);

    return [
      task.id,
      task.nameZh,
      task.nameEn,
      outputKeys.join(' '),
      outputLabels.join(' '),
      task.iaaStatus,
      /* 搜尋比對任務名稱、輸出類型與 IAA 狀態三種，不比對角色（規格 05-01 §搜尋 第 2 條、Q6）。 */
      translateNested('iaaBadge', task.iaaStatus),
    ].filter(Boolean).join(' ').toLowerCase();
  }

  function getListedTasks() {
    return state.tasks.filter(function (task) {
      return membershipRoles(task).indexOf(LISTED_MEMBERSHIP_ROLE) !== -1;
    });
  }

  function getFilteredTasks(translateNested) {
    var tasks = getListedTasks();

    if (state.outputType) {
      tasks = tasks.filter(function (task) {
        return Array.isArray(task.outputTypes)
          && task.outputTypes.indexOf(state.outputType) !== -1;
      });
    }

    if (state.iaaStatus) {
      tasks = tasks.filter(function (task) {
        return task.iaaStatus === state.iaaStatus;
      });
    }

    if (state.keyword.trim()) {
      var keyword = state.keyword.trim().toLowerCase();
      tasks = tasks.filter(function (task) {
        return getTaskSearchText(task, translateNested).indexOf(keyword) !== -1;
      });
    }

    return sortTasks(tasks, translateNested);
  }

  /* 比出來相同的列只比那一列看得到的內容：名稱、完成率、輸出類型、IAA 狀態。 */
  function sortTasks(tasks, translateNested) {
    var column = SORT_COLUMNS.filter(function (item) { return item.key === state.sort.key; })[0];
    function shown(task) {
      return task.outputTypes.map(getOutputTypeLabel).join('|') + '|' + translateNested('iaaBadge', task.iaaStatus);
    }
    return listControls.sortRows(tasks, {
      kind: column.kind,
      dir: state.sort.dir,
      value: column.value,
      tie: function (a, b) {
        return listControls.compareNames(getTaskName(a), getTaskName(b))
          || Number(getCompletionText(a)) - Number(getCompletionText(b))
          || (shown(a) < shown(b) ? -1 : shown(a) > shown(b) ? 1 : 0);
      },
    });
  }

  /* PROTOTYPE-ONLY: sim_many=1 多 35 個任務：前五個看名稱的順序（05-01-S52），後 30 個完成率相同，
     用來看同分與換頁（05-01-S53）；只在這一頁的記憶體。 */
  function addDemoTasks() {
    var names = ['陳述分類', 'Alpha', '丁類標記', '2026 評估', '林業問答'];
    for (var index = 0; index < 35; index += 1) {
      var name = names[index] || '示範任務 ' + String(1 + (index * 7) % 30).padStart(2, '0');
      state.tasks.push({
        id: 'demo-' + index,
        nameZh: name,
        nameEn: name,
        sourceFile: '',
        outputTypes: [outputTypes[index % outputTypes.length].key],
        completionRate: index < 5 ? 10 * index : 50,
        iaaStatus: VALID_IAA_STATUSES[index % 4],
        membershipRole: [LISTED_MEMBERSHIP_ROLE],
      });
    }
  }

  function getVisiblePaginationPages(totalPages, currentPage) {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, function (_, index) {
        return index + 1;
      });
    }

    var interiorStart = Math.max(2, currentPage - 2);
    var interiorEnd = Math.min(totalPages - 1, interiorStart + 4);
    interiorStart = Math.max(2, interiorEnd - 4);

    var pages = [1];
    if (interiorStart > 2) pages.push('ellipsis');
    for (var pageNumber = interiorStart; pageNumber <= interiorEnd; pageNumber += 1) {
      pages.push(pageNumber);
    }
    if (interiorEnd < totalPages - 1) pages.push('ellipsis');
    pages.push(totalPages);
    return pages;
  }

  function parseInitialState(search) {
    var params = new URLSearchParams(search);
    var requestedOutputType = params.get('output_type') || '';
    var requestedIaaStatus = params.get('iaa_status') || '';
    var rawLimit = params.get('limit') || '';
    var requestedLimit = /^[0-9]+$/.test(rawLimit)
      ? Number.parseInt(rawLimit, 10)
      : NaN;
    /* 頁次從 1 起算（frontend-agent-rules F4）；無效的值回第 1 頁，超出最後一頁的由 render() 也回第 1 頁
       （與 03-01-S20 相同）。 */
    var rawPage = params.get('page') || '';
    var requestedPage = /^[0-9]+$/.test(rawPage)
      && Number.isSafeInteger(Number(rawPage))
      && Number(rawPage) >= 1
      ? Number(rawPage)
      : 1;

    state.keyword = params.get('keyword') || '';
    /* PROTOTYPE-ONLY: view=empty 是一個可分析的任務都沒有；view=skeleton 停在載入中，方便檢視骨架列
       （規格 05-01 §四種互斥的頁面狀態，與 task-list、annotation-list 的 view 同名）。syncUrl() 會留著 view，
       否則已開著這一頁的頁籤時，側欄會把它當成同一頁、換回沒有 view 的網址。 */
    if (DEMO_VIEWS.indexOf(params.get('view')) !== -1) state.demoView = params.get('view');
    if (state.demoView === 'empty') state.tasks = [];
    state.demoMany = params.get('sim_many') === '1' && dataReady;
    if (state.demoMany) addDemoTasks();
    /* 無效的排序用預設，syncUrl() 把它從網址拿掉。 */
    state.sort = listControls.readSort(params.get('sort'), SORT_COLUMNS, DEFAULT_SORT);
    state.loading = state.demoView === 'skeleton';
    /* PROTOTYPE-ONLY demo switch (G-54): shows the load-failed state, so the
       design handoff can reproduce it. syncUrl() does not carry it over, so
       the Retry button (a reload) recovers, as a real retry would. */
    if (params.get('error') === '1') state.loadFailed = true;
    state.outputType = outputTypeMap[requestedOutputType]
      ? requestedOutputType
      : '';
    state.iaaStatus = VALID_IAA_STATUSES.indexOf(requestedIaaStatus) !== -1
      ? requestedIaaStatus
      : '';
    state.limit = VALID_LIMITS.indexOf(requestedLimit) !== -1
      ? requestedLimit
      : 20;
    state.offset = (requestedPage - 1) * state.limit;
    state.pageFromUrl = true;
  }

  global.LabelSuiteDatasetAnalysisModel = {
    IAA_BADGE_CLS: IAA_BADGE_CLS,
    VALID_LIMITS: VALID_LIMITS,
    VALID_IAA_STATUSES: VALID_IAA_STATUSES,
    SORT_COLUMNS: SORT_COLUMNS,
    DEFAULT_SORT: DEFAULT_SORT,
    getTaskName: getTaskName,
    getCompletionText: getCompletionText,
    outputTypes: outputTypes,
    state: state,
    getOutputTypeMeta: getOutputTypeMeta,
    getOutputTypeLabel: getOutputTypeLabel,
    getListedTasks: getListedTasks,
    getFilteredTasks: getFilteredTasks,
    getVisiblePaginationPages: getVisiblePaginationPages,
    parseInitialState: parseInitialState,
  };
}(window));
