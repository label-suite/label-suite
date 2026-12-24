/* Shared list controls: filter buttons and sorting from the table head
 * (spec 03-01 §篩選按鈕, §表頭排序; label-suite/label-suite#1368). Styles are in list-controls.css.
 *
 * The page keeps its own state and draws its own rows; a control only reads and sets one value:
 *   filter(host, { label, options, get, set, lang })       one single-choice filter button
 *   sorting({ columns, get, set, lang, table, host })      sortable heads, the phone's button and the spoken line
 *   sortRows(rows, { kind, dir, value, tie, first })       rows in the order every list shares
 *   readSort(raw, columns, fallback) / writeSort(sort)     `<column>.<asc|desc>` in the address
 * `label` and `options` are functions, so a language switch only needs `render()`.
 */
(function (global) {
  'use strict';

  var WORDS = {
    zh: { colon: '：', clear: '清除{label}篩選', sort: '排序', sortLabel: '排序，{sort}', pick: '點選排序', sorted: '已依{label}排序：{dir}' },
    en: { colon: ': ', clear: 'Clear {label} filter', sort: 'Sort', sortLabel: 'Sort, {sort}', pick: 'Click to sort', sorted: 'Sorted by {label}: {dir}' }
  };
  var DIRECTIONS = {
    date: { zh: ['舊到新', '新到舊'], en: ['oldest first', 'newest first'] },
    name: { zh: ['筆劃少到多', '筆劃多到少'], en: ['fewest strokes first', 'most strokes first'] },
    text: { zh: ['A 到 Z', 'Z 到 A'], en: ['A to Z', 'Z to A'] },
    number: { zh: ['少到多', '多到少'], en: ['low to high', 'high to low'] }
  };
  var ICONS = {
    down: '<path d="m6 9 6 6 6-6"/>',
    remove: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    both: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
    asc: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
    desc: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
    sort: '<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="m21 8-4-4-4 4"/><path d="M17 4v16"/>'
  };

  function words(lang) { return WORDS[lang === 'en' ? 'en' : 'zh']; }
  function put(text, values) {
    return text.replace(/\{(\w+)\}/g, function (match, key) { return values[key]; });
  }
  function icon(name) {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = ICONS[name]; /* static markup */
    return svg;
  }
  function make(tag, className) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (tag === 'button') node.type = 'button';
    return node;
  }

  /* A button with a list under it: one Tab stop, the options are reached with the arrows.
     `options()` gives [{ value, label }]; `onPick` is called only for a value that is not chosen yet. */
  function menu(root, leading, options, isChosen, onPick) {
    var button = make('button', 'filter-btn');
    var text = make('span');
    var panel = make('div', 'filter-panel');
    if (leading) button.appendChild(icon(leading));
    button.appendChild(text);
    button.appendChild(icon('down'));
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    panel.setAttribute('role', 'listbox');
    panel.hidden = true;
    root.appendChild(button);
    root.appendChild(panel);

    function draw() {
      while (panel.firstChild) panel.removeChild(panel.firstChild);
      options().forEach(function (option) {
        var node = make('button', 'filter-option');
        var label = make('span');
        label.textContent = option.label;
        node.appendChild(label);
        node.appendChild(icon('check'));
        node.setAttribute('role', 'option');
        node.setAttribute('aria-selected', String(isChosen(option.value)));
        node.tabIndex = -1;
        node.addEventListener('click', function () {
          var chosen = isChosen(option.value);
          close(true);
          if (!chosen) onPick(option.value);
        });
        panel.appendChild(node);
      });
    }
    function open() {
      draw();
      panel.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      panel.style.left = '0px';
      var over = panel.getBoundingClientRect().right - document.documentElement.clientWidth + 16;
      if (over > 0) panel.style.left = -over + 'px';
      (panel.querySelector('[aria-selected="true"]') || panel.firstChild).focus({ preventScroll: true });
    }
    function close(refocus) {
      if (panel.hidden) return;
      panel.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      if (refocus) button.focus();
    }
    button.addEventListener('click', function () { if (panel.hidden) open(); else close(true); });
    root.addEventListener('keydown', function (event) {
      if (panel.hidden) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(true);
        return;
      }
      /* Tab leaves from the button, so it goes on to what follows the control. */
      if (event.key === 'Tab') { close(true); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      var all = Array.prototype.slice.call(panel.children);
      var step = event.key === 'ArrowDown' ? 1 : -1;
      var at = all.indexOf(document.activeElement);
      all[(at + step + all.length) % all.length].focus();
    });
    document.addEventListener('click', function (event) { if (!root.contains(event.target)) close(false); });
    return {
      button: button,
      panel: panel,
      render: function (shown, spoken, name) {
        text.textContent = shown;
        button.setAttribute('aria-label', spoken);
        panel.setAttribute('aria-label', name);
        if (!panel.hidden) draw();
      }
    };
  }

  /* ── One filter button (§篩選按鈕) ─────────────────────────── */
  function filter(host, config) {
    host.classList.add('filter');
    var control = menu(host, null, config.options,
      function (value) { return value === config.get(); },
      function (value) { config.set(value); control.button.focus(); });
    var remove = make('button', 'filter-remove');
    remove.appendChild(icon('remove'));
    remove.addEventListener('click', function () {
      config.set('');
      control.button.focus();
    });
    host.insertBefore(remove, control.panel);
    return {
      render: function () {
        var chosen = config.options().filter(function (option) { return option.value === config.get(); })[0];
        var w = words(config.lang());
        var label = config.label();
        host.classList.toggle('is-set', Boolean(chosen));
        remove.hidden = !chosen;
        remove.setAttribute('aria-label', put(w.clear, { label: label }));
        control.render(chosen ? chosen.label : label, chosen ? label + w.colon + chosen.label : label, label);
      }
    };
  }

  /* ── Sorting (§表頭排序) ───────────────────────────────────── */
  function writeSort(sort) { return sort.key + '.' + sort.dir; }
  function readSort(raw, columns, fallback) {
    var known = columns.some(function (column) { return raw === column.key + '.asc' || raw === column.key + '.desc'; });
    if (!known) return fallback;
    return { key: raw.slice(0, raw.lastIndexOf('.')), dir: raw.slice(raw.lastIndexOf('.') + 1) };
  }

  /* Digits, then letters without case, then Chinese by strokes; the interface language does not
     matter. The collator alone puts Chinese before letters, so the kind of the first character
     that differs decides first. */
  var strokes = new Intl.Collator('zh-Hant-u-co-stroke', { sensitivity: 'accent' });
  function kindOf(character) {
    return /[0-9]/.test(character) ? 1 : /\p{Script=Latin}/u.test(character) ? 2 : /\p{Script=Han}/u.test(character) ? 3 : 0;
  }
  function compareNames(a, b) {
    var x = Array.from(a);
    var y = Array.from(b);
    var at = 0;
    while (at < x.length && at < y.length && strokes.compare(x[at], y[at]) === 0) at += 1;
    if (at === x.length || at === y.length) return x.length - y.length;
    return kindOf(x[at]) - kindOf(y[at]) || strokes.compare(x[at], y[at]);
  }
  var COMPARE = {
    date: function (a, b) { return a < b ? -1 : a > b ? 1 : 0; },
    number: function (a, b) { return a - b; },
    text: function (a, b) { return COMPARE.date(a.toLowerCase(), b.toLowerCase()); },
    name: compareNames
  };
  /* `value` gives null for a row without one, which stays last in either direction.
     `tie` is the list's own fixed order; `first` marks rows that stay on top. */
  function sortRows(rows, order) {
    var step = order.dir === 'asc' ? 1 : -1;
    return rows.slice().sort(function (a, b) {
      if (order.first) {
        var pinned = Number(order.first(b)) - Number(order.first(a));
        if (pinned) return pinned;
      }
      var x = order.value(a);
      var y = order.value(b);
      if (x === null || y === null) return (Number(x === null) - Number(y === null)) || order.tie(a, b);
      return step * COMPARE[order.kind](x, y) || order.tie(a, b);
    });
  }

  function sorting(config) {
    var spoken = make('span', 'sort-status');
    spoken.setAttribute('role', 'status');
    config.host.classList.add('filter', 'sort-menu');
    config.host.parentNode.insertBefore(spoken, config.host.nextSibling);
    config.table.classList.add('sort-table');

    function columnOf(key) { return config.columns.filter(function (column) { return column.key === key; })[0]; }
    function direction(column, dir) { return DIRECTIONS[column.kind][config.lang() === 'en' ? 'en' : 'zh'][dir === 'asc' ? 0 : 1]; }
    function nameOf(sort) {
      var column = columnOf(sort.key);
      return column.label() + words(config.lang()).colon + direction(column, sort.dir);
    }
    function choose(sort) {
      config.set(sort);
      spoken.textContent = put(words(config.lang()).sorted, { label: columnOf(sort.key).label(), dir: direction(columnOf(sort.key), sort.dir) });
    }
    function choices() {
      var all = [];
      config.columns.forEach(function (column) {
        (column.kind === 'date' ? ['desc', 'asc'] : ['asc', 'desc']).forEach(function (dir) {
          var sort = { key: column.key, dir: dir };
          all.push({ value: writeSort(sort), label: nameOf(sort) });
        });
      });
      return all;
    }
    var control = menu(config.host, 'sort', choices,
      function (value) { return value === writeSort(config.get()); },
      function (value) { choose(readSort(value, config.columns)); control.button.focus(); });

    function press(column) {
      var now = config.get();
      if (now.key === column.key) choose({ key: column.key, dir: now.dir === 'asc' ? 'desc' : 'asc' });
      else choose({ key: column.key, dir: column.kind === 'date' ? 'desc' : 'asc' });
    }
    function drawHead(column) {
      var th = document.getElementById(column.th);
      var now = config.get();
      var active = now.key === column.key;
      /* The page writes the head's text on a language switch, which takes the button away. */
      var button = th.querySelector('.sort-btn');
      if (!button) {
        th.textContent = '';
        button = make('button', 'sort-btn');
        button.appendChild(make('span'));
        button.addEventListener('click', function () { press(column); });
        th.appendChild(button);
      }
      button.firstChild.textContent = column.label();
      while (button.childNodes.length > 1) button.removeChild(button.lastChild);
      button.appendChild(icon(active ? now.dir : 'both'));
      button.title = active ? direction(column, now.dir) : words(config.lang()).pick;
      if (active) th.setAttribute('aria-sort', now.dir === 'asc' ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
    }
    return {
      render: function () {
        var w = words(config.lang());
        var current = nameOf(config.get());
        config.columns.forEach(drawHead);
        control.render(current, put(w.sortLabel, { sort: current }), w.sort);
      }
    };
  }

  global.LabelSuiteListControls = { filter: filter, sorting: sorting, sortRows: sortRows, readSort: readSort, writeSort: writeSort };
}(window));
