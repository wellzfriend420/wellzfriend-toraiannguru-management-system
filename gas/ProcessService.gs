// ============================================================
// ProcessService.gs - 工程サービス
// 複数担当者対応・歩留まり自動計算・人別生産性記録
// ============================================================

const ProcessService = {

  save(payload) {
    const d = payload;
    const now = nowJST();
    const processId = generateId("PRC");

    const beforeQty = Number(d.beforeQty) || 0;
    const afterQty  = Number(d.afterQty)  || 0;

    // 自動計算
    const yieldRate  = beforeQty > 0 ? Math.round((afterQty / beforeQty) * 10000) / 100 : 0;
    const lossQty    = beforeQty - afterQty;
    const lossRate   = beforeQty > 0 ? Math.round((lossQty / beforeQty) * 10000) / 100 : 0;
    const totalMins  = Number(d.totalMinutes) || 0;
    const kgPerHour  = totalMins > 0 ? Math.round((afterQty / (totalMins / 60)) * 100) / 100 : 0;

    // ① T_工程（ヘッダー）に登録（使用原料・加工後商品も記録する）
    appendRow(CONFIG.SHEETS.T_PROCESS, [
      processId,
      d.workDate,
      d.lotNo || "",
      d.deptId,
      d.processId,
      beforeQty,
      afterQty,
      d.unit || "g",
      yieldRate,
      lossQty,
      lossRate,
      d.startTime || "",
      d.endTime   || "",
      totalMins,
      d.destination || "",  // 振分先
      d.memo || "",
      now,
      d.rawMaterialId || "",
      d.outputProductId || "",
    ]);

    // ② T_工程_担当者（明細）に複数人登録
    const workers = d.workers || [];
    workers.forEach(w => {
      const workerMins = Number(w.minutes) || 0;
      const workerQty  = Number(w.quantity) || 0;
      const productivity = workerMins > 0
        ? Math.round((workerQty / (workerMins / 60)) * 100) / 100
        : 0;

      appendRow(CONFIG.SHEETS.T_PROCESS_WORKER, [
        generateId("PWK"),
        processId,
        w.employeeId,
        workerMins,
        workerQty,
        productivity,
        now,
      ]);
    });

    // ③ 在庫移動（商品ベース：使用原料を先入先出で減らし、加工後商品を増やす）
    let lossAmount = 0;
    if (d.rawMaterialId) {
      const reduceResult = InventoryEngine.reduceStock({
        itemId:    d.rawMaterialId,
        flavor:    "",
        stockType: "原料在庫",
        quantity:  beforeQty,
      });
      // 先入先出で実際に消費されたロットの単価から、ロス分の金額を計算する
      if (reduceResult && reduceResult.reducedLots && lossQty > 0) {
        const totalReduced = reduceResult.reducedLots.reduce((sum, l) => sum + l.qty, 0);
        const avgUnitPrice = totalReduced > 0
          ? reduceResult.reducedLots.reduce((sum, l) => sum + l.qty * l.unitPrice, 0) / totalReduced
          : 0;
        lossAmount = Math.round(avgUnitPrice * lossQty);
      }
    }

    if (d.outputProductId && d.destination !== "廃棄" && afterQty > 0) {
      InventoryEngine.addStock({
        itemId:    d.outputProductId,
        itemName:  d.outputProductName || "",
        flavor:    "",
        stockType: d.destination === "チップス用" ? "加工済在庫" : "完成品在庫",
        lotNo:     d.lotNo || "",
        location:  d.deptId,
        consigneeId: "",
        quantity:  afterQty,
        unit:      d.unit || "g",
        unitPrice: 0,
      });
    }

    // ④ 工程ロスを原価（部門別損益の原材料費）に反映
    if (lossAmount > 0) {
      CostEngine.addProcessLoss({
        yearMonth: d.workDate.substring(0, 7),
        deptId:    d.deptId,
        lossAmount: lossAmount,
      });
    }

    // ⑤ 工程分析を更新
    AnalysisEngine.updateProcessAnalysis({
      yearMonth:  d.workDate.substring(0, 7),
      deptId:     d.deptId,
      processId:  d.processId,
      totalMins,
      afterQty,
      yieldRate,
      lossRate,
    });

    // ⑥ 人別分析を更新
    workers.forEach(w => {
      AnalysisEngine.updatePersonAnalysis({
        yearMonth:   d.workDate.substring(0, 7),
        employeeId:  w.employeeId,
        processId:   d.processId,
        minutes:     Number(w.minutes) || 0,
        quantity:    Number(w.quantity) || 0,
        yieldRate,
      });
    });

    writeLog("INSERT", CONFIG.SHEETS.T_PROCESS, processId, `工程記録: ${d.processId} ロット:${d.lotNo} ロス金額:${lossAmount}`);
    return successResponse({ processId, lossAmount }, "工程実績を登録しました");
  },
};
