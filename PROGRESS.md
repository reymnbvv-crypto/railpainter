# PROGRESS.md — RailPainter 開發進度追蹤

## 1. 目前檔案架構
- `AGENTS.md` / `PROGRESS.md` / `PLAN_RAILPAINTER_V1.md`：協作規範、進度追蹤與 V1 臨時計畫書。
- `.github/workflows/deploy.yml`：GitHub Actions 自動部署至 GitHub Pages（`https://reymnbvv-crypto.github.io/railpainter/`）。
- `src/types/map.ts`：完整資料型別（路線、折線路徑、道岔交會、單段覆寫、車站、合併站群、轉乘框、站名與選取狀態）。
- `src/utils/grid.ts`：網格座標轉換、`1.0 / 0.5` 吸附、縮放限制與 ID 工具。
- `src/utils/octilinear.ts`：8 方位智慧導引、折線共線簡化、同線端點延伸／道岔交會偵測與線段命中測試。
- `src/utils/pathGeometry.ts`：8 方位圓弧轉角、純線路平滑道岔、對稱 Y 分岔收齊與預覽／單段 SVG 路徑編譯。
- `src/utils/pathMutations.ts`：拉線提交、頂點移動（連動道岔／車站）、整段直線平移、中點插點與橡皮擦拆分純函式。
- `src/data/presets.ts`：軌道色票、雙色鐵路預設組與示範線網資料。
- `src/store/useEditorStore.tsx`：狀態引擎（80 步 Undo/Redo、單步原子拖曳快照、路線 CRUD、路徑拉線與局部修改動作）。
- `src/components/LinesLayer.tsx`：多樣式同路線分層合繪 SVG 渲染器（含單色加倍之雙色鐵路、單段覆寫渲染與互動點擊）。
- `src/components/MapCanvas.tsx`：無限縮放平移 SVG 畫布（智慧雙模式拉線、道岔感應、頂點／中點／整段局部編輯、橡皮擦）。
- `src/components/InspectorPanel.tsx`：右側面板（已選取路徑／道岔方向／單段覆寫卡片、路線圖層 CRUD、樣式編輯器與畫布設定）。
- `src/components/TopBar.tsx` / `ToolRail.tsx` / `StatusBar.tsx` / `App.tsx`：工作列、工具列、狀態列與全域快捷鍵。

## 2. 已完成功能
- **階段 1（專案建置與基礎畫布）**：Vite + React + TS、GitHub Pages 自動部署、無限縮放平移畫布、可開關參考網格（`G`）與 `1.0` / `Alt 0.5` 吸附。
- **階段 2（路線管理與多樣式向量渲染）**：路線 CRUD／排序／色票、`1 / 0.85 / 0.7` 寬度、純色／雙色鐵路／空心雙線／虛線、過橋描邊與道岔圓角。
- **階段 3（智慧拉線與局部修改）**已完成並通過建置驗證：
  - 依需求將雙色鐵路單色區間加倍拉長（1 格為單色區間，滑桿支援 `0.3 ~ 2.5`）。
  - 實作雙模式 8 方位拉線（點擊折點＋`Tab`/`F` 翻轉折彎＋首尾閉合環線＋端點延伸＋同線純線路道岔分岔；按住拖曳自動簡化塗畫）。
  - 實作選取局部修改：頂點拖曳／雙擊刪除、菱形中點拖曳單步原子插點、按住直線段整段平移（連動道岔與車站）、單段樣式／寬度覆寫、道岔方向切換與線段橡皮擦。

## 3. 進行中與待辦事項（Next Steps）
- [ ] **階段 4（進行中）**：線上自動吸附放站、多樣式 `1×1` 車站渲染、車站沿線滑動、移線帶動車站與「站間線路刪除工具（`X`）」。
- [ ] **階段 5**：車站合併工具（雙連／多連站）與轉乘框工具。
- [ ] **階段 6**：站名顯示系統（自動避讓、8 方位、橫／直／斜排、雙語徽章、文字描邊）與風格預設集。
- [ ] **階段 7**：JSON 存讀檔、內建示範範本、SVG／高解析 PNG 匯出與清理臨時計畫檔。

## 4. 活躍文件導航
- [PLAN_RAILPAINTER_V1.md](./PLAN_RAILPAINTER_V1.md) — RailPainter V1 完整技術規格與分階段開發計畫（臨時文件）
