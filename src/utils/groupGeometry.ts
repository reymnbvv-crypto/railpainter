import { createDefaultLabel } from '../data/presets';
import type {
  CompositeTemplate,
  GridPoint,
  LabelAnchor,
  ProjectData,
  RailLine,
  RailPath,
  Station,
  StationGroup,
  TransferFrame,
  TransferFrameType,
} from '../types/map';
import { clamp, createId, GRID_UNIT, gridToWorld } from './grid';
import { pointDist, projectPointToSegment } from './octilinear';
import {
  computeCompositeCapsuleMetrics,
  getLinesPassingThroughPoint,
  resolveCompositeStationLayout,
  sortStationPassingLines,
} from './stationGeometry';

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

/** 合併站群展開後之單一實體停靠錨點（普通單站佔 1 點；共線站依停靠子軌展開為各自線心錨點） */
export interface ExpandedGroupAnchor {
  key: string;
  sourceStationId: string;
  sourceStation: Station;
  laneId: string | null;
  /** 實體網格座標 */
  x: number;
  y: number;
  /** 世界像素座標 */
  wx: number;
  wy: number;
  /** 此錨點實際對應之可見路線（已排序；共線展開後單一錨點精準對應單一條子軌路線） */
  passingLines: RailLine[];
  /** 此錨點所在軌道寬度（單位：格） */
  laneWidthGrid: number;
  /** 視覺外徑（含雙側外框，px） */
  outerDiameter: number;
  /** 內部路線色圓點半徑（px） */
  dotRadius: number;
}

/** 合併站群展開共線子軌後之完整向量渲染幾何 */
export interface ResolvedStationGroupGeometry {
  members: Station[];
  anchors: ExpandedGroupAnchor[];
  /** 是否至少包含一座共線成員站（且展開子軌） */
  hasCompositeMembers: boolean;
  /** 群組外框統一筆劃寬度（px；純 1×1 合併站嚴格等於 GROUP_BORDER_WIDTH = 3.2px） */
  borderWidth: number;
  /** 僅當所有展開錨點共線且外徑一致時回傳單一平滑膠囊幾何，否則為 null（改繪純向量雙層聯集） */
  pill: PillGeometry | null;
  /** 非直線或混寬雙層聯集外框連通邊（索引對應 anchors） */
  edges: Array<[number, number]>;
  /** 涵蓋全部展開錨點與其外徑之世界座標外接矩形 */
  worldBox: WorldBox;
}

/**
 * 計算兩圓 (x1, y1, r1) 與 (x2, y2, r2) 之公切外切四邊形純向量 SVG path：
 * - 等半徑時退化為嚴格平行矩形（等價圓頭粗線段）
 * - 異半徑時以精準外切線平滑過渡；對內縮相同框寬 B 後的兩圓 (r1-B, r2-B) 切角恆等，
 *   保證雙層聯集外框在整段過渡線上維持嚴格等寬的純向量邊框。
 * - 若一圓已完全包覆另一圓（d <= |r1 - r2|），回傳 null。
 */
export function computeTwoCircleTangentQuadPath(
  x1: number,
  y1: number,
  r1: number,
  x2: number,
  y2: number,
  r2: number
): string | null {
  if (r1 <= 0.1 || r2 <= 0.1) return null;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const d = Math.hypot(dx, dy);
  if (d <= EPS || d <= Math.abs(r1 - r2) + 0.05) return null;

  const ux = dx / d;
  const uy = dy / d;
  const vx = -uy;
  const vy = ux;
  const cosA = clamp((r1 - r2) / d, -0.9999, 0.9999);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  const n1x = cosA * ux + sinA * vx;
  const n1y = cosA * uy + sinA * vy;
  const n2x = cosA * ux - sinA * vx;
  const n2y = cosA * uy - sinA * vy;

  const fmt = (n: number) => Number(n.toFixed(2));
  const p1x = fmt(x1 + r1 * n1x);
  const p1y = fmt(y1 + r1 * n1y);
  const p2x = fmt(x2 + r2 * n1x);
  const p2y = fmt(y2 + r2 * n1y);
  const p3x = fmt(x2 + r2 * n2x);
  const p3y = fmt(y2 + r2 * n2y);
  const p4x = fmt(x1 + r1 * n2x);
  const p4y = fmt(y1 + r1 * n2y);

  return `M ${p1x} ${p1y} L ${p2x} ${p2y} L ${p3x} ${p3y} L ${p4x} ${p4y} Z`;
}

/** 判斷點 k 是否嚴格落在線段 (i, j) 內部（避免共線多點產生多餘跳接邊） */
function isStrictlyCollinearBetween(
  a: GridPoint,
  b: GridPoint,
  mid: GridPoint
): boolean {
  const ab = pointDist(a, b);
  if (ab <= 0.08) return false;
  const am = pointDist(a, mid);
  const mb = pointDist(mid, b);
  if (am <= 0.05 || mb <= 0.05) return false;
  return am + mb <= ab + 0.04;
}

/**
 * 支援「強制共線骨幹邊」的純向量聯集連通圖建構器：
 * 1) 先納入社群內同一共線站相鄰停靠子軌間之強制邊（確保三線中線不停也能跨接不斷裂）
 * 2) 依序補入直交緊鄰邊（<= 1.05 格）與對角邊（<= 1.5 格，保留 L/T 俐落內角且不跳過共線中繼點）
 * 3) 仍有未連通元件時以 Kruskal MST 補齊最短橋接邊
 */
export function buildUnionOutlineEdgesWithForced(
  points: GridPoint[],
  forcedEdges: Array<[number, number]>
): Array<[number, number]> {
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
    if (i === j || i < 0 || j < 0 || i >= n || j >= n) return;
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

  const hasIntermediatePoint = (i: number, j: number): boolean => {
    for (let k = 0; k < n; k++) {
      if (k === i || k === j) continue;
      if (isStrictlyCollinearBetween(points[i], points[j], points[k])) {
        return true;
      }
    }
    return false;
  };

  // 0) 強制保留同一共線成員站之停靠子軌骨幹邊
  for (const [i, j] of forcedEdges) {
    addEdge(i, j);
  }

  // 1) 直交緊鄰邊（<= 1.05 格，跳過已被中繼點串聯的共線跳接）
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (distMatrix[i][j] <= 1.05 && !hasIntermediatePoint(i, j)) {
        addEdge(i, j);
      }
    }
  }

  // 2) 對角相鄰邊（<= 1.5 格），保留 L/T 俐落轉角、填實 2×2 區塊且避免共線跳接
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = distMatrix[i][j];
      if (d > 1.05 && d <= 1.5 && !hasIntermediatePoint(i, j)) {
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

  // 3) 若仍有未連通元件，以 Kruskal MST 補齊最短橋接邊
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

/** 將單一車站展開為實體軌道錨點（非共線站維持 1 點；共線站依停靠子軌展開至各自軌道正中央） */
export function expandStationToGroupAnchors(
  st: Station,
  paths: Record<string, RailPath>,
  lines: Record<string, RailLine>,
  compositeTemplates?: Record<string, CompositeTemplate>
): { anchors: ExpandedGroupAnchor[]; isCompositeExpanded: boolean } {
  const compLayout = resolveCompositeStationLayout(
    st,
    paths,
    lines,
    compositeTemplates
  );

  // 位於共線上且為膠囊模式，或僅停靠單一子軌（含退回單點模式）：精準展開至各停靠子軌中心
  if (
    compLayout &&
    (compLayout.mode !== 'single' || compLayout.isSingleStoppedLane)
  ) {
    const laneOuterDiameter = compLayout.isSingleStoppedLane
      ? computeCompositeCapsuleMetrics(
          compLayout.stoppedLanes[0].widthPx,
          st.role,
          st.style
        ).outerDiameter
      : compLayout.outerDiameter;

    const anchors: ExpandedGroupAnchor[] = compLayout.stoppedLanes.map((lane) => {
      const gx = st.x + lane.offsetGrid * compLayout.normalX;
      const gy = st.y + lane.offsetGrid * compLayout.normalY;
      return {
        key: `${st.id}::${lane.id}`,
        sourceStationId: st.id,
        sourceStation: st,
        laneId: lane.id,
        x: gx,
        y: gy,
        wx: gx * GRID_UNIT,
        wy: gy * GRID_UNIT,
        passingLines: [lane.line],
        laneWidthGrid: lane.widthGrid,
        outerDiameter: laneOuterDiameter,
        dotRadius: compLayout.dots[0]?.dotRadius ?? 6.8,
      };
    });
    return { anchors, isCompositeExpanded: true };
  }

  // 非共線單站或共線手動「退回單點（多軌）」：維持 1×1 標準單一錨點
  const rawPassing = getLinesPassingThroughPoint(
    st,
    paths,
    lines,
    0.08,
    compositeTemplates,
    st.stoppedLaneIds
  );
  const sortedPassing = sortStationPassingLines(st, rawPassing);
  return {
    anchors: [
      {
        key: st.id,
        sourceStationId: st.id,
        sourceStation: st,
        laneId: null,
        x: st.x,
        y: st.y,
        wx: st.x * GRID_UNIT,
        wy: st.y * GRID_UNIT,
        passingLines: sortedPassing,
        laneWidthGrid: 1,
        outerDiameter: GROUP_OUTER_DIAMETER,
        dotRadius: 6.8,
      },
    ],
    isCompositeExpanded: false,
  };
}

/**
 * 完整解算合併車站（StationGroup）之統一向量幾何：
 * - 自動將群組內的共線成員展開為各停靠子軌中心錨點，徹底消除合併共線站時的錯位問題
 * - 等外徑且全點共線時輸出單一平滑膠囊；非直線或混寬時輸出支援雙圓外切平順過渡之純向量聯集幾何
 */
export function resolveStationGroupGeometry(
  group: StationGroup,
  stations: Record<string, Station>,
  paths: Record<string, RailPath>,
  lines: Record<string, RailLine>,
  compositeTemplates?: Record<string, CompositeTemplate>
): ResolvedStationGroupGeometry | null {
  const members = getStationGroupMembers(group, stations);
  if (members.length === 0) return null;

  const anchors: ExpandedGroupAnchor[] = [];
  const forcedEdges: Array<[number, number]> = [];
  let hasCompositeMembers = false;

  for (const st of members) {
    const startIdx = anchors.length;
    const expanded = expandStationToGroupAnchors(
      st,
      paths,
      lines,
      compositeTemplates
    );
    if (expanded.isCompositeExpanded) {
      hasCompositeMembers = true;
    }
    for (const anchor of expanded.anchors) {
      anchors.push(anchor);
    }
    // 同一共線站之相鄰停靠子軌強制連通（確保三線中線不停於合併後仍維持跨接不斷開）
    for (let k = startIdx; k + 1 < anchors.length; k++) {
      forcedEdges.push([k, k + 1]);
    }
  }

  if (anchors.length === 0) return null;

  let minOuterDiameter = Infinity;
  let maxOuterDiameter = -Infinity;
  for (const a of anchors) {
    if (a.outerDiameter < minOuterDiameter) minOuterDiameter = a.outerDiameter;
    if (a.outerDiameter > maxOuterDiameter) maxOuterDiameter = a.outerDiameter;
  }

  // 統一雙層外框寬度：純 1×1 站群嚴格維持 GROUP_BORDER_WIDTH (3.2px)，含細共線軌時隨最小外徑比例協調
  const isPureStandard =
    Math.abs(minOuterDiameter - GROUP_OUTER_DIAMETER) <= 0.05 &&
    Math.abs(maxOuterDiameter - GROUP_OUTER_DIAMETER) <= 0.05;
  const borderWidth = isPureStandard
    ? GROUP_BORDER_WIDTH
    : Number(clamp(0.95 + minOuterDiameter * 0.0764, 1.75, 4.4).toFixed(2));

  // 依每個錨點之實際內徑與最近鄰距微調圓點半徑，確保混寬與細軌絕不互撞
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    const innerR = Math.max(2, a.outerDiameter / 2 - borderWidth);
    let minNeighborPx = Infinity;
    for (let j = 0; j < anchors.length; j++) {
      if (i === j) continue;
      const dPx = Math.hypot(a.wx - anchors[j].wx, a.wy - anchors[j].wy);
      if (dPx > 1) minNeighborPx = Math.min(minNeighborPx, dPx);
    }
    const idealDotR =
      Math.abs(a.outerDiameter - GROUP_OUTER_DIAMETER) <= 0.05 &&
      Math.abs(borderWidth - GROUP_BORDER_WIDTH) <= 0.05
        ? 6.8
        : Math.min(6.8 * (a.outerDiameter / GROUP_OUTER_DIAMETER), innerR * 0.59);
    const neighborCap = Number.isFinite(minNeighborPx)
      ? Math.max(2.0, minNeighborPx * 0.36)
      : idealDotR;
    a.dotRadius = Number(
      clamp(Math.min(idealDotR, neighborCap), 2.0, Math.max(2.0, innerR - 1.2)).toFixed(2)
    );
  }

  const uniformOuter = maxOuterDiameter - minOuterDiameter <= 0.15;
  const usePill = uniformOuter && isCollinearPoints(anchors);

  let pill: PillGeometry | null = null;
  if (usePill) {
    const [pA, pB] = findExtremePair(anchors);
    const wA = gridToWorld(pA);
    const wB = gridToWorld(pB);
    const cx = (wA.x + wB.x) / 2;
    const cy = (wA.y + wB.y) / 2;
    const dx = wB.x - wA.x;
    const dy = wB.y - wA.y;
    const spanPx = Math.hypot(dx, dy);
    const angleDeg = spanPx > EPS ? (Math.atan2(dy, dx) * 180) / Math.PI : 0;
    const centerlineDiameter = Math.max(4, minOuterDiameter - borderWidth);
    pill = {
      cx,
      cy,
      spanPx,
      angleDeg,
      rectWidth: spanPx + centerlineDiameter,
      rectHeight: centerlineDiameter,
      rx: centerlineDiameter / 2,
      borderWidth,
    };
  }

  const edges = usePill
    ? []
    : buildUnionOutlineEdgesWithForced(anchors, forcedEdges);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const a of anchors) {
    const halfR = a.outerDiameter / 2;
    if (a.wx - halfR < minX) minX = a.wx - halfR;
    if (a.wx + halfR > maxX) maxX = a.wx + halfR;
    if (a.wy - halfR < minY) minY = a.wy - halfR;
    if (a.wy + halfR > maxY) maxY = a.wy + halfR;
  }

  return {
    members,
    anchors,
    hasCompositeMembers,
    borderWidth,
    pill,
    edges,
    worldBox: { minX, maxX, minY, maxY },
  };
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
  const expandedAnchorPoints = memberStations.flatMap(
    (st) =>
      expandStationToGroupAnchors(
        st,
        prev.paths,
        prev.lines,
        prev.compositeTemplates
      ).anchors
  );
  const shapeMode = resolveStationGroupShapeMode(
    expandedAnchorPoints.length > 0 ? expandedAnchorPoints : memberStations
  );
  const anchor = suggestBestBoxLabelAnchor(
    expandedAnchorPoints.length > 0 ? expandedAnchorPoints : memberStations,
    prev.paths
  );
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
      const remainingAnchors = remainingStations.flatMap(
        (st) =>
          expandStationToGroupAnchors(
            st,
            prev.paths,
            prev.lines,
            prev.compositeTemplates
          ).anchors
      );
      nextStationGroups[group.id] = {
        ...group,
        stationIds: remainingIds,
        shapeMode: resolveStationGroupShapeMode(
          remainingAnchors.length > 0 ? remainingAnchors : remainingStations
        ),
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

/** 解析單一轉乘框涵蓋之所有目標（合併站群或獨立單站）與重心（傳入 paths/lines 時自動展開共線子軌） */
export function getTransferFrameTargetsData(
  frame: TransferFrame,
  stations: Record<string, Station>,
  stationGroups: Record<string, StationGroup>,
  paths?: Record<string, RailPath>,
  lines?: Record<string, RailLine>,
  compositeTemplates?: Record<string, CompositeTemplate>
): TransferTargetInfo[] {
  const result: TransferTargetInfo[] = [];
  for (const tid of frame.targetIds) {
    const group = stationGroups[tid];
    if (group) {
      const members = getStationGroupMembers(group, stations);
      if (members.length === 0) continue;
      let cx: number;
      let cy: number;
      if (paths && lines) {
        const anchors = members.flatMap(
          (st) =>
            expandStationToGroupAnchors(st, paths, lines, compositeTemplates)
              .anchors
        );
        cx =
          anchors.length > 0
            ? anchors.reduce((sum, a) => sum + a.x, 0) / anchors.length
            : members.reduce((sum, st) => sum + st.x, 0) / members.length;
        cy =
          anchors.length > 0
            ? anchors.reduce((sum, a) => sum + a.y, 0) / anchors.length
            : members.reduce((sum, st) => sum + st.y, 0) / members.length;
      } else {
        cx = members.reduce((sum, st) => sum + st.x, 0) / members.length;
        cy = members.reduce((sum, st) => sum + st.y, 0) / members.length;
      }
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
      let cx = st.x;
      let cy = st.y;
      if (paths && lines) {
        const anchors = expandStationToGroupAnchors(
          st,
          paths,
          lines,
          compositeTemplates
        ).anchors;
        if (anchors.length > 0) {
          cx = anchors.reduce((sum, a) => sum + a.x, 0) / anchors.length;
          cy = anchors.reduce((sum, a) => sum + a.y, 0) / anchors.length;
        }
      }
      result.push({
        id: st.id,
        kind: 'station',
        memberStations: [st],
        center: { x: cx, y: cy },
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

/** 計算轉乘框在世界座標系中的外接矩形與圓角（自動涵蓋展開後之共線子軌範圍） */
export function computeTransferFrameWorldBounds(
  frame: TransferFrame,
  stations: Record<string, Station>,
  stationGroups: Record<string, StationGroup>,
  paths?: Record<string, RailPath>,
  lines?: Record<string, RailLine>,
  compositeTemplates?: Record<string, CompositeTemplate>
): TransferFrameWorldBounds | null {
  const targets = getTransferFrameTargetsData(
    frame,
    stations,
    stationGroups,
    paths,
    lines,
    compositeTemplates
  );
  const allMembers = targets.flatMap((t) => t.memberStations);
  const allPoints: GridPoint[] =
    paths && lines
      ? allMembers.flatMap((st) =>
          expandStationToGroupAnchors(st, paths, lines, compositeTemplates).anchors.map(
            (a) => ({ x: a.x, y: a.y })
          )
        )
      : allMembers;
  const bounds = getPointsBounds(allPoints);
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
