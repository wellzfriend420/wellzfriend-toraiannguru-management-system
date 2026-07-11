// ============================================================
// utils.gs - 共通ユーティリティ
// ============================================================

function getSpreadsheet() {
  const propertyId = PropertiesService.getScriptProperties().getProperty("SYSTEM_SPREADSHEET_ID");
  const spreadsheetId = propertyId || CONFIG.SPREADSHEET_ID;
  if (!spreadsheetId || spreadsheetId.indexOf("ここに") !== -1) {
    throw new Error("SYSTEM_SPREADSHEET_ID が設定されていません。");
  }
  return SpreadsheetApp.openById(spreadsheetId);
}

function getSheet(sheetName) {
  const sheet = getSpreadsheet().getSheetByName(sheetName);
  if (!sheet) throw new Error("必要なシートがありません: " + sheetName);
  return sheet;
}

function getSheetData(sheetName) {
  const sheet = getSheet(sheetName);
  const data = sheet.getDataRange().getValues();
  if (data.length < 2) return [];
  const headers = data[0];
  return data.slice(1).map(row => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = row[i]; });
    return obj;
  });
}

function appendRow(sheetName, rowData) {
  getSheet(sheetName).appendRow(rowData);
}

function updateRowById(sheetName, idColumnName, id, updates) {
  const sheet = getSheet(sheetName);
  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  const idIndex = headers.indexOf(idColumnName);
  if (idIndex === -1) throw new Error("ID列がありません: " + idColumnName);

  for (let i = 1; i < data.length; i++) {
    if (data[i][idIndex] == id) {
      Object.keys(updates).forEach(key => {
        const colIndex = headers.indexOf(key);
        if (colIndex !== -1) sheet.getRange(i + 1, colIndex + 1).setValue(updates[key]);
      });
      return true;
    }
  }
  return false;
}

function updateRowByFields(sheetName, criteria, updates) {
  const sheet = getSheet(sheetName);
  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  for (let i = 1; i < data.length; i++) {
    const matches = Object.keys(criteria).every(key => {
      const index = headers.indexOf(key);
      return index !== -1 && String(data[i][index]) === String(criteria[key]);
    });
    if (!matches) continue;
    Object.keys(updates).forEach(key => {
      const colIndex = headers.indexOf(key);
      if (colIndex !== -1) sheet.getRange(i + 1, colIndex + 1).setValue(updates[key]);
    });
    return true;
  }
  return false;
}

function generateId(prefix) {
  return prefix + Utilities.getUuid().replace(/-/g, "").slice(0, 20).toUpperCase();
}

function nowJST() {
  return Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd HH:mm:ss");
}

function formatDate(date) {
  if (!date) return "";
  return Utilities.formatDate(new Date(date), "Asia/Tokyo", "yyyy-MM-dd");
}

function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function successResponse(data, message) {
  return jsonResponse({ success: true, message: message || "OK", data: data });
}

function errorResponse(message, code) {
  return jsonResponse({ success: false, message: message, code: code || 400 });
}

function writeLog(type, targetSheet, targetId, content) {
  try {
    appendRow(CONFIG.SHEETS.LOG, [
      generateId("LOG"), nowJST(), type, targetSheet, targetId, content,
      Session.getActiveUser().getEmail() || "unknown"
    ]);
  } catch (e) {
    console.error("監査ログの記録に失敗しました: " + e.message);
  }
}

function findMasterById(sheetName, idColumn, id) {
  return getSheetData(sheetName).find(row => row[idColumn] == id) || null;
}

function getActiveMaster(sheetName) {
  return getSheetData(sheetName).filter(row => row["有効フラグ"] == "1");
}

// ============================================================
// P0 セキュリティ・排他・冪等性
// ============================================================

const ACTION_ROLES = {
  saveMaster: ["admin"],
  savePurchase: ["admin", "editor"],
  saveProcess: ["admin", "editor"],
  saveProduction: ["admin", "editor"],
  saveSales: ["admin", "editor"],
  saveConsignShip: ["admin", "editor"],
  saveConsignReport: ["admin", "editor"],
  saveAttendance: ["admin", "editor"],
  saveSalary: ["admin", "editor"],
  saveExpense: ["admin", "editor"],
  updateCashflow: ["admin", "editor"],
  createPaymentSchedule: ["admin", "editor"],
  saveDirectEntry: ["admin", "editor"],
  cancelCashflowEntry: ["admin", "editor"],
  cancelPurchase: ["admin", "editor"],
  saveOpeningStock: ["admin", "editor"],
  saveStocktake: ["admin", "editor"]
};

function getCurrentUser_() {
  const email = String(Session.getActiveUser().getEmail() || "").trim().toLowerCase();
  if (!email) {
    throw httpError_("利用者を確認できません。Googleアカウントでログインし、実行ユーザー方式のデプロイを使用してください。", 401);
  }
  return email;
}

function getRoleForUser_(email) {
  const raw = PropertiesService.getScriptProperties().getProperty("AUTH_USERS_JSON") || "{}";
  let users;
  try {
    users = JSON.parse(raw);
  } catch (e) {
    throw new Error("AUTH_USERS_JSON の設定が不正です。");
  }
  return String(users[email] || "").toLowerCase();
}

function authorize_(action, isWrite) {
  const email = getCurrentUser_();
  const role = getRoleForUser_(email);
  if (!["admin", "editor", "viewer"].includes(role)) {
    throw httpError_("このシステムを利用する権限がありません。", 403);
  }
  if (isWrite) {
    const allowed = ACTION_ROLES[action];
    if (!allowed || !allowed.includes(role)) {
      throw httpError_("この操作を実行する権限がありません。", 403);
    }
  }
  return { email: email, role: role };
}

function validateRequestId_(requestId) {
  const value = String(requestId || "");
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(value)) {
    throw httpError_("リクエストIDが不正です。", 400);
  }
  return value;
}

function httpError_(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function executeIdempotentWrite_(action, requestId, callback) {
  authorize_(action, true);
  const id = validateRequestId_(requestId);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const cache = CacheService.getScriptCache();
    const cacheKey = "REQ_" + id;
    const cached = cache.get(cacheKey);
    if (cached) return jsonResponse(JSON.parse(cached));

    const output = callback();
    const body = output.getContent();
    const parsed = JSON.parse(body);
    if (parsed.success && body.length <= 90000) cache.put(cacheKey, body, 21600);
    return output;
  } finally {
    lock.releaseLock();
  }
}
