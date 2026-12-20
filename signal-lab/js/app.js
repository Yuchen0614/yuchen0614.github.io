'use strict';
var COINS = ['BTC', 'ETH', 'SOL'];
function $(id) { return document.getElementById(id); }
function fmt(x, d) { return x == null ? '—' : Number(x).toLocaleString('en-US', { maximumFractionDigits: d == null ? 2 : d }); }

/* ---------- 回測結果 ---------- */
fetch('data/backtest-results.json').then(function (r) {
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}).then(function (d) {
  var badge = $('modeBadge');
  badge.textContent = '模式：無可用策略 — Donchian 20 已於 2026-12-20 停用（近 30 天紙上期望值 −0.62R/筆，觸發停用條件），目前不發報單';
  badge.className = 'badge paper';
  $('btMeta').textContent = '資料：' + d.source + '，' + d.range[0] + ' ~ ' + d.range[1] +
    '；樣本內外切分日 ' + d.split_date + '（前 70% / 後 30%）。';
  var rows = Object.keys(d.strategies).map(function (k) {
    var s = d.strategies[k], i = s.in_sample, o = s.out_of_sample;
    function cells(m) {
      return '<td>' + m.trades + '</td><td>' + fmt(m.win_rate * 100, 1) + '%</td><td>' +
        fmt(m.expectancy_r, 3) + 'R</td><td>' + fmt(m.profit_factor, 2) + '</td><td>' +
        fmt(m.max_drawdown_r, 1) + 'R</td>';
    }
    return '<tr><td>' + s.name + '</td>' + cells(i) + cells(o) +
      '<td class="' + (s.passed ? 'pass' : 'fail') + '">' + (s.passed ? '通過' : '未通過') + '</td></tr>';
  }).join('');
  $('btTable').innerHTML = '<table><thead><tr><th>策略</th>' +
    '<th colspan="5">樣本內（交易數/勝率/期望值/獲利因子/最大回撤）</th>' +
    '<th colspan="5">樣本外</th><th>判定</th></tr></thead><tbody>' + rows + '</tbody></table>';
}).catch(function (e) {
  $('modeBadge').textContent = '回測結果讀不到（' + e.message + '）— 請用本機伺服器開啟，不要直接雙擊檔案';
  $('modeBadge').className = 'badge paper';
  $('btMeta').textContent = '無法載入 data/backtest-results.json。';
});

/* ---------- 即時訊號（瀏覽器端計算） ---------- */
function ema(vals, n) {
  var k = 2 / (n + 1), e = vals[0];
  for (var i = 1; i < vals.length; i++) e = vals[i] * k + e * (1 - k);
  return e;
}
function rsi(closes, n) {
  var g = 0, l = 0;
  for (var i = closes.length - n; i < closes.length; i++) {
    var d = closes[i] - closes[i - 1];
    g += Math.max(d, 0) / n; l += Math.max(-d, 0) / n;
  }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}
function atr(bars, n) {
  var s = 0;
  for (var i = bars.length - n; i < bars.length; i++) {
    var pc = bars[i - 1][4];
    s += Math.max(bars[i][2] - bars[i][3], Math.abs(bars[i][2] - pc), Math.abs(bars[i][3] - pc)) / n;
  }
  return s;
}
function signalCard(coin, bars) {
  var closes = bars.map(function (b) { return b[4]; });
  var last = bars[bars.length - 1], prev = bars.slice(-21, -1);
  var hi = Math.max.apply(null, prev.map(function (b) { return b[2]; }));
  var lo = Math.min.apply(null, prev.map(function (b) { return b[3]; }));
  var don = last[4] > hi ? 1 : (last[4] < lo ? -1 : 0);
  var e20 = ema(closes, 20), e50 = ema(closes, 50);
  var trend = e20 > e50 ? 1 : -1;
  var r = rsi(closes, 14), a = atr(bars, 14);
  function label(d, yes, no) {
    return d > 0 ? '<span class="sig long">' + yes + '</span>'
      : d < 0 ? '<span class="sig short">' + no + '</span>' : '<span class="sig none">無訊號</span>';
  }
  return '<div class="card"><h3>' + coin + '/USDT 永續 · 4h</h3>' +
    '<div class="px">$' + fmt(last[4], last[4] < 10 ? 3 : 2) + '</div>' +
    '<p>Donchian 突破：' + label(don, '做多訊號', '做空訊號') + '<br>' +
    'EMA 趨勢：' + label(trend, '多頭排列', '空頭排列') + '<br>' +
    'RSI(14)：' + fmt(r, 1) + (r < 30 ? '（超賣）' : r > 70 ? '（超買）' : '') + '<br>' +
    'ATR(14)：$' + fmt(a, 2) + '（' + fmt(a / last[4] * 100, 2) + '%，2×ATR 停損距離約 ' +
    fmt(2 * a / last[4] * 100, 2) + '%）</p></div>';
}
Promise.all(COINS.map(function (coin) {
  var url = 'https://www.okx.com/api/v5/market/history-candles?instId=' + coin + '-USDT-SWAP&bar=4H&limit=300';
  return fetch(url).then(function (r) { return r.json(); }).then(function (d) {
    if (!d.data || !d.data.length) throw new Error('無資料');
    var bars = d.data.filter(function (c) { return c[8] === '1'; })
      .map(function (c) { return [Number(c[0]), +c[1], +c[2], +c[3], +c[4]]; }).reverse();
    return { coin: coin, bars: bars, html: signalCard(coin, bars) };
  }).catch(function (e) {
    return { coin: coin, bars: null, html: '<div class="card"><h3>' + coin +
      '</h3><p class="sig short">無法連線 OKX（' + e.message + '），不顯示假數字。</p></div>' };
  });
})).then(function (results) {
  $('signalGrid').innerHTML = results.map(function (r) { return r.html; }).join('');
  $('signalTime').textContent = '更新時間：' + new Date().toLocaleString('zh-TW') + '（訊號以最後一根已收完的 4h K 線計算）';
  updatePaper(results);
});

/* ---------- 紙上交易追蹤 ---------- */
function updatePaper(results) {
  var P = window.SignalPaper;
  var trades = P.load(window.localStorage);
  var since = P.loadCleared(window.localStorage);
  results.forEach(function (r) {
    if (!r.bars || r.bars.length < 22) return;
    // 回填最近 30 天（180 根 4h）錯過的訊號並逐根判定出場；規則與即時訊號相同、自動去重
    P.backfill(trades, r.coin, r.bars, { windowBars: 180, since: since, until: Date.UTC(2026, 11, 19, 16, 0, 0) }); // Donchian 20 於 2026-12-20 停用，不再新增
  });
  P.save(window.localStorage, trades);
  renderPaper(trades);
}
function renderPaper(trades) {
  var P = window.SignalPaper, st = P.stats(trades);
  function px(x) { return x == null ? '—' : '$' + fmt(x, x < 10 ? 3 : 2); }
  $('paperStats').innerHTML = '<p>持倉中 <b>' + st.openCount + '</b> 筆 · 已平倉 <b>' +
    st.closedCount + '</b> 筆' +
    (st.closedCount ? ' · 勝率 <b>' + fmt(st.winRate * 100, 1) + '%</b> · 累計 <b>' +
      fmt(st.totalR, 2) + 'R</b> · 期望值 <b>' + fmt(st.expectancyR, 3) + 'R/筆</b>' +
      (st.closedCount >= 30 ? ' · 最近 30 筆期望值 <b>' + fmt(st.last30ExpectancyR, 3) + 'R</b>' +
        (st.last30ExpectancyR < 0 ? ' <span class="sig short">（轉負：依停用條件停手檢討）</span>' : '') : '') : '') +
    '</p>';
  if (!trades.length) {
    $('paperTable').innerHTML = '<p class="hint">目前還沒有紙上單。Donchian 20 已停用，不再新增訊號。</p>';
    return;
  }
  var rows = trades.slice().reverse().slice(0, 30).map(function (t) {
    var when = new Date(t.openedAt).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    return '<tr><td>' + when + '</td><td>' + t.coin + '</td>' +
      '<td class="' + (t.dir > 0 ? 'pass' : 'fail') + '">' + (t.dir > 0 ? '做多' : '做空') + '</td>' +
      '<td>' + px(t.entry) + '</td><td>' + px(t.stop) + '</td><td>' + px(t.target) + '</td>' +
      '<td>' + (t.status === 'open' ? '持倉中' : px(t.exit) + '（' + t.reason + '）') + '</td>' +
      '<td>' + (t.r == null ? '—' : fmt(t.r, 2) + 'R') + '</td></tr>';
  }).join('');
  $('paperTable').innerHTML = '<table><thead><tr><th>進場時間</th><th>幣</th><th>方向</th>' +
    '<th>進場</th><th>停損</th><th>目標(2R)</th><th>出場</th><th>R</th></tr></thead><tbody>' +
    rows + '</tbody></table>';
}
$('paperClear').addEventListener('click', function () {
  if (window.confirm('確定清除全部紙上交易紀錄？')) {
    window.SignalPaper.clear(window.localStorage);
    renderPaper([]);
  }
});


/* ---------- 候選策略回測（未部署） ---------- */
fetch('data/backtest-candidates.json').then(function (r) {
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}).then(function (d) {
  var rows = Object.keys(d.strategies).map(function (k) {
    var s = d.strategies[k], o = s.out_of_sample;
    return '<tr><td>' + s.name + '</td><td>' + o.trades + '</td><td>' + fmt(o.win_rate * 100, 1) +
      '%</td><td>' + fmt(o.expectancy_r, 3) + 'R</td><td>' + fmt(o.profit_factor, 2) + '</td><td>' +
      fmt(o.max_drawdown_r, 1) + 'R</td><td class="' + (s.passed ? 'pass' : 'fail') + '">' +
      (s.passed ? '通過（未部署）' : '未通過') + '</td></tr>';
  }).join('');
  $('candTable').innerHTML = '<table><thead><tr><th>候選策略</th><th>樣本外交易數</th><th>勝率</th>' +
    '<th>期望值</th><th>獲利因子</th><th>最大回撤</th><th>判定</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '<p class="hint">資料 ' + d.range[0] + ' ~ ' + d.range[1] + '，切分 ' + d.split_date + '。未部署、不是報單。</p>';
}).catch(function (e) {
  $('candTable').innerHTML = '<p class="hint">候選回測報告尚未產生。</p>';
});

/* ---------- 倉位計算器 ---------- */
function updateCalc() {
  $('riskVal').textContent = Number($('risk').value).toFixed(2) + '%';
  try {
    var r = window.SignalCalc.positionSize({
      capital: $('cap').value, riskPct: $('risk').value,
      stopPct: $('stop').value, price: $('price').value || null
    });
    $('calcOut').innerHTML =
      '這一單最多虧：<b>$' + fmt(r.riskAmount) + '</b>（觸發停損時）<br>' +
      '建議倉位金額：<b>$' + fmt(r.positionAmount) + '</b>' +
      (r.units ? '（約 ' + fmt(r.units, 6) + ' 單位）' : '') + '<br>' +
      '需要的槓桿：<b>' + fmt(r.leverage) + ' 倍</b>（由風險與停損距離算出，上限 3 倍）' +
      (r.cappedByExposure ? '<br><span class="sig short">注意：停損太近，原倉位超過曝險上限，已下修，實際風險低於設定。</span>' : '') + '<br>' +
      '同時最多開：<b>' + r.maxConcurrent + ' 單</b>（總曝險 ≤ 3 倍、總風險 ≤ 本金 3%）<br>' +
      '熔斷：累計虧損達 <b>$' + fmt(r.circuitBreakerLoss) + '</b> 或連虧 ' + r.circuitBreakerStreak + ' 單，先停手檢討。';
  } catch (e) {
    $('calcOut').innerHTML = '<span class="sig short">' + e.message + '</span>';
  }
}
['cap', 'risk', 'stop', 'price'].forEach(function (id) {
  $(id).addEventListener('input', updateCalc);
});
updateCalc();
