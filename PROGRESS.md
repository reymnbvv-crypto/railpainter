# PROGRESS.md — RailPainter 開發進度追蹤

## 1. 目前檔案架構
- `AGENTS.md` / `PROGRESS.md`：專案最高協作規範與即時開發進度追蹤。
- `.github/workflows/deploy.yml`：GitHub Actions 自動部署至 GitHub Pages（線上網址：`https://reymnbvv-crypto.github.io/railpainter/`，每次 push `main` 自動更新）。
- `src/types/map.ts`：完整核心型別（路線、路徑與道岔交會、單段覆寫、車站、合併站群 `StationGroup`、轉乘框 `TransferFrame`、站名標籤 `StationLabel`、風格預設與選取狀態）。
- `src/utils/grid.ts`：常數 `GRID_UNIT = 32`、網格座標轉換、`1.0 / 0.5` 吸附、縮放限制與 ID 工具。
- `src/utils/octilinear.ts`：8 方位智慧導引、折線共線簡化、同線端點延伸／道岔交會偵測與線段命中測試。
- `src/utils/pathGeometry.ts`：8 方位真實圓弧轉角、純線路平滑道岔、對稱 Y 分岔端點收齊與預覽／單段 SVG 路徑編譯。
- `src/utils/pathMutations.ts`：拉線提交、頂點移動（連動道岔／車站）、整段直線平移、中點插點與橡皮擦拆分純函式。
- `src/utils/stationGeometry.ts`：車站線上磁吸、經過路線偵測、各路線獨立編號解析／自訂排序／多線自動遞增、智慧站名方位與「站間線路刪除 (`X`)」弧長區間切割引擎。
- `src/utils/groupGeometry.ts`：合併車站（直線平滑膠囊＋非直線純向量雙層聯集外框）、轉乘框外接框／MST 通道管與資料異動純函式引擎。
- `src/utils/projectStorage.ts`：`localStorage` 自動暫存（`railpainter_autosave_v1`）、空白專案工廠、`.json` 專案檔結構驗證／正規化（含各線編號與排序）與下載讀取工具。
- `src/utils/exportMap.ts`：正式圖層世界座標邊界計算、獨立無損 `.svg` 向量文件組裝（可選底色與世界座標格線／圓點，排除選取框與原點標記）與離屏 Canvas 1x～4x 高解析／透明底 `.png` 匯出引擎。
- `src/data/presets.ts`：北捷／東京／鐵路色票、雙色鐵路預設組、4 套地圖風格預設集定義與示範線網（5 條路線、8 段路徑、12 座雙語圖示車站、1 組雙連合併站與 1 組轉乘框）。
- `src/store/useEditorStore.tsx`：狀態引擎（80 步 Undo/Redo、600ms 防抖自動暫存與離頁補存、`setProjectSilent` + `pushHistorySnapshot` 原子拖曳快照、路線／路徑／車站與各線編號順序／合併站群／轉乘框 CRUD、站間刪線、專案存取與一鍵風格預設集切換）。
- `src/components/LinesLayer.tsx`：同路線分層合繪 SVG 渲染器（`1/0.85/0.7` 線寬、雙色鐵路單色 1 格加長版、空心／虛線、過橋描邊與單段覆寫）。
- `src/components/StationsLayer.tsx`：8 種 `1×1` 車站（含純中性黑白雙環轉乘、去線色點白底黑框、北捷單格多線分割編號方格）與雙連／多連合併車站純向量渲染元件。
- `src/components/TransferFramesLayer.tsx`：轉乘框多層 SVG 渲染器（底色區 `bg`、啞鈴通道管／虛線連接 `connectors`、實虛線外框與選取高亮 `fg`）。
- `src/components/LabelsLayer.tsx`：獨立第 6 層專業站名引擎（快取標籤編譯、橫排／逐字 `<tspan>` 直排／±45° 斜排、主副雙語、依各線編號與排序渲染之 WCAG 路線編號徽章、4 款純向量附屬圖示、文字 Halo 與畫布拖曳）。
- `src/components/MapCanvas.tsx`：無限縮放平移 SVG 畫布（完整 7 層 SVG 架構，整合拉線、局部修改、磁吸放站、沿線滑動、合併 `M`、轉乘框 `T`、框選、整組與站名偏移拖曳、橡皮擦與站間刪線 `X`）。
- `src/components/InspectorPanel.tsx`：右側面板（共用站名排版控制項、單站／合併站群各路線編號與順序編輯、合併 `M`／轉乘框 `T`／多選快捷／放站筆刷／路徑覆寫情境卡片、路線圖層 CRUD 與 4 套一鍵風格預設集）。
- `src/components/ExportModal.tsx` / `ShortcutsModal.tsx`：所見即所得匯出預覽與 1x～4x PNG／無損 SVG 匯出彈窗、完整 7 工具與快捷鍵指南彈窗（`?`）。
- `src/components/TopBar.tsx` / `ToolRail.tsx` / `StatusBar.tsx` / `App.tsx`：響應式頂部列（新建／開啟／儲存／匯出／說明）、7 工具列、狀態列（含暫存狀態與元件計數）、浮動 Toast 通知與全域快捷鍵。

## 2. 已完成功能
- **RailPainter V1 全部 7 階段完成**：涵蓋基礎無限畫布與 `1.0 / Alt 0.5` 網格吸附、多樣式路線管理與 8 方位道岔拉線／局部編輯、線上磁吸放站與站間刪線 (`X`)、合併車站 (`M`) 與轉乘框 (`T`)、獨立第 6 層站名排版與 4 套風格預設集、自動暫存／JSON 存讀檔、無損 `.svg` 與 1x～4x `.png` 匯出及快捷鍵說明彈窗（`?`）。
- **多線轉乘車站編號系統與中性轉乘樣式升級**：
  - `Station` 新增 `lineCodes`（以 `lineId` 各自獨立儲存各路線車站編號，留空自動退回路線代號）與 `lineCodeOrder`（單站內以 ↑／↓ 調整路線編號顯示順序並支援 Undo），相容舊版專案並於放站時自動對所有經過路線各別遞增編號；單站與合併站群（`StationGroup`）編輯面板皆可直接分線修改編號。
  - 北捷風格編號徽章方格（`badge`）與合併站群內部 `show-badges` 支援單格內純向量多色分割（2 線上下雙色、3 線三列、4+ 線 2×2 四格，無 `<clipPath>` 衝突並完整相容無損 SVG／PNG 匯出），同步連動站名旁路線徽章順序。
  - 新增完全不受線路顏色與圖層順序影響的「黑白雙環轉乘（`interchange-ring`）」車站外觀樣式（切換風格預設集時自動保留），並移除「白底黑框（`circle-black`）」於轉乘站時會吃到路線顏色的內圓點。

## 3. 進行中與待辦事項（V2 規劃方向）
- [ ] **河流／水域與海岸線背景繪製圖層**：於路線底層新增可自訂水岸、河流與地標區塊向量繪製。
- [ ] **可自訂圖例（Legend）與線網標題框**：支援自動從現有路線生成圖例並自由擺放於畫布角落。
- [ ] **區域名稱／地理標記浮水印與進階運行標記**：行車方向箭頭、單向循環線與特急／快速停靠標示。

## 4. 活躍文件導航
- 目前無執行中之臨時規劃文件。
