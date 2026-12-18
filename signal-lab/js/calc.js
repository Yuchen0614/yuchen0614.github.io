/* 倉位計算核心邏輯（瀏覽器與 Node 測試共用）
   原則：先定每單風險，再算倉位；槓桿是算出來的結果，不是先定的目標。 */
(function (root) {
  'use strict';
  var MAX_EXPOSURE = 3;      // 總曝險上限：本金的 3 倍
  var MAX_TOTAL_RISK_PCT = 3; // 同時持倉總風險上限：本金的 3%

  function positionSize(input) {
    var capital = Number(input.capital);
    var riskPct = Number(input.riskPct);   // 每單風險，% 本金
    var stopPct = Number(input.stopPct);   // 停損距離，% 價格
    var price = Number(input.price) || null;
    if (!(capital > 0)) throw new Error('初始金額必須大於 0');
    if (!(riskPct >= 0.25 && riskPct <= 2)) throw new Error('每單風險需在 0.25%–2% 之間');
    if (!(stopPct > 0 && stopPct <= 50)) throw new Error('停損距離需在 0%–50% 之間');

    var riskAmount = capital * riskPct / 100;          // 這一單最多虧多少錢
    var positionAmount = riskAmount / (stopPct / 100); // 倉位名目金額
    var leverage = positionAmount / capital;           // 需要的槓桿（算出來的）
    var capped = leverage > MAX_EXPOSURE;
    if (capped) { // 停損太近導致倉位過大：以曝險上限反推，實際風險會低於設定
      positionAmount = capital * MAX_EXPOSURE;
      leverage = MAX_EXPOSURE;
      riskAmount = positionAmount * stopPct / 100;
    }
    var byExposure = Math.floor(MAX_EXPOSURE / leverage);
    var byRisk = Math.floor(MAX_TOTAL_RISK_PCT / (riskAmount / capital * 100));
    var maxConcurrent = Math.max(1, Math.min(byExposure, byRisk));
    return {
      riskAmount: round2(riskAmount),
      positionAmount: round2(positionAmount),
      leverage: round2(leverage),
      units: price ? positionAmount / price : null,
      maxConcurrent: maxConcurrent,
      cappedByExposure: capped,
      // 連虧熔斷：虧損達 6R 或本金 10%（先到者）就停手檢討
      circuitBreakerLoss: round2(Math.min(6 * riskAmount, capital * 0.10)),
      circuitBreakerStreak: Math.max(3, Math.floor(Math.min(6, 10 / riskPct)))
    };
  }
  function round2(x) { return Math.round(x * 100) / 100; }
  var api = { positionSize: positionSize, MAX_EXPOSURE: MAX_EXPOSURE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SignalCalc = api;
})(typeof window !== 'undefined' ? window : globalThis);
