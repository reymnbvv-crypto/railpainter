import type {
  CompositeTemplate,
  CrossingOverride,
  CrossingVisualStyle,
  GridPoint,
  LineVisualStyle,
  MapSettings,
  RailLine,
  RailPath,
  SegmentOverride,
  Station,
} from '../types/map';
import {
  clampSinglePathWidth,
  compileCompositePath,
  offsetPrimitivesToPathPrimitives,
  resolvePathCompositeSpec,
  sliceOffsetPrimitivesRangeToSvgD,
  type CompiledCompositePathGeometry,
  type OffsetPathPrimitive,
} from './compositeGeometry';
import { GRID_UNIT, isDarkBackground } from './grid';
import {
  compileLinePaths,
  evalPrimitivePoint,
  evalPrimitiveTangent,
  slicePrimitivesRangeToSvgD,
  type ArcLengthGap,
  type PathPrimitive,
  type Vec2,
} from './pathGeometry';

const EPS = 1e-5;
/** 與車站中心距離小於等於此網格數時視為有交會站，不列為無站立體交叉 */
const STATION_EXCLUSION_RADIUS_PX = 0.58 * GRID_UNIT;
/** 開放路徑自由端點保護距離（避免終點端點貼線誤判為立體交叉） */
const OPEN_ENDPOINT_MARGIN_PX = 0.35 * GRID_UNIT;
/** 同點多線交會聚類半徑 */
const CLUSTER_RADIUS_PX = 0.45 * GRID_UNIT;

export interface CrossingParticipant {
  /** 穩定參與者識別 ID：`${pathId}:${segTag}` */
  participantId: string;
  pathId: string;
  lineId: string;
  /** 參與此路徑之所有組成路線 ID（單線為 1 筆，共線為不重複組成線清單） */
  constituentLineIds: string[];
  segTag: string;
  segIndex: number;
  /** 交點在該路徑邏輯中心線上之累計弧長（世界像素） */
  s: number;
  /** 交點處之單位切線向量 */
  tangent: Vec2;
  /** 交點處實際生效之線段寬度（世界像素，已計入局部覆寫、路徑自由寬度或共線總寬度） */
  strokeWidthPx: number;
  /** 所屬路線之圖層順序 zIndex */
  lineZIndex: number;
  primitives: PathPrimitive[];
  totalLength: number;
  closed: boolean;
  override?: SegmentOverride;
  widthOverride?: number;
  /** 若此參與者為共線路徑，保存編譯幾何供平交反轉過橋補丁使用 */
  compositeCompiled?: CompiledCompositePathGeometry;
}

export interface DetectedCrossing {
  /** 穩定交會識別鍵（由排序後之 participantId 以 '|' 連接） */
  key: string;
  worldPos: Vec2;
  gridPos: GridPoint;
  /** 由下到上排序之參與者（索引 0 為最底層，末項為最上層） */
  participants: CrossingParticipant[];
  /** 由下到上之 participantId 陣列 */
  order: string[];
  effectiveStyle: CrossingVisualStyle;
  effectiveGap: number;
  hasCustomOverride: boolean;
  override?: CrossingOverride;
}

export interface BridgeWingGraphic {
  crossingKey: string;
  pathsD: string[];
  color: string;
}

export interface FlatOverpassPatch {
  crossingKey: string;
  line: RailLine;
  override?: SegmentOverride;
  widthOverride?: number;
  d: string;
  /** 若上層過橋者為共線路徑，提供各可見子軌之局部補丁路徑 */
  compositeLanes?: Array<{
    line: RailLine;
    style: LineVisualStyle;
    widthPx: number;
    d: string;
  }>;
}

export interface CrossingRenderPlan {
  crossings: DetectedCrossing[];
  /** 每條路徑需切開之透明弧長縫隙區間（pathId -> ArcLengthGap[]） */
  cutMap: Map<string, ArcLengthGap[]>;
  /** 繪製於所有路線上方之高架橋翼線 */
  bridgeWings: BridgeWingGraphic[];
  /** 平交模式且使用者反轉上下順序時之局部上層覆繪補丁 */
  flatPatches: FlatOverpassPatch[];
}

interface ChordSeg {
  a: Vec2;
  b: Vec2;
  u0: number;
  u1: number;
}

interface IndexedPrimitive {
  pathId: string;
  lineId: string;
  constituentLineIds: string[];
  lineZIndex: number;
  closed: boolean;
  hasStartJunction: boolean;
  hasEndJunction: boolean;
  totalLength: number;
  primitives: PathPrimitive[];
  primIndex: number;
  prim: PathPrimitive;
  /** 對應原始中心線弧長起止（共線有偏移時用於精準映射 cutMap 弧長） */
  centerSStart: number;
  centerSEnd: number;
  strokeWidthPx: number;
  override?: SegmentOverride;
  widthOverride?: number;
  compositeCompiled?: CompiledCompositePathGeometry;
  offsetPrim?: OffsetPathPrimitive;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  chords: ChordSeg[];
}

interface RawPairHit {
  worldPos: Vec2;
  partA: CrossingParticipant;
  partB: CrossingParticipant;
}

function fmt(n: number): string {
  return Math.abs(n) < 1e-6 ? '0' : Number(n.toFixed(2)).toString();
}

function cross2(a: Vec2, b: Vec2): number {
  return a.x * b.y - a.y * b.x;
}

function dot2(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** 將單一幾何圖元離散為高精度折弦（直線 1 弦、圓弧約每 7.5° 1 弦，誤差 < 0.06px） */
function buildPrimitiveChords(prim: PathPrimitive): {
  chords: ChordSeg[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  if (prim.kind === 'line') {
    return {
      chords: [{ a: prim.from, b: prim.to, u0: 0, u1: 1 }],
      minX: Math.min(prim.from.x, prim.to.x),
      maxX: Math.max(prim.from.x, prim.to.x),
      minY: Math.min(prim.from.y, prim.to.y),
      maxY: Math.max(prim.from.y, prim.to.y),
    };
  }

  const steps = Math.max(
    4,
    Math.min(12, Math.ceil(Math.abs(prim.deltaAngle) / (Math.PI / 24)))
  );
  const chords: ChordSeg[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  let prev = evalPrimitivePoint(prim, 0);
  minX = maxX = prev.x;
  minY = maxY = prev.y;

  for (let i = 1; i <= steps; i++) {
    const u1 = i / steps;
    const curr = evalPrimitivePoint(prim, u1);
    chords.push({ a: prev, b: curr, u0: (i - 1) / steps, u1 });
    if (curr.x < minX) minX = curr.x;
    if (curr.x > maxX) maxX = curr.x;
    if (curr.y < minY) minY = curr.y;
    if (curr.y > maxY) maxY = curr.y;
    prev = curr;
  }

  return { chords, minX, maxX, minY, maxY };
}

/** 計算兩條線段的精準交點參數 tA, tB ∈ [0, 1]（排除平行／共線） */
function intersectSegments(
  a0: Vec2,
  a1: Vec2,
  b0: Vec2,
  b1: Vec2
): { tA: number; tB: number; point: Vec2 } | null {
  const rx = a1.x - a0.x;
  const ry = a1.y - a0.y;
  const sx = b1.x - b0.x;
  const sy = b1.y - b0.y;
  const denom = rx * sy - ry * sx;

  const rLen = Math.hypot(rx, ry);
  const sLen = Math.hypot(sx, sy);
  if (rLen <= EPS || sLen <= EPS) return null;
  // 夾角過小（近乎平行共線）直接排除
  if (Math.abs(denom) / (rLen * sLen) < 0.08) return null;

  const qpx = b0.x - a0.x;
  const qpy = b0.y - a0.y;
  const tA = (qpx * sy - qpy * sx) / denom;
  const tB = (qpx * ry - qpy * rx) / denom;

  if (tA < -1e-4 || tA > 1 + 1e-4 || tB < -1e-4 || tB > 1 + 1e-4) {
    return null;
  }

  const ctA = Math.max(0, Math.min(1, tA));
  const ctB = Math.max(0, Math.min(1, tB));
  return {
    tA: ctA,
    tB: ctB,
    point: {
      x: a0.x + rx * ctA,
      y: a0.y + ry * ctA,
    },
  };
}

/** 判斷某點是否太靠近開放路徑之自由端點（終點貼線不視為立體交叉） */
function isNearOpenEndpoint(item: IndexedPrimitive, s: number): boolean {
  if (item.closed) return false;
  if (s <= OPEN_ENDPOINT_MARGIN_PX) return true;
  if (item.totalLength - s <= OPEN_ENDPOINT_MARGIN_PX) return true;
  return false;
}

/** 判斷兩條共享相同組成路線之路徑交點是否屬於道岔／共線分合端點銜接 */
function isSameLineJunctionTouch(
  itemA: IndexedPrimitive,
  sA: number,
  itemB: IndexedPrimitive,
  sB: number
): boolean {
  const sharesLine =
    itemA.lineId === itemB.lineId ||
    itemA.constituentLineIds.some((lid) =>
      itemB.constituentLineIds.includes(lid)
    );
  if (!sharesLine) return false;

  if (itemA.pathId === itemB.pathId) {
    // 同一條路徑僅在兩交點弧長相隔夠遠時才視為自我立體交叉
    const directDiff = Math.abs(sA - sB);
    const wrapDiff = itemA.closed
      ? Math.min(directDiff, itemA.totalLength - directDiff)
      : directDiff;
    return wrapDiff < GRID_UNIT * 1.4;
  }

  const junctionMargin = GRID_UNIT * 0.95;
  const aNearEnd =
    !itemA.closed &&
    (sA <= junctionMargin || itemA.totalLength - sA <= junctionMargin);
  const bNearEnd =
    !itemB.closed &&
    (sB <= junctionMargin || itemB.totalLength - sB <= junctionMargin);
  return aNearEnd || bNearEnd;
}

/**
 * 偵測畫布上全部「無車站之路線交會點」並套用使用者覆寫順序與樣式。
 * 注意：即使 settings.showCrossings 為 false，仍會回傳偵測結果供立體交叉工具 O 檢視與編輯。
 */
export function detectNonStationCrossings(
  lines: Record<string, RailLine>,
  paths: Record<string, RailPath>,
  stations: Record<string, Station>,
  settings: MapSettings,
  crossingOverrides: Record<string, CrossingOverride>,
  compositeTemplates?: Record<string, CompositeTemplate>
): DetectedCrossing[] {
  const visibleLines = Object.values(lines)
    .filter((l) => l.visible)
    .sort((a, b) => a.zIndex - b.zIndex);

  const singlePathsByLine = new Map<string, RailPath[]>();
  const compositeEntries: Array<{
    path: RailPath;
    compiled: CompiledCompositePathGeometry;
  }> = [];

  for (const p of Object.values(paths)) {
    if (p.points.length < 2) continue;
    const compSpec = resolvePathCompositeSpec(p, compositeTemplates, lines);
    if (compSpec) {
      if (!compSpec.hasVisibleLane) continue;
      const compiled = compileCompositePath(p, compSpec, settings.cornerRadius);
      if (compiled && compiled.ribbonCenterOffsetPrimitives.length > 0) {
        compositeEntries.push({ path: p, compiled });
      }
      continue;
    }

    const list = singlePathsByLine.get(p.lineId);
    if (list) list.push(p);
    else singlePathsByLine.set(p.lineId, [p]);
  }

  // 1) 建立所有可見單線與共線路徑的精準幾何圖元索引
  const indexed: IndexedPrimitive[] = [];
  for (const line of visibleLines) {
    const linePaths = singlePathsByLine.get(line.id);
    if (!linePaths || linePaths.length === 0) continue;
    const pathMap = new Map(linePaths.map((p) => [p.id, p]));
    const compiled = compileLinePaths(linePaths, settings.cornerRadius);

    for (const geo of compiled) {
      const srcPath = pathMap.get(geo.pathId);
      if (!srcPath || geo.primitives.length === 0) continue;

      const baseWidthScale =
        srcPath.widthOverride !== undefined && Number.isFinite(srcPath.widthOverride)
          ? clampSinglePathWidth(srcPath.widthOverride)
          : line.width;

      geo.primitives.forEach((prim, primIndex) => {
        // 道岔切線弧屬同線銜接結構，不主動標記為跨線交點
        if (prim.segTag === 'js' || prim.segTag === 'je') return;

        const ov =
          prim.overrideSegIndex !== null
            ? srcPath.segmentOverrides?.[prim.overrideSegIndex]
            : undefined;
        const widthScale = ov?.width ?? baseWidthScale;
        const { chords, minX, maxX, minY, maxY } = buildPrimitiveChords(prim);

        indexed.push({
          pathId: geo.pathId,
          lineId: line.id,
          constituentLineIds: [line.id],
          lineZIndex: line.zIndex,
          closed: geo.closed,
          hasStartJunction: geo.hasStartJunction,
          hasEndJunction: geo.hasEndJunction,
          totalLength: geo.totalLength,
          primitives: geo.primitives,
          primIndex,
          prim,
          centerSStart: prim.sStart,
          centerSEnd: prim.sEnd,
          strokeWidthPx: widthScale * GRID_UNIT,
          override: ov,
          widthOverride: srcPath.widthOverride,
          minX,
          maxX,
          minY,
          maxY,
          chords,
        });
      });
    }
  }

  // 1b) 索引所有可見多軌共線路徑（以視覺中心線做交點偵測，以總寬度計算切口）
  for (const { path: srcPath, compiled } of compositeEntries) {
    const { spec, ribbonCenterOffsetPrimitives, totalCenterLength, closed } = compiled;
    const { primitives: visualPrims } = offsetPrimitivesToPathPrimitives(
      ribbonCenterOffsetPrimitives
    );
    const constituentIds = Array.from(
      new Set(spec.lanes.filter((l) => l.visible).map((l) => l.lineId))
    );
    const primaryLineId = constituentIds[0] ?? srcPath.lineId;

    visualPrims.forEach((prim, primIndex) => {
      const offPrim = ribbonCenterOffsetPrimitives[primIndex];
      if (!offPrim) return;
      const { chords, minX, maxX, minY, maxY } = buildPrimitiveChords(prim);
      indexed.push({
        pathId: srcPath.id,
        lineId: primaryLineId,
        constituentLineIds: constituentIds,
        lineZIndex: spec.effectiveZIndex,
        closed,
        hasStartJunction: false,
        hasEndJunction: false,
        totalLength: totalCenterLength,
        primitives: visualPrims,
        primIndex,
        prim,
        centerSStart: offPrim.centerSStart,
        centerSEnd: offPrim.centerSEnd,
        strokeWidthPx: spec.totalWidthPx,
        compositeCompiled: compiled,
        offsetPrim: offPrim,
        minX,
        maxX,
        minY,
        maxY,
        chords,
      });
    });
  }

  if (indexed.length < 2) return [];

  // 2) 兩兩圖元交點偵測（先做 AABB 快速過濾）
  const rawHits: RawPairHit[] = [];
  const stationWorldPts: Vec2[] = Object.values(stations).map((st) => ({
    x: st.x * GRID_UNIT,
    y: st.y * GRID_UNIT,
  }));

  for (let i = 0; i < indexed.length; i++) {
    const a = indexed[i];
    for (let j = i + 1; j < indexed.length; j++) {
      const b = indexed[j];

      // 同一路徑相鄰圖元共享轉折切點，跳過
      if (a.pathId === b.pathId) {
        const diff = Math.abs(a.primIndex - b.primIndex);
        if (
          diff <= 1 ||
          (a.closed && diff >= a.primitives.length - 1)
        ) {
          continue;
        }
      }

      // AABB 快速排斥
      if (
        a.maxX + 1 < b.minX ||
        b.maxX + 1 < a.minX ||
        a.maxY + 1 < b.minY ||
        b.maxY + 1 < a.minY
      ) {
        continue;
      }

      // 檢測弦對交點
      let foundHit: { uA: number; uB: number; point: Vec2 } | null = null;
      for (const ca of a.chords) {
        for (const cb of b.chords) {
          const hit = intersectSegments(ca.a, ca.b, cb.a, cb.b);
          if (hit) {
            const uA = ca.u0 + (ca.u1 - ca.u0) * hit.tA;
            const uB = cb.u0 + (cb.u1 - cb.u0) * hit.tB;
            const ptA = evalPrimitivePoint(a.prim, uA);
            const ptB = evalPrimitivePoint(b.prim, uB);
            foundHit = {
              uA,
              uB,
              point: { x: (ptA.x + ptB.x) / 2, y: (ptA.y + ptB.y) / 2 },
            };
            break;
          }
        }
        if (foundHit) break;
      }

      if (!foundHit) continue;

      const sA = a.centerSStart + foundHit.uA * (a.centerSEnd - a.centerSStart);
      const sB = b.centerSStart + foundHit.uB * (b.centerSEnd - b.centerSStart);

      // 排除開放路徑終點貼線與同線／共線分合道岔銜接
      if (isNearOpenEndpoint(a, sA) || isNearOpenEndpoint(b, sB)) continue;
      if (isSameLineJunctionTouch(a, sA, b, sB)) continue;

      const tanA = evalPrimitiveTangent(a.prim, foundHit.uA);
      const tanB = evalPrimitiveTangent(b.prim, foundHit.uB);
      if (Math.abs(cross2(tanA, tanB)) < 0.12) continue;

      rawHits.push({
        worldPos: foundHit.point,
        partA: {
          participantId: `${a.pathId}:${a.prim.segTag}`,
          pathId: a.pathId,
          lineId: a.lineId,
          constituentLineIds: a.constituentLineIds,
          segTag: a.prim.segTag,
          segIndex: a.prim.segIndex,
          s: sA,
          tangent: tanA,
          strokeWidthPx: a.strokeWidthPx,
          lineZIndex: a.lineZIndex,
          primitives: a.primitives,
          totalLength: a.totalLength,
          closed: a.closed,
          override: a.override,
          widthOverride: a.widthOverride,
          compositeCompiled: a.compositeCompiled,
        },
        partB: {
          participantId: `${b.pathId}:${b.prim.segTag}`,
          pathId: b.pathId,
          lineId: b.lineId,
          constituentLineIds: b.constituentLineIds,
          segTag: b.prim.segTag,
          segIndex: b.prim.segIndex,
          s: sB,
          tangent: tanB,
          strokeWidthPx: b.strokeWidthPx,
          lineZIndex: b.lineZIndex,
          primitives: b.primitives,
          totalLength: b.totalLength,
          closed: b.closed,
          override: b.override,
          widthOverride: b.widthOverride,
          compositeCompiled: b.compositeCompiled,
        },
      });
    }
  }

  if (rawHits.length === 0) return [];

  // 3) 空間聚類（支援 3 條以上路線同點交會，並去除同線在轉角處之鄰近重複命中）
  interface Cluster {
    sumX: number;
    sumY: number;
    count: number;
    participants: CrossingParticipant[];
  }
  const clusters: Cluster[] = [];

  const addParticipantToCluster = (
    cluster: Cluster,
    cand: CrossingParticipant
  ) => {
    const existingIdx = cluster.participants.findIndex((p) => {
      if (p.participantId === cand.participantId) return true;
      if (p.pathId !== cand.pathId) return false;
      const dS = Math.abs(p.s - cand.s);
      const wrapDS = p.closed ? Math.min(dS, p.totalLength - dS) : dS;
      return wrapDS < GRID_UNIT * 1.1;
    });
    if (existingIdx === -1) {
      cluster.participants.push(cand);
    }
  };

  for (const hit of rawHits) {
    let target: Cluster | null = null;
    for (const c of clusters) {
      const cx = c.sumX / c.count;
      const cy = c.sumY / c.count;
      if (dist({ x: cx, y: cy }, hit.worldPos) <= CLUSTER_RADIUS_PX) {
        target = c;
        break;
      }
    }
    if (!target) {
      target = {
        sumX: hit.worldPos.x,
        sumY: hit.worldPos.y,
        count: 1,
        participants: [],
      };
      clusters.push(target);
    } else {
      target.sumX += hit.worldPos.x;
      target.sumY += hit.worldPos.y;
      target.count += 1;
    }
    addParticipantToCluster(target, hit.partA);
    addParticipantToCluster(target, hit.partB);
  }

  // 4) 過濾已有車站的交會點，並依 zIndex + 使用者覆寫排定由下到上層級
  const results: DetectedCrossing[] = [];

  for (const cluster of clusters) {
    if (cluster.participants.length < 2) continue;

    const worldPos: Vec2 = {
      x: cluster.sumX / cluster.count,
      y: cluster.sumY / cluster.count,
    };

    // 若交點附近已有車站，自動視為轉乘站而非無站立體交叉
    const nearStation = stationWorldPts.some(
      (stPt) => dist(stPt, worldPos) <= STATION_EXCLUSION_RADIUS_PX
    );
    if (nearStation) continue;

    const canonicalIds = cluster.participants
      .map((p) => p.participantId)
      .sort();
    const key = canonicalIds.join('|');
    const override = crossingOverrides[key];

    // 預設依 line.zIndex 由小到大（由下到上）排序
    const defaultSorted = [...cluster.participants].sort((a, b) => {
      if (a.lineZIndex !== b.lineZIndex) return a.lineZIndex - b.lineZIndex;
      return a.participantId.localeCompare(b.participantId);
    });

    let orderedParticipants = defaultSorted;
    if (override && override.order.length >= 2) {
      const rankMap = new Map<string, number>();
      override.order.forEach((pid, idx) => rankMap.set(pid, idx));
      orderedParticipants = [...defaultSorted].sort((a, b) => {
        const ra = rankMap.get(a.participantId);
        const rb = rankMap.get(b.participantId);
        if (ra !== undefined && rb !== undefined) return ra - rb;
        if (ra !== undefined) return -1;
        if (rb !== undefined) return 1;
        return 0;
      });
    }

    const effectiveStyle: CrossingVisualStyle =
      override?.style ?? settings.defaultCrossingStyle;
    const effectiveGap = override?.gap ?? settings.crossingGap;

    results.push({
      key,
      worldPos,
      gridPos: {
        x: Math.round((worldPos.x / GRID_UNIT) * 100) / 100,
        y: Math.round((worldPos.y / GRID_UNIT) * 100) / 100,
      },
      participants: orderedParticipants,
      order: orderedParticipants.map((p) => p.participantId),
      effectiveStyle,
      effectiveGap,
      hasCustomOverride: Boolean(override),
      override,
    });
  }

  // 依座標穩定排序，讓清單顯示整齊
  results.sort((a, b) =>
    Math.abs(a.worldPos.y - b.worldPos.y) > 4
      ? a.worldPos.y - b.worldPos.y
      : a.worldPos.x - b.worldPos.x
  );

  return results;
}

/** 依已偵測之無站交會點建立完整渲染計畫（下層斷開縫隙、高架橋翼線與反轉平交覆繪） */
export function buildCrossingRenderPlan(
  crossings: DetectedCrossing[],
  lines: Record<string, RailLine>,
  showCrossings: boolean,
  backgroundColor = '#FAFBFD'
): CrossingRenderPlan {
  const cutMap = new Map<string, ArcLengthGap[]>();
  const bridgeWings: BridgeWingGraphic[] = [];
  const flatPatches: FlatOverpassPatch[] = [];

  if (!showCrossings || crossings.length === 0) {
    return { crossings, cutMap, bridgeWings, flatPatches };
  }

  const wingColor = isDarkBackground(backgroundColor) ? '#CBD5E1' : '#334155';

  const pushCut = (pathId: string, gap: ArcLengthGap) => {
    const list = cutMap.get(pathId);
    if (list) list.push(gap);
    else cutMap.set(pathId, [gap]);
  };

  for (const c of crossings) {
    const parts = c.participants;
    if (parts.length < 2) continue;

    if (c.effectiveStyle === 'flat') {
      // 平交模式：僅當上層路線之 zIndex 小於下層路線時，補繪局部上層片段以尊重使用者反轉順序
      for (let j = 1; j < parts.length; j++) {
        const upper = parts[j];
        let maxLowerSpan = 0;
        let needsPatch = false;
        for (let i = 0; i < j; i++) {
          const lower = parts[i];
          if (upper.lineZIndex < lower.lineZIndex) {
            needsPatch = true;
            const sinT = Math.max(
              0.38,
              Math.abs(cross2(upper.tangent, lower.tangent))
            );
            const span = lower.strokeWidthPx / (2 * sinT) + upper.strokeWidthPx * 0.45 + 6;
            if (span > maxLowerSpan) maxLowerSpan = span;
          }
        }
        if (needsPatch) {
          const line = lines[upper.lineId];
          if (!line) continue;

          if (upper.compositeCompiled) {
            const comp = upper.compositeCompiled;
            const compositeLanes = comp.lanes
              .filter((lg) => lg.lane.visible)
              .map((lg) => ({
                line: lg.lane.line,
                style: lg.lane.effectiveStyle,
                widthPx: lg.lane.widthPx,
                d: sliceOffsetPrimitivesRangeToSvgD(
                  lg.offsetPrimitives,
                  comp.totalCenterLength,
                  comp.closed,
                  upper.s - maxLowerSpan,
                  upper.s + maxLowerSpan
                ),
              }))
              .filter((item) => Boolean(item.d));
            if (compositeLanes.length > 0) {
              flatPatches.push({
                crossingKey: c.key,
                line,
                d: '',
                compositeLanes,
              });
            }
          } else {
            const patchD = slicePrimitivesRangeToSvgD(
              upper.primitives,
              upper.totalLength,
              upper.closed,
              upper.s - maxLowerSpan,
              upper.s + maxLowerSpan
            );
            if (patchD) {
              flatPatches.push({
                crossingKey: c.key,
                line,
                override: upper.override,
                widthOverride: upper.widthOverride,
                d: patchD,
              });
            }
          }
        }
      }
      continue;
    }

    // 'gap' 或 'wings'：每個下層參與者針對上方所有參與者計算精準弧長切口
    const baseGapPx = c.effectiveGap * GRID_UNIT;
    const extraWingsPad = c.effectiveStyle === 'wings' ? 2.4 : 0;

    for (let i = 0; i < parts.length - 1; i++) {
      const lower = parts[i];
      for (let j = i + 1; j < parts.length; j++) {
        const upper = parts[j];
        const sinTheta = Math.max(
          0.35,
          Math.abs(cross2(lower.tangent, upper.tangent))
        );
        const cosTheta = Math.abs(dot2(lower.tangent, upper.tangent));

        const halfCut =
          (upper.strokeWidthPx / 2 + baseGapPx + extraWingsPad) / sinTheta +
          (lower.strokeWidthPx / 2) * (cosTheta / sinTheta);

        pushCut(lower.pathId, [lower.s - halfCut, lower.s + halfCut]);
      }
    }

    // 若樣式為高架橋翼線（wings），於最上層跨越段兩側繪製純向量橋翼括弧
    if (c.effectiveStyle === 'wings') {
      const upper = parts[parts.length - 1];
      let bridgeHalfSpan = 0;
      for (let i = 0; i < parts.length - 1; i++) {
        const lower = parts[i];
        const sinTheta = Math.max(
          0.48,
          Math.abs(cross2(upper.tangent, lower.tangent))
        );
        const span = lower.strokeWidthPx / (2 * sinTheta) + 3.5;
        if (span > bridgeHalfSpan) bridgeHalfSpan = span;
      }
      bridgeHalfSpan = Math.max(11, Math.min(44, bridgeHalfSpan));

      const u = upper.tangent;
      const n: Vec2 = { x: -u.y, y: u.x };
      const sideOffset = upper.strokeWidthPx / 2 + 2.3;
      const flareAlong = 4.2;
      const flareOut = 3.8;

      const buildWingSide = (side: 1 | -1): string => {
        const off = sideOffset * side;
        const offOuter = (sideOffset + flareOut) * side;
        const p1 = {
          x: c.worldPos.x - u.x * (bridgeHalfSpan + flareAlong) + n.x * offOuter,
          y: c.worldPos.y - u.y * (bridgeHalfSpan + flareAlong) + n.y * offOuter,
        };
        const p2 = {
          x: c.worldPos.x - u.x * bridgeHalfSpan + n.x * off,
          y: c.worldPos.y - u.y * bridgeHalfSpan + n.y * off,
        };
        const p3 = {
          x: c.worldPos.x + u.x * bridgeHalfSpan + n.x * off,
          y: c.worldPos.y + u.y * bridgeHalfSpan + n.y * off,
        };
        const p4 = {
          x: c.worldPos.x + u.x * (bridgeHalfSpan + flareAlong) + n.x * offOuter,
          y: c.worldPos.y + u.y * (bridgeHalfSpan + flareAlong) + n.y * offOuter,
        };
        return `M ${fmt(p1.x)} ${fmt(p1.y)} L ${fmt(p2.x)} ${fmt(p2.y)} L ${fmt(p3.x)} ${fmt(p3.y)} L ${fmt(p4.x)} ${fmt(p4.y)}`;
      };

      bridgeWings.push({
        crossingKey: c.key,
        pathsD: [buildWingSide(1), buildWingSide(-1)],
        color: wingColor,
      });
    }
  }

  return { crossings, cutMap, bridgeWings, flatPatches };
}

/** 循環翻轉交會點層級順序（2 線互換；3+ 線將最上層移至最底層，讓每條線依序輪流置頂） */
export function computeCycledCrossingOrder(currentOrder: string[]): string[] {
  if (currentOrder.length < 2) return currentOrder;
  const top = currentOrder[currentOrder.length - 1];
  return [top, ...currentOrder.slice(0, -1)];
}
