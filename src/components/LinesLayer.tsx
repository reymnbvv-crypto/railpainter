import React, { useMemo } from 'react';
import type {
  CompositeTemplate,
  LineVisualStyle,
  MapSettings,
  RailLine,
  RailPath,
} from '../types/map';
import {
  clampSinglePathWidth,
  compileCompositePath,
  resolvePathCompositeSpec,
  type CompiledCompositePathGeometry,
} from '../utils/compositeGeometry';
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
  compositeTemplates?: Record<string, CompositeTemplate>;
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
  const border = Math.min(3.0, Math.max(1.4, strokePx * 0.11));
  const innerWidth = Math.max(3, strokePx - border * 2);
  return { border, innerWidth };
}

/** 渲染單一無端點圓帽之路線筆畫（共用於共線子軌與平交反轉補丁，支援四種線型） */
const RawStyledStroke: React.FC<{
  d: string;
  line: RailLine;
  style: LineVisualStyle;
  strokePx: number;
  hollowCore: string;
  colorOverride?: string;
  secondaryColorOverride?: string;
}> = ({
  d,
  line,
  style,
  strokePx,
  hollowCore,
  colorOverride,
  secondaryColorOverride,
}) => {
  if (!d) return null;
  const color = colorOverride ?? line.color;
  const secondaryColor = secondaryColorOverride ?? line.secondaryColor;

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
    const innerPx = Math.max(3, strokePx * 0.54);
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

/** 渲染單一段獨立切段後之局部樣式覆寫（免除底色遮罩，跨水域完全透明無破圖） */
const SegmentOverrideStroke: React.FC<{
  pathId: string;
  compiled: CompiledOverrideSegment;
  line: RailLine;
  pathBaseWidth: number;
  backgroundColor: string;
  onPathPointerDown?: (
    pathId: string,
    lineId: string,
    e: React.PointerEvent<SVGPathElement>
  ) => void;
}> = ({
  pathId,
  compiled,
  line,
  pathBaseWidth,
  backgroundColor,
  onPathPointerDown,
}) => {
  const { d, override, freeStartPt, freeEndPt } = compiled;
  if (!d) return null;

  const style = override.style ?? line.style;
  const widthScale = override.width ?? pathBaseWidth;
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

/** 渲染單條路線（同路線全路徑採分層合繪，支援個別路徑自由寬度與無縫道岔交會） */
const SingleLineGroup: React.FC<{
  line: RailLine;
  compiledList: CompiledPathGeometry[];
  pathWidthById: Map<string, number>;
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
  pathWidthById,
  backgroundColor,
  selectedPathIds,
  onPathPointerDown,
}) => {
  const canvasPalette = getCanvasPalette(backgroundColor);

  const getWidthGrid = (pathId: string): number =>
    pathWidthById.get(pathId) ?? line.width;

  const getStrokePx = (pathId: string): number => getWidthGrid(pathId) * GRID_UNIT;

  const renderFreeCaps = (
    keyPrefix: string,
    radiusForPath: (strokePx: number) => number,
    fill: string
  ) =>
    compiledList.map((geo) => {
      const r = radiusForPath(getStrokePx(geo.pathId));
      return (
        <React.Fragment key={`${keyPrefix}-${geo.pathId}`}>
          {geo.freeStartPt && (
            <circle
              cx={geo.freeStartPt.x}
              cy={geo.freeStartPt.y}
              r={r}
              fill={fill}
              pointerEvents="none"
            />
          )}
          {geo.freeEndPt && (
            <circle
              cx={geo.freeEndPt.x}
              cy={geo.freeEndPt.y}
              r={r}
              fill={fill}
              pointerEvents="none"
            />
          )}
        </React.Fragment>
      );
    });

  const renderStrokeList = (
    keyPrefix: string,
    useInner: boolean,
    propsForPath: (strokePx: number) => React.SVGProps<SVGPathElement>,
    interactive = false
  ) =>
    compiledList.map((geo) => {
      const primaryD = useInner ? geo.innerD : geo.mainD;
      const extras = useInner ? geo.extraInnerArcsD : geo.extraArcsD;
      if (!primaryD) return null;
      const strokePx = getStrokePx(geo.pathId);
      const props = propsForPath(strokePx);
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
          pathBaseWidth={getWidthGrid(geo.pathId)}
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

  const haloProps = (strokePx: number): React.SVGProps<SVGPathElement> => ({
    stroke: backgroundColor,
    strokeWidth: strokePx + Math.max(7, strokePx * 0.34),
    pointerEvents: 'none',
  });

  // 1) 純色實線
  if (line.style === 'solid') {
    return (
      <g data-line-id={line.id}>
        {line.bridgeHalo && renderStrokeList('halo', false, haloProps)}
        {renderStrokeList(
          'solid',
          true,
          (strokePx) => ({
            stroke: line.color,
            strokeWidth: strokePx,
          }),
          true
        )}
        {renderFreeCaps('solid-cap', (strokePx) => strokePx / 2, line.color)}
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
        {line.bridgeHalo && renderStrokeList('halo', false, haloProps)}
        {renderStrokeList(
          'dashed',
          false,
          (strokePx) => ({
            stroke: line.color,
            strokeWidth: strokePx,
            strokeDasharray: `${dashLen} ${gapLen}`,
          }),
          true
        )}
        {renderOverrides()}
        {renderSelectionOutline()}
      </g>
    );
  }

  // 3) 空心雙線（畫布底色內心＋彩色雙邊框，同路線分層合繪使分岔內部無縫連通）
  if (line.style === 'hollow') {
    const hollowCore = canvasPalette.hollowInnerFill;
    return (
      <g data-line-id={line.id}>
        {line.bridgeHalo && renderStrokeList('halo', false, haloProps)}
        {renderStrokeList(
          'hollow-outer',
          true,
          (strokePx) => ({
            stroke: line.color,
            strokeWidth: strokePx,
          }),
          true
        )}
        {renderFreeCaps('hollow-outer-cap', (strokePx) => strokePx / 2, line.color)}
        {renderStrokeList('hollow-inner', true, (strokePx) => ({
          stroke: hollowCore,
          strokeWidth: Math.max(4, strokePx * 0.54),
          pointerEvents: 'none',
        }))}
        {renderFreeCaps(
          'hollow-inner-cap',
          (strokePx) => Math.max(4, strokePx * 0.54) / 2,
          hollowCore
        )}
        {renderOverrides()}
        {renderSelectionOutline()}
      </g>
    );
  }

  // 4) 雙色相間鐵路（黑白相間／紅白相間／自訂雙色＋外框）
  const segPx = Math.max(12, line.stripeLength * GRID_UNIT);

  return (
    <g data-line-id={line.id}>
      {line.bridgeHalo && renderStrokeList('halo', false, haloProps)}
      {renderStrokeList(
        'striped-outline',
        true,
        (strokePx) => ({
          stroke: line.outlineColor,
          strokeWidth: strokePx,
        }),
        true
      )}
      {renderStrokeList('striped-base', true, (strokePx) => ({
        stroke: line.secondaryColor,
        strokeWidth: getStripedMetrics(strokePx).innerWidth,
        pointerEvents: 'none',
      }))}
      {renderStrokeList('striped-dashes', false, (strokePx) => ({
        stroke: line.color,
        strokeWidth: getStripedMetrics(strokePx).innerWidth,
        strokeDasharray: `${segPx} ${segPx}`,
        pointerEvents: 'none',
      }))}
      {renderOverrides()}
      {renderSelectionOutline()}
    </g>
  );
};

/** 渲染多軌同心共線路徑（零斜線錯位、同心圓弧、保留各組成線路特性並支援四種線型混搭） */
const CompositePathGroup: React.FC<{
  path: RailPath;
  compiled: CompiledCompositePathGeometry;
  backgroundColor: string;
  isSelected: boolean;
  onPathPointerDown?: (
    pathId: string,
    lineId: string,
    e: React.PointerEvent<SVGPathElement>
  ) => void;
}> = ({ path, compiled, backgroundColor, isSelected, onPathPointerDown }) => {
  const { spec, lanes, ribbonCenterD, fullRibbonCenterD } = compiled;
  const palette = getCanvasPalette(backgroundColor);
  const haloPx = spec.totalWidthPx + Math.max(7, spec.totalWidthPx * 0.24);
  const hitWidthPx = Math.max(14, spec.totalWidthPx);
  const primaryLineId = spec.lanes.find((l) => l.visible)?.lineId ?? path.lineId;

  const handlePointerDown = onPathPointerDown
    ? (e: React.PointerEvent<SVGPathElement>) =>
        onPathPointerDown(path.id, primaryLineId, e)
    : undefined;

  return (
    <g data-composite-path-id={path.id}>
      {/* 可選：整束共線過橋背景外描邊 */}
      {spec.bridgeHalo && ribbonCenterD && (
        <path
          d={ribbonCenterD}
          fill="none"
          stroke={backgroundColor}
          strokeWidth={haloPx}
          strokeLinejoin="round"
          strokeLinecap="butt"
          pointerEvents="none"
        />
      )}

      {/* 逐條可見子軌道依精準偏移與同心圓弧繪製（保留各自原線色彩與線型） */}
      <g pointerEvents="none">
        {lanes.map(({ lane, d }) => {
          if (!lane.visible || !d) return null;
          return (
            <RawStyledStroke
              key={`comp-lane-${path.id}-${lane.id}-${lane.index}`}
              d={d}
              line={lane.line}
              style={lane.effectiveStyle}
              strokePx={lane.widthPx}
              hollowCore={palette.hollowInnerFill}
            />
          );
        })}
      </g>

      {/* 統一透明寬命中熱區（確保虛線或軌間留縫處依然好點好拖，匯出自動排除） */}
      {fullRibbonCenterD && handlePointerDown && (
        <path
          data-export-exclude="true"
          d={fullRibbonCenterD}
          fill="none"
          stroke="transparent"
          strokeWidth={hitWidthPx}
          strokeLinejoin="round"
          strokeLinecap="butt"
          style={{ cursor: 'pointer' }}
          onPointerDown={handlePointerDown}
        />
      )}

      {/* 選取高亮外暈與中心虛線（匯出自動排除） */}
      {isSelected && fullRibbonCenterD && (
        <g data-export-exclude="true" pointerEvents="none">
          <path
            d={fullRibbonCenterD}
            fill="none"
            stroke={palette.selectionStroke}
            strokeWidth={spec.totalWidthPx + 6}
            strokeLinejoin="round"
            strokeLinecap="butt"
            opacity={0.18}
          />
          <path
            d={fullRibbonCenterD}
            fill="none"
            stroke={palette.selectionStroke}
            strokeWidth={2.2}
            strokeDasharray="6 4"
            strokeLinejoin="round"
            strokeLinecap="butt"
          />
        </g>
      )}
    </g>
  );
};

/** 渲染平交反轉過橋之局部上層路線補丁（純向量，支援單線自由寬度與多軌共線） */
const FlatOverpassPatchStroke: React.FC<{
  patch: FlatOverpassPatch;
  backgroundColor: string;
}> = ({ patch, backgroundColor }) => {
  const hollowCore = getCanvasPalette(backgroundColor).hollowInnerFill;

  if (patch.compositeLanes && patch.compositeLanes.length > 0) {
    return (
      <g>
        {patch.compositeLanes.map((lanePatch, idx) => (
          <RawStyledStroke
            key={`fp-lane-${idx}`}
            d={lanePatch.d}
            line={lanePatch.line}
            style={lanePatch.style}
            strokePx={lanePatch.widthPx}
            hollowCore={hollowCore}
          />
        ))}
      </g>
    );
  }

  const { line, override, widthOverride, d } = patch;
  if (!d) return null;
  const style = override?.style ?? line.style;
  const widthScale = override?.width ?? widthOverride ?? line.width;
  const strokePx = widthScale * GRID_UNIT;

  return (
    <RawStyledStroke
      d={d}
      line={line}
      style={style}
      strokePx={strokePx}
      hollowCore={hollowCore}
      colorOverride={override?.color}
      secondaryColorOverride={override?.secondaryColor}
    />
  );
};

export const LinesLayer: React.FC<LinesLayerProps> = ({
  lines,
  paths,
  settings,
  compositeTemplates,
  crossingPlan,
  selectedPathIds = [],
  onPathPointerDown,
}) => {
  const selectedSet = useMemo(() => new Set(selectedPathIds), [selectedPathIds]);
  const cutMap = crossingPlan?.cutMap;

  const renderItems = useMemo(() => {
    const visibleLines = Object.values(lines).filter((l) => l.visible);
    const singlePathsByLine = new Map<string, RailPath[]>();
    const compositeItems: Array<{
      kind: 'composite';
      zIndex: number;
      tieKey: string;
      path: RailPath;
      compiled: CompiledCompositePathGeometry;
    }> = [];

    for (const p of Object.values(paths)) {
      if (p.points.length < 2) continue;
      const compSpec = resolvePathCompositeSpec(p, compositeTemplates, lines);
      if (compSpec) {
        if (!compSpec.hasVisibleLane) continue;
        const compiled = compileCompositePath(
          p,
          compSpec,
          settings.cornerRadius,
          cutMap?.get(p.id)
        );
        if (compiled) {
          compositeItems.push({
            kind: 'composite',
            zIndex: compSpec.effectiveZIndex,
            tieKey: p.id,
            path: p,
            compiled,
          });
        }
        continue;
      }

      const list = singlePathsByLine.get(p.lineId);
      if (list) list.push(p);
      else singlePathsByLine.set(p.lineId, [p]);
    }

    const singleItems: Array<{
      kind: 'single';
      zIndex: number;
      tieKey: string;
      line: RailLine;
      compiledList: CompiledPathGeometry[];
      pathWidthById: Map<string, number>;
    }> = [];

    for (const line of visibleLines) {
      const linePaths = singlePathsByLine.get(line.id) ?? [];
      if (linePaths.length === 0) continue;
      const compiledList = compileLinePaths(
        linePaths,
        settings.cornerRadius,
        cutMap
      );
      const pathWidthById = new Map<string, number>();
      for (const p of linePaths) {
        pathWidthById.set(
          p.id,
          p.widthOverride !== undefined && Number.isFinite(p.widthOverride)
            ? clampSinglePathWidth(p.widthOverride)
            : line.width
        );
      }
      singleItems.push({
        kind: 'single',
        zIndex: line.zIndex,
        tieKey: line.id,
        line,
        compiledList,
        pathWidthById,
      });
    }

    return [...singleItems, ...compositeItems].sort((a, b) => {
      if (a.zIndex !== b.zIndex) return a.zIndex - b.zIndex;
      if (a.kind !== b.kind) return a.kind === 'single' ? -1 : 1;
      return a.tieKey.localeCompare(b.tieKey);
    });
  }, [lines, paths, compositeTemplates, settings.cornerRadius, cutMap]);

  const flatPatches = crossingPlan?.flatPatches ?? [];
  const bridgeWings = crossingPlan?.bridgeWings ?? [];

  return (
    <g id="layer-lines">
      {renderItems.map((item) =>
        item.kind === 'single' ? (
          <SingleLineGroup
            key={`line-${item.line.id}`}
            line={item.line}
            compiledList={item.compiledList}
            pathWidthById={item.pathWidthById}
            backgroundColor={settings.backgroundColor}
            selectedPathIds={selectedSet}
            onPathPointerDown={onPathPointerDown}
          />
        ) : (
          <CompositePathGroup
            key={`comp-${item.path.id}`}
            path={item.path}
            compiled={item.compiled}
            backgroundColor={settings.backgroundColor}
            isSelected={selectedSet.has(item.path.id)}
            onPathPointerDown={onPathPointerDown}
          />
        )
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


