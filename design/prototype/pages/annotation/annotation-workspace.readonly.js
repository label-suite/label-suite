/* annotation-workspace.readonly.js
 * 只能看的作答（#1501，照 #1317、#1319）：審核中、已定稿與回合已經結束時，標記員看得到、選得起文字，不能改。
 * 顏色和平常一樣，不變淡；不能用的控制項不出現，選到的標籤加上只給讀螢幕的「已選取」。
 *
 * 引擎照常畫出控制項，這裡把畫好的改成只能看，所以不看輸出類型的名稱，只看控制項的種類。
 * 由 annotation-workspace.config.js 呼叫，必須在它之前載入。
 */
(function () {
  'use strict';

  var UNUSABLE = [
    '.taxonomy-selected-path button', '.taxonomy-selector-trigger', '.taxonomy-selector-dialog', '.taxonomy-live',
    '[data-testid="ws-multi-label-limit-hint"]', '[data-testid="ws-free-text-limit"]', '.ws-span-help',
    '[data-testid^="ws-seq-span-delete"]', '[data-testid^="ws-er-entity-delete"]', '[data-testid^="ws-ri-triple-delete"]',
  ].join(',');
  /* 唯一還能按的：對話串的「顯示已標實體」「純文字」。 */
  var STILL_USABLE = '.dialogue-view-btn';

  function all(root, selector) { return Array.prototype.slice.call(root.querySelectorAll(selector)); }
  function remove(node) { if (node) node.remove(); }
  function removeWithTitle(node) {
    if (!node) return;
    var title = node.previousElementSibling;
    if (title && title.classList.contains('annotation-preview-task-title')) title.remove();
    node.remove();
  }

  /* 標籤畫成一般文字，不是按鈕，文字才選得到。 */
  function drawAsText(chip, chosenWord) {
    var text = document.createElement('span');
    text.className = chip.className;
    text.style.cssText = chip.style.cssText;
    text.style.cursor = 'auto';
    if (chip.dataset.testid) text.dataset.testid = chip.dataset.testid;
    while (chip.firstChild) text.appendChild(chip.firstChild);
    if (chip.getAttribute('aria-pressed') === 'true') {
      var chosen = document.createElement('span');
      chosen.className = 'sr-only';
      chosen.textContent = ' ' + chosenWord;
      text.appendChild(chosen);
    }
    chip.replaceWith(text);
  }

  /* 關係識別只留下已建立的三元組；一筆都沒有時整塊不出現。 */
  function keepOnlyTriples(preview) {
    all(preview, '[data-testid^="ws-ri-triple-type-btn"]').forEach(function (button) { remove(button.parentElement); });
    var slot = preview.querySelector('[data-testid="ws-ri-slot-e1"]');
    if (slot) {
      var slots = slot.parentElement;
      remove(preview.querySelector('[data-testid="ws-ri-e1-btn"]').parentElement);
      var hint = slots.previousElementSibling;
      removeWithTitle(hint);
      remove(slots);
    }
    all(preview, '.absa-relation-list').forEach(function (list) {
      if (list.querySelector('[data-testid^="ws-ri-triple-item"]')) return;
      var panel = list.parentElement;
      removeWithTitle(list);
      var divider = panel.previousElementSibling;
      if (!panel.textContent.trim() && divider && divider.classList.contains('annotation-preview-divider')) divider.remove();
    });
  }

  function apply(preview, chosenWord) {
    all(preview, UNUSABLE).forEach(remove);
    keepOnlyTriples(preview);

    all(preview, 'button.chip').forEach(function (chip) {
      var row = chip.parentElement;
      if (/^ws-(seq-label|er-type)-btn/.test(chip.dataset.testid || '')) {
        if (row) removeWithTitle(row);
      } else if (chip.classList.contains('chip--bypass') && chip.getAttribute('aria-pressed') !== 'true') {
        chip.remove();
        if (!row.children.length) row.remove();
      } else {
        drawAsText(chip, chosenWord);
      }
    });

    all(preview, 'input[type="range"], input[type="number"]').forEach(function (engineInput) {
      if (engineInput.dataset.sent !== undefined) return;
      /* 換成一份沒有引擎按鍵處理的，方向鍵才不會改到值。 */
      var input = engineInput.cloneNode(true);
      input.dataset.sent = input.value;
      engineInput.replaceWith(input);
    });
    /* 停用的滑桿會被瀏覽器畫成灰色，所以只是不能動。 */
    all(preview, 'input[type="range"]').forEach(function (slider) {
      slider.setAttribute('aria-disabled', 'true');
      slider.tabIndex = -1;
      slider.style.pointerEvents = 'none';
    });
    /* 記為「無法判定」的那一塊照樣變淡，題目的文字仍然選得起來。 */
    all(preview, '[style*="pointer-events"]').forEach(function (area) {
      if (area.type !== 'range') area.style.pointerEvents = '';
    });
    all(preview, 'input[type="number"], textarea').forEach(function (box) {
      box.readOnly = true;
      box.removeAttribute('placeholder');
    });
    /* 原文用系統的方式選取，不會變成待選的樣子。 */
    all(preview, '.ws-span-text[tabindex]').forEach(function (text) {
      ['tabindex', 'role', 'aria-multiline', 'aria-readonly', 'aria-describedby'].forEach(function (name) { text.removeAttribute(name); });
    });
  }

  var watching = null;
  var isOn = false;

  /* 開或關；開著的時候引擎重畫一塊（例如切換對話串的顯示方式），那一塊也照樣改。 */
  function set(preview, on, chosenWord) {
    if (watching) watching.disconnect();
    watching = null;
    isOn = on;
    if (!on) return;
    apply(preview, chosenWord);
    watching = new MutationObserver(function () {
      watching.disconnect();
      apply(preview, chosenWord);
      watching.observe(preview, { childList: true, subtree: true });
    });
    watching.observe(preview, { childList: true, subtree: true });
  }

  /* 只擋會改到作答的；按鍵照常往上傳，工作區的快捷鍵（儲存、送出、換筆）在文字框裡也要有作用。 */
  function refuse(event) {
    if (!isOn || !event.target.closest || event.target.closest(STILL_USABLE)) return;
    /* 滑桿沒有唯讀，用鍵盤還是會動，所以放回原來的值。 */
    if (event.target.type === 'range') event.target.value = event.target.dataset.sent;
    event.stopPropagation();
  }
  var preview = document.getElementById('annotationPreview');
  ['mouseup', 'click', 'input', 'change'].forEach(function (name) { preview.addEventListener(name, refuse, true); });

  window.LabelSuiteWorkspaceReadOnly = { set: set, isOn: function () { return isOn; } };
})();
