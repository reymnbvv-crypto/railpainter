import type {
  CompositeAlignmentOverride,
  CompositeSpec,
  CompositeTemplate,
  GridPoint,
  ProjectData,
  RailLine,
  RailPath,
  SegmentOverride,
  Station,
} from '../types/map';
import {
  computeSmartContinuationAlignment,
  isCompositePath,
  resolvePathCompositeSpec,
} from './compositeGeometry';
import { createId } from './grid';
import {
  findPointOnPath,
  findSameLineAttachment,
  pointsEqual,
  projectPointToSegment,
  simplifyOctilinearPoints,
} from './octilinear';

/** 篩選出所有非共線單線路徑（防止單線拉線從共線端點分岔拉出時誤併入共線本體） */
function filterSingleLinePaths(
  paths: Record<string, RailPath>,
  compositeTemplates: Record<string, CompositeTemplate> | undefined,
  lines: Record<string, RailLine>
): Record<string, RailPath> {
  const out: Record<string, RailPath> = {};
  for (const [id, p] of Object.entries(paths)) {
    if (!isCompositePath(p, compositeTemplates, lines)) {
      out[id] = p;
    }
  }
  return out;
}

/**
 * 處理完成拉線後的路徑寫入：
 * 支援新路徑、端點無縫延伸、首尾相接閉合環線、與同線純線路平滑道岔交會。
 */
export function applyCommitDrawnPath(
  prev: ProjectData,
  lineId: string,
  rawPoints: GridPoint[]
): { project: ProjectData; resultPathId: string | null } {
  if (!prev.lines[lineId] || rawPoints.length < 2) {
    return { project: prev, resultPathId: null };
  }

  const isLoop =
    rawPoints.length >= 4 &&
    pointsEqual(rawPoints[0], rawPoints[rawPoints.length - 1]);
  const simplified = simplifyOctilinearPoints(rawPoints, isLoop);
  if (simplified.length < 2) {
    return { project: prev, resultPathId: null };
  }

  // 1) 首尾閉合環線
  if (isLoop && simplified.length >= 3) {
    const newId = createId('path');
    const newPath: RailPath = {
      id: newId,
      lineId,
      points: simplified,
      closed: true,
    };
    return {
      project: {
        ...prev,
        paths: { ...prev.paths, [newId]: newPath },
      },
      resultPathId: newId,
    };
  }

  const singlePaths = filterSingleLinePaths(
    prev.paths,
    prev.compositeTemplates,
    prev.lines
  );
  const firstPt = simplified[0];
  const lastPt = simplified[simplified.length - 1];
  const startAttach = findSameLineAttachment(firstPt, lineId, singlePaths);

  // 2) 從既有開放單線路徑之自由端點延伸
  if (
    startAttach &&
    (startAttach.mode === 'extend-start' || startAttach.mode === 'extend-end')
  ) {
    const target = prev.paths[startAttach.pathId];
    if (target && !target.closed) {
      const mergedRaw =
        startAttach.mode === 'extend-end'
          ? [...target.points, ...simplified.slice(1)]
          : [...simplified.slice(1).reverse(), ...target.points];

      const mergedIsLoop =
        mergedRaw.length >= 4 &&
        pointsEqual(mergedRaw[0], mergedRaw[mergedRaw.length - 1]);
      const mergedPts = simplifyOctilinearPoints(mergedRaw, mergedIsLoop);

      const endAttach = mergedIsLoop
        ? null
        : findSameLineAttachment(lastPt, lineId, singlePaths, target.id);

      const updated: RailPath = {
        ...target,
        points: mergedPts,
        closed: mergedIsLoop ? true : undefined,
        startJunction:
          startAttach.mode === 'extend-start' && endAttach
            ? { targetPathId: endAttach.pathId, turnMode: 'auto' }
            : target.startJunction,
        endJunction:
          startAttach.mode === 'extend-end' && endAttach
            ? { targetPathId: endAttach.pathId, turnMode: 'auto' }
            : target.endJunction,
      };
      return {
        project: {
          ...prev,
          paths: { ...prev.paths, [target.id]: updated },
        },
        resultPathId: target.id,
      };
    }
  }

  // 3) 建立新路徑（並自動偵測起／終點是否接於同線道岔交會）
  const newId = createId('path');
  const endAttach = findSameLineAttachment(lastPt, lineId, singlePaths);

  const newPath: RailPath = {
    id: newId,
    lineId,
    points: simplified,
    startJunction: startAttach
      ? { targetPathId: startAttach.pathId, turnMode: 'auto' }
      : null,
    endJunction: endAttach
      ? { targetPathId: endAttach.pathId, turnMode: 'auto' }
      : null,
  };

  return {
    project: {
      ...prev,
      paths: { ...prev.paths, [newId]: newPath },
    },
    resultPathId: newId,
  };
}

/**
 * 偵測共線路徑起終點是否緊接既有共線或共軸單線，自動求解 0 誤差對齊參數（支援三線縮兩線與單線擴雙線）。
 */
export function findSmartAlignmentForCompositePath(
  points: GridPoint[],
  spec: CompositeSpec,
  paths: Record<string, RailPath>,
  compositeTemplates: Record<string, CompositeTemplate> | undefined,
  lines: Record<string, RailLine>,
  excludePathId?: string
): {
  reversed: boolean;
  alignmentOverride: CompositeAlignmentOverride;
  matchedPathId: string;
} | null {
  if (points.length < 2) return null;
  const firstPt = points[0];
  const lastPt = points[points.length - 1];

  const normDir = (a: GridPoint, b: GridPoint) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy);
    return l > 1e-4 ? { x: dx / l, y: dy / l } : { x: 1, y: 0 };
  };
  const firstDir = normDir(points[0], points[1]);
  const lastDir = normDir(points[points.length - 2], points[points.length - 1]);

  // 1) 優先比對端點相接之既有共線路徑（如共三線縮共兩線）
  for (const other of Object.values(paths)) {
    if (other.id === excludePathId || other.closed || other.points.length < 2) {
      continue;
    }
    const otherSpec = resolvePathCompositeSpec(other, compositeTemplates, lines);
    if (!otherSpec) continue;

    const otherStart = other.points[0];
    const otherEnd = other.points[other.points.length - 1];

    if (pointsEqual(firstPt, otherEnd)) {
      const res = computeSmartContinuationAlignment(
        other,
        otherSpec,
        true,
        spec,
        firstDir,
        lines
      );
      if (res) return { ...res, matchedPathId: other.id };
    }
    if (pointsEqual(firstPt, otherStart)) {
      const res = computeSmartContinuationAlignment(
        other,
        otherSpec,
        false,
        spec,
        firstDir,
        lines
      );
      if (res) return { ...res, matchedPathId: other.id };
    }
    if (pointsEqual(lastPt, otherEnd)) {
      const res = computeSmartContinuationAlignment(
        other,
        otherSpec,
        true,
        spec,
        lastDir,
        lines
      );
      if (res) return { ...res, matchedPathId: other.id };
    }
    if (pointsEqual(lastPt, otherStart)) {
      const res = computeSmartContinuationAlignment(
        other,
        otherSpec,
        false,
        spec,
        lastDir,
        lines
      );
      if (res) return { ...res, matchedPathId: other.id };
    }
  }

  // 2) 次優比對共軸相接之既有單線路徑（單線平直匯入雙線共線時，自動鎖定該子軌中心）
  for (const other of Object.values(paths)) {
    if (other.id === excludePathId || other.closed || other.points.length < 2) {
      continue;
    }
    if (isCompositePath(other, compositeTemplates, lines)) continue;
    const laneIdx = spec.lanes.findIndex((lane) => lane.lineId === other.lineId);
    if (laneIdx === -1) continue;

    const otherStart = other.points[0];
    const otherEnd = other.points[other.points.length - 1];
    const otherStartDir = normDir(other.points[0], other.points[1]);
    const otherEndDir = normDir(
      other.points[other.points.length - 2],
      other.points[other.points.length - 1]
    );

    const checkCollinear = (
      a: { x: number; y: number },
      b: { x: number; y: number }
    ) => Math.abs(a.x * b.x + a.y * b.y) > 0.96;

    if (
      (pointsEqual(firstPt, otherEnd) && checkCollinear(firstDir, otherEndDir)) ||
      (pointsEqual(firstPt, otherStart) && checkCollinear(firstDir, otherStartDir)) ||
      (pointsEqual(lastPt, otherEnd) && checkCollinear(lastDir, otherEndDir)) ||
      (pointsEqual(lastPt, otherStart) && checkCollinear(lastDir, otherStartDir))
    ) {
      return {
        reversed: false,
        alignmentOverride: {
          alignment: 'lane',
          alignmentLaneIndex: laneIdx,
          lateralOffset: 0,
        },
        matchedPathId: other.id,
      };
    }
  }

  return null;
}

/** 以指定共線模板完成拉線並自動套用智慧承接對齊（若起終點貼合既有共線／共軸單線） */
export function applyCommitCompositeDrawnPath(
  prev: ProjectData,
  templateId: string,
  rawPoints: GridPoint[]
): { project: ProjectData; resultPathId: string | null } {
  const tpl = prev.compositeTemplates?.[templateId];
  if (!tpl || rawPoints.length < 2) {
    return { project: prev, resultPathId: null };
  }
  const validLanes = tpl.lanes.filter((lane) => Boolean(prev.lines[lane.lineId]));
  if (validLanes.length < 2) {
    return { project: prev, resultPathId: null };
  }

  const isLoop =
    rawPoints.length >= 4 &&
    pointsEqual(rawPoints[0], rawPoints[rawPoints.length - 1]);
  const simplified = simplifyOctilinearPoints(rawPoints, isLoop);
  if (simplified.length < 2) {
    return { project: prev, resultPathId: null };
  }

  const smartAlign =
    !isLoop
      ? findSmartAlignmentForCompositePath(
          simplified,
          tpl,
          prev.paths,
          prev.compositeTemplates,
          prev.lines
        )
      : null;

  const newId = createId('path');
  const newPath: RailPath = {
    id: newId,
    lineId: validLanes[0].lineId,
    points: simplified,
    ...(isLoop && simplified.length >= 3 ? { closed: true } : {}),
    compositeTemplateId: tpl.id,
    compositeDetached: false,
    ...(smartAlign?.reversed ? { compositeReversed: true } : {}),
    ...(smartAlign?.alignmentOverride
      ? { compositeAlignmentOverride: smartAlign.alignmentOverride }
      : {}),
  };

  return {
    project: {
      ...prev,
      paths: { ...prev.paths, [newId]: newPath },
    },
    resultPathId: newId,
  };
}

/** 移動路徑單一頂點（並同步連動吸附於該頂點之同線道岔與線上車站） */
export function applyMovePathVertex(
  baseProject: ProjectData,
  pathId: string,
  vertexIndex: number,
  nextPoint: GridPoint
): ProjectData {
  const path = baseProject.paths[pathId];
  if (!path || vertexIndex < 0 || vertexIndex >= path.points.length) {
    return baseProject;
  }
  const oldPt = path.points[vertexIndex];
  if (pointsEqual(oldPt, nextPoint)) return baseProject;

  const dx = nextPoint.x - oldPt.x;
  const dy = nextPoint.y - oldPt.y;

  const nextPoints = path.points.map((pt, i) =>
    i === vertexIndex ? { ...nextPoint } : pt
  );

  const nextPaths: Record<string, RailPath> = {
    ...baseProject.paths,
    [pathId]: {
      ...path,
      points: nextPoints,
    },
  };

  // 連動任何交會端點正好落在 oldPt 上之同線支線
  for (const other of Object.values(baseProject.paths)) {
    if (other.id === pathId || other.lineId !== path.lineId || other.points.length < 2) {
      continue;
    }
    let changed = false;
    const otherPts = other.points.map((pt) => ({ ...pt }));
    if (
      other.startJunction?.targetPathId === pathId &&
      pointsEqual(otherPts[0], oldPt, 0.08)
    ) {
      otherPts[0] = { ...nextPoint };
      changed = true;
    }
    const lastIdx = otherPts.length - 1;
    if (
      other.endJunction?.targetPathId === pathId &&
      pointsEqual(otherPts[lastIdx], oldPt, 0.08)
    ) {
      otherPts[lastIdx] = { ...nextPoint };
      changed = true;
    }
    if (changed) {
      nextPaths[other.id] = { ...other, points: otherPts };
    }
  }

  // 若啟用「移線自動帶動車站」，同步平移原位於該頂點之車站
  let nextStations = baseProject.stations;
  if (baseProject.settings.moveStationsWithLine) {
    const movedStations: Record<string, Station> = { ...baseProject.stations };
    let anyStationMoved = false;
    for (const st of Object.values(baseProject.stations)) {
      if (pointsEqual(st, oldPt, 0.08)) {
        movedStations[st.id] = {
          ...st,
          x: roundGrid(st.x + dx),
          y: roundGrid(st.y + dy),
        };
        anyStationMoved = true;
      }
    }
    if (anyStationMoved) {
      nextStations = movedStations;
    }
  }

  return {
    ...baseProject,
    paths: nextPaths,
    stations: nextStations,
  };
}

/** 整段直線平行滑動（兩側相鄰線段自動伸縮銜接，並連動交會支線與線上車站） */
export function applySlidePathSegment(
  baseProject: ProjectData,
  pathId: string,
  segIndex: number,
  dx: number,
  dy: number
): ProjectData {
  if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) return baseProject;
  const path = baseProject.paths[pathId];
  if (!path || path.points.length < 2) return baseProject;

  const n = path.points.length;
  const segCount = path.closed ? n : n - 1;
  if (segIndex < 0 || segIndex >= segCount) return baseProject;

  const idxA = segIndex;
  const idxB = (segIndex + 1) % n;
  const origA = path.points[idxA];
  const origB = path.points[idxB];

  const nextPoints = path.points.map((pt, i) =>
    i === idxA || i === idxB
      ? { x: roundGrid(pt.x + dx), y: roundGrid(pt.y + dy) }
      : pt
  );

  const nextPaths: Record<string, RailPath> = {
    ...baseProject.paths,
    [pathId]: {
      ...path,
      points: nextPoints,
    },
  };

  // 連動交會端點原本位於此線段 [origA, origB] 上的同線支線
  for (const other of Object.values(baseProject.paths)) {
    if (other.id === pathId || other.lineId !== path.lineId || other.points.length < 2) {
      continue;
    }
    let changed = false;
    const otherPts = other.points.map((pt) => ({ ...pt }));
    if (other.startJunction?.targetPathId === pathId) {
      const proj = projectPointToSegment(otherPts[0], origA, origB);
      if (proj.dist <= 0.08) {
        otherPts[0] = {
          x: roundGrid(otherPts[0].x + dx),
          y: roundGrid(otherPts[0].y + dy),
        };
        changed = true;
      }
    }
    const lastIdx = otherPts.length - 1;
    if (other.endJunction?.targetPathId === pathId) {
      const proj = projectPointToSegment(otherPts[lastIdx], origA, origB);
      if (proj.dist <= 0.08) {
        otherPts[lastIdx] = {
          x: roundGrid(otherPts[lastIdx].x + dx),
          y: roundGrid(otherPts[lastIdx].y + dy),
        };
        changed = true;
      }
    }
    if (changed) {
      nextPaths[other.id] = { ...other, points: otherPts };
    }
  }

  // 若啟用「移線自動帶動車站」，將位於此線段上的車站同步平移
  let nextStations = baseProject.stations;
  if (baseProject.settings.moveStationsWithLine) {
    const movedStations: Record<string, Station> = { ...baseProject.stations };
    let anyStationMoved = false;
    for (const st of Object.values(baseProject.stations)) {
      const proj = projectPointToSegment(st, origA, origB);
      if (proj.dist <= 0.08) {
        movedStations[st.id] = {
          ...st,
          x: roundGrid(st.x + dx),
          y: roundGrid(st.y + dy),
        };
        anyStationMoved = true;
      }
    }
    if (anyStationMoved) {
      nextStations = movedStations;
    }
  }

  return {
    ...baseProject,
    paths: nextPaths,
    stations: nextStations,
  };
}

/** 在指定線段插入新轉折頂點 */
export function applyInsertPathVertex(
  prev: ProjectData,
  pathId: string,
  segIndex: number,
  point: GridPoint
): { project: ProjectData; insertedIndex: number } {
  const path = prev.paths[pathId];
  if (!path || path.points.length < 2) {
    return { project: prev, insertedIndex: -1 };
  }
  const n = path.points.length;
  const segCount = path.closed ? n : n - 1;
  if (segIndex < 0 || segIndex >= segCount) {
    return { project: prev, insertedIndex: -1 };
  }

  const insertAt = segIndex + 1;
  const nextPoints = [
    ...path.points.slice(0, insertAt),
    { x: roundGrid(point.x), y: roundGrid(point.y) },
    ...path.points.slice(insertAt),
  ];

  // 平移後續的 segmentOverrides 索引
  let nextOverrides: Record<number, SegmentOverride> | undefined;
  if (path.segmentOverrides) {
    nextOverrides = {};
    for (const [k, ov] of Object.entries(path.segmentOverrides)) {
      const idx = Number(k);
      if (idx < segIndex) nextOverrides[idx] = ov;
      else if (idx === segIndex) {
        nextOverrides[idx] = ov;
        nextOverrides[idx + 1] = ov;
      } else {
        nextOverrides[idx + 1] = ov;
      }
    }
  }

  return {
    project: {
      ...prev,
      paths: {
        ...prev.paths,
        [pathId]: {
          ...path,
          points: nextPoints,
          segmentOverrides: nextOverrides,
        },
      },
    },
    insertedIndex: insertAt,
  };
}

/** 刪除路徑上指定頂點（若剩餘少於 2 點則整條刪除） */
export function applyDeletePathVertex(
  prev: ProjectData,
  pathId: string,
  vertexIndex: number
): ProjectData {
  const path = prev.paths[pathId];
  if (!path || vertexIndex < 0 || vertexIndex >= path.points.length) {
    return prev;
  }
  if (path.points.length <= 2) {
    return applyDeletePath(prev, pathId);
  }
  const nextPoints = path.points.filter((_, i) => i !== vertexIndex);
  const nextClosed = path.closed && nextPoints.length >= 3;
  return {
    ...prev,
    paths: {
      ...prev.paths,
      [pathId]: {
        ...path,
        points: nextPoints,
        closed: nextClosed ? true : undefined,
        segmentOverrides: undefined,
      },
    },
  };
}

/** 橡皮擦清除單一線段：頭尾段則截短、中段則拆成前後兩條路徑、僅 1 段則刪除路徑 */
export function applyErasePathSegment(
  prev: ProjectData,
  pathId: string,
  segIndex: number
): ProjectData {
  const path = prev.paths[pathId];
  if (!path || path.points.length < 2) return prev;

  const pts = path.points;
  const n = pts.length;

  // 閉合環線擦除一段 → 解開為一條開放路徑
  if (path.closed) {
    if (segIndex < 0 || segIndex >= n) return prev;
    const opened: GridPoint[] = [];
    for (let k = 1; k <= n; k++) {
      opened.push(pts[(segIndex + k) % n]);
    }
    return {
      ...prev,
      paths: {
        ...prev.paths,
        [pathId]: {
          ...path,
          points: opened,
          closed: undefined,
          segmentOverrides: undefined,
        },
      },
    };
  }

  const segCount = n - 1;
  if (segIndex < 0 || segIndex >= segCount) return prev;

  // 只有 1 段 → 直接刪除整條路徑
  if (segCount === 1) {
    return applyDeletePath(prev, pathId);
  }

  const nextPaths: Record<string, RailPath> = { ...prev.paths };
  const replacementIds: string[] = [];

  if (segIndex === 0) {
    // 清除第一段 → 截短起點
    nextPaths[pathId] = {
      ...path,
      points: pts.slice(1),
      startJunction: null,
      segmentOverrides: undefined,
    };
    replacementIds.push(pathId);
  } else if (segIndex === segCount - 1) {
    // 清除最後一段 → 截短終點
    nextPaths[pathId] = {
      ...path,
      points: pts.slice(0, -1),
      endJunction: null,
      segmentOverrides: undefined,
    };
    replacementIds.push(pathId);
  } else {
    // 清除中段 → 拆為前段與後段
    const prefixPts = pts.slice(0, segIndex + 1);
    const suffixPts = pts.slice(segIndex + 1);
    const suffixId = createId('path');

    nextPaths[pathId] = {
      ...path,
      points: prefixPts,
      endJunction: null,
      segmentOverrides: undefined,
    };
    nextPaths[suffixId] = {
      ...path,
      id: suffixId,
      points: suffixPts,
      closed: undefined,
      startJunction: null,
      endJunction: path.endJunction ?? null,
      segmentOverrides: undefined,
      ...(path.composite
        ? {
            composite: {
              ...path.composite,
              lanes: path.composite.lanes.map((lane) => ({ ...lane })),
            },
          }
        : {}),
      ...(path.compositeAlignmentOverride
        ? {
            compositeAlignmentOverride: { ...path.compositeAlignmentOverride },
          }
        : {}),
    };
    replacementIds.push(pathId, suffixId);
  }

  return rebindOrDetachJunctions(
    { ...prev, paths: nextPaths },
    pathId,
    replacementIds
  );
}

/** 刪除整條路徑並自動解除指向它的道岔參照 */
export function applyDeletePath(prev: ProjectData, pathId: string): ProjectData {
  if (!prev.paths[pathId]) return prev;
  const nextPaths = { ...prev.paths };
  delete nextPaths[pathId];
  return rebindOrDetachJunctions({ ...prev, paths: nextPaths }, pathId, []);
}

/** 當某條主路徑被拆分或刪除時，重新綁定或解除指向它的支線道岔參照 */
export function rebindOrDetachJunctions(
  project: ProjectData,
  originalTargetId: string,
  candidateTargetIds: string[]
): ProjectData {
  let changed = false;
  const nextPaths = { ...project.paths };

  for (const other of Object.values(project.paths)) {
    if (candidateTargetIds.includes(other.id)) continue;
    let updated: RailPath | null = null;

    if (other.startJunction?.targetPathId === originalTargetId) {
      const pt = other.points[0];
      const matchedId = candidateTargetIds.find((cid) => {
        const cand = nextPaths[cid];
        return cand && findPointOnPath(pt, cand, 0.08) !== null;
      });
      updated = {
        ...(updated ?? other),
        startJunction: matchedId
          ? { ...other.startJunction, targetPathId: matchedId }
          : null,
      };
    }

    if (other.endJunction?.targetPathId === originalTargetId) {
      const pt = other.points[other.points.length - 1];
      const matchedId = candidateTargetIds.find((cid) => {
        const cand = nextPaths[cid];
        return cand && findPointOnPath(pt, cand, 0.08) !== null;
      });
      updated = {
        ...(updated ?? other),
        endJunction: matchedId
          ? { ...other.endJunction, targetPathId: matchedId }
          : null,
      };
    }

    if (updated) {
      nextPaths[other.id] = updated;
      changed = true;
    }
  }

  return changed ? { ...project, paths: nextPaths } : project;
}

function roundGrid(v: number): number {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}
