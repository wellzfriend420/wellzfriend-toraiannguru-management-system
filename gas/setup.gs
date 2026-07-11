// ============================================================
// setup.gs - スプレッドシート自動セットアップ
// 推奨手順はSETUP.mdのinitializeDatabase()。runSetup()は自動作成したい場合の代替手段。
// ============================================================

function runSetup() {
  const properties = PropertiesService.getScriptProperties();
  const existingId = properties.getProperty("SYSTEM_SPREADSHEET_ID");
  if (existingId) {
    throw new Error(
      "セットアップ済みです。既存スプレッドシートID: " + existingId +
      "。新規作成が必要な場合だけ resetSetupState() を管理者が実行してください。"
    );
  }

  // 新規スプレッドシート作成
  const ss = SpreadsheetApp.create(CONFIG.SYSTEM_NAME + "_データ");
  ss.setSpreadsheetTimeZone("Asia/Tokyo");
  const ssId = ss.getId();
  properties.setProperty("SYSTEM_SPREADSHEET_ID", ssId);

  Logger.log("✅ スプレッドシート作成完了");
  Logger.log("📋 スプレッドシートID: " + ssId);
  Logger.log("🔗 URL: " + ss.getUrl());

  // 全シートを作成
  _setupMasterSheets(ss);
  _setupTransactionSheets(ss);
  _setupAggregateSheets(ss);
  _setupLogSheet(ss);

  // デフォルトの「シート1」を削除
  const defaultSheet = ss.getSheetByName("シート1");
  if (defaultSheet) ss.deleteSheet(defaultSheet);

  // 初期マスタデータを投入
  _insertInitialMasterData(ss);

  Logger.log("🎉 セットアップ完了！");
  Logger.log("✅ SYSTEM_SPREADSHEET_ID はScript Propertiesへ保存済みです。");

  // 完了メッセージをポップアップ表示
  SpreadsheetApp.getUi().alert(
    "セットアップ完了！\n\n" +
    "スプレッドシートID:\n" + ssId + "\n\n" +
    "IDはScript Propertiesへ保存済みです。GitHubやconfig.gsへ記載しないでください。"
  );
}

/**
 * 再セットアップ用の保護解除。
 * 既存データは削除しない。管理者が新しい顧客用データを作る場合だけ実行する。
 */
function resetSetupState() {
  PropertiesService.getScriptProperties().deleteProperty("SYSTEM_SPREADSHEET_ID");
}

/**
 * 手動作成した空のスプレッドシートを完全な業務DBへ初期化する。
 * Script PropertiesのSYSTEM_SPREADSHEET_IDを先に設定してから1回だけ実行する。
 */
function initializeDatabase() {
  const ss = getSpreadsheet();
  const businessSheets = ss.getSheets().filter(function(sheet) {
    return sheet.getName() !== "シート1" && sheet.getName() !== "Sheet1";
  });
  if (businessSheets.length > 0) {
    throw new Error("既存の業務シートがあります。新規DBではinitializeDatabase()、既存DBではmigratePhase2Schema()を使用してください。");
  }

  ss.setSpreadsheetTimeZone("Asia/Tokyo");
  _setupMasterSheets(ss);
  _setupTransactionSheets(ss);
  _setupAggregateSheets(ss);
  _setupLogSheet(ss);
  ["シート1", "Sheet1"].forEach(function(name) {
    const defaultSheet = ss.getSheetByName(name);
    if (defaultSheet) ss.deleteSheet(defaultSheet);
  });
  _insertInitialMasterData(ss);
  writeLog("INITIALIZE", "SCHEMA", "DATABASE", "新規DBを初期化");
}

/** 既存DBへPhase2のシート・末尾列だけを追加する（既存行・既存列は変更しない）。 */
function migratePhase2Schema() {
  const ss = getSpreadsheet();
  let expense = ss.getSheetByName(CONFIG.SHEETS.T_EXPENSE);
  if (!expense) {
    expense = _createSheet(ss, CONFIG.SHEETS.T_EXPENSE);
    _setHeaders(expense, [
      "経費ID", "発生日", "部門ID", "原価区分", "勘定科目", "金額",
      "支払区分", "支払予定日", "支払口座ID", "取引先ID", "メモ",
      "登録日時", "状態", "発生元種別", "発生元ID"
    ]);
  }
  _ensureTrailingHeaders_(ss.getSheetByName(CONFIG.SHEETS.T_PRODUCTION), ["使用原料ID", "部門ID"]);
  _ensureTrailingHeaders_(ss.getSheetByName(CONFIG.SHEETS.A_PAYABLE), ["発生元種別", "発生元ID"]);
  writeLog("MIGRATE", "SCHEMA", "PHASE2", "Phase2スキーマを追加");
}

function _ensureTrailingHeaders_(sheet, headers) {
  if (!sheet) throw new Error("対象シートがありません。");
  const width = Math.max(sheet.getLastColumn(), 1);
  const current = sheet.getRange(1, 1, 1, width).getValues()[0].map(String);
  headers.forEach(function(header) {
    if (current.indexOf(header) === -1) {
      const col = sheet.getLastColumn() + 1;
      sheet.getRange(1, col).setValue(header);
      current.push(header);
    }
  });
}

// ============================================================
// マスタ系シート作成
// ============================================================
function _setupMasterSheets(ss) {

  // M_商品
  const mProduct = _createSheet(ss, CONFIG.SHEETS.M_PRODUCT);
  _setHeaders(mProduct, [
    "商品ID", "カテゴリ", "商品名", "フレーバー", "内容量", "単位",
    "標準販売単価", "標準原価", "部門ID", "在庫管理対象", "有効フラグ", "登録日時"
  ]);
  _formatSheet(mProduct, "#1B5E20");

  // M_部門
  const mDept = _createSheet(ss, CONFIG.SHEETS.M_DEPARTMENT);
  _setHeaders(mDept, ["部門ID", "部門名", "有効フラグ", "登録日時"]);
  _formatSheet(mDept, "#1B5E20");

  // M_工程
  const mProcess = _createSheet(ss, CONFIG.SHEETS.M_PROCESS);
  _setHeaders(mProcess, ["工程ID", "工程名", "部門ID", "標準時間(分)", "有効フラグ", "登録日時"]);
  _formatSheet(mProcess, "#1B5E20");

  // M_取引先
  const mPartner = _createSheet(ss, CONFIG.SHEETS.M_PARTNER);
  _setHeaders(mPartner, [
    "取引先ID", "取引先名", "区分", "入金サイト(日)", "支払サイト(日)",
    "既定口座ID", "メモ", "有効フラグ", "登録日時"
  ]);
  _formatSheet(mPartner, "#1B5E20");

  // M_口座
  const mAccount = _createSheet(ss, CONFIG.SHEETS.M_ACCOUNT);
  _setHeaders(mAccount, ["口座ID", "口座名", "種別", "初期残高", "有効フラグ", "登録日時"]);
  _formatSheet(mAccount, "#1B5E20");

  // M_従業員
  const mEmployee = _createSheet(ss, CONFIG.SHEETS.M_EMPLOYEE);
  _setHeaders(mEmployee, ["従業員ID", "氏名", "時給", "所属区分", "有効フラグ", "登録日時"]);
  _formatSheet(mEmployee, "#1B5E20");

  // M_フレーバー（自由に追加可能なフレーバーマスタ）
  const mFlavor = _createSheet(ss, CONFIG.SHEETS.M_FLAVOR);
  _setHeaders(mFlavor, ["フレーバーID", "フレーバー名", "有効フラグ", "登録日時"]);
  _formatSheet(mFlavor, "#1B5E20");

  Logger.log("✅ マスタシート作成完了");
}

// ============================================================
// トランザクション系シート作成
// ============================================================
function _setupTransactionSheets(ss) {

  // T_仕入
  const tPurchase = _createSheet(ss, CONFIG.SHEETS.T_PURCHASE);
  _setHeaders(tPurchase, [
    "仕入ID", "仕入日", "取引先ID", "品目ID", "数量", "単位", "金額",
    "部門ID", "支払区分", "支払予定日", "支払口座ID", "ロット番号", "メモ",
    "登録日時", "登録者", "状態"
  ]);
  _formatSheet(tPurchase, "#0D47A1");

  // T_工程_担当者（複数人対応・明細）
  const tProcWorker = _createSheet(ss, CONFIG.SHEETS.T_PROCESS_WORKER);
  _setHeaders(tProcWorker, [
    "明細ID", "工程記録ID", "従業員ID", "作業時間(分)", "作業量", "生産性(kg/h)", "登録日時"
  ]);
  _formatSheet(tProcWorker, "#0D47A1");

  // T_工程（ヘッダー）
  const tProcess = _createSheet(ss, CONFIG.SHEETS.T_PROCESS);
  _setHeaders(tProcess, [
    "工程記録ID", "作業日", "ロット番号", "部門ID", "工程ID",
    "作業前数量", "作業後数量", "単位", "歩留まり率", "ロス量", "ロス率",
    "開始時間", "終了時間", "合計作業時間", "振分先", "メモ", "登録日時",
    "使用原料ID", "加工後商品ID"
  ]);
  _formatSheet(tProcess, "#0D47A1");

  // T_製造
  const tProd = _createSheet(ss, CONFIG.SHEETS.T_PRODUCTION);
  _setHeaders(tProd, [
    "製造ID", "製造日", "ロット番号", "商品ID", "フレーバー",
    "使用原料数量", "完成数量", "不良数量", "廃棄数量",
    "作業時間", "作業人数", "担当者ID", "メモ", "登録日時", "使用原料ID", "部門ID"
  ]);
  _formatSheet(tProd, "#0D47A1");

  // T_売上
  const tSales = _createSheet(ss, CONFIG.SHEETS.T_SALES);
  _setHeaders(tSales, [
    "売上ID", "販売日", "販売区分", "取引先ID", "部門ID",
    "商品ID", "フレーバー", "数量", "単位", "単価", "金額",
    "売掛区分", "請求日", "入金予定日", "入金口座ID", "メモ", "登録日時"
  ]);
  _formatSheet(tSales, "#0D47A1");

  // T_委託出荷
  const tCShip = _createSheet(ss, CONFIG.SHEETS.T_CONSIGN_SHIP);
  _setHeaders(tCShip, [
    "委託出荷ID", "出荷日", "委託先ID", "商品ID", "フレーバー",
    "数量", "単位", "メモ", "登録日時"
  ]);
  _formatSheet(tCShip, "#0D47A1");

  // T_販売報告
  const tCReport = _createSheet(ss, CONFIG.SHEETS.T_CONSIGN_REPORT);
  _setHeaders(tCReport, [
    "報告ID", "報告日", "委託先ID", "商品ID", "フレーバー",
    "販売数量", "販売金額", "手数料", "返品数量", "廃棄数量",
    "精算日", "入金予定日", "メモ", "登録日時"
  ]);
  _formatSheet(tCReport, "#0D47A1");

  // T_勤怠
  const tAttend = _createSheet(ss, CONFIG.SHEETS.T_ATTENDANCE);
  _setHeaders(tAttend, [
    "勤怠ID", "日付", "従業員ID", "部門ID", "工程ID",
    "作業時間", "時給", "労務費", "メモ", "登録日時"
  ]);
  _formatSheet(tAttend, "#0D47A1");

  // T_給与予定
  const tSalary = _createSheet(ss, CONFIG.SHEETS.T_SALARY);
  _setHeaders(tSalary, [
    "給与予定ID", "支払予定日", "支払予定額", "支払口座ID", "メモ", "登録日時"
  ]);
  _formatSheet(tSalary, "#0D47A1");

  // T_経費（損益・買掛・資金繰りを再計算するための原本）
  const tExpense = _createSheet(ss, CONFIG.SHEETS.T_EXPENSE);
  _setHeaders(tExpense, [
    "経費ID", "発生日", "部門ID", "原価区分", "勘定科目", "金額",
    "支払区分", "支払予定日", "支払口座ID", "取引先ID", "メモ",
    "登録日時", "状態", "発生元種別", "発生元ID"
  ]);
  _formatSheet(tExpense, "#0D47A1");

  Logger.log("✅ トランザクションシート作成完了");
}

// ============================================================
// 集計・管理系シート作成
// ============================================================
function _setupAggregateSheets(ss) {

  // A_在庫
  const aInv = _createSheet(ss, CONFIG.SHEETS.A_INVENTORY);
  _setHeaders(aInv, [
    "在庫ID", "商品ID", "商品名", "フレーバー", "在庫区分",
    "ロット番号", "保管場所", "委託先ID", "数量", "単位",
    "単価", "在庫金額", "最終更新日時"
  ]);
  _formatSheet(aInv, "#4A148C");

  // A_売掛
  const aRec = _createSheet(ss, CONFIG.SHEETS.A_RECEIVABLE);
  _setHeaders(aRec, [
    "売掛ID", "売上ID", "取引先ID", "取引先名", "請求額",
    "入金予定日", "入金済額", "未回収額", "状態",
    "遅延日数", "入金実績日", "入金実績額", "最終更新日時"
  ]);
  _formatSheet(aRec, "#4A148C");

  // A_買掛
  const aPay = _createSheet(ss, CONFIG.SHEETS.A_PAYABLE);
  _setHeaders(aPay, [
    "買掛ID", "仕入ID", "取引先ID", "取引先名", "支払予定額",
    "支払予定日", "支払済額", "未払額", "状態",
    "遅延日数", "支払実績日", "支払実績額", "最終更新日時", "発生元種別", "発生元ID"
  ]);
  _formatSheet(aPay, "#4A148C");

  // A_資金繰り
  const aCash = _createSheet(ss, CONFIG.SHEETS.A_CASHFLOW);
  _setHeaders(aCash, [
    "資金繰りID", "日付", "区分", "摘要", "口座ID",
    "予定金額", "実績金額", "状態",
    "発生元種別", "発生元ID", "部門ID", "メモ", "最終更新日時"
  ]);
  _formatSheet(aCash, "#4A148C");

  // A_原価
  const aCost = _createSheet(ss, CONFIG.SHEETS.A_COST);
  _setHeaders(aCost, [
    "原価ID", "対象年月", "部門ID", "商品ID", "フレーバー",
    "原材料費", "包材費", "労務費", "外注費", "製造経費",
    "合計原価", "製造数量", "単位原価", "最終更新日時"
  ]);
  _formatSheet(aCost, "#4A148C");

  // A_部門損益
  const aDeptPL = _createSheet(ss, CONFIG.SHEETS.A_DEPT_PL);
  _setHeaders(aDeptPL, [
    "対象年月", "部門ID", "部門名", "売上", "原材料費", "包材費",
    "労務費", "外注費", "製造経費", "販管費", "利益", "利益率(%)", "最終更新日時"
  ]);
  _formatSheet(aDeptPL, "#4A148C");

  // A_商品損益
  const aProdPL = _createSheet(ss, CONFIG.SHEETS.A_PROD_PL);
  _setHeaders(aProdPL, [
    "対象年月", "商品ID", "商品名", "フレーバー", "部門ID",
    "売上数量", "売上金額", "原価", "粗利", "粗利率(%)", "在庫数", "最終更新日時"
  ]);
  _formatSheet(aProdPL, "#4A148C");

  // A_工程分析
  const aProcAnl = _createSheet(ss, CONFIG.SHEETS.A_PROCESS_ANL);
  _setHeaders(aProcAnl, [
    "対象年月", "部門ID", "工程ID", "工程名",
    "総作業時間", "総作業量(kg)", "歩留まり率(%)", "ロス率(%)",
    "工程別原価", "kgあたり作業時間", "最終更新日時"
  ]);
  _formatSheet(aProcAnl, "#4A148C");

  // A_人別分析（新規）
  const aPersonAnl = _createSheet(ss, CONFIG.SHEETS.A_PERSON_ANL);
  _setHeaders(aPersonAnl, [
    "集計ID", "対象年月", "従業員ID", "工程ID",
    "作業時間合計", "加工量合計", "生産性(kg/h)",
    "平均歩留まり率", "登録件数", "最終更新日時"
  ]);
  _formatSheet(aPersonAnl, "#4A148C");

  // A_棚卸記録（先入先出法による棚卸損計算結果を記録）
  const aStocktake = _createSheet(ss, CONFIG.SHEETS.A_STOCKTAKE);
  _setHeaders(aStocktake, [
    "棚卸ID", "棚卸日", "商品ID", "フレーバー", "在庫区分",
    "システム在庫数", "実際数量", "差異数量", "差異金額",
    "区分", "メモ", "登録日時"
  ]);
  _formatSheet(aStocktake, "#4A148C");

  // A_工程ロス（工程入力時のロス金額を記録。部門別損益で動的に集計する）
  const aProcessLoss = _createSheet(ss, CONFIG.SHEETS.A_PROCESS_LOSS);
  _setHeaders(aProcessLoss, [
    "ロスID", "対象年月", "部門ID", "ロス金額", "登録日時"
  ]);
  _formatSheet(aProcessLoss, "#4A148C");

  Logger.log("✅ 集計シート作成完了");
}

// ============================================================
// ログシート作成
// ============================================================
function _setupLogSheet(ss) {
  const log = _createSheet(ss, CONFIG.SHEETS.LOG);
  _setHeaders(log, ["ログID", "日時", "操作種別", "対象シート", "対象ID", "操作内容", "実行者IP"]);
  _formatSheet(log, "#37474F");
  Logger.log("✅ ログシート作成完了");
}

// ============================================================
// 初期マスタデータ投入
// ============================================================
function _insertInitialMasterData(ss) {
  const now = new Date();

  // 部門マスタ
  const deptSheet = ss.getSheetByName(CONFIG.SHEETS.M_DEPARTMENT);
  const depts = [
    ["DEPT001", "れんこん加工",        "1", now],
    ["DEPT002", "れんこんチップス製造", "1", now],
    ["DEPT003", "青果加工",            "1", now],
    ["DEPT004", "共通",                "1", now],
  ];
  deptSheet.getRange(2, 1, depts.length, depts[0].length).setValues(depts);

  // 工程マスタ
  const processSheet = ss.getSheetByName(CONFIG.SHEETS.M_PROCESS);
  const processes = [
    ["PROC001", "洗浄",   "DEPT001", 30,  "1", now],
    ["PROC002", "皮むき", "DEPT001", 45,  "1", now],
    ["PROC003", "カット", "DEPT001", 30,  "1", now],
    ["PROC004", "水煮",   "DEPT001", 60,  "1", now],
    ["PROC005", "乾燥",   "DEPT002", 120, "1", now],
    ["PROC006", "揚げ",   "DEPT002", 60,  "1", now],
    ["PROC007", "味付け", "DEPT002", 30,  "1", now],
    ["PROC008", "袋詰め", "DEPT002", 45,  "1", now],
    ["PROC009", "包装",   "DEPT002", 30,  "1", now],
  ];
  processSheet.getRange(2, 1, processes.length, processes[0].length).setValues(processes);

  // 口座マスタ
  const accountSheet = ss.getSheetByName(CONFIG.SHEETS.M_ACCOUNT);
  const accounts = [
    ["ACC001", "メイン口座",   "銀行口座", 0, "1", now],
    ["ACC002", "補助口座",     "銀行口座", 0, "1", now],
    ["ACC003", "小口現金①",   "現金",     0, "1", now],
    ["ACC004", "小口現金②",   "現金",     0, "1", now],
  ];
  accountSheet.getRange(2, 1, accounts.length, accounts[0].length).setValues(accounts);

  Logger.log("✅ 初期マスタデータ投入完了");
}

// ============================================================
// ユーティリティ関数
// ============================================================
function _createSheet(ss, name) {
  return ss.insertSheet(name);
}

function _setHeaders(sheet, headers) {
  const range = sheet.getRange(1, 1, 1, headers.length);
  range.setValues([headers]);
  range.setFontWeight("bold");
  range.setFontColor("#FFFFFF");
  sheet.setFrozenRows(1);
}

function _formatSheet(sheet, headerColor) {
  const lastCol = sheet.getLastColumn() || 15;
  const headerRange = sheet.getRange(1, 1, 1, lastCol);
  headerRange.setBackground(headerColor);
  sheet.setColumnWidths(1, lastCol, 130);
}
