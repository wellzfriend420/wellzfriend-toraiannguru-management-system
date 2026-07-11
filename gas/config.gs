// ============================================================
// config.gs - 非機密の共通設定
// ============================================================

const CONFIG = {
  // IDはScript PropertiesのSYSTEM_SPREADSHEET_IDへ設定する。
  // 実IDをGitHubへ記録しないため、ここは空のままにする。
  SPREADSHEET_ID: "",

  // システム名
  SYSTEM_NAME: "業務・経営管理システム",

  // バージョン
  VERSION: "2.0.0",

  // ============================================================
  // シート名定義（変更不要）
  // ============================================================
  SHEETS: {
    // マスタ系
    M_PRODUCT:    "M_商品",
    M_DEPARTMENT: "M_部門",
    M_PROCESS:    "M_工程",
    M_PARTNER:    "M_取引先",
    M_ACCOUNT:    "M_口座",
    M_EMPLOYEE:   "M_従業員",
    M_FLAVOR:     "M_フレーバー",

    // トランザクション系
    T_PURCHASE:        "T_仕入",
    T_PROCESS:         "T_工程",
    T_PRODUCTION:      "T_製造",
    T_SALES:           "T_売上",
    T_CONSIGN_SHIP:    "T_委託出荷",
    T_CONSIGN_REPORT:  "T_販売報告",
    T_ATTENDANCE:      "T_勤怠",
    T_SALARY:          "T_給与予定",
    T_EXPENSE:         "T_経費",

    // 集計・管理系（自動生成）
    A_INVENTORY:   "A_在庫",
    A_RECEIVABLE:  "A_売掛",
    A_PAYABLE:     "A_買掛",
    A_CASHFLOW:    "A_資金繰り",
    A_COST:        "A_原価",
    A_DEPT_PL:     "A_部門損益",
    A_PROD_PL:     "A_商品損益",
    A_PROCESS_ANL: "A_工程分析",

    // 工程担当者明細（複数人対応）
    T_PROCESS_WORKER: "T_工程_担当者",

    // 人別分析
    A_PERSON_ANL: "A_人別分析",

    // 棚卸・期首在庫
    A_STOCKTAKE:  "A_棚卸記録",

    // 工程ロス（部門別損益への原価反映用）
    A_PROCESS_LOSS: "A_工程ロス",

    // ログ
    LOG: "LOG",
  },
};
