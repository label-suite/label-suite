(function (global) {
  'use strict';

  function text(zh, en) {
    return { zh: zh, en: en };
  }

  /* Annotator work items only: a reviewer's summary and progress are
     derived at render time, so its seed carries neither (reviewWorkItem).
     Which sample Quick Continue opens is derived too (dashboard.js
     latestUnfinishedSampleId), so no sample id is seeded either. */
  function workItem(detailZh, detailEn, progress, runType, status) {
    return {
      detail: text(detailZh, detailEn),
      progress: progress,
      runType: runType,
      status: status,
    };
  }

  /* issue singyichen/label-suite#501: a reviewer work item declares only what cannot be derived --
     which run it belongs to, its status badge, and which reviewer identity
     enters the workspace. The summary line and the progress
     bar come from the live review-unit state at render time (dashboard.js
     deriveReviewerEntry / annotation-list.html, both over
     computeReviewSummary), and `iaa` is filled in below.

     These seeds used to hand-write the summary too. On T014-T017 that text
     merely duplicated what the formula produced; on T001-T013 it matched
     nothing at all -- '待審 7 個審核單位 · 任務覆蓋率 34%' sat above fifteen
     unit rows that were all 待審. A second, unbound source of truth for
     numbers a formula already owns can only drift. */
  function reviewWorkItem(runType, status, reviewerId) {
    return {
      runType: runType,
      status: status,
      reviewerId: reviewerId || '',
    };
  }

  /* The IAA at the end of a reviewer's summary (規格 04-01 §每個數字都要寫出計數主體與分母 第 49 條、02-01 第 13 條):
   * the latest computed round of the current trial cycle, read from the same
   * trialRounds, thresholds and counting as task-detail.html getRoundAgreement().
   *
   *   number            -- the task has one output type: its agreement
   *   { passed, total } -- several output types: how many of those with a
   *                        threshold reached it
   *   null              -- no computed round yet, or no value came out
   *   undefined         -- no output type of the task has this measure */
  function demoIaaValue(taskId, status) {
    var registry = global.OUTPUT_TYPE_IAA_REGISTRY;
    var task = (global.LabelSuiteTaskListData.tasks || []).filter(function (item) { return item.id === taskId; })[0];
    var detail = global.LabelSuiteTaskDetailData.profiles[taskId];
    if (!task || !detail) return undefined;
    var measured = task.outputTypes.filter(function (type) { return registry[type] && !registry[type].notApplicable; });
    if (!measured.length) return undefined;

    var cycle = Number(detail.trialCycle) || 1;
    var rounds = (detail.trialRounds || []).filter(function (round) { return (Number(round.cycle) || 1) === cycle; });
    /* The last round of the cycle is still running while the task is on trial. */
    if (status === 'dry_run_in_progress') rounds = rounds.slice(0, -1);
    rounds = rounds.filter(function (round) { return (round.iaaComputationStatus || 'done') === 'done'; });
    var latest = rounds[rounds.length - 1];
    if (!latest) return null;

    var overrides = detail.targetAgreementOverrides || {};
    var outputs = (latest.outputs || task.outputTypes.map(function (type) {
      return { type: type, agreement: latest.agreement };
    })).filter(function (out) { return measured.indexOf(out.type) !== -1; });
    if (task.outputTypes.length === 1) return Number.isFinite(outputs[0].agreement) ? outputs[0].agreement : null;
    var withTarget = outputs.map(function (out) {
      var target = out.target !== undefined ? out.target
        : Number.isFinite(overrides[out.type]) ? overrides[out.type] : registry[out.type].defaultThreshold;
      return { agreement: out.agreement, target: target };
    }).filter(function (out) { return Number.isFinite(out.target); });
    if (!withTarget.length) return undefined;
    return {
      passed: withTarget.filter(function (out) { return Number.isFinite(out.agreement) && out.agreement >= out.target; }).length,
      total: withTarget.length,
    };
  }

  /*
   * exampleTaskId is the real task id from task-list.data.js /
   * task-detail.data.js. Navigation always references that id directly
   * instead of duplicating output-type metadata here; each output-type
   * label/badge is resolved from the shared seeds at render time.
   * annotationTaskType is the independent legacy routing compatibility
   * field required by spec 012 FR-010B1/FR-011B1 (issue singyichen/label-suite#311). It is an
   * explicit per-task seed, never derived from the task outputs, and does
   * not redefine the output-type contract.
   */
  var assignments = [
    {
      exampleTaskId: 'T001',
      annotationTaskType: 'single_sentence_classification',
      annotator: workItem(
        '完成率 34.0% · 今日完成 21 筆 · 平均速度 3.1 分/筆',
        'Completion 34.0% · 21 done today · Avg speed 3.1 min/item',
        34,
        'official_run',
        'official_run_in_progress'
      ),
      reviewer: reviewWorkItem('official_run', 'official_run_in_progress', ''),
    },
    {
      exampleTaskId: 'T002',
      annotationTaskType: 'single_sentence_classification',
      annotator: workItem(
        '完成率 48.0% · 今日完成 17 筆 · 平均速度 3.6 分/筆',
        'Completion 48.0% · 17 done today · Avg speed 3.6 min/item',
        48,
        'dry_run',
        'dry_run_in_progress'
      ),
      reviewer: reviewWorkItem('dry_run', 'dry_run_in_progress', ''),
    },
    {
      exampleTaskId: 'T003',
      annotationTaskType: 'single_sentence_classification',
      annotator: workItem(
        '完成率 18.0% · 今日完成 53 筆 · 平均速度 3.0 分/筆',
        'Completion 18.0% · 53 done today · Avg speed 3.0 min/item',
        18,
        'official_run',
        'official_run_in_progress'
      ),
      reviewer: reviewWorkItem('official_run', 'official_run_in_progress', ''),
    },
    {
      exampleTaskId: 'T004',
      annotationTaskType: 'single_sentence_va_scoring',
      annotator: workItem(
        '完成率 61.0% · 今日完成 29 筆 · 平均速度 2.9 分/筆',
        'Completion 61.0% · 29 done today · Avg speed 2.9 min/item',
        61,
        'dry_run',
        'dry_run_in_progress'
      ),
      reviewer: reviewWorkItem('dry_run', 'dry_run_in_progress', ''),
    },
    {
      exampleTaskId: 'T005',
      annotationTaskType: 'single_sentence_va_scoring',
      annotator: workItem(
        '完成率 76.0% · 今日完成 18 筆 · 平均速度 4.2 分/筆',
        'Completion 76.0% · 18 done today · Avg speed 4.2 min/item',
        76,
        'dry_run',
        'dry_run_in_progress'
      ),
      reviewer: reviewWorkItem('dry_run', 'dry_run_in_progress', ''),
    },
    {
      exampleTaskId: 'T006',
      annotationTaskType: 'sequence_labeling',
      annotator: workItem(
        '完成率 71.0% · 今日完成 12 筆 · 平均速度 2.5 分/筆',
        'Completion 71.0% · 12 done today · Avg speed 2.5 min/item',
        71,
        'official_run',
        'official_run_in_progress'
      ),
      reviewer: reviewWorkItem('official_run', 'official_run_in_progress', ''),
    },
    {
      exampleTaskId: 'T007',
      annotationTaskType: 'sequence_labeling',
      annotator: workItem(
        '完成率 64.0% · 今日完成 31 筆 · 平均速度 2.8 分/筆',
        'Completion 64.0% · 31 done today · Avg speed 2.8 min/item',
        64,
        'official_run',
        'official_run_in_progress'
      ),
      reviewer: reviewWorkItem('official_run', 'official_run_in_progress', ''),
    },
    {
      exampleTaskId: 'T008',
      annotationTaskType: 'relation_extraction',
      annotator: workItem(
        '完成率 45.0% · 今日完成 16 筆 · 平均速度 4.8 分/筆',
        'Completion 45.0% · 16 done today · Avg speed 4.8 min/item',
        45,
        'official_run',
        'official_run_in_progress'
      ),
      reviewer: reviewWorkItem('official_run', 'official_run_in_progress', ''),
    },
    {
      exampleTaskId: 'T009',
      annotationTaskType: 'single_sentence_classification',
      annotator: workItem(
        '完成率 37.0% · 今日完成 9 筆 · 平均速度 5.4 分/筆',
        'Completion 37.0% · 9 done today · Avg speed 5.4 min/item',
        37,
        'dry_run',
        'dry_run_in_progress'
      ),
      reviewer: reviewWorkItem('dry_run', 'dry_run_in_progress', ''),
    },
    {
      exampleTaskId: 'T010',
      annotationTaskType: 'relation_extraction',
      annotator: workItem(
        '完成率 53.0% · 今日完成 14 筆 · 平均速度 5.1 分/筆',
        'Completion 53.0% · 14 done today · Avg speed 5.1 min/item',
        53,
        'official_run',
        'official_run_in_progress'
      ),
      reviewer: reviewWorkItem('official_run', 'official_run_in_progress', ''),
    },
    {
      exampleTaskId: 'T011',
      annotationTaskType: 'sentence_pairs',
      annotator: workItem(
        '完成率 82.0% · 今日完成 25 筆 · 平均速度 3.4 分/筆',
        'Completion 82.0% · 25 done today · Avg speed 3.4 min/item',
        82,
        'dry_run',
        'dry_run_in_progress'
      ),
      reviewer: reviewWorkItem('dry_run', 'dry_run_in_progress', ''),
    },
    {
      exampleTaskId: 'T012',
      annotationTaskType: 'sentence_pairs',
      annotator: workItem(
        '完成率 29.0% · 今日完成 8 筆 · 平均速度 5.8 分/筆',
        'Completion 29.0% · 8 done today · Avg speed 5.8 min/item',
        29,
        'official_run',
        'official_run_in_progress'
      ),
      reviewer: reviewWorkItem('official_run', 'official_run_in_progress', ''),
    },
    {
      exampleTaskId: 'T013',
      annotationTaskType: 'relation_extraction',
      annotator: workItem(
        '完成率 58.0% · 今日完成 13 筆 · 平均速度 5.0 分/筆',
        'Completion 58.0% · 13 done today · Avg speed 5.0 min/item',
        58,
        'official_run',
        'official_run_in_progress'
      ),
      reviewer: reviewWorkItem('official_run', 'official_run_in_progress', ''),
    },
    /* T014-T016: review-flow demo tasks (issue singyichen/label-suite#302). Numbers follow the
       seeded review-state matrix staged at boot by
       annotation-workspace.data.js: pending counts are the review units
       still 待審 (T014=6 of 15, T015=1 of 4, T016=0 of 5)
       and 任務覆蓋 counts the units past 待審 over the review-unit total
       — a coverage count, not a completion count, because a unit past MY
       review is not necessarily finalized (issue singyichen/label-suite#310): T016 sits at
       5 / 5 coverage with 3 units still unresolved, so its summary swaps
       the vacuous 待審 0 for the 爭議中 breakdown (issue singyichen/label-suite#627 item 7
       removed the 未達定稿門檻 clause: under the single-owner relay model
       that count is an identity with 待審 + 爭議中). Every seeded summary here names its subject and its
       denominator unit (issue singyichen/label-suite#452). reviewer_chen
       is T014's and T015's only can_arbitrate reviewer (FR-060), so
       reviewAssignmentRoster() reserves them out of every new assignment on
       those two tasks -- entering as chen would hide every pending and
       finalized unit behind the one dispute chen may arbitrate (issue
       singyichen/label-suite#1003). T014 and T015 instead enter as an ordinary reviewer who
       actually holds that task's assignments, so the demo can walk 待審 ->
       審核 -> 定稿 on the main line. T016 keeps reviewer_chen to demo the
       arbitration and final-exception path. */
    {
      exampleTaskId: 'T014',
      annotationTaskType: 'single_sentence_classification',
      annotator: workItem(
        '完成率 100.0% · 今日完成 15 筆 · 平均速度 2.4 分/筆',
        'Completion 100.0% · 15 done today · Avg speed 2.4 min/item',
        100,
        'dry_run',
        'dry_run_in_progress'
      ),
      reviewer: reviewWorkItem('dry_run', 'dry_run_in_progress', 'reviewer_li'),
    },
    {
      exampleTaskId: 'T015',
      annotationTaskType: 'single_sentence_classification',
      annotator: workItem(
        '完成率 80.0% · 今日完成 4 筆 · 平均速度 2.7 分/筆',
        'Completion 80.0% · 4 done today · Avg speed 2.7 min/item',
        80,
        'official_run',
        'official_run_in_progress'
      ),
      reviewer: reviewWorkItem(
        'official_run', 'official_run_in_progress', 'reviewer_wang'
      ),
    },
    {
      exampleTaskId: 'T016',
      annotationTaskType: 'single_sentence_classification',
      annotator: workItem(
        '完成率 100.0% · 今日完成 15 筆 · 平均速度 2.9 分/筆',
        'Completion 100.0% · 15 done today · Avg speed 2.9 min/item',
        100,
        'official_run',
        'official_run_in_progress'
      ),
      reviewer: reviewWorkItem(
        'official_run', 'official_run_in_progress', 'reviewer_chen'
      ),
    },
  ];

  /* PROTOTYPE-ONLY（#1480）：`sim_iaa_summary` 把有三種輸出類型的 T013 換成試標中，儀表板與標記清單都認。
     `several` 是 R1 算完、兩種達標，R2 還在進行；`new_cycle` 是退回草稿後的新一輪，還沒有算完的回合（04-01-S229）。 */
  (function applyDemoRounds() {
    var demo = new URLSearchParams(global.location.search).get('sim_iaa_summary');
    if (demo !== 'several' && demo !== 'new_cycle') return;
    var newCycle = demo === 'new_cycle';
    var detail = global.LabelSuiteTaskDetailData.profiles.T013;
    detail.trialCycle = newCycle ? 2 : 1;
    detail.trialRounds = [
      { cycle: 1, round: 1, iaaComputationStatus: 'done', outputs: [
        { type: 'entity_recognition', agreement: 0.86 },
        { type: 'relation_identification', agreement: 0.78 },
        { type: 'multi_dim', agreement: 0.71 },
      ] },
      newCycle ? { cycle: 2, round: 1 } : { cycle: 1, round: 2 },
    ];
    detail.materializedRuns = { dry_run: { round: newCycle ? 1 : 2, total: detail.datasetRecords.length } };
    assignments.forEach(function (assignment) {
      if (assignment.exampleTaskId !== 'T013') return;
      [assignment.annotator, assignment.reviewer].forEach(function (work) {
        work.runType = 'dry_run';
        work.status = 'dry_run_in_progress';
      });
    });
  })();

  /* issue singyichen/label-suite#501: the reviewer seeds' one derived field, applied here rather
     than passed into reviewWorkItem() so the rule is stated once instead of
     repeating each task's own id seventeen times. Read at load time, like
     every other seed on this page. */
  assignments.forEach(function (assignment) {
    assignment.reviewer.iaa = demoIaaValue(assignment.exampleTaskId, assignment.reviewer.status);
  });

  /* Shared export: annotation-list.html reads the same seeds so its task
     info card and the dashboard row agree (spec 015 FR-007C/FR-007D). For a
     reviewer that agreement now rests on both pages running the same
     formula over the same review-unit state rather than on both reading one
     hand-written string; what the seed still supplies is the `iaa` value
     that formula takes as an argument. Published before the dashboard guard
     so pages without LabelSuiteDashboard can still consume it. */
  global.LabelSuiteAssignmentSeeds = assignments;

  var dashboard = global.LabelSuiteDashboard;
  if (!dashboard || !dashboard.data || !dashboard.data.roleLists) return;

  function createRoleEntry(assignment, role) {
    var work = assignment[role];
    return {
      exampleTaskId: assignment.exampleTaskId,
      annotationTaskType: assignment.annotationTaskType,
      detail: work.detail,
      progress: work.progress,
      runType: work.runType,
      status: work.status,
      reviewerId: work.reviewerId,
      iaa: work.iaa,
    };
  }

  dashboard.data.roleLists.annotator = assignments.map(function (assignment) {
    return createRoleEntry(assignment, 'annotator');
  });
  dashboard.data.roleLists.reviewer = assignments.map(function (assignment) {
    return createRoleEntry(assignment, 'reviewer');
  });
}(window));
