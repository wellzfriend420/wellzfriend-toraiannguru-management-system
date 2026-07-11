// ============================================================
// AnalysisEngine.gs - 経営分析・人別分析エンジン
// ============================================================

const AnalysisEngine = {

  // ============================================================
  // 工程分析 更新
  // ============================================================
  updateProcessAnalysis(params) {
    const key = `${params.yearMonth}_${params.deptId}_${params.processId}`;
    const all = getSheetData(CONFIG.SHEETS.A_PROCESS_ANL);
    const existing = all.find(r =>
      r["対象年月"] === params.yearMonth &&
      r["部門ID"]   === params.deptId &&
      r["工程ID"]   === params.processId
    );
    const now = nowJST();
    const proc = findMasterById(CONFIG.SHEETS.M_PROCESS, "工程ID", params.processId);
    const procName = proc ? proc["工程名"] : "";

    if (existing) {
      const newMins = Number(existing["総作業時間"]) + params.totalMins;
      const newQty  = Number(existing["総作業量(kg)"]) + params.afterQty;
      const kgPerH  = newMins > 0 ? Math.round((newQty / (newMins / 60)) * 100) / 100 : 0;
      // 歩留まりは加重平均
      const oldQty = Number(existing["総作業量(kg)"]) || 0;
      const newYield = newQty > 0 ? Math.round(
        ((Number(existing["歩留まり率(%)"]) * oldQty + params.yieldRate * params.afterQty) / newQty) * 100
      ) / 100 : 0;

      updateRowByFields(CONFIG.SHEETS.A_PROCESS_ANL,
        { "対象年月": params.yearMonth, "部門ID": params.deptId, "工程ID": params.processId },
        {
          "総作業時間":       newMins,
          "総作業量(kg)":     newQty,
          "歩留まり率(%)":    newYield,
          "ロス率(%)":        Math.round((100 - newYield) * 100) / 100,
          "kgあたり作業時間": kgPerH > 0 ? Math.round((newMins / newQty) * 100) / 100 : 0,
          "最終更新日時":     now,
        }
      );
    } else {
      const kgPerH = params.totalMins > 0
        ? Math.round((params.afterQty / (params.totalMins / 60)) * 100) / 100 : 0;

      appendRow(CONFIG.SHEETS.A_PROCESS_ANL, [
        params.yearMonth,
        params.deptId,
        params.processId,
        procName,
        params.totalMins,
        params.afterQty,
        params.yieldRate,
        params.lossRate,
        0, // 工程別原価（CostEngineで別途更新）
        params.totalMins > 0 ? Math.round((params.totalMins / params.afterQty) * 100) / 100 : 0,
        now,
      ]);
    }
  },

  // ============================================================
  // 人別分析 更新
  // ============================================================
  updatePersonAnalysis(params) {
    const all = getSheetData(CONFIG.SHEETS.A_PERSON_ANL);
    const existing = all.find(r =>
      r["対象年月"]  === params.yearMonth &&
      r["従業員ID"]  === params.employeeId &&
      r["工程ID"]    === params.processId
    );
    const now = nowJST();

    if (existing) {
      const newMins    = Number(existing["作業時間合計"]) + params.minutes;
      const newQty     = Number(existing["加工量合計"])   + params.quantity;
      const newCount   = Number(existing["登録件数"])     + 1;
      const kgPerHour  = newMins > 0 ? Math.round((newQty / (newMins / 60)) * 100) / 100 : 0;
      const avgYield   = Math.round(
        ((Number(existing["平均歩留まり率"]) * (newCount - 1) + params.yieldRate) / newCount) * 100
      ) / 100;

      updateRowById(CONFIG.SHEETS.A_PERSON_ANL, "集計ID", existing["集計ID"], {
        "作業時間合計":   newMins,
        "加工量合計":     newQty,
        "生産性(kg/h)":   kgPerHour,
        "平均歩留まり率": avgYield,
        "登録件数":       newCount,
        "最終更新日時":   now,
      });
    } else {
      const kgPerHour = params.minutes > 0
        ? Math.round((params.quantity / (params.minutes / 60)) * 100) / 100 : 0;

      appendRow(CONFIG.SHEETS.A_PERSON_ANL, [
        generateId("PAN"),
        params.yearMonth,
        params.employeeId,
        params.processId,
        params.minutes,
        params.quantity,
        kgPerHour,
        params.yieldRate,
        1,
        now,
      ]);
    }
  },

  // ============================================================
  // 人別分析 取得（画面表示用に整形）
  // ============================================================
  getPersonAnalysis(params) {
    const emps = getActiveMaster(CONFIG.SHEETS.M_EMPLOYEE);
    const procs = getActiveMaster(CONFIG.SHEETS.M_PROCESS);
    const processRows = getSheetData(CONFIG.SHEETS.T_PROCESS).filter(r =>
      !params.yearMonth || formatDate(r["作業日"]).startsWith(params.yearMonth)
    );
    const processById = {};
    processRows.forEach(r => { processById[r["工程記録ID"]] = r; });
    const grouped = {};
    getSheetData(CONFIG.SHEETS.T_PROCESS_WORKER).forEach(w => {
      const parent = processById[w["工程記録ID"]];
      if (!parent) return;
      const employeeId = w["従業員ID"];
      if (params.employeeId && employeeId !== params.employeeId) return;
      const processId = parent["工程ID"];
      const key = employeeId + "_" + processId;
      if (!grouped[key]) grouped[key] = { employeeId, processId, minutes: 0, qty: 0, yieldWeighted: 0, count: 0 };
      const qty = Number(w["作業量"]) || 0;
      grouped[key].minutes += Number(w["作業時間(分)"]) || 0;
      grouped[key].qty += qty;
      grouped[key].yieldWeighted += (Number(parent["歩留まり率"]) || 0) * (qty || 1);
      grouped[key].count += 1;
    });

    const result = Object.values(grouped).map(g => {
      const emp = emps.find(e => e["従業員ID"] === g.employeeId);
      const proc = procs.find(p => p["工程ID"] === g.processId);
      const productivity = g.minutes > 0 ? Math.round((g.qty / (g.minutes / 60)) * 100) / 100 : 0;
      const yieldBase = g.qty || g.count;
      return {
        "対象年月": params.yearMonth || "", "従業員ID": g.employeeId, "工程ID": g.processId,
        "作業時間合計": g.minutes, "加工量合計": g.qty, "生産性(kg/h)": productivity,
        "平均歩留まり率": yieldBase > 0 ? Math.round((g.yieldWeighted / yieldBase) * 100) / 100 : 0,
        "登録件数": g.count,
        employeeName: emp ? emp["氏名"] : g.employeeId,
        processName: proc ? proc["工程名"] : g.processId,
      };
    });

    // 従業員別サマリー（全工程合算）
    const empSummary = {};
    result.forEach(r => {
      const eid = r["従業員ID"];
      if (!empSummary[eid]) {
        empSummary[eid] = {
          employeeId:   eid,
          employeeName: r.employeeName,
          totalMinutes: 0,
          totalQty:     0,
          processCount: 0,
          yieldSum:     0,
          processes:    [],
        };
      }
      empSummary[eid].totalMinutes += Number(r["作業時間合計"]) || 0;
      empSummary[eid].totalQty     += Number(r["加工量合計"])   || 0;
      empSummary[eid].processCount += 1;
      empSummary[eid].yieldSum     += Number(r["平均歩留まり率"]) || 0;
      empSummary[eid].processes.push({
        processId:    r["工程ID"],
        processName:  r.processName,
        minutes:      Number(r["作業時間合計"]),
        qty:          Number(r["加工量合計"]),
        productivity: Number(r["生産性(kg/h)"]),
        yieldRate:    Number(r["平均歩留まり率"]),
      });
    });

    // 生産性・平均歩留まりを計算
    Object.values(empSummary).forEach(e => {
      e.avgProductivity = e.totalMinutes > 0
        ? Math.round((e.totalQty / (e.totalMinutes / 60)) * 100) / 100 : 0;
      e.avgYieldRate = e.processCount > 0
        ? Math.round((e.yieldSum / e.processCount) * 100) / 100 : 0;

      // 得意工程・不得意工程を判定（生産性ベース）
      const sorted = [...e.processes].sort((a, b) => b.productivity - a.productivity);
      e.bestProcess  = sorted[0]  || null;
      e.worstProcess = sorted[sorted.length - 1] || null;
    });

    return successResponse({
      details: result,
      summary: Object.values(empSummary),
    });
  },

  // ============================================================
  // 工程分析 取得
  // ============================================================
  getProcessAnalysis(params) {
    const procs = getActiveMaster(CONFIG.SHEETS.M_PROCESS);
    const depts = getActiveMaster(CONFIG.SHEETS.M_DEPARTMENT);
    const procRecords = getSheetData(CONFIG.SHEETS.T_PROCESS).filter(r =>
      (!params.yearMonth || formatDate(r["作業日"]).startsWith(params.yearMonth)) &&
      (!params.deptId || r["部門ID"] === params.deptId)
    );
    const grouped = {};
    procRecords.forEach(r => {
      const key = r["部門ID"] + "_" + r["工程ID"];
      if (!grouped[key]) grouped[key] = { deptId: r["部門ID"], processId: r["工程ID"], minutes: 0, qty: 0, before: 0, after: 0 };
      const unitFactor = r["単位"] === "g" ? 0.001 : 1;
      grouped[key].minutes += Number(r["合計作業時間"]) || 0;
      grouped[key].qty += (Number(r["作業後数量"]) || 0) * unitFactor;
      grouped[key].before += (Number(r["作業前数量"]) || 0) * unitFactor;
      grouped[key].after += (Number(r["作業後数量"]) || 0) * unitFactor;
    });
    const result = Object.values(grouped).map(g => {
      const proc = procs.find(p => p["工程ID"] === g.processId);
      const dept = depts.find(d => d["部門ID"] === g.deptId);
      const yieldRate = g.before > 0 ? Math.round((g.after / g.before) * 10000) / 100 : 0;
      return {
        "対象年月": params.yearMonth || "", "部門ID": g.deptId, "工程ID": g.processId,
        "総作業時間": g.minutes, "総作業量(kg)": Math.round(g.qty * 1000) / 1000,
        "歩留まり率(%)": yieldRate, "ロス率(%)": Math.round((100 - yieldRate) * 100) / 100,
        "kgあたり作業時間": g.qty > 0 ? Math.round((g.minutes / g.qty) * 100) / 100 : 0,
        processName: proc ? proc["工程名"] : g.processId,
        deptName: dept ? dept["部門名"] : g.deptId,
      };
    });

    // 担当者別比較データを追加
    const workerData = getSheetData(CONFIG.SHEETS.T_PROCESS_WORKER);
    const emps = getActiveMaster(CONFIG.SHEETS.M_EMPLOYEE);

    const workerComparisons = {};
    result.forEach(r => {
      const pId = r["工程ID"];
      // この工程に関係するT_工程レコードを取得
      const relatedProcs = procRecords.filter(p => p["工程ID"] === pId &&
        (!params.yearMonth || formatDate(p["作業日"]).startsWith(params.yearMonth)) &&
        (!params.deptId || p["部門ID"] === params.deptId));
      const relatedIds = relatedProcs.map(p => p["工程記録ID"]);

      // 担当者別に集計
      const workerMap = {};
      workerData.filter(w => relatedIds.includes(w["工程記録ID"])).forEach(w => {
        const eid = w["従業員ID"];
        if (!workerMap[eid]) {
          const emp = emps.find(e => e["従業員ID"] === eid);
          workerMap[eid] = {
            employeeId: eid,
            employeeName: emp ? emp["氏名"] : eid,
            totalMinutes: 0, totalQty: 0, count: 0,
          };
        }
        workerMap[eid].totalMinutes += Number(w["作業時間(分)"]) || 0;
        workerMap[eid].totalQty     += Number(w["作業量"])   || 0;
        workerMap[eid].count        += 1;
      });

      Object.values(workerMap).forEach(w => {
        w.avgProductivity = w.totalMinutes > 0
          ? Math.round((w.totalQty / (w.totalMinutes / 60)) * 100) / 100 : 0;
      });

      workerComparisons[pId] = Object.values(workerMap);
    });

    return successResponse({ processes: result, workerComparisons });
  },

  // ============================================================
  // 部門別損益（仕入・売上・勤怠データから動的に集計）
  // 原価計算の考え方：
  //   レベル1：直接原価（原材料費・包材費）→ 仕入データから集計
  //   レベル2：労務原価 → 勤怠データから集計
  //   レベル3：間接原価（家賃等）→ 今回は手動入力なしのため0扱い
  // ============================================================
  getDeptPL(params) {
    const yearMonth = params.yearMonth || "";
    const depts = getActiveMaster(CONFIG.SHEETS.M_DEPARTMENT);
    const sales = getSheetData(CONFIG.SHEETS.T_SALES);
    const purchases = getSheetData(CONFIG.SHEETS.T_PURCHASE);
    const attendances = getSheetData(CONFIG.SHEETS.T_ATTENDANCE);
    const expenses = getSheetData(CONFIG.SHEETS.T_EXPENSE)
      .filter(e => e["状態"] !== "取消済み" && (!yearMonth || String(e["発生日"]).startsWith(yearMonth)));
    const products = getActiveMaster(CONFIG.SHEETS.M_PRODUCT);
    const stocktakes = getSheetData(CONFIG.SHEETS.A_STOCKTAKE)
      .filter(s => s["区分"] === "著しい" && (!yearMonth || formatDate(s["棚卸日"]).startsWith(yearMonth)));
    const processLosses = getSheetData(CONFIG.SHEETS.A_PROCESS_LOSS)
      .filter(l => !yearMonth || l["対象年月"] === yearMonth);

    const result = depts.map(dept => {
      const deptId = dept["部門ID"];

      // 売上（部門が一致する売上の合計）
      const deptSales = sales.filter(s => s["部門ID"] === deptId && (!yearMonth || formatDate(s["販売日"]).startsWith(yearMonth)));
      const totalSales = deptSales.reduce((sum, s) => sum + (Number(s["金額"]) || 0), 0);

      // 原材料費・包材費（部門が一致する仕入の合計。区別はカテゴリで分けず、今回は一括で原材料費として扱う）
      const deptPurchases = purchases.filter(p => p["状態"] !== "取消済み" && p["部門ID"] === deptId && (!yearMonth || formatDate(p["仕入日"]).startsWith(yearMonth)));
      const purchaseCost = deptPurchases.reduce((sum, p) => sum + (Number(p["金額"]) || 0), 0);

      // 工程ロス（使用した原料が歩留まりで減った分の金額。原材料費に加算する）
      const processLossCost = processLosses
        .filter(l => l["部門ID"] === deptId)
        .reduce((sum, l) => sum + (Number(l["ロス金額"]) || 0), 0);

      const materialCost = purchaseCost + processLossCost;

      // 労務費（勤怠データから：作業時間×時給）
      const deptAttendances = attendances.filter(a => a["部門ID"] === deptId && (!yearMonth || formatDate(a["日付"]).startsWith(yearMonth)));
      const laborCost = deptAttendances.reduce((sum, a) => sum + (Number(a["労務費"]) || 0), 0);

      const deptExpenses = expenses.filter(e => e["部門ID"] === deptId);
      const sumExpense = category => deptExpenses
        .filter(e => e["原価区分"] === category)
        .reduce((sum, e) => sum + (Number(e["金額"]) || 0), 0);
      const packagingCost = sumExpense("包材費");
      const outsourcingCost = sumExpense("外注費");

      // 著しい棚卸減耗損（商品マスタから部門を逆引きして紐づける）
      const stocktakeLoss = stocktakes
        .filter(s => {
          const product = products.find(p => p["商品ID"] === s["商品ID"]);
          return product && product["部門ID"] === deptId;
        })
        .reduce((sum, s) => sum + Math.abs(Number(s["差異金額"]) || 0), 0);

      const manufacturingExpense = stocktakeLoss + sumExpense("製造経費");
      const sgaExpense = sumExpense("販管費");

      const totalCost = materialCost + packagingCost + laborCost + outsourcingCost + manufacturingExpense + sgaExpense;
      const profit = totalSales - totalCost;
      const profitRate = totalSales > 0 ? Math.round((profit / totalSales) * 10000) / 100 : 0;

      return {
        "対象年月": yearMonth,
        "部門ID": deptId,
        "部門名": dept["部門名"],
        "売上": totalSales,
        "原材料費": materialCost,
        "包材費": packagingCost,
        "労務費": laborCost,
        "外注費": outsourcingCost,
        "棚卸減耗損": stocktakeLoss,
        "製造経費": manufacturingExpense,
        "販管費": sgaExpense,
        "利益": profit,
        "利益率(%)": profitRate,
      };
    });

    return successResponse(result);
  },

  // ============================================================
  // 商品別損益（仕入・売上・勤怠データから動的に集計）
  // 商品別損益では間接費（家賃等）は使わない方針
  // ============================================================
  getProductPL(params) {
    const yearMonth = params.yearMonth || "";
    const products = getActiveMaster(CONFIG.SHEETS.M_PRODUCT);
    const sales = getSheetData(CONFIG.SHEETS.T_SALES);
    const productions = getSheetData(CONFIG.SHEETS.T_PRODUCTION);
    const inventory = getSheetData(CONFIG.SHEETS.A_INVENTORY);
    const costs = getSheetData(CONFIG.SHEETS.A_COST)
      .filter(c => !yearMonth || c["対象年月"] === yearMonth);
    const stocktakes = getSheetData(CONFIG.SHEETS.A_STOCKTAKE)
      .filter(s => s["区分"] === "通常" && (!yearMonth || formatDate(s["棚卸日"]).startsWith(yearMonth)));

    const result = products.map(product => {
      const productId = product["商品ID"];

      // 売上数量・売上金額（商品IDが一致する売上を集計。フレーバー別に分けて見れるようにする）
      const flavors = {};
      const productSales = sales.filter(s => s["商品ID"] === productId && (!yearMonth || String(s["販売日"]).startsWith(yearMonth)));

      productSales.forEach(s => {
        const flavor = s["フレーバー"] || "（フレーバーなし）";
        if (!flavors[flavor]) {
          flavors[flavor] = { qty: 0, amount: 0 };
        }
        flavors[flavor].qty += Number(s["数量"]) || 0;
        flavors[flavor].amount += Number(s["金額"]) || 0;
      });

      const totalQty = productSales.reduce((sum, s) => sum + (Number(s["数量"]) || 0), 0);
      const totalAmount = productSales.reduce((sum, s) => sum + (Number(s["金額"]) || 0), 0);

      // 原価（標準原価×売上数量で概算。製造データがあればそちらを優先する余地を残す）
      const productCosts = costs.filter(c => c["商品ID"] === productId);
      const producedQty = productCosts.reduce((sum, c) => sum + (Number(c["製造数量"]) || 0), 0);
      const actualTotal = productCosts.reduce((sum, c) => sum + (Number(c["合計原価"]) || 0), 0);
      const actualUnitCost = producedQty > 0 ? actualTotal / producedQty : 0;
      const standardCost = Number(product["標準原価"]) || 0;
      const appliedUnitCost = actualUnitCost || standardCost;
      const materialAndPackagingCost = Math.round(appliedUnitCost * totalQty);

      // 通常の棚卸損（間接費として商品別損益に少額反映）
      const indirectCost = stocktakes
        .filter(s => s["商品ID"] === productId)
        .reduce((sum, s) => sum + Math.abs(Number(s["差異金額"]) || 0), 0);

      // 在庫数（在庫管理対象の商品のみ）
      const stockItems = inventory.filter(i => i["商品ID"] === productId);
      const stockQty = stockItems.reduce((sum, i) => sum + (Number(i["数量"]) || 0), 0);

      const grossProfit = totalAmount - materialAndPackagingCost - indirectCost;
      const grossProfitRate = totalAmount > 0 ? Math.round((grossProfit / totalAmount) * 10000) / 100 : 0;

      return {
        "対象年月": yearMonth,
        "商品ID": productId,
        "商品名": product["商品名"],
        "カテゴリ": product["カテゴリ"],
        "売上数量": totalQty,
        "売上金額": totalAmount,
        "原材料費": materialAndPackagingCost,
        "適用単位原価": Math.round(appliedUnitCost * 100) / 100,
        "包材費": 0,
        "労務費": 0,
        "間接費(棚卸損)": indirectCost,
        "粗利": grossProfit,
        "粗利率(%)": grossProfitRate,
        "在庫数": stockQty,
        "フレーバー別": Object.keys(flavors).map(f => ({
          flavor: f,
          qty: flavors[f].qty,
          amount: flavors[f].amount,
        })),
      };
    }).filter(r => r["売上金額"] > 0 || r["在庫数"] > 0); // データのある商品のみ表示

    return successResponse(result);
  },
};
