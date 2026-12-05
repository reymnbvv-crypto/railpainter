import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, LocateFixed } from 'lucide-react';
import { createDefaultLabel } from '../data/presets';
import { useEditorStore } from '../store/useEditorStore';
import type {
  GridPoint,
  MapWidgetKey,
  ProjectData,
  Station,
  TextAnnotation,
} from '../types/map';
import {
  applyTranslateAnnotation,
  cycleOctilinearRotation,
  getTextAnnotationPreset,
} from '../utils/annotationGeometry';
import {
  applyInsertBackdropVertex,
  applyMoveBackdropVertex,
  applyTranslateBackdropShape,
  finalizeBackdropPoints,
  getBackdropPreset,
} from '../utils/backdropGeometry';
import {
  compileCompositePreviewLanes,
  getPathEffectiveWidthGrid,
  isCompositePath,
} from '../utils/compositeGeometry';
import {
  buildCrossingRenderPlan,
  detectNonStationCrossings,
} from '../utils/crossingGeometry';
import {
  clientOffsetToGrid,
  getCanvasPalette,
  GRID_UNIT,
  gridToWorld,
  snapPoint,
} from '../utils/grid';
import {
  applyMoveStationGroup,
  expandStationIdsWithGroups,
  getStationsInGridRect,
} from '../utils/groupGeometry';
import {
  computeOctilinearRoute,
  findNearestPathSegment,
  findSameLineAttachment,
  pointsEqual,
  simplifyOctilinearPoints,
} from '../utils/octilinear';
import { buildSegmentLineD, compileSimpleRoundedD } from '../utils/pathGeometry';
import {
  applyInsertPathVertex,
  applyMovePathVertex,
  applySlidePathSegment,
  findSmartAlignmentForCompositePath,
} from '../utils/pathMutations';
import {
  findNearestGridPointOnLines,
  findStationSpanOnPath,
  resolveCompositeStationLayout,
  type LineSnapResult,
  type StationSpanHit,
} from '../utils/stationGeometry';
import {
  AnnotationsLayer,
  AnnotationVectorGraphic,
} from './AnnotationsLayer';
import { BackdropLayer } from './BackdropLayer';
import { LabelsLayer, type LabelEntityKind } from './LabelsLayer';
import { LinesLayer } from './LinesLayer';
import { StationsLayer, StationSymbol } from './StationsLayer';
import { TransferFramesLayer } from './TransferFramesLayer';
import { WidgetsLayer } from './WidgetsLayer';

interface MapCanvasProps {
  canvasContainerRef: React.RefObject<HTMLDivElement | null>;
  onResetView: () => void;
}

const TOOL_LABELS: Record<string, string> = {
  select: '選取與局部修改',
  'draw-line': '拉線工具',
  composite: '共線工具',
  station: '放置車站',
  crossing: '立體交叉高低',
  backdrop: '水域與地理底圖',
  annotation: '地理浮水印與文字標註',
  'delete-span': '站間線路刪除',
  eraser: '局部橡皮擦',
  merge: '合併車站',
  'transfer-frame': '轉乘框工具',
};

type DragSession =
  | {
      kind: 'vertex';
      pathId: string;
      vertexIndex: number;
      dragBase: ProjectData;
      historySnapshot: ProjectData;
      alwaysCommit: boolean;
      moved: boolean;
    }
  | {
      kind: 'segment';
      pathId: string;
      segIndex: number;
      startGrid: GridPoint;
      baseProject: ProjectData;
      moved: boolean;
    }
  | {
      kind: 'station';
      stationId: string;
      baseProject: ProjectData;
      moved: boolean;
    }
  | {
      kind: 'group';
      groupId: string;
      startGrid: GridPoint;
      baseProject: ProjectData;
      moved: boolean;
    }
  | {
      kind: 'label';
      targetKind: LabelEntityKind;
      entityId: string;
      startWorld: GridPoint;
      origOffsetX: number;
      origOffsetY: number;
      baseProject: ProjectData;
      moved: boolean;
    }
  | {
      kind: 'backdrop-vertex';
      shapeId: string;
      vertexIndex: number;
      dragBase: ProjectData;
      historySnapshot: ProjectData;
      alwaysCommit: boolean;
      moved: boolean;
    }
  | {
      kind: 'backdrop-body';
      shapeId: string;
      startGrid: GridPoint;
      baseProject: ProjectData;
      moved: boolean;
    }
  | {
      kind: 'widget';
      widgetKey: MapWidgetKey;
      startGrid: GridPoint;
      origX: number;
      origY: number;
      baseProject: ProjectData;
      moved: boolean;
    }
  | {
      kind: 'annotation';
      annotationId: string;
      startGrid: GridPoint;
      baseProject: ProjectData;
      moved: boolean;
    };

export const MapCanvas: React.FC<MapCanvasProps> = ({
  canvasContainerRef,
  onResetView,
}) => {
  const {
    state,
    effectiveSnapStep,
    updateSettings,
    toggleGrid,
    panBy,
    zoomAt,
    centerOrigin,
    setCursorGrid,
    setActiveLineId,
    setSelection,
    clearSelection,
    setProjectSilent,
    pushHistorySnapshot,
    commitDrawnPath,
    commitCompositeDrawnPath,
    splitSpanAndOpenComposite,
    openCompositeTuningForTemplate,
    stopDrawingWithCompositeTemplate,
    deletePathVertex,
    erasePathSegment,
    placeStation,
    deleteStation,
    deleteStationSpan,
    mergeStations,
    createTransferFrame,
    deleteTransferFrame,
    cycleCrossingOrder,
    setDefaultBackdropKind,
    commitBackdropShape,
    deleteBackdropShape,
    deleteBackdropVertex,
    hideWidget,
    setDefaultAnnotationLayer,
    setDefaultAnnotationRotation,
    placeTextAnnotation,
    deleteTextAnnotation,
  } = useEditorStore();

  const {
    viewport,
    activeTool,
    activeLineId,
    drawingCompositeTemplateId,
    defaultStationStyle,
    defaultBackdropKind,
    defaultBackdropPreset,
    defaultAnnotationPreset,
    defaultAnnotationLayer,
    defaultAnnotationRotation,
    spacePressed,
    cursorGrid,
    selection,
  } = state;
  const {
    settings,
    lines,
    paths,
    stations,
    stationGroups,
    transferFrames,
    crossingOverrides,
    backdropShapes,
    textAnnotations,
    compositeTemplates,
  } = state.project;
  const activeLine = lines[activeLineId];
  const drawingCompositeTemplate =
    drawingCompositeTemplateId
      ? compositeTemplates?.[drawingCompositeTemplateId] ?? null
      : null;

  // 即時偵測所有無車站之路線交會點並建立純向量切段與高架橋翼線計畫
  const detectedCrossings = useMemo(
    () =>
      detectNonStationCrossings(
        lines,
        paths,
        stations,
        settings,
        crossingOverrides,
        compositeTemplates
      ),
    [lines, paths, stations, settings, crossingOverrides, compositeTemplates]
  );

  const crossingPlan = useMemo(
    () =>
      buildCrossingRenderPlan(
        detectedCrossings,
        lines,
        settings.showCrossings,
        settings.backgroundColor
      ),
    [detectedCrossings, lines, settings.showCrossings, settings.backgroundColor]
  );

  const [isPanning, setIsPanning] = useState(false);
  const panAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const hasCenteredRef = useRef(false);

  // 拉線／底圖繪製草稿狀態
  const [draftPoints, setDraftPoints] = useState<GridPoint[]>([]);
  const [flipBend, setFlipBend] = useState(false);
  const drawPointerDownRef = useRef<{
    active: boolean;
    dragged: boolean;
    startPoint: GridPoint;
  } | null>(null);

  // 局部修改拖曳狀態（頂點／整段平移／車站滑動／合併站群平移／底圖、文字與版面元件拖曳）
  const dragSessionRef = useRef<DragSession | null>(null);

  // 橡皮擦懸停預覽（線段、車站、轉乘框、水域底圖、版面元件或自由文字標註）
  const [eraserHover, setEraserHover] = useState<{
    pathId: string;
    segIndex: number;
  } | null>(null);
  const [hoveredEraseStationId, setHoveredEraseStationId] = useState<string | null>(
    null
  );
  const [hoveredEraseFrameId, setHoveredEraseFrameId] = useState<string | null>(
    null
  );
  const [hoveredEraseBackdropId, setHoveredEraseBackdropId] = useState<string | null>(
    null
  );
  const [hoveredEraseWidgetKey, setHoveredEraseWidgetKey] =
    useState<MapWidgetKey | null>(null);
  const [hoveredEraseAnnotationId, setHoveredEraseAnnotationId] = useState<
    string | null
  >(null);

  // 放站磁吸預覽
  const [stationSnapPreview, setStationSnapPreview] =
    useState<LineSnapResult | null>(null);

  // 「站間線路刪除工具 (X)」懸停區間預覽
  const [spanHover, setSpanHover] = useState<StationSpanHit | null>(null);

  // 「共線工具 (C)」懸停站間區段／既有共線預覽
  const [compositeHover, setCompositeHover] = useState<{
    span: StationSpanHit;
    isAlreadyComposite: boolean;
    wholePath: boolean;
  } | null>(null);

  // 矩形框選狀態（供合併車站 M、轉乘框 T 與選取 V 拖曳框選多站使用）
  const [marqueeBox, setMarqueeBox] = useState<{
    start: GridPoint;
    current: GridPoint;
  } | null>(null);
  const marqueeRef = useRef<{
    start: GridPoint;
    current: GridPoint;
    additive: boolean;
    moved: boolean;
  } | null>(null);

  // 切換工具、作用中路線、共線模板或底圖形狀種類時重置各工具暫態預覽
  useEffect(() => {
    setDraftPoints([]);
    setFlipBend(false);
    drawPointerDownRef.current = null;
    setEraserHover(null);
    setHoveredEraseStationId(null);
    setHoveredEraseFrameId(null);
    setHoveredEraseBackdropId(null);
    setHoveredEraseWidgetKey(null);
    setHoveredEraseAnnotationId(null);
    setStationSnapPreview(null);
    setSpanHover(null);
    setCompositeHover(null);
    setMarqueeBox(null);
    marqueeRef.current = null;
  }, [activeTool, activeLineId, drawingCompositeTemplateId, defaultBackdropKind]);

  // 地理浮水印與文字標註工具 (A) 快捷鍵：Tab / F 快速循環切換 8 方位旋轉角度貼合河道
  useEffect(() => {
    if (activeTool !== 'annotation') return;
    const handleAnnotationKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLElement &&
        (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')
      ) {
        return;
      }
      if (e.key === 'Tab' || e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setDefaultAnnotationRotation(
          cycleOctilinearRotation(defaultAnnotationRotation)
        );
      }
    };
    window.addEventListener('keydown', handleAnnotationKey);
    return () => window.removeEventListener('keydown', handleAnnotationKey);
  }, [activeTool, defaultAnnotationRotation, setDefaultAnnotationRotation]);

  // 首次掛載時自動將邏輯原點 (0, 0) 置中於畫布視口
  useEffect(() => {
    const el = canvasContainerRef.current;
    if (!el || hasCenteredRef.current) return;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      centerOrigin(rect.width, rect.height);
      hasCenteredRef.current = true;
    }
  }, [canvasContainerRef, centerOrigin]);

  // 滑鼠滾輪以游標位置為中心無段縮放
  useEffect(() => {
    const el = canvasContainerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      zoomAt(viewport.zoom * factor, localX, localY);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, [canvasContainerRef, viewport.zoom, zoomAt]);

  // 拉線與水域底圖繪製專屬快捷鍵（Tab / F 翻轉折彎、Backspace 退一點、Enter 完成、Esc 取消／退回單線）
  useEffect(() => {
    const isDrawingTool = activeTool === 'draw-line' || activeTool === 'backdrop';
    if (!isDrawingTool) return;
    if (draftPoints.length === 0 && !drawingCompositeTemplate) {
      return;
    }

    const handleDraftKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLElement &&
        (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')
      ) {
        return;
      }

      if (draftPoints.length === 0) {
        if (e.key === 'Escape' && drawingCompositeTemplate) {
          e.preventDefault();
          stopDrawingWithCompositeTemplate();
        }
        return;
      }

      if (e.key === 'Tab' || e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFlipBend((prev) => !prev);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setDraftPoints([]);
        drawPointerDownRef.current = null;
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (activeTool === 'draw-line') {
          if (draftPoints.length >= 2) {
            if (drawingCompositeTemplate) {
              commitCompositeDrawnPath(drawingCompositeTemplate.id, draftPoints);
            } else if (activeLineId) {
              commitDrawnPath(activeLineId, draftPoints);
            }
          }
        } else {
          commitBackdropShape(draftPoints, defaultBackdropKind, flipBend);
        }
        setDraftPoints([]);
        drawPointerDownRef.current = null;
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setDraftPoints((prev) => prev.slice(0, -1));
      }
    };

    window.addEventListener('keydown', handleDraftKey);
    return () => window.removeEventListener('keydown', handleDraftKey);
  }, [
    activeTool,
    draftPoints,
    activeLineId,
    drawingCompositeTemplate,
    defaultBackdropKind,
    flipBend,
    commitDrawnPath,
    commitCompositeDrawnPath,
    stopDrawingWithCompositeTemplate,
    commitBackdropShape,
  ]);

  // 合併車站工具 (M) 專屬快捷鍵：Enter 確認合併、Esc 清除候選
  useEffect(() => {
    if (activeTool !== 'merge') return;

    const handleMergeKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLElement &&
        (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')
      ) {
        return;
      }
      if (e.key === 'Enter' && selection.stationIds.length >= 2) {
        e.preventDefault();
        mergeStations(selection.stationIds);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        clearSelection();
      }
    };

    window.addEventListener('keydown', handleMergeKey);
    return () => window.removeEventListener('keydown', handleMergeKey);
  }, [activeTool, selection.stationIds, mergeStations, clearSelection]);

  // 轉乘框工具 (T) 專屬快捷鍵：Enter 建立轉乘框、Esc 清除候選
  useEffect(() => {
    if (activeTool !== 'transfer-frame') return;

    const handleTransferKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLElement &&
        (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')
      ) {
        return;
      }
      const targetIds = [...selection.groupIds, ...selection.stationIds];
      if (e.key === 'Enter' && targetIds.length >= 2) {
        e.preventDefault();
        createTransferFrame(targetIds);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        clearSelection();
      }
    };

    window.addEventListener('keydown', handleTransferKey);
    return () => window.removeEventListener('keydown', handleTransferKey);
  }, [
    activeTool,
    selection.groupIds,
    selection.stationIds,
    createTransferFrame,
    clearSelection,
  ]);

  const getGridCoordsFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const el = canvasContainerRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const raw = clientOffsetToGrid(
        clientX - rect.left,
        clientY - rect.top,
        viewport
      );
      return {
        raw,
        snapped: snapPoint(raw, effectiveSnapStep),
      };
    },
    [canvasContainerRef, viewport, effectiveSnapStep]
  );

  // 獨立車站（及橡皮擦模式下之群組成員槽）點擊／拖曳處理
  const handleStationPointerDown = useCallback(
    (stationId: string, e: React.PointerEvent<SVGGElement>) => {
      if (spacePressed || e.button !== 0) return;

      // 橡皮擦模式：直接移除該車站（若為站群成員且剩 < 2 站將自動解散站群）
      if (activeTool === 'eraser') {
        e.stopPropagation();
        deleteStation(stationId);
        setHoveredEraseStationId(null);
        return;
      }

      // 合併車站工具 (M)：點擊切換勾選狀態
      if (activeTool === 'merge') {
        e.stopPropagation();
        const currentSet = new Set(selection.stationIds);
        if (currentSet.has(stationId)) {
          currentSet.delete(stationId);
        } else {
          currentSet.add(stationId);
        }
        setSelection({
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: expandStationIdsWithGroups(
            Array.from(currentSet),
            state.project
          ),
          groupIds: [],
          transferFrameIds: [],
        });
        return;
      }

      // 轉乘框工具 (T)：點擊獨立車站切換為轉乘對象
      if (activeTool === 'transfer-frame') {
        e.stopPropagation();
        const st = stations[stationId];
        if (st?.groupId && stationGroups[st.groupId]) {
          const nextGroupSet = new Set(selection.groupIds);
          if (nextGroupSet.has(st.groupId)) nextGroupSet.delete(st.groupId);
          else nextGroupSet.add(st.groupId);
          setSelection({
            pathIds: [],
            selectedSegmentIndex: null,
            stationIds: selection.stationIds,
            groupIds: Array.from(nextGroupSet),
            transferFrameIds: [],
          });
          return;
        }
        const nextStationSet = new Set(selection.stationIds);
        if (nextStationSet.has(stationId)) nextStationSet.delete(stationId);
        else nextStationSet.add(stationId);
        setSelection({
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: Array.from(nextStationSet),
          groupIds: selection.groupIds,
          transferFrameIds: [],
        });
        return;
      }

      // 選取模式：支援 Shift 多選車站，或單擊並沿線磁吸滑動（按住 Shift 拖曳脫離路線）
      if (activeTool === 'select') {
        e.stopPropagation();
        if (e.shiftKey) {
          const nextStationSet = new Set(selection.stationIds);
          if (nextStationSet.has(stationId)) {
            nextStationSet.delete(stationId);
          } else {
            nextStationSet.add(stationId);
          }
          setSelection({
            pathIds: [],
            selectedSegmentIndex: null,
            stationIds: Array.from(nextStationSet),
            groupIds: selection.groupIds,
            transferFrameIds: [],
          });
          return;
        }

        setSelection({
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: [stationId],
          groupIds: [],
          transferFrameIds: [],
        });
        dragSessionRef.current = {
          kind: 'station',
          stationId,
          baseProject: state.project,
          moved: false,
        };
      }
    },
    [
      spacePressed,
      activeTool,
      deleteStation,
      stations,
      stationGroups,
      selection.stationIds,
      selection.groupIds,
      setSelection,
      state.project,
    ]
  );

  // 合併站群點擊／整組拖曳處理
  const handleGroupPointerDown = useCallback(
    (groupId: string, e: React.PointerEvent<SVGGElement>) => {
      if (spacePressed || e.button !== 0) return;
      const group = stationGroups[groupId];
      if (!group) return;

      // 合併車站工具 (M)：點擊既有站群可一次加入／取消其全部成員以進行再合併
      if (activeTool === 'merge') {
        e.stopPropagation();
        const currentSet = new Set(selection.stationIds);
        const allSelected = group.stationIds.every((sid) => currentSet.has(sid));
        if (allSelected) {
          group.stationIds.forEach((sid) => currentSet.delete(sid));
        } else {
          group.stationIds.forEach((sid) => currentSet.add(sid));
        }
        setSelection({
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: expandStationIdsWithGroups(
            Array.from(currentSet),
            state.project
          ),
          groupIds: [],
          transferFrameIds: [],
        });
        return;
      }

      // 轉乘框工具 (T)：點擊合併站群以整個站群作為轉乘目標
      if (activeTool === 'transfer-frame') {
        e.stopPropagation();
        const nextGroupSet = new Set(selection.groupIds);
        if (nextGroupSet.has(groupId)) nextGroupSet.delete(groupId);
        else nextGroupSet.add(groupId);
        setSelection({
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: selection.stationIds,
          groupIds: Array.from(nextGroupSet),
          transferFrameIds: [],
        });
        return;
      }

      // 選取模式：支援 Shift 多選或整組拖曳平移（原子 Undo）
      if (activeTool === 'select') {
        e.stopPropagation();
        if (e.shiftKey) {
          const nextGroupSet = new Set(selection.groupIds);
          if (nextGroupSet.has(groupId)) {
            nextGroupSet.delete(groupId);
          } else {
            nextGroupSet.add(groupId);
          }
          setSelection({
            pathIds: [],
            selectedSegmentIndex: null,
            stationIds: selection.stationIds,
            groupIds: Array.from(nextGroupSet),
            transferFrameIds: [],
          });
          return;
        }

        const coords = getGridCoordsFromClient(e.clientX, e.clientY);
        setSelection({
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: [],
          groupIds: [groupId],
          transferFrameIds: [],
        });
        if (coords) {
          dragSessionRef.current = {
            kind: 'group',
            groupId,
            startGrid: coords.snapped,
            baseProject: state.project,
            moved: false,
          };
        }
      }
    },
    [
      spacePressed,
      stationGroups,
      activeTool,
      selection.stationIds,
      selection.groupIds,
      setSelection,
      state.project,
      getGridCoordsFromClient,
    ]
  );

  // 轉乘框點選／橡皮擦移除處理
  const handleTransferFramePointerDown = useCallback(
    (frameId: string, e: React.PointerEvent<SVGGElement>) => {
      if (spacePressed || e.button !== 0) return;

      // 橡皮擦模式：直接移除轉乘框（完整保留內部車站與合併站群）
      if (activeTool === 'eraser') {
        e.stopPropagation();
        deleteTransferFrame(frameId);
        setHoveredEraseFrameId(null);
        return;
      }

      // 選取模式：選取轉乘框以於右側面板調整樣式、外距與共名模式
      if (activeTool === 'select') {
        e.stopPropagation();
        setSelection({
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: [],
          groupIds: [],
          transferFrameIds: [frameId],
        });
      }
    },
    [spacePressed, activeTool, deleteTransferFrame, setSelection]
  );

  // 站名標籤直接拖曳微調偏移處理（選取模式下按住任意站名即可自由微調 offsetX / offsetY）
  const handleLabelPointerDown = useCallback(
    (
      kind: LabelEntityKind,
      entityId: string,
      e: React.PointerEvent<SVGGElement>
    ) => {
      if (spacePressed || e.button !== 0 || activeTool !== 'select') return;
      e.stopPropagation();

      const coords = getGridCoordsFromClient(e.clientX, e.clientY);
      if (!coords) return;

      let origOffsetX = 0;
      let origOffsetY = 0;

      if (kind === 'station') {
        const st = stations[entityId];
        if (!st) return;
        origOffsetX = st.label.offsetX;
        origOffsetY = st.label.offsetY;
        setSelection({
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: [entityId],
          groupIds: [],
          transferFrameIds: [],
        });
      } else if (kind === 'group') {
        const grp = stationGroups[entityId];
        if (!grp) return;
        origOffsetX = grp.label.offsetX;
        origOffsetY = grp.label.offsetY;
        setSelection({
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: [],
          groupIds: [entityId],
          transferFrameIds: [],
        });
      } else {
        const tf = transferFrames[entityId];
        if (!tf || !tf.label) return;
        origOffsetX = tf.label.offsetX;
        origOffsetY = tf.label.offsetY;
        setSelection({
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: [],
          groupIds: [],
          transferFrameIds: [entityId],
        });
      }

      dragSessionRef.current = {
        kind: 'label',
        targetKind: kind,
        entityId,
        startWorld: {
          x: coords.raw.x * GRID_UNIT,
          y: coords.raw.y * GRID_UNIT,
        },
        origOffsetX,
        origOffsetY,
        baseProject: state.project,
        moved: false,
      };
    },
    [
      spacePressed,
      activeTool,
      getGridCoordsFromClient,
      stations,
      stationGroups,
      transferFrames,
      setSelection,
      state.project,
    ]
  );

  // 路徑點選／拖曳處理
  const handlePathPointerDown = useCallback(
    (pathId: string, lineId: string, e: React.PointerEvent<SVGPathElement>) => {
      if (spacePressed || e.button !== 0) return;

      const coords = getGridCoordsFromClient(e.clientX, e.clientY);
      if (!coords) return;

      // 共線工具 (C)：點擊單線自動切分兩站間區段進入共線調適；點擊既有共線直接展開調適（按住 Shift 反向切換整條／切段）
      if (activeTool === 'composite') {
        e.stopPropagation();
        const path = paths[pathId];
        if (!path) return;
        const alreadyComposite = isCompositePath(path, compositeTemplates, lines);
        const wholePath = alreadyComposite ? !e.shiftKey : e.shiftKey;
        const span = findStationSpanOnPath(path, coords.raw, paths, stations);
        if (span) {
          splitSpanAndOpenComposite(span, wholePath);
          setCompositeHover(null);
        }
        return;
      }

      // 站間線路刪除工具 (X)：精準移除前後兩站／分岔點之間的整段區間
      if (activeTool === 'delete-span') {
        e.stopPropagation();
        const path = paths[pathId];
        if (!path) return;
        const span = findStationSpanOnPath(path, coords.raw, paths, stations);
        if (span) {
          deleteStationSpan(span);
          setSpanHover(null);
        }
        return;
      }

      // 橡皮擦模式：直接刪除該單一線段
      if (activeTool === 'eraser') {
        e.stopPropagation();
        const hit = findNearestPathSegment(
          coords.raw,
          { [pathId]: paths[pathId] },
          lines,
          1.2
        );
        if (hit) {
          erasePathSegment(pathId, hit.segmentIndex);
          setEraserHover(null);
        }
        return;
      }

      // 選取／局部編輯模式：選取路徑並支援直接按住拖曳該直線段平行移動
      if (activeTool === 'select') {
        e.stopPropagation();
        const path = paths[pathId];
        if (!path) return;
        const hit = findNearestPathSegment(coords.raw, { [pathId]: path }, lines, 1.2);
        const segIndex = hit ? hit.segmentIndex : 0;

        setActiveLineId(lineId);
        setSelection({
          pathIds: [pathId],
          selectedSegmentIndex: segIndex,
          stationIds: [],
          groupIds: [],
          transferFrameIds: [],
        });

        dragSessionRef.current = {
          kind: 'segment',
          pathId,
          segIndex,
          startGrid: coords.snapped,
          baseProject: state.project,
          moved: false,
        };
      }
    },
    [
      spacePressed,
      activeTool,
      getGridCoordsFromClient,
      paths,
      stations,
      lines,
      compositeTemplates,
      splitSpanAndOpenComposite,
      deleteStationSpan,
      erasePathSegment,
      setActiveLineId,
      setSelection,
      state.project,
    ]
  );

  // 水域／地理底圖點選、整塊拖曳與橡皮擦處理（鎖定時全面穿透）
  const handleBackdropPointerDown = useCallback(
    (shapeId: string, e: React.PointerEvent<SVGPathElement>) => {
      if (spacePressed || e.button !== 0 || settings.lockBackdrop) return;

      if (activeTool === 'eraser') {
        e.stopPropagation();
        deleteBackdropShape(shapeId);
        setHoveredEraseBackdropId(null);
        return;
      }

      if (activeTool === 'select') {
        e.stopPropagation();
        const coords = getGridCoordsFromClient(e.clientX, e.clientY);
        setSelection({
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: [],
          groupIds: [],
          transferFrameIds: [],
          crossingKey: null,
          backdropIds: [shapeId],
        });
        if (coords) {
          dragSessionRef.current = {
            kind: 'backdrop-body',
            shapeId,
            startGrid: coords.snapped,
            baseProject: state.project,
            moved: false,
          };
        }
      }
    },
    [
      spacePressed,
      settings.lockBackdrop,
      activeTool,
      deleteBackdropShape,
      getGridCoordsFromClient,
      setSelection,
      state.project,
    ]
  );

  // 世界座標版面元件（自動圖例／線網標題框／指北針）點選、網格吸附拖曳與橡皮擦隱藏處理
  const handleWidgetPointerDown = useCallback(
    (widgetKey: MapWidgetKey, e: React.PointerEvent<SVGGElement>) => {
      if (spacePressed || e.button !== 0) return;

      if (activeTool === 'eraser') {
        e.stopPropagation();
        hideWidget(widgetKey);
        setHoveredEraseWidgetKey(null);
        return;
      }

      if (activeTool === 'select') {
        e.stopPropagation();
        const coords = getGridCoordsFromClient(e.clientX, e.clientY);
        const widget = state.project.mapWidgets[widgetKey];
        setSelection({
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: [],
          groupIds: [],
          transferFrameIds: [],
          crossingKey: null,
          backdropIds: [],
          widgetKey,
        });
        if (coords && widget) {
          dragSessionRef.current = {
            kind: 'widget',
            widgetKey,
            startGrid: coords.snapped,
            origX: widget.x,
            origY: widget.y,
            baseProject: state.project,
            moved: false,
          };
        }
      }
    },
    [
      spacePressed,
      activeTool,
      hideWidget,
      getGridCoordsFromClient,
      setSelection,
      state.project,
    ]
  );

  // 地理浮水印與自由文字標註點選、網格吸附拖曳與橡皮擦刪除處理
  const handleAnnotationPointerDown = useCallback(
    (annotationId: string, e: React.PointerEvent<SVGGElement>) => {
      if (spacePressed || e.button !== 0) return;

      if (activeTool === 'eraser') {
        e.stopPropagation();
        deleteTextAnnotation(annotationId);
        setHoveredEraseAnnotationId(null);
        return;
      }

      if (activeTool === 'select') {
        e.stopPropagation();
        const coords = getGridCoordsFromClient(e.clientX, e.clientY);
        setSelection({
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: [],
          groupIds: [],
          transferFrameIds: [],
          crossingKey: null,
          backdropIds: [],
          widgetKey: null,
          annotationIds: [annotationId],
        });
        if (coords) {
          dragSessionRef.current = {
            kind: 'annotation',
            annotationId,
            startGrid: coords.snapped,
            baseProject: state.project,
            moved: false,
          };
        }
      }
    },
    [
      spacePressed,
      activeTool,
      deleteTextAnnotation,
      getGridCoordsFromClient,
      setSelection,
      state.project,
    ]
  );

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    // 若正在點擊拉線或繪製底圖中，右鍵直接提交並結束目前草稿（不足最少點數則取消）
    if (
      e.button === 2 &&
      (activeTool === 'draw-line' || activeTool === 'backdrop') &&
      draftPoints.length > 0
    ) {
      e.preventDefault();
      if (activeTool === 'draw-line') {
        if (draftPoints.length >= 2) {
          if (drawingCompositeTemplate) {
            commitCompositeDrawnPath(drawingCompositeTemplate.id, draftPoints);
          } else if (activeLineId) {
            commitDrawnPath(activeLineId, draftPoints);
          }
        }
      } else {
        commitBackdropShape(draftPoints, defaultBackdropKind, flipBend);
      }
      setDraftPoints([]);
      drawPointerDownRef.current = null;
      return;
    }

    // 中鍵、右鍵，或按住空白鍵＋左鍵啟動畫布平移
    const shouldPan =
      e.button === 1 || e.button === 2 || (e.button === 0 && spacePressed);
    if (shouldPan) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsPanning(true);
      panAnchorRef.current = { x: e.clientX, y: e.clientY };
      return;
    }

    if (e.button !== 0) return;
    const coords = getGridCoordsFromClient(e.clientX, e.clientY);
    if (!coords) return;

    // 0) 立體交叉工具 (O)：點擊空白處清除已選取之交會點
    if (activeTool === 'crossing') {
      clearSelection();
      return;
    }

    // 0A) 地理浮水印與自由文字標註工具 (A)：點一下即於吸附格點放置並自動選取編輯
    if (activeTool === 'annotation') {
      e.preventDefault();
      placeTextAnnotation(coords.snapped);
      return;
    }

    // 0C) 共線工具 (C) 備援命中
    if (activeTool === 'composite') {
      const hit = findNearestPathSegment(coords.raw, paths, lines, 0.95);
      if (hit) {
        const path = paths[hit.pathId];
        if (path) {
          const alreadyComposite = isCompositePath(
            path,
            compositeTemplates,
            lines
          );
          const wholePath = alreadyComposite ? !e.shiftKey : e.shiftKey;
          const span = findStationSpanOnPath(path, coords.raw, paths, stations);
          if (span) {
            splitSpanAndOpenComposite(span, wholePath);
            setCompositeHover(null);
          }
        }
      }
      return;
    }

    // 1) 放置車站工具 (S)：優先磁吸至既有單線或寬共線上的網格點，點一下即新增車站
    if (activeTool === 'station') {
      e.preventDefault();
      const snapRes = findNearestGridPointOnLines(
        coords.raw,
        paths,
        lines,
        effectiveSnapStep,
        0.62,
        compositeTemplates
      );
      placeStation(snapRes.point);
      return;
    }

    // 2) 站間線路刪除工具 (X) 備援命中
    if (activeTool === 'delete-span') {
      const hit = findNearestPathSegment(coords.raw, paths, lines, 0.7);
      if (hit) {
        const path = paths[hit.pathId];
        if (path) {
          const span = findStationSpanOnPath(path, coords.raw, paths, stations);
          if (span) {
            deleteStationSpan(span);
            setSpanHover(null);
          }
        }
      }
      return;
    }

    // 3) 拉線工具 (L)：支援單線拉線或共線模板多軌拉線
    if (activeTool === 'draw-line' && (drawingCompositeTemplate || activeLineId)) {
      e.preventDefault();
      const pt = coords.snapped;

      if (draftPoints.length === 0) {
        setDraftPoints([pt]);
        drawPointerDownRef.current = {
          active: true,
          dragged: false,
          startPoint: pt,
        };
      } else {
        const lastPt = draftPoints[draftPoints.length - 1];
        if (pointsEqual(pt, lastPt)) {
          if (draftPoints.length >= 2) {
            if (drawingCompositeTemplate) {
              commitCompositeDrawnPath(drawingCompositeTemplate.id, draftPoints);
            } else if (activeLineId) {
              commitDrawnPath(activeLineId, draftPoints);
            }
          }
          setDraftPoints([]);
          drawPointerDownRef.current = null;
          return;
        }

        const routed = computeOctilinearRoute(lastPt, pt, flipBend);
        const nextDraft = [...draftPoints, ...routed.slice(1)];

        if (nextDraft.length >= 4 && pointsEqual(pt, draftPoints[0])) {
          if (drawingCompositeTemplate) {
            commitCompositeDrawnPath(drawingCompositeTemplate.id, nextDraft);
          } else if (activeLineId) {
            commitDrawnPath(activeLineId, nextDraft);
          }
          setDraftPoints([]);
          drawPointerDownRef.current = null;
          return;
        }

        setDraftPoints(nextDraft);
        drawPointerDownRef.current = {
          active: true,
          dragged: false,
          startPoint: pt,
        };
      }
      return;
    }

    // 3B) 水域與地理底圖工具 (W)：純 8 方位河流帶（支援拖曳塗畫或逐點）與閉合多邊形
    if (activeTool === 'backdrop') {
      e.preventDefault();
      const pt = coords.snapped;

      if (draftPoints.length === 0) {
        setDraftPoints([pt]);
        drawPointerDownRef.current =
          defaultBackdropKind === 'river'
            ? { active: true, dragged: false, startPoint: pt }
            : null;
      } else {
        const lastPt = draftPoints[draftPoints.length - 1];

        // 多邊形模式：點回起點立即閉合並提交
        if (
          defaultBackdropKind === 'polygon' &&
          draftPoints.length >= 3 &&
          pointsEqual(pt, draftPoints[0])
        ) {
          commitBackdropShape(draftPoints, 'polygon', flipBend);
          setDraftPoints([]);
          drawPointerDownRef.current = null;
          return;
        }

        // 雙擊／再點末點即完成提交
        if (pointsEqual(pt, lastPt)) {
          commitBackdropShape(draftPoints, defaultBackdropKind, flipBend);
          setDraftPoints([]);
          drawPointerDownRef.current = null;
          return;
        }

        const routed = computeOctilinearRoute(lastPt, pt, flipBend);
        const nextDraft = simplifyOctilinearPoints(
          [...draftPoints, ...routed.slice(1)],
          false
        );

        setDraftPoints(nextDraft);
        drawPointerDownRef.current =
          defaultBackdropKind === 'river'
            ? { active: true, dragged: false, startPoint: pt }
            : null;
      }
      return;
    }

    // 4) 橡皮擦工具 (E) 備援命中
    if (activeTool === 'eraser') {
      const hit = findNearestPathSegment(coords.raw, paths, lines, 0.65);
      if (hit) {
        erasePathSegment(hit.pathId, hit.segmentIndex);
        setEraserHover(null);
      }
      return;
    }

    // 5) 選取 (V)、合併 (M)、轉乘框 (T) 模式下點空白處啟動矩形框選
    if (
      activeTool === 'select' ||
      activeTool === 'merge' ||
      activeTool === 'transfer-frame'
    ) {
      e.preventDefault();
      marqueeRef.current = {
        start: coords.raw,
        current: coords.raw,
        additive:
          e.shiftKey || activeTool === 'merge' || activeTool === 'transfer-frame',
        moved: false,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isPanning && panAnchorRef.current) {
      const dx = e.clientX - panAnchorRef.current.x;
      const dy = e.clientY - panAnchorRef.current.y;
      panAnchorRef.current = { x: e.clientX, y: e.clientY };
      panBy(dx, dy);
      return;
    }

    const coords = getGridCoordsFromClient(e.clientX, e.clientY);
    if (!coords) return;

    // 處理矩形框選拖曳
    if (marqueeRef.current) {
      const m = marqueeRef.current;
      m.current = coords.raw;
      if (
        Math.abs(coords.raw.x - m.start.x) > 0.14 ||
        Math.abs(coords.raw.y - m.start.y) > 0.14
      ) {
        m.moved = true;
        setMarqueeBox({ start: m.start, current: m.current });
      }
      setCursorGrid(coords.snapped);
      return;
    }

    // 處理局部修改拖曳（頂點移動 / 整段平移 / 車站沿線滑動 / 合併站群整組平移）
    if (dragSessionRef.current) {
      const session = dragSessionRef.current;
      if (session.kind === 'vertex') {
        setCursorGrid(coords.snapped);
        const nextProject = applyMovePathVertex(
          session.dragBase,
          session.pathId,
          session.vertexIndex,
          coords.snapped
        );
        if (nextProject !== session.dragBase) {
          session.moved = true;
          setProjectSilent(() => nextProject);
        }
      } else if (session.kind === 'segment') {
        setCursorGrid(coords.snapped);
        const dx = coords.snapped.x - session.startGrid.x;
        const dy = coords.snapped.y - session.startGrid.y;
        if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4) {
          session.moved = true;
          const nextProject = applySlidePathSegment(
            session.baseProject,
            session.pathId,
            session.segIndex,
            dx,
            dy
          );
          setProjectSilent(() => nextProject);
        }
      } else if (session.kind === 'station') {
        // 拖曳車站：靠近單線或寬共線自動沿線滑動，按住 Shift 可強制脫離路線自由放置
        const targetPt = e.shiftKey
          ? coords.snapped
          : findNearestGridPointOnLines(
              coords.raw,
              session.baseProject.paths,
              session.baseProject.lines,
              effectiveSnapStep,
              0.68,
              session.baseProject.compositeTemplates
            ).point;
        setCursorGrid(targetPt);

        const orig = session.baseProject.stations[session.stationId];
        if (orig && !pointsEqual(orig, targetPt)) {
          session.moved = true;
          setProjectSilent(() => ({
            ...session.baseProject,
            stations: {
              ...session.baseProject.stations,
              [session.stationId]: {
                ...orig,
                x: targetPt.x,
                y: targetPt.y,
              },
            },
          }));
        }
      } else if (session.kind === 'group') {
        // 整組拖曳合併站群（所有成員站同步平移，放開後寫入單步原子 Undo）
        setCursorGrid(coords.snapped);
        const dx = coords.snapped.x - session.startGrid.x;
        const dy = coords.snapped.y - session.startGrid.y;
        if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4) {
          session.moved = true;
          const nextProject = applyMoveStationGroup(
            session.baseProject,
            session.groupId,
            dx,
            dy
          );
          setProjectSilent(() => nextProject);
        }
      } else if (session.kind === 'label') {
        // 拖曳微調站名偏移（不強制吸附格線，支援 1px 精準避讓，放開寫入單步原子 Undo）
        const dxPx = Math.round(coords.raw.x * GRID_UNIT - session.startWorld.x);
        const dyPx = Math.round(coords.raw.y * GRID_UNIT - session.startWorld.y);
        const nextOffsetX = session.origOffsetX + dxPx;
        const nextOffsetY = session.origOffsetY + dyPx;
        if (dxPx !== 0 || dyPx !== 0) {
          session.moved = true;
          if (session.targetKind === 'station') {
            const orig = session.baseProject.stations[session.entityId];
            if (orig) {
              setProjectSilent(() => ({
                ...session.baseProject,
                stations: {
                  ...session.baseProject.stations,
                  [session.entityId]: {
                    ...orig,
                    label: {
                      ...orig.label,
                      offsetX: nextOffsetX,
                      offsetY: nextOffsetY,
                    },
                  },
                },
              }));
            }
          } else if (session.targetKind === 'group') {
            const orig = session.baseProject.stationGroups[session.entityId];
            if (orig) {
              setProjectSilent(() => ({
                ...session.baseProject,
                stationGroups: {
                  ...session.baseProject.stationGroups,
                  [session.entityId]: {
                    ...orig,
                    label: {
                      ...orig.label,
                      offsetX: nextOffsetX,
                      offsetY: nextOffsetY,
                    },
                  },
                },
              }));
            }
          } else {
            const orig = session.baseProject.transferFrames[session.entityId];
            if (orig?.label) {
              setProjectSilent(() => ({
                ...session.baseProject,
                transferFrames: {
                  ...session.baseProject.transferFrames,
                  [session.entityId]: {
                    ...orig,
                    label: {
                      ...orig.label!,
                      offsetX: nextOffsetX,
                      offsetY: nextOffsetY,
                    },
                  },
                },
              }));
            }
          }
        }
      } else if (session.kind === 'backdrop-vertex') {
        setCursorGrid(coords.snapped);
        const nextProject = applyMoveBackdropVertex(
          session.dragBase,
          session.shapeId,
          session.vertexIndex,
          coords.snapped
        );
        if (nextProject !== session.dragBase) {
          session.moved = true;
          setProjectSilent(() => nextProject);
        }
      } else if (session.kind === 'backdrop-body') {
        setCursorGrid(coords.snapped);
        const dx = coords.snapped.x - session.startGrid.x;
        const dy = coords.snapped.y - session.startGrid.y;
        if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4) {
          session.moved = true;
          const nextProject = applyTranslateBackdropShape(
            session.baseProject,
            session.shapeId,
            dx,
            dy
          );
          setProjectSilent(() => nextProject);
        }
      } else if (session.kind === 'widget') {
        setCursorGrid(coords.snapped);
        const dx = coords.snapped.x - session.startGrid.x;
        const dy = coords.snapped.y - session.startGrid.y;
        if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4) {
          session.moved = true;
          const nextX = Math.round((session.origX + dx) * 100) / 100;
          const nextY = Math.round((session.origY + dy) * 100) / 100;
          const baseWidget = session.baseProject.mapWidgets[session.widgetKey];
          setProjectSilent(() => ({
            ...session.baseProject,
            mapWidgets: {
              ...session.baseProject.mapWidgets,
              [session.widgetKey]: {
                ...baseWidget,
                x: nextX,
                y: nextY,
              },
            },
          }));
        }
      } else if (session.kind === 'annotation') {
        setCursorGrid(coords.snapped);
        const dx = coords.snapped.x - session.startGrid.x;
        const dy = coords.snapped.y - session.startGrid.y;
        if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4) {
          session.moved = true;
          const nextProject = applyTranslateAnnotation(
            session.baseProject,
            session.annotationId,
            dx,
            dy
          );
          setProjectSilent(() => nextProject);
        }
      }
      return;
    }

    // 放站模式即時線上磁吸預覽（支援單線與寬共線走廊）
    if (activeTool === 'station') {
      const snapRes = findNearestGridPointOnLines(
        coords.raw,
        paths,
        lines,
        effectiveSnapStep,
        0.62,
        compositeTemplates
      );
      setStationSnapPreview(snapRes);
      setCursorGrid(snapRes.point);
      return;
    }

    setCursorGrid(coords.snapped);

    // 共線工具 (C) 即時掃描兩站／分岔點區間或既有共線路徑高亮
    if (activeTool === 'composite') {
      const hit = findNearestPathSegment(coords.raw, paths, lines, 0.95);
      if (hit) {
        const path = paths[hit.pathId];
        if (path) {
          const span = findStationSpanOnPath(path, coords.raw, paths, stations);
          if (span) {
            const isAlreadyComposite = isCompositePath(
              path,
              compositeTemplates,
              lines
            );
            const wholePath = isAlreadyComposite ? !e.shiftKey : e.shiftKey;
            setCompositeHover({ span, isAlreadyComposite, wholePath });
          } else {
            setCompositeHover(null);
          }
        } else {
          setCompositeHover(null);
        }
      } else {
        setCompositeHover(null);
      }
      return;
    }

    // 站間線路刪除工具 (X) 即時掃描兩站／分岔點區間高亮
    if (activeTool === 'delete-span') {
      const hit = findNearestPathSegment(coords.raw, paths, lines, 0.7);
      if (hit) {
        const path = paths[hit.pathId];
        setSpanHover(
          path ? findStationSpanOnPath(path, coords.raw, paths, stations) : null
        );
      } else {
        setSpanHover(null);
      }
      return;
    }

    // 按住拖曳塗畫（拉線工具 L 或水域底圖河流帶 W）
    if (
      (activeTool === 'draw-line' ||
        (activeTool === 'backdrop' && defaultBackdropKind === 'river')) &&
      drawPointerDownRef.current?.active &&
      draftPoints.length > 0
    ) {
      const pt = coords.snapped;
      const lastPt = draftPoints[draftPoints.length - 1];
      if (!pointsEqual(pt, lastPt)) {
        drawPointerDownRef.current.dragged = true;
        const routed = computeOctilinearRoute(lastPt, pt, flipBend);
        setDraftPoints((prev) =>
          simplifyOctilinearPoints([...prev, ...routed.slice(1)])
        );
      }
      return;
    }

    // 橡皮擦懸停高亮
    if (activeTool === 'eraser') {
      if (
        hoveredEraseStationId ||
        hoveredEraseFrameId ||
        hoveredEraseBackdropId ||
        hoveredEraseWidgetKey ||
        hoveredEraseAnnotationId
      ) {
        setEraserHover(null);
      } else {
        const hit = findNearestPathSegment(coords.raw, paths, lines, 0.65);
        setEraserHover(
          hit ? { pathId: hit.pathId, segIndex: hit.segmentIndex } : null
        );
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isPanning) {
      setIsPanning(false);
      panAnchorRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      return;
    }

    // 結束矩形框選
    if (marqueeRef.current) {
      const m = marqueeRef.current;
      marqueeRef.current = null;
      setMarqueeBox(null);

      if (!m.moved) {
        if (activeTool === 'select') {
          clearSelection();
        }
        return;
      }

      const enclosedIds = getStationsInGridRect(stations, m.start, m.current);

      if (activeTool === 'merge') {
        const mergedCandidates = expandStationIdsWithGroups(
          [...selection.stationIds, ...enclosedIds],
          state.project
        );
        setSelection({
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: mergedCandidates,
          groupIds: [],
          transferFrameIds: [],
        });
        return;
      }

      if (activeTool === 'transfer-frame') {
        const nextStationSet = new Set(selection.stationIds);
        const nextGroupSet = new Set(selection.groupIds);
        for (const sid of enclosedIds) {
          const st = stations[sid];
          if (!st) continue;
          if (st.groupId && stationGroups[st.groupId]) {
            nextGroupSet.add(st.groupId);
          } else {
            nextStationSet.add(st.id);
          }
        }
        setSelection({
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: Array.from(nextStationSet),
          groupIds: Array.from(nextGroupSet),
          transferFrameIds: [],
        });
        return;
      }

      if (activeTool === 'select') {
        const nextStationSet = new Set(m.additive ? selection.stationIds : []);
        const nextGroupSet = new Set(m.additive ? selection.groupIds : []);
        for (const sid of enclosedIds) {
          const st = stations[sid];
          if (!st) continue;
          if (st.groupId && stationGroups[st.groupId]) {
            nextGroupSet.add(st.groupId);
          } else {
            nextStationSet.add(st.id);
          }
        }
        setSelection({
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: Array.from(nextStationSet),
          groupIds: Array.from(nextGroupSet),
          transferFrameIds: [],
        });
        return;
      }
      return;
    }

    // 結束頂點／線段／車站／合併站群／底圖拖曳並寫入單步原子 Undo 歷史
    if (dragSessionRef.current) {
      const session = dragSessionRef.current;
      dragSessionRef.current = null;
      if (session.kind === 'vertex' || session.kind === 'backdrop-vertex') {
        if (session.moved || session.alwaysCommit) {
          pushHistorySnapshot(session.historySnapshot);
        }
      } else if (session.moved) {
        pushHistorySnapshot(session.baseProject);
      }
      return;
    }

    // 結束按住拖曳塗畫拉線／河流帶 → 自動提交
    if (drawPointerDownRef.current?.active) {
      const wasDragged = drawPointerDownRef.current.dragged;
      drawPointerDownRef.current = null;
      if (wasDragged && draftPoints.length >= 2) {
        if (activeTool === 'draw-line') {
          if (drawingCompositeTemplate) {
            commitCompositeDrawnPath(drawingCompositeTemplate.id, draftPoints);
            setDraftPoints([]);
          } else if (activeLineId) {
            commitDrawnPath(activeLineId, draftPoints);
            setDraftPoints([]);
          }
        } else if (activeTool === 'backdrop') {
          commitBackdropShape(draftPoints, defaultBackdropKind, flipBend);
          setDraftPoints([]);
        }
      }
    }
  };

  const handlePointerLeave = () => {
    if (!isPanning) {
      setCursorGrid(null);
      setEraserHover(null);
      setHoveredEraseStationId(null);
      setHoveredEraseFrameId(null);
      setHoveredEraseBackdropId(null);
      setHoveredEraseWidgetKey(null);
      setHoveredEraseAnnotationId(null);
      setStationSnapPreview(null);
      setSpanHover(null);
      setCompositeHover(null);
    }
  };

  const handleVertexPointerDown = (
    pathId: string,
    vertexIndex: number,
    e: React.PointerEvent<SVGCircleElement>
  ) => {
    if (e.button !== 0 || spacePressed) return;
    e.stopPropagation();
    dragSessionRef.current = {
      kind: 'vertex',
      pathId,
      vertexIndex,
      dragBase: state.project,
      historySnapshot: state.project,
      alwaysCommit: false,
      moved: false,
    };
  };

  const handleMidpointPointerDown = (
    pathId: string,
    segIndex: number,
    midpoint: GridPoint,
    e: React.PointerEvent<SVGRectElement>
  ) => {
    if (e.button !== 0 || spacePressed) return;
    e.stopPropagation();
    const baseBeforeInsert = state.project;
    const { project: withInserted, insertedIndex } = applyInsertPathVertex(
      baseBeforeInsert,
      pathId,
      segIndex,
      midpoint
    );
    if (insertedIndex === -1) return;

    setProjectSilent(() => withInserted);
    setSelection({
      pathIds: [pathId],
      selectedSegmentIndex: segIndex,
      stationIds: [],
      groupIds: [],
      transferFrameIds: [],
    });

    dragSessionRef.current = {
      kind: 'vertex',
      pathId,
      vertexIndex: insertedIndex,
      dragBase: withInserted,
      historySnapshot: baseBeforeInsert,
      alwaysCommit: true,
      moved: false,
    };
  };

  const handleBackdropVertexPointerDown = (
    shapeId: string,
    vertexIndex: number,
    e: React.PointerEvent<SVGCircleElement>
  ) => {
    if (e.button !== 0 || spacePressed || settings.lockBackdrop) return;
    e.stopPropagation();
    dragSessionRef.current = {
      kind: 'backdrop-vertex',
      shapeId,
      vertexIndex,
      dragBase: state.project,
      historySnapshot: state.project,
      alwaysCommit: false,
      moved: false,
    };
  };

  const handleBackdropMidpointPointerDown = (
    shapeId: string,
    segIndex: number,
    midpoint: GridPoint,
    e: React.PointerEvent<SVGRectElement>
  ) => {
    if (e.button !== 0 || spacePressed || settings.lockBackdrop) return;
    e.stopPropagation();
    const baseBeforeInsert = state.project;
    const { project: withInserted, insertedIndex } = applyInsertBackdropVertex(
      baseBeforeInsert,
      shapeId,
      segIndex,
      midpoint
    );
    if (insertedIndex === -1) return;

    setProjectSilent(() => withInserted);
    setSelection({
      pathIds: [],
      selectedSegmentIndex: null,
      stationIds: [],
      groupIds: [],
      transferFrameIds: [],
      crossingKey: null,
      backdropIds: [shapeId],
    });

    dragSessionRef.current = {
      kind: 'backdrop-vertex',
      shapeId,
      vertexIndex: insertedIndex,
      dragBase: withInserted,
      historySnapshot: baseBeforeInsert,
      alwaysCommit: true,
      moved: false,
    };
  };

  // 計算 SVG Pattern 網格
  const minorStepPx = GRID_UNIT * viewport.zoom;
  const majorStepPx = GRID_UNIT * 5 * viewport.zoom;
  const showHalfDots =
    settings.showGrid && effectiveSnapStep === 0.5 && minorStepPx >= 14;

  const cursorWorld = cursorGrid ? gridToWorld(cursorGrid) : null;

  // 拉線即時預覽點列與道岔交會偵測
  const draftPreviewPoints = useMemo(() => {
    if (activeTool !== 'draw-line' || draftPoints.length === 0) return [];
    if (!cursorGrid || drawPointerDownRef.current?.dragged) return draftPoints;
    const lastPt = draftPoints[draftPoints.length - 1];
    if (pointsEqual(lastPt, cursorGrid)) return draftPoints;
    const routed = computeOctilinearRoute(lastPt, cursorGrid, flipBend);
    return [...draftPoints, ...routed.slice(1)];
  }, [activeTool, draftPoints, cursorGrid, flipBend]);

  const draftPreviewD = useMemo(() => {
    if (draftPreviewPoints.length < 2) return '';
    return compileSimpleRoundedD(draftPreviewPoints, settings.cornerRadius, false);
  }, [draftPreviewPoints, settings.cornerRadius]);

  // 共線模板拉線即時多軌同心幽靈預覽（同步即時預覽三線縮兩線智慧對齊）
  const draftCompositePreviewLanes = useMemo(() => {
    if (
      activeTool !== 'draw-line' ||
      !drawingCompositeTemplate ||
      draftPreviewPoints.length < 2
    ) {
      return [];
    }
    const isLoop =
      draftPreviewPoints.length >= 4 &&
      pointsEqual(
        draftPreviewPoints[0],
        draftPreviewPoints[draftPreviewPoints.length - 1]
      );
    const simplified = simplifyOctilinearPoints(draftPreviewPoints, isLoop);
    if (simplified.length < 2) return [];

    const smartAlign = !isLoop
      ? findSmartAlignmentForCompositePath(
          simplified,
          drawingCompositeTemplate,
          paths,
          compositeTemplates,
          lines
        )
      : null;

    const previewSpec = smartAlign
      ? {
          ...drawingCompositeTemplate,
          alignment: smartAlign.alignmentOverride.alignment,
          alignmentLaneIndex: smartAlign.alignmentOverride.alignmentLaneIndex,
          lateralOffset: smartAlign.alignmentOverride.lateralOffset,
        }
      : drawingCompositeTemplate;

    return compileCompositePreviewLanes(
      simplified,
      previewSpec,
      lines,
      settings.cornerRadius,
      isLoop && simplified.length >= 3,
      Boolean(smartAlign?.reversed)
    );
  }, [
    activeTool,
    drawingCompositeTemplate,
    draftPreviewPoints,
    paths,
    compositeTemplates,
    lines,
    settings.cornerRadius,
  ]);

  // 水域／地理底圖即時預覽（8 方位河流帶與圓角閉合多邊形）
  const backdropPreview = useMemo(() => {
    if (activeTool !== 'backdrop' || draftPoints.length === 0) return null;
    const spec = getBackdropPreset(defaultBackdropPreset);
    const fill = spec.followCanvasBg ? settings.backgroundColor : spec.fillColor;
    const isClosingPolygon =
      defaultBackdropKind === 'polygon' &&
      draftPoints.length >= 3 &&
      Boolean(cursorGrid && pointsEqual(cursorGrid, draftPoints[0]));

    let rawPts = draftPoints;
    if (cursorGrid && !drawPointerDownRef.current?.dragged && !isClosingPolygon) {
      const lastPt = draftPoints[draftPoints.length - 1];
      if (!pointsEqual(lastPt, cursorGrid)) {
        const routed = computeOctilinearRoute(lastPt, cursorGrid, flipBend);
        rawPts = [...draftPoints, ...routed.slice(1)];
      }
    }

    if (defaultBackdropKind === 'polygon') {
      const closedPts = finalizeBackdropPoints(rawPts, 'polygon', flipBend);
      if (closedPts.length >= 3) {
        return {
          spec,
          fill,
          isClosed: true,
          isClosingPolygon,
          d: compileSimpleRoundedD(closedPts, spec.cornerRadius, true),
        };
      }
      return {
        spec,
        fill,
        isClosed: false,
        isClosingPolygon: false,
        d:
          rawPts.length >= 2
            ? compileSimpleRoundedD(rawPts, spec.cornerRadius, false)
            : '',
      };
    }

    return {
      spec,
      fill,
      isClosed: false,
      isClosingPolygon: false,
      d:
        rawPts.length >= 2
          ? compileSimpleRoundedD(rawPts, spec.cornerRadius, false)
          : '',
    };
  }, [
    activeTool,
    draftPoints,
    cursorGrid,
    defaultBackdropKind,
    defaultBackdropPreset,
    flipBend,
    settings.backgroundColor,
  ]);

  const hoveredAttachment = useMemo(() => {
    if (
      activeTool !== 'draw-line' ||
      drawingCompositeTemplate ||
      !cursorGrid ||
      !activeLineId
    ) {
      return null;
    }
    return findSameLineAttachment(cursorGrid, activeLineId, paths);
  }, [activeTool, drawingCompositeTemplate, cursorGrid, activeLineId, paths]);

  // 選取單一路徑時顯示其控制點與中點把手
  const selectedPath =
    activeTool === 'select' && selection.pathIds.length === 1
      ? paths[selection.pathIds[0]] ?? null
      : null;

  // 選取單一水域／地理底圖且未鎖定時顯示其頂點與中點把手
  const selectedBackdrop =
    activeTool === 'select' &&
    !settings.lockBackdrop &&
    (selection.backdropIds?.length ?? 0) === 1
      ? backdropShapes[selection.backdropIds![0]] ?? null
      : null;

  const selectedSegmentD = useMemo(() => {
    if (
      !selectedPath ||
      selection.selectedSegmentIndex == null ||
      selection.selectedSegmentIndex < 0
    ) {
      return '';
    }
    return buildSegmentLineD(
      selectedPath.points,
      selection.selectedSegmentIndex,
      Boolean(selectedPath.closed)
    );
  }, [selectedPath, selection.selectedSegmentIndex]);

  const eraserHoverD = useMemo(() => {
    if (!eraserHover) return '';
    const p = paths[eraserHover.pathId];
    if (!p) return '';
    return buildSegmentLineD(p.points, eraserHover.segIndex, Boolean(p.closed));
  }, [eraserHover, paths]);

  // 「站間線路刪除工具 (X)」懸停紅色預覽路徑
  const spanHoverD = useMemo(() => {
    if (!spanHover || spanHover.spanPoints.length < 2) return '';
    return compileSimpleRoundedD(
      spanHover.spanPoints,
      settings.cornerRadius,
      false
    );
  }, [spanHover, settings.cornerRadius]);

  // 「共線工具 (C)」懸停紫色預覽路徑（單線預設切站間區段；既有共線預設選整條，按 Shift 反向）
  const compositeHoverD = useMemo(() => {
    if (!compositeHover) return '';
    const targetPath = paths[compositeHover.span.pathId];
    if (!targetPath || targetPath.points.length < 2) return '';
    if (compositeHover.wholePath || compositeHover.span.isFullDelete) {
      return compileSimpleRoundedD(
        targetPath.points,
        settings.cornerRadius,
        Boolean(targetPath.closed)
      );
    }
    if (compositeHover.span.spanPoints.length < 2) return '';
    return compileSimpleRoundedD(
      compositeHover.span.spanPoints,
      settings.cornerRadius,
      false
    );
  }, [compositeHover, paths, settings.cornerRadius]);

  // 放站幽靈預覽用暫時車站物件
  const previewStation: Station | null = useMemo(() => {
    if (activeTool !== 'station' || !stationSnapPreview) return null;
    return {
      id: '__preview__',
      x: stationSnapPreview.point.x,
      y: stationSnapPreview.point.y,
      style: defaultStationStyle,
      badgeCode: stationSnapPreview.passingLines.length > 0 ? '' : 'ST',
      role: 'normal',
      groupId: null,
      label: createDefaultLabel(''),
    };
  }, [activeTool, stationSnapPreview, defaultStationStyle]);

  const previewStationCompositeLayout = useMemo(() => {
    if (!previewStation) return null;
    return resolveCompositeStationLayout(
      previewStation,
      paths,
      lines,
      compositeTemplates
    );
  }, [previewStation, paths, lines, compositeTemplates]);

  // 地理浮水印與自由文字標註工具 (A) 即時幽靈預覽物件
  const previewAnnotation: TextAnnotation | null = useMemo(() => {
    if (activeTool !== 'annotation' || !cursorGrid) return null;
    const spec = getTextAnnotationPreset(defaultAnnotationPreset);
    return {
      id: '__preview_ann__',
      text: spec.defaultText,
      subText: spec.defaultSubText,
      x: cursorGrid.x,
      y: cursorGrid.y,
      layer: defaultAnnotationLayer,
      rotation: defaultAnnotationRotation,
      fontSize: spec.fontSize,
      letterSpacing: spec.letterSpacing,
      color: spec.color,
      opacity: spec.opacity,
      bold: spec.bold,
      italic: spec.italic,
      align: spec.align,
      haloEnabled: spec.haloEnabled,
      pillEnabled: spec.pillEnabled,
      pillColor: spec.pillColor,
      visible: true,
    };
  }, [
    activeTool,
    cursorGrid,
    defaultAnnotationPreset,
    defaultAnnotationLayer,
    defaultAnnotationRotation,
  ]);

  const canvasPalette = useMemo(
    () => getCanvasPalette(settings.backgroundColor),
    [settings.backgroundColor]
  );

  const cursorClass = isPanning
    ? 'cursor-panning'
    : spacePressed
      ? 'cursor-pan'
      : activeTool !== 'select' && activeTool !== 'crossing'
        ? 'cursor-crosshair'
        : '';

  return (
    <main
      ref={canvasContainerRef}
      className={`canvas-viewport ${cursorClass}`}
      style={{ backgroundColor: settings.backgroundColor }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg
        id="railpainter-svg"
        className="canvas-svg"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
      >
        <defs>
          <pattern
            id="grid-minor-lines"
            width={minorStepPx}
            height={minorStepPx}
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${viewport.offsetX % minorStepPx} ${
              viewport.offsetY % minorStepPx
            })`}
          >
            <path
              d={`M ${minorStepPx} 0 L 0 0 0 ${minorStepPx}`}
              fill="none"
              stroke={canvasPalette.gridMinorLine}
              strokeWidth="1"
            />
          </pattern>

          <pattern
            id="grid-major-lines"
            width={majorStepPx}
            height={majorStepPx}
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${viewport.offsetX % majorStepPx} ${
              viewport.offsetY % majorStepPx
            })`}
          >
            <path
              d={`M ${majorStepPx} 0 L 0 0 0 ${majorStepPx}`}
              fill="none"
              stroke={canvasPalette.gridMajorLine}
              strokeWidth="1"
            />
          </pattern>

          <pattern
            id="grid-dots"
            width={minorStepPx}
            height={minorStepPx}
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${viewport.offsetX % minorStepPx} ${
              viewport.offsetY % minorStepPx
            })`}
          >
            <circle cx="0" cy="0" r="1.35" fill={canvasPalette.gridDot} />
            <circle cx={minorStepPx} cy="0" r="1.35" fill={canvasPalette.gridDot} />
            <circle cx="0" cy={minorStepPx} r="1.35" fill={canvasPalette.gridDot} />
            <circle
              cx={minorStepPx}
              cy={minorStepPx}
              r="1.35"
              fill={canvasPalette.gridDot}
            />
          </pattern>

          <pattern
            id="grid-half-dots"
            width={minorStepPx}
            height={minorStepPx}
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${viewport.offsetX % minorStepPx} ${
              viewport.offsetY % minorStepPx
            })`}
          >
            <circle
              cx={minorStepPx / 2}
              cy={minorStepPx / 2}
              r="1.15"
              fill={canvasPalette.gridHalfDotMajor}
            />
            <circle cx={minorStepPx / 2} cy="0" r="1" fill={canvasPalette.gridHalfDotMinor} />
            <circle
              cx={minorStepPx / 2}
              cy={minorStepPx}
              r="1"
              fill={canvasPalette.gridHalfDotMinor}
            />
            <circle cx="0" cy={minorStepPx / 2} r="1" fill={canvasPalette.gridHalfDotMinor} />
            <circle
              cx={minorStepPx}
              cy={minorStepPx / 2}
              r="1"
              fill={canvasPalette.gridHalfDotMinor}
            />
          </pattern>
        </defs>

        {/* 第 1 層：可開關之網格參考線底層 */}
        <g id="layer-grid">
          {settings.showGrid && settings.gridStyle === 'lines' && (
            <>
              <rect width="100%" height="100%" fill="url(#grid-minor-lines)" />
              <rect width="100%" height="100%" fill="url(#grid-major-lines)" />
            </>
          )}
          {settings.showGrid && settings.gridStyle === 'dots' && (
            <rect width="100%" height="100%" fill="url(#grid-dots)" />
          )}
          {showHalfDots && (
            <rect width="100%" height="100%" fill="url(#grid-half-dots)" />
          )}
        </g>

        {/* 世界座標變換容器 */}
        <g
          id="world-root"
          transform={`translate(${viewport.offsetX}, ${viewport.offsetY}) scale(${viewport.zoom})`}
        >
          {settings.showGrid && (
            <g id="origin-marker" pointerEvents="none" opacity={0.55}>
              <line
                x1={-12}
                y1={0}
                x2={12}
                y2={0}
                stroke={canvasPalette.originMarker}
                strokeWidth={1.2 / viewport.zoom}
              />
              <line
                x1={0}
                y1={-12}
                x2={0}
                y2={12}
                stroke={canvasPalette.originMarker}
                strokeWidth={1.2 / viewport.zoom}
              />
              <text
                x={6 / viewport.zoom}
                y={-5 / viewport.zoom}
                fontSize={10 / viewport.zoom}
                fontFamily="JetBrains Mono, monospace"
                fill={canvasPalette.originMarker}
              >
                0,0
              </text>
            </g>
          )}

          {/* 第 1.5 層：8 方位水域、河流與地理區塊底圖層（位於所有路線與轉乘框之下） */}
          <BackdropLayer
            shapes={backdropShapes}
            settings={settings}
            selectedBackdropIds={selection.backdropIds ?? []}
            interactive={activeTool === 'select' || activeTool === 'eraser'}
            isEraserTool={activeTool === 'eraser'}
            hoveredEraseBackdropId={
              activeTool === 'eraser' ? hoveredEraseBackdropId : null
            }
            onBackdropPointerDown={handleBackdropPointerDown}
            onBackdropHover={
              activeTool === 'eraser' ? setHoveredEraseBackdropId : undefined
            }
          />

          {/* 第 1.8 層：底層地理浮水印層（位於水域之上、所有路線與車站之下） */}
          <AnnotationsLayer
            layer="bg"
            annotations={textAnnotations}
            settings={settings}
            selectedAnnotationIds={selection.annotationIds ?? []}
            interactive={activeTool === 'select' || activeTool === 'eraser'}
            isEraserTool={activeTool === 'eraser'}
            hoveredEraseAnnotationId={
              activeTool === 'eraser' ? hoveredEraseAnnotationId : null
            }
            onAnnotationPointerDown={handleAnnotationPointerDown}
            onAnnotationHover={
              activeTool === 'eraser' ? setHoveredEraseAnnotationId : undefined
            }
          />

          {/* 第 2 層：轉乘框底色層（tinted-zone 底色區，於路線之下） */}
          <TransferFramesLayer
            layer="bg"
            transferFrames={transferFrames}
            stations={stations}
            stationGroups={stationGroups}
            paths={paths}
            lines={lines}
            compositeTemplates={compositeTemplates}
            settings={settings}
            selectedFrameIds={selection.transferFrameIds}
            isEraserTool={activeTool === 'eraser'}
            hoveredEraseFrameId={
              activeTool === 'eraser' ? hoveredEraseFrameId : null
            }
            onFramePointerDown={handleTransferFramePointerDown}
            onFrameHover={
              activeTool === 'eraser' ? setHoveredEraseFrameId : undefined
            }
          />

          {/* 第 3 層：路線渲染層 */}
          <LinesLayer
            lines={lines}
            paths={paths}
            compositeTemplates={compositeTemplates}
            settings={settings}
            crossingPlan={crossingPlan}
            selectedPathIds={selection.pathIds}
            onPathPointerDown={handlePathPointerDown}
          />

          {/* 轉乘連接通道層（啞鈴通道管與虛線連接，位於路線之上、車站之下） */}
          <TransferFramesLayer
            layer="connectors"
            transferFrames={transferFrames}
            stations={stations}
            stationGroups={stationGroups}
            paths={paths}
            lines={lines}
            compositeTemplates={compositeTemplates}
            settings={settings}
            selectedFrameIds={selection.transferFrameIds}
            isEraserTool={activeTool === 'eraser'}
            hoveredEraseFrameId={
              activeTool === 'eraser' ? hoveredEraseFrameId : null
            }
            onFramePointerDown={handleTransferFramePointerDown}
            onFrameHover={
              activeTool === 'eraser' ? setHoveredEraseFrameId : undefined
            }
          />

          {/* 第 4 層：車站與合併站層 */}
          <StationsLayer
            stations={stations}
            stationGroups={stationGroups}
            paths={paths}
            lines={lines}
            compositeTemplates={compositeTemplates}
            backgroundColor={settings.backgroundColor}
            selectedStationIds={selection.stationIds}
            selectedGroupIds={selection.groupIds}
            selectionHighlightKind={
              activeTool === 'merge'
                ? 'merge'
                : activeTool === 'transfer-frame'
                  ? 'transfer'
                  : 'select'
            }
            isEraserTool={activeTool === 'eraser'}
            hoveredEraseStationId={
              activeTool === 'eraser' ? hoveredEraseStationId : null
            }
            onStationPointerDown={handleStationPointerDown}
            onGroupPointerDown={handleGroupPointerDown}
            onStationHover={
              activeTool === 'eraser' ? setHoveredEraseStationId : undefined
            }
          />

          {/* 第 5 層：轉乘框外框與選取高亮層 */}
          <TransferFramesLayer
            layer="fg"
            transferFrames={transferFrames}
            stations={stations}
            stationGroups={stationGroups}
            paths={paths}
            lines={lines}
            compositeTemplates={compositeTemplates}
            settings={settings}
            selectedFrameIds={selection.transferFrameIds}
            isEraserTool={activeTool === 'eraser'}
            hoveredEraseFrameId={
              activeTool === 'eraser' ? hoveredEraseFrameId : null
            }
            onFramePointerDown={handleTransferFramePointerDown}
            onFrameHover={
              activeTool === 'eraser' ? setHoveredEraseFrameId : undefined
            }
          />

          {/* 第 6 層：獨立站名、雙語副名、路線編號徽章與附屬圖示層 */}
          <LabelsLayer
            stations={stations}
            stationGroups={stationGroups}
            transferFrames={transferFrames}
            paths={paths}
            lines={lines}
            compositeTemplates={compositeTemplates}
            settings={settings}
            isSelectTool={activeTool === 'select'}
            selectedStationIds={selection.stationIds}
            selectedGroupIds={selection.groupIds}
            selectedFrameIds={selection.transferFrameIds}
            onLabelPointerDown={handleLabelPointerDown}
          />

          {/* 第 6.5 層：頂層自由文字標註層（位於路線、車站與站名之上） */}
          <AnnotationsLayer
            layer="fg"
            annotations={textAnnotations}
            settings={settings}
            selectedAnnotationIds={selection.annotationIds ?? []}
            interactive={activeTool === 'select' || activeTool === 'eraser'}
            isEraserTool={activeTool === 'eraser'}
            hoveredEraseAnnotationId={
              activeTool === 'eraser' ? hoveredEraseAnnotationId : null
            }
            onAnnotationPointerDown={handleAnnotationPointerDown}
            onAnnotationHover={
              activeTool === 'eraser' ? setHoveredEraseAnnotationId : undefined
            }
          />

          {/* 第 7 層：世界座標版面元件層（自動圖例、線網標題框、指北針） */}
          <WidgetsLayer
            project={state.project}
            selectedWidgetKey={selection.widgetKey ?? null}
            interactive={activeTool === 'select' || activeTool === 'eraser'}
            isEraserTool={activeTool === 'eraser'}
            hoveredEraseWidgetKey={
              activeTool === 'eraser' ? hoveredEraseWidgetKey : null
            }
            onWidgetPointerDown={handleWidgetPointerDown}
            onWidgetHover={
              activeTool === 'eraser' ? setHoveredEraseWidgetKey : undefined
            }
          />

          {/* 第 8 層：編輯互動覆蓋層 */}
          <g id="layer-overlay">
            {/* 矩形框選預覽（選取 V / 合併 M / 轉乘框 T） */}
            {marqueeBox && (() => {
              const x1 = Math.min(marqueeBox.start.x, marqueeBox.current.x) * GRID_UNIT;
              const y1 = Math.min(marqueeBox.start.y, marqueeBox.current.y) * GRID_UNIT;
              const w = Math.abs(marqueeBox.current.x - marqueeBox.start.x) * GRID_UNIT;
              const h = Math.abs(marqueeBox.current.y - marqueeBox.start.y) * GRID_UNIT;
              const stroke =
                activeTool === 'merge'
                  ? '#0D9488'
                  : activeTool === 'transfer-frame'
                    ? '#7C3AED'
                    : '#0E62C6';
              const fill =
                activeTool === 'merge'
                  ? 'rgba(20, 184, 166, 0.14)'
                  : activeTool === 'transfer-frame'
                    ? 'rgba(124, 58, 237, 0.12)'
                    : 'rgba(14, 98, 198, 0.1)';
              return (
                <rect
                  x={x1}
                  y={y1}
                  width={w}
                  height={h}
                  rx={4 / viewport.zoom}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={1.6 / viewport.zoom}
                  strokeDasharray={`${5 / viewport.zoom} ${3 / viewport.zoom}`}
                  pointerEvents="none"
                />
              );
            })()}

            {/* 拉線工具即時預覽（單線或共線模板多軌同心預覽） */}
            {draftCompositePreviewLanes.length > 0 ? (
              <g pointerEvents="none">
                {draftCompositePreviewLanes.map(({ lane, d }) => (
                  <path
                    key={`draft-comp-${lane.id}`}
                    d={d}
                    fill="none"
                    stroke={lane.line.color}
                    strokeWidth={lane.widthPx}
                    strokeLinecap="butt"
                    strokeLinejoin="round"
                    opacity={0.56}
                  />
                ))}
                {draftPreviewD && (
                  <path
                    d={draftPreviewD}
                    fill="none"
                    stroke="#6366F1"
                    strokeWidth={1.6 / viewport.zoom}
                    strokeDasharray={`${5 / viewport.zoom} ${4 / viewport.zoom}`}
                    opacity={0.78}
                  />
                )}
              </g>
            ) : (
              draftPreviewD &&
              activeLine && (
                <g pointerEvents="none">
                  <path
                    d={draftPreviewD}
                    fill="none"
                    stroke={activeLine.color}
                    strokeWidth={activeLine.width * GRID_UNIT}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={0.48}
                  />
                  <path
                    d={draftPreviewD}
                    fill="none"
                    stroke="#0F172A"
                    strokeWidth={1.6 / viewport.zoom}
                    strokeDasharray={`${5 / viewport.zoom} ${4 / viewport.zoom}`}
                    opacity={0.65}
                  />
                </g>
              )
            )}

            {/* 水域與地理底圖工具 (W) 即時繪製預覽 */}
            {backdropPreview && backdropPreview.d && (
              <g pointerEvents="none">
                {defaultBackdropKind === 'river' ? (
                  <path
                    d={backdropPreview.d}
                    fill="none"
                    stroke={backdropPreview.fill}
                    strokeWidth={backdropPreview.spec.width * GRID_UNIT}
                    strokeLinecap={backdropPreview.spec.lineCap}
                    strokeLinejoin="round"
                    opacity={0.68}
                  />
                ) : backdropPreview.isClosed ? (
                  <path
                    d={backdropPreview.d}
                    fill={backdropPreview.fill}
                    stroke={backdropPreview.spec.borderColor}
                    strokeWidth={backdropPreview.spec.borderWidth}
                    strokeLinejoin="round"
                    opacity={0.62}
                  />
                ) : null}
                <path
                  d={backdropPreview.d}
                  fill="none"
                  stroke="#0284C7"
                  strokeWidth={1.8 / viewport.zoom}
                  strokeDasharray={`${6 / viewport.zoom} ${4 / viewport.zoom}`}
                  opacity={0.82}
                />
              </g>
            )}

            {draftPoints.map((pt, idx) => {
              const w = gridToWorld(pt);
              const isPolygonCloseTarget =
                idx === 0 &&
                activeTool === 'backdrop' &&
                defaultBackdropKind === 'polygon' &&
                draftPoints.length >= 3;
              const accent =
                activeTool === 'backdrop'
                  ? '#0284C7'
                  : drawingCompositeTemplate
                    ? '#6366F1'
                    : '#0E62C6';
              return (
                <g key={`draft-pt-${idx}`} pointerEvents="none">
                  {isPolygonCloseTarget && (
                    <circle
                      cx={w.x}
                      cy={w.y}
                      r={(backdropPreview?.isClosingPolygon ? 12 : 9) / viewport.zoom}
                      fill={
                        backdropPreview?.isClosingPolygon
                          ? 'rgba(2, 132, 199, 0.28)'
                          : 'rgba(2, 132, 199, 0.12)'
                      }
                      stroke="#0284C7"
                      strokeWidth={1.8 / viewport.zoom}
                    />
                  )}
                  <circle
                    cx={w.x}
                    cy={w.y}
                    r={4.5 / viewport.zoom}
                    fill={idx === 0 ? accent : '#FFFFFF'}
                    stroke={accent}
                    strokeWidth={2 / viewport.zoom}
                  />
                </g>
              );
            })}

            {/* 「共線工具 (C)」懸停站間區段／既有共線紫色高亮與切分點標記 */}
            {compositeHover && compositeHoverD && (() => {
              const hoveredPath = paths[compositeHover.span.pathId];
              const effWidthGrid = hoveredPath
                ? getPathEffectiveWidthGrid(
                    hoveredPath,
                    compositeTemplates,
                    lines
                  )
                : 1;
              const willSplit =
                !compositeHover.wholePath && !compositeHover.span.isFullDelete;
              return (
                <g pointerEvents="none">
                  <path
                    d={compositeHoverD}
                    fill="none"
                    stroke="#6366F1"
                    strokeWidth={effWidthGrid * GRID_UNIT + 10}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={0.28}
                  />
                  <path
                    d={compositeHoverD}
                    fill="none"
                    stroke="#6366F1"
                    strokeWidth={3 / viewport.zoom}
                    strokeDasharray={`${7 / viewport.zoom} ${4 / viewport.zoom}`}
                    strokeLinecap="round"
                  />
                  {willSplit &&
                    [
                      compositeHover.span.startBoundary,
                      compositeHover.span.endBoundary,
                    ].map((b, i) => {
                      const bw = gridToWorld(b.point);
                      return (
                        <circle
                          key={`comp-split-${i}`}
                          cx={bw.x}
                          cy={bw.y}
                          r={10 / viewport.zoom}
                          fill="rgba(99, 102, 241, 0.18)"
                          stroke="#6366F1"
                          strokeWidth={2.2 / viewport.zoom}
                        />
                      );
                    })}
                </g>
              );
            })()}

            {/* 「站間線路刪除工具 (X)」前後兩站間區段紅色高亮與截斷點標記 */}
            {spanHover && spanHoverD && (() => {
              const hoveredPath = paths[spanHover.pathId];
              const effWidthGrid = hoveredPath
                ? getPathEffectiveWidthGrid(
                    hoveredPath,
                    compositeTemplates,
                    lines
                  )
                : lines[spanHover.lineId]?.width ?? 1;
              return (
                <g pointerEvents="none">
                  <path
                    d={spanHoverD}
                    fill="none"
                    stroke="#E11D48"
                    strokeWidth={effWidthGrid * GRID_UNIT + 8}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={0.32}
                  />
                  <path
                    d={spanHoverD}
                    fill="none"
                    stroke="#E11D48"
                    strokeWidth={3 / viewport.zoom}
                    strokeDasharray={`${7 / viewport.zoom} ${4 / viewport.zoom}`}
                    strokeLinecap="round"
                  />
                  {[spanHover.startBoundary, spanHover.endBoundary].map((b, i) => {
                    const bw = gridToWorld(b.point);
                    return (
                      <circle
                        key={`span-cut-${i}`}
                        cx={bw.x}
                        cy={bw.y}
                        r={10 / viewport.zoom}
                        fill="rgba(225, 29, 72, 0.16)"
                        stroke="#E11D48"
                        strokeWidth={2.2 / viewport.zoom}
                      />
                    );
                  })}
                </g>
              );
            })()}

            {/* 橡皮擦懸停單段紅色預覽 */}
            {eraserHoverD && (
              <path
                d={eraserHoverD}
                fill="none"
                stroke="#E11D48"
                strokeWidth={Math.max(12, GRID_UNIT * 0.9)}
                strokeLinecap="round"
                opacity={0.42}
                pointerEvents="none"
              />
            )}

            {/* 選取路徑之作用中線段高亮 */}
            {selectedSegmentD && (
              <path
                d={selectedSegmentD}
                fill="none"
                stroke="#0E62C6"
                strokeWidth={5 / viewport.zoom}
                strokeLinecap="round"
                opacity={0.45}
                pointerEvents="none"
              />
            )}

            {/* 選取路徑之局部修改控點 */}
            {selectedPath && (
              <g id="selected-path-handles">
                {(() => {
                  const pts = selectedPath.points;
                  const segCount = selectedPath.closed ? pts.length : pts.length - 1;
                  const handles: React.ReactNode[] = [];
                  for (let i = 0; i < segCount; i++) {
                    const a = pts[i];
                    const b = pts[(i + 1) % pts.length];
                    const mid: GridPoint = {
                      x: (a.x + b.x) / 2,
                      y: (a.y + b.y) / 2,
                    };
                    const midW = gridToWorld(mid);
                    const size = 8 / viewport.zoom;
                    handles.push(
                      <rect
                        key={`mid-${selectedPath.id}-${i}`}
                        x={midW.x - size / 2}
                        y={midW.y - size / 2}
                        width={size}
                        height={size}
                        rx={2 / viewport.zoom}
                        transform={`rotate(45 ${midW.x} ${midW.y})`}
                        fill="#FFFFFF"
                        stroke="#0E62C6"
                        strokeWidth={1.5 / viewport.zoom}
                        opacity={0.88}
                        style={{ cursor: 'crosshair' }}
                        onPointerDown={(e) =>
                          handleMidpointPointerDown(selectedPath.id, i, mid, e)
                        }
                      >
                        <title>拖曳即可在此線段中央拉出新轉折點</title>
                      </rect>
                    );
                  }
                  return handles;
                })()}

                {selectedPath.points.map((pt, idx) => {
                  const w = gridToWorld(pt);
                  return (
                    <circle
                      key={`vtx-${selectedPath.id}-${idx}`}
                      cx={w.x}
                      cy={w.y}
                      r={6 / viewport.zoom}
                      fill="#FFFFFF"
                      stroke="#0E62C6"
                      strokeWidth={2.2 / viewport.zoom}
                      style={{ cursor: 'move' }}
                      onPointerDown={(e) =>
                        handleVertexPointerDown(selectedPath.id, idx, e)
                      }
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        deletePathVertex(selectedPath.id, idx);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        deletePathVertex(selectedPath.id, idx);
                      }}
                    >
                      <title>拖曳移動頂點；雙擊或右鍵刪除此轉折點</title>
                    </circle>
                  );
                })}
              </g>
            )}

            {/* 選取水域／地理底圖之局部修改控點（未鎖定時顯示） */}
            {selectedBackdrop && (
              <g id="selected-backdrop-handles">
                {(() => {
                  const pts = selectedBackdrop.points;
                  const segCount =
                    selectedBackdrop.kind === 'polygon'
                      ? pts.length
                      : pts.length - 1;
                  const handles: React.ReactNode[] = [];
                  for (let i = 0; i < segCount; i++) {
                    const a = pts[i];
                    const b = pts[(i + 1) % pts.length];
                    const mid: GridPoint = {
                      x: (a.x + b.x) / 2,
                      y: (a.y + b.y) / 2,
                    };
                    const midW = gridToWorld(mid);
                    const size = 8 / viewport.zoom;
                    handles.push(
                      <rect
                        key={`bd-mid-${selectedBackdrop.id}-${i}`}
                        x={midW.x - size / 2}
                        y={midW.y - size / 2}
                        width={size}
                        height={size}
                        rx={2 / viewport.zoom}
                        transform={`rotate(45 ${midW.x} ${midW.y})`}
                        fill="#FFFFFF"
                        stroke="#0284C7"
                        strokeWidth={1.5 / viewport.zoom}
                        opacity={0.9}
                        style={{ cursor: 'crosshair' }}
                        onPointerDown={(e) =>
                          handleBackdropMidpointPointerDown(
                            selectedBackdrop.id,
                            i,
                            mid,
                            e
                          )
                        }
                      >
                        <title>拖曳即可在此底圖邊線中央拉出新頂點</title>
                      </rect>
                    );
                  }
                  return handles;
                })()}

                {selectedBackdrop.points.map((pt, idx) => {
                  const w = gridToWorld(pt);
                  return (
                    <circle
                      key={`bd-vtx-${selectedBackdrop.id}-${idx}`}
                      cx={w.x}
                      cy={w.y}
                      r={6 / viewport.zoom}
                      fill="#FFFFFF"
                      stroke="#0284C7"
                      strokeWidth={2.2 / viewport.zoom}
                      style={{ cursor: 'move' }}
                      onPointerDown={(e) =>
                        handleBackdropVertexPointerDown(
                          selectedBackdrop.id,
                          idx,
                          e
                        )
                      }
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        deleteBackdropVertex(selectedBackdrop.id, idx);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        deleteBackdropVertex(selectedBackdrop.id, idx);
                      }}
                    >
                      <title>拖曳調整底圖頂點；雙擊或右鍵刪除此頂點</title>
                    </circle>
                  );
                })}
              </g>
            )}

            {/* 放站工具 (S) 即時磁吸幽靈車站預覽（位於共線上時自動預覽旋轉圓點膠囊） */}
            {previewStation && stationSnapPreview && !isPanning && !spacePressed && (
              <g
                transform={`translate(${stationSnapPreview.point.x * GRID_UNIT}, ${
                  stationSnapPreview.point.y * GRID_UNIT
                })`}
                opacity={0.86}
                pointerEvents="none"
              >
                {stationSnapPreview.isOnLine &&
                  (previewStationCompositeLayout ? (
                    <g
                      transform={`rotate(${Number(
                        previewStationCompositeLayout.normalAngleDeg.toFixed(2)
                      )})`}
                    >
                      <rect
                        x={previewStationCompositeLayout.pillX0 - 5}
                        y={-previewStationCompositeLayout.pillRadius - 5}
                        width={previewStationCompositeLayout.pillLength + 10}
                        height={previewStationCompositeLayout.pillThickness + 10}
                        rx={previewStationCompositeLayout.pillRadius + 5}
                        fill="rgba(99, 102, 241, 0.14)"
                        stroke="#6366F1"
                        strokeWidth={1.8 / viewport.zoom}
                      />
                    </g>
                  ) : (
                    <circle
                      r={GRID_UNIT * 0.62}
                      fill="rgba(14, 98, 198, 0.12)"
                      stroke="#0E62C6"
                      strokeWidth={1.8 / viewport.zoom}
                    />
                  ))}
                <StationSymbol
                  station={previewStation}
                  passingLines={stationSnapPreview.passingLines}
                  compositeLayout={previewStationCompositeLayout}
                  backgroundColor={settings.backgroundColor}
                />
              </g>
            )}

            {/* 地理浮水印與自由文字工具 (A) 即時旋轉幽靈預覽 */}
            {previewAnnotation && !isPanning && !spacePressed && (
              <g
                transform={`translate(${previewAnnotation.x * GRID_UNIT}, ${
                  previewAnnotation.y * GRID_UNIT
                }) rotate(${previewAnnotation.rotation})`}
                opacity={0.78}
                pointerEvents="none"
              >
                <AnnotationVectorGraphic
                  annotation={previewAnnotation}
                  backgroundColor={settings.backgroundColor}
                />
              </g>
            )}

            {/* 立體交叉工具 (O)：標示所有無車站路線交會點，左鍵點擊即上下反轉、右鍵僅選取 */}
            {activeTool === 'crossing' &&
              detectedCrossings.map((c) => {
                const isSelected = selection.crossingKey === c.key;
                const topPart = c.participants[c.participants.length - 1];
                const bottomPart = c.participants[0];
                const topLine = lines[topPart.lineId];
                const bottomLine = lines[bottomPart.lineId];
                const accent = topLine?.color ?? '#0E62C6';
                const tooltipText =
                  c.participants.length === 2
                    ? `左鍵反轉上下／右鍵僅選取：${topLine?.name ?? topPart.lineId}（上）✕ ${bottomLine?.name ?? bottomPart.lineId}（下）`
                    : `左鍵輪流置頂／右鍵僅選取（${c.participants.length} 線立體交會，最上層：${topLine?.name ?? topPart.lineId}）`;

                return (
                  <g
                    key={`xing-${c.key}`}
                    transform={`translate(${c.worldPos.x}, ${c.worldPos.y}) scale(${1 / viewport.zoom})`}
                    style={{ cursor: 'pointer' }}
                    onPointerDown={(e) => {
                      if (spacePressed) return;
                      if (e.button === 0) {
                        e.stopPropagation();
                        cycleCrossingOrder(c.key, c.order);
                      } else if (e.button === 2) {
                        e.preventDefault();
                        e.stopPropagation();
                        setSelection({
                          pathIds: [],
                          selectedSegmentIndex: null,
                          stationIds: [],
                          groupIds: [],
                          transferFrameIds: [],
                          crossingKey: c.key,
                        });
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                  >
                    <title>{tooltipText}</title>
                    {/* 選取高亮外圈 */}
                    {isSelected && (
                      <circle
                        r={19}
                        fill="rgba(14, 98, 198, 0.16)"
                        stroke="#0E62C6"
                        strokeWidth={2}
                        strokeDasharray="4 3"
                      />
                    )}
                    {/* 主圓徽章：白底＋上層路線色框 */}
                    <circle
                      r={13.5}
                      fill="#FFFFFF"
                      stroke={accent}
                      strokeWidth={isSelected ? 3.2 : 2.5}
                    />
                    {/* ⇅ 上下互換向量圖示 */}
                    <path
                      d="M -3.2 4.5 L -3.2 -4.5 M -5.8 -1.8 L -3.2 -4.6 L -0.6 -1.8 M 3.2 -4.5 L 3.2 4.5 M 0.6 1.8 L 3.2 4.6 L 5.8 1.8"
                      fill="none"
                      stroke="#0F172A"
                      strokeWidth={1.7}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {/* 若有自訂覆寫，右上角顯示琥珀小點標記 */}
                    {c.hasCustomOverride && (
                      <circle
                        cx={10}
                        cy={-10}
                        r={4.2}
                        fill="#D97706"
                        stroke="#FFFFFF"
                        strokeWidth={1.5}
                      />
                    )}
                    {/* 若為 3+ 線交會，右下角顯示線數標記 */}
                    {c.participants.length > 2 && (
                      <g transform="translate(10, 10)">
                        <circle
                          r={6.2}
                          fill="#0F172A"
                          stroke="#FFFFFF"
                          strokeWidth={1.3}
                        />
                        <text
                          y={3}
                          textAnchor="middle"
                          fontSize={8.5}
                          fontWeight={700}
                          fill="#FFFFFF"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {c.participants.length}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

            {/* 即時網格吸附準心與純線路道岔感應環（非放站與非立體交叉模式時顯示） */}
            {cursorWorld &&
              !isPanning &&
              !spacePressed &&
              activeTool !== 'station' &&
              activeTool !== 'crossing' && (
                <g
                  transform={`translate(${cursorWorld.x}, ${cursorWorld.y})`}
                  pointerEvents="none"
                >
                  {hoveredAttachment && (
                    <circle
                      r={13 / viewport.zoom}
                      fill="rgba(14, 98, 198, 0.14)"
                      stroke="#0E62C6"
                      strokeWidth={2 / viewport.zoom}
                    />
                  )}
                  {activeTool === 'draw-line' && (
                    <rect
                      x={-GRID_UNIT / 2}
                      y={-GRID_UNIT / 2}
                      width={GRID_UNIT}
                      height={GRID_UNIT}
                      rx={4}
                      fill={
                        drawingCompositeTemplate
                          ? 'rgba(99, 102, 241, 0.1)'
                          : 'rgba(14, 116, 204, 0.08)'
                      }
                      stroke={
                        effectiveSnapStep === 0.5
                          ? '#D97706'
                          : drawingCompositeTemplate
                            ? '#6366F1'
                            : activeLine?.color ?? '#0070BD'
                      }
                      strokeWidth={1.5 / viewport.zoom}
                      strokeDasharray={`${4 / viewport.zoom} ${3 / viewport.zoom}`}
                    />
                  )}
                  <circle
                    r={3.5 / viewport.zoom}
                    fill={
                      effectiveSnapStep === 0.5
                        ? '#D97706'
                        : activeTool === 'composite' || drawingCompositeTemplate
                          ? '#6366F1'
                          : activeTool === 'backdrop'
                            ? '#0284C7'
                            : activeTool === 'annotation'
                              ? '#059669'
                              : '#0E62C6'
                    }
                    stroke="#FFFFFF"
                    strokeWidth={1.4 / viewport.zoom}
                  />
                </g>
              )}
          </g>
        </g>
      </svg>

      {/* 左上角精簡 HUD：動態顯示工具提示、放站磁吸、底圖繪製、文字浮水印、合併候選、立體交叉、共線調適或站間刪除區間 */}
      <div
        className={`canvas-floating-pill ${
          activeTool === 'merge' ||
          activeTool === 'transfer-frame' ||
          activeTool === 'crossing' ||
          activeTool === 'backdrop' ||
          activeTool === 'annotation' ||
          activeTool === 'composite' ||
          (activeTool === 'draw-line' && Boolean(drawingCompositeTemplate))
            ? 'is-interactive'
            : ''
        }`}
        aria-live="polite"
      >
        <span
          className="pill-dot"
          style={{
            backgroundColor:
              activeTool === 'delete-span'
                ? '#E11D48'
                : activeTool === 'composite' ||
                    (activeTool === 'draw-line' && drawingCompositeTemplate)
                  ? '#6366F1'
                  : activeTool === 'merge'
                    ? '#0D9488'
                    : activeTool === 'transfer-frame'
                      ? '#7C3AED'
                      : activeTool === 'crossing'
                        ? '#D97706'
                        : activeTool === 'backdrop'
                          ? '#0284C7'
                          : activeTool === 'annotation'
                            ? '#059669'
                            : activeTool === 'station' &&
                                stationSnapPreview?.passingLines[0]
                              ? stationSnapPreview.passingLines[0].color
                              : activeLine?.color ?? '#0070BD',
          }}
        />
        <span className="pill-strong">
          {activeTool === 'draw-line' && drawingCompositeTemplate
            ? '共線模板拉線'
            : TOOL_LABELS[activeTool]}
        </span>

        {activeTool === 'annotation' ? (
          <>
            <span>·</span>
            <button
              id="btn-hud-ann-layer-bg"
              type="button"
              className={`pill-action-btn ${
                defaultAnnotationLayer === 'bg' ? 'is-emerald' : ''
              }`}
              onClick={() => setDefaultAnnotationLayer('bg')}
            >
              底層浮水印
            </button>
            <button
              id="btn-hud-ann-layer-fg"
              type="button"
              className={`pill-action-btn ${
                defaultAnnotationLayer === 'fg' ? 'is-emerald' : ''
              }`}
              onClick={() => setDefaultAnnotationLayer('fg')}
            >
              頂層註解
            </button>
            <button
              id="btn-hud-ann-rotate"
              type="button"
              className="pill-action-btn"
              title="按 Tab 或 F 快速循環切換 8 方位角度貼合河道"
              onClick={() =>
                setDefaultAnnotationRotation(
                  cycleOctilinearRotation(defaultAnnotationRotation)
                )
              }
            >
              角度 {defaultAnnotationRotation}° (Tab)
            </button>
            <span>點擊畫布即可放置並於右側輸入文字</span>
          </>
        ) : activeTool === 'backdrop' ? (
          <>
            <span>·</span>
            <button
              id="btn-hud-backdrop-river"
              type="button"
              className={`pill-action-btn ${
                defaultBackdropKind === 'river' ? 'is-sky' : ''
              }`}
              onClick={() => setDefaultBackdropKind('river')}
            >
              河流帶
            </button>
            <button
              id="btn-hud-backdrop-polygon"
              type="button"
              className={`pill-action-btn ${
                defaultBackdropKind === 'polygon' ? 'is-sky' : ''
              }`}
              onClick={() => setDefaultBackdropKind('polygon')}
            >
              封閉區域
            </button>
            <span>
              {draftPoints.length > 0
                ? defaultBackdropKind === 'polygon'
                  ? `已點 ${draftPoints.length} 點 · Tab 翻轉 · 點回起點／右鍵／Enter 閉合`
                  : `已點 ${draftPoints.length} 點 · Tab 翻轉 · 雙擊／右鍵／Enter 完成`
                : defaultBackdropKind === 'polygon'
                  ? '逐點點擊繪製 8 方位海域／綠地／島嶼'
                  : '逐點點擊或按住拖曳繪製 8 方位河流'}
            </span>
            {draftPoints.length >= (defaultBackdropKind === 'polygon' ? 3 : 2) && (
              <button
                id="btn-hud-backdrop-commit"
                type="button"
                className="pill-action-btn is-sky"
                onClick={() => {
                  commitBackdropShape(draftPoints, defaultBackdropKind, flipBend);
                  setDraftPoints([]);
                  drawPointerDownRef.current = null;
                }}
              >
                完成 (Enter)
              </button>
            )}
            {draftPoints.length > 0 && (
              <button
                id="btn-hud-backdrop-cancel"
                type="button"
                className="pill-action-btn"
                onClick={() => {
                  setDraftPoints([]);
                  drawPointerDownRef.current = null;
                }}
              >
                取消 (Esc)
              </button>
            )}
            {settings.lockBackdrop && (
              <button
                id="btn-hud-unlock-backdrop"
                type="button"
                className="pill-action-btn"
                title="底圖目前已鎖定（選取工具無法拖動底圖），點擊立即解鎖"
                onClick={() => updateSettings({ lockBackdrop: false }, false)}
              >
                已鎖定 · 點此解鎖
              </button>
            )}
          </>
        ) : activeTool === 'crossing' ? (
          <>
            <span>·</span>
            <span>
              {detectedCrossings.length > 0
                ? `偵測到 ${detectedCrossings.length} 處無站交會 · 點擊 ⇅ 標記反轉高低（右鍵僅選取）`
                : '目前無尚未放站的路線交叉點'}
            </span>
            {!settings.showCrossings && (
              <button
                id="btn-hud-enable-crossings"
                type="button"
                className="pill-action-btn is-teal"
                onClick={() => updateSettings({ showCrossings: true }, true)}
              >
                開啟立體交叉顯示
              </button>
            )}
          </>
        ) : activeTool === 'merge' ? (
          <>
            <span>·</span>
            <span>
              {selection.stationIds.length > 0
                ? `已選 ${selection.stationIds.length} 座車站`
                : '點選或拖曳框選 2 座以上車站合併為多連站'}
            </span>
            {selection.stationIds.length >= 2 && (
              <button
                id="btn-hud-confirm-merge"
                type="button"
                className="pill-action-btn is-teal"
                onClick={() => mergeStations(selection.stationIds)}
              >
                確認合併 (Enter)
              </button>
            )}
            {selection.stationIds.length > 0 && (
              <button
                id="btn-hud-clear-merge"
                type="button"
                className="pill-action-btn"
                onClick={clearSelection}
              >
                清除 (Esc)
              </button>
            )}
          </>
        ) : activeTool === 'transfer-frame' ? (
          (() => {
            const targetIds = [...selection.groupIds, ...selection.stationIds];
            return (
              <>
                <span>·</span>
                <span>
                  {targetIds.length > 0
                    ? `已選 ${targetIds.length} 個轉乘對象`
                    : '點選或拖曳框選 2 個以上車站／合併站建立轉乘框'}
                </span>
                {targetIds.length >= 2 && (
                  <button
                    id="btn-hud-confirm-transfer"
                    type="button"
                    className="pill-action-btn is-violet"
                    onClick={() => createTransferFrame(targetIds)}
                  >
                    建立轉乘框 (Enter)
                  </button>
                )}
                {targetIds.length > 0 && (
                  <button
                    id="btn-hud-clear-transfer"
                    type="button"
                    className="pill-action-btn"
                    onClick={clearSelection}
                  >
                    清除 (Esc)
                  </button>
                )}
              </>
            );
          })()
        ) : activeTool === 'composite' ? (
          <>
            <span>·</span>
            <span>
              {compositeHover
                ? compositeHover.isAlreadyComposite
                  ? compositeHover.wholePath
                    ? '點擊展開此共線調適（按住 Shift 切分站間區段）'
                    : `Shift+點擊切分區段調適（${compositeHover.span.startBoundary.label} ↔ ${compositeHover.span.endBoundary.label}）`
                  : compositeHover.wholePath || compositeHover.span.isFullDelete
                    ? `點擊將整條「${lines[compositeHover.span.lineId]?.name ?? '路線'}」展開共線調適`
                    : `點擊切分「${compositeHover.span.startBoundary.label} ↔ ${compositeHover.span.endBoundary.label}」展開共線調適（Shift 選整條）`
                : '點擊任一條路線的站間區段，即展開右側共線調適子頁'}
            </span>
            <button
              id="btn-hud-open-composite-templates"
              type="button"
              className="pill-action-btn is-violet"
              onClick={() => openCompositeTuningForTemplate()}
            >
              共線模板（{Object.keys(compositeTemplates ?? {}).length}）
            </button>
          </>
        ) : activeTool === 'delete-span' ? (
          <>
            <span>·</span>
            <span>
              {spanHover
                ? `點擊刪除：${lines[spanHover.lineId]?.name ?? '路線'}（${
                    spanHover.startBoundary.label
                  } ↔ ${spanHover.endBoundary.label}）`
                : '移至兩站之間線路上點擊，僅刪除該區間並保留兩端車站'}
            </span>
          </>
        ) : activeTool === 'station' ? (
          <>
            <span>·</span>
            <span>
              {stationSnapPreview?.isOnLine
                ? `已吸附：${stationSnapPreview.passingLines
                    .map((l) => l.name)
                    .join(' ＋ ')}（點擊直接放站）`
                : '移近既有路線自動吸附線上格點，或點空白格獨立建站'}
            </span>
          </>
        ) : activeTool === 'draw-line' && drawingCompositeTemplate ? (
          <>
            <span>·</span>
            <span className="pill-strong">
              {drawingCompositeTemplate.name}（{drawingCompositeTemplate.lanes.length} 軌）
            </span>
            <span>
              {draftPoints.length > 0
                ? '· Tab 翻轉 · 雙擊/右鍵/Enter 完成 · Esc 取消'
                : '· 接於既有共線端點將自動對齊'}
            </span>
            <button
              id="btn-hud-exit-composite-draw"
              type="button"
              className="pill-action-btn"
              onClick={stopDrawingWithCompositeTemplate}
            >
              退回單線 (Esc)
            </button>
          </>
        ) : activeTool === 'draw-line' && draftPoints.length > 0 ? (
          <>
            <span>·</span>
            <span>Tab 翻轉折彎 · 雙擊/右鍵/Enter 完成 · Backspace 退點 · Esc 取消</span>
          </>
        ) : activeTool === 'draw-line' && hoveredAttachment ? (
          <>
            <span>·</span>
            <span className="pill-strong">
              {hoveredAttachment.mode === 'junction'
                ? '純線路平滑道岔分岔點'
                : '既有路線自由端點（點擊即延伸）'}
            </span>
          </>
        ) : activeLine ? (
          <>
            <span>·</span>
            <span>
              {activeLine.name}（{activeLine.width} 格）
            </span>
          </>
        ) : null}
      </div>

      {/* 右下角快速參考線開關與原點回正按鈕 */}
      <div className="canvas-bottom-controls">
        <div className="floating-control-group">
          <button
            id="btn-floating-grid-toggle"
            type="button"
            className={`icon-btn ${settings.showGrid ? 'is-active' : ''}`}
            onClick={toggleGrid}
            title="開關網格參考線 (G)"
          >
            {settings.showGrid ? <Eye size={15} /> : <EyeOff size={15} />}
            <span>{settings.showGrid ? '參考線：開' : '參考線：關'}</span>
          </button>
          <button
            id="btn-floating-center"
            type="button"
            className="icon-btn"
            onClick={onResetView}
            title="回到畫布原點 (0)"
          >
            <LocateFixed size={15} />
          </button>
        </div>
      </div>
    </main>
  );
};
