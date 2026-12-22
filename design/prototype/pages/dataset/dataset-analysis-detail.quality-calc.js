(function (global) {
  'use strict';

  /*
   * 品質監控的計算（規格 05-02 §看逐型 IAA 報告、§檢視標記員與樣本的品質）。
   * 輸入是一種輸出類型的標記資料，輸出是那一型的全部數字；分數卡、徽章、清單、排名、
   * 異常偵測、風險、偏離分析與邊界分析都讀同一份輸出，不各算各的。這裡不碰畫面。
   *
   * dataset: { type, annotators: [{ id, name, seconds }], samples: [{ id, text }], marks, labels, dimensions }
   *   marks[標記員 id][樣本索引] 是那個人的答案；沒有這個鍵就是沒送出。
   *   seconds 是每句的平均秒數；多維度是每個維度各一個數字。
   */

  var RARE_LABEL_MINIMUM = 5;
  var MINIMUM_UNITS = 2;
  var DIVERGENCE_MINIMUM_SAMPLES = 10;
  var RISK_MINIMUM_SAMPLES = 10;
  var REPEATED_TRIPLE_MINIMUM = 5;
  var LOW_CONSISTENCY_LIMIT = 20;
  /* 平台固定值，任務設定改不了（§標記員風險評估 第 4 條）。 */
  var RISK = { iaaGap: 0.05, fast: 0.6, veryFast: 0.4, slow: 2 };
  var OTHERS_AGREE = 0.75;
  var EPSILON = 1e-9;

  function sum(values) { return values.reduce(function (a, b) { return a + b; }, 0); }
  function mean(values) { return values.length ? sum(values) / values.length : null; }
  function present(value) { return value !== null && value !== undefined; }
  function deviation(values) {
    var average = mean(values);
    return Math.sqrt(mean(values.map(function (value) { return (value - average) * (value - average); })));
  }
  function median(values) {
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    var middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }
  function pairsOf(items) {
    var pairs = [];
    items.forEach(function (a, i) { items.slice(i + 1).forEach(function (b) { pairs.push([a, b]); }); });
    return pairs;
  }
  function meanPresent(values) { return mean(values.filter(present)); }

  /* ── 讀標記 ────────────────────────────────────────────────────── */

  function answerOf(dataset, annotator, index) {
    var own = dataset.marks[annotator.id] || {};
    return Object.prototype.hasOwnProperty.call(own, index) ? own[index] : undefined;
  }
  function completedCount(dataset, annotator) { return Object.keys(dataset.marks[annotator.id] || {}).length; }
  function activeAnnotators(dataset) {
    return dataset.annotators.filter(function (annotator) { return completedCount(dataset, annotator) > 0; });
  }
  function markedBy(dataset, index, annotators) {
    return annotators.filter(function (annotator) { return answerOf(dataset, annotator, index) !== undefined; });
  }
  function sampleIndexes(dataset, annotators, minimum) {
    return dataset.samples.map(function (_, index) { return index; })
      .filter(function (index) { return markedBy(dataset, index, annotators).length >= minimum; });
  }

  /* ── 一致性指標 ────────────────────────────────────────────────── */

  /* Krippendorff's Alpha。units: [{ values, weight }]；distance 是兩個值的距離平方。 */
  function alpha(units, distance) {
    var usable = units.filter(function (unit) { return unit.values.length >= 2 && unit.weight > 0; });
    var pool = [];
    var observed = 0;
    usable.forEach(function (unit) {
      pairsOf(unit.values).forEach(function (pair) {
        observed += 2 * unit.weight * distance(pair[0], pair[1]) / (unit.values.length - 1);
      });
      unit.values.forEach(function (value) { pool.push({ value: value, weight: unit.weight }); });
    });
    var total = sum(pool.map(function (item) { return item.weight; }));
    var weights = Object.create(null);
    var values = [];
    pool.forEach(function (item) {
      if (weights[item.value] === undefined) { weights[item.value] = 0; values.push(item.value); }
      weights[item.value] += item.weight;
    });
    var expected = sum(pairsOf(values).map(function (pair) {
      return 2 * weights[pair[0]] * weights[pair[1]] * distance(pair[0], pair[1]);
    })) / (total - 1);
    return expected > 0 ? 1 - observed / expected : null;
  }
  function nominal(a, b) { return a === b ? 0 : 1; }
  function interval(a, b) { return (a - b) * (a - b); }

  /* ICC(2,1)：two-way random、absolute agreement。rows 是樣本，欄是標記員。 */
  function icc(rows) {
    var n = rows.length;
    var k = n ? rows[0].length : 0;
    if (n < 2 || k < 2) return null;
    var grand = mean(rows.map(mean));
    var columns = rows[0].map(function (_, j) { return mean(rows.map(function (row) { return row[j]; })); });
    var between = k * sum(rows.map(function (row) { return Math.pow(mean(row) - grand, 2); })) / (n - 1);
    var raters = n * sum(columns.map(function (column) { return Math.pow(column - grand, 2); })) / (k - 1);
    var residual = sum(rows.map(function (row) {
      return sum(row.map(function (value, j) { return Math.pow(value - mean(row) - columns[j] + grand, 2); }));
    })) / ((n - 1) * (k - 1));
    var scale = between + (k - 1) * residual + k * (raters - residual) / n;
    return scale > 0 ? (between - residual) / scale : null;
  }

  function correlation(a, b) {
    var ma = mean(a);
    var mb = mean(b);
    var scale = Math.sqrt(sum(a.map(function (x) { return (x - ma) * (x - ma); })) * sum(b.map(function (x) { return (x - mb) * (x - mb); })));
    return scale > 0 ? sum(a.map(function (x, i) { return (x - ma) * (b[i] - mb); })) / scale : null;
  }
  function ranks(values) {
    return values.map(function (value) {
      var below = values.filter(function (other) { return other < value; }).length;
      var same = values.filter(function (other) { return other === value; }).length;
      return below + (same + 1) / 2;
    });
  }

  function scoreAt(answer, dimension) { return dimension === null ? answer : answer[dimension]; }

  /* 每一列是大家都標過的樣本；標不到一半的人不進這張表，才不會因為一個人而丟掉其他樣本。 */
  function scoreRows(dataset, annotators, dimension) {
    function has(annotator, index) {
      var answer = answerOf(dataset, annotator, index);
      return answer !== undefined && present(scoreAt(answer, dimension));
    }
    var indexes = dataset.samples.map(function (_, index) { return index; });
    var counts = annotators.map(function (annotator) { return indexes.filter(function (index) { return has(annotator, index); }).length; });
    var most = Math.max.apply(null, counts.concat(0));
    var usable = annotators.filter(function (_, i) { return counts[i] * 2 >= most && counts[i] > 0; });
    return indexes
      .filter(function (index) { return usable.length && usable.every(function (annotator) { return has(annotator, index); }); })
      .map(function (index) { return usable.map(function (annotator) { return scoreAt(answerOf(dataset, annotator, index), dimension); }); });
  }

  function itemKey(item) {
    if (item.relation) return [itemKey(item.subject), item.relation, itemKey(item.object)].join('|');
    return [item.start, item.end, item.label].join(':');
  }
  function overlaps(a, b) { return a.start < b.end && b.start < a.end; }

  function matchCount(a, b, isSame) {
    var rest = b.slice();
    return a.filter(function (item) {
      var found = rest.findIndex(function (other) { return isSame(item, other); });
      if (found === -1) return false;
      rest.splice(found, 1);
      return true;
    }).length;
  }
  function exact(a, b) { return itemKey(a) === itemKey(b); }
  function partly(a, b) { return a.label === b.label && overlaps(a, b); }

  /* 兩個人在一批樣本上的 F1；兩邊都沒有標任何東西算完全相同。 */
  function pairF1(dataset, a, b, indexes, isSame, read) {
    var hits = 0;
    var size = 0;
    indexes.forEach(function (index) {
      var left = read(answerOf(dataset, a, index));
      var right = read(answerOf(dataset, b, index));
      hits += matchCount(left, right, isSame);
      size += left.length + right.length;
    });
    return size ? 2 * hits / size : 1;
  }
  function same(value) { return value; }
  function endsOf(triples) {
    var seen = {};
    triples.forEach(function (triple) { [triple.subject, triple.object].forEach(function (end) { seen[itemKey(end)] = end; }); });
    return Object.keys(seen).map(function (key) { return seen[key]; });
  }
  function groupF1(dataset, annotators, isSame, read) {
    return meanPresent(pairsOf(annotators).map(function (pair) {
      var common = sampleIndexes(dataset, pair, 2);
      return common.length ? pairF1(dataset, pair[0], pair[1], common, isSame, read) : null;
    }));
  }

  /* 單位化 u-α：把文字切成各人邊界之間的小段，以長度加權；沒有標記的區段也是一個值。 */
  function unitizedAlpha(dataset, annotators) {
    var units = [];
    sampleIndexes(dataset, annotators, 2).forEach(function (index) {
      var spans = markedBy(dataset, index, annotators).map(function (annotator) { return answerOf(dataset, annotator, index); });
      var cuts = [0, dataset.samples[index].text.length];
      spans.forEach(function (list) { list.forEach(function (span) { cuts.push(span.start, span.end); }); });
      cuts = cuts.filter(function (cut, i) { return cuts.indexOf(cut) === i; }).sort(function (a, b) { return a - b; });
      cuts.slice(1).forEach(function (end, i) {
        var start = cuts[i];
        units.push({
          weight: end - start,
          values: spans.map(function (list) {
            var cover = list.filter(function (span) { return span.start <= start && span.end >= end; })[0];
            return cover ? cover.label : '';
          }),
        });
      });
    });
    return alpha(units, nominal);
  }

  function labelUnits(dataset, annotators, read) {
    return sampleIndexes(dataset, annotators, 2).map(function (index) {
      return { weight: 1, values: markedBy(dataset, index, annotators).map(function (annotator) { return read(answerOf(dataset, annotator, index)); }) };
    });
  }

  /* 正例少於 5 次的標籤排除在巨集平均外；次數以完整路徑計（§多標籤的逐標籤 Alpha 第 2、3 條）。 */
  function rareLabels(dataset, annotators) {
    return dataset.labels.filter(function (label) {
      var positives = sum(annotators.map(function (annotator) {
        var own = dataset.marks[annotator.id];
        return Object.keys(own).filter(function (index) { return own[index].indexOf(label.key) !== -1; }).length;
      }));
      return positives < RARE_LABEL_MINIMUM;
    });
  }

  /* 一群標記員在這一型上的主指標；dimension 只有多維度用。 */
  function agreement(dataset, annotators, dimension, rare) {
    switch (dataset.type) {
      case 'single_label': return alpha(labelUnits(dataset, annotators, same), nominal);
      case 'multi_label': return meanPresent(dataset.labels
        .filter(function (label) { return rare.indexOf(label) === -1; })
        .map(function (label) {
          return alpha(labelUnits(dataset, annotators, function (answer) { return answer.indexOf(label.key) !== -1 ? 1 : 0; }), nominal);
        }));
      case 'single_dim': return icc(scoreRows(dataset, annotators, null));
      case 'multi_dim': return icc(scoreRows(dataset, annotators, dimension));
      case 'sequence_tagging': return unitizedAlpha(dataset, annotators);
      default: return groupF1(dataset, annotators, exact, same);
    }
  }

  /* 個別 IAA：這個人和其他每一位兩兩比較的平均。 */
  function individualAgreement(dataset, annotator, annotators, dimension, rare) {
    return meanPresent(annotators.filter(function (other) { return other !== annotator; }).map(function (other) {
      var pair = [annotator, other];
      return sampleIndexes(dataset, pair, 2).length >= MINIMUM_UNITS ? agreement(dataset, pair, dimension, rare) : null;
    }));
  }

  function fleissKappa(units) {
    var total = 0;
    var shares = {};
    var observed = mean(units.map(function (unit) {
      var counts = {};
      unit.values.forEach(function (value) {
        counts[value] = (counts[value] || 0) + 1;
        shares[value] = (shares[value] || 0) + 1;
      });
      var n = unit.values.length;
      total += n;
      return (sum(Object.keys(counts).map(function (key) { return counts[key] * counts[key]; })) - n) / (n * (n - 1));
    }));
    var expected = sum(Object.keys(shares).map(function (key) { return Math.pow(shares[key] / total, 2); }));
    return expected < 1 ? (observed - expected) / (1 - expected) : null;
  }
  function cohenKappa(units) {
    var n = units.length;
    var categories = {};
    units.forEach(function (unit) { unit.values.forEach(function (value, rater) {
      categories[value] = categories[value] || [0, 0];
      categories[value][rater] += 1;
    }); });
    var observed = units.filter(function (unit) { return unit.values[0] === unit.values[1]; }).length / n;
    var expected = sum(Object.keys(categories).map(function (key) { return categories[key][0] * categories[key][1] / (n * n); }));
    return expected < 1 ? (observed - expected) / (1 - expected) : null;
  }

  /* 輔助指標只照規格主表；回傳 [名稱, 註記, 值]。 */
  function auxiliaryMetrics(dataset, annotators) {
    if (dataset.type === 'single_label') {
      var units = labelUnits(dataset, annotators, same);
      if (!units.length) return [[annotators.length === 2 ? "Cohen's Kappa" : "Fleiss' Kappa", '', null]];
      return annotators.length === 2 ? [["Cohen's Kappa", '', cohenKappa(units)]] : [["Fleiss' Kappa", '', fleissKappa(units)]];
    }
    if (dataset.type === 'single_dim') {
      var byPair = function (measure) {
        return meanPresent(pairsOf(annotators).map(function (pair) {
          var common = sampleIndexes(dataset, pair, 2);
          if (common.length < MINIMUM_UNITS) return null;
          return measure.apply(null, pair.map(function (annotator) {
            return common.map(function (index) { return answerOf(dataset, annotator, index); });
          }));
        }));
      };
      return [
        ["Krippendorff's Alpha", 'interval', alpha(labelUnits(dataset, annotators, same), interval)],
        ['Pearson Correlation', '', byPair(correlation)],
        ['Spearman Correlation', '', byPair(function (a, b) { return correlation(ranks(a), ranks(b)); })],
      ];
    }
    if (dataset.type === 'relation_identification') return [['Entity-level F1', '', groupF1(dataset, annotators, exact, endsOf)]];
    return [];
  }

  /* ── 逐樣本的分歧度（§逐型一致性最低樣本清單 第 8 條）────────────── */

  function counted(values) {
    var counts = {};
    values.forEach(function (value) { counts[value] = (counts[value] || 0) + 1; });
    return counts;
  }
  function split(values) {
    var counts = counted(values);
    return 1 - Math.max.apply(null, Object.keys(counts).map(function (key) { return counts[key]; })) / values.length;
  }
  function majority(values) {
    var counts = counted(values);
    return Object.keys(counts).filter(function (key) { return counts[key] * 2 > values.length; })[0];
  }
  function dimensionsOf(dataset) {
    return dataset.type === 'multi_dim' ? dataset.dimensions.map(function (_, i) { return i; }) : [null];
  }

  function sampleDisagreement(dataset, index, annotators) {
    var here = markedBy(dataset, index, annotators);
    var answers = here.map(function (annotator) { return answerOf(dataset, annotator, index); });
    if (dataset.type === 'single_label') return split(answers);
    if (dataset.type === 'multi_label') {
      return mean(dataset.labels.map(function (label) {
        return split(answers.map(function (answer) { return answer.indexOf(label.key) !== -1; }));
      }));
    }
    if (dataset.type === 'single_dim' || dataset.type === 'multi_dim') {
      return mean(dimensionsOf(dataset).map(function (dimension) {
        return answers.map(function (answer) { return scoreAt(answer, dimension); }).filter(present);
      }).filter(function (values) { return values.length; }).map(deviation));
    }
    return 1 - mean(pairsOf(here).map(function (pair) { return pairF1(dataset, pair[0], pair[1], [index], exact, same); }));
  }

  /* 分類型與片段型的不一致標記員（§高分歧樣本是樣本層的旗標 第 8 條）。 */
  function disagreeing(dataset, index, annotators) {
    var here = markedBy(dataset, index, annotators);
    var found;
    if (dataset.type === 'single_label' || dataset.type === 'multi_label') {
      var views = dataset.type === 'single_label' ? [function (answer) { return answer; }]
        : dataset.labels.map(function (label) { return function (answer) { return String(answer.indexOf(label.key) !== -1); }; });
      var everyone = false;
      found = here.filter(function (annotator) {
        return views.some(function (view) {
          var top = majority(here.map(function (other) { return view(answerOf(dataset, other, index)); }));
          if (top === undefined) { everyone = true; return true; }
          return view(answerOf(dataset, annotator, index)) !== top;
        });
      });
      return everyone ? here : found;
    }
    var overall = 1 - sampleDisagreement(dataset, index, annotators);
    found = here.filter(function (annotator) {
      return mean(here.filter(function (other) { return other !== annotator; }).map(function (other) {
        return pairF1(dataset, annotator, other, [index], exact, same);
      })) < overall - EPSILON;
    });
    return found.length ? found : here;
  }

  function scoreOutliers(dataset, index, annotators) {
    var here = markedBy(dataset, index, annotators);
    var entries = [];
    dimensionsOf(dataset).forEach(function (dimension) {
      var rated = here.filter(function (annotator) { return present(scoreAt(answerOf(dataset, annotator, index), dimension)); });
      var values = rated.map(function (annotator) { return scoreAt(answerOf(dataset, annotator, index), dimension); });
      if (values.length < 3) return;
      var middle = median(values);
      var spread = deviation(values);
      rated.forEach(function (annotator, i) {
        if (Math.abs(values[i] - middle) <= 2 * spread + EPSILON) return;
        var others = annotators.filter(function (other) { return other !== annotator; });
        if (!(individualGroup(dataset, others, dimension) > OTHERS_AGREE)) return;
        entries.push({ annotator: annotator, dimension: dimension, value: values[i], average: mean(values) });
      });
    });
    return entries;
  }
  function individualGroup(dataset, annotators, dimension) {
    return meanPresent(pairsOf(annotators).map(function (pair) {
      return sampleIndexes(dataset, pair, 2).length >= MINIMUM_UNITS ? icc(scoreRows(dataset, pair, dimension)) : null;
    }));
  }

  /* 高分歧樣本：數值型看 2 個標準差與其他人是否一致；其餘看平均加 2 個標準差，至少 10 筆。 */
  function highDivergence(dataset, samples, annotators) {
    if (dataset.type === 'single_dim' || dataset.type === 'multi_dim') {
      return {
        enough: true, limit: null,
        items: samples.map(function (sample) { return { sample: sample, scores: scoreOutliers(dataset, sample.index, annotators) }; })
          .filter(function (item) { return item.scores.length; }),
      };
    }
    if (samples.length < DIVERGENCE_MINIMUM_SAMPLES) return { enough: false, limit: null, items: [] };
    var scores = samples.map(function (sample) { return sample.score; });
    var limit = mean(scores) + 2 * deviation(scores);
    return {
      enough: true, limit: limit,
      items: samples.filter(function (sample) { return sample.score > limit + EPSILON; })
        .map(function (sample) { return { sample: sample, annotators: disagreeing(dataset, sample.index, annotators) }; }),
    };
  }

  /* ── 排名（§逐型標記員品質排名 第 4 條）─────────────────────────── */

  /* 合併聚合參考值：超過一半的人都標的項目。 */
  function mergedReference(dataset, index, annotators) {
    var here = markedBy(dataset, index, annotators);
    var counts = {};
    var items = {};
    here.forEach(function (annotator) {
      answerOf(dataset, annotator, index).forEach(function (item) {
        var key = itemKey(item);
        counts[key] = (counts[key] || 0) + 1;
        items[key] = item;
      });
    });
    return Object.keys(items).filter(function (key) { return counts[key] * 2 > here.length; }).map(function (key) { return items[key]; });
  }

  function rankingValue(dataset, annotator, annotators) {
    var indexes = sampleIndexes(dataset, annotators, 2).filter(function (index) { return answerOf(dataset, annotator, index) !== undefined; });
    if (!indexes.length) return null;
    if (dataset.type === 'single_dim' || dataset.type === 'multi_dim') {
      return meanPresent([].concat.apply([], indexes.map(function (index) {
        return dimensionsOf(dataset).map(function (dimension) {
          var own = scoreAt(answerOf(dataset, annotator, index), dimension);
          var values = markedBy(dataset, index, annotators)
            .map(function (other) { return scoreAt(answerOf(dataset, other, index), dimension); }).filter(present);
          return present(own) && values.length > 1 ? Math.abs(own - mean(values)) : null;
        });
      })));
    }
    if (dataset.type === 'single_label' || dataset.type === 'multi_label') {
      var views = dataset.type === 'single_label' ? [same]
        : dataset.labels.map(function (label) { return function (answer) { return String(answer.indexOf(label.key) !== -1); }; });
      var results = [];
      indexes.forEach(function (index) {
        views.forEach(function (view) {
          var top = majority(markedBy(dataset, index, annotators).map(function (other) { return view(answerOf(dataset, other, index)); }));
          if (top !== undefined) results.push(view(answerOf(dataset, annotator, index)) === top ? 1 : 0);
        });
      });
      return mean(results);
    }
    var hits = 0;
    var size = 0;
    indexes.forEach(function (index) {
      var own = answerOf(dataset, annotator, index);
      var reference = mergedReference(dataset, index, annotators);
      hits += matchCount(own, reference, exact);
      size += own.length + reference.length;
    });
    return size ? 2 * hits / size : 1;
  }

  function ranking(dataset, annotators) {
    var direction = dataset.type === 'single_dim' || dataset.type === 'multi_dim' ? 1 : -1;
    return annotators.map(function (annotator) {
      return { annotator: annotator, value: rankingValue(dataset, annotator, annotators), completed: completedCount(dataset, annotator) };
    }).sort(function (a, b) {
      if (!present(a.value) || !present(b.value)) return present(a.value) ? -1 : (present(b.value) ? 1 : 0);
      return direction * (a.value - b.value);
    });
  }

  /* ── 偏離分析 ──────────────────────────────────────────────────── */

  /* 每一個可比較單位上，這個人偏離群體多少；回傳 { 標記員 id: [幾個標準差] }。 */
  function deviationScores(dataset, annotators) {
    var raw = {};
    annotators.forEach(function (annotator) { raw[annotator.id] = []; });
    var indexes = sampleIndexes(dataset, annotators, 2);
    if (dataset.type === 'single_dim' || dataset.type === 'multi_dim') {
      indexes.forEach(function (index) {
        var here = markedBy(dataset, index, annotators);
        here.forEach(function (annotator) {
          raw[annotator.id].push(Math.max.apply(null, dimensionsOf(dataset).map(function (dimension) {
            var values = here.map(function (other) { return scoreAt(answerOf(dataset, other, index), dimension); }).filter(present);
            var own = scoreAt(answerOf(dataset, annotator, index), dimension);
            var spread = values.length ? deviation(values) : 0;
            return present(own) && spread > 0 ? Math.abs(own - median(values)) / spread : 0;
          })));
        });
      });
      return raw;
    }
    indexes.forEach(function (index) {
      var here = markedBy(dataset, index, annotators);
      function others(annotator) { return here.filter(function (other) { return other !== annotator; }); }
      /* 和多數站在同一邊就是沒有偏離；否則是和他不同的人佔多少。 */
      function gapFrom(read, annotator) {
        var own = read(annotator);
        if (majority(here.map(read)) === own) return 0;
        return mean(others(annotator).map(function (other) { return nominal(own, read(other)); }));
      }
      if (dataset.type === 'single_label') {
        here.forEach(function (annotator) {
          raw[annotator.id].push(gapFrom(function (person) { return answerOf(dataset, person, index); }, annotator));
        });
      } else if (dataset.type === 'multi_label') {
        here.forEach(function (annotator) {
          raw[annotator.id].push(mean(dataset.labels.map(function (label) {
            return gapFrom(function (person) { return String(answerOf(dataset, person, index).indexOf(label.key) !== -1); }, annotator);
          })));
        });
      } else if (dataset.type === 'relation_identification') {
        /* 關係識別只比標記 5 次以上的三元組。 */
        var counts = {};
        here.forEach(function (annotator) { answerOf(dataset, annotator, index).forEach(function (item) {
          counts[itemKey(item)] = (counts[itemKey(item)] || 0) + 1;
        }); });
        Object.keys(counts).filter(function (key) { return counts[key] >= REPEATED_TRIPLE_MINIMUM; }).forEach(function (key) {
          here.forEach(function (annotator) {
            raw[annotator.id].push(gapFrom(function (person) {
              return String(answerOf(dataset, person, index).some(function (item) { return itemKey(item) === key; }));
            }, annotator));
          });
        });
      } else {
        here.forEach(function (annotator) {
          answerOf(dataset, annotator, index).forEach(function (span) {
            var peers = others(annotator);
            var comparable = peers.some(function (other) { return answerOf(dataset, other, index).some(function (item) { return overlaps(span, item); }); });
            if (!comparable) return;
            raw[annotator.id].push(gapFrom(function (person) {
              return String(answerOf(dataset, person, index).some(function (item) { return exact(span, item); }));
            }, annotator));
          });
        });
      }
    });
    var pool = [].concat.apply([], annotators.map(function (annotator) { return raw[annotator.id]; }));
    var average = mean(pool);
    var spread = pool.length ? deviation(pool) : 0;
    annotators.forEach(function (annotator) {
      raw[annotator.id] = raw[annotator.id].map(function (value) { return spread > 0 ? (value - average) / spread : 0; });
    });
    return raw;
  }

  function consistencyRows(dataset, annotators) {
    var scores = deviationScores(dataset, annotators);
    return annotators.map(function (annotator) {
      var own = scores[annotator.id];
      function above(limit) { return own.filter(function (value) { return value > limit + EPSILON; }).length; }
      return { annotator: annotator, units: own.length, moderate: above(1.5), high: above(2) };
    });
  }

  /* ── 速度與風險 ────────────────────────────────────────────────── */

  function secondsOf(annotator) { return Array.isArray(annotator.seconds) ? sum(annotator.seconds) : annotator.seconds; }

  function speedAnomalies(annotators, average) {
    return annotators.map(function (annotator) {
      var ratio = secondsOf(annotator) / average;
      return { annotator: annotator, seconds: secondsOf(annotator), average: average, ratio: ratio,
        kind: ratio < RISK.fast - EPSILON ? 'fast' : (ratio > RISK.slow + EPSILON ? 'slow' : null) };
    }).filter(function (entry) { return entry.kind; });
  }

  function biasOf(dataset, annotator, annotators, dimension) {
    function valuesOf(list) {
      return [].concat.apply([], list.map(function (person) {
        var own = dataset.marks[person.id];
        return Object.keys(own).map(function (index) { return scoreAt(own[index], dimension); }).filter(present);
      }));
    }
    var pool = valuesOf(annotators);
    var gap = mean(valuesOf([annotator])) - mean(pool);
    if (Math.abs(gap) <= deviation(pool)) return null;
    return gap > 0 ? 'high' : 'low';
  }

  var LEVELS = ['normal', 'watch', 'high'];

  /* 每個人一列；多維度逐維度判定，等級取最高的那一個維度，原因分開記。 */
  function riskRows(dataset, annotators, group, options) {
    var isScore = dataset.type === 'single_dim' || dataset.type === 'multi_dim';
    return annotators.map(function (annotator) {
      var completed = completedCount(dataset, annotator);
      var parts = dimensionsOf(dataset).map(function (dimension, i) {
        var seconds = Array.isArray(annotator.seconds) ? annotator.seconds[i] : annotator.seconds;
        var averageSeconds = mean(annotators.map(function (other) { return Array.isArray(other.seconds) ? other.seconds[i] : other.seconds; }));
        var value = individualAgreement(dataset, annotator, annotators, dimension, options.rare);
        var ratio = seconds / averageSeconds;
        var level = 0;
        if ((present(value) && value < group[i] - RISK.iaaGap - EPSILON) || ratio < RISK.fast - EPSILON) level = 1;
        /* 序列標註還沒有門檻，threshold 是 null，這一條不適用。 */
        if ((present(value) && present(options.threshold) && value < options.threshold - EPSILON) || ratio < RISK.veryFast - EPSILON) level = 2;
        var causes = [];
        var bias = isScore ? biasOf(dataset, annotator, annotators, dimension) : null;
        if (bias) causes.push(dimension === null ? 'systematic' : (bias === 'high' ? 'biasHigh' : 'biasLow'));
        if (ratio < RISK.fast - EPSILON) causes.push('fast');
        if (ratio > RISK.slow + EPSILON) causes.push('slow');
        return { dimension: dimension, value: value, level: level, causes: causes };
      });
      var insufficient = completed < RISK_MINIMUM_SAMPLES;
      var level = insufficient ? null : LEVELS[Math.max.apply(null, parts.map(function (part) { return part.level; }))];
      return {
        annotator: annotator, seconds: secondsOf(annotator), completed: completed, insufficient: insufficient, level: level,
        values: parts.map(function (part) { return part.value; }),
        causes: level === null || level === 'normal' ? [] : [].concat.apply([], parts.map(function (part) {
          return part.causes.map(function (cause) { return { cause: cause, dimension: part.dimension }; });
        })),
      };
    });
  }

  /* ── 邊界分歧（只有實體辨識與序列標註）──────────────────────────── */

  /*
   * 任兩位標記員同標籤、有重疊、但起訖不完全一致的片段，一對算一筆（規格 05-02 §邊界分歧分析 第 4 條）。
   * 規格沒有寫一對裡誰是參考值：取同一筆裡較多人標的那個範圍；一樣多就取較長的，
   * 和第 7 條的範例一致（參考值「台大醫院」、標記員「台大」是少標）。
   */
  function boundaryCases(dataset, annotators) {
    var cases = [];
    sampleIndexes(dataset, annotators, 2).forEach(function (index) {
      var sample = dataset.samples[index];
      var here = markedBy(dataset, index, annotators);
      function length(span) { return span.end - span.start; }
      function support(span) {
        return here.filter(function (annotator) {
          return answerOf(dataset, annotator, index).some(function (item) { return exact(span, item); });
        }).length;
      }
      function compare(left, right) {
        if (!partly(left, right) || exact(left, right)) return;
        var isRightReference = (support(right) - support(left) || length(right) - length(left)) > 0;
        var target = isRightReference ? right : left;
        var span = isRightReference ? left : right;
        var kind = 'wrong_boundary';
        if (span.start <= target.start && span.end >= target.end) kind = 'span_too_long';
        else if (span.start >= target.start && span.end <= target.end) kind = 'span_too_short';
        cases.push({
          kind: kind, sample: sample,
          reference: sample.text.slice(target.start, target.end), marked: sample.text.slice(span.start, span.end),
          difference: Math.abs(length(span) - length(target)),
        });
      }
      pairsOf(here).forEach(function (pair) {
        answerOf(dataset, pair[0], index).forEach(function (left) {
          answerOf(dataset, pair[1], index).forEach(function (right) { compare(left, right); });
        });
      });
    });
    return cases;
  }

  /* ── 一型的全部結果 ────────────────────────────────────────────── */

  /* options.threshold 是生效門檻；沒有門檻的型別傳 null。 */
  function analyse(dataset, options) {
    var annotators = activeAnnotators(dataset);
    var comparable = sampleIndexes(dataset, annotators, 2);
    var rare = dataset.type === 'multi_label' ? rareLabels(dataset, annotators) : [];
    var reason = null;
    if (annotators.length < MINIMUM_UNITS) reason = 'annotators';
    else if (comparable.length < MINIMUM_UNITS) reason = 'samples';

    var dimensions = dataset.type !== 'multi_dim' ? null : dataset.dimensions.map(function (name, i) {
      var rows = scoreRows(dataset, annotators, i);
      var short = rows.length && rows[0].length < MINIMUM_UNITS ? 'annotators' : (rows.length < MINIMUM_UNITS ? 'samples' : null);
      return { name: name, value: short ? null : icc(rows), reason: short };
    });
    var value = null;
    if (!reason) value = dimensions ? meanPresent(dimensions.map(function (item) { return item.value; })) : agreement(dataset, annotators, null, rare);
    if (!reason && options.value !== undefined) value = options.value;

    var samples = comparable.map(function (index) {
      return { index: index, id: dataset.samples[index].id, text: dataset.samples[index].text, score: sampleDisagreement(dataset, index, annotators) };
    });
    var average = mean(annotators.map(secondsOf));
    var group = dimensions ? dimensions.map(function (item) { return item.value; }) : [value];
    var isSpan = dataset.type === 'entity_recognition' || dataset.type === 'sequence_tagging';
    var divergence = highDivergence(dataset, samples, annotators);
    var flagged = divergence.items.map(function (item) { return item.sample.index; });
    return {
      type: dataset.type, annotators: annotators, value: present(value) ? value : null, reason: reason,
      n: annotators.length, samples: comparable.length, dimensions: dimensions,
      excludedLabels: rare.map(function (label) { return label.name; }),
      auxiliary: auxiliaryMetrics(dataset, annotators),
      relaxed: dataset.type === 'entity_recognition' && !reason ? groupF1(dataset, annotators, partly, same) : null,
      lowConsistency: samples.slice().sort(function (a, b) { return b.score - a.score || a.index - b.index; }).slice(0, LOW_CONSISTENCY_LIMIT)
        .map(function (sample) { return Object.assign({ flagged: flagged.indexOf(sample.index) !== -1 }, sample); }),
      divergence: divergence,
      ranking: ranking(dataset, annotators),
      averageSeconds: average,
      speed: annotators.length > 1 ? speedAnomalies(annotators, average) : [],
      group: group,
      risk: riskRows(dataset, annotators, group, { rare: rare, threshold: options.threshold }),
      consistency: consistencyRows(dataset, annotators),
      boundary: isSpan ? boundaryCases(dataset, annotators) : null,
    };
  }

  global.LabelSuiteDatasetQualityCalc = { analyse: analyse, completedCount: completedCount, alpha: alpha, nominal: nominal };
}(window));
