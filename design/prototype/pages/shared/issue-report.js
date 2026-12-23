/* 問題回報（規格 07-05；#1073）
 *
 * sidebar.js 在每一頁載入這支檔案。它負責：
 * - 回報視窗：「新回報」「我的回報」兩個分頁（07-05 §開啟回報視窗、§填寫回報、§送出回報、§查看我的回報）
 * - 錄製：錄製說明、錄製中標示、附上錄製、回放（07-05 §錄製操作）。原型不真的錄製，只計時；
 *   回放是一段固定的示意畫面，資料內容一律畫成灰色區塊（Q8）
 * - 截圖（07-05 §附上截圖）：貼上、選檔、拖放、放大、同意勾選。圖片只留在這一頁的記憶體，不寫進瀏覽器、也不送出去，
 *   所以重新整理或換頁之後就沒有了（產品會保留，07-05-S69）
 * - 追蹤碼那一行：07-01 Q26 的「追蹤碼：xxx　複製」，加上 07-05 Q19 的「回報問題」
 *
 * 草稿依據：維護者 2026-12-14 核可的畫面草稿元素 1–15（#1073 本文）；規格沒有逐字定下的文案用草稿上提案的那一組。
 * 送出、議題追蹤與錄製都是模擬資料；回報視窗最下方的深色列是原型狀態切換，用來叫出正常操作走不到的情況。
 *
 * 對外：window.LabelSuiteIssueReport = { open, renderTraceLine, renderReplay, renderShots, sampleShots, moduleText, MODULE_VALUES }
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

  var CATEGORIES = [
    { value: 'bug', label: '系統錯誤', desc: '出現錯誤訊息、操作沒有反應、結果和預期不同' },
    { value: 'ui', label: '畫面顯示問題', desc: '版面跑掉、文字被切掉、顏色或字看不清楚' },
    { value: 'enhancement', label: '功能建議', desc: '希望新增或調整某個功能' },
    { value: 'question', label: '使用問題', desc: '不知道怎麼操作、找不到某個功能' }
  ];
  /* 模組（07-05 §填寫回報 的表、Q28）：名稱與說明照規格的兩種語言；其他欄位規格還沒有寫英文，照舊只有中文。 */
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
  /* 不帶 value 是欄位名稱；帶了是那個模組的名稱。看的人用哪一種介面語言，就顯示那一種。 */
  function moduleText(value) {
    if (!value) return langKey() === 'en' ? 'Module' : '模組';
    var hit = MODULES.filter(function (item) { return item.value === value; })[0];
    return hit ? hit[langKey()][0] : '';
  }
  /* 背後那一頁屬於哪個模組，看網址，不看畫面是不是無權限、找不到或載入失敗。原型的資料夾就是模組。 */
  function moduleOfPage() {
    var folder = (window.location.pathname.match(/\/pages\/([^/]+)\//) || [])[1];
    return MODULES.some(function (item) { return item.value === folder; }) ? folder : 'other';
  }

  var IMPACTS = [
    { value: 'blocked', label: '無法繼續工作', desc: '卡住了，沒有其他方法完成這件事' },
    { value: 'workaround', label: '可以繞過', desc: '換個方式還是做得到' },
    { value: 'minor', label: '小問題', desc: '不影響工作' }
  ];
  var STATUS = {
    pending: { label: '等待送出', cls: 'ir-chip-pending' },
    sent: { label: '已送出', cls: 'ir-chip-sent' },
    resolved: { label: '已解決', cls: 'ir-chip-resolved' },
    wontfix: { label: '不處理', cls: 'ir-chip-wontfix' }
  };

  /* 原型狀態：正常操作走不到的情況（07-05 §卡控機制、§邊界情況）。 */
  var PROTO_STATES = [
    { key: 'normal', label: '正常' },
    { key: 'rate-limit', label: '回報太頻繁' },
    { key: 'offline', label: '送出時斷線' },
    { key: 'server-error', label: '送出時平台沒有回應' },
    { key: 'tracker-down', label: '議題追蹤沒有回應' },
    { key: 'stale', label: '狀態暫時無法更新' },
    { key: 'no-reports', label: '沒有回報紀錄' },
    { key: 'no-errors', label: '這次登入後沒有錯誤' }
  ];

  /* 這次登入後帶追蹤碼的錯誤（模擬；07-05 Q9 最多列 10 筆）。 */
  var RECENT_ERRORS = [
    { time: '14:02', page: '任務詳情', trace: '9c1d7e2a' },
    { time: '13:58', page: '任務詳情', trace: '4b07f1c3' },
    { time: '13:40', page: '任務列表', trace: 'e81a20d9' }
  ];

  /* 我的回報（模擬；四種狀態各一筆，草稿元素 14、15）。 */
  var myReports = [
    {
      id: 'R-0042', status: 'pending', summary: '匯出按鈕按了沒有反應', category: 'bug', module: 'task-management', impact: 'workaround',
      description: '任務已完成，在任務詳情按「匯出 JSON」後畫面沒有任何變化，也沒有下載檔案。',
      expected: '', traces: ['9c1d7e2a'], page: '任務詳情', time: '今天 14:05', fullTime: '2026/12/14 14:05',
      recording: { state: 'attached', seconds: 42 }, shots: { state: 'attached', samples: 2 }
    },
    {
      id: 'R-0037', status: 'sent', summary: '深色模式下標籤看不清楚', category: 'ui', module: 'other', impact: 'minor',
      description: '切到深色模式後，任務列表的標籤文字和底色太接近。', expected: '',
      traces: [], page: '任務列表', time: '12/12 10:21', fullTime: '2026/12/12 10:21',
      recording: { state: 'deleted' }, shots: { state: 'deleted' }
    },
    {
      id: 'R-0021', status: 'resolved', summary: '試標結果載入很久', category: 'bug', module: 'task-management', impact: 'workaround',
      description: '打開試標結果要等超過 30 秒，重新整理後才出現。', expected: '',
      traces: ['a3f9c210'], page: '任務詳情', time: '12/03 16:40', fullTime: '2026/12/03 16:40',
      recording: { state: 'expired' }, shots: { state: 'expired' }
    },
    {
      id: 'R-0009', status: 'wontfix', summary: '希望可以匯出成 Excel', category: 'enhancement', module: 'dataset', impact: 'minor',
      description: '目前只能匯出 JSON 與 CSV，希望多一個 Excel。', expected: '',
      traces: [], page: '任務詳情', time: '11/28 09:12', fullTime: '2026/11/28 09:12',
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
    banner: null, // { kind, text, trace? }
    errors: {},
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
  var shotErrors = [];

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
      return { name: '示範畫面 ' + (i + 1) + '.png', url: canvas.toDataURL('image/png') };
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
        if (!isSupportedImage(heads[i])) shotErrors.push(name + '：只支援 PNG、JPEG、WebP');
        else if (file.size > SHOT_MAX_BYTES) shotErrors.push(name + '：超過 5 MB 上限');
        else if (shots.length >= SHOTS_MAX) {
          if (shotErrors.indexOf('最多 5 張截圖') === -1) shotErrors.push('最多 5 張截圖');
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
    if (files.length) { addShots(files, '貼上的圖片'); return; }
    shotErrors = ['剪貼簿裡沒有圖片'];
    redrawForm();
  }

  /* 縮圖清單：回報視窗與回報管理的詳情共用。點一張就在 host（視窗或面板）裡放大。 */
  function renderShots(items, host, onRemove) {
    var list = h('ul', { className: 'ir-shots', 'aria-label': '截圖' });
    items.forEach(function (shot, index) {
      var open = h('button', { type: 'button', className: 'ir-shot-open', 'aria-label': '放大 ' + shot.name, 'data-testid': 'screenshot-open', onclick: function () { zoomShot(shot, host, open); } }, [
        h('img', { src: shot.url, alt: '' })
      ]);
      list.appendChild(h('li', { className: 'ir-shot' }, [
        open,
        h('span', { className: 'ir-shot-name', title: shot.name, text: shot.name }),
        onRemove ? h('button', { type: 'button', className: 'ir-link-btn', 'aria-label': '移除 ' + shot.name, 'data-testid': 'screenshot-remove', text: '移除', onclick: function () { onRemove(index); } }) : null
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
    var closeBtn = h('button', { type: 'button', className: 'ir-btn ir-btn-ghost ir-btn-sm', text: '關閉', onclick: dismiss });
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
        h('p', { className: 'ir-box-desc', text: '附上畫面的截圖（選填）。可以貼上、拖放或選擇圖片；PNG、JPEG、WebP，每張不超過 5 MB，最多 5 張。' }),
        h('button', { type: 'button', className: 'ir-btn ir-btn-ghost ir-btn-sm', 'data-fk': 'choose-shots', 'data-testid': 'screenshot-choose', text: '選擇圖片', onclick: function () { input.click(); } }),
        input
      ])
    ]);
    ['dragenter', 'dragover'].forEach(function (type) { box.addEventListener(type, function () { box.classList.add('is-dragover'); }); });
    ['dragleave', 'drop'].forEach(function (type) { box.addEventListener(type, function () { box.classList.remove('is-dragover'); }); });
    box.addEventListener('drop', function (event) { addShots(Array.prototype.slice.call(event.dataTransfer.files)); });
    if (shots.length) box.appendChild(renderShots(shots, dialog, removeShot));
    if (shotErrors.length) {
      box.appendChild(h('div', { role: 'alert', 'data-testid': 'screenshot-errors' }, shotErrors.map(function (text) { return h('p', { className: 'ir-error-text', text: text }); })));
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
        h('label', { for: 'ir-consent' }, [consent, h('span', { text: '我同意提供這些截圖，供系統管理員處理這筆回報' })]),
        fieldError('consent')
      ]));
    }
    return box;
  }

  function recentErrors() {
    if (state.proto === 'no-errors') return [];
    return draft.extraErrors.concat(RECENT_ERRORS).slice(0, 10);
  }

  function currentPageName() {
    /* 頁面標題有「Label Suite — 使用者管理」與「儀表板 — Label Suite（原型）」兩種寫法：取不是產品名的那一段。 */
    var parts = (document.title || '').split('—').map(function (p) { return p.trim(); })
      .filter(function (p) { return p && p.indexOf('Label Suite') === -1; });
    return parts[0] || '儀表板';
  }
  function currentRoleText() {
    var sidebar = window.LabelSuiteSharedSidebar;
    var isAdmin = sidebar && sidebar.getStoredSystemRole && sidebar.getStoredSystemRole() === 'super_admin';
    var text = isAdmin ? '系統管理員' : '平台成員';
    /* 07-05 §填寫回報：停在某個任務的頁面時，另外附上在這個任務的任務角色。 */
    var onTaskPage = /task-detail|annotation-workspace/.test(window.location.pathname);
    var roleEl = document.getElementById('roleIndicator');
    if (onTaskPage && roleEl && roleEl.textContent && roleEl.textContent !== text) {
      text += '；這個任務的' + roleEl.textContent;
    }
    return text;
  }
  function browserText() {
    var ua = navigator.userAgent;
    var name = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '其他瀏覽器';
    return name + ' ' + window.innerWidth + '×' + window.innerHeight;
  }

  // ── 追蹤碼那一行（07-01 Q26、07-05 Q19） ─────────────────────
  /* 回傳一個 <p>：「追蹤碼：xxx　複製 | 回報問題」。withReport 為 false 時沒有「回報問題」（回報視窗裡面那一行）。
     沒有設定議題追蹤時也沒有「回報問題」（07-05 Q23）。 */
  function renderTraceLine(traceId, options) {
    var opts = options || {};
    var code = h('span', { className: 'ir-trace-code', text: traceId });
    var copyBtn = h('button', { type: 'button', className: 'ir-link-btn', 'aria-label': '複製追蹤碼', text: '複製' });
    copyBtn.addEventListener('click', function () {
      function selectCode() {
        var range = document.createRange();
        range.selectNodeContents(code);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
      function done() {
        copyBtn.textContent = '已複製';
        window.setTimeout(function () { copyBtn.textContent = '複製'; }, 2000);
      }
      /* 07-01 §邊界情況：瀏覽器不允許寫入剪貼簿 → 改為選取追蹤碼文字，按鈕字不變。 */
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(traceId).then(done, selectCode);
      } else {
        selectCode();
      }
    });
    var children = [h('span', { text: '追蹤碼：' }), code, copyBtn];
    var trackerOn = !window.LabelSuiteSharedSidebar || !window.LabelSuiteSharedSidebar.isIssueTrackerConfigured ||
      window.LabelSuiteSharedSidebar.isIssueTrackerConfigured();
    if (opts.withReport !== false && trackerOn) {
      children.push(h('span', { className: 'ir-trace-sep', 'aria-hidden': 'true', text: '|' }));
      children.push(h('button', {
        type: 'button', className: 'ir-link-btn', 'data-testid': 'trace-line-report', text: '回報問題',
        onclick: function (event) { open({ traceId: traceId, trigger: event.currentTarget }); }
      }));
    }
    return h('p', { className: 'ir-trace-line' }, children);
  }

  // ── 回放（07-05 §錄製操作 第 4 條、Q8；06-03 §回放錄製） ────────
  /* 固定的示意畫面：標題、按鈕照常顯示，題目、標記內容與輸入框是灰色區塊。可以播放、暫停、拖動進度。 */
  function renderReplay(durationSeconds) {
    var duration = Math.max(1, durationSeconds || 1);
    var position = 0;
    var timer = null;
    var cursor = h('span', { className: 'ir-replay-cursor', 'aria-hidden': 'true' });
    var screen = h('div', { className: 'ir-replay-screen', 'aria-hidden': 'true' }, [
      h('div', { className: 'ir-replay-bar' }, [h('span', { text: '標記工作區 · 第 12 筆' })]),
      h('span', { className: 'ir-mask', style: 'width: 92%' }),
      h('span', { className: 'ir-mask', style: 'width: 78%' }),
      h('span', { className: 'ir-mask', style: 'width: 60%' }),
      h('div', { className: 'ir-replay-options' }, [h('span', { text: '正面' }), h('span', { text: '負面' }), h('span', { text: '中立' })]),
      h('span', { className: 'ir-mask ir-mask-box' }),
      h('div', { className: 'ir-replay-submit' }, [h('span', { text: '送出並下一筆' })]),
      cursor
    ]);
    var range = h('input', { type: 'range', min: '0', max: String(duration), value: '0', step: '1', 'aria-label': '回放進度' });
    var timeLabel = h('span', { className: 'ir-replay-time', text: fmt(0) + ' / ' + fmt(duration) });
    var playBtn = h('button', { type: 'button', className: 'ir-icon-btn', 'aria-label': '播放' }, [icon('play')]);
    /* 游標依時間走過幾個固定位置（百分比），示意使用者點了哪裡。 */
    var path = [[20, 30], [28, 58], [52, 58], [70, 80], [86, 88]];
    function paint() {
      range.value = String(position);
      timeLabel.textContent = fmt(position) + ' / ' + fmt(duration);
      var step = path[Math.min(path.length - 1, Math.floor((position / duration) * path.length))];
      cursor.style.left = step[0] + '%';
      cursor.style.top = step[1] + '%';
    }
    function setPlaying(playing) {
      if (timer) { window.clearInterval(timer); timer = null; }
      playBtn.replaceChildren(icon(playing ? 'pause' : 'play'));
      playBtn.setAttribute('aria-label', playing ? '暫停' : '播放');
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
    var closeBtn = h('button', { type: 'button', className: 'ir-close', 'aria-label': '關閉回報視窗', onclick: close }, [icon('x')]);
    tabNew = h('button', { type: 'button', className: 'ir-tab', role: 'tab', id: 'issueReportTabNew', text: '新回報', onclick: function () { switchTab('new'); } });
    tabMine = h('button', { type: 'button', className: 'ir-tab', role: 'tab', id: 'issueReportTabMine', text: '我的回報', onclick: function () { switchTab('mine'); } });
    var tablist = h('div', { className: 'ir-tabs', role: 'tablist', 'aria-label': '回報視窗分頁' }, [tabNew, tabMine]);
    tablist.addEventListener('keydown', function (event) {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      switchTab(state.tab === 'new' ? 'mine' : 'new');
      (state.tab === 'new' ? tabNew : tabMine).focus();
    });
    bodyEl = h('div', { className: 'ir-body', role: 'tabpanel' });
    footerEl = h('div', { className: 'ir-footer' });
    dialog.appendChild(h('div', { className: 'ir-header' }, [h('h2', { className: 'ir-title', id: 'issueReportTitle', text: '回報問題' }), closeBtn]));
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
        onclick: function () {
          state.proto = item.key;
          state.banner = null;
          bar.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-proto') === item.key ? 'true' : 'false'); });
          render();
        }
      }));
    });
    return bar;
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
    if (isBlankDraft() || !draft.module) {
      draft.module = moduleOfPage();
      saveDraft();
    }
    if (opts.traceId) {
      /* 07-05 Q19、07-01 S88 與 S90：從追蹤碼那一行打開 → 類別「系統錯誤」，只勾選這一個追蹤碼。 */
      draft.category = 'bug';
      var known = recentErrors().some(function (e) { return e.trace === opts.traceId; });
      if (!known) draft.extraErrors.unshift({ time: '剛剛', page: currentPageName(), trace: opts.traceId });
      draft.checked = [opts.traceId];
      saveDraft();
    }
    if (opts.banner) state.banner = opts.banner;
    else if (state.banner && state.banner.kind !== 'error') state.banner = null;
    if (isRecording()) state.banner = { kind: 'warning', text: '錄製中，按停止後才能送出' };
    render();
    overlay.classList.add('show');
    document.documentElement.style.overflow = 'hidden';
    document.body.classList.add('ir-open');
    (state.tab === 'new' ? tabNew : tabMine).focus();
  }

  function close() {
    if (!overlay) return;
    stopReplay();
    overlay.classList.remove('show');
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
    var body = h('div', { className: 'ir-banner-body' }, [h('p', { text: state.banner.text })]);
    if (state.banner.trace) body.appendChild(renderTraceLine(state.banner.trace, { withReport: false }));
    return h('div', { className: 'ir-banner ir-banner-' + kind, role: kind === 'error' ? 'alert' : 'status' }, [icon('alert'), body]);
  }

  function fieldError(key) {
    var msg = state.errors[key];
    return msg ? h('p', { className: 'ir-error-text', id: 'irErr-' + key, text: msg }) : null;
  }

  function choiceGroup(key, legend, options, value, extraClass) {
    var group = h('div', { className: 'ir-choices' + (extraClass ? ' ' + extraClass : ''), role: 'radiogroup', 'aria-labelledby': 'irLegend-' + key, 'aria-invalid': state.errors[key] ? 'true' : null, 'aria-describedby': state.errors[key] ? 'irErr-' + key : null });
    options.forEach(function (opt) {
      var input = h('input', { type: 'radio', name: 'ir-' + key, value: opt.value, id: 'ir-' + key + '-' + opt.value });
      input.checked = value === opt.value;
      input.addEventListener('change', function () {
        draft[key] = opt.value;
        delete state.errors[key];
        saveDraft();
      });
      group.appendChild(h('label', { className: 'ir-choice', for: 'ir-' + key + '-' + opt.value }, [
        input,
        h('span', { className: 'ir-choice-title', text: opt.label }),
        h('span', { className: 'ir-choice-desc', text: opt.desc })
      ]));
    });
    return h('div', { className: 'ir-field', 'data-field': key }, [
      h('p', { className: 'ir-label', id: 'irLegend-' + key }, [h('span', null, [legend, h('span', { className: 'ir-req', 'aria-hidden': 'true', text: '*' })])]),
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

  function textField(key, label, opts) {
    var isArea = opts.area;
    var input = h(isArea ? 'textarea' : 'input', {
      className: isArea ? 'ir-textarea' : 'ir-input', id: 'ir-' + key, type: isArea ? null : 'text',
      maxlength: String(opts.max), placeholder: opts.placeholder || null,
      'aria-required': opts.required ? 'true' : null,
      'aria-invalid': state.errors[key] ? 'true' : null,
      'aria-describedby': state.errors[key] ? 'irErr-' + key : null
    });
    input.value = draft[key];
    var counter = opts.counter ? h('span', { className: 'ir-counter', 'aria-live': 'polite', text: draft[key].length + '/' + opts.max }) : null;
    input.addEventListener('input', function () {
      draft[key] = input.value;
      if (counter) counter.textContent = input.value.length + '/' + opts.max;
      saveDraft();
    });
    var labelChildren = [label];
    if (opts.required) labelChildren.push(h('span', { className: 'ir-req', 'aria-hidden': 'true', text: '*' }));
    if (opts.optionalText) labelChildren.push(h('span', { className: 'ir-optional', text: opts.optionalText }));
    return h('div', { className: 'ir-field', 'data-field': key }, [
      h('label', { className: 'ir-label', for: 'ir-' + key }, [h('span', null, labelChildren), counter]),
      input,
      fieldError(key)
    ]);
  }

  function renderRecordingBox() {
    var box = h('div', { className: 'ir-box', 'data-testid': 'recording-box' });
    if (draft.recordingSeconds === null || draft.recordingSeconds === undefined) {
      box.appendChild(h('div', { className: 'ir-box-head' }, [
        h('p', { className: 'ir-box-desc', text: '錄一段操作，讓處理的人看到問題怎麼發生（選填）' }),
        h('button', { type: 'button', className: 'ir-btn ir-btn-ghost ir-btn-sm', onclick: function (e) { showRecordExplain(e.currentTarget); } }, [icon('record'), '錄製操作'])
      ]));
      return box;
    }
    box.appendChild(h('div', { className: 'ir-box-head' }, [
      h('p', { className: 'ir-box-title', text: '已附上錄製 ' + fmt(draft.recordingSeconds) }),
      h('div', { className: 'ir-box-actions' }, [
        h('button', { type: 'button', className: 'ir-btn ir-btn-ghost ir-btn-sm', 'aria-expanded': state.replayOpen ? 'true' : 'false', 'data-fk': 'replay', text: '回放', onclick: function () {
          if (state.replayOpen) { stopReplay(); } else { state.replayOpen = true; }
          render();
        } }),
        h('button', { type: 'button', className: 'ir-btn ir-btn-ghost ir-btn-sm', text: '重新錄製', onclick: function (e) { showRecordExplain(e.currentTarget); } }),
        h('button', { type: 'button', className: 'ir-btn ir-btn-ghost ir-btn-sm', text: '移除錄製', onclick: function () {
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
        h('p', { className: 'ir-box-title', id: 'irTraceTitle', text: '這次登入後的錯誤' }),
        h('p', { className: 'ir-box-desc', text: '勾選和這個問題有關的' })
      ])
    ]);
    if (!errors.length) {
      box.appendChild(h('p', { className: 'ir-empty-line', text: '這次登入後沒有錯誤紀錄' }));
      return box;
    }
    var list = h('ul', { className: 'ir-trace-list', 'aria-labelledby': 'irTraceTitle' });
    errors.forEach(function (err) {
      var input = h('input', { type: 'checkbox', 'aria-label': err.time + ' ' + err.page + ' ' + err.trace });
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
        h('span', { className: 'ir-trace-page', text: err.page }),
        h('span', { className: 'ir-mono', text: err.trace })
      ])]));
    });
    box.appendChild(list);
    return box;
  }

  function renderInfoDetails() {
    return h('details', { className: 'ir-box ir-details' }, [
      h('summary', { text: '會一起送出的資訊' }),
      h('dl', { className: 'ir-dl' }, [
        h('dt', { text: '角色' }), h('dd', { text: currentRoleText() }),
        h('dt', { text: '頁面' }), h('dd', { text: currentPageName() }),
        h('dt', { text: '介面語言' }), h('dd', { text: document.documentElement.lang === 'en' ? 'English' : '繁體中文' }),
        h('dt', { text: '瀏覽器與畫面大小' }), h('dd', { text: browserText() }),
        h('dt', { text: '回報時間' }), h('dd', { text: '送出時記錄' })
      ])
    ]);
  }

  function renderForm() {
    var banner = renderBanner();
    if (banner) bodyEl.appendChild(banner);
    bodyEl.appendChild(choiceGroup('category', '類別', CATEGORIES, draft.category));
    bodyEl.appendChild(moduleField());
    bodyEl.appendChild(choiceGroup('impact', '影響程度', IMPACTS, draft.impact, 'ir-choices-3'));
    bodyEl.appendChild(textField('summary', '摘要', { max: SUMMARY_MAX, required: true, counter: true, placeholder: '一句話說明問題，例如：匯出按鈕按了沒有反應' }));
    bodyEl.appendChild(textField('description', '問題描述', { max: TEXT_MAX, required: true, area: true }));
    bodyEl.appendChild(textField('expected', '預期與實際', { max: TEXT_MAX, area: true, optionalText: '（選填）' }));
    bodyEl.appendChild(h('div', { className: 'ir-field' }, [renderRecordingBox()]));
    bodyEl.appendChild(h('div', { className: 'ir-field' }, [renderShotBox()]));
    bodyEl.appendChild(h('div', { className: 'ir-field' }, [renderTraceBox()]));
    bodyEl.appendChild(textField('otherTraces', '其他追蹤碼', { max: 200, area: false, optionalText: '（選填，最多 5 個，以逗號或換行分開）' }));
    bodyEl.appendChild(renderInfoDetails());

    var submitBtn = h('button', { type: 'button', className: 'ir-btn ir-btn-primary', 'data-testid': 'issue-report-submit', text: state.submitting ? '送出中' : '送出', onclick: submit });
    if (state.submitting || isRecording()) submitBtn.disabled = true;
    footerEl.appendChild(h('button', { type: 'button', className: 'ir-btn ir-btn-ghost', text: '取消', onclick: close }));
    footerEl.appendChild(submitBtn);
  }

  function validate() {
    var errors = {};
    if (!draft.category) errors.category = '請選擇一項';
    if (!moduleText(draft.module)) errors.module = '請選擇一項';
    if (!draft.impact) errors.impact = '請選擇一項';
    if (!draft.summary.trim()) errors.summary = '請填寫這一欄';
    if (!draft.description.trim()) errors.description = '請填寫這一欄';
    var others = draft.otherTraces.split(/[,，\n]/).map(function (t) { return t.trim(); }).filter(Boolean);
    if (others.length > OTHER_TRACES_MAX) errors.otherTraces = '最多 5 個追蹤碼';
    else {
      var bad = others.filter(function (t) { return !TRACE_PATTERN.test(t); })[0];
      if (bad) errors.otherTraces = '追蹤碼格式不正確：' + bad;
    }
    if (shots.length && !draft.consent) errors.consent = '請先同意提供截圖，或移除截圖';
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
        state.banner = { kind: 'error', text: '回報太頻繁，請稍後再試。' };
      } else if (state.proto === 'offline') {
        /* 07-05 §邊界情況：請求沒有送達時只有說明，沒有追蹤碼那一行。 */
        state.banner = { kind: 'error', text: '平台暫時沒有回應，請稍後再試。' };
      } else if (state.proto === 'server-error') {
        state.banner = { kind: 'error', text: '平台暫時沒有回應，請稍後再試。', trace: '7d3e19b4' };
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
          page: currentPageName(), time: '剛剛', fullTime: '剛剛',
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
      h('h3', { text: '已收到回報' }),
      h('p', null, ['回報編號 ', h('span', { className: 'ir-mono', text: state.lastSubmittedId })]),
      h('p', { text: '之後可以在「我的回報」查看處理狀態' }),
      h('div', { className: 'ir-success-actions' }, [
        h('button', { type: 'button', className: 'ir-btn ir-btn-ghost', text: '關閉', onclick: close }),
        h('button', { type: 'button', className: 'ir-btn ir-btn-primary', text: '查看我的回報', onclick: function () { switchTab('mine'); tabMine.focus(); } })
      ])
    ]));
  }

  // ── 我的回報 ─────────────────────────────────────────────────
  function chip(status) {
    return h('span', { className: 'ir-chip ' + STATUS[status].cls, text: STATUS[status].label });
  }
  function labelOf(list, value) {
    var hit = list.filter(function (o) { return o.value === value; })[0];
    return hit ? hit.label : '';
  }

  function renderMine() {
    var reports = state.proto === 'no-reports' ? [] : myReports;
    if (state.mineView === 'detail') {
      var report = reports.filter(function (r) { return r.id === state.mineDetailId; })[0];
      if (report) { renderMineDetail(report); return; }
      state.mineView = 'list';
    }
    /* 07-05 §邊界情況：議題追蹤沒有回應 → 清單顯示上一次取得的狀態，上方顯示「狀態暫時無法更新」。 */
    if (state.proto === 'stale' && reports.length) {
      bodyEl.appendChild(h('div', { className: 'ir-banner ir-banner-warning', role: 'status' }, [icon('alert'), h('div', { className: 'ir-banner-body' }, [h('p', { text: '狀態暫時無法更新' })])]));
    }
    if (!reports.length) {
      bodyEl.appendChild(h('div', { className: 'ir-empty' }, [
        h('p', { text: '你還沒有回報過問題' }),
        h('button', { type: 'button', className: 'ir-btn ir-btn-primary', text: '回報問題', onclick: function () { switchTab('new'); tabNew.focus(); } })
      ]));
      return;
    }
    var list = h('ul', { className: 'ir-list', 'aria-label': '我的回報' });
    reports.forEach(function (r) {
      list.appendChild(h('li', null, [h('button', {
        type: 'button', className: 'ir-row', 'data-report-id': r.id,
        onclick: function () {
          state.mineScroll = bodyEl.scrollTop;
          state.mineView = 'detail';
          state.mineDetailId = r.id;
          render();
          bodyEl.scrollTop = 0;
          var back = bodyEl.querySelector('[data-back]');
          if (back) back.focus();
        }
      }, [
        h('span', { className: 'ir-row-top' }, [h('span', { className: 'ir-mono', text: r.id }), chip(r.status), h('span', { className: 'ir-row-summary', text: r.summary })]),
        h('span', { className: 'ir-row-meta', text: [labelOf(CATEGORIES, r.category), moduleText(r.module), r.time].join(' · ') })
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
    } }, [icon('back'), '返回清單']);
    bodyEl.appendChild(back);
    bodyEl.appendChild(h('div', { className: 'ir-detail-head' }, [h('span', { className: 'ir-mono', text: r.id }), chip(r.status)]));
    bodyEl.appendChild(h('h3', { className: 'ir-detail-title', text: r.summary }));
    var rows = [
      ['類別', labelOf(CATEGORIES, r.category)],
      [moduleText(), moduleText(r.module)],
      ['影響程度', labelOf(IMPACTS, r.impact)],
      ['問題描述', r.description]
    ];
    if (r.expected) rows.push(['預期與實際', r.expected]);
    if (r.traces.length) rows.push(['追蹤碼', r.traces.join('、')]);
    rows.push(['頁面', r.page], ['回報時間', r.fullTime]);
    var dl = h('dl', { className: 'ir-dl' });
    rows.forEach(function (row) { dl.appendChild(h('dt', { text: row[0] })); dl.appendChild(h('dd', { text: row[1] })); });
    /* 07-05 §查看我的回報 第 3 條：有錄製 → 回放；過期 → 「錄製已超過保存期限」；被刪除 → 「錄製已刪除」。 */
    if (r.recording.state !== 'none') {
      dl.appendChild(h('dt', { text: '錄製' }));
      var dd = h('dd');
      if (r.recording.state === 'attached') {
        dd.appendChild(h('button', { type: 'button', className: 'ir-btn ir-btn-ghost ir-btn-sm', 'aria-expanded': state.replayOpen ? 'true' : 'false', text: '回放（' + fmt(r.recording.seconds) + '）', onclick: function () {
          if (state.replayOpen) stopReplay(); else state.replayOpen = true;
          render();
        } }));
        if (state.replayOpen) { currentReplay = renderReplay(r.recording.seconds); dd.appendChild(currentReplay); }
      } else {
        dd.textContent = r.recording.state === 'expired' ? '錄製已超過保存期限' : '錄製已刪除';
      }
      dl.appendChild(dd);
    }
    /* 第 4 條：有截圖 → 縮圖；過期或被系統管理員刪除 → 換成文字。 */
    var shotState = (r.shots || { state: 'none' }).state;
    if (shotState !== 'none') {
      dl.appendChild(h('dt', { text: '截圖' }));
      dl.appendChild(h('dd', null, [
        shotState === 'attached' ? renderShots(r.shots.items || sampleShots(r.shots.samples), dialog)
          : shotState === 'expired' ? '截圖已超過保存期限' : '截圖已刪除'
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
    var cancelBtn = h('button', { type: 'button', className: 'ir-btn ir-btn-ghost', text: '取消', onclick: dismiss });
    var startBtn = h('button', { type: 'button', className: 'ir-btn ir-btn-primary', text: '開始錄製', onclick: function () {
      mini.remove();
      startRecording();
    } });
    var box = h('section', { className: 'ir-dialog ir-mini', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'irRecTitle', 'aria-describedby': 'irRecDesc' }, [
      h('h2', { className: 'ir-title', id: 'irRecTitle', text: '錄製操作' }),
      h('p', { id: 'irRecDesc', text: '接下來的操作會被錄下來，最長 5 分鐘。任務資料的內容與你輸入的文字不會被錄。' }),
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
    state.banner = auto ? { kind: 'info', text: '錄製已達 5 分鐘上限，已自動停止' } : null;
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
        h('span', { text: '錄製中' }),
        pillTime,
        h('button', { type: 'button', className: 'ir-btn ir-btn-danger ir-btn-sm', text: '停止', onclick: function () { stopRecording(false); } })
      ]);
      document.body.appendChild(pill);
    }
    pill.classList.add('show');
    tick();
    if (!pillTimer) pillTimer = window.setInterval(tick, 1000);
  }
  function hidePill() {
    if (pillTimer) { window.clearInterval(pillTimer); pillTimer = null; }
    if (pill) pill.classList.remove('show');
  }
  function tick() {
    var elapsed = recordingElapsed();
    if (elapsed >= MAX_RECORDING_SECONDS) { stopRecording(true); return; }
    pillTime.textContent = fmt(elapsed) + ' / ' + fmt(MAX_RECORDING_SECONDS);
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

  /* 介面語言換了（包含頁面載入後才套用記住的語言）：開著的視窗跟著換模組的字。 */
  new MutationObserver(function () {
    if (overlay && overlay.classList.contains('show')) redrawForm();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

  /* 原型專用：`sim_report` 一進頁就打開回報視窗。`new` 新回報、`shots` 已附 4 張示範截圖、`mine` 我的回報。 */
  var simReport = new URLSearchParams(window.location.search).get('sim_report');
  if (simReport === 'new' || simReport === 'shots' || simReport === 'mine') {
    if (simReport !== 'mine') draft = emptyDraft();
    draft.module = draft.module || moduleOfPage();
    if (simReport === 'shots') shots = sampleShots(4);
    open({ trigger: document.getElementById('issueReportBtn') });
    if (simReport === 'mine') switchTab('mine');
  }

  window.LabelSuiteIssueReport = {
    open: open,
    renderTraceLine: renderTraceLine,
    renderReplay: renderReplay,
    renderShots: renderShots,
    sampleShots: sampleShots,
    moduleText: moduleText,
    MODULE_VALUES: MODULES.map(function (item) { return item.value; }),
    bindEntries: bindEntries
  };
})();
