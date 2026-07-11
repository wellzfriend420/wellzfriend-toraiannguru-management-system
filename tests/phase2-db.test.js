const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

test("全業務原本はスプレッドシートのM_/T_へ保存する", () => {
  const config = read("gas/config.gs");
  ["T_PURCHASE", "T_PROCESS", "T_PRODUCTION", "T_SALES", "T_CONSIGN_SHIP",
    "T_CONSIGN_REPORT", "T_ATTENDANCE", "T_SALARY", "T_EXPENSE"].forEach(name => {
    assert.match(config, new RegExp(name + ":"));
  });
});

test("ブラウザ保存を業務DBとして使用しない", () => {
  const script = read("html/script.html");
  assert.doesNotMatch(script, /localStorage|sessionStorage|indexedDB/i);
});

test("経費は認証済みPOSTで保存し部門損益へ反映する", () => {
  assert.match(read("gas/utils.gs"), /saveExpense:\s*\["admin", "editor"\]/);
  assert.match(read("gas/Code.gs"), /case "saveExpense":\s*return ExpenseService\.save/);
  assert.match(read("html/script.html"), /callPost\("saveExpense"/);
  assert.match(read("gas/AnalysisEngine.gs"), /CONFIG\.SHEETS\.T_EXPENSE/);
});

test("製造原価は使用原料IDを使い勤怠を二重加算しない", () => {
  assert.match(read("gas/ProductionService.gs"), /rawMaterialId:/);
  assert.match(read("gas/CostEngine.gs"), /_calcRawMaterialCost\(params\.rawMaterialId/);
  assert.doesNotMatch(read("gas/ConsignmentAttendanceSalaryService.gs"), /CostEngine\.addLaborCost\(/);
});

test("人別・工程分析APIと画面が接続されている", () => {
  const code = read("gas/Code.gs");
  const html = read("html/script.html");
  assert.match(code, /case "getPersonAnalysis"/);
  assert.match(code, /case "getProcessAnalysis"/);
  assert.match(html, /"analysis-process": renderProcessAnalysis/);
  assert.match(html, /callGet\("getPersonAnalysis"/);
});

test("P1環境設定と新規DB初期化が用意されている", () => {
  assert.match(read("gas/setup.gs"), /function initializeDatabase\(\)/);
  assert.match(read("gas/utils.gs"), /getProperty\("SYSTEM_SPREADSHEET_ID"\)/);
  assert.match(read(".clasp.json.example"), /YOUR_APPS_SCRIPT_ID/);
  assert.match(read("SETUP.md"), /AUTH_USERS_JSON/);
});
