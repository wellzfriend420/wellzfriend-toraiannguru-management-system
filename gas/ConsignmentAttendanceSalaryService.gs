// ============================================================
// ConsignmentService.gs - 委託販売サービス
// ============================================================

const ConsignmentService = {

  // 委託出荷登録
  saveShip(payload) {
    const d = payload;
    const now = nowJST();
    const shipId = generateId("CSH");

    appendRow(CONFIG.SHEETS.T_CONSIGN_SHIP, [
      shipId, d.shipDate, d.consigneeId, d.productId,
      d.flavor || "", d.quantity, d.unit || "", d.memo || "", now,
    ]);

    // 本社完成品在庫を減少
    InventoryEngine.reduceStock({
      itemId: d.productId, flavor: d.flavor || "",
      stockType: "完成品在庫", quantity: Number(d.quantity),
    });

    // 委託先在庫を増加
    InventoryEngine.addStock({
      itemId: d.productId, itemName: d.productName || "",
      flavor: d.flavor || "", stockType: "委託先在庫",
      lotNo: "", location: "", consigneeId: d.consigneeId,
      quantity: Number(d.quantity), unit: d.unit || "", unitPrice: 0,
    });

    writeLog("INSERT", CONFIG.SHEETS.T_CONSIGN_SHIP, shipId, "委託出荷");
    return successResponse({ shipId }, "委託出荷を登録しました");
  },

  // 販売報告登録（ここで初めて売上・売掛を生成）
  saveReport(payload) {
    const d = payload;
    const now = nowJST();
    const reportId = generateId("CRP");

    appendRow(CONFIG.SHEETS.T_CONSIGN_REPORT, [
      reportId, d.reportDate, d.consigneeId, d.productId,
      d.flavor || "", d.soldQty, d.soldAmount, d.commission,
      d.returnQty || 0, d.wasteQty || 0,
      d.settlementDate || "", d.scheduledReceiveDate || "",
      d.memo || "", now,
    ]);

    // 委託先在庫を減少（販売分＋返品＋廃棄）
    const totalOut = Number(d.soldQty) + Number(d.returnQty || 0) + Number(d.wasteQty || 0);
    InventoryEngine.reduceConsigneeStock({
      consigneeId: d.consigneeId, itemId: d.productId,
      flavor: d.flavor || "", quantity: totalOut,
    });

    // 返品があれば本社在庫に戻す
    if (Number(d.returnQty) > 0) {
      InventoryEngine.addStock({
        itemId: d.productId, itemName: "", flavor: d.flavor || "",
        stockType: "完成品在庫", lotNo: "", location: "",
        consigneeId: "", quantity: Number(d.returnQty), unit: "", unitPrice: 0,
      });
    }

    // 売上は総額、販売手数料は経費原本へ分ける（損益の内訳を再計算可能にする）
    const netAmount = Number(d.soldAmount) - Number(d.commission);
    const salesId = generateId("SAL");
    appendRow(CONFIG.SHEETS.T_SALES, [
      salesId, d.reportDate, "委託販売", d.consigneeId, "",
      d.productId, d.flavor || "", d.soldQty, d.unit || "", 0, Number(d.soldAmount),
      "掛売上", d.settlementDate || "", d.scheduledReceiveDate || "", "", d.memo || "", now,
    ]);

    if (Number(d.commission) > 0) {
      appendRow(CONFIG.SHEETS.T_EXPENSE, [
        generateId("EXP"), d.reportDate, d.deptId || "", "販管費", "販売手数料",
        Number(d.commission), "相殺", d.settlementDate || "", d.receiveAccountId || "",
        d.consigneeId, "委託販売報告から自動計上", now, "有効", "委託販売報告", reportId,
      ]);
    }

    // 売掛生成
    const receivableId = generateId("REC");
    appendRow(CONFIG.SHEETS.A_RECEIVABLE, [
      receivableId, salesId, d.consigneeId, d.consigneeName || "",
      netAmount, d.scheduledReceiveDate || "", 0, netAmount, "未回収", 0, "", "", now,
    ]);

    // 資金繰りへ入金予定
    CashflowService.addEntry({
      date: d.scheduledReceiveDate || "", type: "入金",
      summary: "委託販売精算", accountId: "",
      scheduled: netAmount, actual: 0, status: "予定",
      sourceType: "売掛", sourceId: receivableId, memo: d.memo || "",
    });

    writeLog("INSERT", CONFIG.SHEETS.T_CONSIGN_REPORT, reportId, "委託販売報告");
    return successResponse({ reportId }, "販売報告を登録しました");
  },
};

// ============================================================
// AttendanceService.gs - 勤怠サービス（原価配賦用）
// ============================================================

const AttendanceService = {

  save(payload) {
    const d = payload;
    const now = nowJST();
    const attendId = generateId("ATT");

    const employee = findMasterById(CONFIG.SHEETS.M_EMPLOYEE, "従業員ID", d.employeeId);
    const hourlyWage = employee ? Number(employee["時給"]) : 0;
    const laborCost = Math.round((Number(d.workMinutes) / 60) * hourlyWage);

    appendRow(CONFIG.SHEETS.T_ATTENDANCE, [
      attendId, d.workDate, d.employeeId, d.deptId,
      d.processId || "", d.workMinutes, hourlyWage, laborCost,
      d.memo || "", now,
    ]);

    // 労務費の原本は T_勤怠。A_原価へ増分加算せず、集計時に再計算する。

    writeLog("INSERT", CONFIG.SHEETS.T_ATTENDANCE, attendId, "勤怠登録");
    return successResponse({ attendId, laborCost }, "勤怠を登録しました");
  },
};

// ============================================================
// SalaryService.gs - 給与予定サービス
// ============================================================

const SalaryService = {

  save(payload) {
    const d = payload;
    const now = nowJST();
    const salaryId = generateId("SAR");

    appendRow(CONFIG.SHEETS.T_SALARY, [
      salaryId, d.scheduledPayDate, d.scheduledAmount,
      d.payAccountId || "", d.memo || "", now,
    ]);

    // 資金繰りへ給与支払予定を生成
    CashflowService.addEntry({
      date:       d.scheduledPayDate,
      type:       "出金",
      summary:    "給与支払",
      accountId:  d.payAccountId || "",
      scheduled:  d.scheduledAmount,
      actual:     0,
      status:     "予定",
      sourceType: "給与予定",
      sourceId:   salaryId,
      memo:       d.memo || "",
    });

    writeLog("INSERT", CONFIG.SHEETS.T_SALARY, salaryId, "給与予定登録");
    return successResponse({ salaryId }, "給与予定を登録しました");
  },
};
