/* 紙上交易追蹤核心（瀏覽器與 Node 測試共用）
   只記錄 Donchian 訊號的紙上單：進場、2×ATR 停損、2R 參考目標。
   出場判定（每次載入用最新已收完 4h K 線檢查，保守順序：停損優先）：
   - 盤中觸及停損 → -1R 出場
   - 盤中觸及 2R 目標 → +2R 出場
   - 收盤反向突破 10 根通道 → 以收盤價出場，R 依實際距離計
   資料存在瀏覽器 localStorage，不上傳、不下真實單。 */
(function (root) {
  'use strict';
  var KEY = 'signal-lab-paper-v1';

  function openTrade(coin, dir, entry, atr, ts) {
    var stopDist = 2 * atr;
    return {
      coin: coin, dir: dir, entry: entry, atr: atr,
      stop: dir > 0 ? entry - stopDist : entry + stopDist,
      target: dir > 0 ? entry + 2 * stopDist : entry - 2 * stopDist,
      openedAt: ts, status: 'open', exit: null, exitAt: null, r: null, reason: null
    };
  }

  /* bar: [ts, open, high, low, close]; revChannel: 反向 10 根通道價（多單看低點通道、空單看高點通道） */
  function evaluate(trade, bar, revChannel) {
    if (trade.status !== 'open') return trade;
    var ts = bar[0], high = bar[2], low = bar[3], close = bar[4];
    if (ts <= trade.openedAt) return trade;
    var stopDist = Math.abs(trade.entry - trade.stop);
    function closeAt(price, reason) {
      trade.status = 'closed'; trade.exit = price; trade.exitAt = ts; trade.reason = reason;
      trade.r = Math.round(((price - trade.entry) * trade.dir / stopDist) * 1000) / 1000;
      return trade;
    }
    if (trade.dir > 0) {
      if (low <= trade.stop) return closeAt(trade.stop, '停損');
      if (high >= trade.target) return closeAt(trade.target, '達 2R 目標');
      if (revChannel != null && close < revChannel) return closeAt(close, '反向 10 通道出場');
    } else {
      if (high >= trade.stop) return closeAt(trade.stop, '停損');
      if (low <= trade.target) return closeAt(trade.target, '達 2R 目標');
      if (revChannel != null && close > revChannel) return closeAt(close, '反向 10 通道出場');
    }
    return trade;
  }

  function stats(trades) {
    var closed = trades.filter(function (t) { return t.status === 'closed'; });
    var open = trades.filter(function (t) { return t.status === 'open'; });
    var wins = closed.filter(function (t) { return t.r > 0; }).length;
    var totalR = closed.reduce(function (s, t) { return s + t.r; }, 0);
    var last30 = closed.slice(-30);
    var last30R = last30.reduce(function (s, t) { return s + t.r; }, 0);
    return {
      openCount: open.length, closedCount: closed.length,
      winRate: closed.length ? wins / closed.length : null,
      totalR: Math.round(totalR * 1000) / 1000,
      expectancyR: closed.length ? Math.round(totalR / closed.length * 1000) / 1000 : null,
      last30ExpectancyR: last30.length ? Math.round(last30R / last30.length * 1000) / 1000 : null
    };
  }

  /* ATR(14)：與 app.js 即時訊號相同算法（最近 14 根 True Range 簡單平均） */
  function atr14(bars, endIdx) {
    var s = 0;
    for (var i = endIdx - 13; i <= endIdx; i++) {
      var pc = bars[i - 1][4];
      s += Math.max(bars[i][2] - bars[i][3], Math.abs(bars[i][2] - pc), Math.abs(bars[i][3] - pc)) / 14;
    }
    return s;
  }

  /* 回填：逐根掃描最近 windowBars 根已收完 4h K 線（預設 180 根＝30 天），
     用與即時訊號完全相同的規則補記錯過的 Donchian 20 紙上單：
     - 收盤突破前 20 根高/低點 → 進場，停損 2×ATR(14)，目標 2R
     - 同幣同時最多一筆持倉；先判定既有持倉出場（停損/2R/反向 10 通道）再看新訊號
     - 以「幣別+訊號時間」去重，已記錄的訊號不重複補
     - since（ms）之前的訊號不補（清除紀錄後不把舊單補回來）
     - until（ms）之後的訊號不新增（策略停用後只判定既有持倉出場）
     回傳本次新增筆數；trades 就地更新並依進場時間排序。 */
  function backfill(trades, coin, bars, opts) {
    opts = opts || {};
    var windowBars = opts.windowBars || 180;
    var since = opts.since || 0;
    var until = opts.until || Infinity;
    if (!bars || bars.length < 22) return 0;
    var scanStart = Math.max(21, bars.length - windowBars);
    var seen = {};
    trades.forEach(function (t) { seen[t.coin + '@' + t.openedAt] = true; });
    var added = 0;
    for (var i = 10; i < bars.length; i++) {
      var bar = bars[i], ts = bar[0];
      var prev10 = bars.slice(i - 10, i);
      var hi10 = Math.max.apply(null, prev10.map(function (b) { return b[2]; }));
      var lo10 = Math.min.apply(null, prev10.map(function (b) { return b[3]; }));
      trades.forEach(function (t) {
        if (t.coin === coin && t.status === 'open') evaluate(t, bar, t.dir > 0 ? lo10 : hi10);
      });
      if (i < scanStart || ts <= since || ts > until) continue;
      var prev20 = bars.slice(i - 20, i);
      var hi20 = Math.max.apply(null, prev20.map(function (b) { return b[2]; }));
      var lo20 = Math.min.apply(null, prev20.map(function (b) { return b[3]; }));
      var don = bar[4] > hi20 ? 1 : (bar[4] < lo20 ? -1 : 0);
      if (don === 0 || seen[coin + '@' + ts]) continue;
      var occupied = trades.some(function (t) {
        return t.coin === coin && t.openedAt <= ts &&
          (t.status === 'open' || (t.exitAt != null && ts < t.exitAt));
      });
      if (occupied) continue;
      var trade = openTrade(coin, don, bar[4], atr14(bars, i), ts);
      trade.backfilled = true;
      trades.push(trade);
      seen[coin + '@' + ts] = true;
      added++;
    }
    trades.sort(function (a, b) { return a.openedAt - b.openedAt; });
    return added;
  }

  function load(storage) {
    try {
      var raw = storage.getItem(KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function save(storage, trades) {
    try { storage.setItem(KEY, JSON.stringify(trades)); } catch (e) { /* 隱私模式等存不了就略過 */ }
  }

  /* 清除紀錄時記下清除時間，之後回填只補清除之後的訊號 */
  function clear(storage, now) {
    save(storage, []);
    try { storage.setItem(KEY + '-cleared', String(now || Date.now())); } catch (e) { /* 略過 */ }
  }
  function loadCleared(storage) {
    try { return Number(storage.getItem(KEY + '-cleared')) || 0; } catch (e) { return 0; }
  }

  var api = { KEY: KEY, openTrade: openTrade, evaluate: evaluate, stats: stats, load: load, save: save,
    backfill: backfill, atr14: atr14, clear: clear, loadCleared: loadCleared };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SignalPaper = api;
})(typeof window !== 'undefined' ? window : globalThis);
