import { createDefaultLabel } from '../data/presets';
import type {
  GridPoint,
  LabelAnchor,
  ProjectData,
  RailPath,
  Station,
  StationGroup,
  TransferFrame,
  TransferFrameType,
} from '../types/map';
import { createId, GRID_UNIT, gridToWorld } from './grid';
import { pointDist, projectPointToSegment } from './octilinear';

const EPS = 1e-4;

/** 合併站外框標準直徑（約 0.92 格，整齊包裹 1×1 車站與相鄰共線軌道） */
export const GROUP_OUTER_DIAMETER = GRID_UNIT * 0.92;
/** 合併站外框筆劃寬度（px） */
export const GROUP_BORDER_WIDTH = 3.2;
/** 合併站內填直徑（px） */
export const GROUP_INNER_DIAMETER = GROUP_OUTER_DIAMETER - GROUP_BORDER_WIDTH * 2;
/** 轉乘框預設外距（單位：格） */
export const DEFAULT_TRANSFER_PADDING = 0.72;

export interface GridBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  cx: number;
  cy: number;
}

export interface WorldBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** 依 WCAG 相對亮度決定深背景白字或淺背景深字 */
export function getContrastTextColor(hex: string): '#FFFFFF' | '#0F172A' {
  const cleaned = hex.replace('#', '').trim();
  let r = 0;
  let g = 0;
  let b = 0;
  if (cleaned.length === 3) {
    r = parseInt(cleaned[0] + cleaned[0], 16);
    g = parseInt(cleaned[1] + cleaned[1], 16);
    b = parseInt(cleaned[2] + cleaned[2], 16);
  } else if (cleaned.length >= 6) {
    r = parseInt(cleaned.slice(0, 2), 16);
    g = parseInt(cleaned.slice(2, 4), 16);
    b = parseInt(cleaned.slice(4, 6), 16);
  } else {
    return '#FFFFFF';
  }
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return '#FFFFFF';

  const toLinear = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return lum > 0.45 ? '#0F172A' : '#FFFFFF';
}

/** 取得合併站群實際存在的成員車站列表 */
export function getStationGroupMembers(
  group: StationGroup,
  stations: Record<string, Station>
): Station[] {
  return group.stationIds
    .map((id) => stations[id])
    .filter((st): st is Station => Boolean(st));
}

/** 找出點集合中距離最遠的兩端點 */
export function findExtremePair(points: GridPoint[]): [GridPoint, GridPoint] {
  if (points.length === 0) {
    return [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ];
  }
  if (points.length === 1) {
    return [points[0], points[0]];
  }
  let bestA = points[0];
  let bestB = points[1];
  let maxDist = -1;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const d = pointDist(points[i], points[j]);
      if (d > maxDist) {
        maxDist = d;
        bestA = points[i];
        bestB = points[j];
      }
    }
  }
  return [bestA, bestB];
}

/** 檢查一組網格點是否全部共線（可用單一直線平滑膠囊完整包裹） */
export function isCollinearPoints(points: GridPoint[], tolerance = 0.06): boolean {
  if (points.length <= 2) return true;
  const [pA, pB] = findExtremePair(points);
  const len = pointDist(pA, pB);
  if (len <= EPS) return true;

  const dx = (pB.x - pA.x) / len;
  const dy = (pB.y - pA.y) / len;

  for (const pt of points) {
    // 點到直線的垂直距離（外積長度）
    const perpDist = Math.abs((pt.x - pA.x) * dy - (pt.y - pA.y) * dx);
    if (perpDist > tolerance) return false;
  }
  return true;
}

/** 自動判定合併站外框形狀模式（共線 → 平滑膠囊；L/T/2×2/非共線 → 純向量雙層聯集） */
export function resolveStationGroupShapeMode(
  points: GridPoint[]
): 'auto-pill' | 'union-outline' {
  return isCollinearPoints(points) ? 'auto-pill' : 'union-outline';
}

export interface PillGeometry {
  cx: number;
  cy: number;
  spanPx: number;
  angleDeg: number;
  rectWidth: number;
  rectHeight: number;
  rx: number;
  borderWidth: number;
}

/** 計算共線多連站之平滑圓角膠囊（Stadium）世界座標幾何參數 */
export function computePillGeometry(points: GridPoint[]): PillGeometry {
  const [pA, pB] = findExtremePair(points);
  const wA = gridToWorld(pA);
  const wB = gridToWorld(pB);
  const cx = (wA.x + wB.x) / 2;
  const cy = (wA.y + wB.y) / 2;
  const dx = wB.x - wA.x;
  const dy = wB.y - wA.y;
  const spanPx = Math.hypot(dx, dy);
  const angleDeg = spanPx > EPS ? (Math.atan2(dy, dx) * 180) / Math.PI : 0;

  // 讓單一 <rect strokeWidth={GROUP_BORDER_WIDTH}> 外緣嚴格等於 GROUP_OUTER_DIAMETER
  const centerlineDiameter = GROUP_OUTER_DIAMETER - GROUP_BORDER_WIDTH;
  return {
    cx,
    cy,
    spanPx,
    angleDeg,
    rectWidth: spanPx + centerlineDiameter,
    rectHeight: centerlineDiameter,
    rx: centerlineDiameter / 2,
    borderWidth: GROUP_BORDER_WIDTH,
  };
}

/** Kruskal 最小生成樹（回傳索引對陣列，用於補齊聯集連通與轉乘通道管） */
export function buildMinimumSpanningTreeEdges(
  points: GridPoint[]
): Array<[number, number]> {
  const n = points.length;
  if (n <= 1) return [];

  const allPairs: Array<{ i: number; j: number; d: number }> = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      allPairs.push({ i, j, d: pointDist(points[i], points[j]) });
    }
  }
  allPairs.sort((a, b) => a.d - b.d);

  const parent = Array.from({ length: n }, (_, idx) => idx);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const unite = (a: number, b: number): boolean => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return false;
    parent[ra] = rb;
    return true;
  };

  const edges: Array<[number, number]> = [];
  for (const pair of allPairs) {
    if (unite(pair.i, pair.j)) {
      edges.push([pair.i, pair.j]);
      if (edges.length === n - 1) break;
    }
  }
  return edges;
}

/**
 * 為非共線多連站（L 型、T 型、2×2、菱形或跨距站群）建立純向量雙層聯集連通圖：
 * 1) 優先連接所有緊鄰直交站（距離 <= 1.05 格）
 * 2) 對角緊鄰站（1.05 < 距離 <= 1.5 格）：
 *    - 若無共同直交鄰居（純斜向連結）或有 >= 2 個共同直交鄰居（完整 2×2 區塊）則連接
 *    - 若剛好只有 1 個共同直交鄰居（L 型或 T 型內轉角）則不切對角，維持俐落 L / T 輪廓
 * 3) 若仍有分離子群，以 Kruskal MST 補齊最短連線確保全體連通
 */
export function buildUnionOutlineEdges(points: GridPoint[]): Array<[number, number]> {
  const n = points.length;
  if (n <= 1) return [];

  const distMatrix: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = pointDist(points[i], points[j]);
      distMatrix[i][j] = d;
      distMatrix[j][i] = d;
    }
  }

  const edgeKeys = new Set<string>();
  const edges: Array<[number, number]> = [];
  const parent = Array.from({ length: n }, (_, idx) => idx);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const addEdge = (i: number, j: number) => {
    const a = Math.min(i, j);
    const b = Math.max(i, j);
    const key = `${a}:${b}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push([a, b]);
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  // 1) 直交緊鄰邊（<= 1.05 格）
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (distMatrix[i][j] <= 1.05) {
        addEdge(i, j);
      }
    }
  }

  // 2) 對角相鄰邊（<= 1.5 格），保留 L/T 俐落轉角並填實 2×2 區塊
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = distMatrix[i][j];
      if (d > 1.05 && d <= 1.5) {
        let commonOrtho = 0;
        for (let k = 0; k < n; k++) {
          if (k === i || k === j) continue;
          if (distMatrix[i][k] <= 1.05 && distMatrix[j][k] <= 1.05) {
            commonOrtho++;
          }
        }
        if (commonOrtho === 0 || commonOrtho >= 2) {
          addEdge(i, j);
        }
      }
    }
  }

  // 3) 若仍有未連通元件，以 MST 補齊最短橋接邊
  const remainingPairs: Array<{ i: number; j: number; d: number }> = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (find(i) !== find(j)) {
        remainingPairs.push({ i, j, d: distMatrix[i][j] });
      }
    }
  }
  remainingPairs.sort((a, b) => a.d - b.d);
  for (const pair of remainingPairs) {
    if (find(pair.i) !== find(pair.j)) {
      addEdge(pair.i, pair.j);
    }
  }

  return edges;
}

/** 計算一組網格點的外接矩形與幾何中心 */
export function getPointsBounds(points: GridPoint[]): GridBounds | null {
  if (points.length === 0) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

/** 依世界座標外接矩形與 8 方位計算站名標籤起點與對齊方式（供合併站與共名轉乘框共用） */
export function getBoxAnchorLabelLayout(
  boxWorld: WorldBox,
  anchor: LabelAnchor,
  gapPx = 8
) {
  const cx = (boxWorld.minX + boxWorld.maxX) / 2;
  const cy = (boxWorld.minY + boxWorld.maxY) / 2;
  const diag = gapPx * 0.72;

  switch (anchor) {
    case 'N':
      return {
        x: cx,
        y: boxWorld.minY - gapPx,
        textAnchor: 'middle' as const,
        baseline: 'auto' as const,
      };
    case 'S':
      return {
        x: cx,
        y: boxWorld.maxY + gapPx + 11,
        textAnchor: 'middle' as const,
        baseline: 'auto' as const,
      };
    case 'E':
      return {
        x: boxWorld.maxX + gapPx,
        y: cy + 4,
        textAnchor: 'start' as const,
        baseline: 'auto' as const,
      };
    case 'W':
      return {
        x: boxWorld.minX - gapPx,
        y: cy + 4,
        textAnchor: 'end' as const,
        baseline: 'auto' as const,
      };
    case 'NE':
      return {
        x: boxWorld.maxX + diag,
        y: boxWorld.minY - diag * 0.7,
        textAnchor: 'start' as const,
        baseline: 'auto' as const,
      };
    case 'NW':
      return {
        x: boxWorld.minX - diag,
        y: boxWorld.minY - diag * 0.7,
        textAnchor: 'end' as const,
        baseline: 'auto' as const,
      };
    case 'SE':
      return {
        x: boxWorld.maxX + diag,
        y: boxWorld.maxY + diag + 9,
        textAnchor: 'start' as const,
        baseline: 'auto' as const,
      };
    case 'SW':
      return {
        x: boxWorld.minX - diag,
        y: boxWorld.maxY + diag + 9,
        textAnchor: 'end' as const,
        baseline: 'auto' as const,
      };
  }
}

const BOX_ANCHOR_PROBES: {
  anchor: LabelAnchor;
  dx: number;
  dy: number;
  cardinal: boolean;
}[] = [
  { anchor: 'N', dx: 0, dy: -1, cardinal: true },
  { anchor: 'S', dx: 0, dy: 1, cardinal: true },
  { anchor: 'E', dx: 1, dy: 0, cardinal: true },
  { anchor: 'W', dx: -1, dy: 0, cardinal: true },
  { anchor: 'NE', dx: 0.707, dy: -0.707, cardinal: false },
  { anchor: 'NW', dx: -0.707, dy: -0.707, cardinal: false },
  { anchor: 'SE', dx: 0.707, dy: 0.707, cardinal: false },
  { anchor: 'SW', dx: -0.707, dy: 0.707, cardinal: false },
];

/** 掃描一組站點外接框周圍 8 方位，挑出最不遮擋軌道的預設標籤方位 */
export function suggestBestBoxLabelAnchor(
  points: GridPoint[],
  paths: Record<string, RailPath>
): LabelAnchor {
  const bounds = getPointsBounds(points);
  if (!bounds) return 'N';
  const pathList = Object.values(paths).filter((p) => p.points.length >= 2);
  let bestAnchor: LabelAnchor = 'N';
  let bestScore = -Infinity;

  for (const item of BOX_ANCHOR_PROBES) {
    const edgeX = item.dx > 0 ? bounds.maxX : item.dx < 0 ? bounds.minX : bounds.cx;
    const edgeY = item.dy > 0 ? bounds.maxY : item.dy < 0 ? bounds.minY : bounds.cy;
    const probe1: GridPoint = { x: edgeX + item.dx * 0.65, y: edgeY + item.dy * 0.65 };
    const probe2: GridPoint = { x: edgeX + item.dx * 1.25, y: edgeY + item.dy * 1.25 };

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

    const cardinalBonus = item.cardinal ? 0.14 : 0;
    const readOrderBonus =
      item.anchor === 'N'
        ? 0.05
        : item.anchor === 'E'
          ? 0.04
          : item.anchor === 'S'
            ? 0.03
            : 0;
    const score = minClearance + cardinalBonus + readOrderBonus;
    if (score > bestScore) {
      bestScore = score;
      bestAnchor = item.anchor;
    }
  }
  return bestAnchor;
}

/** 框選矩形內所有車站 ID */
export function getStationsInGridRect(
  stations: Record<string, Station>,
  a: GridPoint,
  b: GridPoint
): string[] {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  return Object.values(stations)
    .filter((st) => st.x >= minX && st.x <= maxX && st.y >= minY && st.y <= maxY)
    .map((st) => st.id);
}

/** 若清單中有車站屬於既有合併站群，自動展開並納入該站群全部成員 */
export function expandStationIdsWithGroups(
  rawStationIds: string[],
  project: ProjectData
): string[] {
  const result = new Set<string>();
  for (const id of rawStationIds) {
    const st = project.stations[id];
    if (!st) continue;
    if (st.groupId && project.stationGroups[st.groupId]) {
      for (const memberId of project.stationGroups[st.groupId].stationIds) {
        if (project.stations[memberId]) {
          result.add(memberId);
        }
      }
    } else {
      result.add(st.id);
    }
  }
  return Array.from(result);
}

/* ============================================================================
   StationGroup 資料異動純函式（合併、拆回、整組移動、刪站連動清理）
   ============================================================================ */

/** 合併 2 座以上車站為雙連／多連站（自動吸收既有站群並同步修正轉乘框參照） */
export function applyMergeStations(
  prev: ProjectData,
  inputStationIds: string[]
): { project: ProjectData; groupId: string | null } {
  const expandedIds = expandStationIdsWithGroups(inputStationIds, prev);
  if (expandedIds.length < 2) {
    return { project: prev, groupId: null };
  }

  const memberStations = expandedIds
    .map((id) => prev.stations[id])
    .filter((st): st is Station => Boolean(st));
  if (memberStations.length < 2) {
    return { project: prev, groupId: null };
  }

  // 記錄即將被整併吸收的既有站群
  const absorbedGroupIds = new Set<string>();
  let firstAbsorbedGroup: StationGroup | null = null;
  for (const st of memberStations) {
    if (st.groupId && prev.stationGroups[st.groupId]) {
      absorbedGroupIds.add(st.groupId);
      if (!firstAbsorbedGroup) {
        firstAbsorbedGroup = prev.stationGroups[st.groupId];
      }
    }
  }

  const newGroupId = createId('grp');
  const shapeMode = resolveStationGroupShapeMode(memberStations);
  const anchor = suggestBestBoxLabelAnchor(memberStations, prev.paths);
  const baseLabelSource = firstAbsorbedGroup?.label ?? memberStations[0].label;

  const newGroup: StationGroup = {
    id: newGroupId,
    stationIds: memberStations.map((st) => st.id),
    shapeMode,
    innerStyle: firstAbsorbedGroup?.innerStyle ?? 'show-dots',
    borderColor: firstAbsorbedGroup?.borderColor ?? '#0F172A',
    fillColor: firstAbsorbedGroup?.fillColor ?? '#FFFFFF',
    label: {
      ...createDefaultLabel(baseLabelSource.name || '轉乘大站'),
      subName: baseLabelSource.subName ?? '',
      anchor,
      bold: true,
    },
  };

  // 更新成員站的 groupId
  const nextStations: Record<string, Station> = { ...prev.stations };
  const mergedIdSet = new Set(newGroup.stationIds);
  for (const sid of newGroup.stationIds) {
    const st = prev.stations[sid];
    if (st) {
      nextStations[sid] = { ...st, groupId: newGroupId };
    }
  }

  // 更新 stationGroups（移除已被吸收的舊群組，加入新群組）
  const nextStationGroups: Record<string, StationGroup> = {};
  for (const [gid, g] of Object.entries(prev.stationGroups)) {
    if (!absorbedGroupIds.has(gid)) {
      nextStationGroups[gid] = g;
    }
  }
  nextStationGroups[newGroupId] = newGroup;

  // 同步更新任何引用到舊站群或成員單站的 TransferFrame
  const nextTransferFrames: Record<string, TransferFrame> = {};
  for (const [fid, frame] of Object.entries(prev.transferFrames)) {
    const mapped = new Set<string>();
    for (const tid of frame.targetIds) {
      if (absorbedGroupIds.has(tid) || mergedIdSet.has(tid)) {
        mapped.add(newGroupId);
      } else {
        mapped.add(tid);
      }
    }
    const nextTargetIds = Array.from(mapped);
    if (nextTargetIds.length >= 2) {
      nextTransferFrames[fid] = { ...frame, targetIds: nextTargetIds };
    }
  }

  return {
    project: {
      ...prev,
      stations: nextStations,
      stationGroups: nextStationGroups,
      transferFrames: nextTransferFrames,
    },
    groupId: newGroupId,
  };
}

/** 取消合併車站（拆回獨立單站，並保留轉乘框對各單站的參照） */
export function applyUnmergeStationGroup(
  prev: ProjectData,
  groupId: string
): { project: ProjectData; stationIds: string[] } {
  const group = prev.stationGroups[groupId];
  if (!group) {
    return { project: prev, stationIds: [] };
  }

  const validMemberIds = group.stationIds.filter((sid) => Boolean(prev.stations[sid]));
  const nextStations: Record<string, Station> = { ...prev.stations };
  for (const sid of validMemberIds) {
    nextStations[sid] = {
      ...prev.stations[sid],
      groupId: null,
    };
  }

  const nextStationGroups = { ...prev.stationGroups };
  delete nextStationGroups[groupId];

  // 若有轉乘框參照此站群，將其展開回成員單站以維持轉乘框完整性
  const nextTransferFrames: Record<string, TransferFrame> = {};
  for (const [fid, frame] of Object.entries(prev.transferFrames)) {
    const mapped = new Set<string>();
    for (const tid of frame.targetIds) {
      if (tid === groupId) {
        validMemberIds.forEach((sid) => mapped.add(sid));
      } else {
        mapped.add(tid);
      }
    }
    const nextTargetIds = Array.from(mapped);
    if (nextTargetIds.length >= 2) {
      nextTransferFrames[fid] = { ...frame, targetIds: nextTargetIds };
    }
  }

  return {
    project: {
      ...prev,
      stations: nextStations,
      stationGroups: nextStationGroups,
      transferFrames: nextTransferFrames,
    },
    stationIds: validMemberIds,
  };
}

/** 刪除單一車站，並自動維護所屬合併站群（剩 < 2 站自動解散）與轉乘框完整性 */
export function applyDeleteStationWithCleanup(
  prev: ProjectData,
  stationId: string
): ProjectData {
  const target = prev.stations[stationId];
  if (!target) return prev;

  const nextStations: Record<string, Station> = { ...prev.stations };
  delete nextStations[stationId];

  const nextStationGroups: Record<string, StationGroup> = { ...prev.stationGroups };
  let dissolvedGroupId: string | null = null;
  let survivingStationId: string | null = null;

  if (target.groupId && nextStationGroups[target.groupId]) {
    const group = nextStationGroups[target.groupId];
    const remainingIds = group.stationIds.filter(
      (sid) => sid !== stationId && Boolean(nextStations[sid])
    );

    if (remainingIds.length < 2) {
      dissolvedGroupId = group.id;
      delete nextStationGroups[group.id];
      for (const sid of remainingIds) {
        nextStations[sid] = { ...nextStations[sid], groupId: null };
        survivingStationId = sid;
      }
    } else {
      const remainingStations = remainingIds.map((sid) => nextStations[sid]);
      nextStationGroups[group.id] = {
        ...group,
        stationIds: remainingIds,
        shapeMode: resolveStationGroupShapeMode(remainingStations),
      };
    }
  }

  // 清理轉乘框參照
  const nextTransferFrames: Record<string, TransferFrame> = {};
  for (const [fid, frame] of Object.entries(prev.transferFrames)) {
    const mapped = new Set<string>();
    for (const tid of frame.targetIds) {
      if (tid === stationId) continue;
      if (dissolvedGroupId && tid === dissolvedGroupId) {
        if (survivingStationId) mapped.add(survivingStationId);
        continue;
      }
      mapped.add(tid);
    }
    const nextTargetIds = Array.from(mapped);
    if (nextTargetIds.length >= 2) {
      nextTransferFrames[fid] = { ...frame, targetIds: nextTargetIds };
    }
  }

  return {
    ...prev,
    stations: nextStations,
    stationGroups: nextStationGroups,
    transferFrames: nextTransferFrames,
  };
}

/** 刪除整個合併站群（連同成員站一併移除，並同步清理關聯轉乘框） */
export function applyDeleteStationGroup(
  prev: ProjectData,
  groupId: string
): ProjectData {
  const group = prev.stationGroups[groupId];
  if (!group) return prev;

  const memberSet = new Set(group.stationIds);
  const nextStations: Record<string, Station> = {};
  for (const [sid, st] of Object.entries(prev.stations)) {
    if (!memberSet.has(sid)) {
      nextStations[sid] = st;
    }
  }

  const nextStationGroups = { ...prev.stationGroups };
  delete nextStationGroups[groupId];

  const nextTransferFrames: Record<string, TransferFrame> = {};
  for (const [fid, frame] of Object.entries(prev.transferFrames)) {
    const nextTargetIds = frame.targetIds.filter(
      (tid) => tid !== groupId && !memberSet.has(tid)
    );
    if (nextTargetIds.length >= 2) {
      nextTransferFrames[fid] = { ...frame, targetIds: nextTargetIds };
    }
  }

  return {
    ...prev,
    stations: nextStations,
    stationGroups: nextStationGroups,
    transferFrames: nextTransferFrames,
  };
}

/** 整組平移合併站群內所有成員車站座標 */
export function applyMoveStationGroup(
  baseProject: ProjectData,
  groupId: string,
  dx: number,
  dy: number
): ProjectData {
  if (Math.abs(dx) < EPS && Math.abs(dy) < EPS) return baseProject;
  const group = baseProject.stationGroups[groupId];
  if (!group) return baseProject;

  const nextStations: Record<string, Station> = { ...baseProject.stations };
  let changed = false;
  for (const sid of group.stationIds) {
    const st = baseProject.stations[sid];
    if (!st) continue;
    nextStations[sid] = {
      ...st,
      x: roundGrid(st.x + dx),
      y: roundGrid(st.y + dy),
    };
    changed = true;
  }

  return changed ? { ...baseProject, stations: nextStations } : baseProject;
}

/* ============================================================================
   TransferFrame（轉乘框）幾何與資料異動純函式
   ============================================================================ */

export interface TransferTargetInfo {
  id: string;
  kind: 'group' | 'station';
  memberStations: Station[];
  center: GridPoint;
  labelName: string;
}

/** 解析單一轉乘框涵蓋之所有目標（合併站群或獨立單站）與重心 */
export function getTransferFrameTargetsData(
  frame: TransferFrame,
  stations: Record<string, Station>,
  stationGroups: Record<string, StationGroup>
): TransferTargetInfo[] {
  const result: TransferTargetInfo[] = [];
  for (const tid of frame.targetIds) {
    const group = stationGroups[tid];
    if (group) {
      const members = getStationGroupMembers(group, stations);
      if (members.length === 0) continue;
      const cx = members.reduce((sum, st) => sum + st.x, 0) / members.length;
      const cy = members.reduce((sum, st) => sum + st.y, 0) / members.length;
      result.push({
        id: group.id,
        kind: 'group',
        memberStations: members,
        center: { x: cx, y: cy },
        labelName: group.label.name || members[0].label.name || '轉乘站',
      });
      continue;
    }

    const st = stations[tid];
    if (st) {
      result.push({
        id: st.id,
        kind: 'station',
        memberStations: [st],
        center: { x: st.x, y: st.y },
        labelName: st.label.name || '車站',
      });
    }
  }
  return result;
}

export interface TransferFrameWorldBounds extends WorldBox {
  width: number;
  height: number;
  rx: number;
  padPx: number;
}

/** 計算轉乘框在世界座標系中的外接矩形與圓角 */
export function computeTransferFrameWorldBounds(
  frame: TransferFrame,
  stations: Record<string, Station>,
  stationGroups: Record<string, StationGroup>
): TransferFrameWorldBounds | null {
  const targets = getTransferFrameTargetsData(frame, stations, stationGroups);
  const allMembers = targets.flatMap((t) => t.memberStations);
  const bounds = getPointsBounds(allMembers);
  if (!bounds) return null;

  const padPx = Math.max(0.5, frame.padding) * GRID_UNIT;
  const minX = bounds.minX * GRID_UNIT - padPx;
  const maxX = bounds.maxX * GRID_UNIT + padPx;
  const minY = bounds.minY * GRID_UNIT - padPx;
  const maxY = bounds.maxY * GRID_UNIT + padPx;
  const width = maxX - minX;
  const height = maxY - minY;
  const rx = Math.min(18, Math.min(width, height) * 0.32, padPx * 0.68);

  return { minX, maxX, minY, maxY, width, height, rx, padPx };
}

/** 計算被共名轉乘框（sharedLabel: true）涵蓋而須隱藏原本站名的單站與站群 ID 集合 */
export function getHiddenLabelIdsByFrames(
  transferFrames: Record<string, TransferFrame>,
  stationGroups: Record<string, StationGroup>
): { hiddenStationIds: Set<string>; hiddenGroupIds: Set<string> } {
  const hiddenStationIds = new Set<string>();
  const hiddenGroupIds = new Set<string>();

  for (const frame of Object.values(transferFrames)) {
    if (!frame.sharedLabel) continue;
    for (const tid of frame.targetIds) {
      const group = stationGroups[tid];
      if (group) {
        hiddenGroupIds.add(group.id);
        group.stationIds.forEach((sid) => hiddenStationIds.add(sid));
      } else {
        hiddenStationIds.add(tid);
      }
    }
  }
  return { hiddenStationIds, hiddenGroupIds };
}

/** 建立轉乘框（自動將屬於站群的單站正規化為站群 ID，須至少 2 個不同目標） */
export function applyCreateTransferFrame(
  prev: ProjectData,
  rawTargetIds: string[],
  options?: {
    frameType?: TransferFrameType;
    sharedLabel?: boolean;
    padding?: number;
    strokeColor?: string;
    fillColor?: string;
  }
): { project: ProjectData; frameId: string | null } {
  const normalized = new Set<string>();
  for (const id of rawTargetIds) {
    if (prev.stationGroups[id]) {
      normalized.add(id);
    } else if (prev.stations[id]) {
      const st = prev.stations[id];
      normalized.add(
        st.groupId && prev.stationGroups[st.groupId] ? st.groupId : st.id
      );
    }
  }

  const targetIds = Array.from(normalized);
  if (targetIds.length < 2) {
    return { project: prev, frameId: null };
  }

  const frameId = createId('tf');
  const frameType: TransferFrameType = options?.frameType ?? 'box-dashed';
  const tempFrame: TransferFrame = {
    id: frameId,
    targetIds,
    frameType,
    padding: options?.padding ?? DEFAULT_TRANSFER_PADDING,
    strokeColor: options?.strokeColor ?? '#334155',
    fillColor: options?.fillColor ?? '#0E62C6',
    sharedLabel: options?.sharedLabel ?? false,
  };

  const targets = getTransferFrameTargetsData(
    tempFrame,
    prev.stations,
    prev.stationGroups
  );
  const allMembers = targets.flatMap((t) => t.memberStations);
  const anchor = suggestBestBoxLabelAnchor(allMembers, prev.paths);
  const defaultName = targets[0]?.labelName || '轉乘站';

  const newFrame: TransferFrame = {
    ...tempFrame,
    label: {
      ...createDefaultLabel(defaultName),
      anchor,
      bold: true,
    },
  };

  return {
    project: {
      ...prev,
      transferFrames: {
        ...prev.transferFrames,
        [frameId]: newFrame,
      },
    },
    frameId,
  };
}

/** 刪除指定轉乘框（保留所有內部車站與合併站群） */
export function applyDeleteTransferFrame(
  prev: ProjectData,
  frameId: string
): ProjectData {
  if (!prev.transferFrames[frameId]) return prev;
  const nextTransferFrames = { ...prev.transferFrames };
  delete nextTransferFrames[frameId];
  return {
    ...prev,
    transferFrames: nextTransferFrames,
  };
}

function roundGrid(v: number): number {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}
