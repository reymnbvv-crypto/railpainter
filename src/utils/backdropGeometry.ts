import type {
  BackdropPresetId,
  BackdropShapeKind,
  GridPoint,
  ProjectData,
} from '../types/map';
import {
  computeOctilinearRoute,
  pointsEqual,
  simplifyOctilinearPoints,
} from './octilinear';

export interface BackdropStylePreset {
  id: BackdropPresetId;
  label: string;
  shortDesc: string;
  defaultKind: BackdropShapeKind;
  defaultName: string;
  fillColor: string;
  followCanvasBg: boolean;
  opacity: number;
  width: number;
  lineCap: 'round' | 'butt';
  cornerRadius: number;
  borderEnabled: boolean;
  borderColor: string;
  borderWidth: number;
}

/** 五款經典公共軌道交通地圖地理底圖樣式預設（涵蓋河流、海域、綠地、園區與畫布底色島嶼挖空） */
export const BACKDROP_STYLE_PRESETS: BackdropStylePreset[] = [
  {
    id: 'water-light',
    label: '淡藍水域',
    shortDesc: '河川／內水',
    defaultKind: 'river',
    defaultName: '河川水域',
    fillColor: '#CFE8F7',
    followCanvasBg: false,
    opacity: 0.92,
    width: 2.0,
    lineCap: 'butt',
    cornerRadius: 1.6,
    borderEnabled: true,
    borderColor: '#93C5E8',
    borderWidth: 1.5,
  },
  {
    id: 'water-deep',
    label: '深藍外海',
    shortDesc: '海灣／港區',
    defaultKind: 'polygon',
    defaultName: '海灣海域',
    fillColor: '#B8DCF2',
    followCanvasBg: false,
    opacity: 0.94,
    width: 3.0,
    lineCap: 'butt',
    cornerRadius: 2.0,
    borderEnabled: true,
    borderColor: '#7CB3DB',
    borderWidth: 1.8,
  },
  {
    id: 'park',
    label: '公園綠地',
    shortDesc: '河濱／大型公園',
    defaultKind: 'polygon',
    defaultName: '綠地公園',
    fillColor: '#D9F0DC',
    followCanvasBg: false,
    opacity: 0.88,
    width: 1.5,
    lineCap: 'round',
    cornerRadius: 1.2,
    borderEnabled: true,
    borderColor: '#9CD1A5',
    borderWidth: 1.4,
  },
  {
    id: 'zone',
    label: '園區／機場',
    shortDesc: '淺灰特區區塊',
    defaultKind: 'polygon',
    defaultName: '地標特區',
    fillColor: '#E5EAF2',
    followCanvasBg: false,
    opacity: 0.85,
    width: 1.5,
    lineCap: 'round',
    cornerRadius: 1.0,
    borderEnabled: true,
    borderColor: '#CBD5E1',
    borderWidth: 1.4,
  },
  {
    id: 'island',
    label: '陸地／島嶼',
    shortDesc: '跟隨底色挖空',
    defaultKind: 'polygon',
    defaultName: '河中島／陸地',
    fillColor: '#FAFBFD',
    followCanvasBg: true,
    opacity: 1.0,
    width: 1.5,
    lineCap: 'round',
    cornerRadius: 1.4,
    borderEnabled: true,
    borderColor: '#93C5E8',
    borderWidth: 1.5,
  },
];

export function getBackdropPreset(id: BackdropPresetId): BackdropStylePreset {
  return (
    BACKDROP_STYLE_PRESETS.find((p) => p.id === id) ?? BACKDROP_STYLE_PRESETS[0]
  );
}

/** 將封閉多邊形收尾點自動補齊為純 8 方位閉合點列並簡化共線冗點 */
export function finalizeBackdropPoints(
  rawPoints: GridPoint[],
  kind: BackdropShapeKind,
  flipBend: boolean
): GridPoint[] {
  if (kind === 'river') {
    const simplified = simplifyOctilinearPoints(rawPoints, false);
    return simplified.length >= 2 ? simplified : [];
  }

  // 封閉多邊形：先去除首尾重複點，再用 8 方位自動補齊末點回起點的閉合轉折
  const pts = simplifyOctilinearPoints(rawPoints, false);
  if (pts.length >= 2 && pointsEqual(pts[0], pts[pts.length - 1])) {
    pts.pop();
  }
  if (pts.length < 3) return [];

  const last = pts[pts.length - 1];
  const first = pts[0];
  const closing = computeOctilinearRoute(last, first, flipBend);
  const combined = [...pts, ...closing.slice(1, -1)];
  const simplified = simplifyOctilinearPoints(combined, true);
  return simplified.length >= 3 ? simplified : [];
}

/** 移動底圖形狀之單一頂點（即時預覽與拖曳結束共用） */
export function applyMoveBackdropVertex(
  project: ProjectData,
  shapeId: string,
  vertexIndex: number,
  targetPoint: GridPoint
): ProjectData {
  const shape = project.backdropShapes[shapeId];
  if (!shape || vertexIndex < 0 || vertexIndex >= shape.points.length) {
    return project;
  }
  if (pointsEqual(shape.points[vertexIndex], targetPoint)) return project;

  const nextPts = shape.points.map((pt, idx) =>
    idx === vertexIndex ? { x: targetPoint.x, y: targetPoint.y } : pt
  );
  return {
    ...project,
    backdropShapes: {
      ...project.backdropShapes,
      [shapeId]: {
        ...shape,
        points: nextPts,
      },
    },
  };
}

/** 於底圖形狀之 segIndex 線段中央插入新頂點 */
export function applyInsertBackdropVertex(
  project: ProjectData,
  shapeId: string,
  segIndex: number,
  point: GridPoint
): { project: ProjectData; insertedIndex: number } {
  const shape = project.backdropShapes[shapeId];
  if (!shape) return { project, insertedIndex: -1 };
  const n = shape.points.length;
  const isClosed = shape.kind === 'polygon';
  const segCount = isClosed ? n : n - 1;
  if (segIndex < 0 || segIndex >= segCount) {
    return { project, insertedIndex: -1 };
  }

  const insertedIndex = segIndex + 1;
  const nextPts = [
    ...shape.points.slice(0, insertedIndex),
    { x: point.x, y: point.y },
    ...shape.points.slice(insertedIndex),
  ];

  return {
    project: {
      ...project,
      backdropShapes: {
        ...project.backdropShapes,
        [shapeId]: {
          ...shape,
          points: nextPts,
        },
      },
    },
    insertedIndex,
  };
}

/** 刪除底圖形狀之單一頂點（河流至少留 2 點、多邊形至少留 3 點） */
export function applyDeleteBackdropVertex(
  project: ProjectData,
  shapeId: string,
  vertexIndex: number
): ProjectData {
  const shape = project.backdropShapes[shapeId];
  if (!shape) return project;
  const minPts = shape.kind === 'polygon' ? 3 : 2;
  if (shape.points.length <= minPts) return project;
  if (vertexIndex < 0 || vertexIndex >= shape.points.length) return project;

  const nextPts = shape.points.filter((_, idx) => idx !== vertexIndex);
  return {
    ...project,
    backdropShapes: {
      ...project.backdropShapes,
      [shapeId]: {
        ...shape,
        points: nextPts,
      },
    },
  };
}

/** 整塊平移底圖形狀（以網格位移量 dx, dy） */
export function applyTranslateBackdropShape(
  project: ProjectData,
  shapeId: string,
  dx: number,
  dy: number
): ProjectData {
  if (dx === 0 && dy === 0) return project;
  const shape = project.backdropShapes[shapeId];
  if (!shape) return project;

  const nextPts = shape.points.map((pt) => ({
    x: Math.round((pt.x + dx) * 100) / 100,
    y: Math.round((pt.y + dy) * 100) / 100,
  }));

  return {
    ...project,
    backdropShapes: {
      ...project.backdropShapes,
      [shapeId]: {
        ...shape,
        points: nextPts,
      },
    },
  };
}
