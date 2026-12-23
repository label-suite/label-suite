(function (global) {
  'use strict';

  /*
   * 品質監控裡 IAA 報告以外的區塊：逐型的一致性最低樣本清單、標記員品質排名、邊界分歧分析，
   * 以及整頁各一份的異常偵測、標記員風險評估、標記一致性偏離分析。
   * 數字全部來自 quality-calc.js 的結果，這裡只負責寫成畫面。
   */

  var WARNING_ICON = '<svg class="anomaly-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
  var SPEED_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>';

  function el(tag, className, content) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    (Array.isArray(content) ? content : [content]).forEach(function (part) {
      if (part === undefined || part === null) return;
      node.appendChild(typeof part === 'object' ? part : document.createTextNode(String(part)));
    });
    return node;
  }
  function cell(content, className) { return el('td', className, content); }
  function row(cells) { return el('tr', '', cells); }
  function withCommas(value) { return String(value).replace(/\B(?=(\d{3})+$)/g, ','); }
  function fill(target, nodes) { target.replaceChildren.apply(target, nodes); }
  function typeTag(type, context) { return el('span', 'anomaly-type', context.typeLabel(type)); }
  function typeCell(type, context) { return cell(context.typeLabel(type), 'row-output-type'); }
  function personName(annotator) { return el('span', 'annotator-name', annotator.name); }
  function numberOr(value, digits, fallback) { return value === null || value === undefined ? fallback : value.toFixed(digits); }

  function smallSampleBadge(context) {
    return el('span', 'badge badge-neutral rank-small-sample-badge', context.t('quality.smallSample'));
  }

  /* ── 逐型的區塊 ────────────────────────────────────────────────── */

  function fillLowConsistency(section, analysis, context) {
    var title = context.fmt(context.t('quality.lowTitleFmt'), { type: context.typeLabel(analysis.type) });
    section.querySelector('h2').textContent = title;
    section.querySelector('table').setAttribute('aria-label', title);
    section.querySelector('.list-scroll').setAttribute('aria-label', title);
    section.querySelector('.panel-head-row .badge').textContent =
      context.fmt(context.t('quality.countFmt'), { count: analysis.lowConsistency.length });
    fill(section.querySelector('tbody'), analysis.lowConsistency.length
      ? analysis.lowConsistency.map(function (sample) {
        return row([
          cell(el('span', 'sample-id', sample.id)),
          cell(el('span', 'badge ' + (sample.flagged ? 'badge-fail' : 'badge-neutral'), sample.score.toFixed(2))),
          cell(sample.text, 'sample-text'),
        ]);
      })
      : [row([notComputableCell(3, context)])]);
  }
  function notComputableCell(span, context) {
    var node = cell(context.t('iaaNotComputable'), 'cause-muted');
    node.colSpan = span;
    return node;
  }

  function fillRanking(section, analysis, context) {
    section.querySelector('table').setAttribute('aria-label',
      context.fmt(context.t('quality.tableNameFmt'), { title: context.t('quality.rankingTitle'), type: context.typeLabel(analysis.type) }));
    fill(section.querySelector('tbody'), analysis.ranking.map(function (entry, index) {
      return row([
        cell(index + 1),
        cell(entry.completed < 5 ? [personName(entry.annotator), ' ', smallSampleBadge(context)] : personName(entry.annotator)),
        cell(context.t('quality.rankingMetric.' + analysis.type)),
        cell(numberOr(entry.value, 2, context.t('iaaNotComputable'))),
      ]);
    }));
  }

  function fillBoundary(section, analysis, context) {
    var cases = analysis.boundary;
    ['span_too_long', 'span_too_short', 'wrong_boundary'].forEach(function (kind) {
      section.querySelector('[data-boundary="' + kind + '"]').textContent =
        withCommas(cases.filter(function (item) { return item.kind === kind; }).length);
    });
    var example = section.querySelector('[data-boundary-example]');
    example.classList.toggle('hidden', !cases.length);
    if (!cases.length) return;
    var shown = cases[0];
    fill(example.querySelector('.boundary-example'), [
      el('span', 'sample-id', shown.sample.id), ' ',
      context.fmt(context.t('quality.boundaryExampleFmt'), {
        reference: shown.reference, marked: shown.marked,
        note: context.fmt(context.t('quality.boundaryNote.' + shown.kind), { count: shown.difference }),
      }),
    ]);
  }

  /* 複合任務裡標題不帶型別的區塊，右側寫出是哪一型。 */
  function tagType(section, analysis, context) {
    if (!context.isComposite) return;
    section.querySelector('h2').insertAdjacentElement('afterend', el('p', 'panel-subtitle iaa-type-label', context.typeLabel(analysis.type)));
  }

  function fillTypeSections(sections, analysis, context) {
    fillLowConsistency(sections.lowConsistency, analysis, context);
    fillRanking(sections.ranking, analysis, context);
    tagType(sections.ranking, analysis, context);
    if (sections.boundary) {
      fillBoundary(sections.boundary, analysis, context);
      tagType(sections.boundary, analysis, context);
    }
  }

  /* ── 異常偵測 ──────────────────────────────────────────────────── */

  function anomalyItem(title, detail, type, context) {
    var item = el('li', 'anomaly-item');
    item.innerHTML = WARNING_ICON;
    item.appendChild(el('div', 'anomaly-body', [
      el('div', 'anomaly-title', [title, typeTag(type, context)]),
      el('div', 'anomaly-detail', detail),
    ]));
    return item;
  }
  function compactNote(content) { return el('div', 'empty-state empty-state-panel empty-state-compact', content); }

  function speedItems(analysis, context) {
    return analysis.speed.map(function (entry) {
      return anomalyItem(
        context.fmt(context.t('quality.speedTitle.' + entry.kind), { name: entry.annotator.name }),
        context.fmt(context.t('quality.speedDetailFmt'), {
          seconds: entry.seconds, average: entry.average.toFixed(1), ratio: entry.ratio.toFixed(2),
          count: withCommas(completed(analysis, entry.annotator)),
        }),
        analysis.type, context);
    });
  }
  function completed(analysis, annotator) {
    return analysis.risk.filter(function (entry) { return entry.annotator === annotator; })[0].completed;
  }

  function divergenceItems(analysis, context) {
    return analysis.divergence.items.map(function (item) {
      var people = item.annotators || item.scores.map(function (score) { return score.annotator; })
        .filter(function (person, index, list) { return list.indexOf(person) === index; });
      var detail = item.annotators
        ? context.fmt(context.t('quality.divergenceScoreFmt'), { score: item.sample.score.toFixed(2), limit: analysis.divergence.limit.toFixed(2) })
        : item.scores.map(function (score) {
          var text = context.fmt(context.t('quality.divergenceValueFmt'), { value: score.value.toFixed(1), average: score.average.toFixed(1) });
          var name = score.dimension === null ? '' : analysis.dimensions[score.dimension].name + ' ';
          return (people.length > 1 ? score.annotator.name + ' ' : '') + name + text;
        }).join(context.t('quality.listSeparator'));
      return anomalyItem(
        context.fmt(context.t('quality.divergenceTitleFmt'), {
          sample: item.sample.id, names: people.map(function (person) { return person.name; }).join(context.t('quality.listSeparator')),
        }), detail, analysis.type, context);
    });
  }

  function anomalyGroup(items, notes, emptyText) {
    if (!items.length && !notes.length) return [compactNote(emptyText)];
    return (items.length ? [el('ul', 'anomaly-list', items)] : []).concat(notes);
  }

  function fillAnomalies(section, analyses, context) {
    var speed = [];
    var divergence = [];
    var notes = [];
    analyses.forEach(function (analysis) {
      speed = speed.concat(speedItems(analysis, context));
      if (analysis.divergence.enough) divergence = divergence.concat(divergenceItems(analysis, context));
      /* 不到 10 筆不判定，也不能寫成「無高分歧樣本旗標」（05-02-S217）。 */
      else notes.push(compactNote([context.t('quality.notEnoughSamples'), typeTag(analysis.type, context)]));
    });
    fill(section.querySelector('[data-anomaly="speed"]'), anomalyGroup(speed, [], context.t('quality.noSpeed')));
    fill(section.querySelector('[data-anomaly="divergence"]'), anomalyGroup(divergence, notes, context.t('quality.noDivergence')));
  }

  /* ── 標記員風險評估 ────────────────────────────────────────────── */

  function secondsText(seconds, context) { return context.fmt(context.t('quality.secondsFmt'), { seconds: seconds }); }

  function metricCell(values, analysis, context) {
    var names = analysis.dimensions
      ? context.shortNames(analysis.dimensions).map(function (name) { return 'IAA_' + name; }).join(' / ')
      : context.t('quality.metric.' + analysis.type);
    return cell([
      el('strong', '', values.map(function (value) { return numberOr(value, 2, context.t('iaaNotComputable')); }).join(' / ')),
      el('span', 'row-output-type', ' ' + names),
    ]);
  }

  function causeContent(entry, analysis, context) {
    if (entry.insufficient) return el('div', 'cause-muted', context.fmt(context.t('quality.insufficientFmt'), { count: entry.completed }));
    if (!entry.causes.length) return el('div', 'cause-muted', context.t('quality.cause.none'));
    if (!analysis.dimensions) {
      return el('div', 'cause-stack', entry.causes.map(function (item) { return el('span', 'cause-chip', context.t('quality.cause.' + item.cause)); }));
    }
    /* 多維度的原因逐維度分開寫，不合併（§風險的異常原因 第 5 條）。 */
    var names = context.shortNames(analysis.dimensions);
    return el('div', 'cause-text-block', entry.causes.map(function (item) {
      return el('div', 'cause-line', [el('strong', '', names[item.dimension]), ' ' + context.t('quality.cause.' + item.cause)]);
    }));
  }

  function riskRow(entry, analysis, context) {
    var level = entry.insufficient ? 'insufficient' : entry.level;
    var speedFlag = analysis.speed.some(function (item) { return item.annotator === entry.annotator; });
    var speed = [el('span', speedFlag ? 'speed-warn' : '', secondsText(entry.seconds, context))];
    if (speedFlag) {
      var icon = el('span', 'speed-flag');
      icon.setAttribute('role', 'img');
      icon.setAttribute('aria-label', context.t('quality.speedFlag'));
      icon.innerHTML = SPEED_ICON;
      speed.push(icon);
    }
    var button = el('button', 'btn btn-secondary btn-sm risk-action-btn', context.t('quality.adjust'));
    button.type = 'button';
    return row([
      cell(personName(entry.annotator)), typeCell(analysis.type, context), cell(speed), metricCell(entry.values, analysis, context),
      cell(el('span', 'risk-level-badge ' + level, context.t('quality.level.' + level))),
      cell(causeContent(entry, analysis, context)), cell(withCommas(entry.completed)), cell(button),
    ]);
  }

  function averageRow(analysis, context) {
    var rest = cell('');
    rest.colSpan = 4;
    var node = row([
      cell(el('span', 'annotator-name', context.t('quality.groupAverage'))), typeCell(analysis.type, context),
      cell(secondsText(analysis.averageSeconds.toFixed(1), context)), metricCell(analysis.group, analysis, context), rest,
    ]);
    node.className = 'group-average-row';
    return node;
  }

  function fillRisk(section, analyses, context) {
    fill(section.querySelector('tbody'), [].concat.apply([], analyses.map(function (analysis) {
      return analysis.risk.map(function (entry) { return riskRow(entry, analysis, context); }).concat(averageRow(analysis, context));
    })));
  }

  /* ── 標記一致性偏離分析 ────────────────────────────────────────── */

  function fillConsistency(section, analyses, context) {
    function share(count, units) { return units ? (count / units * 100).toFixed(1) + '%' : '—'; }
    fill(section.querySelector('tbody'), [].concat.apply([], analyses.map(function (analysis) {
      return analysis.consistency.map(function (entry) {
        return row([
          cell(personName(entry.annotator)), typeCell(analysis.type, context),
          cell([el('strong', '', withCommas(entry.units)), el('span', 'row-output-type', ' ' + context.t('quality.unit.' + analysis.type))]),
          cell(withCommas(entry.moderate)), cell(share(entry.moderate, entry.units)),
          cell(withCommas(entry.high)), cell(share(entry.high, entry.units)),
        ]);
      });
    })));
  }

  function fillShared(root, analyses, context) {
    fillAnomalies(root.querySelector('#anomalySection'), analyses, context);
    fillRisk(root.querySelector('#riskSection'), analyses, context);
    fillConsistency(root.querySelector('#consistencySection'), analyses, context);
  }

  global.LabelSuiteDatasetQualityView = { fillTypeSections: fillTypeSections, fillShared: fillShared };
}(window));
