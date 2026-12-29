/* annotation-workspace.data.js
 * Pure data helpers for the Annotation Workspace host page (spec 015
 * v2.0.0): TaskProfile resolution (task-list summary + task-detail
 * profile), Data Fairness row sanitization, and localStorage-backed
 * submission tracking. No DOM access -- this file only reads/writes
 * window.LabelSuiteTaskListData / window.LabelSuiteTaskDetailData /
 * window.localStorage and exposes window.LabelSuiteAnnotationWorkspaceData.
 *
 * Depends on (loaded before this file): task-list.data.js, task-detail.data.js.
 */
(function (global) {
  'use strict';

  var OUTPUT_ROLE = 'output';
  /* Each submission bucket lives under its own localStorage key
   * (`labelsuite.wsSubmissions.<bucketKey>`), NOT one shared blob (issue
   * singyichen/label-suite#283): a write committed by another page is invisible to a page whose
   * synchronous save block is already running (cross-process localStorage
   * propagation waits for the reader's event loop), so shared-blob writers
   * clobbered each other's buckets. Distinct keys make concurrent writers
   * to different buckets non-overlapping by construction. Caveat: writes to
   * the SAME bucket still race (e.g. a reviewer reject targets the
   * annotator's bucket while that annotator saves another sample) -- the
   * prototype accepts last-write-wins there; the real conflict policy is
   * the backend's (spec 015 CONFLICT_RESOLUTION_POLICY). The bare legacy
   * whole-blob key is fanned out once at boot by
   * migrateLegacySubmissionStore(). */
  var SUBMISSION_KEY_PREFIX = 'labelsuite.wsSubmissions.';
  /* Mirrors task-detail.html's own DRY_RUN_PROGRESS_KEY constant (that page
     owns the read side / status flip; this file owns the write side). */
  var DRY_RUN_PROGRESS_KEY = 'labelsuite.prototypeDryRunProgress';

  function findTaskListEntry(taskId) {
    var list = (global.LabelSuiteTaskListData && global.LabelSuiteTaskListData.tasks) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === taskId) return list[i];
    }
    return null;
  }

  function findTaskDetailProfile(taskId) {
    var profiles = (global.LabelSuiteTaskDetailData && global.LabelSuiteTaskDetailData.profiles) || {};
    return profiles[taskId] || null;
  }

  /* Resolve a full TaskProfile by task_id: merges the task-list summary
   * (display name) with the task-detail profile (outputs[], fieldRoleMap,
   * datasetRecords). Returns null when task_id doesn't exist in either
   * seed, so the host can redirect to the annotation list instead of
   * rendering a blank workspace (spec 015 v2.0.0 FR-004). */
  function resolveTaskProfile(taskId) {
    var listEntry = findTaskListEntry(taskId);
    var detail = findTaskDetailProfile(taskId);
    if (!listEntry || !detail) return null;
    return {
      id: taskId,
      nameZh: listEntry.nameZh,
      nameEn: listEntry.nameEn,
      outputs: detail.outputs || [],
      fieldRoleMap: detail.fieldRoleMap || {},
      dialogueFields: detail.dialogue_fields ?? null,
      prefillFields: detail.prefill_fields ?? null,
      listTitleField: detail.list_title_field ?? null,
      datasetRecords: detail.datasetRecords || [],
      datasetFileName: detail.datasetFileName || '',
      taskInputTypes: detail.taskInputTypes || ['single_item'],
      itemPairLabels: detail.itemPairLabels || null,
      guidelineFiles: detail.guidelineFiles || [],
      /* issue singyichen/label-suite#184: task-detail overview's "開始標記前強制顯示" toggle
         (task-detail.panels/overview.html #editForceGuidelineToggle) --
         gates the workspace's first-visit guideline modal. Defaults to
         false so tasks that never set it keep today's no-gate behavior. */
      forceShowGuideline: detail.forceShowGuideline || false,
      materializedRuns: detail.materializedRuns || null,
    };
  }

  /* Data Fairness (constitution NON-NEGOTIABLE, FR-024M-1): before a
   * dataset record is assigned to the engine's state.datasetRawFirstRow
   * for annotator-facing rendering, keep ONLY fields explicitly mapped to
   * a non-output role in field_role_map. Unmapped fields are dropped too
   * (not just output-role ones) so engine readers that fall back to literal
   * keys can never pick up an unmapped answer column. Mapped output-role fields are
   * re-added by buildAnnotatorRecord (config.js) as creator-designated
   * annotator-visible preannotation per 013 FR-003g-5. Reviewer mode
   * reads the raw record separately for diff/comparison. */
  function sanitizeRecordForAnnotator(record, fieldRoleMap) {
    var sanitized = {};
    Object.keys(record || {}).forEach(function (key) {
      var role = fieldRoleMap ? fieldRoleMap[key] : undefined;
      if (!role || role === OUTPUT_ROLE) return;
      sanitized[key] = record[key];
    });
    return sanitized;
  }

  /*
   * Dataset record id-field names vary across seed profiles (id / ID /
   * article_id / ...). Resolve generically instead of assuming `record.id`
   * (mirrors annotation-list.html's own getRecordId).
   */
  function recordIdField(record) {
    return ['id', 'ID'].concat(Object.keys(record || {}).filter(function (key) {
      return /_id$/i.test(key);
    })).filter(function (key) {
      return record && record[key] !== undefined && record[key] !== null;
    })[0];
  }

  function getRecordId(record, index) {
    var key = recordIdField(record);
    return key ? String(record[key]) : String(index);
  }

  /* The id as a person may read it: '' when the record has none, or when that
     field is an answer or protected (規格 05-03 §誰讀得到什麼). getRecordId()
     stays the internal key; its index fallback is a source-file position. */
  function getRecordDisplayId(record, fieldRoleMap, protectedFields) {
    var key = recordIdField(record);
    if (!key || (fieldRoleMap || {})[key] === 'output' || isProtectedField(key, protectedFields)) return '';
    return String(record[key]);
  }

  /* FR-106 (issue singyichen/label-suite#1339): the single sample-summary helper shared by the
     workspace left rail and annotation-list. Never reads an output-role field
     (Data Fairness); never emits "[object Object]"; does not truncate. */
  /* The text of one object-array element, read only from the sub-field the task's
     dialogue_fields.text names (singyichen/label-suite#1358); no such field -> undefined (no guessing). */
  function objectTextField(obj, dialogueFields) {
    var key = dialogueFields && dialogueFields.text;
    if (!key || obj === null || typeof obj !== 'object' || Array.isArray(obj)) return undefined;
    return typeof obj[key] === 'string' ? obj[key] : undefined;
  }

  function valueToSummaryText(value, lang, dialogueFields) {
    if (value === undefined || value === null || value === '') return '';
    if (Array.isArray(value)) {
      if (value.length === 0) return '';
      if (value.every(function (el) { return objectTextField(el, dialogueFields) !== undefined; })) {
        return objectTextField(value[0], dialogueFields);
      }
      return lang === 'en' ? value.length + ' items' : value.length + ' 筆資料';
    }
    if (typeof value === 'object') {
      var k = Object.keys(value).length;
      if (k === 0) return '';
      return lang === 'en' ? k + ' fields' : k + ' 個欄位';
    }
    return String(value);
  }

  function isDialogueThread(value, dialogueFields) {
    return Array.isArray(value) && value.length > 0 && value.every(function (el) {
      return objectTextField(el, dialogueFields) !== undefined;
    });
  }

  function isProtectedField(field, protectedFields) {
    return Array.isArray(protectedFields) && protectedFields.indexOf(field) !== -1;
  }

  /* The one field-selection pass behind both the summary text and its tags:
     returns the chosen input-side field value and its summary text. */
  function pickSummarySource(record, fieldRoleMap, listTitleField, lang, dialogueFields, protectedFields) {
    var roles = fieldRoleMap || {};
    var explicitOk = listTitleField != null && !isProtectedField(listTitleField, protectedFields) && (
      roles[listTitleField] === 'input' || roles[listTitleField] === 'evidence' ||
      (listTitleField === 'id' && roles.id !== 'output')
    );
    var value = explicitOk ? record[listTitleField] : undefined;
    var text = explicitOk ? valueToSummaryText(value, lang, dialogueFields) : '';
    if (!text) {
      Object.keys(roles).some(function (key) {
        if (roles[key] !== 'input' || isProtectedField(key, protectedFields)) return false;
        value = record[key];
        text = valueToSummaryText(value, lang, dialogueFields);
        return !!text;
      });
    }
    return text ? { value: value, text: text } : { value: undefined, text: '' };
  }

  /* FR-106 clause 6: sub-field names come only from dialogue_fields. */
  function speakerOf(el, dialogueFields) {
    var key = dialogueFields && dialogueFields.speaker;
    return key && el && typeof el[key] === 'string' ? el[key] : '';
  }

  /* '' means no usable text and no usable `id`; the caller then shows the row
     number, because only it knows the list the item is in. */
  function buildSummaryText(record, fieldRoleMap, listTitleField, lang, dialogueFields, protectedFields, separator) {
    if (!record) return '';
    var picked = pickSummarySource(record, fieldRoleMap, listTitleField, lang, dialogueFields, protectedFields);
    if (picked.text) {
      var first = isDialogueThread(picked.value, dialogueFields) ? speakerOf(picked.value[0], dialogueFields) : '';
      return first ? first + separator + picked.text : picked.text;
    }
    var idUsable = (fieldRoleMap || {}).id !== 'output' && !isProtectedField('id', protectedFields);
    return idUsable && record.id != null ? String(record.id) : '';
  }

  function getRecordSummaryText(record, fieldRoleMap, listTitleField, lang, dialogueFields, protectedFields) {
    return buildSummaryText(record, fieldRoleMap, listTitleField, lang, dialogueFields, protectedFields,
      lang === 'en' ? ': ' : '：');
  }

  /* The same summary as a search compares it: speaker and text joined directly,
     without the colon that is only shown (規格 04-01 §篩選與搜尋 第 21 條). */
  function getRecordSummarySearchText(record, fieldRoleMap, listTitleField, lang, dialogueFields, protectedFields) {
    return buildSummaryText(record, fieldRoleMap, listTitleField, lang, dialogueFields, protectedFields, '');
  }

  function getRecordSummaryTags(record, fieldRoleMap, listTitleField, lang, dialogueFields) {
    if (!record || !dialogueFields) return [];
    var value = pickSummarySource(record, fieldRoleMap, listTitleField, lang, dialogueFields).value;
    if (!isDialogueThread(value, dialogueFields)) return [];
    var en = lang === 'en';
    var tags = [value.length + (en ? ' turns' : ' 則發言')];
    var seen = {};
    value.forEach(function (el) {
      var sp = speakerOf(el, dialogueFields);
      if (sp) seen[sp] = true;
    });
    var m = Object.keys(seen).length;
    if (m >= 1) tags.push(m + (en ? ' speakers' : ' 位發言者'));
    return tags;
  }

  /* List search string: the text of EVERY input-role field (never output,
     evidence or protected — Data Fairness), reusing valueToSummaryText's rules but joining
     all elements of an object array instead of only the first. A dialogue turn
     is its speaker name directly followed by its text (規格 04-01 §篩選與搜尋 第 21 條, Q25). */
  function getRecordSearchText(record, fieldRoleMap, lang, dialogueFields, protectedFields) {
    if (!record) return '';
    var roles = fieldRoleMap || {};
    return Object.keys(roles).filter(function (key) {
      return roles[key] === 'input' && !isProtectedField(key, protectedFields);
    }).map(function (key) {
      var value = record[key];
      if (isDialogueThread(value, dialogueFields)) {
        return value.map(function (el) {
          return speakerOf(el, dialogueFields) + objectTextField(el, dialogueFields);
        }).join(' ');
      }
      return valueToSummaryText(value, lang, dialogueFields);
    }).filter(Boolean).join(' ');
  }

  /* Generic localStorage-backed JSON object store, factored out so the
     review-decision-draft store below (issue singyichen/label-suite#196) can reuse the same
     read/write tolerance as the submission buckets without duplicating it. */
  function readJsonBucket(fullKey) {
    try {
      var raw = global.localStorage.getItem(fullKey);
      var parsed = raw ? JSON.parse(raw) : null;
      /* A key holding "null" (or any non-object) must degrade to an empty
         bucket, matching the old store's tolerance, not throw downstream. */
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function writeJsonBucket(fullKey, bucket) {
    try {
      global.localStorage.setItem(fullKey, JSON.stringify(bucket));
    } catch (e) {
      /* ignore quota/serialization errors in the prototype */
    }
  }

  function readSubmissionBucket(bucketKey) {
    return readJsonBucket(SUBMISSION_KEY_PREFIX + bucketKey);
  }

  function writeSubmissionBucket(bucketKey, bucket) {
    writeJsonBucket(SUBMISSION_KEY_PREFIX + bucketKey, bucket);
  }

  /* Bucket keys currently in storage, for the prefix-scanning readers
   * (getSampleHistory / readReviewerSubmissions). Sorted because
   * localStorage.key(i) order is implementation-defined: sorting keeps
   * merged history stable for equal timestamps (annotator buckets sort
   * before reviewer buckets) and dispute reviewer rows deterministic
   * across browsers and reloads. */
  function listSubmissionBucketKeys() {
    var keys = [];
    try {
      for (var i = 0; i < global.localStorage.length; i++) {
        var key = global.localStorage.key(i);
        if (key && key.indexOf(SUBMISSION_KEY_PREFIX) === 0) {
          keys.push(key.slice(SUBMISSION_KEY_PREFIX.length));
        }
      }
    } catch (e) {
      /* storage unavailable: nothing to list */
    }
    return keys.sort();
  }

  /* One-shot fan-out of the pre-issue-singyichen/label-suite#283 whole-blob store into per-bucket
   * keys: a returning visitor holds their drafts AND the already-run demo
   * seed inside the bare legacy key (and the reviewFlowDemoSeed marker stops
   * the seeder from re-staging), so without this the prototype boots with
   * everything invisible and permanently pending. Existing per-bucket keys
   * win over the legacy copy; the legacy key is removed either way. */
  function migrateLegacySubmissionStore() {
    var LEGACY_KEY = 'labelsuite.wsSubmissions';
    try {
      var raw = global.localStorage.getItem(LEGACY_KEY);
      if (!raw) return;
      var store = JSON.parse(raw);
      if (store && typeof store === 'object') {
        Object.keys(store).forEach(function (bucketKey) {
          if (!global.localStorage.getItem(SUBMISSION_KEY_PREFIX + bucketKey)) {
            writeSubmissionBucket(bucketKey, store[bucketKey]);
          }
        });
      }
      global.localStorage.removeItem(LEGACY_KEY);
    } catch (e) {
      /* corrupt legacy blob or unavailable storage: drop it rather than
         blocking boot */
      try {
        global.localStorage.removeItem(LEGACY_KEY);
      } catch (e2) {
        /* storage unavailable: nothing to clean up */
      }
    }
  }

  /* ── Review identity (v3.8.0, FR-049) ─────────────────────────────────
   * Prototype demo roster, same standing as REVIEWER_MOCK_ROWS: the backend
   * replaces it with real accounts. The default annotator IS the first
   * annotator of every REVIEWER_MOCK_ROWS[taskId][sampleId] group, so a
   * visitor's own submission and the FR-044a demo fallback belong to the
   * same person and the review trail stays one continuous chain instead of
   * splitting across two ids. */
  var DEFAULT_ANNOTATOR_ID = 'kioleemg12';
  var REVIEWER_ROSTER = [
    { id: 'reviewer_wang', name: '王小明' },
    { id: 'reviewer_li', name: '李大華' },
    { id: 'reviewer_chen', name: '陳美玲', can_arbitrate: true },
    /* Review-flow demo Phase 2: a third plain reviewer so T016's
       min_reviewers = 3 quorum (wang/li/lin) leaves chen -- the only
       can_arbitrate reviewer -- outside every dispute and thus eligible
       to arbitrate it (FR-060). */
    { id: 'reviewer_lin', name: '林佳蓉' },
  ];
  var DEFAULT_REVIEWER_ID = REVIEWER_ROSTER[0].id;
  /* Annotator buckets have no reviewer dimension; a literal placeholder keeps
   * every key the same arity so prefix matching in getSampleHistory is exact. */
  var NO_REVIEWER = '-';

  /* Both pages resolve identity from the same query params so a list row and
   * the workspace it opens always address the same bucket (FR-049). */
  function resolveIdentity(params) {
    return {
      annotatorId: (params && params.get('annotator_id')) || DEFAULT_ANNOTATOR_ID,
      reviewerId: (params && params.get('reviewer_id')) || DEFAULT_REVIEWER_ID,
    };
  }

  /* Who performed an action, as opposed to which bucket holds it: a reviewer
   * rejecting a sample writes into the ANNOTATOR's bucket (markSampleRejected)
   * while the event's actor is still the reviewer. */
  function actorIdFor(role, identity) {
    identity = identity || {};
    return role === 'reviewer'
      ? identity.reviewerId || DEFAULT_REVIEWER_ID
      : identity.annotatorId || DEFAULT_ANNOTATOR_ID;
  }

  /* Buckets are scoped per run_type as well: a dry_run submission must
   * never mark the same sample as done in official_run (and vice versa) --
   * mirrors annotation-list.html's completionStateKey(role, taskId,
   * runType). v3.8.0 adds the identity dimensions (FR-049): one sample × one
   * annotator × one reviewer is one bucket, so two reviewers auditing the
   * same annotator's answer can no longer overwrite each other. */
  function submissionBucketKey(taskId, role, runType, identity) {
    identity = identity || {};
    var annotatorId = identity.annotatorId || DEFAULT_ANNOTATOR_ID;
    var reviewerId = role === 'reviewer' ? identity.reviewerId || DEFAULT_REVIEWER_ID : NO_REVIEWER;
    return taskId + '::' + role + '::' + runType + '::' + annotatorId + '::' + reviewerId;
  }

  function readSampleEntry(taskId, role, runType, sampleId, identity) {
    var bucket = readSubmissionBucket(submissionBucketKey(taskId, role, runType, identity));
    return bucket[sampleId] || null;
  }

  /* Entries written before the saved-draft feature carry no status field;
     they were only ever written by markSampleSubmitted, so a missing
     status means 'submitted'. Rejected entries are explicitly demoted to
     'pending' by markSampleRejected while keeping their answers. */
  function entryStatus(entry) {
    if (!entry) return 'pending';
    if (entry.status === 'pending' || entry.status === 'saved') return entry.status;
    return 'submitted';
  }

  function isSampleSubmitted(taskId, role, runType, sampleId, identity) {
    return entryStatus(readSampleEntry(taskId, role, runType, sampleId, identity)) === 'submitted';
  }

  /* Per-sample tri-state for annotation-list rows / filtering (FR-007B)
     and the quick-continue latest-unfinished rule (FR-004B). */
  function getSampleStatus(taskId, role, runType, sampleId, identity) {
    return entryStatus(readSampleEntry(taskId, role, runType, sampleId, identity));
  }

  function getSampleSubmittedAt(taskId, role, runType, sampleId, identity) {
    var entry = readSampleEntry(taskId, role, runType, sampleId, identity);
    return entryStatus(entry) === 'submitted' ? entry.submittedAt || null : null;
  }

  /* issue singyichen/label-suite#470: the bottom-bar autosave indicator's SAVED state reads the
     time of an actually persisted write, never a fabricated one. A 'saved'
     or 'submitted' entry both count as real persistence; savedAt wins when
     both are present (handleSave can re-save an already-submitted sample).
     'pending' (including a reviewer-rejected sample awaiting reannotation)
     deliberately returns null -- it has no persisted write that reflects
     the sample's current state. */
  function getSampleSavedAt(taskId, role, runType, sampleId, identity) {
    var entry = readSampleEntry(taskId, role, runType, sampleId, identity);
    var status = entryStatus(entry);
    if (status !== 'saved' && status !== 'submitted') return null;
    return (entry && (entry.savedAt || entry.submittedAt)) || null;
  }

  /* Per-sample history events (FR-016 / AC-3.8): every save/submit appends
     {action, role, actorId, at, summary} onto the entry, so the right-column
     歷程 tab can trace who did what and when. v3.8.0 adds `actorId` (FR-050):
     `role` alone answers "a reviewer did this", not "which reviewer".
     `summary` is the host-provided per-output description (對應輸出類型 +
     修改內容). */
  var REVIEW_DECISION_EVENT_ACTIONS = { accepted: true, modified: true, bypassed: true };

  /* issue singyichen/label-suite#910 (FR-016B): the reviewer-decision dedup guard below needs each
     outKey's own decision value, not the whole per-submit result_snapshot
     (buildResultSnapshot covers every outKey the submit touched at once, so
     comparing snapshots wholesale would conflate outKeys). convertSubmissionAnswer()
     (below) is already this file's single source of truth for "outKey's
     answer out of a previewState/previewEntities/previewTriples-shaped
     object" -- it is already used the same way for answer-equality
     comparisons elsewhere (getDisputeItems/anyReviewerChanged) -- so the
     guard routes through it instead of re-deriving the per-output-type
     mapping. buildResultSnapshot() can return null (nothing matched its
     whitelist); convertSubmissionAnswer() does not tolerate a null
     `submission`, so this wrapper treats a null snapshot as no answer for
     any outKey, keeping two null snapshots equal. */
  function outKeyDecisionValue(outKey, resultSnapshot) {
    return resultSnapshot ? convertSubmissionAnswer(outKey, resultSnapshot) : null;
  }

  function appendHistoryEvent(entry, action, role, summary, actorId, extra) {
    if (!Array.isArray(entry.history)) entry.history = [];
    var normalizedActorId = actorId || null;
    var last = entry.history[entry.history.length - 1];
    /* Double-submit guard (issue singyichen/label-suite#201 / w6 DUP-01): a double-click can run
       markSampleSubmitted twice for the same sample/annotator/run before
       handleSubmit's busy-flag registers -- drop an identical consecutive
       'submitted' event instead of appending a duplicate that would
       corrupt the audit trail. issue singyichen/label-suite#583: this guard only ever compares
       consecutive 'submitted' events, and a reviewer submit's last-written
       event is always a decision event (accepted/modified/bypassed), never
       'submitted' -- so this guard never matches on the reviewer path.
       Reviewer double-submit protection is the UI busy flag instead
       (handleReviewSubmit, annotation-workspace.config.js). */
    if (action === 'submitted' && last && last.action === 'submitted' && last.role === role && last.actorId === normalizedActorId) {
      return false;
    }
    /* issue singyichen/label-suite#910 (FR-016B): extend the same double-submit protection to
       reviewer decision events, scoped by outKey -- appendReviewDecisionEvents
       is the only caller that sets extra.outKey, since it is the only place
       that knows which outKey a given decision event belongs to. One submit
       can write several different outKeys' events at once, so the
       comparison MUST be against that outKey's own most recent event, never
       just entry.history's last element -- comparing the tail would wrongly
       drop a different outKey's legitimate event. Events written before this
       change carry no outKey field, so they never match here (correct: this
       guard only concerns decisions made under this rule). */
    if (REVIEW_DECISION_EVENT_ACTIONS[action] && extra && extra.outKey != null) {
      var lastForOutKey = null;
      for (var i = entry.history.length - 1; i >= 0; i--) {
        if (entry.history[i].outKey === extra.outKey) {
          lastForOutKey = entry.history[i];
          break;
        }
      }
      if (
        lastForOutKey &&
        lastForOutKey.action === action &&
        lastForOutKey.role === role &&
        lastForOutKey.actorId === normalizedActorId &&
        (lastForOutKey.reason || null) === (extra.reason || null) &&
        answerToken(extra.outKey, outKeyDecisionValue(extra.outKey, lastForOutKey.result_snapshot)) ===
          answerToken(extra.outKey, outKeyDecisionValue(extra.outKey, extra.result_snapshot))
      ) {
        return false;
      }
    }
    var event = {
      action: action,
      role: role,
      actorId: normalizedActorId,
      at: new Date().toISOString(),
      summary: summary || '',
    };
    /* v4.61.0 (FR-087/FR-089): result-bearing events carry the answer as it
       stood at that moment, and reason-bearing ones carry the typed reason.
       Absent keys stay absent rather than becoming null, so a pre-v4.61.0
       event and a new event without a snapshot read identically. */
    if (extra) {
      Object.keys(extra).forEach(function (field) {
        if (extra[field] != null) event[field] = extra[field];
      });
    }
    entry.history.push(event);
    return true;
  }

  /* FR-088: `started_at` / `lead_time` as measured by the page that owns the
     timer. Only the page can measure visible time, so the data layer lifts
     the numbers off the payload rather than computing them -- computing them
     here would leave only the wall clock, which is exactly the figure
     FR-088 rules out. Absent timing yields an empty object, so a caller with
     no timer writes no timing fields instead of a zero. */
  function timingFields(timing) {
    if (!timing) return {};
    return { started_at: timing.startedAt || null, lead_time: typeof timing.leadTime === 'number' ? timing.leadTime : null };
  }

  /* The answer as stored on a history event (FR-087). Deliberately a
     whitelist of the three answer collections: it must never carry the
     source text or dataset row fields, and it must not pick up the
     reviewer-internal `decisions` / `reasons` keys that travel in the same
     payload. Cloned so a later in-place edit of live state cannot rewrite
     an event that already happened. */
  function buildResultSnapshot(payload) {
    if (!payload) return null;
    var snapshot = {};
    ['previewState', 'previewEntities', 'previewTriples'].forEach(function (field) {
      if (payload[field] != null) snapshot[field] = JSON.parse(JSON.stringify(payload[field]));
    });
    return Object.keys(snapshot).length ? snapshot : null;
  }

  /* issue singyichen/label-suite#1082 (AC-3.66): the annotator's own Bypass reasons, one line per
     bypassed outKey with a reason on file, same `outKey + ': ' + text` join
     convention as the config.js host's buildHistorySummary(). A bypassed
     outKey with no stored reason (legacy pre-v10.0.0 data) is silently
     skipped rather than emitting an empty line -- `null` when nothing
     qualifies, so appendHistoryEvent's `!= null` filter drops the key
     entirely instead of writing a reason-less `reason: ''`. */
  function buildBypassReasonSummary(payload) {
    var bypass = (payload && payload.previewBypass) || {};
    var reasons = (payload && payload.bypassReasons) || {};
    var lines = Object.keys(bypass)
      .filter(function (outKey) { return bypass[outKey] && reasons[outKey]; })
      .map(function (outKey) { return outKey + ': ' + reasons[outKey]; });
    return lines.length ? lines.join('\n') : null;
  }

  function markSampleSubmitted(taskId, role, runType, sampleId, payload, historySummary, identity) {
    /* FR-101 (issue singyichen/label-suite#908): an annotator write on an already-finalized unit
       is rejected outright, before any bucket read/write -- reviewer and
       project_leader roles are never subject to this guard. */
    if (role === 'annotator' && isAnnotatorWriteLocked(taskId, runType, sampleId, identity)) return false;
    var key = submissionBucketKey(taskId, role, runType, identity);
    var bucket = readSubmissionBucket(key);
    var existing = bucket[sampleId];
    var entry = { status: 'submitted', submittedAt: new Date().toISOString(), answers: payload || {} };
    if (existing && Array.isArray(existing.history)) entry.history = existing.history;
    var actorId = actorIdFor(role, identity);
    var decisions = role === 'reviewer' ? (payload && payload.decisions) || null : null;
    /* issue singyichen/label-suite#583 (FR-086 R1): a reviewer submit writes only its per-outKey
       decision events -- the wrapper `submitted` event carried no answer
       (result_snapshot lived on the decision events already) and no
       information a decision event doesn't already express, so it is no
       longer written at all. `submitted` stays annotator-only. */
    if (decisions) {
      appendReviewDecisionEvents(entry, taskId, runType, sampleId, payload, historySummary, actorId, identity, decisions);
    } else {
      appendHistoryEvent(entry, 'submitted', role, historySummary, actorId, Object.assign(
        { result_snapshot: buildResultSnapshot(payload), reason: buildBypassReasonSummary(payload) },
        timingFields(payload && payload.timing)
      ));
    }
    /* issue singyichen/label-suite#834 (FR-096, design.md D1): a dry-run annotator submission
       records the trial round it belongs to, so feedback can be gated per
       round rather than per task status. */
    if (role === 'annotator' && runType === 'dry_run') {
      entry.trialRound = currentTrialRound(taskId);
      /* label-suite/label-suite#282：輪次也要蓋，否則退回草稿之後兩輪的 R1
         分不開（規格 04-01 第 19、25 條）。 */
      entry.trialCycle = currentTrialCycle(taskId);
    }
    bucket[sampleId] = entry;
    writeSubmissionBucket(key, bucket);
    return true;
  }

  /* FR-086 / FR-092 emission points for the three REVIEW_DECISIONS values.
     A reviewer submit carries one decision per output type (FR-051); each
     decision maps to exactly one history action, per FR-086's v5.0.0
     revision -- `approve` always writes `accepted` (FR-092 point 1: "無異議，直接定稿"), `modify` writes `modified` (FR-092 point 2: the correction
     does not take effect immediately, it only opens a dispute), and
     `bypass` writes `bypassed` (FR-092 point 3). This is a closed one-to-one
     table, not a value-diff comparison -- AC-2.21's v5.0.0 revision fixes
     `modified`'s trigger to the decision itself. `reject` is not in
     REVIEW_DECISIONS (FR-092) and has no emission point here. */
  var REVIEW_DECISION_EVENT_ACTION = { approve: 'accepted', modify: 'modified', bypass: 'bypassed' };

  function reviewSummaryWithoutReasons(summary, reasons) {
    var sanitized = summary || '';
    Object.keys(reasons).forEach(function (outKey) {
      if (reasons[outKey]) sanitized = sanitized.split(' — ' + reasons[outKey]).join('');
    });
    return sanitized.trim();
  }

  function appendReviewDecisionEvents(entry, taskId, runType, sampleId, payload, summary, actorId, identity, decisions) {
    var reasons = (payload && payload.reasons) || {};
    /* issue singyichen/label-suite#881: FR-089 made `reason` the single structured source. Keep
       this boundary defensive so a caller using the old combined summary
       shape cannot create another duplicated history card. */
    var sanitizedSummary = reviewSummaryWithoutReasons(summary, reasons);
    /* issue singyichen/label-suite#583 (FR-088 R2): one submit measures one span of visible time,
       so only the first decision event this submit writes carries it --
       attaching the same started_at/lead_time to every outKey's event would
       repeat the same measurement N times for a single occurrence. "First"
       follows Object.keys(decisions) order, i.e. append order -- but issue
       singyichen/label-suite#910's outKey-scoped dedup guard in appendHistoryEvent() can silently
       no-op an outKey's event (exact repeat of its last recorded event), so
       "first" here means the first outKey whose event actually gets pushed,
       not just the first candidate in iteration order: timingWritten only
       flips once appendHistoryEvent() reports a real push, so a deduped
       first candidate leaves the flag unset for the next genuinely-new
       outKey to claim. */
    var timingWritten = false;
    Object.keys(decisions).forEach(function (outKey) {
      var action = REVIEW_DECISION_EVENT_ACTION[decisions[outKey]];
      if (!action) return;
      var extra = { result_snapshot: buildResultSnapshot(payload), reason: reasons[outKey] || '', outKey: outKey };
      var attachingTiming = !timingWritten;
      if (attachingTiming) {
        Object.assign(extra, timingFields(payload && payload.timing));
      }
      var pushed = appendHistoryEvent(entry, action, 'reviewer', sanitizedSummary, actorId, extra);
      if (pushed && attachingTiming) timingWritten = true;
    });
  }

  /* Draft save (AC-2.3 / FR-013). Saving never downgrades an
     already-submitted sample back to 'saved' -- the submission stands and
     only its answers are refreshed (spec 015 has no un-submit transition);
     pending samples become 'saved'. */
  function markSampleSaved(taskId, role, runType, sampleId, payload, historySummary, identity) {
    /* FR-101 (issue singyichen/label-suite#908): same guard as markSampleSubmitted -- see its
       comment for the trigger's reasoning. */
    if (role === 'annotator' && isAnnotatorWriteLocked(taskId, runType, sampleId, identity)) return false;
    var key = submissionBucketKey(taskId, role, runType, identity);
    var bucket = readSubmissionBucket(key);
    var existing = bucket[sampleId];
    var actorId = actorIdFor(role, identity);
    if (existing && entryStatus(existing) === 'submitted') {
      existing.answers = payload || {};
      existing.savedAt = new Date().toISOString();
      appendHistoryEvent(existing, 'draft_saved', role, historySummary, actorId, Object.assign(
        { result_snapshot: buildResultSnapshot(payload) },
        timingFields(payload && payload.timing)
      ));
    } else {
      var entry = { status: 'saved', savedAt: new Date().toISOString(), answers: payload || {} };
      if (existing && Array.isArray(existing.history)) entry.history = existing.history;
      appendHistoryEvent(entry, 'draft_saved', role, historySummary, actorId, Object.assign(
        { result_snapshot: buildResultSnapshot(payload) },
        timingFields(payload && payload.timing)
      ));
      bucket[sampleId] = entry;
    }
    writeSubmissionBucket(key, bucket);
    return true;
  }

  /* Reviewer mode (Phase 3, FR-024L-1) reads back the annotator's own
   * submitted OutputAnswer payload -- keyed the same task/sample/role/run
   * way markSampleSubmitted wrote it -- to seed the row-level correction
   * control. Returns null when no submission exists yet for that sample. */
  function getSubmission(taskId, role, runType, sampleId, identity) {
    var entry = readSampleEntry(taskId, role, runType, sampleId, identity);
    return entry && entryStatus(entry) === 'submitted' ? entry.answers : null;
  }

  /* Annotator revisit restore (FR-026): a saved draft's answers count too,
     unlike getSubmission which is submitted-only (reviewers must never see
     drafts). */
  function getSampleAnswers(taskId, role, runType, sampleId, identity) {
    var entry = readSampleEntry(taskId, role, runType, sampleId, identity);
    return entry ? entry.answers : null;
  }

  /* Full traceability view for one annotation: the annotator's own bucket
     plus EVERY reviewer bucket that audited that annotator, merged into one
     chronological list (AC-3.8, and v3.8.0's AC-4.8 標記員 → 審核員 →
     仲裁 trail). Scanning by prefix rather than reading one known reviewer
     bucket is what makes the trail complete under 一式 N 份 -- with the
     reviewer id now in the key, reading only the current reviewer's bucket
     would hide every peer's decision. `identity.reviewerId` is deliberately
     NOT part of the filter here. */
  function reviewerBucketPrefix(taskId, runType, identity) {
    var annotatorId = (identity && identity.annotatorId) || DEFAULT_ANNOTATOR_ID;
    return taskId + '::reviewer::' + runType + '::' + annotatorId + '::';
  }

  /* FR-090 layered masking, applied AFTER FR-062 has already decided which
     events exist at all. Rule 1: an annotator viewer never obtains a peer
     annotator's event -- not a masked version of it, the whole event. The
     event row carries the per-output answer summary (FR-016B), so masking
     only `result_snapshot` would still hand the peer's answer over, which
     is the Data Fairness leak XROLE-11 exists to prevent. Reviewer viewers
     see every event FR-062 admitted for the review unit they are on.
     `viewer` is optional, but a missing viewer is masked like an annotator
     (issue singyichen/label-suite#1266), never handed the unmasked merge. */
  /* issue singyichen/label-suite#1266: allowlist, not denylist -- an unknown or mistyped role
   * string must not unlock the unmasked trail. 'system' is the internal
   * derivation viewer (buildDryRunFeedbackRow). */
  var UNMASKED_HISTORY_ROLES = { reviewer: true, project_leader: true, system: true };
  function seesUnmaskedHistory(viewer) {
    return !!(viewer && UNMASKED_HISTORY_ROLES[viewer.role] === true);
  }

  function maskHistoryForViewer(events, viewer, preReveal) {
    /* issue singyichen/label-suite#1266 fail closed (FR-062 / FR-090): a missing viewer or a viewer
     * without a role is treated as an annotator and masked; only an explicit
     * non-annotator role (reviewer, project_leader, ...) sees the full history. */
    if (seesUnmaskedHistory(viewer)) return events;
    var viewerId = viewer && viewer.actorId != null ? viewer.actorId : null;
    function isOwn(event) { return viewerId !== null && event.actorId === viewerId; }
    return events.filter(function (event) {
      if (preReveal) return event.role === 'annotator' && isOwn(event);
      return event.role !== 'annotator' || isOwn(event);
    }).map(function (event) {
      /* 別人的事件標記員只看得到事件列：誰、什麼時候、做了什麼。答案、理由、摘要與裁的是哪一項都是答案內容，
         在這裡就拿掉（規格 04-02 §歷程的分層遮蔽 第 1、2、7 條，#1513）。 */
      return isOwn(event) ? event : { action: event.action, role: event.role, actorId: event.actorId, at: event.at, is_masked: true };
    });
  }

  function getSampleHistory(taskId, runType, sampleId, identity, viewer) {
    var annotatorKey = submissionBucketKey(taskId, 'annotator', runType, identity);
    var reviewerPrefix = reviewerBucketPrefix(taskId, runType, identity);
    var merged = [];
    listSubmissionBucketKeys().forEach(function (key) {
      if (key !== annotatorKey && key.indexOf(reviewerPrefix) !== 0) return;
      var entry = readSubmissionBucket(key)[sampleId];
      if (!entry || !Array.isArray(entry.history)) return;
      /* FR-062 blind-review isolation (issue singyichen/label-suite#410): an unsubmitted reviewer
         draft's history must stay visible only to that reviewer, never to
         peers -- a reviewer bucket only contributes once it has actually
         been submitted. The annotator's own bucket is explicitly exempt
         (FR-062: annotator save/submit events are part of the reviewed
         content itself). */
      if (key !== annotatorKey && entryStatus(entry) !== 'submitted') return;
      merged = merged.concat(entry.history);
    });
    merged.sort(function (a, b) {
      return String(a.at).localeCompare(String(b.at));
    });
    /* Issue singyichen/label-suite#1268 (FR-090 x FR-096): until the sample's dry-run round is
       revealed, an annotator viewer keeps only their own events -- the
       reviewer / arbiter / exception-pool trail and corrected answer
       snapshots are the same data getDryRunFeedback() withholds. */
    var preReveal = false;
    /* issue singyichen/label-suite#1266 fail closed: a viewer with no role counts as an annotator,
       and with no identity to look up a disclosed round it stays pre-reveal. */
    if (runType === 'dry_run' && !seesUnmaskedHistory(viewer)) {
      if (viewer && viewer.role === 'annotator') {
        var own = readSubmissionBucket(annotatorKey)[sampleId];
        preReveal = disclosedTrialRound(taskId, own && own.trialCycle, own && own.trialRound) === null;
      } else {
        preReveal = true;
      }
    }
    return maskHistoryForViewer(merged, viewer, preReveal);
  }

  function getSubmittedSampleCount(taskId, role, runType, identity) {
    var bucket = readSubmissionBucket(submissionBucketKey(taskId, role, runType, identity));
    return Object.keys(bucket).filter(function (sampleId) {
      return entryStatus(bucket[sampleId]) === 'submitted';
    }).length;
  }

  /* issue singyichen/label-suite#850: counts only THIS round's submissions, unlike
   * getSubmittedSampleCount() above -- submissionBucketKey() carries no
   * round dimension, so a bucket keeps every prior round's stale entries
   * forever, and a fresh R{n+1} would otherwise read as already fully
   * submitted from R{n}'s leftovers alone. An entry with no trialRound
   * stamp predates FR-096 (issue singyichen/label-suite#834) and can only be R1 work, matching
   * getDryRunFeedback()'s own fallback for the same field. */
  function getCurrentRoundSubmittedCount(taskId, role, runType, identity) {
    var bucket = readSubmissionBucket(submissionBucketKey(taskId, role, runType, identity));
    var round = currentTrialRound(taskId);
    /* label-suite/label-suite#282：連輪次一起比。只比回合號的話，退回草稿之後
       第 2 輪的 R1 會把第 1 輪 R1 的殘留送出紀錄算成自己的進度，新的一輪一開始就
       看起來已經做完了——和 #850 當初要解的是同一種誤算，只是多了一個維度。
       缺章的送出紀錄只可能是 #282 之前的工作，也就是第 1 輪（同上一行的裁定）。 */
    var cycle = currentTrialCycle(taskId);
    return Object.keys(bucket).filter(function (sampleId) {
      var entry = bucket[sampleId];
      if (entryStatus(entry) !== 'submitted') return false;
      if ((entry.trialCycle >= 1 ? entry.trialCycle : 1) !== cycle) return false;
      return (entry.trialRound >= 1 ? entry.trialRound : 1) === round;
    }).length;
  }

  /* Bridges the workspace's per-sample submission tracking to
   * task-detail.html's dry-run completion status sync (that page's
   * syncStatusFromDryRunProgress() reads DRY_RUN_PROGRESS_KEY and flips the
   * task status to 'waiting_iaa_confirmation' once every dataset record has
   * been submitted). Annotator-only, dry_run-only -- reviewer decisions and
   * official_run submissions never drive this status transition.
   * issue singyichen/label-suite#850: stamps the round this progress snapshot was taken for, so a
   * stale flag left over from an earlier round (now that task-detail's round
   * is live rather than fixed by a static seed) can be told apart from a
   * fresh one instead of blindly flipping status backward -- see
   * syncStatusFromDryRunProgress()'s matching round check. */
  function syncDryRunProgress(taskId, role, runType, totalSamples, identity) {
    if (runType !== 'dry_run' || role !== 'annotator') return;
    var submitted = getCurrentRoundSubmittedCount(taskId, role, runType, identity);
    try {
      global.localStorage.setItem(
        DRY_RUN_PROGRESS_KEY,
        JSON.stringify({
          runType: 'dry_run',
          taskId: taskId,
          round: currentTrialRound(taskId),
          submittedSamples: submitted,
          totalSamples: totalSamples,
        })
      );
    } catch (e) {
      /* ignore quota/serialization errors in the prototype */
    }
  }

  /* Reviewer rejection: sends a sample back to the annotator for revision.
   * Unlike markSampleSubmitted, this never leaves the sample in a
   * 'submitted' state -- it flips status back to 'pending' while KEEPING
   * the existing answers (so the annotator revises rather than re-labels
   * from scratch), and appends a 'rejected' history event so the 歷程 tab
   * shows the reviewer's action. The bucket addressed by (taskId, role,
   * runType) is whichever bucket is being rejected (normally the
   * annotator's); the history event's `role` is always 'reviewer' per the
   * reviewer aggregate review card's actor, regardless of which bucket is
   * being modified. Mirrors markSampleSaved/markSampleSubmitted's
   * read-modify-write shape; when no entry exists yet, a fresh
   * pending-status entry is created so the rejection is still traceable.
   * spec 015 AC-3.15/AC-6.4/FR-014I (issue singyichen/label-suite#192): this rollback-to-pending
   * mechanism applies only to `run_type = official_run` -- `dry_run` has no
   * "退回個人重標" channel, so a dry_run reject decision must not touch the
   * annotator's submission status. */
  function markSampleRejected(taskId, role, runType, sampleId, historySummary, identity, timing) {
    if (runType !== 'official_run') return;
    var key = submissionBucketKey(taskId, role, runType, identity);
    var bucket = readSubmissionBucket(key);
    var existing = bucket[sampleId];
    var actorId = actorIdFor('reviewer', identity);
    if (existing) {
      existing.status = 'pending';
      appendHistoryEvent(existing, 'rejected', 'reviewer', historySummary, actorId, timingFields(timing));
    } else {
      var entry = { status: 'pending', answers: {} };
      appendHistoryEvent(entry, 'rejected', 'reviewer', historySummary, actorId, timingFields(timing));
      bucket[sampleId] = entry;
    }
    writeSubmissionBucket(key, bucket);
  }

  /* FR-089: record something that happened TO a sample without moving where
   * that sample stands. Its one remaining caller (adjudication) writes into
   * the ANNOTATOR bucket: adjudication is a reviewer act, but
   * getSampleHistory drops any non-annotator bucket whose entry is not
   * `submitted` (FR-062), and an arbiter normally has no submitted reviewer
   * submission of their own -- an `adjudicated` event left in the arbiter's
   * bucket would be invisible to every viewer, forever. Same resolution
   * markSampleRejected already uses: annotator bucket, reviewer role on the
   * event.
   *
   * issue singyichen/label-suite#1082 (v10.0.0): this function's original other caller,
   * markSampleSkipped(), is retired along with the annotator skip control
   * itself -- adjudication is now the sole caller, but the function stays
   * generic (action/role/reason are still plain parameters, not hardcoded
   * to 'adjudicated') since nothing requires narrowing it to one action.
   *
   * Status is deliberately untouched. `adjudicated` is an event, not a
   * sample state, so entryStatus() keeps its three-value contract.
   *
   * label-suite/label-suite#187: a BLANK reason is legal now, so the guard
   * only rejects a caller that passed no reason argument at all. Spec 04-02
   * §責任鏈 point 6 requires the field on EVERY event with an empty string
   * standing for "none", and dropping the whole event instead would take the
   * 誰／在哪個環節／做了什麼決定 answers down with it. Silent return follows
   * markSampleRejected's run_type guard.
   *
   * `resultSnapshot` (issue singyichen/label-suite#754) is optional and appended last so every
   * pre-existing positional call site keeps passing undefined for it without
   * being touched -- appendHistoryEvent's `!= null` filter already drops
   * undefined/null extras, so an event with no result to show (an
   * arbitration `reject`/`兩者皆非` outcome) ends up with no
   * `result_snapshot` key at all, same as before this parameter existed. */
  function appendSampleTimelineEvent(taskId, runType, sampleId, action, role, reason, historySummary, identity, timing, resultSnapshot, itemId) {
    if (reason == null) return false;
    /* FR-101 (issue singyichen/label-suite#908): same guard as markSampleSubmitted -- see its
       comment for the trigger's reasoning. submitArbitration()'s reviewer-
       role call and any other non-annotator caller are unaffected. */
    if (role === 'annotator' && isAnnotatorWriteLocked(taskId, runType, sampleId, identity)) return false;
    var key = submissionBucketKey(taskId, 'annotator', runType, identity);
    var bucket = readSubmissionBucket(key);
    var entry = bucket[sampleId];
    if (!entry) {
      entry = { status: 'pending', answers: {} };
      bucket[sampleId] = entry;
    }
    appendHistoryEvent(entry, action, role, historySummary, actorIdFor(role, identity), Object.assign(
      { reason: reason, result_snapshot: resultSnapshot || null, item_id: itemId || null },
      timingFields(timing)
    ));
    writeSubmissionBucket(key, bucket);
    return true;
  }

  /* Reviewer per-row decision drafts (issue singyichen/label-suite#196, CONT-03): approve/reject
   * choices made before 送出審核 have no home in the submission bucket --
   * that bucket represents a FINAL saved/submitted answer, and every entry
   * write there appends a history event (appendHistoryEvent), which would
   * spam the 歷程 tab with a 'saved' entry on every single row click. A
   * separate, history-free bucket keyed the same way as the submission
   * buckets (task/role=reviewer/run/identity) holds just the in-progress
   * decision map per sample so a reload can restore it before the row
   * buttons render, without disturbing the review unit's actual status or
   * audit trail. */
  var REVIEW_DECISION_DRAFT_KEY_PREFIX = 'labelsuite.wsReviewDecisionDrafts.';

  function reviewDecisionDraftKey(taskId, runType, identity) {
    return REVIEW_DECISION_DRAFT_KEY_PREFIX + submissionBucketKey(taskId, 'reviewer', runType, identity);
  }

  function saveReviewRowDecisionDraft(taskId, runType, sampleId, decisions, identity) {
    var key = reviewDecisionDraftKey(taskId, runType, identity);
    var bucket = readJsonBucket(key);
    bucket[sampleId] = decisions;
    writeJsonBucket(key, bucket);
  }

  function getReviewRowDecisionDraft(taskId, runType, sampleId, identity) {
    var bucket = readJsonBucket(reviewDecisionDraftKey(taskId, runType, identity));
    return bucket[sampleId] || null;
  }

  function clearReviewRowDecisionDraft(taskId, runType, sampleId, identity) {
    var key = reviewDecisionDraftKey(taskId, runType, identity);
    var bucket = readJsonBucket(key);
    delete bucket[sampleId];
    writeJsonBucket(key, bucket);
  }

  /* Reviewer aggregate review mock data (restores the legacy per-output-type
   * review card: label-distribution stats + bulk 全部通過/全部退回 + one row
   * per annotator). Keyed taskId -> sampleId -> row[], three fixed
   * annotators per sample in a stable order. Each row's `answers` map uses
   * the CompactAnswer shape per output type -- this is a FIXED CONTRACT
   * relied on by other consumers of this file:
   *   single_label            -> string (label value)
   *   multi_label             -> string[] (leaf label names)
   *   single_dim               -> number
   *   multi_dim                -> { [dimName]: number }
   *   sequence_tagging          -> Array<{text, label, start, end}> (one per span)
   *   entity_recognition        -> Array<{text, type}>
   *   relation_identification   -> Array<{subj, rel, obj, relType, subjStart, subjEnd, objStart, objEnd}>
   *   free_text                 -> string
   * Values are derived from each TaskProfile's gold answer (task-detail.
   * data.js) with at least one disagreeing annotator per task, and one
   * bypassed output (T003 taxonomy-004, tony0950127 skips multi_label) to
   * exercise the bypass pill. PINNED FIXTURE: T001 sent-001's three answers
   * are relied on by a test -- do not change them. */
  var REVIEWER_MOCK_ROWS = {
    T001: {
      'sent-001': [
        { annotator: 'kioleemg12', answers: { single_label: 'positive' } },
        { annotator: '113450022', answers: { single_label: 'negative' } },
        { annotator: 'tony0950127', answers: { single_label: 'positive' } }
      ],
      'sent-002': [
        { annotator: 'kioleemg12', answers: { single_label: 'negative' } },
        { annotator: '113450022', answers: { single_label: 'negative' } },
        { annotator: 'tony0950127', answers: { single_label: 'negative' } }
      ],
      'sent-003': [
        { annotator: 'kioleemg12', answers: { single_label: 'neutral' } },
        { annotator: '113450022', answers: { single_label: 'neutral' } },
        { annotator: 'tony0950127', answers: { single_label: 'neutral' } }
      ],
      'sent-004': [
        { annotator: 'kioleemg12', answers: { single_label: 'positive' } },
        { annotator: '113450022', answers: { single_label: 'positive' } },
        { annotator: 'tony0950127', answers: { single_label: 'positive' } }
      ],
      'sent-005': [
        { annotator: 'kioleemg12', answers: { single_label: 'negative' } },
        { annotator: '113450022', answers: { single_label: 'negative' } },
        { annotator: 'tony0950127', answers: { single_label: 'negative' } }
      ]
    },

    T002: {
      'emo-001': [
        { annotator: 'kioleemg12', answers: { multi_label: ['sad', 'fear', 'surprise'] } },
        { annotator: '113450022', answers: { multi_label: ['sad', 'fear', 'surprise'] } },
        { annotator: 'tony0950127', answers: { multi_label: ['sad', 'fear'] } }
      ],
      'emo-002': [
        { annotator: 'kioleemg12', answers: { multi_label: ['happy', 'surprise'] } },
        { annotator: '113450022', answers: { multi_label: ['happy', 'surprise'] } },
        { annotator: 'tony0950127', answers: { multi_label: ['happy', 'surprise'] } }
      ],
      'emo-003': [
        { annotator: 'kioleemg12', answers: { multi_label: ['angry', 'sad'] } },
        { annotator: '113450022', answers: { multi_label: ['angry', 'sad'] } },
        { annotator: 'tony0950127', answers: { multi_label: ['angry', 'sad'] } }
      ],
      'emo-004': [
        { annotator: 'kioleemg12', answers: { multi_label: ['sad'] } },
        { annotator: '113450022', answers: { multi_label: ['sad'] } },
        { annotator: 'tony0950127', answers: { multi_label: ['sad'] } }
      ],
      'emo-005': [
        { annotator: 'kioleemg12', answers: { multi_label: ['fear'] } },
        { annotator: '113450022', answers: { multi_label: ['fear'] } },
        { annotator: 'tony0950127', answers: { multi_label: ['fear'] } }
      ]
    },

    T003: {
      'taxonomy-001': [
        { annotator: 'kioleemg12', answers: { multi_label: ['sad', 'urgent'] } },
        { annotator: '113450022', answers: { multi_label: ['sad', 'urgent'] } },
        { annotator: 'tony0950127', answers: { multi_label: ['sad', 'urgent'] } }
      ],
      'taxonomy-002': [
        { annotator: 'kioleemg12', answers: { multi_label: ['hopeful', 'follow_up'] } },
        { annotator: '113450022', answers: { multi_label: ['hopeful', 'follow_up'] } },
        { annotator: 'tony0950127', answers: { multi_label: ['hopeful', 'follow_up'] } }
      ],
      'taxonomy-003': [
        { annotator: 'kioleemg12', answers: { multi_label: ['anxious', 'needs_explanation'] } },
        { annotator: '113450022', answers: { multi_label: ['anxious', 'needs_explanation'] } },
        { annotator: 'tony0950127', answers: { multi_label: ['anxious'] } }
      ],
      'taxonomy-004': [
        { annotator: 'kioleemg12', answers: { multi_label: [] } },
        { annotator: '113450022', answers: { multi_label: [] } },
        { annotator: 'tony0950127', answers: {}, bypass: { multi_label: true } }
      ],
      'taxonomy-005': [
        { annotator: 'kioleemg12', answers: { multi_label: ['sad', 'needs_explanation'] } },
        { annotator: '113450022', answers: { multi_label: ['sad', 'needs_explanation'] } },
        { annotator: 'tony0950127', answers: { multi_label: ['sad', 'needs_explanation'] } }
      ]
    },

    T004: {
      'read-001': [
        { annotator: 'kioleemg12', answers: { single_dim: 4 } },
        { annotator: '113450022', answers: { single_dim: 4 } },
        { annotator: 'tony0950127', answers: { single_dim: 3 } }
      ],
      'read-002': [
        { annotator: 'kioleemg12', answers: { single_dim: 1 } },
        { annotator: '113450022', answers: { single_dim: 1 } },
        { annotator: 'tony0950127', answers: { single_dim: 1 } }
      ],
      'read-003': [
        { annotator: 'kioleemg12', answers: { single_dim: 5 } },
        { annotator: '113450022', answers: { single_dim: 5 } },
        { annotator: 'tony0950127', answers: { single_dim: 5 } }
      ],
      'read-004': [
        { annotator: 'kioleemg12', answers: { single_dim: 4 } },
        { annotator: '113450022', answers: { single_dim: 4 } },
        { annotator: 'tony0950127', answers: { single_dim: 4 } }
      ],
      'read-005': [
        { annotator: 'kioleemg12', answers: { single_dim: 1 } },
        { annotator: '113450022', answers: { single_dim: 1 } },
        { annotator: 'tony0950127', answers: { single_dim: 1 } }
      ]
    },

    T005: {
      'mt-001': [
        { annotator: 'kioleemg12', answers: { multi_dim: { fluency: 5, adequacy: 5, coherence: 5 } } },
        { annotator: '113450022', answers: { multi_dim: { fluency: 5, adequacy: 5, coherence: 5 } } },
        { annotator: 'tony0950127', answers: { multi_dim: { fluency: 5, adequacy: 5, coherence: 5 } } }
      ],
      'mt-002': [
        { annotator: 'kioleemg12', answers: { multi_dim: { fluency: 3, adequacy: 4, coherence: 3 } } },
        { annotator: '113450022', answers: { multi_dim: { fluency: 3, adequacy: 4, coherence: 3 } } },
        { annotator: 'tony0950127', answers: { multi_dim: { fluency: 4, adequacy: 4, coherence: 3 } } }
      ],
      'mt-003': [
        { annotator: 'kioleemg12', answers: { multi_dim: { fluency: 5, adequacy: 5, coherence: 5 } } },
        { annotator: '113450022', answers: { multi_dim: { fluency: 5, adequacy: 5, coherence: 5 } } },
        { annotator: 'tony0950127', answers: { multi_dim: { fluency: 5, adequacy: 5, coherence: 5 } } }
      ],
      'mt-004': [
        { annotator: 'kioleemg12', answers: { multi_dim: { fluency: 4, adequacy: 5, coherence: 4 } } },
        { annotator: '113450022', answers: { multi_dim: { fluency: 4, adequacy: 5, coherence: 4 } } },
        { annotator: 'tony0950127', answers: { multi_dim: { fluency: 4, adequacy: 5, coherence: 4 } } }
      ],
      'mt-005': [
        { annotator: 'kioleemg12', answers: { multi_dim: { fluency: 5, adequacy: 4, coherence: 5 } } },
        { annotator: '113450022', answers: { multi_dim: { fluency: 5, adequacy: 4, coherence: 5 } } },
        { annotator: 'tony0950127', answers: { multi_dim: { fluency: 5, adequacy: 4, coherence: 5 } } }
      ]
    },

    T006: {
      'sequence-tagging-001': [
        {
          annotator: 'kioleemg12',
          answers: {
            sequence_tagging: [
              { text: '台積電', label: 'ORG', start: 0, end: 3 }, { text: '魏哲家', label: 'PER', start: 6, end: 9 },
              { text: '今天', label: 'TIME', start: 9, end: 11 }, { text: '台北', label: 'LOC', start: 13, end: 15 }
            ]
          }
        },
        {
          annotator: '113450022',
          answers: {
            sequence_tagging: [
              { text: '台積電', label: 'ORG', start: 0, end: 3 }, { text: '魏哲家', label: 'PER', start: 6, end: 9 },
              { text: '今天', label: 'TIME', start: 9, end: 11 }, { text: '台北', label: 'LOC', start: 13, end: 15 }
            ]
          }
        },
        {
          annotator: 'tony0950127',
          answers: {
            sequence_tagging: [
              { text: '台積電', label: 'ORG', start: 0, end: 3 }, { text: '魏哲家', label: 'PER', start: 6, end: 9 },
              { text: '今天', label: 'TIME', start: 9, end: 11 }, { text: '台北', label: 'LOC', start: 13, end: 15 }
            ]
          }
        }
      ],
      'sequence-tagging-002': [
        {
          annotator: 'kioleemg12',
          answers: {
            sequence_tagging: [
              { text: '衛福部', label: 'ORG', start: 0, end: 3 }, { text: '薛瑞元', label: 'PER', start: 5, end: 8 },
              { text: '三月十五日', label: 'TIME', start: 9, end: 14 }
            ]
          }
        },
        {
          annotator: '113450022',
          answers: {
            sequence_tagging: [
              { text: '衛福部', label: 'ORG', start: 0, end: 3 }, { text: '薛瑞元', label: 'PER', start: 5, end: 8 },
              { text: '三月十五日', label: 'TIME', start: 9, end: 14 }
            ]
          }
        },
        {
          annotator: 'tony0950127',
          answers: {
            /* Disagreement: ends the TIME span one character early. */
            sequence_tagging: [
              { text: '衛福部', label: 'ORG', start: 0, end: 3 }, { text: '薛瑞元', label: 'PER', start: 5, end: 8 },
              { text: '三月十五', label: 'TIME', start: 9, end: 13 }
            ]
          }
        }
      ],
      'sequence-tagging-003': [
        {
          annotator: 'kioleemg12',
          answers: {
            sequence_tagging: [
              { text: '長庚醫院', label: 'ORG', start: 0, end: 4 }, { text: '陳日昌', label: 'PER', start: 11, end: 14 },
              { text: '桃園', label: 'LOC', start: 16, end: 18 }
            ]
          }
        },
        {
          annotator: '113450022',
          answers: {
            sequence_tagging: [
              { text: '長庚醫院', label: 'ORG', start: 0, end: 4 }, { text: '陳日昌', label: 'PER', start: 11, end: 14 },
              { text: '桃園', label: 'LOC', start: 16, end: 18 }
            ]
          }
        },
        {
          annotator: 'tony0950127',
          answers: {
            sequence_tagging: [
              { text: '長庚醫院', label: 'ORG', start: 0, end: 4 }, { text: '陳日昌', label: 'PER', start: 11, end: 14 },
              { text: '桃園', label: 'LOC', start: 16, end: 18 }
            ]
          }
        }
      ],
      'sequence-tagging-004': [
        {
          annotator: 'kioleemg12',
          answers: {
            sequence_tagging: [
              { text: 'TSMC', label: 'ORG', start: 16, end: 20 }, { text: 'Taipei', label: 'LOC', start: 43, end: 49 },
              { text: 'today', label: 'TIME', start: 50, end: 55 }
            ]
          }
        },
        {
          annotator: '113450022',
          answers: {
            sequence_tagging: [
              { text: 'TSMC', label: 'ORG', start: 16, end: 20 }, { text: 'Taipei', label: 'LOC', start: 43, end: 49 },
              { text: 'today', label: 'TIME', start: 50, end: 55 }
            ]
          }
        },
        {
          annotator: 'tony0950127',
          answers: {
            sequence_tagging: [
              { text: 'TSMC', label: 'ORG', start: 16, end: 20 }, { text: 'Taipei', label: 'LOC', start: 43, end: 49 },
              { text: 'today', label: 'TIME', start: 50, end: 55 }
            ]
          }
        }
      ]
    },

    T007: {
      'entity-recognition-001': [
        {
          annotator: 'kioleemg12',
          answers: {
            entity_recognition: [
              { text: '筆電', type: 'target' }, { text: '螢幕解析度', type: 'aspect' }, { text: '非常高', type: 'opinion' },
              { text: '色彩還原度', type: 'aspect' }, { text: '很好', type: 'opinion' },
              { text: '鍵盤手感', type: 'aspect' }, { text: '偏硬', type: 'opinion' }
            ]
          }
        },
        {
          annotator: '113450022',
          answers: {
            entity_recognition: [
              { text: '筆電', type: 'target' }, { text: '螢幕解析度', type: 'aspect' }, { text: '非常高', type: 'opinion' },
              { text: '色彩還原度', type: 'aspect' }, { text: '很好', type: 'opinion' },
              { text: '鍵盤手感', type: 'aspect' }, { text: '偏硬', type: 'opinion' }
            ]
          }
        },
        {
          annotator: 'tony0950127',
          answers: {
            entity_recognition: [
              { text: '筆電', type: 'target' }, { text: '螢幕解析度', type: 'aspect' }, { text: '非常高', type: 'opinion' },
              { text: '色彩還原度', type: 'aspect' }, { text: '很好', type: 'opinion' },
              { text: '鍵盤手感', type: 'aspect' }, { text: '偏硬', type: 'opinion' }
            ]
          }
        }
      ],
      'entity-recognition-002': [
        {
          annotator: 'kioleemg12',
          answers: {
            entity_recognition: [
              { text: '飯店', type: 'target' }, { text: '地理位置', type: 'aspect' }, { text: '絕佳', type: 'opinion' },
              { text: '房間', type: 'target' }, { text: '隔音效果', type: 'aspect' }, { text: '差', type: 'opinion' }
            ]
          }
        },
        {
          annotator: '113450022',
          answers: {
            entity_recognition: [
              { text: '飯店', type: 'target' }, { text: '地理位置', type: 'aspect' }, { text: '絕佳', type: 'opinion' },
              { text: '房間', type: 'target' }, { text: '隔音效果', type: 'aspect' }, { text: '差', type: 'opinion' }
            ]
          }
        },
        {
          annotator: 'tony0950127',
          answers: {
            /* Disagreement: misses the trailing 差/opinion entity. */
            entity_recognition: [
              { text: '飯店', type: 'target' }, { text: '地理位置', type: 'aspect' }, { text: '絕佳', type: 'opinion' },
              { text: '房間', type: 'target' }, { text: '隔音效果', type: 'aspect' }
            ]
          }
        }
      ],
      'entity-recognition-003': [
        {
          annotator: 'kioleemg12',
          answers: {
            entity_recognition: [
              { text: '餐廳', type: 'target' }, { text: '牛排', type: 'aspect' }, { text: '恰到好處', type: 'opinion' },
              { text: '服務速度', type: 'aspect' }, { text: '太慢', type: 'opinion' }
            ]
          }
        },
        {
          annotator: '113450022',
          answers: {
            entity_recognition: [
              { text: '餐廳', type: 'target' }, { text: '牛排', type: 'aspect' }, { text: '恰到好處', type: 'opinion' },
              { text: '服務速度', type: 'aspect' }, { text: '太慢', type: 'opinion' }
            ]
          }
        },
        {
          annotator: 'tony0950127',
          answers: {
            entity_recognition: [
              { text: '餐廳', type: 'target' }, { text: '牛排', type: 'aspect' }, { text: '恰到好處', type: 'opinion' },
              { text: '服務速度', type: 'aspect' }, { text: '太慢', type: 'opinion' }
            ]
          }
        }
      ]
    },

    T008: {
      'rel-001': [
        {
          annotator: 'kioleemg12',
          answers: {
            relation_identification: [
              { subj: '高血壓', rel: 'causes', obj: '動脈硬化' },
              { subj: '動脈硬化', rel: 'causes', obj: '冠狀動脈心臟病' },
              { subj: '動脈硬化', rel: 'causes', obj: '腦中風' },
              { subj: 'Amlodipine', rel: 'treats', obj: '高血壓' }
            ]
          }
        },
        {
          annotator: '113450022',
          answers: {
            relation_identification: [
              { subj: '高血壓', rel: 'causes', obj: '動脈硬化' },
              { subj: '動脈硬化', rel: 'causes', obj: '冠狀動脈心臟病' },
              { subj: '動脈硬化', rel: 'causes', obj: '腦中風' },
              { subj: 'Amlodipine', rel: 'treats', obj: '高血壓' }
            ]
          }
        },
        {
          annotator: 'tony0950127',
          answers: {
            relation_identification: [
              { subj: '高血壓', rel: 'causes', obj: '動脈硬化' },
              { subj: '動脈硬化', rel: 'causes', obj: '冠狀動脈心臟病' },
              { subj: '動脈硬化', rel: 'causes', obj: '腦中風' },
              { subj: 'Amlodipine', rel: 'treats', obj: '高血壓' }
            ]
          }
        }
      ],
      'rel-002': [
        {
          annotator: 'kioleemg12',
          answers: {
            relation_identification: [
              { subj: '糖尿病', rel: 'causes', obj: '糖尿病視網膜病變' },
              { subj: '糖尿病視網膜病變', rel: 'located_in', obj: '視網膜微血管' },
              { subj: '眼底鏡檢查', rel: 'diagnoses', obj: '糖尿病視網膜病變' },
              { subj: '雷射光凝固術', rel: 'treats', obj: '糖尿病視網膜病變' }
            ]
          }
        },
        {
          annotator: '113450022',
          answers: {
            relation_identification: [
              { subj: '糖尿病', rel: 'causes', obj: '糖尿病視網膜病變' },
              { subj: '糖尿病視網膜病變', rel: 'located_in', obj: '視網膜微血管' },
              { subj: '眼底鏡檢查', rel: 'diagnoses', obj: '糖尿病視網膜病變' },
              { subj: '雷射光凝固術', rel: 'treats', obj: '糖尿病視網膜病變' }
            ]
          }
        },
        {
          annotator: 'tony0950127',
          answers: {
            /* Disagreement: misses the treats triple. */
            relation_identification: [
              { subj: '糖尿病', rel: 'causes', obj: '糖尿病視網膜病變' },
              { subj: '糖尿病視網膜病變', rel: 'located_in', obj: '視網膜微血管' },
              { subj: '眼底鏡檢查', rel: 'diagnoses', obj: '糖尿病視網膜病變' }
            ]
          }
        }
      ],
      'rel-003': [
        {
          annotator: 'kioleemg12',
          answers: {
            relation_identification: [
              { subj: '氣喘', rel: 'causes', obj: '呼吸困難' },
              { subj: 'Budesonide', rel: 'treats', obj: '氣喘' },
              { subj: 'Budesonide', rel: 'prevents', obj: '氣喘' }
            ]
          }
        },
        {
          annotator: '113450022',
          answers: {
            relation_identification: [
              { subj: '氣喘', rel: 'causes', obj: '呼吸困難' },
              { subj: 'Budesonide', rel: 'treats', obj: '氣喘' },
              { subj: 'Budesonide', rel: 'prevents', obj: '氣喘' }
            ]
          }
        },
        {
          annotator: 'tony0950127',
          answers: {
            relation_identification: [
              { subj: '氣喘', rel: 'causes', obj: '呼吸困難' },
              { subj: 'Budesonide', rel: 'treats', obj: '氣喘' },
              { subj: 'Budesonide', rel: 'prevents', obj: '氣喘' }
            ]
          }
        }
      ]
    },

    T009: {
      'sum-001': [
        { annotator: 'kioleemg12', answers: { free_text: '台灣癌症存活率逾六成，但近半患者有情緒困擾。癌症希望基金會於台北設立專屬諮商所，提供每人最多六次免費心理諮商。' } },
        { annotator: '113450022', answers: { free_text: '台灣癌症存活率逾六成，但近半患者有情緒困擾。癌症希望基金會於台北設立專屬諮商所，提供每人最多六次免費心理諮商。' } },
        { annotator: 'tony0950127', answers: { free_text: '台灣癌症存活率逾六成，近半患者有情緒困擾，基金會提供免費心理諮商。' } }
      ],
      'sum-002': [
        { annotator: 'kioleemg12', answers: { free_text: '糖尿病治療以飲食與運動為基礎，藥物首選 Metformin，若不耐受可改用 SGLT-2 抑制劑或 GLP-1 促效劑。' } },
        { annotator: '113450022', answers: { free_text: '糖尿病治療以飲食與運動為基礎，藥物首選 Metformin，若不耐受可改用 SGLT-2 抑制劑或 GLP-1 促效劑。' } },
        { annotator: 'tony0950127', answers: { free_text: '糖尿病治療以飲食與運動為基礎，藥物首選 Metformin，若不耐受可改用 SGLT-2 抑制劑或 GLP-1 促效劑。' } }
      ],
      'sum-003': [
        { annotator: 'kioleemg12', answers: { free_text: '居家血壓監測建議早晚各量一次，休息五分鐘後測量並連續記錄七天。飲食建議採用得舒飲食法，每日鈉攝取控制在 2,300 毫克以下。' } },
        { annotator: '113450022', answers: { free_text: '居家血壓監測建議早晚各量一次，休息五分鐘後測量並連續記錄七天。飲食建議採用得舒飲食法，每日鈉攝取控制在 2,300 毫克以下。' } },
        { annotator: 'tony0950127', answers: { free_text: '居家血壓監測建議早晚各量一次，休息五分鐘後測量並連續記錄七天。飲食建議採用得舒飲食法，每日鈉攝取控制在 2,300 毫克以下。' } }
      ]
    },

    T010: {
      'med-001': [
        {
          annotator: 'kioleemg12',
          answers: {
            entity_recognition: [
              { text: '左心耳', type: 'BODY' }, { text: '左心房', type: 'BODY' }, { text: '心房', type: 'BODY' }, { text: '左心耳', type: 'BODY' },
              { text: '淤滯', type: 'SYMP' }, { text: '血栓', type: 'SYMP' }, { text: '血栓', type: 'SYMP' },
              { text: '腦部', type: 'BODY' }, { text: '器官', type: 'BODY' }, { text: '腦中風', type: 'DISE' }, { text: '全身性栓塞', type: 'DISE' }
            ],
            relation_identification: [
              { subj: '左心耳', rel: 'bodyLocation', obj: '左心房' },
              { subj: '左心耳', rel: 'causes', obj: '淤滯' },
              { subj: '左心耳', rel: 'causes', obj: '血栓' },
              { subj: '淤滯', rel: 'causes', obj: '血栓' },
              { subj: '血栓', rel: 'bodyLocation', obj: '腦部' },
              { subj: '血栓', rel: 'bodyLocation', obj: '器官' },
              { subj: '血栓', rel: 'adverseOutcome', obj: '腦中風' },
              { subj: '血栓', rel: 'adverseOutcome', obj: '全身性栓塞' }
            ]
          }
        },
        {
          annotator: '113450022',
          answers: {
            entity_recognition: [
              { text: '左心耳', type: 'BODY' }, { text: '左心房', type: 'BODY' }, { text: '心房', type: 'BODY' }, { text: '左心耳', type: 'BODY' },
              { text: '淤滯', type: 'SYMP' }, { text: '血栓', type: 'SYMP' }, { text: '血栓', type: 'SYMP' },
              { text: '腦部', type: 'BODY' }, { text: '器官', type: 'BODY' }, { text: '腦中風', type: 'DISE' }, { text: '全身性栓塞', type: 'DISE' }
            ],
            relation_identification: [
              { subj: '左心耳', rel: 'bodyLocation', obj: '左心房' },
              { subj: '左心耳', rel: 'causes', obj: '淤滯' },
              { subj: '左心耳', rel: 'causes', obj: '血栓' },
              { subj: '淤滯', rel: 'causes', obj: '血栓' },
              { subj: '血栓', rel: 'bodyLocation', obj: '腦部' },
              { subj: '血栓', rel: 'bodyLocation', obj: '器官' },
              { subj: '血栓', rel: 'adverseOutcome', obj: '腦中風' },
              { subj: '血栓', rel: 'adverseOutcome', obj: '全身性栓塞' }
            ]
          }
        },
        {
          annotator: 'tony0950127',
          answers: {
            entity_recognition: [
              { text: '左心耳', type: 'BODY' }, { text: '左心房', type: 'BODY' }, { text: '心房', type: 'BODY' }, { text: '左心耳', type: 'BODY' },
              { text: '淤滯', type: 'SYMP' }, { text: '血栓', type: 'SYMP' }, { text: '血栓', type: 'SYMP' },
              { text: '腦部', type: 'BODY' }, { text: '器官', type: 'BODY' }, { text: '腦中風', type: 'DISE' }, { text: '全身性栓塞', type: 'DISE' }
            ],
            /* Disagreement: misses the last adverseOutcome triple. */
            relation_identification: [
              { subj: '左心耳', rel: 'bodyLocation', obj: '左心房' },
              { subj: '左心耳', rel: 'causes', obj: '淤滯' },
              { subj: '左心耳', rel: 'causes', obj: '血栓' },
              { subj: '淤滯', rel: 'causes', obj: '血栓' },
              { subj: '血栓', rel: 'bodyLocation', obj: '腦部' },
              { subj: '血栓', rel: 'bodyLocation', obj: '器官' },
              { subj: '血栓', rel: 'adverseOutcome', obj: '腦中風' }
            ]
          }
        }
      ],
      'med-002': [
        {
          annotator: 'kioleemg12',
          answers: {
            entity_recognition: [
              { text: '胸痛', type: 'SYMP' }, { text: '急診', type: 'INST' }, { text: '心電圖', type: 'EXAM' }, { text: 'ST段上升', type: 'SYMP' },
              { text: '急性心肌梗塞', type: 'DISE' }, { text: '阿斯匹靈', type: 'DRUG' }, { text: '肝素', type: 'DRUG' }, { text: '心導管介入手術', type: 'TREAT' }
            ],
            relation_identification: [
              { subj: '心電圖', rel: 'typicalTest', obj: 'ST段上升' },
              { subj: 'ST段上升', rel: 'diagnosis', obj: '急性心肌梗塞' },
              { subj: '阿斯匹靈', rel: 'possibleTreatment', obj: '急性心肌梗塞' },
              { subj: '肝素', rel: 'possibleTreatment', obj: '急性心肌梗塞' }
            ]
          }
        },
        {
          annotator: '113450022',
          answers: {
            entity_recognition: [
              { text: '胸痛', type: 'SYMP' }, { text: '急診', type: 'INST' }, { text: '心電圖', type: 'EXAM' }, { text: 'ST段上升', type: 'SYMP' },
              { text: '急性心肌梗塞', type: 'DISE' }, { text: '阿斯匹靈', type: 'DRUG' }, { text: '肝素', type: 'DRUG' }, { text: '心導管介入手術', type: 'TREAT' }
            ],
            relation_identification: [
              { subj: '心電圖', rel: 'typicalTest', obj: 'ST段上升' },
              { subj: 'ST段上升', rel: 'diagnosis', obj: '急性心肌梗塞' },
              { subj: '阿斯匹靈', rel: 'possibleTreatment', obj: '急性心肌梗塞' },
              { subj: '肝素', rel: 'possibleTreatment', obj: '急性心肌梗塞' }
            ]
          }
        },
        {
          annotator: 'tony0950127',
          answers: {
            entity_recognition: [
              { text: '胸痛', type: 'SYMP' }, { text: '急診', type: 'INST' }, { text: '心電圖', type: 'EXAM' }, { text: 'ST段上升', type: 'SYMP' },
              { text: '急性心肌梗塞', type: 'DISE' }, { text: '阿斯匹靈', type: 'DRUG' }, { text: '肝素', type: 'DRUG' }, { text: '心導管介入手術', type: 'TREAT' }
            ],
            relation_identification: [
              { subj: '心電圖', rel: 'typicalTest', obj: 'ST段上升' },
              { subj: 'ST段上升', rel: 'diagnosis', obj: '急性心肌梗塞' },
              { subj: '阿斯匹靈', rel: 'possibleTreatment', obj: '急性心肌梗塞' },
              { subj: '肝素', rel: 'possibleTreatment', obj: '急性心肌梗塞' }
            ]
          }
        }
      ],
      'med-003': [
        {
          annotator: 'kioleemg12',
          answers: {
            entity_recognition: [
              { text: '糖尿病', type: 'DISE' }, { text: '血糖控制不佳', type: 'SYMP' }, { text: '視網膜病變', type: 'DISE' }, { text: '腎病變', type: 'DISE' },
              { text: '眼科', type: 'INST' }, { text: '眼底檢查', type: 'EXAM' }, { text: 'Metformin', type: 'DRUG' }
            ],
            relation_identification: [
              { subj: '糖尿病', rel: 'causes', obj: '視網膜病變' },
              { subj: '糖尿病', rel: 'causes', obj: '腎病變' },
              { subj: '眼底檢查', rel: 'typicalTest', obj: '視網膜病變' },
              { subj: 'Metformin', rel: 'possibleTreatment', obj: '糖尿病' }
            ]
          }
        },
        {
          annotator: '113450022',
          answers: {
            entity_recognition: [
              { text: '糖尿病', type: 'DISE' }, { text: '血糖控制不佳', type: 'SYMP' }, { text: '視網膜病變', type: 'DISE' }, { text: '腎病變', type: 'DISE' },
              { text: '眼科', type: 'INST' }, { text: '眼底檢查', type: 'EXAM' }, { text: 'Metformin', type: 'DRUG' }
            ],
            relation_identification: [
              { subj: '糖尿病', rel: 'causes', obj: '視網膜病變' },
              { subj: '糖尿病', rel: 'causes', obj: '腎病變' },
              { subj: '眼底檢查', rel: 'typicalTest', obj: '視網膜病變' },
              { subj: 'Metformin', rel: 'possibleTreatment', obj: '糖尿病' }
            ]
          }
        },
        {
          annotator: 'tony0950127',
          answers: {
            entity_recognition: [
              { text: '糖尿病', type: 'DISE' }, { text: '血糖控制不佳', type: 'SYMP' }, { text: '視網膜病變', type: 'DISE' }, { text: '腎病變', type: 'DISE' },
              { text: '眼科', type: 'INST' }, { text: '眼底檢查', type: 'EXAM' }, { text: 'Metformin', type: 'DRUG' }
            ],
            relation_identification: [
              { subj: '糖尿病', rel: 'causes', obj: '視網膜病變' },
              { subj: '糖尿病', rel: 'causes', obj: '腎病變' },
              { subj: '眼底檢查', rel: 'typicalTest', obj: '視網膜病變' },
              { subj: 'Metformin', rel: 'possibleTreatment', obj: '糖尿病' }
            ]
          }
        }
      ]
    },

    T011: {
      '00183': [
        { annotator: 'kioleemg12', answers: { single_label: 'contradiction' } },
        { annotator: '113450022', answers: { single_label: 'contradiction' } },
        { annotator: 'tony0950127', answers: { single_label: 'neutral' } }
      ],
      '00184': [
        { annotator: 'kioleemg12', answers: { single_label: 'contradiction' } },
        { annotator: '113450022', answers: { single_label: 'contradiction' } },
        { annotator: 'tony0950127', answers: { single_label: 'contradiction' } }
      ],
      '00185': [
        { annotator: 'kioleemg12', answers: { single_label: 'entailment' } },
        { annotator: '113450022', answers: { single_label: 'entailment' } },
        { annotator: 'tony0950127', answers: { single_label: 'entailment' } }
      ]
    },

    T012: {
      eac8d013: [
        { annotator: 'kioleemg12', answers: { free_text: '是的，這在癌友身上其實很常見，近半數癌症患者會出現明顯情緒困擾，大約 3 到 4 成會有焦慮或憂鬱反應，建議盡早尋求心理支持。' } },
        { annotator: '113450022', answers: { free_text: '是的，這在癌友身上其實很常見，近半數癌症患者會出現明顯情緒困擾，大約 3 到 4 成會有焦慮或憂鬱反應，建議盡早尋求心理支持。' } },
        { annotator: 'tony0950127', answers: { free_text: '是的，很常見，建議尋求心理支持。' } }
      ],
      b3f72c91: [
        { annotator: 'kioleemg12', answers: { free_text: '第二型糖尿病的第一線口服藥物通常是 Metformin，安全、便宜且不易造成低血糖，常見副作用是腸胃道不適。' } },
        { annotator: '113450022', answers: { free_text: '第二型糖尿病的第一線口服藥物通常是 Metformin，安全、便宜且不易造成低血糖，常見副作用是腸胃道不適。' } },
        { annotator: 'tony0950127', answers: { free_text: '第二型糖尿病的第一線口服藥物通常是 Metformin，安全、便宜且不易造成低血糖，常見副作用是腸胃道不適。' } }
      ],
      d9a14e57: [
        { annotator: 'kioleemg12', answers: { free_text: '建議每天早晚各量一次血壓，休息 5 分鐘後測量並連續記錄一週；飲食上採得舒飲食，鈉攝取每天不超過 2,300 毫克。' } },
        { annotator: '113450022', answers: { free_text: '建議每天早晚各量一次血壓，休息 5 分鐘後測量並連續記錄一週；飲食上採得舒飲食，鈉攝取每天不超過 2,300 毫克。' } },
        { annotator: 'tony0950127', answers: { free_text: '建議每天早晚各量一次血壓，休息 5 分鐘後測量並連續記錄一週；飲食上採得舒飲食，鈉攝取每天不超過 2,300 毫克。' } }
      ]
    },

    /* T014-T016: review-flow demo tasks (Phase 2). T014 keeps the dry_run
     * 3-annotator convention; T015-T016 are official_run tasks with a
     * single annotator per sample. T015 deliberately OMITS
     * ofs-05-not-submitted: a sample with no mock row renders no review
     * unit, which is exactly that sample's demo point. Answers align with
     * the submissions seedReviewFlowDemo() stages, so the list's answer
     * column and the derived unit status always describe the same value. */
    T014: {
      'dry-01-all-agree': [
        { annotator: 'kioleemg12', answers: { single_label: 'positive' } },
        { annotator: '113450022', answers: { single_label: 'positive' } },
        { annotator: 'tony0950127', answers: { single_label: 'positive' } }
      ],
      'dry-02-one-divergent': [
        { annotator: 'kioleemg12', answers: { single_label: 'neutral' } },
        { annotator: '113450022', answers: { single_label: 'neutral' } },
        { annotator: 'tony0950127', answers: { single_label: 'positive' } }
      ],
      'dry-03-dispute-open': [
        { annotator: 'kioleemg12', answers: { single_label: 'neutral' } },
        { annotator: '113450022', answers: { single_label: 'neutral' } },
        { annotator: 'tony0950127', answers: { single_label: 'neutral' } }
      ],
      'dry-04-dispute-resolved': [
        { annotator: 'kioleemg12', answers: { single_label: 'negative' } },
        { annotator: '113450022', answers: { single_label: 'neutral' } },
        { annotator: 'tony0950127', answers: { single_label: 'negative' } }
      ],
      'dry-05-pending-review': [
        { annotator: 'kioleemg12', answers: { single_label: 'positive' } },
        { annotator: '113450022', answers: { single_label: 'positive' } },
        { annotator: 'tony0950127', answers: { single_label: 'positive' } }
      ]
    },

    T015: {
      'ofs-01-agree-gold': [
        { annotator: 'kioleemg12', answers: { single_label: 'negative' } }
      ],
      'ofs-02-modified-dispute': [
        { annotator: 'kioleemg12', answers: { single_label: 'neutral' } }
      ],
      'ofs-03-arbitrated-gold': [
        { annotator: 'kioleemg12', answers: { single_label: 'positive' } }
      ],
      'ofs-04-pending-review': [
        { annotator: 'kioleemg12', answers: { single_label: 'positive' } }
      ]
    },

    T016: {
      'ofm-01-reviewer-corrects-b': [
        { annotator: 'kioleemg12', answers: { single_label: 'positive' } }
      ],
      'ofm-02-reviewer-accepts-a': [
        { annotator: 'kioleemg12', answers: { single_label: 'negative' } }
      ],
      'ofm-03-awaiting-arbitration': [
        { annotator: 'kioleemg12', answers: { single_label: 'neutral' } }
      ],
      'ofm-04-reviewer-bypass': [
        { annotator: 'kioleemg12', answers: { single_label: 'positive' } }
      ],
      'ofm-05-final-exception': [
        { annotator: 'kioleemg12', answers: { single_label: 'neutral' } }
      ]
    },

    T013: {
      'absa-001': [
        {
          annotator: 'kioleemg12',
          answers: {
            entity_recognition: [
              { text: 'Note 10 plus', type: 'Target' }, { text: '過熱問題', type: 'Aspect' },
              { text: '嚴重', type: 'Opinion' }, { text: '沒有這個問題', type: 'Opinion' }
            ],
            relation_identification: [
              { subj: 'Note 10 plus', rel: 'has_aspect', obj: '過熱問題' },
              { subj: 'Note 10 plus', rel: 'has_opinion', obj: '嚴重' },
              { subj: 'Note 10 plus', rel: 'has_opinion', obj: '沒有這個問題' }
            ],
            multi_dim: { valence: 3, arousal: 6 }
          }
        },
        {
          annotator: '113450022',
          answers: {
            entity_recognition: [
              { text: 'Note 10 plus', type: 'Target' }, { text: '過熱問題', type: 'Aspect' },
              { text: '嚴重', type: 'Opinion' }, { text: '沒有這個問題', type: 'Opinion' }
            ],
            relation_identification: [
              { subj: 'Note 10 plus', rel: 'has_aspect', obj: '過熱問題' },
              { subj: 'Note 10 plus', rel: 'has_opinion', obj: '嚴重' },
              { subj: 'Note 10 plus', rel: 'has_opinion', obj: '沒有這個問題' }
            ],
            multi_dim: { valence: 3, arousal: 6 }
          }
        },
        {
          annotator: 'tony0950127',
          answers: {
            /* Disagreement (this task has only one sample, so all three
               output types diverge here): misses the cross-utterance
               '沒有這個問題' opinion entity/relation and rates the dims
               differently. */
            entity_recognition: [
              { text: 'Note 10 plus', type: 'Target' }, { text: '過熱問題', type: 'Aspect' }, { text: '嚴重', type: 'Opinion' }
            ],
            relation_identification: [
              { subj: 'Note 10 plus', rel: 'has_aspect', obj: '過熱問題' },
              { subj: 'Note 10 plus', rel: 'has_opinion', obj: '嚴重' }
            ],
            multi_dim: { valence: 4, arousal: 5 }
          }
        }
      ]
    }
  };

  function meanStd(values) {
    if (values.length === 0) return { mean: 0, std: 0 };
    var mean = values.reduce(function (a, b) { return a + b; }, 0) / values.length;
    var variance = values.reduce(function (a, v) { return a + Math.pow(v - mean, 2); }, 0) / values.length;
    return { mean: mean, std: Math.sqrt(variance) };
  }
  function fmt2(n) {
    return Number(n).toFixed(2);
  }
  function countKeysForRow(outKey, answer) {
    switch (outKey) {
      case 'single_label':
        return answer ? [answer] : [];
      case 'multi_label':
        return Array.isArray(answer) ? answer : [];
      case 'sequence_tagging':
        return (Array.isArray(answer) ? answer : []).map(function (span) { return span.label; });
      case 'entity_recognition':
        return (Array.isArray(answer) ? answer : []).map(function (ent) { return ent.type; });
      case 'relation_identification':
        /* a toggled-off (null) relation type is excluded from stats */
        return (Array.isArray(answer) ? answer : []).map(function (tr) { return tr.rel; }).filter(Boolean);
      default:
        return [];
    }
  }

  /* Mean, SD (2 decimals) and the ±1.5 SD bounds (3 decimals) of one dimension;
   * '' when nobody scored it. A single-dimension task passes no name. */
  function dimensionStatsLine(name, answers, lang) {
    var values = answers.filter(function (answer) {
      return answer !== null && answer !== undefined && answer !== '' && !isNaN(Number(answer));
    }).map(Number);
    if (values.length === 0) return '';
    var stats = meanStd(values);
    var half = 1.5 * stats.std;
    var range = (stats.mean - half).toFixed(3) + '~' + (stats.mean + half).toFixed(3);
    if (lang === 'en') {
      return (name ? name + ': ' : '') + 'mean ' + fmt2(stats.mean) + ', SD ' + fmt2(stats.std) + ', ±1.5 SD range ' + range;
    }
    return (name ? name + '：' : '') + '平均 ' + fmt2(stats.mean) + '、標準差 ' + fmt2(stats.std) + '，±1.5 標準差範圍 ' + range;
  }

  /* FR-014F: label-distribution stats summary shared by the workspace
   * aggregate review card AND the annotation list's reviewer stats column
   * -- one algorithm per output-type category (not per task_id), one
   * implementation for both consumers so their numbers can never drift.
   * Rows are {answer, bypass} views; bypassed rows are excluded from every
   * computation. free_text has no numeric stats: returns null, and no
   * countable answer returns '', so each caller renders its own localized
   * placeholder. `lang` only picks the wording of the dimension stats. */
  /* 每個標籤被標了幾次，次數多的在前；評分與自由文字沒有標籤，回傳 null。 */
  function countReviewLabels(outKey, rows) {
    if (['single_label', 'multi_label', 'sequence_tagging', 'entity_recognition', 'relation_identification']
      .indexOf(outKey) === -1) return null;
    var items = [];
    var byName = {};
    rows.forEach(function (row) {
      if (row.bypass) return;
      countKeysForRow(outKey, row.answer).forEach(function (name) {
        if (!byName[name]) items.push(byName[name] = { name: name, count: 0 });
        byName[name].count += 1;
      });
    });
    return items.sort(function (a, b) { return b.count - a.count; });
  }

  function computeReviewStats(outKey, rows, lang) {
    var effectiveRows = rows.filter(function (row) { return !row.bypass; });
    switch (outKey) {
      case 'single_label':
      case 'multi_label':
      case 'sequence_tagging':
      case 'entity_recognition':
      case 'relation_identification': {
        return countReviewLabels(outKey, rows).map(function (item) {
          return item.name + '×' + item.count;
        }).join(' · ');
      }
      case 'single_dim':
        return dimensionStatsLine('', effectiveRows.map(function (row) { return row.answer; }), lang);
      case 'multi_dim': {
        /* One line per dimension in first-seen order (規格 04-01 §審核員的處理
         * 狀況與逐列統計 第 72 條). Labels are the config dimension names --
         * never a hardcoded per-task abbreviation. */
        var dimOrder = [];
        effectiveRows.forEach(function (row) {
          Object.keys(row.answer || {}).forEach(function (name) {
            if (dimOrder.indexOf(name) === -1) dimOrder.push(name);
          });
        });
        return dimOrder.map(function (name) {
          return dimensionStatsLine(name, effectiveRows.map(function (row) { return (row.answer || {})[name]; }), lang);
        }).filter(Boolean).join('\n');
      }
      case 'free_text':
        return null;
      default:
        return '';
    }
  }

  /* FR-014A: deviation coloring for single_dim/multi_dim result tags,
   * shared by the workspace aggregate review card AND the annotation
   * list's expanded annotator rows -- same single-source rationale as
   * computeReviewStats. Rows are {answer, bypass} views; returns the CSS
   * class for rows[rowIdx] ('' for bypassed rows and non-dimension types).
   * Ratio = |value - mean| / std against the non-bypassed rows; the worst
   * dimension decides: >1.5 red, >1 blue, else green (std=0 counts green). */
  function dimDeviationClass(outKey, rows, rowIdx) {
    if (outKey !== 'single_dim' && outKey !== 'multi_dim') return '';
    if (rows[rowIdx].bypass) return '';
    var activeRows = rows.filter(function (row) { return !row.bypass; });
    var maxRatio = 0;
    if (outKey === 'single_dim') {
      var values = activeRows
        .map(function (row) { return Number(row.answer); })
        .filter(function (v) { return !isNaN(v); });
      var stats = meanStd(values);
      var value = Number(rows[rowIdx].answer);
      if (isNaN(value)) return '';
      maxRatio = stats.std === 0 ? 0 : Math.abs(value - stats.mean) / stats.std;
    } else {
      Object.keys(rows[rowIdx].answer || {}).forEach(function (name) {
        var dimValues = activeRows
          .map(function (row) { return Number((row.answer || {})[name]); })
          .filter(function (v) { return !isNaN(v); });
        var dimStats = meanStd(dimValues);
        var dimValue = Number((rows[rowIdx].answer || {})[name]);
        if (isNaN(dimValue) || dimStats.std === 0) return;
        maxRatio = Math.max(maxRatio, Math.abs(dimValue - dimStats.mean) / dimStats.std);
      });
    }
    if (maxRatio > 1.5) return 'result-tag-red';
    if (maxRatio > 1) return 'result-tag-blue';
    return 'result-tag-green';
  }

  /* Getter for REVIEWER_MOCK_ROWS -- reads through the exported namespace
   * (not the closured local var) on every call, so a Playwright test can
   * override window.LabelSuiteAnnotationWorkspaceData.REVIEWER_MOCK_ROWS
   * via script injection and have the override actually take effect. */
  function getReviewerMockRows(taskId, sampleId) {
    var all = (global.LabelSuiteAnnotationWorkspaceData && global.LabelSuiteAnnotationWorkspaceData.REVIEWER_MOCK_ROWS) || {};
    var bySample = all[taskId];
    return (bySample && bySample[sampleId]) || [];
  }

  /* ---- Review unit enumeration (issue singyichen/label-suite#792, spec 015 FR-055) ------------
   * SINGLE SOURCE OF TRUTH for which sample x annotator rows are review
   * units: the union of this sample's REVIEWER_MOCK_ROWS demo rows and any
   * annotator who has a stored SUBMITTED answer for this run_type but no
   * mock row of their own. An annotator missing both seed sources (no mock
   * row, no stored submission) is still excluded -- v6.3.1's invariant is
   * unchanged. Consumed by listReviewUnits() below plus annotation-list.html
   * and annotation-workspace.config.js (design.md D1/D2), so the three
   * enumerations can never disagree again.
   *
   * Rows beyond the mock set are synthesized in the SAME shape mock rows
   * ship (`{ annotator, answers, bypass }`) via convertSubmissionAnswer(),
   * so every downstream consumer of a mock row (answer cells, stats) works
   * on either kind without a branch. Only submitted answers qualify --
   * getSubmission() already returns null for drafts. */
  function getReviewUnitRows(taskId, runType, sampleId, outKeys) {
    var mockRows = getReviewerMockRows(taskId, sampleId);
    var known = {};
    mockRows.forEach(function (row) { known[row.annotator] = true; });

    var prefix = taskId + '::annotator::' + runType + '::';
    var suffix = '::' + NO_REVIEWER;
    var extras = [];
    listSubmissionBucketKeys().forEach(function (key) {
      if (key.indexOf(prefix) !== 0 || key.slice(-suffix.length) !== suffix) return;
      var annotatorId = key.slice(prefix.length, key.length - suffix.length);
      if (known[annotatorId]) return;
      var submission = getSubmission(taskId, 'annotator', runType, sampleId, { annotatorId: annotatorId });
      if (!submission) return;
      known[annotatorId] = true;
      extras.push({ annotatorId: annotatorId, submission: submission });
    });
    extras.sort(function (a, b) {
      return a.annotatorId < b.annotatorId ? -1 : a.annotatorId > b.annotatorId ? 1 : 0;
    });

    var extraRows = extras.map(function (extra) {
      var answers = {};
      var bypass = {};
      (outKeys || []).forEach(function (outKey) {
        answers[outKey] = convertSubmissionAnswer(outKey, extra.submission);
        bypass[outKey] = !!(extra.submission.previewBypass && extra.submission.previewBypass[outKey]);
      });
      return { annotator: extra.annotatorId, answers: answers, bypass: bypass };
    });

    return mockRows.concat(extraRows);
  }

  /* Converts a submitted OutputAnswer (engine previewState/previewEntities/
   * previewTriples shape) into the SAME CompactAnswer shape
   * REVIEWER_MOCK_ROWS ships, shared by both the workspace's live
   * signed-in-annotator row and the official_run list's single
   * real-annotator row (FR-047; the row was keyed 'current' before v3.8.0). */
  function convertSubmissionAnswer(outKey, submission) {
    /* A bypassed output has no answer; whatever its control still shows, such
       as the midpoint of a score, is not one. */
    if (submission.previewBypass && submission.previewBypass[outKey]) submission = {};
    var ps = (submission.previewState && submission.previewState[outKey]) || {};
    switch (outKey) {
      case 'single_label':
        return ps.selected || null;
      case 'multi_label':
        return (Array.isArray(ps.selected) ? ps.selected : []).map(function (path) {
          return Array.isArray(path) ? path[path.length - 1] : String(path);
        });
      case 'single_dim':
        return ps.value != null ? Number(ps.value) : null;
      case 'multi_dim': {
        var dims = {};
        Object.keys(ps.dims || {}).forEach(function (name) { dims[name] = ps.dims[name].value; });
        return dims;
      }
      /* FR-052: `(start, end)` is authoritative and `text` is the
         denormalized slice at those offsets, carried because the review list
         and review card render it directly. The source text travels with the
         answer as `textKey` (stamped by the engine when the panel renders),
         so no caller has to supply a tokenization of its own any more. */
      case 'sequence_tagging': {
        var sourceText = typeof ps.textKey === 'string' ? ps.textKey : '';
        return (Array.isArray(ps.spans) ? ps.spans : []).map(function (span) {
          /* A pair's offsets count inside one of its two texts, so the span
             brings its own text and `textKey` cannot be sliced. */
          var out = {
            text: span.text != null ? span.text : sourceText.substring(span.start, span.end),
            label: span.label,
            start: span.start,
            end: span.end,
          };
          if (span.segment != null) out.segment = span.segment;
          if (span.utt_id != null) out.utt_id = span.utt_id;
          return out;
        });
      }
      case 'entity_recognition':
        /* Whatever the entity recorded about its place travels with it: the
         * merge key needs it. An entity without a place stays {text,type}. */
        return (submission.previewEntities || []).map(function (e) {
          var out = { text: e.text, type: e.type };
          if (e.start != null && e.end != null) {
            out.start = e.start;
            out.end = e.end;
          }
          if (e.segment != null) out.segment = e.segment;
          if (e.utt_id != null) out.utt_id = e.utt_id;
          return out;
        });
      case 'relation_identification':
        /* FR-098 §4: serialize the four offset fields plus relType
         * alongside the existing display strings, symmetric with the
         * rehydration side (tasks.md 2.3). `!= null` (not `||`) because
         * `start`/`end` legitimately land on 0, and a missing source key
         * (relType is absent, not null, on sources that never set it)
         * MUST still come out as an explicit `null`, not `undefined`. */
        return (submission.previewTriples || []).map(function (tr) {
          var out = {
            subj: tr.subj,
            rel: tr.rel,
            obj: tr.obj,
            relType: tr.relType != null ? tr.relType : null,
            subjStart: tr.subjStart != null ? tr.subjStart : null,
            subjEnd: tr.subjEnd != null ? tr.subjEnd : null,
            objStart: tr.objStart != null ? tr.objStart : null,
            objEnd: tr.objEnd != null ? tr.objEnd : null,
          };
          /* FR-107 (2): dialogue triples also keep their utterance ids. */
          if (tr.subjUttId != null || tr.objUttId != null) {
            out.subjUttId = tr.subjUttId != null ? tr.subjUttId : null;
            out.objUttId = tr.objUttId != null ? tr.objUttId : null;
          }
          ['subjSegment', 'objSegment', 'relStart', 'relEnd', 'relSegment', 'relUttId'].forEach(function (field) {
            if (tr[field] != null) out[field] = tr[field];
          });
          return out;
        });
      case 'free_text':
        return ps.text || '';
      default:
        return null;
    }
  }

  /* Where one mark is: its offsets, or its text when it has none, behind the
   * segment or utterance whenever that is recorded. */
  function placeKey(text, start, end, segment, uttId) {
    var source = segment != null ? segment : uttId;
    var place = start != null && end != null ? start + '::' + end : String(text);
    return source != null ? source + '::' + place : place;
  }

  /* The one definition of "the same item" (spec 04-02, difference comparison,
   * points 7 to 9), shared by the difference list, the dispute items and the
   * finalized answer. */
  function itemMergeKey(outKey, item) {
    if (outKey === 'multi_label' || !item) return String(item);
    if (outKey === 'relation_identification') {
      return [
        placeKey(item.subj, item.subjStart, item.subjEnd, item.subjSegment, item.subjUttId),
        placeKey(item.rel, item.relStart, item.relEnd, item.relSegment, item.relUttId),
        item.relType || '',
        placeKey(item.obj, item.objStart, item.objEnd, item.objSegment, item.objUttId),
      ].join('::');
    }
    return placeKey(item.text, item.start, item.end, item.segment, item.utt_id) + '::' +
      (outKey === 'sequence_tagging' ? item.label : item.type);
  }

  /* ---- Review unit (spec 015 v5.0.0, issue singyichen/label-suite#596 design.md D1) ------------
   * A review unit is `sample_id x annotator_id x run_type`: the same sample
   * annotated by three people is three independently reviewable units, in
   * BOTH run types. This replaces the run_type-branched review model, where
   * dry_run reviewed a merged consensus and official_run reviewed a single
   * annotator.
   *
   * issue singyichen/label-suite#596: the single-owner relay model has NO quorum concept -- FR-093
   * assigns exactly one reviewer per unit, so that reviewer's decision is
   * immediately decisive. The former five-state / min_reviewers model
   * (approved/modified as "decided but short of quorum" interim states,
   * majority-of-N convergence) is retired:
   *
   *   no annotator submission                          -> null
   *   submitted, reviewer has not submitted             -> pending
   *   reviewer decided `approve` on every outKey        -> finalized (terminal)
   *   reviewer decided `modify`/`bypass` on any outKey,
   *     dispute item(s) not fully resolved              -> disputed
   *   every dispute item resolved via arbitration
   *     (adopt_a/adopt_b) or the exception pool
   *     (adopt_annotator/adopt_reviewer/custom_answer/
   *     exclude_from_dataset, which has no gold value)  -> finalized (terminal)
   */
  var REVIEW_UNIT_STATUS = {
    PENDING: 'pending',
    DISPUTED: 'disputed',
    FINALIZED: 'finalized',
  };

  /* issue singyichen/label-suite#596 (design.md D2): three closed vocabularies the single-owner
   * relay model renders from -- MUST NOT be hardcoded as per-value branches
   * anywhere (Generalization-First). Declared here rather than
   * annotation-workspace.config.js, which is a page-script IIFE with no
   * export surface: cross-file consumers (config.js, list/detail pages) all
   * read them off window.LabelSuiteAnnotationWorkspaceData. */
  var REVIEW_DECISIONS = ['approve', 'modify', 'bypass'];
  var ARBITRATION_OUTCOMES = ['adopt_a', 'adopt_b', 'reject'];
  var EXCEPTION_POOL_ACTIONS = ['adopt_annotator', 'adopt_reviewer', 'custom_answer', 'exclude_from_dataset'];
  var REVIEW_ASSIGNMENT_GRANULARITY = { dry_run: 'per_sample', official_run: 'per_unit' };

  var ITEM_OUTPUT_TYPES = ['multi_label', 'sequence_tagging', 'entity_recognition', 'relation_identification'];

  /* The canonical form of one answer in the CompactAnswer shape, and the only
   * thing answers are compared by: its parts as [{ key, value, token }]. Two
   * parts are the same when key and token are.
   *   - item types: one part per merge key, so neither the order nor a repeat
   *     carries meaning, and a retag is another part;
   *   - multi_dim: one part per scored dimension;
   *   - every other type: at most one part, the value itself.
   * An absent value has no part. Scores keep STRICT equality on purpose: a
   * 0.1 nudge is still an edit. */
  function canonicalAnswer(outKey, answer) {
    if (ITEM_OUTPUT_TYPES.indexOf(outKey) >= 0) {
      var seen = {};
      return (Array.isArray(answer) ? answer : []).map(function (item) {
        var key = itemMergeKey(outKey, item);
        return { key: key, value: item, token: key };
      }).filter(function (part) {
        if (seen['key ' + part.key]) return false;
        seen['key ' + part.key] = true;
        return true;
      });
    }
    var values = outKey === 'multi_dim' ? answer || {} : {};
    if (outKey !== 'multi_dim') values[outKey] = answer;
    return Object.keys(values).filter(function (key) {
      return values[key] !== null && values[key] !== undefined;
    }).map(function (key) {
      return { key: key, value: values[key], token: values[key] };
    });
  }

  /* The canonical form as one string, for a caller that keeps an answer to
   * compare it later. */
  function answerToken(outKey, answer) {
    return JSON.stringify(canonicalAnswer(outKey, answer).map(function (part) {
      return JSON.stringify([part.key, part.token]);
    }).sort());
  }

  /* "Did the reviewer change the annotator's answer": every part that only one
   * side has, or that has another value there (spec 04-02, difference
   * comparison). `annotator` / `reviewer` is null where a side has none. */
  function compareOutputAnswer(outKey, annotatorAnswer, reviewerAnswer) {
    var annotatorParts = canonicalAnswer(outKey, annotatorAnswer);
    var reviewerParts = canonicalAnswer(outKey, reviewerAnswer);
    function partOf(parts, key) {
      return parts.filter(function (part) { return part.key === key; })[0] || { value: null, token: null };
    }
    var keys = annotatorParts.concat(reviewerParts).map(function (part) { return part.key; });
    var diffs = keys.filter(function (key, index) {
      return keys.indexOf(key) === index && partOf(annotatorParts, key).token !== partOf(reviewerParts, key).token;
    }).map(function (key) {
      return { key: key, annotator: partOf(annotatorParts, key).value, reviewer: partOf(reviewerParts, key).value };
    });
    return { equal: diffs.length === 0, diffs: diffs };
  }

  /* Every submitted reviewer decision on ONE annotator's work, prefix-scanned
   * the same way getSampleHistory() builds its trail: reading only the
   * signed-in reviewer's bucket would hide the peers whose disagreement is
   * exactly what makes a unit disputed. The reviewer id is the bucket key's
   * suffix (FR-049) -- dispute items need it to record WHOSE B value each
   * disagreement carries. */
  function readReviewerSubmissions(taskId, runType, sampleId, identity) {
    var prefix = reviewerBucketPrefix(taskId, runType, identity);
    return listSubmissionBucketKeys()
      .filter(function (key) { return key.indexOf(prefix) === 0; })
      .map(function (key) {
        var entry = readSubmissionBucket(key)[sampleId];
        if (!entry || entryStatus(entry) !== 'submitted') return null;
        return { reviewerId: key.slice(prefix.length), answers: entry.answers, submittedAt: entry.submittedAt || null };
      })
      .filter(function (submission) { return submission !== null; });
  }

  /* issue singyichen/label-suite#552 (FR-084): what the official_run annotator sees on a rework
   * todo -- every reviewer reject on this sample, with the reason that
   * reviewer typed (handleReviewSubmit persists `reasons` beside
   * `decisions`, issue singyichen/label-suite#551). "Rework todo" is read off the annotator's own
   * entry the same way entryStatus()/markSampleRejected() wrote it: status
   * 'pending' with a 'rejected' event as its latest history item. dry_run
   * has no rollback channel (FR-014I), so it never yields anything. */
  function getReworkReasons(taskId, runType, sampleId, identity) {
    if (runType !== 'official_run') return [];
    var entry = readSampleEntry(taskId, 'annotator', runType, sampleId, identity);
    if (!entry || entryStatus(entry) !== 'pending' || !Array.isArray(entry.history)) return [];
    var last = entry.history[entry.history.length - 1];
    if (!last || last.action !== 'rejected') return [];
    var rows = [];
    readReviewerSubmissions(taskId, runType, sampleId, identity).forEach(function (submission) {
      var decisions = (submission.answers && submission.answers.decisions) || {};
      var reasons = (submission.answers && submission.answers.reasons) || {};
      Object.keys(decisions).forEach(function (outKey) {
        if (decisions[outKey] !== 'reject') return;
        rows.push({ outKey: outKey, reason: reasons[outKey] || '', reviewerId: submission.reviewerId, at: submission.submittedAt });
      });
    });
    return rows;
  }

  /* FR-096 / AC-1.27 (design.md D5, Data Fairness NON-NEGOTIABLE): source
   * actions on the merged trail that count as "this sample's dry-run review
   * is settled" -- the same closed set annotation-history.js's
   * ACTION_LABEL/BADGE_CLASS render, minus the ones that never conclude a
   * unit (submitted/draft_saved/skipped/modified/bypassed/rejected). Reused
   * as-is rather than re-deriving it, so a new terminal action added there
   * is not silently invisible here.
   *
   * `modified` and `bypassed` are excluded together, because FR-092 gives
   * them the same standing: a reviewer's `modify` and `bypass` decisions do
   * not take effect, they only push the item into the dispute pool, and it
   * is the arbiter's `adjudicated` that settles it. Treating `modified` as
   * a settling action would feed the reviewer's proposed-but-not-effective
   * value back to the annotator as the "finalized result" (issue singyichen/label-suite#804). */
  var DRY_RUN_FEEDBACK_SOURCE_ACTIONS = {
    accepted: true,
    adjudicated: true,
    exception_resolved: true,
    excluded: true,
  };

  /* One feedback row per FR-096 point 2-4: my answer, the finalized result,
   * the settling action/decider, and the reason (if any) that action
   * carried. `null` when the sample's merged trail has no settling action
   * yet (round genuinely not concluded for this sample, e.g. a straggler
   * still in dispute past IAA confirmation) -- callers drop those instead
   * of rendering a half row. */
  function buildDryRunFeedbackRow(taskId, runType, sampleId, entry, identity) {
    /* issue singyichen/label-suite#1266: a missing viewer is now masked like an annotator, which
     * would hide the very settling events this row summarises. This is an
     * internal derivation, not a viewer read; the caller (getDryRunFeedback)
     * has already applied the FR-090 / FR-096 disclosure gate, so it reads
     * the unmasked trail with an explicit non-annotator viewer. */
    var decisive = getSampleHistory(taskId, runType, sampleId, identity, { role: 'system' }).filter(function (event) {
      return DRY_RUN_FEEDBACK_SOURCE_ACTIONS[event.action];
    });
    if (!decisive.length) return null;
    var last = decisive[decisive.length - 1];
    return {
      sampleId: sampleId,
      myAnswer: entry.answers || {},
      finalizedAnswer: last.result_snapshot || entry.answers || {},
      /* Unchanged only when every settling action on this sample was a
       * plain approve. `decisive` is already filtered through
       * DRY_RUN_FEEDBACK_SOURCE_ACTIONS, so a reviewer's `modified` can
       * never appear here (issue singyichen/label-suite#804) -- the non-approve settling actions
       * that do are 'adjudicated', 'exception_resolved' and 'excluded'. A
       * task with several output keys can carry one 'accepted' and one of
       * those for the same sample, and that sample is still a "被修改" row
       * for FR-096 point 1's count. */
      modified: decisive.some(function (event) { return event.action !== 'accepted'; }),
      action: last.action,
      actorId: last.actorId,
      reason: last.reason || null,
    };
  }

  /* The task's current trial round r, from the same field the annotation
   * pages read for "試標回合 R{n}"; defaults to 1 (issue singyichen/label-suite#834, design.md D1). */
  function currentTrialRound(taskId) {
    var detail = findTaskDetailProfile(taskId);
    var runs = detail && detail.materializedRuns;
    var round = runs && runs.dry_run && runs.dry_run.round;
    return round >= 1 ? round : 1;
  }

  /* label-suite/label-suite#282：任務目前的試標輪次，`currentTrialRound()` 的兄弟。
   * #170 讓每一輪的回合編號從 R1 重算，所以單一個回合號不再認得出一個回合
   * （規格 04-01 §試標歷史回饋 第 19 條：判定單位是「輪次 ＋ 回合」）。
   * 預設與 task-detail.html 的 getCurrentTrialCycle() 同樣是 1——種子資料沒有
   * trialCycle 這個欄位，只有退回草稿之後才會存進來。 */
  function currentTrialCycle(taskId) {
    var detail = findTaskDetailProfile(taskId);
    return Number(detail && detail.trialCycle) || 1;
  }

  /* Highest disclosable trial round per task status (design.md D2): the
   * in-progress round R{r} is never disclosable; every ended round is,
   * including after official_run starts. 0 = nothing disclosable. */
  var DISCLOSED_ROUND_OFFSET = {
    dry_run_in_progress: -1,
    waiting_iaa_confirmation: 0,
    official_run_in_progress: 0,
    completed: 0,
  };

  /* Single FR-096 reveal gate, shared by getDryRunFeedback() and the
   * pre-reveal history mask (issue singyichen/label-suite#1268). Returns the round an entry
   * belongs to when that round is disclosed, else null. An entry without a
   * round stamp (written before D1) is unrevealed while a round is in
   * progress (fail closed) and attributed to the current round otherwise
   * (design.md D4). */
  /* 某一輪已經建立過的最大回合號，從任務詳情的 trialRounds 推。那張表的每一筆
   * 自 #170 起都帶 `cycle`（task-detail.html 發佈回合時寫入）；種子資料的舊筆沒有
   * 這個欄位，一律當第 1 輪。回傳 null 表示那一輪在這份資料裡沒有任何回合。 */
  function maxRoundOfCycle(taskId, cycle) {
    var detail = findTaskDetailProfile(taskId);
    var rounds = (detail && detail.trialRounds) || [];
    var max = null;
    rounds.forEach(function (entry) {
      if ((Number(entry.cycle) || 1) !== cycle) return;
      var round = Number(entry.round);
      if (round >= 1 && (max === null || round > max)) max = round;
    });
    return max;
  }

  function disclosedTrialRound(taskId, trialCycle, trialRound) {
    var listEntry = findTaskListEntry(taskId);
    if (!listEntry) return null;
    var inProgress = listEntry.status === 'dry_run_in_progress';
    var currentCycle = currentTrialCycle(taskId);

    /* 輪次：沒蓋章的送出紀錄是 #282 之前寫的。維護者 2026-11-14 裁定：試標中時
       不揭露（第 23 條的保守做法），其餘情況歸第 1 輪——#170 之前只存在過
       那一輪。 */
    var cycle = trialCycle >= 1 ? trialCycle : inProgress ? null : 1;
    if (cycle === null || cycle > currentCycle) return null;

    if (cycle < currentCycle) {
      /* 已關閉的輪次：揭露，而且**不看任務現在是什麼狀態**。第 21 條逐項列舉
         了「不會被收回」的情況，其中包含「被退回草稿、開了新的一輪」——而退回
         草稿之後任務就是 `draft`，那個狀態不在下面的 offset 表裡。狀態檢查留在
         目前這一輪那條路上就好，不然第一輪的回饋會在「退回草稿、新一輪還沒發佈」
         那段視窗整段消失，正是本 issue 要修的第一個缺陷換一個狀態重演。
         上界用資料自己收：已關閉輪次建立過的最大回合號。不這樣做的話，這個分支
         的上界完全來自別頁的不變量（「只能從等待 IAA 確認退回」），哪天多一條從
         試標中關閉輪次的路徑，就會把進行中回合的資料揭露出去（第 16、22 條）。
         那一輪在資料裡查不到任何回合時（trialRounds 沒持久化）沿用原本的行為揭露，
         否則等於把第 21 條又關掉。
         回合號缺章就無從判定：那一輪的「目前回合」已經不存在，憑空歸一個號碼
         會把它併進別的回合的分母（第 24 條），所以保守不揭露。 */
      if (!(trialRound >= 1)) return null;
      var closedMax = maxRoundOfCycle(taskId, cycle);
      if (closedMax !== null && trialRound > closedMax) return null;
      return { cycle: cycle, round: trialRound };
    }

    /* 目前這一輪：照原本的 status offset。 */
    if (!Object.prototype.hasOwnProperty.call(DISCLOSED_ROUND_OFFSET, listEntry.status)) return null;
    var currentRound = currentTrialRound(taskId);
    var maxRound = currentRound + DISCLOSED_ROUND_OFFSET[listEntry.status];
    var round = trialRound >= 1 ? trialRound : inProgress ? null : currentRound;
    return round !== null && round <= maxRound ? { cycle: cycle, round: round } : null;
  }

  /* FR-096 試標歷史回饋 (Data Fairness NON-NEGOTIABLE): the annotator's own
   * dry-run feedback, gated PER ROUND IN THE DATA LAYER (issue singyichen/label-suite#834) -- rows
   * of the in-progress round are never returned, not merely hidden by the
   * UI (data that reaches the browser has already leaked). Includes every
   * submitted sample of each disclosed round, not only the modified ones,
   * so the caller can compute FR-096 point 1's per-round ratio over the
   * true denominator. Each row carries its `round`. An entry without a
   * round stamp (written before D1) is withheld while a round is in
   * progress (fail closed) and attributed to the current round otherwise
   * (design.md D4). Scoped to one annotatorId by construction (the bucket
   * key and getSampleHistory's reviewer-bucket prefix both key off it), so
   * another annotator's answers never enter the result. */
  function getDryRunFeedback(taskId, runType, identity) {
    if (runType !== 'dry_run') return [];
    var listEntry = findTaskListEntry(taskId);
    /* label-suite/label-suite#282：這裡不再按任務狀態早退。已關閉輪次的回饋
       在任何狀態下都該揭露（第 21 條，含 `draft`），逐筆由
       disclosedTrialRound() 判——它自己才知道那一筆屬於哪一輪。 */
    if (!listEntry) return [];
    var scopedIdentity = { annotatorId: (identity && identity.annotatorId) || DEFAULT_ANNOTATOR_ID };
    var bucket = readSubmissionBucket(submissionBucketKey(taskId, 'annotator', runType, scopedIdentity));
    var rows = [];
    Object.keys(bucket).forEach(function (sampleId) {
      var entry = bucket[sampleId];
      if (entryStatus(entry) !== 'submitted') return;
      var disclosed = disclosedTrialRound(taskId, entry.trialCycle, entry.trialRound);
      if (disclosed === null) return;
      var row = buildDryRunFeedbackRow(taskId, runType, sampleId, entry, scopedIdentity);
      if (!row) return;
      row.round = disclosed.round;
      /* label-suite/label-suite#282：每一列帶著它的輪次，呼叫端才分得出兩輪的
         同號回合（規格 04-01 第 24、25 條）。 */
      row.cycle = disclosed.cycle;
      rows.push(row);
    });
    return rows;
  }

  /* issue singyichen/label-suite#551: a reviewer's per-outKey approve/reject decision, persisted
   * alongside the answers payload (collectAnswerPayload adds `decisions`
   * for the reviewer role only). Absent on every pre-singyichen/label-suite#551 submission and on
   * every annotator submission -- both read as undefined, which every call
   * site below treats as "not a reject". */
  function reviewerOutKeyDecision(reviewerSubmission, outKey) {
    var decisions = reviewerSubmission.answers && reviewerSubmission.answers.decisions;
    return decisions && decisions[outKey];
  }

  /* issue singyichen/label-suite#551: sentinel dispute-item value for a reject decision that
   * carries no correction ("純退回"). Deliberately NOT the annotator's own
   * value or null -- both would let the item read as agreement or as "no
   * answer", when the actual fact is "this reviewer objected and proposed
   * nothing to replace it with". A dedicated marker keeps that fact
   * distinguishable through tallying, rendering and arbitration. */
  var PURE_REJECT_VALUE = ' __PURE_REJECT__';

  /* Decisions that must not read as agreement on an outKey just because
   * compareOutputAnswer() sees no diff: `modify`/`bypass` (FR-051, spec.md
   * line 740: "任一項決策為 `modify` 或 `bypass` → `disputed`" -- a same-value
   * `modify` or a `bypass` left on the pre-filled preview panel is still a
   * real decision, not agreement). `reject` has not been a selectable
   * REVIEW_DECISIONS value since issue singyichen/label-suite#596, and issue singyichen/label-suite#837 retired its last
   * demo-seed producer (T014 dry-05, rewritten to a `bypass`) -- no seed row
   * writes a reviewer-level `reject` decision anymore. `reject` stays listed
   * here anyway: a submission carrying one (pre-migration data, or a
   * directly-constructed submission such as
   * issue-804-group2-reject-emission-cleanup.spec.ts's pure-reject
   * arbitration fixture) must still force a dispute rather than silently
   * finalize. Shared by anyReviewerChanged() and getDisputeItems() so the
   * two stay a single source of truth for which decisions force a dispute. */
  var DISPUTE_FORCING_DECISIONS = { modify: true, bypass: true, reject: true };

  /* True when ANY reviewer's answer differs from the annotator's on ANY of
   * the task's output keys, OR any reviewer's decision on an outKey is in
   * DISPUTE_FORCING_DECISIONS. This single predicate picks the lane in
   * FR-051: false -> finalized (unanimous approve), true -> disputed until
   * resolved (design.md D1).
   *
   * issue singyichen/label-suite#750: `modify`/`bypass` were missing from this check entirely --
   * only `reject` was checked, so a same-value `bypass` or `modify` was
   * silently read as agreement and the unit finalized instead of disputed. */
  function anyReviewerChanged(annotatorSubmission, reviewerSubmissions, keys) {
    return reviewerSubmissions.some(function (reviewerSubmission) {
      return keys.some(function (outKey) {
        var equal = compareOutputAnswer(
          outKey,
          convertSubmissionAnswer(outKey, annotatorSubmission),
          convertSubmissionAnswer(outKey, reviewerSubmission.answers)
        ).equal;
        if (!equal) return true;
        var decision = reviewerOutKeyDecision(reviewerSubmission, outKey);
        return !!DISPUTE_FORCING_DECISIONS[decision];
      });
    });
  }

  /* Which of FR-051's two lanes the unit is on: 'same' when every reviewer
   * agreed with the annotator, 'differing' when at least one did not, null
   * while no reviewer has submitted (the lane is not decided yet).
   *
   * getReviewUnitStatus alone cannot answer this, because FINALIZED is
   * reachable from BOTH lanes -- unanimous agreement past the quorum, and a
   * resolved dispute. Anything drawing the unit's route needs the lane too.
   */
  function getReviewUnitLane(taskId, runType, sampleId, identity, outKeys) {
    var annotatorSubmission = getSubmission(taskId, 'annotator', runType, sampleId, identity);
    if (!annotatorSubmission) return null;
    var reviewerSubmissions = readReviewerSubmissions(taskId, runType, sampleId, identity);
    if (!reviewerSubmissions.length) return null;
    return anyReviewerChanged(
      annotatorSubmission, reviewerSubmissions, Array.isArray(outKeys) ? outKeys : []
    ) ? 'differing' : 'same';
  }

  /* Single predicate for "does this exception-pool or arbitration record
   * carry a value fit to read as this unit's answer" -- shared by
   * getReviewUnitStatus() (state derivation), listReviewPoolItems() (pool
   * queue membership) and annotation-list.html's getFinalizedOverwrites() /
   * getFinalizationSourceKeys() (value/badge consumption), so all four stop
   * independently re-deciding the same question (issue singyichen/label-suite#914).
   * `exclude_from_dataset` deliberately carries no `finalized_value` (D2's
   * absent-field sentinel, FR-063) -- callers must check that action
   * themselves before/instead of relying on this predicate, never through
   * it.
   *
   * `finalized_value: null` is legitimate almost everywhere it can occur:
   * arbitration's adopt_b on a `bypass` dispute item, and the exception
   * pool's `adopt_reviewer` when the reviewer value being adopted is itself
   * that same bypass-sourced `null`, both deliberately store `null` as the
   * design.md D3 "無法判定" sentinel and MUST NOT fall back to the
   * annotator's original answer (FR-095 point 2: adopt_reviewer 定案值為
   * 「修正值或『無法判定』」). The ONE exception is `custom_answer`
   * (issue singyichen/label-suite#914): its `null` instead means the project leader confirmed
   * without picking any answer from the reused config-driven control (D4
   * requires a real value from that outKey's legal answer space). Choosing
   * 「無法判定」 there is a real answer (spec 04-02 Q117), so that record says
   * so itself with `is_bypass`. Only `record.action ===
   * 'custom_answer'` carries that distinguishing field -- arbitration items
   * have none, so this check is inert for them. */
  function hasLegitimateFinalizedValue(record) {
    if (!record || !Object.prototype.hasOwnProperty.call(record, 'finalized_value')) return false;
    if (record.action === 'custom_answer' && record.finalized_value === null) return record.is_bypass === true;
    return true;
  }

  /* Derives the review unit's state from the annotator's submission plus the
   * assigned reviewer's decision (design.md D1, issue singyichen/label-suite#596). `outKeys` is
   * the task's composed output type list. Returns null when the annotator
   * has not submitted -- there is nothing to review yet.
   *
   * There is no quorum left to check (FR-093: exactly one reviewer per
   * unit) -- a submitted reviewer decision is immediately decisive:
   * unchanged on every outKey -> finalized; changed on any outKey
   * (`modify`/`bypass`) -> disputed until every dispute item resolves via
   * arbitration or the final exception pool. An excluded item has no gold
   * value and still counts as resolved (spec 04-02 Q54).
   *
   * The former resolveDisputeConvergence() majority-of-N convergence check
   * is gone entirely (issue singyichen/label-suite#903) -- it had no reviewer-count input left to
   * run on once FR-093 made every unit single-owner, and while it survived
   * as an export the annotation list still consulted it to pick a finalized
   * unit's displayed answer. There is no majority path left to fall back to.
   *
   * issue singyichen/label-suite#627 item 5: this derivation does not check whether the
   * reviewer(s) readReviewerSubmissions() finds are on the task's roster
   * or were actually assigned this unit -- it reads any reviewer bucket
   * under reviewerBucketPrefix(), keyed by whatever reviewerId wrote it.
   * That is deliberate: deriving a unit's status from what was submitted
   * is not the same job as gating who may see or submit it, and this
   * function does the former. getAssignedReviewUnits() is what filters
   * which units a reviewer's list page shows. A fixture that submits
   * under a reviewerId absent from the roster still produces a status
   * here -- expected, not a bug, but it means a test can accidentally
   * assert against a submission no live reviewer could have produced. */
  function getReviewUnitStatus(taskId, runType, sampleId, identity, outKeys) {
    var annotatorSubmission = getSubmission(taskId, 'annotator', runType, sampleId, identity);
    if (!annotatorSubmission) return null;

    var reviewerSubmissions = readReviewerSubmissions(taskId, runType, sampleId, identity);
    if (!reviewerSubmissions.length) return REVIEW_UNIT_STATUS.PENDING;

    var keys = Array.isArray(outKeys) ? outKeys : [];
    var exceptionPool = getExceptionPool(taskId, runType, sampleId, identity);

    if (!anyReviewerChanged(annotatorSubmission, reviewerSubmissions, keys)) {
      return REVIEW_UNIT_STATUS.FINALIZED;
    }

    var items = getDisputeItems(taskId, runType, sampleId, identity, keys);
    var arbState = getArbitrationState(taskId, runType, sampleId, identity);
    var allResolved = items.length > 0 && items.every(function (item) {
      return itemResolved(arbState[item.outKey + '::' + item.key], exceptionPoolRecordFor(exceptionPool, item));
    });
    return allResolved ? REVIEW_UNIT_STATUS.FINALIZED : REVIEW_UNIT_STATUS.DISPUTED;
  }

  /* FR-101 (issue singyichen/label-suite#908): annotator write-lock trigger, reused verbatim from
   * getReviewUnitStatus() rather than a second "does a reviewer decision
   * exist" check -- that function's own first line already requires a real
   * stored annotator submission (getSubmission(...) truthy) before it can
   * derive anything but null, so a unit only ever seeded through an FR-044a
   * demo-row reviewer decision (no real annotator submission underneath)
   * reads back as null here too, never FINALIZED. That is what exempts the
   * demo-row case for free, with no separate judgment path to fall out of
   * sync with the status derivation. outKeys come from
   * resolveTaskProfile(taskId).outputs, the same source the workspace host
   * itself uses to build the task's output type list. */
  function isAnnotatorWriteLocked(taskId, runType, sampleId, identity) {
    return getAnnotatorLockReason(taskId, runType, sampleId, identity) !== null;
  }

  /* FR-101 / AC-2.27 / AC-2.30 (issue singyichen/label-suite#1330): the single judgment behind every
   * annotator lock. 'finalized' = the official_run terminal lock (derived by
   * getReviewUnitStatus, takes precedence); 'under_review' = the V1
   * source-integrity lock -- a real annotator submission plus any formal
   * reviewer submission, in dry_run and official_run alike. An FR-044a
   * demo-row unit has no real annotator submission, so it reads null. */
  function getAnnotatorLockReason(taskId, runType, sampleId, identity) {
    var profile = resolveTaskProfile(taskId);
    var outKeys = (profile && profile.outputs || []).map(function (o) { return o.type; });
    if (runType === 'official_run' &&
        getReviewUnitStatus(taskId, runType, sampleId, identity, outKeys) === REVIEW_UNIT_STATUS.FINALIZED) {
      return 'finalized';
    }
    if (getSubmission(taskId, 'annotator', runType, sampleId, identity) &&
        readReviewerSubmissions(taskId, runType, sampleId, identity).length) {
      return 'under_review';
    }
    return null;
  }

  /* issue singyichen/label-suite#824 (FR-093 本版修訂 1): the key a sticky lookup is built on.
   * U+0000 appears in no sample or annotator id, so two different units
   * can never collide onto one entry the way a printable separator could
   * (an annotator id containing the separator would merge them). */
  function stickyUnitKey(sampleId, annotatorId) {
    return String(sampleId) + '\u0000' + String(annotatorId);
  }

  /* Deterministic tie-break for the shape FR-093 forbids -- two reviewers
   * holding a submitted review on ONE official_run unit. Earliest
   * submittedAt wins, a missing timestamp sorts last, and the reviewer id
   * breaks a remaining tie. Without a total order here the sticky owner
   * would follow listSubmissionBucketKeys()' scan order, and "恆為該送出者"
   * would silently depend on storage iteration. */
  function stickyPrecedes(candidate, held) {
    if (candidate.submittedAt !== held.submittedAt) {
      if (!candidate.submittedAt) return false;
      if (!held.submittedAt) return true;
      return candidate.submittedAt < held.submittedAt;
    }
    return String(candidate.reviewerId) < String(held.reviewerId);
  }

  /* issue singyichen/label-suite#824 (design.md D1): which review units already carry a stored
   * reviewer submission, as `{ stickyUnitKey(): reviewerId }`. This is the
   * whole fact stickiness needs -- no second, persisted assignment table,
   * which could contradict the submissions it claims to describe.
   *
   * Scanned once over every `taskId::reviewer::runType::annotator::reviewer`
   * bucket rather than by calling readReviewerSubmissions() per unit: same
   * prefix, same submitted-only condition (FR-062 -- a draft never sticks),
   * but O(bucket keys) instead of O(units x bucket keys). */
  function getStickyReviewers(taskId, runType) {
    var prefix = taskId + '::reviewer::' + runType + '::';
    var best = {};
    listSubmissionBucketKeys().forEach(function (key) {
      if (key.indexOf(prefix) !== 0) return;
      var tail = key.slice(prefix.length);
      var separator = tail.indexOf('::');
      if (separator < 0) return;
      var annotatorId = tail.slice(0, separator);
      var reviewerId = tail.slice(separator + 2);
      var bucket = readSubmissionBucket(key);
      Object.keys(bucket).forEach(function (sampleId) {
        if (entryStatus(bucket[sampleId]) !== 'submitted') return;
        var unitKey = stickyUnitKey(sampleId, annotatorId);
        var candidate = { reviewerId: reviewerId, submittedAt: bucket[sampleId].submittedAt || null };
        if (!best[unitKey] || stickyPrecedes(candidate, best[unitKey])) best[unitKey] = candidate;
      });
    });
    var stickyByUnit = {};
    Object.keys(best).forEach(function (unitKey) {
      stickyByUnit[unitKey] = best[unitKey].reviewerId;
    });
    return stickyByUnit;
  }

  /* issue singyichen/label-suite#913: the one unit's sticky owner, for callers that already have
   * a taskId/runType/sampleId/identity in hand (renderArbitrationCard's B
   * side, buildExceptionPoolItemRow's 採審核員答案) and need to pick the
   * right entry out of readReviewerSubmissions() instead of its [0] --
   * listSubmissionBucketKeys()' sort order, not FR-093's sticky owner. Goes
   * through getStickyReviewers()/stickyUnitKey() rather than a second
   * derivation, per FR-093's no-second-assignment-table rule. */
  function getStickyReviewerId(taskId, runType, sampleId, identity) {
    var annotatorId = (identity && identity.annotatorId) || DEFAULT_ANNOTATOR_ID;
    return getStickyReviewers(taskId, runType)[stickyUnitKey(sampleId, annotatorId)] || null;
  }

  /* issue singyichen/label-suite#596: the roster that decides assignment lives HERE, not at any
   * call site -- callers only ever need "which units is THIS reviewer
   * assigned", never the roster itself, so the source can change in one
   * place instead of every call site. issue singyichen/label-suite#617 is that change: FR-093
   * distributes review work "在被勾選的審核員之間平均分配", and 014
   * FR-010s-1 names `reviewer_ids` as that checked list, so the task's own
   * field is the roster. The REVIEWER_ROSTER demo seed remains the fallback
   * for tasks that seed no reviewer_ids -- dropping it would leave every
   * such task with no assignable reviewer instead of today's demo cast. */
  function taskReviewerRoster(taskId) {
    var profile = findTaskDetailProfile(taskId) || {};
    var moves = profile.reviewerMoves || [];
    /* 有異動紀錄時，空的名單就是大家都離開了，不退回示範名單。 */
    var ids = profile.reviewerIds && (profile.reviewerIds.length || moves.length)
      ? profile.reviewerIds
      : REVIEWER_ROSTER.map(function (r) { return r.id; });
    return global.LabelSuiteReviewOwners.stillIn(ids, moves);
  }

  /* 啟用中的仲裁者：勾選的人，扣掉停用與移除的。沒有這個欄位或是空的清單，就是沒有仲裁者（singyichen/label-suite#868）。 */
  function taskArbiterRoster(taskId) {
    var profile = findTaskDetailProfile(taskId);
    if (!profile || !Array.isArray(profile.arbiterIds)) return [];
    var known = REVIEWER_ROSTER.map(function (reviewer) { return reviewer.id; }).concat(profile.reviewerIds || []);
    return global.LabelSuiteReviewOwners.stillIn(
      profile.arbiterIds.filter(function (id) { return known.indexOf(id) >= 0; }), profile.reviewerMoves);
  }

  /* 審核員同時也是標記員時，他的標記員代碼；任務詳情存審核設定與名冊時一起存。
     PROTOTYPE-ONLY（sim_arbiter_annotated）：示範任務沒有這種人，由網址給標記員代碼，仲裁者就是他。 */
  function reviewerAnnotatorIds(taskId) {
    var profile = findTaskDetailProfile(taskId) || {};
    var demo = new URLSearchParams(global.location.search).get('sim_arbiter_annotated');
    var ids = Object.assign({}, profile.reviewerAnnotatorIds);
    if (demo) (profile.arbiterIds || []).forEach(function (id) { ids[id] = demo; });
    return ids;
  }

  /* 兩個代碼是不是同一個人：同一個帳號，或審核員自己的那一個標記員代碼。同名要不要加短碼看這個。 */
  function isSamePerson(taskId, idA, idB) {
    var accountOf = global.LabelSuiteReviewOwners.accountOf;
    var ids = reviewerAnnotatorIds(taskId);
    return accountOf(idA) === accountOf(idB) || ids[accountOf(idA)] === idB || ids[accountOf(idB)] === idA;
  }

  /* 誰可以裁定這個審核單位：清單、工作區、「快速審核」、指派與負責人裁定都問這裡，規則只寫在 shared/review-owners.js。
     任務詳情知道平台帳號能不能用，自己給 `activeArbiterIds`。 */
  function getUnitRulers(taskId, runType, sampleId, annotatorId, activeArbiterIds) {
    return global.LabelSuiteReviewOwners.whoRules({
      activeArbiterIds: activeArbiterIds || taskArbiterRoster(taskId),
      annotatorId: annotatorId,
      annotatorIdOf: reviewerAnnotatorIds(taskId),
      reviewedBy: readReviewerSubmissions(taskId, runType, sampleId, { annotatorId: annotatorId })
        .map(function (submission) { return submission.reviewerId; }),
    });
  }

  /* issue singyichen/label-suite#824 (FR-093 本版修訂 4): the read-only gate's membership test.
     Lives here, beside the roster the assignment itself is dealt from, so
     the workspace cannot answer "is this reviewer on the roster" from a
     second derivation that could drift from the first. */
  function isRosterReviewer(taskId, reviewerId) {
    return taskReviewerRoster(taskId).indexOf(reviewerId) >= 0;
  }

  /* 一個審核單位什麼時候送出、誰審的、第一次什麼時候審（規格 04-02 §審核指派 第 1、9 條）。改過再送不算新的一次，
     所以看歷程裡的第一次。示範的標記員列一開始就在，`arrivedAt` 是空字串。 */
  function getReviewUnitTimes(taskId, runType, sampleId, annotatorId) {
    var isSeeded = getReviewerMockRows(taskId, sampleId).some(function (row) { return row.annotator === annotatorId; });
    var reviewerId = getStickyReviewers(taskId, runType)[stickyUnitKey(sampleId, annotatorId)] || '';
    var review = reviewerId && readSampleEntry(
      taskId, 'reviewer', runType, sampleId, { annotatorId: annotatorId, reviewerId: reviewerId });
    var decision = ((review && review.history) || []).filter(function (event) { return REVIEW_DECISION_EVENT_ACTIONS[event.action]; })[0];
    return {
      sampleId: String(sampleId),
      annotatorId: annotatorId,
      arrivedAt: isSeeded ? '' : getSampleFirstSubmittedAt(taskId, runType, sampleId, annotatorId),
      reviewer: reviewerId,
      reviewedAt: (decision && decision.at) || (review && review.submittedAt) || '',
    };
  }

  /* 標記員第一次送出的時間；改過再送出一次也不變（規格 04-02 §儲存草稿與提交 第 8 條）。 */
  function getSampleFirstSubmittedAt(taskId, runType, sampleId, annotatorId) {
    var entry = readSampleEntry(taskId, 'annotator', runType, sampleId, { annotatorId: annotatorId });
    var event = ((entry && entry.history) || []).filter(function (item) { return item.action === 'submitted'; })[0];
    return entryStatus(entry) === 'submitted' ? (event && event.at) || entry.submittedAt || '' : '';
  }

  /* 這個任務每一個審核單位歸誰；沒有人接手的不在裡面。規則只寫在 shared/review-owners.js。
     `units` 要給全部的單位：誰手上有幾筆會影響下一筆給誰。 */
  function taskReviewAssignments(taskId, runType, units) {
    var profile = findTaskDetailProfile(taskId) || {};
    var stageId = runType === 'official_run' ? 'official' : 'r' + currentTrialRound(taskId);
    var owners = global.LabelSuiteReviewOwners.trace({
      runType: runType,
      units: units.map(function (unit) { return getReviewUnitTimes(taskId, runType, unit.sample_id, unit.annotator_id); }),
      moves: global.LabelSuiteReviewOwners.movesOf(profile.reviewerMoves, currentTrialCycle(taskId), stageId),
      activeIds: taskReviewerRoster(taskId),
      arbiterIds: taskArbiterRoster(taskId),
    });
    return units.map(function (unit, i) {
      return { sample_id: unit.sample_id, annotator_id: unit.annotator_id, reviewer_id: owners[i] };
    }).filter(function (assignment) { return !!assignment.reviewer_id; });
  }

  function getAssignedReviewUnits(taskId, runType, reviewerId, units) {
    return taskReviewAssignments(taskId, runType, units)
      .filter(function (assignment) { return assignment.reviewer_id === reviewerId; })
      .map(function (assignment) {
        return { sample_id: assignment.sample_id, annotator_id: assignment.annotator_id };
      });
  }

  /* ---- Dispute items (spec 015 v4.6.0, issue singyichen/label-suite#147 P3a) -------------------
   * A DisputeItem is ONE disagreed label/span/token inside a review unit,
   * not the whole unit: parts both sides agree on never enter the pool.
   * Derived at read time from the same FR-052 diffs getReviewUnitStatus()
   * consumes -- nothing is materialized, so the pool can never drift from
   * the status machine that says a unit is disputed. Items merge across
   * reviewers by `outKey + merge key`: the annotator's A value appears
   * once, and each disagreeing reviewer contributes a B value under their
   * id (agreeing reviewers stay out -- their consent is what the majority
   * convergence in P3c counts). Arbitration votes and the finalized value
   * are the only stored state, and they arrive in P3c. */
  /* 仲裁資格（規格 04-01 第 27 條）；單位是不是爭議中、還有沒有可以裁的項目由呼叫的人看。 */
  function isArbiterCandidate(taskId, runType, sampleId, identity) {
    return getUnitRulers(taskId, runType, sampleId, identity.annotatorId).arbiterIds.indexOf(identity.reviewerId) !== -1;
  }

  /* 他是啟用中的仲裁者，但標記過這個單位、沒有審過它，所以不能裁（規格 04-02 Q122）。 */
  function isAnnotatingArbiter(taskId, runType, sampleId, identity) {
    var owners = global.LabelSuiteReviewOwners;
    return taskArbiterRoster(taskId).indexOf(identity.reviewerId) !== -1 &&
      reviewerAnnotatorIds(taskId)[owners.accountOf(identity.reviewerId)] === identity.annotatorId &&
      !readReviewerSubmissions(taskId, runType, sampleId, { annotatorId: identity.annotatorId }).some(function (submission) {
        return owners.accountOf(submission.reviewerId) === owners.accountOf(identity.reviewerId);
      });
  }

  /* 還有沒有沒裁定過的爭議項。裁為兩者皆非的在等專案負責人處置，已經沒有東西可以裁（規格 04-01 第 26、78 條）。 */
  function hasOpenDispute(taskId, runType, sampleId, identity, outKeys) {
    var arbState = getArbitrationState(taskId, runType, sampleId, identity);
    var pool = getExceptionPool(taskId, runType, sampleId, identity);
    return getDisputeItems(taskId, runType, sampleId, identity, outKeys).some(function (item) {
      var stored = arbState[item.outKey + '::' + item.key];
      return !latestRejectVote(stored) && !itemResolved(stored, exceptionPoolRecordFor(pool, item));
    });
  }

  /* 一個審核單位目前的結果（規格 04-02 §仲裁版面 第 22 條、§最終例外池 第 11、12 條）：把裁定與例外處置放回標記員的答案，
     再拿掉用到的實體已經不在的關係。定稿卡、按下之前的說明、自訂答案給選的實體與試標回饋都用這一份。
     只算，不讀儲存：`unit` 是 { outKeys, annotator, reviewer, items, arbitration, pool }，前兩個是兩邊送出的內容。
     回傳
       answers          逐輸出類型的答案；還沒定案的爭議項不在裡面
       bypassed         定案為「無法判定」的輸出類型
       excluded         排除於資料集的爭議項
       settledEntities  已經定案的實體
       leftOut          因為用到的實體不在而一起不列入的關係
       followsEntities  關係識別跟著實體辨識變成「無法判定」 */
  function settleUnit(unit) {
    var out = { answers: {}, bypassed: {}, excluded: [], settledEntities: [], leftOut: [], followsEntities: false };
    var openEntities = [];
    var relations = [];
    var isListed = { multi_label: true, sequence_tagging: true, entity_recognition: true, relation_identification: true };
    function sideAnswer(side, outKey) {
      return side ? convertSubmissionAnswer(outKey, side) : null;
    }
    function isExcluded(record) { return !!record && record.action === 'exclude_from_dataset'; }
    unit.outKeys.forEach(function (outKey) {
      var answer = sideAnswer(unit.annotator, outKey);
      if (unit.annotator && (unit.annotator.previewBypass || {})[outKey]) out.bypassed[outKey] = true;
      /* 清單型的答案逐筆記著是誰的，關係才知道要看哪一邊的實體。 */
      var rows = isListed[outKey] ? (answer || []).map(function (value) { return { value: value, side: 'annotator' }; }) : null;
      var custom = null;
      unit.items.filter(function (item) { return item.outKey === outKey; }).forEach(function (item) {
        var isWhole = item.key === outKey;
        var record = exceptionPoolRecordFor(unit.pool, item);
        var stored = unit.arbitration[outKey + '::' + item.key];
        var isDisposed = isExcluded(record) || hasLegitimateFinalizedValue(record);
        var isRuled = !isDisposed && !!stored && !!stored.finalized_by && hasLegitimateFinalizedValue(stored);
        if (isDisposed && record.action === 'custom_answer') { custom = record; return; }
        if (isExcluded(record)) out.excluded.push(item);
        var value = isExcluded(record) ? null : isDisposed ? record.finalized_value : isRuled ? stored.finalized_value : null;
        var vote = isRuled && (stored.votes || []).filter(function (entry) { return entry.arbiter_id === stored.finalized_by; }).pop();
        var side = (isDisposed ? record.action === 'adopt_reviewer' : !!vote && vote.choice === 'adopt_b') ? 'reviewer' : 'annotator';
        if (isWhole && !isExcluded(record) && (isDisposed || isRuled)) {
          if (value === null || value === undefined) out.bypassed[outKey] = true; else delete out.bypassed[outKey];
        }
        if (outKey === 'entity_recognition' && !isDisposed && !isRuled) {
          [item.annotatorValue].concat(Object.keys(item.reviewerValues || {}).map(function (id) { return item.reviewerValues[id]; }))
            .forEach(function (each) { openEntities = openEntities.concat(each || []); });
        }
        if (isWhole) {
          if (rows) rows = (value || []).map(function (each) { return { value: each, side: side }; });
          else answer = value;
        } else if (rows) {
          rows = rows.filter(function (row) { return itemMergeKey(outKey, row.value) !== item.key; });
          if (value !== null && value !== undefined) rows.push({ value: value, side: side });
        } else if (outKey === 'multi_dim') {
          answer = Object.assign({}, answer);
          if (value === null || value === undefined) delete answer[item.key]; else answer[item.key] = value;
        } else {
          answer = value;
        }
      });
      if (custom) {
        delete out.bypassed[outKey];
        if (custom.is_bypass) out.bypassed[outKey] = true;
        out.excluded = out.excluded.filter(function (item) { return item.outKey !== outKey; });
        if (rows) rows = (custom.finalized_value || []).map(function (each) { return { value: each, side: 'custom' }; });
        else answer = custom.finalized_value;
        if (outKey === 'relation_identification') unit = Object.assign({}, unit, { offered: custom.offered_entities });
        if (outKey === 'entity_recognition') openEntities = [];
      }
      if (rows && out.bypassed[outKey]) rows = [];
      if (outKey === 'relation_identification') relations = rows;
      out.answers[outKey] = rows ? rows.map(function (row) { return row.value; }) : out.bypassed[outKey] ? null : answer;
    });
    if (unit.outKeys.indexOf('entity_recognition') === -1) return out;
    out.settledEntities = out.answers.entity_recognition.slice();
    if (unit.outKeys.indexOf('relation_identification') === -1) return out;

    var isRelationExcluded = out.excluded.some(function (item) { return item.key === 'relation_identification'; });
    var isRuledBypass = out.bypassed.entity_recognition && !((unit.annotator || {}).previewBypass || {}).entity_recognition;
    if (out.bypassed.entity_recognition && !isRelationExcluded) {
      out.followsEntities = isRuledBypass;
      out.bypassed.relation_identification = true;
      out.answers.relation_identification = [];
      return out;
    }
    /* 「用到」看那一側自己的答案：主體或客體在同一個位置有實體才算；沒有位置的、本來就對不到的都不算。類型不看。 */
    var sides = {
      annotator: sideAnswer(unit.annotator, 'entity_recognition'), reviewer: sideAnswer(unit.reviewer, 'entity_recognition'),
      custom: unit.offered,
    };
    function has(list, relation, part) {
      var start = relation[part + 'Start'], end = relation[part + 'End'];
      if (start == null || end == null) return false;
      var place = placeKey('', start, end, relation[part + 'Segment'], relation[part + 'UttId']);
      return (list || []).some(function (entity) {
        return entity.start != null && entity.end != null && placeKey('', entity.start, entity.end, entity.segment, entity.utt_id) === place;
      });
    }
    var staying = out.settledEntities.concat(openEntities);
    var kept = relations.filter(function (row) {
      var isOut = ['subj', 'obj'].some(function (part) {
        return has(sides[row.side], row.value, part) && !has(staying, row.value, part);
      });
      if (isOut) out.leftOut.push(row.value);
      return !isOut;
    });
    out.answers.relation_identification = kept.map(function (row) { return row.value; });
    return out;
  }

  /* 存下來的一個單位，加上還沒送出的選擇。`pending` 是 { votes: { itemId: { choice, value } }, pool: { 鍵: 紀錄 } }，
     照現在選的算；`votes` 裡選了兩者皆非的還沒有定案。 */
  function getUnitResult(taskId, runType, sampleId, identity, outKeys, pending) {
    var arbitration = Object.assign({}, getArbitrationState(taskId, runType, sampleId, identity));
    var votes = (pending && pending.votes) || {};
    Object.keys(votes).forEach(function (itemId) {
      var vote = { arbiter_id: 'pending', choice: votes[itemId].choice };
      arbitration[itemId] = votes[itemId].choice === 'reject' ? { votes: [vote] }
        : { votes: [vote], finalized_by: 'pending', finalized_value: votes[itemId].value === undefined ? null : votes[itemId].value };
    });
    var review = ownerReviewerSubmission(taskId, runType, sampleId, identity);
    return settleUnit({
      outKeys: outKeys,
      annotator: getSubmission(taskId, 'annotator', runType, sampleId, identity),
      reviewer: review && review.answers,
      items: getDisputeItems(taskId, runType, sampleId, identity, outKeys),
      arbitration: arbitration,
      pool: Object.assign({}, getExceptionPool(taskId, runType, sampleId, identity), pending && pending.pool),
    });
  }

  /* 一筆關係只寫三個詞，不寫位置：`左心耳→位於→心房`。 */
  function relationShortText(relation) {
    return ['subj', 'rel', 'obj'].map(function (part) {
      var word = String(relation[part] == null ? '' : relation[part]).replace(/\s*\((?:#[^()]*|\d+\s*,\s*\d+)\)$/, '');
      return relation[part + 'Segment'] != null ? word.replace(/\s+\S+$/, '') : word;
    }).join('→');
  }

  /* 任一方不在最終答案裡的關係，要說的那一句（第 22 條）。工作區、任務詳情與試標回饋用同一組字；沒有就是空字串。 */
  var LEFT_OUT_TEXTS = {
    zh: { before: '用到這些實體的 {n} 筆關係會一起不進最終答案：{list}', after: '{relation}：用到的實體不在最終答案裡，一起不列入',
      follows: '{relation}一併記為無法判定，共用{entity}的理由。', comma: '、' },
    en: { before: 'Relations that will also leave the final answer because they use these entities: {n} ({list})',
      after: '{relation}: left out because an entity it uses is not in the final answer',
      follows: '{relation} is marked undecidable too and shares the reason given for {entity}.', comma: ', ' },
  };
  function followsText(lang) {
    var types = global.OUTPUT_TYPE_REGISTRY || {};
    function name(outKey) { return (types[outKey] || {})[lang] || outKey; }
    return LEFT_OUT_TEXTS[lang].follows.replace('{relation}', name('relation_identification')).replace('{entity}', name('entity_recognition'));
  }
  function describeLeavingRelations(result, lang) {
    var words = LEFT_OUT_TEXTS[lang];
    if (result.followsEntities) return followsText(lang);
    if (!result.leftOut.length) return '';
    return words.before.replace('{n}', String(result.leftOut.length))
      .replace('{list}', function () { return result.leftOut.map(relationShortText).join(words.comma); });
  }
  /* 定稿之後的說法：一筆關係一列。 */
  function listLeftRelations(result, lang) {
    if (result.followsEntities) return [followsText(lang)];
    return result.leftOut.map(function (relation) {
      return LEFT_OUT_TEXTS[lang].after.replace('{relation}', function () { return relationShortText(relation); });
    });
  }

  /* 理由裡的 [[段落標題]] 是引用說明的一段。標記清單的試標回饋做成按得開的連結；其他地方寫標題，不留方括號。 */
  function reasonText(reason) {
    return String(reason || '').replace(/\[\[([^\]\r\n]+)\]\]/g, function (_match, title) { return title.trim(); });
  }

  /* 選定的各項合起來要符合作答規則（規格 04-02 §仲裁版面 第 19 條）：範圍不得重疊（序列標註一律，實體辨識看任務允不允許），
     標籤不得超過最多可選數量。`chosen` 是這次選的 [{ item, value }]，已經定案的項目一起看；只查各項之間，
     「無法裁決」是整個輸出類型一項，不查。回傳 [{ reason: 'overlap' | 'too_many', max, itemIds }]，itemIds 是這次選的那幾項。 */
  function findRulingConflicts(taskId, runType, sampleId, identity, outputs, chosen) {
    var arbState = getArbitrationState(taskId, runType, sampleId, identity);
    var pool = getExceptionPool(taskId, runType, sampleId, identity);
    var submission = getSubmission(taskId, 'annotator', runType, sampleId, identity);
    var idOf = function (item) { return item.outKey + '::' + item.key; };
    var chosenIds = chosen.map(function (entry) { return idOf(entry.item); });
    var conflicts = [];
    (outputs || []).forEach(function (output) {
      var outKey = output.type, config = output.config || {};
      var isSpan = outKey === 'sequence_tagging' || (outKey === 'entity_recognition' && config.allow_overlapping !== true);
      var max = outKey === 'multi_label' ? Number(config.max_selections) || 0 : 0;
      if (!isSpan && !max) return;
      var items = getDisputeItems(taskId, runType, sampleId, identity, [outKey]);
      if (items.some(function (item) { return item.key === outKey; })) return;
      var kept = chosen.filter(function (entry) { return entry.item.outKey === outKey; }).map(function (entry) {
        return { id: idOf(entry.item), value: entry.value };
      });
      items.forEach(function (item) {
        if (chosenIds.indexOf(idOf(item)) !== -1) return;
        var record = exceptionPoolRecordFor(pool, item) || arbState[idOf(item)];
        if (record && record.action !== 'exclude_from_dataset' && record.finalized_value != null) kept.push({ id: '', value: record.finalized_value });
      });
      kept = kept.filter(function (entry) { return entry.value != null; });
      var named = {};
      if (max) {
        var disputed = items.map(function (item) { return item.key; });
        var agreed = (convertSubmissionAnswer(outKey, submission) || []).filter(function (label) {
          return disputed.indexOf(itemMergeKey(outKey, label)) === -1;
        }).length;
        if (agreed + kept.length > max) kept.forEach(function (entry) { named[entry.id] = true; });
      } else {
        kept.forEach(function (a, i) {
          kept.slice(i + 1).forEach(function (b) {
            if (a.value.start == null || b.value.start == null || (a.value.segment || 0) !== (b.value.segment || 0) ||
              (a.value.utt_id || '') !== (b.value.utt_id || '')) return;
            if (a.value.start < b.value.end && b.value.start < a.value.end) named[a.id] = named[b.id] = true;
          });
        });
      }
      var itemIds = Object.keys(named).filter(Boolean);
      if (itemIds.length) conflicts.push({ reason: max ? 'too_many' : 'overlap', max: max, itemIds: itemIds });
    });
    return conflicts;
  }

  function getDisputeItems(taskId, runType, sampleId, identity, outKeys) {
    var annotatorSubmission = getSubmission(taskId, 'annotator', runType, sampleId, identity);
    if (!annotatorSubmission) return [];

    var reviewerSubmissions = readReviewerSubmissions(taskId, runType, sampleId, identity);
    var byId = {};
    var order = [];
    (Array.isArray(outKeys) ? outKeys : []).forEach(function (outKey) {
      var annotatorAnswer = convertSubmissionAnswer(outKey, annotatorSubmission);
      reviewerSubmissions.forEach(function (submission) {
        var diffs = compareOutputAnswer(
          outKey,
          annotatorAnswer,
          convertSubmissionAnswer(outKey, submission.answers)
        ).diffs;
        /* issue singyichen/label-suite#750 (extends issue singyichen/label-suite#551's `reject` case): a `bypass` left on
           the annotator's own value, or a `modify` left at that same value,
           produces no FR-052 diff (the compared value is unchanged), so
           compareOutputAnswer() has nothing to report -- synthesize one
           whole-outKey diff so the decision still becomes an arbitrable
           dispute item instead of silently vanishing (anyReviewerChanged()
           already routes the unit to `disputed` for every
           DISPUTE_FORCING_DECISIONS member; without this, `bypass`/`modify`
           would have no item left to resolve that dispute with).
           Granularity is the outKey itself (there is no differing sub-key
           to point at), matching the single_label/free_text "no merge key"
           shape.
           `reviewer: null` for `bypass` -- design.md D2's "bypass 不存值"
           makes an absent value the reliable bypass signal, the same
           null/'' reading arbitrationBChoiceText() and formatDisputeValue()
           already use, so the B choice renders as 無法判定 without needing
           the PURE_REJECT_VALUE sentinel. `reviewer: annotatorAnswer` for
           `modify` -- the reviewer did submit a real replacement value, it
           merely equals the annotator's. The `reject` branch below no
           longer has a demo-seed producer: issue singyichen/label-suite#837 retired T014 dry-05,
           the last seed row that wrote a reviewer-level `reject` decision,
           rewriting it to a `bypass`. The branch and PURE_REJECT_VALUE stay
           live for a directly-constructed `reject` submission
           (pre-migration data, or
           issue-804-group2-reject-emission-cleanup.spec.ts's pure-reject
           arbitration fixture), which DISPUTE_FORCING_DECISIONS still
           routes here. */
        /* issue singyichen/label-suite#753: `bypass` is decided by the DECISION, never by the diff.
           FR-061 point 2 (spec.md:779) says B's rendering "必須依決策來源動態
           決定" and that adopting a bypassed B "定案值記為無法判定，不得回填
           標記員原答案" -- so the bypass branch must override whatever the
           FR-052 comparison produced, not merely fill in for an empty one.
           Gating it on `!diffs.length` assumed design.md D2's "bypass 不存值"
           kept a bypassed answer out of the comparison, but D2 only governs
           `values`, and convertSubmissionAnswer() compares `previewState` --
           which collectAnswerPayload() clones unconditionally, so a reviewer
           who edits the panel and then bypasses still produces a diff and
           leaks that edit into both the B label and finalized_value.
           `modify` and `reject` stay gated: their diff, when there is one,
           already holds the reviewer's real replacement value. */
        var decision = reviewerOutKeyDecision(submission, outKey);
        if (decision === 'bypass') {
          diffs = [{ key: outKey, annotator: annotatorAnswer, reviewer: null }];
        } else if (!diffs.length) {
          if (decision === 'modify') {
            diffs = [{ key: outKey, annotator: annotatorAnswer, reviewer: annotatorAnswer }];
          } else if (decision === 'reject') {
            diffs = [{ key: outKey, annotator: annotatorAnswer, reviewer: PURE_REJECT_VALUE }];
          }
        }
        diffs.forEach(function (diff) {
          var id = outKey + '::' + diff.key;
          if (!byId[id]) {
            byId[id] = { outKey: outKey, key: diff.key, annotatorValue: diff.annotator, reviewerValues: {} };
            order.push(id);
          }
          byId[id].reviewerValues[submission.reviewerId] = diff.reviewer;
        });
      });
    });
    return order.map(function (id) { return byId[id]; });
  }

  /* ---- Arbitration state (spec 015 v4.8.0, issue singyichen/label-suite#147 P3c) ---------------
   * The ONLY stored dispute state: arbitration votes and the finalized value
   * (DisputeItem entity, FR-059). Everything else stays derived. Each dispute
   * ITEM lives under its own localStorage key
   * (`labelsuite.wsArbitration.<bucketKey>::<sampleId>::<itemId>`), NOT one
   * shared blob (issue singyichen/label-suite#319, same-shape fix as singyichen/label-suite#283's wsSubmissions split):
   * the bucket key (task × run_type × annotator) deliberately excludes
   * reviewerId so multiple arbiters share a bucket, and one bucket also
   * spans every sample/item of that annotator's review units -- splitting
   * only at the singyichen/label-suite#283 bucket granularity would still let two arbiters
   * finalizing DIFFERENT samples (or items) in the same bucket clobber each
   * other's whole-blob snapshot. Item-level keys make concurrent writes to
   * different items non-overlapping by construction; two arbiters racing the
   * SAME item still last-write-wins, the same accepted caveat as singyichen/label-suite#283. The
   * bare legacy whole-blob key is fanned out once at boot by
   * migrateLegacyArbitrationStore(). */
  var ARBITRATION_STORAGE_KEY = 'labelsuite.wsArbitration';
  var ARBITRATION_KEY_PREFIX = 'labelsuite.wsArbitration.';

  function arbitrationBucketKey(taskId, runType, identity) {
    identity = identity || {};
    return taskId + '::' + runType + '::' + (identity.annotatorId || DEFAULT_ANNOTATOR_ID);
  }

  function arbitrationItemKey(bucketKey, sampleId, itemId) {
    return bucketKey + '::' + sampleId + '::' + itemId;
  }

  function readArbitrationItem(itemKey) {
    try {
      var raw = global.localStorage.getItem(ARBITRATION_KEY_PREFIX + itemKey);
      var parsed = raw ? JSON.parse(raw) : null;
      /* A key holding "null" (or any non-object) degrades to "no item"
         instead of throwing downstream, mirroring readSubmissionBucket's
         tolerance for corrupt content. */
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function writeArbitrationItem(itemKey, item) {
    try {
      global.localStorage.setItem(ARBITRATION_KEY_PREFIX + itemKey, JSON.stringify(item));
    } catch (e) {
      /* storage unavailable: same silent-tolerant stance as writeSubmissionBucket */
    }
  }

  /* Item keys currently in storage, for getArbitrationState's prefix scan.
   * Sorted for the same cross-browser determinism reason as
   * listSubmissionBucketKeys (localStorage.key(i) order is implementation-
   * defined). */
  function listArbitrationItemKeys() {
    var keys = [];
    try {
      for (var i = 0; i < global.localStorage.length; i++) {
        var key = global.localStorage.key(i);
        if (key && key.indexOf(ARBITRATION_KEY_PREFIX) === 0) {
          keys.push(key.slice(ARBITRATION_KEY_PREFIX.length));
        }
      }
    } catch (e) {
      /* storage unavailable: nothing to list */
    }
    return keys.sort();
  }

  /* One-shot fan-out of the pre-issue-singyichen/label-suite#319 whole-blob arbitration store into
   * per-item keys, mirroring migrateLegacySubmissionStore(). Existing
   * per-item keys win over the legacy copy; the legacy key is removed either
   * way. */
  function migrateLegacyArbitrationStore() {
    try {
      var raw = global.localStorage.getItem(ARBITRATION_STORAGE_KEY);
      if (!raw) return;
      var store = JSON.parse(raw);
      if (store && typeof store === 'object') {
        Object.keys(store).forEach(function (bucketKey) {
          var bucket = store[bucketKey];
          if (!bucket || typeof bucket !== 'object') return;
          Object.keys(bucket).forEach(function (sampleId) {
            var items = bucket[sampleId];
            if (!items || typeof items !== 'object') return;
            Object.keys(items).forEach(function (itemId) {
              var itemKey = arbitrationItemKey(bucketKey, sampleId, itemId);
              if (!global.localStorage.getItem(ARBITRATION_KEY_PREFIX + itemKey)) {
                writeArbitrationItem(itemKey, items[itemId]);
              }
            });
          });
        });
      }
      global.localStorage.removeItem(ARBITRATION_STORAGE_KEY);
    } catch (e) {
      /* corrupt legacy blob or unavailable storage: drop it rather than
         blocking boot */
      try {
        global.localStorage.removeItem(ARBITRATION_STORAGE_KEY);
      } catch (e2) {
        /* storage unavailable: nothing to clean up */
      }
    }
  }

  /* Returns { [itemId]: { votes: [{arbiter_id, choice, voted_at}],
   * finalized_value?, finalized_by? } } for one review unit; itemId is the
   * getDisputeItems() identity `outKey::key`. */
  function getArbitrationState(taskId, runType, sampleId, identity) {
    var prefix = arbitrationBucketKey(taskId, runType, identity) + '::' + sampleId + '::';
    var result = {};
    listArbitrationItemKeys().forEach(function (key) {
      if (key.indexOf(prefix) !== 0) return;
      var item = readArbitrationItem(key);
      if (item) result[key.slice(prefix.length)] = item;
    });
    return result;
  }

  /* ---- Final exception pool (design.md D2, issue singyichen/label-suite#596) -------------------
   * Read-only awareness for getReviewUnitStatus(): an item resolved via
   * `exclude_from_dataset` counts as settled there although it produces no
   * gold value (FR-063). The write path (FR-095's project-leader
   * resolution screen) lands in group 6; this only reads whatever is
   * already stored, addressed the same `task_id x run_type x annotator_id x
   * sample_id` way every other review-unit bucket is (matching
   * arbitrationBucketKey()), as ONE blob per unit keyed by itemId
   * `outKey::key` (composite outputs) or bare outKey (scalar outputs,
   * legacy records, whole-output custom_answer):
   * `{ [key]: [{ resolver_id, action, finalized_value?, reason,
   * resolved_at }] }`, oldest first: a later disposition of the same item is
   * appended and the newest one counts. */
  var EXCEPTION_POOL_KEY_PREFIX = 'labelsuite.wsExceptionPool.';

  function exceptionPoolKey(taskId, runType, sampleId, identity) {
    return arbitrationBucketKey(taskId, runType, identity) + '::' + sampleId;
  }

  function getExceptionPool(taskId, runType, sampleId, identity) {
    var versions = getExceptionPoolVersions(taskId, runType, sampleId, identity);
    var pool = {};
    Object.keys(versions).forEach(function (key) { pool[key] = versions[key][versions[key].length - 1]; });
    return pool;
  }

  function getExceptionPoolVersions(taskId, runType, sampleId, identity) {
    try {
      var raw = global.localStorage.getItem(
        EXCEPTION_POOL_KEY_PREFIX + exceptionPoolKey(taskId, runType, sampleId, identity)
      );
      var parsed = (raw && JSON.parse(raw)) || {};
      /* A browser may still hold the former single record per key. */
      Object.keys(parsed).forEach(function (key) { parsed[key] = [].concat(parsed[key]); });
      return parsed;
    } catch (e) {
      return {};
    }
  }

  /* issue singyichen/label-suite#1151: a pool record settles ONE dispute item. It is keyed by the
   * itemId `outKey::key` (a multi_label unit can carry several rejected
   * items); a record keyed by the bare outKey is the legacy whole-output
   * shape and still closes every item of that outKey. This is the single
   * lookup every per-item consumer goes through. */
  function exceptionPoolRecordFor(pool, item) {
    return pool[exceptionPoolKeyFor(item)] || pool[item.outKey] || null;
  }

  /* Every disposition of one item, oldest first. */
  function exceptionPoolVersionsFor(versions, item) {
    return versions[exceptionPoolKeyFor(item)] || versions[item.outKey] || [];
  }

  /* The key a disposition for `item` is written under. An output with no
   * merge-key concept (item.key === item.outKey: single_label, free_text, ...)
   * has exactly one item, so it keeps the bare outKey and the legacy record
   * shape; composite outputs get the itemId `outKey::key`. */
  function exceptionPoolKeyFor(item) {
    return item.key === item.outKey ? item.outKey : item.outKey + '::' + item.key;
  }

  /* All records that touch `outKey`: the bare legacy record plus every
   * itemId-keyed one, as [{ poolKey, itemKey, record }]. itemKey is null for
   * the bare record. For consumers that aggregate per output type. */
  function exceptionPoolEntries(pool, outKey) {
    var prefix = outKey + '::';
    return Object.keys(pool).filter(function (poolKey) {
      return !!pool[poolKey] && (poolKey === outKey || poolKey.indexOf(prefix) === 0);
    }).map(function (poolKey) {
      return {
        poolKey: poolKey,
        itemKey: poolKey === outKey ? null : poolKey.slice(prefix.length),
        record: pool[poolKey],
      };
    });
  }

  /* Demo identity for the one role this prototype never lets the visitor
   * pick via query params (task 6.2 does not extend resolveIdentity() --
   * no test or UI need names a second project leader): mirrors
   * task-detail.html's ROLE_SELF_EMAIL.project_leader convention so a
   * `resolver_id` reads as the same demo account across pages. */
  var DEFAULT_PROJECT_LEADER_ID = 'mandy@labelsuite.io';

  /* Final exception pool WRITE path (FR-095, issue singyichen/label-suite#596, task 6.2). The read
   * side above (getExceptionPool) and getReviewUnitStatus() already existed
   * and are untouched -- this is the only function that ever writes a
   * poolRecord, one per dispute item (itemId `outKey::key`, or a bare
   * outKey for the legacy whole-output shape), merged into the same blob getExceptionPool
   * reads. Shape matches design.md D2 exactly: `finalized_value` is the
   * absent-field sentinel for `exclude_from_dataset` (FR-063 -- an excluded
   * item produces no gold value), never `null`.
   *
   * Also appends ONE history event (FR-086/FR-095 closing line) into the
   * ANNOTATOR's bucket -- same resolution markSampleRejected/
   * appendSampleTimelineEvent use for a reviewer/arbiter act on someone
   * else's unit (comment at appendSampleTimelineEvent above), and the same reason
   * getSampleHistory's FR-062 masking only admits a `submitted` reviewer
   * bucket. An empty `reason` is a LEGAL input (`reason || ''` below): spec
   * 04-02 §例外處置畫面的外殼 point 4 makes all four dispositions' reasons
   * optional and point 5 forbids gating Confirm on the field, so there is no
   * UI gate left for this layer to lean on -- label-suite/label-suite#187
   * removed the one issue singyichen/label-suite#920 had put there. This layer
   * writes what it is given, unchanged. */
  function resolveExceptionPoolItem(taskId, runType, sampleId, identity, key, action, value, reason, offeredEntities) {
    var versions = getExceptionPoolVersions(taskId, runType, sampleId, identity);
    var record = {
      resolver_id: DEFAULT_PROJECT_LEADER_ID,
      action: action,
      reason: reason || '',
      resolved_at: new Date().toISOString(),
    };
    if (action !== 'exclude_from_dataset') record.finalized_value = value;
    if (action === 'custom_answer' && value === null) record.is_bypass = true;
    /* 關係的自訂答案另外記下當時給他選的實體，之後才看得出哪一筆用到不在的實體。 */
    if (offeredEntities) record.offered_entities = offeredEntities;
    versions[key] = (versions[key] || []).concat(record);
    try {
      global.localStorage.setItem(
        EXCEPTION_POOL_KEY_PREFIX + exceptionPoolKey(taskId, runType, sampleId, identity),
        JSON.stringify(versions)
      );
    } catch (e) {
      /* storage unavailable: same silent-tolerant stance as writeArbitrationItem */
    }

    var bucketKey = submissionBucketKey(taskId, 'annotator', runType, identity);
    var bucket = readSubmissionBucket(bucketKey);
    var entry = bucket[sampleId];
    if (!entry) {
      entry = { status: 'pending', answers: {} };
      bucket[sampleId] = entry;
    }
    appendHistoryEvent(
      entry,
      action === 'exclude_from_dataset' ? 'excluded' : 'exception_resolved',
      'project_leader',
      'exception pool resolved: ' + key,
      DEFAULT_PROJECT_LEADER_ID,
      { reason: reason || '' }
    );
    writeSubmissionBucket(bucketKey, bucket);
  }

  /* Writes one arbiter's complete pass over a unit's open dispute items:
   * `decisions` is [{itemId, choice: ARBITRATION_OUTCOMES, value, reason}]
   * where `value` is the concrete winning value for adopt_a/adopt_b
   * (adopt_a -> annotatorValue, adopt_b -> the reviewer value) and null for
   * `reject`. The prototype has a single arbiter per claim, so each
   * adopt_a/adopt_b vote finalizes its item immediately.
   *
   * issue singyichen/label-suite#596 (FR-061 point 3, design.md D2): `reject` (兩者皆非) is NOT a
   * finalization -- it records the arbiter's vote and reason like any other
   * choice, but deliberately leaves finalized_value/finalized_by unset. An
   * absent field is D2's chosen sentinel ("欄位不存在是天然的哨兵", the same
   * convention `bypass` uses for `values[outKey]`), not `null`: the pool
   * queue this feeds (task 6.2) and getReviewUnitStatus()'s allResolved
   * check both read "no finalized_by" as "still open", which is exactly
   * reject's status until a project leader resolves it (D2's exceptionPool
   * record, written only by task 6.2 -- never here).
   *
   * A resubmission by the same arbiter (issue singyichen/label-suite#199: double-click /
   * re-trigger) overwrites that arbiter's existing votes[] entry in place
   * instead of appending a duplicate -- finalized_value/finalized_by are
   * already last-write-wins for the same item, so votes[] must stay one
   * entry per arbiter to match. */

  /* issue singyichen/label-suite#754: the definitive result for the 'adjudicated' history event,
     reusing the SAME buildResultSnapshot(payload) shape (previewState /
     previewEntities / previewTriples) that every other settling action
     already writes -- FR-096's dry-run feedback (buildDryRunFeedbackRow())
     runs BOTH myAnswer and finalizedAnswer through convertSubmissionAnswer(),
     which reads that exact shape, so `adjudicated` must match it too instead
     of the lossy CompactAnswer shape `decision.value` carries.
     `adopt_a` finalizes to the annotator's own submitted payload,
     `adopt_b` to the unit's one assigned reviewer's submitted payload
     (FR-093's sticky owner, via getStickyReviewerId() -- leftover data can
     leave more than one reviewerSubmission on a unit, so `[0]`'s bucket-key
     sort order is not unambiguous; issue singyichen/label-suite#975). `reject` ("兩者皆非") finalizes to
     nothing, matching design.md D2's "bypass 不存值" convention: returning
     null here means appendSampleTimelineEvent's `resultSnapshot || null`
     leaves `result_snapshot` off the event entirely (appendHistoryEvent's
     `!= null` filter), the same "absent, not a stored null" outcome bypass
     already gets. */
  function arbitrationFinalizedSnapshot(taskId, runType, sampleId, identity, choice) {
    if (choice === 'adopt_a') {
      var annotatorAnswers = getSubmission(taskId, 'annotator', runType, sampleId, identity);
      return annotatorAnswers ? buildResultSnapshot(annotatorAnswers) : null;
    }
    if (choice === 'adopt_b') {
      var reviewerSubmission = ownerReviewerSubmission(taskId, runType, sampleId, identity);
      return reviewerSubmission ? buildResultSnapshot(reviewerSubmission.answers) : null;
    }
    return null;
  }

  function ownerReviewerSubmission(taskId, runType, sampleId, identity) {
    var reviewerSubmissions = readReviewerSubmissions(taskId, runType, sampleId, identity);
    var stickyReviewerId = getStickyReviewerId(taskId, runType, sampleId, identity);
    return (stickyReviewerId && reviewerSubmissions.filter(function (s) {
      return s.reviewerId === stickyReviewerId;
    })[0]) || reviewerSubmissions[0] || null;
  }

  /* Shared vote write for submitArbitration() and submitLeaderAdjudication():
     one record shape so FR-051 derivation and the queues need no branch.
     `source` is stamped only for a non-reviewer origin ('leader'). */
  function recordArbitrationVote(bucketKey, sampleId, arbiterId, decision, source) {
    var itemKey = arbitrationItemKey(bucketKey, sampleId, decision.itemId);
    var item = readArbitrationItem(itemKey) || { votes: [] };
    var vote = { arbiter_id: arbiterId, choice: decision.choice, voted_at: new Date().toISOString() };
    /* Q45 (label-suite/label-suite#170) 第 8 條: the reason goes into the
       ruling record 「允許空白」, and the candidate table dictionary has the
       column NOT NULL allowing an empty string -- so write it unconditionally
       rather than dropping the key. Written here, not behind a `source`
       branch, to keep this function's one-record-shape contract; every
       consumer already reads it as `reason || ''` or through a fallback. */
    vote.reason = decision.reason || '';
    if (source) vote.source = source;
    if (decision.leaderReason) vote.leader_reason = decision.leaderReason;
    var existingIndex = -1;
    item.votes.forEach(function (v, i) {
      if (v.arbiter_id === arbiterId) existingIndex = i;
    });
    if (existingIndex === -1) {
      item.votes.push(vote);
    } else {
      item.votes[existingIndex] = vote;
    }
    if (decision.choice === 'reject') {
      delete item.finalized_value;
      delete item.finalized_by;
    } else {
      item.finalized_value = decision.value;
      item.finalized_by = arbiterId;
    }
    writeArbitrationItem(itemKey, item);
  }

  function submitArbitration(taskId, runType, sampleId, identity, decisions) {
    var bucketKey = arbitrationBucketKey(taskId, runType, identity);
    var arbiterId = (identity && identity.reviewerId) || DEFAULT_REVIEWER_ID;
    (decisions || []).forEach(function (decision) {
      recordArbitrationVote(bucketKey, sampleId, arbiterId, decision);
      /* FR-089 / AC-3.50 (new in v4.61.0): before this version arbitration
         was the only terminal action in the workspace that left no trace in
         history at all -- votes and finalized_value were written, and the
         歷程 tab showed nothing. One event per finalized item, because the
         reason is asked per item. */
      appendSampleTimelineEvent(
        taskId, runType, sampleId, 'adjudicated', 'reviewer',
        decision.reason, '', identity,
        undefined, arbitrationFinalizedSnapshot(taskId, runType, sampleId, identity, decision.choice), decision.itemId
      );
    });
  }

  /* 負責人裁定（規格 03-03 §負責人裁定，singyichen/label-suite#1120）：只有這個單位沒有仲裁者可以裁時才寫入。
     `activeArbiterIds` 是任務詳情給的啟用中仲裁者（平台帳號停用的不算）；不給就看名冊。每一個決定都成立才寫，
     A／B 的值在這裡推導，不收呼叫的人給的。decisions = [{ annotatorId, itemId, choice, reason }]。 */
  function submitLeaderAdjudication(taskId, runType, sampleId, decisions, activeArbiterIds) {
    var rulerIsArbiter = (Array.isArray(decisions) ? decisions : []).some(function (decision) {
      return !!decision && getUnitRulers(taskId, runType, sampleId, decision.annotatorId, activeArbiterIds).arbiterIds.length > 0;
    });
    if (rulerIsArbiter) return { ok: false, error: 'arbiter_roster_not_empty' };
    var listEntry = findTaskListEntry(taskId);
    var outKeys = (listEntry && listEntry.outputTypes) || [];
    var planned = [];
    var valid = Array.isArray(decisions) && decisions.length > 0 && decisions.every(function (decision) {
      if (!decision || !decision.annotatorId) return false;
      if (ARBITRATION_OUTCOMES.indexOf(decision.choice) === -1) return false;
      /* Q45 (label-suite/label-suite#170): 第 7 條 says a missing reason must
         not block the submit, and 第 8 條 allows the field to be written
         blank, so this is no longer a validity condition. Enabling the UI's
         confirm alone would not have been enough -- this guard refused the
         whole call with `adjudication_refused`. The exception-pool
         resolution's own reason requirement is a different step (clause 4
         sends a 「兩者皆非」 item there) and is untouched. */
      var identity = { annotatorId: decision.annotatorId };
      if (getReviewUnitStatus(taskId, runType, sampleId, identity, outKeys) !== REVIEW_UNIT_STATUS.DISPUTED) return false;
      var item = getDisputeItems(taskId, runType, sampleId, identity, outKeys).filter(function (candidate) {
        return candidate.outKey + '::' + candidate.key === decision.itemId;
      })[0];
      var stored = getArbitrationState(taskId, runType, sampleId, identity)[decision.itemId];
      if (!item || itemResolved(stored, exceptionPoolRecordFor(getExceptionPool(taskId, runType, sampleId, identity), item)) ||
        latestRejectVote(stored)) return false;
      var sub = ownerReviewerSubmission(taskId, runType, sampleId, identity);
      var value = decision.choice === 'adopt_a' ? item.annotatorValue : (sub ? item.reviewerValues[sub.reviewerId] : undefined);
      planned.push({ identity: identity, decision: { itemId: decision.itemId, choice: decision.choice, reason: decision.reason, value: value,
        /* 由負責人裁定的原因跟著票存，之後名冊變了，那一筆的來源也不變。 */
        leaderReason: getUnitRulers(taskId, runType, sampleId, decision.annotatorId, activeArbiterIds).leaderReason } });
      return true;
    });
    if (!valid) return { ok: false, error: 'adjudication_refused' };

    planned.forEach(function (step) {
      var snapshot = arbitrationFinalizedSnapshot(taskId, runType, sampleId, step.identity, step.decision.choice);
      recordArbitrationVote(
        arbitrationBucketKey(taskId, runType, step.identity), sampleId, DEFAULT_PROJECT_LEADER_ID, step.decision, 'leader'
      );
      /* not appendSampleTimelineEvent: it would attribute the event to the annotator */
      var bucketKey = submissionBucketKey(taskId, 'annotator', runType, step.identity);
      var bucket = readSubmissionBucket(bucketKey);
      var entry = bucket[sampleId] || (bucket[sampleId] = { status: 'pending', answers: {} });
      appendHistoryEvent(
        entry, 'adjudicated', 'project_leader', 'leader adjudication: ' + step.decision.itemId,
        /* Q45 第 8 條, as above: `|| ''` rather than `|| null`, because
           appendHistoryEvent drops only null/undefined extras. */
        DEFAULT_PROJECT_LEADER_ID, { reason: step.decision.reason || '', result_snapshot: snapshot, leader_reason: step.decision.leaderReason }
      );
      writeSubmissionBucket(bucketKey, bucket);
    });
    return { ok: true };
  }

  /* issue singyichen/label-suite#722: an arbiter's workspace progress counter must count
   * arbitration submissions too -- submitArbitration() is a write path
   * isSampleSubmitted() (keyed off markSampleSubmitted's own status field)
   * never sees. A unit counts as arbitrated once one of its dispute items
   * carries a vote from this identity: a pass is written whole, and the items
   * the project leader ruled on before it stay his. Deliberately checks
   * for a vote, not `finalized_by`: a `reject` vote (D2's sentinel) is a
   * real, complete submission that still leaves finalized_by unset. */
  function isArbitrationSubmitted(taskId, runType, sampleId, identity, outKeys) {
    var items = getDisputeItems(taskId, runType, sampleId, identity, outKeys);
    if (!items.length) return false;
    var arbState = getArbitrationState(taskId, runType, sampleId, identity);
    var arbiterId = (identity && identity.reviewerId) || DEFAULT_REVIEWER_ID;
    return items.some(function (item) {
      var stored = arbState[item.outKey + '::' + item.key];
      return !!stored && (stored.votes || []).some(function (vote) { return vote.arbiter_id === arbiterId; });
    });
  }

  /* 規格 04-01 §標記員視圖的清單 第 8–10 條：某個標記階段自己的那一份清單。
     試標是目前這一輪、目前這一回合抽到的樣本，順序照那一回合的清單；正式標記是資料集
     扣掉全部已建立的試標回合。回合的樣本寫在 trialRounds[].sampleIds。
     示範種子的回合多半沒有記 sampleIds（只有筆數），那時照舊列出全部種子資料。
     `position` 是在這一份清單裡排第幾筆（從 1 起算），也就是第 31 條的列號。 */
  function listRunItems(taskId, runType) {
    var detail = findTaskDetailProfile(taskId);
    var items = ((detail && detail.datasetRecords) || []).map(function (record, index) {
      return { record: record, sampleId: getRecordId(record, index) };
    });
    var rounds = ((detail && detail.trialRounds) || []).filter(function (entry) {
      return Array.isArray(entry.sampleIds);
    });
    if (runType === 'official_run') {
      items = items.filter(function (item) {
        return !rounds.some(function (entry) { return entry.sampleIds.indexOf(item.sampleId) !== -1; });
      });
    } else {
      var cycle = currentTrialCycle(taskId);
      var round = currentTrialRound(taskId);
      var current = rounds.filter(function (entry) {
        return (Number(entry.cycle) || 1) === cycle && Number(entry.round) === round;
      })[0];
      if (current) {
        items = items.filter(function (item) {
          return current.sampleIds.indexOf(item.sampleId) !== -1;
        }).sort(function (a, b) {
          return current.sampleIds.indexOf(a.sampleId) - current.sampleIds.indexOf(b.sampleId);
        });
      }
    }
    return items.map(function (item, index) {
      return { record: item.record, sampleId: item.sampleId, position: index + 1 };
    });
  }

  /* ---- Reviewer task summary (spec 015 v4.27.0 FR-072, issue singyichen/label-suite#450) ------
   * SINGLE SOURCE OF TRUTH for the reviewer counters shown on the dashboard
   * task card and the annotation-list task info card. Both used to print a
   * prebuilt display string from dashboard.assignments.js while the review
   * unit rows on the same screen derived their state from storage, so a
   * finished review flipped the row to 已定稿 while the summary above it
   * still promised 待審 1 筆.
   *
   * Review units are enumerated exactly the way annotation-list's
   * buildAllReviewUnitRows() enumerates its rows -- one unit per
   * datasetRecord x getReviewUnitRows() row (issue singyichen/label-suite#792: the mock rows plus
   * any submitted-but-unlisted annotator, design.md D1) -- and each one's
   * state comes from getReviewUnitStatus(). A unit whose annotator has not
   * submitted derives null and is counted as 待審, matching the row's own
   * `|| PENDING` fallback. */
  function listReviewUnits(taskId, runType) {
    var listEntry = findTaskListEntry(taskId);
    if (!listEntry || !findTaskDetailProfile(taskId)) return [];
    var outKeys = listEntry.outputTypes || [];
    var units = [];
    listRunItems(taskId, runType).forEach(function (item) {
      var sampleId = item.sampleId;
      getReviewUnitRows(taskId, runType, sampleId, outKeys).forEach(function (row) {
        units.push({
          sampleId: sampleId,
          annotatorId: row.annotator,
          status: getReviewUnitStatus(
            taskId, runType, sampleId, { annotatorId: row.annotator }, outKeys),
        });
      });
    });
    return units;
  }

  /* issue singyichen/label-suite#891: live item-level queues shared by Task Detail's Member
   * Management and Annotation Progress surfaces. A review unit is the
   * Dashboard's status granularity, but arbitration and final-exception
   * work is one row per disputed output item, so exposing only the unit
   * summary cannot keep those two pool counts accurate.
   *
   * Both queues are derived from the same storage-backed primitives that
   * drive the workspace itself. An item already finalized by arbitration
   * or covered by a project-leader exception-pool record belongs to neither
   * live queue. Of the remaining items, a latest reject vote moves the item
   * to the final-exception queue; every other unresolved dispute is still
   * awaiting valid arbitration. */
  function itemResolved(stored, poolRecord) {
    return (!!poolRecord && (poolRecord.action === 'exclude_from_dataset' || hasLegitimateFinalizedValue(poolRecord))) ||
      !!(stored && stored.finalized_by && hasLegitimateFinalizedValue(stored));
  }

  function latestRejectVote(stored) {
    return stored && (stored.votes || []).filter(function (vote) { return vote.choice === 'reject'; }).pop();
  }

  function listReviewPoolItems(taskId, runType) {
    var result = { awaitingArbitration: [], pendingExceptions: [] };
    var listEntry = findTaskListEntry(taskId);
    if (!listEntry) return result;
    var outKeys = listEntry.outputTypes || [];

    listReviewUnits(taskId, runType).forEach(function (unit) {
      if (unit.status !== REVIEW_UNIT_STATUS.DISPUTED) return;
      var identity = { annotatorId: unit.annotatorId };
      var exceptionPool = getExceptionPool(taskId, runType, unit.sampleId, identity);
      var arbitrationState = getArbitrationState(taskId, runType, unit.sampleId, identity);
      var reviewerIds = readReviewerSubmissions(taskId, runType, unit.sampleId, identity)
        .map(function (submission) { return submission.reviewerId; });

      getDisputeItems(taskId, runType, unit.sampleId, identity, outKeys)
        .forEach(function (item) {
          var stored = arbitrationState[item.outKey + '::' + item.key];
          var poolRecord = exceptionPoolRecordFor(exceptionPool, item);
          /* Same predicate getReviewUnitStatus() uses (issue singyichen/label-suite#914): a
             poolRecord counts as resolved either via exclude_from_dataset
             (D2's valueless sentinel) or a legitimate finalized_value; an
             arbState entry counts as resolved only with both finalized_by
             AND a legitimate finalized_value -- so a malformed record
             re-surfaces here instead of silently vanishing from both
             queues while getReviewUnitStatus() reports it disputed. */
          if (itemResolved(stored, poolRecord)) return;
          var rejectVote = latestRejectVote(stored);
          var poolItem = {
            taskId: taskId,
            runType: runType,
            sampleId: unit.sampleId,
            annotatorId: unit.annotatorId,
            outKey: item.outKey,
            key: item.key,
            outputType: item.outKey,
            reviewerIds: reviewerIds,
            arbiterId: rejectVote ? rejectVote.arbiter_id : '',
            source: rejectVote ? (rejectVote.source || '') : '',
            leaderReason: rejectVote ? (rejectVote.leader_reason || '') : '',
            reason: rejectVote ? (rejectVote.reason || '') : '',
            fellAt: rejectVote ? rejectVote.voted_at : '',
          };
          result[rejectVote ? 'pendingExceptions' : 'awaitingArbitration'].push(poolItem);
        });
    });
    return result;
  }

  /* Issue singyichen/label-suite#449 keeps the enumeration in listReviewUnits() and leaves this
     the projection the counters need, so the summary and the quick-review
     target can never disagree about which units exist. */
  function listReviewUnitStatuses(taskId, runType) {
    return listReviewUnits(taskId, runType).map(function (unit) { return unit.status; });
  }

  /* The counting formulas, defined once:
   *   total       = review units
   *   pending     = units nobody has reviewed yet
   *   disputed    = units sitting in the dispute pool
   *   unfinalized = total - finalized (pending units included: not final)
   *   coveragePct = (total - pending) / total * 100 to one decimal, at most
   *                 99.9 while a unit is pending, 0 when total = 0 (04-01 Q62)
   * 審核覆蓋率 is the share of units past 待審, NOT a completion rate
   * (issue singyichen/label-suite#310): a unit past MY review can still be approved-but-short-of-
   * quorum, modified or disputed, so 100% coverage must never be rendered
   * as a finished task -- read `unfinalized`/`disputed` for that.
   *
   * `derivable` is false when NO unit has stored review-unit state at all;
   * the task then has nothing to derive and its consumer keeps the seeded
   * illustrative summary. The condition is the presence of data, never a
   * task id (Generalization-First). */
  function computeReviewSummary(taskId, runType) {
    return summarizeReviewStatuses(listReviewUnitStatuses(taskId, runType));
  }

  function summarizeReviewStatuses(statuses) {
    var counts = { pending: 0, approved: 0, modified: 0, disputed: 0, finalized: 0 };
    var derivable = false;
    statuses.forEach(function (status) {
      if (status === null) { counts.pending += 1; return; }
      derivable = true;
      if (counts[status] !== undefined) counts[status] += 1;
    });
    var total = statuses.length;
    return {
      total: total,
      pending: counts.pending,
      approved: counts.approved,
      modified: counts.modified,
      disputed: counts.disputed,
      finalized: counts.finalized,
      unfinalized: total - counts.finalized,
      coveragePct: total === 0 ? 0 :
        Math.min(counts.pending ? 99.9 : 100, Math.round(((total - counts.pending) / total) * 1000) / 10),
      derivable: derivable,
    };
  }

  /* Renders a computeReviewSummary() result as the localized summary text
   * both consumers display. One rule, no per-task branches: coverage is
   * always shown, every other counter appears only when non-zero, so a
   * vacuous "待審 0 個" never crowds out the 爭議中 breakdown that
   * actually needs the reviewer's attention. `iaa` is the seed's
   * structured inter-annotator agreement value (not derivable from review
   * units) and is omitted when absent.
   *
   * Issue singyichen/label-suite#452: coverage leads the line and names both its subject (任務)
   * and its denominator unit (個審核單位) as a raw x / total count instead
   * of a bare percentage, because the same page also shows a per-reviewer
   * count and a per-unit threshold count -- three numbers that used to be
   * spelled 「已審 / 覆蓋」 alike. The counters that follow inherit that
   * unit, so 「任務覆蓋 5 / 5 個審核單位 · 爭議中 3 個」 reads as one
   * sentence and full coverage can no longer be misread as a finished
   * task.
   *
   * Issue singyichen/label-suite#627 item 7: the 「未達定稿門檻 {n} 個」 clause is gone. AC-1.24
   * (015:167) removed it in v5.0.0 -- 「該計數隨 `approved`／`modified` 中間
   * 狀態移除而失效」 -- and FR-076 point 1 was missed in the same version;
   * this renderer had been following the stale FR. With REVIEW_UNIT_STATUS
   * down to three states, `unfinalized` is an identity with pending +
   * disputed, so the clause restated units the line already counted. The
   * FIELD stays: annotation-list.html :2009 reads it to decide whether a
   * task is finished for this reviewer, which FR-076 explicitly leaves
   * out of scope (「本條僅規範顯示文字」). */
  var REVIEW_SUMMARY_LABELS = {
    zh: {
      coverage: '任務覆蓋 {n} / {total} 個審核單位',
      pending: '待審 {n} 個',
      disputed: '爭議中 {n} 個',
      iaa: 'IAA {n}',
      iaaPassed: 'IAA {n}/{total} 達標',
      iaaNotComputable: 'IAA 無法計算',
    },
    en: {
      coverage: 'Task coverage {n} / {total} review units',
      pending: '{n} pending',
      disputed: '{n} disputed',
      iaa: 'IAA {n}',
      iaaPassed: 'IAA {n}/{total} passed',
      iaaNotComputable: 'IAA unavailable',
    },
  };

  function formatReviewSummary(summary, iaa) {
    var result = {};
    Object.keys(REVIEW_SUMMARY_LABELS).forEach(function (lang) {
      var labels = REVIEW_SUMMARY_LABELS[lang];
      var parts = [];
      function push(key, value, total) {
        var text = labels[key].replace('{n}', String(value));
        parts.push(total === undefined ? text : text.replace('{total}', String(total)));
      }
      push('coverage', summary.total - summary.pending, summary.total);
      if (summary.pending > 0) push('pending', summary.pending);
      if (summary.disputed > 0) push('disputed', summary.disputed);
      /* IAA is tri-state (dataset-017 FR-039.4): a number renders at the
         2-decimal precision used everywhere else, and a task with several
         output types passes { passed, total } (04-01 Q61); `null` means the caller
         ran the derivation and it came back not computable, which must be
         stated rather than silently dropped; `undefined` means this task
         carries no IAA in its summary at all, so nothing is appended. */
      if (iaa === null) push('iaaNotComputable', '');
      else if (iaa && iaa.total) push('iaaPassed', iaa.passed, iaa.total);
      else if (iaa !== undefined) push('iaa', Number(iaa).toFixed(2));
      result[lang] = parts.join(' · ');
    });
    return result;
  }

  /* ---- Next actionable review unit (spec 015 v4.28.0 FR-073, issue singyichen/label-suite#449) --
   * Which unit a reviewer should be handed next, over the SAME enumeration
   * the summary counts (listReviewUnits). The dashboard quick-review CTA
   * used to open each task's first dataset record, so on most tasks it
   * landed on a finalized, read-only unit and the reviewer had to go find
   * their actual backlog.
   *
   * Rank 0 means "not actionable for this reviewer" and is the answer for
   * finalized units (terminal) and for units this reviewer has already
   * decided or may not decide. Lower rank wins; ties keep enumeration order,
   * so the earliest unit of the strongest category is the target.
   *
   *   1  pending    -- nobody has reviewed it yet AND the unit is THIS
   *                    reviewer's FR-093 assignment. A null status
   *                    (annotator has not submitted) ranks here too,
   *                    matching how computeReviewSummary counts it and how
   *                    the list row renders it, so the CTA can never
   *                    contradict the 待審 count shown next to it.
   *   2  disputed   -- only when FR-060 lets THIS reviewer arbitrate it:
   *                    an active arbiter who neither annotated nor reviewed
   *                    it, and only while an item is still to be ruled on
   *                    (spec 04-01 item 78, Q69).
   *
   * Any other status (finalized) ranks 0 -- there is nothing left to do.
   *
   * Nothing here reads a task id: the rule is task state plus reviewer
   * identity only (Generalization-First). */
  /* issue singyichen/label-suite#719 (FR-073 clause 2, spec 015 v6.2.0): `assignedKeys` is the set
   * of units FR-093 assigned to this reviewer, NUL-joined the same way
   * annotation-list.html's filterToAssignedUnits() keys them. Rank 1 now
   * requires membership -- without it a reviewer is handed a pending unit
   * that belongs to someone else, which is exactly the self-selection
   * FR-093 forbids. Rank 2 deliberately does NOT consult it: an eligible
   * arbiter holds no submission on the unit and the assignee is precisely
   * who does, so requiring assignment there would leave FR-060 arbitration
   * with no reachable target at all. */
  function reviewUnitActionRank(taskId, runType, unit, reviewerId, assignedKeys) {
    var identity = { annotatorId: unit.annotatorId, reviewerId: reviewerId };
    if (unit.status === null || unit.status === REVIEW_UNIT_STATUS.PENDING) {
      return assignedKeys[unit.sampleId + '\u0000' + unit.annotatorId] === true ? 1 : 0;
    }
    if (unit.status === REVIEW_UNIT_STATUS.DISPUTED) {
      return isArbiterCandidate(taskId, runType, unit.sampleId, identity) &&
        hasOpenDispute(taskId, runType, unit.sampleId, identity, (findTaskListEntry(taskId) || {}).outputTypes) ? 2 : 0;
    }
    return 0;
  }

  /* issue singyichen/label-suite#766 (FR-100 clause 1): every unit this reviewer can act on, as
     { unit, rank } in enumeration order. It is the ONLY place the per-unit
     actionable judgement runs: findNextActionableReviewUnit() picks from it
     and the finalized card counts it, so "0 left" and "no next unit" can
     never disagree. */
  function listActionableReviewUnits(taskId, runType, reviewerId) {
    var units = listReviewUnits(taskId, runType);
    /* 要給全部的單位：誰手上有幾筆會影響下一筆給誰（taskReviewAssignments）。 */
    var assignedKeys = {};
    getAssignedReviewUnits(taskId, runType, reviewerId, units.map(function (unit) {
      return { sample_id: unit.sampleId, annotator_id: unit.annotatorId };
    })).forEach(function (assigned) {
      assignedKeys[assigned.sample_id + '\u0000' + assigned.annotator_id] = true;
    });
    var actionable = [];
    units.forEach(function (unit) {
      var rank = reviewUnitActionRank(taskId, runType, unit, reviewerId, assignedKeys);
      if (rank !== 0) actionable.push({ unit: unit, rank: rank });
    });
    return actionable;
  }

  /* Returns { sampleId, annotatorId, status } or null when this reviewer has
     nothing left to do on the task -- the caller must then say so rather
     than opening an arbitrary read-only unit. */
  function findNextActionableReviewUnit(taskId, runType, reviewerId) {
    var best = null;
    listActionableReviewUnits(taskId, runType, reviewerId).forEach(function (entry) {
      if (best === null || entry.rank < best.rank) best = entry;
    });
    return best ? best.unit : null;
  }

  /* issue singyichen/label-suite#766 (FR-100 clause 3): the "nothing left" wording shared by the
     list page's no-actionable notice and the workspace finalized card.
     Defined once here, like REVIEW_SUMMARY_LABELS, so the two screens cannot
     drift into different phrasings. */
  var NO_ACTIONABLE_REVIEW_LABELS = {
    zh: {
      title: '這個任務沒有待你處理的審核',
      message: '你在這個任務的審核工作都完成了。有新的標記送出或你取得仲裁資格時，這裡會再出現。',
    },
    en: {
      title: 'No reviews waiting for you in this task',
      message: "You've finished all review work in this task. Items will appear here when there are new submissions or when you become eligible to arbitrate.",
    },
  };

  /* ---- Review-flow demo seeder (Phase 2 slice C) -------------------------
   * Stages the T014-T016 demo review states at boot so every review-flow
   * scenario (five unit states, quorum thresholds, majority convergence,
   * tie -> arbitration) is visible without clicking through 29 submissions.
   * Idempotent: the marker key short-circuits every later page load, so
   * timestamps and history events are written exactly once -- and any state
   * the demo visitor then changes (their own reviews, arbitrations) is
   * never overwritten. T014-T016 ONLY; other tasks' buckets stay untouched,
   * and dry-run progress (DRY_RUN_PROGRESS_KEY) is deliberately not synced
   * -- these are review-side fixtures, not the visitor's own annotation
   * progress. */
  var REVIEW_FLOW_DEMO_SEED_KEY_V1 = 'labelsuite.reviewFlowDemoSeed.v1';
  /* issue singyichen/label-suite#856: v1 was never bumped while the T014-T016 table below kept
   * changing underneath it (singyichen/label-suite#815, singyichen/label-suite#843, singyichen/label-suite#837), so a browser already holding
   * v1 short-circuited forever and never saw any later seed fix. Bump this
   * key whenever the T014-T016 rows change again; seedReviewFlowDemo() below
   * clears and re-derives those rows for anyone still on the OLD marker
   * before writing the new one, so the fix reaches existing browsers without
   * duplicating arbitration votes or history events (a naive marker bump
   * alone would re-run submitArbitration()/appendReviewDecisionEvents() on
   * top of the stale rows). */
  var REVIEW_FLOW_DEMO_SEED_KEY_V2 = 'labelsuite.reviewFlowDemoSeed.v2';
  /* issue singyichen/label-suite#620: v3 adds guideline citations to review/arbitration reasons.
   * A browser holding v2 must clear and replay the T014-T016 buckets or it
   * would keep the old uncited reason strings forever. */
  var REVIEW_FLOW_DEMO_SEED_KEY_V3 = 'labelsuite.reviewFlowDemoSeed.v3';
  /* issue singyichen/label-suite#923: v4's rows were seeded with same-millisecond `at` timestamps
   * (each markSampleSubmitted/submitArbitration call stamped
   * new Date().toISOString() back-to-back), so getSampleHistory()'s
   * timestamp sort fell back to bucket-key lexical order and rendered
   * causally later events before earlier ones. A browser holding v4 must
   * clear and replay the T014-T016 buckets to pick up v5's strictly
   * increasing per-event timestamps. */
  var REVIEW_FLOW_DEMO_SEED_KEY_V4 = 'labelsuite.reviewFlowDemoSeed.v4';
  var REVIEW_FLOW_DEMO_SEED_KEY = 'labelsuite.reviewFlowDemoSeed.v5';

  /* issues singyichen/label-suite#856/singyichen/label-suite#620: removes exactly the buckets seedReviewFlowDemo() itself
   * can have written for `taskIds` -- wsSubmissions (covers both annotator
   * and reviewer rows, since submissionBucketKey's first segment is always
   * the task id) and wsArbitration -- so a marker-upgrade reseed starts from
   * a clean slate without touching any task outside the seed table. */
  function clearReviewFlowDemoSeedBuckets(taskIds) {
    listSubmissionBucketKeys().forEach(function (bucketKey) {
      if (taskIds.indexOf(bucketKey.split('::')[0]) === -1) return;
      try {
        global.localStorage.removeItem(SUBMISSION_KEY_PREFIX + bucketKey);
      } catch (e) {
        /* storage unavailable: nothing to clear */
      }
    });
    listArbitrationItemKeys().forEach(function (itemKey) {
      if (taskIds.indexOf(itemKey.split('::')[0]) === -1) return;
      try {
        global.localStorage.removeItem(ARBITRATION_KEY_PREFIX + itemKey);
      } catch (e) {
        /* storage unavailable: nothing to clear */
      }
    });
  }

  /* A seed marker is a completion record, not an intent record. Verify the
     rows the current script promises before committing v4, so a quota or
     storage failure leaves the old marker in place and the next load retries
     the migration instead of treating a partial reseed as complete. */
  function verifyReviewFlowDemoSeedRows(scripts) {
    return scripts.every(function (row) {
      var annotatorBucket = readSubmissionBucket(submissionBucketKey(
        row.t, 'annotator', row.r, { annotatorId: row.a }
      ));
      var annotatorEntry = annotatorBucket[row.s];
      var annotatorSelected = annotatorEntry && annotatorEntry.answers &&
        annotatorEntry.answers.previewState && annotatorEntry.answers.previewState.single_label &&
        annotatorEntry.answers.previewState.single_label.selected;
      if (entryStatus(annotatorEntry) !== 'submitted' || annotatorSelected !== row.v) return false;

      var reviewersValid = Object.keys(row.rev || {}).every(function (reviewerId) {
        var reviewerBucket = readSubmissionBucket(submissionBucketKey(
          row.t, 'reviewer', row.r, { annotatorId: row.a, reviewerId: reviewerId }
        ));
        var reviewerEntry = reviewerBucket[row.s];
        var decisions = reviewerEntry && reviewerEntry.answers && reviewerEntry.answers.decisions;
        var expectedDecision = row.modifyBy === reviewerId
          ? 'modify'
          : (row.bypassBy === reviewerId ? 'bypass' : 'approve');
        return entryStatus(reviewerEntry) === 'submitted' &&
          decisions && decisions.single_label === expectedDecision;
      });
      if (!reviewersValid) return false;

      if (!row.arb && !row.arbReject) return true;
      var itemKey = arbitrationItemKey(
        arbitrationBucketKey(row.t, row.r, { annotatorId: row.a }),
        row.s,
        'single_label::single_label'
      );
      var arbitrationItem = readArbitrationItem(itemKey);
      var expectedChoice = row.arbReject ? 'reject' : 'adopt_b';
      return !!arbitrationItem && (arbitrationItem.votes || []).some(function (vote) {
        return vote.arbiter_id === 'reviewer_chen' && vote.choice === expectedChoice;
      });
    });
  }

  function seedReviewFlowDemo() {
    var upgradingFromPrevious = false;
    try {
      if (global.localStorage.getItem(REVIEW_FLOW_DEMO_SEED_KEY)) return;
      upgradingFromPrevious = !!(
        global.localStorage.getItem(REVIEW_FLOW_DEMO_SEED_KEY_V1) ||
        global.localStorage.getItem(REVIEW_FLOW_DEMO_SEED_KEY_V2) ||
        global.localStorage.getItem(REVIEW_FLOW_DEMO_SEED_KEY_V3) ||
        global.localStorage.getItem(REVIEW_FLOW_DEMO_SEED_KEY_V4)
      );
    } catch (e) {
      return; /* storage unavailable: nothing to stage into */
    }

    var A = 'kioleemg12';
    var B = '113450022';
    var C = 'tony0950127';
    /* One row per review unit: annotator `a` answered `v`; `rev` maps each
       reviewer to their decision (same value = agree, different = changed);
       `arb` is chen's arbitration adopting that reviewer value (choice
       adopt_b). `modifyBy` (issue singyichen/label-suite#596, FR-094) names the one entry in
       `rev` whose decision was `modify` -- without it a value change would
       still derive `disputed`
       via anyReviewerChanged(), but the FR-094 micro-trace's `（修正）`
       segment reads unitReviewDecision()'s stored `decisions` map, which
       only a `modify` decision (not the default `approve`) populates.
       `arbReject` marks a row whose arbitration vote is FR-061 point 3's
       `reject` (兩者皆非) rather than an adopt_a/adopt_b pick -- it
       deliberately carries no `arb` value, matching design.md D2's
       absent-field sentinel.
       Annotator values MUST match REVIEWER_MOCK_ROWS above -- the list's
       answer column and the derived unit status describe the same
       submission. Derived states are noted per sample.

       issue singyichen/label-suite#551 changed two derivation rules used throughout this table:
       (1) min_reviewers = 1 (T014, T015 here) now converges a SOLE
           reviewer's correction immediately -- what used to require
           arbitration at N = 1 now finalizes on submit, so several rows
           below moved from `disputed`/`arbitrated` to `finalized`; and
       (2) a decision that carries no correction (a pure reject, historically;
           `reject` was retired by issue singyichen/label-suite#837, so T014 dry-05's A row below
           is now a `bypass` instead) blocks finalization instead of reading
           as agreement, so that row stays `disputed` rather than
           `finalized`.

       issue singyichen/label-suite#596 (design.md D1): getReviewUnitStatus() no longer has any
       quorum/min_reviewers concept, so the inline `// finalized (N=1 quorum
       converges)` / `approved (1 < 3)` / `modified (1 < 3)` annotations
       throughout the T014-T017 rows below are STALE -- read them as
       historical (issue singyichen/label-suite#551-era) commentary, not as what today's
       derivation actually returns. The multi-reviewer-per-unit shape of
       T016/ofm-* and T017/oft-* also no longer matches FR-093 (exactly one
       reviewer per unit) -- EXCEPT the two canonical rows below
       (ofm-01-reviewer-corrects-b, oft-01-final-exception), rewritten to a
       single assigned reviewer (this change's tasks.md group 7, design.md
       Migration Plan point 3). The remaining ofm-* / oft-* rows keep their
       pre-existing multi-reviewer shape untouched -- they exercise
       unaffected, non-canonical derivation paths, not the FR-093 model.

       issue singyichen/label-suite#815 (retire-stale-review-demo-fixtures, tasks.md 1.2): T016's
       `ofm-04-majority-converged` / `ofm-05-all-divergent` rows above were
       the last two T016 rows still seeding a three-reviewer unit -- a shape
       FR-093 cannot produce. Both are now single-assigned-reviewer rows
       too: `ofm-04-reviewer-bypass` demos the `bypass` decision (FR-044,
       FR-092) that had zero seed coverage anywhere in this table, and
       `ofm-05-final-exception` absorbs T017's `oft-01-final-exception`
       content (FR-061 point 3's arbitration-reject -> final-exception-pool
       path), preserving that coverage ahead of T017's removal in this
       change's group 2.

       issue singyichen/label-suite#824 (sticky-review-assignment): a stored submission now PINS
       its unit to whoever wrote it, so every `rev` key below MUST equal the
       reviewer FR-093's positional deal already hands that unit -- the
       task's `reviewerIds` order in task-detail.data.js, dealt per sample
       for dry_run and per unit for official_run. Until now every row named
       `reviewer_wang` regardless, which the pure derivation silently
       papered over; under stickiness it would have handed wang every
       reviewed unit and left li/chen/lin with none. When adding a row, read
       its position off that deal instead of copying a neighbour's key.

       issue singyichen/label-suite#868: every task arbiter is now reserved from the NEW assignment
       pool. T014-T016 therefore deal over wang/li/lin; existing visitors are
       reseeded once through the v4 marker so the old sticky submissions by
       chen do not preserve the dead-end fixture this change removes. */
    var scripts = [
      /* T014 dry_run, min_reviewers = 1 */
      { t: 'T014', r: 'dry_run', s: 'dry-01-all-agree', a: A, v: 'positive', rev: { reviewer_wang: 'positive' } }, // finalized
      { t: 'T014', r: 'dry_run', s: 'dry-01-all-agree', a: B, v: 'positive', rev: { reviewer_wang: 'positive' } }, // finalized
      { t: 'T014', r: 'dry_run', s: 'dry-01-all-agree', a: C, v: 'positive', rev: { reviewer_wang: 'positive' } }, // finalized
      { t: 'T014', r: 'dry_run', s: 'dry-02-one-divergent', a: A, v: 'neutral', rev: { reviewer_li: 'neutral' } }, // finalized
      // issue singyichen/label-suite#843 (FR-092): a changed value is a `modify`, never an approve.
      { t: 'T014', r: 'dry_run', s: 'dry-02-one-divergent', a: B, v: 'neutral', rev: { reviewer_li: 'positive' }, modifyBy: 'reviewer_li', reason: '依 [[正向（positive）的判準]]，整段以讚賞語氣收尾，應判讀為正面而非中性' }, // disputed (reviewer modifies)
      { t: 'T014', r: 'dry_run', s: 'dry-02-one-divergent', a: C, v: 'positive' }, // pending
      { t: 'T014', r: 'dry_run', s: 'dry-03-dispute-open', a: A, v: 'neutral' }, // pending
      // issue singyichen/label-suite#843 (FR-092): a changed value is a `modify`, never an approve.
      { t: 'T014', r: 'dry_run', s: 'dry-03-dispute-open', a: B, v: 'neutral', rev: { reviewer_lin: 'negative' }, modifyBy: 'reviewer_lin', reason: '依 [[負向（negative）的判準]]，抱怨語氣明確，應判讀為負面而非中性' }, // disputed (reviewer modifies)
      { t: 'T014', r: 'dry_run', s: 'dry-03-dispute-open', a: C, v: 'neutral' }, // pending
      { t: 'T014', r: 'dry_run', s: 'dry-04-dispute-resolved', a: A, v: 'negative', rev: { reviewer_wang: 'negative' } }, // finalized
      /* issue singyichen/label-suite#843 (FR-092/FR-060): lin's modify sends the item to
         dispute; chen's arbitration adopts the corrected value and
         finalizes it (finalized_by = reviewer_chen). */
      { t: 'T014', r: 'dry_run', s: 'dry-04-dispute-resolved', a: B, v: 'neutral', rev: { reviewer_wang: 'negative' }, modifyBy: 'reviewer_wang', reason: '依 [[負向（negative）的判準]]，文末表達失望，應判讀為負面而非中性', arb: 'negative', arbReason: '依 [[負向（negative）的判準]]，採用審核員提出的負向修正。' }, // finalized by arbitration
      { t: 'T014', r: 'dry_run', s: 'dry-04-dispute-resolved', a: C, v: 'negative', rev: { reviewer_wang: 'negative' } }, // finalized
      /* issue singyichen/label-suite#837: this row used to seed a reviewer-level `reject`
         (rollback-free on dry_run anyway -- the annotator stayed
         'submitted'), but REVIEW_DECISIONS has been approve/modify/bypass
         only since issue singyichen/label-suite#596, so it is now a `bypass` instead: design.md
         D2's "bypass 不存值" means `rev` carries the reviewer key with an
         undefined value, the same shape as T016's ofm-04-reviewer-bypass.
         `bypass` is a DISPUTE_FORCING_DECISIONS member, so the unit still
         blocks finalization and stays disputed -- only an arbiter (or a
         later correction) can resolve it. */
      { t: 'T014', r: 'dry_run', s: 'dry-05-pending-review', a: A, v: 'positive', rev: { reviewer_li: undefined }, bypassBy: 'reviewer_li', reason: '依 [[難以判定時的處理]]，正負面線索交雜，難以判定情緒傾向為何' }, // disputed (reviewer bypasses, no answer value recorded)
      { t: 'T014', r: 'dry_run', s: 'dry-05-pending-review', a: B, v: 'positive' }, // pending
      { t: 'T014', r: 'dry_run', s: 'dry-05-pending-review', a: C, v: 'positive' }, // pending
      /* T015 official_run, min_reviewers = 1 (ofs-05 stays unsubmitted) */
      { t: 'T015', r: 'official_run', s: 'ofs-01-agree-gold', a: A, v: 'negative', rev: { reviewer_wang: 'negative' } }, // finalized
      // issue singyichen/label-suite#843 (FR-092): a changed value is a `modify`, never an approve.
      { t: 'T015', r: 'official_run', s: 'ofs-02-modified-dispute', a: A, v: 'neutral', rev: { reviewer_li: 'positive' }, modifyBy: 'reviewer_li', reason: '依 [[正向（positive）的判準]]，對產品表達肯定，應判讀為正面而非中性' }, // disputed (reviewer modifies)
      /* issue singyichen/label-suite#843 (FR-093, AC-6.12): exactly one reviewer per unit -- the
         issue singyichen/label-suite#551-era second reviewer (li) is gone. lin's modify forces
         the dispute and chen's arbitration adopts it, so this row still
         demos an arbitration-resolved finalize. */
      { t: 'T015', r: 'official_run', s: 'ofs-03-arbitrated-gold', a: A, v: 'positive', rev: { reviewer_lin: 'neutral' }, modifyBy: 'reviewer_lin', reason: '依 [[中立（neutral）的判準]]，褒貶並陳且未表態，應判讀為中性而非正面', arb: 'neutral', arbReason: '依 [[中立（neutral）的判準]]，採用審核員提出的中立修正。' }, // finalized by arbitration
      { t: 'T015', r: 'official_run', s: 'ofs-04-pending-review', a: A, v: 'positive' }, // pending
      /* T016 official_run, min_reviewers = 3 */
      /* issue singyichen/label-suite#596 (FR-093/FR-060/FR-061/FR-094): the canonical single-owner
         relay path -- reviewer_wang (round robin index 0) corrects the
         annotator's value, reviewer_chen (the roster's only can_arbitrate
         reviewer who is not a participant, FR-060) adopts wang's corrected
         value, and the unit finalizes on that value. */
      { t: 'T016', r: 'official_run', s: 'ofm-01-reviewer-corrects-b', a: A, v: 'positive', rev: { reviewer_wang: 'negative' }, modifyBy: 'reviewer_wang', reason: '依 [[負向（negative）的判準]]，第二句語氣轉折應判讀為負面，而非正面', arb: 'negative', arbReason: '依 [[負向（negative）的判準]]，採用審核員提出的負向修正。' }, // finalized (reviewer modifies, arbitration adopts B)
      { t: 'T016', r: 'official_run', s: 'ofm-02-reviewer-accepts-a', a: A, v: 'negative', rev: { reviewer_li: 'negative' } }, // finalized (reviewer accepts A)
      { t: 'T016', r: 'official_run', s: 'ofm-03-awaiting-arbitration', a: A, v: 'neutral', rev: { reviewer_lin: 'negative' }, modifyBy: 'reviewer_lin', reason: '依 [[負向（negative）的判準]]，反諷語氣明顯，應判讀為負面而非中性' }, // disputed (reviewer modifies, awaiting arbitration)
      /* issue singyichen/label-suite#815: bypass (無法判定) had zero seed rows anywhere -- a lone
         bypass, like a lone modify, forces the unit into dispute
         (DISPUTE_FORCING_DECISIONS). design.md D2: bypass stores no answer
         value, so `rev` carries the reviewer key with an undefined value. */
      { t: 'T016', r: 'official_run', s: 'ofm-04-reviewer-bypass', a: A, v: 'positive', rev: { reviewer_wang: undefined }, bypassBy: 'reviewer_wang', reason: '依 [[難以判定時的處理]]，文本正負面線索交雜且語氣曖昧，難以判定情緒傾向' }, // disputed (reviewer bypasses, no answer value recorded)
      /* issue singyichen/label-suite#815: migrated verbatim from T017's oft-01-final-exception
         (removed in this change's group 2) so the sole arbitration-reject
         (兩者皆非) -> final-exception-pool seed (FR-061 point 3, FR-095)
         survives T017's removal. */
      { t: 'T016', r: 'official_run', s: 'ofm-05-final-exception', a: A, v: 'neutral', rev: { reviewer_li: 'positive' }, modifyBy: 'reviewer_li', reason: '依 [[難以判定時的處理]]，語境不足以判斷情緒傾向，正面與中性難以取捨', arbReject: true, arbReason: '依 [[難以判定時的處理]]，原標記與審核修正結果皆缺乏明確文本依據支持，需徵詢更明確判準。' }, // disputed (reviewer modifies, arbitration rejects both sides -> final exception pool)
    ];

    if (upgradingFromPrevious) {
      /* issue singyichen/label-suite#856: derive the task ids to clear from `scripts` itself
         (single source of truth) rather than a second hardcoded T014-T016
         list, so this sweep can never drift from the rows it is supposed
         to cover. */
      var taskIdsToReseed = [];
      scripts.forEach(function (row) {
        if (taskIdsToReseed.indexOf(row.t) === -1) taskIdsToReseed.push(row.t);
      });
      clearReviewFlowDemoSeedBuckets(taskIdsToReseed);
    }

    function labelPayload(value, decision, reason) {
      /* issue singyichen/label-suite#551: `decision` mirrors handleReviewSubmit's persisted
         `decisions` map (per outKey approve/modify/bypass) -- without it, a
         seeded `modify`/`bypass` that leaves the value unchanged (modifyBy/
         bypassBy, same value as `v`) is indistinguishable from a seeded
         approve, and getReviewUnitStatus()/getDisputeItems() would read it
         as agreement instead of a blocking decision.
         issue singyichen/label-suite#552: `reason` mirrors the persisted `reasons` map the
         annotator's rework banner (FR-084) reads. */
      var payload = { previewState: { single_label: { selected: value } } };
      if (decision) payload.decisions = { single_label: decision };
      if (reason) payload.reasons = { single_label: reason };
      return payload;
    }

    /* issue singyichen/label-suite#923: the loop below fires markSampleSubmitted/submitArbitration
     * back-to-back, so their own `new Date().toISOString()` stamps land in
     * the same millisecond and getSampleHistory()'s timestamp sort falls
     * back to bucket-key lexical order, misordering the rendered history.
     * These seed-only helpers overwrite each freshly written event's `at`
     * (and, where relevant, `submittedAt`) with a strictly increasing
     * timestamp reflecting true submit -> review -> arbitration causal
     * order. Never used outside this seeder: real user actions keep writing
     * their own real-time stamps via appendHistoryEvent/markSampleSubmitted. */
    /* 從五分鐘前開始，種下的時間才不會比使用者接著做的事還晚（review-owners.js 照時間重演）。 */
    var seedEventClockMs = Date.now() - 5 * 60 * 1000;
    function nextSeedEventAt() {
      seedEventClockMs += 1000;
      return new Date(seedEventClockMs).toISOString();
    }
    /* ponytail: assumes the write this follows always appended a new event
       (true for every row in `scripts` today -- appendSampleTimelineEvent's
       `if (!reason) return;` and appendReviewDecisionEvents' `if (!action)
       return;` guards never fire for this table). If a future row could hit
       either guard, this would silently restamp an unrelated earlier event
       instead of a no-op; a length-before/after check would close that gap
       if it ever matters. */
    function restampLastSeedEvent(bucketKey, sampleId, alsoStampSubmittedAt) {
      var bucket = readSubmissionBucket(bucketKey);
      var entry = bucket[sampleId];
      if (!entry || !Array.isArray(entry.history) || !entry.history.length) return;
      var at = nextSeedEventAt();
      entry.history[entry.history.length - 1].at = at;
      if (alsoStampSubmittedAt) entry.submittedAt = at;
      writeSubmissionBucket(bucketKey, bucket);
    }

    scripts.forEach(function (row) {
      markSampleSubmitted(row.t, 'annotator', row.r, row.s, labelPayload(row.v), '', { annotatorId: row.a });
      restampLastSeedEvent(submissionBucketKey(row.t, 'annotator', row.r, { annotatorId: row.a }), row.s, true);
      Object.keys(row.rev || {}).forEach(function (reviewerId) {
        var isModify = row.modifyBy === reviewerId;
        /* issue singyichen/label-suite#815: `bypassBy` mirrors `modifyBy` -- names the one entry
           in `rev` whose decision was `bypass` (無法判定) rather than
           approve/modify. */
        var isBypass = row.bypassBy === reviewerId;
        var decision = isModify ? 'modify' : (isBypass ? 'bypass' : 'approve');
        /* issue singyichen/label-suite#502/singyichen/label-suite#596/#815: mirrors handleReviewSubmit's per-row decision
           line (annotation-workspace.config.js's decisionLines, ~L4780) so
           a seeded modify/bypass reads the same way a live one would. */
        var reviewSummary = (isModify || isBypass)
          ? 'single_label · ' + row.a + ': ' + decision
          : '';
        markSampleSubmitted(
          row.t, 'reviewer', row.r, row.s,
          labelPayload(row.rev[reviewerId], decision, (isModify || isBypass) ? row.reason : null),
          reviewSummary,
          { annotatorId: row.a, reviewerId: reviewerId }
        );
        restampLastSeedEvent(
          submissionBucketKey(row.t, 'reviewer', row.r, { annotatorId: row.a, reviewerId: reviewerId }),
          row.s, true
        );
      });
      if (row.arb) {
        submitArbitration(row.t, row.r, row.s, { annotatorId: row.a, reviewerId: 'reviewer_chen' }, [
          { itemId: 'single_label::single_label', choice: 'adopt_b', value: row.arb, reason: row.arbReason },
        ]);
        restampLastSeedEvent(submissionBucketKey(row.t, 'annotator', row.r, { annotatorId: row.a }), row.s, false);
      } else if (row.arbReject) {
        /* issue singyichen/label-suite#596 (FR-061 point 3, design.md D2): a reject vote carries
           no `value` -- submitArbitration() deletes finalized_value/
           finalized_by for this choice by design (the absent-field
           sentinel), so passing one here would be misleading dead data. */
        submitArbitration(row.t, row.r, row.s, { annotatorId: row.a, reviewerId: 'reviewer_chen' }, [
          { itemId: 'single_label::single_label', choice: 'reject', reason: row.arbReason },
        ]);
        restampLastSeedEvent(submissionBucketKey(row.t, 'annotator', row.r, { annotatorId: row.a }), row.s, false);
      }
    });

    if (!verifyReviewFlowDemoSeedRows(scripts)) return;
    try {
      global.localStorage.setItem(REVIEW_FLOW_DEMO_SEED_KEY, new Date().toISOString());
    } catch (e) {
      return; /* no completion marker means the next load retries */
    }
    try {
      global.localStorage.removeItem(REVIEW_FLOW_DEMO_SEED_KEY_V1);
      global.localStorage.removeItem(REVIEW_FLOW_DEMO_SEED_KEY_V2);
      global.localStorage.removeItem(REVIEW_FLOW_DEMO_SEED_KEY_V3);
      global.localStorage.removeItem(REVIEW_FLOW_DEMO_SEED_KEY_V4);
    } catch (e) {
      /* leftover old markers are harmless: v5 is checked first */
    }
  }

  migrateLegacySubmissionStore();
  /* ── IAA (Krippendorff's Alpha, nominal) ─────────────────────────
   *
   * THE single derivation of inter-annotator agreement in the prototype.
   * Before issue singyichen/label-suite#489 the same T014 dry run reported 0.72 / 0.00 / 0.68 /
   * 0.85 in four places, none of them derived from the marks; every
   * consumer now reads this function instead of carrying its own constant.
   * dataset-017 FR-039 is the spec-side canon for the semantics below.
   *
   * Inputs are ANNOTATOR submissions only -- a reviewer is not a rater
   * (issue singyichen/label-suite#488 decision D2), so their corrections never enter the sum.
   *
   *   Do = Σ_units  Σ_{c≠k} n_uc·n_uk / (m_u − 1)
   *   De = Σ_{c≠k} n_c·n_k / (n − 1)
   *   α  = 1 − Do/De
   *
   * Units rated by fewer than two annotators contribute nothing to Do and
   * are excluded from n as well -- a single mark cannot disagree with
   * itself, and counting it would inflate De against an empty Do.
   *
   * α is UNDEFINED when De = 0 (fewer than two effective units, or every
   * annotator picked the same category). We return computable:false rather
   * than a number, because 0.00 reads as "total disagreement" when it
   * actually means "not enough data" -- that conflation is issue singyichen/label-suite#491.
   * Callers must render the reason, never coerce to a value.
   *
   * Nominal α only fits nominal categories, so single_label is the only
   * output type derived here; every other type reports
   * 'unsupported_output_type' instead of a fabricated figure. */
  var IAA_NOMINAL_OUTPUT_TYPES = ['single_label'];

  function iaaCategory(outKey, submission) {
    if (!submission) return null;
    /* Bypassed outputs are missing values, not answers -- but CompactAnswer
       does not carry the bypass flag yet (dataset-017 FR-040 records this
       as a separate data-layer item), so today only an absent selection is
       detectable. */
    var state = (submission.previewState && submission.previewState[outKey]) || {};
    var selected = state.selected;
    return (typeof selected === 'string' && selected) ? selected : null;
  }

  function computeIaaAlpha(taskId, runType, outKey) {
    if (IAA_NOMINAL_OUTPUT_TYPES.indexOf(outKey) === -1) {
      return { computable: false, reason: 'unsupported_output_type', outKey: outKey };
    }
    var detail = findTaskDetailProfile(taskId);
    if (!detail) return { computable: false, reason: 'unknown_task', outKey: outKey };

    var perUnit = [];
    (detail.datasetRecords || []).forEach(function (record, index) {
      var sampleId = getRecordId(record, index);
      var counts = {};
      var raters = 0;
      getReviewUnitRows(taskId, runType, sampleId, [outKey]).forEach(function (row) {
        var category = iaaCategory(
          outKey,
          getSubmission(taskId, 'annotator', runType, sampleId, { annotatorId: row.annotator }));
        if (category === null) return;
        counts[category] = (counts[category] || 0) + 1;
        raters += 1;
      });
      if (raters >= 2) perUnit.push({ counts: counts, raters: raters });
    });

    var observed = 0;
    var totals = {};
    var valueCount = 0;
    perUnit.forEach(function (unit) {
      observed += pairwiseDisagreement(unit.counts) / (unit.raters - 1);
      Object.keys(unit.counts).forEach(function (category) {
        totals[category] = (totals[category] || 0) + unit.counts[category];
      });
      valueCount += unit.raters;
    });

    if (valueCount < 2) {
      return {
        computable: false, reason: 'insufficient_samples', outKey: outKey,
        units: perUnit.length, values: valueCount,
      };
    }
    var expected = pairwiseDisagreement(totals) / (valueCount - 1);
    if (expected === 0) {
      return {
        computable: false, reason: 'no_variance', outKey: outKey,
        units: perUnit.length, values: valueCount,
      };
    }
    return {
      computable: true, outKey: outKey,
      alpha: 1 - observed / expected,
      observed: observed, expected: expected,
      units: perUnit.length, values: valueCount,
      raters: Object.keys(totals).length ? countDistinctRaters(taskId, runType, detail, outKey) : 0,
    };
  }

  /* Σ_{c≠k} n_c·n_k over a category-count map. */
  function pairwiseDisagreement(counts) {
    var categories = Object.keys(counts);
    var sum = 0;
    categories.forEach(function (a) {
      categories.forEach(function (b) {
        if (a !== b) sum += counts[a] * counts[b];
      });
    });
    return sum;
  }

  /* How many distinct annotators contributed at least one mark -- shown
     next to α ("N 位標記員"), which is why it counts people rather than
     marks. */
  function countDistinctRaters(taskId, runType, detail, outKey) {
    var seen = {};
    (detail.datasetRecords || []).forEach(function (record, index) {
      var sampleId = getRecordId(record, index);
      getReviewUnitRows(taskId, runType, sampleId, [outKey]).forEach(function (row) {
        if (iaaCategory(outKey, getSubmission(
          taskId, 'annotator', runType, sampleId, { annotatorId: row.annotator })) !== null) {
          seen[row.annotator] = true;
        }
      });
    });
    return Object.keys(seen).length;
  }

  migrateLegacyArbitrationStore();
  seedReviewFlowDemo();

  global.LabelSuiteAnnotationWorkspaceData = {
    resolveTaskProfile: resolveTaskProfile,
    sanitizeRecordForAnnotator: sanitizeRecordForAnnotator,
    getRecordId: getRecordId,
    getRecordDisplayId: getRecordDisplayId,
    getRecordSummaryText: getRecordSummaryText,
    getRecordSummarySearchText: getRecordSummarySearchText,
    getRecordSummaryTags: getRecordSummaryTags,
    getRecordSearchText: getRecordSearchText,
    isSampleSubmitted: isSampleSubmitted,
    getSampleStatus: getSampleStatus,
    getSampleSubmittedAt: getSampleSubmittedAt,
    getSampleSavedAt: getSampleSavedAt,
    markSampleSubmitted: markSampleSubmitted,
    markSampleSaved: markSampleSaved,
    appendSampleTimelineEvent: appendSampleTimelineEvent,
    markSampleRejected: markSampleRejected,
    saveReviewRowDecisionDraft: saveReviewRowDecisionDraft,
    getReviewRowDecisionDraft: getReviewRowDecisionDraft,
    clearReviewRowDecisionDraft: clearReviewRowDecisionDraft,
    getSubmission: getSubmission,
    getSampleAnswers: getSampleAnswers,
    getSampleHistory: getSampleHistory,
    getSubmittedSampleCount: getSubmittedSampleCount,
    getCurrentRoundSubmittedCount: getCurrentRoundSubmittedCount,
    syncDryRunProgress: syncDryRunProgress,
    DEFAULT_ANNOTATOR_ID: DEFAULT_ANNOTATOR_ID,
    DEFAULT_REVIEWER_ID: DEFAULT_REVIEWER_ID,
    REVIEWER_ROSTER: REVIEWER_ROSTER,
    resolveIdentity: resolveIdentity,
    REVIEWER_MOCK_ROWS: REVIEWER_MOCK_ROWS,
    getReviewerMockRows: getReviewerMockRows,
    getReviewUnitRows: getReviewUnitRows,
    computeReviewStats: computeReviewStats,
    countReviewLabels: countReviewLabels,
    dimDeviationClass: dimDeviationClass,
    meanStd: meanStd,
    convertSubmissionAnswer: convertSubmissionAnswer,
    REVIEW_UNIT_STATUS: REVIEW_UNIT_STATUS,
    REVIEW_DECISIONS: REVIEW_DECISIONS,
    ARBITRATION_OUTCOMES: ARBITRATION_OUTCOMES,
    EXCEPTION_POOL_ACTIONS: EXCEPTION_POOL_ACTIONS,
    REVIEW_ASSIGNMENT_GRANULARITY: REVIEW_ASSIGNMENT_GRANULARITY,
    compareOutputAnswer: compareOutputAnswer,
    getReviewUnitStatus: getReviewUnitStatus,
    getAnnotatorLockReason: getAnnotatorLockReason,
    getReviewUnitLane: getReviewUnitLane,
    getReviewUnitTimes: getReviewUnitTimes,
    getSampleFirstSubmittedAt: getSampleFirstSubmittedAt,
    getStickyReviewers: getStickyReviewers,
    getStickyReviewerId: getStickyReviewerId,
    taskReviewerRoster: taskReviewerRoster,
    taskArbiterRoster: taskArbiterRoster,
    taskReviewAssignments: taskReviewAssignments,
    isRosterReviewer: isRosterReviewer,
    getAssignedReviewUnits: getAssignedReviewUnits,
    computeReviewSummary: computeReviewSummary,
    summarizeReviewStatuses: summarizeReviewStatuses,
    formatReviewSummary: formatReviewSummary,
    listRunItems: listRunItems,
    listReviewUnits: listReviewUnits,
    listReviewPoolItems: listReviewPoolItems,
    listActionableReviewUnits: listActionableReviewUnits,
    findNextActionableReviewUnit: findNextActionableReviewUnit,
    NO_ACTIONABLE_REVIEW_LABELS: NO_ACTIONABLE_REVIEW_LABELS,
    getDisputeItems: getDisputeItems,
    itemMergeKey: itemMergeKey,
    placeKey: placeKey,
    answerToken: answerToken,
    isArbiterCandidate: isArbiterCandidate,
    getUnitRulers: getUnitRulers,
    isSamePerson: isSamePerson,
    isAnnotatingArbiter: isAnnotatingArbiter,
    settleUnit: settleUnit,
    reasonText: reasonText,
    getUnitResult: getUnitResult,
    describeLeavingRelations: describeLeavingRelations,
    listLeftRelations: listLeftRelations,
    hasOpenDispute: hasOpenDispute,
    findRulingConflicts: findRulingConflicts,
    readReviewerSubmissions: readReviewerSubmissions,
    getReworkReasons: getReworkReasons,
    getDryRunFeedback: getDryRunFeedback,
    /* label-suite/label-suite#282：annotation-list.html 的清單列說明與回饋
       面板的分隔列都要知道目前是第幾輪。 */
    getCurrentTrialCycle: currentTrialCycle,
    /* label-suite/label-suite#282：進度摘要要把回合號收在它自己那一輪裡，
       不然退回草稿後會配出「第 2 輪 · R3」這種從未存在的組合。 */
    maxRoundOfCycle: maxRoundOfCycle,
    getArbitrationState: getArbitrationState,
    getExceptionPool: getExceptionPool,
    getExceptionPoolVersions: getExceptionPoolVersions,
    exceptionPoolVersionsFor: exceptionPoolVersionsFor,
    exceptionPoolRecordFor: exceptionPoolRecordFor,
    exceptionPoolKeyFor: exceptionPoolKeyFor,
    exceptionPoolEntries: exceptionPoolEntries,
    hasLegitimateFinalizedValue: hasLegitimateFinalizedValue,
    resolveExceptionPoolItem: resolveExceptionPoolItem,
    DEFAULT_PROJECT_LEADER_ID: DEFAULT_PROJECT_LEADER_ID,
    submitArbitration: submitArbitration,
    submitLeaderAdjudication: submitLeaderAdjudication,
    isArbitrationSubmitted: isArbitrationSubmitted,
    PURE_REJECT_VALUE: PURE_REJECT_VALUE,
    computeIaaAlpha: computeIaaAlpha,
    IAA_NOMINAL_OUTPUT_TYPES: IAA_NOMINAL_OUTPUT_TYPES,
  };
})(window);
