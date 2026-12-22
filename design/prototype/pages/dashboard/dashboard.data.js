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
   * `updatedAt` is the task's own last update, so every list that shows the
   * task orders it the same way (only the tasks the admin and project-leader
   * lists use carry one).
   * These records are safe list summaries derived from
   * docs/product/example-data. They are illustrative data, not a
   * task whitelist or an output-composition limit.
   */
  var tasks = [
    {
      id: 'T001',
      updatedAt: '2026-12-22T18:40:00',
      nameZh: '醫療文本情感分類',
      nameEn: 'Medical Text Sentiment Classification',
      sourceFile: 'single-label.json',
      outputTypes: ['single_label'],
    },
    {
      id: 'T002',
      updatedAt: '2026-12-22T16:20:00',
      nameZh: '癌症歷程情緒多標籤分類',
      nameEn: 'Cancer Journey Emotion Multi-label Classification',
      sourceFile: 'multi-label.json',
      outputTypes: ['multi_label'],
    },
    {
      id: 'T003',
      updatedAt: '2026-12-20T11:00:00',
      nameZh: '病患情緒與照護情境階層分類',
      nameEn: 'Patient Emotion and Care Context Hierarchical Classification',
      sourceFile: 'multi-label-hierarchical.json',
      outputTypes: ['multi_label'],
    },
    {
      id: 'T004',
      updatedAt: '2026-12-22T19:00:00',
      nameZh: '醫療文本可讀性評分',
      nameEn: 'Medical Text Readability Scoring',
      sourceFile: 'single-dim.json',
      outputTypes: ['single_dim'],
    },
    {
      id: 'T005',
      updatedAt: '2026-12-22T09:05:00',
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
      updatedAt: '2026-12-19T14:45:00',
      nameZh: '產品評論觀點實體辨識',
      nameEn: 'Product Review Opinion Entity Recognition',
      sourceFile: 'entity-recognition.json',
      outputTypes: ['entity_recognition'],
    },
    {
      id: 'T008',
      updatedAt: '2026-12-18T10:20:00',
      nameZh: '醫療文本關係辨識',
      nameEn: 'Medical Relation Identification',
      sourceFile: 'relation-identification.json',
      outputTypes: ['relation_identification'],
    },
    {
      id: 'T009',
      updatedAt: '2026-12-21T17:00:00',
      nameZh: '醫療文本摘要',
      nameEn: 'Medical Text Summarization',
      sourceFile: 'free-text.json',
      outputTypes: ['free_text'],
    },
    {
      id: 'T010',
      updatedAt: '2026-12-21T15:30:00',
      nameZh: '醫療實體與關係辨識',
      nameEn: 'Medical Entity and Relation Recognition',
      sourceFile: 'medical-ner-re.json',
      outputTypes: ['entity_recognition', 'relation_identification'],
    },
    {
      id: 'T011',
      updatedAt: '2026-12-22T17:10:00',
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
      updatedAt: '2026-12-22T15:00:00',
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
    /* T018-T019: waiting-IAA demo tasks of the task list; their update time
       comes from that catalog too, below. */
    {
      id: 'T018',
      outputTypes: ['single_label'],
    },
    {
      id: 'T019',
      outputTypes: [
        'single_label',
        'entity_recognition',
        'relation_identification',
        'sequence_tagging',
      ],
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
    if (!task.updatedAt) task.updatedAt = catalogTask.updatedAt;
  });

  /*
   * Admin and project-leader rows (spec 02-01 §瀏覽與排序任務列 items 19-23).
   * Each seed declares only what the page cannot derive: the summary line is
   * built from leader / reviewers / annotators / progress at render time, and
   * which rows appear (running states only, newest task `updatedAt` first, at
   * most five) is decided by renderTaskList, not by the order written here.
   * The seeds deliberately include a draft and a completed task that must
   * never show, more running tasks than the list can hold, and a row the
   * viewer cannot open (`taskRole`: the role the signed-in person holds in the
   * task; only a project leader or a reviewer may open its detail, so an
   * admin with no role or a project leader who is only an annotator cannot).
   */
  var roleLists = {
    admin: [
      {
        exampleTaskId: 'T001',
        leader: text('王小明', 'Wang Xiaoming'),
        reviewers: 2,
        annotators: 8,
        progress: 0,
        runType: 'official_run',
        status: 'draft',
        taskRole: 'project_leader',
      },
      {
        exampleTaskId: 'T011',
        leader: text('李安琪', 'Li Anqi'),
        reviewers: 3,
        annotators: 12,
        progress: 100,
        runType: 'dry_run',
        status: 'completed',
        taskRole: 'project_leader',
      },
      {
        exampleTaskId: 'T002',
        leader: text('王小明', 'Wang Xiaoming'),
        reviewers: 2,
        annotators: 8,
        progress: 89,
        runType: 'dry_run',
        status: 'waiting_iaa_confirmation',
        taskRole: 'reviewer',
      },
      {
        exampleTaskId: 'T005',
        leader: text('林雅婷', 'Lin Yating'),
        reviewers: 3,
        annotators: 6,
        progress: 42.5,
        runType: 'official_run',
        status: 'official_run_in_progress',
        /* The signed-in admin holds no task role here: the row stays, and
           opening it answers 「無權限檢視任務詳情」 (S104). */
        taskRole: null,
      },
      {
        exampleTaskId: 'T010',
        leader: text('陳志豪', 'Chen Zhihao'),
        reviewers: 2,
        annotators: 5,
        progress: 53.3,
        runType: 'official_run',
        status: 'official_run_in_progress',
        taskRole: 'project_leader',
      },
      {
        exampleTaskId: 'T003',
        leader: text('黃建宏', 'Huang Jianhong'),
        reviewers: 2,
        annotators: 8,
        progress: 18,
        runType: 'official_run',
        status: 'official_run_in_progress',
        taskRole: 'project_leader',
      },
      {
        exampleTaskId: 'T007',
        leader: text('林雅婷', 'Lin Yating'),
        reviewers: 2,
        annotators: 6,
        progress: 64,
        runType: 'official_run',
        status: 'official_run_in_progress',
        taskRole: 'reviewer',
      },
      /* The two oldest running tasks fall outside the five-row cap (S101). */
      {
        exampleTaskId: 'T008',
        leader: text('李安琪', 'Li Anqi'),
        reviewers: 2,
        annotators: 4,
        progress: 45,
        runType: 'official_run',
        status: 'official_run_in_progress',
        taskRole: 'annotator',
      },
      {
        exampleTaskId: 'T009',
        leader: text('陳志豪', 'Chen Zhihao'),
        reviewers: 2,
        annotators: 3,
        progress: 37,
        runType: 'dry_run',
        status: 'dry_run_in_progress',
        taskRole: 'annotator',
      },
      /* The two waiting-IAA demo tasks of the task list keep that list's own
         update times, which are older than every task above, so they sit
         outside the five-row cap. */
      {
        exampleTaskId: 'T019',
        leader: text('黃建宏', 'Huang Jianhong'),
        reviewers: 2,
        annotators: 4,
        progress: 100,
        runType: 'dry_run',
        status: 'waiting_iaa_confirmation',
        taskRole: 'reviewer',
      },
      {
        exampleTaskId: 'T018',
        leader: text('李安琪', 'Li Anqi'),
        reviewers: 2,
        annotators: 3,
        progress: 100,
        runType: 'dry_run',
        status: 'waiting_iaa_confirmation',
        taskRole: null,
      },
    ],
    /* The signed-in project leader's own tasks only (S100), so no leader
       name in the summary. T009 is one where they are just an annotator. */
    projectLeader: [
      {
        exampleTaskId: 'T004',
        reviewers: 2,
        annotators: 5,
        progress: 0,
        runType: 'official_run',
        status: 'draft',
        taskRole: 'project_leader',
      },
      {
        exampleTaskId: 'T013',
        reviewers: 2,
        annotators: 6,
        progress: 100,
        runType: 'dry_run',
        status: 'completed',
        taskRole: 'project_leader',
      },
      {
        exampleTaskId: 'T003',
        reviewers: 2,
        annotators: 8,
        progress: 18,
        /* Matches T003's annotator/reviewer work items in
           LabelSuiteAssignmentSeeds (dashboard.assignments.js), which are
           both official_run -- was 'dry_run' and contradicted task-list.html
           /task-detail.html's official_run_in_progress status (issue singyichen/label-suite#194). */
        runType: 'official_run',
        status: 'official_run_in_progress',
        taskRole: 'project_leader',
      },
      {
        exampleTaskId: 'T009',
        reviewers: 2,
        annotators: 3,
        progress: 37,
        runType: 'dry_run',
        status: 'dry_run_in_progress',
        /* Only an annotator in this task: the row stays, and opening it
           answers 「無權限檢視任務詳情」 (S106). */
        taskRole: 'annotator',
      },
      {
        exampleTaskId: 'T007',
        reviewers: 2,
        annotators: 6,
        progress: 64,
        runType: 'official_run',
        status: 'official_run_in_progress',
        taskRole: 'project_leader',
      },
      {
        exampleTaskId: 'T010',
        reviewers: 2,
        annotators: 5,
        progress: 53.3,
        runType: 'official_run',
        status: 'official_run_in_progress',
        taskRole: 'project_leader',
      },
      {
        exampleTaskId: 'T002',
        reviewers: 2,
        annotators: 8,
        progress: 89,
        runType: 'dry_run',
        status: 'waiting_iaa_confirmation',
        taskRole: 'project_leader',
      },
      {
        exampleTaskId: 'T008',
        reviewers: 2,
        annotators: 4,
        progress: 45,
        runType: 'official_run',
        status: 'official_run_in_progress',
        taskRole: 'project_leader',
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
