import type { GridPoint, GridSnapStep, Viewport } from '../types/map';

/** 1 個邏輯網格對應的 SVG 基礎單位像素 */
export const GRID_UNIT = 32;

/** 畫布縮放上下限 */
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 4.0;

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
