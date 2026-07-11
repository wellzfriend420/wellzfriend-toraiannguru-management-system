// ============================================================
// ProductionService.gs - 製造サービス
// ============================================================

const ProductionService = {

  save(payload) {
    const d = payload;
    const now = nowJST();
    const productionId = generateId("PRD");

    const usedQty     = Number(d.usedQty)    || 0;
    const completedQty = Number(d.completedQty) || 0;
    const defectQty   = Number(d.defectQty)  || 0;
    const wasteQty    = Number(d.wasteQty)   || 0;
    const workMins    = Number(d.workMinutes) || 0;
    const workers     = Number(d.workerCount) || 1;

    // ① T_製造 に登録
    appendRow(CONFIG.SHEETS.T_PRODUCTION, [
      productionId,
      d.productionDate,
      d.lotNo || "",
      d.productId,
      d.flavor || "",
      usedQty,
      completedQty,
      defectQty,
      wasteQty,
      workMins,
      workers,
      d.employeeId || "",
      d.memo || "",
      now,
      d.rawMaterialId || "",
      d.deptId || "DEPT002",
    ]);

    // ② 加工済在庫を減少
    InventoryEngine.reduceStock({
      itemId:    d.rawMaterialId || d.productId,
      flavor:    "",
      stockType: "加工済在庫",
      quantity:  usedQty,
    });

    // ③ 完成品在庫・フレーバー別在庫を増加
    InventoryEngine.addStock({
      itemId:    d.productId,
      itemName:  d.productName || "",
      flavor:    d.flavor || "",
      stockType: "完成品在庫",
      lotNo:     d.lotNo || "",
      location:  "",
      consigneeId: "",
      quantity:  completedQty,
      unit:      d.unit || "袋",
      unitPrice: 0,
    });

    // ④ 原価計算
    CostEngine.calcProductionCost({
      productionId,
      yearMonth:    d.productionDate.substring(0, 7),
      productId:    d.productId,
      rawMaterialId: d.rawMaterialId || "",
      flavor:       d.flavor || "",
      deptId:       d.deptId || "DEPT002",
      usedQty,
      completedQty,
      workMins,
      workers,
    });

    writeLog("INSERT", CONFIG.SHEETS.T_PRODUCTION, productionId, `製造: ${d.productId} ${d.flavor}`);
    return successResponse({ productionId }, "製造実績を登録しました");
  },
};
