// ============================================================
// CostEngine.gs - 原価計算エンジン
// ============================================================

const CostEngine = {

  // 製造原価計算
  calcProductionCost(params) {
    const now = nowJST();
    const existing = getSheetData(CONFIG.SHEETS.A_COST).find(r =>
      r["対象年月"] === params.yearMonth &&
      r["部門ID"]   === params.deptId &&
      r["商品ID"]   === params.productId &&
      r["フレーバー"] === params.flavor
    );

    // 原材料費：使用原料数量 × 仕入単価（簡易計算）
    const rawCost = this._calcRawMaterialCost(params.rawMaterialId, params.usedQty);

    // 労務費：作業時間 × 人数 × 平均時給（概算）
    const avgWage = this._getAvgWage(params.deptId);
    const laborCost = Math.round((params.workMins / 60) * params.workers * avgWage);

    if (existing) {
      updateRowById(CONFIG.SHEETS.A_COST, "原価ID", existing["原価ID"], {
        "原材料費":    Number(existing["原材料費"])    + rawCost,
        "労務費":      Number(existing["労務費"])      + laborCost,
        "製造数量":    Number(existing["製造数量"])    + params.completedQty,
        "合計原価":    Number(existing["合計原価"])    + rawCost + laborCost,
        "単位原価":    (Number(existing["合計原価"]) + rawCost + laborCost) /
                       (Number(existing["製造数量"]) + params.completedQty),
        "最終更新日時": now,
      });
    } else {
      const totalCost = rawCost + laborCost;
      appendRow(CONFIG.SHEETS.A_COST, [
        generateId("CST"),
        params.yearMonth,
        params.deptId,
        params.productId,
        params.flavor,
        rawCost,   // 原材料費
        0,         // 包材費
        laborCost, // 労務費
        0,         // 外注費
        0,         // 製造経費
        totalCost,
        params.completedQty,
        params.completedQty > 0 ? Math.round(totalCost / params.completedQty) : 0,
        now,
      ]);
    }
  },

  // 労務費加算（勤怠入力から）
  addLaborCost(params) {
    const existing = getSheetData(CONFIG.SHEETS.A_COST).find(r =>
      r["対象年月"] === params.yearMonth && r["部門ID"] === params.deptId
    );
    const now = nowJST();

    if (existing) {
      const newLabor = Number(existing["労務費"]) + params.laborCost;
      const newTotal = Number(existing["合計原価"]) + params.laborCost;
      updateRowById(CONFIG.SHEETS.A_COST, "原価ID", existing["原価ID"], {
        "労務費":      newLabor,
        "合計原価":    newTotal,
        "最終更新日時": now,
      });
    }
  },

  // ============================================================
  // 工程ロスを記録する（部門別損益で動的に集計するため、専用シートに記録）
  // ============================================================
  addProcessLoss(params) {
    appendRow(CONFIG.SHEETS.A_PROCESS_LOSS, [
      generateId("PLS"),
      params.yearMonth,
      params.deptId,
      params.lossAmount,
      nowJST(),
    ]);
  },

  // 原材料費計算（仕入データから単価を取得）
  _calcRawMaterialCost(productId, usedQty) {
    if (!productId) return 0;
    const purchases = getSheetData(CONFIG.SHEETS.T_PURCHASE);
    const relevant  = purchases.filter(p => p["品目ID"] === productId);
    if (relevant.length === 0) return 0;

    // 直近の仕入単価を使用（移動平均は将来的に実装）
    const latest    = relevant[relevant.length - 1];
    const unitPrice = Number(latest["金額"]) / Number(latest["数量"]) || 0;
    return Math.round(unitPrice * usedQty);
  },

  // 部門平均時給を取得
  _getAvgWage(deptId) {
    const employees = getSheetData(CONFIG.SHEETS.M_EMPLOYEE)
      .filter(e => e["有効フラグ"] === "1");
    if (employees.length === 0) return 1000; // デフォルト
    const total = employees.reduce((sum, e) => sum + (Number(e["時給"]) || 0), 0);
    return Math.round(total / employees.length);
  },
};
