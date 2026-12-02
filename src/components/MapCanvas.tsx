import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, LocateFixed } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import {
  clientOffsetToGrid,
  GRID_UNIT,
  gridToWorld,
  snapPoint,
} from '../utils/grid';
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
  } = useEditorStore();

  const { viewport, activeTool, activeLineId, spacePressed, cursorGrid, selection } = state;
  const { settings, lines, paths } = state.project;
  const activeLine = lines[activeLineId];

  const [isPanning, setIsPanning] = useState(false);
  const panAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const hasCenteredRef = useRef(false);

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

  const updateCursorFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const el = canvasContainerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const rawGrid = clientOffsetToGrid(
        clientX - rect.left,
        clientY - rect.top,
        viewport
      );
      setCursorGrid(snapPoint(rawGrid, effectiveSnapStep));
    },
    [canvasContainerRef, viewport, effectiveSnapStep, setCursorGrid]
  );

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    // 中鍵、右鍵，或按住空白鍵＋左鍵皆啟動畫布平移
    const shouldPan =
      e.button === 1 || e.button === 2 || (e.button === 0 && spacePressed);
    if (shouldPan) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsPanning(true);
      panAnchorRef.current = { x: e.clientX, y: e.clientY };
      return;
    }

    // 選取模式下點到空白畫布時清除目前路徑選取
    if (
      e.button === 0 &&
      activeTool === 'select' &&
      (e.target === e.currentTarget ||
        (e.target instanceof Element && e.target.closest('#layer-grid')))
    ) {
      clearSelection();
    }
  };

  const handlePathClick = useCallback(
    (pathId: string, lineId: string, e: React.MouseEvent) => {
      if (activeTool !== 'select' || spacePressed) return;
      e.stopPropagation();
      setActiveLineId(lineId);
      setSelection({
        pathIds: [pathId],
        stationIds: [],
        groupIds: [],
        transferFrameIds: [],
      });
    },
    [activeTool, spacePressed, setActiveLineId, setSelection]
  );

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isPanning && panAnchorRef.current) {
      const dx = e.clientX - panAnchorRef.current.x;
      const dy = e.clientY - panAnchorRef.current.y;
      panAnchorRef.current = { x: e.clientX, y: e.clientY };
      panBy(dx, dy);
      return;
    }
    updateCursorFromClient(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isPanning) {
      setIsPanning(false);
      panAnchorRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handlePointerLeave = () => {
    if (!isPanning) {
      setCursorGrid(null);
    }
  };

  // 計算 SVG Pattern 網格（跟隨 viewport 平移縮放，效能恆定且無限延伸）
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

          {/* 半格（0.5）輔助點 Pattern（啟用 0.5 吸附或按住 Alt 時浮現） */}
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
            <circle
              cx={minorStepPx / 2}
              cy="0"
              r="1"
              fill="rgba(217, 119, 6, 0.34)"
            />
            <circle
              cx={minorStepPx / 2}
              cy={minorStepPx}
              r="1"
              fill="rgba(217, 119, 6, 0.34)"
            />
            <circle
              cx="0"
              cy={minorStepPx / 2}
              r="1"
              fill="rgba(217, 119, 6, 0.34)"
            />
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

        {/* 世界座標變換容器（所有軌道圖向量元素皆位於此層內） */}
        <g
          id="world-root"
          transform={`translate(${viewport.offsetX}, ${viewport.offsetY}) scale(${viewport.zoom})`}
        >
          {/* 邏輯原點 (0, 0) 精準十字參考標記（隨網格參考線一併開關） */}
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

          {/* 第 3 層：路線渲染層（同路線分層合繪＋8 方位圓角＋純線路道岔） */}
          <LinesLayer
            lines={lines}
            paths={paths}
            settings={settings}
            selectedPathIds={selection.pathIds}
            onPathClick={handlePathClick}
          />

          {/* 第 4 層：車站與合併站層（階段 4~5 實作） */}
          <g id="layer-stations" />

          {/* 第 5 層：轉乘框外框層（階段 5 實作） */}
          <g id="layer-transfer-fg" />

          {/* 第 6 層：站名與徽章層（階段 6 實作） */}
          <g id="layer-labels" />

          {/* 第 7 層：編輯互動覆蓋層（即時吸附準心與預覽） */}
          <g id="layer-overlay" pointerEvents="none">
            {cursorWorld && !isPanning && !spacePressed && (
              <g transform={`translate(${cursorWorld.x}, ${cursorWorld.y})`}>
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

      {/* 左上角精簡 HUD：顯示目前工具與作用中路線 */}
      <div className="canvas-floating-pill" aria-live="polite">
        <span
          className="pill-dot"
          style={{ backgroundColor: activeLine?.color ?? '#0070BD' }}
        />
        <span className="pill-strong">{TOOL_LABELS[activeTool]}</span>
        {activeLine && (
          <>
            <span>·</span>
            <span>
              {activeLine.name}（{activeLine.width} 格）
            </span>
          </>
        )}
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
