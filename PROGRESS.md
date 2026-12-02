# PROGRESS.md — RailPainter 開發進度追蹤

## 1. 目前檔案架構
- `AGENTS.md` / `PROGRESS.md` / `PLAN_RAILPAINTER_V1.md`：協作規範、進度追蹤與 V1 臨時計畫書。
- `.github/workflows/deploy.yml`：GitHub Actions 自動部署至 GitHub Pages（`https://reymnbvv-crypto.github.io/railpainter/`）。
- `src/types/map.ts`：完整資料型別（路線、折線路徑、道岔交會、單段覆寫、車站、合併站群、轉乘框、站名與選取狀態）。
- `src/utils/grid.ts`：網格座標轉換、`1.0 / 0.5` 吸附、縮放限制與 ID 工具。
- `src/utils/octilinear.ts`：8 方位智慧導引、折線共線簡化、同線端點延伸／道岔交會偵測與線段命中測試。
- `src/utils/pathGeometry.ts`：8 方位圓弧轉角、純線路平滑道岔、對稱 Y 分岔收齊與預覽／單段 SVG 路徑編譯。
- `src/utils/pathMutations.ts`：拉線提交、頂點移動（連動道岔／車站）、整段直線平移、中點插點與橡皮擦拆分純函式。
- `src/utils/stationGeometry.ts`：車站線上磁吸、經過路線偵測、智慧站名方位、編號自動遞增與「站間線路刪除 (`X`)」弧長區間搜尋／切割引擎。
- `src/data/presets.ts`：軌道色票、雙色鐵路預設組與示範線網（含 10 座多樣式示範車站）。
- `src/store/useEditorStore.tsx`：狀態引擎（80 步 Undo/Redo、原子拖曳快照、路線／路徑／車站 CRUD 與站間刪線動作）。
- `src/components/LinesLayer.tsx`：多樣式同路線分層合繪 SVG 渲染器（雙色鐵路單色加倍、單段覆寫、過橋描邊與道岔融合）。
- `src/components/StationsLayer.tsx`：7 種 `1×1` 車站樣式渲染元件（自動識別多線共點轉乘並呈現基礎 Halo 站名）。
- `src/components/MapCanvas.tsx`：無限縮放平移 SVG 畫布（智慧雙模式拉線、局部修改、磁吸放站、沿線滑動、橡皮擦與站間刪線工具 `X`）。
- `src/components/InspectorPanel.tsx`：右側面板（車站編輯卡片、放站筆刷樣式、選中路徑／道岔／單段覆寫卡片、路線圖層與畫布設定）。
- `src/components/TopBar.tsx` / `ToolRail.tsx` / `StatusBar.tsx` / `App.tsx`：工作列、工具列、狀態列與全域快捷鍵。

## 2. 已完成功能
- **階段 1（專案建置與基礎畫布）**：Vite + React + TS、GitHub Pages 自動部署、無限縮放平移畫布、可開關參考網格（`G`）與 `1.0` / `Alt 0.5` 吸附。
- **階段 2（路線管理與多樣式向量渲染）**：路線 CRUD／排序／色票、`1 / 0.85 / 0.7` 寬度、純色／雙色鐵路／空心雙線／虛線、過橋描邊與道岔圓角。
- **階段 3（智慧拉線與局部修改）**：雙色鐵路單色長度加倍（1 格）、雙模式 8 方位拉線（`Tab`/`F` 翻轉、端點延伸、閉合環線、純線路平滑道岔）、頂點／中點／整段平移局部編輯、單段覆寫、道岔方向切換與橡皮擦。
- **階段 4（車站系統與站間線路刪除工具）**已完成並通過建置驗證：
  - 線上自動磁吸放站（不切斷底層路線、自動偵測經過路線與共點轉乘、自動避讓站名方向、支援 7 種 `1×1` 車站樣式與站點角色）。
  - 拖曳車站自動沿線磁吸滑動（按住 `Shift` 可自由脫離路線）、平移直線段自動帶動線上車站。
  - **「刪除兩站間線路工具（`X`）」**：懸停自動沿路徑搜尋前後最近車站／純線路分岔點／端點並以紅色高亮預覽，點擊精準切除該站間區間並保留兩端車站與剩餘路徑。

## 3. 進行中與待辦事項（Next Steps）
- [ ] **階段 5**：車站合併工具（雙連／多連站直線膠囊＋L/T 非直線聯集外框）與轉乘框工具（實線／虛線／底色／連接通道）。
- [ ] **階段 6**：站名顯示系統（直排／±45° 斜排、主副雙語、路線編號徽章、附屬圖示、畫布拖曳微調）與風格預設集。
- [ ] **階段 7**：JSON 存讀檔、SVG／高解析 PNG 匯出、效能打磨與清理臨時計畫檔。

## 4. 活躍文件導航
- [PLAN_RAILPAINTER_V1.md](./PLAN_RAILPAINTER_V1.md) — RailPainter V1 完整技術規格與分階段開發計畫（臨時文件）
