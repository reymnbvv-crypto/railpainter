# PROGRESS.md — RailPainter 開發進度追蹤

## 1. 目前檔案架構
- `AGENTS.md` / `PROGRESS.md` / `PLAN_RAILPAINTER_V1.md`：協作規範、進度追蹤與 V1 完整開發規劃書（含階段 5～7 詳細演算法與互動藍圖）。
- `.github/workflows/deploy.yml`：GitHub Actions 自動部署至 GitHub Pages（線上網址：`https://reymnbvv-crypto.github.io/railpainter/`，每次 push `main` 自動更新）。
- `src/types/map.ts`：完整核心型別（路線、路徑與道岔交會、單段覆寫、車站、合併站群 `StationGroup`、轉乘框 `TransferFrame`、站名標籤 `StationLabel`、風格預設與選取狀態）。
- `src/utils/grid.ts`：常數 `GRID_UNIT = 32`、網格座標轉換、`1.0 / 0.5` 吸附、縮放限制與 ID 工具。
- `src/utils/octilinear.ts`：8 方位智慧導引、折線共線簡化、同線端點延伸／道岔交會偵測與線段命中測試。
- `src/utils/pathGeometry.ts`：8 方位真實圓弧轉角、純線路平滑道岔、對稱 Y 分岔端點收齊與預覽／單段 SVG 路徑編譯。
- `src/utils/pathMutations.ts`：拉線提交、頂點移動（連動道岔／車站）、整段直線平移、中點插點與橡皮擦拆分純函式。
- `src/utils/stationGeometry.ts`：車站線上磁吸、經過路線偵測、智慧站名方位、編號自動遞增與「站間線路刪除 (`X`)」弧長區間搜尋／切割引擎。
- `src/utils/groupGeometry.ts`：合併車站（直線平滑膠囊＋非直線純向量雙層聯集外框）、轉乘框外接框／MST 通道管與資料異動純函式引擎。
- `src/data/presets.ts`：北捷／東京／鐵路色票、雙色鐵路預設組、4 套地圖風格預設集定義與示範線網（5 條路線、8 段路徑、12 座雙語圖示車站、1 組雙連合併站與 1 組轉乘框）。
- `src/store/useEditorStore.tsx`：狀態引擎（80 步 Undo/Redo、`setProjectSilent` + `pushHistorySnapshot` 原子拖曳快照、路線／路徑／車站／合併站群／轉乘框 CRUD 與站間刪線）。
- `src/components/LinesLayer.tsx`：同路線分層合繪 SVG 渲染器（`1/0.85/0.7` 線寬、雙色鐵路單色 1 格加長版、空心／虛線、過橋描邊與單段覆寫）。
- `src/components/StationsLayer.tsx`：7 種 `1×1` 車站與雙連／多連合併車站純圖形渲染元件（直線膠囊＋非直線雙層聯集、純白／色點／編號三模式）。
- `src/components/TransferFramesLayer.tsx`：轉乘框多層 SVG 渲染器（底色區 `bg`、啞鈴通道管／虛線連接 `connectors`、實虛線外框與選取高亮 `fg`）。
- `src/components/LabelsLayer.tsx`：獨立第 6 層專業站名引擎（統一彙整單站／合併站／共名轉乘框，支援橫排／逐字 `<tspan>` 直排／±45° 斜排、主副雙語、WCAG 自動對比路線編號徽章、4 款純向量附屬圖示、文字 Halo 與畫布拖曳）。
- `src/components/MapCanvas.tsx`：無限縮放平移 SVG 畫布（完整 7 層 SVG 架構，整合拉線、局部修改、磁吸放站、沿線滑動、合併 `M`、轉乘框 `T`、框選、整組與站名偏移拖曳、橡皮擦與站間刪線 `X`）。
- `src/components/InspectorPanel.tsx`：右側面板（合併車站 `M`／合併站群／轉乘框 `T`／轉乘框編輯／多選快捷／車站／放站筆刷／路徑單段覆寫情境卡片、路線圖層 CRUD、樣式編輯器與畫布設定）。
- `src/components/TopBar.tsx` / `ToolRail.tsx` / `StatusBar.tsx` / `App.tsx`：頂部列、7 工具列、狀態列（含合併站與轉乘框計數）與全域快捷鍵。

## 2. 已完成功能
- **階段 1（專案建置與基礎畫布）**：Vite + React 19 + TS、GitHub Pages 自動部署、Undo/Redo、無限縮放平移畫布、可開關參考網格（`G`）與 `1.0` / `Alt 0.5` 吸附。
- **階段 2（路線管理與多樣式向量渲染）**：路線圖層 CRUD／排序／分類色票、`1 / 0.85 / 0.7` 寬度、純色／雙色鐵路／空心雙線／虛線、過橋描邊與道岔圓角。
- **階段 3（智慧拉線與局部修改）**：雙色鐵路單色區間加倍為 1 格、雙模式 8 方位拉線（`Tab`/`F` 翻轉、端點延伸、閉合環線、純線路平滑道岔）、頂點／中點／整段平移局部編輯、單段覆寫、道岔方向切換與橡皮擦。
- **階段 4（車站系統與站間線路刪除工具）**：線上磁吸放站（不切斷底層線）、7 種 `1×1` 車站與共點轉乘強化、沿線滑動（`Shift` 脫離）、移線帶動車站與「站間線路刪除工具（`X`）」。
- **階段 5（合併車站 `M` 與轉乘框工具 `T`）**：點選／框選／`Shift` 多選合併與既有站群整併、直線膠囊＋非直線純向量雙層聯集外框、純白／色點／編號三模式、整組拖曳、取消合併；轉乘框 5 種樣式多層渲染、共名／異名模式、橡皮擦移除與示範轉乘範例。
- **階段 6.1（獨立 `LabelsLayer` 站名引擎與畫布拖曳偏移）**：正式移除車站／轉乘框內臨時 `<text>` 並統一移交第 6 層 `#layer-labels`，支援橫排／逐字 `<tspan>` 直排／±45° 斜排、主副雙語、WCAG 自動對比路線編號徽章、4 款純向量附屬圖示、白色 Halo 與選取模式直接拖曳微調偏移（單步原子 Undo）。

## 3. 進行中與待辦事項（Next Steps — 詳見 `PLAN_RAILPAINTER_V1.md` 第 6 節）
- [ ] **階段 6.2（進行中）**：右側面板完整站名排版控制項（副站名、4 排佈方向、路線徽章、4 款附屬圖示、字級／粗體／Halo／自動避讓與重置偏移）＋4 套一鍵風格預設集（台北捷運／東京鐵道／港鐵膠囊／極簡現代）。
- [ ] **階段 7**：`localStorage` 自動暫存、`.json` 匯入匯出、乾淨 `.svg` 與 1x～4x `.png` 匯出彈窗、快捷鍵說明彈窗；完成後刪除臨時檔 `PLAN_RAILPAINTER_V1.md` 並移除下方導航。

## 4. 活躍文件導航
- [PLAN_RAILPAINTER_V1.md](./PLAN_RAILPAINTER_V1.md) — RailPainter V1 完整規格與階段 5～7 詳細接手實作藍圖（臨時文件）
