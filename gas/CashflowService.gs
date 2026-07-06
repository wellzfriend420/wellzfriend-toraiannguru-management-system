// ============================================================
// CashflowService.gs - 資金繰りサービス（逆反映対応）
// ============================================================

const CashflowService = {

  // 資金繰りエントリー追加
  addEntry(entry) {
    const cashflowId = generateId("CSF");
    appendRow(CONFIG.SHEETS.A_CASHFLOW, [
      cashflowId,
      entry.date,
      entry.type,
      entry.summary,
      entry.accountId,
      entry.scheduled,
      entry.actual || 0,
      entry.status,
      entry.sourceType,
      entry.sourceId,
      entry.deptId || "",
      entry.memo || "",
      nowJST(),
    ]);
    return cashflowId;
  },

  // 資金繰り取得（月別・口座ごとに整形）
  get(params) {
    const all = getSheetData(CONFIG.SHEETS.A_CASHFLOW);
    const yearMonth = params.yearMonth || "";

    const filtered = yearMonth
      ? all.filter(r => formatDate(r["日付"]).startsWith(yearMonth) && r["状態"] !== "取消済み")
      : all.filter(r => r["状態"] !== "取消済み");

    // 日付を表示用に整形（タイムゾーンずれ防止）
    const formatted = filtered.map(r => ({
      ...r,
      "日付": formatDate(r["日付"]),
    }));

    // 日付が古い順に並べる
    formatted.sort((a, b) => new Date(a["日付"]) - new Date(b["日付"]));

    // 口座マスタ
    const accounts = getActiveMaster(CONFIG.SHEETS.M_ACCOUNT);
    const initBalances = {};
    accounts.forEach(a => {
      initBalances[a["口座ID"]] = Number(a["初期残高"]) || 0;
    });

    // 月初残高を計算（対象月より前の実績の合計を初期残高に加算）
    let openingTotal = 0;
    accounts.forEach(a => { openingTotal += initBalances[a["口座ID"]] || 0; });

    if (yearMonth) {
      const beforeMonth = all.filter(r => r["状態"] !== "取消済み" && r["状態"] === "実績" && formatDate(r["日付"]) < yearMonth + "-01");
      beforeMonth.forEach(r => {
        openingTotal += r["区分"] === "入金" ? (Number(r["実績金額"]) || 0) : -(Number(r["実績金額"]) || 0);
      });
    }

    return successResponse({ entries: formatted, initBalances, accounts, openingTotal });
  },

  // ============================================================
  // 資金繰りへの直接入力（仕入・売上以外の入出金。電気代・家賃など）
  // ============================================================
  saveDirectEntry(payload) {
    const d = payload;
    if (!d.date || !d.type || !d.summary || !d.amount) {
      return errorResponse("日付・区分・摘要・金額は必須です");
    }

    const cashflowId = generateId("CSF");
    appendRow(CONFIG.SHEETS.A_CASHFLOW, [
      cashflowId,
      d.date,
      d.type,
      d.summary,
      d.accountId || "",
      d.amount,
      d.isActual ? d.amount : 0,
      d.isActual ? "実績" : "予定",
      "直接入力",
      "",
      d.deptId || "",
      d.memo || "",
      nowJST(),
    ]);

    writeLog("INSERT", CONFIG.SHEETS.A_CASHFLOW, cashflowId, "直接入力: " + d.summary);
    return successResponse({ cashflowId }, "資金繰りに登録しました");
  },

  // ============================================================
  // 資金繰りの取消（発生元の売掛/買掛を未収/未払に戻す）
  // ============================================================
  cancelEntry(payload) {
    const cashflowId = payload.cashflowId;
    if (!cashflowId) return errorResponse("資金繰りIDが指定されていません");

    const entry = getSheetData(CONFIG.SHEETS.A_CASHFLOW).find(r => r["資金繰りID"] === cashflowId);
    if (!entry) return errorResponse("対象の資金繰りデータが見つかりません");
    if (entry["状態"] === "取消済み") return errorResponse("既に取消されています");

    const now = nowJST();
    const sourceType = entry["発生元種別"];
    const sourceId   = entry["発生元ID"];

    // 売掛由来 → 未回収に戻す
    if (sourceType === "売掛") {
      const rec = getSheetData(CONFIG.SHEETS.A_RECEIVABLE).find(r => r["売掛ID"] === sourceId);
      if (rec) {
        updateRowById(CONFIG.SHEETS.A_RECEIVABLE, "売掛ID", sourceId, {
          "状態":         "未回収",
          "入金済額":     0,
          "未回収額":     rec["請求額"],
          "入金実績日":   "",
          "入金実績額":   "",
          "最終更新日時": now,
        });
      }
    }

    // 買掛由来 → 未払に戻す
    if (sourceType === "買掛") {
      const pay = getSheetData(CONFIG.SHEETS.A_PAYABLE).find(p => p["買掛ID"] === sourceId);
      if (pay) {
        updateRowById(CONFIG.SHEETS.A_PAYABLE, "買掛ID", sourceId, {
          "状態":         "未払",
          "支払済額":     0,
          "未払額":       pay["支払予定額"],
          "支払実績日":   "",
          "支払実績額":   "",
          "支払予定日":   "",
          "最終更新日時": now,
        });
      }
    }

    // 買掛まとめ由来 → まとめた買掛を全部未払に戻す
    if (sourceType === "買掛まとめ") {
      const payableIds = sourceId.split(",");
      payableIds.forEach(payableId => {
        const pay = getSheetData(CONFIG.SHEETS.A_PAYABLE).find(p => p["買掛ID"] === payableId);
        if (pay) {
          updateRowById(CONFIG.SHEETS.A_PAYABLE, "買掛ID", payableId, {
            "状態":         "未払",
            "支払済額":     0,
            "未払額":       pay["支払予定額"],
            "支払実績日":   "",
            "支払実績額":   "",
            "支払予定日":   "",
            "最終更新日時": now,
          });
        }
      });
    }

    updateRowById(CONFIG.SHEETS.A_CASHFLOW, "資金繰りID", cashflowId, {
      "状態":         "取消済み",
      "最終更新日時": now,
    });

    writeLog("UPDATE", CONFIG.SHEETS.A_CASHFLOW, cashflowId, "資金繰り取消 → " + sourceType + "逆反映");
    return successResponse({ cashflowId }, "取消しました");
  },

  // 日繰り画面から実績更新 → 逆反映
  updateActual(payload) {
    const { cashflowId, actualDate, actualAmount, status } = payload;
    const now = nowJST();

    // A_資金繰りを更新
    updateRowById(CONFIG.SHEETS.A_CASHFLOW, "資金繰りID", cashflowId, {
      "実績金額":    actualAmount,
      "日付":        actualDate || undefined,
      "状態":        status || "実績",
      "最終更新日時": now,
    });

    // 逆反映：発生元を取得
    const allCashflow = getSheetData(CONFIG.SHEETS.A_CASHFLOW);
    const entry = allCashflow.find(r => r["資金繰りID"] === cashflowId);
    if (!entry) return errorResponse("資金繰りIDが見つかりません");

    const sourceType = entry["発生元種別"];
    const sourceId   = entry["発生元ID"];

    // 売掛由来 → 売掛の入金情報更新
    if (sourceType === "売掛") {
      const currentRec = getSheetData(CONFIG.SHEETS.A_RECEIVABLE)
        .find(r => r["売掛ID"] === sourceId);
      if (currentRec) {
        const newPaid = (Number(currentRec["入金済額"]) || 0) + Number(actualAmount);
        const newBalance = Number(currentRec["請求額"]) - newPaid;
        updateRowById(CONFIG.SHEETS.A_RECEIVABLE, "売掛ID", sourceId, {
          "入金済額":    newPaid,
          "未回収額":    Math.max(0, newBalance),
          "入金実績日":  actualDate,
          "入金実績額":  actualAmount,
          "状態":        newBalance <= 0 ? "入金済" : "一部入金",
          "最終更新日時": now,
        });
      }
    }

    // 買掛由来 → 買掛の支払情報更新
    if (sourceType === "買掛") {
      const currentPay = getSheetData(CONFIG.SHEETS.A_PAYABLE)
        .find(r => r["買掛ID"] === sourceId);
      if (currentPay) {
        const newPaid = (Number(currentPay["支払済額"]) || 0) + Number(actualAmount);
        const newBalance = Number(currentPay["支払予定額"]) - newPaid;
        updateRowById(CONFIG.SHEETS.A_PAYABLE, "買掛ID", sourceId, {
          "支払済額":    newPaid,
          "未払額":      Math.max(0, newBalance),
          "支払実績日":  actualDate,
          "支払実績額":  actualAmount,
          "状態":        newBalance <= 0 ? "支払済" : "一部支払",
          "最終更新日時": now,
        });
      }
    }

    // 買掛まとめ由来 → 複数の買掛をまとめて支払済みにする
    if (sourceType === "買掛まとめ") {
      const payableIds = sourceId.split(",");
      payableIds.forEach(payableId => {
        const currentPay = getSheetData(CONFIG.SHEETS.A_PAYABLE)
          .find(r => r["買掛ID"] === payableId);
        if (currentPay) {
          updateRowById(CONFIG.SHEETS.A_PAYABLE, "買掛ID", payableId, {
            "支払済額":    currentPay["未払額"],
            "未払額":      0,
            "支払実績日":  actualDate,
            "状態":        "支払済",
            "最終更新日時": now,
          });
        }
      });
    }

    writeLog("UPDATE", CONFIG.SHEETS.A_CASHFLOW, cashflowId, `実績更新 → ${sourceType}逆反映`);
    return successResponse({ cashflowId }, "実績を更新しました");
  },

  // ============================================================
  // 複数の買掛をまとめて1つの支払予定として資金繰りに登録する
  // 月締めでまとめて請求が来るケースに対応
  // ============================================================
  createPaymentSchedule(payload) {
    const payableIds = payload.payableIds || [];
    const scheduledDate = payload.scheduledDate;
    const accountId = payload.accountId || "";
    const memo = payload.memo || "";
    const now = nowJST();

    if (payableIds.length === 0) {
      return errorResponse("買掛が選択されていません");
    }

    const allPayables = getSheetData(CONFIG.SHEETS.A_PAYABLE);
    const targets = allPayables.filter(p => payableIds.indexOf(p["買掛ID"]) !== -1);

    if (targets.length === 0) {
      return errorResponse("対象の買掛が見つかりません");
    }

    // 合計金額を計算
    let totalAmount = 0;
    targets.forEach(p => { totalAmount += Number(p["未払額"]) || 0; });

    // 取引先名（複数あればまとめて表示）
    const partnerNames = [];
    targets.forEach(p => {
      if (partnerNames.indexOf(p["取引先名"]) === -1) partnerNames.push(p["取引先名"]);
    });
    const summary = "買掛支払（" + partnerNames.join("・") + "）";

    // 資金繰りへ1件だけ支払予定を登録
    const cashflowId = this.addEntry({
      date:       scheduledDate,
      type:       "出金",
      summary:    summary,
      accountId:  accountId,
      scheduled:  totalAmount,
      actual:     0,
      status:     "予定",
      sourceType: "買掛まとめ",
      sourceId:   payableIds.join(","),
      memo:       memo,
    });

    // 対象の買掛それぞれに、支払予定日・口座・紐づく資金繰りIDを記録
    payableIds.forEach(payableId => {
      updateRowById(CONFIG.SHEETS.A_PAYABLE, "買掛ID", payableId, {
        "状態":         "支払予定済み",
        "支払予定日":   scheduledDate,
        "最終更新日時": now,
      });
    });

    writeLog("INSERT", CONFIG.SHEETS.A_CASHFLOW, cashflowId, "買掛まとめ支払予定作成: " + payableIds.length + "件");
    return successResponse({ cashflowId, totalAmount, count: targets.length }, "支払予定を作成しました");
  },
};
