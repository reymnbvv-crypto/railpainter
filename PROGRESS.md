# PROGRESS.md — RailPainter 開發進度追蹤

## 1. 目前檔案架構
- `AGENTS.md` / `PROGRESS.md`：專案最高協作規範與即時開發進度追蹤。
- `.github/workflows/deploy.yml`：GitHub Actions 自動部署至 GitHub Pages（線上網址：`https://reymnbvv-crypto.github.io/railpainter/`，每次 push `main` 自動更新）。
- `src/types/map.ts`：完整核心型別（路線與副名稱、`1.0 / 0.85 / 0.7 / 0.5` 線寬、路徑與道岔交會、單段覆寫、立體交叉覆寫 `CrossingOverride`、8 方位地理底圖 `BackdropShape`、世界座標版面元件 `MapWidgetsConfig`、車站、合併站群 `StationGroup`、轉乘框 `TransferFrame`、站名標籤、全域視覺三段式覆寫 `GlobalTriState` 與底圖鎖定開關）。
- `src/utils/grid.ts`：常數 `GRID_UNIT = 32`、網格座標轉換、`1.0 / 0.5` 吸附、縮放限制與 ID 工具。
- `src/utils/octilinear.ts`：8 方位智慧導引、折線共線簡化、同線端點延伸／道岔交會偵測與線段命中測試。
- `src/utils/pathGeometry.ts`：8 方位真實圓弧轉角、精準直線／圓弧圖元編譯（`PathPrimitive`）、純線路平滑道岔、對稱 Y 分岔端點收齊、單段局部覆寫純切段與弧長透明縫隙切段引擎。
- `src/utils/crossingGeometry.ts`：無站交會立體交叉自動偵測（含圓角弧交點、多線聚類與車站自動排除）、純向量透明弧長斷開縫隙、高架橋翼線與平交反轉覆繪計畫引擎。
- `src/utils/backdropGeometry.ts`：5 款地理底圖風格預設（淡藍水域／深藍外海／公園綠地／園區機場／畫布底色島嶼挖空）、8 方位多邊形自動閉合簡化與頂點／中點／平移異動純函式。
- `src/utils/widgetGeometry.ts`：自動圖例、線網標題框與指北針之確定性純 SVG 排版尺寸量測、預設組態工廠、線網主內容邊界計算與四角（↖↗↙↘）一鍵貼齊座標解算引擎。
- `src/utils/pathMutations.ts`：拉線提交、頂點移動（連動道岔／車站）、整段直線平移、中點插點與橡皮擦拆分純函式。
- `src/utils/stationGeometry.ts`：車站線上磁吸、經過路線偵測、各路線獨立編號解析／自訂排序／多線自動遞增、智慧站名方位與「站間線路刪除 (`X`)」弧長區間切割引擎。
- `src/utils/groupGeometry.ts`：合併車站（直線平滑膠囊＋非直線純向量雙層聯集外框）、轉乘框外接框／MST 通道管與資料異動純函式引擎。
- `src/utils/projectStorage.ts`：`localStorage` 自動暫存（`railpainter_autosave_v1`）、空白專案工廠、`.json` 專案檔結構驗證／正規化（完整向下相容 V1 與 V2A～2D 新欄位）與下載讀取工具。
- `src/utils/exportMap.ts`：正式圖層世界座標邊界計算（含 `#layer-backdrop` 河道緩衝與 `#layer-widgets` 版面元件層）、獨立無損 `.svg` 向量文件組裝與離屏 Canvas 1x～4x 高解析／透明底 `.png` 匯出引擎。
- `src/data/presets.ts`：北捷／東京／鐵路色票、雙色鐵路預設組、4 套地圖風格預設集定義與示範線網（5 條雙語路線、8 段路徑、12 座雙語圖示車站、1 組雙連合併站與 1 組轉乘框）。
- `src/store/useEditorStore.tsx`：狀態引擎（80 步 Undo/Redo、600ms 防抖自動暫存與離頁補存、路線／路徑／車站／站群／轉乘框／立體交叉／地理底圖／版面元件完整 CRUD、四角貼齊與風格預設集切換）。
- `src/components/BackdropLayer.tsx`：第 1.5 層純向量地理底圖 SVG 渲染器（8 方位圓角河流帶與岸線、閉合圓角多邊形、畫布底色島嶼挖空、不透明度隔離合成與底圖鎖定防誤觸穿透）。
- `src/components/LinesLayer.tsx`：同路線分層合繪 SVG 渲染器（`1 / 0.85 / 0.7 / 0.5` 線寬、雙色鐵路、空心／虛線、過橋描邊、純切段局部覆寫與立體交叉透明縫隙／高架橋翼線／平交反轉補丁）。
- `src/components/StationsLayer.tsx`：8 種 `1×1` 車站（含純中性黑白雙環轉乘、去線色點白底黑框、北捷單格多線分割編號方格）與雙連／多連合併車站純向量渲染元件。
- `src/components/TransferFramesLayer.tsx`：轉乘框多層 SVG 渲染器（底色區 `bg`、啞鈴通道管／虛線連接 `connectors`、實虛線外框與選取高亮 `fg`）。
- `src/components/LabelsLayer.tsx`：獨立第 6 層專業站名引擎（橫排／逐字 `<tspan>` 直排／±45° 斜排、主副雙語、WCAG 路線編號徽章、4 款純向量附屬圖示、文字 Halo、畫布拖曳與 4 項車站視覺全域覆寫）。
- `src/components/WidgetsLayer.tsx`：第 7 層純向量世界座標版面元件 SVG 渲染器（自動圖例、線網標題框、指北針，無 foreignObject 與 CSS filter，完整相容無損匯出）。
- `src/components/MapCanvas.tsx`：無限縮放平移 SVG 畫布（整合拉線、地理底圖 `W`、版面元件拖曳與選取、局部修改、磁吸放站、立體交叉 `O`、合併 `M`、轉乘框 `T`、框選、橡皮擦與站間刪線 `X`）。
- `src/components/InspectorPanel.tsx`：右側 3 分頁面板（`路線與元素`｜`底圖與圖例`｜`畫布與全局`，整合版面元件開關／四角貼齊與屬性編輯、地理底圖筆刷與鎖定、立體交叉、單站／站群／轉乘框／路徑、路線與副名稱 CRUD、風格預設集與全域站名視覺開關）。
- `src/components/ExportModal.tsx` / `ShortcutsModal.tsx`：所見即所得匯出預覽與 1x～4x PNG／無損 SVG 匯出彈窗、完整工具與快捷鍵指南彈窗（`?`）。
- `src/components/TopBar.tsx` / `ToolRail.tsx` / `StatusBar.tsx` / `App.tsx`：響應式頂部列、9 工具列（含 `O` 立體交叉與 `W` 水域底圖）、狀態列、浮動 Toast 通知與全域快捷鍵。

## 2. 已完成功能
- **RailPainter V1 全部 7 階段＋多線編號與中性轉乘升級**：完整 8 方位拉線與道岔、8 種車站（含黑白雙環轉乘與單格多線分割編號方格）、各線獨立編號與排序、合併車站 (`M`)、轉乘框 (`T`)、站間刪線 (`X`)、獨立第 6 層站名排版、4 套風格預設集、自動暫存／JSON 存讀檔與無損 SVG / 1x～4x PNG 匯出。
- **Phase 2A（基礎升級與全域控制）完成**：`0.5` 標準線寬（`1.0 / 0.85 / 0.7 / 0.5`）、路線英文副名稱 `subName`、4 項車站視覺全域開關（`顯示站名` 總開關＋徽章／粗體／Halo 三段式非破壞性覆寫）、跨水域單段覆寫純切段重構與右側 3 分頁架構。
- **Phase 2B（無站交會立體交叉高低工具 `O`）完成**：自動偵測無車站交會點（含圓角弧與多線聚類、置站自動消失）、純向量弧長透明斷開縫隙 (`gap`)／高架橋翼線 (`wings`)／平交融合 (`flat`)，支援畫布一鍵反轉高低與右側多線排序。
- **Phase 2C（8 方位水域、河流與地理區塊底圖 `W`）完成**：8 方位圓角河流帶與閉合多邊形、5 款地理預設（含畫布底色島嶼挖空）、底圖 `zIndex` 層級排序、完整頂點／中點／平移編輯與防誤觸「鎖定底圖」開關。
- **Phase 2D（世界座標自動圖例、線網標題框與指北針）完成**：
  - 三大版面元件皆可獨立開關、於畫布 `V` 模式自由拖曳並吸附網格（支援單步原子 Undo、`E` 橡皮擦與 `Delete` 隱藏），且內建「**↖ 左上／↗ 右上／↙ 左下／↘ 右下**」四角一鍵貼齊目前線網邊界（自動預留 1.5 格安全間距不遮擋路線）。
  - **自動圖例**自動同步可見路線順序與真實線型（純色／雙色鐵路／空心雙線／虛線），支援 1～3 欄與橫排切換、**等寬 vs. 真實線寬比例**切換、雙語副名、路線代號徽章、3 種卡片風格與純向量車站／轉乘／立體交叉符號說明區（Symbol Key）。
  - **線網標題框**支援主副標題、版本備註、一鍵同步專案名與 3 種卡片風格；**指北針**支援 3 款向量造型、`-180°~180°` 旋轉與底盤開關；`#layer-widgets` 完整納入無損 `.svg` 與 1x～4x `.png` 匯出。

## 3. 進行中與待辦事項（V2 規劃）
- [ ] **Phase 2E — 地理浮水印與自由文字標註（工具 `A`）**：底層地理浮水印（水域上・路線下）與頂層註解（路線上）、8 方位旋轉貼合河道。

## 4. 活躍文件導航
- [`PLAN_V2.md`](PLAN_V2.md)：RailPainter 第二階段（V2）分階段設計規格與進度檢核檔（臨時文件，V2E 完成後移除）。
