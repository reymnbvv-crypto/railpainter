/**
 * RailPainter 核心資料型別定義
 * 涵蓋網格座標、路線、折線路徑與純線路道岔交會、車站、合併站群、轉乘框、站名標籤與編輯器狀態。
 */

/** 邏輯網格座標（以 1 格網格為 1.0 單位，半格為 0.5） */
export interface GridPoint {
  x: number;
  y: number;
}

/** 網格吸附步進：整格 1.0 或半格 0.5 */
export type GridSnapStep = 1 | 0.5;

/** 網格參考線顯示模式 */
export type GridDisplayMode = 'lines' | 'dots' | 'none';

/** 線路寬度比例（以 1 格網格寬度為基準） */
export type LineWidthScale = 1 | 0.85 | 0.7 | 0.5;

/** 全域三段式車站視覺覆寫模式：follow 依各站個別設定、on 全圖強制開啟、off 全圖強制關閉 */
export type GlobalTriState = 'follow' | 'on' | 'off';

/** 線路視覺樣式 */
export type LineVisualStyle = 'solid' | 'striped' | 'hollow' | 'dashed';

/** 純線路交會（道岔分岔）切出方向模式 */
export type JunctionTurnMode = 'auto' | 'left' | 'right' | 'both' | 'sharp';

/** 路徑端點與同線主路徑之交會資訊 */
export interface TrackJunction {
  /** 所銜接的同線目標路徑 ID */
  targetPathId: string;
  /** 道岔切線彎出模式 */
  turnMode: JunctionTurnMode;
}

/** 單一線段樣式覆寫（支援同一條線局部改為興建中虛線、空心或不同寬度） */
export interface SegmentOverride {
  style?: LineVisualStyle;
  width?: LineWidthScale;
  color?: string;
  secondaryColor?: string;
}

/** 路線主檔（管理整條路線之色彩、寬度、樣式與圖層順序） */
export interface RailLine {
  id: string;
  name: string;
  /** 路線副名稱（例如英文／外語名，供圖例雙語顯示） */
  subName?: string;
  code: string;
  color: string;
  /** 副色（主要用於雙色相間鐵路樣式，例如白／黑／紅） */
  secondaryColor: string;
  /** 外框色（主要用於雙色相間鐵路之兩側邊框） */
  outlineColor: string;
  width: LineWidthScale;
  style: LineVisualStyle;
  /** 雙色相間條紋節距（單位：格） */
  stripeLength: number;
  /** 圖層渲染順序（數值越大越靠上） */
  zIndex: number;
  /** 啟用跨線立體交叉白色外描邊斷開效果 */
  bridgeHalo: boolean;
  visible: boolean;
}

/** 屬於某條路線的一段連續八方位折線路徑 */
export interface RailPath {
  id: string;
  lineId: string;
  points: GridPoint[];
  /** 是否為閉合環狀線 */
  closed?: boolean;
  /** 起點純線路分岔交會設定 */
  startJunction?: TrackJunction | null;
  /** 終點純線路分岔交會設定 */
  endJunction?: TrackJunction | null;
  /** 以線段索引（points[i] -> points[i+1]）為鍵之局部樣式覆寫 */
  segmentOverrides?: Record<number, SegmentOverride>;
}

/** 單一普通車站（1×1）視覺樣式 */
export type StationVisualStyle =
  | 'circle-black'
  | 'interchange-ring'
  | 'circle-line'
  | 'solid'
  | 'rounded-square'
  | 'badge'
  | 'express-hollow'
  | 'minor';

/** 車站層級角色 */
export type StationRole = 'normal' | 'terminus' | 'express';

/** 站名 8 方位錨點 */
export type LabelAnchor = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';

/** 站名排佈方向 */
export type LabelOrientation = 'horizontal' | 'vertical' | 'diag-45' | 'diag-neg45';

/** 站名附屬轉乘圖示 */
export type LabelAuxIcon = 'airport' | 'hsr' | 'rail' | 'ferry';

/** 車站／站群標籤設定 */
export interface StationLabel {
  name: string;
  subName: string;
  showLineBadges: boolean;
  icons: LabelAuxIcon[];
  anchor: LabelAnchor;
  offsetX: number;
  offsetY: number;
  orientation: LabelOrientation;
  fontSize: number;
  bold: boolean;
  haloEnabled: boolean;
  haloWidth: number;
  visible: boolean;
}

/** 車站節點（基礎尺寸 1×1，座標對齊網格而不切斷底層路線） */
export interface Station {
  id: string;
  x: number;
  y: number;
  style: StationVisualStyle;
  /** 獨立站（未壓於路線上）或舊版專案向下相容之單一備用車站編號 */
  badgeCode: string;
  /** 以 lineId 為鍵儲存各經過路線的獨立車站編號（例如 { line_bl: 'BL12', line_g: 'G14' }） */
  lineCodes?: Record<string, string>;
  /** 單站內自訂之路線編號顯示順序（lineId 陣列，影響編號方格與站名徽章排序） */
  lineCodeOrder?: string[];
  role: StationRole;
  /** 若已被合併成雙連／多連站，記錄所屬站群 ID */
  groupId: string | null;
  label: StationLabel;
}

/** 合併站內部呈現模式 */
export type StationGroupInnerStyle = 'clean-white' | 'show-dots' | 'show-badges';

/** 合併車站（雙連站／多連站） */
export interface StationGroup {
  id: string;
  stationIds: string[];
  shapeMode: 'auto-pill' | 'union-outline';
  innerStyle: StationGroupInnerStyle;
  borderColor: string;
  fillColor: string;
  label: StationLabel;
}

/** 轉乘框視覺類型 */
export type TransferFrameType =
  | 'box-solid'
  | 'box-dashed'
  | 'tinted-zone'
  | 'connector-tube'
  | 'connector-dashed';

/** 轉乘框（表達兩座以上車站／站群間之轉乘關係） */
export interface TransferFrame {
  id: string;
  targetIds: string[];
  frameType: TransferFrameType;
  padding: number;
  strokeColor: string;
  fillColor: string;
  sharedLabel: boolean;
  label?: StationLabel;
}

/** 無站交會立體交叉視覺樣式：gap 乾淨斷開縫隙、wings 高架橋翼線、flat 平交不切斷 */
export type CrossingVisualStyle = 'gap' | 'wings' | 'flat';

/** 單一無站交會點之自訂高低排序與樣式覆寫 */
export interface CrossingOverride {
  /** 穩定交會識別鍵（由參與者 pathId:segTag 排序組成） */
  key: string;
  /** 自訂由下到上之參與者排序（participantId 陣列，越後面越靠上層） */
  order: string[];
  /** 單點樣式覆寫（未設定時跟隨全域 defaultCrossingStyle） */
  style?: CrossingVisualStyle;
  /** 單點縫隙寬度覆寫（單位：格；未設定時跟隨全域 crossingGap） */
  gap?: number;
}

/** 全域地圖風格預設集 */
export type MapThemePreset = 'taipei' | 'tokyo' | 'mtr' | 'minimal';

/** 專案全域設定 */
/** 地理底圖幾何形態：river 開放帶狀河流、polygon 封閉多邊形區域（海域／綠地／島嶼／園區） */
export type BackdropShapeKind = 'river' | 'polygon';

/** 內建地理底圖預設樣式鍵 */
export type BackdropPresetId =
  | 'water-light'
  | 'water-deep'
  | 'park'
  | 'zone'
  | 'island';

/** 8 方位河流、水域與地理區塊底圖元素 */
export interface BackdropShape {
  id: string;
  name: string;
  kind: BackdropShapeKind;
  points: GridPoint[];
  /** 主填色（河流為水體色；多邊形為區域填色） */
  fillColor: string;
  /** 若為 true 則自動跟隨畫布背景色（適合疊在海域／寬河道上方挖出陸地與島嶼） */
  followCanvasBg: boolean;
  /** 整體透明度（0.15 ~ 1.0） */
  opacity: number;
  /** 河流帶狀寬度（單位：格；僅 kind === 'river' 時使用，0.5 ~ 8.0） */
  width: number;
  /** 河流端點樣式（round 圓頭／butt 平頭延伸） */
  lineCap: 'round' | 'butt';
  /** 轉彎／岸線圓角半徑（單位：格，0 ~ 4.0） */
  cornerRadius: number;
  /** 是否繪製細水岸邊線／區域外框 */
  borderEnabled: boolean;
  borderColor: string;
  /** 邊線粗細（世界像素，1 ~ 6） */
  borderWidth: number;
  /** 底圖圖層順序（數值越大越靠上，方便於海域上疊加島嶼或公園） */
  zIndex: number;
  visible: boolean;
}

export interface MapSettings {
  projectName: string;
  backgroundColor: string;
  /** 是否顯示網格參考線（可隨時開關） */
  showGrid: boolean;
  /** 參考線樣式（細格線／交叉點） */
  gridStyle: Exclude<GridDisplayMode, 'none'>;
  /** 預設路徑轉彎圓角半徑（單位：格） */
  cornerRadius: number;
  /** 全域顯示站名總開關（非破壞性隱藏／恢復所有站名） */
  showStationNames: boolean;
  /** 是否全域顯示副站名（英文／外語） */
  showSubNames: boolean;
  /** 全域路線編號徽章覆寫（依各站／全開／全關） */
  globalLineBadges: GlobalTriState;
  /** 全域站名粗體覆寫（依各站／全開／全關） */
  globalLabelBold: GlobalTriState;
  /** 全域站名外描邊 Halo 覆寫（依各站／全開／全關） */
  globalLabelHalo: GlobalTriState;
  /** 無站交會自動顯示立體交叉高低關係開關 */
  showCrossings: boolean;
  /** 無站交會預設視覺樣式（gap 斷開縫隙 / wings 高架橋翼線） */
  defaultCrossingStyle: Exclude<CrossingVisualStyle, 'flat'>;
  /** 無站交會下層斷開縫隙寬度（單位：格） */
  crossingGap: number;
  /** 鎖定水域／地理底圖圖層（鎖定後選取與框選完全穿透底圖，防止誤觸） */
  lockBackdrop: boolean;
  /** 平移整段線路時是否自動帶動線上車站與交會支線 */
  moveStationsWithLine: boolean;
  themePreset: MapThemePreset;
}

/** 畫布四角一鍵貼齊方位（↖ 左上 / ↗ 右上 / ↙ 左下 / ↘ 右下） */
export type MapCornerSlot = 'TL' | 'TR' | 'BL' | 'BR';

/** 世界座標版面元件識別鍵 */
export type MapWidgetKey = 'legend' | 'titleBlock' | 'northArrow';

/** 圖例排版樣式：單欄／雙欄／三欄／橫排 */
export type LegendLayoutMode = '1-col' | '2-col' | '3-col' | 'horizontal';

/** 圖例線條寬度呈現模式：uniform 統一等寬 / proportional 依路線真實線寬比例 */
export type LegendLineWidthMode = 'uniform' | 'proportional';

/** 版面元件卡片外觀風格 */
export type MapWidgetCardStyle = 'card' | 'minimal' | 'accent';

/** 指北針視覺樣式 */
export type NorthArrowStyle = 'classic' | 'minimal' | 'compass';

/** 自動圖例設定（世界座標網格點 x, y 為左上角錨點） */
export interface LegendWidgetConfig {
  visible: boolean;
  x: number;
  y: number;
  title: string;
  subTitle: string;
  layout: LegendLayoutMode;
  lineWidthMode: LegendLineWidthMode;
  /** 僅列出畫布中已有路徑之可見路線（無路徑時自動回退列出全部可見路線） */
  onlyUsedLines: boolean;
  /** 是否顯示路線副名稱（英文／外語） */
  showSubNames: boolean;
  /** 是否顯示路線代號徽章 */
  showLineCodes: boolean;
  /** 是否顯示車站與轉乘符號說明區（Symbol Key） */
  showSymbolKey: boolean;
  cardStyle: MapWidgetCardStyle;
  /** 整體縮放倍率（0.75 ~ 1.5） */
  scale: number;
}

/** 線網標題框設定（世界座標網格點 x, y 為左上角錨點） */
export interface TitleBlockConfig {
  visible: boolean;
  x: number;
  y: number;
  title: string;
  subtitle: string;
  metaNote: string;
  cardStyle: MapWidgetCardStyle;
  accentColor: string;
  /** 整體縮放倍率（0.75 ~ 1.6） */
  scale: number;
}

/** 指北針設定（世界座標網格點 x, y 為左上角錨點） */
export interface NorthArrowConfig {
  visible: boolean;
  x: number;
  y: number;
  style: NorthArrowStyle;
  /** 旋轉角度（度，0 = 正北朝上，-180 ~ 180） */
  rotation: number;
  showCard: boolean;
  /** 整體縮放倍率（0.7 ~ 1.6） */
  scale: number;
}

/** 世界座標版面元件集合（自動圖例、標題框與指北針） */
export interface MapWidgetsConfig {
  legend: LegendWidgetConfig;
  titleBlock: TitleBlockConfig;
  northArrow: NorthArrowConfig;
}

/** 自由文字標註圖層：bg 水域之上・路線之下（地理浮水印）／fg 路線與車站之上（頂層自由註解） */
export type TextAnnotationLayer = 'bg' | 'fg';

/** 自由文字對齊方式 */
export type TextAnnotationAlign = 'left' | 'center' | 'right';

/** 自由文字內建預設樣式鍵 */
export type TextAnnotationPresetId =
  | 'river-label'
  | 'district-watermark'
  | 'landmark-note'
  | 'callout-badge';

/** 地理浮水印與自由文字標註元素（工具 A） */
export interface TextAnnotation {
  id: string;
  /** 主文字（支援 \n 多行換行） */
  text: string;
  /** 選填副文字（英文／羅馬拼音） */
  subText: string;
  /** 世界網格錨點座標 */
  x: number;
  y: number;
  /** 所在圖層（bg 底層地理浮水印 / fg 頂層自由註解） */
  layer: TextAnnotationLayer;
  /** 旋轉角度（度，-180 ~ 180，常用 8 方位 0° / ±45° / ±90° 貼合河道） */
  rotation: number;
  /** 主字級（px，10 ~ 48） */
  fontSize: number;
  /** 字距（px，0 ~ 18） */
  letterSpacing: number;
  color: string;
  /** 不透明度（0.15 ~ 1.0） */
  opacity: number;
  bold: boolean;
  italic: boolean;
  align: TextAnnotationAlign;
  /** 文字外描邊 Halo（跨路線時保持清晰可讀） */
  haloEnabled: boolean;
  /** 膠囊底框（適合興建中／票價區／重要轉乘提示） */
  pillEnabled: boolean;
  pillColor: string;
  visible: boolean;
}

/** 完整可序列化之 RailPainter 專案資料 */
export interface ProjectData {
  version: number;
  settings: MapSettings;
  lines: Record<string, RailLine>;
  paths: Record<string, RailPath>;
  stations: Record<string, Station>;
  stationGroups: Record<string, StationGroup>;
  transferFrames: Record<string, TransferFrame>;
  /** 無站交會點個別高低順序／樣式覆寫表 */
  crossingOverrides: Record<string, CrossingOverride>;
  /** 8 方位河流、水域與地理區塊底圖集合 */
  backdropShapes: Record<string, BackdropShape>;
  /** 可開關之世界座標圖例、線網標題框與指北針設定 */
  mapWidgets: MapWidgetsConfig;
  /** 地理浮水印與自由文字標註集合 */
  textAnnotations: Record<string, TextAnnotation>;
}

/** 編輯器主要工具 */
export type EditorTool =
  | 'select'
  | 'draw-line'
  | 'station'
  | 'delete-span'
  | 'eraser'
  | 'merge'
  | 'transfer-frame'
  | 'crossing'
  | 'backdrop'
  | 'annotation';

/** 畫布視角變換（以螢幕像素位移＋縮放倍率描述） */
export interface Viewport {
  /** SVG 原點 (0, 0) 位於視口中之 X 像素偏移 */
  offsetX: number;
  /** SVG 原點 (0, 0) 位於視口中之 Y 像素偏移 */
  offsetY: number;
  /** 縮放倍率（1.0 = 100%） */
  zoom: number;
}

/** 目前選取狀態 */
export interface SelectionState {
  pathIds: string[];
  /** 當選取單一路徑時，可進一步指定其中某一線段索引（用於局部樣式覆寫） */
  selectedSegmentIndex?: number | null;
  stationIds: string[];
  groupIds: string[];
  transferFrameIds: string[];
  /** 目前選取之無站交會點 key（用於立體交叉工具 O 編輯單點高低與樣式） */
  crossingKey?: string | null;
  /** 目前選取之水域／地理底圖元素 ID */
  backdropIds?: string[];
  /** 目前選取之世界座標版面元件鍵（圖例／標題框／指北針） */
  widgetKey?: MapWidgetKey | null;
  /** 目前選取之地理浮水印／自由文字標註 ID */
  annotationIds?: string[];
}
