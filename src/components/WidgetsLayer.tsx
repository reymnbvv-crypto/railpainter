import React, { useMemo } from 'react';
import type {
  LegendLineWidthMode,
  MapWidgetKey,
  ProjectData,
  RailLine,
} from '../types/map';
import { getCanvasPalette, GRID_UNIT, type CanvasPalette } from '../utils/grid';
import { getContrastTextColor } from '../utils/groupGeometry';
import {
  computeLegendLayout,
  computeNorthArrowLayout,
  computeTitleBlockLayout,
  type SymbolKeyItemLayout,
} from '../utils/widgetGeometry';

const FONT_SANS =
  "'Noto Sans TC', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const FONT_MONO = "'JetBrains Mono', 'Inter', monospace";

interface WidgetsLayerProps {
  project: ProjectData;
  selectedWidgetKey: MapWidgetKey | null;
  interactive: boolean;
  isEraserTool: boolean;
  hoveredEraseWidgetKey: MapWidgetKey | null;
  onWidgetPointerDown?: (
    widgetKey: MapWidgetKey,
    e: React.PointerEvent<SVGGElement>
  ) => void;
  onWidgetHover?: (widgetKey: MapWidgetKey | null) => void;
}

/** 渲染圖例內單一路線之真實向量線型預覽（支援純色／雙色鐵路／空心雙線／虛線與等寬／比例線寬） */
const LegendLineSample: React.FC<{
  line: RailLine;
  x: number;
  cy: number;
  width: number;
  lineWidthMode: LegendLineWidthMode;
  hollowCoreColor: string;
}> = ({ line, x, cy, width, lineWidthMode, hollowCoreColor }) => {
  const strokeW =
    lineWidthMode === 'proportional' ? Math.max(4.5, line.width * 11) : 7;
  const x1 = x + strokeW * 0.45;
  const x2 = x + width - strokeW * 0.45;

  if (line.style === 'striped') {
    const innerW = Math.max(2.6, strokeW * 0.72);
    return (
      <g>
        <line
          x1={x + 1.5}
          y1={cy}
          x2={x + width - 1.5}
          y2={cy}
          stroke={line.outlineColor}
          strokeWidth={strokeW}
          strokeLinecap="butt"
        />
        <line
          x1={x + 2.5}
          y1={cy}
          x2={x + width - 2.5}
          y2={cy}
          stroke={line.secondaryColor}
          strokeWidth={innerW}
          strokeLinecap="butt"
        />
        <line
          x1={x + 2.5}
          y1={cy}
          x2={x + width - 2.5}
          y2={cy}
          stroke={line.color}
          strokeWidth={innerW}
          strokeLinecap="butt"
          strokeDasharray="6.5 6.5"
        />
      </g>
    );
  }

  if (line.style === 'hollow') {
    const coreW = Math.max(2, strokeW * 0.46);
    return (
      <g>
        <line
          x1={x1}
          y1={cy}
          x2={x2}
          y2={cy}
          stroke={line.color}
          strokeWidth={strokeW}
          strokeLinecap="round"
        />
        <line
          x1={x1}
          y1={cy}
          x2={x2}
          y2={cy}
          stroke={hollowCoreColor}
          strokeWidth={coreW}
          strokeLinecap="round"
        />
      </g>
    );
  }

  if (line.style === 'dashed') {
    return (
      <line
        x1={x + 2}
        y1={cy}
        x2={x + width - 2}
        y2={cy}
        stroke={line.color}
        strokeWidth={Math.min(strokeW, 7.5)}
        strokeLinecap="round"
        strokeDasharray="6 5"
      />
    );
  }

  return (
    <line
      x1={x1}
      y1={cy}
      x2={x2}
      y2={cy}
      stroke={line.color}
      strokeWidth={strokeW}
      strokeLinecap="round"
    />
  );
};

/** 渲染符號說明區（Symbol Key）之微型純向量圖示 */
const SymbolKeyIcon: React.FC<{
  kind: SymbolKeyItemLayout['id'];
  cx: number;
  cy: number;
  palette: CanvasPalette;
}> = ({ kind, cx, cy, palette }) => {
  const fill = palette.stationNeutralFill;
  const stroke = palette.stationNeutralStroke;
  const subStroke = palette.widgetMutedText;

  if (kind === 'normal') {
    return (
      <circle
        cx={cx}
        cy={cy}
        r={5}
        fill={fill}
        stroke={stroke}
        strokeWidth={2}
      />
    );
  }
  if (kind === 'interchange') {
    return (
      <g>
        <circle
          cx={cx}
          cy={cy}
          r={6.4}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.8}
        />
        <circle
          cx={cx}
          cy={cy}
          r={3.2}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.3}
        />
      </g>
    );
  }
  if (kind === 'group') {
    return (
      <rect
        x={cx - 8.5}
        y={cy - 4.8}
        width={17}
        height={9.6}
        rx={4.8}
        fill={fill}
        stroke={stroke}
        strokeWidth={1.8}
      />
    );
  }
  if (kind === 'transfer') {
    return (
      <g>
        <rect
          x={cx - 8.5}
          y={cy - 5.2}
          width={17}
          height={10.4}
          rx={3.2}
          fill="none"
          stroke={subStroke}
          strokeWidth={1.3}
          strokeDasharray="2.8 2"
        />
        <circle cx={cx - 3.6} cy={cy} r={2.3} fill={fill} stroke={stroke} strokeWidth={1.2} />
        <circle cx={cx + 3.6} cy={cy} r={2.3} fill={fill} stroke={stroke} strokeWidth={1.2} />
      </g>
    );
  }
  // crossing（立體交叉上下跨越圖示）
  return (
    <g>
      <line
        x1={cx - 8}
        y1={cy}
        x2={cx - 3.4}
        y2={cy}
        stroke={subStroke}
        strokeWidth={2.2}
        strokeLinecap="round"
      />
      <line
        x1={cx + 3.4}
        y1={cy}
        x2={cx + 8}
        y2={cy}
        stroke={subStroke}
        strokeWidth={2.2}
        strokeLinecap="round"
      />
      <line
        x1={cx}
        y1={cy - 6.5}
        x2={cx}
        y2={cy + 6.5}
        stroke={stroke}
        strokeWidth={2.6}
        strokeLinecap="round"
      />
    </g>
  );
};

/**
 * 第 7 層（最上正式內容層）：世界座標版面元件層
 * - 包含可開關之自動圖例（Legend）、線網標題框（Title Block）與指北針（North Arrow）
 * - 純向量 SVG 渲染（無 foreignObject、無 CSS filter），100% 無損支援 .SVG 與 1x～4x .PNG 匯出
 */
export const WidgetsLayer: React.FC<WidgetsLayerProps> = ({
  project,
  selectedWidgetKey,
  interactive,
  isEraserTool,
  hoveredEraseWidgetKey,
  onWidgetPointerDown,
  onWidgetHover,
}) => {
  const { mapWidgets, settings } = project;
  const { legend, titleBlock, northArrow } = mapWidgets;
  const palette = useMemo(
    () => getCanvasPalette(settings.backgroundColor),
    [settings.backgroundColor]
  );

  const legendLayout = useMemo(
    () => (legend.visible ? computeLegendLayout(project, legend) : null),
    [project, legend]
  );

  const titleLayout = useMemo(
    () => (titleBlock.visible ? computeTitleBlockLayout(titleBlock) : null),
    [titleBlock]
  );

  const northLayout = useMemo(
    () => (northArrow.visible ? computeNorthArrowLayout(northArrow) : null),
    [northArrow]
  );

  const makeHandlers = (key: MapWidgetKey) =>
    interactive
      ? {
          style: {
            cursor: isEraserTool ? 'pointer' : 'move',
          } as React.CSSProperties,
          onPointerDown: onWidgetPointerDown
            ? (e: React.PointerEvent<SVGGElement>) => onWidgetPointerDown(key, e)
            : undefined,
          onPointerEnter: onWidgetHover ? () => onWidgetHover(key) : undefined,
          onPointerLeave: onWidgetHover ? () => onWidgetHover(null) : undefined,
        }
      : { pointerEvents: 'none' as const };

  return (
    <g
      id="layer-widgets"
      style={{ pointerEvents: interactive ? 'auto' : 'none' }}
    >
      {/* 1. 自動圖例（Legend） */}
      {legend.visible && legendLayout && (() => {
        const wx = legend.x * GRID_UNIT;
        const wy = legend.y * GRID_UNIT;
        const scale = Math.min(1.5, Math.max(0.75, legend.scale));
        const { baseWidth, baseHeight, padX, padY, headerHeight, swatchWidth, rowHeight } =
          legendLayout;
        const isSelected = selectedWidgetKey === 'legend';
        const isEraseHovered = isEraserTool && hoveredEraseWidgetKey === 'legend';
        const isMinimal = legend.cardStyle === 'minimal';
        const isAccent = legend.cardStyle === 'accent';
        const hasTitle = Boolean(legend.title.trim());
        const hasSubTitle = Boolean(legend.subTitle.trim());

        return (
          <g
            key="widget-legend"
            data-widget-key="legend"
            transform={`translate(${wx}, ${wy}) scale(${scale})`}
            {...makeHandlers('legend')}
          >
            {/* 背景卡片 */}
            {!isMinimal ? (
              <>
                <rect
                  x={2}
                  y={3}
                  width={baseWidth}
                  height={baseHeight}
                  rx={10}
                  fill={palette.widgetCardShadow}
                />
                <rect
                  x={0}
                  y={0}
                  width={baseWidth}
                  height={baseHeight}
                  rx={10}
                  fill={palette.widgetCardBg}
                  stroke={palette.widgetCardBorder}
                  strokeWidth={1.2}
                />
                {isAccent && headerHeight > 0 && (
                  <path
                    d={`M 0 10 A 10 10 0 0 1 10 0 L ${baseWidth - 10} 0 A 10 10 0 0 1 ${baseWidth} 10 L ${baseWidth} ${headerHeight} L 0 ${headerHeight} Z`}
                    fill={palette.widgetAccentHeaderBg}
                  />
                )}
              </>
            ) : (
              <>
                {/* 透明點擊區域，方便極簡風格下依然可直接拖曳 */}
                <rect
                  x={0}
                  y={0}
                  width={baseWidth}
                  height={baseHeight}
                  rx={6}
                  fill="rgba(255, 255, 255, 0.01)"
                />
                <line
                  x1={padX}
                  y1={2}
                  x2={baseWidth - padX}
                  y2={2}
                  stroke={palette.widgetTitleText}
                  strokeWidth={2}
                />
              </>
            )}

            {/* 標題區 */}
            {(hasTitle || hasSubTitle) && (
              <g>
                {hasTitle && (
                  <text
                    x={padX}
                    y={isAccent ? (hasSubTitle ? 21 : 22) : padY + 13}
                    fontFamily={FONT_SANS}
                    fontSize={13.5}
                    fontWeight={700}
                    fill={
                      isAccent
                        ? palette.widgetAccentHeaderText
                        : palette.widgetTitleText
                    }
                    paintOrder={isMinimal ? 'stroke fill' : undefined}
                    stroke={isMinimal ? settings.backgroundColor : undefined}
                    strokeWidth={isMinimal ? 3 : undefined}
                  >
                    {legend.title.trim()}
                  </text>
                )}
                {hasSubTitle && (
                  <text
                    x={padX}
                    y={
                      isAccent
                        ? hasTitle
                          ? 35
                          : 21
                        : padY + (hasTitle ? 27 : 12)
                    }
                    fontFamily={FONT_MONO}
                    fontSize={9}
                    fontWeight={600}
                    letterSpacing={1.1}
                    fill={
                      isAccent
                        ? palette.widgetAccentHeaderSub
                        : palette.widgetMutedText
                    }
                  >
                    {legend.subTitle.trim()}
                  </text>
                )}
                {!isAccent && (
                  <line
                    x1={padX}
                    y1={padY + headerHeight + 3}
                    x2={baseWidth - padX}
                    y2={padY + headerHeight + 3}
                    stroke={palette.widgetDivider}
                    strokeWidth={1}
                  />
                )}
              </g>
            )}

            {/* 路線條目清單 */}
            {legendLayout.items.map((item) => {
              const cy = item.y + rowHeight / 2;
              const badgeX = item.x + swatchWidth + 10;
              const textX =
                item.badgeW > 0 ? badgeX + item.badgeW + 6 : badgeX;
              const nameY = item.subText ? cy - 2 : cy + 4;
              return (
                <g key={`lg-line-${item.line.id}`}>
                  <LegendLineSample
                    line={item.line}
                    x={item.x}
                    cy={cy}
                    width={swatchWidth}
                    lineWidthMode={legend.lineWidthMode}
                    hollowCoreColor={
                      isMinimal
                        ? palette.hollowInnerFill
                        : palette.widgetCardBgOpaque
                    }
                  />
                  {item.badgeW > 0 && (
                    <g>
                      <rect
                        x={badgeX}
                        y={cy - 8.5}
                        width={item.badgeW}
                        height={17}
                        rx={4.5}
                        fill={item.line.color}
                      />
                      <text
                        x={badgeX + item.badgeW / 2}
                        y={cy + 3.2}
                        textAnchor="middle"
                        fontFamily={FONT_MONO}
                        fontSize={9}
                        fontWeight={700}
                        fill={getContrastTextColor(item.line.color)}
                      >
                        {item.badgeText}
                      </text>
                    </g>
                  )}
                  <text
                    x={textX}
                    y={nameY}
                    fontFamily={FONT_SANS}
                    fontSize={12}
                    fontWeight={600}
                    fill={palette.widgetTitleText}
                    paintOrder={isMinimal ? 'stroke fill' : undefined}
                    stroke={isMinimal ? settings.backgroundColor : undefined}
                    strokeWidth={isMinimal ? 3 : undefined}
                  >
                    {item.line.name}
                  </text>
                  {item.subText && (
                    <text
                      x={textX}
                      y={cy + 11}
                      fontFamily={FONT_SANS}
                      fontSize={9.5}
                      fontWeight={500}
                      fill={palette.widgetMutedText}
                      paintOrder={isMinimal ? 'stroke fill' : undefined}
                      stroke={isMinimal ? settings.backgroundColor : undefined}
                      strokeWidth={isMinimal ? 2.5 : undefined}
                    >
                      {item.subText}
                    </text>
                  )}
                </g>
              );
            })}

            {legendLayout.items.length === 0 && (
              <text
                x={padX}
                y={legendLayout.itemsStartY + 14}
                fontFamily={FONT_SANS}
                fontSize={11}
                fill={palette.widgetMutedText}
              >
                尚無可見路線
              </text>
            )}

            {/* 符號說明區（Symbol Key） */}
            {legend.showSymbolKey && legendLayout.symbolDividerY !== null && (
              <g>
                <line
                  x1={padX}
                  y1={legendLayout.symbolDividerY}
                  x2={baseWidth - padX}
                  y2={legendLayout.symbolDividerY}
                  stroke={palette.widgetDivider}
                  strokeWidth={1}
                />
                {legendLayout.symbolItems.map((sym) => (
                  <g key={`lg-sym-${sym.id}`}>
                    <SymbolKeyIcon
                      kind={sym.id}
                      cx={sym.x + 10}
                      cy={sym.y + 6}
                      palette={palette}
                    />
                    <text
                      x={sym.x + 24}
                      y={sym.y + 9.5}
                      fontFamily={FONT_SANS}
                      fontSize={10.5}
                      fontWeight={500}
                      fill={palette.widgetSecondaryText}
                      paintOrder={isMinimal ? 'stroke fill' : undefined}
                      stroke={isMinimal ? settings.backgroundColor : undefined}
                      strokeWidth={isMinimal ? 2.5 : undefined}
                    >
                      {sym.label}
                    </text>
                  </g>
                ))}
              </g>
            )}

            {/* 選取與橡皮擦互動框（匯出時自動排除） */}
            {isSelected && (
              <rect
                data-export-exclude="true"
                x={-3}
                y={-3}
                width={baseWidth + 6}
                height={baseHeight + 6}
                rx={12}
                fill="none"
                stroke={palette.selectionStroke}
                strokeWidth={2 / scale}
                strokeDasharray="6 4"
                pointerEvents="none"
              />
            )}
            {isEraseHovered && (
              <rect
                data-export-exclude="true"
                x={-2}
                y={-2}
                width={baseWidth + 4}
                height={baseHeight + 4}
                rx={11}
                fill="rgba(225, 29, 72, 0.16)"
                stroke="#E11D48"
                strokeWidth={2.2 / scale}
                pointerEvents="none"
              />
            )}
          </g>
        );
      })()}

      {/* 2. 線網標題框（Title Block） */}
      {titleBlock.visible && titleLayout && (() => {
        const wx = titleBlock.x * GRID_UNIT;
        const wy = titleBlock.y * GRID_UNIT;
        const scale = Math.min(1.6, Math.max(0.75, titleBlock.scale));
        const { baseWidth, baseHeight, padX, titleY, subtitleY, metaY } =
          titleLayout;
        const isSelected = selectedWidgetKey === 'titleBlock';
        const isEraseHovered =
          isEraserTool && hoveredEraseWidgetKey === 'titleBlock';
        const isMinimal = titleBlock.cardStyle === 'minimal';
        const isAccent = titleBlock.cardStyle === 'accent';
        const textX = isAccent ? padX : padX + 10;
        const accentTextColor = getContrastTextColor(titleBlock.accentColor);
        const accentMutedColor =
          accentTextColor === '#FFFFFF'
            ? 'rgba(255, 255, 255, 0.82)'
            : 'rgba(15, 23, 42, 0.72)';

        return (
          <g
            key="widget-titleBlock"
            data-widget-key="titleBlock"
            transform={`translate(${wx}, ${wy}) scale(${scale})`}
            {...makeHandlers('titleBlock')}
          >
            {isAccent ? (
              <>
                <rect
                  x={2}
                  y={3}
                  width={baseWidth}
                  height={baseHeight}
                  rx={10}
                  fill={palette.widgetCardShadow}
                />
                <rect
                  x={0}
                  y={0}
                  width={baseWidth}
                  height={baseHeight}
                  rx={10}
                  fill={titleBlock.accentColor}
                />
              </>
            ) : !isMinimal ? (
              <>
                <rect
                  x={2}
                  y={3}
                  width={baseWidth}
                  height={baseHeight}
                  rx={10}
                  fill={palette.widgetCardShadow}
                />
                <rect
                  x={0}
                  y={0}
                  width={baseWidth}
                  height={baseHeight}
                  rx={10}
                  fill={palette.widgetCardBg}
                  stroke={palette.widgetCardBorder}
                  strokeWidth={1.2}
                />
                <rect
                  x={padX - 4}
                  y={12}
                  width={4.5}
                  height={baseHeight - 24}
                  rx={2.25}
                  fill={titleBlock.accentColor}
                />
              </>
            ) : (
              <>
                <rect
                  x={0}
                  y={0}
                  width={baseWidth}
                  height={baseHeight}
                  rx={6}
                  fill="rgba(255, 255, 255, 0.01)"
                />
                <rect
                  x={padX - 4}
                  y={8}
                  width={4.5}
                  height={baseHeight - 16}
                  rx={2.25}
                  fill={titleBlock.accentColor}
                />
              </>
            )}

            <text
              x={textX}
              y={titleY}
              fontFamily={FONT_SANS}
              fontSize={20}
              fontWeight={800}
              letterSpacing={0.4}
              fill={isAccent ? accentTextColor : palette.widgetTitleText}
              paintOrder={isMinimal ? 'stroke fill' : undefined}
              stroke={isMinimal ? settings.backgroundColor : undefined}
              strokeWidth={isMinimal ? 4 : undefined}
            >
              {titleBlock.title.trim() || '軌道交通路網圖'}
            </text>

            {subtitleY !== null && titleBlock.subtitle.trim() && (
              <text
                x={textX}
                y={subtitleY}
                fontFamily={FONT_SANS}
                fontSize={11.5}
                fontWeight={600}
                letterSpacing={0.5}
                fill={isAccent ? accentMutedColor : palette.widgetSecondaryText}
                paintOrder={isMinimal ? 'stroke fill' : undefined}
                stroke={isMinimal ? settings.backgroundColor : undefined}
                strokeWidth={isMinimal ? 3 : undefined}
              >
                {titleBlock.subtitle.trim()}
              </text>
            )}

            {metaY !== null && titleBlock.metaNote.trim() && (
              <text
                x={textX}
                y={metaY}
                fontFamily={FONT_MONO}
                fontSize={9.5}
                fontWeight={500}
                fill={isAccent ? accentMutedColor : palette.widgetMutedText}
                paintOrder={isMinimal ? 'stroke fill' : undefined}
                stroke={isMinimal ? settings.backgroundColor : undefined}
                strokeWidth={isMinimal ? 2.5 : undefined}
              >
                {titleBlock.metaNote.trim()}
              </text>
            )}

            {isSelected && (
              <rect
                data-export-exclude="true"
                x={-3}
                y={-3}
                width={baseWidth + 6}
                height={baseHeight + 6}
                rx={12}
                fill="none"
                stroke={palette.selectionStroke}
                strokeWidth={2 / scale}
                strokeDasharray="6 4"
                pointerEvents="none"
              />
            )}
            {isEraseHovered && (
              <rect
                data-export-exclude="true"
                x={-2}
                y={-2}
                width={baseWidth + 4}
                height={baseHeight + 4}
                rx={11}
                fill="rgba(225, 29, 72, 0.16)"
                stroke="#E11D48"
                strokeWidth={2.2 / scale}
                pointerEvents="none"
              />
            )}
          </g>
        );
      })()}

      {/* 3. 指北針（North Arrow） */}
      {northArrow.visible && northLayout && (() => {
        const wx = northArrow.x * GRID_UNIT;
        const wy = northArrow.y * GRID_UNIT;
        const scale = Math.min(1.6, Math.max(0.7, northArrow.scale));
        const size = northLayout.baseSize;
        const cx = size / 2;
        const cy = size / 2;
        const isSelected = selectedWidgetKey === 'northArrow';
        const isEraseHovered =
          isEraserTool && hoveredEraseWidgetKey === 'northArrow';

        return (
          <g
            key="widget-northArrow"
            data-widget-key="northArrow"
            transform={`translate(${wx}, ${wy}) scale(${scale})`}
            {...makeHandlers('northArrow')}
          >
            {northArrow.showCard ? (
              <>
                <rect
                  x={2}
                  y={3}
                  width={size}
                  height={size}
                  rx={12}
                  fill={palette.widgetCardShadow}
                />
                <rect
                  x={0}
                  y={0}
                  width={size}
                  height={size}
                  rx={12}
                  fill={palette.widgetCardBg}
                  stroke={palette.widgetCardBorder}
                  strokeWidth={1.2}
                />
              </>
            ) : (
              <rect
                x={0}
                y={0}
                width={size}
                height={size}
                rx={size / 2}
                fill="rgba(255, 255, 255, 0.01)"
              />
            )}

            <g transform={`rotate(${northArrow.rotation} ${cx} ${cy})`}>
              {northArrow.style === 'classic' && (
                <g>
                  <circle
                    cx={cx}
                    cy={cy + 3}
                    r={18}
                    fill="none"
                    stroke={palette.compassRing}
                    strokeWidth={1.2}
                  />
                  {/* 北向尖針（左實右空經典地鐵指北針） */}
                  <polygon
                    points={`${cx},${cy - 13} ${cx - 7.5},${cy + 14} ${cx},${cy + 8.5}`}
                    fill={palette.compassPrimaryFill}
                    stroke={palette.compassPrimaryFill}
                    strokeWidth={1.2}
                    strokeLinejoin="round"
                  />
                  <polygon
                    points={`${cx},${cy - 13} ${cx + 7.5},${cy + 14} ${cx},${cy + 8.5}`}
                    fill={palette.stationNeutralFill}
                    stroke={palette.compassPrimaryFill}
                    strokeWidth={1.2}
                    strokeLinejoin="round"
                  />
                  <text
                    x={cx}
                    y={cy - 17}
                    textAnchor="middle"
                    fontFamily={FONT_MONO}
                    fontSize={10.5}
                    fontWeight={800}
                    fill={palette.compassPrimaryFill}
                  >
                    N
                  </text>
                </g>
              )}

              {northArrow.style === 'minimal' && (
                <g>
                  <line
                    x1={cx}
                    y1={cy + 16}
                    x2={cx}
                    y2={cy - 9}
                    stroke={palette.compassPrimaryFill}
                    strokeWidth={2.4}
                    strokeLinecap="round"
                  />
                  <polyline
                    points={`${cx - 8},${cy - 1} ${cx},${cy - 10} ${cx + 8},${cy - 1}`}
                    fill="none"
                    stroke={palette.compassPrimaryFill}
                    strokeWidth={2.4}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <text
                    x={cx}
                    y={cy - 15}
                    textAnchor="middle"
                    fontFamily={FONT_MONO}
                    fontSize={11}
                    fontWeight={800}
                    fill={palette.compassPrimaryFill}
                  >
                    N
                  </text>
                </g>
              )}

              {northArrow.style === 'compass' && (
                <g>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={18}
                    fill="none"
                    stroke={palette.widgetMutedText}
                    strokeWidth={1.2}
                  />
                  {/* 東西南副針 */}
                  <polygon
                    points={`${cx},${cy + 16} ${cx - 3.6},${cy} ${cx + 3.6},${cy}`}
                    fill={palette.compassSecondaryFill}
                    stroke={palette.compassSecondaryStroke}
                    strokeWidth={0.9}
                  />
                  <polygon
                    points={`${cx - 16},${cy} ${cx},${cy - 3.6} ${cx},${cy + 3.6}`}
                    fill={palette.compassTertiaryFill}
                    stroke={palette.compassSecondaryStroke}
                    strokeWidth={0.9}
                  />
                  <polygon
                    points={`${cx + 16},${cy} ${cx},${cy - 3.6} ${cx},${cy + 3.6}`}
                    fill={palette.compassTertiaryFill}
                    stroke={palette.compassSecondaryStroke}
                    strokeWidth={0.9}
                  />
                  {/* 北向主針 */}
                  <polygon
                    points={`${cx},${cy - 16} ${cx - 4.2},${cy} ${cx + 4.2},${cy}`}
                    fill={palette.compassPrimaryFill}
                    stroke={palette.compassPrimaryFill}
                    strokeWidth={1}
                  />
                  <circle
                    cx={cx}
                    cy={cy}
                    r={2.2}
                    fill={palette.stationNeutralFill}
                    stroke={palette.compassPrimaryFill}
                    strokeWidth={1}
                  />
                  <text
                    x={cx}
                    y={cy - 19.5}
                    textAnchor="middle"
                    fontFamily={FONT_MONO}
                    fontSize={9.5}
                    fontWeight={800}
                    fill={palette.compassPrimaryFill}
                  >
                    N
                  </text>
                </g>
              )}
            </g>

            {isSelected && (
              <rect
                data-export-exclude="true"
                x={-3}
                y={-3}
                width={size + 6}
                height={size + 6}
                rx={14}
                fill="none"
                stroke={palette.selectionStroke}
                strokeWidth={2 / scale}
                strokeDasharray="6 4"
                pointerEvents="none"
              />
            )}
            {isEraseHovered && (
              <rect
                data-export-exclude="true"
                x={-2}
                y={-2}
                width={size + 4}
                height={size + 4}
                rx={13}
                fill="rgba(225, 29, 72, 0.16)"
                stroke="#E11D48"
                strokeWidth={2.2 / scale}
                pointerEvents="none"
              />
            )}
          </g>
        );
      })()}
    </g>
  );
};
