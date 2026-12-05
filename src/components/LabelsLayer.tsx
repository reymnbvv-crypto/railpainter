import React, { useMemo } from 'react';
import type {
  CompositeTemplate,
  GlobalTriState,
  LabelAnchor,
  LabelAuxIcon,
  MapSettings,
  RailLine,
  RailPath,
  Station,
  StationGroup,
  StationLabel,
  TransferFrame,
} from '../types/map';
import { getCanvasPalette, GRID_UNIT } from '../utils/grid';
import {
  computeTransferFrameWorldBounds,
  getContrastTextColor,
  getHiddenLabelIdsByFrames,
  getTransferFrameTargetsData,
  resolveStationGroupGeometry,
  type WorldBox,
} from '../utils/groupGeometry';
import {
  getLinesPassingThroughPoint,
  getStationStoredLineCode,
  resolveCompositeStationLayout,
  resolveStationLineBadges,
  sortStationPassingLines,
} from '../utils/stationGeometry';

export type LabelEntityKind = 'station' | 'group' | 'transfer-frame';

interface LabelsLayerProps {
  stations: Record<string, Station>;
  stationGroups: Record<string, StationGroup>;
  transferFrames: Record<string, TransferFrame>;
  paths: Record<string, RailPath>;
  lines: Record<string, RailLine>;
  compositeTemplates?: Record<string, CompositeTemplate>;
  settings: MapSettings;
  isSelectTool: boolean;
  selectedStationIds: string[];
  selectedGroupIds: string[];
  selectedFrameIds: string[];
  onLabelPointerDown?: (
    kind: LabelEntityKind,
    entityId: string,
    e: React.PointerEvent<SVGGElement>
  ) => void;
}

interface LineBadgeItem {
  lineId: string;
  code: string;
  color: string;
}

interface LabelRenderItem {
  kind: LabelEntityKind;
  entityId: string;
  label: StationLabel;
  worldBox: WorldBox;
  badges: LineBadgeItem[];
  emphasize: boolean;
  isSelected: boolean;
}

type HAlign = 'start' | 'middle' | 'end';
type VAlign = 'top' | 'middle' | 'bottom';

/** 依實體外接框與 8 方位計算標籤基準點與展開方向 */
function getAnchorPlacement(
  worldBox: WorldBox,
  anchor: LabelAnchor,
  gapPx = 7
): { ax: number; ay: number; hAlign: HAlign; vAlign: VAlign } {
  const cx = (worldBox.minX + worldBox.maxX) / 2;
  const cy = (worldBox.minY + worldBox.maxY) / 2;
  const diag = gapPx * 0.72;

  switch (anchor) {
    case 'N':
      return { ax: cx, ay: worldBox.minY - gapPx, hAlign: 'middle', vAlign: 'bottom' };
    case 'S':
      return { ax: cx, ay: worldBox.maxY + gapPx, hAlign: 'middle', vAlign: 'top' };
    case 'E':
      return { ax: worldBox.maxX + gapPx, ay: cy, hAlign: 'start', vAlign: 'middle' };
    case 'W':
      return { ax: worldBox.minX - gapPx, ay: cy, hAlign: 'end', vAlign: 'middle' };
    case 'NE':
      return {
        ax: worldBox.maxX + diag,
        ay: worldBox.minY - diag * 0.75,
        hAlign: 'start',
        vAlign: 'bottom',
      };
    case 'NW':
      return {
        ax: worldBox.minX - diag,
        ay: worldBox.minY - diag * 0.75,
        hAlign: 'end',
        vAlign: 'bottom',
      };
    case 'SE':
      return {
        ax: worldBox.maxX + diag,
        ay: worldBox.maxY + diag * 0.75,
        hAlign: 'start',
        vAlign: 'top',
      };
    case 'SW':
      return {
        ax: worldBox.minX - diag,
        ay: worldBox.maxY + diag * 0.75,
        hAlign: 'end',
        vAlign: 'top',
      };
  }
}

/** 彙整成員車站群經過之路線並配對最適路線編號徽章（支援共線拆解去重與停靠軌道過濾） */
function resolveLineBadges(
  memberStations: Station[],
  paths: Record<string, RailPath>,
  lines: Record<string, RailLine>,
  compositeTemplates?: Record<string, CompositeTemplate>
): LineBadgeItem[] {
  // 獨立單站：完全依該站自訂之各線編號與顯示順序產生徽章
  if (memberStations.length === 1) {
    const st = memberStations[0];
    const passing = getLinesPassingThroughPoint(
      st,
      paths,
      lines,
      0.08,
      compositeTemplates,
      st.stoppedLaneIds
    );
    return resolveStationLineBadges(st, passing).map((b) => ({
      lineId: b.lineId,
      code: b.code.slice(0, 6),
      color: b.color,
    }));
  }

  // 合併站群／轉乘框：彙整所有成員經過之路線，優先讀取各成員站對應路線的獨立編號
  const passingByStation = new Map<string, RailLine[]>();
  const lineMap = new Map<string, RailLine>();
  for (const st of memberStations) {
    const passing = sortStationPassingLines(
      st,
      getLinesPassingThroughPoint(
        st,
        paths,
        lines,
        0.08,
        compositeTemplates,
        st.stoppedLaneIds
      )
    );
    passingByStation.set(st.id, passing);
    for (const l of passing) {
      lineMap.set(l.id, l);
    }
  }
  const orderedLines = Array.from(lineMap.values()).sort(
    (a, b) => b.zIndex - a.zIndex
  );

  return orderedLines.map((line) => {
    let matchedCode = '';
    for (const st of memberStations) {
      const stPassing = passingByStation.get(st.id) ?? [];
      if (!stPassing.some((l) => l.id === line.id)) continue;
      const stored = getStationStoredLineCode(st, line, stPassing).trim();
      if (stored) {
        matchedCode = stored.toUpperCase();
        break;
      }
    }

    const fallback = (line.code.trim() || line.name.slice(0, 2) || 'ST').toUpperCase();
    const finalCode = (matchedCode || fallback).slice(0, 6);
    return {
      lineId: line.id,
      code: finalCode,
      color: line.color,
    };
  });
}

function computeMetaScale(fontSize: number): number {
  return Math.min(2.4, Math.max(0.72, fontSize / 13));
}

function getBadgePillWidth(code: string, metaScale = 1): number {
  return Math.max(20, Math.round(code.length * 5.6 + 8)) * metaScale;
}

/** 依全域站名字級模式（依各站／等比縮放／統一字級）與單站解除鎖定旗標解析最終生效字級 */
export function resolveEffectiveLabelFontSize(
  label: Pick<StationLabel, 'fontSize' | 'ignoreGlobalFontSize'>,
  settings: MapSettings
): number {
  const safeBase = Number.isFinite(label.fontSize)
    ? Math.min(36, Math.max(8, label.fontSize))
    : 13;
  if (label.ignoreGlobalFontSize) {
    return Math.round(safeBase * 10) / 10;
  }
  if (settings.globalLabelFontSizeMode === 'fixed') {
    const fixed = Number.isFinite(settings.globalLabelFontSize)
      ? Math.min(36, Math.max(8, settings.globalLabelFontSize))
      : 13;
    return Math.round(fixed * 10) / 10;
  }
  if (settings.globalLabelFontSizeMode === 'scale') {
    const scale = Number.isFinite(settings.globalLabelFontScale)
      ? Math.min(2.5, Math.max(0.5, settings.globalLabelFontScale))
      : 1;
    return Math.round(Math.min(48, Math.max(8, safeBase * scale)) * 10) / 10;
  }
  return safeBase;
}

/** 四款極簡純向量附屬轉乘圖示（不使用系統 Emoji，確保匯出與跨系統一致） */
const AuxVectorIcon: React.FC<{
  kind: LabelAuxIcon;
  x: number;
  y: number;
  size?: number;
}> = ({ kind, x, y, size = 14 }) => {
  const scale = size / 16;
  const bg =
    kind === 'airport'
      ? '#0284C7'
      : kind === 'hsr'
        ? '#EA580C'
        : kind === 'rail'
          ? '#334155'
          : '#0D9488';

  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      <rect x={0} y={0} width={16} height={16} rx={3.6} fill={bg} />
      {kind === 'airport' && (
        <path
          d="M8 2.2 L9.2 6.2 L13.4 8.2 L13.4 9.6 L9.2 8.5 L9.1 11.4 L10.8 12.6 L10.8 13.7 L8 12.9 L5.2 13.7 L5.2 12.6 L6.9 11.4 L6.8 8.5 L2.6 9.6 L2.6 8.2 L6.8 6.2 Z"
          fill="#FFFFFF"
        />
      )}
      {kind === 'hsr' && (
        <>
          <path
            d="M2.4 10.6 L12.2 10.6 C13.5 10.6 14 9.7 13.4 8.6 L11.4 5.5 C10.8 4.7 9.9 4.3 8.8 4.3 L2.4 4.3 Z"
            fill="#FFFFFF"
          />
          <path
            d="M8.6 5.6 L10.6 5.6 L11.7 7.4 L8.6 7.4 Z"
            fill={bg}
          />
          <rect x={3.6} y={5.6} width={3.8} height={1.8} rx={0.4} fill={bg} />
          <line
            x1={2.4}
            y1={12.4}
            x2={13.6}
            y2={12.4}
            stroke="#FFFFFF"
            strokeWidth={1.3}
            strokeLinecap="round"
          />
        </>
      )}
      {kind === 'rail' && (
        <>
          <rect x={4} y={2.8} width={8} height={8.4} rx={2} fill="#FFFFFF" />
          <rect x={5.4} y={4.3} width={5.2} height={3} rx={0.7} fill={bg} />
          <circle cx={6} cy={9.3} r={0.85} fill={bg} />
          <circle cx={10} cy={9.3} r={0.85} fill={bg} />
          <path
            d="M5.4 11.4 L4.1 13.4 M10.6 11.4 L11.9 13.4 M4.6 12.6 L11.4 12.6"
            stroke="#FFFFFF"
            strokeWidth={1.25}
            strokeLinecap="round"
          />
        </>
      )}
      {kind === 'ferry' && (
        <>
          <path
            d="M6.2 3.2 L9.8 3.2 L10.2 5.4 L5.8 5.4 Z M4.2 5.4 L11.8 5.4 L12.4 7.8 L3.6 7.8 Z"
            fill="#FFFFFF"
          />
          <path
            d="M2.5 8.2 L13.5 8.2 L12.2 11.1 L3.8 11.1 Z"
            fill="#FFFFFF"
          />
          <path
            d="M2.4 12.8 Q4.2 11.9 6 12.8 T9.8 12.8 T13.6 12.8"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth={1.3}
            strokeLinecap="round"
          />
        </>
      )}
    </g>
  );
};

/** 渲染水平排列之路線編號徽章＋附屬圖示列（依站名字級溫和等比縮放） */
function renderHorizontalMetaRow(
  badges: LineBadgeItem[],
  icons: LabelAuxIcon[],
  hAlign: HAlign,
  rowY: number,
  haloColor: string,
  haloEnabled: boolean,
  metaScale = 1
) {
  const pillH = 14 * metaScale;
  const iconSize = 14 * metaScale;
  const gap = 3 * metaScale;

  const badgeWidths = badges.map((b) => getBadgePillWidth(b.code, metaScale));
  const totalItems = badges.length + icons.length;
  if (totalItems === 0) return null;

  const totalW =
    badgeWidths.reduce((sum, w) => sum + w, 0) +
    icons.length * iconSize +
    Math.max(0, totalItems - 1) * gap;

  let curX =
    hAlign === 'start' ? 0 : hAlign === 'end' ? -totalW : -totalW / 2;

  const elements: React.ReactNode[] = [];

  badges.forEach((b, idx) => {
    const w = badgeWidths[idx];
    const textColor = getContrastTextColor(b.color);
    const fontSize = (b.code.length >= 4 ? 7.8 : 8.5) * metaScale;
    elements.push(
      <g key={`mb-${b.lineId}`} transform={`translate(${curX}, ${rowY})`}>
        <rect
          x={0}
          y={0}
          width={w}
          height={pillH}
          rx={3.6 * metaScale}
          fill={b.color}
          stroke={haloEnabled ? haloColor : 'none'}
          strokeWidth={haloEnabled ? 1.4 * metaScale : 0}
          paintOrder="stroke fill"
        />
        <text
          x={w / 2}
          y={pillH / 2 + fontSize * 0.35}
          textAnchor="middle"
          fill={textColor}
          fontSize={fontSize}
          fontWeight={700}
          fontFamily="Inter, JetBrains Mono, sans-serif"
        >
          {b.code}
        </text>
      </g>
    );
    curX += w + gap;
  });

  icons.forEach((icon, idx) => {
    elements.push(
      <AuxVectorIcon
        key={`mi-${icon}-${idx}`}
        kind={icon}
        x={curX}
        y={rowY}
        size={iconSize}
      />
    );
    curX += iconSize + gap;
  });

  return <g>{elements}</g>;
}

/** 渲染垂直堆疊之路線編號徽章＋附屬圖示（用於直排站名，依站名字級溫和等比縮放） */
function renderVerticalMetaColumn(
  badges: LineBadgeItem[],
  icons: LabelAuxIcon[],
  colX: number,
  startY: number,
  haloColor: string,
  haloEnabled: boolean,
  metaScale = 1
) {
  const pillH = 14 * metaScale;
  const iconSize = 14 * metaScale;
  const gap = 2.5 * metaScale;
  let curY = startY;
  const elements: React.ReactNode[] = [];

  badges.forEach((b) => {
    const w = getBadgePillWidth(b.code, metaScale);
    const textColor = getContrastTextColor(b.color);
    const fontSize = (b.code.length >= 4 ? 7.8 : 8.5) * metaScale;
    elements.push(
      <g
        key={`vmb-${b.lineId}`}
        transform={`translate(${colX - w / 2}, ${curY})`}
      >
        <rect
          x={0}
          y={0}
          width={w}
          height={pillH}
          rx={3.6 * metaScale}
          fill={b.color}
          stroke={haloEnabled ? haloColor : 'none'}
          strokeWidth={haloEnabled ? 1.4 * metaScale : 0}
          paintOrder="stroke fill"
        />
        <text
          x={w / 2}
          y={pillH / 2 + fontSize * 0.35}
          textAnchor="middle"
          fill={textColor}
          fontSize={fontSize}
          fontWeight={700}
          fontFamily="Inter, JetBrains Mono, sans-serif"
        >
          {b.code}
        </text>
      </g>
    );
    curY += pillH + gap;
  });

  if (icons.length > 0) {
    const iconsTotalW =
      icons.length * iconSize + Math.max(0, icons.length - 1) * gap;
    let ix = colX - iconsTotalW / 2;
    icons.forEach((icon, idx) => {
      elements.push(
        <AuxVectorIcon
          key={`vmi-${icon}-${idx}`}
          kind={icon}
          x={ix}
          y={curY}
          size={iconSize}
        />
      );
      ix += iconSize + gap;
    });
  }

  return <g>{elements}</g>;
}

/** 依全域三段式覆寫設定（依各站／全開／全關）解析最終生效布林值 */
function resolveGlobalTriFlag(mode: GlobalTriState, localValue: boolean): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return localValue;
}

/** 渲染單一水平／斜排文字區塊（含徽章＋附屬圖示、主站名、雙語副站名與白色 Halo） */
function renderHorizontalBlock(
  item: LabelRenderItem,
  settings: MapSettings,
  hAlign: HAlign,
  vAlign: VAlign
) {
  const { label, badges, emphasize } = item;
  const showBadges = resolveGlobalTriFlag(
    settings.globalLineBadges,
    label.showLineBadges
  );
  const isBold = resolveGlobalTriFlag(
    settings.globalLabelBold,
    label.bold || emphasize
  );
  const haloEnabled = resolveGlobalTriFlag(
    settings.globalLabelHalo,
    label.haloEnabled
  );
  const activeBadges = showBadges ? badges : [];
  const hasMeta = activeBadges.length > 0 || label.icons.length > 0;
  const showSub = settings.showSubNames && Boolean(label.subName.trim());

  const fontSize = resolveEffectiveLabelFontSize(label, settings);
  const metaScale = computeMetaScale(fontSize);
  const subFontSize = Math.max(7.5, Math.round(fontSize * 0.74 * 10) / 10);

  const metaH = hasMeta ? 17 * metaScale : 0;
  const nameH = fontSize * 1.18;
  const subH = showSub ? subFontSize * 1.24 : 0;
  const totalH = metaH + nameH + subH;

  const blockTopY =
    vAlign === 'top' ? 0 : vAlign === 'bottom' ? -totalH : -totalH / 2;

  const metaY = blockTopY;
  const nameBaselineY = blockTopY + metaH + fontSize * 0.92;
  const subBaselineY = blockTopY + metaH + nameH + subFontSize * 0.9;

  const palette = getCanvasPalette(settings.backgroundColor);
  const haloBoost = Math.max(1, fontSize / Math.max(8, label.fontSize));
  const baseHaloW = Math.max(1.5, (label.haloWidth || 3.5) * haloBoost);
  const haloStroke = haloEnabled ? settings.backgroundColor : 'none';
  const haloWidth = haloEnabled ? baseHaloW : 0;
  const subHaloWidth = haloEnabled ? Math.max(1.6, baseHaloW * 0.78) : 0;

  return (
    <>
      {hasMeta &&
        renderHorizontalMetaRow(
          activeBadges,
          label.icons,
          hAlign,
          metaY,
          settings.backgroundColor,
          haloEnabled,
          metaScale
        )}

      <text
        x={0}
        y={nameBaselineY}
        textAnchor={hAlign}
        fontSize={fontSize}
        fontWeight={isBold ? 700 : 500}
        fontFamily="Noto Sans TC, Inter, sans-serif"
        fill={palette.labelPrimary}
        stroke={haloStroke}
        strokeWidth={haloWidth}
        strokeLinejoin="round"
        paintOrder="stroke fill"
        style={{ paintOrder: 'stroke fill' }}
      >
        {label.name}
      </text>

      {showSub && (
        <text
          x={0}
          y={subBaselineY}
          textAnchor={hAlign}
          fontSize={subFontSize}
          fontWeight={500}
          fontFamily="Inter, Noto Sans TC, sans-serif"
          fill={palette.labelSecondary}
          stroke={haloStroke}
          strokeWidth={subHaloWidth}
          strokeLinejoin="round"
          paintOrder="stroke fill"
          style={{ paintOrder: 'stroke fill' }}
        >
          {label.subName}
        </text>
      )}
    </>
  );
}

/** 渲染逐字 <tspan> 精準直排區塊（不依賴 CSS writing-mode，保證跨瀏覽器與 PNG 匯出 100% 一致） */
function renderVerticalBlock(
  item: LabelRenderItem,
  settings: MapSettings,
  hAlign: HAlign,
  vAlign: VAlign
) {
  const { label, badges, emphasize } = item;
  const showBadges = resolveGlobalTriFlag(
    settings.globalLineBadges,
    label.showLineBadges
  );
  const isBold = resolveGlobalTriFlag(
    settings.globalLabelBold,
    label.bold || emphasize
  );
  const haloEnabled = resolveGlobalTriFlag(
    settings.globalLabelHalo,
    label.haloEnabled
  );
  const activeBadges = showBadges ? badges : [];
  const hasIcons = label.icons.length > 0;
  const showSub = settings.showSubNames && Boolean(label.subName.trim());

  const chars = Array.from(label.name);
  const fontSize = resolveEffectiveLabelFontSize(label, settings);
  const metaScale = computeMetaScale(fontSize);
  const charStep = fontSize * 1.08;
  const subFontSize = Math.max(7, Math.round(fontSize * 0.7 * 10) / 10);

  const badgeRowsH = activeBadges.length * (16.5 * metaScale);
  const iconRowH = hasIcons ? 16.5 * metaScale : 0;
  const metaH =
    badgeRowsH + iconRowH + (badgeRowsH + iconRowH > 0 ? 3 * metaScale : 0);
  const textColH = chars.length * charStep;
  const totalH = metaH + textColH;

  const maxBadgeW = activeBadges.reduce(
    (acc, b) => Math.max(acc, getBadgePillWidth(b.code, metaScale)),
    0
  );
  const iconRowW = hasIcons ? label.icons.length * (16.5 * metaScale) : 0;
  const colHalfW = Math.max(fontSize * 0.65, maxBadgeW / 2, iconRowW / 2);

  const colX =
    hAlign === 'start' ? colHalfW : hAlign === 'end' ? -colHalfW : 0;

  const blockTopY =
    vAlign === 'top' ? 0 : vAlign === 'bottom' ? -totalH : -totalH / 2;

  const metaStartY = blockTopY;
  const firstCharBaselineY = blockTopY + metaH + fontSize * 0.92;

  const palette = getCanvasPalette(settings.backgroundColor);
  const haloBoost = Math.max(1, fontSize / Math.max(8, label.fontSize));
  const baseHaloW = Math.max(1.5, (label.haloWidth || 3.5) * haloBoost);
  const haloStroke = haloEnabled ? settings.backgroundColor : 'none';
  const haloWidth = haloEnabled ? baseHaloW : 0;
  const subHaloWidth = haloEnabled ? Math.max(1.6, baseHaloW * 0.75) : 0;

  // 英文副站名於直排中緊貼右側旋轉 90° 展開
  const subX = colX + fontSize * 0.68;
  const subY = blockTopY + metaH + 2;

  return (
    <>
      {metaH > 0 &&
        renderVerticalMetaColumn(
          activeBadges,
          label.icons,
          colX,
          metaStartY,
          settings.backgroundColor,
          haloEnabled,
          metaScale
        )}

      <text
        x={colX}
        y={firstCharBaselineY}
        textAnchor="middle"
        fontSize={fontSize}
        fontWeight={isBold ? 700 : 500}
        fontFamily="Noto Sans TC, Inter, sans-serif"
        fill={palette.labelPrimary}
        stroke={haloStroke}
        strokeWidth={haloWidth}
        strokeLinejoin="round"
        paintOrder="stroke fill"
        style={{ paintOrder: 'stroke fill' }}
      >
        {chars.map((ch, idx) => (
          <tspan key={`ch-${idx}`} x={colX} dy={idx === 0 ? 0 : charStep}>
            {ch}
          </tspan>
        ))}
      </text>

      {showSub && (
        <text
          transform={`translate(${subX}, ${subY}) rotate(90)`}
          x={0}
          y={0}
          textAnchor="start"
          fontSize={subFontSize}
          fontWeight={500}
          fontFamily="Inter, Noto Sans TC, sans-serif"
          fill={palette.labelSecondary}
          stroke={haloStroke}
          strokeWidth={subHaloWidth}
          strokeLinejoin="round"
          paintOrder="stroke fill"
          style={{ paintOrder: 'stroke fill' }}
        >
          {label.subName}
        </text>
      )}
    </>
  );
}

export const LabelsLayer: React.FC<LabelsLayerProps> = ({
  stations,
  stationGroups,
  transferFrames,
  paths,
  lines,
  compositeTemplates,
  settings,
  isSelectTool,
  selectedStationIds,
  selectedGroupIds,
  selectedFrameIds,
  onLabelPointerDown,
}) => {
  const items = useMemo(() => {
    if (!settings.showStationNames) return [];
    const selectedStationSet = new Set(selectedStationIds);
    const selectedGroupSet = new Set(selectedGroupIds);
    const selectedFrameSet = new Set(selectedFrameIds);
    const { hiddenStationIds, hiddenGroupIds } = getHiddenLabelIdsByFrames(
      transferFrames,
      stationGroups
    );

    const list: LabelRenderItem[] = [];

    // 1) 獨立單站標籤（未屬於合併站群，且未被共名轉乘框涵蓋）
    for (const st of Object.values(stations)) {
      if (st.groupId && stationGroups[st.groupId]) continue;
      if (hiddenStationIds.has(st.id)) continue;
      if (!st.label.visible || !st.label.name.trim()) continue;

      const badges = resolveLineBadges([st], paths, lines, compositeTemplates);
      const compLayout = resolveCompositeStationLayout(
        st,
        paths,
        lines,
        compositeTemplates
      );
      let worldBox: WorldBox;
      if (
        compLayout &&
        (compLayout.mode !== 'single' || compLayout.isSingleStoppedLane)
      ) {
        worldBox = compLayout.worldBox;
      } else {
        const r =
          st.style === 'minor'
            ? GRID_UNIT * 0.3
            : st.style === 'interchange-ring'
              ? GRID_UNIT * (st.role === 'terminus' ? 0.6 : 0.56)
              : st.style === 'badge' && badges.length >= 2
                ? GRID_UNIT * (st.role === 'terminus' ? 0.6 : 0.56)
                : st.role === 'terminus'
                  ? GRID_UNIT * 0.5
                  : GRID_UNIT * 0.46;
        const wx = st.x * GRID_UNIT;
        const wy = st.y * GRID_UNIT;
        worldBox = { minX: wx - r, maxX: wx + r, minY: wy - r, maxY: wy + r };
      }

      list.push({
        kind: 'station',
        entityId: st.id,
        label: st.label,
        worldBox,
        badges,
        emphasize: st.role === 'terminus',
        isSelected: selectedStationSet.has(st.id),
      });
    }

    // 2) 合併車站（StationGroup）共用標籤（未被共名轉乘框涵蓋）
    for (const group of Object.values(stationGroups)) {
      if (hiddenGroupIds.has(group.id)) continue;
      if (!group.label.visible || !group.label.name.trim()) continue;

      const resolvedGroup = resolveStationGroupGeometry(
        group,
        stations,
        paths,
        lines,
        compositeTemplates
      );
      if (!resolvedGroup) continue;

      list.push({
        kind: 'group',
        entityId: group.id,
        label: group.label,
        worldBox: resolvedGroup.worldBox,
        badges: resolveLineBadges(
          resolvedGroup.members,
          paths,
          lines,
          compositeTemplates
        ),
        emphasize: true,
        isSelected: selectedGroupSet.has(group.id),
      });
    }

    // 3) 共名轉乘框（sharedLabel: true）統一標籤
    for (const frame of Object.values(transferFrames)) {
      if (!frame.sharedLabel || !frame.label?.visible || !frame.label.name.trim()) {
        continue;
      }
      const box = computeTransferFrameWorldBounds(
        frame,
        stations,
        stationGroups,
        paths,
        lines,
        compositeTemplates
      );
      if (!box) continue;
      const targets = getTransferFrameTargetsData(
        frame,
        stations,
        stationGroups,
        paths,
        lines,
        compositeTemplates
      );
      const allMembers = targets.flatMap((t) => t.memberStations);

      list.push({
        kind: 'transfer-frame',
        entityId: frame.id,
        label: frame.label,
        worldBox: box,
        badges: resolveLineBadges(allMembers, paths, lines, compositeTemplates),
        emphasize: true,
        isSelected: selectedFrameSet.has(frame.id),
      });
    }

    return list;
  }, [
    settings.showStationNames,
    stations,
    stationGroups,
    transferFrames,
    paths,
    lines,
    compositeTemplates,
    selectedStationIds,
    selectedGroupIds,
    selectedFrameIds,
  ]);

  return (
    <g
      id="layer-labels"
      style={{
        userSelect: 'none',
        pointerEvents: isSelectTool ? 'auto' : 'none',
      }}
    >
      {items.map((item) => {
        const { label } = item;
        const effectiveFontSize = resolveEffectiveLabelFontSize(label, settings);
        const baseGap = item.kind === 'transfer-frame' ? 9 : 7;
        const gapPx = baseGap + Math.max(0, (effectiveFontSize - 13) * 0.18);
        const placement = getAnchorPlacement(item.worldBox, label.anchor, gapPx);
        const tx = placement.ax + label.offsetX;
        const ty = placement.ay + label.offsetY;

        const hasOffset =
          Math.abs(label.offsetX) > 3 || Math.abs(label.offsetY) > 3;

        let content: React.ReactNode;
        if (label.orientation === 'vertical') {
          content = renderVerticalBlock(
            item,
            settings,
            placement.hAlign,
            placement.vAlign
          );
        } else if (
          label.orientation === 'diag-45' ||
          label.orientation === 'diag-neg45'
        ) {
          const deg = label.orientation === 'diag-45' ? -45 : 45;
          const diagHAlign: HAlign =
            label.orientation === 'diag-45'
              ? ['N', 'NE', 'E', 'SE'].includes(label.anchor)
                ? 'start'
                : 'end'
              : ['E', 'SE', 'S', 'NE'].includes(label.anchor)
                ? 'start'
                : 'end';
          content = (
            <g transform={`rotate(${deg})`}>
              {renderHorizontalBlock(item, settings, diagHAlign, 'middle')}
            </g>
          );
        } else {
          content = renderHorizontalBlock(
            item,
            settings,
            placement.hAlign,
            placement.vAlign
          );
        }

        return (
          <g
            key={`lbl-${item.kind}-${item.entityId}`}
            data-label-kind={item.kind}
            data-label-entity-id={item.entityId}
            transform={`translate(${tx}, ${ty})`}
            style={{
              cursor: isSelectTool ? 'grab' : 'default',
            }}
            onPointerDown={
              isSelectTool && onLabelPointerDown
                ? (e) => onLabelPointerDown(item.kind, item.entityId, e)
                : undefined
            }
          >
            {/* 選取且已手動拖曳偏移時顯示輕巧定位原點指示點 */}
            {item.isSelected && hasOffset && (
              <circle
                data-export-exclude="true"
                cx={0}
                cy={0}
                r={2.5}
                fill={getCanvasPalette(settings.backgroundColor).selectionStroke}
                opacity={0.85}
                pointerEvents="none"
              />
            )}
            {content}
          </g>
        );
      })}
    </g>
  );
};
