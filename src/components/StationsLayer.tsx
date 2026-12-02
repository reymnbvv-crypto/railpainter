import React from 'react';
import type {
  LabelAnchor,
  MapSettings,
  RailLine,
  RailPath,
  Station,
  StationGroup,
  TransferFrame,
} from '../types/map';
import { GRID_UNIT } from '../utils/grid';
import {
  buildUnionOutlineEdges,
  computePillGeometry,
  getBoxAnchorLabelLayout,
  getContrastTextColor,
  getHiddenLabelIdsByFrames,
  getPointsBounds,
  getStationGroupMembers,
  GROUP_BORDER_WIDTH,
  GROUP_INNER_DIAMETER,
  GROUP_OUTER_DIAMETER,
  isCollinearPoints,
} from '../utils/groupGeometry';
import { getLinesPassingThroughPoint } from '../utils/stationGeometry';

interface StationsLayerProps {
  stations: Record<string, Station>;
  stationGroups: Record<string, StationGroup>;
  transferFrames: Record<string, TransferFrame>;
  paths: Record<string, RailPath>;
  lines: Record<string, RailLine>;
  settings: MapSettings;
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
  selectionHighlightKind?: 'select' | 'merge' | 'transfer';
  isEraseHover?: boolean;
}> = ({
  station,
  passingLines,
  isSelected,
  selectionHighlightKind = 'select',
  isEraseHover,
}) => {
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
        const textColor = getContrastTextColor(primaryColor);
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
              fill={textColor}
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

  const highlightStroke =
    selectionHighlightKind === 'merge'
      ? '#0D9488'
      : selectionHighlightKind === 'transfer'
        ? '#7C3AED'
        : '#0E62C6';
  const highlightFill =
    selectionHighlightKind === 'merge'
      ? 'rgba(20, 184, 166, 0.22)'
      : selectionHighlightKind === 'transfer'
        ? 'rgba(124, 58, 237, 0.18)'
        : 'none';

  return (
    <>
      {renderCoreShape()}
      {isSelected && (
        <circle
          r={GRID_UNIT * 0.64}
          fill={highlightFill}
          stroke={highlightStroke}
          strokeWidth={selectionHighlightKind === 'select' ? 2 : 2.5}
          strokeDasharray={selectionHighlightKind === 'select' ? '4 3' : undefined}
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
  stationGroups,
  transferFrames,
  paths,
  lines,
  settings,
  selectedStationIds,
  selectedGroupIds,
  selectionHighlightKind = 'select',
  isEraserTool = false,
  hoveredEraseStationId,
  onStationPointerDown,
  onGroupPointerDown,
  onStationHover,
}) => {
  const selectedStationSet = new Set(selectedStationIds);
  const selectedGroupSet = new Set(selectedGroupIds);
  const { hiddenStationIds, hiddenGroupIds } = getHiddenLabelIdsByFrames(
    transferFrames,
    stationGroups
  );

  // 未歸屬任何有效合併站群的獨立單站
  const standaloneStations = Object.values(stations).filter(
    (st) => !st.groupId || !stationGroups[st.groupId]
  );
  const groupList = Object.values(stationGroups);

  const groupHighlightStroke =
    selectionHighlightKind === 'merge'
      ? '#0D9488'
      : selectionHighlightKind === 'transfer'
        ? '#7C3AED'
        : '#0E62C6';
  const groupHighlightFill =
    selectionHighlightKind === 'merge'
      ? 'rgba(20, 184, 166, 0.16)'
      : selectionHighlightKind === 'transfer'
        ? 'rgba(124, 58, 237, 0.14)'
        : 'rgba(14, 98, 198, 0.08)';

  return (
    <g id="layer-stations">
      {/* 1. 獨立單站（1×1） */}
      {standaloneStations.map((st) => {
        const wx = st.x * GRID_UNIT;
        const wy = st.y * GRID_UNIT;
        const passingLines = getLinesPassingThroughPoint(st, paths, lines);
        const isSelected = selectedStationSet.has(st.id);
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
              selectionHighlightKind={selectionHighlightKind}
              isEraseHover={isEraseHover}
            />

            {/* 基礎站名預覽（具白色 Halo 描邊；階段 6 將全面升級為獨立站名標籤引擎） */}
            {st.label.visible &&
              st.label.name &&
              !hiddenStationIds.has(st.id) && (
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

      {/* 2. 合併車站（雙連站／多連站：直線平滑膠囊 ＋ 非直線純向量雙層聯集外框） */}
      {groupList.map((group) => {
        const members = getStationGroupMembers(group, stations);
        if (members.length === 0) return null;

        // 若成員被移線帶動致不再共線，動態降級為雙層聯集法以確保輪廓不斷裂
        const usePill =
          group.shapeMode === 'auto-pill' && isCollinearPoints(members);
        const pill = usePill ? computePillGeometry(members) : null;
        const unionEdges = !usePill ? buildUnionOutlineEdges(members) : [];

        const anyMemberSelected = members.some((st) =>
          selectedStationSet.has(st.id)
        );
        const isGroupSelected =
          selectedGroupSet.has(group.id) ||
          (selectionHighlightKind === 'merge' && anyMemberSelected);

        const bounds = getPointsBounds(members);
        const halfOuter = GROUP_OUTER_DIAMETER / 2;
        const worldBox = bounds
          ? {
              minX: bounds.minX * GRID_UNIT - halfOuter,
              maxX: bounds.maxX * GRID_UNIT + halfOuter,
              minY: bounds.minY * GRID_UNIT - halfOuter,
              maxY: bounds.maxY * GRID_UNIT + halfOuter,
            }
          : null;
        const groupLabelLayout = worldBox
          ? getBoxAnchorLabelLayout(worldBox, group.label.anchor, 8)
          : null;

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
                transform={`translate(${pill.cx}, ${pill.cy}) rotate(${pill.angleDeg})`}
                pointerEvents="none"
              >
                <rect
                  x={-(pill.rectWidth + 12) / 2}
                  y={-(pill.rectHeight + 12) / 2}
                  width={pill.rectWidth + 12}
                  height={pill.rectHeight + 12}
                  rx={(pill.rectHeight + 12) / 2}
                  fill={groupHighlightFill}
                  stroke={groupHighlightStroke}
                  strokeWidth={selectionHighlightKind === 'select' ? 2 : 2.6}
                  strokeDasharray={
                    selectionHighlightKind === 'select' ? '5 3' : undefined
                  }
                />
              </g>
            )}
            {isGroupSelected && !pill && worldBox && (
              <g pointerEvents="none">
                {unionEdges.map(([i, j], idx) => (
                  <line
                    key={`hl-e-${idx}`}
                    x1={members[i].x * GRID_UNIT}
                    y1={members[i].y * GRID_UNIT}
                    x2={members[j].x * GRID_UNIT}
                    y2={members[j].y * GRID_UNIT}
                    stroke={groupHighlightStroke}
                    strokeWidth={GROUP_OUTER_DIAMETER + 10}
                    strokeLinecap="round"
                    opacity={0.22}
                  />
                ))}
                {members.map((st) => (
                  <circle
                    key={`hl-c-${st.id}`}
                    cx={st.x * GRID_UNIT}
                    cy={st.y * GRID_UNIT}
                    r={halfOuter + 5}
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

            {/* 主外框與內填：共線平滑膠囊 vs 非共線純向量雙層聯集 */}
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
                  fill={group.fillColor}
                  stroke={group.borderColor}
                  strokeWidth={GROUP_BORDER_WIDTH}
                />
              </g>
            ) : (
              <>
                {/* 外框層：先統一繪製所有連線與端點圓，形成無接縫向量外輪廓 */}
                <g>
                  {unionEdges.map(([i, j], idx) => (
                    <line
                      key={`outer-e-${idx}`}
                      x1={members[i].x * GRID_UNIT}
                      y1={members[i].y * GRID_UNIT}
                      x2={members[j].x * GRID_UNIT}
                      y2={members[j].y * GRID_UNIT}
                      stroke={group.borderColor}
                      strokeWidth={GROUP_OUTER_DIAMETER}
                      strokeLinecap="round"
                    />
                  ))}
                  {members.map((st) => (
                    <circle
                      key={`outer-c-${st.id}`}
                      cx={st.x * GRID_UNIT}
                      cy={st.y * GRID_UNIT}
                      r={GROUP_OUTER_DIAMETER / 2}
                      fill={group.borderColor}
                    />
                  ))}
                </g>

                {/* 內填層：再統一疊加底色連線與圓，留下均勻俐落的純向量外框 */}
                <g>
                  {unionEdges.map(([i, j], idx) => (
                    <line
                      key={`inner-e-${idx}`}
                      x1={members[i].x * GRID_UNIT}
                      y1={members[i].y * GRID_UNIT}
                      x2={members[j].x * GRID_UNIT}
                      y2={members[j].y * GRID_UNIT}
                      stroke={group.fillColor}
                      strokeWidth={GROUP_INNER_DIAMETER}
                      strokeLinecap="round"
                    />
                  ))}
                  {members.map((st) => (
                    <circle
                      key={`inner-c-${st.id}`}
                      cx={st.x * GRID_UNIT}
                      cy={st.y * GRID_UNIT}
                      r={GROUP_INNER_DIAMETER / 2}
                      fill={group.fillColor}
                    />
                  ))}
                </g>
              </>
            )}

            {/* 內部呈現樣式：純白（不畫）／色點（show-dots）／編號徽章（show-badges） */}
            {group.innerStyle !== 'clean-white' &&
              members.map((st) => {
                const wx = st.x * GRID_UNIT;
                const wy = st.y * GRID_UNIT;
                const passingLines = getLinesPassingThroughPoint(st, paths, lines);
                const primaryColor = passingLines[0]?.color ?? '#475569';
                const secondaryColor = passingLines[1]?.color ?? null;

                if (group.innerStyle === 'show-dots') {
                  return (
                    <g
                      key={`dot-${st.id}`}
                      transform={`translate(${wx}, ${wy})`}
                      pointerEvents="none"
                    >
                      {secondaryColor ? (
                        <>
                          <circle
                            r={7.5}
                            fill={primaryColor}
                            stroke="#FFFFFF"
                            strokeWidth={1.2}
                          />
                          <circle
                            r={3.8}
                            fill={secondaryColor}
                            stroke="#FFFFFF"
                            strokeWidth={1}
                          />
                        </>
                      ) : (
                        <circle r={6.8} fill={primaryColor} />
                      )}
                    </g>
                  );
                }

                // show-badges：於成員站點內繪製高對比圓角路線編號小徽章
                const codeText = (
                  st.badgeCode ||
                  passingLines[0]?.code ||
                  'ST'
                ).slice(0, 4);
                const fontSize =
                  codeText.length >= 4 ? 7.2 : codeText.length === 3 ? 8 : 8.8;
                const textColor = getContrastTextColor(primaryColor);

                return (
                  <g
                    key={`badge-${st.id}`}
                    transform={`translate(${wx}, ${wy})`}
                    pointerEvents="none"
                  >
                    <rect
                      x={-10.5}
                      y={-8.8}
                      width={21}
                      height={17.6}
                      rx={4.8}
                      fill={primaryColor}
                    />
                    <text
                      x={0}
                      y={fontSize * 0.36}
                      textAnchor="middle"
                      fill={textColor}
                      fontSize={fontSize}
                      fontWeight={700}
                      fontFamily="Inter, JetBrains Mono, sans-serif"
                    >
                      {codeText}
                    </text>
                  </g>
                );
              })}

            {/* 橡皮擦模式下允許針對單一成員站點擊擦除（剩 < 2 站時自動解散站群） */}
            {isEraserTool &&
              members.map((st) => {
                const wx = st.x * GRID_UNIT;
                const wy = st.y * GRID_UNIT;
                const isEraseHover = hoveredEraseStationId === st.id;
                return (
                  <g
                    key={`erase-slot-${st.id}`}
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
                    <circle
                      r={halfOuter}
                      fill={isEraseHover ? 'rgba(225, 29, 72, 0.24)' : 'transparent'}
                      stroke={isEraseHover ? '#E11D48' : 'none'}
                      strokeWidth={isEraseHover ? 2.2 : 0}
                    />
                  </g>
                );
              })}

            {/* 合併站共用站名暫時預覽（階段 6 移交 LabelsLayer） */}
            {group.label.visible &&
              group.label.name &&
              groupLabelLayout &&
              !hiddenGroupIds.has(group.id) && (
                <text
                  x={groupLabelLayout.x + group.label.offsetX}
                  y={groupLabelLayout.y + group.label.offsetY}
                  textAnchor={groupLabelLayout.textAnchor}
                  dominantBaseline={groupLabelLayout.baseline}
                  fontSize={group.label.fontSize}
                  fontWeight={group.label.bold ? 700 : 500}
                  fontFamily="Noto Sans TC, Inter, sans-serif"
                  fill="#0F172A"
                  stroke={
                    group.label.haloEnabled ? settings.backgroundColor : 'none'
                  }
                  strokeWidth={
                    group.label.haloEnabled ? group.label.haloWidth : 0
                  }
                  strokeLinejoin="round"
                  style={{ paintOrder: 'stroke fill', pointerEvents: 'none' }}
                >
                  {group.label.name}
                </text>
              )}
          </g>
        );
      })}
    </g>
  );
};

