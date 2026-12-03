import type {
  GridPoint,
  JunctionTurnMode,
  RailPath,
  SegmentOverride,
} from '../types/map';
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

export interface CompiledOverrideSegment {
  segIndex: number;
  override: SegmentOverride;
  /** 此覆寫線段（已依兩端圓角與道岔精準裁切）之獨立 SVG path d */
  d: string;
  /** 若此覆寫段銜接自由起點，提供圓帽座標 */
  freeStartPt: Vec2 | null;
  /** 若此覆寫段銜接自由終點，提供圓帽座標 */
  freeEndPt: Vec2 | null;
}

export interface CompiledPathGeometry {
  pathId: string;
  /** 主路徑 SVG d（已排除局部覆寫區段，包含平滑圓角與主道岔切線） */
  mainD: string;
  /** 內層延伸路徑 SVG d（已排除局部覆寫區段，供空心雙線／雙色鐵路內心填補縫隙） */
  innerD: string;
  /** 未排除覆寫段之完整路徑 SVG d（專供選取高亮虛線外框使用） */
  fullD: string;
  /** 獨立切段編譯之局部樣式覆寫線段（免用底色遮罩，跨水域完全透明無破圖） */
  overriddenSegments: CompiledOverrideSegment[];
  /** 若採 'both' 雙向道岔，額外產出的另一側輔助切線圓弧 d */
  extraArcsD: string[];
  extraInnerArcsD: string[];
  /** 起終點是否連接於純線路交會（用於決定是否繪製自由端圓帽） */
  hasStartJunction: boolean;
  hasEndJunction: boolean;
  /** 是否為閉合環線 */
  closed: boolean;
  /** 自由起點世界座標（未接道岔、非閉合且第 0 段未被覆寫時有效） */
  freeStartPt: Vec2 | null;
  /** 自由終點世界座標（未接道岔、非閉合且末段未被覆寫時有效） */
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
        fullD: '',
        overriddenSegments: [],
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
    const isClosed = Boolean(p.closed);
    const trimStartPx = !isClosed ? endpointTrimStart.get(p.id) ?? 0 : 0;
    const trimEndPx = !isClosed ? endpointTrimEnd.get(p.id) ?? 0 : 0;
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

    const hasStartJunction = Boolean(primaryStartArc) || trimStartPx > 0.5;
    const hasEndJunction = Boolean(primaryEndArc) || trimEndPx > 0.5;

    // 篩選出實際有效的單段樣式覆寫
    const segCount = isClosed ? pts.length : pts.length - 1;
    const activeOverrides = new Map<number, SegmentOverride>();
    if (p.segmentOverrides) {
      for (const [k, ov] of Object.entries(p.segmentOverrides)) {
        const idx = Number(k);
        if (
          Number.isInteger(idx) &&
          idx >= 0 &&
          idx < segCount &&
          hasActiveSegmentOverride(ov)
        ) {
          activeOverrides.set(idx, ov);
        }
      }
    }

    const corners = computePathCorners(
      pts,
      R,
      isClosed,
      primaryStartArc,
      primaryEndArc
    );
    const fullD = buildSingleRoundedPathWithCorners(
      pts,
      corners,
      isClosed,
      primaryStartArc,
      primaryEndArc,
      0
    );

    let mainD: string;
    let innerD: string;
    let overriddenSegments: CompiledOverrideSegment[] = [];
    const excludedSegs = new Set(activeOverrides.keys());

    if (excludedSegs.size === 0) {
      mainD = fullD;
      // 內層與無縫外層在道岔切點向主幹內延伸 1.5px，完全消除縮放時之抗鋸齒細縫
      innerD = buildSingleRoundedPathWithCorners(
        pts,
        corners,
        isClosed,
        primaryStartArc,
        primaryEndArc,
        1.5
      );
    } else {
      mainD = buildBaseRoundedPathWithExclusions(
        pts,
        corners,
        isClosed,
        primaryStartArc,
        primaryEndArc,
        0,
        excludedSegs
      );
      innerD = buildBaseRoundedPathWithExclusions(
        pts,
        corners,
        isClosed,
        primaryStartArc,
        primaryEndArc,
        1.5,
        excludedSegs
      );
      overriddenSegments = buildOverrideSegments(
        pts,
        corners,
        isClosed,
        primaryStartArc,
        primaryEndArc,
        hasStartJunction,
        hasEndJunction,
        activeOverrides
      );
    }

    const extraArcsD: string[] = [];
    const extraInnerArcsD: string[] = [];

    if (!excludedSegs.has(0)) {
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
    }

    if (!excludedSegs.has(segCount - 1)) {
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
    }

    return {
      pathId: p.id,
      mainD,
      innerD,
      fullD,
      overriddenSegments,
      extraArcsD,
      extraInnerArcsD,
      hasStartJunction,
      hasEndJunction,
      closed: isClosed,
      freeStartPt:
        !isClosed && !hasStartJunction && !excludedSegs.has(0) ? pts[0] : null,
      freeEndPt:
        !isClosed && !hasEndJunction && !excludedSegs.has(segCount - 1)
          ? pts[pts.length - 1]
          : null,
    };
  });
}

interface CornerInfo {
  t1: Vec2;
  t2: Vec2;
  rEff: number;
  sweep: 0 | 1;
}

function hasActiveSegmentOverride(
  ov: SegmentOverride | undefined
): ov is SegmentOverride {
  if (!ov) return false;
  return (
    ov.style !== undefined ||
    ov.width !== undefined ||
    ov.color !== undefined ||
    ov.secondaryColor !== undefined
  );
}

/** 預計算折線各內部頂點的真實圓弧切點與半徑 */
function computePathCorners(
  pts: Vec2[],
  R: number,
  closed: boolean,
  startArc: JunctionArcSpec | null,
  endArc: JunctionArcSpec | null
): Map<number, CornerInfo> {
  const n = pts.length;
  const corners = new Map<number, CornerInfo>();
  if (n < 3 || R <= 0.5) return corners;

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
    if (lenPrev <= EPS || lenNext <= EPS) continue;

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

  return corners;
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
  const corners = computePathCorners(pts, R, closed, startArc, endArc);
  return buildSingleRoundedPathWithCorners(
    pts,
    corners,
    closed,
    startArc,
    endArc,
    junctionLeadInPx
  );
}

function buildSingleRoundedPathWithCorners(
  pts: Vec2[],
  corners: Map<number, CornerInfo>,
  closed: boolean,
  startArc: JunctionArcSpec | null,
  endArc: JunctionArcSpec | null,
  junctionLeadInPx: number
): string {
  const n = pts.length;
  if (n < 2) return '';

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

/**
 * 編譯排除局部覆寫線段後的主路徑 SVG d：
 * - 被覆寫之線段完全不繪製於主路徑中，徹底免除底色遮罩
 * - 任一轉角若至少相鄰一條非覆寫線段，則保留於主路徑；若兩側皆覆寫，轉由覆寫段繪製
 */
function buildBaseRoundedPathWithExclusions(
  pts: Vec2[],
  corners: Map<number, CornerInfo>,
  closed: boolean,
  startArc: JunctionArcSpec | null,
  endArc: JunctionArcSpec | null,
  junctionLeadInPx: number,
  excludedSegs: Set<number>
): string {
  const n = pts.length;
  if (n < 2) return '';
  const segCount = closed ? n : n - 1;
  if (excludedSegs.size >= segCount) return '';

  const cmds: string[] = [];
  let pen: Vec2 | null = null;

  const moveTo = (p: Vec2) => {
    cmds.push(`M ${fmt(p.x)} ${fmt(p.y)}`);
    pen = p;
  };
  const ensureAt = (p: Vec2) => {
    if (!pen || len(sub(pen, p)) > 0.05) {
      moveTo(p);
    }
  };
  const lineTo = (p: Vec2) => {
    cmds.push(`L ${fmt(p.x)} ${fmt(p.y)}`);
    pen = p;
  };
  const arcTo = (r: number, sweep: 0 | 1, p: Vec2) => {
    cmds.push(`A ${fmt(r)} ${fmt(r)} 0 0 ${sweep} ${fmt(p.x)} ${fmt(p.y)}`);
    pen = p;
  };

  if (closed) {
    // 從緊接於被排除線段後的第一條主線段起走，確保閉環剩餘連續區段維持單一不中斷 subpath
    let startSeg = 0;
    for (let s = 0; s < n; s++) {
      if (!excludedSegs.has(s) && excludedSegs.has((s - 1 + n) % n)) {
        startSeg = s;
        break;
      }
    }

    const firstCorner = corners.get(startSeg);
    if (firstCorner) {
      ensureAt(firstCorner.t1);
      arcTo(firstCorner.rEff, firstCorner.sweep, firstCorner.t2);
    }

    for (let step = 0; step < n; step++) {
      const i = (startSeg + step) % n;
      const nextVertex = (i + 1) % n;
      const segStart = corners.get(i)?.t2 ?? pts[i];
      const segEnd = corners.get(nextVertex)?.t1 ?? pts[nextVertex];

      if (!excludedSegs.has(i)) {
        ensureAt(segStart);
        lineTo(segEnd);
      }

      if (step < n - 1) {
        const cNext = corners.get(nextVertex);
        if (cNext && (!excludedSegs.has(i) || !excludedSegs.has(nextVertex))) {
          ensureAt(cNext.t1);
          arcTo(cNext.rEff, cNext.sweep, cNext.t2);
        }
      }
    }
    return cmds.join(' ');
  }

  // 開放路徑起點道岔（僅於第 0 段未被覆寫時留在主路徑）
  if (startArc && !excludedSegs.has(0)) {
    if (junctionLeadInPx > 0) {
      const lead = add(startArc.t1, scale(startArc.trunkDir, junctionLeadInPx));
      ensureAt(lead);
      lineTo(startArc.t1);
    } else {
      ensureAt(startArc.t1);
    }
    arcTo(startArc.rEff, startArc.sweep, startArc.t2);
  }

  for (let i = 0; i < n - 1; i++) {
    const segStart =
      i === 0
        ? startArc
          ? startArc.t2
          : pts[0]
        : corners.get(i)?.t2 ?? pts[i];
    const segEnd =
      i === n - 2
        ? endArc
          ? endArc.t2
          : pts[n - 1]
        : corners.get(i + 1)?.t1 ?? pts[i + 1];

    if (!excludedSegs.has(i)) {
      ensureAt(segStart);
      lineTo(segEnd);
    }

    if (i < n - 2) {
      const cNext = corners.get(i + 1);
      if (cNext && (!excludedSegs.has(i) || !excludedSegs.has(i + 1))) {
        ensureAt(cNext.t1);
        arcTo(cNext.rEff, cNext.sweep, cNext.t2);
      }
    }
  }

  // 開放路徑終點道岔（僅於末段未被覆寫時留在主路徑）
  if (endArc && !excludedSegs.has(n - 2)) {
    ensureAt(endArc.t2);
    arcTo(endArc.rEff, endArc.sweep, endArc.t1);
    if (junctionLeadInPx > 0) {
      lineTo(add(endArc.t1, scale(endArc.trunkDir, junctionLeadInPx)));
    }
  }

  return cmds.join(' ');
}

/** 依已裁切之兩端切點與相鄰覆寫圓角，獨立編譯每段局部樣式覆寫路徑 */
function buildOverrideSegments(
  pts: Vec2[],
  corners: Map<number, CornerInfo>,
  closed: boolean,
  startArc: JunctionArcSpec | null,
  endArc: JunctionArcSpec | null,
  hasStartJunction: boolean,
  hasEndJunction: boolean,
  activeOverrides: Map<number, SegmentOverride>
): CompiledOverrideSegment[] {
  const n = pts.length;
  const segCount = closed ? n : n - 1;
  const sortedEntries = Array.from(activeOverrides.entries()).sort(
    (a, b) => a[0] - b[0]
  );

  const results: CompiledOverrideSegment[] = [];

  for (const [segIndex, override] of sortedEntries) {
    const cmds: string[] = [];
    const nextVertex = (segIndex + 1) % n;

    // 起點與可選起點道岔弧
    if (!closed && segIndex === 0 && startArc) {
      cmds.push(`M ${fmt(startArc.t1.x)} ${fmt(startArc.t1.y)}`);
      cmds.push(
        `A ${fmt(startArc.rEff)} ${fmt(startArc.rEff)} 0 0 ${startArc.sweep} ${fmt(startArc.t2.x)} ${fmt(startArc.t2.y)}`
      );
    } else {
      const segStart =
        !closed && segIndex === 0
          ? pts[0]
          : corners.get(segIndex)?.t2 ?? pts[segIndex];
      cmds.push(`M ${fmt(segStart.x)} ${fmt(segStart.y)}`);
    }

    // 線段主體與可選終點道岔弧
    if (!closed && segIndex === n - 2 && endArc) {
      cmds.push(`L ${fmt(endArc.t2.x)} ${fmt(endArc.t2.y)}`);
      cmds.push(
        `A ${fmt(endArc.rEff)} ${fmt(endArc.rEff)} 0 0 ${endArc.sweep} ${fmt(endArc.t1.x)} ${fmt(endArc.t1.y)}`
      );
    } else {
      const segEnd =
        !closed && segIndex === n - 2
          ? pts[n - 1]
          : corners.get(nextVertex)?.t1 ?? pts[nextVertex];
      cmds.push(`L ${fmt(segEnd.x)} ${fmt(segEnd.y)}`);

      // 若下一段亦為覆寫段，該交角不在主路徑中，改由本段補齊平滑圓弧
      const hasNextSeg = closed || segIndex < n - 2;
      const nextSeg = (segIndex + 1) % segCount;
      if (hasNextSeg && activeOverrides.has(nextSeg)) {
        const cNext = corners.get(nextVertex);
        if (cNext) {
          cmds.push(
            `A ${fmt(cNext.rEff)} ${fmt(cNext.rEff)} 0 0 ${cNext.sweep} ${fmt(cNext.t2.x)} ${fmt(cNext.t2.y)}`
          );
        }
      }
    }

    results.push({
      segIndex,
      override,
      d: cmds.join(' '),
      freeStartPt:
        !closed && segIndex === 0 && !hasStartJunction ? pts[0] : null,
      freeEndPt:
        !closed && segIndex === n - 2 && !hasEndJunction ? pts[n - 1] : null,
    });
  }

  return results;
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
