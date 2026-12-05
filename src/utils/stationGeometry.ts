import type {
  CompositeStationMode,
  CompositeTemplate,
  GridPoint,
  GridSnapStep,
  LabelAnchor,
  ProjectData,
  RailLine,
  RailPath,
  Station,
  StationRole,
  StationVisualStyle,
} from '../types/map';
import {
  getPathEffectiveWidthGrid,
  resolvePathCompositeSpec,
  type ResolvedCompositeLane,
  type ResolvedCompositeSpec,
} from './compositeGeometry';
import { clamp, createId, GRID_UNIT, snapCoord, snapPoint } from './grid';
import type { WorldBox } from './groupGeometry';
import {
  findPointOnPath,
  pointDist,
  pointsEqual,
  projectPointToSegment,
  simplifyOctilinearPoints,
} from './octilinear';
import { rebindOrDetachJunctions } from './pathMutations';

const EPS = 1e-4;

/** 取得所有經過指定網格點的可見路線（自動拆解共線組成路線、去重同線自組合並尊重停靠軌道設定，依 zIndex 由高至低排序） */
export function getLinesPassingThroughPoint(
  point: GridPoint,
  paths: Record<string, RailPath>,
  lines: Record<string, RailLine>,
  tolerance = 0.08,
  compositeTemplates?: Record<string, CompositeTemplate>,
  stoppedLaneIds?: string[]
): RailLine[] {
  const matchedIds = new Set<string>();
  const stopSet =
    stoppedLaneIds && stoppedLaneIds.length > 0
      ? new Set(stoppedLaneIds)
      : null;

  for (const path of Object.values(paths)) {
    if (path.points.length < 2) continue;
    const compSpec = resolvePathCompositeSpec(path, compositeTemplates, lines);

    if (compSpec) {
      if (!compSpec.hasVisibleLane) continue;
      if (!findPointOnPath(point, path, tolerance)) continue;

      const visibleLanes = compSpec.lanes.filter((lane) => lane.visible);
      const filteredLanes =
        stopSet && visibleLanes.some((lane) => stopSet.has(lane.id))
          ? visibleLanes.filter((lane) => stopSet.has(lane.id))
          : visibleLanes;

      for (const lane of filteredLanes) {
        matchedIds.add(lane.lineId);
      }
      continue;
    }

    const line = lines[path.lineId];
    if (!line || !line.visible) continue;
    if (findPointOnPath(point, path, tolerance)) {
      matchedIds.add(line.id);
    }
  }

  return Array.from(matchedIds)
    .map((id) => lines[id])
    .filter((l): l is RailLine => Boolean(l))
    .sort((a, b) => b.zIndex - a.zIndex);
}

/** 共線膠囊車站單顆圓點幾何定義（於垂直切線之旋轉座標系中，沿局部 X 軸排布） */
export interface CompositeStationDot {
  laneId: string;
  lineId: string;
  color: string;
  offsetPx: number;
  dotRadius: number;
}

/** 依單一軌道像素寬度與車站層級計算與合併車站同源之貼齊膠囊幾何尺寸 */
export interface CompositeCapsuleMetrics {
  /** 視覺外徑（含雙側外框，1.0 格普通站嚴格等於 GROUP_OUTER_DIAMETER = 29.44px） */
  outerDiameter: number;
  /** 外框描邊寬度（1.0 格普通站嚴格等於 GROUP_BORDER_WIDTH = 3.2px） */
  strokeWidth: number;
  /** SVG 中心線厚度（outerDiameter - strokeWidth） */
  pillThickness: number;
  /** 端點半圓半徑（pillThickness / 2） */
  pillRadius: number;
  /** 扣除雙側外框後之純白內圓半徑 */
  innerRadius: number;
  /** 內部路線色圓點半徑（1.0 格普通站嚴格等於 6.8px） */
  dotRadius: number;
}

/**
 * 計算與合併車站（StationGroup）完全同源之貼齊膠囊尺寸：
 * - 外徑 = 0.92 × 軌寬（再乘上 minor/normal/terminus 層級倍率），貼齊軌道不外凸
 * - 1.0 格普通站精準對齊 GROUP_OUTER_DIAMETER (29.44px)、GROUP_BORDER_WIDTH (3.2px)、圓點 r = 6.8px
 * - 0.4 ~ 1.5 格自動平滑等比縮放
 */
export function computeCompositeCapsuleMetrics(
  laneWidthPx: number,
  role: StationRole = 'normal',
  style: StationVisualStyle = 'circle-black'
): CompositeCapsuleMetrics {
  const isMinor = style === 'minor';
  const isTerminus = role === 'terminus';
  const roleScale = isMinor ? 0.78 : isTerminus ? 1.07 : 1.0;
  const safeLanePx = Math.max(GRID_UNIT * 0.35, laneWidthPx);

  const outerDiameter = Number(
    clamp(safeLanePx * 0.92 * roleScale, 10.5, safeLanePx * 1.04).toFixed(2)
  );
  const strokeWidth = Number(
    clamp(0.95 + outerDiameter * 0.0764, 1.75, 4.4).toFixed(2)
  );
  const pillThickness = Number(Math.max(4, outerDiameter - strokeWidth).toFixed(2));
  const pillRadius = Number((pillThickness / 2).toFixed(2));
  const innerRadius = Number(Math.max(2, (outerDiameter - strokeWidth * 2) / 2).toFixed(2));
  const dotRadius = Number(Math.max(2.1, innerRadius * 0.59).toFixed(2));

  return {
    outerDiameter,
    strokeWidth,
    pillThickness,
    pillRadius,
    innerRadius,
    dotRadius,
  };
}

/** 共線車站完整向量排版幾何（含自動垂直切線旋轉角、圓點清單、單軌停靠偏移與精準旋轉後世界外接框） */
export interface CompositeStationLayout {
  pathId: string;
  spec: ResolvedCompositeSpec;
  mode: CompositeStationMode;
  /** 該共線路徑所有可見子軌（供右側面板「停靠軌道」勾選清單使用） */
  allVisibleLanes: ResolvedCompositeLane[];
  /** 實際停靠之子軌清單（支援快慢車過站不停） */
  stoppedLanes: ResolvedCompositeLane[];
  /** 是否處於部分軌道停靠（過站不停）模式 */
  hasBypassLanes: boolean;
  /** 實際僅停靠單一子軌（自動改繪單站樣式並偏移至該子軌中心、依該軌寬等比縮放） */
  isSingleStoppedLane: boolean;
  /** 單軌停靠時相對於車站邏輯座標之世界像素偏移量 */
  singleLaneOffsetWorldX: number;
  singleLaneOffsetWorldY: number;
  /** 單軌停靠時所停靠子軌之寬度（單位：格） */
  singleLaneWidthGrid: number;
  /** 右手單位法向量（與軌道切線垂直，供展開實體子軌錨點使用） */
  normalX: number;
  normalY: number;
  /** 右手法向角度（度）：膠囊局部 +X 軸沿此角對齊共線法向，自動垂直 0°/90°/±45° 軌道 */
  normalAngleDeg: number;
  /** 膠囊視覺外徑（含外框，px） */
  outerDiameter: number;
  /** 膠囊起訖 X（局部旋轉座標，px） */
  pillX0: number;
  pillX1: number;
  pillLength: number;
  /** 膠囊中心線厚度（沿軌道切線方向，px）與圓角半徑 */
  pillThickness: number;
  pillRadius: number;
  strokeWidth: number;
  /** 停靠子軌圓點定義（僅 dotted-pill 繪製） */
  dots: CompositeStationDot[];
  /** 精準旋轉後之世界座標外接框（供 LabelsLayer 避讓與匯出邊界使用） */
  worldBox: WorldBox;
}

function normVec(dx: number, dy: number): { x: number; y: number } {
  const l = Math.hypot(dx, dy);
  return l > EPS ? { x: dx / l, y: dy / l } : { x: 1, y: 0 };
}

/**
 * 解析位於共線路徑上之車站膠囊幾何：
 * - 若車站同時座落於多條共線端點交界（例如三線縮兩線分岔站），優先涵蓋可見子軌數最多／最寬者
 * - 自動貼合 0° / 90° / ±45° 軌道切線法向（位於折角頂點時自動採角平分線法向）
 * - 膠囊外徑、框線與圓點全面對齊合併車站貼齊比例（端點圓弧與最外停靠圓點嚴格同心）
 * - 若僅停靠 1 條子軌，自動標記 isSingleStoppedLane 退回單站樣式並偏移至該軌中心
 */
export function resolveCompositeStationLayout(
  station: Pick<Station, 'x' | 'y' | 'role' | 'style' | 'compositeMode' | 'stoppedLaneIds'>,
  paths: Record<string, RailPath>,
  lines: Record<string, RailLine>,
  compositeTemplates?: Record<string, CompositeTemplate>,
  tolerance = 0.08
): CompositeStationLayout | null {
  let best: {
    path: RailPath;
    spec: ResolvedCompositeSpec;
    visibleLanes: ResolvedCompositeLane[];
    hit: { segmentIndex: number; t: number };
  } | null = null;

  for (const path of Object.values(paths)) {
    if (path.points.length < 2) continue;
    const spec = resolvePathCompositeSpec(path, compositeTemplates, lines);
    if (!spec || !spec.hasVisibleLane) continue;
    const hit = findPointOnPath(station, path, tolerance);
    if (!hit) continue;

    const visibleLanes = spec.lanes.filter((lane) => lane.visible);
    if (visibleLanes.length < 2) continue;

    if (
      !best ||
      visibleLanes.length > best.visibleLanes.length ||
      (visibleLanes.length === best.visibleLanes.length &&
        spec.totalWidthGrid > best.spec.totalWidthGrid + 0.001) ||
      (visibleLanes.length === best.visibleLanes.length &&
        Math.abs(spec.totalWidthGrid - best.spec.totalWidthGrid) <= 0.001 &&
        spec.effectiveZIndex > best.spec.effectiveZIndex)
    ) {
      best = { path, spec, visibleLanes, hit };
    }
  }

  if (!best) return null;

  const { path, spec, visibleLanes, hit } = best;
  const pts = path.points;
  const segCount = path.closed ? pts.length : pts.length - 1;
  const segIdx = clamp(hit.segmentIndex, 0, Math.max(0, segCount - 1));
  const a = pts[segIdx];
  const b = pts[(segIdx + 1) % pts.length];
  let tangent = normVec(b.x - a.x, b.y - a.y);

  // 若車站正好落在折角頂點上，採前後兩段之角平分切線方向，讓膠囊嚴格沿同心圓弧徑向排布
  if (hit.t <= 0.02 && (segIdx > 0 || path.closed)) {
    const prevIdx = segIdx > 0 ? segIdx - 1 : segCount - 1;
    const prevA = pts[prevIdx];
    const prevB = pts[(prevIdx + 1) % pts.length];
    const prevTan = normVec(prevB.x - prevA.x, prevB.y - prevA.y);
    const sumX = prevTan.x + tangent.x;
    const sumY = prevTan.y + tangent.y;
    if (Math.hypot(sumX, sumY) > 0.05) {
      tangent = normVec(sumX, sumY);
    }
  } else if (hit.t >= 0.98 && (segIdx < segCount - 1 || path.closed)) {
    const nextIdx = (segIdx + 1) % segCount;
    const nextA = pts[nextIdx];
    const nextB = pts[(nextIdx + 1) % pts.length];
    const nextTan = normVec(nextB.x - nextA.x, nextB.y - nextA.y);
    const sumX = tangent.x + nextTan.x;
    const sumY = tangent.y + nextTan.y;
    if (Math.hypot(sumX, sumY) > 0.05) {
      tangent = normVec(sumX, sumY);
    }
  }

  // SVG 座標系 (+x 右, +y 下) 中，行進方向之右側法向量 nR = (-ty, tx)
  const nR = { x: -tangent.y, y: tangent.x };
  const normalAngleRad = Math.atan2(nR.y, nR.x);
  const normalAngleDeg = (normalAngleRad * 180) / Math.PI;
  const cosA = Math.cos(normalAngleRad);
  const sinA = Math.sin(normalAngleRad);

  // 解析實際停靠軌道（支援快慢車過站不停；無設定或全數失效時預設全軌停靠）
  const stopSet =
    station.stoppedLaneIds && station.stoppedLaneIds.length > 0
      ? new Set(station.stoppedLaneIds)
      : null;
  const matchedStopped =
    stopSet !== null
      ? visibleLanes.filter((lane) => stopSet.has(lane.id))
      : visibleLanes;
  const stoppedLanes =
    matchedStopped.length > 0 ? matchedStopped : visibleLanes;
  const hasBypassLanes = stoppedLanes.length < visibleLanes.length;
  const isSingleStoppedLane = stoppedLanes.length === 1;

  const mode: CompositeStationMode = station.compositeMode ?? 'dotted-pill';
  const isTerminus = station.role === 'terminus';

  // 依停靠子軌寬度計算貼齊膠囊參考寬度（等寬時即為子軌寬；混寬時以平均寬度並限制不於細外軌過度突出）
  let minCenterPx = Infinity;
  let maxCenterPx = -Infinity;
  let sumWidthPx = 0;
  let firstLane = stoppedLanes[0];
  let lastLane = stoppedLanes[stoppedLanes.length - 1];
  for (const lane of stoppedLanes) {
    sumWidthPx += lane.widthPx;
    if (lane.offsetPx < minCenterPx) {
      minCenterPx = lane.offsetPx;
      firstLane = lane;
    }
    if (lane.offsetPx > maxCenterPx) {
      maxCenterPx = lane.offsetPx;
      lastLane = lane;
    }
  }
  const avgWidthPx = sumWidthPx / stoppedLanes.length;
  const minOuterWidthPx = Math.min(firstLane.widthPx, lastLane.widthPx);
  const refLaneWidthPx = isSingleStoppedLane
    ? firstLane.widthPx
    : Math.min(avgWidthPx, minOuterWidthPx * 1.12);

  const metrics = computeCompositeCapsuleMetrics(
    refLaneWidthPx,
    station.role,
    station.style
  );
  const { outerDiameter, strokeWidth, pillThickness, pillRadius } = metrics;

  // 膠囊兩端半圓與最外停靠圓點中心嚴格同心（與合併車站 computePillGeometry 相同幾何）
  const pillX0 = minCenterPx - pillRadius;
  const pillX1 = maxCenterPx + pillRadius;
  const pillLength = Math.max(pillThickness, pillX1 - pillX0);

  // 膠囊內圓點尺寸統一協調，並受相鄰停靠軌中心距保護絕不互撞
  let minAdjSpacing = Infinity;
  for (let i = 1; i < stoppedLanes.length; i++) {
    minAdjSpacing = Math.min(
      minAdjSpacing,
      Math.abs(stoppedLanes[i].offsetPx - stoppedLanes[i - 1].offsetPx)
    );
  }
  const uniformDotRadius = Number(
    Math.min(
      metrics.dotRadius,
      Number.isFinite(minAdjSpacing)
        ? Math.max(2.0, minAdjSpacing * 0.36)
        : metrics.dotRadius
    ).toFixed(2)
  );
  const dots: CompositeStationDot[] = stoppedLanes.map((lane) => ({
    laneId: lane.id,
    lineId: lane.lineId,
    color: lane.line.color,
    offsetPx: lane.offsetPx,
    dotRadius: uniformDotRadius,
  }));

  const wx = station.x * GRID_UNIT;
  const wy = station.y * GRID_UNIT;
  const singleLaneOffsetWorldX = isSingleStoppedLane
    ? Number((firstLane.offsetPx * cosA).toFixed(2))
    : 0;
  const singleLaneOffsetWorldY = isSingleStoppedLane
    ? Number((firstLane.offsetPx * sinA).toFixed(2))
    : 0;
  const singleLaneWidthGrid = isSingleStoppedLane ? firstLane.widthGrid : 1;

  // 精準計算世界座標 AABB 外接框（單軌停靠時以偏移後單站半徑計算；多軌膠囊以旋轉後圓角膠囊計算）
  let worldBox: WorldBox;
  if (isSingleStoppedLane) {
    const rFactor =
      station.style === 'minor'
        ? 0.3
        : station.style === 'interchange-ring'
          ? isTerminus
            ? 0.6
            : 0.56
          : isTerminus
            ? 0.5
            : 0.46;
    const halfR = firstLane.widthPx * rFactor + 1.5;
    const cx = wx + singleLaneOffsetWorldX;
    const cy = wy + singleLaneOffsetWorldY;
    worldBox = {
      minX: cx - halfR,
      maxX: cx + halfR,
      minY: cy - halfR,
      maxY: cy + halfR,
    };
  } else {
    const localCenter = (pillX0 + pillX1) / 2;
    const halfLen = pillLength / 2;
    const halfCap = outerDiameter / 2;
    const segHalf = Math.max(0, halfLen - pillRadius);
    const worldCenterX = wx + localCenter * cosA;
    const worldCenterY = wy + localCenter * sinA;
    const halfExtentX = segHalf * Math.abs(cosA) + halfCap + 1.5;
    const halfExtentY = segHalf * Math.abs(sinA) + halfCap + 1.5;
    worldBox = {
      minX: worldCenterX - halfExtentX,
      maxX: worldCenterX + halfExtentX,
      minY: worldCenterY - halfExtentY,
      maxY: worldCenterY + halfExtentY,
    };
  }

  return {
    pathId: path.id,
    spec,
    mode,
    allVisibleLanes: visibleLanes,
    stoppedLanes,
    hasBypassLanes,
    isSingleStoppedLane,
    singleLaneOffsetWorldX,
    singleLaneOffsetWorldY,
    singleLaneWidthGrid,
    normalX: nR.x,
    normalY: nR.y,
    normalAngleDeg,
    outerDiameter,
    pillX0,
    pillX1,
    pillLength,
    pillThickness,
    pillRadius,
    strokeWidth,
    dots,
    worldBox,
  };
}

/** 將一點投影並沿八方位線段對齊到嚴格落於該線段上的網格步進點 */
function snapPointOntoOctilinearSegment(
  raw: GridPoint,
  a: GridPoint,
  b: GridPoint,
  step: GridSnapStep
): GridPoint {
  const proj = projectPointToSegment(raw, a, b);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);

  // 純水平線段
  if (ay <= EPS) {
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    return {
      x: clamp(snapCoord(proj.point.x, step), minX, maxX),
      y: a.y,
    };
  }
  // 純垂直線段
  if (ax <= EPS) {
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    return {
      x: a.x,
      y: clamp(snapCoord(proj.point.y, step), minY, maxY),
    };
  }
  // 純 ±45° 斜線段：沿 X 步進並以同增量計算 Y，保證 100% 落於斜線上且對齊網格
  if (Math.abs(ax - ay) <= 0.02) {
    const sx = dx > 0 ? 1 : -1;
    const sy = dy > 0 ? 1 : -1;
    const rawOffset = (proj.point.x - a.x) * sx;
    const snappedOffset = clamp(snapCoord(rawOffset, step), 0, ax);
    return {
      x: roundGrid(a.x + sx * snappedOffset),
      y: roundGrid(a.y + sy * snappedOffset),
    };
  }

  // 非標準角度線段（例如手動拉頂點後）：直接回傳吸附或投影點
  return snapPoint(proj.point, step);
}

export interface LineSnapResult {
  point: GridPoint;
  isOnLine: boolean;
  hitPathId: string | null;
  passingLines: RailLine[];
}

/**
 * 放站與拖曳車站用：偵測游標是否靠近既有單線或寬共線走廊，若靠近則自動磁吸至線上的合法網格點
 */
export function findNearestGridPointOnLines(
  rawGrid: GridPoint,
  paths: Record<string, RailPath>,
  lines: Record<string, RailLine>,
  step: GridSnapStep,
  thresholdGrid = 0.62,
  compositeTemplates?: Record<string, CompositeTemplate>
): LineSnapResult {
  let bestPoint: GridPoint | null = null;
  let bestPathId: string | null = null;
  let bestDist = Infinity;

  for (const path of Object.values(paths)) {
    if (path.points.length < 2) continue;
    const compSpec = resolvePathCompositeSpec(path, compositeTemplates, lines);
    if (compSpec) {
      if (!compSpec.hasVisibleLane) continue;
    } else {
      const line = lines[path.lineId];
      if (!line || !line.visible) continue;
    }

    const effectiveThreshold = Math.max(
      thresholdGrid,
      getPathEffectiveWidthGrid(path, compositeTemplates, lines) / 2 + 0.25
    );

    const pts = path.points;
    const segCount = path.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < segCount; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const proj = projectPointToSegment(rawGrid, a, b);
      if (proj.dist > effectiveThreshold) continue;

      const snappedOnSeg = snapPointOntoOctilinearSegment(rawGrid, a, b, step);
      const distToCursor = pointDist(rawGrid, snappedOnSeg);
      if (distToCursor < bestDist) {
        bestDist = distToCursor;
        bestPoint = snappedOnSeg;
        bestPathId = path.id;
      }
    }
  }

  if (bestPoint) {
    return {
      point: bestPoint,
      isOnLine: true,
      hitPathId: bestPathId,
      passingLines: getLinesPassingThroughPoint(
        bestPoint,
        paths,
        lines,
        0.08,
        compositeTemplates
      ),
    };
  }

  const freeSnapped = snapPoint(rawGrid, step);
  const passingLines = getLinesPassingThroughPoint(
    freeSnapped,
    paths,
    lines,
    0.08,
    compositeTemplates
  );
  return {
    point: freeSnapped,
    isOnLine: passingLines.length > 0,
    hitPathId: null,
    passingLines,
  };
}

/** 掃描周圍 8 方位是否有路線經過，自動挑選最空曠的預設站名方位 */
const ANCHOR_VECTORS: { anchor: LabelAnchor; dx: number; dy: number; cardinal: boolean }[] = [
  { anchor: 'N', dx: 0, dy: -1, cardinal: true },
  { anchor: 'S', dx: 0, dy: 1, cardinal: true },
  { anchor: 'E', dx: 1, dy: 0, cardinal: true },
  { anchor: 'W', dx: -1, dy: 0, cardinal: true },
  { anchor: 'NE', dx: 0.707, dy: -0.707, cardinal: false },
  { anchor: 'NW', dx: -0.707, dy: -0.707, cardinal: false },
  { anchor: 'SE', dx: 0.707, dy: 0.707, cardinal: false },
  { anchor: 'SW', dx: -0.707, dy: 0.707, cardinal: false },
];

export function suggestBestLabelAnchor(
  point: GridPoint,
  paths: Record<string, RailPath>
): LabelAnchor {
  const pathList = Object.values(paths).filter((p) => p.points.length >= 2);
  let bestAnchor: LabelAnchor = 'N';
  let bestScore = -Infinity;

  for (const item of ANCHOR_VECTORS) {
    const probe1: GridPoint = {
      x: point.x + item.dx * 0.55,
      y: point.y + item.dy * 0.55,
    };
    const probe2: GridPoint = {
      x: point.x + item.dx * 1.15,
      y: point.y + item.dy * 1.15,
    };

    let minClearance = 2.0;
    for (const p of pathList) {
      const pts = p.points;
      const segCount = p.closed ? pts.length : pts.length - 1;
      for (let i = 0; i < segCount; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        const d1 = projectPointToSegment(probe1, a, b).dist;
        const d2 = projectPointToSegment(probe2, a, b).dist;
        minClearance = Math.min(minClearance, d1, d2 * 1.15);
      }
    }

    // 主軸方向優先（水平線挑上/下，垂直線挑左/右），北與東微幅優先符合閱讀習慣
    const cardinalBonus = item.cardinal ? 0.14 : 0;
    const readOrderBonus =
      item.anchor === 'N' ? 0.05 : item.anchor === 'E' ? 0.04 : item.anchor === 'S' ? 0.03 : 0;
    const score = minClearance + cardinalBonus + readOrderBonus;

    if (score > bestScore) {
      bestScore = score;
      bestAnchor = item.anchor;
    }
  }

  return bestAnchor;
}

export interface ResolvedStationLineBadge {
  lineId: string;
  code: string;
  color: string;
  line: RailLine;
}

/** 依單站自訂之 lineCodeOrder 排序經過路線（未列於順序中者維持原 zIndex 由高至低接續） */
export function sortStationPassingLines(
  station: Pick<Station, 'lineCodeOrder'>,
  passingLines: RailLine[]
): RailLine[] {
  const order = station.lineCodeOrder;
  if (!order || order.length === 0 || passingLines.length <= 1) {
    return passingLines;
  }
  const rankMap = new Map<string, number>();
  order.forEach((lid, idx) => {
    if (!rankMap.has(lid)) rankMap.set(lid, idx);
  });
  return [...passingLines].sort((a, b) => {
    const ra = rankMap.get(a.id);
    const rb = rankMap.get(b.id);
    if (ra != null && rb != null) return ra - rb;
    if (ra != null) return -1;
    if (rb != null) return 1;
    return b.zIndex - a.zIndex;
  });
}

/**
 * 讀取車站在指定路線上所儲存的自訂編號（供右側編輯欄與解析邏輯共用）。
 * 若 lineCodes 已有此路線鍵（含刻意留空 ""），以該值為準；
 * 否則向下相容讀取舊版單一 badgeCode（多線時以最長相符路線代號前綴優先配對）。
 */
export function getStationStoredLineCode(
  station: Pick<Station, 'badgeCode' | 'lineCodes'>,
  line: RailLine,
  passingLines: RailLine[]
): string {
  if (
    station.lineCodes &&
    Object.prototype.hasOwnProperty.call(station.lineCodes, line.id)
  ) {
    return station.lineCodes[line.id] ?? '';
  }

  const legacy = station.badgeCode.trim().toUpperCase();
  if (!legacy) return '';

  let bestLineId: string | null = null;
  let bestPrefixLen = -1;
  for (const candidate of passingLines) {
    const prefix = candidate.code.trim().toUpperCase();
    if (prefix && legacy.startsWith(prefix) && prefix.length > bestPrefixLen) {
      bestPrefixLen = prefix.length;
      bestLineId = candidate.id;
    }
  }
  if (bestLineId === line.id) {
    return legacy;
  }
  if (!bestLineId && passingLines.length === 1) {
    return legacy;
  }
  return '';
}

/** 取得車站在指定路線上的最終顯示編號（留空時自動退回顯示路線代號） */
export function resolveStationLineCode(
  station: Pick<Station, 'badgeCode' | 'lineCodes'>,
  line: RailLine,
  passingLines: RailLine[]
): string {
  const stored = getStationStoredLineCode(station, line, passingLines).trim();
  if (stored) return stored.toUpperCase();
  return (line.code.trim() || line.name.slice(0, 2) || 'ST').toUpperCase();
}

/** 依單站自訂順序解析所有經過路線之編號徽章（供北捷方格車站與站名徽章共用） */
export function resolveStationLineBadges(
  station: Pick<Station, 'badgeCode' | 'lineCodes' | 'lineCodeOrder'>,
  passingLines: RailLine[]
): ResolvedStationLineBadge[] {
  const ordered = sortStationPassingLines(station, passingLines);
  return ordered.map((line) => ({
    lineId: line.id,
    code: resolveStationLineCode(station, line, ordered),
    color: line.color,
    line,
  }));
}

/** 依指定路線在全圖既有車站中掃描最大編號並產生下一號（例如 BL01、G03） */
function generateNextCodeForSingleLine(
  line: RailLine,
  stations: Record<string, Station>
): string {
  const prefix = line.code.trim().toUpperCase();
  if (!prefix) return '';

  let maxNum = 0;
  for (const st of Object.values(stations)) {
    const explicit = st.lineCodes?.[line.id]?.trim().toUpperCase();
    const candidates: string[] = [];
    if (explicit) {
      candidates.push(explicit);
    } else if (
      (!st.lineCodes ||
        !Object.prototype.hasOwnProperty.call(st.lineCodes, line.id)) &&
      st.badgeCode.trim()
    ) {
      candidates.push(st.badgeCode.trim().toUpperCase());
    }

    for (const code of candidates) {
      if (!code.startsWith(prefix)) continue;
      const rest = code.slice(prefix.length);
      const match = /^(\d+)/.exec(rest);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!Number.isNaN(num) && num > maxNum) {
          maxNum = num;
        }
      }
    }
  }
  return `${prefix}${String(maxNum + 1).padStart(2, '0')}`;
}

/** 放站用：針對每一條經過的路線分別產生建議車站編號 */
export function generateNextLineCodes(
  passingLines: RailLine[],
  stations: Record<string, Station>
): { badgeCode: string; lineCodes: Record<string, string> } {
  const lineCodes: Record<string, string> = {};
  let firstCode = '';

  for (const line of passingLines) {
    const nextCode = generateNextCodeForSingleLine(line, stations);
    if (nextCode) {
      lineCodes[line.id] = nextCode;
      if (!firstCode) firstCode = nextCode;
    }
  }

  return { badgeCode: firstCode, lineCodes };
}

/** 依經過之主路線自動產生建議車站編號（例如 BL01、O02） */
export function generateNextBadgeCode(
  passingLines: RailLine[],
  stations: Record<string, Station>
): string {
  return generateNextLineCodes(passingLines, stations).badgeCode;
}

/* ============================================================================
   「站間線路刪除工具 (X)」核心演算法：沿路徑搜尋前後最近車站／分岔點並精準刪除區段
   ============================================================================ */

export interface SpanBoundary {
  /** 沿路徑累積弧長（單位：格） */
  s: number;
  point: GridPoint;
  kind: 'station' | 'junction' | 'endpoint';
  label?: string;
}

export interface StationSpanHit {
  pathId: string;
  lineId: string;
  closed: boolean;
  totalLen: number;
  startBoundary: SpanBoundary;
  endBoundary: SpanBoundary;
  /** 將被刪除的精確區間折線點列（供紅色高亮預覽） */
  spanPoints: GridPoint[];
  /** 若為閉合環線且少於 2 個邊界則整條刪除 */
  isFullDelete: boolean;
}

/** 計算路徑上每段累積弧長表 */
function buildArcLengthTable(pts: GridPoint[], closed: boolean) {
  const segCount = closed ? pts.length : pts.length - 1;
  const segLens: number[] = [];
  const cum: number[] = [0];
  let total = 0;
  for (let i = 0; i < segCount; i++) {
    const l = pointDist(pts[i], pts[(i + 1) % pts.length]);
    segLens.push(l);
    total += l;
    cum.push(total);
  }
  return { segCount, segLens, cum, total };
}

/** 由累積弧長 s 取回路徑上的精確點座標 */
function samplePointAtArcLength(
  pts: GridPoint[],
  cum: number[],
  segLens: number[],
  s: number
): GridPoint {
  const segCount = segLens.length;
  const total = cum[segCount];
  const clamped = clamp(s, 0, total);
  for (let i = 0; i < segCount; i++) {
    if (clamped <= cum[i + 1] + EPS || i === segCount - 1) {
      const l = segLens[i];
      const t = l > EPS ? clamp((clamped - cum[i]) / l, 0, 1) : 0;
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      return {
        x: roundGrid(a.x + (b.x - a.x) * t),
        y: roundGrid(a.y + (b.y - a.y) * t),
      };
    }
  }
  return pts[pts.length - 1];
}

/** 擷取開放路徑從弧長 sA 到 sB（0 <= sA < sB <= total）的完整子折線（含中間所有轉折頂點） */
function extractOpenSubPolyline(
  pts: GridPoint[],
  cum: number[],
  segLens: number[],
  sA: number,
  sB: number
): GridPoint[] {
  if (sB - sA <= 0.03) return [];
  const out: GridPoint[] = [samplePointAtArcLength(pts, cum, segLens, sA)];
  const segCount = segLens.length;
  for (let i = 1; i < segCount; i++) {
    if (cum[i] > sA + 0.03 && cum[i] < sB - 0.03) {
      out.push({ ...pts[i] });
    }
  }
  out.push(samplePointAtArcLength(pts, cum, segLens, sB));
  return simplifyOctilinearPoints(out, false);
}

/** 擷取閉合環線從 sA 順向繞至 sB（若 sB < sA 則跨越起點 0）之子折線 */
function extractClosedArcPolyline(
  pts: GridPoint[],
  cum: number[],
  segLens: number[],
  sA: number,
  sB: number
): GridPoint[] {
  const total = cum[segLens.length];
  if (sA < sB) {
    return extractOpenSubPolyline(pts, cum, segLens, sA, sB);
  }
  const part1 = extractOpenSubPolyline(pts, cum, segLens, sA, total);
  const part2 = extractOpenSubPolyline(pts, cum, segLens, 0, sB);
  return simplifyOctilinearPoints([...part1, ...part2], false);
}

/**
 * 針對指定路徑與游標命中位置，沿路徑前後搜尋最近的「車站」或「純線路分岔點」邊界，
 * 回傳將被刪除的精確站間區間。
 */
export function findStationSpanOnPath(
  path: RailPath,
  rawHitGrid: GridPoint,
  allPaths: Record<string, RailPath>,
  stations: Record<string, Station>
): StationSpanHit | null {
  const pts = path.points;
  if (pts.length < 2) return null;
  const closed = Boolean(path.closed);
  const { segCount, segLens, cum, total } = buildArcLengthTable(pts, closed);
  if (total <= EPS) return null;

  // 1) 計算游標投影在路徑上的弧長 sHit
  let bestDist = Infinity;
  let sHit = 0;
  for (let i = 0; i < segCount; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const proj = projectPointToSegment(rawHitGrid, a, b);
    if (proj.dist < bestDist) {
      bestDist = proj.dist;
      sHit = cum[i] + proj.t * segLens[i];
    }
  }

  // 2) 蒐集此路徑上所有邊界停靠點（車站、純線路分岔交會點、開放路徑端點）
  const rawBoundaries: SpanBoundary[] = [];

  if (!closed) {
    rawBoundaries.push({
      s: 0,
      point: { ...pts[0] },
      kind: 'endpoint',
      label: '端點',
    });
    rawBoundaries.push({
      s: total,
      point: { ...pts[pts.length - 1] },
      kind: 'endpoint',
      label: '端點',
    });
  }

  // 加入落在此路徑上的所有車站
  for (const st of Object.values(stations)) {
    const match = findPointOnPath(st, path, 0.1);
    if (match) {
      const s = cum[match.segmentIndex] + match.t * segLens[match.segmentIndex];
      rawBoundaries.push({
        s,
        point: { x: st.x, y: st.y },
        kind: 'station',
        label: st.label.name || '車站',
      });
    }
  }

  // 加入所有與此路徑相接之同線純線路分岔交會點
  for (const other of Object.values(allPaths)) {
    if (other.id === path.id || other.lineId !== path.lineId || other.points.length < 2) {
      continue;
    }
    const candidatePts: GridPoint[] = [
      other.points[0],
      other.points[other.points.length - 1],
    ];
    for (const jPt of candidatePts) {
      const match = findPointOnPath(jPt, path, 0.1);
      if (match) {
        const s = cum[match.segmentIndex] + match.t * segLens[match.segmentIndex];
        rawBoundaries.push({
          s,
          point: { ...jPt },
          kind: 'junction',
          label: '分岔交會點',
        });
      }
    }
  }

  // 依弧長排序並合併幾乎重合的邊界（車站優先於交會點，交會點優先於端點）
  const priority = { station: 3, junction: 2, endpoint: 1 } as const;
  rawBoundaries.sort((a, b) => a.s - b.s);
  const boundaries: SpanBoundary[] = [];
  for (const b of rawBoundaries) {
    const prev = boundaries[boundaries.length - 1];
    if (prev && Math.abs(b.s - prev.s) <= 0.08) {
      if (priority[b.kind] > priority[prev.kind]) {
        boundaries[boundaries.length - 1] = b;
      }
    } else {
      boundaries.push(b);
    }
  }
  // 閉合環線檢查首尾 0 與 total 重合
  if (
    closed &&
    boundaries.length > 1 &&
    Math.abs(total - boundaries[boundaries.length - 1].s + boundaries[0].s) <= 0.08
  ) {
    const first = boundaries[0];
    const last = boundaries[boundaries.length - 1];
    if (priority[last.kind] > priority[first.kind]) {
      boundaries[0] = { ...last, s: 0 };
    }
    boundaries.pop();
  }

  // 3) 計算包夾 sHit 的前後兩邊界
  if (closed) {
    if (boundaries.length < 2) {
      return {
        pathId: path.id,
        lineId: path.lineId,
        closed: true,
        totalLen: total,
        startBoundary: boundaries[0] ?? {
          s: 0,
          point: pts[0],
          kind: 'endpoint',
          label: '環線',
        },
        endBoundary: boundaries[0] ?? {
          s: total,
          point: pts[0],
          kind: 'endpoint',
          label: '環線',
        },
        spanPoints: [...pts, pts[0]],
        isFullDelete: true,
      };
    }

    let startIdx = boundaries.length - 1;
    for (let i = 0; i < boundaries.length; i++) {
      if (boundaries[i].s <= sHit + EPS) {
        startIdx = i;
      }
    }
    const endIdx = (startIdx + 1) % boundaries.length;
    const startB = boundaries[startIdx];
    const endB = boundaries[endIdx];
    const spanPoints = extractClosedArcPolyline(pts, cum, segLens, startB.s, endB.s);
    return {
      pathId: path.id,
      lineId: path.lineId,
      closed: true,
      totalLen: total,
      startBoundary: startB,
      endBoundary: endB,
      spanPoints,
      isFullDelete: false,
    };
  }

  // 開放路徑
  if (boundaries.length < 2) return null;
  let idx = 0;
  for (let i = 0; i < boundaries.length - 1; i++) {
    if (sHit >= boundaries[i].s - EPS && sHit <= boundaries[i + 1].s + EPS) {
      idx = i;
      break;
    }
  }
  const startB = boundaries[idx];
  const endB = boundaries[idx + 1];
  const spanPoints = extractOpenSubPolyline(pts, cum, segLens, startB.s, endB.s);

  return {
    pathId: path.id,
    lineId: path.lineId,
    closed: false,
    totalLen: total,
    startBoundary: startB,
    endBoundary: endB,
    spanPoints,
    isFullDelete: startB.s <= 0.05 && total - endB.s <= 0.05,
  };
}

function copyPathVisualAttrs(path: RailPath): Partial<RailPath> {
  return {
    ...(path.widthOverride !== undefined
      ? { widthOverride: path.widthOverride }
      : {}),
    ...(path.compositeTemplateId !== undefined
      ? { compositeTemplateId: path.compositeTemplateId }
      : {}),
    ...(path.compositeDetached !== undefined
      ? { compositeDetached: path.compositeDetached }
      : {}),
    ...(path.composite
      ? {
          composite: {
            ...path.composite,
            lanes: path.composite.lanes.map((lane) => ({ ...lane })),
          },
        }
      : {}),
    ...(path.compositeReversed !== undefined
      ? { compositeReversed: path.compositeReversed }
      : {}),
    ...(path.compositeAlignmentOverride
      ? {
          compositeAlignmentOverride: { ...path.compositeAlignmentOverride },
        }
      : {}),
  };
}

/** 執行「刪除前後兩站／分岔點之間線路」並完整保留兩端車站與剩餘路徑 */
export function applyDeleteStationSpan(
  prev: ProjectData,
  span: StationSpanHit
): ProjectData {
  const path = prev.paths[span.pathId];
  if (!path || path.points.length < 2) return prev;

  const nextPaths: Record<string, RailPath> = { ...prev.paths };
  delete nextPaths[path.id];

  const { cum, segLens, total } = buildArcLengthTable(
    path.points,
    Boolean(path.closed)
  );
  const replacementIds: string[] = [];

  if (span.isFullDelete) {
    return rebindOrDetachJunctions(
      { ...prev, paths: nextPaths },
      path.id,
      []
    );
  }

  if (path.closed) {
    // 環線剪掉兩站間一段 → 保留互補的開放弧段
    const remainPts = extractClosedArcPolyline(
      path.points,
      cum,
      segLens,
      span.endBoundary.s,
      span.startBoundary.s
    );
    if (remainPts.length >= 2) {
      nextPaths[path.id] = {
        ...path,
        points: remainPts,
        closed: undefined,
        segmentOverrides: undefined,
      };
      replacementIds.push(path.id);
    }
    return rebindOrDetachJunctions(
      { ...prev, paths: nextPaths },
      path.id,
      replacementIds
    );
  }

  // 開放路徑：分別擷取前段 [0 -> startBoundary] 與後段 [endBoundary -> total]
  const prefixPts =
    span.startBoundary.s > 0.05
      ? extractOpenSubPolyline(path.points, cum, segLens, 0, span.startBoundary.s)
      : [];
  const suffixPts =
    total - span.endBoundary.s > 0.05
      ? extractOpenSubPolyline(path.points, cum, segLens, span.endBoundary.s, total)
      : [];

  if (prefixPts.length >= 2 && !pointsEqual(prefixPts[0], prefixPts[prefixPts.length - 1])) {
    nextPaths[path.id] = {
      ...path,
      points: prefixPts,
      endJunction: null,
      segmentOverrides: undefined,
    };
    replacementIds.push(path.id);
  }

  if (suffixPts.length >= 2 && !pointsEqual(suffixPts[0], suffixPts[suffixPts.length - 1])) {
    const suffixId = replacementIds.length === 0 ? path.id : createId('path');
    nextPaths[suffixId] = {
      id: suffixId,
      lineId: path.lineId,
      points: suffixPts,
      startJunction: null,
      endJunction: path.endJunction ?? null,
      ...copyPathVisualAttrs(path),
    };
    replacementIds.push(suffixId);
  }

  return rebindOrDetachJunctions(
    { ...prev, paths: nextPaths },
    path.id,
    replacementIds
  );
}

/**
 * 執行「站間切段轉獨立路徑（供共線工具 C 單獨調適兩站間區段）」：
 * 完整保留前後段原路徑與兩端車站，將點選的站間區段拆出為獨立路徑並回傳其 ID。
 */
export function applySplitStationSpan(
  prev: ProjectData,
  span: StationSpanHit
): { project: ProjectData; targetPathId: string } {
  const path = prev.paths[span.pathId];
  if (!path || path.points.length < 2) {
    return { project: prev, targetPathId: span.pathId };
  }

  // 若區段即為整條路徑，無須切割直接回傳原路徑 ID
  if (span.isFullDelete) {
    return { project: prev, targetPathId: path.id };
  }

  const nextPaths: Record<string, RailPath> = { ...prev.paths };
  delete nextPaths[path.id];

  const { cum, segLens, total } = buildArcLengthTable(
    path.points,
    Boolean(path.closed)
  );
  const replacementIds: string[] = [];
  const visualAttrs = copyPathVisualAttrs(path);

  if (path.closed) {
    // 環線切出目標站間區段＋保留互補開放弧段
    const remainPts = extractClosedArcPolyline(
      path.points,
      cum,
      segLens,
      span.endBoundary.s,
      span.startBoundary.s
    );
    const spanPts = span.spanPoints;
    if (remainPts.length >= 2) {
      nextPaths[path.id] = {
        ...path,
        points: remainPts,
        closed: undefined,
        segmentOverrides: undefined,
      };
      replacementIds.push(path.id);
    }

    const targetPathId = replacementIds.length === 0 ? path.id : createId('path');
    nextPaths[targetPathId] = {
      id: targetPathId,
      lineId: path.lineId,
      points: spanPts,
      startJunction: null,
      endJunction: null,
      ...visualAttrs,
    };
    replacementIds.push(targetPathId);

    return {
      project: rebindOrDetachJunctions(
        { ...prev, paths: nextPaths },
        path.id,
        replacementIds
      ),
      targetPathId,
    };
  }

  // 開放路徑：切出前段 [0 -> startBoundary]、目標區段 [start -> end]、後段 [end -> total]
  const prefixPts =
    span.startBoundary.s > 0.05
      ? extractOpenSubPolyline(path.points, cum, segLens, 0, span.startBoundary.s)
      : [];
  const suffixPts =
    total - span.endBoundary.s > 0.05
      ? extractOpenSubPolyline(path.points, cum, segLens, span.endBoundary.s, total)
      : [];
  const spanPts = span.spanPoints;

  const hasPrefix =
    prefixPts.length >= 2 &&
    !pointsEqual(prefixPts[0], prefixPts[prefixPts.length - 1]);
  const hasSuffix =
    suffixPts.length >= 2 &&
    !pointsEqual(suffixPts[0], suffixPts[suffixPts.length - 1]);

  if (hasPrefix) {
    nextPaths[path.id] = {
      ...path,
      points: prefixPts,
      endJunction: null,
      segmentOverrides: undefined,
    };
    replacementIds.push(path.id);
  }

  const targetPathId = hasPrefix ? createId('path') : path.id;
  nextPaths[targetPathId] = {
    id: targetPathId,
    lineId: path.lineId,
    points: spanPts,
    startJunction: hasPrefix ? null : path.startJunction ?? null,
    endJunction: hasSuffix ? null : path.endJunction ?? null,
    ...visualAttrs,
  };
  replacementIds.push(targetPathId);

  if (hasSuffix) {
    const suffixId = createId('path');
    nextPaths[suffixId] = {
      id: suffixId,
      lineId: path.lineId,
      points: suffixPts,
      startJunction: null,
      endJunction: path.endJunction ?? null,
      ...visualAttrs,
    };
    replacementIds.push(suffixId);
  }

  return {
    project: rebindOrDetachJunctions(
      { ...prev, paths: nextPaths },
      path.id,
      replacementIds
    ),
    targetPathId,
  };
}

function roundGrid(v: number): number {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}
