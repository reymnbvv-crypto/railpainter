import React, { useMemo } from 'react';
import type {
  MapSettings,
  TextAnnotation,
  TextAnnotationLayer,
} from '../types/map';
import { computeAnnotationLocalBox } from '../utils/annotationGeometry';
import { getCanvasPalette, GRID_UNIT } from '../utils/grid';

const FONT_SANS =
  "'Noto Sans TC', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

/** 單一地理浮水印／自由文字純向量內容（亦供工具 A 放置即時幽靈預覽共用） */
export const AnnotationVectorGraphic: React.FC<{
  annotation: TextAnnotation;
  backgroundColor: string;
}> = ({ annotation, backgroundColor }) => {
  const box = useMemo(
    () => computeAnnotationLocalBox(annotation),
    [annotation]
  );
  const textAnchor =
    annotation.align === 'left'
      ? 'start'
      : annotation.align === 'right'
        ? 'end'
        : 'middle';
  const subSpacing = Math.min(annotation.letterSpacing * 0.45, 4);

  return (
    <g opacity={annotation.opacity}>
      {annotation.pillEnabled ? (
        <rect
          x={box.x}
          y={box.y}
          width={box.width}
          height={box.height}
          rx={Math.min(12, box.height / 2)}
          fill={annotation.pillColor}
        />
      ) : (
        /* 透明命中區，確保細字或寬字距浮水印在畫布上依然好點好拖 */
        <rect
          data-export-exclude="true"
          x={box.x}
          y={box.y}
          width={box.width}
          height={box.height}
          rx={4}
          fill="rgba(255, 255, 255, 0.001)"
        />
      )}

      {box.lines.map((line, i) => (
        <text
          key={`ann-line-${i}`}
          x={0}
          y={box.firstLineY + i * box.lineHeight}
          textAnchor={textAnchor}
          fontFamily={FONT_SANS}
          fontSize={annotation.fontSize}
          fontWeight={annotation.bold ? 700 : 500}
          fontStyle={annotation.italic ? 'italic' : 'normal'}
          letterSpacing={annotation.letterSpacing}
          fill={annotation.color}
          paintOrder={
            annotation.haloEnabled && !annotation.pillEnabled
              ? 'stroke fill'
              : undefined
          }
          stroke={
            annotation.haloEnabled && !annotation.pillEnabled
              ? backgroundColor
              : undefined
          }
          strokeWidth={
            annotation.haloEnabled && !annotation.pillEnabled ? 3.8 : undefined
          }
          strokeLinejoin="round"
        >
          {line || ' '}
        </text>
      ))}

      {box.subY !== null && annotation.subText.trim() && (
        <text
          x={0}
          y={box.subY}
          textAnchor={textAnchor}
          fontFamily={FONT_SANS}
          fontSize={box.subFontSize}
          fontWeight={600}
          fontStyle={annotation.italic ? 'italic' : 'normal'}
          letterSpacing={subSpacing}
          fill={annotation.color}
          opacity={annotation.pillEnabled ? 0.86 : 0.82}
          paintOrder={
            annotation.haloEnabled && !annotation.pillEnabled
              ? 'stroke fill'
              : undefined
          }
          stroke={
            annotation.haloEnabled && !annotation.pillEnabled
              ? backgroundColor
              : undefined
          }
          strokeWidth={
            annotation.haloEnabled && !annotation.pillEnabled ? 2.8 : undefined
          }
          strokeLinejoin="round"
        >
          {annotation.subText.trim()}
        </text>
      )}
    </g>
  );
};

interface AnnotationsLayerProps {
  layer: TextAnnotationLayer;
  annotations: Record<string, TextAnnotation>;
  settings: MapSettings;
  selectedAnnotationIds: string[];
  interactive: boolean;
  isEraserTool: boolean;
  hoveredEraseAnnotationId: string | null;
  onAnnotationPointerDown?: (
    annotationId: string,
    e: React.PointerEvent<SVGGElement>
  ) => void;
  onAnnotationHover?: (annotationId: string | null) => void;
}

/**
 * 雙層純向量地理浮水印與自由文字標註渲染層：
 * - layer="bg"（#layer-annotations-bg）：位於水域底圖之上、路線與車站之下（適合河川名、海域與行政區浮水印）
 * - layer="fg"（#layer-annotations-fg）：位於路線、車站與站名之上（適合地標說明與膠囊註解）
 * - 底層浮水印同步尊重 settings.lockBackdrop 防誤觸鎖定
 */
export const AnnotationsLayer: React.FC<AnnotationsLayerProps> = ({
  layer,
  annotations,
  settings,
  selectedAnnotationIds,
  interactive,
  isEraserTool,
  hoveredEraseAnnotationId,
  onAnnotationPointerDown,
  onAnnotationHover,
}) => {
  const selectedSet = useMemo(
    () => new Set(selectedAnnotationIds),
    [selectedAnnotationIds]
  );

  const items = useMemo(
    () =>
      Object.values(annotations).filter(
        (ann) => ann.visible && ann.layer === layer
      ),
    [annotations, layer]
  );

  const canInteract =
    interactive && !(layer === 'bg' && settings.lockBackdrop);

  return (
    <g
      id={layer === 'bg' ? 'layer-annotations-bg' : 'layer-annotations-fg'}
      style={{ pointerEvents: canInteract ? 'auto' : 'none' }}
    >
      {items.map((ann) => {
        const wx = ann.x * GRID_UNIT;
        const wy = ann.y * GRID_UNIT;
        const box = computeAnnotationLocalBox(ann);
        const isSelected = selectedSet.has(ann.id);
        const isEraseHovered =
          isEraserTool && hoveredEraseAnnotationId === ann.id;

        const handlers = canInteract
          ? {
              style: {
                cursor: isEraserTool ? 'pointer' : 'move',
              } as React.CSSProperties,
              onPointerDown: onAnnotationPointerDown
                ? (e: React.PointerEvent<SVGGElement>) =>
                    onAnnotationPointerDown(ann.id, e)
                : undefined,
              onPointerEnter: onAnnotationHover
                ? () => onAnnotationHover(ann.id)
                : undefined,
              onPointerLeave: onAnnotationHover
                ? () => onAnnotationHover(null)
                : undefined,
            }
          : { pointerEvents: 'none' as const };

        return (
          <g
            key={ann.id}
            data-annotation-id={ann.id}
            transform={`translate(${wx}, ${wy}) rotate(${ann.rotation})`}
            {...handlers}
          >
            <AnnotationVectorGraphic
              annotation={ann}
              backgroundColor={settings.backgroundColor}
            />

            {isSelected && (
              <rect
                data-export-exclude="true"
                x={box.x - 3}
                y={box.y - 3}
                width={box.width + 6}
                height={box.height + 6}
                rx={6}
                fill="none"
                stroke={getCanvasPalette(settings.backgroundColor).selectionStroke}
                strokeWidth={1.8}
                strokeDasharray="5 3"
                pointerEvents="none"
              />
            )}

            {isEraseHovered && (
              <rect
                data-export-exclude="true"
                x={box.x - 2}
                y={box.y - 2}
                width={box.width + 4}
                height={box.height + 4}
                rx={6}
                fill="rgba(225, 29, 72, 0.18)"
                stroke="#E11D48"
                strokeWidth={2}
                pointerEvents="none"
              />
            )}
          </g>
        );
      })}
    </g>
  );
};
