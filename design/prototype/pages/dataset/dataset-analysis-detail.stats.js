(function (global) {
  'use strict';

  /*
   * 統計總覽裡由任務資料畫出來的兩型：多標籤與多維度（規格 05-02 §多標籤的「標籤」是整條階層路徑、
   * §多維度的統計）。路徑、維度的數量與名稱都來自任務設定，這裡不寫死層數、節點名稱或維度數。
   * 這個檔只有聚合後的示範數字，沒有任何一筆標記的答案。
   */

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var PATH_SEPARATOR = ' › ';
  /* 路徑當作類別的鍵時用的分隔字元，不會出現在節點名稱裡。 */
  var KEY_SEPARATOR = '\u0000';

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function svgEl(tag, attributes, text) {
    var node = document.createElementNS(SVG_NS, tag);
    Object.keys(attributes).forEach(function (name) {
      node.setAttribute(name, attributes[name]);
    });
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function withCommas(value) {
    return String(value).replace(/\B(?=(\d{3})+$)/g, ',');
  }

  /* 百分比一律小數一位，0 也照寫「0.0% · 0」（brand.md §標點與格式）。 */
  function shareText(count, total) {
    return (total > 0 ? count / total * 100 : 0).toFixed(1) + '% · ' + withCommas(count);
  }

  /* ── 多標籤 ─────────────────────────────────────────────────────── */

  /* 把節點代號逐層換成任務設定裡的名稱；設定沒有名稱時才用示範資料自己的翻譯。 */
  function pathText(path, options, fallbackNames) {
    var level = options || [];
    return path.map(function (id) {
      var found = level.filter(function (option) { return (option.id || option.name) === id; })[0];
      level = (found && found.children) || [];
      return (found && found.name) || fallbackNames[id] || id;
    }).join(PATH_SEPARATOR);
  }

  /* 一個類別＝一整條路徑，只算實際送出的路徑：祖先不跟著計次，祖先與子孫同時送出就是一般的共現。 */
  function countLabels(groups) {
    var rows = [];
    var indexByKey = Object.create(null);
    var pairs = Object.create(null);
    var total = 0;
    var labelCount = 0;

    groups.forEach(function (group) {
      total += group.count;
      labelCount += group.count * group.paths.length;
      var indexes = group.paths.map(function (path) {
        var key = path.join(KEY_SEPARATOR);
        if (indexByKey[key] === undefined) {
          indexByKey[key] = rows.length;
          rows.push({ index: rows.length, path: path, count: 0 });
        }
        rows[indexByKey[key]].count += group.count;
        return indexByKey[key];
      });
      indexes.forEach(function (left) {
        indexes.forEach(function (right) {
          if (left === right) return;
          var pairKey = left + ':' + right;
          pairs[pairKey] = (pairs[pairKey] || 0) + group.count;
        });
      });
    });

    rows.sort(function (a, b) { return b.count - a.count; });
    return {
      rows: rows,
      total: total,
      average: total > 0 ? labelCount / total : 0,
      together: function (a, b) { return pairs[a.index + ':' + b.index] || 0; },
    };
  }

  function renderMultiLabel(root, context) {
    var stats = countLabels(context.meta.labelGroups || []);
    var options = context.config.label_options;
    var names = stats.rows.map(function (row) {
      return pathText(row.path, options, context.t('classificationLabels'));
    });
    var hasPath = stats.rows.some(function (row) { return row.path.length > 1; });
    var top = stats.rows.length ? stats.rows[0].count : 0;

    root.querySelector('#statsClsDistDesc').textContent =
      context.fmt(context.t('statsClsDistDescFmt'), { total: withCommas(stats.total) });
    root.querySelector('#statsClsDistNote').textContent =
      context.fmt(context.t('statsClsDistNoteFmt'), { average: stats.average.toFixed(2) });

    var chart = root.querySelector('[data-stats-label-bars]');
    chart.classList.toggle('is-path', hasPath);
    stats.rows.forEach(function (row, index) {
      var line = el('div', 'stats-hbar-row');
      var track = el('div', 'stats-hbar-track');
      var fill = el('div', 'stats-hbar-fill');
      fill.style.width = (row.count / top * 100).toFixed(1) + '%';
      fill.style.opacity = Math.max(0.5, 1 - index * 0.1).toFixed(1);
      track.appendChild(fill);
      line.appendChild(el('div', 'stats-hbar-label', names[index]));
      line.appendChild(track);
      line.appendChild(el('div', 'stats-hbar-value', shareText(row.count, stats.total)));
      chart.appendChild(line);
    });

    var strongest = 0;
    stats.rows.forEach(function (a) {
      stats.rows.forEach(function (b) { strongest = Math.max(strongest, stats.together(a, b)); });
    });
    var table = root.querySelector('.stats-comatrix-table');
    var headRow = table.querySelector('thead tr');
    var body = table.querySelector('tbody');
    names.forEach(function (name) {
      var head = el('th', '', name);
      head.setAttribute('scope', 'col');
      headRow.appendChild(head);
    });
    stats.rows.forEach(function (row, rowIndex) {
      var line = el('tr');
      var head = el('th', '', names[rowIndex]);
      head.setAttribute('scope', 'row');
      line.appendChild(head);
      stats.rows.forEach(function (column, columnIndex) {
        if (rowIndex === columnIndex) {
          line.appendChild(el('td', 'stats-comatrix-diag', withCommas(row.count)));
          return;
        }
        var together = stats.together(row, column);
        var ratio = strongest > 0 ? together / strongest : 0;
        var tone = ratio >= 0.7 ? 'hi' : (ratio >= 0.33 ? 'mid' : 'low');
        line.appendChild(el('td', 'stats-comatrix-' + tone, withCommas(together)));
      });
      body.appendChild(line);
    });
  }

  /* ── 多維度 ─────────────────────────────────────────────────────── */

  var SCORE_COUNT = 412;
  /* 七個刻度的前兩個維度沿用原本的示範分佈，其餘依刻度數推出一個總筆數相同的分佈。 */
  var SEVEN_POINT_COUNTS = [
    [15, 22, 45, 89, 112, 87, 42],
    [8, 31, 67, 95, 98, 71, 42],
  ];

  function ticksOf(dimension) {
    var ticks = [];
    var step = dimension.step > 0 ? dimension.step : 1;
    for (var value = dimension.min; value <= dimension.max + 1e-9; value += step) {
      ticks.push(Math.round(value * 100) / 100);
    }
    return ticks;
  }

  function countsFor(tickCount, dimensionIndex) {
    if (tickCount === 7 && SEVEN_POINT_COUNTS[dimensionIndex]) return SEVEN_POINT_COUNTS[dimensionIndex];
    var center = 0.5 + 0.12 * (dimensionIndex % 3);
    var weights = [];
    var sum = 0;
    for (var i = 0; i < tickCount; i += 1) {
      var distance = (tickCount > 1 ? i / (tickCount - 1) : 0) - center;
      weights.push(Math.exp(-(distance * distance) / 0.1));
      sum += weights[i];
    }
    var counts = weights.map(function (weight) { return Math.round(weight / sum * SCORE_COUNT); });
    var rest = SCORE_COUNT - counts.reduce(function (a, b) { return a + b; }, 0);
    counts[counts.indexOf(Math.max.apply(null, counts))] += rest;
    return counts;
  }

  function summaryOf(ticks, counts) {
    var total = counts.reduce(function (a, b) { return a + b; }, 0);
    var mean = ticks.reduce(function (sum, tick, i) { return sum + tick * counts[i]; }, 0) / total;
    var variance = ticks.reduce(function (sum, tick, i) {
      return sum + counts[i] * (tick - mean) * (tick - mean);
    }, 0) / total;
    function valueAt(position) {
      var seen = 0;
      for (var i = 0; i < ticks.length; i += 1) {
        seen += counts[i];
        if (position < seen) return ticks[i];
      }
      return ticks[ticks.length - 1];
    }
    var used = ticks.filter(function (_, i) { return counts[i] > 0; });
    return [
      ['statsLblMean', mean.toFixed(2)],
      ['statsLblStd', Math.sqrt(variance).toFixed(2)],
      ['statsLblMedian', ((valueAt(Math.floor((total - 1) / 2)) + valueAt(Math.floor(total / 2))) / 2).toFixed(1)],
      ['statsLblMin', String(used[0])],
      ['statsLblMax', String(used[used.length - 1])],
    ];
  }

  function histogram(ticks, counts, color, label) {
    var pitch = 27;
    var axisY = 115;
    var top = Math.max.apply(null, counts);
    var width = Math.max(230, ticks.length * pitch + 24);
    var svg = svgEl('svg', {
      viewBox: '0 0 ' + width + ' 145', class: 'stats-histogram', role: 'img', 'aria-label': label,
    });
    var plot = svgEl('g', { transform: 'translate(8,5)' });
    plot.appendChild(svgEl('line', { x1: 0, y1: 0, x2: 0, y2: axisY, stroke: 'var(--color-border)', 'stroke-width': 1 }));
    ticks.forEach(function (tick, i) {
      var height = Math.round(counts[i] / top * 100);
      var x = i * pitch;
      plot.appendChild(svgEl('rect', {
        x: x, y: axisY - height, width: 22, height: height, rx: 2, fill: color,
        opacity: (0.5 + 0.5 * counts[i] / top).toFixed(2),
      }));
      plot.appendChild(svgEl('text', {
        x: x + 11, y: 129, 'text-anchor': 'middle', 'font-size': 10, fill: 'var(--color-ink-muted)',
      }, String(tick)));
    });
    var peak = counts.indexOf(top);
    plot.appendChild(svgEl('text', {
      x: peak * pitch + 11, y: 12, 'text-anchor': 'middle', 'font-size': 9, 'font-weight': 600, fill: color,
    }, withCommas(top)));
    plot.appendChild(svgEl('line', {
      x1: 0, y1: axisY, x2: ticks.length * pitch - 3, y2: axisY, stroke: 'var(--color-border)', 'stroke-width': 1,
    }));
    svg.appendChild(plot);
    return svg;
  }

  function dimensionBlock(dimension, index, context) {
    var ticks = ticksOf(dimension);
    var counts = countsFor(ticks.length, index);
    var title = context.fmt(context.t('statsDimHistTitleFmt'), { name: dimension.name });
    var color = index % 2 === 0 ? 'var(--color-primary)' : 'var(--color-cta)';
    var block = el('div', 'stats-dim-block');
    block.appendChild(el('h2', 'panel-title', title));
    block.appendChild(el('p', 'panel-subtitle', context.fmt(context.t('statsDimHistDescFmt'), {
      min: dimension.min, max: dimension.max, count: withCommas(SCORE_COUNT),
    })));
    block.appendChild(histogram(ticks, counts, color, title));
    var summary = el('div', 'stats-summary-block');
    var row = el('div', 'stats-summary-row');
    summaryOf(ticks, counts).forEach(function (item) {
      var cell = el('div', 'stats-summary-item');
      cell.appendChild(el('span', 'stats-summary-item-label', context.t(item[0])));
      cell.appendChild(el('span', 'stats-summary-item-val', item[1]));
      row.appendChild(cell);
    });
    summary.appendChild(row);
    block.appendChild(summary);
    return block;
  }

  /* 示範樣本點：[第一軸, 第二軸, 半徑, 類別]，兩軸都是 0–1。flag 是被標成高分歧旗標的樣本。 */
  var SAMPLE_POINTS = [
    [0.67, 0.67, 3.5, 'main'], [0.71, 0.71, 3, 'main'], [0.63, 0.63, 3, 'main'], [0.73, 0.65, 2.5, 'main'],
    [0.68, 0.74, 2.5, 'main'], [0.65, 0.69, 3, 'main'], [0.76, 0.69, 2.5, 'main'], [0.7, 0.6, 2.5, 'main'],
    [0.6, 0.66, 2.5, 'main'], [0.74, 0.63, 2, 'main'], [0.83, 0.67, 3, 'main'], [0.88, 0.71, 2.5, 'main'],
    [0.81, 0.63, 2.5, 'main'], [0.86, 0.75, 2.5, 'main'], [0.91, 0.81, 2.5, 'main'], [0.94, 0.78, 2, 'main'],
    [0.5, 0.49, 3, 'main'], [0.54, 0.53, 2.5, 'main'], [0.47, 0.44, 2.5, 'main'], [0.58, 0.46, 2, 'main'],
    [0.52, 0.56, 2, 'main'], [0.97, 0.88, 2, 'main'], [0.99, 0.93, 2, 'main'],
    [0.33, 0.32, 2.5, 'low'], [0.38, 0.36, 2, 'low'], [0.31, 0.28, 2, 'low'], [0.04, 0.05, 2, 'low'],
    [0.09, 0.09, 2, 'low'], [0.15, 0.04, 1.5, 'low'], [0.08, 0.14, 1.5, 'low'],
    [0.12, 0.2, 3.5, 'flag'], [0.91, 0.18, 3, 'flag'],
  ];
  var POINT_COLORS = { main: 'var(--color-primary)', low: 'var(--color-ink-muted)', flag: 'var(--color-error)' };

  /* 同一筆樣本在每一個維度只有一個值，所以逐對的圖彼此對得起來；第三個維度起由前兩個值推出。 */
  function pointValue(point, pointIndex, dimensionIndex) {
    if (dimensionIndex < 2) return point[dimensionIndex];
    var mix = dimensionIndex % 2 === 0 ? 0.35 : 0.7;
    var spread = 0.09 * Math.sin((pointIndex + 1) * (dimensionIndex + 1) * 1.7);
    return Math.min(1, Math.max(0, point[0] * mix + point[1] * (1 - mix) + spread));
  }

  function scatter(dimensions, left, right, label) {
    var width = 240;
    var height = 200;
    var svg = svgEl('svg', { viewBox: '0 0 300 250', class: 'stats-scatter', role: 'img', 'aria-label': label });
    var plot = svgEl('g', { transform: 'translate(45,12)' });

    function axis(dimension, isHorizontal) {
      var ticks = ticksOf(dimension);
      ticks.forEach(function (tick) {
        var share = (tick - dimension.min) / ((dimension.max - dimension.min) || 1);
        var x = isHorizontal ? share * width : 0;
        var y = isHorizontal ? 0 : height - share * height;
        plot.appendChild(svgEl('line', {
          x1: x, y1: y, x2: isHorizontal ? x : width, y2: isHorizontal ? height : y,
          stroke: 'var(--color-border)', 'stroke-width': 0.5,
        }));
        plot.appendChild(svgEl('text', {
          x: isHorizontal ? x : -10, y: isHorizontal ? 215 : y + 3,
          'text-anchor': isHorizontal ? 'middle' : 'end', 'font-size': 10, fill: 'var(--color-ink-muted)',
        }, String(tick)));
      });
      var title = {
        x: isHorizontal ? 120 : -30, y: isHorizontal ? 231 : 100, 'text-anchor': 'middle',
        'font-size': 11, 'font-weight': 600, fill: 'var(--color-text-soft)',
      };
      if (!isHorizontal) title.transform = 'rotate(-90,-30,100)';
      plot.appendChild(svgEl('text', title, dimension.name));
    }

    axis(dimensions[left], true);
    axis(dimensions[right], false);
    plot.appendChild(svgEl('path', {
      d: 'M0 0V' + height + 'H' + width, fill: 'none', stroke: 'var(--color-ink-muted)', 'stroke-width': 1.5,
    }));
    SAMPLE_POINTS.forEach(function (point, index) {
      var circle = {
        cx: (pointValue(point, index, left) * width).toFixed(1),
        cy: (height - pointValue(point, index, right) * height).toFixed(1),
        r: point[2], fill: POINT_COLORS[point[3]], opacity: point[3] === 'low' ? 0.5 : (point[3] === 'flag' ? 0.8 : 0.65),
      };
      if (point[3] === 'flag') {
        circle.stroke = 'var(--color-white)';
        circle['stroke-width'] = 1.5;
      }
      plot.appendChild(svgEl('circle', circle));
    });
    svg.appendChild(plot);
    return svg;
  }

  function renderMultiDim(root, context) {
    var dimensions = context.config.dimensions || [];
    var histograms = root.querySelector('[data-stats-dim-histograms]');
    dimensions.forEach(function (dimension, index) {
      histograms.appendChild(dimensionBlock(dimension, index, context));
    });

    /* 只有一個維度就沒有「維度之間」；三個以上逐對各畫一張（規格 05-02 §多維度的統計 第 3 條）。 */
    var between = root.querySelector('[data-stats-dim-between]');
    if (dimensions.length < 2) {
      between.remove();
      return;
    }
    var plots = root.querySelector('[data-stats-dim-pairs]');
    for (var left = 0; left < dimensions.length; left += 1) {
      for (var right = left + 1; right < dimensions.length; right += 1) {
        var pairName = dimensions[left].name + ' × ' + dimensions[right].name;
        var figure = el('figure', 'stats-scatter-figure');
        /* 一張圖只有兩個維度，副標跟著圖走，不把所有維度寫進同一句。 */
        figure.appendChild(el('figcaption', 'stats-scatter-caption', context.fmt(context.t('statsDimBetweenDescFmt'), {
          first: dimensions[left].name, second: dimensions[right].name,
        })));
        var scroller = el('div', 'stats-scatter-wrap');
        scroller.appendChild(scatter(dimensions, left, right, context.t('statsDimBetweenTitle') + ' — ' + pairName));
        figure.appendChild(scroller);
        plots.appendChild(figure);
      }
    }
  }

  /* 這個任務有哪些標籤：設定裡的每個節點各是一條路徑，再加上資料裡出現過的路徑。 */
  function labelPaths(groups, options, fallbackNames) {
    var labels = [];
    function add(path) {
      var key = path.join(KEY_SEPARATOR);
      if (labels.some(function (label) { return label.key === key; })) return;
      labels.push({ key: key, name: pathText(path, options, fallbackNames) });
    }
    function walk(level, parents) {
      (level || []).forEach(function (option) {
        var path = parents.concat(option.id || option.name);
        add(path);
        walk(option.children, path);
      });
    }
    walk(options, []);
    groups.forEach(function (group) { group.paths.forEach(add); });
    return labels;
  }

  /* 一份標記資料裡，每一個人的每一筆各是一組選到的路徑。 */
  function groupsFromMarks(marks) {
    return [].concat.apply([], Object.keys(marks).map(function (person) {
      return Object.keys(marks[person]).map(function (index) {
        return { count: 1, paths: marks[person][index].map(function (key) { return key.split(KEY_SEPARATOR); }) };
      });
    }));
  }

  var RENDERERS = { multi_label: renderMultiLabel, multi_dim: renderMultiDim };

  global.LabelSuiteDatasetDetailStats = {
    /* 其餘六型的示範內容整份在 partial 裡，這裡不用再畫。 */
    render: function (type, root, context) {
      if (RENDERERS[type]) RENDERERS[type](root, context);
    },
    labelPaths: labelPaths,
    groupsFromMarks: groupsFromMarks,
  };
}(window));
