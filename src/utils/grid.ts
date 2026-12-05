import type { GridPoint, GridSnapStep, Viewport } from '../types/map';

/** 1 個邏輯網格對應的 SVG 基礎單位像素 */
export const GRID_UNIT = 32;

/** 畫布縮放上下限（5% ~ 500%） */
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 5.0;

/** 限制數值於指定區間 */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 依指定網格步進（1.0 或 0.5）對齊單一座標軸，消除浮點誤差 */
export function snapCoord(value: number, step: GridSnapStep): number {
  const snapped = Math.round(value / step) * step;
  // 避免出現 -0 或微小浮點尾數
  return Object.is(snapped, -0) ? 0 : Math.round(snapped * 100) / 100;
}

/** 依指定網格步進對齊二維點 */
export function snapPoint(point: GridPoint, step: GridSnapStep): GridPoint {
  return {
    x: snapCoord(point.x, step),
    y: snapCoord(point.y, step),
  };
}

/** 邏輯網格座標轉 SVG 世界座標 */
export function gridToWorld(point: GridPoint): { x: number; y: number } {
  return {
    x: point.x * GRID_UNIT,
    y: point.y * GRID_UNIT,
  };
}

/** SVG 容器內像素座標轉為邏輯網格座標（尚未吸附） */
export function clientOffsetToGrid(
  localX: number,
  localY: number,
  viewport: Viewport
): GridPoint {
  const worldX = (localX - viewport.offsetX) / viewport.zoom;
  const worldY = (localY - viewport.offsetY) / viewport.zoom;
  return {
    x: worldX / GRID_UNIT,
    y: worldY / GRID_UNIT,
  };
}

/** 格式化網格座標字串（整數不顯示小數點，半格顯示 .5） */
export function formatGridValue(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

/** 產生唯一 ID（純前端輕量實作） */
export function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const time = Date.now().toString(36).slice(-4);
  return `${prefix}_${time}${rand}`;
}

/** 預設畫布淺色原底與深色夜視底色 */
export const CANVAS_BG_LIGHT = '#FAFBFD';
export const CANVAS_BG_DARK = '#0F172A';

/** 解析十六進位色碼為相對亮度（WCAG 0 ~ 1），無法解析時回傳 1（視同淺色） */
export function getHexLuminance(hex: string): number {
  const cleaned = hex.replace('#', '').trim();
  let r = 255;
  let g = 255;
  let b = 255;
  if (cleaned.length === 3) {
    r = parseInt(cleaned[0] + cleaned[0], 16);
    g = parseInt(cleaned[1] + cleaned[1], 16);
    b = parseInt(cleaned[2] + cleaned[2], 16);
  } else if (cleaned.length >= 6) {
    r = parseInt(cleaned.slice(0, 2), 16);
    g = parseInt(cleaned.slice(2, 4), 16);
    b = parseInt(cleaned.slice(4, 6), 16);
  } else {
    return 1;
  }
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return 1;
  const toLinear = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/** 判斷畫布背景色是否屬於深色系（用於自動反轉網格、站名、圖例與中性車站配色） */
export function isDarkBackground(hex: string): boolean {
  return getHexLuminance(hex) < 0.26;
}

export interface CanvasPalette {
  isDark: boolean;
  gridMinorLine: string;
  gridMajorLine: string;
  gridDot: string;
  gridHalfDotMajor: string;
  gridHalfDotMinor: string;
  exportGridMinorLine: string;
  exportGridMajorLine: string;
  exportGridDot: string;
  originMarker: string;
  labelPrimary: string;
  labelSecondary: string;
  hollowInnerFill: string;
  stationNeutralStroke: string;
  stationNeutralFill: string;
  stationBadgeDivider: string;
  stationStandaloneBadgeFill: string;
  widgetCardBg: string;
  widgetCardBgOpaque: string;
  widgetCardBorder: string;
  widgetCardShadow: string;
  widgetDivider: string;
  widgetTitleText: string;
  widgetSecondaryText: string;
  widgetMutedText: string;
  widgetAccentHeaderBg: string;
  widgetAccentHeaderText: string;
  widgetAccentHeaderSub: string;
  compassRing: string;
  compassPrimaryFill: string;
  compassSecondaryFill: string;
  compassTertiaryFill: string;
  compassSecondaryStroke: string;
  selectionStroke: string;
}

/** 依畫布背景色自動推導高對比向量渲染色盤（畫布與 SVG/PNG 匯出共用） */
export function getCanvasPalette(backgroundColor: string): CanvasPalette {
  const dark = isDarkBackground(backgroundColor);
  if (dark) {
    return {
      isDark: true,
      gridMinorLine: 'rgba(148, 163, 184, 0.16)',
      gridMajorLine: 'rgba(148, 163, 184, 0.30)',
      gridDot: 'rgba(148, 163, 184, 0.38)',
      gridHalfDotMajor: 'rgba(251, 191, 36, 0.50)',
      gridHalfDotMinor: 'rgba(251, 191, 36, 0.36)',
      exportGridMinorLine: 'rgba(148, 163, 184, 0.16)',
      exportGridMajorLine: 'rgba(148, 163, 184, 0.30)',
      exportGridDot: 'rgba(148, 163, 184, 0.38)',
      originMarker: '#94A3B8',
      labelPrimary: '#F1F5F9',
      labelSecondary: '#94A3B8',
      hollowInnerFill: backgroundColor,
      stationNeutralStroke: '#F1F5F9',
      stationNeutralFill: '#0F172A',
      stationBadgeDivider: '#0F172A',
      stationStandaloneBadgeFill: '#334155',
      widgetCardBg: 'rgba(15, 23, 42, 0.92)',
      widgetCardBgOpaque: '#1E293B',
      widgetCardBorder: '#334155',
      widgetCardShadow: 'rgba(0, 0, 0, 0.35)',
      widgetDivider: '#334155',
      widgetTitleText: '#F8FAFC',
      widgetSecondaryText: '#CBD5E1',
      widgetMutedText: '#94A3B8',
      widgetAccentHeaderBg: '#1E293B',
      widgetAccentHeaderText: '#F8FAFC',
      widgetAccentHeaderSub: '#94A3B8',
      compassRing: '#475569',
      compassPrimaryFill: '#F1F5F9',
      compassSecondaryFill: '#475569',
      compassTertiaryFill: '#334155',
      compassSecondaryStroke: '#94A3B8',
      selectionStroke: '#38BDF8',
    };
  }

  return {
    isDark: false,
    gridMinorLine: 'rgba(148, 163, 184, 0.28)',
    gridMajorLine: 'rgba(100, 116, 139, 0.34)',
    gridDot: 'rgba(100, 116, 139, 0.42)',
    gridHalfDotMajor: 'rgba(217, 119, 6, 0.42)',
    gridHalfDotMinor: 'rgba(217, 119, 6, 0.34)',
    exportGridMinorLine: 'rgba(100, 116, 139, 0.17)',
    exportGridMajorLine: 'rgba(100, 116, 139, 0.34)',
    exportGridDot: 'rgba(100, 116, 139, 0.42)',
    originMarker: '#64748B',
    labelPrimary: '#0F172A',
    labelSecondary: '#475569',
    hollowInnerFill: '#FFFFFF',
    stationNeutralStroke: '#0F172A',
    stationNeutralFill: '#FFFFFF',
    stationBadgeDivider: '#FFFFFF',
    stationStandaloneBadgeFill: '#1E293B',
    widgetCardBg: 'rgba(255, 255, 255, 0.96)',
    widgetCardBgOpaque: '#FFFFFF',
    widgetCardBorder: '#CBD5E1',
    widgetCardShadow: 'rgba(15, 23, 42, 0.06)',
    widgetDivider: '#E2E8F0',
    widgetTitleText: '#0F172A',
    widgetSecondaryText: '#475569',
    widgetMutedText: '#64748B',
    widgetAccentHeaderBg: '#0F172A',
    widgetAccentHeaderText: '#FFFFFF',
    widgetAccentHeaderSub: '#94A3B8',
    compassRing: '#CBD5E1',
    compassPrimaryFill: '#0F172A',
    compassSecondaryFill: '#CBD5E1',
    compassTertiaryFill: '#E2E8F0',
    compassSecondaryStroke: '#475569',
    selectionStroke: '#0E62C6',
  };
}

