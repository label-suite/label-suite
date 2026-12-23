/* 問題回報（規格 07-05；#1073）
 *
 * sidebar.js 在每一頁載入這支檔案。它負責：
 * - 回報視窗：「新回報」「我的回報」兩個分頁（07-05 §開啟回報視窗、§填寫回報、§送出回報、§查看我的回報）
 * - 錄製：錄製說明、錄製中標示、附上錄製、回放（07-05 §錄製操作）。原型不真的錄製，只計時；
 *   回放是一段固定的示意畫面：資料內容、標記選項，以及標題與錯誤訊息裡的任務名稱、姓名與 Email 是灰色區塊，
 *   表格、工作頁籤與側欄裡的照常看得到（Q8、Q29）
 * - 截圖（07-05 §附上截圖）：貼上、選檔、拖放、放大、同意勾選。圖片只留在這一頁的記憶體，不寫進瀏覽器、也不送出去，
 *   所以重新整理或換頁之後就沒有了（產品會保留，07-05-S69）
 * - 追蹤碼那一行：07-01 Q26 的「追蹤碼：xxx　複製」，加上 07-05 Q19 的「回報問題」
 *
 * 草稿依據：維護者 2026-12-14 核可的畫面草稿元素 1–15（#1073 本文）。畫面文字照 07-05 §畫面文字 的中英文逐字；
 * 那一節沒有列到的字在 TEXT 裡標出來。
 * 送出、議題追蹤與錄製都是模擬資料；回報視窗最下方的深色列是原型狀態切換，用來叫出正常操作走不到的情況。
 *
 * 對外：window.LabelSuiteIssueReport = { open, renderTraceLine, renderReplay, renderShots, sampleShots, text, choiceText, moduleText, statusChip, formatTime, pageText, roleText, langText, MODULE_VALUES }
 */
(function () {
  if (window.LabelSuiteIssueReport) return;

  var DRAFT_KEY = 'labelsuite.issueReport.draft';
  var RECORDING_KEY = 'labelsuite.issueReport.recording';
  /* 這次登入裡送出的回報（模擬）：換頁、重新整理後「我的回報」仍看得到，編號也接著往下編。登出時由 sidebar.js 清掉。 */
  var SUBMITTED_KEY = 'labelsuite.issueReport.submitted';
  var MAX_RECORDING_SECONDS = 300; // 規格 07-05 Q4：最長 5 分鐘
  var SUMMARY_MAX = 80;
  var TEXT_MAX = 2000;
  var OTHER_TRACES_MAX = 5;
  /* 規格只說「符合追蹤碼的格式」；原型的追蹤碼一律是 8 位十六進位（與 07-01 S74 的 9c1d7e2a 同形）。 */
  var TRACE_PATTERN = /^[0-9a-f]{8}$/i;

  /* 類別、影響程度：[名稱, 說明]，兩種語言。 */
  var CATEGORIES = [
    { value: 'bug', zh: ['系統錯誤', '出現錯誤訊息、操作沒有反應、結果和預期不同'],
      en: ['System Error', 'An error message, no response, or an unexpected result'] },
    { value: 'ui', zh: ['畫面顯示問題', '版面跑掉、文字被切掉、顏色或字看不清楚'],
      en: ['Display Issue', 'Broken layout, cut-off text, or colors and text that are hard to read'] },
    { value: 'enhancement', zh: ['功能建議', '希望新增或調整某個功能'],
      en: ['Feature Suggestion', "A feature you'd like added or changed"] },
    { value: 'question', zh: ['使用問題', '不知道怎麼操作、找不到某個功能'],
      en: ['Usage Question', "Not sure how to do something, or can't find a feature"] }
  ];
  /* 模組（07-05 §填寫回報 的表、Q28）：名稱與說明照規格的兩種語言。 */
  var MODULES = [
    { value: 'account', zh: ['帳號與登入', '登入、註冊、忘記密碼、設定密碼，以及個人設定'],
      en: ['Account & Sign-in', 'Signing in, registering, resetting or setting a password, and your profile settings'] },
    { value: 'dashboard', zh: ['儀表板', '登入後的首頁，以及上面的統計與任務'],
      en: ['Dashboard', 'The home page after you sign in, with its figures and tasks'] },
    { value: 'task-management', zh: ['任務管理', '任務列表、新增任務，以及任務詳情裡的設定、成員、試標與匯出'],
      en: ['Task Management', 'The task list, creating a task, and task details such as settings, members, dry runs and export'] },
    { value: 'annotation', zh: ['標記作業', '標記清單與標記工作區，包含審核與仲裁'],
      en: ['Annotation', 'The annotation list and workspace, including review and arbitration'] },
    { value: 'dataset', zh: ['資料集分析', '資料集分析的列表、統計總覽與品質監控'],
      en: ['Dataset Analysis', 'The dataset analysis list, statistics overview and quality monitoring'] },
    { value: 'admin', zh: ['系統管理', '使用者管理、角色設定與回報管理'],
      en: ['System Administration', 'User management, role settings and report management'] },
    { value: 'other', zh: ['其他', '你不確定是哪一個，或不屬於以上任何一個'],
      en: ['Other', "You're not sure, or it's none of the above"] }
  ];
  function langKey() { return document.documentElement.lang === 'en' ? 'en' : 'zh'; }
  /* 選項的名稱（which 為 1 時是說明）。看的人用哪一種介面語言，就顯示那一種。 */
  function textOf(list, value, which) {
    var hit = list.filter(function (item) { return item.value === value; })[0];
    return hit ? hit[langKey()][which || 0] : '';
  }
  /* 不帶 value 是欄位名稱；帶了是那個模組的名稱。 */
  function moduleText(value) {
    return value ? textOf(MODULES, value) : langKey() === 'en' ? 'Module' : '模組';
  }
  /* 頁籤全部關掉、一個都不剩（07-05 Q33）：頁籤列存著空的清單。還沒有那個鍵的是剛進來、頁籤列還沒掛上。 */
  function hasNoOpenTabs() {
    var tabState = readJSON('labelsuite.workspaceTabs');
    return !!(tabState && Array.isArray(tabState.tabs) && !tabState.tabs.length);
  }
  /* 背後那一頁屬於哪個模組，看網址，不看畫面是不是無權限、找不到或載入失敗。原型的資料夾就是模組。
     沒有開啟的頁籤時是例外：不看網址，選「其他」。 */
  function moduleOfPage() {
    if (hasNoOpenTabs()) return 'other';
    var folder = (window.location.pathname.match(/\/pages\/([^/]+)\//) || [])[1];
    return MODULES.some(function (item) { return item.value === folder; }) ? folder : 'other';
  }

  /* 「頁面」用工作頁籤的名稱（07-05 Q33；名稱照 07-02 §頁籤的標題）；鍵是檔名，`none` 是沒有開啟的頁籤。 */
  var PAGES = {
    none: ['沒有開啟的頁籤', 'No open tabs'],
    dashboard: ['儀表板', 'Dashboard'],
    profile: ['個人設定', 'Profile'],
    'task-list': ['任務列表', 'Task List'],
    'task-new': ['新增任務', 'New Task'],
    'task-detail': ['任務詳情', 'Task Detail'],
    'annotation-list': ['標記清單', 'Annotation List'],
    'annotation-workspace': ['標記工作區', 'Annotation Workspace'],
    'dataset-analysis-list': ['資料集分析列表', 'Dataset Analysis List'],
    'dataset-analysis-detail': ['資料集分析詳情', 'Dataset Analysis Detail'],
    'user-management': ['使用者管理', 'User Management'],
    'role-settings': ['角色設定', 'Role Settings'],
    'report-management': ['回報管理', 'Report Management']
  };
  function pageText(key) { return PAGES[key] ? PAGES[key][langKey() === 'en' ? 1 : 0] : key; }

  var IMPACTS = [
    { value: 'blocked', zh: ['無法繼續工作', '卡住了，沒有其他方法完成這件事'],
      en: ["Can't Continue", "You're stuck, with no other way to get this done"] },
    { value: 'workaround', zh: ['可以繞過', '換個方式還是做得到'],
      en: ['Workaround Available', 'You can still do it another way'] },
    { value: 'minor', zh: ['小問題', '不影響工作'],
      en: ['Minor Issue', "It doesn't affect your work"] }
  ];
  var STATUSES = [
    { value: 'pending', zh: ['等待送出'], en: ['Pending'] },
    { value: 'sent', zh: ['已送出'], en: ['Sent'] },
    { value: 'resolved', zh: ['已解決'], en: ['Resolved'] },
    { value: 'wontfix', zh: ['不處理'], en: ["Won't Fix"] }
  ];
  var CHOICES = { category: CATEGORIES, impact: IMPACTS, status: STATUSES, module: MODULES };
  function choiceText(kind, value) { return textOf(CHOICES[kind], value); }

  /* 畫面文字：[中文, 英文]。上半照 07-05 §畫面文字 逐字；追蹤碼那一行照 07-01 Q26，通用錯誤的英文照 03-03 S440。
     下半是那一節沒有定字的：中文沿用 #1073 核可的草稿，英文是這支原型補的。 */
  var TEXT = {
    newReport: ['新回報', 'New Report'],
    myReports: ['我的回報', 'My Reports'],
    viewMine: ['查看我的回報', 'View My Reports'],
    submit: ['送出', 'Submit'],
    submitting: ['送出中…', 'Submitting…'],
    cancel: ['取消', 'Cancel'],
    close: ['關閉', 'Close'],
    backToList: ['返回清單', 'Back to List'],
    entry: ['回報問題', 'Report a Problem'],
    category: ['類別', 'Category'],
    impact: ['影響程度', 'Impact'],
    summary: ['摘要', 'Summary'],
    description: ['問題描述', 'Description'],
    expected: ['預期與實際', 'Expected and Actual'],
    traces: ['追蹤碼', 'Trace IDs'],
    otherTraces: ['其他追蹤碼', 'Other Trace IDs'],
    info: ['會一起送出的資訊', 'Information Sent with the Report'],
    role: ['角色', 'Role'],
    page: ['頁面', 'Page'],
    language: ['介面語言', 'Language'],
    device: ['瀏覽器與畫面大小', 'Browser and Screen Size'],
    reportedAt: ['回報時間', 'Reported At'],
    noErrors: ['這次登入後沒有錯誤紀錄', 'No errors with trace IDs since you signed in'],
    errSelect: ['請選擇一項', 'Please select an option'],
    errFill: ['請填寫這一欄', 'Please fill in this field'],
    errTraceFormat: ['追蹤碼格式不正確：{value}', 'Invalid trace ID: {value}'],
    errTraceMax: ['最多 5 個追蹤碼', 'Up to 5 trace IDs'],
    received: ['已收到回報', 'Report received'],
    receivedNext: ['之後可以在『我的回報』查看處理狀態', 'You can check its status in "My Reports" later'],
    rateLimit: ['回報太頻繁，請稍後再試。', 'Too many reports. Please try again later.'],
    reportId: ['回報編號', 'Report ID'],
    status: ['狀態', 'Status'],
    noReports: ['你還沒有回報過問題', "You haven't reported any problems yet"],
    stale: ['狀態暫時無法更新', "Status can't be updated right now"],
    loading: ['載入中', 'Loading'],
    retry: ['重試', 'Retry'],
    recordSteps: ['錄製操作', 'Record Steps'],
    startRecording: ['開始錄製', 'Start Recording'],
    recording: ['錄製中', 'Recording'],
    stop: ['停止', 'Stop'],
    replay: ['回放', 'Replay'],
    recordAgain: ['重新錄製', 'Record Again'],
    removeRecording: ['移除錄製', 'Remove Recording'],
    recordExplain: ['接下來的操作會被錄下來，最長 5 分鐘。任務資料的內容與你輸入的文字不會被錄。畫面上的任務名稱、姓名與電子郵件可能會被錄下。',
      "Your next steps will be recorded for up to 5 minutes. Task data and anything you type won't be recorded. Task names, people's names and email addresses on the screen may be recorded."],
    recordLimit: ['錄製已達 5 分鐘上限，已自動停止', 'Recording stopped automatically at the 5-minute limit'],
    recordFirstStop: ['錄製中，按停止後才能送出', 'Recording in progress. Stop it before submitting'],
    recordingExpired: ['錄製已超過保存期限', 'This recording is past its retention period'],
    recordingDeleted: ['錄製已刪除', 'This recording was deleted'],
    recordingFailed: ['錄製載入失敗', "Couldn't load the recording"],
    shotHelp: ['附上畫面的截圖（選填）。可以貼上、拖放或選擇圖片；PNG、JPEG、WebP，每張不超過 5 MB，最多 5 張。',
      'Attach screenshots (optional). Paste, drop or choose images. PNG, JPEG or WebP, up to 5 MB each, 5 at most.'],
    chooseImages: ['選擇圖片', 'Choose Images'],
    remove: ['移除', 'Remove'],
    consent: ['我同意提供這些截圖，供系統管理員處理這筆回報', 'I agree to provide these screenshots so system administrators can handle this report'],
    errConsent: ['請先同意提供截圖，或移除截圖', 'Please agree to provide the screenshots, or remove them'],
    errShotType: ['{value}：只支援 PNG、JPEG、WebP', '{value}: only PNG, JPEG and WebP are supported'],
    errShotSize: ['{value}：超過 5 MB 上限', '{value}: over the 5 MB limit'],
    pastedImage: ['貼上的圖片', 'Pasted image'],
    errShotMax: ['最多 5 張截圖', 'Up to 5 screenshots'],
    errNoImage: ['剪貼簿裡沒有圖片', 'There is no image on the clipboard'],
    shotsExpired: ['截圖已超過保存期限', 'These screenshots are past their retention period'],
    shotsDeleted: ['截圖已刪除', 'These screenshots were deleted'],
    shotsFailed: ['截圖載入失敗', "Couldn't load the screenshots"],
    traceLabel: ['追蹤碼：', 'Trace ID: '],
    copy: ['複製', 'Copy'],
    copied: ['已複製', 'Copied'],
    copyTrace: ['複製追蹤碼', 'Copy trace ID'],
    noResponse: ['平台暫時沒有回應，請稍後再試。', 'The platform is not responding. Please try again later.'],

    summaryExample: ['一句話說明問題，例如：匯出按鈕按了沒有反應', 'Describe the problem in one sentence, e.g. nothing happens when I click Export'],
    optional: ['（選填）', ' (optional)'],
    otherTracesHint: ['（選填，最多 5 個，以逗號或換行分開）', ' (optional, up to 5, separated by commas or line breaks)'],
    tracesHint: ['勾選和這個問題有關的', 'Select the ones related to this problem'],
    recordHint: ['錄一段操作，讓處理的人看到問題怎麼發生（選填）', 'Record your steps to show how the problem happens (optional)'],
    recordingAttached: ['已附上錄製', 'Recording attached'],
    recordingLabel: ['錄製', 'Recording'],
    shotsLabel: ['截圖', 'Screenshots'],
    enlarge: ['放大 {value}', 'Enlarge {value}'],
    removeShot: ['移除 {value}', 'Remove {value}'],
    play: ['播放', 'Play'],
    pause: ['暫停', 'Pause'],
    replayProgress: ['回放進度', 'Replay progress'],
    onSubmit: ['送出時記錄', 'Recorded when you submit'],
    otherBrowser: ['其他瀏覽器', 'Other browser'],
    memberRole: ['平台成員', 'Platform Member'],
    adminRole: ['系統管理員', 'System Admin'],
    annotator: ['標記員', 'Annotator'],
    reviewer: ['審核員', 'Reviewer'],
    projectLeader: ['專案負責人', 'Project leader'],
    onThisTask: ['；這個任務的{value}', '; {value} on this task']
  };
  function text(key, value) {
    return TEXT[key][langKey() === 'en' ? 1 : 0].replace('{value}', function () { return value; });
  }

  /* 時間一律 YYYY-MM-DD HH:mm（design/system/brand.md）。 */
  function formatTime(date) {
    function two(n) { return String(n).padStart(2, '0'); }
    return date.getFullYear() + '-' + two(date.getMonth() + 1) + '-' + two(date.getDate()) + ' ' + two(date.getHours()) + ':' + two(date.getMinutes());
  }

  /* 原型狀態：正常操作走不到的情況（07-05 §卡控機制、§邊界情況）。 */
  var PROTO_STATES = [
    { key: 'normal', label: '正常' },
    { key: 'rate-limit', label: '回報太頻繁' },
    { key: 'offline', label: '送出時斷線' },
    { key: 'server-error', label: '送出時平台沒有回應' },
    { key: 'tracker-down', label: '議題追蹤沒有回應' },
    { key: 'stale', label: '狀態暫時無法更新' },
    { key: 'mine-loading', label: '我的回報載入中' },
    { key: 'mine-error', label: '讀不到我的回報' },
    { key: 'media-error', label: '錄製與截圖載入失敗' },
    { key: 'no-reports', label: '沒有回報紀錄' },
    { key: 'no-errors', label: '這次登入後沒有錯誤' }
  ];

  /* 這次登入後帶追蹤碼的錯誤（模擬；07-05 Q9 最多列 10 筆）。 */
  var RECENT_ERRORS = [
    { time: '2026-12-14 14:02', page: 'task-detail', trace: '9c1d7e2a' },
    { time: '2026-12-14 13:58', page: 'task-detail', trace: '4b07f1c3' },
    { time: '2026-12-14 13:40', page: 'task-list', trace: 'e81a20d9' }
  ];

  /* 我的回報（模擬；四種狀態各一筆，草稿元素 14、15）。page、role、lang 存代號，照看的人的介面語言顯示；
     錄製過期的那一筆，送出已超過 90 天（Q30）。 */
  var myReports = [
    {
      id: 'R-0042', status: 'pending', summary: '匯出按鈕按了沒有反應', category: 'bug', module: 'task-management', impact: 'workaround',
      description: '任務已完成，在任務詳情按「匯出 JSON」後畫面沒有任何變化，也沒有下載檔案。',
      expected: '', traces: ['9c1d7e2a'], page: 'task-detail', role: { system: 'memberRole', task: 'projectLeader' }, lang: 'zh', device: 'Chrome · 1440 × 900', time: '2026-12-14 14:05',
      recording: { state: 'attached', seconds: 42 }, shots: { state: 'attached', samples: 2 }
    },
    {
      id: 'R-0037', status: 'sent', summary: '深色模式下標籤看不清楚', category: 'ui', module: 'other', impact: 'minor',
      description: '切到深色模式後，任務列表的標籤文字和底色太接近。', expected: '',
      traces: [], page: 'task-list', role: { system: 'memberRole' }, lang: 'zh', device: 'Safari · 1280 × 800', time: '2026-12-12 10:21',
      recording: { state: 'deleted' }, shots: { state: 'deleted' }
    },
    {
      id: 'R-0021', status: 'resolved', summary: '試標結果載入很久', category: 'bug', module: 'task-management', impact: 'workaround',
      description: '打開試標結果要等超過 30 秒，重新整理後才出現。', expected: '',
      traces: ['a3f9c210'], page: 'task-detail', role: { system: 'memberRole', task: 'annotator' }, lang: 'zh', device: 'Chrome · 1920 × 1080', time: '2026-09-03 16:40',
      recording: { state: 'expired' }, shots: { state: 'expired' }
    },
    {
      id: 'R-0009', status: 'wontfix', summary: '希望可以匯出成 Excel', category: 'enhancement', module: 'dataset', impact: 'minor',
      description: '目前只能匯出 JSON 與 CSV，希望多一個 Excel。', expected: '',
      traces: [], page: 'dataset-analysis-detail', role: { system: 'memberRole', task: 'projectLeader' }, lang: 'en', device: 'Edge · 1536 × 864', time: '2026-08-28 09:12',
      recording: { state: 'none' }, shots: { state: 'none' }
    }
  ];
  var FIRST_NEW_REPORT_NUMBER = 44;
  (readJSON(SUBMITTED_KEY) || []).slice().reverse().forEach(function (r) { myReports.unshift(r); });

  var state = {
    tab: 'new',
    view: 'form', // form | success
    lastSubmittedId: null,
    mineView: 'list', // list | detail
    mineDetailId: null,
    mineScroll: 0,
    proto: 'normal',
    banner: null, // { kind, key, trace? }；key 是 TEXT 的鍵
    errors: {}, // 欄位 → [TEXT 的鍵, 代入的值]
    retried: {}, // 原型狀態「錄製與截圖載入失敗」時按過「重試」的：recording、shots
    submitting: false,
    replayOpen: false,
    trigger: null
  };

  // ── 小工具 ────────────────────────────────────────────────
  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var val = attrs[key];
        if (val === null || val === undefined || val === false) return;
        if (key === 'className') el.className = val;
        else if (key === 'text') el.textContent = val;
        else if (key.indexOf('on') === 0 && typeof val === 'function') el.addEventListener(key.slice(2), val);
        else el.setAttribute(key, val === true ? '' : val);
      });
    }
    (children || []).forEach(function (child) {
      if (child === null || child === undefined || child === false) return;
      el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return el;
  }

  /* 圖示：Lucide 的路徑，固定字串，不含使用者資料。 */
  var ICONS = {
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    alert: '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
    record: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3" fill="currentColor"/>',
    play: '<polygon points="6 3 20 12 6 21 6 3"/>',
    pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    down: '<path d="m6 9 6 6 6-6"/>'
  };
  function icon(name) {
    var span = document.createElement('span');
    span.style.display = 'contents';
    span.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>';
    return span.firstChild;
  }

  function fmt(seconds) {
    var s = Math.max(0, Math.floor(seconds));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function readJSON(key) {
    try { return JSON.parse(window.sessionStorage.getItem(key) || 'null'); } catch (e) { return null; }
  }
  function writeJSON(key, value) {
    try {
      if (value === null) window.sessionStorage.removeItem(key);
      else window.sessionStorage.setItem(key, JSON.stringify(value));
    } catch (e) { /* 原型：忽略儲存錯誤 */ }
  }

  function emptyDraft() {
    return {
      category: 'bug', module: '', impact: '', summary: '', description: '', expected: '', otherTraces: '',
      checked: RECENT_ERRORS.map(function (e) { return e.trace; }), extraErrors: [], recordingSeconds: null
    };
  }
  /* 07-05 §開啟回報視窗 第 3 條：關閉後已填的內容保留到下一次打開。錄製中換頁、重新整理也要接得上，所以存在 sessionStorage。 */
  var draft = readJSON(DRAFT_KEY) || emptyDraft();
  function saveDraft() { writeJSON(DRAFT_KEY, draft); }

  /* 什麼都沒填、沒選，也沒改過模組：每次打開都依當下那一頁重新預選模組。
     從追蹤碼那一行打開時系統勾好的追蹤碼不算。 */
  function isBlankDraft() {
    return draft.category === 'bug' && !draft.moduleTouched && !draft.tracesTouched && !draft.impact &&
      !(draft.summary + draft.description + draft.expected + draft.otherTraces).trim() &&
      draft.recordingSeconds === null && !shots.length;
  }

  // ── 截圖（07-05 §附上截圖、Q26、Q27） ─────────────────────────
  var SHOT_MAX_BYTES = 5 * 1024 * 1024;
  var SHOTS_MAX = 5;
  var shots = []; // { name, url }，依加入的順序
  draft.consent = false; // 圖片不跨頁，同意也就重新開始
  var shotErrors = []; // [TEXT 的鍵, 檔名]

  /* 示範用的假畫面，畫在這一頁裡；顏色取目前主題的 token。 */
  function sampleShots(count) {
    var css = window.getComputedStyle(document.documentElement);
    function color(name) { return css.getPropertyValue(name).trim(); }
    return Array.from({ length: count }, function (_, i) {
      var canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 400;
      var ctx = canvas.getContext('2d');
      function box(name, x, y, w, height) { ctx.fillStyle = color(name); ctx.fillRect(x, y, w, height); }
      box('--color-surface', 0, 0, 640, 400);
      box('--color-white', 0, 0, 140, 400);
      box('--color-primary', 16, 20, 32, 32);
      for (var row = 0; row < 5; row += 1) box('--color-border', 16, 80 + row * 36, 100, 12);
      box('--color-white', 164, 24, 452, 352);
      for (var line = 0; line < 6; line += 1) box(line === i ? '--color-error' : '--color-border', 188, 60 + line * 44, line % 2 ? 300 : 400, 14);
      box('--color-cta', 500, 330, 92, 28);
      return { name: (langKey() === 'en' ? 'Sample screen ' : '示範畫面 ') + (i + 1) + '.png', url: canvas.toDataURL('image/png') };
    });
  }

  /* 截圖有變動時重畫表單：捲動位置不動，正在打字的欄位留著焦點與游標。 */
  function redrawForm() {
    var at = bodyEl.scrollTop;
    var field = document.activeElement.id && bodyEl.contains(document.activeElement) ? document.activeElement : null;
    var caret = field && /textarea|text/.test(field.type) ? field.selectionStart : null;
    render();
    var again = field && document.getElementById(field.id);
    if (again) again.focus({ preventScroll: true });
    if (again && caret !== null) again.setSelectionRange(caret, caret);
    bodyEl.scrollTop = at;
  }

  /* 看檔案開頭的位元組，不看副檔名。 */
  function isSupportedImage(bytes) {
    function has(at, signature) { return signature.every(function (value, i) { return bytes[at + i] === value; }); }
    return has(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) || has(0, [0xff, 0xd8, 0xff]) ||
      (has(0, [0x52, 0x49, 0x46, 0x46]) && has(8, [0x57, 0x45, 0x42, 0x50]));
  }

  /* 不合格的只擋那一張；合格的依順序收到第 5 張。加入之後同意要重新勾選（Q27）。 */
  function addShots(files, pastedName) {
    return Promise.all(files.map(function (file) {
      return file.slice(0, 12).arrayBuffer().then(function (buffer) { return new Uint8Array(buffer); });
    })).then(function (heads) {
      var added = false;
      shotErrors = [];
      files.forEach(function (file, i) {
        var name = pastedName || file.name;
        if (!isSupportedImage(heads[i])) shotErrors.push(['errShotType', name]);
        else if (file.size > SHOT_MAX_BYTES) shotErrors.push(['errShotSize', name]);
        else if (shots.length >= SHOTS_MAX) {
          if (!shotErrors.some(function (error) { return error[0] === 'errShotMax'; })) shotErrors.push(['errShotMax']);
        } else {
          shots.push({ name: name, url: URL.createObjectURL(file) });
          added = true;
        }
      });
      if (added) draft.consent = false;
      saveDraft();
      redrawForm();
    });
  }

  function removeShot(index) {
    URL.revokeObjectURL(shots[index].url);
    shots.splice(index, 1);
    shotErrors = [];
    if (!shots.length) {
      draft.consent = false;
      delete state.errors.consent;
    }
    saveDraft();
    redrawForm();
    var buttons = bodyEl.querySelectorAll('[data-testid="screenshot-remove"]');
    (buttons[Math.min(index, buttons.length - 1)] || bodyEl.querySelector('[data-testid="screenshot-choose"]')).focus();
  }

  /* 貼上時看剪貼簿裡有什麼：有文字、焦點又在文字欄位就照常貼上文字；其他情況有圖片就加入，沒有就說明。 */
  function handlePaste(event) {
    if (!overlay || !overlay.classList.contains('show') || state.tab !== 'new' || state.view !== 'form' || state.submitting) return;
    if (dialog.querySelector('.ir-zoom') || document.getElementById('issueRecordExplain')) return;
    var clipboard = event.clipboardData;
    var files = Array.prototype.filter.call(clipboard.items, function (item) { return item.kind === 'file'; })
      .map(function (item) { return item.getAsFile(); });
    var inTextField = !!event.target.closest && !!event.target.closest('textarea, input[type="text"]');
    if (inTextField && (clipboard.getData('text/plain') || !files.length)) return;
    event.preventDefault();
    if (files.length) { addShots(files, text('pastedImage')); return; }
    shotErrors = [['errNoImage']];
    redrawForm();
  }

  /* 縮圖清單：回報視窗與回報管理的詳情共用。點一張就在 host（視窗或面板）裡放大。 */
  function renderShots(items, host, onRemove) {
    var list = h('ul', { className: 'ir-shots', 'aria-label': text('shotsLabel') });
    items.forEach(function (shot, index) {
      var open = h('button', { type: 'button', className: 'ir-shot-open', 'aria-label': text('enlarge', shot.name), 'data-testid': 'screenshot-open', onclick: function () { zoomShot(shot, host, open); } }, [
        h('img', { src: shot.url, alt: '' })
      ]);
      list.appendChild(h('li', { className: 'ir-shot' }, [
        open,
        h('span', { className: 'ir-shot-name', title: shot.name, text: shot.name }),
        onRemove ? h('button', { type: 'button', className: 'ir-link-btn', 'aria-label': text('removeShot', shot.name), 'data-testid': 'screenshot-remove', text: text('remove'), onclick: function () { onRemove(index); } }) : null
      ]));
    });
    return list;
  }

  function zoomShot(shot, host, trigger) {
    var zoom = h('div', { className: 'ir-zoom', role: 'dialog', 'aria-modal': 'true', 'aria-label': shot.name, 'data-testid': 'screenshot-zoom' });
    function dismiss() {
      zoom.remove();
      if (document.contains(trigger)) trigger.focus();
    }
    var closeBtn = h('button', { type: 'button', className: 'ir-btn ir-btn-ghost ir-btn-sm', text: text('close'), onclick: dismiss });
    /* 裡面只有一顆按鈕，Tab 留在原地；Esc 只關這一層。 */
    zoom.addEventListener('keydown', function (event) {
      if (event.key === 'Tab') event.preventDefault();
      if (event.key === 'Escape') { event.preventDefault(); dismiss(); }
      event.stopPropagation();
    });
    zoom.appendChild(h('div', { className: 'ir-zoom-head' }, [h('span', { className: 'ir-shot-name', text: shot.name }), closeBtn]));
    zoom.appendChild(h('div', { className: 'ir-zoom-image' }, [h('img', { src: shot.url, alt: shot.name })]));
    host.appendChild(zoom);
    closeBtn.focus();
  }

  function renderShotBox() {
    var input = h('input', { type: 'file', className: 'ir-file-input', accept: 'image/png,image/jpeg,image/webp', multiple: true, tabindex: '-1', 'aria-hidden': 'true', 'data-testid': 'screenshot-file' });
    input.addEventListener('change', function () { addShots(Array.prototype.slice.call(input.files)); });
    var box = h('div', { className: 'ir-box ir-shot-box', 'data-testid': 'screenshot-box' }, [
      h('div', { className: 'ir-box-head' }, [
        h('p', { className: 'ir-box-desc', text: text('shotHelp') }),
        h('button', { type: 'button', className: 'ir-btn ir-btn-ghost ir-btn-sm', 'data-fk': 'choose-shots', 'data-testid': 'screenshot-choose', text: text('chooseImages'), onclick: function () { input.click(); } }),
        input
      ])
    ]);
    ['dragenter', 'dragover'].forEach(function (type) { box.addEventListener(type, function () { box.classList.add('is-dragover'); }); });
    ['dragleave', 'drop'].forEach(function (type) { box.addEventListener(type, function () { box.classList.remove('is-dragover'); }); });
    box.addEventListener('drop', function (event) { addShots(Array.prototype.slice.call(event.dataTransfer.files)); });
    if (shots.length) box.appendChild(renderShots(shots, dialog, removeShot));
    if (shotErrors.length) {
      box.appendChild(h('div', { role: 'alert', 'data-testid': 'screenshot-errors' }, shotErrors.map(function (error) { return h('p', { className: 'ir-error-text', text: text(error[0], error[1]) }); })));
    }
    if (shots.length) {
      var consent = h('input', { type: 'checkbox', id: 'ir-consent', 'data-fk': 'consent', 'aria-required': 'true', 'aria-invalid': state.errors.consent ? 'true' : null, 'aria-describedby': state.errors.consent ? 'irErr-consent' : null });
      consent.checked = draft.consent;
      consent.addEventListener('change', function () {
        draft.consent = consent.checked;
        delete state.errors.consent;
        saveDraft();
        redrawForm();
      });
      box.appendChild(h('div', { className: 'ir-consent', 'data-field': 'consent' }, [
        h('label', { for: 'ir-consent' }, [consent, h('span', { text: text('consent') })]),
        fieldError('consent')
      ]));
    }
    return box;
  }

  /* 最近 10 筆；從追蹤碼那一行打開、而那一筆不在裡面時，另外多列那一筆（Q34）。 */
  function recentErrors() {
    if (state.proto === 'no-errors') return [];
    return draft.extraErrors.concat(RECENT_ERRORS.slice(0, 10));
  }

  /* 07-05 §填寫回報、Q33：回報視窗背後那一頁，代號見 PAGES。 */
  function currentPage() {
    return hasNoOpenTabs() ? 'none' : (window.location.pathname.match(/([^/]+?)(\.html)?$/) || [])[1];
  }
  /* 07-05 §填寫回報：停在某個任務的頁面時，另外附上在這個任務的任務角色。 */
  function currentRole() {
    var sidebar = window.LabelSuiteSharedSidebar;
    var isAdmin = sidebar && sidebar.getStoredSystemRole && sidebar.getStoredSystemRole() === 'super_admin';
    var page = currentPage();
    var shown = ((document.getElementById('roleIndicator') || {}).textContent || '').toLowerCase();
    var task = null;
    if (page === 'dataset-analysis-detail') {
      task = 'projectLeader'; /* 只有這個任務的專案負責人進得來（05-02 §使用角色）；這一頁的側欄不寫任務角色 */
    } else if (page === 'task-detail' || page === 'annotation-workspace') {
      task = ['annotator', 'reviewer', 'projectLeader'].filter(function (key) {
        return TEXT[key].some(function (name) { return name.toLowerCase() === shown; });
      })[0];
    }
    return { system: isAdmin ? 'adminRole' : 'memberRole', task: task };
  }
  function roleText(role) { return text(role.system) + (role.task ? text('onThisTask', text(role.task)) : ''); }
  function langText(lang) { return lang === 'en' ? 'English' : '繁體中文'; }
  function browserText() {
    var ua = navigator.userAgent;
    var name = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : text('otherBrowser');
    return name + ' · ' + window.innerWidth + ' × ' + window.innerHeight;
  }

  // ── 追蹤碼那一行（07-01 Q26、07-05 Q19） ─────────────────────
  /* 回傳一個 <p>：「追蹤碼：xxx　複製 | 回報問題」。withReport 為 false 時沒有「回報問題」（回報視窗裡面那一行）。
     沒有設定議題追蹤時也沒有「回報問題」（07-05 Q23）。 */
  function renderTraceLine(traceId, options) {
    var opts = options || {};
    var code = h('span', { className: 'ir-trace-code', text: traceId });
    var copyBtn = h('button', { type: 'button', className: 'ir-link-btn', 'data-ir-text': 'copy', 'data-ir-label': 'copyTrace' });
    copyBtn.addEventListener('click', function () {
      function selectCode() {
        var range = document.createRange();
        range.selectNodeContents(code);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
      function setCopyText(key) {
        copyBtn.setAttribute('data-ir-text', key);
        copyBtn.textContent = text(key);
      }
      function done() {
        setCopyText('copied');
        window.setTimeout(function () { setCopyText('copy'); }, 2000);
      }
      /* 07-01 §邊界情況：瀏覽器不允許寫入剪貼簿 → 改為選取追蹤碼文字，按鈕字不變。 */
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(traceId).then(done, selectCode);
      } else {
        selectCode();
      }
    });
    var children = [h('span', { 'data-ir-text': 'traceLabel' }), code, copyBtn];
    var trackerOn = !window.LabelSuiteSharedSidebar || !window.LabelSuiteSharedSidebar.isIssueTrackerConfigured ||
      window.LabelSuiteSharedSidebar.isIssueTrackerConfigured();
    if (opts.withReport !== false && trackerOn) {
      children.push(h('span', { className: 'ir-trace-sep', 'aria-hidden': 'true', text: '|' }));
      children.push(h('button', {
        type: 'button', className: 'ir-link-btn', 'data-testid': 'trace-line-report', 'data-ir-text': 'entry',
        onclick: function (event) { open({ traceId: traceId, trigger: event.currentTarget }); }
      }));
    }
    var line = h('p', { className: 'ir-trace-line' }, children);
    paintTexts(line);
    return line;
  }
  /* 追蹤碼那一行在別的頁面裡，語言換了要自己換字。 */
  function paintTexts(root) {
    root.querySelectorAll('[data-ir-text]').forEach(function (el) { el.textContent = text(el.getAttribute('data-ir-text')); });
    root.querySelectorAll('[data-ir-label]').forEach(function (el) { el.setAttribute('aria-label', text(el.getAttribute('data-ir-label'))); });
  }

  // ── 回放（07-05 §錄製操作 第 4 條、Q8、Q29；06-03 §回放錄製） ────────
  /* 示意畫面的字，用錄製當時的介面語言。人名、信箱與任務名稱都是編的。 */
  var REPLAY_TEXT = {
    zh: { task: '情緒分類', people: [['王小明', 'ming@example.com'], ['林小華', 'hua@example.com']], detail: '詳情', annotate: '標記',
      notifications: '通知', invited: '加入任務', members: '任務詳情 · ', name: '姓名', email: '電子郵件', add: '新增成員',
      error: ['無法把 ', '（', '）加入 ', '，請稍後再試。'], workspace: '標記工作區 · ', item: ' · 第 12 筆', submit: '送出標記' },
    en: { task: 'Sentiment', people: [['Ming Wang', 'ming@example.com'], ['Hua Lin', 'hua@example.com']], detail: 'Detail', annotate: 'Annotate',
      notifications: 'Notifications', invited: 'Added to a task', members: 'Task Detail · ', name: 'Name', email: 'Email', add: 'Add Member',
      error: ["Couldn't add ", ' (', ') to ', '. Please try again later.'], workspace: 'Annotation Workspace · ', item: ' · Item 12', submit: 'Submit' }
  };
  /* 固定的示意畫面，前半是任務詳情，後半是標記工作區。灰色區塊是空的元素：遮掉的字不在錄製裡，不是蓋住。
     - 標題與錯誤訊息裡的任務名稱、姓名與 Email 是灰色區塊；工作頁籤、側欄與表格裡的照常看得到
     - 題目、標記選項（文字、選了哪一個）與輸入框是灰色區塊；點在選項上的時候沒有游標
     可以播放、暫停、拖動進度。 */
  function renderReplay(durationSeconds, lang) {
    var duration = Math.max(1, durationSeconds || 1);
    var position = 0;
    var timer = null;
    var words = REPLAY_TEXT[lang || langKey()];
    var person = words.people[0];
    function mask(width) { return h('span', { className: 'ir-mask-inline', style: 'width: ' + width + 'em' }); }
    function bar(width) { return h('span', { className: 'ir-mask', style: 'width: ' + width + '%' }); }
    var cursor = h('span', { className: 'ir-replay-cursor' });
    var firstName = h('td', { text: person[0] });
    var addBtn = h('span', { className: 'ir-replay-btn', text: words.add });
    var submitBtn = h('span', { className: 'ir-replay-btn', text: words.submit });
    var detailScene = h('div', { className: 'ir-replay-page', 'data-scene': 'detail' }, [
      h('p', { className: 'ir-replay-title' }, [words.members, mask(5)]),
      h('p', { className: 'ir-replay-error' }, [words.error[0], mask(3), words.error[1], mask(8), words.error[2], mask(4), words.error[3]]),
      h('table', { className: 'ir-replay-table' }, [
        h('tr', null, [h('th', { text: words.name }), h('th', { text: words.email })]),
        h('tr', null, [firstName, h('td', { text: person[1] })]),
        h('tr', null, words.people[1].map(function (value) { return h('td', { text: value }); }))
      ]),
      h('div', { className: 'ir-replay-submit' }, [addBtn])
    ]);
    var workspaceScene = h('div', { className: 'ir-replay-page', 'data-scene': 'workspace' }, [
      h('p', { className: 'ir-replay-title' }, [words.workspace, mask(5), words.item]),
      bar(92), bar(78), bar(60),
      h('div', { className: 'ir-replay-options' }, [h('span', { className: 'ir-mask' }), h('span', { className: 'ir-mask' }), h('span', { className: 'ir-mask' })]),
      h('span', { className: 'ir-mask ir-mask-box' }),
      h('div', { className: 'ir-replay-submit' }, [submitBtn])
    ]);
    var tabs = [words.detail, words.annotate].map(function (kind) { return h('span', { text: kind + ' ' + words.task }); });
    var screen = h('div', { className: 'ir-replay-screen', 'aria-hidden': 'true' }, [
      h('div', { className: 'ir-replay-side' }, [
        h('strong', { text: words.notifications }), h('span', { text: words.invited }), h('span', { text: words.task }), h('span', { text: person[0] })
      ]),
      h('div', { className: 'ir-replay-main' }, [h('div', { className: 'ir-replay-tabs' }, tabs), detailScene, workspaceScene])
    ]);
    var range = h('input', { type: 'range', min: '0', max: String(duration), value: '0', step: '1', 'aria-label': text('replayProgress') });
    var timeLabel = h('span', { className: 'ir-replay-time', text: fmt(0) + ' / ' + fmt(duration) });
    var playBtn = h('button', { type: 'button', className: 'ir-icon-btn', 'aria-label': text('play') }, [icon('play')]);
    /* 使用者依序點了哪裡；作答的那一段（null）不顯示游標。 */
    var path = [firstName, addBtn, null, submitBtn];
    function paint() {
      range.value = String(position);
      timeLabel.textContent = fmt(position) + ' / ' + fmt(duration);
      var step = Math.min(path.length - 1, Math.floor((position / duration) * path.length));
      var inWorkspace = step > 1;
      detailScene.hidden = inWorkspace;
      workspaceScene.hidden = !inWorkspace;
      tabs.forEach(function (tab, i) { tab.classList.toggle('is-active', i === (inWorkspace ? 1 : 0)); });
      if (path[step]) path[step].appendChild(cursor); else cursor.remove();
    }
    function setPlaying(playing) {
      if (timer) { window.clearInterval(timer); timer = null; }
      playBtn.replaceChildren(icon(playing ? 'pause' : 'play'));
      playBtn.setAttribute('aria-label', text(playing ? 'pause' : 'play'));
      if (!playing) return;
      if (position >= duration) position = 0;
      timer = window.setInterval(function () {
        position += 1;
        if (position >= duration) { position = duration; paint(); setPlaying(false); return; }
        paint();
      }, 1000);
    }
    playBtn.addEventListener('click', function () { setPlaying(!timer); });
    range.addEventListener('input', function () { position = Number(range.value); paint(); });
    paint();
    var wrap = h('div', { className: 'ir-replay', 'data-testid': 'recording-replay' }, [
      screen,
      h('div', { className: 'ir-replay-controls' }, [playBtn, range, timeLabel])
    ]);
    wrap.stop = function () { setPlaying(false); };
    setPlaying(true);
    return wrap;
  }

  // ── 回報視窗 ───────────────────────────────────────────────
  var overlay = null;
  var dialog = null;
  var bodyEl = null;
  var footerEl = null;
  var tabNew = null;
  var tabMine = null;
  var currentReplay = null;

  function buildDialog() {
    overlay = h('div', { className: 'ir-overlay', id: 'issueReportOverlay', 'data-testid': 'issue-report-dialog' });
    dialog = h('section', { className: 'ir-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'issueReportTitle' });
    var closeBtn = h('button', { type: 'button', className: 'ir-close', 'data-ir-label': 'close', onclick: close }, [icon('x')]);
    tabNew = h('button', { type: 'button', className: 'ir-tab', role: 'tab', id: 'issueReportTabNew', 'data-ir-text': 'newReport', onclick: function () { switchTab('new'); } });
    tabMine = h('button', { type: 'button', className: 'ir-tab', role: 'tab', id: 'issueReportTabMine', 'data-ir-text': 'myReports', onclick: function () { switchTab('mine'); } });
    var tablist = h('div', { className: 'ir-tabs', role: 'tablist', 'aria-labelledby': 'issueReportTitle' }, [tabNew, tabMine]);
    tablist.addEventListener('keydown', function (event) {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      switchTab(state.tab === 'new' ? 'mine' : 'new');
      (state.tab === 'new' ? tabNew : tabMine).focus();
    });
    bodyEl = h('div', { className: 'ir-body', role: 'tabpanel' });
    footerEl = h('div', { className: 'ir-footer' });
    dialog.appendChild(h('div', { className: 'ir-header' }, [h('h2', { className: 'ir-title', id: 'issueReportTitle', 'data-ir-text': 'entry' }), closeBtn]));
    dialog.appendChild(tablist);
    dialog.appendChild(bodyEl);
    dialog.appendChild(footerEl);
    dialog.appendChild(buildProtoBar());
    overlay.appendChild(dialog);
    overlay.addEventListener('keydown', trapKeys);
    document.addEventListener('paste', handlePaste);
    /* 拖到截圖區塊以外放開時，不讓瀏覽器打開那個檔案。 */
    ['dragover', 'drop'].forEach(function (type) { overlay.addEventListener(type, function (event) { event.preventDefault(); }); });
    document.body.appendChild(overlay);
  }

  function buildProtoBar() {
    var bar = h('div', { className: 'ir-proto', role: 'group', 'aria-label': '原型狀態切換' }, [h('span', { text: '原型狀態' })]);
    PROTO_STATES.forEach(function (item) {
      bar.appendChild(h('button', {
        type: 'button', 'data-proto': item.key, 'aria-pressed': item.key === state.proto ? 'true' : 'false', text: item.label,
        onclick: function () { setProto(item.key); }
      }));
    });
    return bar;
  }
  function setProto(key) {
    state.proto = key;
    state.banner = null;
    state.retried = {};
    dialog.querySelectorAll('[data-proto]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-proto') === key ? 'true' : 'false'); });
    render();
  }

  /* 視窗開著時背後的頁面不能操作（07-05 §開啟回報視窗）：Tab 只在視窗裡打轉，Esc 關閉。 */
  function trapKeys(event) {
    if (event.key === 'Escape') {
      if (document.getElementById('issueRecordExplain')) return;
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    var focusables = Array.prototype.filter.call(
      dialog.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'),
      function (el) { return el.offsetParent !== null; }
    );
    if (!focusables.length) return;
    var first = focusables[0];
    var last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  function open(options) {
    var opts = options || {};
    if (!overlay) buildDialog();
    state.trigger = opts.trigger || document.activeElement;
    state.tab = 'new';
    state.mineView = 'list';
    state.errors = {};
    if (state.view === 'success') {
      /* 07-05 §送出回報 第 4 條：送出成功後再按「回報問題」，「新回報」是一張空白表單。 */
      state.view = 'form';
      draft = emptyDraft();
      saveDraft();
    }
    var blank = isBlankDraft();
    if (blank || !draft.module) {
      draft.module = moduleOfPage();
      saveDraft();
    }
    if (opts.traceId) {
      /* 07-05 Q32、07-01 S88 與 S90：從追蹤碼那一行打開。表單空白時類別是「系統錯誤」（空白的表單本來就是），只勾選這一個；
         已經填過時原本的內容、類別與勾選都保留，再加勾這一個。 */
      var known = recentErrors().some(function (e) { return e.trace === opts.traceId; });
      if (!known) draft.extraErrors.unshift({ time: formatTime(new Date()), page: currentPage(), trace: opts.traceId });
      if (blank) draft.checked = [opts.traceId];
      else if (draft.checked.indexOf(opts.traceId) === -1) draft.checked.push(opts.traceId);
      saveDraft();
    }
    if (opts.banner) state.banner = opts.banner;
    else if (state.banner && state.banner.kind !== 'error') state.banner = null;
    if (isRecording()) state.banner = { kind: 'warning', key: 'recordFirstStop' };
    render();
    overlay.classList.add('show');
    if (state.banner) bodyEl.scrollTop = 0; /* 上次捲到一半時，橫幅會在看不到的地方 */
    placePill();
    document.documentElement.style.overflow = 'hidden';
    document.body.classList.add('ir-open');
    (state.tab === 'new' ? tabNew : tabMine).focus();
  }

  function close() {
    if (!overlay) return;
    stopReplay();
    overlay.classList.remove('show');
    placePill();
    document.documentElement.style.overflow = '';
    document.body.classList.remove('ir-open');
    if (state.banner && state.banner.kind === 'warning') state.banner = null;
    if (state.trigger && typeof state.trigger.focus === 'function' && document.contains(state.trigger)) state.trigger.focus();
  }

  function switchTab(tab) {
    stopReplay();
    state.tab = tab;
    if (tab === 'mine') state.mineView = 'list';
    render();
  }

  function stopReplay() {
    if (currentReplay && currentReplay.stop) currentReplay.stop();
    currentReplay = null;
    state.replayOpen = false;
  }

  function render() {
    /* 重畫會拿掉目前有焦點的按鈕（例如「回放」「移除錄製」）：先記下它的 data-fk，畫完再把焦點放回同一個控制項，
       找不到就放在錄製區塊或內容區，焦點不會掉出視窗。 */
    var active = document.activeElement;
    var hadFocusInside = !!(dialog && active && dialog.contains(active));
    var focusKey = hadFocusInside && active.getAttribute ? active.getAttribute('data-fk') : null;
    tabNew.setAttribute('aria-selected', state.tab === 'new' ? 'true' : 'false');
    tabMine.setAttribute('aria-selected', state.tab === 'mine' ? 'true' : 'false');
    paintTexts(dialog);
    bodyEl.setAttribute('aria-labelledby', state.tab === 'new' ? 'issueReportTabNew' : 'issueReportTabMine');
    bodyEl.replaceChildren();
    footerEl.replaceChildren();
    footerEl.style.display = '';
    if (state.tab === 'mine') {
      renderMine();
      footerEl.style.display = 'none';
    } else if (state.view === 'success') {
      renderSuccess();
      footerEl.style.display = 'none';
    } else {
      renderForm();
    }
    if (hadFocusInside && !dialog.contains(document.activeElement)) {
      var target = (focusKey && dialog.querySelector('[data-fk="' + focusKey + '"]')) ||
        dialog.querySelector('[data-testid="recording-box"] button') || bodyEl;
      if (target === bodyEl) bodyEl.setAttribute('tabindex', '-1');
      target.focus();
    }
  }

  // ── 新回報：表單 ─────────────────────────────────────────────
  function renderBanner() {
    if (!state.banner) return null;
    var kind = state.banner.kind;
    var body = h('div', { className: 'ir-banner-body' }, [h('p', { text: text(state.banner.key) })]);
    if (state.banner.trace) body.appendChild(renderTraceLine(state.banner.trace, { withReport: false }));
    return h('div', { className: 'ir-banner ir-banner-' + kind, role: kind === 'error' ? 'alert' : 'status' }, [icon('alert'), body]);
  }

  function fieldError(key) {
    var error = state.errors[key];
    return error ? h('p', { className: 'ir-error-text', id: 'irErr-' + key, text: text(error[0], error[1]) }) : null;
  }

  function choiceGroup(key, options, extraClass) {
    var group = h('div', { className: 'ir-choices' + (extraClass ? ' ' + extraClass : ''), role: 'radiogroup', 'aria-labelledby': 'irLegend-' + key, 'aria-invalid': state.errors[key] ? 'true' : null, 'aria-describedby': state.errors[key] ? 'irErr-' + key : null });
    options.forEach(function (opt) {
      var input = h('input', { type: 'radio', name: 'ir-' + key, value: opt.value, id: 'ir-' + key + '-' + opt.value });
      input.checked = draft[key] === opt.value;
      input.addEventListener('change', function () {
        draft[key] = opt.value;
        delete state.errors[key];
        saveDraft();
      });
      group.appendChild(h('label', { className: 'ir-choice', for: 'ir-' + key + '-' + opt.value }, [
        input,
        h('span', { className: 'ir-choice-title', text: opt[langKey()][0] }),
        h('span', { className: 'ir-choice-desc', text: opt[langKey()][1] })
      ]));
    });
    return h('div', { className: 'ir-field', 'data-field': key }, [
      h('p', { className: 'ir-label', id: 'irLegend-' + key }, [h('span', null, [text(key), h('span', { className: 'ir-req', 'aria-hidden': 'true', text: '*' })])]),
      group,
      fieldError(key)
    ]);
  }

  /* 模組的選單：每個選項下方有一句說明，原生的 select 放不下，所以是按鈕加清單。
     方向鍵、Home、End 移動，Enter 或空白鍵選，Esc 只收起選單。 */
  function moduleField() {
    var active = Math.max(0, MODULES.map(function (item) { return item.value; }).indexOf(draft.module));
    var button = h('button', {
      type: 'button', className: 'ir-input ir-select', id: 'ir-module', role: 'combobox', 'aria-haspopup': 'listbox', 'aria-expanded': 'false',
      'aria-controls': 'irModuleList', 'aria-labelledby': 'irLegend-module ir-module', 'aria-required': 'true', 'data-testid': 'issue-report-module',
      'aria-invalid': state.errors.module ? 'true' : null, 'aria-describedby': state.errors.module ? 'irErr-module' : null
    }, [h('span', { text: moduleText(draft.module) }), icon('down')]);
    var list = h('ul', { className: 'ir-options', id: 'irModuleList', role: 'listbox', 'aria-labelledby': 'irLegend-module' }, MODULES.map(function (item, i) {
      var option = h('li', { className: 'ir-option', id: 'irModule-' + item.value, role: 'option', 'aria-selected': item.value === draft.module ? 'true' : 'false' }, [
        h('span', { className: 'ir-choice-title', text: item[langKey()][0] }),
        h('span', { className: 'ir-choice-desc', text: item[langKey()][1] })
      ]);
      option.addEventListener('mousedown', function (event) { event.preventDefault(); }); /* 焦點留在按鈕 */
      option.addEventListener('mousemove', function () { move(i); });
      option.addEventListener('click', function () { choose(i); });
      return option;
    }));
    list.hidden = true;

    function move(index) {
      active = Math.max(0, Math.min(MODULES.length - 1, index));
      Array.prototype.forEach.call(list.children, function (option, i) { option.classList.toggle('is-active', i === active); });
      button.setAttribute('aria-activedescendant', list.children[active].id);
    }
    function toggle(open) {
      list.hidden = !open;
      button.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (!open) { button.removeAttribute('aria-activedescendant'); return; }
      move(active);
      list.children[active].scrollIntoView({ block: 'nearest' });
    }
    function choose(index) {
      active = index;
      if (draft.module !== MODULES[index].value) draft.moduleTouched = true;
      draft.module = MODULES[index].value;
      delete state.errors.module;
      saveDraft();
      button.firstChild.textContent = moduleText(draft.module);
      Array.prototype.forEach.call(list.children, function (option, i) { option.setAttribute('aria-selected', i === index ? 'true' : 'false'); });
      toggle(false);
    }

    button.addEventListener('click', function () { toggle(list.hidden); });
    button.addEventListener('blur', function () { toggle(false); });
    button.addEventListener('keydown', function (event) {
      var next = { ArrowDown: active + 1, ArrowUp: active - 1, Home: 0, End: MODULES.length - 1 }[event.key];
      if (list.hidden) {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        toggle(true);
        return;
      }
      if (next !== undefined) { event.preventDefault(); move(next); list.children[active].scrollIntoView({ block: 'nearest' }); }
      else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(active); }
      else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); toggle(false); }
    });
    return h('div', { className: 'ir-field ir-field-select', 'data-field': 'module' }, [
      h('p', { className: 'ir-label', id: 'irLegend-module' }, [h('span', null, [moduleText(), h('span', { className: 'ir-req', 'aria-hidden': 'true', text: '*' })])]),
      button,
      list,
      fieldError('module')
    ]);
  }

  /* 字數與上限在欄位下方（07-05 §卡控機制）；錯誤說明在同一行的左邊。 */
  function textField(key, opts) {
    var isArea = opts.area;
    var described = [state.errors[key] ? 'irErr-' + key : '', opts.max ? 'irCount-' + key : ''].filter(Boolean).join(' ');
    var input = h(isArea ? 'textarea' : 'input', {
      className: isArea ? 'ir-textarea' : 'ir-input', id: 'ir-' + key, type: isArea ? null : 'text',
      maxlength: opts.max ? String(opts.max) : null, placeholder: opts.placeholder || null, rows: opts.rows || null,
      'aria-required': opts.required ? 'true' : null,
      'aria-invalid': state.errors[key] ? 'true' : null,
      'aria-describedby': described || null
    });
    input.value = draft[key];
    function count() { return input.value.length.toLocaleString('en-US') + '/' + opts.max.toLocaleString('en-US'); }
    var counter = opts.max ? h('span', { className: 'ir-counter', id: 'irCount-' + key, text: count() }) : null;
    input.addEventListener('input', function () {
      draft[key] = input.value;
      if (counter) counter.textContent = count();
      saveDraft();
    });
    var labelChildren = [text(key)];
    if (opts.required) labelChildren.push(h('span', { className: 'ir-req', 'aria-hidden': 'true', text: '*' }));
    if (opts.optionalText) labelChildren.push(h('span', { className: 'ir-optional', text: opts.optionalText }));
    return h('div', { className: 'ir-field', 'data-field': key }, [
      h('label', { className: 'ir-label', for: 'ir-' + key }, [h('span', null, labelChildren)]),
      input,
      h('div', { className: 'ir-field-foot' }, [fieldError(key), counter])
    ]);
  }

  /* 「回放」與旁邊的長度。讀不到時換成「錄製載入失敗」與「重試」（只有我的回報，07-05 §查看我的回報 第 7 條）。 */
  function replayButton() {
    return h('button', { type: 'button', className: 'ir-btn ir-btn-ghost ir-btn-sm', 'aria-expanded': state.replayOpen ? 'true' : 'false', 'data-fk': 'replay', 'data-testid': 'recording-replay-button', text: text('replay'), onclick: function () {
      if (state.replayOpen) stopReplay(); else state.replayOpen = true;
      render();
    } });
  }
  function loadFailed(key, retry) {
    return h('div', { className: 'ir-load-failed', role: 'alert' }, [
      h('span', { className: 'ir-error-text', text: text(key) }),
      h('button', { type: 'button', className: 'ir-btn ir-btn-ghost ir-btn-sm', text: text('retry'), onclick: retry })
    ]);
  }

  function renderRecordingBox() {
    var box = h('div', { className: 'ir-box', 'data-testid': 'recording-box' });
    if (draft.recordingSeconds === null || draft.recordingSeconds === undefined) {
      box.appendChild(h('div', { className: 'ir-box-head' }, [
        h('p', { className: 'ir-box-desc', text: text('recordHint') }),
        h('button', { type: 'button', className: 'ir-btn ir-btn-ghost ir-btn-sm', disabled: isRecording(), 'data-testid': 'record-steps', onclick: function (e) { showRecordExplain(e.currentTarget); } }, [icon('record'), text('recordSteps')])
      ]));
      return box;
    }
    box.appendChild(h('div', { className: 'ir-box-head' }, [
      h('p', { className: 'ir-box-title', text: text('recordingAttached') + ' ' + fmt(draft.recordingSeconds) }),
      h('div', { className: 'ir-box-actions' }, [
        replayButton(),
        h('button', { type: 'button', className: 'ir-btn ir-btn-ghost ir-btn-sm', text: text('recordAgain'), onclick: function (e) { showRecordExplain(e.currentTarget); } }),
        h('button', { type: 'button', className: 'ir-btn ir-btn-ghost ir-btn-sm', text: text('removeRecording'), onclick: function () {
          stopReplay();
          draft.recordingSeconds = null;
          saveDraft();
          render();
        } })
      ])
    ]));
    if (state.replayOpen) {
      currentReplay = renderReplay(draft.recordingSeconds);
      box.appendChild(currentReplay);
    }
    return box;
  }

  function renderTraceBox() {
    var errors = recentErrors();
    var box = h('div', { className: 'ir-box' }, [
      h('div', { className: 'ir-box-head' }, [
        h('p', { className: 'ir-box-title', id: 'irTraceTitle', text: text('traces') }),
        h('p', { className: 'ir-box-desc', text: text('tracesHint') })
      ])
    ]);
    if (!errors.length) {
      box.appendChild(h('p', { className: 'ir-empty-line', text: text('noErrors') }));
      return box;
    }
    var list = h('ul', { className: 'ir-trace-list', 'aria-labelledby': 'irTraceTitle' });
    errors.forEach(function (err) {
      var input = h('input', { type: 'checkbox', 'aria-label': err.time + ' ' + pageText(err.page) + ' ' + err.trace });
      input.checked = draft.checked.indexOf(err.trace) !== -1;
      input.addEventListener('change', function () {
        draft.checked = draft.checked.filter(function (t) { return t !== err.trace; });
        if (input.checked) draft.checked.push(err.trace);
        draft.tracesTouched = true;
        saveDraft();
      });
      list.appendChild(h('li', { className: 'ir-trace-item' }, [h('label', null, [
        input,
        h('span', { className: 'ir-trace-time', text: err.time }),
        h('span', { className: 'ir-trace-page', text: pageText(err.page) }),
        h('span', { className: 'ir-mono', text: err.trace })
      ])]));
    });
    box.appendChild(list);
    return box;
  }

  /* 自動帶入的五項：送出前的「會一起送出的資訊」與我的回報的詳情用同一份。 */
  function infoRows(info) {
    return [['role', roleText(info.role)], ['page', pageText(info.page)], ['language', langText(info.lang)], ['device', info.device], ['reportedAt', info.time]]
      .reduce(function (nodes, row) { return nodes.concat([h('dt', { text: text(row[0]) }), h('dd', { text: row[1] })]); }, []);
  }

  function renderInfoDetails() {
    return h('details', { className: 'ir-box ir-details' }, [
      h('summary', { text: text('info') }),
      h('dl', { className: 'ir-dl' }, infoRows({
        role: currentRole(), page: currentPage(), lang: langKey(), device: browserText(), time: text('onSubmit')
      }))
    ]);
  }

  function renderForm() {
    var banner = renderBanner();
    if (banner) bodyEl.appendChild(banner);
    bodyEl.appendChild(choiceGroup('category', CATEGORIES));
    bodyEl.appendChild(moduleField());
    bodyEl.appendChild(choiceGroup('impact', IMPACTS, 'ir-choices-3'));
    bodyEl.appendChild(textField('summary', { max: SUMMARY_MAX, required: true, placeholder: text('summaryExample') }));
    bodyEl.appendChild(textField('description', { max: TEXT_MAX, required: true, area: true }));
    bodyEl.appendChild(textField('expected', { max: TEXT_MAX, area: true, optionalText: text('optional') }));
    bodyEl.appendChild(h('div', { className: 'ir-field' }, [renderRecordingBox()]));
    bodyEl.appendChild(h('div', { className: 'ir-field' }, [renderShotBox()]));
    bodyEl.appendChild(h('div', { className: 'ir-field' }, [renderTraceBox()]));
    bodyEl.appendChild(textField('otherTraces', { area: true, rows: 3, optionalText: text('otherTracesHint') }));
    bodyEl.appendChild(renderInfoDetails());

    var submitBtn = h('button', { type: 'button', className: 'ir-btn ir-btn-primary', 'data-testid': 'issue-report-submit', text: text(state.submitting ? 'submitting' : 'submit'), onclick: submit });
    if (state.submitting || isRecording()) submitBtn.disabled = true;
    footerEl.appendChild(h('button', { type: 'button', className: 'ir-btn ir-btn-ghost', text: text('cancel'), onclick: close }));
    footerEl.appendChild(submitBtn);
  }

  function validate() {
    var errors = {};
    if (!draft.category) errors.category = ['errSelect'];
    if (!moduleText(draft.module)) errors.module = ['errSelect'];
    if (!draft.impact) errors.impact = ['errSelect'];
    if (!draft.summary.trim()) errors.summary = ['errFill'];
    if (!draft.description.trim()) errors.description = ['errFill'];
    var others = draft.otherTraces.split(/[,，\n]/).map(function (t) { return t.trim(); }).filter(Boolean);
    if (others.length > OTHER_TRACES_MAX) errors.otherTraces = ['errTraceMax'];
    else {
      var bad = others.filter(function (t) { return !TRACE_PATTERN.test(t); })[0];
      if (bad) errors.otherTraces = ['errTraceFormat', bad];
    }
    if (shots.length && !draft.consent) errors.consent = ['errConsent'];
    return errors;
  }

  function focusFirstError() {
    var order = ['category', 'module', 'impact', 'summary', 'description', 'consent', 'otherTraces'];
    for (var i = 0; i < order.length; i += 1) {
      if (!state.errors[order[i]]) continue;
      var wrap = bodyEl.querySelector('[data-field="' + order[i] + '"]');
      var target = wrap && wrap.querySelector('input, textarea, [role="combobox"]');
      if (target) { target.focus(); return; }
    }
  }

  function submit() {
    if (state.submitting || isRecording()) return;
    state.errors = validate();
    if (Object.keys(state.errors).length) {
      render();
      focusFirstError();
      return;
    }
    state.submitting = true;
    state.banner = null;
    render();
    window.setTimeout(function () {
      state.submitting = false;
      /* 07-05 §卡控機制 Q16：一小時 10 筆；內容與錄製、截圖保留。 */
      if (state.proto === 'rate-limit') {
        state.banner = { kind: 'error', key: 'rateLimit' };
      } else if (state.proto === 'offline') {
        /* 07-05 §邊界情況：請求沒有送達時只有說明，沒有追蹤碼那一行。 */
        state.banner = { kind: 'error', key: 'noResponse' };
      } else if (state.proto === 'server-error') {
        state.banner = { kind: 'error', key: 'noResponse', trace: '7d3e19b4' };
      } else {
        var submitted = readJSON(SUBMITTED_KEY) || [];
        var id = 'R-' + String(FIRST_NEW_REPORT_NUMBER + submitted.length).padStart(4, '0');
        var otherTraces = draft.otherTraces.split(/[,，\n]/).map(function (t) { return t.trim(); }).filter(Boolean);
        var traces = draft.checked.slice();
        otherTraces.forEach(function (t) { if (traces.indexOf(t) === -1) traces.push(t); });
        var report = {
          id: id,
          /* 07-05 Q13：議題追蹤沒有回應時使用者照樣看到「已收到回報」，狀態是「等待送出」。 */
          status: state.proto === 'tracker-down' ? 'pending' : 'sent',
          summary: draft.summary.trim(), category: draft.category, module: draft.module, impact: draft.impact,
          description: draft.description.trim(), expected: draft.expected.trim(), traces: traces,
          page: currentPage(), role: currentRole(), lang: langKey(), device: browserText(), time: formatTime(new Date()),
          recording: draft.recordingSeconds === null ? { state: 'none' } : { state: 'attached', seconds: draft.recordingSeconds }
        };
        /* 圖片只在記憶體裡，寫進瀏覽器的那一份不帶截圖。 */
        submitted.unshift(Object.assign({}, report, { shots: { state: 'none' } }));
        report.shots = shots.length ? { state: 'attached', items: shots } : { state: 'none' };
        myReports.unshift(report);
        shots = [];
        shotErrors = [];
        /* 送出成功就清掉草稿；只留在記憶體裡的話，換頁之後那張送過的表單會再出現。 */
        draft = emptyDraft();
        saveDraft();
        writeJSON(SUBMITTED_KEY, submitted);
        state.lastSubmittedId = id;
        state.view = 'success';
        stopReplay();
      }
      render();
      var focusTarget = bodyEl.querySelector('.ir-success h3, .ir-banner');
      if (focusTarget) { focusTarget.setAttribute('tabindex', '-1'); focusTarget.focus(); }
    }, 700);
  }

  // ── 新回報：送出成功 ───────────────────────────────────────────
  function renderSuccess() {
    bodyEl.appendChild(h('div', { className: 'ir-success', role: 'status' }, [
      h('span', { className: 'ir-success-icon', 'aria-hidden': 'true' }, [icon('check')]),
      h('h3', { text: text('received') }),
      h('p', null, [text('reportId') + ' ', h('span', { className: 'ir-mono', text: state.lastSubmittedId })]),
      h('p', { text: text('receivedNext') }),
      h('div', { className: 'ir-success-actions' }, [
        h('button', { type: 'button', className: 'ir-btn ir-btn-ghost', text: text('close'), onclick: close }),
        h('button', { type: 'button', className: 'ir-btn ir-btn-primary', text: text('viewMine'), onclick: function () { switchTab('mine'); tabMine.focus(); } })
      ])
    ]));
  }

  // ── 我的回報 ─────────────────────────────────────────────────
  function chip(status) {
    return h('span', { className: 'ir-chip ir-chip-' + status, text: choiceText('status', status) });
  }

  function renderMine() {
    var reports = state.proto === 'no-reports' ? [] : myReports;
    if (state.mineView === 'detail') {
      var report = reports.filter(function (r) { return r.id === state.mineDetailId; })[0];
      if (report) { renderMineDetail(report); return; }
      state.mineView = 'list';
    }
    /* 07-05 §查看我的回報 第 6 條：還在讀取，或讀不到。 */
    if (state.proto === 'mine-loading') {
      bodyEl.appendChild(h('p', { className: 'ir-empty', role: 'status', text: text('loading') }));
      return;
    }
    if (state.proto === 'mine-error') {
      bodyEl.appendChild(h('div', { className: 'ir-empty', role: 'alert' }, [
        h('p', { text: text('noResponse') }),
        renderTraceLine('5c0a97e1', { withReport: false }),
        h('button', { type: 'button', className: 'ir-btn ir-btn-ghost', text: text('retry'), onclick: function () { setProto('normal'); tabMine.focus(); } })
      ]));
      return;
    }
    /* 07-05 §邊界情況：議題追蹤沒有回應 → 清單顯示上一次取得的狀態，上方顯示「狀態暫時無法更新」。 */
    if (state.proto === 'stale' && reports.length) {
      bodyEl.appendChild(h('div', { className: 'ir-banner ir-banner-warning', role: 'status' }, [icon('alert'), h('div', { className: 'ir-banner-body' }, [h('p', { text: text('stale') })])]));
    }
    if (!reports.length) {
      bodyEl.appendChild(h('div', { className: 'ir-empty' }, [
        h('p', { text: text('noReports') }),
        h('button', { type: 'button', className: 'ir-btn ir-btn-primary', text: text('entry'), onclick: function () { switchTab('new'); tabNew.focus(); } })
      ]));
      return;
    }
    var list = h('ul', { className: 'ir-list', 'aria-label': text('myReports') });
    reports.forEach(function (r) {
      list.appendChild(h('li', null, [h('button', {
        type: 'button', className: 'ir-row', 'data-report-id': r.id,
        onclick: function () {
          state.mineScroll = bodyEl.scrollTop;
          state.mineView = 'detail';
          state.mineDetailId = r.id;
          state.retried = {};
          render();
          bodyEl.scrollTop = 0;
          var back = bodyEl.querySelector('[data-back]');
          if (back) back.focus();
        }
      }, [
        h('span', { className: 'ir-row-top' }, [h('span', { className: 'ir-mono', text: r.id }), chip(r.status), h('span', { className: 'ir-row-summary', text: r.summary })]),
        h('span', { className: 'ir-row-meta', text: [choiceText('category', r.category), moduleText(r.module), r.time].join(' · ') })
      ])]));
    });
    bodyEl.appendChild(list);
    bodyEl.scrollTop = state.mineScroll;
  }

  function renderMineDetail(r) {
    var back = h('button', { type: 'button', className: 'ir-link-btn', 'data-back': 'true', onclick: function () {
      stopReplay();
      state.mineView = 'list';
      render();
      var row = bodyEl.querySelector('[data-report-id="' + r.id + '"]');
      if (row) row.focus();
    } }, [icon('back'), text('backToList')]);
    bodyEl.appendChild(back);
    bodyEl.appendChild(h('div', { className: 'ir-detail-head' }, [h('span', { className: 'ir-mono', text: r.id }), chip(r.status)]));
    bodyEl.appendChild(h('h3', { className: 'ir-detail-title', text: r.summary }));
    var rows = [
      [text('category'), choiceText('category', r.category)],
      [moduleText(), moduleText(r.module)],
      [text('impact'), choiceText('impact', r.impact)],
      [text('description'), r.description]
    ];
    if (r.expected) rows.push([text('expected'), r.expected]);
    if (r.traces.length) rows.push([text('traces'), r.traces.join(langKey() === 'en' ? ', ' : '、')]);
    var dl = h('dl', { className: 'ir-dl' });
    rows.forEach(function (row) { dl.appendChild(h('dt', { text: row[0] })); dl.appendChild(h('dd', { text: row[1] })); });
    infoRows(r).forEach(function (node) { dl.appendChild(node); });
    var failing = state.proto === 'media-error';
    /* 07-05 §查看我的回報 第 3 條：有錄製 → 回放；過期 → 「錄製已超過保存期限」；被刪除 → 「錄製已刪除」。 */
    if (r.recording.state !== 'none') {
      dl.appendChild(h('dt', { text: text('recordingLabel') }));
      var dd = h('dd');
      if (r.recording.state === 'attached') {
        dd.appendChild(h('div', { className: 'ir-recording-line' }, [replayButton(), h('span', { className: 'ir-rectime', text: fmt(r.recording.seconds) })]));
        if (state.replayOpen && failing && !state.retried.recording) {
          dd.appendChild(loadFailed('recordingFailed', function () { state.retried.recording = true; render(); }));
        } else if (state.replayOpen) {
          currentReplay = renderReplay(r.recording.seconds, r.lang);
          dd.appendChild(currentReplay);
        }
      } else {
        dd.textContent = text(r.recording.state === 'expired' ? 'recordingExpired' : 'recordingDeleted');
      }
      dl.appendChild(dd);
    }
    /* 第 4 條：有截圖 → 縮圖；過期或被系統管理員刪除 → 換成文字。 */
    var shotState = (r.shots || { state: 'none' }).state;
    if (shotState !== 'none') {
      dl.appendChild(h('dt', { text: text('shotsLabel') }));
      dl.appendChild(h('dd', null, [
        shotState !== 'attached' ? text(shotState === 'expired' ? 'shotsExpired' : 'shotsDeleted')
          : failing && !state.retried.shots ? loadFailed('shotsFailed', function () { state.retried.shots = true; render(); })
            : renderShots(r.shots.items || sampleShots(r.shots.samples), dialog)
      ]));
    }
    bodyEl.appendChild(dl);
  }

  // ── 錄製 ─────────────────────────────────────────────────────
  function isRecording() {
    var rec = readJSON(RECORDING_KEY);
    return !!(rec && rec.startedAt);
  }
  function recordingElapsed() {
    var rec = readJSON(RECORDING_KEY);
    return rec ? (Date.now() - rec.startedAt) / 1000 : 0;
  }

  /* 07-05 §錄製操作 第 1 條（Q6）：文案照規格逐字。 */
  function showRecordExplain(trigger) {
    var mini = h('div', { className: 'ir-overlay ir-mini-overlay show', id: 'issueRecordExplain' });
    function dismiss() {
      mini.remove();
      if (trigger && document.contains(trigger)) trigger.focus();
    }
    var cancelBtn = h('button', { type: 'button', className: 'ir-btn ir-btn-ghost', text: text('cancel'), onclick: dismiss });
    var startBtn = h('button', { type: 'button', className: 'ir-btn ir-btn-primary', text: text('startRecording'), onclick: function () {
      mini.remove();
      startRecording();
    } });
    var box = h('section', { className: 'ir-dialog ir-mini', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'irRecTitle', 'aria-describedby': 'irRecDesc' }, [
      h('h2', { className: 'ir-title', id: 'irRecTitle', text: text('recordSteps') }),
      h('p', { id: 'irRecDesc', text: text('recordExplain') }),
      h('div', { className: 'ir-actions' }, [cancelBtn, startBtn])
    ]);
    mini.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismiss(); }
      if (event.key === 'Tab') {
        event.preventDefault();
        (document.activeElement === startBtn ? cancelBtn : startBtn).focus();
      }
    });
    mini.appendChild(box);
    document.body.appendChild(mini);
    startBtn.focus();
  }

  function startRecording() {
    /* 07-05 §錄製操作 第 5 條：重新錄製時，確定開始後原本那段才捨棄。 */
    stopReplay();
    draft.recordingSeconds = null;
    saveDraft();
    writeJSON(RECORDING_KEY, { startedAt: Date.now() });
    close();
    state.banner = null;
    showPill();
  }

  function stopRecording(auto) {
    var seconds = Math.min(MAX_RECORDING_SECONDS, recordingElapsed());
    writeJSON(RECORDING_KEY, null);
    hidePill();
    draft.recordingSeconds = Math.floor(seconds);
    saveDraft();
    state.banner = auto ? { kind: 'info', key: 'recordLimit' } : null;
    open({ banner: state.banner, trigger: document.getElementById('issueReportBtn') || document.getElementById('mobileIssueReportBtn') });
  }

  var pill = null;
  var pillTime = null;
  var pillTimer = null;
  /* 07-05 §錄製操作 第 2 條、Q20：紅點、「錄製中」、已錄的時間、「停止」；桌機右下角、手機上方（樣式表處理）。 */
  function showPill() {
    if (!pill) {
      pillTime = h('span', { className: 'ir-rectime', 'aria-hidden': 'true' });
      pill = h('div', { className: 'ir-recpill', role: 'status', 'data-testid': 'recording-indicator' }, [
        h('span', { className: 'ir-recdot', 'aria-hidden': 'true' }),
        h('span', { 'data-ir-text': 'recording' }),
        pillTime,
        h('button', { type: 'button', className: 'ir-btn ir-btn-danger ir-btn-sm', 'data-ir-text': 'stop', onclick: function () { stopRecording(false); } })
      ]);
    }
    placePill();
    pill.classList.add('show');
    tick();
    if (!pillTimer) pillTimer = window.setInterval(tick, 1000);
  }
  /* 回報視窗開著時背後的頁面不能操作，標示要搬進視窗裡，鍵盤與螢幕閱讀器才到得了「停止」（就在兩個分頁後面）。 */
  function placePill() {
    if (!pill) return;
    if (overlay && overlay.classList.contains('show')) dialog.insertBefore(pill, bodyEl);
    else document.body.appendChild(pill);
    paintTexts(pill);
  }
  function hidePill() {
    if (pillTimer) { window.clearInterval(pillTimer); pillTimer = null; }
    if (pill) pill.classList.remove('show');
  }
  function tick() {
    var elapsed = recordingElapsed();
    if (elapsed >= MAX_RECORDING_SECONDS) { stopRecording(true); return; }
    pillTime.textContent = fmt(elapsed);
  }

  // ── 接上入口 ─────────────────────────────────────────────────
  function bindEntries() {
    ['issueReportBtn', 'mobileIssueReportBtn'].forEach(function (id) {
      var btn = document.getElementById(id);
      if (!btn || btn.dataset.issueReportBound) return;
      btn.dataset.issueReportBound = 'true';
      btn.addEventListener('click', function (event) { open({ trigger: event.currentTarget }); });
    });
  }
  bindEntries();
  /* 07-05 §錄製操作：換頁、重新整理後錄製接續，錄製中標示照常出現。 */
  if (isRecording()) showPill();

  /* 介面語言換了（包含頁面載入後才套用記住的語言）：開著的視窗、錄製中標示與頁面上的追蹤碼那一行跟著換字。 */
  new MutationObserver(function () {
    if (pill) paintTexts(pill);
    document.querySelectorAll('.ir-trace-line').forEach(paintTexts);
    if (overlay && overlay.classList.contains('show')) redrawForm();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

  /* 原型專用：`sim_report` 一進頁就打開回報視窗。`new` 新回報、`shots` 已附 4 張示範截圖、`mine` 我的回報。 */
  /* 讀打開這一頁時的網址：有些頁面（任務列表）在這支檔案載入之前就把網址整理過了。 */
  var simReport = new URL(window.performance.getEntriesByType('navigation')[0].name).searchParams.get('sim_report');
  function openSimReport() {
    if (simReport !== 'mine') draft = emptyDraft();
    draft.module = draft.module || moduleOfPage();
    if (simReport === 'shots') shots = sampleShots(4);
    open({ trigger: document.getElementById('issueReportBtn') });
    if (simReport === 'mine') switchTab('mine');
  }
  if (simReport === 'new' || simReport === 'shots' || simReport === 'mine') {
    /* 等頁籤列記下這一頁，否則上次全部關掉的頁籤會被當成現在沒有頁籤。 */
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { window.setTimeout(openSimReport, 0); });
    else openSimReport();
  }

  window.LabelSuiteIssueReport = {
    open: open,
    renderTraceLine: renderTraceLine,
    renderReplay: renderReplay,
    renderShots: renderShots,
    sampleShots: sampleShots,
    text: text,
    choiceText: choiceText,
    moduleText: moduleText,
    statusChip: chip,
    formatTime: formatTime,
    pageText: pageText,
    roleText: roleText,
    langText: langText,
    MODULE_VALUES: MODULES.map(function (item) { return item.value; }),
    bindEntries: bindEntries
  };
})();
