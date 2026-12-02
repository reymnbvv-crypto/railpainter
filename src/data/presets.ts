import type { ProjectData, RailLine, StationLabel } from '../types/map';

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

/** 預設內建示範路線組（涵蓋 1.0 / 0.85 / 0.7 與純色／雙色鐵路／空心雙線） */
export function createStarterLines(): Record<string, RailLine> {
  return {
    line_bl: {
      id: 'line_bl',
      name: '藍線（主幹捷運）',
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

/** 建立全新空白專案初始資料 */
export function createInitialProject(): ProjectData {
  return {
    version: 1,
    settings: {
      projectName: '未命名軌道線網圖',
      backgroundColor: '#FAFBFD',
      showGrid: true,
      gridStyle: 'lines',
      cornerRadius: 0.65,
      showSubNames: true,
      moveStationsWithLine: true,
      themePreset: 'taipei',
    },
    lines: createStarterLines(),
    paths: {},
    stations: {},
    stationGroups: {},
    transferFrames: {},
  };
}
