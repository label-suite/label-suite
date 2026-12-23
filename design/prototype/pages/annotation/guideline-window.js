/* guideline-window.js
 * 標記清單上的指南視窗（規格 04-01 §試標歷史回饋 第 5～7、9 條，Q53）：和工作區進場時的說明視窗同一種，
 * 依序放每一份 Markdown 的全文；帶了段落就捲過去並標示。說明內容（純文字那一段）的示範資料只在工作區，這裡沒有。
 *
 * Markdown 的轉換是 annotation-workspace.config.js 那一份的複本（同名函式）：那支檔案一載入就會啟動整個工作區，
 * 不能在這裡引用。安全規則要一起改：文字一律先跳脫、只收 http(s)／mailto／相對位址、瀏覽器讀不懂的位址當純文字、
 * 其他網站的圖片不載入，改成連結。
 */
(function (global) {
  'use strict';

  var TEXT = {
    zh: { title: '任務說明', close: '關閉任務說明', externalImage: '在新分頁開啟圖片' },
    en: { title: 'Task Guideline', close: 'Close task guideline', externalImage: 'Open image in a new tab' },
  };
  var lang = 'zh';

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function isSafeMarkdownUrl(url) {
    return /^(https?:\/\/|mailto:|\.{0,2}\/|#)/i.test(url) && URL.canParse(url, window.location.href);
  }
  function markdownImage(src, alt) {
    if (new URL(src, window.location.href).origin === window.location.origin) return '<img src="' + src + '" alt="' + alt + '">';
    return '<a href="' + src + '" target="_blank" rel="noopener noreferrer">' + (alt.trim() || TEXT[lang].externalImage) + '</a>';
  }
  function markdownLink(href, label) {
    var newTab = /^(#|mailto:)/i.test(href) ? '' : ' target="_blank" rel="noopener noreferrer"';
    return '<a href="' + href + '"' + newTab + '>' + label.replace(/<\/?a\b[^>]*>/g, '') + '</a>';
  }
  function slugifyHeading(text) {
    var slug = String(text)
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '');
    return slug || 'section';
  }
  function headingAnchorId(text, used) {
    var base = slugifyHeading(text);
    var candidate = base;
    var suffix = 2;
    while (used.has(candidate)) {
      candidate = base + '-' + suffix;
      suffix += 1;
    }
    used.add(candidate);
    return candidate;
  }
  function renderMarkdownInline(text) {
    var out = escapeHtml(text);
    out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
    out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, function (_m, alt, src) {
      return isSafeMarkdownUrl(src) ? markdownImage(src, alt) : alt;
    });
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_m, label, href) {
      return isSafeMarkdownUrl(href) ? markdownLink(href, label) : label;
    });
    return out;
  }
  function renderMarkdown(source, headings) {
    var lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
    var html = '';
    var list = null;
    var para = [];
    var seenHeadingIds = new Set();
    function flushPara() {
      if (para.length) html += '<p>' + renderMarkdownInline(para.join(' ')) + '</p>';
      para = [];
    }
    function flushList() {
      if (list) html += '</' + list + '>';
      list = null;
    }
    var fence = null;
    var table = null;
    function flushTable() {
      if (table) html += '</tbody></table>';
      table = null;
    }
    function splitTableRow(line) {
      return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (cell) {
        return cell.trim();
      });
    }
    lines.forEach(function (line, index) {
      if (fence) {
        if (/^\s*```/.test(line)) {
          html += '<pre><code>' + escapeHtml(fence.join('\n')) + '</code></pre>';
          fence = null;
        } else {
          fence.push(line);
        }
        return;
      }
      if (/^\s*```/.test(line)) {
        flushPara(); flushList(); flushTable();
        fence = [];
        return;
      }
      var isTableRow = /^\s*\|.*\|\s*$/.test(line);
      if (isTableRow) {
        flushPara(); flushList();
        if (!table) {
          /* A table starts only with a header row followed by a |---| rule. */
          if (!/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(lines[index + 1] || '')) {
            para.push(line.trim());
            return;
          }
          table = { headerDone: false };
          html += '<table><thead><tr>' + splitTableRow(line).map(function (cell) {
            return '<th>' + renderMarkdownInline(cell) + '</th>';
          }).join('') + '</tr></thead><tbody>';
          return;
        }
        if (!table.headerDone) { table.headerDone = true; return; }
        html += '<tr>' + splitTableRow(line).map(function (cell) {
          return '<td>' + renderMarkdownInline(cell) + '</td>';
        }).join('') + '</tr>';
        return;
      }
      flushTable();
      var heading = /^(#{1,3})\s+(.+)$/.exec(line);
      var bullet = /^\s*[-*]\s+(.+)$/.exec(line);
      var ordered = /^\s*\d+\.\s+(.+)$/.exec(line);
      if (heading) {
        flushPara(); flushList();
        var level = heading[1].length;
        var anchorId = headingAnchorId(heading[2], seenHeadingIds);
        if (headings) headings.push({ title: heading[2].trim(), id: anchorId });
        html += '<h' + level + ' id="' + escapeHtml(anchorId) + '">' + renderMarkdownInline(heading[2]) + '</h' + level + '>';
      } else if (bullet || ordered) {
        flushPara();
        var tag = bullet ? 'ul' : 'ol';
        if (list !== tag) { flushList(); list = tag; html += '<' + tag + '>'; }
        html += '<li>' + renderMarkdownInline((bullet || ordered)[1]) + '</li>';
      } else if (!line.trim()) {
        flushPara(); flushList();
      } else {
        flushList();
        para.push(line.trim());
      }
    });
    if (fence) html += '<pre><code>' + escapeHtml(fence.join('\n')) + '</code></pre>';
    flushPara(); flushList(); flushTable();
    return html;
  }
  function markdownFiles(files) {
    return files.filter(function (file) { return file.type === 'markdown'; });
  }

  /* 引用的標題在哪一份、哪一個錨點；找不到回傳 null，呼叫端就把引用寫成純文字（第 7 條）。
     只提供給審核員的那一組說明不在 files 裡，所以一樣找不到。 */
  function findSection(files, title) {
    var found = null;
    markdownFiles(files).some(function (file, index) {
      var headings = [];
      renderMarkdown(file.content, headings);
      var hit = headings.filter(function (heading) { return heading.title === title; })[0];
      if (hit) found = { doc: index, id: hit.id };
      return !!hit;
    });
    return found;
  }

  function headingIn(doc, id) {
    return Array.prototype.filter.call(doc.querySelectorAll('[id]'), function (el) { return el.id === id; })[0] || null;
  }

  /* 同一份說明裡的標題連結在視窗裡捲過去，不換網址。 */
  function onBodyClick(event) {
    var link = event.target.closest('a[href^="#"]');
    if (!link) return;
    event.preventDefault();
    var id = link.getAttribute('href').slice(1);
    try { id = decodeURIComponent(id); } catch (e) { /* 照原樣找 */ }
    var heading = headingIn(link.closest('[data-guideline-doc]'), id);
    if (!heading) return;
    heading.setAttribute('tabindex', '-1');
    heading.scrollIntoView({ block: 'start' });
    heading.focus({ preventScroll: true });
  }

  /* 焦點在標題上（tabindex="-1"）時，modal-focus.js 認不出它是不是最後一個；後面沒有連結就繞回「關閉」，
     不然 Tab 會走出視窗。 */
  function onBodyKeydown(event) {
    if (event.key !== 'Tab' || event.shiftKey) return;
    var active = document.activeElement;
    var hasNext = Array.prototype.some.call(event.currentTarget.querySelectorAll('a[href]'), function (link) {
      return active.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING;
    });
    if (hasNext) return;
    event.preventDefault();
    event.stopPropagation();
    document.getElementById('guidelineWindowClose').focus();
  }

  /* options：{ section, lang, trigger }。沒有 section 就停在最上面。 */
  function open(files, options) {
    lang = options.lang === 'en' ? 'en' : 'zh';
    var modal = document.getElementById('guidelineWindow');
    var body = document.getElementById('guidelineWindowBody');
    var closeBtn = document.getElementById('guidelineWindowClose');
    document.getElementById('guidelineWindowTitle').textContent = TEXT[lang].title;
    closeBtn.setAttribute('aria-label', TEXT[lang].close);
    /* innerHTML 只收 escapeHtml() 與 renderMarkdown() 的輸出。 */
    body.innerHTML = markdownFiles(files).map(function (file) {
      return '<section data-guideline-doc><div class="guideline-md-file-name">' + escapeHtml(file.name) + '</div>' +
        renderMarkdown(file.content) + '</section>';
    }).join('');
    body.onclick = onBodyClick;
    body.onkeydown = onBodyKeydown;

    function close() {
      modal.classList.remove('show');
      modal.setAttribute('aria-hidden', 'true');
      global.LabelSuiteModalFocus.close(modal);
      body.textContent = '';
    }
    closeBtn.onclick = close;
    modal.onclick = function (event) { if (event.target === modal) close(); };
    modal.classList.add('show');
    modal.setAttribute('aria-hidden', 'false');
    global.LabelSuiteModalFocus.open(modal, { trigger: options.trigger, onClose: close });
    body.scrollTop = 0;

    var target = options.section && headingIn(body.querySelectorAll('[data-guideline-doc]')[options.section.doc], options.section.id);
    if (!target) return;
    target.classList.add('guideline-target');
    target.setAttribute('aria-current', 'location');
    target.setAttribute('tabindex', '-1');
    global.requestAnimationFrame(function () {
      target.scrollIntoView({ block: 'center', behavior: 'auto' });
      target.focus({ preventScroll: true });
    });
  }

  global.LabelSuiteGuidelineWindow = { findSection: findSection, open: open };
})(window);
