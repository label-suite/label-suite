(function (global) {
  'use strict';

  var dashboard = global.LabelSuiteDashboard || {};

  function text(zh, en) {
    return { zh: zh, en: en };
  }

  var outputTypes = [
    {
      key: 'single_label',
      zh: '單一標籤',
      en: 'Single label',
      badgeClass: 'badge-task-type-single',
    },
    {
      key: 'multi_label',
      zh: '多標籤',
      en: 'Multi-label',
      badgeClass: 'badge-task-type-single',
    },
    {
      key: 'single_dim',
      zh: '單維度',
      en: 'Single dimension',
      badgeClass: 'badge-task-type-scoring',
    },
    {
      key: 'multi_dim',
      zh: '多維度',
      en: 'Multi-dimension',
      badgeClass: 'badge-task-type-scoring',
    },
    {
      key: 'sequence_tagging',
      zh: '序列標註',
      en: 'Sequence Tagging',
      badgeClass: 'badge-task-type-sequence',
    },
    {
      key: 'entity_recognition',
      zh: '實體辨識',
      en: 'Entity Recognition',
      badgeClass: 'badge-task-type-sequence',
    },
    {
      key: 'relation_identification',
      zh: '關係識別',
      en: 'Relation Identification',
      badgeClass: 'badge-task-type-relation',
    },
    {
      key: 'free_text',
      zh: '自由文字',
      en: 'Free text',
      badgeClass: 'badge-task-type-pairs',
    },
  ];

  /*
   * These records are safe list summaries derived from
   * docs/product/example-data. They are illustrative data, not a
   * task whitelist or an output-composition limit.
   */
  var tasks = [
    {
      id: 'T001',
      nameZh: '醫療文本情感分類',
      nameEn: 'Medical Text Sentiment Classification',
      sourceFile: 'single-label.json',
      outputTypes: ['single_label'],
    },
    {
      id: 'T002',
      nameZh: '癌症歷程情緒多標籤分類',
      nameEn: 'Cancer Journey Emotion Multi-label Classification',
      sourceFile: 'multi-label.json',
      outputTypes: ['multi_label'],
    },
    {
      id: 'T003',
      nameZh: '病患情緒與照護情境階層分類',
      nameEn: 'Patient Emotion and Care Context Hierarchical Classification',
      sourceFile: 'multi-label-hierarchical.json',
      outputTypes: ['multi_label'],
    },
    {
      id: 'T004',
      nameZh: '醫療文本可讀性評分',
      nameEn: 'Medical Text Readability Scoring',
      sourceFile: 'single-dim.json',
      outputTypes: ['single_dim'],
    },
    {
      id: 'T005',
      nameZh: '醫療翻譯品質多維度評分',
      nameEn: 'Medical Translation Quality Scoring',
      sourceFile: 'multi-dim.json',
      outputTypes: ['multi_dim'],
    },
    {
      id: 'T006',
      nameZh: '新聞命名實體序列標註',
      nameEn: 'News NER Sequence Tagging',
      sourceFile: 'sequence-tagging.json',
      outputTypes: ['sequence_tagging'],
    },
    {
      id: 'T007',
      nameZh: '產品評論觀點實體辨識',
      nameEn: 'Product Review Opinion Entity Recognition',
      sourceFile: 'entity-recognition.json',
      outputTypes: ['entity_recognition'],
    },
    {
      id: 'T008',
      nameZh: '醫療文本關係辨識',
      nameEn: 'Medical Relation Identification',
      sourceFile: 'relation-identification.json',
      outputTypes: ['relation_identification'],
    },
    {
      id: 'T009',
      nameZh: '醫療文本摘要',
      nameEn: 'Medical Text Summarization',
      sourceFile: 'free-text.json',
      outputTypes: ['free_text'],
    },
    {
      id: 'T010',
      nameZh: '醫療實體與關係辨識',
      nameEn: 'Medical Entity and Relation Recognition',
      sourceFile: 'medical-ner-re.json',
      outputTypes: ['entity_recognition', 'relation_identification'],
    },
    {
      id: 'T011',
      nameZh: '醫療自然語言推斷',
      nameEn: 'Medical NLI',
      sourceFile: 'nli.json',
      outputTypes: ['single_label'],
    },
    {
      id: 'T012',
      nameZh: '醫療閱讀理解問答',
      nameEn: 'Medical QA',
      sourceFile: 'mrc.json',
      outputTypes: ['free_text'],
    },
    {
      id: 'T013',
      nameZh: 'ABSA + 情緒回歸（YouTube 留言）',
      nameEn: 'ABSA + Emotion Regression (YouTube Comments)',
      sourceFile: 'absa-va.json',
      outputTypes: [
        'entity_recognition',
        'relation_identification',
        'multi_dim',
      ],
    },
    /* T014-T016: review-flow page summaries join the shared task catalog
       below; their review states are staged at boot by the
       annotation-workspace.data.js localStorage seeder. */
    {
      id: 'T014',
      outputTypes: ['single_label'],
    },
    {
      id: 'T015',
      outputTypes: ['single_label'],
    },
    {
      id: 'T016',
      outputTypes: ['single_label'],
    },
  ];

  var taskCatalog = (global.LabelSuiteTaskListData && global.LabelSuiteTaskListData.tasks) || [];
  tasks.forEach(function (task) {
    if (task.nameZh && task.nameEn && task.sourceFile) return;
    var catalogTask = taskCatalog.filter(function (candidate) {
      return candidate.id === task.id;
    })[0];
    if (!catalogTask) return;
    task.nameZh = catalogTask.nameZh;
    task.nameEn = catalogTask.nameEn;
    task.sourceFile = catalogTask.sourceFile;
  });

  /*
   * Admin and project-leader rows (spec 02-01 §瀏覽與排序任務列 items 19-23).
   * Each seed declares only what the page cannot derive: the summary line is
   * built from leader / reviewers / annotators / progress at render time, and
   * which rows appear (running states only, newest `updatedAt` first, at
   * most five) is decided by renderTaskList, not by the order written here.
   * The seeds deliberately include a draft and a completed task that must
   * never show, more running tasks than the list can hold, and a row the
   * viewer cannot open (`canViewDetail: false`: an admin with no role in the
   * task, a project leader who is only an annotator in it).
   */
  var roleLists = {
    admin: [
      {
        exampleTaskId: 'T001',
        updatedAt: '2026-12-22T18:40:00',
        leader: text('王小明', 'Wang Xiaoming'),
        reviewers: 2,
        annotators: 8,
        progress: 0,
        runType: 'official_run',
        status: 'draft',
        canViewDetail: true,
      },
      {
        exampleTaskId: 'T011',
        updatedAt: '2026-12-22T17:10:00',
        leader: text('李安琪', 'Li Anqi'),
        reviewers: 3,
        annotators: 12,
        progress: 100,
        runType: 'dry_run',
        status: 'completed',
        canViewDetail: true,
      },
      {
        exampleTaskId: 'T002',
        updatedAt: '2026-12-22T16:20:00',
        leader: text('王小明', 'Wang Xiaoming'),
        reviewers: 2,
        annotators: 8,
        progress: 89,
        runType: 'dry_run',
        status: 'waiting_iaa_confirmation',
        canViewDetail: true,
      },
      {
        exampleTaskId: 'T005',
        updatedAt: '2026-12-22T09:05:00',
        leader: text('林雅婷', 'Lin Yating'),
        reviewers: 3,
        annotators: 6,
        progress: 42.5,
        runType: 'official_run',
        status: 'official_run_in_progress',
        /* The signed-in admin holds no task role here: the row stays, and
           opening it answers 「無權限檢視任務詳情」 (S104). */
        canViewDetail: false,
      },
      {
        exampleTaskId: 'T010',
        updatedAt: '2026-12-21T15:30:00',
        leader: text('陳志豪', 'Chen Zhihao'),
        reviewers: 2,
        annotators: 5,
        progress: 53.3,
        runType: 'official_run',
        status: 'official_run_in_progress',
        canViewDetail: true,
      },
      {
        exampleTaskId: 'T003',
        updatedAt: '2026-12-20T11:00:00',
        leader: text('黃建宏', 'Huang Jianhong'),
        reviewers: 2,
        annotators: 8,
        progress: 18,
        runType: 'official_run',
        status: 'official_run_in_progress',
        canViewDetail: true,
      },
      {
        exampleTaskId: 'T007',
        updatedAt: '2026-12-19T14:45:00',
        leader: text('林雅婷', 'Lin Yating'),
        reviewers: 2,
        annotators: 6,
        progress: 64,
        runType: 'official_run',
        status: 'official_run_in_progress',
        canViewDetail: true,
      },
      /* The two oldest running tasks fall outside the five-row cap (S101). */
      {
        exampleTaskId: 'T008',
        updatedAt: '2026-12-18T10:20:00',
        leader: text('李安琪', 'Li Anqi'),
        reviewers: 2,
        annotators: 4,
        progress: 45,
        runType: 'official_run',
        status: 'official_run_in_progress',
        canViewDetail: true,
      },
      {
        exampleTaskId: 'T009',
        updatedAt: '2026-12-17T08:00:00',
        leader: text('陳志豪', 'Chen Zhihao'),
        reviewers: 2,
        annotators: 3,
        progress: 37,
        runType: 'dry_run',
        status: 'dry_run_in_progress',
        canViewDetail: true,
      },
    ],
    /* The signed-in project leader's own tasks only (S100), so no leader
       name in the summary. T009 is one where they are just an annotator. */
    projectLeader: [
      {
        exampleTaskId: 'T004',
        updatedAt: '2026-12-22T19:00:00',
        reviewers: 2,
        annotators: 5,
        progress: 0,
        runType: 'official_run',
        status: 'draft',
        canViewDetail: true,
      },
      {
        exampleTaskId: 'T013',
        updatedAt: '2026-12-22T15:00:00',
        reviewers: 2,
        annotators: 6,
        progress: 100,
        runType: 'dry_run',
        status: 'completed',
        canViewDetail: true,
      },
      {
        exampleTaskId: 'T003',
        updatedAt: '2026-12-22T12:30:00',
        reviewers: 2,
        annotators: 8,
        progress: 18,
        /* Matches T003's annotator/reviewer work items in
           LabelSuiteAssignmentSeeds (dashboard.assignments.js), which are
           both official_run -- was 'dry_run' and contradicted task-list.html
           /task-detail.html's official_run_in_progress status (issue singyichen/label-suite#194). */
        runType: 'official_run',
        status: 'official_run_in_progress',
        canViewDetail: true,
      },
      {
        exampleTaskId: 'T009',
        updatedAt: '2026-12-22T10:15:00',
        reviewers: 2,
        annotators: 3,
        progress: 37,
        runType: 'dry_run',
        status: 'dry_run_in_progress',
        /* Only an annotator in this task: the row stays, and opening it
           answers 「無權限檢視任務詳情」 (S106). */
        canViewDetail: false,
      },
      {
        exampleTaskId: 'T007',
        updatedAt: '2026-12-21T16:40:00',
        reviewers: 2,
        annotators: 6,
        progress: 64,
        runType: 'official_run',
        status: 'official_run_in_progress',
        canViewDetail: true,
      },
      {
        exampleTaskId: 'T010',
        updatedAt: '2026-12-20T09:50:00',
        reviewers: 2,
        annotators: 5,
        progress: 53.3,
        runType: 'official_run',
        status: 'official_run_in_progress',
        canViewDetail: true,
      },
      {
        exampleTaskId: 'T002',
        updatedAt: '2026-12-19T13:10:00',
        reviewers: 2,
        annotators: 8,
        progress: 89,
        runType: 'dry_run',
        status: 'waiting_iaa_confirmation',
        canViewDetail: true,
      },
      {
        exampleTaskId: 'T008',
        updatedAt: '2026-12-18T10:20:00',
        reviewers: 2,
        annotators: 4,
        progress: 45,
        runType: 'official_run',
        status: 'official_run_in_progress',
        canViewDetail: true,
      },
    ],
  };

  dashboard.data = {
    outputTypes: outputTypes,
    tasks: tasks,
    roleLists: roleLists,
  };
  global.LabelSuiteDashboard = dashboard;
}(window));
