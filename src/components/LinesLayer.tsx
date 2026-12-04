import React, { useMemo } from 'react';
import type { MapSettings, RailLine, RailPath } from '../types/map';
import type {
  CrossingRenderPlan,
  FlatOverpassPatch,
} from '../utils/crossingGeometry';
import { getCanvasPalette, GRID_UNIT } from '../utils/grid';
import {
  compileLinePaths,
  type CompiledOverrideSegment,
  type CompiledPathGeometry,
} from '../utils/pathGeometry';

interface LinesLayerProps {
  lines: Record<string, RailLine>;
  paths: Record<string, RailPath>;
  settings: MapSettings;
  crossingPlan?: CrossingRenderPlan;
  selectedPathIds?: string[];
  onPathPointerDown?: (
    pathId: string,
    lineId: string,
    e: React.PointerEvent<SVGPathElement>
  ) => void;
}

/** 計算雙色相間鐵路的框線厚度與內心寬度 */
function getStripedMetrics(strokePx: number) {
  const border = Math.min(3.0, Math.max(1.8, strokePx * 0.11));
  const innerWidth = Math.max(4, strokePx - border * 2);
  return { border, innerWidth };
}

/** 渲染單一段獨立切段後之局部樣式覆寫（免除底色遮罩，跨水域完全透明無破圖） */
const SegmentOverrideStroke: React.FC<{
  pathId: string;
  compiled: CompiledOverrideSegment;
  line: RailLine;
  backgroundColor: string;
  onPathPointerDown?: (
    pathId: string,
    lineId: string,
    e: React.PointerEvent<SVGPathElement>
  ) => void;
}> = ({ pathId, compiled, line, backgroundColor, onPathPointerDown }) => {
  const { d, override, freeStartPt, freeEndPt } = compiled;
  if (!d) return null;

  const style = override.style ?? line.style;
  const widthScale = override.width ?? line.width;
  const color = override.color ?? line.color;
  const secondaryColor = override.secondaryColor ?? line.secondaryColor;
  const strokePx = widthScale * GRID_UNIT;
  const haloPx = strokePx + Math.max(7, strokePx * 0.34);

  const handlePointerDown = onPathPointerDown
    ? (e: React.PointerEvent<SVGPathElement>) =>
        onPathPointerDown(pathId, line.id, e)
    : undefined;

  const renderEndCaps = (radius: number, fill: string) => (
    <>
      {freeStartPt && (
        <circle
          cx={freeStartPt.x}
          cy={freeStartPt.y}
          r={radius}
          fill={fill}
          pointerEvents="none"
        />
      )}
      {freeEndPt && (
        <circle
          cx={freeEndPt.x}
          cy={freeEndPt.y}
          r={radius}
          fill={fill}
          pointerEvents="none"
        />
      )}
    </>
  );

  return (
    <g>
      {line.bridgeHalo && (
        <path
          d={d}
          fill="none"
          stroke={backgroundColor}
          strokeWidth={haloPx}
          strokeLinejoin="round"
          strokeLinecap="butt"
          pointerEvents="none"
        />
      )}
      {style === 'solid' && (
        <>
          <path
            d={d}
            fill="none"
            stroke={color}
            strokeWidth={strokePx}
            strokeLinejoin="round"
            strokeLinecap="butt"
            style={handlePointerDown ? { cursor: 'pointer' } : undefined}
            onPointerDown={handlePointerDown}
          />
          {renderEndCaps(strokePx / 2, color)}
        </>
      )}
      {style === 'dashed' && (
        <>
          <path
            data-export-exclude="true"
            d={d}
            fill="none"
            stroke="transparent"
            strokeWidth={Math.max(12, strokePx)}
            strokeLinejoin="round"
            strokeLinecap="butt"
            style={handlePointerDown ? { cursor: 'pointer' } : undefined}
            onPointerDown={handlePointerDown}
          />
          <path
            d={d}
            fill="none"
            stroke={color}
            strokeWidth={strokePx}
            strokeLinejoin="round"
            strokeLinecap="butt"
            strokeDasharray={`${Math.max(10, line.stripeLength * GRID_UNIT * 0.65)} ${Math.max(7, line.stripeLength * GRID_UNIT * 0.42)}`}
            pointerEvents="none"
          />
        </>
      )}
      {style === 'hollow' && (() => {
        const innerPx = Math.max(4, strokePx * 0.54);
        const hollowCore = getCanvasPalette(backgroundColor).hollowInnerFill;
        return (
          <>
            <path
              d={d}
              fill="none"
              stroke={color}
              strokeWidth={strokePx}
              strokeLinejoin="round"
              strokeLinecap="butt"
              style={handlePointerDown ? { cursor: 'pointer' } : undefined}
              onPointerDown={handlePointerDown}
            />
            {renderEndCaps(strokePx / 2, color)}
            <path
              d={d}
              fill="none"
              stroke={hollowCore}
              strokeWidth={innerPx}
              strokeLinejoin="round"
              strokeLinecap="butt"
              pointerEvents="none"
            />
            {renderEndCaps(innerPx / 2, hollowCore)}
          </>
        );
      })()}
      {style === 'striped' && (() => {
        const { innerWidth } = getStripedMetrics(strokePx);
        const segPx = Math.max(12, line.stripeLength * GRID_UNIT);
        return (
          <>
            <path
              d={d}
              fill="none"
              stroke={line.outlineColor}
              strokeWidth={strokePx}
              strokeLinejoin="round"
              strokeLinecap="butt"
              style={handlePointerDown ? { cursor: 'pointer' } : undefined}
              onPointerDown={handlePointerDown}
            />
            <path
              d={d}
              fill="none"
              stroke={secondaryColor}
              strokeWidth={innerWidth}
              strokeLinejoin="round"
              strokeLinecap="butt"
              pointerEvents="none"
            />
            <path
              d={d}
              fill="none"
              stroke={color}
              strokeWidth={innerWidth}
              strokeLinejoin="round"
              strokeLinecap="butt"
              strokeDasharray={`${segPx} ${segPx}`}
              pointerEvents="none"
            />
          </>
        );
      })()}
    </g>
  );
};

/** 渲染單條路線（同路線全路徑採分層合繪，確保空心雙線／雙色鐵路於道岔交會口無縫連通） */
const SingleLineGroup: React.FC<{
  line: RailLine;
  compiledList: CompiledPathGeometry[];
  backgroundColor: string;
  selectedPathIds: Set<string>;
  onPathPointerDown?: (
    pathId: string,
    lineId: string,
    e: React.PointerEvent<SVGPathElement>
  ) => void;
}> = ({
  line,
  compiledList,
  backgroundColor,
  selectedPathIds,
  onPathPointerDown,
}) => {
  const strokePx = line.width * GRID_UNIT;
  const haloPx = strokePx + Math.max(7, strokePx * 0.34);
  const canvasPalette = getCanvasPalette(backgroundColor);

  const renderFreeCaps = (keyPrefix: string, radius: number, fill: string) =>
    compiledList.map((geo) => (
      <React.Fragment key={`${keyPrefix}-${geo.pathId}`}>
        {geo.freeStartPt && (
          <circle
            cx={geo.freeStartPt.x}
            cy={geo.freeStartPt.y}
            r={radius}
            fill={fill}
            pointerEvents="none"
          />
        )}
        {geo.freeEndPt && (
          <circle
            cx={geo.freeEndPt.x}
            cy={geo.freeEndPt.y}
            r={radius}
            fill={fill}
            pointerEvents="none"
          />
        )}
      </React.Fragment>
    ));

  const renderStrokeList = (
    keyPrefix: string,
    useInner: boolean,
    props: React.SVGProps<SVGPathElement>,
    interactive = false
  ) =>
    compiledList.map((geo) => {
      const primaryD = useInner ? geo.innerD : geo.mainD;
      const extras = useInner ? geo.extraInnerArcsD : geo.extraArcsD;
      if (!primaryD) return null;
      return (
        <React.Fragment key={`${keyPrefix}-${geo.pathId}`}>
          <path
            d={primaryD}
            fill="none"
            strokeLinejoin="round"
            strokeLinecap="butt"
            {...props}
            style={interactive ? { cursor: 'pointer' } : undefined}
            onPointerDown={
              interactive && onPathPointerDown
                ? (e) => onPathPointerDown(geo.pathId, line.id, e)
                : undefined
            }
          />
          {extras.map((extraD, idx) => (
            <path
              key={`${keyPrefix}-${geo.pathId}-ex-${idx}`}
              d={extraD}
              fill="none"
              strokeLinejoin="round"
              strokeLinecap="butt"
              {...props}
              pointerEvents="none"
            />
          ))}
        </React.Fragment>
      );
    });

  const renderOverrides = () =>
    compiledList.map((geo) =>
      geo.overriddenSegments.map((seg) => (
        <SegmentOverrideStroke
          key={`ov-${geo.pathId}-${seg.segIndex}`}
          pathId={geo.pathId}
          compiled={seg}
          line={line}
          backgroundColor={backgroundColor}
          onPathPointerDown={onPathPointerDown}
        />
      ))
    );

  const renderSelectionOutline = () =>
    selectedPathIds.size > 0
      ? compiledList
          .filter((g) => selectedPathIds.has(g.pathId) && g.fullD)
          .map((g) => (
            <path
              key={`sel-${g.pathId}`}
              data-export-exclude="true"
              d={g.fullD}
              fill="none"
              stroke={canvasPalette.selectionStroke}
              strokeWidth={2.2}
              strokeDasharray="6 4"
              pointerEvents="none"
            />
          ))
      : null;

  // 1) 純色實線
  if (line.style === 'solid') {
    return (
      <g data-line-id={line.id}>
        {line.bridgeHalo &&
          renderStrokeList('halo', false, {
            stroke: backgroundColor,
            strokeWidth: haloPx,
            pointerEvents: 'none',
          })}
        {renderStrokeList(
          'solid',
          true,
          {
            stroke: line.color,
            strokeWidth: strokePx,
          },
          true
        )}
        {renderFreeCaps('solid-cap', strokePx / 2, line.color)}
        {renderOverrides()}
        {renderSelectionOutline()}
      </g>
    );
  }

  // 2) 虛線（規劃中路線／接駁／渡輪）
  if (line.style === 'dashed') {
    const dashLen = Math.max(10, line.stripeLength * GRID_UNIT * 0.65);
    const gapLen = Math.max(7, dashLen * 0.6);
    return (
      <g data-line-id={line.id}>
        {line.bridgeHalo &&
          renderStrokeList('halo', false, {
            stroke: backgroundColor,
            strokeWidth: haloPx,
            pointerEvents: 'none',
          })}
        {renderStrokeList(
          'dashed',
          false,
          {
            stroke: line.color,
            strokeWidth: strokePx,
            strokeDasharray: `${dashLen} ${gapLen}`,
          },
          true
        )}
        {renderOverrides()}
        {renderSelectionOutline()}
      </g>
    );
  }

  // 3) 空心雙線（畫布底色內心＋彩色雙邊框，同路線分層合繪使分岔內部無縫連通）
  if (line.style === 'hollow') {
    const innerPx = Math.max(4, strokePx * 0.54);
    const hollowCore = canvasPalette.hollowInnerFill;
    return (
      <g data-line-id={line.id}>
        {line.bridgeHalo &&
          renderStrokeList('halo', false, {
            stroke: backgroundColor,
            strokeWidth: haloPx,
            pointerEvents: 'none',
          })}
        {renderStrokeList(
          'hollow-outer',
          true,
          {
            stroke: line.color,
            strokeWidth: strokePx,
          },
          true
        )}
        {renderFreeCaps('hollow-outer-cap', strokePx / 2, line.color)}
        {renderStrokeList('hollow-inner', true, {
          stroke: hollowCore,
          strokeWidth: innerPx,
          pointerEvents: 'none',
        })}
        {renderFreeCaps('hollow-inner-cap', innerPx / 2, hollowCore)}
        {renderOverrides()}
        {renderSelectionOutline()}
      </g>
    );
  }

  // 4) 雙色相間鐵路（黑白相間／紅白相間／自訂雙色＋外框）
  // 單色長度為 1.0 * stripeLength 格（較初版加倍拉長，視覺上更貼近傳統鐵路標示）
  const { innerWidth } = getStripedMetrics(strokePx);
  const segPx = Math.max(12, line.stripeLength * GRID_UNIT);

  return (
    <g data-line-id={line.id}>
      {line.bridgeHalo &&
        renderStrokeList('halo', false, {
          stroke: backgroundColor,
          strokeWidth: haloPx,
          pointerEvents: 'none',
        })}
      {renderStrokeList(
        'striped-outline',
        true,
        {
          stroke: line.outlineColor,
          strokeWidth: strokePx,
        },
        true
      )}
      {renderStrokeList('striped-base', true, {
        stroke: line.secondaryColor,
        strokeWidth: innerWidth,
        pointerEvents: 'none',
      })}
      {renderStrokeList('striped-dashes', false, {
        stroke: line.color,
        strokeWidth: innerWidth,
        strokeDasharray: `${segPx} ${segPx}`,
        pointerEvents: 'none',
      })}
      {renderOverrides()}
      {renderSelectionOutline()}
    </g>
  );
};

/** 渲染平交反轉過橋之局部上層路線補丁（純向量，尊重單點自訂高低順序） */
const FlatOverpassPatchStroke: React.FC<{
  patch: FlatOverpassPatch;
  backgroundColor: string;
}> = ({ patch, backgroundColor }) => {
  const { line, override, d } = patch;
  if (!d) return null;
  const style = override?.style ?? line.style;
  const widthScale = override?.width ?? line.width;
  const color = override?.color ?? line.color;
  const secondaryColor = override?.secondaryColor ?? line.secondaryColor;
  const strokePx = widthScale * GRID_UNIT;

  if (style === 'solid') {
    return (
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={strokePx}
        strokeLinejoin="round"
        strokeLinecap="butt"
      />
    );
  }
  if (style === 'dashed') {
    const dashLen = Math.max(10, line.stripeLength * GRID_UNIT * 0.65);
    const gapLen = Math.max(7, dashLen * 0.6);
    return (
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={strokePx}
        strokeLinejoin="round"
        strokeLinecap="butt"
        strokeDasharray={`${dashLen} ${gapLen}`}
      />
    );
  }
  if (style === 'hollow') {
    const innerPx = Math.max(4, strokePx * 0.54);
    const hollowCore = getCanvasPalette(backgroundColor).hollowInnerFill;
    return (
      <g>
        <path
          d={d}
          fill="none"
          stroke={color}
          strokeWidth={strokePx}
          strokeLinejoin="round"
          strokeLinecap="butt"
        />
        <path
          d={d}
          fill="none"
          stroke={hollowCore}
          strokeWidth={innerPx}
          strokeLinejoin="round"
          strokeLinecap="butt"
        />
      </g>
    );
  }
  const { innerWidth } = getStripedMetrics(strokePx);
  const segPx = Math.max(12, line.stripeLength * GRID_UNIT);
  return (
    <g>
      <path
        d={d}
        fill="none"
        stroke={line.outlineColor}
        strokeWidth={strokePx}
        strokeLinejoin="round"
        strokeLinecap="butt"
      />
      <path
        d={d}
        fill="none"
        stroke={secondaryColor}
        strokeWidth={innerWidth}
        strokeLinejoin="round"
        strokeLinecap="butt"
      />
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={innerWidth}
        strokeLinejoin="round"
        strokeLinecap="butt"
        strokeDasharray={`${segPx} ${segPx}`}
      />
    </g>
  );
};

export const LinesLayer: React.FC<LinesLayerProps> = ({
  lines,
  paths,
  settings,
  crossingPlan,
  selectedPathIds = [],
  onPathPointerDown,
}) => {
  const selectedSet = useMemo(() => new Set(selectedPathIds), [selectedPathIds]);
  const cutMap = crossingPlan?.cutMap;

  const renderedGroups = useMemo(() => {
    const visibleLines = Object.values(lines)
      .filter((l) => l.visible)
      .sort((a, b) => a.zIndex - b.zIndex);

    const pathsByLine = new Map<string, RailPath[]>();
    for (const p of Object.values(paths)) {
      if (p.points.length < 2) continue;
      const list = pathsByLine.get(p.lineId);
      if (list) list.push(p);
      else pathsByLine.set(p.lineId, [p]);
    }

    return visibleLines.map((line) => {
      const linePaths = pathsByLine.get(line.id) ?? [];
      const compiledList =
        linePaths.length > 0
          ? compileLinePaths(linePaths, settings.cornerRadius, cutMap)
          : [];
      return { line, compiledList };
    });
  }, [lines, paths, settings.cornerRadius, cutMap]);

  const flatPatches = crossingPlan?.flatPatches ?? [];
  const bridgeWings = crossingPlan?.bridgeWings ?? [];

  return (
    <g id="layer-lines">
      {renderedGroups.map(({ line, compiledList }) =>
        compiledList.length > 0 ? (
          <SingleLineGroup
            key={line.id}
            line={line}
            compiledList={compiledList}
            backgroundColor={settings.backgroundColor}
            selectedPathIds={selectedSet}
            onPathPointerDown={onPathPointerDown}
          />
        ) : null
      )}

      {(flatPatches.length > 0 || bridgeWings.length > 0) && (
        <g data-sublayer="crossings-fg" pointerEvents="none">
          {flatPatches.map((patch, idx) => (
            <FlatOverpassPatchStroke
              key={`flat-${patch.crossingKey}-${idx}`}
              patch={patch}
              backgroundColor={settings.backgroundColor}
            />
          ))}
          {bridgeWings.map((wing) => (
            <g key={`wing-${wing.crossingKey}`}>
              {wing.pathsD.map((d, idx) => (
                <path
                  key={`wing-s-${idx}`}
                  d={d}
                  fill="none"
                  stroke={wing.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
            </g>
          ))}
        </g>
      )}
    </g>
  );
};

