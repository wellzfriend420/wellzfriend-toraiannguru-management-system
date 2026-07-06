// ============================================================
// SalesService.gs - 売上サービス
// 売上登録 → 在庫減算 → 売掛生成 → 資金繰り生成
// ============================================================

const SalesService = {

  save(payload) {
    const d = payload;
    const now = nowJST();
    const salesId = generateId("SAL");

    // ① T_売上 に登録
    appendRow(CONFIG.SHEETS.T_SALES, [
      salesId,
      d.salesDate,
      d.salesType,
      d.partnerId,
      d.deptId,
      d.productId,
      d.flavor || "",
      d.quantity,
      d.unit,
      d.unitPrice,
      d.amount,
      d.receivableType,
      d.billingDate || "",
      d.scheduledReceiveDate || "",
      d.receiveAccountId || "",
      d.memo || "",
      now,
    ]);

    // ② 完成品在庫減少
    InventoryEngine.reduceStock({
      itemId:    d.productId,
      flavor:    d.flavor || "",
      stockType: "完成品在庫",
      quantity:  Number(d.quantity),
    });

    // ③ 掛売上なら売掛生成 → 資金繰りへ入金予定
    if (d.receivableType === "掛売上") {
      const receivableId = generateId("REC");
      appendRow(CONFIG.SHEETS.A_RECEIVABLE, [
        receivableId,
        salesId,
        d.partnerId,
        d.partnerName || "",
        d.amount,
        d.scheduledReceiveDate || "",
        0,         // 入金済額
        d.amount,  // 未回収額
        "未回収",
        0,         // 遅延日数
        "",        // 入金実績日
        "",        // 入金実績額
        now,
      ]);

      CashflowService.addEntry({
        date:       d.scheduledReceiveDate || "",
        type:       "入金",
        summary:    "売掛回収",
        accountId:  d.receiveAccountId || "",
        scheduled:  d.amount,
        actual:     0,
        status:     "予定",
        sourceType: "売掛",
        sourceId:   receivableId,
        memo:       d.memo || "",
      });
    }

    // ④ 現金売上・即日入金なら資金繰りへ実績入金
    if (d.receivableType === "現金売上" || d.receivableType === "即日入金") {
      CashflowService.addEntry({
        date:       d.salesDate,
        type:       "入金",
        summary:    "現金売上",
        accountId:  d.receiveAccountId || "",
        scheduled:  d.amount,
        actual:     d.amount,
        status:     "実績",
        sourceType: "売上",
        sourceId:   salesId,
        memo:       d.memo || "",
      });
    }

    writeLog("INSERT", CONFIG.SHEETS.T_SALES, salesId, "売上登録: " + d.productId);
    return successResponse({ salesId }, "売上を登録しました");
  },
};
