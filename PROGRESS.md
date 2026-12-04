# PROGRESS.md — RailPainter 開發進度追蹤

## 1. 目前檔案架構
- `AGENTS.md` / `PROGRESS.md`：專案最高協作規範與即時開發進度追蹤。
- `.github/workflows/deploy.yml`：GitHub Actions 自動部署至 GitHub Pages（線上網址：`https://reymnbvv-crypto.github.io/railpainter/`，每次 push `main` 自動更新）。
- `src/types/map.ts`：完整核心型別（路線與副名稱、`1.0 / 0.85 / 0.7 / 0.5` 線寬與單線自由寬度、多軌組合共線 `CompositeSpec` / `CompositeTemplate` / `CompositeLane` / 對齊基準、路徑與道岔交會、單段覆寫、立體交叉覆寫 `CrossingOverride`、8 方位地理底圖 `BackdropShape`、世界座標版面元件 `MapWidgetsConfig`、雙層地理浮水印與自由文字 `TextAnnotation`、車站含共線膠囊模式與停靠軌道、合併站群、轉乘框、站名標籤與全域視覺開關）。
- `src/utils/grid.ts`：常數 `GRID_UNIT = 32`、網格座標轉換、`1.0 / 0.5` 吸附、縮放限制、ID 工具與畫布明暗自動高對比色盤 `getCanvasPalette`。
- `src/utils/octilinear.ts`：8 方位智慧導引、折線共線簡化、同線端點延伸／道岔交會偵測與線段命中測試。
- `src/utils/pathGeometry.ts`：8 方位真實圓弧轉角、精準直線／圓弧圖元編譯（`PathPrimitive`）、純線路平滑道岔、對稱 Y 分岔端點收齊、單段局部覆寫純切段與弧長透明縫隙切段引擎。
- `src/utils/compositeGeometry.ts`：多軌組合共線純向量同心偏移幾何引擎（子軌寬度 `0.40 ~ 1.50` 格保護、單線自由寬度 `0.35 ~ 1.80` 格、精準平行線與同心圓弧偏移、內彎自動 Miter 回退防自交、垂直法線對齊之立體交叉切縫與三線縮兩線端點智慧承接對齊算法）。
- `src/utils/crossingGeometry.ts`：無站交會立體交叉自動偵測（支援單線與多軌共線視寬／組成線同端點排除、圓角弧交點、多線聚類與車站排除）、純向量透明弧長斷開縫隙、深淺底適配高架橋翼線與多軌平交反轉覆繪計畫引擎。
- `src/utils/backdropGeometry.ts`：5 款地理底圖風格預設（淡藍水域／深藍外海／公園綠地／園區機場／畫布底色島嶼挖空）、8 方位多邊形自動閉合簡化與頂點／中點／平移異動純函式。
- `src/utils/widgetGeometry.ts`：自動圖例、線網標題框與指北針之確定性純 SVG 排版尺寸量測、預設組態工廠、線網主內容邊界計算與四角（↖↗↙↘）一鍵貼齊座標解算引擎。
- `src/utils/annotationGeometry.ts`：4 款地理浮水印與自由文字預設（河川水名／行政區浮水印／地標註解／膠囊標註框）、8 方位旋轉循環、多行雙語外接框量測與平移純函式。
- `src/utils/pathMutations.ts`：拉線提交（防單線誤併入共線）、共線模板拉線提交與三線縮兩線／單線匯入智慧承接對齊、頂點移動（連動道岔／車站）、整段直線平移、中點插點與橡皮擦拆分（完整保留共線與自由寬度屬性）。
- `src/utils/stationGeometry.ts`：車站線上磁吸、經過路線偵測、各路線獨立編號解析／自訂排序／多線自動遞增、智慧站名方位、「站間線路刪除 (`X`)」與「站間切段轉共線 (`C`)」弧長區間切割引擎。
- `src/utils/groupGeometry.ts`：合併車站（直線平滑膠囊＋非直線純向量雙層聯集外框）、轉乘框外接框／MST 通道管與資料異動純函式引擎。
- `src/utils/projectStorage.ts`：`localStorage` 自動暫存（`railpainter_autosave_v1`）、空白專案工廠、`.json` 專案檔結構驗證／正規化（100% 向下相容 V1～V3 全部欄位含共線模板與單線自由寬度）與下載讀取工具。
- `src/utils/exportMap.ts`：10 層正式內容世界座標邊界計算（含寬共線半寬保護、底圖、雙層文字與版面元件）、深淺畫布自適應網格匯出、獨立無損 `.svg` 向量文件組裝與離屏 Canvas 1x～4x 高解析／透明底 `.png` 匯出引擎。
- `src/data/presets.ts`：北捷／東京／鐵路色票、雙色鐵路預設組、4 套地圖風格預設集定義與示範線網（5 條雙語路線、8 段路徑、12 座雙語圖示車站、1 組雙連合併站與 1 組轉乘框）。
- `src/store/useEditorStore.tsx`：狀態引擎（80 步 Undo/Redo、600ms 防抖自動暫存與離頁補存、獨立介面深色模式 `uiTheme`、共線調適專屬子頁與共線模板庫連動／脫鉤／翻轉／單段對齊覆寫／模板拉線／單線自由寬度／刪線降級保護，以及全元素 CRUD 與風格預設集切換）。
- `src/components/BackdropLayer.tsx`：第 1.5 層純向量地理底圖 SVG 渲染器（8 方位圓角河流帶與岸線、閉合圓角多邊形、畫布底色島嶼挖空與底圖鎖定防誤觸穿透）。
- `src/components/AnnotationsLayer.tsx`：雙層純向量地理浮水印與自由文字 SVG 渲染器（`#layer-annotations-bg` 水域上・路線下、`#layer-annotations-fg` 路線與車站上，支援多行、雙語、字距、旋轉、Halo 與膠囊底框）。
- `src/components/LinesLayer.tsx`：單線與多軌組合共線混排 SVG 渲染器（支援單線自由寬度、多軌同心共線渲染與四種線型覆寫、深淺畫布自適應空心雙線／虛線／雙色鐵路、過橋描邊、純切段局部覆寫與多軌立體交叉縫隙／平交反轉補丁）。
- `src/components/StationsLayer.tsx`：8 種 `1×1` 車站與雙連／多連合併車站純向量渲染元件（含深色畫布高對比自動適配）。
- `src/components/TransferFramesLayer.tsx`：轉乘框多層 SVG 渲染器（底色區 `bg`、啞鈴通道管／虛線連接 `connectors`、實虛線外框與深底自動提亮適配 `fg`）。
- `src/components/LabelsLayer.tsx`：獨立第 6 層專業站名引擎（橫排／逐字 `<tspan>` 直排／±45° 斜排、主副雙語、WCAG 路線編號徽章、4 款純向量附屬圖示、文字 Halo、深色畫布自動反轉高對比字色、畫布拖曳與 4 項車站視覺全域覆寫）。
- `src/components/WidgetsLayer.tsx`：第 7 層純向量世界座標版面元件 SVG 渲染器（自動圖例、線網標題框、指北針，支援深淺畫布自動高對比卡片配色，無 foreignObject 與 CSS filter）。
- `src/components/MapCanvas.tsx`：無限縮放平移 SVG 畫布（整合 11 大工具互動、共線工具 `C` 站間切段紫色高亮預覽、共線模板即時多軌同心幽靈預覽與端點智慧承接對齊、深淺畫布自適應網格、網格吸附拖曳與原子 Undo）。
- `src/components/InspectorPanel.tsx`：右側 3 分頁面板＋可切換之「共線調適專屬子頁」（附 `← 返回`、共線模板庫連動／脫鉤、視覺斷面預覽、單軌 `0.40 ~ 1.50` 格寬度與同線自組合、方向反轉／軌間細縫／四向對齊與一鍵智慧貼齊；已選取路徑卡片附單線自由寬度與共線入口；路線圖層每張卡附「創建共線」按鈕）。
- `src/components/ExportModal.tsx` / `ShortcutsModal.tsx`：所見即所得匯出預覽與 1x～4x PNG／無損 SVG 匯出彈窗、完整工具與快捷鍵指南彈窗（`?`）。
- `src/components/TopBar.tsx` / `ToolRail.tsx` / `StatusBar.tsx` / `App.tsx`：響應式頂部列（含介面深淺模式一鍵切換鈕）、重整工具列（`V/L/C/S/O/X/E/M/T`＋「其他工具」展開選單收合 `W/A` 並保留快捷鍵）、狀態列、浮動 Toast 通知與全域快捷鍵。

## 2. 已完成功能
- **RailPainter V1 & V2 全部階段完工**：8 方位拉線與道岔、8 種車站與多線獨立編號、合併車站 (`M`)、轉乘框 (`T`)、站間刪線 (`X`)、獨立站名排版與 4 項全域開關、無站交會立體交叉 (`O`)、8 方位地理底圖 (`W`)、世界座標圖例／標題框／指北針、雙層地理浮水印與自由文字 (`A`)、4 套風格預設集、自動暫存／JSON 存讀檔與無損 SVG / 1x～4x PNG 匯出。
- **RailPainter V3 階段 3A（雙軌深色模式）完工**：獨立介面深色模式（`淺色 / 深色 / 跟隨系統`）、右側畫布原色／深色快捷切換與全畫布／匯出深底高對比自動適配。
- **RailPainter V3 階段 3B（共線資料模型與精準多軌同心偏移引擎）完工**：`CompositeSpec`／`CompositeTemplate` 型別與 V1～V3 向下相容存讀檔、`compositeGeometry.ts` 同心圓弧偏移與內彎 Miter 回退、`LinesLayer.tsx` 多軌混排＋單線自由寬度渲染與 `crossingGeometry.ts` 多軌切縫補丁。
- **RailPainter V3 階段 3C（工具列重整、共線調適專屬子頁與三大入口）完工**：
  - 左側 `ToolRail` 新增共線工具 (`C`) 並將水域區塊 (`W`) 與浮水印文字 (`A`) 收合至「其他工具」展開浮動選單（完整保留 `W` / `A` 快捷鍵）。
  - 完整打通三大共線入口：畫布 `C` 工具點路線自動切分兩站間區段（`applySplitStationSpan`）並展開調適、右側「已選取路徑」卡片附「共線調適」鍵與單線自由寬度調整、路線清單每張卡附「創建共線」按鈕。
  - 右側「共線調適專屬子頁」（附 `← 返回` 不遮畫布）：獨立共線模板庫（不進主清單與圖例、修改即時連動全圖、單段修改自動脫鉤並可一鍵恢復或存為模板）、視覺斷面預覽、子軌排序／線型覆寫／`0.40 ~ 1.50` 格寬度下限保護與同線自組合、模板多軌拉線即時幽靈預覽，以及三線縮兩線端點智慧承接對齊。

## 3. 進行中與待辦事項（Next Steps）
- **階段 3D**：共線車站（預設圓點膠囊／無圓點膠囊切換、停靠軌道過站不停、多線徽章與圖例拆解）。
- **階段 3E**：快捷鍵指南與版本標記更新、淺底／深底與共線全功能匯出驗證、清理 `PLAN_V3.md`。

## 4. 活躍文件導航
- [`PLAN_V3.md`](./PLAN_V3.md)：RailPainter V3（深色體驗與精準多軌組合共線系統）分階段開發計畫。
