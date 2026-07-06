// ============================================================
// MasterService.gs - マスタ管理サービス
// ============================================================

const MasterService = {

  // 全マスタを一括取得（初期ロード用）
  getAll() {
    return successResponse({
      products:    getActiveMaster(CONFIG.SHEETS.M_PRODUCT),
      departments: getActiveMaster(CONFIG.SHEETS.M_DEPARTMENT),
      processes:   getActiveMaster(CONFIG.SHEETS.M_PROCESS),
      partners:    getActiveMaster(CONFIG.SHEETS.M_PARTNER),
      accounts:    getActiveMaster(CONFIG.SHEETS.M_ACCOUNT),
      employees:   getActiveMaster(CONFIG.SHEETS.M_EMPLOYEE),
      flavors:     getActiveMaster(CONFIG.SHEETS.M_FLAVOR),
    });
  },

  getProducts()    { return successResponse(getActiveMaster(CONFIG.SHEETS.M_PRODUCT)); },
  getPartners()    { return successResponse(getActiveMaster(CONFIG.SHEETS.M_PARTNER)); },
  getEmployees()   { return successResponse(getActiveMaster(CONFIG.SHEETS.M_EMPLOYEE)); },
  getDepartments() { return successResponse(getActiveMaster(CONFIG.SHEETS.M_DEPARTMENT)); },
  getProcesses()   { return successResponse(getActiveMaster(CONFIG.SHEETS.M_PROCESS)); },
  getAccounts()    { return successResponse(getActiveMaster(CONFIG.SHEETS.M_ACCOUNT)); },
  getFlavors()     { return successResponse(getActiveMaster(CONFIG.SHEETS.M_FLAVOR)); },

  // マスタ保存（新規 or 更新）
  save(payload) {
    const { masterType, data } = payload;
    const sheetMap = {
      product:    CONFIG.SHEETS.M_PRODUCT,
      department: CONFIG.SHEETS.M_DEPARTMENT,
      process:    CONFIG.SHEETS.M_PROCESS,
      partner:    CONFIG.SHEETS.M_PARTNER,
      account:    CONFIG.SHEETS.M_ACCOUNT,
      employee:   CONFIG.SHEETS.M_EMPLOYEE,
      flavor:     CONFIG.SHEETS.M_FLAVOR,
    };
    const sheetName = sheetMap[masterType];
    if (!sheetName) return errorResponse("不明なマスタ種別: " + masterType);

    const now = nowJST();

    if (data.id) {
      // 更新
      const idColumn = this._getIdColumn(masterType);
      const updates = this._buildUpdates(masterType, data, now);
      const updated = updateRowById(sheetName, idColumn, data.id, updates);
      if (!updated) return errorResponse("更新対象が見つかりません");
      writeLog("UPDATE", sheetName, data.id, JSON.stringify(data));
      return successResponse(data, "更新しました");
    } else {
      // 新規
      const newId = this._generateMasterId(masterType);
      const row = this._buildRow(masterType, newId, data, now);
      appendRow(sheetName, row);
      writeLog("INSERT", sheetName, newId, JSON.stringify(data));
      return successResponse({ id: newId }, "登録しました");
    }
  },

  _getIdColumn(type) {
    const map = {
      product: "商品ID", department: "部門ID", process: "工程ID",
      partner: "取引先ID", account: "口座ID", employee: "従業員ID",
      flavor: "フレーバーID",
    };
    return map[type];
  },

  _generateMasterId(type) {
    const prefix = {
      product: "PRD", department: "DEPT", process: "PROC",
      partner: "PTN", account: "ACC", employee: "EMP",
      flavor: "FLV",
    };
    return generateId(prefix[type] || "M");
  },

  _buildRow(type, id, data, now) {
    switch (type) {
      case "product":
        return [id, data.category, data.name, data.flavor || "", data.capacity || "",
                data.unit || "", data.sellPrice || 0, data.cost || 0,
                data.deptId || "", data.manageInventory || "1", "1", now];
      case "department":
        return [id, data.name, "1", now];
      case "process":
        return [id, data.name, data.deptId || "", data.stdTime || 0, "1", now];
      case "partner":
        return [id, data.name, data.type || "", data.collectSite || 0,
                data.paySite || 0, data.accountId || "", data.memo || "", "1", now];
      case "account":
        return [id, data.name, data.type || "", data.initBalance || 0, "1", now];
      case "employee":
        return [id, data.name, data.hourlyWage || 0, data.deptType || "", "1", now];
      case "flavor":
        return [id, data.name, "1", now];
      default:
        return [id, now];
    }
  },

  _buildUpdates(type, data, now) {
    const common = { "最終更新日時": now };
    switch (type) {
      case "product":
        return Object.assign(common, {
          "カテゴリ": data.category, "商品名": data.name,
          "フレーバー": data.flavor || "", "内容量": data.capacity || "",
          "単位": data.unit || "", "標準販売単価": data.sellPrice || 0,
          "標準原価": data.cost || 0, "部門ID": data.deptId || "",
          "在庫管理対象": data.manageInventory || "1"
        });
      case "department": return Object.assign(common, { "部門名": data.name });
      case "process": return Object.assign(common, { "工程名": data.name, "部門ID": data.deptId || "", "標準時間(分)": data.stdTime || 0 });
      case "partner": return Object.assign(common, { "取引先名": data.name, "区分": data.type || "", "入金サイト(日)": data.collectSite || 0, "支払サイト(日)": data.paySite || 0, "既定口座ID": data.accountId || "", "メモ": data.memo || "" });
      case "account": return Object.assign(common, { "口座名": data.name, "種別": data.type || "", "初期残高": data.initBalance || 0 });
      case "employee": return Object.assign(common, { "氏名": data.name, "時給": data.hourlyWage || 0, "所属部門区分": data.deptType || "" });
      case "flavor": return Object.assign(common, { "フレーバー名": data.name });
      default: return common;
    }
  },
};
