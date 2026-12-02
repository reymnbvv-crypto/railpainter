import React, { useMemo } from 'react';
import type { MapSettings, RailLine, RailPath } from '../types/map';
import { GRID_UNIT } from '../utils/grid';
import { compileLinePaths, type CompiledPathGeometry } from '../utils/pathGeometry';

interface LinesLayerProps {
  lines: Record<string, RailLine>;
  paths: Record<string, RailPath>;
  settings: MapSettings;
  selectedPathIds?: string[];
  onPathClick?: (pathId: string, lineId: string, e: React.MouseEvent) => void;
}

/** 計算雙色相間鐵路的框線厚度與內心寬度 */
function getStripedMetrics(strokePx: number) {
  const border = Math.min(3.0, Math.max(1.8, strokePx * 0.11));
  const innerWidth = Math.max(4, strokePx - border * 2);
  return { border, innerWidth };
}

/** 渲染單條路線（同路線全路徑採分層合繪，確保空心雙線／雙色鐵路於道岔交會口無縫連通） */
const SingleLineGroup: React.FC<{
  line: RailLine;
  compiledList: CompiledPathGeometry[];
  backgroundColor: string;
  selectedPathIds: Set<string>;
  onPathClick?: (pathId: string, lineId: string, e: React.MouseEvent) => void;
}> = ({ line, compiledList, backgroundColor, selectedPathIds, onPathClick }) => {
  const strokePx = line.width * GRID_UNIT;
  const haloPx = strokePx + Math.max(7, strokePx * 0.34);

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
            onClick={
              interactive && onPathClick
                ? (e) => onPathClick(geo.pathId, line.id, e)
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
        {selectedPathIds.size > 0 &&
          compiledList
            .filter((g) => selectedPathIds.has(g.pathId))
            .map((g) => (
              <path
                key={`sel-${g.pathId}`}
                d={g.mainD}
                fill="none"
                stroke="#0E62C6"
                strokeWidth={2}
                strokeDasharray="6 4"
                pointerEvents="none"
              />
            ))}
      </g>
    );
  }

  // 2) 虛線（規劃中路線／接駁／渡輪）
  if (line.style === 'dashed') {
    const dashLen = Math.max(8, line.stripeLength * GRID_UNIT * 0.55);
    const gapLen = Math.max(6, dashLen * 0.58);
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
      </g>
    );
  }

  // 3) 空心雙線（白底彩色雙邊框，同路線分層合繪使分岔內部白心無縫連通）
  if (line.style === 'hollow') {
    const innerPx = Math.max(4, strokePx * 0.54);
    return (
      <g data-line-id={line.id}>
        {line.bridgeHalo &&
          renderStrokeList('halo', false, {
            stroke: backgroundColor,
            strokeWidth: haloPx,
            pointerEvents: 'none',
          })}
        {/* 先統一繪製整條路線所有路徑的外框色與自由端圓帽 */}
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
        {/* 再統一疊加內部白色通道，並以 innerD 微延伸消除交會縫隙 */}
        {renderStrokeList('hollow-inner', true, {
          stroke: '#FFFFFF',
          strokeWidth: innerPx,
          pointerEvents: 'none',
        })}
        {renderFreeCaps('hollow-inner-cap', innerPx / 2, '#FFFFFF')}
      </g>
    );
  }

  // 4) 雙色相間鐵路（黑白相間／紅白相間／自訂雙色＋外框）
  const { innerWidth } = getStripedMetrics(strokePx);
  const segPx = Math.max(8, line.stripeLength * GRID_UNIT * 0.52);

  return (
    <g data-line-id={line.id}>
      {line.bridgeHalo &&
        renderStrokeList('halo', false, {
          stroke: backgroundColor,
          strokeWidth: haloPx,
          strokeLinecap: 'butt',
          pointerEvents: 'none',
        })}
      {/* 第 1 層：全路線統一外框色 */}
      {renderStrokeList(
        'striped-outline',
        true,
        {
          stroke: line.outlineColor,
          strokeWidth: strokePx,
          strokeLinecap: 'butt',
        },
        true
      )}
      {/* 第 2 層：全路線統一副色（例如白色）內底，確保道岔無斷層 */}
      {renderStrokeList('striped-base', true, {
        stroke: line.secondaryColor,
        strokeWidth: innerWidth,
        strokeLinecap: 'butt',
        pointerEvents: 'none',
      })}
      {/* 第 3 層：主色（例如黑色／紅色／藍色）交替節段 */}
      {renderStrokeList('striped-dashes', false, {
        stroke: line.color,
        strokeWidth: innerWidth,
        strokeLinecap: 'butt',
        strokeDasharray: `${segPx} ${segPx}`,
        pointerEvents: 'none',
      })}
    </g>
  );
};

export const LinesLayer: React.FC<LinesLayerProps> = ({
  lines,
  paths,
  settings,
  selectedPathIds = [],
  onPathClick,
}) => {
  const selectedSet = useMemo(() => new Set(selectedPathIds), [selectedPathIds]);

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
          ? compileLinePaths(linePaths, settings.cornerRadius)
          : [];
      return { line, compiledList };
    });
  }, [lines, paths, settings.cornerRadius]);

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
            onPathClick={onPathClick}
          />
        ) : null
      )}
    </g>
  );
};
