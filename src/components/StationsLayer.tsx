import React from 'react';
import type {
  LabelAnchor,
  MapSettings,
  RailLine,
  RailPath,
  Station,
} from '../types/map';
import { GRID_UNIT } from '../utils/grid';
import { getLinesPassingThroughPoint } from '../utils/stationGeometry';

interface StationsLayerProps {
  stations: Record<string, Station>;
  paths: Record<string, RailPath>;
  lines: Record<string, RailLine>;
  settings: MapSettings;
  selectedStationIds: string[];
  hoveredEraseStationId?: string | null;
  onStationPointerDown?: (
    stationId: string,
    e: React.PointerEvent<SVGGElement>
  ) => void;
  onStationHover?: (stationId: string | null) => void;
}

/** 依 8 方位計算基本預覽站名位置與對齊方式（階段 6 將擴充直排／斜排／雙語徽章） */
function getSimpleLabelLayout(anchor: LabelAnchor, radius: number) {
  const gap = radius + 6;
  const diag = gap * 0.82;
  switch (anchor) {
    case 'N':
      return { dx: 0, dy: -gap, textAnchor: 'middle' as const, baseline: 'auto' as const };
    case 'S':
      return { dx: 0, dy: gap + 11, textAnchor: 'middle' as const, baseline: 'auto' as const };
    case 'E':
      return { dx: gap, dy: 4, textAnchor: 'start' as const, baseline: 'auto' as const };
    case 'W':
      return { dx: -gap, dy: 4, textAnchor: 'end' as const, baseline: 'auto' as const };
    case 'NE':
      return { dx: diag, dy: -diag, textAnchor: 'start' as const, baseline: 'auto' as const };
    case 'NW':
      return { dx: -diag, dy: -diag, textAnchor: 'end' as const, baseline: 'auto' as const };
    case 'SE':
      return { dx: diag, dy: diag + 10, textAnchor: 'start' as const, baseline: 'auto' as const };
    case 'SW':
      return { dx: -diag, dy: diag + 10, textAnchor: 'end' as const, baseline: 'auto' as const };
  }
}

/** 渲染單一 1×1 車站圖示（共 7 種經典軌道交通樣式，自動支援多線共點轉乘強化） */
export const StationSymbol: React.FC<{
  station: Station;
  passingLines: RailLine[];
  isSelected?: boolean;
  isEraseHover?: boolean;
}> = ({ station, passingLines, isSelected, isEraseHover }) => {
  const primaryColor = passingLines[0]?.color ?? '#1E293B';
  const secondaryColor = passingLines[1]?.color ?? null;
  const isInterchange = passingLines.length >= 2;
  const isTerminus = station.role === 'terminus';

  // 基礎 1×1 尺寸 = GRID_UNIT (32px)，依樣式微調視覺權重
  const outerR = isTerminus ? GRID_UNIT * 0.46 : GRID_UNIT * 0.41;

  const renderCoreShape = () => {
    switch (station.style) {
      case 'circle-black':
        return (
          <>
            {isInterchange && (
              <circle
                r={outerR + 3}
                fill="#FFFFFF"
                stroke="#0F172A"
                strokeWidth={2.4}
              />
            )}
            <circle
              r={outerR}
              fill="#FFFFFF"
              stroke="#0F172A"
              strokeWidth={isTerminus ? 3.4 : 2.8}
            />
            {isInterchange && secondaryColor && (
              <circle r={outerR * 0.36} fill={primaryColor} />
            )}
          </>
        );

      case 'circle-line':
        return (
          <>
            {isInterchange && (
              <circle
                r={outerR + 3.2}
                fill="#FFFFFF"
                stroke="#0F172A"
                strokeWidth={2.2}
              />
            )}
            <circle
              r={outerR}
              fill="#FFFFFF"
              stroke={primaryColor}
              strokeWidth={isTerminus ? 4.2 : 3.5}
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
              stroke="#FFFFFF"
              strokeWidth={2.4}
            />
            {isInterchange && (
              <circle
                r={outerR * 0.42}
                fill="#FFFFFF"
                stroke={secondaryColor ?? '#0F172A'}
                strokeWidth={1.6}
              />
            )}
          </>
        );

      case 'rounded-square': {
        const size = isTerminus ? GRID_UNIT * 0.88 : GRID_UNIT * 0.8;
        return (
          <>
            <rect
              x={-size / 2}
              y={-size / 2}
              width={size}
              height={size}
              rx={6}
              fill="#FFFFFF"
              stroke={isInterchange ? '#0F172A' : primaryColor}
              strokeWidth={3}
            />
            {isInterchange && (
              <rect
                x={-size * 0.24}
                y={-size * 0.24}
                width={size * 0.48}
                height={size * 0.48}
                rx={2.5}
                fill={primaryColor}
              />
            )}
          </>
        );
      }

      case 'badge': {
        const size = GRID_UNIT * 0.92;
        const text = (station.badgeCode || passingLines[0]?.code || 'ST').slice(0, 4);
        const fontSize = text.length >= 4 ? 8.5 : text.length === 3 ? 9.5 : 10.5;
        return (
          <>
            <rect
              x={-size / 2}
              y={-size / 2}
              width={size}
              height={size}
              rx={7}
              fill={primaryColor}
              stroke="#FFFFFF"
              strokeWidth={2}
            />
            <text
              x={0}
              y={fontSize * 0.36}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize={fontSize}
              fontWeight={700}
              fontFamily="Inter, JetBrains Mono, sans-serif"
              pointerEvents="none"
            >
              {text}
            </text>
          </>
        );
      }

      case 'express-hollow':
        return (
          <>
            <circle
              r={outerR + 2}
              fill="#FFFFFF"
              stroke={primaryColor}
              strokeWidth={2.8}
            />
            <circle
              r={outerR * 0.56}
              fill="#FFFFFF"
              stroke={secondaryColor ?? '#0F172A'}
              strokeWidth={2.2}
            />
          </>
        );

      case 'minor':
        return (
          <circle
            r={GRID_UNIT * 0.28}
            fill="#FFFFFF"
            stroke={primaryColor}
            strokeWidth={2.6}
          />
        );
    }
  };

  return (
    <>
      {renderCoreShape()}
      {isSelected && (
        <circle
          r={GRID_UNIT * 0.62}
          fill="none"
          stroke="#0E62C6"
          strokeWidth={2}
          strokeDasharray="4 3"
          pointerEvents="none"
        />
      )}
      {isEraseHover && (
        <circle
          r={GRID_UNIT * 0.62}
          fill="rgba(225, 29, 72, 0.2)"
          stroke="#E11D48"
          strokeWidth={2.2}
          pointerEvents="none"
        />
      )}
    </>
  );
};

export const StationsLayer: React.FC<StationsLayerProps> = ({
  stations,
  paths,
  lines,
  settings,
  selectedStationIds,
  hoveredEraseStationId,
  onStationPointerDown,
  onStationHover,
}) => {
  const selectedSet = new Set(selectedStationIds);
  const stationList = Object.values(stations);

  return (
    <g id="layer-stations">
      {stationList.map((st) => {
        const wx = st.x * GRID_UNIT;
        const wy = st.y * GRID_UNIT;
        const passingLines = getLinesPassingThroughPoint(st, paths, lines);
        const isSelected = selectedSet.has(st.id);
        const isEraseHover = hoveredEraseStationId === st.id;

        const labelRadius =
          st.style === 'minor' ? GRID_UNIT * 0.3 : GRID_UNIT * 0.48;
        const layout = getSimpleLabelLayout(st.label.anchor, labelRadius);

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
              isSelected={isSelected}
              isEraseHover={isEraseHover}
            />

            {/* 階段 4 基礎站名預覽（具白色 Halo 描邊；階段 6 將全面升級為獨立站名標籤引擎） */}
            {st.label.visible && st.label.name && !st.groupId && (
              <text
                x={layout.dx + st.label.offsetX}
                y={layout.dy + st.label.offsetY}
                textAnchor={layout.textAnchor}
                dominantBaseline={layout.baseline}
                fontSize={st.label.fontSize}
                fontWeight={st.label.bold || st.role === 'terminus' ? 700 : 500}
                fontFamily="Noto Sans TC, Inter, sans-serif"
                fill="#0F172A"
                stroke={st.label.haloEnabled ? settings.backgroundColor : 'none'}
                strokeWidth={st.label.haloEnabled ? st.label.haloWidth : 0}
                strokeLinejoin="round"
                style={{ paintOrder: 'stroke fill', pointerEvents: 'none' }}
              >
                {st.label.name}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
};
