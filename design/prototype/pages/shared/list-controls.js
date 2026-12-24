/* Shared list controls: filter buttons and sorting from the table head
 * (spec 03-01 §篩選按鈕, §表頭排序; label-suite/label-suite#1368). Styles are in list-controls.css.
 *
 * The page keeps its own state and draws its own rows; a control only reads and sets one value:
 *   filter(host, { label, options, get, set, lang })       one single-choice filter button, '' is not chosen
 *   filter(host, { …, multi: true })                       several choices of people, get and set take an array
 *   dateRange(host, { label, get, set, lang })             a range of days, { from, to } as YYYY-MM-DD or ''
 *   sorting({ columns, get, set, lang, table, host })      sortable heads, the phone's button and the spoken line
 *   sortRows(rows, { kind, dir, value, tie, first, group }) rows in the order every list shares
 *   compareNames(a, b) / compareIds(a, b)                 the order of names and of sample IDs, for a list's `tie`
 *   readSort(raw, columns, fallback) / writeSort(sort)     `<column>.<asc|desc>` in the address
 * `label` and `options` are functions, so a language switch only needs `render()`.
 */
(function (global) {
  'use strict';

  var WORDS = {
    zh: { colon: '：', clear: '清除{label}篩選', sort: '排序', sortLabel: '排序，{sort}', pick: '點選排序', sorted: '已依{label}排序：{dir}',
      many: '{first} 等 {all} 人', between: '{from} ～ {to}', since: '{from} ～ 不限', until: '不限 ～ {to}',
      start: '點選開始日期', end: '再點結束日期', previous: '上個月', next: '下個月', month: '{year} 年 {month} 月', weekdays: '日 一 二 三 四 五 六' },
    en: { colon: ': ', clear: 'Clear {label} filter', sort: 'Sort', sortLabel: 'Sort, {sort}', pick: 'Click to sort', sorted: 'Sorted by {label}: {dir}',
      many: '{first} and {rest} more', between: '{from} to {to}', since: 'From {from}', until: 'Until {to}',
      start: 'Pick a start date', end: 'Now pick an end date', previous: 'Previous month', next: 'Next month', month: '{month} {year}', weekdays: 'Su Mo Tu We Th Fr Sa' }
  };
  var DIRECTIONS = {
    date: { zh: ['舊到新', '新到舊'], en: ['oldest first', 'newest first'] },
    name: { zh: ['筆劃少到多', '筆劃多到少'], en: ['fewest strokes first', 'most strokes first'] },
    text: { zh: ['A 到 Z', 'Z 到 A'], en: ['A to Z', 'Z to A'] },
    number: { zh: ['少到多', '多到少'], en: ['low to high', 'high to low'] },
    rate: { zh: ['低到高', '高到低'], en: ['low to high', 'high to low'] },
    duration: { zh: ['短到長', '長到短'], en: ['shortest first', 'longest first'] },
    severity: { zh: ['輕到重', '重到輕'], en: ['least severe first', 'most severe first'] },
    id: { zh: ['小到大', '大到小'], en: ['low to high', 'high to low'] }
  };
  var ICONS = {
    down: '<path d="m6 9 6 6 6-6"/>',
    remove: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    both: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
    previous: '<path d="m15 18-6-6 6-6"/>',
    next: '<path d="m9 18 6-6-6-6"/>',
    asc: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
    desc: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
    sort: '<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="m21 8-4-4-4 4"/><path d="M17 4v16"/>'
  };

  function words(lang) { return WORDS[lang === 'en' ? 'en' : 'zh']; }
  function put(text, values) {
    return text.replace(/\{(\w+)\}/g, function (match, key) { return values[key]; });
  }
  /* Chinese puts a space between its own words and letters: 已依樣本 ID 排序, 清除 IAA 狀態篩選. */
  function spaced(label, lang) {
    return lang === 'en' ? label : label.replace(/^([A-Za-z0-9])/, ' $1').replace(/([A-Za-z0-9])$/, '$1 ');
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

  /* A button with a panel under it, one of which is open at a time. `parts` gives `type` (what
     aria-haspopup says, none for a group of checkboxes), `role` of the panel, `draw(panel)`,
     `focus(panel)` for where opening puts the focus, and `key(event)` for the keys inside. */
  function popup(root, leading, parts) {
    var button = make('button', 'filter-btn');
    var text = make('span');
    var panel = make('div', 'filter-panel');
    if (leading) button.appendChild(icon(leading));
    button.appendChild(text);
    button.appendChild(icon('down'));
    if (parts.type) button.setAttribute('aria-haspopup', parts.type);
    button.setAttribute('aria-expanded', 'false');
    panel.setAttribute('role', parts.role);
    panel.hidden = true;
    root.appendChild(button);
    root.appendChild(panel);

    function open() {
      parts.draw(panel);
      panel.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      panel.style.left = '0px';
      var over = panel.getBoundingClientRect().right - document.documentElement.clientWidth + 16;
      if (over > 0) panel.style.left = -over + 'px';
      parts.focus(panel);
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
      parts.key(event, panel, close);
    });
    root.addEventListener('focusout', function (event) {
      if (event.relatedTarget && !root.contains(event.relatedTarget)) close(false);
    });
    document.addEventListener('click', function (event) { if (!root.contains(event.target)) close(false); });
    return {
      button: button,
      panel: panel,
      close: close,
      render: function (shown, spoken, name) {
        text.textContent = shown;
        button.setAttribute('aria-label', spoken);
        panel.setAttribute('aria-label', name);
        if (!panel.hidden) parts.draw(panel);
      }
    };
  }

  /* A panel of options: one Tab stop, the options are reached with the arrows. `options()` gives
     [{ value, label }]. A single choice closes, and `onPick` is called only for a value that is not
     chosen yet; with `multi` every option is a checkbox and the panel stays open. */
  function menu(root, leading, options, isChosen, onPick, multi) {
    var state = multi ? 'aria-checked' : 'aria-selected';
    function build(panel, all) {
      while (panel.firstChild) panel.removeChild(panel.firstChild);
      all.forEach(function (option) {
        var node = make('button', 'filter-option');
        var label = make('span');
        label.textContent = option.label;
        if (multi) node.appendChild(make('i', 'filter-check')).appendChild(icon('check'));
        node.appendChild(label);
        if (!multi) node.appendChild(icon('check'));
        node.setAttribute('role', multi ? 'checkbox' : 'option');
        node.tabIndex = -1;
        node.addEventListener('click', function () {
          var chosen = isChosen(option.value);
          if (!multi) control.close(true);
          if (multi || !chosen) onPick(option.value);
        });
        panel.appendChild(node);
      });
    }
    var drawn = '';
    var control = popup(root, leading, {
      type: multi ? null : 'listbox',
      role: multi ? 'group' : 'listbox',
      /* The same options are only marked again, so the one with the focus stays in place. */
      draw: function (panel) {
        var all = options();
        var signature = JSON.stringify(all);
        if (signature !== drawn) build(panel, all);
        drawn = signature;
        all.forEach(function (option, index) { panel.children[index].setAttribute(state, String(isChosen(option.value))); });
      },
      focus: function (panel) {
        var target = panel.querySelector('[' + state + '="true"]') || panel.firstChild;
        if (target) target.focus({ preventScroll: true });
      },
      key: function (event, panel, close) {
        /* Tab leaves from the button, so it goes on to what follows the control. */
        if (event.key === 'Tab') { close(true); return; }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        var all = Array.prototype.slice.call(panel.children);
        var step = event.key === 'ArrowDown' ? 1 : -1;
        var at = all.indexOf(document.activeElement);
        if (all.length) all[(at + step + all.length) % all.length].focus();
      }
    });
    return control;
  }

  /* The × beside a filter button; `render` gets the chosen value's words, or null. */
  function removable(host, control, config, empty) {
    var remove = make('button', 'filter-remove');
    remove.appendChild(icon('remove'));
    remove.addEventListener('click', function () {
      control.close(false);
      config.set(empty);
      control.button.focus();
    });
    host.classList.add('filter');
    host.insertBefore(remove, control.panel);
    return function (value) {
      var w = words(config.lang());
      var label = config.label();
      host.classList.toggle('is-set', value !== null);
      remove.hidden = value === null;
      remove.setAttribute('aria-label', put(w.clear, { label: spaced(label, config.lang()) }));
      control.render(value === null ? label : value, value === null ? label : label + w.colon + value, label);
    };
  }

  /* ── One filter button (§篩選按鈕) ─────────────────────────── */
  function filter(host, config) {
    function isChosen(value) { return config.multi ? config.get().indexOf(value) !== -1 : value === config.get(); }
    var control = menu(host, null, config.options, isChosen, function (value) {
      if (!config.multi) {
        config.set(value);
        control.button.focus();
        return;
      }
      /* In the order of the options, not of the clicks. */
      config.set(config.options().map(function (option) { return option.value; }).filter(function (item) {
        return isChosen(item) !== (item === value);
      }));
    }, config.multi);
    var show = removable(host, control, config, config.multi ? [] : '');
    return {
      render: function () {
        var chosen = config.options().filter(function (option) { return isChosen(option.value); });
        if (chosen.length < 2) { show(chosen.length ? chosen[0].label : null); return; }
        show(put(words(config.lang()).many, { first: chosen[0].label, all: chosen.length, rest: chosen.length - 1 }));
      }
    };
  }

  /* ── A range of days (§篩選按鈕; keys and selection: spec 03-03 §工時紀錄 17 to 23) ── */
  function isoOf(date) { return date.toISOString().slice(0, 10); }
  function dayAfter(iso, days) {
    var date = new Date(iso + 'T00:00:00Z');
    date.setUTCDate(date.getUTCDate() + days);
    return isoOf(date);
  }
  /* The same day of another month, or that month's last day. */
  function monthAfter(iso, months) {
    var year = Number(iso.slice(0, 4));
    var month = Number(iso.slice(5, 7)) - 1 + months;
    var last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return isoOf(new Date(Date.UTC(year, month, Math.min(Number(iso.slice(8)), last))));
  }
  function today() {
    var now = new Date();
    return isoOf(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
  }

  function dateRange(host, config) {
    var start = '';    /* the first day picked; nothing is applied until the second */
    var focused = '';  /* the day with the Tab stop, which also decides the month */
    var preview = '';  /* the other end while only one is picked: the focused day or the one under the pointer */
    var drawn = '';
    var head = make('div', 'filter-range-head');
    var previous = make('button');
    var title = make('span');
    var next = make('button');
    var days = make('div', 'filter-range-days');
    var help = make('p', 'filter-range-help');
    previous.appendChild(icon('previous'));
    next.appendChild(icon('next'));
    title.setAttribute('aria-live', 'polite');
    help.setAttribute('role', 'status');
    [previous, title, next].forEach(function (node) { head.appendChild(node); });

    function paint() {
      var range = config.get();
      var from = range.from;
      var to = range.to;
      if (start) {
        from = preview < start ? preview : start;
        to = preview < start ? start : preview;
      }
      Array.prototype.forEach.call(days.querySelectorAll('button'), function (day) {
        var iso = day.getAttribute('data-date');
        day.className = iso === from || iso === to ? 'is-end' : from && to && iso > from && iso < to ? 'is-between' : '';
        if (iso === today()) day.className += ' is-today';
        day.tabIndex = iso === focused ? 0 : -1;
        /* The previewed end is not chosen until it is picked. */
        day.setAttribute('aria-pressed', String(start ? iso === start : iso === from || iso === to));
      });
      help.textContent = words(config.lang())[start ? 'end' : 'start'];
    }
    function draw(panel) {
      var w = words(config.lang());
      if (!head.parentNode) [head, days, help].forEach(function (node) { panel.appendChild(node); });
      previous.setAttribute('aria-label', w.previous);
      next.setAttribute('aria-label', w.next);
      var month = focused.slice(0, 7);
      if (drawn !== month + config.lang()) {
        drawn = month + config.lang();
        var first = new Date(month + '-01T00:00:00Z');
        title.textContent = put(w.month, {
          year: first.getUTCFullYear(),
          month: config.lang() === 'en' ? first.toLocaleDateString('en', { month: 'long', timeZone: 'UTC' }) : first.getUTCMonth() + 1
        });
        while (days.firstChild) days.removeChild(days.firstChild);
        w.weekdays.split(' ').forEach(function (name) {
          var node = days.appendChild(make('b'));
          node.textContent = name;
          node.setAttribute('aria-hidden', 'true');
        });
        for (var blank = first.getUTCDay(); blank > 0; blank -= 1) days.appendChild(make('i'));
        for (var iso = month + '-01'; iso.slice(0, 7) === month; iso = dayAfter(iso, 1)) {
          var day = days.appendChild(make('button'));
          day.textContent = String(Number(iso.slice(8)));
          day.setAttribute('data-date', iso);
          day.setAttribute('aria-label', iso);
        }
      }
      paint();
    }
    function goTo(iso) {
      focused = iso;
      preview = iso;
      draw(control.panel);
    }
    function focusDay() { days.querySelector('[data-date="' + focused + '"]').focus({ preventScroll: true }); }

    var control = popup(host, null, {
      type: 'dialog',
      role: 'dialog',
      draw: function (panel) {
        /* Opening starts over: a day picked before and not finished is dropped. */
        if (panel.hidden) {
          start = '';
          focused = config.get().from || config.get().to || today();
          preview = focused;
        }
        draw(panel);
      },
      focus: focusDay,
      key: function (event) {
        var step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
        if (!step || !days.contains(event.target)) return;
        event.preventDefault();
        goTo(dayAfter(focused, step));
        focusDay();
      }
    });
    control.panel.classList.add('filter-range');
    previous.addEventListener('click', function () { goTo(monthAfter(focused, -1)); });
    next.addEventListener('click', function () { goTo(monthAfter(focused, 1)); });
    days.addEventListener('click', function (event) {
      var iso = event.target.getAttribute('data-date');
      if (!iso) return;
      if (!start) {
        start = iso;
        goTo(iso);
        focusDay();
        return;
      }
      var range = iso < start ? { from: iso, to: start } : { from: start, to: iso };
      start = '';
      control.close(true);
      config.set(range);
      control.button.focus();
    });
    days.addEventListener('mouseover', function (event) {
      var iso = event.target.getAttribute('data-date');
      if (!start || !iso || iso === preview) return;
      preview = iso;
      paint();
    });
    days.addEventListener('mouseleave', function () {
      if (!start || preview === focused) return;
      preview = focused;
      paint();
    });
    var show = removable(host, control, config, { from: '', to: '' });
    return {
      render: function () {
        var range = config.get();
        var key = range.from && range.to ? 'between' : range.from ? 'since' : 'until';
        show(range.from || range.to ? put(words(config.lang())[key], range) : null);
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
  /* Whole numbers by size, before everything else: 2, 10, A3, b1. */
  function compareIds(a, b) {
    var x = /^[0-9]+$/.test(a);
    var y = /^[0-9]+$/.test(b);
    if (x && y) return a.replace(/^0+/, '').length - b.replace(/^0+/, '').length || strokes.compare(a.replace(/^0+/, ''), b.replace(/^0+/, ''));
    return Number(y) - Number(x) || compareNames(a, b);
  }
  var COMPARE = {
    date: function (a, b) { return a < b ? -1 : a > b ? 1 : 0; },
    number: function (a, b) { return a - b; },
    text: function (a, b) { return COMPARE.date(a.toLowerCase(), b.toLowerCase()); },
    name: compareNames,
    rate: function (a, b) { return a - b; },
    duration: function (a, b) { return a - b; },
    severity: function (a, b) { return a - b; },
    id: compareIds
  };
  /* `value` gives null for a row without one, which stays last in either direction.
     `tie` is the list's own fixed order, which may only read what the row shows; `first` marks rows
     that stay on top; `group` numbers rows whose values are in different units, which are never
     compared: a lower group comes first in either direction. */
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
      if (order.group && order.group(a) !== order.group(b)) return order.group(a) - order.group(b);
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
      var label = spaced(columnOf(sort.key).label(), config.lang());
      spoken.textContent = put(words(config.lang()).sorted, { label: label, dir: direction(columnOf(sort.key), sort.dir) });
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

  global.LabelSuiteListControls = { filter: filter, dateRange: dateRange, sorting: sorting, sortRows: sortRows, compareNames: compareNames, compareIds: compareIds, readSort: readSort, writeSort: writeSort };
}(window));
