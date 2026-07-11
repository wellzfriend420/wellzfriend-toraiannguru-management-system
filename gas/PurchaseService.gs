// ============================================================
// PurchaseService.gs - 仕入サービス
// 仕入登録 → 在庫加算 → 買掛生成 → 資金繰り生成
// ============================================================

const PurchaseService = {

  save(payload) {
    const d = payload;
    const now = nowJST();
    const purchaseId = generateId("PUR");

    // ① T_仕入 に登録
    appendRow(CONFIG.SHEETS.T_PURCHASE, [
      purchaseId,
      d.purchaseDate,
      d.partnerId,
      d.itemId,
      d.quantity,
      d.unit,
      d.amount,
      d.deptId,
      d.paymentType,
      d.scheduledPayDate || "",
      d.payAccountId || "",
      d.lotNo || "",
      d.memo || "",
      now,
      "",
      "有効",
    ]);

    // ② 在庫加算（原料在庫）
    InventoryEngine.addStock({
      itemId:     d.itemId,
      itemName:   d.itemName || "",
      flavor:     "",
      stockType:  "原料在庫",
      lotNo:      d.lotNo || "",
      location:   d.deptId || "",
      consigneeId: "",
      quantity:   Number(d.quantity),
      unit:       d.unit,
      unitPrice:  Number(d.amount) / Number(d.quantity),
    });

    // ③ 掛仕入なら買掛生成のみ（資金繰りへは自動登録しない。月締めでまとめて支払予定を作る）
    if (d.paymentType === "掛仕入") {
      const payableId = generateId("PAY");
      appendRow(CONFIG.SHEETS.A_PAYABLE, [
        payableId,
        purchaseId,
        d.partnerId,
        d.partnerName || "",
        d.amount,
        d.scheduledPayDate || "",
        0,            // 支払済額
        d.amount,     // 未払額
        "未払",
        0,            // 遅延日数
        "",           // 支払実績日
        "",           // 支払実績額
        now,
        "仕入",
        purchaseId,
      ]);
    }

    // ④ 現金即払・振込即払なら資金繰りへ実績支払
    if (d.paymentType === "現金即払" || d.paymentType === "振込即払") {
      CashflowService.addEntry({
        date:       d.purchaseDate,
        type:       "出金",
        summary:    "仕入現金払",
        accountId:  d.payAccountId || "",
        scheduled:  d.amount,
        actual:     d.amount,
        status:     "実績",
        sourceType: "仕入",
        sourceId:   purchaseId,
        memo:       d.memo || "",
      });
    }

    writeLog("INSERT", CONFIG.SHEETS.T_PURCHASE, purchaseId, "仕入登録: " + d.itemName);
    return successResponse({ purchaseId }, "仕入を登録しました");
  },

  // ============================================================
  // 仕入取消
  // 条件：紐づく買掛が「未払」のままであること
  //       （支払予定済み・支払済の場合は取消不可）
  // ============================================================
  cancel(payload) {
    const purchaseId = payload.purchaseId;
    if (!purchaseId) return errorResponse("仕入IDが指定されていません");

    const purchase = getSheetData(CONFIG.SHEETS.T_PURCHASE).find(p => p["仕入ID"] === purchaseId);
    if (!purchase) return errorResponse("対象の仕入が見つかりません");
    if (purchase["状態"] === "取消済み") return errorResponse("この仕入は既に取消されています");

    // 紐づく買掛の状態を確認
    const payable = getSheetData(CONFIG.SHEETS.A_PAYABLE).find(p => p["仕入ID"] === purchaseId);
    if (payable && payable["状態"] !== "未払") {
      return errorResponse("この仕入の買掛は「" + payable["状態"] + "」のため取消できません。先に支払予定の取消が必要です。");
    }

    const now = nowJST();

    // ① 仕入の状態を「取消済み」にする
    updateRowById(CONFIG.SHEETS.T_PURCHASE, "仕入ID", purchaseId, {
      "状態": "取消済み",
    });

    // ② 在庫を元に戻す（マイナス分を加算して相殺）
    InventoryEngine.reduceStock({
      itemId:    purchase["品目ID"],
      flavor:    "",
      stockType: "原料在庫",
      quantity:  Number(purchase["数量"]),
    });

    // ③ 買掛があれば取消（未払のものだけここに来る）
    if (payable) {
      updateRowById(CONFIG.SHEETS.A_PAYABLE, "買掛ID", payable["買掛ID"], {
        "状態":         "取消済み",
        "未払額":       0,
        "最終更新日時": now,
      });
    }

    writeLog("UPDATE", CONFIG.SHEETS.T_PURCHASE, purchaseId, "仕入取消");
    return successResponse({ purchaseId }, "仕入を取消しました");
  },
};
