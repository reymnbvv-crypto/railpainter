import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, LocateFixed } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import type { GridPoint, ProjectData } from '../types/map';
import {
  clientOffsetToGrid,
  GRID_UNIT,
  gridToWorld,
  snapPoint,
} from '../utils/grid';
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
} from '../utils/pathMutations';
import { LinesLayer } from './LinesLayer';

interface MapCanvasProps {
  canvasContainerRef: React.RefObject<HTMLDivElement | null>;
  onResetView: () => void;
}

const TOOL_LABELS: Record<string, string> = {
  select: '選取與局部修改',
  'draw-line': '拉線工具',
  station: '放置車站',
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
      /** 拖曳過程用來計算偏移的專案基準（中點插入後為已插點之狀態） */
      dragBase: ProjectData;
      /** 放開滑鼠後寫入 Undo 歷史堆疊的快照（插入前或拖曳前之狀態） */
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
    };

export const MapCanvas: React.FC<MapCanvasProps> = ({
  canvasContainerRef,
  onResetView,
}) => {
  const {
    state,
    effectiveSnapStep,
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
    deletePathVertex,
    erasePathSegment,
  } = useEditorStore();

  const { viewport, activeTool, activeLineId, spacePressed, cursorGrid, selection } = state;
  const { settings, lines, paths } = state.project;
  const activeLine = lines[activeLineId];

  const [isPanning, setIsPanning] = useState(false);
  const panAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const hasCenteredRef = useRef(false);

  // 拉線工具草稿狀態
  const [draftPoints, setDraftPoints] = useState<GridPoint[]>([]);
  const [flipBend, setFlipBend] = useState(false);
  const drawPointerDownRef = useRef<{
    active: boolean;
    dragged: boolean;
    startPoint: GridPoint;
  } | null>(null);

  // 局部修改拖曳狀態（頂點／整段平移／中點拉出新彎）
  const dragSessionRef = useRef<DragSession | null>(null);

  // 橡皮擦懸停預覽
  const [eraserHover, setEraserHover] = useState<{
    pathId: string;
    segIndex: number;
  } | null>(null);

  // 切換工具或作用中路線時，自動清除進行中的拉線草稿與橡皮擦預覽
  useEffect(() => {
    setDraftPoints([]);
    setFlipBend(false);
    drawPointerDownRef.current = null;
    setEraserHover(null);
  }, [activeTool, activeLineId]);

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

  // 拉線專屬快捷鍵（Tab / F 翻轉折彎、Backspace 退一點、Enter 完成、Esc 取消）
  useEffect(() => {
    if (activeTool !== 'draw-line' || draftPoints.length === 0) return;

    const handleDraftKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLElement &&
        (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')
      ) {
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
        if (draftPoints.length >= 2 && activeLineId) {
          commitDrawnPath(activeLineId, draftPoints);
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
  }, [activeTool, draftPoints, activeLineId, commitDrawnPath]);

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

  // 路徑點選／拖曳（由 LinesLayer 冒泡前觸發）
  const handlePathPointerDown = useCallback(
    (pathId: string, lineId: string, e: React.PointerEvent<SVGPathElement>) => {
      if (spacePressed || e.button !== 0) return;

      const coords = getGridCoordsFromClient(e.clientX, e.clientY);
      if (!coords) return;

      // 橡皮擦模式：直接刪除該線段
      if (activeTool === 'eraser') {
        e.stopPropagation();
        const hit = findNearestPathSegment(coords.raw, { [pathId]: paths[pathId] }, lines, 1.2);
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
      lines,
      erasePathSegment,
      setActiveLineId,
      setSelection,
      state.project,
    ]
  );

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    // 若正在點擊拉線中，右鍵直接提交並結束目前路徑（少於 2 點則取消）
    if (e.button === 2 && activeTool === 'draw-line' && draftPoints.length > 0) {
      e.preventDefault();
      if (draftPoints.length >= 2 && activeLineId) {
        commitDrawnPath(activeLineId, draftPoints);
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

    // 1) 拉線工具（支援點擊折點與按住拖曳雙模式）
    if (activeTool === 'draw-line' && activeLineId) {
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
        // 重複點擊最後一點 → 結束並提交折線
        if (pointsEqual(pt, lastPt)) {
          if (draftPoints.length >= 2) {
            commitDrawnPath(activeLineId, draftPoints);
          }
          setDraftPoints([]);
          drawPointerDownRef.current = null;
          return;
        }

        const routed = computeOctilinearRoute(lastPt, pt, flipBend);
        const nextDraft = [...draftPoints, ...routed.slice(1)];

        // 首尾閉合環線 → 直接完成提交
        if (nextDraft.length >= 4 && pointsEqual(pt, draftPoints[0])) {
          commitDrawnPath(activeLineId, nextDraft);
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

    // 2) 橡皮擦工具（點空白處備援命中測試）
    if (activeTool === 'eraser') {
      const hit = findNearestPathSegment(coords.raw, paths, lines, 0.65);
      if (hit) {
        erasePathSegment(hit.pathId, hit.segmentIndex);
        setEraserHover(null);
      }
      return;
    }

    // 3) 選取模式下點到空白畫布清除選取
    if (activeTool === 'select') {
      clearSelection();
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
    setCursorGrid(coords.snapped);

    // 處理局部修改拖曳（頂點移動 / 整段平移）
    if (dragSessionRef.current) {
      const session = dragSessionRef.current;
      if (session.kind === 'vertex') {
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
      }
      return;
    }

    // 處理按住拖曳塗畫拉線（Drag-to-Paint）
    if (
      activeTool === 'draw-line' &&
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

    // 處理橡皮擦即時懸停高亮
    if (activeTool === 'eraser') {
      const hit = findNearestPathSegment(coords.raw, paths, lines, 0.65);
      setEraserHover(
        hit ? { pathId: hit.pathId, segIndex: hit.segmentIndex } : null
      );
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

    // 結束頂點或線段拖曳並寫入單步 Undo 歷史
    if (dragSessionRef.current) {
      const session = dragSessionRef.current;
      dragSessionRef.current = null;
      if (session.kind === 'vertex') {
        if (session.moved || session.alwaysCommit) {
          pushHistorySnapshot(session.historySnapshot);
        }
      } else if (session.moved) {
        pushHistorySnapshot(session.baseProject);
      }
      return;
    }

    // 結束按住拖曳塗畫拉線 → 自動提交折線
    if (drawPointerDownRef.current?.active) {
      const wasDragged = drawPointerDownRef.current.dragged;
      drawPointerDownRef.current = null;
      if (wasDragged && draftPoints.length >= 2 && activeLineId) {
        commitDrawnPath(activeLineId, draftPoints);
        setDraftPoints([]);
      }
    }
  };

  const handlePointerLeave = () => {
    if (!isPanning) {
      setCursorGrid(null);
      setEraserHover(null);
    }
  };

  // 點擊頂點控點開始拖曳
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

  // 按住中點把手拖曳 → 立即插入新轉折點並無縫拖動（單步原子 Undo）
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

  // 計算 SVG Pattern 網格
  const minorStepPx = GRID_UNIT * viewport.zoom;
  const majorStepPx = GRID_UNIT * 5 * viewport.zoom;
  const showHalfDots =
    settings.showGrid && effectiveSnapStep === 0.5 && minorStepPx >= 14;

  const cursorWorld = cursorGrid ? gridToWorld(cursorGrid) : null;
  const showCellGuide =
    cursorWorld !== null &&
    !isPanning &&
    !spacePressed &&
    (activeTool === 'draw-line' || activeTool === 'station');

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

  const hoveredAttachment = useMemo(() => {
    if (activeTool !== 'draw-line' || !cursorGrid || !activeLineId) return null;
    return findSameLineAttachment(cursorGrid, activeLineId, paths);
  }, [activeTool, cursorGrid, activeLineId, paths]);

  // 選取單一路徑時顯示其控制點與中點把手
  const selectedPath =
    activeTool === 'select' && selection.pathIds.length === 1
      ? paths[selection.pathIds[0]] ?? null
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

  const cursorClass = isPanning
    ? 'cursor-panning'
    : spacePressed
      ? 'cursor-pan'
      : activeTool !== 'select'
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
          {/* 1 格主網格線 Pattern */}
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
              stroke="rgba(148, 163, 184, 0.28)"
              strokeWidth="1"
            />
          </pattern>

          {/* 每 5 格大網格參考線 Pattern */}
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
              stroke="rgba(100, 116, 139, 0.34)"
              strokeWidth="1"
            />
          </pattern>

          {/* 圓點參考網格 Pattern */}
          <pattern
            id="grid-dots"
            width={minorStepPx}
            height={minorStepPx}
            patternUnits="userSpaceOnUse"
            patternTransform={`translate(${viewport.offsetX % minorStepPx} ${
              viewport.offsetY % minorStepPx
            })`}
          >
            <circle cx="0" cy="0" r="1.35" fill="rgba(100, 116, 139, 0.42)" />
            <circle cx={minorStepPx} cy="0" r="1.35" fill="rgba(100, 116, 139, 0.42)" />
            <circle cx="0" cy={minorStepPx} r="1.35" fill="rgba(100, 116, 139, 0.42)" />
            <circle
              cx={minorStepPx}
              cy={minorStepPx}
              r="1.35"
              fill="rgba(100, 116, 139, 0.42)"
            />
          </pattern>

          {/* 半格（0.5）輔助點 Pattern */}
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
              fill="rgba(217, 119, 6, 0.42)"
            />
            <circle cx={minorStepPx / 2} cy="0" r="1" fill="rgba(217, 119, 6, 0.34)" />
            <circle
              cx={minorStepPx / 2}
              cy={minorStepPx}
              r="1"
              fill="rgba(217, 119, 6, 0.34)"
            />
            <circle cx="0" cy={minorStepPx / 2} r="1" fill="rgba(217, 119, 6, 0.34)" />
            <circle
              cx={minorStepPx}
              cy={minorStepPx / 2}
              r="1"
              fill="rgba(217, 119, 6, 0.34)"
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
          {/* 邏輯原點 (0, 0) 精準十字參考標記 */}
          {settings.showGrid && (
            <g id="origin-marker" pointerEvents="none" opacity={0.55}>
              <line
                x1={-12}
                y1={0}
                x2={12}
                y2={0}
                stroke="#64748B"
                strokeWidth={1.2 / viewport.zoom}
              />
              <line
                x1={0}
                y1={-12}
                x2={0}
                y2={12}
                stroke="#64748B"
                strokeWidth={1.2 / viewport.zoom}
              />
              <text
                x={6 / viewport.zoom}
                y={-5 / viewport.zoom}
                fontSize={10 / viewport.zoom}
                fontFamily="JetBrains Mono, monospace"
                fill="#64748B"
              >
                0,0
              </text>
            </g>
          )}

          {/* 第 2 層：轉乘框底色層（階段 5 實作） */}
          <g id="layer-transfer-bg" />

          {/* 第 3 層：路線渲染層 */}
          <LinesLayer
            lines={lines}
            paths={paths}
            settings={settings}
            selectedPathIds={selection.pathIds}
            onPathPointerDown={handlePathPointerDown}
          />

          {/* 第 4 層：車站與合併站層（階段 4~5 實作） */}
          <g id="layer-stations" />

          {/* 第 5 層：轉乘框外框層（階段 5 實作） */}
          <g id="layer-transfer-fg" />

          {/* 第 6 層：站名與徽章層（階段 6 實作） */}
          <g id="layer-labels" />

          {/* 第 7 層：編輯互動覆蓋層 */}
          <g id="layer-overlay">
            {/* 拉線工具即時預覽 */}
            {draftPreviewD && activeLine && (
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
            )}
            {draftPoints.map((pt, idx) => {
              const w = gridToWorld(pt);
              return (
                <circle
                  key={`draft-pt-${idx}`}
                  cx={w.x}
                  cy={w.y}
                  r={4.5 / viewport.zoom}
                  fill={idx === 0 ? '#0E62C6' : '#FFFFFF'}
                  stroke="#0E62C6"
                  strokeWidth={2 / viewport.zoom}
                  pointerEvents="none"
                />
              );
            })}

            {/* 橡皮擦懸停線段紅色預覽 */}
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

            {/* 選取路徑之目前作用中線段高亮 */}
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

            {/* 選取路徑之局部修改控點（頂點拖曳＋雙擊刪除，中點拖曳插入新彎角） */}
            {selectedPath && (
              <g id="selected-path-handles">
                {/* 中點插入把手 */}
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

                {/* 頂點拖曳把手 */}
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

            {/* 即時網格吸附準心與純線路道岔感應環 */}
            {cursorWorld && !isPanning && !spacePressed && (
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
                {showCellGuide && (
                  <rect
                    x={-GRID_UNIT / 2}
                    y={-GRID_UNIT / 2}
                    width={GRID_UNIT}
                    height={GRID_UNIT}
                    rx={activeTool === 'station' ? GRID_UNIT / 2 : 4}
                    fill={
                      activeTool === 'station'
                        ? 'rgba(255, 255, 255, 0.72)'
                        : 'rgba(14, 116, 204, 0.08)'
                    }
                    stroke={
                      effectiveSnapStep === 0.5
                        ? '#D97706'
                        : activeLine?.color ?? '#0070BD'
                    }
                    strokeWidth={1.5 / viewport.zoom}
                    strokeDasharray={`${4 / viewport.zoom} ${3 / viewport.zoom}`}
                  />
                )}
                <circle
                  r={3.5 / viewport.zoom}
                  fill={effectiveSnapStep === 0.5 ? '#D97706' : '#0E62C6'}
                  stroke="#FFFFFF"
                  strokeWidth={1.4 / viewport.zoom}
                />
              </g>
            )}
          </g>
        </g>
      </svg>

      {/* 左上角精簡 HUD：顯示目前工具、拉線快捷提示或道岔感應 */}
      <div className="canvas-floating-pill" aria-live="polite">
        <span
          className="pill-dot"
          style={{ backgroundColor: activeLine?.color ?? '#0070BD' }}
        />
        <span className="pill-strong">{TOOL_LABELS[activeTool]}</span>
        {activeTool === 'draw-line' && draftPoints.length > 0 ? (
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
