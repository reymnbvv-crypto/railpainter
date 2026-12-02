import React from 'react';
import type {
  MapSettings,
  Station,
  StationGroup,
  TransferFrame,
} from '../types/map';
import { GRID_UNIT } from '../utils/grid';
import {
  buildMinimumSpanningTreeEdges,
  computeTransferFrameWorldBounds,
  getBoxAnchorLabelLayout,
  getTransferFrameTargetsData,
} from '../utils/groupGeometry';

interface TransferFramesLayerProps {
  /** 渲染圖層層級：bg（底色區，於路線之下）、connectors（啞鈴通道管／虛線連接，於路線之上車站之下）、fg（外框、選取高亮與共名標籤，於車站之上） */
  layer: 'bg' | 'connectors' | 'fg';
  transferFrames: Record<string, TransferFrame>;
  stations: Record<string, Station>;
  stationGroups: Record<string, StationGroup>;
  settings: MapSettings;
  selectedFrameIds: string[];
  isEraserTool?: boolean;
  hoveredEraseFrameId?: string | null;
  onFramePointerDown?: (
    frameId: string,
    e: React.PointerEvent<SVGGElement>
  ) => void;
  onFrameHover?: (frameId: string | null) => void;
}

export const TransferFramesLayer: React.FC<TransferFramesLayerProps> = ({
  layer,
  transferFrames,
  stations,
  stationGroups,
  settings,
  selectedFrameIds,
  isEraserTool = false,
  hoveredEraseFrameId,
  onFramePointerDown,
  onFrameHover,
}) => {
  const selectedSet = new Set(selectedFrameIds);
  const frameList = Object.values(transferFrames);

  const groupIdAttr =
    layer === 'bg'
      ? 'layer-transfer-bg'
      : layer === 'connectors'
        ? 'layer-transfer-connectors'
        : 'layer-transfer-fg';

  return (
    <g id={groupIdAttr}>
      {frameList.map((frame) => {
        const targets = getTransferFrameTargetsData(frame, stations, stationGroups);
        if (targets.length < 2) return null;

        const isSelected = selectedSet.has(frame.id);
        const isEraseHover = hoveredEraseFrameId === frame.id;
        const box = computeTransferFrameWorldBounds(frame, stations, stationGroups);
        if (!box) return null;

        const commonHandlers = {
          style: { cursor: isEraserTool ? 'crosshair' : 'pointer' } as React.CSSProperties,
          onPointerDown: onFramePointerDown
            ? (e: React.PointerEvent<SVGGElement>) =>
                onFramePointerDown(frame.id, e)
            : undefined,
          onPointerEnter: onFrameHover ? () => onFrameHover(frame.id) : undefined,
          onPointerLeave: onFrameHover ? () => onFrameHover(null) : undefined,
        };

        // 1) 底層（#layer-transfer-bg）：僅繪製 tinted-zone 半透明底色區域
        if (layer === 'bg') {
          if (frame.frameType !== 'tinted-zone') return null;
          return (
            <g
              key={`tf-bg-${frame.id}`}
              data-transfer-frame-id={frame.id}
              {...commonHandlers}
            >
              <rect
                x={box.minX}
                y={box.minY}
                width={box.width}
                height={box.height}
                rx={box.rx}
                fill={isEraseHover ? '#E11D48' : frame.fillColor}
                fillOpacity={isEraseHover ? 0.22 : 0.14}
              />
            </g>
          );
        }

        // 2) 中層（#layer-transfer-connectors）：繪製通道連接管與虛線連接（位於路線之上、車站之下）
        if (layer === 'connectors') {
          if (
            frame.frameType !== 'connector-tube' &&
            frame.frameType !== 'connector-dashed'
          ) {
            return null;
          }
          const centers = targets.map((t) => t.center);
          const edges = buildMinimumSpanningTreeEdges(centers);

          return (
            <g
              key={`tf-conn-${frame.id}`}
              data-transfer-frame-id={frame.id}
              {...commonHandlers}
            >
              {frame.frameType === 'connector-tube' ? (
                <>
                  {/* 啞鈴通道管：背景色細描邊 → 深色外管 → 白色內通道 */}
                  {edges.map(([i, j], idx) => {
                    const x1 = centers[i].x * GRID_UNIT;
                    const y1 = centers[i].y * GRID_UNIT;
                    const x2 = centers[j].x * GRID_UNIT;
                    const y2 = centers[j].y * GRID_UNIT;
                    return (
                      <g key={`tube-${idx}`}>
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke={settings.backgroundColor}
                          strokeWidth={17}
                          strokeLinecap="round"
                          opacity={0.78}
                        />
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke={isEraseHover ? '#E11D48' : frame.strokeColor}
                          strokeWidth={13.5}
                          strokeLinecap="round"
                        />
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke="#FFFFFF"
                          strokeWidth={7.5}
                          strokeLinecap="round"
                        />
                        {/* 寬命中熱區 */}
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke="transparent"
                          strokeWidth={20}
                          strokeLinecap="round"
                        />
                      </g>
                    );
                  })}
                </>
              ) : (
                <>
                  {/* 虛線轉乘連接線：背景色細描邊確保跨線清晰 ＋ 虛線主體 */}
                  {edges.map(([i, j], idx) => {
                    const x1 = centers[i].x * GRID_UNIT;
                    const y1 = centers[i].y * GRID_UNIT;
                    const x2 = centers[j].x * GRID_UNIT;
                    const y2 = centers[j].y * GRID_UNIT;
                    return (
                      <g key={`dash-${idx}`}>
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke={settings.backgroundColor}
                          strokeWidth={6.5}
                          strokeLinecap="round"
                          opacity={0.85}
                        />
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke={isEraseHover ? '#E11D48' : frame.strokeColor}
                          strokeWidth={3.2}
                          strokeDasharray="6 4.5"
                          strokeLinecap="round"
                        />
                        {/* 寬命中熱區 */}
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke="transparent"
                          strokeWidth={18}
                          strokeLinecap="round"
                        />
                      </g>
                    );
                  })}
                </>
              )}
            </g>
          );
        }

        // 3) 前層（#layer-transfer-fg）：外框線條、選取高亮與共名轉乘框站名預覽
        const isBoxStyle =
          frame.frameType === 'box-solid' ||
          frame.frameType === 'box-dashed' ||
          frame.frameType === 'tinted-zone';
        const isConnectorStyle =
          frame.frameType === 'connector-tube' ||
          frame.frameType === 'connector-dashed';

        const sharedLabelLayout =
          frame.sharedLabel && frame.label?.visible && frame.label.name
            ? getBoxAnchorLabelLayout(box, frame.label.anchor, 9)
            : null;

        const centers = isConnectorStyle ? targets.map((t) => t.center) : [];
        const edges = isConnectorStyle
          ? buildMinimumSpanningTreeEdges(centers)
          : [];

        return (
          <g key={`tf-fg-${frame.id}`} data-transfer-frame-id={frame.id}>
            {/* 框線類轉乘框（實線／虛線／底色區外淡框） */}
            {isBoxStyle && (
              <g {...commonHandlers}>
                {/* 選取或橡皮擦懸停外暈 */}
                {(isSelected || isEraseHover) && (
                  <rect
                    x={box.minX - 4}
                    y={box.minY - 4}
                    width={box.width + 8}
                    height={box.height + 8}
                    rx={box.rx + 3}
                    fill="none"
                    stroke={isEraseHover ? '#E11D48' : '#7C3AED'}
                    strokeWidth={2.2}
                    strokeDasharray={isEraseHover ? undefined : '5 3'}
                    pointerEvents="none"
                  />
                )}

                {/* 背景色底暈，確保外框跨線時邊緣清晰 */}
                {frame.frameType !== 'tinted-zone' && (
                  <rect
                    x={box.minX}
                    y={box.minY}
                    width={box.width}
                    height={box.height}
                    rx={box.rx}
                    fill="none"
                    stroke={settings.backgroundColor}
                    strokeWidth={4.8}
                    opacity={0.72}
                    pointerEvents="none"
                  />
                )}

                {/* 主邊框 */}
                <rect
                  x={box.minX}
                  y={box.minY}
                  width={box.width}
                  height={box.height}
                  rx={box.rx}
                  fill="none"
                  stroke={isEraseHover ? '#E11D48' : frame.strokeColor}
                  strokeWidth={
                    frame.frameType === 'tinted-zone'
                      ? 1.6
                      : frame.frameType === 'box-solid'
                        ? 2.4
                        : 2.2
                  }
                  strokeOpacity={frame.frameType === 'tinted-zone' ? 0.5 : 0.95}
                  strokeDasharray={
                    frame.frameType === 'box-dashed' ? '7 4.5' : undefined
                  }
                  pointerEvents="none"
                />

                {/* 僅限框線邊緣之透明寬命中區（絕不阻擋內部車站與線路點擊） */}
                <rect
                  x={box.minX}
                  y={box.minY}
                  width={box.width}
                  height={box.height}
                  rx={box.rx}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  style={{ pointerEvents: 'stroke' }}
                />
              </g>
            )}

            {/* 通道類轉乘框之選取與橡皮擦懸停高亮 */}
            {isConnectorStyle && (isSelected || isEraseHover) && (
              <g pointerEvents="none">
                {edges.map(([i, j], idx) => (
                  <line
                    key={`conn-hl-${idx}`}
                    x1={centers[i].x * GRID_UNIT}
                    y1={centers[i].y * GRID_UNIT}
                    x2={centers[j].x * GRID_UNIT}
                    y2={centers[j].y * GRID_UNIT}
                    stroke={isEraseHover ? '#E11D48' : '#7C3AED'}
                    strokeWidth={18}
                    strokeLinecap="round"
                    opacity={0.22}
                  />
                ))}
                <rect
                  x={box.minX}
                  y={box.minY}
                  width={box.width}
                  height={box.height}
                  rx={box.rx}
                  fill="none"
                  stroke={isEraseHover ? '#E11D48' : '#7C3AED'}
                  strokeWidth={1.8}
                  strokeDasharray="5 3"
                  opacity={0.85}
                />
              </g>
            )}

            {/* 共名模式統一站名暫時預覽（階段 6 移交 LabelsLayer） */}
            {sharedLabelLayout && frame.label && (
              <text
                x={sharedLabelLayout.x + frame.label.offsetX}
                y={sharedLabelLayout.y + frame.label.offsetY}
                textAnchor={sharedLabelLayout.textAnchor}
                dominantBaseline={sharedLabelLayout.baseline}
                fontSize={frame.label.fontSize}
                fontWeight={frame.label.bold ? 700 : 600}
                fontFamily="Noto Sans TC, Inter, sans-serif"
                fill="#0F172A"
                stroke={
                  frame.label.haloEnabled ? settings.backgroundColor : 'none'
                }
                strokeWidth={
                  frame.label.haloEnabled ? frame.label.haloWidth : 0
                }
                strokeLinejoin="round"
                style={{ paintOrder: 'stroke fill', pointerEvents: 'none' }}
              >
                {frame.label.name}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
};
