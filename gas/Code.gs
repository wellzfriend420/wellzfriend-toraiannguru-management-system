// ============================================================
// Code.gs - メインルーター（GASウェブアプリのエントリーポイント）
// ============================================================

// ------------------------------------------------------------
// GET リクエスト処理（画面表示 or データ取得）
// ------------------------------------------------------------
function doGet(e) {
  const page = e.parameter.page || "home";
  const action = e.parameter.action || "";

  // 更新系APIはGETで受け付けない。
  if (action && ACTION_ROLES[action]) return errorResponse("更新処理はPOSTのみ利用できます。", 405);

  // データ取得APIとして呼ばれた場合
  if (action) {
    try {
      authorize_(action, false);
      return handleGetApi(action, e.parameter);
    } catch (err) {
      return errorResponse(err.message, 403);
    }
  }

  // HTML画面を返す
  const template = HtmlService.createTemplateFromFile("index");
  template.page = page;
  template.systemName = CONFIG.SYSTEM_NAME;

  return template.evaluate()
    .setTitle(CONFIG.SYSTEM_NAME)
    .addMetaTag("viewport", "width=device-width, initial-scale=1")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// ------------------------------------------------------------
// POST リクエスト処理（データ登録・更新）
// ------------------------------------------------------------
function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents);
    const action = payload.action;
    return executeIdempotentWrite_(action, payload.requestId, function() {
      return routeSaveAction(action, payload.data || {});
    });
  } catch (err) {
    Logger.log("doPost Error: " + err.message);
    return errorResponse(err.statusCode ? err.message : "サーバーエラー: " + err.message, err.statusCode || 500);
  }
}

// ------------------------------------------------------------
// 保存系アクションの共通ルーティング（doPost・doGet両方から呼ばれる）
// ------------------------------------------------------------
function routeSaveAction(action, data) {
  try {
    switch (action) {
      // ========== マスタ ==========
      case "saveMaster":         return MasterService.save(data);

      // ========== 仕入 ==========
      case "savePurchase":       return PurchaseService.save(data);

      // ========== 工程 ==========
      case "saveProcess":        return ProcessService.save(data);

      // ========== 製造 ==========
      case "saveProduction":     return ProductionService.save(data);

      // ========== 売上 ==========
      case "saveSales":          return SalesService.save(data);

      // ========== 委託 ==========
      case "saveConsignShip":    return ConsignmentService.saveShip(data);
      case "saveConsignReport":  return ConsignmentService.saveReport(data);

      // ========== 勤怠・給与 ==========
      case "saveAttendance":     return AttendanceService.save(data);
      case "saveSalary":         return SalaryService.save(data);
      case "saveExpense":        return ExpenseService.save(data);

      // ========== 資金繰り実績更新（逆反映） ==========
      case "updateCashflow":     return CashflowService.updateActual(data);

      // ========== 買掛まとめ支払予定作成 ==========
      case "createPaymentSchedule": return CashflowService.createPaymentSchedule(data);

      // ========== 資金繰り直接入力・取消 ==========
      case "saveDirectEntry":    return CashflowService.saveDirectEntry(data);
      case "cancelCashflowEntry": return CashflowService.cancelEntry(data);

      // ========== 仕入取消 ==========
      case "cancelPurchase":     return PurchaseService.cancel(data);

      // ========== 期首在庫・棚卸 ==========
      case "saveOpeningStock":   return InventoryEngine.saveOpeningStock(data);
      case "saveStocktake":      return InventoryEngine.saveStocktake(data);

      default:
        return errorResponse("不明なアクション: " + action);
    }
  } catch (err) {
    Logger.log("routeSaveAction Error: " + err.message);
    return errorResponse("サーバーエラー: " + err.message, 500);
  }
}

// ------------------------------------------------------------
// GET API ルーティング
// ------------------------------------------------------------
function handleGetApi(action, params) {
  try {
    switch (action) {
      // マスタ取得
      case "getMasters":       return MasterService.getAll();
      case "getProducts":      return MasterService.getProducts();
      case "getPartners":      return MasterService.getPartners();
      case "getEmployees":     return MasterService.getEmployees();
      case "getDepartments":   return MasterService.getDepartments();
      case "getProcesses":     return MasterService.getProcesses();
      case "getAccounts":      return MasterService.getAccounts();
      case "getFlavors":       return MasterService.getFlavors();

      // 在庫
      case "getInventory":     return InventoryEngine.get(params);
      case "getStocktakeList": return InventoryEngine.getStocktakeList(params);

      // 売掛・買掛
      case "getReceivable":    return getReceivableGrouped();
      case "getPayable":       return getPayableGrouped();

      // 資金繰り
      case "getCashflow":      return CashflowService.get(params);

      // 売上・仕入一覧
      case "getSales":         return successResponse(getSheetData(CONFIG.SHEETS.T_SALES));
      case "getPurchases":     return getPurchasesWithDetail();
      case "getExpenses":      return successResponse(getSheetData(CONFIG.SHEETS.T_EXPENSE));

      // 経営分析
      case "getDeptPL":        return AnalysisEngine.getDeptPL(params);
      case "getProductPL":     return AnalysisEngine.getProductPL(params);
      case "getProcessAnalysis": return AnalysisEngine.getProcessAnalysis(params);
      case "getPersonAnalysis":  return AnalysisEngine.getPersonAnalysis(params);

      // ホームサマリー
      case "getHomeSummary":   return getHomeSummary();

      default:
        return errorResponse("不明なアクション: " + action);
    }
  } catch (err) {
    Logger.log("handleGetApi Error: " + err.message);
    return errorResponse("サーバーエラー: " + err.message, 500);
  }
}

// ------------------------------------------------------------
// ホームサマリー（ダッシュボード用）
// ------------------------------------------------------------
function getHomeSummary() {
  const receivables = getSheetData(CONFIG.SHEETS.A_RECEIVABLE);
  const payables    = getSheetData(CONFIG.SHEETS.A_PAYABLE);
  const cashflows   = getSheetData(CONFIG.SHEETS.A_CASHFLOW);
  const today       = new Date();

  // 未回収売掛合計
  const totalReceivable = receivables
    .filter(r => r["状態"] !== "入金済")
    .reduce((sum, r) => sum + (Number(r["未回収額"]) || 0), 0);

  // 未払買掛合計
  const totalPayable = payables
    .filter(p => p["状態"] !== "支払済")
    .reduce((sum, p) => sum + (Number(p["未払額"]) || 0), 0);

  // 売掛遅延件数
  const overdueReceivable = receivables.filter(r => {
    if (r["状態"] === "入金済") return false;
    const dueDate = new Date(r["入金予定日"]);
    return dueDate < today;
  }).length;

  // 買掛遅延件数
  const overduePayable = payables.filter(p => {
    if (p["状態"] === "支払済") return false;
    const dueDate = new Date(p["支払予定日"]);
    return dueDate < today;
  }).length;

  // 口座別残高（実績ベース）
  const accounts = getActiveMaster(CONFIG.SHEETS.M_ACCOUNT);
  const accountBalances = accounts.map(acc => {
    const balance = cashflows
      .filter(c => c["口座ID"] === acc["口座ID"] && c["状態"] === "実績")
      .reduce((sum, c) => {
        return c["区分"] === "入金"
          ? sum + (Number(c["実績金額"]) || 0)
          : sum - (Number(c["実績金額"]) || 0);
      }, Number(acc["初期残高"]) || 0);
    return { id: acc["口座ID"], name: acc["口座名"], balance: balance };
  });

  // 総現預金残高
  const totalCash = accountBalances.reduce((sum, a) => sum + a.balance, 0);

  return successResponse({
    totalCash,
    accountBalances,
    totalReceivable,
    totalPayable,
    overdueReceivable,
    overduePayable,
  });
}

// ------------------------------------------------------------
// 仕入一覧に取引先名・買掛状態を結合して返す（新しい順）
// ------------------------------------------------------------
function getPurchasesWithDetail() {
  const purchases = getSheetData(CONFIG.SHEETS.T_PURCHASE);
  const partners = getActiveMaster(CONFIG.SHEETS.M_PARTNER);
  const payables = getSheetData(CONFIG.SHEETS.A_PAYABLE);

  const merged = purchases.map(p => {
    const partner = partners.find(x => x["取引先ID"] === p["取引先ID"]);
    const payable = payables.find(x => x["仕入ID"] === p["仕入ID"]);
    return {
      ...p,
      "仕入日": formatDate(p["仕入日"]),
      "支払予定日": p["支払予定日"] ? formatDate(p["支払予定日"]) : "",
      "取引先名": partner ? partner["取引先名"] : p["取引先ID"],
      "買掛状態": payable ? payable["状態"] : "",
    };
  });

  // 仕入日が新しい順に並べる
  merged.sort((a, b) => new Date(b["仕入日"]) - new Date(a["仕入日"]));

  return successResponse(merged);
}

// ------------------------------------------------------------
// 買掛を支払予定の有無で分けて返す
// ------------------------------------------------------------
function getPayableGrouped() {
  const payables = getSheetData(CONFIG.SHEETS.A_PAYABLE);
  const purchases = getSheetData(CONFIG.SHEETS.T_PURCHASE);

  const merged = payables.map(p => {
    const purchase = purchases.find(t => t["仕入ID"] === p["仕入ID"]);
    return {
      ...p,
      "仕入日": purchase ? formatDate(purchase["仕入日"]) : "",
      "品目名": purchase ? purchase["品目ID"] : "",
      "支払予定日": p["支払予定日"] ? formatDate(p["支払予定日"]) : "",
    };
  });
  merged.sort((a, b) => new Date(a["仕入日"] || 0) - new Date(b["仕入日"] || 0));

  const noSchedule = merged.filter(p => p["状態"] === "未払");
  const scheduled  = merged.filter(p => p["状態"] !== "未払" && p["状態"] !== "取消済み");

  return successResponse({ noSchedule, scheduled });
}

// ------------------------------------------------------------
// 売掛を入金予定の有無で分けて返す
// ------------------------------------------------------------
function getReceivableGrouped() {
  const receivables = getSheetData(CONFIG.SHEETS.A_RECEIVABLE);
  const sales = getSheetData(CONFIG.SHEETS.T_SALES);

  const merged = receivables.map(r => {
    const sale = sales.find(s => s["売上ID"] === r["売上ID"]);
    return {
      ...r,
      "販売日": sale ? formatDate(sale["販売日"]) : "",
      "商品名": sale ? sale["商品ID"] : "",
      "入金予定日": r["入金予定日"] ? formatDate(r["入金予定日"]) : "",
    };
  });
  merged.sort((a, b) => new Date(a["販売日"] || 0) - new Date(b["販売日"] || 0));

  const noSchedule = merged.filter(r => r["状態"] === "未回収");
  const scheduled  = merged.filter(r => r["状態"] !== "未回収" && r["状態"] !== "取消済み");

  return successResponse({ noSchedule, scheduled });
}

// ------------------------------------------------------------
// HTML ファイルインクルード用（index.html から呼ぶ）
// ------------------------------------------------------------
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}
