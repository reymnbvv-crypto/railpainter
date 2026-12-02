import type { GridPoint, RailLine, RailPath } from '../types/map';

const EPS = 1e-4;

/** 判斷兩網格點是否幾乎重合 */
export function pointsEqual(a: GridPoint, b: GridPoint, tol = EPS): boolean {
  return Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol;
}

/** 兩點歐式距離（單位：格） */
export function pointDist(a: GridPoint, b: GridPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * 計算兩點間的 8 方位智慧導引路徑（水平、垂直、±45° 斜線）
 * flipBend = false：先直後斜；flipBend = true：先斜後直
 */
export function computeOctilinearRoute(
  from: GridPoint,
  to: GridPoint,
  flipBend = false
): GridPoint[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);

  if (ax <= EPS && ay <= EPS) {
    return [from];
  }
  // 本身即為純水平、純垂直或純 ±45° 斜線
  if (ax <= EPS || ay <= EPS || Math.abs(ax - ay) <= EPS) {
    return [from, to];
  }

  const sx = dx > 0 ? 1 : -1;
  const sy = dy > 0 ? 1 : -1;
  const diag = Math.min(ax, ay);

  let mid: GridPoint;
  if (flipBend) {
    // 先斜走 diag，再直走剩餘距離
    mid = {
      x: roundGrid(from.x + sx * diag),
      y: roundGrid(from.y + sy * diag),
    };
  } else {
    // 先直走剩餘距離，再斜走 diag
    if (ax > ay) {
      mid = {
        x: roundGrid(from.x + sx * (ax - ay)),
        y: from.y,
      };
    } else {
      mid = {
        x: from.x,
        y: roundGrid(from.y + sy * (ay - ax)),
      };
    }
  }

  if (pointsEqual(mid, from) || pointsEqual(mid, to)) {
    return [from, to];
  }
  return [from, mid, to];
}

function roundGrid(v: number): number {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

/**
 * 簡化折線頂點：移除相鄰重複點並合併共線中間點（保持 8 方位路徑乾淨俐落）
 */
export function simplifyOctilinearPoints(
  points: GridPoint[],
  closed = false
): GridPoint[] {
  // 1) 去除相鄰重複點
  const deduped: GridPoint[] = [];
  for (const p of points) {
    const prev = deduped[deduped.length - 1];
    if (!prev || !pointsEqual(prev, p)) {
      deduped.push({ x: roundGrid(p.x), y: roundGrid(p.y) });
    }
  }
  if (closed && deduped.length > 1 && pointsEqual(deduped[0], deduped[deduped.length - 1])) {
    deduped.pop();
  }
  if (deduped.length <= 2) return deduped;

  // 2) 移除前後同向共線的多餘中間點
  const result: GridPoint[] = [deduped[0]];
  for (let i = 1; i < deduped.length - 1; i++) {
    const a = result[result.length - 1];
    const b = deduped[i];
    const c = deduped[i + 1];
    if (isCollinearForward(a, b, c)) {
      continue;
    }
    result.push(b);
  }
  result.push(deduped[deduped.length - 1]);
  return result;
}

/** 判斷 a -> b -> c 是否同向共線（不移除 180° 折返點以免誤刪） */
export function isCollinearForward(a: GridPoint, b: GridPoint, c: GridPoint): boolean {
  const v1x = b.x - a.x;
  const v1y = b.y - a.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const l1 = Math.hypot(v1x, v1y);
  const l2 = Math.hypot(v2x, v2y);
  if (l1 <= EPS || l2 <= EPS) return true;
  const cross = Math.abs(v1x * v2y - v1y * v2x) / (l1 * l2);
  const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
  return cross < 1e-3 && dot > 0.999;
}

/** 點到單一線段的垂直投影資訊（單位：邏輯網格） */
export interface SegmentProjection {
  point: GridPoint;
  t: number;
  dist: number;
}

export function projectPointToSegment(
  p: GridPoint,
  a: GridPoint,
  b: GridPoint
): SegmentProjection {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= EPS * EPS) {
    return { point: a, t: 0, dist: pointDist(p, a) };
  }
  const rawT = ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq;
  const t = Math.max(0, Math.min(1, rawT));
  const proj: GridPoint = {
    x: a.x + abx * t,
    y: a.y + aby * t,
  };
  return {
    point: proj,
    t,
    dist: pointDist(p, proj),
  };
}

/** 判斷網格點是否落在指定路徑上，並回傳命中的線段索引與類型 */
export interface PointOnPathMatch {
  pathId: string;
  segmentIndex: number;
  t: number;
  dist: number;
  endpointSide: 'start' | 'end' | null;
}

export function findPointOnPath(
  p: GridPoint,
  path: RailPath,
  tolerance = 0.08
): PointOnPathMatch | null {
  const pts = path.points;
  if (pts.length < 2) return null;

  if (!path.closed) {
    if (pointDist(p, pts[0]) <= tolerance) {
      return {
        pathId: path.id,
        segmentIndex: 0,
        t: 0,
        dist: pointDist(p, pts[0]),
        endpointSide: 'start',
      };
    }
    const last = pts.length - 1;
    if (pointDist(p, pts[last]) <= tolerance) {
      return {
        pathId: path.id,
        segmentIndex: last - 1,
        t: 1,
        dist: pointDist(p, pts[last]),
        endpointSide: 'end',
      };
    }
  }

  const segCount = path.closed ? pts.length : pts.length - 1;
  let best: PointOnPathMatch | null = null;
  for (let i = 0; i < segCount; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const proj = projectPointToSegment(p, a, b);
    if (proj.dist <= tolerance && (!best || proj.dist < best.dist)) {
      best = {
        pathId: path.id,
        segmentIndex: i,
        t: proj.t,
        dist: proj.dist,
        endpointSide: null,
      };
    }
  }
  return best;
}

/** 檢查給定格點是否可銜接至同一條路線（端點延伸或純線路道岔交會） */
export interface SameLineAttachment {
  pathId: string;
  mode: 'extend-start' | 'extend-end' | 'junction';
}

export function findSameLineAttachment(
  point: GridPoint,
  lineId: string,
  paths: Record<string, RailPath>,
  excludePathId?: string
): SameLineAttachment | null {
  const sameLinePaths = Object.values(paths).filter(
    (p) => p.lineId === lineId && p.id !== excludePathId && p.points.length >= 2
  );

  // 統計已有幾條同線路徑經過此點（若已有交會，再從此處拉出就一律建立道岔分岔而非延伸）
  const matches: PointOnPathMatch[] = [];
  for (const p of sameLinePaths) {
    const m = findPointOnPath(point, p, 0.08);
    if (m) matches.push(m);
  }
  if (matches.length === 0) return null;

  // 若剛好落於某一條單純開放路徑的自由端點（且沒有其他同線路徑共用該點）→ 無縫延伸
  if (matches.length === 1 && matches[0].endpointSide) {
    const targetPath = paths[matches[0].pathId];
    const side = matches[0].endpointSide;
    const hasExistingJunction =
      side === 'start' ? Boolean(targetPath.startJunction) : Boolean(targetPath.endJunction);
    if (!hasExistingJunction) {
      return {
        pathId: targetPath.id,
        mode: side === 'start' ? 'extend-start' : 'extend-end',
      };
    }
  }

  // 其餘情況（落於路徑中段、頂點或已有交會點）→ 建立純線路平滑道岔分岔
  const interior = matches.find((m) => m.endpointSide === null) ?? matches[0];
  return {
    pathId: interior.pathId,
    mode: 'junction',
  };
}

/** 在所有可見路徑中尋找最靠近給定座標（邏輯格）的線段（供選取、橡皮擦、站間刪線命中測試） */
export interface NearestSegmentHit {
  pathId: string;
  lineId: string;
  segmentIndex: number;
  projectedPoint: GridPoint;
  t: number;
  dist: number;
}

export function findNearestPathSegment(
  rawGrid: GridPoint,
  paths: Record<string, RailPath>,
  lines: Record<string, RailLine>,
  maxDistGrid = 0.55
): NearestSegmentHit | null {
  let best: NearestSegmentHit | null = null;
  let bestZ = -Infinity;

  for (const path of Object.values(paths)) {
    const line = lines[path.lineId];
    if (!line || !line.visible || path.points.length < 2) continue;

    const pts = path.points;
    const segCount = path.closed ? pts.length : pts.length - 1;
    const hitRadius = Math.max(maxDistGrid, line.width * 0.58);

    for (let i = 0; i < segCount; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const proj = projectPointToSegment(rawGrid, a, b);
      if (proj.dist <= hitRadius) {
        // 優先命中上層路線（zIndex 較大），同層比距離
        const isCloserOrHigher =
          !best ||
          line.zIndex > bestZ ||
          (line.zIndex === bestZ && proj.dist < best.dist);
        if (isCloserOrHigher) {
          best = {
            pathId: path.id,
            lineId: line.id,
            segmentIndex: i,
            projectedPoint: proj.point,
            t: proj.t,
            dist: proj.dist,
          };
          bestZ = line.zIndex;
        }
      }
    }
  }

  return best;
}
