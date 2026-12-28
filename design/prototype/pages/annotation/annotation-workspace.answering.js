/* annotation-workspace.answering.js
 * 標記員作答時多出來的三件事（#1416，照 #778 的裁定）：用鍵盤圈選原文、刪除實體時說明連帶刪了
 * 幾筆三元組、整合預覽裡再圈一次已標的實體只當成選取。審核員的修正區共用同一套圈選，三件都不加。
 *
 * 規則照規格 04-02 §整合模式、§不用滑鼠圈選。由 annotation-workspace.spans.js 與
 * annotation-workspace.config.js 呼叫，必須在它們之前載入；文案在 annotation-workspace.config.js 的 I18N。
 * 手指圈選要靠系統的選取把手，原型做不出來。
 */
(function () {
  'use strict';

  function isAnnotator() {
    return document.getElementById('wsRoot').dataset.role === 'annotator';
  }
  function samePlace(a, b) {
    return a.start != null && a.start === b.start && a.end === b.end && sameUttId(a, b);
  }

  /* ── 游標在文字裡怎麼走 ─────────────────────────────────────────
     和唯讀的文字框相同：行是畫面上折出來的行，所以從瀏覽器畫出來的位置讀。
     游標是 { index, upstream, x }：upstream 是停在折行的行尾（下一行從同一個索引開始）；x 是上下移動瞄準的位置。 */
  function nextIndex(text, index) { return index + (text.codePointAt(index) > 0xffff ? 2 : 1); }
  function previousIndex(text, index) { return index - (index >= 2 && text.codePointAt(index - 2) > 0xffff ? 2 : 1); }

  function boxesIn(block) {
    var nodes = [];
    var length = 0;
    var walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      nodes.push({ node: walker.currentNode, start: length });
      length += walker.currentNode.nodeValue.length;
    }
    var range = document.createRange();
    return function (index) {
      if (index >= length) return null;
      var found = nodes.filter(function (each) { return each.start <= index; }).pop();
      range.setStart(found.node, index - found.start);
      range.setEnd(found.node, nextIndex(found.node.nodeValue, index - found.start));
      var rects = range.getClientRects();
      return rects[rects.length - 1] || null;
    };
  }
  function sameLine(a, b) {
    if (!a || !b) return true;
    var middle = (b.top + b.bottom) / 2;
    return a.top < middle && middle < a.bottom;
  }
  /* 游標旁邊的那個字：平常是後面那一個，行尾與文末是前面那一個。 */
  function besideOf(text, cursor) {
    return (cursor.upstream || cursor.index >= text.length) && cursor.index > 0 ? previousIndex(text, cursor.index) : cursor.index;
  }
  function lineOf(text, box, at) {
    var own = box(at);
    var first = at;
    while (first > 0 && text[first - 1] !== '\n' && sameLine(own, box(previousIndex(text, first)))) first = previousIndex(text, first);
    var last = at;
    while (text[last] !== '\n' && nextIndex(text, last) < text.length && sameLine(own, box(nextIndex(text, last)))) last = nextIndex(text, last);
    return { first: first, last: last };
  }
  function lineEnd(text, last) {
    if (text[last] === '\n') return { index: last, upstream: false };
    var index = nextIndex(text, last);
    return { index: index, upstream: index < text.length };
  }
  function nearestIn(text, box, at, x) {
    var line = lineOf(text, box, at);
    var best = { index: line.first, upstream: false };
    var distance = Infinity;
    function offer(place, edge) {
      if (edge == null || Math.abs(edge - x) >= distance) return;
      best = place;
      distance = Math.abs(edge - x);
    }
    for (var index = line.first; index <= line.last; index = nextIndex(text, index)) {
      offer({ index: index, upstream: false }, (box(index) || {}).left);
    }
    if (text[line.last] !== '\n') offer(lineEnd(text, line.last), (box(line.last) || {}).right);
    return best;
  }
  function vertical(text, box, cursor, up) {
    var beside = besideOf(text, cursor);
    var own = box(beside) || {};
    var x = cursor.x != null ? cursor.x : beside < cursor.index ? own.right : own.left;
    var line = lineOf(text, box, beside);
    if (up && line.first === 0) return { index: 0, upstream: false, x: x };
    var next = up ? previousIndex(text, line.first) : nextIndex(text, line.last);
    if (next >= text.length) return { index: text.length, upstream: false, x: x };
    return Object.assign(nearestIn(text, box, next, x), { x: x });
  }
  function moveCursor(text, box, cursor, key) {
    function place(index) { return { index: index, upstream: false, x: null }; }
    if (key === 'ArrowLeft') return place(cursor.index === 0 ? 0 : previousIndex(text, cursor.index));
    if (key === 'ArrowRight') return place(cursor.index >= text.length ? text.length : nextIndex(text, cursor.index));
    if (key === 'ArrowUp' || key === 'ArrowDown') return vertical(text, box, cursor, key === 'ArrowUp');
    if (key === 'Home') return place(lineOf(text, box, besideOf(text, cursor)).first);
    if (key === 'End') return Object.assign(lineEnd(text, lineOf(text, box, besideOf(text, cursor)).last), { x: null });
    return null;
  }

  /* 2px 的游標線掛在旁邊那個字上，不佔文字的位置。 */
  function drawCursor(block, text, cursor) {
    var start = besideOf(text, cursor);
    var walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    var offset = 0;
    while (walker.nextNode()) {
      var node = walker.currentNode;
      if (start < offset + node.nodeValue.length) {
        var letter = node.splitText(start - offset);
        letter.splitText(nextIndex(text, start) - start);
        var line = document.createElement('span');
        line.className = 'ws-span-cursor';
        line.setAttribute('data-testid', 'span-cursor');
        line.setAttribute('data-side', start < cursor.index ? 'after' : 'before');
        letter.parentNode.replaceChild(line, letter);
        line.appendChild(letter);
        line.scrollIntoView({ block: 'nearest' });
        return;
      }
      offset += node.nodeValue.length;
    }
  }

  /* 原文是一個 Tab 停留點。`paint(selection)` 重畫這一塊，selection 是 null 時畫回原本的圈選；
     Enter 等於放開滑鼠，交給 `onSelect`，之後整塊會重建，焦點與游標接到新的那一塊。 */
  function addKeyboard(entry, parent, label, paint, onSelect) {
    if (!isAnnotator()) return entry;
    var block = entry.block;
    var text = entry.source.text;
    var cursor = { index: 0, upstream: false, x: null };
    var anchor = 0;
    var shown = false;
    var help = document.createElement('p');
    help.className = 'ws-span-help';
    help.id = 'wsSpanHelp' + document.querySelectorAll('#annotationPreview .ws-span-help').length + '-' + (entry.source.segment || 0);
    help.setAttribute('data-testid', 'span-keyboard-help');
    help.textContent = t('wsKeyboardHelp');
    block.setAttribute('role', 'textbox');
    block.setAttribute('aria-readonly', 'true');
    block.setAttribute('aria-multiline', 'true');
    block.setAttribute('aria-label', label);
    block.setAttribute('aria-describedby', help.id);
    parent.appendChild(help);

    function isLocked() {
      return getComputedStyle(block).pointerEvents === 'none' ||
        document.querySelector('[data-testid="ws-annotator-finalized-notice"]') !== null;
    }
    function range() { return { start: Math.min(anchor, cursor.index), end: Math.max(anchor, cursor.index) }; }
    function draw() {
      var taken = range();
      block.textContent = '';
      paint(shown && taken.start < taken.end ? taken : null);
      if (shown && text) drawCursor(block, text, cursor);
      help.classList.toggle('is-shown', shown);
    }
    function take() {
      var taken = range();
      var raw = text.slice(taken.start, taken.end);
      var words = raw.trim(); /* 和滑鼠一樣，頭尾的空白不算 */
      if (!words) { anchor = cursor.index; draw(); return; }
      var start = taken.start + raw.indexOf(words);
      var found = { text: words, start: start, end: start + words.length };
      if (entry.source.segment !== null) found.segment = entry.source.segment;
      var order = Array.prototype.indexOf.call(document.querySelectorAll('#annotationPreview .ws-span-text'), block);
      onSelect(found);
      var rebuilt = document.querySelectorAll('#annotationPreview .ws-span-text')[order];
      if (rebuilt && rebuilt.showCursor) rebuilt.showCursor(cursor);
    }

    block.showCursor = function (place) {
      cursor = Object.assign({}, place, { x: null });
      anchor = cursor.index;
      block.tabIndex = 0;
      block.focus({ preventScroll: true });
      shown = true;
      draw();
    };
    block.addEventListener('focus', function () {
      shown = block.matches(':focus-visible') && !isLocked();
      draw();
    });
    block.addEventListener('blur', function () {
      if (!shown) return;
      shown = false;
      anchor = cursor.index;
      draw();
    });
    block.addEventListener('keydown', function (event) {
      if (event.altKey || event.ctrlKey || event.metaKey || isLocked()) return;
      var taken = range();
      var selects = taken.start < taken.end;
      var next = moveCursor(text, boxesIn(block), cursor, event.key);
      if (next) {
        event.preventDefault();
        /* 沒有按 Shift 時，左右鍵走到選取的兩端。 */
        if (!event.shiftKey && selects && event.key === 'ArrowLeft') next = { index: taken.start, upstream: false, x: null };
        if (!event.shiftKey && selects && event.key === 'ArrowRight') next = { index: taken.end, upstream: false, x: null };
        cursor = next;
        if (!event.shiftKey) anchor = cursor.index;
        shown = true;
        draw();
      } else if (selects && event.key === 'Enter') {
        event.preventDefault();
        take();
      } else if (selects && event.key === 'Escape') {
        event.preventDefault();
        anchor = cursor.index;
        draw();
      }
    });
    /* 掛進頁面之後才知道勾了「無法判定」或已定稿沒有：按不到的原文不是停留點。 */
    queueMicrotask(function () { if (!isLocked()) block.tabIndex = 0; });
    return entry;
  }

  /* ── 整合預覽：再圈一次已標的實體 ───────────────────────────────
     起點、終點與段落都相同，只當成目前的選取，給 E1、E2 用：不新增、不說明，選定的類型留著。 */
  function isMarkedAgain(found, among) {
    return isAnnotator() && state.selectedOutputTypes.indexOf('relation_identification') >= 0 &&
      among.some(function (entity) { return samePlace(entity, found); });
  }

  /* ── 整合預覽：刪除實體 ─────────────────────────────────────────
     用到它的三元組一起刪，看位置與段落；沒有位置的一端不算，同一段還有另一個實體時三元組留著。 */
  var cascade = null;
  function uses(triple, entity) {
    return samePlace({ start: triple.subjStart, end: triple.subjEnd, segment: triple.subjSegment, utt_id: triple.subjUttId }, entity) ||
      samePlace({ start: triple.objStart, end: triple.objEnd, segment: triple.objSegment, utt_id: triple.objUttId }, entity);
  }
  function deleteEntity(container, index) {
    var entity = state.previewEntities[index];
    state.previewEntities.splice(index, 1);
    var before = state.previewTriples.length;
    if (!state.previewEntities.some(function (other) { return samePlace(other, entity); })) {
      state.previewTriples = state.previewTriples.filter(function (triple) { return !uses(triple, entity); });
      ['e1', 'e2'].forEach(function (slot) {
        if (state.relDraft[slot] && samePlace(state.relDraft[slot], entity)) state.relDraft[slot] = null;
      });
    }
    /* 那一句留到下一次新增或刪除實體，或換筆為止：清單變了就不再寫。 */
    cascade = { count: before - state.previewTriples.length, entities: JSON.stringify(state.previewEntities), record: state.datasetRawFirstRow };
    renderAbsaUnifiedPreview_refresh(container);
    var rows = container.querySelectorAll('[data-testid="ws-er-entity-delete"]');
    var next = rows[Math.min(index, rows.length - 1)] || container.querySelector('.ws-span-text');
    if (next) next.focus({ preventScroll: true });
  }
  function appendCascadeNote(host) {
    if (!isAnnotator() || !cascade || !cascade.count) return;
    if (cascade.record !== state.datasetRawFirstRow || cascade.entities !== JSON.stringify(state.previewEntities)) return;
    var note = document.createElement('p');
    note.className = 'ws-cascade-note';
    note.setAttribute('role', 'status');
    note.setAttribute('data-testid', 'ws-entity-cascade');
    note.textContent = t('wsEntityCascade').replace('{n}', cascade.count);
    host.appendChild(note);
  }

  window.LabelSuiteWorkspaceAnswering = {
    isAnnotator: isAnnotator,
    addKeyboard: addKeyboard,
    isMarkedAgain: isMarkedAgain,
    deleteEntity: deleteEntity,
    appendCascadeNote: appendCascadeNote
  };
})();
