import React, { useMemo } from 'react';
import type {
  CompositeTemplate,
  RailLine,
  RailPath,
  Station,
  StationGroup,
} from '../types/map';
import {
  CANVAS_BG_LIGHT,
  clamp,
  getCanvasPalette,
  getHexLuminance,
  GRID_UNIT,
} from '../utils/grid';
import {
  computeTwoCircleTangentQuadPath,
  getContrastTextColor,
  GROUP_OUTER_DIAMETER,
  resolveStationGroupGeometry,
} from '../utils/groupGeometry';
import {
  getLinesPassingThroughPoint,
  resolveCompositeStationLayout,
  resolveStationLineBadges,
  sortStationPassingLines,
  type CompositeStationLayout,
} from '../utils/stationGeometry';

interface StationsLayerProps {
  stations: Record<string, Station>;
  stationGroups: Record<string, StationGroup>;
  paths: Record<string, RailPath>;
  lines: Record<string, RailLine>;
  compositeTemplates?: Record<string, CompositeTemplate>;
  backgroundColor?: string;
  selectedStationIds: string[];
  selectedGroupIds: string[];
  /** 多選候選高亮風格：預設選取藍、合併藍綠、轉乘紫 */
  selectionHighlightKind?: 'select' | 'merge' | 'transfer';
  isEraserTool?: boolean;
  hoveredEraseStationId?: string | null;
  onStationPointerDown?: (
    stationId: string,
    e: React.PointerEvent<SVGGElement>
  ) => void;
  onGroupPointerDown?: (
    groupId: string,
    e: React.PointerEvent<SVGGElement>
  ) => void;
  onStationHover?: (stationId: string | null) => void;
}

/** 產生可個別控制四角半徑之純向量圓角矩形路徑（免用 clipPath，確保匯出無 ID 衝突與相容 Illustrator） */
function roundedRectPath(
  x: number,
  y: number,
  w: number,
  h: number,
  tl: number,
  tr: number,
  br: number,
  bl: number
): string {
  const rTL = Math.min(tl, w / 2, h / 2);
  const rTR = Math.min(tr, w / 2, h / 2);
  const rBR = Math.min(br, w / 2, h / 2);
  const rBL = Math.min(bl, w / 2, h / 2);
  const x2 = x + w;
  const y2 = y + h;
  return [
    `M ${x + rTL} ${y}`,
    `H ${x2 - rTR}`,
    rTR > 0 ? `A ${rTR} ${rTR} 0 0 1 ${x2} ${y + rTR}` : `L ${x2} ${y}`,
    `V ${y2 - rBR}`,
    rBR > 0 ? `A ${rBR} ${rBR} 0 0 1 ${x2 - rBR} ${y2}` : `L ${x2} ${y2}`,
    `H ${x + rBL}`,
    rBL > 0 ? `A ${rBL} ${rBL} 0 0 1 ${x} ${y2 - rBL}` : `L ${x} ${y2}`,
    `V ${y + rTL}`,
    rTL > 0 ? `A ${rTL} ${rTL} 0 0 1 ${x + rTL} ${y}` : `L ${x} ${y}`,
    'Z',
  ].join(' ');
}

interface BadgeCellItem {
  key: string;
  code: string;
  color: string;
}

/**
 * 繪製北捷風格單格分割多色編號方格（支援 1 線整格、2 線上下分割、3 線三列分割、4+ 線 2×2 四格分割）。
 * 共用於獨立單站 badge 樣式與合併站群內 show-badges 模式。
 */
function renderSplitBadgeBox(
  items: BadgeCellItem[],
  options: {
    width: number;
    height: number;
    rx: number;
    outerBorder: number;
    dividerWidth: number;
    compact?: boolean;
    dividerColor?: string;
  }
) {
  const {
    width,
    height,
    rx,
    outerBorder,
    dividerWidth,
    compact = false,
    dividerColor = '#FFFFFF',
  } = options;
  const x0 = -width / 2;
  const y0 = -height / 2;

  const fontSizeForRow = (codeLen: number, rows: 1 | 2 | 3): number => {
    if (compact) {
      if (rows === 1) {
        return codeLen >= 6 ? 5.6 : codeLen === 5 ? 6.2 : codeLen === 4 ? 7.0 : codeLen === 3 ? 7.8 : 8.6;
      }
      if (rows === 2) {
        return codeLen >= 5 ? 4.8 : codeLen === 4 ? 5.6 : codeLen === 3 ? 6.4 : 7.0;
      }
      return codeLen >= 4 ? 4.6 : 5.2;
    }
    if (rows === 1) {
      return codeLen >= 6 ? 6.8 : codeLen === 5 ? 7.6 : codeLen === 4 ? 8.5 : codeLen === 3 ? 9.5 : 10.5;
    }
    if (rows === 2) {
      return codeLen >= 6 ? 6.2 : codeLen === 5 ? 7.0 : codeLen === 4 ? 8.0 : codeLen === 3 ? 8.8 : 9.4;
    }
    return codeLen >= 6 ? 5.4 : codeLen === 5 ? 6.0 : codeLen === 4 ? 6.8 : 7.4;
  };

  const fontSizeForQuad = (codeLen: number): number => {
    if (compact) {
      return codeLen >= 4 ? 4.2 : codeLen === 3 ? 4.8 : 5.4;
    }
    return codeLen >= 5 ? 5.0 : codeLen === 4 ? 5.8 : codeLen === 3 ? 6.8 : 7.6;
  };

  const renderCellText = (
    text: string,
    cx: number,
    cy: number,
    color: string,
    fontSize: number
  ) => (
    <text
      x={cx}
      y={cy + fontSize * 0.35}
      textAnchor="middle"
      fill={getContrastTextColor(color)}
      fontSize={fontSize}
      fontWeight={700}
      fontFamily="Inter, JetBrains Mono, sans-serif"
      pointerEvents="none"
    >
      {text}
    </text>
  );

  // 1 線：單一完整圓角方格
  if (items.length <= 1) {
    const item = items[0] ?? { key: 'fallback', code: 'ST', color: '#1E293B' };
    const code = item.code.slice(0, 6);
    const fs = fontSizeForRow(code.length, 1);
    return (
      <>
        <rect
          x={x0}
          y={y0}
          width={width}
          height={height}
          rx={rx}
          fill={item.color}
          stroke={outerBorder > 0 ? dividerColor : 'none'}
          strokeWidth={outerBorder}
        />
        {renderCellText(code, 0, 0, item.color, fs)}
      </>
    );
  }

  // 外層底襯，提供俐落邊緣且不擠壓內部分割色塊空間
  const backing =
    outerBorder > 0 ? (
      <rect
        x={x0 - outerBorder * 0.7}
        y={y0 - outerBorder * 0.7}
        width={width + outerBorder * 1.4}
        height={height + outerBorder * 1.4}
        rx={rx + outerBorder * 0.6}
        fill={dividerColor}
      />
    ) : null;

  // 2 線：單格內上下雙色分割（水平橫列最適合 3~5 碼編號清晰閱讀）
  if (items.length === 2) {
    const bandH = height / 2;
    const topItem = items[0];
    const bottomItem = items[1];
    const topCode = topItem.code.slice(0, 6);
    const bottomCode = bottomItem.code.slice(0, 6);
    return (
      <>
        {backing}
        <path
          d={roundedRectPath(x0, y0, width, bandH, rx, rx, 0, 0)}
          fill={topItem.color}
        />
        <path
          d={roundedRectPath(x0, 0, width, bandH, 0, 0, rx, rx)}
          fill={bottomItem.color}
        />
        <line
          x1={x0}
          y1={0}
          x2={x0 + width}
          y2={0}
          stroke={dividerColor}
          strokeWidth={dividerWidth}
        />
        {renderCellText(
          topCode,
          0,
          -bandH / 2,
          topItem.color,
          fontSizeForRow(topCode.length, 2)
        )}
        {renderCellText(
          bottomCode,
          0,
          bandH / 2,
          bottomItem.color,
          fontSizeForRow(bottomCode.length, 2)
        )}
      </>
    );
  }

  // 3 線：單格內上中下三等分色塊
  if (items.length === 3) {
    const bandH = height / 3;
    const [topItem, midItem, bottomItem] = items;
    const topCode = topItem.code.slice(0, 6);
    const midCode = midItem.code.slice(0, 6);
    const bottomCode = bottomItem.code.slice(0, 6);
    const y1 = y0 + bandH;
    const y2 = y0 + bandH * 2;
    return (
      <>
        {backing}
        <path
          d={roundedRectPath(x0, y0, width, bandH, rx, rx, 0, 0)}
          fill={topItem.color}
        />
        <rect x={x0} y={y1} width={width} height={bandH} fill={midItem.color} />
        <path
          d={roundedRectPath(x0, y2, width, bandH, 0, 0, rx, rx)}
          fill={bottomItem.color}
        />
        <line
          x1={x0}
          y1={y1}
          x2={x0 + width}
          y2={y1}
          stroke={dividerColor}
          strokeWidth={dividerWidth}
        />
        <line
          x1={x0}
          y1={y2}
          x2={x0 + width}
          y2={y2}
          stroke={dividerColor}
          strokeWidth={dividerWidth}
        />
        {renderCellText(
          topCode,
          0,
          y0 + bandH / 2,
          topItem.color,
          fontSizeForRow(topCode.length, 3)
        )}
        {renderCellText(
          midCode,
          0,
          0,
          midItem.color,
          fontSizeForRow(midCode.length, 3)
        )}
        {renderCellText(
          bottomCode,
          0,
          y2 + bandH / 2,
          bottomItem.color,
          fontSizeForRow(bottomCode.length, 3)
        )}
      </>
    );
  }

  // 4+ 線：單格內 2×2 四象限分割（取排序前 4 線）
  const quad = items.slice(0, 4);
  const cellW = width / 2;
  const cellH = height / 2;
  const cells: Array<{
    item: BadgeCellItem;
    d: string;
    cx: number;
    cy: number;
  }> = [
    {
      item: quad[0],
      d: roundedRectPath(x0, y0, cellW, cellH, rx, 0, 0, 0),
      cx: -cellW / 2,
      cy: -cellH / 2,
    },
    {
      item: quad[1],
      d: roundedRectPath(0, y0, cellW, cellH, 0, rx, 0, 0),
      cx: cellW / 2,
      cy: -cellH / 2,
    },
    {
      item: quad[2],
      d: roundedRectPath(x0, 0, cellW, cellH, 0, 0, 0, rx),
      cx: -cellW / 2,
      cy: cellH / 2,
    },
    {
      item: quad[3],
      d: roundedRectPath(0, 0, cellW, cellH, 0, 0, rx, 0),
      cx: cellW / 2,
      cy: cellH / 2,
    },
  ];

  return (
    <>
      {backing}
      {cells.map((cell) => (
        <path key={cell.item.key} d={cell.d} fill={cell.item.color} />
      ))}
      <line
        x1={x0}
        y1={0}
        x2={x0 + width}
        y2={0}
        stroke={dividerColor}
        strokeWidth={dividerWidth}
      />
      <line
        x1={0}
        y1={y0}
        x2={0}
        y2={y0 + height}
        stroke={dividerColor}
        strokeWidth={dividerWidth}
      />
      {cells.map((cell) => {
        const code = cell.item.code.slice(0, 5);
        return (
          <React.Fragment key={`t-${cell.item.key}`}>
            {renderCellText(
              code,
              cell.cx,
              cell.cy,
              cell.item.color,
              fontSizeForQuad(code.length)
            )}
          </React.Fragment>
        );
      })}
    </>
  );
}

/** 渲染單一 1×1 車站圖示或共線圓點／無圓點膠囊車站（自動垂直軌道切線含 ±45° 旋轉與深淺底高對比適配） */
export const StationSymbol: React.FC<{
  station: Station;
  passingLines: RailLine[];
  compositeLayout?: CompositeStationLayout | null;
  backgroundColor?: string;
  isSelected?: boolean;
  selectionHighlightKind?: 'select' | 'merge' | 'transfer';
  isEraseHover?: boolean;
}> = ({
  station,
  passingLines,
  compositeLayout,
  backgroundColor = CANVAS_BG_LIGHT,
  isSelected,
  selectionHighlightKind = 'select',
  isEraseHover,
}) => {
  const palette = getCanvasPalette(backgroundColor);
  const neutralStroke = palette.stationNeutralStroke;
  const neutralFill = palette.stationNeutralFill;

  // 共線車站：停靠 >= 2 條軌道且非「退回單點」時，繪製與合併車站同源之貼齊圓點／無圓點膠囊
  if (
    compositeLayout &&
    !compositeLayout.isSingleStoppedLane &&
    compositeLayout.mode !== 'single'
  ) {
    const fillLum = getHexLuminance(neutralFill);
    const {
      normalAngleDeg,
      outerDiameter,
      pillX0,
      pillLength,
      pillThickness,
      pillRadius,
      strokeWidth,
      dots,
      mode,
    } = compositeLayout;
    const haloPad = Number(clamp(outerDiameter * 0.16, 3.0, 5.2).toFixed(2));
    const compHighlightStroke =
      selectionHighlightKind === 'merge'
        ? '#0D9488'
        : selectionHighlightKind === 'transfer'
          ? '#7C3AED'
          : palette.selectionStroke;
    const compHighlightFill =
      selectionHighlightKind === 'merge'
        ? 'rgba(20, 184, 166, 0.22)'
        : selectionHighlightKind === 'transfer'
          ? 'rgba(124, 58, 237, 0.18)'
          : 'none';

    return (
      <g transform={`rotate(${Number(normalAngleDeg.toFixed(2))})`}>
        {/* 膠囊主體：深淺畫布自動高對比填色與外框 */}
        <rect
          x={pillX0}
          y={-pillRadius}
          width={pillLength}
          height={pillThickness}
          rx={pillRadius}
          fill={neutralFill}
          stroke={neutralStroke}
          strokeWidth={strokeWidth}
        />

        {/* 圓點膠囊模式：於每條停靠軌道正中央繪製對應路線色圓點 */}
        {mode === 'dotted-pill' &&
          dots.map((dot) => {
            const lowContrast =
              Math.abs(getHexLuminance(dot.color) - fillLum) < 0.14;
            return (
              <circle
                key={`comp-dot-${dot.laneId}`}
                cx={dot.offsetPx}
                cy={0}
                r={dot.dotRadius}
                fill={dot.color}
                stroke={lowContrast ? neutralStroke : 'none'}
                strokeWidth={lowContrast ? 1.1 : 0}
              />
            );
          })}

        {isSelected && (
          <rect
            data-export-exclude="true"
            x={pillX0 - haloPad}
            y={-pillRadius - haloPad}
            width={pillLength + haloPad * 2}
            height={pillThickness + haloPad * 2}
            rx={pillRadius + haloPad}
            fill={compHighlightFill}
            stroke={compHighlightStroke}
            strokeWidth={selectionHighlightKind === 'select' ? 2 : 2.5}
            strokeDasharray={
              selectionHighlightKind === 'select' ? '4 3' : undefined
            }
            pointerEvents="none"
          />
        )}

        {isEraseHover && (
          <rect
            data-export-exclude="true"
            x={pillX0 - haloPad + 0.6}
            y={-pillRadius - haloPad + 0.6}
            width={pillLength + (haloPad - 0.6) * 2}
            height={pillThickness + (haloPad - 0.6) * 2}
            rx={pillRadius + haloPad - 0.6}
            fill="rgba(225, 29, 72, 0.2)"
            stroke="#E11D48"
            strokeWidth={2.2}
            pointerEvents="none"
          />
        )}
      </g>
    );
  }

  // 共線上實際僅停靠 1 條子軌（不論膠囊或退回單點模式）：自動偏移至該停靠軌道中心並依該軌寬等比縮放
  const isSingleLaneComp = Boolean(compositeLayout?.isSingleStoppedLane);
  const singleOffsetX = isSingleLaneComp
    ? compositeLayout!.singleLaneOffsetWorldX
    : 0;
  const singleOffsetY = isSingleLaneComp
    ? compositeLayout!.singleLaneOffsetWorldY
    : 0;
  const singleScale = isSingleLaneComp ? compositeLayout!.singleLaneWidthGrid : 1;
  const unit = GRID_UNIT * singleScale;
  const strokeScale =
    singleScale === 1 ? 1 : clamp(0.45 + 0.55 * singleScale, 0.65, 1.35);

  const orderedLines = sortStationPassingLines(station, passingLines);
  const primaryColor = orderedLines[0]?.color ?? palette.stationStandaloneBadgeFill;
  const secondaryColor = orderedLines[1]?.color ?? null;
  const isInterchange = orderedLines.length >= 2;
  const isTerminus = station.role === 'terminus';

  // 基礎 1×1 尺寸 = unit（非共線或 1.0 格軌即為 GRID_UNIT = 32px），依樣式微調視覺權重
  const outerR = isTerminus ? unit * 0.46 : unit * 0.41;

  const renderCoreShape = () => {
    switch (station.style) {
      case 'circle-black':
        return (
          <>
            {isInterchange && (
              <circle
                r={outerR + 3 * singleScale}
                fill={neutralFill}
                stroke={neutralStroke}
                strokeWidth={2.4 * strokeScale}
              />
            )}
            <circle
              r={outerR}
              fill={neutralFill}
              stroke={neutralStroke}
              strokeWidth={(isTerminus ? 3.4 : 2.8) * strokeScale}
            />
          </>
        );

      case 'interchange-ring': {
        // 純中性雙環轉乘站：完全不受經過線路顏色或圖層順序影響，並依畫布明暗自動保持高對比
        const ringR = isTerminus
          ? outerR + 2.4 * singleScale
          : outerR + 2.0 * singleScale;
        return (
          <>
            <circle r={ringR + 2.6 * singleScale} fill={backgroundColor} />
            <circle
              r={ringR}
              fill={neutralFill}
              stroke={neutralStroke}
              strokeWidth={(isTerminus ? 3.4 : 3.0) * strokeScale}
            />
            <circle
              r={ringR * 0.48}
              fill={neutralFill}
              stroke={neutralStroke}
              strokeWidth={(isTerminus ? 2.8 : 2.5) * strokeScale}
            />
          </>
        );
      }

      case 'circle-line':
        return (
          <>
            {isInterchange && (
              <circle
                r={outerR + 3.2 * singleScale}
                fill={neutralFill}
                stroke={neutralStroke}
                strokeWidth={2.2 * strokeScale}
              />
            )}
            <circle
              r={outerR}
              fill={neutralFill}
              stroke={primaryColor}
              strokeWidth={(isTerminus ? 4.2 : 3.5) * strokeScale}
            />
            {isInterchange && secondaryColor && (
              <circle r={outerR * 0.38} fill={secondaryColor} />
            )}
          </>
        );

      case 'solid':
        return (
          <>
            <circle
              r={outerR}
              fill={primaryColor}
              stroke={palette.stationBadgeDivider}
              strokeWidth={2.4 * strokeScale}
            />
            {isInterchange && (
              <circle
                r={outerR * 0.42}
                fill={neutralFill}
                stroke={secondaryColor ?? neutralStroke}
                strokeWidth={1.6 * strokeScale}
              />
            )}
          </>
        );

      case 'rounded-square': {
        const size = isTerminus ? unit * 0.88 : unit * 0.8;
        return (
          <>
            <rect
              x={-size / 2}
              y={-size / 2}
              width={size}
              height={size}
              rx={Math.max(2, 6 * singleScale)}
              fill={neutralFill}
              stroke={isInterchange ? neutralStroke : primaryColor}
              strokeWidth={3 * strokeScale}
            />
            {isInterchange && (
              <rect
                x={-size * 0.24}
                y={-size * 0.24}
                width={size * 0.48}
                height={size * 0.48}
                rx={Math.max(1, 2.5 * singleScale)}
                fill={primaryColor}
              />
            )}
          </>
        );
      }

      case 'badge': {
        const resolved = resolveStationLineBadges(station, orderedLines);
        const items: BadgeCellItem[] =
          resolved.length > 0
            ? resolved.map((b) => ({
                key: b.lineId,
                code: b.code,
                color: b.color,
              }))
            : [
                {
                  key: 'standalone',
                  code: (station.badgeCode.trim() || 'ST').toUpperCase(),
                  color: palette.stationStandaloneBadgeFill,
                },
              ];

        const count = items.length;
        const size =
          count <= 1
            ? GRID_UNIT * 0.92
            : count === 2
              ? isTerminus
                ? GRID_UNIT * 1.08
                : GRID_UNIT * 1.02
              : count === 3
                ? isTerminus
                  ? GRID_UNIT * 1.14
                  : GRID_UNIT * 1.08
                : isTerminus
                  ? GRID_UNIT * 1.18
                  : GRID_UNIT * 1.12;

        const boxEl = renderSplitBadgeBox(items, {
          width: size,
          height: size,
          rx: count <= 1 ? 7 : 6.5,
          outerBorder: 2,
          dividerWidth: count === 2 ? 1.5 : 1.2,
          dividerColor: palette.stationBadgeDivider,
        });

        return singleScale !== 1 ? (
          <g transform={`scale(${Number(singleScale.toFixed(3))})`}>{boxEl}</g>
        ) : (
          boxEl
        );
      }

      case 'express-hollow':
        return (
          <>
            <circle
              r={outerR + 2 * singleScale}
              fill={neutralFill}
              stroke={primaryColor}
              strokeWidth={2.8 * strokeScale}
            />
            <circle
              r={outerR * 0.56}
              fill={neutralFill}
              stroke={secondaryColor ?? neutralStroke}
              strokeWidth={2.2 * strokeScale}
            />
          </>
        );

      case 'minor':
        return (
          <circle
            r={unit * 0.28}
            fill={neutralFill}
            stroke={primaryColor}
            strokeWidth={2.6 * strokeScale}
          />
        );
    }
  };

  const highlightStroke =
    selectionHighlightKind === 'merge'
      ? '#0D9488'
      : selectionHighlightKind === 'transfer'
        ? '#7C3AED'
        : palette.selectionStroke;
  const highlightFill =
    selectionHighlightKind === 'merge'
      ? 'rgba(20, 184, 166, 0.22)'
      : selectionHighlightKind === 'transfer'
        ? 'rgba(124, 58, 237, 0.18)'
        : 'none';
  const baseHighlightRadius =
    station.style === 'interchange-ring' ||
    (station.style === 'badge' && orderedLines.length >= 2)
      ? unit * 0.72
      : unit * 0.64;
  const highlightRadius = Math.max(outerR + 3.6, baseHighlightRadius);

  const singleContent = (
    <>
      {renderCoreShape()}
      {isSelected && (
        <circle
          data-export-exclude="true"
          r={highlightRadius}
          fill={highlightFill}
          stroke={highlightStroke}
          strokeWidth={selectionHighlightKind === 'select' ? 2 : 2.5}
          strokeDasharray={selectionHighlightKind === 'select' ? '4 3' : undefined}
          pointerEvents="none"
        />
      )}
      {isEraseHover && (
        <circle
          data-export-exclude="true"
          r={highlightRadius - 0.6}
          fill="rgba(225, 29, 72, 0.2)"
          stroke="#E11D48"
          strokeWidth={2.2}
          pointerEvents="none"
        />
      )}
    </>
  );

  if (isSingleLaneComp) {
    return (
      <g transform={`translate(${singleOffsetX}, ${singleOffsetY})`}>
        {singleContent}
      </g>
    );
  }

  return singleContent;
};

export const StationsLayer: React.FC<StationsLayerProps> = ({
  stations,
  stationGroups,
  paths,
  lines,
  compositeTemplates,
  backgroundColor = CANVAS_BG_LIGHT,
  selectedStationIds,
  selectedGroupIds,
  selectionHighlightKind = 'select',
  isEraserTool = false,
  hoveredEraseStationId,
  onStationPointerDown,
  onGroupPointerDown,
  onStationHover,
}) => {
  const palette = useMemo(
    () => getCanvasPalette(backgroundColor),
    [backgroundColor]
  );
  const selectedStationSet = useMemo(
    () => new Set(selectedStationIds),
    [selectedStationIds]
  );
  const selectedGroupSet = useMemo(
    () => new Set(selectedGroupIds),
    [selectedGroupIds]
  );

  // 快取每個車站經過之路線清單（自動拆解共線組成線並尊重停靠軌道過濾）
  const passingLinesById = useMemo(() => {
    const map = new Map<string, RailLine[]>();
    for (const st of Object.values(stations)) {
      map.set(
        st.id,
        getLinesPassingThroughPoint(
          st,
          paths,
          lines,
          0.08,
          compositeTemplates,
          st.stoppedLaneIds
        )
      );
    }
    return map;
  }, [stations, paths, lines, compositeTemplates]);

  // 快取每個獨立車站之共線膠囊幾何（位於共線路徑上時自動啟用圓點／無圓點膠囊）
  const compositeLayoutById = useMemo(() => {
    const map = new Map<string, CompositeStationLayout | null>();
    for (const st of Object.values(stations)) {
      if (st.groupId && stationGroups[st.groupId]) continue;
      map.set(
        st.id,
        resolveCompositeStationLayout(st, paths, lines, compositeTemplates)
      );
    }
    return map;
  }, [stations, stationGroups, paths, lines, compositeTemplates]);

  // 未歸屬任何有效合併站群的獨立單站
  const standaloneStations = useMemo(
    () =>
      Object.values(stations).filter(
        (st) => !st.groupId || !stationGroups[st.groupId]
      ),
    [stations, stationGroups]
  );
  const groupList = useMemo(() => Object.values(stationGroups), [stationGroups]);

  // 快取每個合併站群展開共線子軌後之統一向量幾何（同源支援平滑膠囊與混寬雙圓外切聯集）
  const resolvedGroupById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof resolveStationGroupGeometry>>();
    for (const group of groupList) {
      map.set(
        group.id,
        resolveStationGroupGeometry(
          group,
          stations,
          paths,
          lines,
          compositeTemplates
        )
      );
    }
    return map;
  }, [groupList, stations, paths, lines, compositeTemplates]);

  const groupHighlightStroke =
    selectionHighlightKind === 'merge'
      ? '#0D9488'
      : selectionHighlightKind === 'transfer'
        ? '#7C3AED'
        : palette.selectionStroke;
  const groupHighlightFill =
    selectionHighlightKind === 'merge'
      ? 'rgba(20, 184, 166, 0.16)'
      : selectionHighlightKind === 'transfer'
        ? 'rgba(124, 58, 237, 0.14)'
        : 'rgba(14, 98, 198, 0.08)';

  return (
    <g id="layer-stations">
      {/* 1. 獨立單站（1×1 或共線圓點／無圓點膠囊車站） */}
      {standaloneStations.map((st) => {
        const wx = st.x * GRID_UNIT;
        const wy = st.y * GRID_UNIT;
        const passingLines = passingLinesById.get(st.id) ?? [];
        const compositeLayout = compositeLayoutById.get(st.id) ?? null;
        const isSelected = selectedStationSet.has(st.id);
        const isEraseHover = hoveredEraseStationId === st.id;

        return (
          <g
            key={st.id}
            data-station-id={st.id}
            transform={`translate(${wx}, ${wy})`}
            style={{ cursor: 'pointer' }}
            onPointerDown={
              onStationPointerDown
                ? (e) => onStationPointerDown(st.id, e)
                : undefined
            }
            onPointerEnter={
              onStationHover ? () => onStationHover(st.id) : undefined
            }
            onPointerLeave={
              onStationHover ? () => onStationHover(null) : undefined
            }
          >
            <StationSymbol
              station={st}
              passingLines={passingLines}
              compositeLayout={compositeLayout}
              backgroundColor={backgroundColor}
              isSelected={isSelected}
              selectionHighlightKind={selectionHighlightKind}
              isEraseHover={isEraseHover}
            />
          </g>
        );
      })}

      {/* 2. 合併車站（雙連站／多連站＋共線站展開子軌：直線平滑膠囊 ＋ 非直線／混寬純向量雙層聯集外框） */}
      {groupList.map((group) => {
        const resolved = resolvedGroupById.get(group.id);
        if (!resolved) return null;

        const { members, anchors, borderWidth, pill, edges: unionEdges, worldBox } =
          resolved;

        const anyMemberSelected = members.some((st) =>
          selectedStationSet.has(st.id)
        );
        const isGroupSelected =
          selectedGroupSet.has(group.id) ||
          (selectionHighlightKind === 'merge' && anyMemberSelected);

        // 預設黑白合併站膠囊於深色畫布自動反轉高對比（自訂彩色原樣保留）
        const isDefaultNeutralGroup =
          group.fillColor.trim().toUpperCase() === '#FFFFFF' &&
          ['#0F172A', '#111827', '#1E293B', '#334155'].includes(
            group.borderColor.trim().toUpperCase()
          );
        const effectiveGroupFill =
          palette.isDark && isDefaultNeutralGroup ? '#1E293B' : group.fillColor;
        const effectiveGroupBorder =
          palette.isDark && isDefaultNeutralGroup ? '#F1F5F9' : group.borderColor;
        const innerDividerColor =
          palette.isDark && isDefaultNeutralGroup ? '#1E293B' : '#FFFFFF';
        const groupFillLum = getHexLuminance(effectiveGroupFill);
        const pillHaloExpand = Number(clamp(borderWidth * 3.6, 8, 12).toFixed(2));

        return (
          <g
            key={group.id}
            data-group-id={group.id}
            style={{ cursor: isEraserTool ? 'crosshair' : 'pointer' }}
            onPointerDown={
              !isEraserTool && onGroupPointerDown
                ? (e) => onGroupPointerDown(group.id, e)
                : undefined
            }
          >
            {/* 群組選取／候選外暈高亮 */}
            {isGroupSelected && pill && (
              <g
                data-export-exclude="true"
                transform={`translate(${pill.cx}, ${pill.cy}) rotate(${pill.angleDeg})`}
                pointerEvents="none"
              >
                <rect
                  x={-(pill.rectWidth + pillHaloExpand) / 2}
                  y={-(pill.rectHeight + pillHaloExpand) / 2}
                  width={pill.rectWidth + pillHaloExpand}
                  height={pill.rectHeight + pillHaloExpand}
                  rx={(pill.rectHeight + pillHaloExpand) / 2}
                  fill={groupHighlightFill}
                  stroke={groupHighlightStroke}
                  strokeWidth={selectionHighlightKind === 'select' ? 2 : 2.6}
                  strokeDasharray={
                    selectionHighlightKind === 'select' ? '5 3' : undefined
                  }
                />
              </g>
            )}
            {isGroupSelected && !pill && (
              <g data-export-exclude="true" pointerEvents="none">
                {unionEdges.map(([i, j], idx) => {
                  const a = anchors[i];
                  const b = anchors[j];
                  const d = computeTwoCircleTangentQuadPath(
                    a.wx,
                    a.wy,
                    a.outerDiameter / 2 + 5,
                    b.wx,
                    b.wy,
                    b.outerDiameter / 2 + 5
                  );
                  return d ? (
                    <path
                      key={`hl-e-${idx}`}
                      d={d}
                      fill={groupHighlightStroke}
                      opacity={0.22}
                    />
                  ) : null;
                })}
                {anchors.map((a) => (
                  <circle
                    key={`hl-c-${a.key}`}
                    cx={a.wx}
                    cy={a.wy}
                    r={a.outerDiameter / 2 + 5}
                    fill={groupHighlightStroke}
                    opacity={0.22}
                  />
                ))}
                <rect
                  x={worldBox.minX - 6}
                  y={worldBox.minY - 6}
                  width={worldBox.maxX - worldBox.minX + 12}
                  height={worldBox.maxY - worldBox.minY + 12}
                  rx={16}
                  fill="none"
                  stroke={groupHighlightStroke}
                  strokeWidth={selectionHighlightKind === 'select' ? 2 : 2.5}
                  strokeDasharray={
                    selectionHighlightKind === 'select' ? '5 3' : undefined
                  }
                />
              </g>
            )}

            {/* 主外框與內填：共線等寬平滑膠囊 vs 非共線／混寬純向量雙層聯集（雙圓外切等框寬過渡） */}
            {pill ? (
              <g
                transform={`translate(${pill.cx}, ${pill.cy}) rotate(${pill.angleDeg})`}
              >
                <rect
                  x={-pill.rectWidth / 2}
                  y={-pill.rectHeight / 2}
                  width={pill.rectWidth}
                  height={pill.rectHeight}
                  rx={pill.rx}
                  fill={effectiveGroupFill}
                  stroke={effectiveGroupBorder}
                  strokeWidth={pill.borderWidth}
                />
              </g>
            ) : (
              <>
                {/* 外框層：先統一繪製雙圓外切連接四邊形與各錨點外圓，形成無接縫向量外輪廓 */}
                <g>
                  {unionEdges.map(([i, j], idx) => {
                    const a = anchors[i];
                    const b = anchors[j];
                    const d = computeTwoCircleTangentQuadPath(
                      a.wx,
                      a.wy,
                      a.outerDiameter / 2,
                      b.wx,
                      b.wy,
                      b.outerDiameter / 2
                    );
                    return d ? (
                      <path
                        key={`outer-e-${idx}`}
                        d={d}
                        fill={effectiveGroupBorder}
                      />
                    ) : null;
                  })}
                  {anchors.map((a) => (
                    <circle
                      key={`outer-c-${a.key}`}
                      cx={a.wx}
                      cy={a.wy}
                      r={a.outerDiameter / 2}
                      fill={effectiveGroupBorder}
                    />
                  ))}
                </g>

                {/* 內填層：內縮等量 borderWidth 疊加底色外切四邊形與圓，留下嚴格等寬的純向量外框 */}
                <g>
                  {unionEdges.map(([i, j], idx) => {
                    const a = anchors[i];
                    const b = anchors[j];
                    const rA = Math.max(1.5, a.outerDiameter / 2 - borderWidth);
                    const rB = Math.max(1.5, b.outerDiameter / 2 - borderWidth);
                    const d = computeTwoCircleTangentQuadPath(
                      a.wx,
                      a.wy,
                      rA,
                      b.wx,
                      b.wy,
                      rB
                    );
                    return d ? (
                      <path
                        key={`inner-e-${idx}`}
                        d={d}
                        fill={effectiveGroupFill}
                      />
                    ) : null;
                  })}
                  {anchors.map((a) => (
                    <circle
                      key={`inner-c-${a.key}`}
                      cx={a.wx}
                      cy={a.wy}
                      r={Math.max(1.5, a.outerDiameter / 2 - borderWidth)}
                      fill={effectiveGroupFill}
                    />
                  ))}
                </g>
              </>
            )}

            {/* 內部呈現樣式：純白（不畫）／色點（show-dots）／編號徽章（show-badges） */}
            {group.innerStyle !== 'clean-white' &&
              anchors.map((anchor) => {
                const { wx, wy, sourceStation: st, passingLines, dotRadius } =
                  anchor;
                const primaryColor = passingLines[0]?.color ?? '#475569';
                const secondaryColor = passingLines[1]?.color ?? null;

                if (group.innerStyle === 'show-dots') {
                  const lowContrast =
                    Math.abs(getHexLuminance(primaryColor) - groupFillLum) <
                    0.14;
                  const outerMultiR = Number((dotRadius * 1.1).toFixed(2));
                  const innerMultiR = Number((dotRadius * 0.56).toFixed(2));
                  return (
                    <g
                      key={`dot-${anchor.key}`}
                      transform={`translate(${wx}, ${wy})`}
                      pointerEvents="none"
                    >
                      {secondaryColor ? (
                        <>
                          <circle
                            r={outerMultiR}
                            fill={primaryColor}
                            stroke={innerDividerColor}
                            strokeWidth={1.2}
                          />
                          <circle
                            r={innerMultiR}
                            fill={secondaryColor}
                            stroke={innerDividerColor}
                            strokeWidth={1}
                          />
                        </>
                      ) : (
                        <circle
                          r={dotRadius}
                          fill={primaryColor}
                          stroke={lowContrast ? effectiveGroupBorder : 'none'}
                          strokeWidth={lowContrast ? 1.1 : 0}
                        />
                      )}
                    </g>
                  );
                }

                // show-badges：於每個實體錨點內繪製高對比圓角路線編號小徽章（細軌自動等比縮放不溢框）
                const resolvedBadges = resolveStationLineBadges(st, passingLines);
                const items: BadgeCellItem[] =
                  resolvedBadges.length > 0
                    ? resolvedBadges.map((b) => ({
                        key: b.lineId,
                        code: b.code,
                        color: b.color,
                      }))
                    : [
                        {
                          key: 'standalone',
                          code: (st.badgeCode.trim() || 'ST').toUpperCase(),
                          color: '#475569',
                        },
                      ];
                const badgeScale = Math.min(
                  1,
                  anchor.outerDiameter / GROUP_OUTER_DIAMETER
                );
                const badgeEl = renderSplitBadgeBox(items, {
                  width: items.length <= 1 ? 21 : 21.6,
                  height:
                    items.length <= 1 ? 17.6 : items.length === 2 ? 19.6 : 21,
                  rx: items.length <= 1 ? 4.8 : 4.4,
                  outerBorder: 0,
                  dividerWidth: 1,
                  compact: true,
                  dividerColor: innerDividerColor,
                });

                return (
                  <g
                    key={`badge-${anchor.key}`}
                    transform={
                      badgeScale < 0.99
                        ? `translate(${wx}, ${wy}) scale(${Number(badgeScale.toFixed(3))})`
                        : `translate(${wx}, ${wy})`
                    }
                    pointerEvents="none"
                  >
                    {badgeEl}
                  </g>
                );
              })}

            {/* 橡皮擦模式下允許針對單一成員站（含展開後之共線各子軌）點擊擦除（剩 < 2 站時自動解散站群） */}
            {isEraserTool &&
              anchors.map((anchor) => {
                const stId = anchor.sourceStationId;
                const isEraseHover = hoveredEraseStationId === stId;
                return (
                  <g
                    key={`erase-slot-${anchor.key}`}
                    data-export-exclude="true"
                    transform={`translate(${anchor.wx}, ${anchor.wy})`}
                    style={{ cursor: 'pointer' }}
                    onPointerDown={
                      onStationPointerDown
                        ? (e) => onStationPointerDown(stId, e)
                        : undefined
                    }
                    onPointerEnter={
                      onStationHover ? () => onStationHover(stId) : undefined
                    }
                    onPointerLeave={
                      onStationHover ? () => onStationHover(null) : undefined
                    }
                  >
                    <circle
                      r={anchor.outerDiameter / 2}
                      fill={isEraseHover ? 'rgba(225, 29, 72, 0.24)' : 'transparent'}
                      stroke={isEraseHover ? '#E11D48' : 'none'}
                      strokeWidth={isEraseHover ? 2.2 : 0}
                    />
                  </g>
                );
              })}
          </g>
        );
      })}
    </g>
  );
};

