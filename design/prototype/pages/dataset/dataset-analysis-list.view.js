(function (global) {
  'use strict';

  var SKELETON_ROW_COUNT = 5;

  function createView(options) {
    var model = options.model;
    var state = model.state;
    var t = options.t;
    var tNested = options.tNested;

    function setTextContent(id, text) {
      var element = document.getElementById(id);
      if (element) element.textContent = text;
    }

    function createTaskRow(task) {
      var row = document.createElement('tr');
      row.className = 'task-row';
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.dataset.sourceFile = task.sourceFile;

      var taskName = state.lang === 'en' ? task.nameEn : task.nameZh;
      var outputLabels = task.outputTypes.map(model.getOutputTypeLabel);
      row.setAttribute(
        'aria-label',
        taskName + ' — ' + t('outputTypeGroupAriaTpl').replace('{types}', outputLabels.join(', '))
      );

      var nameCell = document.createElement('td');
      nameCell.className = 'task-name-cell';
      nameCell.textContent = taskName;

      var outputCell = document.createElement('td');
      outputCell.className = 'output-type-cell';
      var outputGroup = document.createElement('div');
      outputGroup.className = 'output-type-tags';
      outputGroup.setAttribute('role', 'group');
      outputGroup.setAttribute(
        'aria-label',
        t('outputTypeGroupAriaTpl').replace('{types}', outputLabels.join(', '))
      );

      task.outputTypes.forEach(function (outputType, index) {
        var meta = model.getOutputTypeMeta(outputType);
        var tag = document.createElement('span');
        tag.className = 'badge output-type-tag '
          + (meta ? meta.badgeClass : 'badge-task-type-default');
        tag.textContent = outputLabels[index];
        outputGroup.appendChild(tag);
      });
      outputCell.appendChild(outputGroup);

      var completionCell = document.createElement('td');
      completionCell.className = 'completion-cell';
      var completionSection = document.createElement('div');
      completionSection.className = 'completion-section';
      var completionLabel = document.createElement('div');
      completionLabel.className = 'completion-label';
      var completionLabelText = document.createElement('span');
      completionLabelText.textContent = t('completionLabel');
      var completionValue = document.createElement('strong');
      /* 百分比一律小數一位（brand.md §標點與格式）。 */
      completionValue.textContent = task.completionRate.toFixed(1) + '%';
      completionLabel.appendChild(completionLabelText);
      completionLabel.appendChild(completionValue);
      completionSection.appendChild(completionLabel);

      var progressTrack = document.createElement('div');
      progressTrack.className = 'progress-track';
      progressTrack.setAttribute('role', 'progressbar');
      progressTrack.setAttribute('aria-label', t('completionLabel'));
      progressTrack.setAttribute('aria-valuenow', String(task.completionRate));
      progressTrack.setAttribute('aria-valuemin', '0');
      progressTrack.setAttribute('aria-valuemax', '100');
      var progressFill = document.createElement('div');
      progressFill.className = 'progress-fill'
        + (task.completionRate >= 100 ? ' complete' : '');
      progressFill.style.width = task.completionRate + '%';
      progressTrack.appendChild(progressFill);
      completionSection.appendChild(progressTrack);
      completionCell.appendChild(completionSection);

      var iaaCell = document.createElement('td');
      var iaaBadge = document.createElement('span');
      iaaBadge.className = 'badge '
        + (model.IAA_BADGE_CLS[task.iaaStatus] || 'badge-iaa-not-started');
      iaaBadge.textContent = tNested('iaaBadge', task.iaaStatus);
      iaaCell.appendChild(iaaBadge);

      /* 每一列四欄，沒有成員角色欄（規格 05-01 §任務列表的欄位 第 2、4 條、§已確認決議 Q6）。 */
      row.appendChild(nameCell);
      row.appendChild(outputCell);
      row.appendChild(completionCell);
      row.appendChild(iaaCell);

      function openStats() {
        options.trackAnalytics('prototype_dataset_card_clicked', {
          task_id: task.id,
          iaa_status: task.iaaStatus,
        });
        global.location.href = './dataset-analysis-detail.html?task_id='
          + encodeURIComponent(task.id)
          + '&tab=stats';
      }

      row.addEventListener('click', openStats);
      row.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openStats();
        }
      });
      return row;
    }

    function createSkeletonBar(sizeClass, width) {
      var bar = document.createElement('span');
      bar.className = 'skeleton ' + sizeClass;
      if (width) bar.style.width = width;
      return bar;
    }

    /* 載入中：四格對應表頭四欄，灰條的高度與真實列相同，資料到位時不跳版（UXC-08）。
       灰條對輔助技術隱藏，改由 #loadingStatus 的「載入中」讀出。 */
    function createSkeletonRow() {
      var row = document.createElement('tr');
      row.className = 'skeleton-row';
      row.setAttribute('aria-hidden', 'true');

      var nameCell = document.createElement('td');
      nameCell.className = 'task-name-cell';
      nameCell.appendChild(createSkeletonBar('skel-line', '240px'));

      var outputCell = document.createElement('td');
      outputCell.className = 'output-type-cell';
      outputCell.appendChild(createSkeletonBar('skel-badge', '120px'));

      var completionCell = document.createElement('td');
      completionCell.className = 'completion-cell';
      var completionSection = document.createElement('div');
      completionSection.className = 'completion-section';
      completionSection.appendChild(createSkeletonBar('skel-line', '100%'));
      completionSection.appendChild(createSkeletonBar('skel-track'));
      completionCell.appendChild(completionSection);

      var iaaCell = document.createElement('td');
      iaaCell.appendChild(createSkeletonBar('skel-badge'));

      [nameCell, outputCell, completionCell, iaaCell].forEach(function (cell) {
        row.appendChild(cell);
      });
      return row;
    }

    function createEmptyRow(noResults) {
      var row = document.createElement('tr');
      row.className = 'empty-state-row';
      var cell = document.createElement('td');
      cell.className = 'empty-state-td empty-state-dense';
      cell.colSpan = 4;
      var wrap = document.createElement('div');
      wrap.className = 'empty-state empty-state-cell';
      var title = document.createElement('p');
      title.className = 'empty-state-title';
      title.id = 'emptyTitle';
      title.textContent = noResults ? t('emptyNoResultsTitle') : t('emptyTitle');
      var description = document.createElement('p');
      description.className = 'empty-state-desc';
      description.id = 'emptyDesc';
      description.textContent = noResults
        ? t('emptyNoResultsDesc')
        : t('emptyDesc');

      wrap.appendChild(title);
      wrap.appendChild(description);
      cell.appendChild(wrap);
      row.appendChild(cell);
      return row;
    }

    function createErrorRow() {
      var row = document.createElement('tr');
      row.className = 'error-row';
      var cell = document.createElement('td');
      cell.className = 'empty-state-td empty-state-dense';
      cell.colSpan = 4;
      var wrap = document.createElement('div');
      wrap.className = 'empty-state empty-state-cell';
      var title = document.createElement('p');
      title.className = 'error-title';
      title.textContent = t('errorLoadTitle');
      var description = document.createElement('p');
      description.className = 'error-desc';
      description.textContent = t('errorLoadDesc');
      var retryButton = document.createElement('button');
      retryButton.className = 'clear-btn';
      retryButton.type = 'button';
      retryButton.textContent = t('errorRetryLabel');
      retryButton.addEventListener('click', function () {
        global.location.reload();
      });

      wrap.appendChild(title);
      wrap.appendChild(description);
      wrap.appendChild(retryButton);
      cell.appendChild(wrap);
      row.appendChild(cell);
      return row;
    }

    function updatePagination(total, currentPage, totalPages) {
      setTextContent(
        'paginationInfo',
        t('paginationTpl')
          .replace('{total}', String(total))
          .replace('{page}', String(currentPage))
          .replace('{totalPages}', String(totalPages))
      );

      var pageSizeSelect = document.getElementById('pageSizeSelect');
      if (pageSizeSelect) {
        pageSizeSelect.value = String(state.limit);
        Array.prototype.forEach.call(pageSizeSelect.options, function (option) {
          option.textContent = option.value + t('pageSizeLabel');
        });
      }

      var previousButton = document.getElementById('prevPageBtn');
      var nextButton = document.getElementById('nextPageBtn');
      if (previousButton) previousButton.disabled = state.offset <= 0;
      if (nextButton) nextButton.disabled = state.offset + state.limit >= total;

      var controls = document.getElementById('paginationControls');
      if (!controls || !nextButton) return;
      Array.prototype.forEach.call(
        controls.querySelectorAll('[data-page], .page-ellipsis'),
        function (node) {
          node.remove();
        }
      );

      if (state.loadFailed || total === 0) return;
      model.getVisiblePaginationPages(totalPages, currentPage).forEach(function (pageNumber) {
        if (pageNumber === 'ellipsis') {
          var gap = document.createElement('span');
          gap.className = 'page-ellipsis';
          gap.textContent = '…';
          gap.setAttribute('aria-hidden', 'true');
          nextButton.insertAdjacentElement('beforebegin', gap);
          return;
        }
        var button = document.createElement('button');
        button.className = 'page-btn' + (pageNumber === currentPage ? ' active' : '');
        button.dataset.page = String(pageNumber);
        button.type = 'button';
        button.textContent = String(pageNumber);
        button.setAttribute(
          'aria-label',
          t('pageAriaTpl').replace('{page}', String(pageNumber))
        );
        if (pageNumber === currentPage) button.setAttribute('aria-current', 'page');
        button.addEventListener('click', function () {
          state.offset = (pageNumber - 1) * state.limit;
          options.trackAnalytics('prototype_dataset_analysis_page_changed', {
            source: 'number',
            to_page: pageNumber,
          });
          render();
        });
        nextButton.insertAdjacentElement('beforebegin', button);
      });
    }

    function render() {
      var filtered = state.loadFailed ? [] : model.getFilteredTasks(tNested);
      var total = filtered.length;
      var totalPages = Math.max(1, Math.ceil(total / state.limit));
      var lastPageOffset = Math.max(0, (totalPages - 1) * state.limit);
      /* 載入中與載入失敗時還不知道結果有幾筆，位移照留，重試或重新整理後回到同一頁。 */
      if (!state.loading && !state.loadFailed && state.offset >= total) {
        state.offset = lastPageOffset;
      }
      var currentPage = Math.floor(state.offset / state.limit) + 1;

      var tableWrap = document.getElementById('tableWrap');
      var paginationBar = document.getElementById('paginationBar');
      var tableBody = document.getElementById('taskTableBody');
      if (!tableWrap || !paginationBar || !tableBody) return;

      while (tableBody.firstChild) tableBody.removeChild(tableBody.firstChild);
      tableWrap.classList.remove('hidden');
      var hasFilter = !!(
        state.keyword.trim()
        || state.outputType
        || state.iaaStatus
      );

      var tableContainer = document.getElementById('tableContainer');
      if (tableContainer) tableContainer.setAttribute('aria-busy', String(state.loading));
      var loadingStatus = document.getElementById('loadingStatus');
      if (loadingStatus) {
        loadingStatus.textContent = state.loading ? t('loadingLabel') : '';
      }

      if (state.loading) {
        paginationBar.classList.add('hidden');
        for (var index = 0; index < SKELETON_ROW_COUNT; index += 1) {
          tableBody.appendChild(createSkeletonRow());
        }
      } else if (state.loadFailed) {
        paginationBar.classList.add('hidden');
        tableBody.appendChild(createErrorRow());
      } else if (total === 0) {
        paginationBar.classList.add('hidden');
        /* 一個可分析的任務都沒有時，不論帶什麼篩選都是「尚無可分析的任務」，
           不叫他清除篩選（規格 05-01 §四種互斥的頁面狀態 第 2、3 條）。 */
        tableBody.appendChild(createEmptyRow(model.getListedTasks().length > 0));
      } else {
        paginationBar.classList.remove('hidden');
        filtered
          .slice(state.offset, state.offset + state.limit)
          .forEach(function (task) {
            tableBody.appendChild(createTaskRow(task));
          });
      }

      updatePagination(total, currentPage, totalPages);
      var clearFiltersButton = document.getElementById('clearFiltersBtn');
      if (clearFiltersButton) {
        clearFiltersButton.classList.toggle('hide-clear', !hasFilter);
      }
      options.syncUrl();
    }

    function replaceSelectOptions(select, optionItems, selectedValue) {
      if (!select) return;
      while (select.firstChild) select.removeChild(select.firstChild);
      optionItems.forEach(function (optionData) {
        var option = document.createElement('option');
        option.value = optionData.value;
        option.textContent = optionData.label;
        option.selected = optionData.value === selectedValue;
        select.appendChild(option);
      });
    }

    return {
      render: render,
      replaceSelectOptions: replaceSelectOptions,
      setTextContent: setTextContent,
    };
  }

  global.LabelSuiteDatasetAnalysisView = {
    create: createView,
  };
}(window));
