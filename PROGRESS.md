# PROGRESS.md — RailPainter 開發進度追蹤

## 1. 目前檔案架構
- `AGENTS.md`：專案通用開發規範與 RailPainter 專屬規則。
- `PROGRESS.md`：跨對話動態進度與交接文件。
- `PLAN_RAILPAINTER_V1.md`：V1 完整規格與 7 階段開發規劃書（臨時文件，完成後刪除）。
- `.github/workflows/deploy.yml`：GitHub Actions 自動建置與部署 GitHub Pages 工作流。
- `vite.config.ts` / `tsconfig*.json` / `index.html`：Vite + React 19 + TypeScript 專案設定與繁中入口頁（相容相對路徑靜態部署）。
- `src/index.css`：製圖工作站設計系統與三欄式編輯器樣式。
- `src/types/map.ts`：完整核心資料型別（路線、折線路徑與純線路道岔交會、車站、合併站群、轉乘框、站名標籤與視口）。
- `src/utils/grid.ts`：網格座標轉換、`1.0 / 0.5` 吸附、縮放限制與 ID 工具。
- `src/data/presets.ts`：經典軌道交通色票與 5 條內建示範路線組（含純色／雙色鐵路／空心雙線與 `1 / 0.85 / 0.7` 寬度）。
- `src/store/useEditorStore.tsx`：React Context + Reducer 狀態引擎（含 80 步 Undo/Redo、網格開關、整格／`Alt` 半格吸附與視口管理）。
- `src/components/TopBar.tsx`：頂部列（品牌、專案名、Undo/Redo、網格參考線格線／圓點／隱藏切換、1.0/0.5 吸附切換、縮放置中）。
- `src/components/ToolRail.tsx`：左側 7 大工具列（選取 `V`、拉線 `L`、放站 `S`、站間刪線 `X`、橡皮擦 `E`、合併站 `M`、轉乘框 `T`）。
- `src/components/MapCanvas.tsx`：中央無限縮放平移 SVG 畫布（可開關格線／圓點參考線、`0.5` 半格輔助點、7 層向量分層骨架、即時吸附準心）。
- `src/components/InspectorPanel.tsx`：右側面板（預設路線清單預覽、畫布與網格設定、常用快捷鍵速查）。
- `src/components/StatusBar.tsx`：底部狀態列（即時網格座標、吸附模式與 `[Alt]` 提示、參考線狀態與元素統計）。
- `src/App.tsx`：主畫面整合與全域鍵盤快捷鍵（工具切換、`G` 網格開關、`Alt` 半格、`Space` 平移、`Ctrl+Z/Y`、`0` 置中）。

## 2. 已完成功能
- **階段 1（專案建置與基礎畫布）**已完成並通過 `tsc -b && vite build` 建置驗證：
  - Vite + React + TypeScript 專案架構與 GitHub Pages 自動部署工作流就緒。
  - 三欄式製圖工作站介面、Undo/Redo 狀態核心、無限游標中心縮放與中鍵／右鍵／空白鍵平移畫布。
  - 可隨時開關的網格參考線（格線／圓點／隱藏，`G` 鍵或頂部／右下角按鈕）與整格 `1.0`／半格 `0.5`（含按住 `Alt` 暫時切換與半格輔助點浮現）。

## 3. 進行中與待辦事項（Next Steps）
- [ ] **階段 2**：路線管理系統（完整 CRUD、色票與自訂取色、`zIndex` 排序）與多樣式（`1/0.85/0.7`、純色／雙色鐵路／空心／虛線、跨線描邊）8 方位圓角＋同路線分層合繪／道岔圓角向量渲染引擎。
- [ ] **階段 3**：智慧 8 方位拉線（點擊折點＋`Space`/`Tab` 翻轉＋純線路道岔分岔＋拖曳塗畫）與局部修改（移點、移段、插點、單段樣式覆寫、橡皮擦）。
- [ ] **階段 4**：線上自動吸附放站、沿線滑動、移線帶動車站與「站間線路刪除工具（`X`）」。
- [ ] **階段 5**：車站合併工具（雙連／多連站）與轉乘框工具。
- [ ] **階段 6**：站名顯示系統（自動避讓、8 方位、橫／直／斜排、雙語徽章、文字描邊）與風格預設集。
- [ ] **階段 7**：JSON 存讀檔、內建示範範本、SVG／高解析 PNG 匯出與清理臨時計畫檔。

## 4. 活躍文件導航
- [PLAN_RAILPAINTER_V1.md](./PLAN_RAILPAINTER_V1.md) — RailPainter V1 完整技術規格與分階段開發計畫（臨時文件）
