import type { ProjectData, RailLine, StationLabel } from '../types/map';
import { createDefaultMapWidgets } from '../utils/widgetGeometry';

export interface ColorSwatch {
  name: string;
  hex: string;
  group: 'taipei' | 'tokyo' | 'rail' | 'general';
}

/** 經典公共軌道交通預設色票（涵蓋北捷、東京地鐵、JR／傳統鐵路與通用色系） */
export const TRANSIT_COLOR_SWATCHES: ColorSwatch[] = [
  // 台北捷運經典色
  { name: '板南藍', hex: '#0070BD', group: 'taipei' },
  { name: '淡水紅', hex: '#E3002C', group: 'taipei' },
  { name: '松山綠', hex: '#008659', group: 'taipei' },
  { name: '中和橘', hex: '#F8B61C', group: 'taipei' },
  { name: '文湖棕', hex: '#C48C31', group: 'taipei' },
  { name: '環狀黃', hex: '#FFDB00', group: 'taipei' },
  { name: '機捷紫', hex: '#8246AF', group: 'taipei' },
  { name: '淡海青', hex: '#00A7E1', group: 'taipei' },
  // 東京／日系軌道經典色
  { name: '銀座金', hex: '#FF9500', group: 'tokyo' },
  { name: '丸之內紅', hex: '#F62E36', group: 'tokyo' },
  { name: '日比谷銀', hex: '#9CAEB7', group: 'tokyo' },
  { name: '東西天藍', hex: '#009BBF', group: 'tokyo' },
  { name: '千代田翠', hex: '#00BB85', group: 'tokyo' },
  { name: '半藏門紫', hex: '#8F76D6', group: 'tokyo' },
  { name: '山手嫩綠', hex: '#80C241', group: 'tokyo' },
  { name: '副都心褐', hex: '#9C5E31', group: 'tokyo' },
  // 傳統鐵路／高鐵／特殊線
  { name: '鐵道墨黑', hex: '#1F2937', group: 'rail' },
  { name: '高鐵亮橘', hex: '#E85D04', group: 'rail' },
  { name: '新幹線藍', hex: '#005BAC', group: 'rail' },
  { name: '特快朱紅', hex: '#C1121F', group: 'rail' },
  { name: '深海紺藍', hex: '#1D3557', group: 'general' },
  { name: '玫瑰洋紅', hex: '#D81B60', group: 'general' },
  { name: '湖水青綠', hex: '#00897B', group: 'general' },
  { name: '石板灰', hex: '#64748B', group: 'general' },
];

/** 建立預設站名標籤設定 */
export function createDefaultLabel(name = '新車站'): StationLabel {
  return {
    name,
    subName: '',
    showLineBadges: true,
    icons: [],
    anchor: 'N',
    offsetX: 0,
    offsetY: 0,
    orientation: 'horizontal',
    fontSize: 13,
    bold: true,
    haloEnabled: true,
    haloWidth: 3.5,
    visible: true,
  };
}

/** 預設內建示範路線組（涵蓋 1.0 / 0.85 / 0.7 / 0.5 與純色／雙色鐵路／空心雙線） */
export function createStarterLines(): Record<string, RailLine> {
  return {
    line_bl: {
      id: 'line_bl',
      name: '藍線（主幹捷運）',
      subName: 'Blue Line',
      code: 'BL',
      color: '#0070BD',
      secondaryColor: '#FFFFFF',
      outlineColor: '#1E293B',
      width: 1,
      style: 'solid',
      stripeLength: 1,
      zIndex: 10,
      bridgeHalo: false,
      visible: true,
    },
    line_o: {
      id: 'line_o',
      name: '橘線（分岔幹線）',
      subName: 'Orange Line',
      code: 'O',
      color: '#F59E0B',
      secondaryColor: '#FFFFFF',
      outlineColor: '#1E293B',
      width: 1,
      style: 'solid',
      stripeLength: 1,
      zIndex: 20,
      bridgeHalo: false,
      visible: true,
    },
    line_g: {
      id: 'line_g',
      name: '綠線（次幹捷運）',
      subName: 'Green Line',
      code: 'G',
      color: '#008659',
      secondaryColor: '#FFFFFF',
      outlineColor: '#1E293B',
      width: 0.85,
      style: 'solid',
      stripeLength: 1,
      zIndex: 30,
      bridgeHalo: false,
      visible: true,
    },
    line_tra: {
      id: 'line_tra',
      name: '傳統鐵路（黑白相間）',
      subName: 'Conventional Rail',
      code: 'TRA',
      color: '#1F2937',
      secondaryColor: '#FFFFFF',
      outlineColor: '#1F2937',
      width: 0.85,
      style: 'striped',
      stripeLength: 1,
      zIndex: 40,
      bridgeHalo: true,
      visible: true,
    },
    line_lrt: {
      id: 'line_lrt',
      name: '輕軌支線',
      subName: 'Light Rail',
      code: 'LRT',
      color: '#00A7E1',
      secondaryColor: '#FFFFFF',
      outlineColor: '#00A7E1',
      width: 0.7,
      style: 'hollow',
      stripeLength: 1,
      zIndex: 50,
      bridgeHalo: false,
      visible: true,
    },
  };
}

export interface RailwayStripePreset {
  id: string;
  label: string;
  color: string;
  secondaryColor: string;
  outlineColor: string;
}

/** 常用雙色相間鐵路快速組合（黑白傳統鐵路／紅白特快／藍白新幹線／橘白高鐵／綠白觀光鐵道） */
export const RAILWAY_STRIPE_PRESETS: RailwayStripePreset[] = [
  {
    id: 'jr-bw',
    label: '黑白相間（傳統鐵路）',
    color: '#1F2937',
    secondaryColor: '#FFFFFF',
    outlineColor: '#1F2937',
  },
  {
    id: 'express-rw',
    label: '紅白相間（特快／私鐵）',
    color: '#DC2626',
    secondaryColor: '#FFFFFF',
    outlineColor: '#991B1B',
  },
  {
    id: 'shinkansen-bw',
    label: '藍白相間（新幹線）',
    color: '#005BAC',
    secondaryColor: '#FFFFFF',
    outlineColor: '#003F7D',
  },
  {
    id: 'hsr-ow',
    label: '橘白相間（高鐵）',
    color: '#E85D04',
    secondaryColor: '#FFFFFF',
    outlineColor: '#9A3412',
  },
  {
    id: 'scenic-gw',
    label: '綠白相間（地方鐵道）',
    color: '#15803D',
    secondaryColor: '#FFFFFF',
    outlineColor: '#14532D',
  },
];

/** 建立內建樣式示範路徑：完整展示 1.0 共線緊貼、北捷橘線平滑道岔分岔、黑白鐵路立體跨線與空心輕軌對稱 Y 分岔 */
export function createShowcasePaths(): ProjectData['paths'] {
  return {
    // 藍線（1.0 實線）：於 y=1 與橘線（y=0）緊貼並排共線，東段 45° 斜向轉折
    path_bl_main: {
      id: 'path_bl_main',
      lineId: 'line_bl',
      points: [
        { x: -10, y: 1 },
        { x: 5, y: 1 },
        { x: 8, y: -2 },
        { x: 11, y: -2 },
      ],
    },
    // 橘線主幹（1.0 實線）：與藍線共線緊貼，西行後向西南延伸（類似迴龍支線）
    path_o_main: {
      id: 'path_o_main',
      lineId: 'line_o',
      points: [
        { x: 4, y: 6 },
        { x: 4, y: 0 },
        { x: -6, y: 0 },
        { x: -9, y: 3 },
      ],
    },
    // 橘線純線路道岔分岔（類似大橋頭往蘆洲支線，不需車站即可平滑切出）
    path_o_branch: {
      id: 'path_o_branch',
      lineId: 'line_o',
      points: [
        { x: -2, y: 0 },
        { x: -6, y: -4 },
        { x: -10, y: -4 },
      ],
      startJunction: {
        targetPathId: 'path_o_main',
        turnMode: 'auto',
      },
    },
    // 綠線（0.85 實線）：貫穿南北並 45° 斜出
    path_g_main: {
      id: 'path_g_main',
      lineId: 'line_g',
      points: [
        { x: 1, y: -6 },
        { x: 1, y: 3 },
        { x: 4, y: 6 },
        { x: 4, y: 8 },
      ],
    },
    // 傳統鐵路（0.85 黑白相間＋bridgeHalo 跨線橋）：以立體跨越姿態斜穿核心路網
    path_tra_main: {
      id: 'path_tra_main',
      lineId: 'line_tra',
      points: [
        { x: -8, y: 5 },
        { x: -1, y: 5 },
        { x: 6, y: -2 },
        { x: 6, y: -6 },
      ],
    },
    // 輕軌支線（0.7 空心雙線）：示範同路線分層合繪之無縫對稱 Y 字分岔
    path_lrt_trunk: {
      id: 'path_lrt_trunk',
      lineId: 'line_lrt',
      points: [
        { x: 8, y: 7 },
        { x: 8, y: 4 },
      ],
    },
    path_lrt_left: {
      id: 'path_lrt_left',
      lineId: 'line_lrt',
      points: [
        { x: 8, y: 4 },
        { x: 6, y: 2 },
        { x: 4, y: 2 },
      ],
      startJunction: {
        targetPathId: 'path_lrt_trunk',
        turnMode: 'auto',
      },
    },
    path_lrt_right: {
      id: 'path_lrt_right',
      lineId: 'line_lrt',
      points: [
        { x: 8, y: 4 },
        { x: 10, y: 2 },
        { x: 12, y: 2 },
      ],
      startJunction: {
        targetPathId: 'path_lrt_trunk',
        turnMode: 'auto',
      },
    },
  };
}

/** 建立示範車站（完整展示 1×1 多樣式、共點轉乘、雙連合併站、轉乘框、雙語站名與純向量附屬圖示） */
export function createShowcaseStations(): ProjectData['stations'] {
  return {
    st_bl_west: {
      id: 'st_bl_west',
      x: -7,
      y: 1,
      style: 'circle-line',
      badgeCode: 'BL07',
      role: 'normal',
      groupId: null,
      label: {
        ...createDefaultLabel('板橋'),
        subName: 'Banqiao',
        icons: ['hsr', 'rail'],
        anchor: 'S',
      },
    },
    st_hub_orange: {
      id: 'st_hub_orange',
      x: 1,
      y: 0,
      style: 'circle-line',
      badgeCode: 'O12',
      lineCodes: { line_o: 'O12', line_g: 'G13' },
      role: 'normal',
      groupId: 'grp_taipei_hub',
      label: { ...createDefaultLabel('台北車站'), subName: 'Taipei Main Station', anchor: 'NW' },
    },
    st_hub_center: {
      id: 'st_hub_center',
      x: 1,
      y: 1,
      style: 'badge',
      badgeCode: 'BL12',
      lineCodes: { line_bl: 'BL12', line_g: 'G13' },
      role: 'terminus',
      groupId: 'grp_taipei_hub',
      label: { ...createDefaultLabel('台北車站'), subName: 'Taipei Main Station', anchor: 'SE' },
    },
    st_tra_taipei: {
      id: 'st_tra_taipei',
      x: 2,
      y: 2,
      style: 'rounded-square',
      badgeCode: 'TRA',
      role: 'express',
      groupId: null,
      label: {
        ...createDefaultLabel('台鐵台北'),
        subName: 'TRA Taipei',
        icons: ['rail'],
        anchor: 'SE',
      },
    },
    st_bl_east: {
      id: 'st_bl_east',
      x: 10,
      y: -2,
      style: 'circle-line',
      badgeCode: 'BL18',
      role: 'terminus',
      groupId: null,
      label: {
        ...createDefaultLabel('市政府'),
        subName: 'Taipei City Hall',
        anchor: 'N',
      },
    },
    st_o_daqi: {
      id: 'st_o_daqi',
      x: -4,
      y: 0,
      style: 'circle-line',
      badgeCode: 'O14',
      role: 'normal',
      groupId: null,
      label: {
        ...createDefaultLabel('大橋頭'),
        subName: 'Daqiaotou',
        anchor: 'N',
      },
    },
    st_o_luzhou: {
      id: 'st_o_luzhou',
      x: -9,
      y: -4,
      style: 'circle-line',
      badgeCode: 'O54',
      role: 'terminus',
      groupId: null,
      label: {
        ...createDefaultLabel('蘆洲'),
        subName: 'Luzhou',
        anchor: 'N',
      },
    },
    st_o_huilong: {
      id: 'st_o_huilong',
      x: -8,
      y: 2,
      style: 'circle-line',
      badgeCode: 'O21',
      role: 'normal',
      groupId: null,
      label: {
        ...createDefaultLabel('迴龍'),
        subName: 'Huilong',
        anchor: 'NW',
      },
    },
    st_g_north: {
      id: 'st_g_north',
      x: 1,
      y: -5,
      style: 'circle-black',
      badgeCode: 'G15',
      role: 'normal',
      groupId: null,
      label: {
        ...createDefaultLabel('松江南京'),
        subName: 'Songjiang Nanjing',
        anchor: 'E',
      },
    },
    st_tra_mid: {
      id: 'st_tra_mid',
      x: -4,
      y: 5,
      style: 'rounded-square',
      badgeCode: 'TRA',
      role: 'express',
      groupId: null,
      label: {
        ...createDefaultLabel('萬華車站'),
        subName: 'Wanhua',
        icons: ['rail'],
        anchor: 'S',
      },
    },
    st_tra_north: {
      id: 'st_tra_north',
      x: 6,
      y: -5,
      style: 'express-hollow',
      badgeCode: 'TR2',
      role: 'express',
      groupId: null,
      label: {
        ...createDefaultLabel('松山車站'),
        subName: 'Songshan',
        icons: ['rail'],
        anchor: 'E',
      },
    },
    st_lrt_south: {
      id: 'st_lrt_south',
      x: 8,
      y: 6,
      style: 'minor',
      badgeCode: 'V01',
      role: 'normal',
      groupId: null,
      label: {
        ...createDefaultLabel('紅樹林'),
        subName: 'Hongshulin',
        icons: ['ferry'],
        anchor: 'E',
      },
    },
  };
}

/** 建立示範合併車站（雙連膠囊轉乘大站） */
export function createShowcaseStationGroups(): ProjectData['stationGroups'] {
  return {
    grp_taipei_hub: {
      id: 'grp_taipei_hub',
      stationIds: ['st_hub_orange', 'st_hub_center'],
      shapeMode: 'auto-pill',
      innerStyle: 'show-badges',
      borderColor: '#0F172A',
      fillColor: '#FFFFFF',
      label: {
        ...createDefaultLabel('台北車站'),
        subName: 'Taipei Main Station',
        icons: ['hsr', 'airport'],
        anchor: 'NW',
        bold: true,
      },
    },
  };
}

/** 建立示範轉乘框（呈現雙連合併站與鄰近鐵路站之站外轉乘框） */
export function createShowcaseTransferFrames(): ProjectData['transferFrames'] {
  return {
    tf_taipei_hub: {
      id: 'tf_taipei_hub',
      targetIds: ['grp_taipei_hub', 'st_tra_taipei'],
      frameType: 'box-dashed',
      padding: 0.72,
      strokeColor: '#334155',
      fillColor: '#0E62C6',
      sharedLabel: false,
      label: {
        ...createDefaultLabel('台北車站轉乘區'),
        subName: 'Taipei Main Station Hub',
        icons: ['hsr', 'rail', 'airport'],
        anchor: 'NW',
        bold: true,
      },
    },
  };
}

export interface MapThemePresetSpec {
  id: ProjectData['settings']['themePreset'];
  name: string;
  subtitle: string;
  backgroundColor: string;
  cornerRadius: number;
  showSubNames: boolean;
  defaultStationStyle: ProjectData['stations'][string]['style'];
  groupInnerStyle: ProjectData['stationGroups'][string]['innerStyle'];
  groupBorderColor: string;
  showLineBadges: boolean;
  stationBold: boolean;
  groupBold: boolean;
  stationFontSize: number;
  groupFontSize: number;
  haloWidth: number;
  previewAccent: string;
}

/** 四套一鍵公共軌道交通風格預設集（保留路線結構與色系，統一視覺語言） */
export const MAP_THEME_PRESETS: MapThemePresetSpec[] = [
  {
    id: 'taipei',
    name: '台北捷運風',
    subtitle: '線色環站點 · 編號徽章與雙語',
    backgroundColor: '#FAFBFD',
    cornerRadius: 0.75,
    showSubNames: true,
    defaultStationStyle: 'circle-line',
    groupInnerStyle: 'show-badges',
    groupBorderColor: '#0F172A',
    showLineBadges: true,
    stationBold: true,
    groupBold: true,
    stationFontSize: 13,
    groupFontSize: 13.5,
    haloWidth: 3.5,
    previewAccent: '#0070BD',
  },
  {
    id: 'tokyo',
    name: '東京鐵道／JR 風',
    subtitle: '純白底 · 黑框站點與俐落色點',
    backgroundColor: '#FFFFFF',
    cornerRadius: 0.55,
    showSubNames: true,
    defaultStationStyle: 'circle-black',
    groupInnerStyle: 'show-dots',
    groupBorderColor: '#0F172A',
    showLineBadges: true,
    stationBold: false,
    groupBold: true,
    stationFontSize: 12,
    groupFontSize: 12.5,
    haloWidth: 3.2,
    previewAccent: '#1F2937',
  },
  {
    id: 'mtr',
    name: '港鐵膠囊風',
    subtitle: '暖白紙底 · 純白大膠囊與粗站名',
    backgroundColor: '#F9F8F4',
    cornerRadius: 0.85,
    showSubNames: true,
    defaultStationStyle: 'circle-black',
    groupInnerStyle: 'clean-white',
    groupBorderColor: '#111827',
    showLineBadges: false,
    stationBold: true,
    groupBold: true,
    stationFontSize: 13.5,
    groupFontSize: 14,
    haloWidth: 3.8,
    previewAccent: '#B91C1C',
  },
  {
    id: 'minimal',
    name: '極簡現代風',
    subtitle: '冷灰底 · 大圓角實心站點無徽章',
    backgroundColor: '#F4F6F9',
    cornerRadius: 1.0,
    showSubNames: false,
    defaultStationStyle: 'solid',
    groupInnerStyle: 'show-dots',
    groupBorderColor: '#334155',
    showLineBadges: false,
    stationBold: false,
    groupBold: true,
    stationFontSize: 12.5,
    groupFontSize: 13,
    haloWidth: 3.0,
    previewAccent: '#475569',
  },
];

/** 建立全新專案初始資料（內附多樣式示範線網、合併車站與轉乘框，可隨時一鍵清空） */
export function createInitialProject(): ProjectData {
  return {
    version: 1,
    settings: {
      projectName: '未命名軌道線網圖',
      backgroundColor: '#FAFBFD',
      showGrid: true,
      gridStyle: 'lines',
      cornerRadius: 0.75,
      showStationNames: true,
      showSubNames: true,
      globalLineBadges: 'follow',
      globalLabelBold: 'follow',
      globalLabelHalo: 'follow',
      globalLabelFontSizeMode: 'follow',
      globalLabelFontScale: 1,
      globalLabelFontSize: 13,
      showCrossings: true,
      defaultCrossingStyle: 'gap',
      crossingGap: 0.18,
      lockBackdrop: false,
      moveStationsWithLine: true,
      themePreset: 'taipei',
    },
    lines: createStarterLines(),
    paths: createShowcasePaths(),
    stations: createShowcaseStations(),
    stationGroups: createShowcaseStationGroups(),
    transferFrames: createShowcaseTransferFrames(),
    crossingOverrides: {},
    backdropShapes: {},
    mapWidgets: createDefaultMapWidgets('未命名軌道線網圖'),
    textAnnotations: {},
    compositeTemplates: {},
  };
}
