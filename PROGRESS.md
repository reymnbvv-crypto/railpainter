# PROGRESS.md — RailPainter 開發進度追蹤

## 1. 目前檔案架構
- `AGENTS.md`：專案通用開發規範與 RailPainter 專屬規則。
- `PROGRESS.md`：跨對話動態進度與交接文件。
- `PLAN_RAILPAINTER_V1.md`：V1 完整規格與 7 階段開發規劃書（臨時文件，完成後刪除）。
- `.github/workflows/deploy.yml`：GitHub Actions 自動建置與部署 GitHub Pages 工作流（已驗證上線 `https://reymnbvv-crypto.github.io/railpainter/`）。
- `vite.config.ts` / `tsconfig*.json` / `index.html`：Vite + React 19 + TypeScript 專案設定與繁中入口頁。
- `src/index.css`：製圖工作站設計系統與三欄式編輯器／路線樣式面板樣式。
- `src/types/map.ts`：核心資料型別（路線、折線路徑、純線路道岔交會、車站、合併站群、轉乘框、站名標籤與視口）。
- `src/utils/grid.ts`：網格座標轉換、`1.0 / 0.5` 吸附、縮放限制與 ID 工具。
- `src/utils/pathGeometry.ts`：8 方位真實圓弧轉角、純線路切線道岔圓角與對稱 Y 分岔端點收齊編譯引擎。
- `src/data/presets.ts`：多國軌道色票、雙色鐵路預設集（黑白／紅白／藍白／橘白／綠白）、示範路線組與內建樣式示範線網。
- `src/store/useEditorStore.tsx`：狀態引擎（80 步 Undo/Redo、路線 CRUD／複製／圖層排序、網格開關、整格／`Alt` 半格吸附、視口管理）。
- `src/components/TopBar.tsx`：頂部列（專案名、Undo/Redo、網格參考線格線／圓點／隱藏切換、1.0/0.5 吸附、縮放置中）。
- `src/components/ToolRail.tsx`：左側 7 大工具列（選取 `V`、拉線 `L`、放站 `S`、站間刪線 `X`、橡皮擦 `E`、合併站 `M`、轉乘框 `T`）。
- `src/components/LinesLayer.tsx`：多樣式同路線分層合繪 SVG 路線渲染器（純色／雙色鐵路／空心雙線／虛線、跨線過橋描邊、道岔無縫融合與自由端圓帽）。
- `src/components/MapCanvas.tsx`：中央無限縮放平移 SVG 網格畫布（掛載 `LinesLayer`、路徑點選同步、可開關參考網格與半格輔助點）。
- `src/components/InspectorPanel.tsx`：右側分頁面板（完整路線圖層管理、寬度／樣式／色票／雙色鐵路預設編輯器、畫布設定與快捷鍵）。
- `src/components/StatusBar.tsx` 與 `src/App.tsx`：底部狀態列與全域快捷鍵管理。

## 2. 已完成功能
- **階段 1（專案建置與基礎畫布）**：Vite + React + TS 專案、GitHub Pages 自動部署、Undo/Redo、無限縮放平移網格畫布、可開關參考線（`G`）與整格／`Alt` 半格吸附。
- **階段 2（路線管理與多樣式向量渲染）**已完成並通過 `tsc -b && vite build` 驗證：
  - 路線圖層管理面板（新增／複製／刪除／顯示隱藏／上下調整圖層順序 `zIndex`）、北捷／東京／鐵路與通用色票＋自訂取色。
  - `1.0 / 0.85 / 0.7` 三段標準線寬、四大樣式（純色實線、雙色相間鐵路＋黑白／紅白／藍白／橘白／綠白預設與副色／外框／節距自訂、空心雙線、虛線）與立體跨線過橋外描邊（`bridgeHalo`）。
  - 8 方位真實圓弧轉角、同路線分層合繪與純線路平滑道岔分岔（內建示範線網展示 `1.0` 共線緊貼、北捷橘線式道岔分岔、黑白鐵路立體跨越與空心輕軌對稱 Y 分岔）。

## 3. 進行中與待辦事項（Next Steps）
- [ ] **階段 3**：智慧 8 方位拉線（點擊折點＋`Space`/`Tab` 翻轉＋純線路道岔分岔＋拖曳塗畫）與局部修改（移點、移段、插點、單段樣式覆寫、橡皮擦）。
- [ ] **階段 4**：線上自動吸附放站、沿線滑動、移線帶動車站與「站間線路刪除工具（`X`）」。
- [ ] **階段 5**：車站合併工具（雙連／多連站）與轉乘框工具。
- [ ] **階段 6**：站名顯示系統（自動避讓、8 方位、橫／直／斜排、雙語徽章、文字描邊）與風格預設集。
- [ ] **階段 7**：JSON 存讀檔、內建示範範本、SVG／高解析 PNG 匯出與清理臨時計畫檔。

## 4. 活躍文件導航
- [PLAN_RAILPAINTER_V1.md](./PLAN_RAILPAINTER_V1.md) — RailPainter V1 完整技術規格與分階段開發計畫（臨時文件）
