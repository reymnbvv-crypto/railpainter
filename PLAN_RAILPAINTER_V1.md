> 【臨時文件】本檔案僅供當前階段開發參考，任務完成後必須立即刪除。

# RailPainter V1 開發規劃書（完整接手規格版）

> **給接手開發的 AI Agent**：階段 1～4 已完整實作、通過建置驗證並部署至 GitHub Pages（`https://reymnbvv-crypto.github.io/railpainter/`）。請先閱讀本文件第 2 節（已定案不可破壞之規則）與第 6～8 節（階段 5、6、7 逐項詳細實作藍圖），依階段逐步實作，每完成一個階段即執行 `npm run build` 驗證、更新 `PROGRESS.md` 並 commit + push 至 `main`。

---

## 1. 專案願景與技術選型

打造一款能繪製出「現實公共軌道交通線網圖」質感（如台北捷運、東京鐵道／JR、港鐵、經典地鐵等）的網頁向量繪圖工具。

- **前端架構**：Vite 6 + React 19 + TypeScript 5 + 原生 CSS 設計系統（無 Tailwind）+ `lucide-react` 圖示
- **繪圖引擎**：SVG 向量渲染（無限縮放不失真、精準圓弧轉角、同路線分層合繪道岔融合、清晰文字排版與無損匯出）
- **部署方式**：純靜態建置（`vite.config.ts` 採 `base: './'`），透過 `.github/workflows/deploy.yml` 於每次推送 `main` 時自動部署至 GitHub Pages
- **語言規範**：全介面文字與程式碼註解一律使用繁體中文（台灣用語）

---

## 2. 已定案之網格、幾何與視覺規則（嚴禁破壞）

- **座標單位**：邏輯座標以網格格數計，固定常數 `GRID_UNIT = 32`（`src/utils/grid.ts`）。
- **網格參考線開關**：工具列、右下角快捷鈕與快捷鍵 `G` 可隨時開關參考線顯示，並支援切換「格線／圓點／隱藏」模式，不影響底層吸附邏輯。
- **吸附模式**：
  - 預設整格吸附（`1.0`），工具列可切換半格吸附（`0.5`）。
  - 操作中**按住 `Alt` 鍵**可暫時反向切換整格 ↔ 半格，並在畫布上浮現琥珀色半格輔助點（用於 45° 斜線寬度 `1.0` 並排或奇偶置中）。
- **元素比例（方案 A：以 1 格網格寬度為基準 `1.0`）**：
  - **普通單站**：基礎尺寸為 `1×1`（`32px` 基準）。
  - **線路寬度**：`1.0`（相鄰 1 格平行線無縫緊貼共線）、`0.85`（細微留縫／次幹線）、`0.7`（輕軌／支線，於相鄰 45° 斜線垂直距 $\frac{1}{\sqrt{2}} \approx 0.707$ 格下剛好無縫貼齊）。
- **雙色相間鐵路區間長度（使用者特別調整）**：
  - 單一色塊長度預設為 **`1.0 × stripeLength × GRID_UNIT`**（已較初版拉長 2 倍，即預設 1 格為單色區間；右側滑桿範圍 `0.3 ~ 2.5`），切勿縮短回半格。
- **8 方位走線、圓弧轉角與純線路平滑道岔（Track Junction）**：
  - 嚴格遵循水平、垂直、±45° 八方位；轉角以真實圓弧 `A` 計算，維持平行共線同心弧度。
  - 支援無需車站即可在既有同色線段任意格點建立**純線路平滑道岔分岔**（如北捷橘線分岔、對稱 Y 字分岔），並採「同路線分層合繪」（先統一繪外框、再統一疊內層）確保空心雙線與雙色鐵路岔口內部無縫連通。
- **拖曳原子 Undo 模式**：
  - 畫布連續拖曳（頂點、線段、車站、以及階段 6 站名偏移微調）統一於拖曳中呼叫 `setProjectSilent`，放開滑鼠後呼叫 `pushHistorySnapshot(baseSnapshot)` 寫入單步原子 Undo。

---

## 3. 核心資料模型（已定義於 `src/types/map.ts`）

- **`RailLine`**：`id`, `name`, `code`, `color`, `secondaryColor`, `outlineColor`, `width (1|0.85|0.7)`, `style ('solid'|'striped'|'hollow'|'dashed')`, `stripeLength`, `zIndex`, `bridgeHalo`, `visible`
- **`RailPath`**：`id`, `lineId`, `points`, `closed?`, `startJunction?`, `endJunction?`, `segmentOverrides?`
- **`Station`**：`id`, `x`, `y`, `style`（7 種）, `badgeCode`, `role ('normal'|'terminus'|'express')`, `groupId: string | null`, `label: StationLabel`
- **`StationGroup`**：`id`, `stationIds`, `shapeMode ('auto-pill'|'union-outline')`, `innerStyle ('clean-white'|'show-dots'|'show-badges')`, `borderColor`, `fillColor`, `label: StationLabel`
- **`TransferFrame`**：`id`, `targetIds`（可為單站 ID 或 `StationGroup` ID）, `frameType ('box-solid'|'box-dashed'|'tinted-zone'|'connector-tube'|'connector-dashed')`, `padding`, `strokeColor`, `fillColor`, `sharedLabel`, `label?`
- **`StationLabel`**：`name`, `subName`, `showLineBadges`, `icons ('airport'|'hsr'|'rail'|'ferry')[]`, `anchor (8 方位)`, `offsetX`, `offsetY`, `orientation ('horizontal'|'vertical'|'diag-45'|'diag-neg45')`, `fontSize`, `bold`, `haloEnabled`, `haloWidth`, `visible`

---

## 4. 編輯工具與快捷鍵總表

| 工具 | 快捷鍵 | 狀態 | 核心行為 |
| --- | --- | --- | --- |
| 選取／局部編輯 | `V` | ✅ 階段 3~6 完成 | 點選／局部編輯頂點、中點插點、直線段平移（連動道岔與線上車站）、單段覆寫、車站沿線滑動（`Shift` 脫離）、`Shift` 多選與框選、站群整組移動、轉乘框選取、站名直接拖曳偏移 |
| 拉線工具 | `L` | ✅ 階段 3 完成 | 點擊 8 方位智慧導引（`Tab`/`F` 翻轉折彎、雙擊/右鍵/`Enter` 完成、`Backspace` 退點、`Esc` 取消）＋按住拖曳塗畫；自動端點延伸、閉合環線與純線路平滑道岔 |
| 放置車站 | `S` | ✅ 階段 4 完成 | 靠近既有路線（含 45° 斜線）自動磁吸線上格點，不切斷底層線路，自動偵測經過路線／共點轉乘與避讓站名方位 |
| 站間線路刪除 | `X` | ✅ 階段 4 完成 | 懸停自動沿路徑前後搜尋至最近車站／純線路分岔點／端點並紅色高亮；點擊只刪除前後兩站之間區間並完整保留兩端車站與主線 |
| 橡皮擦 | `E` | ✅ 階段 3~5 完成 | 點擊清除單線段（自動拆分）、單站（站群成員剩 `< 2` 自動拆回單站）與轉乘框（不傷內部車站） |
| 合併車站工具 | `M` | ✅ 階段 5 完成 | 點選或框選 2 個以上車站合併為雙連／多連站（直線膠囊＋非直線純向量雙層聯集），支援取消合併拆回單站 |
| 轉乘框工具 | `T` | ✅ 階段 5 完成 | 點選或框選 2 個以上車站／站群建立 5 種樣式轉乘外框或連接通道（支援共名與異名模式） |
| 畫布導覽與全域 | 滾輪／空白鍵／`G`／`Alt`／`0` | ✅ 階段 1 完成 | 游標中心縮放、空白鍵/中鍵/右鍵平移、`G` 開關參考網格、`Alt` 暫時半格吸附、`0` 回原點、`Ctrl+Z/Y` 復原重做、`Delete` 刪除選取 |

---

## 5. SVG 七層渲染架構（已於 `MapCanvas.tsx` 實作）

1. `#layer-grid`：可開關參考網格（格線／圓點／半格輔助點）與原點標記（匯出時排除或選配）。
2. `#layer-transfer-bg`：✅ `TransferFramesLayer.tsx (bg)` — 轉乘框半透明底色區（`tinted-zone`）。
3. `#layer-lines`：✅ `LinesLayer.tsx`（同路線分層合繪、過橋描邊、道岔圓角、單段覆寫）；其上緊接 `#layer-transfer-connectors` 渲染啞鈴通道管與虛線連接（位於路線之上、車站之下）。
4. `#layer-stations`：✅ `StationsLayer.tsx`（單站 `1×1` ＋ 合併車站雙連／多連膠囊與非直線純向量雙層聯集外框）。
5. `#layer-transfer-fg`：✅ `TransferFramesLayer.tsx (fg)` — 轉乘框外框層（`box-solid`、`box-dashed`、`tinted-zone` 淡邊框與選取高亮）。
6. `#layer-labels`：✅ `LabelsLayer.tsx`（統一繪製所有單站、合併站、共名轉乘框之站名、副站名、路線編號徽章與 4 款純向量附屬圖示，永遠位於所有線路與外框之上，支援畫布直接拖曳偏移）。
7. `#layer-overlay`：互動預覽、選取框、控點把手與高亮（匯出時一律排除）。

---

## 6. 開發進度與剩餘階段詳細實作藍圖

### 已完成里程碑
- [x] **階段 1**：Vite + React + TS 初始化、GitHub Pages 自動部署、核心型別、Undo/Redo 狀態引擎、三欄式製圖介面、無限縮放平移 SVG 網格畫布、參考線開關（`G`）與 `1.0`/`Alt 0.5` 吸附。
- [x] **階段 2**：路線圖層 CRUD／排序／多國色票、雙色鐵路預設集、`1 / 0.85 / 0.7` 寬度、四大樣式、跨線描邊與 8 方位圓弧＋同路線分層合繪／純線路道岔向量引擎。
- [x] **階段 3**：雙模式 8 方位拉線（點擊折點＋`Tab`/`F` 翻轉＋道岔分岔＋拖曳塗畫）、頂點／中點／整段平移局部編輯、單段樣式覆寫、道岔方向切換、橡皮擦與雙色鐵路單色區間加倍。
- [x] **階段 4**：線上自動磁吸放站、7 種 `1×1` 車站樣式、共點轉乘強化、車站沿線滑動（`Shift` 脫離）、移線帶動車站與「站間線路刪除工具（`X`）」。
- [x] **階段 5**：車站合併工具（`M`，點選／框選／`Shift` 多選、直線膠囊＋非直線純向量雙層聯集、純白／色點／編號三模式、整組原子拖曳、取消合併）與轉乘框工具（`T`，5 種樣式多層渲染、共名／異名模式、橡皮擦移除與示範線網更新）。
- [x] **階段 6**：獨立 `LabelsLayer` 專業站名系統（橫排／逐字 `<tspan>` 直排／±45° 斜排、主副雙語、WCAG 自動對比路線編號徽章、4 款純向量附屬圖示、Halo 描邊、畫布直接拖曳偏移與自動避讓）＋4 套一鍵風格預設集（台北捷運／東京鐵道／港鐵膠囊／極簡現代）。

---

### ✅ 階段 5 詳細規格（已完成）：車站合併工具（`M`）與轉乘框工具（`T`）

#### 5.1 車站合併工具（雙連站／多連站，`M`）
1. **操作互動流程**：
   - 切換至 `M` 工具後，使用者可**逐一點選**畫布上多個車站（再次點擊可取消勾選）或**在畫布拖曳拉出矩形框選**多個車站，已選中之候選車站以醒目藍綠色外圈標記。
   - 畫布左上 HUD 與右側面板即時顯示已選數量與「**確認合併為多連站（Enter）**」按鈕（`>= 2` 站可按）及「清除選取（Esc）」。
   - 亦支援在選取工具（`V`）下按住 `Shift` 多選車站（或拉框選取）並於右側卡片一鍵合併。
   - **既有站群整併**：若勾選的車站中已有部分屬於既有 `StationGroup`，合併時應自動吸收原站群所有成員整併為單一 `StationGroup`（不可產生同一站屬於兩群組或孤兒群組）。
2. **向量幾何與渲染算法（建議新建 `src/utils/groupGeometry.ts` 並整合於 `StationsLayer.tsx`）**：
   - **形狀模式判斷（`shapeMode`）**：
     - 檢查所有成員座標是否共線（水平、垂直或 ±45° 斜向）且無岔出點 → `'auto-pill'`（計算起終兩端與旋轉角，繪製平滑圓角膠囊 Stadium，外寬預設約 `0.92 * GRID_UNIT`，剛好整齊包裹 `1×1` 站點與相鄰共線軌道）。
     - 若為 **L 型、T 型、2×2 區塊或任意非共線多站** → `'union-outline'`，**嚴格採「純向量雙層聯集法」**（不使用 SVG blur/gooey 濾鏡，確保無損向量匯出清晰銳利）：
       1. 在成員站之間建立連通圖（所有距離 `<= 1.5` 格的相鄰站互連，若仍有分離區塊則以最小生成樹 MST 補齊最短連線）。
       2. **外框層**：先以 `stroke={group.borderColor}`、`strokeWidth={outerPx}`、`strokeLinecap="round"` 畫全部連線，並在每個成員站座標畫 `<circle r={outerPx / 2} fill={group.borderColor} />`。
       3. **內填層**：再以 `stroke={group.fillColor}`（預設 `#FFFFFF`）、`strokeWidth={innerPx}`、`strokeLinecap="round"` 畫全部連線，並在每個成員站座標畫 `<circle r={innerPx / 2} fill={group.fillColor} />`（外框線寬約 `3px ~ 3.5px`）。
   - **內部呈現三樣式（`innerStyle`）**：
     - `'clean-white'`：純白統一大膠囊（最俐落，港鐵／東京標準大站）。
     - `'show-dots'`：於膠囊內每個成員座標繪製對應經過主線的彩色圓點（多線交叉格則顯示黑框白點或雙色小點）。
     - `'show-badges'`：於膠囊內每個成員座標繪製精巧圓角路線編號小徽章（如 `BL12`、`O12`）。
   - **站名歸屬**：成員站之 `st.groupId` 不為 `null` 時隱藏其個人站名，統一改由 `StationGroup.label` 顯示單一共用站名（合併建立時預設承襲首站站名並重新計算最空曠的 8 方位錨點）。
3. **編輯、拖曳與刪除連動**：
   - 在 `V` 模式下點擊合併站膠囊即選取該 `StationGroup`（`selection.groupIds`），右側卡片可編輯：共用站名、內部樣式（純白／色點／編號）、外框色／底色、站名方位、**「取消合併（拆回單站）」**按鈕。
   - 拖曳合併站群時，所有成員站座標同步平移（單步原子 Undo）。
   - 若單獨刪除（或橡皮擦移除）某成員站，當站群剩餘成員 `< 2` 時自動解散該 `StationGroup` 並將剩餘單站 `groupId` 設回 `null`。

#### 5.2 轉乘框工具（`T`）
1. **操作互動流程**：
   - 切換至 `T` 工具後，點選或框選 2 個以上對象（點到屬於某 `StationGroup` 的車站時自動以該 `groupId` 作為目標；否則以單站 `stationId` 作為目標），按下「**建立轉乘框（Enter）**」即生成 `TransferFrame`。
2. **五種現實樣式與雙層 SVG 渲染（新建 `src/components/TransferFramesLayer.tsx`，提供底層 `bg` 與前層 `fg` 兩模式）**：
   - 計算所有目標成員站之世界座標外接矩形（Bounding Box），往外擴充 `frame.padding * GRID_UNIT`（預設 `0.58` 格）與平滑圓角：
     - `'box-solid'`（前層 `#layer-transfer-fg`）：實線圓角外框（站內轉乘區／三鐵共構）。
     - `'box-dashed'`（前層 `#layer-transfer-fg`）：虛線圓角外框（站外轉乘）。
     - `'tinted-zone'`（底層 `#layer-transfer-bg`＋淡邊框前層）：半透明淺色圓角區域底色塊。
     - `'connector-tube'`（底層／車站下層）：於轉乘對象重心之間（2 個直連，3 個以上採 MST）繪製啞鈴狀白底黑框連接通道管（經典倫敦／台北／東京長通道轉乘標示）。
     - `'connector-dashed'`（前層）：於轉乘對象重心之間繪製清晰虛線轉乘連接線。
3. **共名 vs 異名站名模式（`sharedLabel`）**：
   - `sharedLabel: false`（預設）：各成員車站／合併站各自保留獨立站名（適用於異名站外轉乘，如「東京／大手町」）。
   - `sharedLabel: true`：隱藏各成員原站名，改於轉乘框外側顯示單一統一站名 `frame.label`（適用於同名大轉乘區，如「台北車站」三鐵共構）。
4. **右側編輯與刪除**：
   - 選取轉乘框後於右側面板可切換 5 種樣式、調整外距 `padding`、框線色、底色、切換共名／異名與站名文字、刪除轉乘框；橡皮擦工具（`E`）亦支援直接點擊刪除轉乘框（不傷車站）。
5. **示範線網微調**：
   - 在 `createShowcaseProject` 中可保留現有示範或示範 1 組雙連合併站與 1 組轉乘框（如 `台北車站` 與鄰近站），讓使用者開站即見完整轉乘層次。

---

### ✅ 階段 6 詳細規格（已完成）：專業站名顯示系統（`LabelsLayer`）與風格預設集

#### 6.1 獨立站名渲染層（`src/components/LabelsLayer.tsx`，掛載於 `#layer-labels`）
- 正式移除 `StationsLayer.tsx` 中的階段 4 臨時 `<text>`，由 `LabelsLayer` 統一彙整三類應顯示標籤的對象：
  1. 未屬於任何 `StationGroup`、且未被 `sharedLabel: true` 之 `TransferFrame` 涵蓋的單站 `Station`。
  2. 未被 `sharedLabel: true` 之 `TransferFrame` 涵蓋的合併站 `StationGroup`（基準點為群組幾何中心，避讓半徑依群組外接框尺寸動態計算）。
  3. `sharedLabel: true` 之 `TransferFrame`（基準點為轉乘框外接框對應方位邊緣）。

#### 6.2 四種排佈方向與跨瀏覽器匯出一致排版
- **`horizontal`（橫排）**：主站名在上、副站名（英文／日文假名）在下（受 `settings.showSubNames` 全域開關控制）。
- **`vertical`（直排，水平密集線專用）**：
  - **禁止只依賴 CSS `writing-mode: vertical-rl`**（避免各瀏覽器與 Canvas PNG 匯出錯位）。
  - 採用**逐字 SVG `<tspan>` 精準垂直堆疊**（每個中文字固定 `x`、以 `dy = fontSize * 1.08` 遞增），英文副站名可選擇緊貼旁側旋轉 `90°` 或自動隱藏，確保畫面與匯出 100% 一致。
- **`diag-45` / `diag-neg45`（±45° 斜排）**：以標籤錨點為中心旋轉 `-45°`／`+45°`，自動對齊起點避免切入站點。

#### 6.3 路線編號徽章、附屬圖示與防遮擋
- **路線編號徽章（`showLineBadges`）**：自動彙整該單站／站群／轉乘框所有經過路線，以各路線主色繪製彩色圓角小膠囊（例如 `[BL12] [G15]`），內文依 WCAG 相對亮度自動切換純白或深墨黑。
- **附屬轉乘圖示（`icons`）**：以極簡純 SVG `<path>` 繪製 4 款標準圖示（**禁止使用系統 Emoji**）：`airport`（飛機）、`hsr`（高鐵）、`rail`（台鐵／傳統火車）、`ferry`（渡輪）。
- **白色外描邊（Text Halo）**：套用 `paint-order: stroke fill`，描邊色跟隨 `settings.backgroundColor`，可調 `haloEnabled` 與 `haloWidth`（預設 `3.5`）。
- **畫布直接拖曳微調偏移**：選取模式下按住任意站名即可直接拖曳調整 `offsetX`、`offsetY`（單步原子 Undo），右側面板提供「重置偏移」與「自動避讓方向」按鈕。

#### 6.4 一鍵地圖風格預設集（`MapThemePreset`）
於「畫布與快捷鍵」面板新增 4 套一鍵風格主題按鈕（保留使用者既有的路線結構與顏色，統一調整畫布底色、圓角、預設車站樣式、合併站風格與字型粗細）：
1. **台北捷運風（`taipei`）**：淺白底 `#FAFBFD`、圓角 `0.75`、`circle-line` 站點、合併站採編號徽章或色點、顯示路線編號徽章與雙語副站名。
2. **東京鐵道／JR 風（`tokyo`）**：純白底 `#FFFFFF`、圓角 `0.55`、`circle-black` 站點、合併站採黑框白底＋內部色點、字體俐落緊湊。
3. **港鐵膠囊風（`mtr`）**：暖白紙底 `#F9F8F4`、圓角 `0.85`、粗黑框圓點與 `clean-white` 純白大膠囊合併站、較粗主站名。
4. **極簡現代風（`minimal`）**：冷灰白底 `#F4F6F9`、大圓角 `1.0`、`solid` 實心站點、簡約無徽章排版。

---

### ⬜ 階段 7 詳細規格：專案存取、SVG/PNG 匯出與收尾清理

1. **`localStorage` 自動暫存與 JSON 存讀檔**：
   - 使用防抖（約 600ms）自動將 `ProjectData` 存入 `localStorage`（key：`railpainter_autosave_v1`），重開網頁自動還原（並保留「新建空白」與「重載示範線網」按鈕）。
   - 於 `TopBar.tsx` 新增「開啟 `.json`」、「儲存 `.json`」與「匯出圖片／向量」按鈕；讀檔時檢查基本欄位結構與版本，遇格式錯誤顯示友善提示而不崩潰。
2. **乾淨 `.svg` 向量匯出與高解析 `.png` 匯出（新建 `src/utils/exportMap.ts` 與 `src/components/ExportModal.tsx`）**：
   - 自動計算 `#world-root` 內正式內容層（不含 `#layer-overlay` 與原點標記）之聯合邊界框（Bounding Box），加上使用者可調留白（預設 `2` 格）。
   - 組裝獨立可開的乾淨 SVG 文件（依勾選決定是否包含底色與參考網格，並補齊 `xmlns` 與字體聲明，確保匯入 Illustrator / Inkscape 不跑版）。
   - **PNG 匯出**：將乾淨 SVG 轉為 Image 繪製於離屏 `<canvas>`，支援 **1x / 2x / 3x / 4x** 倍率選擇與「純色底／透明底」切換，彈窗內即時顯示預估輸出寬高像素（如 `2400 × 1680 px`）。
3. **快捷鍵說明彈窗與細節打磨**：
   - 於 `TopBar.tsx` 加入說明按鈕（支援 `?` 快捷鍵開啟完整工具與快捷鍵一覽表）。
   - 檢查大圖效能與響應式視窗縮放。
4. **收尾清理規範（依 `AGENTS.md` 第 2.C 節嚴格執行）**：
   - 階段 7 全數實作並通過 `npm run build` 後，**必須主動刪除本臨時規劃檔 `PLAN_RAILPAINTER_V1.md`**，同步移除 `PROGRESS.md` 中對本檔的導航連結，再執行最終 `git add .`、`git commit` 與 `git push`。

---

## 7. 未來擴充清單（V2 保留方向，V1 不必實作）

- 河流／水域與海岸線背景繪製圖層
- 可自訂圖例（Legend）與線網標題框
- 區域名稱／地理標記浮水印
- 行車方向箭頭、單向循環線與特急停靠模式
