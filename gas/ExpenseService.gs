// ============================================================
// ExpenseService.gs - 経費原本・支払予定・資金繰り
// ============================================================

const ExpenseService = {
  save(payload) {
    const d = payload;
    const amount = Number(d.amount) || 0;
    if (!d.expenseDate || !d.deptId || !d.costCategory || amount <= 0) {
      return errorResponse("発生日・部門・原価区分・金額を入力してください。", 400);
    }

    const now = nowJST();
    const expenseId = generateId("EXP");
    appendRow(CONFIG.SHEETS.T_EXPENSE, [
      expenseId, d.expenseDate, d.deptId, d.costCategory, d.accountTitle || "",
      amount, d.paymentType || "即時払", d.scheduledPayDate || d.expenseDate,
      d.payAccountId || "", d.partnerId || "", d.memo || "", now, "有効",
      d.sourceType || "経費入力", d.sourceId || expenseId,
    ]);

    if (d.paymentType === "未払") {
      const partner = findMasterById(CONFIG.SHEETS.M_PARTNER, "取引先ID", d.partnerId);
      appendRow(CONFIG.SHEETS.A_PAYABLE, [
        generateId("PAY"), expenseId, d.partnerId || "", partner ? partner["取引先名"] : "",
        amount, d.scheduledPayDate || "", 0, amount, "未払", 0, "", "", now, "経費", expenseId,
      ]);
      CashflowService.addEntry({
        date: d.scheduledPayDate || "", type: "出金", summary: d.accountTitle || "経費支払",
        accountId: d.payAccountId || "", scheduled: amount, actual: 0, status: "予定",
        sourceType: "経費", sourceId: expenseId, deptId: d.deptId, memo: d.memo || "",
      });
    } else {
      CashflowService.addEntry({
        date: d.expenseDate, type: "出金", summary: d.accountTitle || "経費支払",
        accountId: d.payAccountId || "", scheduled: amount, actual: amount, status: "実績",
        sourceType: "経費", sourceId: expenseId, deptId: d.deptId, memo: d.memo || "",
      });
    }

    writeLog("INSERT", CONFIG.SHEETS.T_EXPENSE, expenseId, "経費登録");
    return successResponse({ expenseId }, "経費を登録しました");
  },
};
