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
- `src/utils/widgetGeometry.ts`：自動圖例（自動拆解共線統計原線、絕不列出共線模板）、線網標題框與指北針之確定性純 SVG 排版量測與四角（↖↗↙↘）貼齊解算引擎。
- `src/utils/annotationGeometry.ts`：4 款地理浮水印與自由文字預設（河川水名／行政區浮水印／地標註解／膠囊標註框）、8 方位旋轉循環、多行雙語外接框量測與平移純函式。
- `src/utils/pathMutations.ts`：拉線提交（防單線誤併入共線）、共線模板拉線提交與三線縮兩線／單線匯入智慧承接對齊、頂點移動（連動道岔／車站）、整段直線平移、中點插點與橡皮擦拆分（完整保留共線與自由寬度屬性）。
- `src/utils/stationGeometry.ts`：單線與寬共線放站磁吸、共線經過路線拆解去重（尊重停靠軌道過站不停）、共線圓點／無圓點膠囊垂直切線旋轉幾何解算（`resolveCompositeStationLayout`）、各路線獨立編號／自訂排序／多線遞增、智慧站名方位、「站間刪線 (`X`)」與「站間切段轉共線 (`C`)」切割引擎。
- `src/utils/groupGeometry.ts`：合併車站（直線平滑膠囊＋非直線純向量雙層聯集外框）、轉乘框外接框／MST 通道管與資料異動純函式引擎。
- `src/utils/projectStorage.ts`：`localStorage` 自動暫存（`railpainter_autosave_v1`）、空白專案工廠、`.json` 專案檔結構驗證／正規化（100% 向下相容 V1～V3 全部欄位含共線模板與單線自由寬度）與下載讀取工具。
- `src/utils/exportMap.ts`：10 層正式內容世界座標邊界計算（含寬共線半寬保護、底圖、雙層文字與版面元件）、深淺畫布自適應網格匯出、獨立無損 `.svg` 向量文件組裝與離屏 Canvas 1x～4x 高解析／透明底 `.png` 匯出引擎。
- `src/data/presets.ts`：北捷／東京／鐵路色票、雙色鐵路預設組、4 套地圖風格預設集定義與示範線網（5 條雙語路線、8 段路徑、12 座雙語圖示車站、1 組雙連合併站與 1 組轉乘框）。
- `src/store/useEditorStore.tsx`：狀態引擎（80 步 Undo/Redo、600ms 防抖自動暫存與離頁補存、獨立介面深色模式 `uiTheme`、共線調適專屬子頁與共線模板庫連動／脫鉤／翻轉／單段對齊覆寫／模板拉線／單線自由寬度／共線多線自動編號與刪線降級保護，以及全元素 CRUD 與風格預設集切換）。
- `src/components/BackdropLayer.tsx`：第 1.5 層純向量地理底圖 SVG 渲染器（8 方位圓角河流帶與岸線、閉合圓角多邊形、畫布底色島嶼挖空與底圖鎖定防誤觸穿透）。
- `src/components/AnnotationsLayer.tsx`：雙層純向量地理浮水印與自由文字 SVG 渲染器（`#layer-annotations-bg` 水域上・路線下、`#layer-annotations-fg` 路線與車站上，支援多行、雙語、字距、旋轉、Halo 與膠囊底框）。
- `src/components/LinesLayer.tsx`：單線與多軌組合共線混排 SVG 渲染器（支援單線自由寬度、多軌同心共線渲染與四種線型覆寫、深淺畫布自適應空心雙線／虛線／雙色鐵路、過橋描邊、純切段局部覆寫與多軌立體交叉縫隙／平交反轉補丁）。
- `src/components/StationsLayer.tsx`：8 種 `1×1` 車站、共線車站（預設圓點膠囊／無圓點膠囊／單點切換，垂直切線含 ±45° 自動旋轉與各停靠軌道線色圓點）與雙連／多連合併車站純向量渲染元件（含深淺畫布高對比自動適配）。
- `src/components/TransferFramesLayer.tsx`：轉乘框多層 SVG 渲染器（底色區 `bg`、啞鈴通道管／虛線連接 `connectors`、實虛線外框與深底自動提亮適配 `fg`）。
- `src/components/LabelsLayer.tsx`：獨立第 6 層專業站名引擎（橫排／逐字 `<tspan>` 直排／±45° 斜排、主副雙語、WCAG 路線編號徽章自動拆解共線與過站不停過濾、共線膠囊旋轉外接框精準避讓、4 款純向量附屬圖示、文字 Halo、深底高對比字色與全域覆寫）。
- `src/components/WidgetsLayer.tsx`：第 7 層純向量世界座標版面元件 SVG 渲染器（自動圖例拆解共線原線、線網標題框、指北針，支援深淺畫布自動高對比卡片配色，無 foreignObject 與 CSS filter）。
- `src/components/MapCanvas.tsx`：無限縮放平移 SVG 畫布（整合 11 大工具互動、共線工具 `C` 站間切段預覽、共線模板多軌幽靈預覽與端點智慧對齊、放站 `S` 共線圓點膠囊即時旋轉幽靈預覽、深淺畫布自適應網格與原子 Undo）。
- `src/components/InspectorPanel.tsx`：右側 3 分頁面板＋可切換「共線調適專屬子頁」（模板庫連動／脫鉤、斷面預覽、`0.40 ~ 1.50` 格寬度、同線自組合、方向反轉與智慧貼齊；已選取路徑附單線自由寬度與共線入口；已選取共線車站附圓點／無圓點膠囊切換與停靠軌道過站不停勾選；路線圖層每張卡附「創建共線」按鈕）。
- `src/components/ExportModal.tsx` / `ShortcutsModal.tsx`：所見即所得匯出預覽與 1x～4x PNG／無損 SVG 匯出彈窗、完整 V3 11 大工具與快捷鍵指南彈窗（`?`）。
- `src/components/TopBar.tsx` / `ToolRail.tsx` / `StatusBar.tsx` / `App.tsx`：響應式頂部列（含 `V3` 標記與介面深淺模式一鍵切換鈕）、重整工具列（`V/L/C/S/O/X/E/M/T`＋「其他工具」展開選單收合 `W/A` 並保留快捷鍵）、狀態列、浮動 Toast 通知與全域快捷鍵。

## 2. 已完成功能
- **RailPainter V1 & V2 全部階段完工**：8 方位拉線與道岔、8 種車站與多線獨立編號、合併車站 (`M`)、轉乘框 (`T`)、站間刪線 (`X`)、獨立站名排版與 4 項全域開關、無站交會立體交叉 (`O`)、8 方位地理底圖 (`W`)、世界座標圖例／標題框／指北針、雙層地理浮水印與自由文字 (`A`)、4 套風格預設集、自動暫存／JSON 存讀檔與無損 SVG / 1x～4x PNG 匯出。
- **RailPainter V3 全部階段（3A～3E）完工**：
  - **階段 3A（雙軌深色模式）**：獨立介面深色模式（淺色／深色／跟隨系統，儲存於 `localStorage`）、右側畫布原色／深色（`#0F172A`）一鍵切換與全 10 層畫布／匯出深底高對比自動適配。
  - **階段 3B（共線資料模型與同心偏移幾何引擎）**：`CompositeSpec`／`CompositeTemplate` 型別與 V1～V3 向下相容存讀檔、`compositeGeometry.ts` 精準平行線與同心圓弧偏移（含內彎 Miter 回退防自交）、`LinesLayer.tsx` 多軌混排＋單線自由寬度渲染與 `crossingGeometry.ts` 多軌切縫補丁。
  - **階段 3C（工具列重整、共線調適專屬子頁與三大入口）**：工具列新增 `C` 共線工具並將 `W/A` 收合至「其他工具」、打通三大共線入口（`C` 站間切段／已選取路徑卡片＋單線自由寬度／路線卡「創建共線」）、右側共線調適專屬子頁（連動模板庫、斷面預覽、`0.40 ~ 1.50` 格寬度下限保護、同線自組合、模板拉線預覽與三線縮兩線端點智慧對齊）。
  - **階段 3D（共線車站與圖例拆解連動）**：共線車站預設採垂直切線旋轉之 **圓點膠囊（`dotted-pill`）**（支援切換 **無圓點膠囊（`clean-pill`）** 或 **退回單點（`single`）**）、支援 **停靠軌道勾選（`stoppedLaneIds`）** 實現快慢車過站不停、`S` 放站寬走廊磁吸＋旋轉膠囊即時預覽、多線編號拆解去重、旋轉外接框避讓與自動圖例拆解統計原線（絕不列出共線模板）。
  - **階段 3E（指南、V3 標記與匯出驗證收尾）**：更新 `TopBar` `V3` 標記、`ShortcutsModal` V3 11 大工具指南與 `InspectorPanel` 速查提示、強化 `exportMap.ts` 旋轉共線膠囊保底邊界與全 10 層深淺底無損 SVG／PNG 匯出檢查，並清理臨時規劃檔 `PLAN_V3.md`。

## 3. 進行中與待辦事項（Next Steps）
- RailPainter V3 已全數交付並可透過 GitHub Actions 自動部署至 GitHub Pages；後續可依使用者實務繪圖回饋規劃下一代增強功能。

## 4. 活躍文件導航
- 目前無進行中之臨時規劃檔。
