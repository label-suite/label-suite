/* 隱私政策與使用條款的同意（規格 07-06、label-suite/label-suite#1243）。
 *
 * 登入、註冊、設定密碼、同意畫面與個人設定共用的三件事：畫面文字、政策連結、
 * 勾選框。字面照規格 07-06 §畫面文字；#962 的 gate 紀錄另外定的（英文按鈕
 * 大小寫、個人設定的英文標題與副標）以紀錄為準。
 *
 * 真實產品由部署設定與後端決定；prototype 用網址參數模擬（docs/prototype/
 * navigation.mdx §模擬旗標）。沒帶參數 = 兩份文件都有設定：
 *   sim_policy=off|privacy|terms          兩個網址都沒設定／只設定其中一份
 *   sim_consent=first|updated             還沒同意過／同意過 v1、目前是 v2
 *   sim_consent_submit=loading|changed|error
 *                                         按送出之後：停在送出中／剛好改版／
 *                                         平台沒有回應（後兩種只發生一次）
 *                                         sim_seeder=1 = Seeder 管理員，個人設定不顯示撤回說明（Q24） */
(function (window) {
  'use strict';

  var params = new URLSearchParams(window.location.search);

  var DOC_SETS = { off: [], privacy: ['privacy'], terms: ['terms'] };
  var simPolicy = params.get('sim_policy');
  var docs = Object.prototype.hasOwnProperty.call(DOC_SETS, simPolicy) ? DOC_SETS[simPolicy] : ['privacy', 'terms'];

  /* 部署單位的網站；example.org 是保留給示範用的網域。 */
  var URLS = { privacy: 'https://example.org/privacy', terms: 'https://example.org/terms' };

  var simConsent = params.get('sim_consent');
  var consentState = simConsent === 'first' || simConsent === 'updated' ? simConsent : null;

  /* Seeder 管理員的帳號由部署平台的人建立，撤回是平台之外的事，所以不顯示撤回說明。 */
  var isSeeder = params.get('sim_seeder') === '1';

  var version = { previous: 'v1', current: 'v2' };

  var TEXT = {
    zh: {
      docNames: { privacy: '隱私政策', terms: '使用條款' },
      docJoin: '與',
      newTab: '（在新分頁開啟）',
      agree: '我已閱讀並同意{docs}',
      notChecked: '請先勾選同意，才能繼續。',
      justChanged: '內容剛剛更新了，請重新閱讀並勾選同意。',
      title: '請先同意{docs}',
      introFirst: '開始使用前，請閱讀以下文件並勾選同意。',
      introUpdated: '內容已更新，請重新閱讀並勾選同意。',
      version: '版本 {version}',
      accept: '同意並繼續',
      decline: '不同意並登出',
      declineNote: '不同意時會登出，帳號與資料都會保留，下次登入時再問一次。要刪除帳號，請聯絡系統管理員。',
      noResponse: '平台暫時沒有回應，請稍後再試。',
      loading: '載入中',
      profileTitle: '{docs}',
      profileDesc: '查看你同意過的版本與時間',
      profileAgreed: '你在 {time} 同意了版本 {version}。',
      profileOutdated: '目前的版本是 {version}，下次登入時會請你同意。',
      profileWithdraw: '要撤回同意，請聯絡系統管理員刪除你的帳號。',
      profileNone: '你還沒有同意紀錄，下次登入時會請你同意。'
    },
    en: {
      docNames: { privacy: 'Privacy Policy', terms: 'Terms of Use' },
      docJoin: ' and the ',
      newTab: '(opens in a new tab)',
      agree: 'I have read and agree to the {docs}',
      notChecked: 'Please tick the box to agree before you continue.',
      justChanged: 'The documents were just updated. Please read them again and tick the box to agree.',
      justChangedOne: 'The document was just updated. Please read it again and tick the box to agree.',
      title: 'Please agree to the {docs}',
      introFirst: 'Before you start, please read the documents below and tick the box to agree.',
      introFirstOne: 'Before you start, please read the document below and tick the box to agree.',
      introUpdated: 'The documents have been updated. Please read them again and tick the box to agree.',
      introUpdatedOne: 'The document has been updated. Please read it again and tick the box to agree.',
      version: 'Version {version}',
      accept: 'Agree and Continue',
      decline: 'Decline and Sign Out',
      declineNote: 'If you decline, you will be signed out. Your account and data are kept, and you will be asked again next time you sign in. To delete your account, contact a system administrator.',
      noResponse: 'The platform is not responding. Please try again later.',
      loading: 'Loading',
      profileTitle: '{docs}',
      profileDesc: 'See which version you agreed to and when',
      profileAgreed: 'You agreed to version {version} on {time}.',
      profileOutdated: 'The current version is {version}. You will be asked to agree next time you sign in.',
      profileWithdraw: 'To withdraw your consent, ask a system administrator to delete your account.',
      profileNone: 'You have not agreed yet. You will be asked to agree next time you sign in.'
    }
  };
  /* 個人設定的標題是名稱，不是句子，英文用 and 而不是 and the（gate 紀錄）。 */
  var PROFILE_TITLE_JOIN = { zh: '與', en: ' and ' };

  function norm(lang) { return lang === 'en' ? 'en' : 'zh'; }

  function text(lang, key, values) {
    var t = TEXT[norm(lang)];
    var join = key === 'profileTitle' ? PROFILE_TITLE_JOIN[norm(lang)] : t.docJoin;
    var all = { docs: docs.map(function (d) { return t.docNames[d]; }).join(join) };
    Object.keys(values || {}).forEach(function (k) { all[k] = values[k]; });
    /* 只設定一份文件時，英文用單數的那一句（中文不分單複數，沒有 One 版本）。 */
    var sentence = (docs.length === 1 && t[key + 'One']) || t[key];
    return sentence.replace(/\{(\w+)\}/g, function (_, k) { return all[k]; });
  }

  /* 一份文件的連結：開新分頁，名稱後面接只給螢幕閱讀器的補充。 */
  function link(doc, lang) {
    var t = TEXT[norm(lang)];
    var a = document.createElement('a');
    a.className = 'policy-link';
    a.href = URLS[doc];
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.dataset.testid = 'policy-link-' + doc;
    a.textContent = t.docNames[doc];
    var extra = document.createElement('span');
    extra.className = 'policy-sr-only';
    extra.textContent = (norm(lang) === 'en' ? ' ' : '') + t.newTab;
    a.appendChild(extra);
    return a;
  }

  /* 頁尾：「隱私政策 · 使用條款」。功能關閉時整個頁尾不顯示。 */
  function paintFooter(host, lang) {
    host.hidden = docs.length === 0;
    host.replaceChildren();
    docs.forEach(function (doc, i) {
      if (i) host.append(' · ');
      host.append(link(doc, lang));
    });
  }

  /* 勾選框（註冊、設定密碼、同意畫面）。host 是送出鈕上方的空 .field。
   * 換語言時只重畫文字，<input> 不重建，所以已勾選的保持勾選；錯誤先清掉。
   * linksInTabOrder: false 給同意畫面：勾選框上方已經有同樣的連結，Tab 的順序
   * 要是「文件連結、勾選框、兩個按鈕」（規格 07-06 §鍵盤與螢幕閱讀器 第 2 條）。 */
  function mountCheckbox(host, options) {
    var linksInTabOrder = !options || options.linksInTabOrder !== false;
    var enabled = docs.length > 0;
    host.hidden = !enabled;

    var row = document.createElement('div');
    row.className = 'checkbox-row';
    var box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'checkbox';
    box.id = 'policyAgree';
    box.name = 'policy_agree';
    box.dataset.testid = 'policy-agree';
    box.setAttribute('aria-required', 'true');
    box.setAttribute('aria-describedby', 'policyAgreeError');
    var label = document.createElement('label');
    label.className = 'checkbox-label';
    label.htmlFor = box.id;
    var error = document.createElement('span');
    error.className = 'field-error';
    error.id = 'policyAgreeError';
    error.dataset.testid = 'policy-agree-error';
    error.setAttribute('role', 'alert');
    row.append(box, label);
    host.replaceChildren(row, error);

    function clearError() {
      box.classList.remove('error');
      box.removeAttribute('aria-invalid');
      error.classList.remove('visible');
      error.textContent = '';
    }

    function paint(lang) {
      var t = TEXT[norm(lang)];
      var parts = t.agree.split('{docs}');
      label.replaceChildren(parts[0]);
      docs.forEach(function (doc, i) {
        if (i) label.append(t.docJoin);
        var a = link(doc, lang);
        if (!linksInTabOrder) a.tabIndex = -1;
        label.append(a);
      });
      label.append(parts[1]);
      /* 名稱是完整的那一句，不混進連結的「（在新分頁開啟）」。 */
      box.setAttribute('aria-label', text(lang, 'agree'));
      clearError();
    }

    box.addEventListener('change', clearError);

    return {
      box: box,
      paint: paint,
      clearError: clearError,
      /* 功能關閉時不要求勾選。 */
      isMissing: function () { return enabled && !box.checked; },
      showError: function (lang, key) {
        box.classList.add('error');
        box.setAttribute('aria-invalid', 'true');
        error.textContent = text(lang, key);
        error.classList.add('visible');
      }
    };
  }

  /* 按下送出之後的結果：'loading'、'changed'、'error' 或 'ok'。
   * changed 與 error 只發生一次，再送一次就成功；loading 一直停著。 */
  var submitOutcome = params.get('sim_consent_submit');
  function takeSubmitOutcome() {
    var outcome = submitOutcome;
    if (outcome === 'loading') return outcome;
    submitOutcome = null;
    if (outcome === 'changed') {
      version = { previous: version.current, current: 'v3' };
      return outcome;
    }
    return outcome === 'error' ? outcome : 'ok';
  }

  /* 依瀏覽者裝置的時區顯示 YYYY-MM-DD HH:mm（規格 07-06 §個人設定的同意狀態）。 */
  function formatTime(iso) {
    var d = new Date(iso);
    function pad(n) { return String(n).padStart(2, '0'); }
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  /* 帶著同一組模擬參數去下一頁，示範才不會走到一半換了情境。 */
  function pageUrl(path, state) {
    var next = new URLSearchParams();
    if (docs.length < 2) next.set('sim_policy', simPolicy);
    if (state) next.set('sim_consent', state);
    var query = next.toString();
    return path + (query ? '?' + query : '');
  }

  window.LabelSuitePolicyConsent = {
    docs: docs,
    consentState: consentState,
    isSeeder: isSeeder,
    getVersion: function () { return version; },
    text: text,
    link: link,
    paintFooter: paintFooter,
    mountCheckbox: mountCheckbox,
    takeSubmitOutcome: takeSubmitOutcome,
    formatTime: formatTime,
    pageUrl: pageUrl
  };
})(window);
