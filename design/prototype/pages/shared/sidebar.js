(function () {
  /* 問題回報（#1073）：回報視窗的程式與樣式跟這支檔案放在同一個資料夾，由這裡載入，
     每一頁就不必各自引用。document.currentScript 只在檔案第一次執行時讀得到。 */
  var SIDEBAR_SCRIPT_SRC = (document.currentScript && document.currentScript.src) || '';
  var SYSTEM_ROLE_STORAGE_KEY = 'labelsuite.systemRole';
  var LANG_STORAGE_KEY = 'labelsuite.lang';
  var ACTIVE_TASK_TYPE_STORAGE_KEY = 'labelsuite.activeTaskType';
  var SIDEBAR_COLLAPSED_STORAGE_KEY = 'labelsuite.sidebarCollapsed';
  /* specs/shared/019-workspace-tabs/spec.md 規格常數 TAB_STORAGE_KEY. */
  var WORKSPACE_TAB_STORAGE_KEY = 'labelsuite.workspaceTabs';
  /* specs/shared/019-workspace-tabs/spec.md 規格常數 TAB_SCROLL_STORAGE_KEY
   * (G2b / AC-2.1 / FR-018 / FR-019): per-tab scroll position, keyed by
   * dedupeKey, kept separate from WORKSPACE_TAB_STORAGE_KEY. */
  var WORKSPACE_TAB_SCROLL_STORAGE_KEY = 'labelsuite.workspaceTabScroll';
  /* Implementation detail (not a spec constant): a one-shot flag set right
   * before an AC-3.5 rekey redirect so the destination tab's own
   * mountWorkspaceTabBar() run() knows to show the "switched tabs" notice
   * after its full-page navigation lands. */
  var WORKSPACE_TAB_REKEY_NOTICE_KEY = 'labelsuite.workspaceTabRekeyNotice';
  /* specs/shared/019-workspace-tabs/spec.md 規格常數 TAB_CAP (issue singyichen/label-suite#1075
   * G2c-2 / FR-011 / AC-4.1 / AC-4.2): maximum simultaneously open tabs. */
  var TAB_CAP = 8;
  /* Implementation detail (not a spec constant), mirrors
   * WORKSPACE_TAB_REKEY_NOTICE_KEY above but for the distinct AC-4.2
   * "all 8 tabs unsaved, open blocked" notice. */
  var WORKSPACE_TAB_CAP_NOTICE_KEY = 'labelsuite.workspaceTabCapNotice';
  /* specs/shared/019-workspace-tabs/spec.md 規格常數 TAB_REOPEN_STORAGE_KEY /
   * TAB_REOPEN_CAP (issue singyichen/label-suite#1099 G3 / FR-024): LIFO stack of closed/evicted
   * tabs, capped at 10 (oldest dropped via shift()). */
  var WORKSPACE_TAB_REOPEN_STORAGE_KEY = 'labelsuite.workspaceTabReopenStack';
  var TAB_REOPEN_CAP = 10;
  /* One-shot flag mirroring WORKSPACE_TAB_CAP_NOTICE_KEY above, for
   * close-all's (FR-025) skipped-count hint surviving the navigation to
   * the surviving tab the active one was closed in favor of. */
  var WORKSPACE_TAB_CLOSE_ALL_NOTICE_KEY = 'labelsuite.workspaceTabCloseAllNotice';
  /* AC-2.4: set right before the logout handler clears both keys above, so
   * the pagehide-driven scroll capture below (which fires during the
   * resulting navigation to the login page) does not recreate
   * TAB_SCROLL_STORAGE_KEY after it was just cleared. */
  var workspaceTabLoggingOut = false;

  /* label-suite/label-suite#195（規格 01-01 Q3，維護者 2026-11-09）：已登入的人
   * 直接開登入、註冊、忘記密碼或重設密碼這四頁 → 直接前往儀表板，不顯示該頁。
   * 01-01 `:191` 定了這一條，01-02 `:37` 與 01-03 `:37` 各自寫「比照 01-01 Q3」，
   * 所以涵蓋四頁、不只登入頁。
   *
   * 這份 prototype 原本完全沒有登入狀態的概念——登入頁的送出就是直接
   * `location.href` 到儀表板，沒有任何地方記得你登入過。維護者 2026-11-12 裁定
   * 用「旗標為主、網址參數當逃生口」：旗標在這裡，因為登出處理已經住在這個模組，
   * 讓同一個地方負責設與清。 */
  var LOGGED_IN_STORAGE_KEY = 'labelsuite.loggedIn';

  /* label-suite/label-suite#195: 規格 01-04 §頭像 第 2、5、6 條要求存好的頭像在側欄
   * 看得到、重新整理之後還在。側欄在每一頁都掛著，所以讀取與清除住在這裡，個人設定頁
   * 只負責寫入；原本只有那一頁會畫，換頁之後 chip 又退回縮寫。
   * 清除跟著登出走，比照旁邊的 clearStoredSystemRole()（FR-018／ADR-037：不讓下一個
   * 人繼承上一位的東西）。 */
  var AVATAR_STORAGE_KEY = 'label-suite-profile-avatar';

  /* 規格 07-05 Q23、07-01 §回報問題 第 7 條：這個部署沒有設定議題追蹤時，側欄、手機品牌列與
     追蹤碼那一行都沒有「回報問題」。原型用網址參數 tracker=off 叫出這個狀態（tracker=on 還原），
     記在 sessionStorage，換頁後仍然有效。回報管理照常進得來（規格 06-03 §邊界情況）。 */
  var ISSUE_TRACKER_OFF_STORAGE_KEY = 'labelsuite.issueTrackerOff';

  function isIssueTrackerConfigured() {
    try {
      var param = new URLSearchParams(window.location.search).get('tracker');
      if (param === 'off') window.sessionStorage.setItem(ISSUE_TRACKER_OFF_STORAGE_KEY, '1');
      if (param === 'on') window.sessionStorage.removeItem(ISSUE_TRACKER_OFF_STORAGE_KEY);
      return window.sessionStorage.getItem(ISSUE_TRACKER_OFF_STORAGE_KEY) !== '1';
    } catch (error) {
      return true;
    }
  }

  /* 規格 07-01 §導覽項目與可見性 第 7、8 條（07-01 Q27、Q28）：缺任務角色的「標記作業」與「資料集分析」
     顯示但停用。原型沒有真的任務成員資料，用示範參數 task_roles 指定「這位使用者在所有任務裡的任務角色」，
     記在 sessionStorage，換頁後仍然有效（同 tracker=off 的做法）：
       - task_roles=none      → 在任何一個任務都沒有任務角色：第 7 條成立、第 8 條成立，兩項都停用
       - task_roles=annotator → 在某些任務是標記員、在任何一個任務都不是專案負責人：只有「資料集分析」停用（第 8 條）
       - task_roles=reviewer  → 在某些任務是審核員、在任何一個任務都不是專案負責人：只有「資料集分析」停用（第 8 條）
       - task_roles=lead      → 至少在一個任務是專案負責人：兩項都可以點（第 7 條的三種角色之一，也滿足第 8 條）
       - 用逗號疊加（例如 task_roles=annotator,reviewer）→ 身兼幾種角色，照聯集算
       - 其他值（例如 task_roles=all）→ 清掉示範，回到原型預設：兩項都可以點
     「有任務角色」照第 7 條讀作「在任一個任務是標記員、審核員或專案負責人」；「負責任務」照第 8 條讀作
     「在任一個任務是專案負責人」。兩條都看任一個任務，不看目前任務（第三個導覽項讀作什麼仍看 opts.taskRole）。
     第 12 條（任務角色改變時下一次操作才更新）原型不示範（#1027 維護者裁定）。 */
  var DEMO_TASK_ROLES_STORAGE_KEY = 'labelsuite.demoTaskRoles';
  var DEMO_TASK_ROLE_PATTERN = /^(none|(annotator|reviewer|lead)(,(annotator|reviewer|lead))*)$/;

  function readDemoTaskRoles() {
    try {
      var param = new URLSearchParams(window.location.search).get('task_roles');
      if (param !== null) {
        if (DEMO_TASK_ROLE_PATTERN.test(param)) {
          window.sessionStorage.setItem(DEMO_TASK_ROLES_STORAGE_KEY, param);
        } else {
          window.sessionStorage.removeItem(DEMO_TASK_ROLES_STORAGE_KEY);
        }
      }
      var stored = window.sessionStorage.getItem(DEMO_TASK_ROLES_STORAGE_KEY);
      return DEMO_TASK_ROLE_PATTERN.test(stored) ? stored : '';
    } catch (error) {
      return '';
    }
  }

  /* 回傳兩個導覽項各自停不停用；demo 是 readDemoTaskRoles() 的值，空字串代表沒有示範。 */
  function resolveDisabledNav(demo) {
    return {
      annotation: demo === 'none',
      dataset: demo !== '' && demo.split(',').indexOf('lead') === -1
    };
  }

  /* 規格 07-01 §已確認決議 Q31：停用導覽項的說明，兩個項目各一句。 */
  var disabledNavHintI18n = {
    zh: {
      annotation: '你還沒有參與任何任務。被加入任務擔任標記員、審核員或專案負責人之後，就能使用標記作業。',
      dataset: '資料集分析只開放給專案負責人。你成為任一個任務的專案負責人之後，就能使用。'
    },
    en: {
      annotation: "You aren't on any task yet. Once you're added to a task as an annotator, reviewer or project lead, you can use Annotation.",
      dataset: 'Dataset analysis is only for project leads. You can use it once you lead a task.'
    }
  };

  /* 規格 07-01 §回報問題 第 1～3 條：入口的名稱（收合時也是圖示的無障礙名稱）。 */
  var issueReportEntryI18n = {
    zh: { label: '回報問題' },
    en: { label: 'Report a problem' }
  };

  function updateIssueReportEntryLanguage(lang) {
    var label = issueReportEntryI18n[normalizeLang(lang)].label;
    ['issueReportBtn', 'mobileIssueReportBtn'].forEach(function (id) {
      var btn = document.getElementById(id);
      if (!btn) return;
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    });
  }

  /* 載入回報視窗（pages/shared/issue-report.js 與 .css）。載入完成後由它自己接上兩個入口按鈕。 */
  function loadIssueReportModule() {
    /* 頁面自己引用了這支檔案（回報管理頁要用回放與追蹤碼那一行）：已經載入，只要接上入口。 */
    if (window.LabelSuiteIssueReport) { window.LabelSuiteIssueReport.bindEntries(); return; }
    if (!SIDEBAR_SCRIPT_SRC || document.getElementById('issueReportScript')) return;
    var base = SIDEBAR_SCRIPT_SRC.replace(/sidebar\.js(\?.*)?$/, '');
    if (!document.querySelector('link[href$="issue-report.css"]')) {
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = base + 'issue-report.css';
      document.head.appendChild(link);
    }
    var script = document.createElement('script');
    script.id = 'issueReportScript';
    script.src = base + 'issue-report.js';
    document.body.appendChild(script);
  }

  function readStoredAvatar() {
    try { return window.localStorage.getItem(AVATAR_STORAGE_KEY) || null; } catch (error) { return null; }
  }

  /* 回傳是否真的寫進去了。data URL 比原檔大約三分之一，而 localStorage 大約只有
     5 MB，所以一張合格的 5 MB 圖存不下——呼叫端要據此告訴使用者，不能顯示成功。 */
  function writeStoredAvatar(dataUrl) {
    try {
      if (dataUrl) window.localStorage.setItem(AVATAR_STORAGE_KEY, dataUrl);
      else window.localStorage.removeItem(AVATAR_STORAGE_KEY);
      return true;
    } catch (error) {
      return false;
    }
  }

  function clearStoredAvatar() {
    try { window.localStorage.removeItem(AVATAR_STORAGE_KEY); } catch (error) { /* private mode */ }
  }

  function markLoggedIn() {
    try { window.localStorage.setItem(LOGGED_IN_STORAGE_KEY, '1'); } catch (error) { /* private mode */ }
  }

  function clearLoggedIn() {
    try { window.localStorage.removeItem(LOGGED_IN_STORAGE_KEY); } catch (error) { /* private mode */ }
  }

  function isLoggedIn() {
    try { return window.localStorage.getItem(LOGGED_IN_STORAGE_KEY) === '1'; } catch (error) { return false; }
  }

  /* 四頁在載入時呼叫。回傳 true 表示已經導走、呼叫端不要再渲染。
   *
   * 兩個網址參數都是演示用的逃生口，比照任務詳情頁的 `?sim_403=1` 慣例：
   *   `?sim_logged_out=1` 無論旗標如何都留在本頁——沒有它的話，旗標一寫下去
   *     四頁都會把你導開，而這四頁上沒有側欄可以按登出，你就回不來了。
   *   `?sim_logged_in=1` 無論旗標如何都導走，方便直接演示這一條。 */
  function redirectIfLoggedIn(dashboardHref) {
    /* 規格 01-01 Q3 說的是「已登入的人**開那一頁**」。規格書裡的線框不是在用
       產品，是在看畫面：`PrototypeFrame` 用 iframe 載入同一個 origin
       （`127.0.0.1:4331`）的頁面，所以旗標一寫下去，01-01、01-02、01-03 共 29 個
       線框都會在框內跳走，讀者就看不到規格正在描述的那個畫面。元件只吃 `page`，
       沒辦法替線框加上逃生口參數，所以這裡自己判斷。
       同一個判準在 `pages/account/verify-email.html` 的 `embedded()` 還有一份
       （label-suite/label-suite#297，那一頁自己的跳轉與旗標也要擋）。兩處各
       一行、沒有抽成共用，改其中一邊時記得看另一邊。 */
    if (window.top !== window.self) return false;
    var params;
    try { params = new URLSearchParams(window.location.search); } catch (error) { params = null; }
    var forceOut = params && params.get('sim_logged_out') === '1';
    var forceIn = params && params.get('sim_logged_in') === '1';
    if (forceOut) return false;
    if (!forceIn && !isLoggedIn()) return false;
    window.location.replace(dashboardHref || '../dashboard/dashboard.html');
    return true;
  }

  /* FR-012 (issue singyichen/label-suite#1075 G2c-1): the predicate a page (annotation-workspace,
   * task-new) registers via registerWorkspaceUnsavedPredicate() below --
   * a zero-arg function this module polls only at the pagehide moment
   * captureWorkspaceTabUnsavedState() runs. Pages that never register one
   * (e.g. dashboard) leave this null. */
  var workspaceUnsavedPredicate = null;
  function registerWorkspaceUnsavedPredicate(predicateFn) {
    workspaceUnsavedPredicate = predicateFn;
  }

  /* 關閉目前的頁籤之前先問頁面（規格 07-02 §未儲存保護 第 6 條）：guardFn(proceed, beforeAsk) 回傳 false 就先不關，
     頁面打開自己的確認視窗之前呼叫 beforeAsk()，按了放棄之後再呼叫 proceed() 繼續關。losesWorkFn() 說關掉會不會有東西不見：
     有未儲存變更、但關了不會不見的（例如已經存好的決策草稿），不會被自動淘汰，可是在背景也能直接關。
     沒有登記的頁面照舊。 */
  var workspaceCloseGuard = null;
  var workspaceCloseLosesWork = null;
  function registerWorkspaceCloseGuard(guardFn, losesWorkFn) {
    workspaceCloseGuard = guardFn;
    workspaceCloseLosesWork = losesWorkFn;
  }

  /* issue singyichen/label-suite#1041: last-mounted taskRole, persisted at module scope so
   * applyGlobalLanguage() can re-resolve #navAnnotation's role-dependent
   * label on every language switch, not just at initial mount. */
  var currentTaskRole = null;
  /* 掛載時呼叫端有沒有傳 opts.roleIndicator。傳了就是 FR-020A 的顯式覆寫入口
     （例如系統管理的頁面固定顯示「系統管理員」），切語言時不得被任務角色蓋掉。 */
  var currentRoleIndicatorIsExplicit = false;

  /* 規格 07-01 §已確認決議 Q2（維護者 2026-11-08）：標記員讀「標記員」，
     完全沒有任務角色讀「一般使用者」。來源 shared:FR-020A 的第三支同時覆蓋這兩種人，
     裁決把它們拆開，所以是四個分支。
     注意兩種命名法：reviewer／project_leader 這兩個鍵本來就只當角色標示用，
     而 roleAnnotator／roleNoTaskRole 加前綴是為了避開同字典裡的 annotator
     ——那一個是導覽項標籤（「標記作業」），不是角色標示。 */
  function resolveRoleIndicator(taskRole, labels) {
    if (taskRole === 'reviewer') return labels.reviewer;
    if (taskRole === 'project_leader') return labels.project_leader;
    if (taskRole === 'annotator') return labels.roleAnnotator;
    return labels.roleNoTaskRole;
  }

  function normalizeSystemRole(role) {
    return role === 'super_admin' ? 'super_admin' : 'user';
  }

  /* issue singyichen/label-suite#932: derive the avatar chip's initials from the displayed user
   * name so every page shows the right letters, not just dashboard (which
   * overrides them explicitly via updateUserChip's avatarLabel option).
   * Zero-width characters (U+200B/U+200C/U+200D/U+FEFF) are stripped first
   * so a name made only of them still falls back to the "U" placeholder
   * instead of rendering an invisible initial (code review finding). */
  function computeAvatarInitials(name) {
    var cleaned = String(name || '').replace(/[\u200B\u200C\u200D\uFEFF]/g, '');
    var parts = cleaned.split(/\s+/).filter(function (part) {
      return part.length > 0;
    });
    if (parts.length === 0) return 'U';
    return parts.map(function (part) {
      return part.charAt(0).toUpperCase();
    }).join('');
  }

  /* issue singyichen/label-suite#946: single source of truth for the userName default so
   * renderSidebar() and mountSidebar() never drift apart. */
  function resolveUserName(opts) {
    return opts.userName || 'Iris Tsai';
  }

  function readStoredSystemRole() {
    try {
      var value = window.localStorage.getItem(SYSTEM_ROLE_STORAGE_KEY);
      if (!value) return null;
      return normalizeSystemRole(value);
    } catch (error) {
      return null;
    }
  }

  /* issue singyichen/label-suite#1266 / ADR-037: fail closed. A missing system role resolves to the
   * lowest privilege ('user'), never 'super_admin'. The legacy opts.hideAdmin
   * flag is accepted but no longer changes the outcome. */
  function resolveSystemRole(opts) {
    return normalizeSystemRole(opts.systemRole || readStoredSystemRole() || 'user');
  }

  function clearStoredSystemRole() {
    try {
      window.localStorage.removeItem(SYSTEM_ROLE_STORAGE_KEY);
    } catch (error) {
      // Ignore storage errors in prototype mode.
    }
  }

  function persistSystemRole(systemRole) {
    try {
      window.localStorage.setItem(SYSTEM_ROLE_STORAGE_KEY, normalizeSystemRole(systemRole));
    } catch (error) {
      // Ignore storage errors in prototype mode.
    }
  }

  function normalizeLang(lang) {
    return lang === 'en' ? 'en' : 'zh';
  }

  /* issue singyichen/label-suite#811: single source for the two bypass-related vocabularies that
   * `無法判定` used to conflate -- the annotator's answer value
   * (`OutputAnswer.bypass`) and the reviewer's decision value
   * (`REVIEW_DECISIONS` `bypass`). All consumers read from here instead of
   * hardcoding either string (design.md D1/D2). */
  var BYPASS_WORDING = {
    zh: { answer: '無法判定 (Bypass)', decision: '無法裁決' },
    en: { answer: 'Unable to determine (Bypass)', decision: 'Cannot adjudicate' }
  };

  /* label-suite/label-suite#195 (spec 01-03 Q2, spec 01-02 §註冊成功 clause 3):
   * one message for every reason a one-time link cannot be used -- expired,
   * already used, or superseded by a later request. Two pages land on such a
   * link (reset-password and verify-email) and 01-02 says they say the SAME
   * thing, so the string is defined once here and both read it. Naming the
   * cause would tell whoever holds the link that it existed and what became
   * of it. The pages differ only in where the button goes. */
  var ONE_TIME_LINK_WORDING = {
    zh: { unusable: '連結無法使用，請重新申請' },
    en: { unusable: 'This link can no longer be used. Please request a new one.' }
  };

  var shortcutI18n = {
    zh: {
      shortcutLabel: '快捷鍵',
      shortcutCloseAria: '關閉快捷鍵',
      shortcutSubtitle: '目前頁面可用快捷鍵',
      globalTitle: '全域',
      globalOpen: '開啟快捷鍵總覽',
      globalClose: '關閉視窗或取消選取',
      workspaceTitle: '工作區',
      workspaceSave: '儲存草稿',
      workspaceSubmit: '送出目前標記',
      workspacePrevious: '上一筆',
      workspaceNext: '下一筆',
      tabsTitle: '頁籤',
      tabsSwitch: '切換至對應位置頁籤',
      tabsClose: '關閉作用中頁籤',
      tabsReopen: '重開剛關閉的頁籤',
      reviewTitle: '審核',
      reviewApprove: '通過',
      /* issue singyichen/label-suite#596 (design.md 已確認決策 #1): 審核「退回」流程與 `R` 快捷鍵已
       * 廢除，`B`（無法判定）取而代之
       * （annotation-workspace.config.js setupReviewShortcuts()）。 */
      reviewBypass: BYPASS_WORDING.zh.decision,
      switchToDark: '切換為深色模式',
      switchToLight: '切換為淺色模式'
    },
    en: {
      shortcutLabel: 'Keyboard shortcuts',
      shortcutCloseAria: 'Close keyboard shortcuts',
      shortcutSubtitle: 'Available shortcuts for this page',
      globalTitle: 'Global',
      globalOpen: 'Open shortcut overview',
      globalClose: 'Close dialog or clear selection',
      workspaceTitle: 'Annotation workspace',
      workspaceSave: 'Save draft',
      workspaceSubmit: 'Submit current annotation',
      workspacePrevious: 'Previous sample',
      workspaceNext: 'Next sample',
      tabsTitle: 'Tabs',
      tabsSwitch: 'Switch to a tab by position',
      tabsClose: 'Close the active tab',
      tabsReopen: 'Reopen the most recently closed tab',
      reviewTitle: 'Review',
      reviewApprove: 'Approve',
      reviewBypass: BYPASS_WORDING.en.decision,
      switchToDark: 'Switch to dark mode',
      switchToLight: 'Switch to light mode'
    }
  };

  /* 標題就是事件名稱（規格 07-04 §兩個消費端，Q8），和個人設定的通知設定那張表同字（01-04、S209）；
     第 7、8 列不在那張表上。 */
  var notificationI18n = {
    zh: {
      bellAriaLabel: '通知',
      bellUnreadTpl: '通知，{n} 則未讀',
      unread: '未讀',
      deletedActorTpl: '已刪除的使用者 #{code}',
      dropdownTitle: '通知',
      markAllRead: '全部標為已讀',
      emptyText: '目前沒有通知',
      loadFailedText: '通知載入失敗，請稍後再試',
      events: {
        annotation_complete: '標記員完成標記作業',
        review_complete: '審核員完成審核',
        dry_run_exceptions: '試標例外待處置',
        formal_annotation_all_done: '正式標記全員完成',
        assignment_created_annotator: '你被分配標記清單',
        assignment_created_reviewer: '你被分配審核清單',
        export_complete: '匯出完成',
        iaa_pending: 'IAA 待確認',
        issue_report_created: '有新的問題回報'
      }
    },
    en: {
      bellAriaLabel: 'Notifications',
      bellUnreadTpl: 'Notifications, {n} unread',
      unread: 'Unread',
      deletedActorTpl: 'Deleted user #{code}',
      dropdownTitle: 'Notifications',
      markAllRead: 'Mark all as read',
      emptyText: 'No notifications',
      loadFailedText: 'Notifications could not be loaded. Please try again later.',
      events: {
        annotation_complete: 'Annotator completes annotation',
        review_complete: 'Reviewer completes review',
        dry_run_exceptions: 'Dry run exceptions to resolve',
        formal_annotation_all_done: 'All annotators complete formal annotation',
        assignment_created_annotator: 'You are assigned an annotation list',
        assignment_created_reviewer: 'You are assigned a review list',
        export_complete: 'Export completed',
        iaa_pending: 'IAA awaiting confirmation',
        issue_report_created: 'New problem report'
      }
    }
  };

  /* PROTOTYPE-ONLY：sim_notifications=empty 清單是空的、=error 清單載入失敗（07-01-S44）、
     =many 有 53 則、較早的 3 則未讀（07-01-S107）、=deleted 操作者的帳號都已刪除（07-04-S27、S28）。
     在頁面整理網址之前先讀。 */
  var simNotifications = new URLSearchParams(window.location.search).get('sim_notifications');

  function setTextById(id, text) {
    var el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function updateShortcutHelpLanguage(lang) {
    var t = shortcutI18n[normalizeLang(lang)];
    ['shortcutHelpBtn'].forEach(function (id) {
      var btn = document.getElementById(id);
      if (!btn) return;
      btn.setAttribute('aria-label', t.shortcutLabel);
      btn.setAttribute('title', t.shortcutLabel);
    });

    var closeBtn = document.getElementById('shortcutHelpCloseBtn');
    if (closeBtn) closeBtn.setAttribute('aria-label', t.shortcutCloseAria);

    setTextById('shortcutHelpTitle', t.shortcutLabel);
    setTextById('shortcutHelpSubtitle', t.shortcutSubtitle);
    setTextById('shortcutGlobalTitle', t.globalTitle);
    setTextById('shortcutGlobalOpen', t.globalOpen);
    setTextById('shortcutGlobalClose', t.globalClose);
    setTextById('shortcutWorkspaceTitle', t.workspaceTitle);
    setTextById('shortcutWorkspaceSave', t.workspaceSave);
    setTextById('shortcutWorkspaceSubmit', t.workspaceSubmit);
    setTextById('shortcutWorkspacePrevious', t.workspacePrevious);
    setTextById('shortcutWorkspaceNext', t.workspaceNext);
    setTextById('shortcutTabsTitle', t.tabsTitle);
    setTextById('shortcutTabsSwitch', t.tabsSwitch);
    setTextById('shortcutTabsClose', t.tabsClose);
    setTextById('shortcutTabsReopen', t.tabsReopen);
    setTextById('shortcutReviewTitle', t.reviewTitle);
    setTextById('shortcutReviewApprove', t.reviewApprove);
    setTextById('shortcutReviewBypass', t.reviewBypass);
    updateSidebarThemeToggleLanguage(lang);
  }

  function getStoredThemeChoice() {
    try {
      var value = window.localStorage.getItem('label-suite-theme');
      return value === 'dark' ? 'dark' : 'light';
    } catch (error) {
      return 'light';
    }
  }

  function getResolvedTheme() {
    if (window.LabelSuiteTheme && typeof window.LabelSuiteTheme.getResolved === 'function') {
      return window.LabelSuiteTheme.getResolved();
    }
    var attr = document.documentElement.getAttribute('data-theme');
    return attr === 'dark' ? 'dark' : getStoredThemeChoice();
  }

  function setThemeChoice(choice) {
    if (window.LabelSuiteTheme && typeof window.LabelSuiteTheme.setChoice === 'function') {
      window.LabelSuiteTheme.setChoice(choice);
      syncSidebarThemeToggle();
      return;
    }
    try {
      window.localStorage.setItem('label-suite-theme', choice);
    } catch (error) {
      // Ignore storage errors in prototype mode.
    }
    document.documentElement.setAttribute('data-theme', choice === 'dark' ? 'dark' : 'light');
    syncSidebarThemeToggle();
  }

  function syncSidebarThemeToggle() {
    var resolved = getResolvedTheme();
    var nextChoice = resolved === 'dark' ? 'light' : 'dark';
    ['sidebarThemeToggleBtn', 'mobileThemeToggleBtn'].forEach(function (id) {
      var btn = document.getElementById(id);
      if (!btn) return;
      btn.dataset.nextTheme = nextChoice;
      btn.classList.toggle('is-dark', resolved === 'dark');
    });
    updateSidebarThemeToggleLanguage(readStoredLang());
  }

  function updateSidebarThemeToggleLanguage(lang) {
    var t = shortcutI18n[normalizeLang(lang)];
    var resolved = getResolvedTheme();
    var label = resolved === 'dark' ? t.switchToLight : t.switchToDark;
    ['sidebarThemeToggleBtn', 'mobileThemeToggleBtn'].forEach(function (id) {
      var btn = document.getElementById(id);
      if (!btn) return;
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    });
  }

  function keycap(label) {
    return '<span class="shortcut-keycap" data-testid="shortcut-keycap">' + label + '</span>';
  }

  function keyGroup(keys) {
    return '<dd class="shortcut-key-group">' + keys.map(keycap).join('') + '</dd>';
  }

  function readStoredLang() {
    try {
      var value = window.localStorage.getItem(LANG_STORAGE_KEY);
      return normalizeLang(value);
    } catch (error) {
      return 'zh';
    }
  }

  function persistLang(lang) {
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, normalizeLang(lang));
    } catch (error) {
      // Ignore storage errors in prototype mode.
    }
  }

  function applyGlobalLanguage(lang, options) {
    var normalizedLang = normalizeLang(lang);
    var opts = options || {};
    var langCode = normalizedLang === 'zh' ? 'ZH' : 'EN';

    persistLang(normalizedLang);
    document.documentElement.lang = normalizedLang === 'zh' ? 'zh-TW' : 'en';

    var labelIds = Array.isArray(opts.labelIds) ? opts.labelIds : ['langLabel', 'mobileLangLabel'];
    labelIds.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.textContent = langCode;
    });

    if (typeof opts.langToggleAria === 'string') {
      var toggleIds = Array.isArray(opts.toggleIds) ? opts.toggleIds : ['langToggle', 'mobileLangToggle'];
      toggleIds.forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.setAttribute('aria-label', opts.langToggleAria);
      });
    }

    updateShortcutHelpLanguage(normalizedLang);
    updateAdminSubmenuLanguage(normalizedLang);
    updateIssueReportEntryLanguage(normalizedLang);
    updateL0NavLanguage(normalizedLang);
    if (refreshNotifications) refreshNotifications();
    updateRoleIndicatorLanguage(normalizedLang);

    /* 這一段放在 updateRoleIndicatorLanguage 之後：顯式覆寫入口的優先序不變。 */
    if (typeof opts.roleLabel === 'string') {
      var roleEl = document.getElementById('roleIndicator');
      if (roleEl) roleEl.textContent = opts.roleLabel;
    }

    return normalizedLang;
  }

  /* FR-021 要求 L0 標籤每次切語言都重新解析；角色標示同理，否則沒有傳顯式覆寫的頁面
     在英文模式下會看到中文。掛載時傳了 opts.roleIndicator 的頁面不碰——那是顯式覆寫。 */
  function updateRoleIndicatorLanguage(lang) {
    if (currentRoleIndicatorIsExplicit) return;
    var labels = taskRoleI18n[normalizeLang(lang)];
    setTextById('roleIndicator', resolveRoleIndicator(currentTaskRole, labels));
  }

  function readStoredActiveTaskType() {
    try {
      return window.localStorage.getItem(ACTIVE_TASK_TYPE_STORAGE_KEY) || '';
    } catch (error) {
      return '';
    }
  }

  function persistActiveTaskType(taskType) {
    try {
      if (!taskType) {
        window.localStorage.removeItem(ACTIVE_TASK_TYPE_STORAGE_KEY);
        return;
      }
      window.localStorage.setItem(ACTIVE_TASK_TYPE_STORAGE_KEY, String(taskType));
    } catch (error) {
      // Ignore storage errors in prototype mode.
    }
  }

  function normalizeSidebarCollapsed(value) {
    return value === true || value === 'true' || value === '1';
  }

  function readStoredSidebarCollapsed() {
    try {
      return normalizeSidebarCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY));
    } catch (error) {
      return false;
    }
  }

  function persistSidebarCollapsed(collapsed) {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, collapsed ? 'true' : 'false');
    } catch (error) {
      // Ignore storage errors in prototype mode.
    }
  }

  function shouldEnableDesktopSidebarCollapse() {
    if (!window || !window.matchMedia) return false;
    return window.matchMedia('(min-width: 768px)').matches;
  }

  function isDesktopViewport() {
    if (!window || !window.matchMedia) return false;
    return window.matchMedia('(min-width: 768px)').matches;
  }

  function applySidebarCollapsed(collapsed) {
    var isCollapsed = normalizeSidebarCollapsed(collapsed) && shouldEnableDesktopSidebarCollapse();
    if (document && document.body) {
      document.body.classList.toggle('sidebar-collapsed', isCollapsed);
    }
  }

  function isInteractiveSidebarTarget(target) {
    if (!target) return false;
    var element = target.nodeType === 1 ? target : target.parentElement;
    if (!element || !element.closest) return false;
    return !!element.closest('a, button, input, select, textarea, label, [contenteditable="true"], [role="button"], [data-no-sidebar-toggle="true"]');
  }

  function shouldHideAdminByRole(systemRole) {
    return systemRole !== 'super_admin';
  }

  /* Admin submenu (issue singyichen/label-suite#725): the "System Administration" L0 item stays a
   * single item (spec 008 FR-002/FR-003A/SC-003 unchanged); on Desktop with
   * the sidebar expanded it additionally exposes a two-link submenu so
   * super_admin can reach role-settings without first landing on
   * user-management. Mobile and Desktop collapsed keep the prior
   * single-link behavior (FR-019D). */
  var ADMIN_USER_MANAGEMENT_FILE = 'user-management.html';
  var ADMIN_ROLE_SETTINGS_FILE = 'role-settings.html';
  /* 規格 06-03 Q1：「系統管理」次選單的第三項「回報管理」。 */
  var ADMIN_REPORT_MANAGEMENT_FILE = 'report-management.html';

  var adminSubmenuI18n = {
    zh: { users: '使用者管理', roles: '角色設定', reports: '回報管理' },
    en: { users: 'User Management', roles: 'Role Settings', reports: 'Report Management' }
  };

  /* issue singyichen/label-suite#944: FR-020 / FR-020A -- resolves navAnnotation / roleIndicator
     from opts.taskRole at mount time, converging the reviewer-mode
     overrides that annotation-workspace.config.js previously patched in
     post-mount (issue singyichen/label-suite#309, issue singyichen/label-suite#931). */
  var taskRoleI18n = {
    zh: { reviewer: '審核員', project_leader: '專案負責人', annotationLabel: '審核作業', projectLeaderAnnotationLabel: '例外處置', annotator: '標記作業', roleAnnotator: '標記員', roleNoTaskRole: '一般使用者' },
    en: { reviewer: 'Reviewer', project_leader: 'Project leader', annotationLabel: 'Review', projectLeaderAnnotationLabel: 'Exception Disposition', annotator: 'Annotation', roleAnnotator: 'Annotator', roleNoTaskRole: 'General user' }
  };

  /* issue singyichen/label-suite#1041 FR-021: the five non-annotation L0 labels' bilingual
     values, mirroring adminSubmenuI18n's shape. */
  var l0NavI18n = {
    zh: { navDashboard: '儀表板', navTaskManagement: '任務管理', navDataset: '資料集分析', navAdmin: '系統管理', navProfile: '個人設定' },
    en: { navDashboard: 'Dashboard', navTaskManagement: 'Task Management', navDataset: 'Dataset Analytics', navAdmin: 'System Administration', navProfile: 'Profile' }
  };

  function getRoleSettingsHref(adminHref) {
    if (!adminHref || adminHref.indexOf(ADMIN_USER_MANAGEMENT_FILE) === -1) return adminHref;
    return adminHref.replace(ADMIN_USER_MANAGEMENT_FILE, ADMIN_ROLE_SETTINGS_FILE);
  }

  function getReportManagementHref(adminHref) {
    if (!adminHref || adminHref.indexOf(ADMIN_USER_MANAGEMENT_FILE) === -1) return adminHref;
    return adminHref.replace(ADMIN_USER_MANAGEMENT_FILE, ADMIN_REPORT_MANAGEMENT_FILE);
  }

  function getCurrentAdminSubKey() {
    var path = window.location.pathname;
    if (path.indexOf(ADMIN_REPORT_MANAGEMENT_FILE) !== -1) return 'report-management';
    if (path.indexOf(ADMIN_ROLE_SETTINGS_FILE) !== -1) return 'role-settings';
    if (path.indexOf(ADMIN_USER_MANAGEMENT_FILE) !== -1) return 'user-management';
    return null;
  }

  function updateAdminSubmenuLanguage(lang) {
    var translations = adminSubmenuI18n[normalizeLang(lang)];
    setTextById('navAdminSubUsersLabel', translations.users);
    setTextById('navAdminSubRolesLabel', translations.roles);
    setTextById('navAdminSubReportsLabel', translations.reports);
  }

  /* issue singyichen/label-suite#1041 FR-021: re-resolves all six L0 labels on every language
     switch (not only at initial mount), mirroring updateAdminSubmenuLanguage()
     above. #navAnnotation's label depends on the last-mounted taskRole
     (currentTaskRole), mirroring navItems' annotation entry's ternary
     (renderSidebar() below). */
  /* 導覽項的名稱換語言時，連帶換掉連結上的 aria-label 與 title：aria-label 蓋過看得到的文字，
     而收合時文字 span 是 display: none，名稱只剩 aria-label，所以不能拿掉它，只能跟著換
     （規格 07-01 §導覽項目與可見性 第 11 條：螢幕閱讀器讀得到名稱；#1027 審查）。 */
  function setNavLabelById(id, text) {
    setTextById(id, text);
    var el = document.getElementById(id);
    var link = el && el.closest ? el.closest('.nav-link') : null;
    if (!link) return;
    if (link.hasAttribute('aria-label')) link.setAttribute('aria-label', text);
    if (link.hasAttribute('title')) link.setAttribute('title', text);
  }

  function updateL0NavLanguage(lang) {
    var normalizedLang = normalizeLang(lang);
    var translations = l0NavI18n[normalizedLang];
    setNavLabelById('navDashboard', translations.navDashboard);
    setNavLabelById('navTaskManagement', translations.navTaskManagement);
    setNavLabelById('navDataset', translations.navDataset);
    setNavLabelById('navAdmin', translations.navAdmin);
    setNavLabelById('navProfile', translations.navProfile);

    /* 停用導覽項的說明跟著語言換（規格 07-01 §導覽項目與可見性 第 10 條）。 */
    var hints = disabledNavHintI18n[normalizedLang];
    setTextById('navAnnotationDisabledHint', hints.annotation);
    setTextById('navDatasetDisabledHint', hints.dataset);
    refreshOpenNavHint();

    var taskRoleLabels = taskRoleI18n[normalizedLang];
    setNavLabelById('navAnnotation',
      currentTaskRole === 'reviewer' ? taskRoleLabels.annotationLabel :
      currentTaskRole === 'project_leader' ? taskRoleLabels.projectLeaderAnnotationLabel :
      taskRoleLabels.annotator);
  }

  function isAdminSubmenuAvailable() {
    // Use the desktop boundary (shouldEnableDesktopSidebarCollapse) so the
    // submenu only opens where sidebar.css shows it. brand.md puts mobile at
    // max-width 767px and desktop at min-width 768px, so this and
    // isDesktopViewport() now agree at exactly 768px; before that ruling the
    // CSS mobile query was 768px and the two disagreed there, leaving the
    // trigger toggling an invisible menu instead of falling back to
    // data-admin-href (issue singyichen/label-suite#725 PR review).
    return shouldEnableDesktopSidebarCollapse() && !document.body.classList.contains('sidebar-collapsed');
  }

  function setAdminSubmenuExpanded(trigger, submenu, expanded) {
    if (!trigger || !submenu) return;
    trigger.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    submenu.classList.toggle('open', expanded);
    submenu.setAttribute('aria-hidden', expanded ? 'false' : 'true');
  }

  /* 規格 06-03 Q13：降級成平台成員後，「有新的問題回報」從通知清單消失、也不算未讀；
     升回系統管理員時重新出現。通知區塊掛上後把重畫函式放在這裡，角色或語言一改就重算。 */
  var refreshNotifications = null;

  function applySystemRole(systemRole) {
    var normalizedRole = normalizeSystemRole(systemRole);
    var adminItem = document.getElementById('navAdminItem');
    if (adminItem) {
      adminItem.classList.toggle('hidden', shouldHideAdminByRole(normalizedRole));
    }
    persistSystemRole(normalizedRole);
    if (refreshNotifications) refreshNotifications();
  }

  function navItem(config, activeNav) {
    var isActive = config.key === activeNav;
    var className = 'nav-link' + (isActive ? ' active' : '');
    var currentAttr = isActive ? ' aria-current="page"' : '';
    var idAttr = config.itemId ? ' id="' + config.itemId + '"' : '';
    var hiddenClass = config.hidden ? ' hidden' : '';

    /* 規格 07-01 §導覽項目與可見性 第 9～11 條：停用的導覽項看得出停用、點了沒有反應（沒有 href，
       點擊在 bindDisabledNavHints() 裡攔下），仍然可以用鍵盤聚焦（tabindex="0"）；螢幕閱讀器讀得到
       名稱（aria-label）、停用（aria-disabled）與說明（aria-describedby 指向視覺隱藏的那一句）。
       看得到的說明泡泡是 body 上共用的一個（showNavHint()），標 aria-hidden，不重複朗讀。
       停用不是隱藏，所以仍然算在導覽項的數量裡（同節的條列）。 */
    if (config.disabledHint) {
      return '' +
        '<a class="' + className + ' nav-link-disabled' + hiddenClass + '" role="link" tabindex="0" aria-disabled="true"' +
          ' data-nav-disabled="' + config.key + '" aria-label="' + config.defaultLabel + '"' +
          ' aria-describedby="' + config.labelId + 'DisabledHint"' + currentAttr + idAttr + '>' +
          config.icon +
          '<span id="' + config.labelId + '">' + config.defaultLabel + '</span>' +
          '<span class="nav-disabled-hint-text" id="' + config.labelId + 'DisabledHint">' + config.disabledHint + '</span>' +
        '</a>';
    }

    return '' +
      '<a class="' + className + hiddenClass + '" href="' + config.href + '" title="' + config.defaultLabel + '" aria-label="' + config.defaultLabel + '"' + currentAttr + idAttr + '>' +
        config.icon +
        '<span id="' + config.labelId + '">' + config.defaultLabel + '</span>' +
      '</a>';
  }

  function adminNavGroup(config, activeNav) {
    var isActive = config.key === activeNav;
    var hiddenClass = config.hidden ? ' hidden' : '';
    var currentSub = getCurrentAdminSubKey();
    var usersCurrentAttr = currentSub === 'user-management' ? ' aria-current="page"' : '';
    var usersCurrentClass = currentSub === 'user-management' ? ' current' : '';
    var rolesCurrentAttr = currentSub === 'role-settings' ? ' aria-current="page"' : '';
    var rolesCurrentClass = currentSub === 'role-settings' ? ' current' : '';
    var reportsCurrentAttr = currentSub === 'report-management' ? ' aria-current="page"' : '';
    var reportsCurrentClass = currentSub === 'report-management' ? ' current' : '';

    return '' +
      '<div class="nav-link-group' + hiddenClass + '" id="' + config.itemId + '">' +
        '<button type="button" class="nav-link' + (isActive ? ' active' : '') + '" id="navAdminTrigger" ' +
          'data-testid="admin-nav-trigger" data-admin-href="' + config.href + '" ' +
          'aria-haspopup="true" aria-expanded="false"' + (isActive ? ' aria-current="page"' : '') + ' ' +
          'title="' + config.defaultLabel + '" aria-label="' + config.defaultLabel + '">' +
          config.icon +
          '<span id="' + config.labelId + '">' + config.defaultLabel + '</span>' +
          /* Lucide "chevron-down" (https://lucide.dev/icons/chevron-down) */
          '<svg class="nav-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>' +
        '</button>' +
        '<div class="nav-submenu" id="navAdminSubmenu" data-testid="admin-nav-submenu" role="menu" aria-hidden="true" data-no-sidebar-toggle="true">' +
          '<a class="nav-sublink' + usersCurrentClass + '" id="navAdminSubUsers" data-testid="admin-nav-user-management-link" role="menuitem" href="' + config.href + '"' + usersCurrentAttr + '>' +
            '<span id="navAdminSubUsersLabel">使用者管理</span>' +
          '</a>' +
          '<a class="nav-sublink' + rolesCurrentClass + '" id="navAdminSubRoles" data-testid="admin-nav-role-settings-link" role="menuitem" href="' + config.roleSettingsHref + '"' + rolesCurrentAttr + '>' +
            '<span id="navAdminSubRolesLabel">角色設定</span>' +
          '</a>' +
          '<a class="nav-sublink' + reportsCurrentClass + '" id="navAdminSubReports" data-testid="admin-nav-report-management-link" role="menuitem" href="' + config.reportManagementHref + '"' + reportsCurrentAttr + '>' +
            '<span id="navAdminSubReportsLabel">回報管理</span>' +
          '</a>' +
        '</div>' +
      '</div>';
  }

  // ── Workspace Tabs (issue singyichen/label-suite#1075, specs/shared/019-workspace-tabs) ──────
  // Shell-level strip mounted above each page's content, inside <main>, by
  // mountWorkspaceTabBar() -- distinct from a page's own in-page "Desktop
  // Content Tabs" (see MASTER.md's terminology note). Covers US1-US8:
  // open/switch/dedupe/close/stage-badge, scroll/state restore, in-page
  // URL re-key, TAB_CAP eviction/block, unsaved-change guard, keyboard
  // shortcuts (Alt+1-8/Alt+W) and tab-bar arrow-key/Enter/Space focus
  // handling, the mobile "N tabs open" dropdown, and 403/404 panes
  // (task-detail.html). The shared-008 shortcut-overview entry and
  // canonical spec write-back land in the final sub-group (G3).
  function getWorkspacePageKind(pathname) {
    var file = pathname.split('/').pop() || '';
    return file.replace(/\.html$/, '') || 'unknown';
  }

  // FR-006 requires a *normalized* URL dedupe key for task-detail and every
  // other page kind, not a raw string match: sorts query params so two
  // navigations to the same resource with differently-ordered params
  // resolve to the same dedupe key.
  function normalizeWorkspaceSearch(search) {
    var params = new URLSearchParams(search);
    var keys = [];
    params.forEach(function (_, key) {
      if (keys.indexOf(key) === -1) keys.push(key);
    });
    keys.sort();
    var normalized = new URLSearchParams();
    keys.forEach(function (key) {
      params.getAll(key).forEach(function (value) { normalized.append(key, value); });
    });
    var str = normalized.toString();
    return str ? '?' + str : '';
  }

  // issue singyichen/label-suite#1084: true when every param in `newSearch` also appears, with the
  // IDENTICAL value, in `oldSearch` -- i.e. newSearch only ever REMOVES
  // params relative to oldSearch, never adds or changes one. This is the
  // signature of a page's own default-value canonicalization (e.g.
  // task-detail.html stripping a default-valued `tab=overview`), not a real
  // in-page change: a real change always adds a param the mount-time URL
  // didn't have or changes one to a different value.
  // ponytail: "removal-only" is a heuristic proxy for "canonicalization,
  // not a user action" -- it also matches a genuine first user action that
  // happens to be a pure "clear filters" on a page mounted with a
  // non-default, bookmarked URL (removal-only but real), which would still
  // be skipped if it's also the page's first settle. Narrower than the gap
  // this guard fixes (needs a non-default mount URL AND a pure-removal
  // first action); revisit if a page hits it in practice.
  function isWorkspaceRemovalOnlySearch(newSearch, oldSearch) {
    var oldParams = new URLSearchParams(oldSearch);
    var sameOrRemovedOnly = true;
    new URLSearchParams(newSearch).forEach(function (value, key) {
      if (oldParams.get(key) !== value) sameOrRemovedOnly = false;
    });
    return sameOrRemovedOnly;
  }

  /* 頁面種類 → 去重鍵對照表 (spec 019 規格常數, Q3/Q8/Q16) -- the single
   * source of truth: annotation-workspace dedupes by task id + mode,
   * task-new is a singleton, every other page kind (including task-detail,
   * per Q16) dedupes by full normalized URL. */
  function computeWorkspaceDedupeInfo(loc) {
    var pageKind = getWorkspacePageKind(loc.pathname);
    var params = new URLSearchParams(loc.search);

    if (pageKind === 'task-new') {
      return { pageKind: pageKind, dedupeKey: 'task-new' };
    }
    if (pageKind === 'annotation-workspace') {
      var taskId = params.get('task_id') || '';
      var mode = params.get('role') === 'reviewer' ? 'review' : 'annotate';
      return {
        pageKind: pageKind,
        dedupeKey: 'annotation-workspace:' + taskId + ':' + mode,
        taskId: taskId,
        mode: mode
      };
    }

    var info = { pageKind: pageKind, dedupeKey: loc.pathname + normalizeWorkspaceSearch(loc.search) };
    if (pageKind === 'dataset-analysis-detail') {
      info.taskId = params.get('task_id') || '';
    }
    if (pageKind === 'task-detail') {
      info.taskId = params.get('task_id') || '';
      // FR-010 / TAB_STAGE_BADGE: stage is a display-only concern, not part
      // of the dedupe key (FR-006 keys task-detail on full normalized URL).
      var apStage = params.get('ap_stage') || '';
      var roundMatch = /^r(\d+)$/.exec(apStage);
      if (roundMatch) {
        info.stageBadge = 'dry_run';
        info.stageRound = roundMatch[1];
      } else if (apStage === 'official') {
        info.stageBadge = 'official_run';
      }
    }
    return info;
  }

  function readWorkspaceTabState() {
    try {
      var raw = window.sessionStorage.getItem(WORKSPACE_TAB_STORAGE_KEY);
      if (!raw) return { tabs: [], activeIndex: -1 };
      var parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.tabs)) return { tabs: [], activeIndex: -1 };
      return {
        tabs: parsed.tabs,
        activeIndex: typeof parsed.activeIndex === 'number' ? parsed.activeIndex : -1
      };
    } catch (error) {
      return { tabs: [], activeIndex: -1 }; // sessionStorage unavailable/corrupt (private mode)
    }
  }

  function writeWorkspaceTabState(state) {
    try {
      window.sessionStorage.setItem(WORKSPACE_TAB_STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      // Ignore storage errors in prototype mode.
    }
  }

  // FR-024 (issue singyichen/label-suite#1099 G3): the reopen-closed-tab stack.
  function readWorkspaceTabReopenStack() {
    try {
      var raw = window.sessionStorage.getItem(WORKSPACE_TAB_REOPEN_STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return []; // sessionStorage unavailable/corrupt (private mode)
    }
  }

  function writeWorkspaceTabReopenStack(stack) {
    try {
      window.sessionStorage.setItem(WORKSPACE_TAB_REOPEN_STORAGE_KEY, JSON.stringify(stack));
    } catch (error) {
      // Ignore storage errors in prototype mode.
    }
  }

  // Shared push point for closeWorkspaceTab()'s manual close, the TAB_CAP
  // eviction branch (FR-011), and close-all (FR-025) -- one cap/shift
  // implementation (AC-024.3), per design.md "## G3" DRY note.
  function pushWorkspaceTabToReopenStack(tabEntry) {
    var stack = readWorkspaceTabReopenStack();
    stack.push(tabEntry);
    if (stack.length > TAB_REOPEN_CAP) stack.shift();
    writeWorkspaceTabReopenStack(stack);
  }

  // FR-024/FR-024A: pops the most-recently-closed entry and either switches
  // to an existing dedupe-key match (FR-006, AC-024.4) or opens it as a new
  // tab, subject to the same TAB_CAP/eviction rules as any other open
  // (FR-011). Shared by the overview menu's "重開剛關閉的" button and the
  // Alt+Shift+T shortcut -- no second implementation (FR-024A point 3).
  function reopenWorkspaceTab(onMatch, onOpenNew) {
    var stack = readWorkspaceTabReopenStack();
    if (!stack.length) return;
    var entry = stack.pop();
    writeWorkspaceTabReopenStack(stack);
    var state = readWorkspaceTabState();
    for (var i = 0; i < state.tabs.length; i++) {
      if (state.tabs[i].dedupeKey === entry.dedupeKey) {
        onMatch(i);
        return;
      }
    }
    onOpenNew(entry);
  }

  // AC-2.1 / FR-019: scroll positions live in their own map (dedupeKey ->
  // scrollY), separate from WORKSPACE_TAB_STORAGE_KEY per FR-019.
  function readWorkspaceTabScrollState() {
    try {
      var raw = window.sessionStorage.getItem(WORKSPACE_TAB_SCROLL_STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (error) {
      return {};
    }
  }

  function writeWorkspaceTabScrollState(scrollState) {
    try {
      window.sessionStorage.setItem(WORKSPACE_TAB_SCROLL_STORAGE_KEY, JSON.stringify(scrollState));
    } catch (error) {
      // Ignore storage errors in prototype mode.
    }
  }

  // Captures the CURRENT document's own scroll position under a fixed
  // dedupeKey (the key this page was mounted with, not a re-read of
  // sessionStorage's activeIndex -- that can already have been mutated by
  // this same page's own activateWorkspaceTab()/the AC-3.5 rekey hook
  // before the pagehide listener below actually runs).
  function captureWorkspaceTabScroll(dedupeKey) {
    // issue singyichen/label-suite#1121: while a restore is still waiting for async content the live
    // scrollY is a clamped value -- persisting it would overwrite the real one.
    if (!dedupeKey || workspaceScrollRestorePending) return;
    var scrollState = readWorkspaceTabScrollState();
    scrollState[dedupeKey] = window.scrollY;
    writeWorkspaceTabScrollState(scrollState);
  }

  // FR-012 (issue singyichen/label-suite#1075 G2c-1): mirrors captureWorkspaceTabScroll() above --
  // same pagehide moment, same dedupeKey match against THIS tab's own
  // stored entry -- but persists into TAB_STORAGE_KEY's own
  // hasUnsavedChanges field (not the separate scroll map), per the
  // WorkspaceTab entity (spec.md 關鍵實體, hasUnsavedChanges). A tab whose
  // page never registered a predicate is left untouched.
  function captureWorkspaceTabUnsavedState(dedupeKey) {
    if (!dedupeKey || !workspaceUnsavedPredicate) return;
    var state = readWorkspaceTabState();
    for (var i = 0; i < state.tabs.length; i++) {
      if (state.tabs[i].dedupeKey === dedupeKey) {
        state.tabs[i].hasUnsavedChanges = !!workspaceUnsavedPredicate();
        if (workspaceCloseLosesWork) state.tabs[i].closesFreely = !workspaceCloseLosesWork();
        writeWorkspaceTabState(state);
        return;
      }
    }
  }

  // True while restoreActiveWorkspaceTabScroll() is still retrying (issue singyichen/label-suite#1121).
  var workspaceScrollRestorePending = false;

  // Restores the now-active tab's own stored scroll position, if any.
  function restoreActiveWorkspaceTabScroll(state) {
    if (state.activeIndex < 0 || !state.tabs[state.activeIndex]) return;
    var dedupeKey = state.tabs[state.activeIndex].dedupeKey;
    var y = readWorkspaceTabScrollState()[dedupeKey];
    if (typeof y !== 'number') return;
    // behavior: 'instant' bypasses a page's own `scroll-behavior: smooth`.
    function jump() { window.scrollTo({ left: 0, top: y, behavior: 'instant' }); }
    jump();
    if (Math.abs(window.scrollY - y) <= 1) return;

    // issue singyichen/label-suite#1121: async panels (task-detail etc.) grow the document after
    // mount, so the first scrollTo is clamped short. Re-apply on every
    // document resize until the target is reached, the user scrolls
    // themselves, or the bounded timeout elapses -- never fights the user.
    var done = false;
    var observer = null;
    var timer = 0;
    var userEvents = ['wheel', 'touchstart', 'keydown', 'mousedown'];
    function stop() {
      if (done) return;
      done = true;
      workspaceScrollRestorePending = false;
      if (observer) observer.disconnect();
      window.clearTimeout(timer);
      for (var i = 0; i < userEvents.length; i++) {
        window.removeEventListener(userEvents[i], stop, true);
      }
    }
    function retry() {
      if (done) return;
      jump();
      if (Math.abs(window.scrollY - y) <= 1) stop();
    }
    workspaceScrollRestorePending = true;
    for (var i = 0; i < userEvents.length; i++) {
      window.addEventListener(userEvents[i], stop, { capture: true, passive: true });
    }
    // ponytail: 5 s cap; a panel rendering slower than that is not restored.
    timer = window.setTimeout(stop, 5000);
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(retry);
      observer.observe(document.documentElement);
      if (document.body) observer.observe(document.body);
    }
  }

  // FR-011 / AC-4.1: among `tabs`, the index of the tab with no unsaved
  // changes and the oldest `lastActiveAt` -- or -1 if every tab has unsaved
  // changes (AC-4.2).
  function findWorkspaceEvictionCandidateIndex(tabs) {
    var evictIndex = -1;
    var oldestAt = Infinity;
    for (var i = 0; i < tabs.length; i++) {
      if (tabs[i].hasUnsavedChanges === true) continue;
      var at = typeof tabs[i].lastActiveAt === 'number' ? tabs[i].lastActiveAt : 0;
      if (at < oldestAt) {
        oldestAt = at;
        evictIndex = i;
      }
    }
    return evictIndex;
  }

  // Switches to an existing dedupe-key match or inserts a new tab right of
  // the active one (FR-005, FR-008, Q19). `loc` must be a synchronous
  // snapshot, not a live window.location read: task-detail.html rewrites
  // its own URL via history.replaceState() later (FR-019).
  function syncCurrentPageIntoWorkspaceTabs(loc) {
    var state = readWorkspaceTabState();
    var info = computeWorkspaceDedupeInfo(loc);
    var tabEntry = {
      dedupeKey: info.dedupeKey,
      url: loc.pathname + loc.search,
      pageKind: info.pageKind,
      taskId: info.taskId || null,
      mode: info.mode || null,
      stageBadge: info.stageBadge || null,
      stageRound: info.stageRound || null
    };

    // FR-010/AC-1.6: a task-detail tab is only ever synced while that same
    // task-detail page is current, so window.LabelSuiteTaskListData (loaded
    // synchronously before DOMContentLoaded, see sidebar.js call site in
    // run()) is guaranteed populated for THIS taskId right now. Snapshot
    // both languages onto the tab entry so computeWorkspaceTabLabel() can
    // still render a name later, after navigating to a page (e.g.
    // account/profile.html) that provides no task-list data of its own.
    // Re-running this sync on every revisit/reload of the tab keeps the
    // snapshot fresh if the fixture name changes.
    // Issue singyichen/label-suite#1280: the snapshot now covers every page kind that carries a taskId.
    if (tabEntry.taskId) {
      var nameZh = resolveWorkspaceTaskName(tabEntry.taskId, 'zh');
      var nameEn = resolveWorkspaceTaskName(tabEntry.taskId, 'en');
      if (nameZh || nameEn) {
        tabEntry.taskName = { zh: nameZh, en: nameEn };
      }
    }

    var existingIndex = -1;
    for (var i = 0; i < state.tabs.length; i++) {
      if (state.tabs[i].dedupeKey === info.dedupeKey) {
        existingIndex = i;
        break;
      }
    }

    if (existingIndex === -1) {
      if (state.tabs.length >= TAB_CAP) {
        // ponytail: eviction candidate is judged once, synchronously, at
        // the moment the 9th tab is opened -- no continuous race
        // monitoring for a tab that goes dirty in the same tick (spec
        // 019 邊界情況, 已知簡化). Acceptable because `hasUnsavedChanges`
        // is itself only ever updated on `pagehide`, so no tab can change
        // dirtiness mid-judgment on this same synchronous call stack.
        var evictIndex = findWorkspaceEvictionCandidateIndex(state.tabs);
        if (evictIndex === -1) {
          // AC-4.2: all TAB_CAP tabs have unsaved changes -- block the open,
          // leave state untouched, and redirect back to the previously
          // active tab (if any).
          var activeTab = state.tabs[state.activeIndex];
          if (activeTab) {
            try {
              window.sessionStorage.setItem(WORKSPACE_TAB_CAP_NOTICE_KEY, '1');
            } catch (error) {
              // Ignore storage errors in prototype mode.
            }
            window.location.replace(activeTab.url);
          }
          return state;
        }
        pushWorkspaceTabToReopenStack(state.tabs[evictIndex]); // FR-024/AC-4.1-updated
        state.tabs.splice(evictIndex, 1);
        if (evictIndex <= state.activeIndex) state.activeIndex -= 1;
      }
      tabEntry.lastActiveAt = Date.now();
      var insertAt = state.activeIndex + 1;
      if (insertAt < 0) insertAt = 0;
      if (insertAt > state.tabs.length) insertAt = state.tabs.length;
      state.tabs.splice(insertAt, 0, tabEntry);
      state.activeIndex = insertAt;
    } else {
      // Carries over the prior lastActiveAt rather than re-stamping: this
      // branch also runs on a plain reload of the already-active tab (AC-2.3
      // regression coverage asserts byte-identical state across a reload),
      // not only on a genuine revisit. activateWorkspaceTab() below is the
      // one path that stamps recency for an explicit tab-bar switch.
      tabEntry.lastActiveAt = state.tabs[existingIndex].lastActiveAt;
      state.tabs[existingIndex] = tabEntry;
      state.activeIndex = existingIndex;
    }

    writeWorkspaceTabState(state);
    return state;
  }

  // issue singyichen/label-suite#1099 G1: the six L0 sidebar nav icons (navItems below, ADR-030
  // Lucide/24x24/2px-stroke/currentColor), reused as workspace tabs'
  // per-page-kind icons. Single source of truth for the path markup so
  // navItems and workspaceTabIconFor() never carry two copies of the same
  // icon (DRY) -- each key's Lucide name is noted in its own comment.
  var WORKSPACE_NAV_ICON_PATHS = {
    dashboard: '<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>', // layout-dashboard
    'task-management': '<circle cx="12" cy="12" r="10"/><path d="M8 12h8"/><path d="M12 8v8"/>', // circle-plus
    annotation: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>', // pen-line
    dataset: '<path d="M3 3h18v18H3z"/><path d="M9 9h6v6H9z"/><path d="M3 9h6"/><path d="M15 9h6"/>', // layout-grid
    admin: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>', // settings
    profile: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>' // user
  };

  function workspaceNavIconSvg(navKey, className) {
    return '<svg class="' + className + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + WORKSPACE_NAV_ICON_PATHS[navKey] + '</svg>';
  }

  // 頁籤 pageKind → L0 導覽圖示 key 對照（design.md「G1 — 視覺對齊」決策表）：
  // 工作頁籤之「頁面種類」比 L0 類別更細，需要一個獨立於 navItems key 的對照。
  var WORKSPACE_TAB_ICON_NAV_KEY = {
    dashboard: 'dashboard',
    'task-list': 'task-management', 'task-new': 'task-management', 'task-detail': 'task-management',
    'annotation-workspace': 'annotation', 'annotation-list': 'annotation',
    'dataset-analysis-list': 'dataset', 'dataset-analysis-detail': 'dataset',
    'user-management': 'admin', 'role-settings': 'admin', 'report-management': 'admin',
    profile: 'profile'
  };

  // 選擇器契約（workspace-tabs-visual.spec.ts 已鎖定）：插入之 <svg> 必須帶
  // class="workspace-tab-icon"，與 .workspace-tab-close 自身未加 class 的
  // <svg> 區隔。未對照到的 pageKind 退回 dashboard 圖示。
  function workspaceTabIconFor(pageKind) {
    var navKey = WORKSPACE_TAB_ICON_NAV_KEY[pageKind] || 'dashboard';
    return workspaceNavIconSvg(navKey, 'workspace-tab-icon');
  }

  var workspacePageKindI18n = {
    zh: {
      dashboard: '儀表板', 'task-list': '任務管理', 'task-new': '新增任務',
      'task-detail': '任務詳情', 'annotation-list': '標記清單',
      'dataset-analysis-list': '資料集分析', 'dataset-analysis-detail': '資料集分析',
      'user-management': '使用者管理', 'role-settings': '角色設定', 'report-management': '回報管理', profile: '個人設定'
    },
    en: {
      dashboard: 'Dashboard', 'task-list': 'Task Management', 'task-new': 'New Task',
      'task-detail': 'Task Detail', 'annotation-list': 'Annotation List',
      'dataset-analysis-list': 'Dataset Analysis List', 'dataset-analysis-detail': 'Dataset Analysis Detail',
      'user-management': 'User Management', 'role-settings': 'Role Settings', 'report-management': 'Report Management', profile: 'Profile'
    }
  };

  var workspaceAnnotationModeI18n = {
    zh: { annotate: '標記作業', review: '審核作業' },
    en: { annotate: 'Annotation', review: 'Review' }
  };

  // Looks up a task-detail tab's task name by id from the CURRENT page's
  // own task-list.data.js global, never hardcoded (Generalization-First).
  function resolveWorkspaceTaskName(taskId, lang) {
    if (!taskId) return '';
    var data = window.LabelSuiteTaskListData;
    if (!data || !Array.isArray(data.tasks)) return '';
    for (var i = 0; i < data.tasks.length; i++) {
      if (data.tasks[i].id === taskId) {
        return lang === 'zh' ? (data.tasks[i].nameZh || '') : (data.tasks[i].nameEn || data.tasks[i].nameZh || '');
      }
    }
    return '';
  }

  // FR-010 / TAB_STAGE_BADGE (spec 019 規格常數): a tab's title is an optional
  // kind chip (annotate/review/detail/stage/analysis) plus the target name
  // (task name); kinds with no target use the page-kind name and no chip.
  // computeWorkspaceTabParts returns { kind, tone, name }; `kind` is '' when
  // there is no chip.
  var workspaceKindChipI18n = {
    zh: { annotate: '標記', review: '審核', detail: '詳情', official: '正式', analysis: '分析', dryRun: '試標 R' },
    en: { annotate: 'Annotate', review: 'Review', detail: 'Detail', official: 'Official', analysis: 'Analysis', dryRun: 'Dry Run R' }
  };

  function resolveWorkspaceTabTaskName(tab, l) {
    // FR-010/AC-1.6: live lookup against the CURRENT page's task-list data,
    // then the name snapshot stored on the tab at sync time, then the bare
    // taskId so unresolvable tabs of different tasks stay distinguishable.
    var taskName = resolveWorkspaceTaskName(tab.taskId, l);
    if (!taskName && tab.taskName) {
      taskName = (l === 'zh' ? tab.taskName.zh : (tab.taskName.en || tab.taskName.zh)) || '';
    }
    return taskName || tab.taskId || '';
  }

  function computeWorkspaceTabParts(tab, lang) {
    var l = normalizeLang(lang);
    var chips = workspaceKindChipI18n[l];
    if (tab.pageKind === 'task-detail') {
      var kind = chips.detail;
      var tone = 'neutral';
      if (tab.stageBadge === 'dry_run') {
        kind = chips.dryRun + (tab.stageRound || '');
        tone = 'warning';
      } else if (tab.stageBadge === 'official_run') {
        kind = chips.official;
        tone = 'primary';
      }
      return { kind: kind, tone: tone, name: resolveWorkspaceTabTaskName(tab, l) };
    }
    if (tab.pageKind === 'annotation-workspace') {
      var isReview = tab.mode === 'review';
      return { kind: isReview ? chips.review : chips.annotate, tone: isReview ? 'review' : 'neutral', name: resolveWorkspaceTabTaskName(tab, l) };
    }
    if (tab.pageKind === 'dataset-analysis-detail') {
      return { kind: chips.analysis, tone: 'neutral', name: resolveWorkspaceTabTaskName(tab, l) };
    }
    return { kind: '', tone: 'neutral', name: workspacePageKindI18n[l][tab.pageKind] || tab.pageKind };
  }

  // Plain-text title ("chip name") for title, aria-label and overview/mobile menu rows.
  function computeWorkspaceTabLabel(tab, lang) {
    var parts = computeWorkspaceTabParts(tab, lang);
    if (!parts.kind) return parts.name;
    return parts.name ? parts.kind + ' ' + parts.name : parts.kind;
  }

  var workspaceTabRekeyNoticeI18n = {
    zh: '已切換至既有頁籤',
    en: 'Switched to an existing tab'
  };

  // AC-3.5 / FR-007: a visible notice after an in-page URL change rekeys
  // into another already-open tab. Reuses task-detail.html's own #toast
  // element/markup (UXC-07 single-instance contract) rather than building a
  // second shell-level toast mechanism; a page without #toast is a no-op.
  function showWorkspaceTabRekeyNotice() {
    var toast = document.getElementById('toast');
    if (!toast) return;
    var msg = document.getElementById('toastMsg');
    if (msg) msg.textContent = workspaceTabRekeyNoticeI18n[readStoredLang()];
    toast.classList.add('show');
    setTimeout(function () { toast.classList.remove('show'); }, 2400);
  }

  var workspaceTabCapNoticeI18n = {
    zh: '工作頁籤已達上限，請先儲存目前的變更',
    en: 'Workspace tab limit reached -- save your current changes first'
  };

  // AC-4.2 / FR-011: a visible notice after opening a 9th tab is blocked
  // because all TAB_CAP tabs have unsaved changes. Same #toast element/
  // mechanism as showWorkspaceTabRekeyNotice() above, distinct message.
  function showWorkspaceTabCapNotice() {
    var toast = document.getElementById('toast');
    if (!toast) return;
    var msg = document.getElementById('toastMsg');
    if (msg) msg.textContent = workspaceTabCapNoticeI18n[readStoredLang()];
    toast.classList.add('show');
    setTimeout(function () { toast.classList.remove('show'); }, 2400);
  }

  var workspaceTabCloseAllSkippedNoticeI18n = {
    zh: function (count) { return count + ' 個頁籤有未儲存變更，未關閉'; },
    en: function (count) { return count + ' tab(s) have unsaved changes and were not closed'; }
  };

  // AC-025.1: a visible notice naming how many tabs close-all skipped
  // because they had unsaved changes. Same #toast element/mechanism as
  // showWorkspaceTabCapNotice() above, distinct message.
  function showWorkspaceTabCloseAllSkippedNotice(count) {
    var toast = document.getElementById('toast');
    if (!toast) return;
    var msg = document.getElementById('toastMsg');
    if (msg) msg.textContent = workspaceTabCloseAllSkippedNoticeI18n[readStoredLang()](count);
    toast.classList.add('show');
    setTimeout(function () { toast.classList.remove('show'); }, 2400);
  }

  function renderWorkspaceTabBar(container, state, onActivate, onClose) {
    while (container.firstChild) container.removeChild(container.firstChild);
    var lang = readStoredLang();
    state.tabs.forEach(function (tab, index) {
      var isActive = index === state.activeIndex;
      var parts = computeWorkspaceTabParts(tab, lang);
      var label = computeWorkspaceTabLabel(tab, lang);

      var tabEl = document.createElement('div');
      tabEl.className = 'workspace-tab' + (isActive ? ' active' : '');
      tabEl.setAttribute('data-testid', 'workspace-tab');
      tabEl.setAttribute('role', 'tab');
      tabEl.setAttribute('aria-selected', isActive ? 'true' : 'false');
      tabEl.setAttribute('tabindex', '0');
      tabEl.title = label; // issue singyichen/label-suite#1099 G1: full untruncated label as a tooltip/accessible name once the label itself ellipsizes
      if (tab.stageBadge) tabEl.setAttribute('data-stage-badge', tab.stageBadge);
      tabEl.addEventListener('click', function () { onActivate(index); });
      // AC-8.2 (issue singyichen/label-suite#1075 sub-group G2g): ArrowLeft/ArrowRight move focus
      // to the adjacent tab (wrap-around, ARIA APG tabs pattern) without
      // activating it; Enter/Space activate the focused tab, same as click.
      tabEl.addEventListener('keydown', function (event) {
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          var nextIndex = (index + 1) % state.tabs.length;
          container.children[nextIndex].focus();
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          var prevIndex = (index - 1 + state.tabs.length) % state.tabs.length;
          container.children[prevIndex].focus();
        } else if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onActivate(index);
        }
      });

      tabEl.insertAdjacentHTML('beforeend', workspaceTabIconFor(tab.pageKind));

      if (parts.kind) {
        var kindSpan = document.createElement('span');
        kindSpan.className = 'workspace-tab-kind workspace-tab-kind--' + parts.tone;
        kindSpan.textContent = parts.kind;
        tabEl.appendChild(kindSpan);
      }

      var labelSpan = document.createElement('span');
      labelSpan.className = 'workspace-tab-label';
      labelSpan.textContent = parts.name;
      tabEl.appendChild(labelSpan);

      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'workspace-tab-close';
      closeBtn.setAttribute('aria-label', (lang === 'zh' ? '關閉 ' : 'Close ') + label);
      closeBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
      closeBtn.addEventListener('click', function (event) {
        event.stopPropagation();
        onClose(index);
      });
      tabEl.appendChild(closeBtn);

      container.appendChild(tabEl);
    });

    // issue singyichen/label-suite#1102: `.workspace-tab-bar` is `overflow-x: auto` but every
    // render above rebuilds the bar from scratch with `scrollLeft` left at
    // its default 0, regardless of where the active tab ends up sitting in
    // the (unscrolled) flex row. Bring the active tab fully into view
    // within the bar's OWN scroll box -- `scrollLeft` arithmetic only, never
    // `element.scrollIntoView()`, which can also scroll ancestor scroll
    // containers (the page/window), which AC-1.* here forbids. No-op when
    // the tab is already fully visible.
    var activeTabEl = container.children[state.activeIndex];
    if (activeTabEl) {
      var containerRect = container.getBoundingClientRect();
      var tabRect = activeTabEl.getBoundingClientRect();
      if (tabRect.left < containerRect.left) {
        container.scrollLeft -= (containerRect.left - tabRect.left);
      } else if (tabRect.right > containerRect.right) {
        container.scrollLeft += (tabRect.right - containerRect.right);
      }
    }
  }

  // FR-023 point 2 (issue singyichen/label-suite#1099 G2a/G2b): the overview trigger's "N tabs
  // open" text, reused as the filter input's placeholder.
  function workspaceTabOverviewCountText(lang, count) {
    return normalizeLang(lang) === 'zh' ? ('已開啟 ' + count + ' 頁') : (count + ' tabs open');
  }

  // FR-023 point 2's bottom action slots (issue singyichen/label-suite#1099 G2a desktop-only
  // subset): the "重開剛關閉的"/"全部關閉" pair. Behavior for both is G3
  // scope (FR-024/FR-025) -- this change only renders the structural text.
  var workspaceTabOverviewActionI18n = {
    zh: { reopen: '重開剛關閉的', closeAll: '全部關閉' },
    en: { reopen: 'Reopen closed tab', closeAll: 'Close all' }
  };

  // Mounts the bar as <main>'s first child, deferred to DOMContentLoaded:
  // mountSidebar() runs before <main> is parsed and before any page-data
  // <script> below it (e.g. task-list.data.js) has run.
  function mountWorkspaceTabBar() {
    // Captured synchronously, at mountSidebar() call time -- see
    // syncCurrentPageIntoWorkspaceTabs() for why this must not be a live
    // window.location read taken later (inside run()).
    var capturedLoc = { pathname: window.location.pathname, search: window.location.search };

    // Guards the replaceState patch below: sessionStorage's activeIndex
    // only correctly identifies THIS tab's own slot once run() (deferred to
    // DOMContentLoaded) has called syncCurrentPageIntoWorkspaceTabs() for
    // THIS page load. Before that, activeIndex is still whatever the
    // PREVIOUS page in this tab left behind. A page can call
    // history.replaceState() in its own early, still-synchronous script --
    // acting on it before this flag is set would read/write the wrong
    // tab's slot entirely (observed via issue-891-live-review-pools.spec.ts).
    var workspaceTabBarReady = false;

    // AC-2.1 / FR-019: this tab's own current dedupe key, shared between the
    // replaceState wrapper closure below and run()'s pagehide listener
    // closure further down. Assigned once at mount time in run() (see the
    // assignment near the pagehide listener), then re-assigned in the
    // no-collision branch of the replaceState wrapper whenever an in-page
    // replaceState() changes this tab's own dedupe key (issue singyichen/label-suite#1084) -- so
    // pagehide always captures scroll/unsaved state under the SAME key the
    // next mount will look it up by, not a stale mount-time one.
    var workspaceActiveTabDedupeKey = null;

    // issue singyichen/label-suite#1084: a page's OWN render functions can call replaceState()
    // redundantly right after workspaceTabBarReady flips true (e.g.
    // task-detail.html's initial render pass calls renderWorkLog() /
    // renderAnnotationProgress() / renderAnnotationResults() /
    // renderMemberManagement() for every tab regardless of which one is
    // active, and each ends with its own syncUrlToViewState() call) -- this
    // first post-ready settle can be a pure re-canonicalization of the SAME
    // state the tab already mounted with (e.g. stripping a default-valued
    // `tab=overview` the live address bar never showed as such at mount
    // time), not a real in-page change; syncing it would rewrite AC-3.5's
    // protected pre-switch entry before the user has done anything
    // (confirmed via a throwaway probe reproducing
    // workspace-tabs-rekey.spec.ts's own scenario -- see PR body). NOT every
    // page produces this bootstrap noise, though (measured: task-list.html,
    // dataset-analysis-detail.html, user-management.html,
    // annotation-list.html, dashboard.html all emit zero settles on a bare
    // load -- see PR body), so "first settle" alone cannot gate the sync:
    // for those pages the user's first real change IS the first settle.
    // Combined with isWorkspaceRemovalOnlySearch() below, only a first
    // settle that is ALSO removal-only (pure canonicalization) is skipped;
    // a first settle that adds or changes a param is synced like any other.
    var workspaceHasSyncedOwnEntryOnce = false;

    // AC-3.5 / FR-007 (Q18): a page's OWN history.replaceState() calls (e.g.
    // task-management-014 FR-019's in-page sub-tab/filter writes) may rekey
    // this tab's dedupe key onto one a DIFFERENT, already-open tab already
    // holds. Installed once, before any page-specific script can call
    // replaceState (sidebar.js loads first).
    //
    // A page like task-detail.html calls replaceState many times during its
    // OWN bootstrap as separate panels each normalize their slice of the URL
    // (observed via issue-891-live-review-pools.spec.ts: a single page load
    // cycles through several transient, not-yet-settled combinations of
    // `tab=`/`ap_stage=` before landing on its final URL). Reacting to each
    // call individually would (a) momentarily record a transient, non-final
    // URL as this tab's own identity, and (b) risk matching another tab's
    // dedupe key purely by transient coincidence, redirecting away from the
    // page mid-bootstrap. Debounce to the end of that burst (a 0ms timeout
    // still waits for the current synchronous call stack -- and any
    // same-tick chained replaceState calls -- to finish) and act once on
    // the final, settled URL.
    var nativeWorkspaceReplaceState = window.history.replaceState.bind(window.history);
    var workspaceReplaceStateSettleTimer = null;
    window.history.replaceState = function (replaceStateData, title, url) {
      var hrefBeforeReplaceState = window.location.href;
      nativeWorkspaceReplaceState(replaceStateData, title, url);
      if (!workspaceTabBarReady) return;
      // issue singyichen/label-suite#1202: a replaceState that leaves the address bar byte-for-byte
      // unchanged (task-detail's skeleton render re-issues the current URL)
      // is not an in-page change. Syncing it would overwrite the stored entry
      // with the page's canonical form (default `tab=overview` stripped)
      // and break FR-007's "keep the pre-switch state" before the user did
      // anything.
      if (window.location.href === hrefBeforeReplaceState) return;
      if (workspaceReplaceStateSettleTimer) {
        clearTimeout(workspaceReplaceStateSettleTimer);
      }
      workspaceReplaceStateSettleTimer = setTimeout(function () {
        workspaceReplaceStateSettleTimer = null;
        var loc = { pathname: window.location.pathname, search: window.location.search };
        var info = computeWorkspaceDedupeInfo(loc);
        var state = readWorkspaceTabState();
        // issue singyichen/label-suite#1202: activateWorkspaceTab()/closeWorkspaceTab() advance
        // activeIndex to the destination BEFORE their async location.replace()
        // lands, so a late replaceState on this still-alive OUTGOING page
        // (task-detail's 560ms skeleton render) would see its OWN slot as
        // "another open tab" and undo the user's switch. If the active slot
        // is no longer the one this page mounted as, this page is leaving:
        // neither re-key nor sync anything.
        var ownerTab = state.tabs[state.activeIndex];
        if (workspaceActiveTabDedupeKey !== null && (!ownerTab || ownerTab.dedupeKey !== workspaceActiveTabDedupeKey)) {
          return;
        }
        for (var i = 0; i < state.tabs.length; i++) {
          if (i !== state.activeIndex && state.tabs[i].dedupeKey === info.dedupeKey) {
            state.activeIndex = i;
            state.tabs[i].lastActiveAt = Date.now(); // FR-011/AC-4.1
            writeWorkspaceTabState(state);
            try {
              window.sessionStorage.setItem(WORKSPACE_TAB_REKEY_NOTICE_KEY, '1');
            } catch (error) {
              // Ignore storage errors in prototype mode.
            }
            window.location.replace(state.tabs[i].url); // AC-2.5: no history growth
            return;
          }
        }
        // No collision: FR-007/AC-3.5 only constrain the COLLIDING case
        // above (a tab B this tab's new URL happens to match must keep its
        // own pre-switch state) -- they say nothing about this tab's own
        // entry. AC-2.1 separately requires sub-tab/filter/page state to
        // survive a tab-bar switch away and back, so this tab's own stored
        // entry must be kept in sync with its latest in-page URL, not left
        // frozen at mount time (issue singyichen/label-suite#1084). dedupeKey is updated here too,
        // not just url: syncCurrentPageIntoWorkspaceTabs() identifies "is
        // this tab already open" by matching the CURRENT URL's freshly
        // computed dedupe key against each stored tab's dedupeKey. Leaving
        // the stored dedupeKey stale would make a later remount of this same
        // URL look like a brand-new tab and insert a duplicate instead of
        // updating this slot.
        var activeTab = state.tabs[state.activeIndex];
        // See workspaceHasSyncedOwnEntryOnce's own declaration above (issue
        // singyichen/label-suite#1084): only a FIRST settle that is ALSO removal-only (pure
        // canonicalization of the state already on this tab) is bootstrap
        // noise to skip -- a first settle that adds or changes a param is a
        // real in-page change and must be synced like any other.
        var activeTabQueryIndex = activeTab ? activeTab.url.indexOf('?') : -1;
        var isCanonicalizationOnlyFirstSettle = !workspaceHasSyncedOwnEntryOnce &&
          activeTab && isWorkspaceRemovalOnlySearch(loc.search, activeTabQueryIndex >= 0 ? activeTab.url.slice(activeTabQueryIndex) : '');
        workspaceHasSyncedOwnEntryOnce = true;
        if (activeTab && !isCanonicalizationOnlyFirstSettle) {
          activeTab.url = loc.pathname + loc.search;
          activeTab.dedupeKey = info.dedupeKey;
          activeTab.stageBadge = info.stageBadge || null;
          activeTab.stageRound = info.stageRound || null;
          writeWorkspaceTabState(state);
          // Keep the pagehide capture key (below) in step with this tab's
          // now-updated dedupeKey -- see the shared variable's declaration.
          workspaceActiveTabDedupeKey = info.dedupeKey;
        }
      }, 0);
    };

    function run() {
      var mainEl = document.querySelector('main');
      if (!mainEl) return;

      var existing = document.getElementById('workspaceTabBar');
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

      // issue singyichen/label-suite#1098: a page's own content-width/padding class sometimes sits
      // directly ON <main> (e.g. dashboard.html's <main class="layout">,
      // profile.html's <main class="main-content">) instead of on an inner
      // <div> the way task-list.html already does it correctly. Detect that
      // inset via computed style and move the class onto a new inner wrapper
      // so <main> itself goes back to being a bare flex container and the bar
      // -- inserted as <main>'s own first child below -- is never subject to
      // that class's padding/max-width.
      var mainComputedStyle = window.getComputedStyle(mainEl);
      var mainHasInset = parseFloat(mainComputedStyle.paddingLeft) > 0 ||
        parseFloat(mainComputedStyle.paddingRight) > 0 ||
        parseFloat(mainComputedStyle.paddingTop) > 0 ||
        (mainComputedStyle.maxWidth && mainComputedStyle.maxWidth !== 'none');
      if (mainEl.className && mainHasInset) {
        var mainInnerWrap = document.createElement('div');
        mainInnerWrap.className = mainEl.className;
        while (mainEl.firstChild) mainInnerWrap.appendChild(mainEl.firstChild);
        mainEl.appendChild(mainInnerWrap);
        mainEl.removeAttribute('class');
        // Restore the bare flex-container behavior task-list.html's own
        // separate `main { flex: 1; ...}` tag rule already gives it -- this
        // page's class no longer provides that now that it moved to the
        // wrapper.
        mainEl.style.flex = '1';
        mainEl.style.display = 'flex';
        mainEl.style.flexDirection = 'column';
        mainEl.style.minWidth = '0';
      }

      var barEl = document.createElement('div');
      barEl.id = 'workspaceTabBar';
      barEl.className = 'workspace-tab-bar';
      barEl.setAttribute('data-testid', 'workspace-tab-bar');
      barEl.setAttribute('role', 'tablist');
      barEl.setAttribute('aria-label', readStoredLang() === 'zh' ? '工作頁籤' : 'Workspace tabs');
      mainEl.insertBefore(barEl, mainEl.firstChild);

      // Cancel a flex-column <main>'s own `gap` (e.g. annotation-list.html)
      // so it isn't doubled above this new first child (shared-008 FR-017/SC-010).
      var mainRowGap = parseFloat(window.getComputedStyle(mainEl).rowGap);
      if (mainRowGap > 0) barEl.style.marginBottom = '-' + mainRowGap + 'px';

      function activateWorkspaceTab(index) {
        var state = readWorkspaceTabState();
        if (index === state.activeIndex) return;
        state.activeIndex = index;
        if (state.tabs[index]) state.tabs[index].lastActiveAt = Date.now(); // FR-011/AC-4.1
        writeWorkspaceTabState(state);
        // AC-2.5 / FR-017: tab-bar switches must not grow history.length --
        // .replace() is the full-navigation equivalent of replaceState().
        window.location.replace(state.tabs[index].url);
      }

      // AC-1.5 (provisional rule, spec 019 FR-009/Q7 -- finalized later by
      // a shared-008 MODIFIED change): closing the active tab moves focus
      // to the tab now to its right, or to its left if it was rightmost.
      // Closing a non-active tab never navigates; it only re-renders this
      // page's own bar with the (possibly shifted) active index.
      function closeWorkspaceTab(index, confirmed) {
        var state = readWorkspaceTabState();
        var wasActive = index === state.activeIndex;
        if (wasActive && workspaceCloseGuard && confirmed !== true &&
            !workspaceCloseGuard(function () { closeWorkspaceTab(index, true); }, leaveOverviewMenu)) return;
        // AC-4.3/FR-012: a background tab whose last-known state was
        // unsaved blocks the close instead of discarding it. FR-012
        // forbids a second confirmation mechanism here, so this is a
        // silent no-op -- the tab bar and storage stay exactly as they were.
        if (!wasActive && state.tabs[index] && state.tabs[index].hasUnsavedChanges && !state.tabs[index].closesFreely) {
          return;
        }
        if (state.tabs[index]) pushWorkspaceTabToReopenStack(state.tabs[index]); // FR-024/AC-024.1
        state.tabs.splice(index, 1);
        if (state.tabs.length === 0) {
          state.activeIndex = -1;
          writeWorkspaceTabState(state);
          renderWorkspaceTabViews(state);
          return;
        }
        if (wasActive) {
          state.activeIndex = Math.min(index, state.tabs.length - 1);
          if (state.tabs[state.activeIndex]) state.tabs[state.activeIndex].lastActiveAt = Date.now(); // FR-011/AC-4.1
        } else if (index < state.activeIndex) {
          state.activeIndex -= 1;
        }
        writeWorkspaceTabState(state);
        if (wasActive) {
          // AC-2.5 / FR-017: see activateWorkspaceTab() above.
          window.location.replace(state.tabs[state.activeIndex].url);
        } else {
          renderWorkspaceTabViews(state);
        }
      }

      // FR-025: closes every tab without unsaved changes, pushing each to
      // the reopen stack (FR-024 point 1); skips dirty tabs and shows a
      // hint naming how many were skipped (AC-025.1). If the active tab is
      // among those closed, focus moves to a surviving (skipped) tab
      // (AC-025.2) -- shared-008 FR-022's neighbor rule degenerates here
      // since both neighbors may also be closed, so this picks any one
      // surviving tab, per design.md "## G3".
      function closeAllWorkspaceTabs() {
        var state = readWorkspaceTabState();
        var activeTab = state.tabs[state.activeIndex];
        var activeDedupeKey = activeTab ? activeTab.dedupeKey : null;
        /* 作用中的頁籤問現在的狀態，存著的那一份是上次離開時記的。有未儲存變更就跟其他的一樣跳過並說明，
           全部關閉本身不彈確認視窗（規格 07-02 §全部關閉）。 */
        if (activeTab && workspaceCloseGuard && workspaceUnsavedPredicate) activeTab.hasUnsavedChanges = !!workspaceUnsavedPredicate();
        var kept = [];
        var skippedCount = 0;
        state.tabs.forEach(function (tab) {
          if (tab.hasUnsavedChanges) {
            skippedCount += 1;
            kept.push(tab);
          } else {
            pushWorkspaceTabToReopenStack(tab); // FR-024 point 1 / FR-025 point 4
          }
        });
        state.tabs = kept;

        var activeKeptIndex = -1;
        for (var i = 0; i < kept.length; i++) {
          if (kept[i].dedupeKey === activeDedupeKey) { activeKeptIndex = i; break; }
        }

        if (activeKeptIndex !== -1 || !kept.length) {
          // Active tab survived (it was itself skipped) or nothing survived
          // -- either way, no navigation is needed.
          state.activeIndex = activeKeptIndex !== -1 ? activeKeptIndex : -1;
          writeWorkspaceTabState(state);
          if (skippedCount) showWorkspaceTabCloseAllSkippedNotice(skippedCount);
          renderWorkspaceTabViews(state);
          return;
        }

        // AC-025.2: the active tab was among those closed -- focus moves to
        // a surviving (skipped) tab via a full navigation away from here,
        // same mechanism as closeWorkspaceTab()'s wasActive branch.
        state.activeIndex = 0;
        kept[0].lastActiveAt = Date.now(); // FR-011/AC-4.1
        writeWorkspaceTabState(state);
        if (skippedCount) {
          try {
            window.sessionStorage.setItem(WORKSPACE_TAB_CLOSE_ALL_NOTICE_KEY, String(skippedCount));
          } catch (error) {
            // Ignore storage errors in prototype mode.
          }
        }
        window.location.replace(kept[0].url);
      }

      // FR-023/FR-023A/FR-023 MODIFIED (singyichen/label-suite#1099 G2b): filter+keyboard model; retires the mobile-only dropdown (singyichen/label-suite#1075 G2e).
      var overviewVariant = isDesktopViewport() ? 'desktop' : 'mobile';
      var overviewTriggerEl = null;
      var overviewMenuEl = null;
      var overviewListEl = null;
      var overviewFilterEl = null;

      function openOverviewMenu() {
        overviewMenuEl.classList.remove('hidden');
        overviewTriggerEl.setAttribute('aria-expanded', 'true');
        overviewFilterEl.value = '';
        renderWorkspaceTabOverviewMenu(readWorkspaceTabState());
        overviewFilterEl.focus();
      }

      function closeOverviewMenu() {
        overviewMenuEl.classList.add('hidden');
        overviewTriggerEl.setAttribute('aria-expanded', 'false');
      }

      // 頁面的確認視窗要打開時先收起總覽選單，不然它蓋在視窗上面、還按得到；焦點放在總覽按鈕，視窗關掉後回到那裡。
      function leaveOverviewMenu() {
        if (overviewMenuEl.classList.contains('hidden')) return;
        closeOverviewMenu();
        overviewTriggerEl.focus();
      }

      // AC-023.3: non-matching rows (title/page-kind, never the URL) get a
      // `.hidden` class instead of being removed from the DOM.
      function renderWorkspaceTabOverviewMenu(state) {
        var lang = readStoredLang();
        var query = overviewFilterEl.value.toLowerCase();
        var triggerCountEl = overviewTriggerEl.querySelector('.workspace-tab-overview-trigger-count');
        if (triggerCountEl) triggerCountEl.textContent = workspaceTabOverviewCountText(lang, state.tabs.length);
        overviewFilterEl.placeholder = workspaceTabOverviewCountText(lang, state.tabs.length);
        if (overviewReopenBtn) overviewReopenBtn.disabled = readWorkspaceTabReopenStack().length === 0; // AC-024.5

        while (overviewListEl.firstChild) overviewListEl.removeChild(overviewListEl.firstChild);
        state.tabs.forEach(function (tab, index) {
          var isActive = index === state.activeIndex;
          var label = computeWorkspaceTabLabel(tab, lang);
          var secondary = workspacePageKindI18n[lang][tab.pageKind] || '';
          var matchesFilter = !query || label.toLowerCase().indexOf(query) !== -1 || secondary.toLowerCase().indexOf(query) !== -1;

          var itemEl = document.createElement('div');
          itemEl.className = 'workspace-tab-overview-item' + (isActive ? ' active' : '') + (matchesFilter ? '' : ' hidden');
          itemEl.setAttribute('data-testid', 'workspace-tab-overview-item');
          itemEl.setAttribute('aria-current', isActive ? 'true' : 'false');
          itemEl.setAttribute('aria-selected', 'false');
          itemEl.addEventListener('click', function () {
            closeOverviewMenu();
            activateWorkspaceTab(index);
          });

          itemEl.insertAdjacentHTML('beforeend', workspaceTabIconFor(tab.pageKind));

          var textWrap = document.createElement('div');
          textWrap.className = 'workspace-tab-overview-item-text';
          var labelSpan = document.createElement('span');
          labelSpan.className = 'workspace-tab-overview-item-label';
          labelSpan.textContent = label;
          textWrap.appendChild(labelSpan);
          itemEl.appendChild(textWrap);

          var closeBtn = document.createElement('button');
          closeBtn.type = 'button';
          closeBtn.className = 'workspace-tab-overview-item-close';
          closeBtn.setAttribute('data-testid', 'workspace-tab-overview-item-close');
          closeBtn.setAttribute('aria-label', (lang === 'zh' ? '關閉 ' : 'Close ') + label);
          closeBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
          closeBtn.addEventListener('click', function (event) {
            event.stopPropagation();
            closeWorkspaceTab(index);
          });
          itemEl.appendChild(closeBtn);

          overviewListEl.appendChild(itemEl);
        });
      }

      {
        overviewTriggerEl = document.createElement('button');
        overviewTriggerEl.type = 'button';
        overviewTriggerEl.className = 'workspace-tab-overview-trigger workspace-tab-overview-trigger--' + overviewVariant;
        overviewTriggerEl.setAttribute('data-testid', 'workspace-tab-overview-trigger');
        overviewTriggerEl.setAttribute('aria-haspopup', 'true');
        overviewTriggerEl.setAttribute('aria-expanded', 'false');
        overviewTriggerEl.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/></svg><span class="workspace-tab-overview-trigger-count"></span>';
        overviewTriggerEl.addEventListener('click', function (event) {
          event.stopPropagation();
          if (overviewMenuEl.classList.contains('hidden')) {
            openOverviewMenu();
          } else {
            closeOverviewMenu();
          }
        });

        var existingOverviewMenu = document.getElementById('workspaceTabOverviewMenu');
        if (existingOverviewMenu && existingOverviewMenu.parentNode) {
          existingOverviewMenu.parentNode.removeChild(existingOverviewMenu);
        }
        overviewMenuEl = document.createElement('div');
        overviewMenuEl.id = 'workspaceTabOverviewMenu';
        overviewMenuEl.className = 'workspace-tab-overview-menu hidden';
        overviewMenuEl.setAttribute('data-testid', 'workspace-tab-overview-menu');

        overviewFilterEl = document.createElement('input');
        overviewFilterEl.type = 'text';
        overviewFilterEl.className = 'workspace-tab-overview-filter';
        overviewFilterEl.setAttribute('data-testid', 'workspace-tab-overview-filter');
        overviewFilterEl.addEventListener('input', function () {
          renderWorkspaceTabOverviewMenu(readWorkspaceTabState());
        });
        overviewFilterEl.addEventListener('keydown', function (event) {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            var rows = Array.prototype.filter.call(overviewListEl.children, function (row) {
              return !row.classList.contains('hidden');
            });
            if (!rows.length) return;
            var current = -1;
            for (var i = 0; i < rows.length; i++) {
              if (rows[i].getAttribute('aria-selected') === 'true') { current = i; break; }
            }
            var next = event.key === 'ArrowDown' ? (current + 1) % rows.length : current === -1 ? rows.length - 1 : (current - 1 + rows.length) % rows.length;
            rows.forEach(function (row, rowIndex) {
              row.setAttribute('aria-selected', rowIndex === next ? 'true' : 'false');
            });
          } else if (event.key === 'Enter') {
            event.preventDefault();
            var highlighted = overviewListEl.querySelector('[aria-selected="true"]');
            if (highlighted) highlighted.click();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            closeOverviewMenu();
            overviewTriggerEl.focus();
          }
        });
        overviewMenuEl.appendChild(overviewFilterEl);

        overviewListEl = document.createElement('div');
        overviewListEl.className = 'workspace-tab-overview-list';
        overviewMenuEl.appendChild(overviewListEl);

        var overviewActionsEl = document.createElement('div');
        overviewActionsEl.className = 'workspace-tab-overview-actions';

        var overviewLang = readStoredLang();
        var overviewReopenBtn = document.createElement('button');
        overviewReopenBtn.type = 'button';
        overviewReopenBtn.className = 'workspace-tab-overview-reopen';
        overviewReopenBtn.setAttribute('data-testid', 'workspace-tab-overview-reopen');
        overviewReopenBtn.textContent = workspaceTabOverviewActionI18n[overviewLang].reopen;
        // AC-024.5: re-evaluated on every renderWorkspaceTabOverviewMenu()
        // call (see there), same as the trigger's own tab count.
        overviewReopenBtn.disabled = true;
        overviewReopenBtn.addEventListener('click', function () {
          reopenWorkspaceTab(
            function onMatch(index) { closeOverviewMenu(); activateWorkspaceTab(index); },
            function onOpenNew(entry) { closeOverviewMenu(); window.location.href = entry.url; }
          );
        });
        overviewActionsEl.appendChild(overviewReopenBtn);

        var overviewCloseAllBtn = document.createElement('button');
        overviewCloseAllBtn.type = 'button';
        overviewCloseAllBtn.className = 'workspace-tab-overview-close-all';
        overviewCloseAllBtn.setAttribute('data-testid', 'workspace-tab-overview-close-all');
        overviewCloseAllBtn.textContent = workspaceTabOverviewActionI18n[overviewLang].closeAll;
        overviewCloseAllBtn.addEventListener('click', function () {
          closeOverviewMenu();
          closeAllWorkspaceTabs();
        });
        overviewActionsEl.appendChild(overviewCloseAllBtn);

        overviewMenuEl.appendChild(overviewActionsEl);
        document.body.appendChild(overviewMenuEl);

        document.addEventListener('click', function (event) {
          if (overviewMenuEl.classList.contains('hidden')) return;
          if (overviewTriggerEl.contains(event.target)) return;
          if (overviewMenuEl.contains(event.target)) return;
          closeOverviewMenu();
        });

        // FR-002 MODIFIED: mobile mounts where #workspaceTabMobileToggle was.
        if (overviewVariant === 'mobile') {
          var overviewMobileAnchor = document.getElementById('mobileLogoutBtn');
          if (overviewMobileAnchor && overviewMobileAnchor.parentNode) {
            overviewMobileAnchor.parentNode.insertBefore(overviewTriggerEl, overviewMobileAnchor);
          }
        }
      }

      // Single call site for both the desktop bar and the overview menu,
      // so every state mutation below (initial mount, activate, close) keeps
      // both views in sync without duplicating this file's three existing
      // renderWorkspaceTabBar() call sites a second time over.
      function renderWorkspaceTabViews(state) {
        renderWorkspaceTabBar(barEl, state, activateWorkspaceTab, closeWorkspaceTab);
        // renderWorkspaceTabBar() above just wiped and rebuilt barEl's own
        // children from scratch -- re-append the (detached, not destroyed)
        // trigger node as barEl's last child every time, desktop only.
        if (overviewVariant === 'desktop') barEl.appendChild(overviewTriggerEl);
        renderWorkspaceTabOverviewMenu(state);
      }

      // AC-4.2: checked and consumed BEFORE syncCurrentPageIntoWorkspaceTabs()
      // below, which may itself set this same flag and redirect here --
      // reading it afterward, in that same synchronous call stack, would
      // consume it on the ORIGINATING page before the browser ever
      // navigates to this (the destination) page.
      try {
        if (window.sessionStorage.getItem(WORKSPACE_TAB_CAP_NOTICE_KEY)) {
          window.sessionStorage.removeItem(WORKSPACE_TAB_CAP_NOTICE_KEY);
          showWorkspaceTabCapNotice();
        }
      } catch (error) {
        // Ignore storage errors in prototype mode.
      }

      // AC-025.1: mirrors the WORKSPACE_TAB_CAP_NOTICE_KEY check above --
      // closeAllWorkspaceTabs() sets this right before navigating away from
      // the closed active tab to a surviving one, so the hint still shows
      // once that destination page mounts.
      try {
        var closeAllSkipped = window.sessionStorage.getItem(WORKSPACE_TAB_CLOSE_ALL_NOTICE_KEY);
        if (closeAllSkipped) {
          window.sessionStorage.removeItem(WORKSPACE_TAB_CLOSE_ALL_NOTICE_KEY);
          showWorkspaceTabCloseAllSkippedNotice(Number(closeAllSkipped));
        }
      } catch (error) {
        // Ignore storage errors in prototype mode.
      }

      var state = syncCurrentPageIntoWorkspaceTabs(capturedLoc);
      renderWorkspaceTabViews(state);
      restoreActiveWorkspaceTabScroll(state); // AC-2.1: restore on (re-)mount
      // Only now does state.activeIndex reliably identify THIS tab's own
      // slot -- safe for the replaceState patch above to act from here on.
      workspaceTabBarReady = true;

      // AC-2.1 / FR-019: capture this tab's own scroll position right before
      // it is navigated away from, however that navigation happens (a
      // tab-bar switch/close, a plain sidebar <a href> opening a new tab,
      // browser back/forward, or closing the browser tab) -- pagehide covers
      // all of them, unlike hooking activateWorkspaceTab()/closeWorkspaceTab()
      // alone, which only fires for already-open-tab switches. Keyed by THIS
      // page's own dedupeKey, fixed at mount time -- not re-read from
      // sessionStorage, which activateWorkspaceTab()/the rekey hook may
      // already have advanced to the destination tab's index by the time
      // pagehide actually fires.
      workspaceActiveTabDedupeKey = state.tabs[state.activeIndex] ? state.tabs[state.activeIndex].dedupeKey : null;
      window.addEventListener('pagehide', function () {
        if (workspaceTabLoggingOut) return; // AC-2.4: see declaration above.
        captureWorkspaceTabScroll(workspaceActiveTabDedupeKey);
        captureWorkspaceTabUnsavedState(workspaceActiveTabDedupeKey); // FR-012
      });
      try {
        if (window.sessionStorage.getItem(WORKSPACE_TAB_REKEY_NOTICE_KEY)) {
          window.sessionStorage.removeItem(WORKSPACE_TAB_REKEY_NOTICE_KEY);
          showWorkspaceTabRekeyNotice();
        }
      } catch (error) {
        // Ignore storage errors in prototype mode.
      }

      // FR-013/AC-5.3: narrower than isInteractiveSidebarTarget() -- the
      // spec names exactly input/textarea/contenteditable as the editable
      // targets that suppress this shortcut (a `role="tab"` tab-bar button
      // itself is not one of these, so it never collides).
      function isEditableWorkspaceTabTarget(target) {
        if (!target) return false;
        var element = target.nodeType === 1 ? target : target.parentElement;
        if (!element || !element.closest) return false;
        return !!element.closest('input, textarea, [contenteditable="true"]');
      }

      // AC-5.1/AC-5.2/AC-5.4: Alt+1...8 activates the tab at that position;
      // Alt+W closes the active tab. Uses event.code (Digit1...Digit8,
      // KeyW), not event.key, so macOS Option+digit special characters
      // aren't misread (AC-5.4).
      document.addEventListener('keydown', function (event) {
        // FR-024A: Alt+Shift+T, checked before the Alt-only guard below
        // (which explicitly excludes shiftKey for Alt+1...8/Alt+W).
        if (event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyT') {
          if (!isDesktopViewport()) return;
          if (isEditableWorkspaceTabTarget(event.target)) return;
          event.preventDefault();
          reopenWorkspaceTab(
            function onMatch(index) { closeOverviewMenu(); activateWorkspaceTab(index); },
            function onOpenNew(entry) { closeOverviewMenu(); window.location.href = entry.url; }
          );
          return;
        }
        if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (!isDesktopViewport()) return;
        if (isEditableWorkspaceTabTarget(event.target)) return;
        var digitMatch = /^Digit([1-8])$/.exec(event.code);
        if (digitMatch) {
          var index = Number(digitMatch[1]) - 1;
          if (readWorkspaceTabState().tabs[index]) {
            event.preventDefault();
            activateWorkspaceTab(index);
          }
          return;
        }
        if (event.code === 'KeyW') {
          event.preventDefault();
          closeWorkspaceTab(readWorkspaceTabState().activeIndex);
        }
      });
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', run);
    } else {
      run();
    }
  }
  // ── End workspace tabs ──────────────────────────────────────────────────

  /* issue singyichen/label-suite#946: returned markup leaves #userName/#userAvatar empty; a caller
   * must also call updateUserChip({ userName }) after inserting it into the
   * DOM, or those two nodes stay blank (mountSidebar() already does this). */
  function renderSidebar(options) {
    var opts = options || {};
    var activeNav = opts.activeNav || 'dashboard';
    var systemRole = resolveSystemRole(opts);
    var dashboardHref = opts.dashboardHref || '../dashboard/dashboard.html';
    var profileHref = opts.profileHref || '../account/profile.html';

    var taskHref = opts.taskHref || '../task-management/task-list.html';
    var storedTaskType = readStoredActiveTaskType();
    var annotationHref = opts.annotationHref || '../annotation/annotation-list.html';
    /* 入口標記（規格 07-01 §導覽項目與可見性、規格 04-01 §路由上下文與回退 第 11 條，Issue #610）：
       「標記作業」的連結帶 entry=nav，標記清單才分得出這是站內點進來、不是深連結。
       網址裡帶了任務時任務優先，entry=nav 不影響落點。 */
    if (!/[?&]entry=/.test(annotationHref)) {
      annotationHref += (annotationHref.indexOf('?') === -1 ? '?' : '&') + 'entry=nav';
    }
    if (storedTaskType && annotationHref.indexOf('task_type=') === -1) {
      annotationHref += (annotationHref.indexOf('?') === -1 ? '?' : '&') + 'task_type=' + encodeURIComponent(storedTaskType);
    }
    var datasetHref = opts.datasetHref || '../dataset/dataset-analysis-list.html';
    var adminHref = opts.adminHref || '#';
    var roleSettingsHref = getRoleSettingsHref(adminHref);
    var brandHref = opts.brandHref || dashboardHref;
    var userName = resolveUserName(opts);
    var taskRole = opts.taskRole || null;
    currentTaskRole = taskRole;
    var taskRoleLabels = taskRoleI18n[readStoredLang()];
    var l0NavLabels = l0NavI18n[readStoredLang()];
    currentRoleIndicatorIsExplicit = typeof opts.roleIndicator === 'string' && opts.roleIndicator !== '';
    var roleIndicator = opts.roleIndicator || resolveRoleIndicator(taskRole, taskRoleLabels);

    var disabledNav = resolveDisabledNav(readDemoTaskRoles());
    var disabledHints = disabledNavHintI18n[readStoredLang()];

    var navItems = [
      {
        key: 'dashboard',
        href: dashboardHref,
        labelId: 'navDashboard',
        defaultLabel: l0NavLabels.navDashboard,
        icon: workspaceNavIconSvg('dashboard', 'nav-icon')
      },
      {
        key: 'task-management',
        href: taskHref,
        labelId: 'navTaskManagement',
        defaultLabel: l0NavLabels.navTaskManagement,
        icon: workspaceNavIconSvg('task-management', 'nav-icon')
      },
      {
        key: 'annotation',
        href: annotationHref,
        labelId: 'navAnnotation',
        defaultLabel: taskRole === 'reviewer' ? taskRoleLabels.annotationLabel :
          taskRole === 'project_leader' ? taskRoleLabels.projectLeaderAnnotationLabel :
          taskRoleLabels.annotator,
        disabledHint: disabledNav.annotation ? disabledHints.annotation : '',
        icon: workspaceNavIconSvg('annotation', 'nav-icon')
      },
      {
        key: 'dataset',
        href: datasetHref,
        labelId: 'navDataset',
        defaultLabel: l0NavLabels.navDataset,
        disabledHint: disabledNav.dataset ? disabledHints.dataset : '',
        icon: workspaceNavIconSvg('dataset', 'nav-icon')
      },
      {
        key: 'admin',
        href: adminHref,
        labelId: 'navAdmin',
        defaultLabel: l0NavLabels.navAdmin,
        itemId: 'navAdminItem',
        hidden: shouldHideAdminByRole(systemRole),
        roleSettingsHref: roleSettingsHref,
        reportManagementHref: getReportManagementHref(adminHref),
        icon: workspaceNavIconSvg('admin', 'nav-icon')
      },
      {
        key: 'profile',
        href: profileHref,
        labelId: 'navProfile',
        defaultLabel: l0NavLabels.navProfile,
        icon: workspaceNavIconSvg('profile', 'nav-icon')
      },
    ];

    var trackerConfigured = isIssueTrackerConfigured();
    var userChipHref = activeNav === 'profile' ? '#' : profileHref;
    var userChipAriaCurrent = activeNav === 'profile' ? ' aria-current="page"' : '';

    return '' +
      '<header class="navbar" role="banner">' +
        '<div class="brand-section">' +
          '<a class="navbar-brand" href="' + brandHref + '" aria-label="Label Suite 首頁">' +
            '<div class="navbar-logo" aria-hidden="true">' +
              '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="color: var(--color-on-cta)">' +
                '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
                '<line x1="7" y1="7" x2="7.01" y2="7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
              '</svg>' +
            '</div>' +
            '<span class="navbar-wordmark">Label Suite</span>' +
          '</a>' +
          '<button class="lang-toggle" id="langToggle" data-testid="lang-toggle" aria-label="切換語言">' +
            '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><path d="M2 12h20"></path><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>' +
            '<span id="langLabel" data-testid="lang-label">ZH</span>' +
          '</button>' +
          '<button id="mobileLangToggle" class="mobile-lang-toggle" aria-label="切換語言">' +
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><path d="M2 12h20"></path><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>' +
            '<span id="mobileLangLabel">ZH</span>' +
          '</button>' +
          '<button id="mobileThemeToggleBtn" class="mobile-theme-toggle-btn" data-testid="mobile-theme-toggle" type="button" aria-label="切換為深色模式" title="切換為深色模式">' +
            '<svg data-theme-toggle-icon="moon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>' +
            '<svg data-theme-toggle-icon="sun" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>' +
          '</button>' +
          '<button id="mobileNotificationBellBtn" class="mobile-notification-bell-btn" type="button" aria-label="通知" title="通知" aria-haspopup="true" aria-expanded="false">' +
            '<span class="notif-bell-wrap">' +
              '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>' +
              '<span id="mobileNotificationBadge" class="notif-badge hidden" aria-hidden="true"></span>' +
            '</span>' +
          '</button>' +
          /* 規格 07-01 §回報問題 第 3 條（07-05 Q20）：手機的入口在品牌列，與語言、外觀、通知、登出並列。
             Lucide "message-square-warning"。 */
          (trackerConfigured ?
            '<button id="mobileIssueReportBtn" class="mobile-issue-report-btn" data-testid="mobile-issue-report-button" type="button" aria-label="回報問題" title="回報問題" aria-haspopup="dialog">' +
              '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v2"/><path d="M12 13h.01"/></svg>' +
            '</button>' : '') +
          '<button id="mobileLogoutBtn" class="mobile-top-logout" aria-label="登出" title="登出">' +
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>' +
          '</button>' +
        '</div>' +

        '<nav class="navbar-center" aria-label="Main navigation">' +
          navItems.map(function (item) {
            return item.key === 'admin' ? adminNavGroup(item, activeNav) : navItem(item, activeNav);
          }).join('') +
        '</nav>' +

        '<div class="nav-actions">' +
          '<div class="sidebar-utility-row" aria-label="全域工具">' +
            '<button id="shortcutHelpBtn" class="sidebar-utility-btn" data-testid="shortcut-help-button" type="button" aria-label="快捷鍵" title="快捷鍵">' +
              '<svg class="sidebar-utility-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01"/><path d="M10 9h.01"/><path d="M14 9h.01"/><path d="M18 9h.01"/><path d="M8 13h8"/></svg>' +
            '</button>' +
            /* 規格 07-01 §回報問題 第 1、2 條（07-05 Q19）：快捷鍵總覽旁；收合時快捷鍵入口隱藏，這一顆仍在，
               只剩圖示，無障礙名稱「回報問題」。 */
            (trackerConfigured ?
              '<button id="issueReportBtn" class="sidebar-utility-btn" data-testid="issue-report-button" type="button" aria-label="回報問題" title="回報問題" aria-haspopup="dialog">' +
                '<svg class="sidebar-utility-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v2"/><path d="M12 13h.01"/></svg>' +
              '</button>' : '') +
            '<button id="sidebarThemeToggleBtn" class="sidebar-utility-btn sidebar-theme-toggle-btn" data-testid="sidebar-theme-toggle" type="button" aria-label="切換為深色模式" title="切換為深色模式">' +
              '<svg class="sidebar-utility-icon" data-theme-toggle-icon="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>' +
              '<svg class="sidebar-utility-icon" data-theme-toggle-icon="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>' +
            '</button>' +
            '<button id="notificationBellBtn" class="sidebar-utility-btn" type="button" aria-label="通知" title="通知" aria-haspopup="true" aria-expanded="false">' +
              '<span class="notif-bell-wrap">' +
                '<svg class="sidebar-utility-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>' +
                '<span id="notificationBadge" class="notif-badge hidden" aria-hidden="true"></span>' +
              '</span>' +
            '</button>' +
          '</div>' +
          '<div class="user-chip">' +
            '<a class="user-chip-profile" href="' + userChipHref + '" aria-label="前往個人設定"' + userChipAriaCurrent + '>' +
              /* issue singyichen/label-suite#946: userName/its avatar initials are populated via
               * textContent by mountSidebar() after this markup is injected
               * with innerHTML, so a malicious userName can never be parsed
               * as markup here (see updateUserChip()). */
              '<div class="avatar" id="userAvatar" aria-hidden="true"></div>' +
              '<div class="user-info">' +
                '<span class="user-name" id="userName"></span>' +
                '<span class="user-role" id="roleIndicator" data-testid="role-indicator">' + roleIndicator + '</span>' +
              '</div>' +
            '</a>' +
            '<button id="logoutBtn" class="logout-btn" aria-label="登出" title="登出">' +
              '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>' +
            '</button>' +
          '</div>' +
        '</div>' +
        '<div id="shortcutHelpModal" class="shortcut-help-backdrop hidden" role="presentation">' +
          '<section class="shortcut-help-dialog" role="dialog" aria-modal="true" aria-labelledby="shortcutHelpTitle">' +
            '<div class="shortcut-help-header">' +
              '<div>' +
                '<h2 id="shortcutHelpTitle">快捷鍵</h2>' +
                '<p id="shortcutHelpSubtitle">目前頁面可用快捷鍵</p>' +
              '</div>' +
              '<button id="shortcutHelpCloseBtn" class="shortcut-help-close" type="button" aria-label="關閉快捷鍵">' +
                '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>' +
              '</button>' +
            '</div>' +
            '<div class="shortcut-help-section">' +
              '<div class="shortcut-help-section-header">' +
                '<h3 id="shortcutGlobalTitle">全域</h3>' +
              '</div>' +
              '<dl class="shortcut-help-list">' +
                '<div class="shortcut-help-row"><dt><strong id="shortcutGlobalOpen">開啟快捷鍵總覽</strong></dt>' + keyGroup(['?']) + '</div>' +
                '<div class="shortcut-help-row"><dt><strong id="shortcutGlobalClose">關閉視窗或取消選取</strong></dt>' + keyGroup(['ESC']) + '</div>' +
              '</dl>' +
            '</div>' +
            '<div class="shortcut-help-section">' +
              '<div class="shortcut-help-section-header">' +
                '<h3 id="shortcutWorkspaceTitle">工作區</h3>' +
              '</div>' +
              '<dl class="shortcut-help-list">' +
                '<div class="shortcut-help-row"><dt><strong id="shortcutWorkspaceSave">儲存草稿</strong></dt>' + keyGroup(['CTRL', 'CMD', 'S']) + '</div>' +
                '<div class="shortcut-help-row"><dt><strong id="shortcutWorkspaceSubmit">送出目前標記</strong></dt>' + keyGroup(['CTRL', 'CMD', 'ENTER']) + '</div>' +
                '<div class="shortcut-help-row"><dt><strong id="shortcutWorkspacePrevious">上一筆</strong></dt>' + keyGroup(['ALT', 'LEFT']) + '</div>' +
                '<div class="shortcut-help-row"><dt><strong id="shortcutWorkspaceNext">下一筆</strong></dt>' + keyGroup(['ALT', 'RIGHT']) + '</div>' +
              '</dl>' +
            '</div>' +
            '<div class="shortcut-help-section" data-testid="shortcut-help-section-tabs">' +
              '<div class="shortcut-help-section-header">' +
                '<h3 id="shortcutTabsTitle">頁籤</h3>' +
              '</div>' +
              '<dl class="shortcut-help-list">' +
                '<div class="shortcut-help-row" data-testid="shortcut-tabs-switch-row"><dt><strong id="shortcutTabsSwitch">切換至對應位置頁籤</strong></dt>' + keyGroup(['ALT', '1-8']) + '</div>' +
                '<div class="shortcut-help-row" data-testid="shortcut-tabs-close-row"><dt><strong id="shortcutTabsClose">關閉作用中頁籤</strong></dt>' + keyGroup(['ALT', 'W']) + '</div>' +
                '<div class="shortcut-help-row" data-testid="shortcut-tabs-reopen-row"><dt><strong id="shortcutTabsReopen">重開剛關閉的頁籤</strong></dt>' + keyGroup(['ALT', 'SHIFT', 'T']) + '</div>' +
              '</dl>' +
            '</div>' +
            '<div class="shortcut-help-section">' +
              '<div class="shortcut-help-section-header">' +
                '<h3 id="shortcutReviewTitle">審核</h3>' +
              '</div>' +
              '<dl class="shortcut-help-list">' +
                '<div class="shortcut-help-row"><dt><strong id="shortcutReviewApprove">通過</strong></dt>' + keyGroup(['A']) + '</div>' +
                '<div class="shortcut-help-row"><dt><strong id="shortcutReviewBypass">' + BYPASS_WORDING.zh.decision + '</strong></dt>' + keyGroup(['B']) + '</div>' +
              '</dl>' +
            '</div>' +
          '</section>' +
        '</div>' +
      '</header>';
  }

  /* 規格 07-01 §導覽項目與可見性 第 10 條、Q31、Q33：停用導覽項的說明泡泡。
     - 較寬的螢幕（含收合）：滑鼠移上或鍵盤聚焦時，在項目右側顯示；移開或失焦就收起。
     - 較窄的螢幕（下方主導覽）：沒有滑鼠移上，點停用的項目不換頁，在它上方顯示同一句，
       NAV_HINT_TOUCH_MS 後或點畫面別處就收起（Q33）。
     側欄是 overflow-y: auto，項目內的絕對定位泡泡會被裁掉，所以泡泡掛在 body、用 fixed 定位。
     樣式沿用 Tooltip 元件（design/system/components/tooltip.md）的深底白字。Esc 也會收起。 */
  var NAV_HINT_TOUCH_MS = 4000;
  var navHintBubble = null;
  var navHintAnchor = null;
  var navHintTimer = null;

  function ensureNavHintBubble() {
    if (navHintBubble && document.body.contains(navHintBubble)) return navHintBubble;
    navHintBubble = document.createElement('div');
    navHintBubble.className = 'nav-disabled-bubble';
    navHintBubble.id = 'navDisabledBubble';
    navHintBubble.setAttribute('aria-hidden', 'true');
    navHintBubble.hidden = true;
    document.body.appendChild(navHintBubble);
    return navHintBubble;
  }

  function hideNavHint() {
    if (navHintTimer) { window.clearTimeout(navHintTimer); navHintTimer = null; }
    navHintAnchor = null;
    if (navHintBubble) navHintBubble.hidden = true;
  }

  function positionNavHint(anchor, bubble) {
    var rect = anchor.getBoundingClientRect();
    var gutter = 16;
    if (isDesktopViewport()) {
      bubble.setAttribute('data-placement', 'right');
      bubble.style.left = (rect.right + 8) + 'px';
      bubble.style.top = (rect.top + rect.height / 2 - bubble.offsetHeight / 2) + 'px';
      bubble.style.removeProperty('--nav-hint-arrow-x');
      return;
    }
    bubble.setAttribute('data-placement', 'top');
    var width = bubble.offsetWidth;
    var center = rect.left + rect.width / 2;
    var left = Math.min(Math.max(center - width / 2, gutter), window.innerWidth - gutter - width);
    bubble.style.left = left + 'px';
    bubble.style.top = (rect.top - 8 - bubble.offsetHeight) + 'px';
    bubble.style.setProperty('--nav-hint-arrow-x', (center - left) + 'px');
  }

  function showNavHint(anchor, touch) {
    var hint = document.getElementById(anchor.getAttribute('aria-describedby'));
    if (!hint) return;
    var bubble = ensureNavHintBubble();
    if (navHintTimer) { window.clearTimeout(navHintTimer); navHintTimer = null; }
    bubble.textContent = hint.textContent;
    bubble.hidden = false;
    navHintAnchor = anchor;
    positionNavHint(anchor, bubble);
    if (touch) navHintTimer = window.setTimeout(hideNavHint, NAV_HINT_TOUCH_MS);
  }

  function refreshOpenNavHint() {
    if (navHintAnchor && navHintBubble && !navHintBubble.hidden) {
      var hint = document.getElementById(navHintAnchor.getAttribute('aria-describedby'));
      if (hint) navHintBubble.textContent = hint.textContent;
      positionNavHint(navHintAnchor, navHintBubble);
    }
  }

  /* 規格 07-01 §進入模組的條件（Q34、07-01-S104）：在標記清單或工作區點「標記作業」，沿用點下去那一刻的網址，
     回到同一個任務的清單；任務讀不到（沒有帶任務、找不到這個任務、讀取失敗、無權限）時只帶入口標記，進到挑任務的畫面。 */
  function bindAnnotationNavContext(root) {
    var link = root.querySelector('a[href*="annotation-list.html"].active');
    if (!link) return;
    link.addEventListener('click', function () {
      var params = new URLSearchParams(window.location.search);
      var unreadable = document.querySelector('#taskNotFound:not(.hidden), #loadError:not(.hidden), #deniedScreen:not(.hidden)');
      var readable = params.get('task_id') && !unreadable;
      if (!readable) params = new URLSearchParams();
      params.set('entry', 'nav');
      link.href = '../annotation/annotation-list.html?' + params.toString();
    });
  }

  function bindDisabledNavHints(root) {
    if (!root) return;
    var disabledLinks = root.querySelectorAll('[data-nav-disabled]');
    if (!disabledLinks.length) return;
    Array.prototype.forEach.call(disabledLinks, function (link) {
      link.addEventListener('mouseenter', function () {
        if (isDesktopViewport()) showNavHint(link, false);
      });
      link.addEventListener('mouseleave', function () {
        if (isDesktopViewport() && navHintAnchor === link) hideNavHint();
      });
      link.addEventListener('focus', function () { showNavHint(link, !isDesktopViewport()); });
      link.addEventListener('blur', function () { if (navHintAnchor === link) hideNavHint(); });
      /* 第 9 條：點它沒有反應——不換頁、不被帶到進入模組的條件第 3 條的落點。
         較窄的螢幕另外顯示說明（Q33）。 */
      link.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        if (!isDesktopViewport()) showNavHint(link, true);
      });
      link.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') hideNavHint();
        if (event.key === 'Enter' || event.key === ' ') event.preventDefault();
      });
    });
    document.addEventListener('click', function (event) {
      if (!navHintAnchor) return;
      if (event.target && event.target.closest && event.target.closest('[data-nav-disabled]')) return;
      hideNavHint();
    });
    window.addEventListener('resize', hideNavHint);
    window.addEventListener('scroll', hideNavHint, true);
  }

  function mountSidebar(options) {
    var opts = options || {};
    var mountId = opts.mountId || 'sharedSidebarMount';
    var mountNode = document.getElementById(mountId);
    if (!mountNode) return;
    mountNode.innerHTML = renderSidebar(opts);
    bindDisabledNavHints(mountNode);
    bindAnnotationNavContext(mountNode);
    // issue singyichen/label-suite#946: userName must land in the DOM via textContent, not the
    // innerHTML string above, so a malicious userName can't be parsed as
    // markup. Reuses updateUserChip()'s existing safe-write path (DRY).
    updateUserChip({ userName: resolveUserName(opts), avatarImage: readStoredAvatar() });
    applySystemRole(resolveSystemRole(opts));
    var initialCollapsed = typeof opts.sidebarCollapsed === 'boolean'
      ? opts.sidebarCollapsed
      : readStoredSidebarCollapsed();
    applySidebarCollapsed(initialCollapsed);
    updateShortcutHelpLanguage(readStoredLang());
    updateAdminSubmenuLanguage(readStoredLang());
    updateIssueReportEntryLanguage(readStoredLang());
    syncSidebarThemeToggle();
    mountWorkspaceTabBar();
    /* 沒有設定議題追蹤時回報視窗也打不開（規格 07-05 Q23），所以不載入。 */
    if (isIssueTrackerConfigured()) loadIssueReportModule();

    var loginHref = opts.loginHref || '../account/login.html';
    ['mobileLogoutBtn', 'logoutBtn'].forEach(function (id) {
      var btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener('click', function () {
        // AC-2.4 / FR-018: clear both keys so the next login starts blank.
        workspaceTabLoggingOut = true;
        // shared-019 FR-018 / ADR-037: drop the stored system role so the next
        // session cannot inherit the previous user's privilege.
        clearStoredSystemRole();
        /* label-suite/label-suite#195: 清掉登入旗標，否則登出之後那四頁仍然會把
           使用者導回儀表板——登出就變成按不動。 */
        clearLoggedIn();
        clearStoredAvatar();
        try {
          window.sessionStorage.removeItem(DEMO_TASK_ROLES_STORAGE_KEY);
          window.sessionStorage.removeItem(WORKSPACE_TAB_STORAGE_KEY);
          window.sessionStorage.removeItem(WORKSPACE_TAB_SCROLL_STORAGE_KEY);
          window.sessionStorage.removeItem(WORKSPACE_TAB_REOPEN_STORAGE_KEY); // MODIFIED FR-018 (issue singyichen/label-suite#1099 G3)
          /* 規格 07-05：登出就捨棄錄製；回報視窗已填的內容與這次登入送出的回報也不留給下一位使用者（#1073）。 */
          ['draft', 'recording', 'submitted'].forEach(function (key) {
            window.sessionStorage.removeItem('labelsuite.issueReport.' + key);
          });
        } catch (error) {
          // Ignore storage errors in prototype mode.
        }
        window.location.href = loginHref;
      });
    });

    var shortcutModal = document.getElementById('shortcutHelpModal');
    var shortcutCloseBtn = document.getElementById('shortcutHelpCloseBtn');
    var shortcutHelpInvoker = null;
    function openShortcutHelp() {
      if (!shortcutModal) return;
      shortcutHelpInvoker = document.activeElement;
      shortcutModal.classList.remove('hidden');
      if (shortcutCloseBtn) shortcutCloseBtn.focus();
    }
    function closeShortcutHelp() {
      if (!shortcutModal) return;
      shortcutModal.classList.add('hidden');
      if (shortcutHelpInvoker && typeof shortcutHelpInvoker.focus === 'function') {
        shortcutHelpInvoker.focus();
      }
      shortcutHelpInvoker = null;
    }

    ['shortcutHelpBtn'].forEach(function (id) {
      var btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener('click', openShortcutHelp);
    });
    ['sidebarThemeToggleBtn', 'mobileThemeToggleBtn'].forEach(function (id) {
      var btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener('click', function () {
        setThemeChoice(btn.dataset.nextTheme === 'light' ? 'light' : 'dark');
      });
    });
    // ── Admin submenu (issue singyichen/label-suite#725) ─────────────────────────────────
    var adminGroup = document.getElementById('navAdminItem');
    var adminTrigger = document.getElementById('navAdminTrigger');
    var adminSubmenu = document.getElementById('navAdminSubmenu');
    if (adminTrigger && adminSubmenu) {
      adminTrigger.addEventListener('click', function () {
        if (!isAdminSubmenuAvailable()) {
          window.location.href = adminTrigger.getAttribute('data-admin-href') || '#';
          return;
        }
        var willOpen = adminTrigger.getAttribute('aria-expanded') !== 'true';
        setAdminSubmenuExpanded(adminTrigger, adminSubmenu, willOpen);
      });
      document.addEventListener('click', function (event) {
        if (adminTrigger.getAttribute('aria-expanded') !== 'true') return;
        if (adminGroup && adminGroup.contains(event.target)) return;
        setAdminSubmenuExpanded(adminTrigger, adminSubmenu, false);
      });
    }
    // ── End admin submenu ───────────────────────────────────────────
    // ── Notification bell ────────────────────────────────────────
    var existingDropdown = document.getElementById('notificationDropdown');
    if (existingDropdown) existingDropdown.parentNode.removeChild(existingDropdown);

    var notifDropdownEl = document.createElement('div');
    notifDropdownEl.id = 'notificationDropdown';
    notifDropdownEl.className = 'notif-dropdown hidden';

    var notifHeaderDiv = document.createElement('div');
    notifHeaderDiv.className = 'notif-dropdown-header';
    var notifTitleSpan = document.createElement('span');
    notifTitleSpan.className = 'notif-dropdown-title';
    notifTitleSpan.id = 'notifDropdownTitle';
    notifTitleSpan.textContent = '通知';
    notifHeaderDiv.appendChild(notifTitleSpan);
    var notifMarkAllBtnEl = document.createElement('button');
    notifMarkAllBtnEl.id = 'notifMarkAllBtn';
    notifMarkAllBtnEl.className = 'notif-mark-all-btn';
    notifMarkAllBtnEl.type = 'button';
    notifMarkAllBtnEl.textContent = '全部標為已讀';
    notifHeaderDiv.appendChild(notifMarkAllBtnEl);
    notifDropdownEl.appendChild(notifHeaderDiv);

    var notifListDiv = document.createElement('div');
    notifListDiv.id = 'notificationList';
    notifListDiv.className = 'notif-list';
    notifDropdownEl.appendChild(notifListDiv);

    document.body.appendChild(notifDropdownEl);

    var notifBellBtn = document.getElementById('notificationBellBtn');
    var notifDropdown = document.getElementById('notificationDropdown');
    var notifBadge = document.getElementById('notificationBadge');
    var notifList = document.getElementById('notificationList');

    /* 規格 07-04 §事件清單 的九列各一則。to 是「誰收得到」：lead 該任務的專案負責人、annotator／reviewer
       被指派的那一位、admin 系統管理員；匯出（第 7 列）只有專案負責人做得到。actorName 只有第 1、2、5、9 列有（Q9）；href 是點了去哪裡（Q10、Q13）。
       第 8 列的收件者是專案負責人，直接落在品質監控。
       任務的狀態與標記階段都對得上那個事件（task-list.data.js；第 7 列照儀表板已完成的 T013）。 */
    function taskDetailHref(taskId, taskRole) {
      return '../task-management/task-detail.html?task_id=' + taskId + '&task_role=' + taskRole;
    }
    var reportManagementHref = getReportManagementHref(opts.adminHref || '#');
    var mockNotifs = [
      /* 第 9 列、06-03 §新回報通知（Q6～Q8、Q13）：只有系統管理員有這一則，降級成平台成員後從清單消失、
         也不算未讀。沒有「相關的任務」，改寫回報編號與摘要。 */
      {
        id: 'report-R-0043',
        type: 'issue_report_created',
        to: 'admin',
        actorName: { zh: '陳怡君', en: 'Yijun Chen' },
        reportId: 'R-0043',
        subject: { zh: '匯入的檔案一直轉圈', en: 'Import keeps spinning' },
        href: reportManagementHref + (reportManagementHref.indexOf('?') === -1 ? '?' : '&') + 'report=R-0043',
        time: { zh: '3 分鐘前', en: '3 minutes ago' },
        read: false
      },
      {
        id: '1',
        type: 'annotation_complete',
        to: 'lead',
        actorName: { zh: '陳小明', en: 'Alex Chen' },
        subject: { zh: '審核流程示範：試標', en: 'Review Flow Demo: Dry Run' },
        href: taskDetailHref('T014', 'project_leader'),
        time: { zh: '5 分鐘前', en: '5 minutes ago' },
        read: false
      },
      {
        id: '8',
        type: 'iaa_pending',
        to: 'lead',
        subject: { zh: '癌症歷程情緒多標籤分類', en: 'Cancer Journey Emotion Multi-label Classification' },
        href: '../dataset/dataset-analysis-detail.html?task_id=T002&tab=quality',
        time: { zh: '10 分鐘前', en: '10 minutes ago' },
        read: false
      },
      {
        id: '3',
        type: 'dry_run_exceptions',
        to: 'lead',
        subject: { zh: '審核流程示範：試標', en: 'Review Flow Demo: Dry Run' },
        href: taskDetailHref('T014', 'project_leader'),
        time: { zh: '15 分鐘前', en: '15 minutes ago' },
        read: false
      },
      {
        id: '2',
        type: 'review_complete',
        to: 'lead',
        actorName: { zh: '王大偉', en: 'David Wang' },
        subject: { zh: '審核流程示範：正式標記（輪派、仲裁與最終例外）', en: 'Review Flow Demo: Official Run (Round-Robin Assignment, Arbitration, and Final Exceptions)' },
        href: taskDetailHref('T016', 'project_leader'),
        time: { zh: '1 小時前', en: '1 hour ago' },
        read: true
      },
      {
        id: '7',
        type: 'export_complete',
        to: 'lead',
        subject: { zh: 'ABSA + 情緒回歸（YouTube 留言）', en: 'ABSA + Emotion Regression (YouTube Comments)' },
        /* 直接下載那一次匯出的檔案，不換頁（07-04-S18）；檔名格式與任務詳情的匯出相同。 */
        href: 'data:application/json,' + encodeURIComponent('{"manifest":{"task_id":"T013","record_count":0},"items":[]}'),
        download: 'T013-json-2026-12-22T09-30-00.json',
        time: { zh: '2 小時前', en: '2 hours ago' },
        read: true
      },
      {
        id: '4',
        type: 'formal_annotation_all_done',
        to: 'lead',
        subject: {
          zh: '審核流程示範：正式標記（輪派、仲裁與最終例外）',
          en: 'Review Flow Demo: Official Run (Round-Robin Assignment, Arbitration, and Final Exceptions)'
        },
        href: taskDetailHref('T016', 'project_leader'),
        time: { zh: '3 小時前', en: '3 hours ago' },
        read: true
      },
      {
        id: '5',
        type: 'assignment_created_annotator',
        to: 'annotator',
        actorName: { zh: '王小明', en: 'Ming Wang' },
        subject: { zh: '審核流程示範：試標', en: 'Review Flow Demo: Dry Run' },
        href: '../annotation/annotation-list.html?task_id=T014&role=annotator&run_type=dry_run',
        time: { zh: '4 小時前', en: '4 hours ago' },
        read: false
      },
      {
        id: '6',
        type: 'assignment_created_reviewer',
        to: 'reviewer',
        subject: { zh: '審核流程示範：正式標記（基礎審核）', en: 'Review Flow Demo: Official Run (Basic Review)' },
        href: taskDetailHref('T015', 'reviewer'),
        time: { zh: '5 小時前', en: '5 hours ago' },
        read: false
      }
    ];
    if (simNotifications === 'empty' || simNotifications === 'error') mockNotifs = [];
    if (simNotifications === 'many') {
      mockNotifs = Array.from({ length: 53 }, function (_, i) {
        var source = mockNotifs.filter(function (n) { return n.to === 'lead'; })[i % 6];
        return Object.assign({}, source, {
          id: 'many-' + (i + 1),
          time: { zh: (i + 1) + ' 天前', en: (i + 1) + (i ? ' days ago' : ' day ago') },
          read: i < 50
        });
      });
    }
    if (simNotifications === 'deleted') {
      var shortCodes = ['p8x1m4', 'k3f9q2', 't5w7b1', 'm2c8r6']; /* 每個帳號各一個 */
      mockNotifs.forEach(function (n) {
        if (!n.actorName) return;
        delete n.actorName;
        n.deletedActor = shortCodes.shift();
      });
    }

    /* 點一則就換頁，讀過的記在 sessionStorage，換到下一頁未讀數量才會少一（07-01-S105）。 */
    var READ_NOTIFS_KEY = 'labelsuite.readNotifications';
    function readReadNotifIds() {
      try {
        var ids = JSON.parse(window.sessionStorage.getItem(READ_NOTIFS_KEY));
        return Array.isArray(ids) ? ids : [];
      } catch (error) {
        return [];
      }
    }
    var storedReadIds = readReadNotifIds();
    mockNotifs.forEach(function (n) {
      if (storedReadIds.indexOf(n.id) !== -1) n.read = true;
    });
    function markNotifsRead(notifs) {
      notifs.forEach(function (n) { n.read = true; });
      try {
        window.sessionStorage.setItem(READ_NOTIFS_KEY, JSON.stringify(
          mockNotifs.filter(function (n) { return n.read; }).map(function (n) { return n.id; })));
      } catch (error) { /* 存不了就只在這一頁有效。 */ }
      updateNotifBadge();
    }

    /* 每一則只給它的收件者（07-04 §事件清單「誰收得到」、07-04-S03）。這個人的任務角色和導覽項同一個來源：
       示範參數 task_roles；不帶時什麼角色都有，身兼幾種就是聯集。 */
    function visibleNotifs() {
      var demo = readDemoTaskRoles();
      var recipients = demo ? demo.split(',') : ['lead', 'annotator', 'reviewer'];
      if (readStoredSystemRole() === 'super_admin') recipients = recipients.concat('admin');
      return mockNotifs.filter(function (n) { return recipients.indexOf(n.to) !== -1; });
    }

    function getLocalizedValue(value, lang) {
      var normalizedLang = normalizeLang(lang);
      if (value && typeof value === 'object') {
        return value[normalizedLang] || value.zh || value.en || '';
      }
      return value || '';
    }

    // Lucide plus / check / message-square-warning — static markup, no user data
    var NOTIF_ICONS = {
      assign: '<path d="M5 12h14"/><path d="M12 5v14"/>',
      check: '<path d="M20 6 9 17l-5-5"/>',
      report: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v2"/><path d="M12 13h.01"/>'
    };

    /* 清單只列最近 50 則，沒有載入更多；未讀數量與「全部標為已讀」仍算全部（規格 07-01 §通知 第 5、9 條，Q35）。 */
    var NOTIF_LIST_LIMIT = 50;
    function renderNotifList(lang) {
      if (!notifList) return;
      while (notifList.firstChild) notifList.removeChild(notifList.firstChild);
      var shown = visibleNotifs();
      if (shown.length === 0 || simNotifications === 'error') {
        var t = notificationI18n[normalizeLang(lang)];
        var emptyDiv = document.createElement('div');
        emptyDiv.className = 'empty-state empty-state-compact';
        emptyDiv.textContent = simNotifications === 'error' ? t.loadFailedText : t.emptyText;
        notifList.appendChild(emptyDiv);
        return;
      }
      var listEl = document.createElement('ul');
      /* Safari 遇到 list-style: none 會把清單語意拿掉，明寫 role 留住。 */
      listEl.setAttribute('role', 'list');
      shown.slice(0, NOTIF_LIST_LIMIT).forEach(function (n) {
        var li = document.createElement('li');
        li.appendChild(renderNotif(n, lang));
        listEl.appendChild(li);
      });
      notifList.appendChild(listEl);
    }

    /* 每一則三行：事件名稱、哪一筆（任務名稱；第 9 列是回報編號與摘要）、是誰做的與多久以前。
       沒有單一操作者的只寫多久以前（07-04-S15、07-01-S40）。整則是連結。
       全部用 textContent 寫入，摘要是使用者填的文字。 */
    function renderNotif(n, lang) {
      var kind = n.type === 'issue_report_created' ? 'report'
        : n.type.indexOf('assignment_created') === 0 ? 'assign' : 'check';
      var itemLink = document.createElement('a');
      itemLink.className = 'notif-item notif-item-link' + (n.read ? ' is-read' : '');
      itemLink.href = n.href;
      if (n.download) itemLink.download = n.download;
      itemLink.setAttribute('data-testid', kind === 'report' ? 'notif-issue-report' : 'notif-' + n.type);

      var iconSpan = document.createElement('span');
      iconSpan.className = 'notif-item-icon notif-icon-' + kind;
      iconSpan.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + NOTIF_ICONS[kind] + '</svg>';
      itemLink.appendChild(iconSpan);

      var bodyDiv = document.createElement('div');
      bodyDiv.className = 'notif-item-body';
      var titleP = document.createElement('p');
      titleP.className = 'notif-item-text';
      titleP.textContent = notificationI18n[normalizeLang(lang)].events[n.type];
      bodyDiv.appendChild(titleP);
      var subjectP = document.createElement('p');
      subjectP.className = 'notif-item-sub';
      if (n.reportId) {
        var idSpan = document.createElement('span');
        idSpan.className = 'notif-item-mono';
        idSpan.textContent = n.reportId;
        subjectP.appendChild(idSpan);
        subjectP.appendChild(document.createTextNode(' '));
      }
      subjectP.appendChild(document.createTextNode(getLocalizedValue(n.subject, lang)));
      bodyDiv.appendChild(subjectP);
      var timeSpan = document.createElement('span');
      timeSpan.className = 'notif-item-time';
      /* 操作者的帳號被刪除後不留姓名，短碼和使用者管理列表上的相同（規格 07-04 Q16）。 */
      var actor = n.deletedActor
        ? notificationI18n[normalizeLang(lang)].deletedActorTpl.replace('{code}', n.deletedActor)
        : getLocalizedValue(n.actorName, lang);
      timeSpan.textContent = (actor ? actor + ' · ' : '') + getLocalizedValue(n.time, lang);
      bodyDiv.appendChild(timeSpan);
      itemLink.appendChild(bodyDiv);

      if (!n.read) {
        /* 圓點只看得到；「未讀」兩個字藏在裡面給螢幕閱讀器讀。 */
        var dotSpan = document.createElement('span');
        dotSpan.className = 'notif-item-dot';
        var dotText = document.createElement('span');
        dotText.className = 'notif-sr-text';
        dotText.textContent = notificationI18n[normalizeLang(lang)].unread;
        dotSpan.appendChild(dotText);
        itemLink.appendChild(dotSpan);
      }
      itemLink.addEventListener('click', function () {
        markNotifsRead([n]);
        /* 就地改這一則，不重畫清單：下載與開新分頁都留在這一頁，焦點不能掉。 */
        itemLink.classList.add('is-read');
        var dot = itemLink.querySelector('.notif-item-dot');
        if (dot) dot.parentNode.removeChild(dot);
      });
      return itemLink;
    }

    function updateNotifBadge() {
      var unread = visibleNotifs().filter(function (n) { return !n.read; }).length;
      var badgeText = unread > 9 ? '9+' : String(unread);
      /* 徽章對輔助技術隱藏，未讀數量寫進入口的名稱；名稱跟著語言切換（規格 07-01 §語言切換 第 4 條）。 */
      var t = notificationI18n[normalizeLang(readStoredLang())];
      [notifBellBtn, document.getElementById('mobileNotificationBellBtn')].forEach(function (btn) {
        if (!btn) return;
        btn.setAttribute('aria-label', unread > 0 ? t.bellUnreadTpl.replace('{n}', badgeText) : t.bellAriaLabel);
        btn.setAttribute('title', t.bellAriaLabel);
      });
      [notifBadge, document.getElementById('mobileNotificationBadge')].forEach(function (el) {
        if (!el) return;
        if (unread > 0) {
          el.textContent = badgeText;
          el.classList.remove('hidden');
        } else {
          el.classList.add('hidden');
        }
      });
    }

    refreshNotifications = function () {
      updateNotifBadge();
      if (notifDropdown && !notifDropdown.classList.contains('hidden')) renderNotifList(readStoredLang());
    };

    function setNotifBellsExpanded(expanded) {
      [notifBellBtn, document.getElementById('mobileNotificationBellBtn')].forEach(function (btn) {
        if (btn) btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      });
    }

    /* 鍵盤（規格 07-01-S65）：清單掛在 body 最後面，所以打開時把焦點移進去；按 Esc 關閉並還給打開它的
       那顆鈴鐺（桌機或手機）。點清單以外的地方關閉時不搶焦點。 */
    var notifOpener = null;

    function openNotifDropdown(opener) {
      if (!notifDropdown || !notifBellBtn) return;
      var lang = readStoredLang();
      var t = notificationI18n[normalizeLang(lang)];
      var titleEl = document.getElementById('notifDropdownTitle');
      if (titleEl) titleEl.textContent = t.dropdownTitle;
      var markAllEl = document.getElementById('notifMarkAllBtn');
      if (markAllEl) markAllEl.textContent = t.markAllRead;
      renderNotifList(lang);
      notifDropdown.classList.remove('hidden');
      setNotifBellsExpanded(true);
      notifOpener = opener;
      if (markAllEl) markAllEl.focus();
    }

    function closeNotifDropdown() {
      if (!notifDropdown || !notifBellBtn) return;
      notifDropdown.classList.add('hidden');
      setNotifBellsExpanded(false);
    }

    [notifBellBtn, document.getElementById('mobileNotificationBellBtn')].forEach(function (btn) {
      if (!btn) return;
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (notifDropdown && !notifDropdown.classList.contains('hidden')) {
          closeNotifDropdown();
        } else {
          openNotifDropdown(btn);
        }
      });
    });

    if (notifMarkAllBtnEl) {
      notifMarkAllBtnEl.addEventListener('click', function () {
        markNotifsRead(visibleNotifs());
        renderNotifList(readStoredLang());
      });
    }

    document.addEventListener('click', function (e) {
      if (!notifDropdown || notifDropdown.classList.contains('hidden')) return;
      if (notifBellBtn && notifBellBtn.contains(e.target)) return;
      if (notifDropdown.contains(e.target)) return;
      closeNotifDropdown();
    });

    updateNotifBadge();
    // ── End notification bell ────────────────────────────────────

    if (window.LabelSuiteTheme && typeof window.LabelSuiteTheme.onChange === 'function') {
      window.LabelSuiteTheme.onChange(syncSidebarThemeToggle);
    }
    if (shortcutCloseBtn) shortcutCloseBtn.addEventListener('click', closeShortcutHelp);
    if (shortcutModal) {
      shortcutModal.addEventListener('click', function (event) {
        if (event.target === shortcutModal) closeShortcutHelp();
      });
      shortcutModal.addEventListener('keydown', function (event) {
        if (event.key !== 'Tab') return;
        var focusables = shortcutModal.querySelectorAll(
          'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (!focusables.length) return;
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      });
    }
    document.addEventListener('keydown', function (event) {
      if (event.key === '?' && isDesktopViewport() && !isInteractiveSidebarTarget(event.target)) {
        event.preventDefault();
        openShortcutHelp();
      }
      if (event.key === 'Escape' && shortcutModal && !shortcutModal.classList.contains('hidden')) {
        closeShortcutHelp();
      }
      if (event.key === 'Escape' && notifDropdown && !notifDropdown.classList.contains('hidden')) {
        event.preventDefault();
        closeNotifDropdown();
        if (notifOpener) notifOpener.focus();
      }
      if (event.key === 'Escape' && adminTrigger && adminTrigger.getAttribute('aria-expanded') === 'true') {
        setAdminSubmenuExpanded(adminTrigger, adminSubmenu, false);
      }
    });

    var sidebarNode = mountNode.querySelector('.navbar');
    if (sidebarNode) {
      sidebarNode.addEventListener('click', function (event) {
        if (!shouldEnableDesktopSidebarCollapse()) return;
        if (isInteractiveSidebarTarget(event.target)) return;
        var nextCollapsed = !document.body.classList.contains('sidebar-collapsed');
        persistSidebarCollapsed(nextCollapsed);
        applySidebarCollapsed(nextCollapsed);
        if (nextCollapsed && adminTrigger && adminSubmenu) {
          setAdminSubmenuExpanded(adminTrigger, adminSubmenu, false);
        }
      });
    }

    if (window && window.addEventListener) {
      window.addEventListener('resize', function () {
        applySidebarCollapsed(readStoredSidebarCollapsed());
        if (adminTrigger && adminSubmenu && !isAdminSubmenuAvailable()) {
          setAdminSubmenuExpanded(adminTrigger, adminSubmenu, false);
        }
      });
    }
  }

  function updateUserChip(options) {
    var opts = options || {};
    if (typeof opts.userName === 'string') {
      var desktopName = document.getElementById('userName');
      if (desktopName) desktopName.textContent = opts.userName;
      if (typeof opts.avatarLabel !== 'string') {
        var syncedAvatar = document.getElementById('userAvatar');
        if (syncedAvatar) syncedAvatar.textContent = computeAvatarInitials(opts.userName);
      }
    }
    if (typeof opts.roleLabel === 'string') {
      /* 這也是 FR-020A 的顯式覆寫入口，和掛載時的 opts.roleIndicator 同級：
         設了旗標，之後切語言才不會被任務角色解析蓋回去。 */
      currentRoleIndicatorIsExplicit = true;
      var roleIndicator = document.getElementById('roleIndicator');
      if (roleIndicator) roleIndicator.textContent = opts.roleLabel;
    }
    if (typeof opts.avatarLabel === 'string') {
      var avatar = document.getElementById('userAvatar');
      if (avatar) paintUserAvatar(avatar, null, opts.avatarLabel);
    }
    /* label-suite/label-suite#195: 規格 01-04 §頭像 第 2、5 條要求存檔之後「側欄的
       頭像立刻跟著變」，包含移除之後回到預設頭像。在此之前這個 chip 只放得下文字
       縮寫，所以個人設定頁沒有辦法滿足那兩條。
       規格 07-01 §規格 明寫「使用者名稱與縮寫的呈現以 prototype 為準，不寫進規格」，
       所以這裡放圖不牴觸側欄自己的規格。
       `null` 是「回到縮寫」，字串是圖片；`undefined` 代表這一次不動它。 */
    if (opts.avatarImage !== undefined) {
      var imgHost = document.getElementById('userAvatar');
      if (imgHost) {
        paintUserAvatar(
          imgHost,
          opts.avatarImage,
          typeof opts.avatarLabel === 'string'
            ? opts.avatarLabel
            /* 沒給名字時就讀 chip 上現有的那一個，不另外猜一份來源。 */
            : computeAvatarInitials(opts.userName || currentChipUserName())
        );
      }
    }
  }

  function currentChipUserName() {
    var el = document.getElementById('userName');
    return (el && el.textContent) || '';
  }

  /* 把 chip 畫成圖片或縮寫。圖片用 object-fit 填滿圓形，和個人設定頁的預覽同形。 */
  function paintUserAvatar(host, dataUrl, initials) {
    while (host.firstChild) host.removeChild(host.firstChild);
    if (!dataUrl) {
      host.textContent = initials || '';
      return;
    }
    var img = document.createElement('img');
    img.alt = '';
    img.setAttribute('aria-hidden', 'true');
    img.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:inherit;display:block;';
    img.src = dataUrl;
    host.appendChild(img);
  }

  window.LabelSuiteSharedSidebar = {
    renderSidebar: renderSidebar,
    mountSidebar: mountSidebar,
    setSystemRole: applySystemRole,
    getStoredSystemRole: readStoredSystemRole,
    getStoredLang: readStoredLang,
    setStoredLang: persistLang,
    setStoredActiveTaskType: persistActiveTaskType,
    getStoredActiveTaskType: readStoredActiveTaskType,
    setStoredSidebarCollapsed: persistSidebarCollapsed,
    getStoredSidebarCollapsed: readStoredSidebarCollapsed,
    applySidebarCollapsed: applySidebarCollapsed,
    applyGlobalLanguage: applyGlobalLanguage,
    updateUserChip: updateUserChip,
    registerWorkspaceUnsavedPredicate: registerWorkspaceUnsavedPredicate,
    registerWorkspaceCloseGuard: registerWorkspaceCloseGuard,
    markLoggedIn: markLoggedIn,
    clearLoggedIn: clearLoggedIn,
    isLoggedIn: isLoggedIn,
    redirectIfLoggedIn: redirectIfLoggedIn,
    readStoredAvatar: readStoredAvatar,
    writeStoredAvatar: writeStoredAvatar,
    clearStoredAvatar: clearStoredAvatar,
    isIssueTrackerConfigured: isIssueTrackerConfigured,
    BYPASS_WORDING: BYPASS_WORDING,
    ONE_TIME_LINK_WORDING: ONE_TIME_LINK_WORDING,
  };
})();
