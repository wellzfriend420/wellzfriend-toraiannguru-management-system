const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");

function createContext(role = "admin") {
  const properties = new Map([
    ["AUTH_USERS_JSON", JSON.stringify({ "tester@example.com": role })],
    ["SYSTEM_SPREADSHEET_ID", "TEST_SPREADSHEET"]
  ]);
  const cache = new Map();
  const calls = [];
  const locks = { waited: 0, released: 0 };

  class TextOutput {
    constructor(content) { this.content = content; }
    setMimeType() { return this; }
    getContent() { return this.content; }
  }

  const okService = name => ({
    save(data) { calls.push([name, data]); return context.successResponse({ name }); },
    cancel(data) { calls.push([name + ".cancel", data]); return context.successResponse({ name }); }
  });

  const context = vm.createContext({
    console,
    JSON,
    Date,
    Math,
    String,
    Number,
    Object,
    Array,
    RegExp,
    Error,
    ContentService: {
      MimeType: { JSON: "JSON" },
      createTextOutput: content => new TextOutput(content)
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: key => properties.get(key) || null,
        setProperty: (key, value) => properties.set(key, value),
        deleteProperty: key => properties.delete(key)
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: key => cache.get(key) || null,
        put: (key, value) => cache.set(key, value)
      })
    },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => { locks.waited += 1; },
        releaseLock: () => { locks.released += 1; }
      })
    },
    Session: { getActiveUser: () => ({ getEmail: () => "tester@example.com" }) },
    Utilities: {
      getUuid: () => "12345678-1234-1234-1234-123456789abc",
      formatDate: () => "2026-07-06 12:00:00"
    },
    SpreadsheetApp: { openById: id => ({ id }) },
    HtmlService: {
      XFrameOptionsMode: { ALLOWALL: "ALLOWALL" },
      createTemplateFromFile: () => ({ evaluate: () => ({ setTitle() { return this; }, addMetaTag() { return this; }, setXFrameOptionsMode() { return this; } }) })
    },
    Logger: { log() {} }
  });

  for (const file of ["gas/config.gs", "gas/utils.gs"]) {
    vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
  }

  Object.assign(context, {
    MasterService: okService("master"),
    PurchaseService: okService("purchase"),
    ProcessService: okService("process"),
    ProductionService: okService("production"),
    SalesService: okService("sales"),
    ConsignmentService: { saveShip: okService("ship").save, saveReport: okService("report").save },
    AttendanceService: okService("attendance"),
    SalaryService: okService("salary"),
    CashflowService: {
      updateActual: okService("cashflow.update").save,
      createPaymentSchedule: okService("cashflow.schedule").save,
      saveDirectEntry: okService("cashflow.direct").save,
      cancelEntry: okService("cashflow.cancel").save
    },
    InventoryEngine: {
      saveOpeningStock: okService("opening").save,
      saveStocktake: okService("stocktake").save
    }
  });

  vm.runInContext(fs.readFileSync(path.join(root, "gas/Code.gs"), "utf8"), context, { filename: "gas/Code.gs" });
  return { context, calls, cache, locks, properties };
}

function parse(output) {
  return JSON.parse(output.getContent());
}

test("更新系GETを405で拒否する", () => {
  const { context } = createContext();
  const result = parse(context.doGet({ parameter: { action: "savePurchase" } }));
  assert.equal(result.success, false);
  assert.equal(result.code, 405);
});

test("viewerは更新できない", () => {
  const { context } = createContext("viewer");
  const result = parse(context.doPost({ postData: { contents: JSON.stringify({
    action: "savePurchase", requestId: "request_1234567890", data: {}
  }) } }));
  assert.equal(result.success, false);
  assert.equal(result.code, 403);
});

test("adminのPOSTは一度だけ実行し、再送時は同じ応答を返す", () => {
  const { context, calls, locks } = createContext("admin");
  const event = { postData: { contents: JSON.stringify({
    action: "savePurchase", requestId: "request_1234567890", data: { quantity: 1 }
  }) } };
  const first = parse(context.doPost(event));
  const second = parse(context.doPost(event));
  assert.equal(first.success, true);
  assert.deepEqual(second, first);
  assert.equal(calls.length, 1);
  assert.equal(locks.waited, 2);
  assert.equal(locks.released, 2);
});

test("不正なリクエストIDを拒否する", () => {
  const { context, calls } = createContext();
  const result = parse(context.doPost({ postData: { contents: JSON.stringify({
    action: "saveSales", requestId: "short", data: {}
  }) } }));
  assert.equal(result.success, false);
  assert.equal(calls.length, 0);
});

test("クライアントはPOSTとHTMLエスケープを使用する", () => {
  const source = fs.readFileSync(path.join(root, "html/script.html"), "utf8");
  assert.match(source, /method:\s*"POST"/);
  assert.doesNotMatch(source, /_method=POST/);
  assert.match(source, /function escapeHtml/);
  assert.match(source, /sanitizeApiResponse/);
});
