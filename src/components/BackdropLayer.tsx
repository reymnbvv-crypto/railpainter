import React, { useMemo } from 'react';
import type { BackdropShape, MapSettings } from '../types/map';
import { GRID_UNIT } from '../utils/grid';
import { compileSimpleRoundedD } from '../utils/pathGeometry';

interface BackdropLayerProps {
  shapes: Record<string, BackdropShape>;
  settings: MapSettings;
  selectedBackdropIds: string[];
  interactive: boolean;
  isEraserTool: boolean;
  hoveredEraseBackdropId: string | null;
  onBackdropPointerDown?: (
    shapeId: string,
    e: React.PointerEvent<SVGPathElement>
  ) => void;
  onBackdropHover?: (shapeId: string | null) => void;
}

/**
 * 第 1.5 層：8 方位水域、河流、海岸線與地理區塊底圖層（位於所有路線與轉乘框之下）
 * - 純向量 SVG 渲染，無 <mask>，完整相容無損 .SVG 與 1x～4x .PNG 匯出
 * - 支援河流開放帶狀線與閉合圓角多邊形（含自動跟隨畫布底色之島嶼挖空模式）
 * - settings.lockBackdrop 開啟時 pointerEvents 全面穿透，徹底防止誤選／誤拖
 */
export const BackdropLayer: React.FC<BackdropLayerProps> = ({
  shapes,
  settings,
  selectedBackdropIds,
  interactive,
  isEraserTool,
  hoveredEraseBackdropId,
  onBackdropPointerDown,
  onBackdropHover,
}) => {
  const selectedSet = useMemo(
    () => new Set(selectedBackdropIds),
    [selectedBackdropIds]
  );

  const orderedShapes = useMemo(() => {
    return Object.values(shapes)
      .filter((s) => s.visible && s.points.length >= (s.kind === 'polygon' ? 3 : 2))
      .sort((a, b) => a.zIndex - b.zIndex)
      .map((shape) => ({
        shape,
        d: compileSimpleRoundedD(
          shape.points,
          shape.cornerRadius,
          shape.kind === 'polygon'
        ),
      }))
      .filter((item) => Boolean(item.d));
  }, [shapes]);

  const canInteract = interactive && !settings.lockBackdrop;

  return (
    <g
      id="layer-backdrop"
      style={{ pointerEvents: canInteract ? 'auto' : 'none' }}
    >
      {orderedShapes.map(({ shape, d }) => {
        const fill = shape.followCanvasBg
          ? settings.backgroundColor
          : shape.fillColor;
        const isSelected = selectedSet.has(shape.id);
        const isEraseHovered =
          isEraserTool && hoveredEraseBackdropId === shape.id;

        const pointerHandlers = canInteract
          ? {
              style: { cursor: isEraserTool ? 'pointer' : 'move' } as React.CSSProperties,
              onPointerDown: onBackdropPointerDown
                ? (e: React.PointerEvent<SVGPathElement>) =>
                    onBackdropPointerDown(shape.id, e)
                : undefined,
              onPointerEnter: onBackdropHover
                ? () => onBackdropHover(shape.id)
                : undefined,
              onPointerLeave: onBackdropHover
                ? () => onBackdropHover(null)
                : undefined,
            }
          : { pointerEvents: 'none' as const };

        if (shape.kind === 'river') {
          const strokePx = shape.width * GRID_UNIT;
          const borderOuterPx = strokePx + shape.borderWidth * 2;
          return (
            <g key={shape.id} data-backdrop-id={shape.id}>
              <g opacity={shape.opacity}>
                {shape.borderEnabled && shape.borderWidth > 0 && (
                  <path
                    d={d}
                    fill="none"
                    stroke={shape.borderColor}
                    strokeWidth={borderOuterPx}
                    strokeLinecap={shape.lineCap}
                    strokeLinejoin="round"
                    pointerEvents="none"
                  />
                )}
                <path
                  d={d}
                  fill="none"
                  stroke={fill}
                  strokeWidth={strokePx}
                  strokeLinecap={shape.lineCap}
                  strokeLinejoin="round"
                  {...pointerHandlers}
                />
              </g>

              {isSelected && (
                <path
                  data-export-exclude="true"
                  d={d}
                  fill="none"
                  stroke="#0E62C6"
                  strokeWidth={2.2}
                  strokeDasharray="6 4"
                  pointerEvents="none"
                />
              )}

              {isEraseHovered && (
                <path
                  data-export-exclude="true"
                  d={d}
                  fill="none"
                  stroke="#E11D48"
                  strokeWidth={strokePx + 4}
                  strokeLinecap={shape.lineCap}
                  strokeLinejoin="round"
                  opacity={0.38}
                  pointerEvents="none"
                />
              )}
            </g>
          );
        }

        // 封閉圓角地理多邊形（海域／湖泊／公園／特區／陸地島嶼）
        return (
          <g key={shape.id} data-backdrop-id={shape.id}>
            <g opacity={shape.opacity}>
              <path
                d={d}
                fill={fill}
                stroke={shape.borderEnabled ? shape.borderColor : 'none'}
                strokeWidth={shape.borderEnabled ? shape.borderWidth : 0}
                strokeLinejoin="round"
                {...pointerHandlers}
              />
            </g>

            {isSelected && (
              <path
                data-export-exclude="true"
                d={d}
                fill="none"
                stroke="#0E62C6"
                strokeWidth={2.2}
                strokeDasharray="6 4"
                pointerEvents="none"
              />
            )}

            {isEraseHovered && (
              <path
                data-export-exclude="true"
                d={d}
                fill="rgba(225, 29, 72, 0.24)"
                stroke="#E11D48"
                strokeWidth={2.6}
                pointerEvents="none"
              />
            )}
          </g>
        );
      })}
    </g>
  );
};
