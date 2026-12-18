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

  var api = { KEY: KEY, openTrade: openTrade, evaluate: evaluate, stats: stats, load: load, save: save };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SignalPaper = api;
})(typeof window !== 'undefined' ? window : globalThis);
