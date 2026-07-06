// ============================================================
// InventoryEngine.gs - 在庫自動算出エンジン
// ============================================================

const InventoryEngine = {

  // 在庫追加（ロット番号ごとに管理。先入先出法のため）
  addStock(params) {
    const existing = this._findStock(params.itemId, params.flavor, params.stockType, params.consigneeId, params.lotNo);
    const now = nowJST();

    if (existing) {
      const newQty = Number(existing["数量"]) + Number(params.quantity);
      const newAmt = newQty * Number(params.unitPrice || existing["単価"] || 0);
      updateRowById(CONFIG.SHEETS.A_INVENTORY, "在庫ID", existing["在庫ID"], {
        "数量":        newQty,
        "在庫金額":    newAmt,
        "最終更新日時": now,
      });
    } else {
      appendRow(CONFIG.SHEETS.A_INVENTORY, [
        generateId("INV"),
        params.itemId,
        params.itemName || "",
        params.flavor || "",
        params.stockType,
        params.lotNo || "",
        params.location || "",
        params.consigneeId || "",
        params.quantity,
        params.unit || "kg",
        params.unitPrice || 0,
        Number(params.quantity) * Number(params.unitPrice || 0),
        now,
      ]);
    }
  },

  // 在庫減少（先入先出法：古いロットから優先的に減らす）
  // lotNoを指定した場合はそのロットのみ減らす（工程処理などピンポイント指定時）
  // lotNoを指定しない場合は古いロットから順に減らす（棚卸損計算など）
  reduceStock(params) {
    if (params.lotNo) {
      const existing = this._findStock(params.itemId, params.flavor, params.stockType, "", params.lotNo);
      if (!existing) return { reducedLots: [] };
      const newQty = Math.max(0, Number(existing["数量"]) - Number(params.quantity));
      updateRowById(CONFIG.SHEETS.A_INVENTORY, "在庫ID", existing["在庫ID"], {
        "数量":        newQty,
        "在庫金額":    newQty * Number(existing["単価"] || 0),
        "最終更新日時": nowJST(),
      });
      return { reducedLots: [{ lotNo: params.lotNo, qty: Number(params.quantity), unitPrice: Number(existing["単価"]) || 0 }] };
    }

    // ロット指定なし：先入先出（登録が古い順に並べて、古いものから消費する）
    return this.reduceStockFIFO(params.itemId, params.flavor, params.stockType, Number(params.quantity));
  },

  // 先入先出法で在庫を減らし、消費したロットと金額の明細を返す
  reduceStockFIFO(itemId, flavor, stockType, quantity) {
    const all = getSheetData(CONFIG.SHEETS.A_INVENTORY)
      .filter(r => r["商品ID"] === itemId && (r["フレーバー"] || "") === (flavor || "") && r["在庫区分"] === stockType && Number(r["数量"]) > 0)
      .sort((a, b) => new Date(a["最終更新日時"]) - new Date(b["最終更新日時"])); // 古い順（登録が古いロットから消費）

    let remaining = quantity;
    const reducedLots = [];

    for (const lot of all) {
      if (remaining <= 0) break;
      const lotQty = Number(lot["数量"]);
      const consumeQty = Math.min(lotQty, remaining);
      const newQty = lotQty - consumeQty;

      updateRowById(CONFIG.SHEETS.A_INVENTORY, "在庫ID", lot["在庫ID"], {
        "数量":        newQty,
        "在庫金額":    newQty * Number(lot["単価"] || 0),
        "最終更新日時": nowJST(),
      });

      reducedLots.push({ lotNo: lot["ロット番号"], qty: consumeQty, unitPrice: Number(lot["単価"]) || 0 });
      remaining -= consumeQty;
    }

    return { reducedLots, shortage: remaining > 0 ? remaining : 0 };
  },

  // 委託先在庫減少
  reduceConsigneeStock(params) {
    const existing = this._findStock(params.itemId, params.flavor, "委託先在庫", params.consigneeId);
    if (!existing) return;

    const newQty = Math.max(0, Number(existing["数量"]) - Number(params.quantity));
    updateRowById(CONFIG.SHEETS.A_INVENTORY, "在庫ID", existing["在庫ID"], {
      "数量":        newQty,
      "在庫金額":    newQty * Number(existing["単価"] || 0),
      "最終更新日時": nowJST(),
    });
  },

  // 在庫移動（工程処理）
  moveStock(params) {
    // 作業前の在庫区分を判定して減少
    const fromType = this._getStockTypeByProcess(params.deptId, params.processId, "from");
    const toType   = this._getStockTypeByProcess(params.deptId, params.processId, "to");

    this.reduceStock({ itemId: params.lotNo, flavor: "", stockType: fromType, quantity: params.beforeQty });

    if (params.destination === "廃棄") return;

    this.addStock({
      itemId:    params.lotNo,
      itemName:  "",
      flavor:    "",
      stockType: params.destination === "チップス用" ? "加工済在庫" : toType,
      lotNo:     params.lotNo,
      location:  params.deptId,
      consigneeId: "",
      quantity:  params.afterQty,
      unit:      params.unit,
      unitPrice: 0,
    });
  },

  // 在庫一覧取得
  get(params) {
    let data = getSheetData(CONFIG.SHEETS.A_INVENTORY);
    if (params.stockType) data = data.filter(r => r["在庫区分"] === params.stockType);
    if (params.productId) data = data.filter(r => r["商品ID"] === params.productId);
    return successResponse(data);
  },

  // 在庫検索（ロット番号も条件に含める）
  _findStock(itemId, flavor, stockType, consigneeId, lotNo) {
    return getSheetData(CONFIG.SHEETS.A_INVENTORY).find(r =>
      r["商品ID"] === itemId &&
      r["フレーバー"] === (flavor || "") &&
      r["在庫区分"] === stockType &&
      r["委託先ID"] === (consigneeId || "") &&
      r["ロット番号"] === (lotNo || "")
    ) || null;
  },

  // 工程から在庫区分を推定
  _getStockTypeByProcess(deptId, processId, direction) {
    if (deptId === "DEPT001") {
      return direction === "from" ? "原料在庫" : "加工済在庫";
    }
    if (deptId === "DEPT002") {
      return direction === "from" ? "加工済在庫" : "完成品在庫";
    }
    return "原料在庫";
  },

  // ============================================================
  // 期首在庫登録（数量のみ。金額・原価には影響させない）
  // ============================================================
  saveOpeningStock(payload) {
    const d = payload;
    if (!d.itemId || !d.quantity) return errorResponse("商品と数量を入力してください");

    this.addStock({
      itemId:     d.itemId,
      itemName:   d.itemName || "",
      flavor:     d.flavor || "",
      stockType:  d.stockType || "完成品在庫",
      lotNo:      d.lotNo || "期首在庫",
      location:   d.location || "",
      consigneeId: "",
      quantity:   Number(d.quantity),
      unit:       d.unit || "kg",
      unitPrice:  0, // 金額は持たない方針
    });

    writeLog("INSERT", CONFIG.SHEETS.A_INVENTORY, d.itemId, "期首在庫登録: " + d.quantity + d.unit);
    return successResponse({}, "期首在庫を登録しました");
  },

  // ============================================================
  // 棚卸入力（先入先出法で差異金額を計算し、記録する）
  // ============================================================
  saveStocktake(payload) {
    const d = payload;
    if (!d.itemId || d.actualQty === undefined) return errorResponse("商品と実際数量を入力してください");

    const stockType = d.stockType || "完成品在庫";
    const systemItems = getSheetData(CONFIG.SHEETS.A_INVENTORY)
      .filter(r => r["商品ID"] === d.itemId && (r["フレーバー"] || "") === (d.flavor || "") && r["在庫区分"] === stockType);
    const systemQty = systemItems.reduce((sum, r) => sum + (Number(r["数量"]) || 0), 0);

    const diffQty = Number(d.actualQty) - systemQty;
    let diffAmount = 0;

    if (diffQty < 0) {
      // 実数が少ない＝棚卸減耗。先入先出法で古いロットから金額を計算する
      const result = this.reduceStockFIFO(d.itemId, d.flavor || "", stockType, Math.abs(diffQty));
      diffAmount = result.reducedLots.reduce((sum, lot) => sum + lot.qty * lot.unitPrice, 0) * -1;
    } else if (diffQty > 0) {
      // 実数が多い＝棚卸過剰。金額は不明のため0円で在庫だけ増やす
      this.addStock({
        itemId: d.itemId, itemName: d.itemName || "", flavor: d.flavor || "",
        stockType: stockType, lotNo: "棚卸調整", location: "",
        consigneeId: "", quantity: diffQty, unit: d.unit || "kg", unitPrice: 0,
      });
    }

    appendRow(CONFIG.SHEETS.A_STOCKTAKE, [
      generateId("STK"),
      d.stocktakeDate || nowJST().split(" ")[0],
      d.itemId,
      d.flavor || "",
      stockType,
      systemQty,
      d.actualQty,
      diffQty,
      diffAmount,
      d.severity || "通常", // 通常 or 著しい
      d.memo || "",
      nowJST(),
    ]);

    writeLog("INSERT", CONFIG.SHEETS.A_STOCKTAKE, d.itemId, "棚卸登録: 差異" + diffQty);
    return successResponse({ diffQty, diffAmount }, "棚卸を登録しました");
  },

  // 棚卸記録一覧取得
  getStocktakeList(params) {
    const all = getSheetData(CONFIG.SHEETS.A_STOCKTAKE);
    const formatted = all.map(r => ({ ...r, "棚卸日": formatDate(r["棚卸日"]) }));
    formatted.sort((a, b) => new Date(b["棚卸日"]) - new Date(a["棚卸日"]));
    return successResponse(formatted);
  },
};
