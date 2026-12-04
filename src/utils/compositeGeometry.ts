import type {
  CompositeAlignmentMode,
  CompositeAlignmentOverride,
  CompositeLane,
  CompositeSpec,
  CompositeTemplate,
  GridPoint,
  LineVisualStyle,
  RailLine,
  RailPath,
} from '../types/map';
import { clamp, createId, GRID_UNIT } from './grid';
import {
  compileLinePaths,
  mergeArcLengthGaps,
  type ArcLengthGap,
  type PathPrimitive,
  type Vec2,
} from './pathGeometry';

const EPS = 1e-4;

/** 共線單一子軌寬度上下限（單位：格；0.4 格 = 12.8px，保證圓點膠囊車站內每顆圓點皆清晰獨立） */
export const MIN_COMPOSITE_LANE_WIDTH = 0.4;
export const MAX_COMPOSITE_LANE_WIDTH = 1.5;

/** 單線個別路徑自由寬度上下限（單位：格） */
export const MIN_SINGLE_PATH_WIDTH = 0.35;
export const MAX_SINGLE_PATH_WIDTH = 1.8;

/** 共線相鄰子軌間細縫寬度上限（單位：格） */
export const MAX_COMPOSITE_LANE_GAP = 0.12;

/** 共線子軌常用寬度快捷選項（單位：格） */
export const COMPOSITE_LANE_WIDTH_PRESETS = [0.4, 0.5, 0.7, 0.85, 1.0] as const;

/** 單線自由寬度常用快捷選項（單位：格） */
export const SINGLE_PATH_WIDTH_PRESETS = [0.4, 0.5, 0.7, 0.85, 1.0, 1.25] as const;

function fmt(n: number): string {
  return Math.abs(n) < 1e-6 ? '0' : Number(n.toFixed(2)).toString();
}

function round2(n: number): number {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function sub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

function scale(v: Vec2, s: number): Vec2 {
  return { x: v.x * s, y: v.y * s };
}

function len(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}

function normalize(v: Vec2): Vec2 {
  const l = len(v);
  return l > EPS ? { x: v.x / l, y: v.y / l } : { x: 0, y: 0 };
}

/** 限制共線子軌寬度在 [0.4, 1.5] 格內（精準至 0.01 格） */
export function clampCompositeLaneWidth(width: number): number {
  return round2(
    clamp(
      Number.isFinite(width) ? width : 0.5,
      MIN_COMPOSITE_LANE_WIDTH,
      MAX_COMPOSITE_LANE_WIDTH
    )
  );
}

/** 限制單線個別路徑自由寬度在 [0.35, 1.8] 格內 */
export function clampSinglePathWidth(width: number): number {
  return round2(
    clamp(
      Number.isFinite(width) ? width : 1,
      MIN_SINGLE_PATH_WIDTH,
      MAX_SINGLE_PATH_WIDTH
    )
  );
}

/** 限制軌間細縫寬度在 [0, 0.12] 格內 */
export function clampCompositeLaneGap(gap: number): number {
  return round2(
    clamp(Number.isFinite(gap) ? gap : 0, 0, MAX_COMPOSITE_LANE_GAP)
  );
}

/** 建立新的共線子軌道項目（預設採原線寬並受下限 0.4 格保護） */
export function createCompositeLane(
  lineId: string,
  width = 0.5,
  styleOverride?: LineVisualStyle
): CompositeLane {
  return {
    id: createId('lane'),
    lineId,
    width: clampCompositeLaneWidth(width),
    ...(styleOverride ? { styleOverride } : {}),
  };
}

/** 已解析之單一子軌道幾何與視覺屬性 */
export interface ResolvedCompositeLane {
  id: string;
  index: number;
  lineId: string;
  line: RailLine;
  widthGrid: number;
  widthPx: number;
  /** 相對於路徑中心線之法向中心偏移（單位：格；正值往行進方向右側） */
  offsetGrid: number;
  /** 相對於路徑中心線之法向中心偏移（單位：世界像素） */
  offsetPx: number;
  /** 子軌左緣偏移（格） */
  leftEdgeGrid: number;
  /** 子軌右緣偏移（格） */
  rightEdgeGrid: number;
  /** 生效之視覺線型（保留單軌覆寫或即時連動原路線） */
  effectiveStyle: LineVisualStyle;
  styleOverride?: LineVisualStyle;
  /** 是否可見（即時跟隨原路線 line.visible） */
  visible: boolean;
}

/** 單一路徑解析後之完整共線組態（已整合模板連動、翻轉與單段對齊覆寫） */
export interface ResolvedCompositeSpec {
  lanes: ResolvedCompositeLane[];
  laneGapGrid: number;
  laneGapPx: number;
  alignment: CompositeAlignmentMode;
  alignmentLaneIndex: number;
  lateralOffsetGrid: number;
  /** 整束共線總寬度（單位：格） */
  totalWidthGrid: number;
  /** 整束共線總寬度（單位：世界像素） */
  totalWidthPx: number;
  /** 整束視覺中心相對於路徑邏輯中心線之偏移（格） */
  ribbonCenterOffsetGrid: number;
  /** 整束視覺中心相對於路徑邏輯中心線之偏移（世界像素） */
  ribbonCenterOffsetPx: number;
  /** 整束最左外緣相對於路徑中心線之偏移（格） */
  minEdgeGrid: number;
  /** 整束最右外緣相對於路徑中心線之偏移（格） */
  maxEdgeGrid: number;
  /** 目前是否連動某共線模板 */
  isLinkedToTemplate: boolean;
  templateId: string | null;
  templateName: string | null;
  /** 視覺圖層排序（取所有可見組成路線之最高 zIndex） */
  effectiveZIndex: number;
  /** 是否任一組成路線啟用過橋白描邊 */
  bridgeHalo: boolean;
  /** 是否至少有一條可見子軌道 */
  hasVisibleLane: boolean;
}

/** 計算給定 CompositeSpec 對應之各子軌偏移與總寬度 */
export function resolveCompositeSpecMetrics(
  spec: CompositeSpec,
  lines: Record<string, RailLine>,
  options?: {
    reversed?: boolean;
    alignmentOverride?: CompositeAlignmentOverride | null;
    isLinkedToTemplate?: boolean;
    templateId?: string | null;
    templateName?: string | null;
  }
): ResolvedCompositeSpec | null {
  const validRawLanes = spec.lanes.filter((lane) => Boolean(lines[lane.lineId]));
  if (validRawLanes.length < 2) return null;

  const reversed = Boolean(options?.reversed);
  const orderedLanes = reversed ? [...validRawLanes].reverse() : validRawLanes;
  const n = orderedLanes.length;

  const laneGapGrid = clampCompositeLaneGap(spec.laneGap);
  const widths = orderedLanes.map((l) => clampCompositeLaneWidth(l.width));

  // 先從左緣 0 起算每條子軌中心與總寬度
  const centersFromLeft: number[] = [];
  const leftEdgesFromLeft: number[] = [];
  const rightEdgesFromLeft: number[] = [];
  let cursor = 0;
  for (let i = 0; i < n; i++) {
    leftEdgesFromLeft.push(cursor);
    centersFromLeft.push(cursor + widths[i] / 2);
    rightEdgesFromLeft.push(cursor + widths[i]);
    cursor += widths[i] + (i < n - 1 ? laneGapGrid : 0);
  }
  const totalWidthGrid = round2(cursor);

  // 解析對齊基準（若未單獨覆寫對齊且有反轉，自動鏡像鎖定之軌道索引以鎖住同一條實體線）
  const ovAlign = options?.alignmentOverride ?? null;
  const alignment: CompositeAlignmentMode = ovAlign?.alignment ?? spec.alignment ?? 'center';
  let rawLaneIdx =
    ovAlign !== null
      ? ovAlign.alignmentLaneIndex ?? 0
      : reversed && spec.alignment === 'lane'
        ? n - 1 - clamp(spec.alignmentLaneIndex ?? 0, 0, n - 1)
        : spec.alignmentLaneIndex ?? 0;
  const alignmentLaneIndex = clamp(Math.floor(rawLaneIdx), 0, n - 1);

  const lateralOffsetGrid = round2(
    ovAlign !== null
      ? ovAlign.lateralOffset ?? 0
      : reversed
        ? -(spec.lateralOffset ?? 0)
        : spec.lateralOffset ?? 0
  );

  let anchorFromLeft = totalWidthGrid / 2;
  if (alignment === 'left-edge') {
    anchorFromLeft = 0;
  } else if (alignment === 'right-edge') {
    anchorFromLeft = totalWidthGrid;
  } else if (alignment === 'lane') {
    anchorFromLeft = centersFromLeft[alignmentLaneIndex] ?? totalWidthGrid / 2;
  }

  let maxZ = -Infinity;
  let bridgeHalo = false;
  let hasVisibleLane = false;

  const resolvedLanes: ResolvedCompositeLane[] = orderedLanes.map((lane, idx) => {
    const line = lines[lane.lineId];
    const widthGrid = widths[idx];
    const offsetGrid = centersFromLeft[idx] - anchorFromLeft + lateralOffsetGrid;
    const leftEdgeGrid = leftEdgesFromLeft[idx] - anchorFromLeft + lateralOffsetGrid;
    const rightEdgeGrid = rightEdgesFromLeft[idx] - anchorFromLeft + lateralOffsetGrid;
    const visible = line.visible;
    if (visible) {
      hasVisibleLane = true;
      if (line.zIndex > maxZ) maxZ = line.zIndex;
      if (line.bridgeHalo) bridgeHalo = true;
    }
    return {
      id: lane.id,
      index: idx,
      lineId: lane.lineId,
      line,
      widthGrid,
      widthPx: widthGrid * GRID_UNIT,
      offsetGrid,
      offsetPx: offsetGrid * GRID_UNIT,
      leftEdgeGrid,
      rightEdgeGrid,
      effectiveStyle: lane.styleOverride ?? line.style,
      styleOverride: lane.styleOverride,
      visible,
    };
  });

  if (maxZ === -Infinity) {
    maxZ = resolvedLanes.reduce((acc, l) => Math.max(acc, l.line.zIndex), 0);
  }

  const minEdgeGrid = -anchorFromLeft + lateralOffsetGrid;
  const maxEdgeGrid = totalWidthGrid - anchorFromLeft + lateralOffsetGrid;
  const ribbonCenterOffsetGrid = (minEdgeGrid + maxEdgeGrid) / 2;

  return {
    lanes: resolvedLanes,
    laneGapGrid,
    laneGapPx: laneGapGrid * GRID_UNIT,
    alignment,
    alignmentLaneIndex,
    lateralOffsetGrid,
    totalWidthGrid,
    totalWidthPx: totalWidthGrid * GRID_UNIT,
    ribbonCenterOffsetGrid,
    ribbonCenterOffsetPx: ribbonCenterOffsetGrid * GRID_UNIT,
    minEdgeGrid,
    maxEdgeGrid,
    isLinkedToTemplate: Boolean(options?.isLinkedToTemplate),
    templateId: options?.templateId ?? null,
    templateName: options?.templateName ?? null,
    effectiveZIndex: maxZ,
    bridgeHalo,
    hasVisibleLane,
  };
}

/** 解析某條 RailPath 目前生效之共線組態（非共線路徑回傳 null） */
export function resolvePathCompositeSpec(
  path: RailPath,
  templates: Record<string, CompositeTemplate> | undefined,
  lines: Record<string, RailLine>
): ResolvedCompositeSpec | null {
  const tpl =
    path.compositeTemplateId && !path.compositeDetached
      ? templates?.[path.compositeTemplateId] ?? null
      : null;

  if (tpl) {
    return resolveCompositeSpecMetrics(tpl, lines, {
      reversed: path.compositeReversed,
      alignmentOverride: path.compositeAlignmentOverride,
      isLinkedToTemplate: true,
      templateId: tpl.id,
      templateName: tpl.name,
    });
  }

  if (path.composite && path.composite.lanes.length >= 2) {
    const linkedRefTpl = path.compositeTemplateId
      ? templates?.[path.compositeTemplateId] ?? null
      : null;
    return resolveCompositeSpecMetrics(path.composite, lines, {
      reversed: false,
      alignmentOverride: null,
      isLinkedToTemplate: false,
      templateId: linkedRefTpl?.id ?? path.compositeTemplateId ?? null,
      templateName: linkedRefTpl?.name ?? null,
    });
  }

  return null;
}

/** 判斷一條路徑是否為有效的共線路徑 */
export function isCompositePath(
  path: RailPath,
  templates: Record<string, CompositeTemplate> | undefined,
  lines: Record<string, RailLine>
): boolean {
  return resolvePathCompositeSpec(path, templates, lines) !== null;
}

/** 取得路徑實際代表之唯一組成路線 ID 陣列（同線自組合自動去重，供車站與圖例使用） */
export function getPathConstituentLineIds(
  path: RailPath,
  templates: Record<string, CompositeTemplate> | undefined,
  lines: Record<string, RailLine>,
  onlyVisible = true
): string[] {
  const resolved = resolvePathCompositeSpec(path, templates, lines);
  if (!resolved) {
    const line = lines[path.lineId];
    if (!line || (onlyVisible && !line.visible)) return [];
    return [line.id];
  }

  const seen = new Set<string>();
  const ids: string[] = [];
  for (const lane of resolved.lanes) {
    if (onlyVisible && !lane.visible) continue;
    if (!seen.has(lane.lineId)) {
      seen.add(lane.lineId);
      ids.push(lane.lineId);
    }
  }
  return ids;
}

/** 取得單條路徑之有效視覺寬度（格）：共線回傳總寬度，單線回傳路徑自由覆寫或所屬路線寬度 */
export function getPathEffectiveWidthGrid(
  path: RailPath,
  templates: Record<string, CompositeTemplate> | undefined,
  lines: Record<string, RailLine>
): number {
  const resolved = resolvePathCompositeSpec(path, templates, lines);
  if (resolved) return resolved.totalWidthGrid;
  if (path.widthOverride !== undefined && Number.isFinite(path.widthOverride)) {
    return clampSinglePathWidth(path.widthOverride);
  }
  return lines[path.lineId]?.width ?? 1;
}

/**
 * 偏移後之精準幾何圖元（保留原始中心線弧長區間 centerSStart/centerSEnd，
 * 讓立體交叉斷口可精準沿中心線法向垂直切齊全部子軌道！）
 */
export type OffsetPathPrimitive =
  | {
      kind: 'line';
      from: Vec2;
      to: Vec2;
      length: number;
      segTag: string;
      segIndex: number;
      centerSStart: number;
      centerSEnd: number;
    }
  | {
      kind: 'arc';
      from: Vec2;
      to: Vec2;
      center: Vec2;
      radius: number;
      startAngle: number;
      deltaAngle: number;
      sweep: 0 | 1;
      length: number;
      segTag: string;
      segIndex: number;
      centerSStart: number;
      centerSEnd: number;
    };

/**
 * 將中心線精準圖元列（直線＋圓弧）沿法向平移 offsetPx（正值為行進方向右側）：
 * - 直線段嚴格平行平移，±45° 斜線完全緊貼無 √2 誤差
 * - 圓角轉折偏移為嚴格同心圓弧（外彎半徑增大、內彎半徑縮小）
 * - 內彎半徑縮至 <= 1px 時自動計算精準內角交點回退（Miter Pullback），徹底消除迴圈打結
 */
export function offsetPathPrimitives(
  primitives: PathPrimitive[],
  offsetPx: number,
  closed = false
): OffsetPathPrimitive[] {
  if (primitives.length === 0) return [];

  if (Math.abs(offsetPx) < 0.05) {
    return primitives.map((p) =>
      p.kind === 'line'
        ? {
            kind: 'line',
            from: { ...p.from },
            to: { ...p.to },
            length: p.length,
            segTag: p.segTag,
            segIndex: p.segIndex,
            centerSStart: p.sStart,
            centerSEnd: p.sEnd,
          }
        : {
            kind: 'arc',
            from: { ...p.from },
            to: { ...p.to },
            center: { ...p.center },
            radius: p.radius,
            startAngle: p.startAngle,
            deltaAngle: p.deltaAngle,
            sweep: p.sweep,
            length: p.length,
            segTag: p.segTag,
            segIndex: p.segIndex,
            centerSStart: p.sStart,
            centerSEnd: p.sEnd,
          }
    );
  }

  const m = primitives.length;
  // 記錄每段直線首尾因相鄰內彎圓弧崩塌而需回退的距離（Miter Pullback）
  const trimStart = new Array<number>(m).fill(0);
  const trimEnd = new Array<number>(m).fill(0);
  const arcCollapsed = new Array<boolean>(m).fill(false);
  const arcNewRadius = new Array<number>(m).fill(0);

  for (let i = 0; i < m; i++) {
    const prim = primitives[i];
    if (prim.kind !== 'arc') continue;

    // sweep === 1（右轉，圓心在右側 +nR）→ R' = R - offsetPx
    // sweep === 0（左轉，圓心在左側 -nR）→ R' = R + offsetPx
    const rPrime = prim.sweep === 1 ? prim.radius - offsetPx : prim.radius + offsetPx;
    arcNewRadius[i] = rPrime;

    if (rPrime <= 0.1) {
      arcCollapsed[i] = true;
      const halfAngle = Math.min(Math.PI * 0.48, Math.abs(prim.deltaAngle) / 2);
      const pullback = Math.max(0, -rPrime) * Math.tan(halfAngle);

      const prevIdx = i > 0 ? i - 1 : closed ? m - 1 : -1;
      const nextIdx = i < m - 1 ? i + 1 : closed ? 0 : -1;
      if (prevIdx >= 0 && primitives[prevIdx].kind === 'line') {
        trimEnd[prevIdx] += pullback;
      }
      if (nextIdx >= 0 && primitives[nextIdx].kind === 'line') {
        trimStart[nextIdx] += pullback;
      }
    }
  }

  const result: OffsetPathPrimitive[] = [];

  for (let i = 0; i < m; i++) {
    const prim = primitives[i];

    if (prim.kind === 'line') {
      const dir = normalize(sub(prim.to, prim.from));
      if (len(dir) <= EPS) continue;
      // SVG 座標 (+x 右, +y 下) 之右側法向量 nR = (-ty, tx)
      const nR: Vec2 = { x: -dir.y, y: dir.x };
      const shift = scale(nR, offsetPx);

      const maxTrim = Math.max(0, prim.length - 0.5);
      let ts = Math.max(0, trimStart[i]);
      let te = Math.max(0, trimEnd[i]);
      if (ts + te > maxTrim && ts + te > EPS) {
        const ratio = maxTrim / (ts + te);
        ts *= ratio;
        te *= ratio;
      }

      const from = add(add(prim.from, shift), scale(dir, ts));
      const to = add(add(prim.to, shift), scale(dir, -te));
      const nextLen = len(sub(to, from));
      if (nextLen <= 0.05) continue;

      result.push({
        kind: 'line',
        from,
        to,
        length: nextLen,
        segTag: prim.segTag,
        segIndex: prim.segIndex,
        centerSStart: prim.sStart,
        centerSEnd: prim.sEnd,
      });
    } else {
      if (arcCollapsed[i]) {
        // 內彎圓弧已收斂為精準交點，省略圓弧圖元由相鄰直線直接於 Miter 點相接
        continue;
      }
      const rPrime = arcNewRadius[i];
      const startAng = prim.startAngle;
      const endAng = prim.startAngle + prim.deltaAngle;
      const from: Vec2 = {
        x: prim.center.x + Math.cos(startAng) * rPrime,
        y: prim.center.y + Math.sin(startAng) * rPrime,
      };
      const to: Vec2 = {
        x: prim.center.x + Math.cos(endAng) * rPrime,
        y: prim.center.y + Math.sin(endAng) * rPrime,
      };
      const nextLen = rPrime * Math.abs(prim.deltaAngle);
      if (nextLen <= 0.05) continue;

      result.push({
        kind: 'arc',
        from,
        to,
        center: { ...prim.center },
        radius: rPrime,
        startAngle: prim.startAngle,
        deltaAngle: prim.deltaAngle,
        sweep: prim.sweep,
        length: nextLen,
        segTag: prim.segTag,
        segIndex: prim.segIndex,
        centerSStart: prim.sStart,
        centerSEnd: prim.sEnd,
      });
    }
  }

  return result;
}

/** 計算偏移圖元於參數 u ∈ [0, 1] 處之精準世界座標 */
export function evalOffsetPrimitivePoint(
  prim: OffsetPathPrimitive,
  u: number
): Vec2 {
  const t = clamp(u, 0, 1);
  if (prim.kind === 'line') {
    return {
      x: prim.from.x + (prim.to.x - prim.from.x) * t,
      y: prim.from.y + (prim.to.y - prim.from.y) * t,
    };
  }
  const ang = prim.startAngle + prim.deltaAngle * t;
  return {
    x: prim.center.x + Math.cos(ang) * prim.radius,
    y: prim.center.y + Math.sin(ang) * prim.radius,
  };
}

/** 將 OffsetPathPrimitive 陣列轉為標準 PathPrimitive 陣列（供立體交叉交點偵測共用） */
export function offsetPrimitivesToPathPrimitives(
  offsetPrims: OffsetPathPrimitive[]
): { primitives: PathPrimitive[]; totalLength: number } {
  const out: PathPrimitive[] = [];
  let curS = 0;
  for (const p of offsetPrims) {
    if (p.kind === 'line') {
      out.push({
        kind: 'line',
        from: p.from,
        to: p.to,
        length: p.length,
        segTag: p.segTag,
        segIndex: p.segIndex,
        sStart: curS,
        sEnd: curS + p.length,
        overrideSegIndex: null,
      });
    } else {
      out.push({
        kind: 'arc',
        from: p.from,
        to: p.to,
        center: p.center,
        radius: p.radius,
        startAngle: p.startAngle,
        deltaAngle: p.deltaAngle,
        sweep: p.sweep,
        length: p.length,
        segTag: p.segTag,
        segIndex: p.segIndex,
        sStart: curS,
        sEnd: curS + p.length,
        overrideSegIndex: null,
      });
    }
    curS += p.length;
  }
  return { primitives: out, totalLength: curS };
}

/**
 * 將偏移圖元列組裝為 SVG path d，並依中心線弧長斷口區間 mergedGaps 垂直切出透明縫隙。
 * 因各子軌皆以中心線參數 u 裁切，多條軌道之立體交叉切口保證嚴格對齊同一法線截面！
 */
export function sliceOffsetPrimitivesToSvgD(
  offsetPrims: OffsetPathPrimitive[],
  totalCenterLength: number,
  closed: boolean,
  mergedGaps: ArcLengthGap[]
): string {
  if (offsetPrims.length === 0 || totalCenterLength <= EPS) return '';

  const keepRanges: ArcLengthGap[] = [];
  let cursor = 0;
  for (const [ga, gb] of mergedGaps) {
    const a = Math.max(0, ga);
    const b = Math.min(totalCenterLength, gb);
    if (a > cursor + 0.1) {
      keepRanges.push([cursor, a]);
    }
    cursor = Math.max(cursor, b);
  }
  if (totalCenterLength > cursor + 0.1) {
    keepRanges.push([cursor, totalCenterLength]);
  }
  if (keepRanges.length === 0) return '';

  // 閉合環線若於 s=0 兩側皆保留，合併成連續單段避免虛線／條紋在起點斷節
  if (
    closed &&
    keepRanges.length >= 2 &&
    keepRanges[0][0] <= 0.15 &&
    keepRanges[keepRanges.length - 1][1] >= totalCenterLength - 0.15
  ) {
    const tail = keepRanges.pop()!;
    keepRanges.unshift(tail);
  }

  const cmds: string[] = [];
  let pen: Vec2 | null = null;
  let firstMovePt: Vec2 | null = null;

  const ensureAt = (p: Vec2) => {
    if (!pen || len(sub(pen, p)) > 0.18) {
      cmds.push(`M ${fmt(p.x)} ${fmt(p.y)}`);
      if (!firstMovePt) firstMovePt = p;
      pen = p;
    }
  };

  for (const [k0, k1] of keepRanges) {
    for (const prim of offsetPrims) {
      const cSpan = prim.centerSEnd - prim.centerSStart;
      if (cSpan <= EPS) continue;
      if (prim.centerSEnd <= k0 + 0.05 || prim.centerSStart >= k1 - 0.05) continue;

      const a = Math.max(k0, prim.centerSStart);
      const b = Math.min(k1, prim.centerSEnd);
      if (b - a <= 0.08) continue;

      const u0 = (a - prim.centerSStart) / cSpan;
      const u1 = (b - prim.centerSStart) / cSpan;
      const pStart = evalOffsetPrimitivePoint(prim, u0);
      const pEnd = evalOffsetPrimitivePoint(prim, u1);

      ensureAt(pStart);
      if (prim.kind === 'line') {
        cmds.push(`L ${fmt(pEnd.x)} ${fmt(pEnd.y)}`);
      } else {
        cmds.push(
          `A ${fmt(prim.radius)} ${fmt(prim.radius)} 0 0 ${prim.sweep} ${fmt(pEnd.x)} ${fmt(pEnd.y)}`
        );
      }
      pen = pEnd;
    }
  }

  // 無斷口之閉合環線加上 Z 讓起終點接合更平滑
  if (
    closed &&
    mergedGaps.length === 0 &&
    cmds.length > 0 &&
    firstMovePt &&
    pen &&
    len(sub(pen, firstMovePt)) <= 1.2
  ) {
    cmds.push('Z');
  }

  return cmds.join(' ');
}

/** 依中心線弧長區間 [sMin, sMax] 擷取單一偏移子軌之局部 SVG d（供平交反轉過橋補丁使用） */
export function sliceOffsetPrimitivesRangeToSvgD(
  offsetPrims: OffsetPathPrimitive[],
  totalCenterLength: number,
  closed: boolean,
  sMin: number,
  sMax: number
): string {
  if (offsetPrims.length === 0 || totalCenterLength <= EPS || sMax <= sMin) {
    return '';
  }

  const ranges: ArcLengthGap[] = [];
  if (closed) {
    if (sMin < 0) {
      ranges.push([Math.max(0, totalCenterLength + sMin), totalCenterLength]);
      ranges.push([0, Math.min(totalCenterLength, sMax)]);
    } else if (sMax > totalCenterLength) {
      ranges.push([Math.max(0, sMin), totalCenterLength]);
      ranges.push([0, Math.min(totalCenterLength, sMax - totalCenterLength)]);
    } else {
      ranges.push([sMin, sMax]);
    }
  } else {
    const a = Math.max(0, sMin);
    const b = Math.min(totalCenterLength, sMax);
    if (b > a + 0.1) ranges.push([a, b]);
  }

  const cmds: string[] = [];
  let pen: Vec2 | null = null;
  const ensureAt = (p: Vec2) => {
    if (!pen || len(sub(pen, p)) > 0.18) {
      cmds.push(`M ${fmt(p.x)} ${fmt(p.y)}`);
      pen = p;
    }
  };

  for (const [r0, r1] of ranges) {
    for (const prim of offsetPrims) {
      const cSpan = prim.centerSEnd - prim.centerSStart;
      if (cSpan <= EPS) continue;
      if (prim.centerSEnd <= r0 + 0.05 || prim.centerSStart >= r1 - 0.05) continue;
      const a = Math.max(r0, prim.centerSStart);
      const b = Math.min(r1, prim.centerSEnd);
      if (b - a <= 0.08) continue;

      const u0 = (a - prim.centerSStart) / cSpan;
      const u1 = (b - prim.centerSStart) / cSpan;
      const pStart = evalOffsetPrimitivePoint(prim, u0);
      const pEnd = evalOffsetPrimitivePoint(prim, u1);
      ensureAt(pStart);
      if (prim.kind === 'line') {
        cmds.push(`L ${fmt(pEnd.x)} ${fmt(pEnd.y)}`);
      } else {
        cmds.push(
          `A ${fmt(prim.radius)} ${fmt(prim.radius)} 0 0 ${prim.sweep} ${fmt(pEnd.x)} ${fmt(pEnd.y)}`
        );
      }
      pen = pEnd;
    }
  }

  return cmds.join(' ');
}

/** 編譯完成之共線單一子軌渲染幾何 */
export interface CompiledCompositeLaneGeometry {
  lane: ResolvedCompositeLane;
  d: string;
  offsetPrimitives: OffsetPathPrimitive[];
  freeStartPt: Vec2 | null;
  freeEndPt: Vec2 | null;
}

/** 編譯完成之整條共線路徑幾何（含各子軌 SVG d、視覺中心包絡線與選取外框） */
export interface CompiledCompositePathGeometry {
  pathId: string;
  spec: ResolvedCompositeSpec;
  lanes: CompiledCompositeLaneGeometry[];
  /** 整束視覺中心線 SVG d（供橋墩白描邊 bridgeHalo 與寬命中熱區使用） */
  ribbonCenterD: string;
  /** 整束未切斷之視覺中心 SVG d（供選取虛線外框使用） */
  fullRibbonCenterD: string;
  /** 中心線原始圖元列 */
  centerPrimitives: PathPrimitive[];
  /** 視覺中心偏移圖元列（已套用 ribbonCenterOffsetPx，供立體交叉與平交補丁對齊） */
  ribbonCenterOffsetPrimitives: OffsetPathPrimitive[];
  totalCenterLength: number;
  closed: boolean;
}

/** 編譯單條共線路徑為完整純向量多軌同心幾何 */
export function compileCompositePath(
  path: RailPath,
  spec: ResolvedCompositeSpec,
  cornerRadiusGrid: number,
  rawGaps?: ArcLengthGap[]
): CompiledCompositePathGeometry | null {
  if (path.points.length < 2) return null;

  // 共線路徑獨立編譯乾淨 8 方位圓弧中心線（不受單線道岔或單段覆寫干擾）
  const cleanPath: RailPath = {
    id: path.id,
    lineId: path.lineId,
    points: path.points,
    closed: path.closed,
  };
  const [compiled] = compileLinePaths([cleanPath], cornerRadiusGrid);
  if (!compiled || compiled.primitives.length === 0) return null;

  const isClosed = Boolean(path.closed);
  const totalCenterLength = compiled.totalLength;
  const mergedGaps =
    rawGaps && rawGaps.length > 0
      ? mergeArcLengthGaps(rawGaps, 0, totalCenterLength, isClosed)
      : [];

  const startGapHit =
    mergedGaps.length > 0 &&
    mergedGaps.some(([a, b]) => 0.1 >= a - 0.1 && 0.1 <= b + 0.1);
  const endGapHit =
    mergedGaps.length > 0 &&
    mergedGaps.some(([a, b]) => {
      const s = Math.max(0, totalCenterLength - 0.1);
      return s >= a - 0.1 && s <= b + 0.1;
    });

  // 計算整束視覺中心線（供 bridgeHalo、命中熱區與選取外框使用）
  const ribbonCenterOffsetPrimitives = offsetPathPrimitives(
    compiled.primitives,
    spec.ribbonCenterOffsetPx,
    isClosed
  );
  const fullRibbonCenterD = sliceOffsetPrimitivesToSvgD(
    ribbonCenterOffsetPrimitives,
    totalCenterLength,
    isClosed,
    []
  );
  const ribbonCenterD =
    mergedGaps.length === 0
      ? fullRibbonCenterD
      : sliceOffsetPrimitivesToSvgD(
          ribbonCenterOffsetPrimitives,
          totalCenterLength,
          isClosed,
          mergedGaps
        );

  // 逐條子軌做精準平行／同心圓弧偏移與立體交叉垂直切縫
  const lanes: CompiledCompositeLaneGeometry[] = spec.lanes.map((lane) => {
    const offsetPrims = offsetPathPrimitives(
      compiled.primitives,
      lane.offsetPx,
      isClosed
    );
    const d = sliceOffsetPrimitivesToSvgD(
      offsetPrims,
      totalCenterLength,
      isClosed,
      mergedGaps
    );
    const firstPrim = offsetPrims[0] ?? null;
    const lastPrim = offsetPrims[offsetPrims.length - 1] ?? null;

    return {
      lane,
      d,
      offsetPrimitives: offsetPrims,
      freeStartPt: !isClosed && !startGapHit && firstPrim ? firstPrim.from : null,
      freeEndPt: !isClosed && !endGapHit && lastPrim ? lastPrim.to : null,
    };
  });

  return {
    pathId: path.id,
    spec,
    lanes,
    ribbonCenterD,
    fullRibbonCenterD,
    centerPrimitives: compiled.primitives,
    ribbonCenterOffsetPrimitives,
    totalCenterLength,
    closed: isClosed,
  };
}

/** 編譯拉線中即時多軌幽靈預覽（供階段 3C 模板拉線即時視覺回饋） */
export function compileCompositePreviewLanes(
  points: GridPoint[],
  spec: CompositeSpec,
  lines: Record<string, RailLine>,
  cornerRadiusGrid: number,
  closed = false,
  reversed = false
): Array<{ lane: ResolvedCompositeLane; d: string }> {
  if (points.length < 2) return [];
  const resolved = resolveCompositeSpecMetrics(spec, lines, { reversed });
  if (!resolved) return [];
  const dummyPath: RailPath = {
    id: '__preview__',
    lineId: resolved.lanes[0].lineId,
    points,
    closed,
  };
  const compiled = compileCompositePath(dummyPath, resolved, cornerRadiusGrid);
  if (!compiled) return [];
  return compiled.lanes
    .filter((item) => item.lane.visible && Boolean(item.d))
    .map((item) => ({ lane: item.lane, d: item.d }));
}

/**
 * 智慧承接對齊計算（三線縮兩線、或共線端點接續拉出新共線時自動消除奇偶錯位）：
 * 比對接點處既有共線路徑與新共線的共同路線，自動計算 exact lateralOffset，
 * 讓所有共同子軌道在接點處以 0 像素誤差無縫接軌！
 */
export function computeSmartContinuationAlignment(
  existingPath: RailPath,
  existingSpec: ResolvedCompositeSpec,
  touchAtExistingEnd: boolean,
  newSpec: CompositeSpec,
  newFirstSegmentDir: Vec2,
  lines: Record<string, RailLine>
): { reversed: boolean; alignmentOverride: CompositeAlignmentOverride } | null {
  if (existingPath.points.length < 2) return null;

  // 計算既有路徑在接觸端點的切線方向（朝向離開既有路徑的方向）
  const pts = existingPath.points;
  const existDir = touchAtExistingEnd
    ? normalize({
        x: pts[pts.length - 1].x - pts[pts.length - 2].x,
        y: pts[pts.length - 1].y - pts[pts.length - 2].y,
      })
    : normalize({
        x: pts[0].x - pts[1].x,
        y: pts[0].y - pts[1].y,
      });

  // 判斷新路徑與既有路徑方向是否同向（若既有路徑是由起點回接，則既有路徑左右相對於新方向要取反）
  const sameDir =
    existDir.x * newFirstSegmentDir.x + existDir.y * newFirstSegmentDir.y >= 0;
  // 若接觸既有路徑起點，既有路徑行進方向朝內，其右側法向相對於向外方向為反向
  const existingNormalSign = (touchAtExistingEnd ? 1 : -1) * (sameDir ? 1 : -1);

  // 嘗試正向與反轉兩種排列，挑選與既有軌道重疊數最多且相對順序最吻合的一組
  let bestCandidate: {
    reversed: boolean;
    score: number;
    anchorLaneIdx: number;
    targetOffsetGrid: number;
  } | null = null;

  for (const reversed of [false, true]) {
    const resolvedNew = resolveCompositeSpecMetrics(newSpec, lines, { reversed });
    if (!resolvedNew) continue;

    // 找出每一條新子軌對應到既有共線的同名軌道偏移量
    const matches: Array<{ newIdx: number; desiredOffset: number }> = [];
    const usedExist = new Set<number>();

    for (const nLane of resolvedNew.lanes) {
      const eIdx = existingSpec.lanes.findIndex(
        (el, i) => !usedExist.has(i) && el.lineId === nLane.lineId
      );
      if (eIdx >= 0) {
        usedExist.add(eIdx);
        matches.push({
          newIdx: nLane.index,
          desiredOffset: existingSpec.lanes[eIdx].offsetGrid * existingNormalSign,
        });
      }
    }

    if (matches.length === 0) continue;

    // 評估此方向下各共同軌道之間距誤差總和（越小表示左右順序越吻合）
    const anchor = matches[0];
    const anchorNewLane = resolvedNew.lanes[anchor.newIdx];
    const shiftNeeded = anchor.desiredOffset - anchorNewLane.offsetGrid;
    let totalErr = 0;
    for (const m of matches) {
      const actual = resolvedNew.lanes[m.newIdx].offsetGrid + shiftNeeded;
      totalErr += Math.abs(actual - m.desiredOffset);
    }
    const score = matches.length * 100 - totalErr * 10;

    if (!bestCandidate || score > bestCandidate.score) {
      bestCandidate = {
        reversed,
        score,
        anchorLaneIdx: anchor.newIdx,
        targetOffsetGrid: round2(anchor.desiredOffset),
      };
    }
  }

  if (!bestCandidate) return null;

  return {
    reversed: bestCandidate.reversed,
    alignmentOverride: {
      alignment: 'lane',
      alignmentLaneIndex: bestCandidate.anchorLaneIdx,
      lateralOffset: bestCandidate.targetOffsetGrid,
    },
  };
}
