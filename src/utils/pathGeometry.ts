import type { GridPoint, JunctionTurnMode, RailPath } from '../types/map';
import { GRID_UNIT } from './grid';

interface Vec2 {
  x: number;
  y: number;
}

const EPS = 1e-4;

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

function dot(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}

function cross(a: Vec2, b: Vec2): number {
  return a.x * b.y - a.y * b.x;
}

function fmt(n: number): string {
  return Math.abs(n) < 1e-6 ? '0' : Number(n.toFixed(2)).toString();
}

/** 過濾相鄰重複點（世界座標） */
function dedupeWorldPoints(points: GridPoint[]): Vec2[] {
  const result: Vec2[] = [];
  for (const p of points) {
    const w = { x: p.x * GRID_UNIT, y: p.y * GRID_UNIT };
    const prev = result[result.length - 1];
    if (!prev || len(sub(w, prev)) > EPS) {
      result.push(w);
    }
  }
  return result;
}

/**
 * 查詢世界點 P 是否落在目標路徑 targetPts 上，並回傳可沿主幹延伸的最多兩個方向向量與可用長度
 */
interface TrunkDirCandidate {
  dir: Vec2;
  availablePx: number;
  isAtEndpoint: boolean;
  endpointSide?: 'start' | 'end';
}

function findTrunkDirectionsAtPoint(
  point: Vec2,
  targetPts: Vec2[],
  targetClosed?: boolean
): TrunkDirCandidate[] {
  if (targetPts.length < 2) return [];
  const segCount = targetClosed ? targetPts.length : targetPts.length - 1;
  const candidates: TrunkDirCandidate[] = [];

  // 先檢查是否剛好落在某個頂點上
  for (let i = 0; i < targetPts.length; i++) {
    if (len(sub(point, targetPts[i])) <= 1.5) {
      const hasPrev = targetClosed || i > 0;
      const hasNext = targetClosed || i < targetPts.length - 1;
      const isStartEnd = !targetClosed && i === 0;
      const isFinishEnd = !targetClosed && i === targetPts.length - 1;

      if (hasPrev) {
        const prevPt = targetPts[(i - 1 + targetPts.length) % targetPts.length];
        const v = sub(prevPt, targetPts[i]);
        const l = len(v);
        if (l > EPS) {
          candidates.push({
            dir: scale(v, 1 / l),
            availablePx: l,
            isAtEndpoint: isFinishEnd,
            endpointSide: isFinishEnd ? 'end' : undefined,
          });
        }
      }
      if (hasNext) {
        const nextPt = targetPts[(i + 1) % targetPts.length];
        const v = sub(nextPt, targetPts[i]);
        const l = len(v);
        if (l > EPS) {
          candidates.push({
            dir: scale(v, 1 / l),
            availablePx: l,
            isAtEndpoint: isStartEnd,
            endpointSide: isStartEnd ? 'start' : undefined,
          });
        }
      }
      return candidates;
    }
  }

  // 檢查是否落在某條線段內部
  for (let i = 0; i < segCount; i++) {
    const a = targetPts[i];
    const b = targetPts[(i + 1) % targetPts.length];
    const ab = sub(b, a);
    const segLen = len(ab);
    if (segLen <= EPS) continue;
    const ap = sub(point, a);
    const t = dot(ap, ab) / (segLen * segLen);
    if (t < -0.001 || t > 1.001) continue;
    const proj = add(a, scale(ab, t));
    if (len(sub(point, proj)) <= 1.5) {
      const u = scale(ab, 1 / segLen);
      const distToA = t * segLen;
      const distToB = (1 - t) * segLen;
      if (distToA > EPS) {
        candidates.push({
          dir: scale(u, -1),
          availablePx: distToA,
          isAtEndpoint: false,
        });
      }
      if (distToB > EPS) {
        candidates.push({
          dir: u,
          availablePx: distToB,
          isAtEndpoint: false,
        });
      }
      return candidates;
    }
  }

  return candidates;
}

/** 根據道岔模式從主幹候選方向中挑選 1 或 2 個切線方向 */
function pickTrunkDirections(
  candidates: TrunkDirCandidate[],
  branchDir: Vec2,
  mode: JunctionTurnMode
): TrunkDirCandidate[] {
  if (mode === 'sharp' || candidates.length === 0) return [];
  if (candidates.length === 1) return candidates;
  if (mode === 'both') return candidates.slice(0, 2);

  // 篩除與支線幾乎重疊或反向共線的方向
  if (mode === 'left' || mode === 'right') {
    const targetSign = mode === 'left' ? -1 : 1;
    const matching = candidates.find(
      (c) => cross(branchDir, c.dir) * targetSign > 0.05
    );
    if (matching) return [matching];
  }

  // 'auto'：選擇與 branchDir 夾角最鈍（dot 最小、轉彎最順暢）的方向
  let best = candidates[0];
  let minDot = dot(best.dir, branchDir);
  for (let i = 1; i < candidates.length; i++) {
    const d = dot(candidates[i].dir, branchDir);
    if (d < minDot) {
      minDot = d;
      best = candidates[i];
    }
  }
  return [best];
}

interface JunctionArcSpec {
  /** 切入點（位於主幹線上） */
  t1: Vec2;
  /** 切出點（位於支線第一／末段上） */
  t2: Vec2;
  /** 實際圓角半徑 */
  rEff: number;
  /** SVG 圓弧掃掠方向（0 或 1） */
  sweep: 0 | 1;
  /** 沿主幹線回退距離（供主幹端點對稱 Y 分岔收齊用） */
  trimOnTrunkPx: number;
  /** 沿支線切出距離 */
  trimOnBranchPx: number;
  /** 沿主幹方向向量（從交會點指向 T1） */
  trunkDir: Vec2;
  candidate: TrunkDirCandidate;
}

/** 計算單一端點與主幹之切線圓角幾何 */
function computeJunctionArc(
  junctionPt: Vec2,
  branchDir: Vec2,
  branchSegLenPx: number,
  candidate: TrunkDirCandidate,
  cornerRadiusPx: number,
  isStart: boolean
): JunctionArcSpec | null {
  const uTrunk = candidate.dir;
  const uBranch = branchDir;
  const d = Math.max(-1, Math.min(1, dot(uTrunk, uBranch)));
  const theta = Math.acos(d);
  // 若幾乎共線（0° 或 180°）則不需額外圓角
  if (theta < 0.03 || Math.PI - theta < 0.03 || cornerRadiusPx <= 0.5) {
    return null;
  }

  const tanHalf = Math.tan(theta / 2);
  const tDesired = cornerRadiusPx / tanHalf;
  const maxTrim = Math.min(candidate.availablePx * 0.92, branchSegLenPx * 0.48);
  const tEff = Math.min(tDesired, maxTrim);
  if (tEff <= 0.5) return null;

  const rEff = tEff * tanHalf;
  const t1 = add(junctionPt, scale(uTrunk, tEff));
  const t2 = add(junctionPt, scale(uBranch, tEff));

  // 行進方向：起點道岔為 (-uTrunk -> uBranch)，終點道岔為 (-uBranch -> uTrunk)
  const inDir = isStart ? scale(uTrunk, -1) : scale(uBranch, -1);
  const outDir = isStart ? uBranch : uTrunk;
  const sweep: 0 | 1 = cross(inDir, outDir) > 0 ? 1 : 0;

  return {
    t1,
    t2,
    rEff,
    sweep,
    trimOnTrunkPx: tEff,
    trimOnBranchPx: tEff,
    trunkDir: uTrunk,
    candidate,
  };
}

export interface CompiledPathGeometry {
  pathId: string;
  /** 主路徑 SVG d（包含所有平滑圓角與主道岔切線） */
  mainD: string;
  /** 內層延伸路徑 SVG d（供空心雙線／雙色鐵路內心填補交會處亞像素縫隙） */
  innerD: string;
  /** 若採 'both' 雙向道岔，額外產出的另一側輔助切線圓弧 d */
  extraArcsD: string[];
  extraInnerArcsD: string[];
  /** 起終點是否連接於純線路交會（用於決定是否繪製自由端圓帽） */
  hasStartJunction: boolean;
  hasEndJunction: boolean;
  /** 是否為閉合環線 */
  closed: boolean;
  /** 自由起點世界座標（未接道岔且非閉合時有效） */
  freeStartPt: Vec2 | null;
  /** 自由終點世界座標（未接道岔且非閉合時有效） */
  freeEndPt: Vec2 | null;
}

/**
 * 編譯同一條路線下的全部路徑，解析：
 * 1. 所有 8 方位真實圓弧轉角
 * 2. 純線路平滑道岔交會（startJunction / endJunction）
 * 3. 對稱 Y 分岔時主幹端點自動回退至切點（避免主幹凸出分岔口）
 */
export function compileLinePaths(
  linePaths: RailPath[],
  cornerRadiusGrid: number
): CompiledPathGeometry[] {
  const R = Math.max(0, cornerRadiusGrid * GRID_UNIT);
  const worldMap = new Map<string, Vec2[]>();
  const pathById = new Map<string, RailPath>();

  for (const p of linePaths) {
    worldMap.set(p.id, dedupeWorldPoints(p.points));
    pathById.set(p.id, p);
  }

  // 記錄當支線接在某主路徑的「端點」時，主路徑該端點應回退的最大切線距離（用於對稱 Y 分岔）
  const endpointTrimStart = new Map<string, number>();
  const endpointTrimEnd = new Map<string, number>();

  // 預先解析所有路徑的起終點道岔圓角
  const resolvedStartArcs = new Map<string, JunctionArcSpec[]>();
  const resolvedEndArcs = new Map<string, JunctionArcSpec[]>();

  for (const p of linePaths) {
    const pts = worldMap.get(p.id) ?? [];
    if (pts.length < 2 || p.closed) continue;

    if (p.startJunction) {
      const target = pathById.get(p.startJunction.targetPathId);
      const targetPts = target ? worldMap.get(target.id) : undefined;
      if (target && targetPts && targetPts.length >= 2) {
        const jPt = pts[0];
        const segVec = sub(pts[1], pts[0]);
        const segLen = len(segVec);
        const branchDir = normalize(segVec);
        const candidates = findTrunkDirectionsAtPoint(jPt, targetPts, target.closed);
        const picked = pickTrunkDirections(candidates, branchDir, p.startJunction.turnMode);
        const arcs: JunctionArcSpec[] = [];
        for (const c of picked) {
          const arc = computeJunctionArc(jPt, branchDir, segLen, c, R, true);
          if (arc) {
            arcs.push(arc);
            if (c.isAtEndpoint && c.endpointSide === 'start') {
              endpointTrimStart.set(
                target.id,
                Math.max(endpointTrimStart.get(target.id) ?? 0, arc.trimOnTrunkPx)
              );
            } else if (c.isAtEndpoint && c.endpointSide === 'end') {
              endpointTrimEnd.set(
                target.id,
                Math.max(endpointTrimEnd.get(target.id) ?? 0, arc.trimOnTrunkPx)
              );
            }
          }
        }
        if (arcs.length > 0) {
          resolvedStartArcs.set(p.id, arcs);
        }
      }
    }

    if (p.endJunction) {
      const target = pathById.get(p.endJunction.targetPathId);
      const targetPts = target ? worldMap.get(target.id) : undefined;
      if (target && targetPts && targetPts.length >= 2) {
        const lastIdx = pts.length - 1;
        const jPt = pts[lastIdx];
        const segVec = sub(pts[lastIdx - 1], jPt);
        const segLen = len(segVec);
        const branchDir = normalize(segVec);
        const candidates = findTrunkDirectionsAtPoint(jPt, targetPts, target.closed);
        const picked = pickTrunkDirections(candidates, branchDir, p.endJunction.turnMode);
        const arcs: JunctionArcSpec[] = [];
        for (const c of picked) {
          const arc = computeJunctionArc(jPt, branchDir, segLen, c, R, false);
          if (arc) {
            arcs.push(arc);
            if (c.isAtEndpoint && c.endpointSide === 'start') {
              endpointTrimStart.set(
                target.id,
                Math.max(endpointTrimStart.get(target.id) ?? 0, arc.trimOnTrunkPx)
              );
            } else if (c.isAtEndpoint && c.endpointSide === 'end') {
              endpointTrimEnd.set(
                target.id,
                Math.max(endpointTrimEnd.get(target.id) ?? 0, arc.trimOnTrunkPx)
              );
            }
          }
        }
        if (arcs.length > 0) {
          resolvedEndArcs.set(p.id, arcs);
        }
      }
    }
  }

  // 正式為每條路徑組裝圓角 SVG d 字串
  return linePaths.map((p) => {
    const rawPts = worldMap.get(p.id) ?? [];
    if (rawPts.length < 2) {
      return {
        pathId: p.id,
        mainD: '',
        innerD: '',
        extraArcsD: [],
        extraInnerArcsD: [],
        hasStartJunction: false,
        hasEndJunction: false,
        closed: Boolean(p.closed),
        freeStartPt: null,
        freeEndPt: null,
      };
    }

    // 若此路徑端點有支線做對稱道岔，將端點微調回退至切點 T1（僅供主路徑渲染）
    const pts = rawPts.map((pt) => ({ ...pt }));
    const trimStartPx = !p.closed ? endpointTrimStart.get(p.id) ?? 0 : 0;
    const trimEndPx = !p.closed ? endpointTrimEnd.get(p.id) ?? 0 : 0;
    if (trimStartPx > 0.5 && pts.length >= 2) {
      const segVec = sub(pts[1], pts[0]);
      const segLen = len(segVec);
      if (segLen > trimStartPx + 1) {
        pts[0] = add(pts[0], scale(normalize(segVec), trimStartPx));
      }
    }
    if (trimEndPx > 0.5 && pts.length >= 2) {
      const last = pts.length - 1;
      const segVec = sub(pts[last - 1], pts[last]);
      const segLen = len(segVec);
      if (segLen > trimEndPx + 1) {
        pts[last] = add(pts[last], scale(normalize(segVec), trimEndPx));
      }
    }

    const startArcs = resolvedStartArcs.get(p.id) ?? [];
    const endArcs = resolvedEndArcs.get(p.id) ?? [];
    const primaryStartArc = startArcs[0] ?? null;
    const primaryEndArc = endArcs[0] ?? null;

    const mainD = buildSingleRoundedPath(
      pts,
      R,
      Boolean(p.closed),
      primaryStartArc,
      primaryEndArc,
      0
    );

    // 內層與無縫外層在道岔切點向主幹內延伸 1.5px，完全消除縮放時之抗鋸齒細縫
    const innerD = buildSingleRoundedPath(
      pts,
      R,
      Boolean(p.closed),
      primaryStartArc,
      primaryEndArc,
      1.5
    );

    const extraArcsD: string[] = [];
    const extraInnerArcsD: string[] = [];

    for (let i = 1; i < startArcs.length; i++) {
      const arc = startArcs[i];
      extraArcsD.push(
        `M ${fmt(arc.t1.x)} ${fmt(arc.t1.y)} A ${fmt(arc.rEff)} ${fmt(arc.rEff)} 0 0 ${arc.sweep} ${fmt(arc.t2.x)} ${fmt(arc.t2.y)}`
      );
      const lead = add(arc.t1, scale(arc.trunkDir, 1.5));
      extraInnerArcsD.push(
        `M ${fmt(lead.x)} ${fmt(lead.y)} L ${fmt(arc.t1.x)} ${fmt(arc.t1.y)} A ${fmt(arc.rEff)} ${fmt(arc.rEff)} 0 0 ${arc.sweep} ${fmt(arc.t2.x)} ${fmt(arc.t2.y)}`
      );
    }

    for (let i = 1; i < endArcs.length; i++) {
      const arc = endArcs[i];
      extraArcsD.push(
        `M ${fmt(arc.t2.x)} ${fmt(arc.t2.y)} A ${fmt(arc.rEff)} ${fmt(arc.rEff)} 0 0 ${arc.sweep} ${fmt(arc.t1.x)} ${fmt(arc.t1.y)}`
      );
      const lead = add(arc.t1, scale(arc.trunkDir, 1.5));
      extraInnerArcsD.push(
        `M ${fmt(arc.t2.x)} ${fmt(arc.t2.y)} A ${fmt(arc.rEff)} ${fmt(arc.rEff)} 0 0 ${arc.sweep} ${fmt(arc.t1.x)} ${fmt(arc.t1.y)} L ${fmt(lead.x)} ${fmt(lead.y)}`
      );
    }

    const hasStartJunction = Boolean(primaryStartArc) || trimStartPx > 0.5;
    const hasEndJunction = Boolean(primaryEndArc) || trimEndPx > 0.5;

    return {
      pathId: p.id,
      mainD,
      innerD,
      extraArcsD,
      extraInnerArcsD,
      hasStartJunction,
      hasEndJunction,
      closed: Boolean(p.closed),
      freeStartPt: !p.closed && !hasStartJunction ? pts[0] : null,
      freeEndPt: !p.closed && !hasEndJunction ? pts[pts.length - 1] : null,
    };
  });
}

/** 將單條折線（含內角與起終點道岔圓弧）組合成精準 SVG path d */
function buildSingleRoundedPath(
  pts: Vec2[],
  R: number,
  closed: boolean,
  startArc: JunctionArcSpec | null,
  endArc: JunctionArcSpec | null,
  junctionLeadInPx: number
): string {
  const n = pts.length;
  if (n < 2) return '';

  // 預計算每個內部頂點的圓弧資訊
  interface CornerInfo {
    t1: Vec2;
    t2: Vec2;
    rEff: number;
    sweep: 0 | 1;
  }

  const corners = new Map<number, CornerInfo>();
  const startIdx = closed ? 0 : 1;
  const endIdx = closed ? n - 1 : n - 2;

  for (let i = startIdx; i <= endIdx; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];

    const vPrev = sub(prev, curr);
    const vNext = sub(next, curr);
    const lenPrev = len(vPrev);
    const lenNext = len(vNext);
    if (lenPrev <= EPS || lenNext <= EPS || R <= 0.5) continue;

    const uPrev = scale(vPrev, 1 / lenPrev);
    const uNext = scale(vNext, 1 / lenNext);
    const d = Math.max(-1, Math.min(1, dot(uPrev, uNext)));
    const theta = Math.acos(d);
    if (theta < 0.03 || Math.PI - theta < 0.03) continue;

    const tanHalf = Math.tan(theta / 2);
    const tDesired = R / tanHalf;

    // 保留另一端圓角或道岔空間，避免兩相鄰圓角重疊
    const prevIsRounded = closed || i - 1 > 0 || Boolean(startArc);
    const nextIsRounded = closed || i + 1 < n - 1 || Boolean(endArc);
    const maxPrev = lenPrev * (prevIsRounded ? 0.48 : 0.94);
    const maxNext = lenNext * (nextIsRounded ? 0.48 : 0.94);
    const tEff = Math.min(tDesired, maxPrev, maxNext);
    if (tEff <= 0.5) continue;

    const rEff = tEff * tanHalf;
    const t1 = add(curr, scale(uPrev, tEff));
    const t2 = add(curr, scale(uNext, tEff));
    const inDir = scale(uPrev, -1);
    const outDir = uNext;
    const sweep: 0 | 1 = cross(inDir, outDir) > 0 ? 1 : 0;

    corners.set(i, { t1, t2, rEff, sweep });
  }

  const cmds: string[] = [];

  if (closed) {
    const c0 = corners.get(0);
    const firstStart = c0 ? c0.t1 : pts[0];
    cmds.push(`M ${fmt(firstStart.x)} ${fmt(firstStart.y)}`);
    for (let i = 0; i < n; i++) {
      const c = corners.get(i);
      if (c) {
        if (i > 0) cmds.push(`L ${fmt(c.t1.x)} ${fmt(c.t1.y)}`);
        cmds.push(
          `A ${fmt(c.rEff)} ${fmt(c.rEff)} 0 0 ${c.sweep} ${fmt(c.t2.x)} ${fmt(c.t2.y)}`
        );
      } else {
        if (i > 0) cmds.push(`L ${fmt(pts[i].x)} ${fmt(pts[i].y)}`);
      }
    }
    cmds.push('Z');
    return cmds.join(' ');
  }

  // 開放路徑起點
  if (startArc) {
    if (junctionLeadInPx > 0) {
      const lead = add(startArc.t1, scale(startArc.trunkDir, junctionLeadInPx));
      cmds.push(`M ${fmt(lead.x)} ${fmt(lead.y)}`);
      cmds.push(`L ${fmt(startArc.t1.x)} ${fmt(startArc.t1.y)}`);
    } else {
      cmds.push(`M ${fmt(startArc.t1.x)} ${fmt(startArc.t1.y)}`);
    }
    cmds.push(
      `A ${fmt(startArc.rEff)} ${fmt(startArc.rEff)} 0 0 ${startArc.sweep} ${fmt(startArc.t2.x)} ${fmt(startArc.t2.y)}`
    );
  } else {
    cmds.push(`M ${fmt(pts[0].x)} ${fmt(pts[0].y)}`);
  }

  // 中間頂點
  for (let i = 1; i < n - 1; i++) {
    const c = corners.get(i);
    if (c) {
      cmds.push(`L ${fmt(c.t1.x)} ${fmt(c.t1.y)}`);
      cmds.push(
        `A ${fmt(c.rEff)} ${fmt(c.rEff)} 0 0 ${c.sweep} ${fmt(c.t2.x)} ${fmt(c.t2.y)}`
      );
    } else {
      cmds.push(`L ${fmt(pts[i].x)} ${fmt(pts[i].y)}`);
    }
  }

  // 開放路徑終點
  if (endArc) {
    cmds.push(`L ${fmt(endArc.t2.x)} ${fmt(endArc.t2.y)}`);
    cmds.push(
      `A ${fmt(endArc.rEff)} ${fmt(endArc.rEff)} 0 0 ${endArc.sweep} ${fmt(endArc.t1.x)} ${fmt(endArc.t1.y)}`
    );
    if (junctionLeadInPx > 0) {
      const lead = add(endArc.t1, scale(endArc.trunkDir, junctionLeadInPx));
      cmds.push(`L ${fmt(lead.x)} ${fmt(lead.y)}`);
    }
  } else {
    const last = pts[n - 1];
    cmds.push(`L ${fmt(last.x)} ${fmt(last.y)}`);
  }

  return cmds.join(' ');
}

/** 編譯任意點列為平滑圓弧 SVG path d（供拉線即時預覽、橡皮擦與站間刪除高亮共用） */
export function compileSimpleRoundedD(
  points: GridPoint[],
  cornerRadiusGrid: number,
  closed = false
): string {
  const pts = dedupeWorldPoints(points);
  if (pts.length < 2) return '';
  return buildSingleRoundedPath(
    pts,
    Math.max(0, cornerRadiusGrid * GRID_UNIT),
    closed,
    null,
    null,
    0
  );
}

/** 取得路徑上單一線段 segIndex 的直線段 SVG d（世界座標） */
export function buildSegmentLineD(
  points: GridPoint[],
  segIndex: number,
  closed = false
): string {
  const n = points.length;
  if (n < 2) return '';
  const segCount = closed ? n : n - 1;
  if (segIndex < 0 || segIndex >= segCount) return '';
  const a = points[segIndex];
  const b = points[(segIndex + 1) % n];
  return `M ${fmt(a.x * GRID_UNIT)} ${fmt(a.y * GRID_UNIT)} L ${fmt(b.x * GRID_UNIT)} ${fmt(b.y * GRID_UNIT)}`;
}
