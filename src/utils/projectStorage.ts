import { createDefaultLabel, createStarterLines } from '../data/presets';
import type {
  BackdropShape,
  BackdropShapeKind,
  CompositeAlignmentMode,
  CompositeAlignmentOverride,
  CompositeLane,
  CompositeSpec,
  CompositeStationMode,
  CompositeTemplate,
  CrossingOverride,
  CrossingVisualStyle,
  GlobalLabelFontSizeMode,
  GlobalTriState,
  LabelAnchor,
  LabelAuxIcon,
  LabelOrientation,
  LegendLayoutMode,
  LegendLineWidthMode,
  LineVisualStyle,
  LineWidthScale,
  MapSettings,
  MapThemePreset,
  MapWidgetCardStyle,
  MapWidgetsConfig,
  NorthArrowStyle,
  ProjectData,
  RailLine,
  RailPath,
  Station,
  StationGroup,
  StationGroupInnerStyle,
  StationLabel,
  StationRole,
  StationVisualStyle,
  TextAnnotation,
  TextAnnotationAlign,
  TransferFrame,
  TransferFrameType,
} from '../types/map';
import {
  clampCompositeLaneGap,
  clampCompositeLaneWidth,
  clampSinglePathWidth,
} from './compositeGeometry';
import { createId } from './grid';
import { createDefaultMapWidgets } from './widgetGeometry';

/** localStorage 自動暫存鍵名 */
export const AUTOSAVE_STORAGE_KEY = 'railpainter_autosave_v1';

const MAX_IMPORT_FILE_BYTES = 25 * 1024 * 1024; // 25 MB 防呆上限

const VALID_LINE_WIDTHS: LineWidthScale[] = [1, 0.85, 0.7, 0.5];
const VALID_COMPOSITE_ALIGNMENTS: CompositeAlignmentMode[] = [
  'center',
  'left-edge',
  'right-edge',
  'lane',
];
const VALID_COMPOSITE_STATION_MODES: CompositeStationMode[] = [
  'dotted-pill',
  'clean-pill',
  'single',
];
const VALID_GLOBAL_TRI_STATES: GlobalTriState[] = ['follow', 'on', 'off'];
const VALID_GLOBAL_FONT_SIZE_MODES: GlobalLabelFontSizeMode[] = [
  'follow',
  'scale',
  'fixed',
];
const VALID_CROSSING_STYLES: CrossingVisualStyle[] = ['gap', 'wings', 'flat'];
const VALID_LINE_STYLES: LineVisualStyle[] = ['solid', 'striped', 'hollow', 'dashed'];
const VALID_STATION_STYLES: StationVisualStyle[] = [
  'circle-black',
  'interchange-ring',
  'circle-line',
  'solid',
  'rounded-square',
  'badge',
  'express-hollow',
  'minor',
];
const VALID_STATION_ROLES: StationRole[] = ['normal', 'terminus', 'express'];
const VALID_LABEL_ANCHORS: LabelAnchor[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const VALID_LABEL_ORIENTATIONS: LabelOrientation[] = [
  'horizontal',
  'vertical',
  'diag-45',
  'diag-neg45',
];
const VALID_LABEL_ICONS: LabelAuxIcon[] = ['airport', 'hsr', 'rail', 'ferry'];
const VALID_GROUP_INNER_STYLES: StationGroupInnerStyle[] = [
  'clean-white',
  'show-dots',
  'show-badges',
];
const VALID_TRANSFER_FRAME_TYPES: TransferFrameType[] = [
  'box-solid',
  'box-dashed',
  'tinted-zone',
  'connector-tube',
  'connector-dashed',
];
const VALID_THEME_PRESETS: MapThemePreset[] = ['taipei', 'tokyo', 'mtr', 'minimal'];
const VALID_LEGEND_LAYOUTS: LegendLayoutMode[] = [
  '1-col',
  '2-col',
  '3-col',
  'horizontal',
];
const VALID_LEGEND_LINE_WIDTH_MODES: LegendLineWidthMode[] = [
  'uniform',
  'proportional',
];
const VALID_WIDGET_CARD_STYLES: MapWidgetCardStyle[] = [
  'card',
  'minimal',
  'accent',
];
const VALID_NORTH_ARROW_STYLES: NorthArrowStyle[] = [
  'classic',
  'minimal',
  'compass',
];
const VALID_ANNOTATION_ALIGNS: TextAnnotationAlign[] = ['left', 'center', 'right'];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function normalizeCompositeSpec(
  raw: unknown,
  lines: Record<string, RailLine>
): CompositeSpec | null {
  if (!isPlainObject(raw) || !Array.isArray(raw.lanes)) return null;
  const lanes: CompositeLane[] = [];
  for (const item of raw.lanes) {
    if (!isPlainObject(item)) continue;
    if (typeof item.lineId !== 'string' || !lines[item.lineId]) continue;
    const id =
      typeof item.id === 'string' && item.id.trim()
        ? item.id
        : createId('lane');
    const width = clampCompositeLaneWidth(
      isFiniteNumber(item.width) ? item.width : lines[item.lineId].width
    );
    const styleOverride = VALID_LINE_STYLES.includes(
      item.styleOverride as LineVisualStyle
    )
      ? (item.styleOverride as LineVisualStyle)
      : undefined;
    lanes.push({
      id,
      lineId: item.lineId,
      width,
      ...(styleOverride ? { styleOverride } : {}),
    });
  }
  if (lanes.length < 2) return null;

  const alignment: CompositeAlignmentMode = VALID_COMPOSITE_ALIGNMENTS.includes(
    raw.alignment as CompositeAlignmentMode
  )
    ? (raw.alignment as CompositeAlignmentMode)
    : 'center';
  const alignmentLaneIndex = isFiniteNumber(raw.alignmentLaneIndex)
    ? Math.max(0, Math.min(lanes.length - 1, Math.floor(raw.alignmentLaneIndex)))
    : undefined;
  const lateralOffset = isFiniteNumber(raw.lateralOffset)
    ? Math.max(-6, Math.min(6, Math.round(raw.lateralOffset * 100) / 100))
    : undefined;

  return {
    lanes,
    laneGap: clampCompositeLaneGap(isFiniteNumber(raw.laneGap) ? raw.laneGap : 0),
    alignment,
    ...(alignmentLaneIndex !== undefined ? { alignmentLaneIndex } : {}),
    ...(lateralOffset !== undefined && Math.abs(lateralOffset) > 1e-4
      ? { lateralOffset }
      : {}),
  };
}

function normalizeCompositeAlignmentOverride(
  raw: unknown
): CompositeAlignmentOverride | null {
  if (!isPlainObject(raw)) return null;
  const alignment: CompositeAlignmentMode = VALID_COMPOSITE_ALIGNMENTS.includes(
    raw.alignment as CompositeAlignmentMode
  )
    ? (raw.alignment as CompositeAlignmentMode)
    : 'center';
  const alignmentLaneIndex = isFiniteNumber(raw.alignmentLaneIndex)
    ? Math.max(0, Math.floor(raw.alignmentLaneIndex))
    : undefined;
  const lateralOffset = isFiniteNumber(raw.lateralOffset)
    ? Math.max(-6, Math.min(6, Math.round(raw.lateralOffset * 100) / 100))
    : undefined;
  return {
    alignment,
    ...(alignmentLaneIndex !== undefined ? { alignmentLaneIndex } : {}),
    ...(lateralOffset !== undefined && Math.abs(lateralOffset) > 1e-4
      ? { lateralOffset }
      : {}),
  };
}

function normalizeLabel(raw: unknown, fallbackName = '新車站'): StationLabel {
  const base = createDefaultLabel(fallbackName);
  if (!isPlainObject(raw)) return base;

  const anchor = VALID_LABEL_ANCHORS.includes(raw.anchor as LabelAnchor)
    ? (raw.anchor as LabelAnchor)
    : base.anchor;
  const orientation = VALID_LABEL_ORIENTATIONS.includes(
    raw.orientation as LabelOrientation
  )
    ? (raw.orientation as LabelOrientation)
    : base.orientation;
  const icons = Array.isArray(raw.icons)
    ? raw.icons.filter((icon): icon is LabelAuxIcon =>
        VALID_LABEL_ICONS.includes(icon as LabelAuxIcon)
      )
    : base.icons;

  return {
    name: typeof raw.name === 'string' ? raw.name : base.name,
    subName: typeof raw.subName === 'string' ? raw.subName : base.subName,
    showLineBadges:
      typeof raw.showLineBadges === 'boolean'
        ? raw.showLineBadges
        : base.showLineBadges,
    icons,
    anchor,
    offsetX: isFiniteNumber(raw.offsetX) ? raw.offsetX : base.offsetX,
    offsetY: isFiniteNumber(raw.offsetY) ? raw.offsetY : base.offsetY,
    orientation,
    fontSize: isFiniteNumber(raw.fontSize)
      ? Math.min(36, Math.max(8, raw.fontSize))
      : base.fontSize,
    ...(raw.ignoreGlobalFontSize === true ? { ignoreGlobalFontSize: true } : {}),
    bold: typeof raw.bold === 'boolean' ? raw.bold : base.bold,
    haloEnabled:
      typeof raw.haloEnabled === 'boolean' ? raw.haloEnabled : base.haloEnabled,
    haloWidth: isFiniteNumber(raw.haloWidth)
      ? Math.min(10, Math.max(0, raw.haloWidth))
      : base.haloWidth,
    visible: typeof raw.visible === 'boolean' ? raw.visible : base.visible,
  };
}

/** 建立空白畫布專案（保留預設起始路線以便立即開畫，不含既有路徑與車站） */
export function createBlankProject(): ProjectData {
  return {
    version: 1,
    settings: {
      projectName: '未命名軌道線網圖',
      backgroundColor: '#FAFBFD',
      showGrid: true,
      gridStyle: 'lines',
      cornerRadius: 0.75,
      showStationNames: true,
      showSubNames: true,
      globalLineBadges: 'follow',
      globalLabelBold: 'follow',
      globalLabelHalo: 'follow',
      globalLabelFontSizeMode: 'follow',
      globalLabelFontScale: 1,
      globalLabelFontSize: 13,
      showCrossings: true,
      defaultCrossingStyle: 'gap',
      crossingGap: 0.18,
      lockBackdrop: false,
      moveStationsWithLine: true,
      themePreset: 'taipei',
    },
    lines: createStarterLines(),
    paths: {},
    stations: {},
    stationGroups: {},
    transferFrames: {},
    crossingOverrides: {},
    backdropShapes: {},
    mapWidgets: createDefaultMapWidgets('未命名軌道線網圖'),
    textAnnotations: {},
    compositeTemplates: {},
  };
}

export type ProjectValidationResult =
  | { ok: true; project: ProjectData }
  | { ok: false; error: string };

/**
 * 驗證並正規化外部匯入或 localStorage 讀取的專案資料。
 * 對缺漏之次要欄位自動補齊預設值，對核心結構錯誤回傳友善中文說明，避免介面崩潰。
 */
export function validateAndNormalizeProject(raw: unknown): ProjectValidationResult {
  if (!isPlainObject(raw)) {
    return { ok: false, error: '專案檔格式無效：根節點必須為 JSON 物件。' };
  }

  if (!isFiniteNumber(raw.version)) {
    return { ok: false, error: '專案檔缺少有效的 version 版本欄位。' };
  }
  if (raw.version < 1 || raw.version > 3) {
    return {
      ok: false,
      error: `不支援的專案檔版本 (v${raw.version})，請使用 RailPainter 相容檔案。`,
    };
  }

  if (!isPlainObject(raw.settings)) {
    return { ok: false, error: '專案檔缺少有效的 settings 全域設定欄位。' };
  }
  if (!isPlainObject(raw.lines)) {
    return { ok: false, error: '專案檔缺少有效的 lines 路線資料。' };
  }
  if (!isPlainObject(raw.paths)) {
    return { ok: false, error: '專案檔缺少有效的 paths 路徑資料。' };
  }
  if (!isPlainObject(raw.stations)) {
    return { ok: false, error: '專案檔缺少有效的 stations 車站資料。' };
  }

  const rawSettings = raw.settings;
  const settings: MapSettings = {
    projectName:
      typeof rawSettings.projectName === 'string' && rawSettings.projectName.trim()
        ? rawSettings.projectName
        : '未命名軌道線網圖',
    backgroundColor:
      typeof rawSettings.backgroundColor === 'string' && rawSettings.backgroundColor
        ? rawSettings.backgroundColor
        : '#FAFBFD',
    showGrid: typeof rawSettings.showGrid === 'boolean' ? rawSettings.showGrid : true,
    gridStyle: rawSettings.gridStyle === 'dots' ? 'dots' : 'lines',
    cornerRadius: isFiniteNumber(rawSettings.cornerRadius)
      ? Math.min(1.4, Math.max(0, rawSettings.cornerRadius))
      : 0.75,
    showStationNames:
      typeof rawSettings.showStationNames === 'boolean'
        ? rawSettings.showStationNames
        : true,
    showSubNames:
      typeof rawSettings.showSubNames === 'boolean' ? rawSettings.showSubNames : true,
    globalLineBadges: VALID_GLOBAL_TRI_STATES.includes(
      rawSettings.globalLineBadges as GlobalTriState
    )
      ? (rawSettings.globalLineBadges as GlobalTriState)
      : 'follow',
    globalLabelBold: VALID_GLOBAL_TRI_STATES.includes(
      rawSettings.globalLabelBold as GlobalTriState
    )
      ? (rawSettings.globalLabelBold as GlobalTriState)
      : 'follow',
    globalLabelHalo: VALID_GLOBAL_TRI_STATES.includes(
      rawSettings.globalLabelHalo as GlobalTriState
    )
      ? (rawSettings.globalLabelHalo as GlobalTriState)
      : 'follow',
    globalLabelFontSizeMode: VALID_GLOBAL_FONT_SIZE_MODES.includes(
      rawSettings.globalLabelFontSizeMode as GlobalLabelFontSizeMode
    )
      ? (rawSettings.globalLabelFontSizeMode as GlobalLabelFontSizeMode)
      : 'follow',
    globalLabelFontScale: isFiniteNumber(rawSettings.globalLabelFontScale)
      ? Math.round(Math.min(2.5, Math.max(0.5, rawSettings.globalLabelFontScale)) * 100) /
        100
      : 1,
    globalLabelFontSize: isFiniteNumber(rawSettings.globalLabelFontSize)
      ? Math.round(Math.min(36, Math.max(8, rawSettings.globalLabelFontSize)) * 10) / 10
      : 13,
    showCrossings:
      typeof rawSettings.showCrossings === 'boolean'
        ? rawSettings.showCrossings
        : true,
    defaultCrossingStyle:
      rawSettings.defaultCrossingStyle === 'wings' ? 'wings' : 'gap',
    crossingGap: isFiniteNumber(rawSettings.crossingGap)
      ? Math.min(0.45, Math.max(0.08, rawSettings.crossingGap))
      : 0.18,
    lockBackdrop:
      typeof rawSettings.lockBackdrop === 'boolean'
        ? rawSettings.lockBackdrop
        : false,
    moveStationsWithLine:
      typeof rawSettings.moveStationsWithLine === 'boolean'
        ? rawSettings.moveStationsWithLine
        : true,
    themePreset: VALID_THEME_PRESETS.includes(
      rawSettings.themePreset as MapThemePreset
    )
      ? (rawSettings.themePreset as MapThemePreset)
      : 'taipei',
  };

  // 正規化路線
  const lines: Record<string, RailLine> = {};
  let fallbackZ = 10;
  for (const [key, item] of Object.entries(raw.lines)) {
    if (!isPlainObject(item)) continue;
    const id = typeof item.id === 'string' && item.id ? item.id : key;
    if (typeof item.color !== 'string' || !item.color) continue;
    const subName =
      typeof item.subName === 'string' && item.subName.trim()
        ? item.subName
        : undefined;
    lines[id] = {
      id,
      name: typeof item.name === 'string' && item.name ? item.name : id,
      ...(subName ? { subName } : {}),
      code: typeof item.code === 'string' ? item.code : '',
      color: item.color,
      secondaryColor:
        typeof item.secondaryColor === 'string' ? item.secondaryColor : '#FFFFFF',
      outlineColor:
        typeof item.outlineColor === 'string' ? item.outlineColor : '#1E293B',
      width: VALID_LINE_WIDTHS.includes(item.width as LineWidthScale)
        ? (item.width as LineWidthScale)
        : 1,
      style: VALID_LINE_STYLES.includes(item.style as LineVisualStyle)
        ? (item.style as LineVisualStyle)
        : 'solid',
      stripeLength: isFiniteNumber(item.stripeLength)
        ? Math.min(2.5, Math.max(0.3, item.stripeLength))
        : 1,
      zIndex: isFiniteNumber(item.zIndex) ? item.zIndex : fallbackZ,
      bridgeHalo: typeof item.bridgeHalo === 'boolean' ? item.bridgeHalo : false,
      visible: typeof item.visible === 'boolean' ? item.visible : true,
    };
    fallbackZ += 10;
  }

  if (Object.keys(lines).length === 0) {
    return { ok: false, error: '專案檔中未包含任何有效的路線定義。' };
  }

  // 正規化共線模板集合（向下相容 V1／V2 專案）
  const compositeTemplates: Record<string, CompositeTemplate> = {};
  if (isPlainObject(raw.compositeTemplates)) {
    let idx = 1;
    for (const [key, item] of Object.entries(raw.compositeTemplates)) {
      if (!isPlainObject(item)) continue;
      const spec = normalizeCompositeSpec(item, lines);
      if (!spec) continue;
      const id = typeof item.id === 'string' && item.id.trim() ? item.id : key;
      const fallbackName = spec.lanes
        .map((l) => lines[l.lineId]?.code || lines[l.lineId]?.name.slice(0, 2) || '線')
        .join('＋');
      compositeTemplates[id] = {
        id,
        name:
          typeof item.name === 'string' && item.name.trim()
            ? item.name.trim()
            : fallbackName || `共線模板 ${idx}`,
        ...spec,
      };
      idx += 1;
    }
  }

  // 正規化路徑
  const paths: Record<string, RailPath> = {};
  for (const [key, item] of Object.entries(raw.paths)) {
    if (!isPlainObject(item)) continue;
    const id = typeof item.id === 'string' && item.id ? item.id : key;
    if (typeof item.lineId !== 'string' || !lines[item.lineId]) continue;
    if (!Array.isArray(item.points)) continue;

    const points = item.points
      .filter(
        (pt): pt is { x: number; y: number } =>
          isPlainObject(pt) && isFiniteNumber(pt.x) && isFiniteNumber(pt.y)
      )
      .map((pt) => ({ x: pt.x, y: pt.y }));

    if (points.length < 2) continue;

    const nextPath: RailPath = {
      id,
      lineId: item.lineId,
      points,
    };
    if (typeof item.closed === 'boolean') {
      nextPath.closed = item.closed;
    }
    if (
      isPlainObject(item.startJunction) &&
      typeof item.startJunction.targetPathId === 'string'
    ) {
      nextPath.startJunction = {
        targetPathId: item.startJunction.targetPathId,
        turnMode:
          typeof item.startJunction.turnMode === 'string'
            ? (item.startJunction.turnMode as NonNullable<
                RailPath['startJunction']
              >['turnMode'])
            : 'auto',
      };
    }
    if (
      isPlainObject(item.endJunction) &&
      typeof item.endJunction.targetPathId === 'string'
    ) {
      nextPath.endJunction = {
        targetPathId: item.endJunction.targetPathId,
        turnMode:
          typeof item.endJunction.turnMode === 'string'
            ? (item.endJunction.turnMode as NonNullable<
                RailPath['endJunction']
              >['turnMode'])
            : 'auto',
      };
    }
    if (isPlainObject(item.segmentOverrides)) {
      const overrides: NonNullable<RailPath['segmentOverrides']> = {};
      for (const [segKey, ov] of Object.entries(item.segmentOverrides)) {
        const idx = Number(segKey);
        if (!Number.isInteger(idx) || idx < 0 || !isPlainObject(ov)) continue;
        overrides[idx] = {
          ...(VALID_LINE_STYLES.includes(ov.style as LineVisualStyle)
            ? { style: ov.style as LineVisualStyle }
            : {}),
          ...(isFiniteNumber(ov.width)
            ? { width: clampSinglePathWidth(ov.width) }
            : {}),
          ...(typeof ov.color === 'string' ? { color: ov.color } : {}),
          ...(typeof ov.secondaryColor === 'string'
            ? { secondaryColor: ov.secondaryColor }
            : {}),
        };
      }
      if (Object.keys(overrides).length > 0) {
        nextPath.segmentOverrides = overrides;
      }
    }

    // 單線自由寬度覆寫
    if (isFiniteNumber(item.widthOverride)) {
      nextPath.widthOverride = clampSinglePathWidth(item.widthOverride);
    }

    // 共線模板連動／脫鉤與對齊覆寫欄位
    const normalizedComposite = normalizeCompositeSpec(item.composite, lines);
    const validTplId =
      typeof item.compositeTemplateId === 'string' &&
      Boolean(compositeTemplates[item.compositeTemplateId])
        ? item.compositeTemplateId
        : null;

    if (validTplId) {
      nextPath.compositeTemplateId = validTplId;
    }
    if (typeof item.compositeDetached === 'boolean' && item.compositeDetached) {
      nextPath.compositeDetached = true;
    }
    if (normalizedComposite) {
      nextPath.composite = normalizedComposite;
    }
    if (typeof item.compositeReversed === 'boolean' && item.compositeReversed) {
      nextPath.compositeReversed = true;
    }
    const normalizedAlignOverride = normalizeCompositeAlignmentOverride(
      item.compositeAlignmentOverride
    );
    if (normalizedAlignOverride) {
      nextPath.compositeAlignmentOverride = normalizedAlignOverride;
    }

    paths[id] = nextPath;
  }

  // 正規化車站
  const stations: Record<string, Station> = {};
  for (const [key, item] of Object.entries(raw.stations)) {
    if (!isPlainObject(item)) continue;
    const id = typeof item.id === 'string' && item.id ? item.id : key;
    if (!isFiniteNumber(item.x) || !isFiniteNumber(item.y)) continue;

    let normalizedLineCodes: Record<string, string> | undefined;
    if (isPlainObject(item.lineCodes)) {
      const nextCodes: Record<string, string> = {};
      for (const [lid, codeVal] of Object.entries(item.lineCodes)) {
        if (lines[lid] && typeof codeVal === 'string') {
          nextCodes[lid] = codeVal.slice(0, 6);
        }
      }
      if (Object.keys(nextCodes).length > 0) {
        normalizedLineCodes = nextCodes;
      }
    }

    let normalizedLineCodeOrder: string[] | undefined;
    if (Array.isArray(item.lineCodeOrder)) {
      const seen = new Set<string>();
      const nextOrder: string[] = [];
      for (const lid of item.lineCodeOrder) {
        if (typeof lid === 'string' && lines[lid] && !seen.has(lid)) {
          seen.add(lid);
          nextOrder.push(lid);
        }
      }
      if (nextOrder.length > 0) {
        normalizedLineCodeOrder = nextOrder;
      }
    }

    const compositeMode = VALID_COMPOSITE_STATION_MODES.includes(
      item.compositeMode as CompositeStationMode
    )
      ? (item.compositeMode as CompositeStationMode)
      : undefined;

    let stoppedLaneIds: string[] | undefined;
    if (Array.isArray(item.stoppedLaneIds)) {
      const cleaned = item.stoppedLaneIds.filter(
        (lid): lid is string => typeof lid === 'string' && Boolean(lid.trim())
      );
      if (cleaned.length > 0) {
        stoppedLaneIds = Array.from(new Set(cleaned));
      }
    }

    stations[id] = {
      id,
      x: item.x,
      y: item.y,
      style: VALID_STATION_STYLES.includes(item.style as StationVisualStyle)
        ? (item.style as StationVisualStyle)
        : 'circle-line',
      badgeCode: typeof item.badgeCode === 'string' ? item.badgeCode : '',
      ...(normalizedLineCodes ? { lineCodes: normalizedLineCodes } : {}),
      ...(normalizedLineCodeOrder ? { lineCodeOrder: normalizedLineCodeOrder } : {}),
      role: VALID_STATION_ROLES.includes(item.role as StationRole)
        ? (item.role as StationRole)
        : 'normal',
      groupId: typeof item.groupId === 'string' ? item.groupId : null,
      ...(compositeMode ? { compositeMode } : {}),
      ...(stoppedLaneIds ? { stoppedLaneIds } : {}),
      label: normalizeLabel(item.label, '新車站'),
    };
  }

  // 正規化合併車站群組（相容舊版無此欄位）
  const stationGroups: Record<string, StationGroup> = {};
  if (isPlainObject(raw.stationGroups)) {
    for (const [key, item] of Object.entries(raw.stationGroups)) {
      if (!isPlainObject(item)) continue;
      const id = typeof item.id === 'string' && item.id ? item.id : key;
      const memberIds = Array.isArray(item.stationIds)
        ? item.stationIds.filter(
            (sid): sid is string => typeof sid === 'string' && Boolean(stations[sid])
          )
        : [];
      if (memberIds.length < 2) continue;

      stationGroups[id] = {
        id,
        stationIds: memberIds,
        shapeMode: item.shapeMode === 'union-outline' ? 'union-outline' : 'auto-pill',
        innerStyle: VALID_GROUP_INNER_STYLES.includes(
          item.innerStyle as StationGroupInnerStyle
        )
          ? (item.innerStyle as StationGroupInnerStyle)
          : 'show-badges',
        borderColor:
          typeof item.borderColor === 'string' ? item.borderColor : '#0F172A',
        fillColor: typeof item.fillColor === 'string' ? item.fillColor : '#FFFFFF',
        label: normalizeLabel(item.label, '轉乘站'),
      };
    }
  }

  // 確保每個車站的 groupId 指向存在之站群
  for (const st of Object.values(stations)) {
    if (st.groupId && !stationGroups[st.groupId]) {
      st.groupId = null;
    }
  }

  // 正規化轉乘框（相容舊版無此欄位）
  const transferFrames: Record<string, TransferFrame> = {};
  if (isPlainObject(raw.transferFrames)) {
    for (const [key, item] of Object.entries(raw.transferFrames)) {
      if (!isPlainObject(item)) continue;
      const id = typeof item.id === 'string' && item.id ? item.id : key;
      const targetIds = Array.isArray(item.targetIds)
        ? item.targetIds.filter(
            (tid): tid is string =>
              typeof tid === 'string' &&
              Boolean(stations[tid] || stationGroups[tid])
          )
        : [];
      if (targetIds.length < 2) continue;

      transferFrames[id] = {
        id,
        targetIds,
        frameType: VALID_TRANSFER_FRAME_TYPES.includes(
          item.frameType as TransferFrameType
        )
          ? (item.frameType as TransferFrameType)
          : 'box-dashed',
        padding: isFiniteNumber(item.padding)
          ? Math.min(2, Math.max(0.25, item.padding))
          : 0.72,
        strokeColor:
          typeof item.strokeColor === 'string' ? item.strokeColor : '#334155',
        fillColor: typeof item.fillColor === 'string' ? item.fillColor : '#0E62C6',
        sharedLabel:
          typeof item.sharedLabel === 'boolean' ? item.sharedLabel : false,
        label: item.label ? normalizeLabel(item.label, '轉乘區') : undefined,
      };
    }
  }

  // 正規化無站交會立體交叉覆寫（相容舊版無此欄位）
  const crossingOverrides: Record<string, CrossingOverride> = {};
  if (isPlainObject(raw.crossingOverrides)) {
    for (const [k, item] of Object.entries(raw.crossingOverrides)) {
      if (!isPlainObject(item)) continue;
      const key = typeof item.key === 'string' && item.key ? item.key : k;
      const rawOrder = Array.isArray(item.order)
        ? item.order.filter((pid): pid is string => {
            if (typeof pid !== 'string' || !pid) return false;
            const pathId = pid.split(':')[0];
            return Boolean(paths[pathId]);
          })
        : [];
      const style = VALID_CROSSING_STYLES.includes(
        item.style as CrossingVisualStyle
      )
        ? (item.style as CrossingVisualStyle)
        : undefined;
      const gap = isFiniteNumber(item.gap)
        ? Math.min(0.45, Math.max(0.08, item.gap))
        : undefined;
      if (rawOrder.length < 2 && !style && gap === undefined) continue;

      crossingOverrides[key] = {
        key,
        order: rawOrder,
        ...(style ? { style } : {}),
        ...(gap !== undefined ? { gap } : {}),
      };
    }
  }

  // 正規化 8 方位水域、河流與地理區塊底圖（相容舊版無此欄位）
  const backdropShapes: Record<string, BackdropShape> = {};
  if (isPlainObject(raw.backdropShapes)) {
    let fallbackZ = 10;
    for (const [k, item] of Object.entries(raw.backdropShapes)) {
      if (!isPlainObject(item)) continue;
      const id = typeof item.id === 'string' && item.id ? item.id : k;
      const kind: BackdropShapeKind =
        item.kind === 'polygon' ? 'polygon' : 'river';
      if (!Array.isArray(item.points)) continue;
      const points = item.points
        .filter(
          (pt): pt is { x: number; y: number } =>
            isPlainObject(pt) && isFiniteNumber(pt.x) && isFiniteNumber(pt.y)
        )
        .map((pt) => ({ x: pt.x, y: pt.y }));
      if (points.length < (kind === 'polygon' ? 3 : 2)) continue;

      backdropShapes[id] = {
        id,
        name:
          typeof item.name === 'string' && item.name.trim()
            ? item.name
            : kind === 'river'
              ? '河川水域'
              : '水域區塊',
        kind,
        points,
        fillColor:
          typeof item.fillColor === 'string' && item.fillColor
            ? item.fillColor
            : '#CFE8F7',
        followCanvasBg:
          typeof item.followCanvasBg === 'boolean' ? item.followCanvasBg : false,
        opacity: isFiniteNumber(item.opacity)
          ? Math.min(1, Math.max(0.15, item.opacity))
          : 0.92,
        width: isFiniteNumber(item.width)
          ? Math.min(8, Math.max(0.5, item.width))
          : 2,
        lineCap: item.lineCap === 'round' ? 'round' : 'butt',
        cornerRadius: isFiniteNumber(item.cornerRadius)
          ? Math.min(4, Math.max(0, item.cornerRadius))
          : 1.6,
        borderEnabled:
          typeof item.borderEnabled === 'boolean' ? item.borderEnabled : true,
        borderColor:
          typeof item.borderColor === 'string' && item.borderColor
            ? item.borderColor
            : '#93C5E8',
        borderWidth: isFiniteNumber(item.borderWidth)
          ? Math.min(6, Math.max(0.5, item.borderWidth))
          : 1.5,
        zIndex: isFiniteNumber(item.zIndex) ? item.zIndex : fallbackZ,
        visible: typeof item.visible === 'boolean' ? item.visible : true,
      };
      fallbackZ += 10;
    }
  }

  // 正規化世界座標版面元件（自動圖例、線網標題框、指北針，完整相容 V1／V2A～2C 專案）
  const defaultWidgets = createDefaultMapWidgets(settings.projectName);
  const rawWidgets = isPlainObject(raw.mapWidgets) ? raw.mapWidgets : {};
  const rawLegend = isPlainObject(rawWidgets.legend) ? rawWidgets.legend : {};
  const rawTitle = isPlainObject(rawWidgets.titleBlock)
    ? rawWidgets.titleBlock
    : {};
  const rawNorth = isPlainObject(rawWidgets.northArrow)
    ? rawWidgets.northArrow
    : {};

  const mapWidgets: MapWidgetsConfig = {
    legend: {
      visible:
        typeof rawLegend.visible === 'boolean'
          ? rawLegend.visible
          : defaultWidgets.legend.visible,
      x: isFiniteNumber(rawLegend.x) ? rawLegend.x : defaultWidgets.legend.x,
      y: isFiniteNumber(rawLegend.y) ? rawLegend.y : defaultWidgets.legend.y,
      title:
        typeof rawLegend.title === 'string'
          ? rawLegend.title
          : defaultWidgets.legend.title,
      subTitle:
        typeof rawLegend.subTitle === 'string'
          ? rawLegend.subTitle
          : defaultWidgets.legend.subTitle,
      layout: VALID_LEGEND_LAYOUTS.includes(rawLegend.layout as LegendLayoutMode)
        ? (rawLegend.layout as LegendLayoutMode)
        : defaultWidgets.legend.layout,
      lineWidthMode: VALID_LEGEND_LINE_WIDTH_MODES.includes(
        rawLegend.lineWidthMode as LegendLineWidthMode
      )
        ? (rawLegend.lineWidthMode as LegendLineWidthMode)
        : defaultWidgets.legend.lineWidthMode,
      onlyUsedLines:
        typeof rawLegend.onlyUsedLines === 'boolean'
          ? rawLegend.onlyUsedLines
          : defaultWidgets.legend.onlyUsedLines,
      showSubNames:
        typeof rawLegend.showSubNames === 'boolean'
          ? rawLegend.showSubNames
          : defaultWidgets.legend.showSubNames,
      showLineCodes:
        typeof rawLegend.showLineCodes === 'boolean'
          ? rawLegend.showLineCodes
          : defaultWidgets.legend.showLineCodes,
      showSymbolKey:
        typeof rawLegend.showSymbolKey === 'boolean'
          ? rawLegend.showSymbolKey
          : defaultWidgets.legend.showSymbolKey,
      cardStyle: VALID_WIDGET_CARD_STYLES.includes(
        rawLegend.cardStyle as MapWidgetCardStyle
      )
        ? (rawLegend.cardStyle as MapWidgetCardStyle)
        : defaultWidgets.legend.cardStyle,
      scale: isFiniteNumber(rawLegend.scale)
        ? Math.min(1.5, Math.max(0.75, rawLegend.scale))
        : defaultWidgets.legend.scale,
    },
    titleBlock: {
      visible:
        typeof rawTitle.visible === 'boolean'
          ? rawTitle.visible
          : defaultWidgets.titleBlock.visible,
      x: isFiniteNumber(rawTitle.x) ? rawTitle.x : defaultWidgets.titleBlock.x,
      y: isFiniteNumber(rawTitle.y) ? rawTitle.y : defaultWidgets.titleBlock.y,
      title:
        typeof rawTitle.title === 'string'
          ? rawTitle.title
          : defaultWidgets.titleBlock.title,
      subtitle:
        typeof rawTitle.subtitle === 'string'
          ? rawTitle.subtitle
          : defaultWidgets.titleBlock.subtitle,
      metaNote:
        typeof rawTitle.metaNote === 'string'
          ? rawTitle.metaNote
          : defaultWidgets.titleBlock.metaNote,
      cardStyle: VALID_WIDGET_CARD_STYLES.includes(
        rawTitle.cardStyle as MapWidgetCardStyle
      )
        ? (rawTitle.cardStyle as MapWidgetCardStyle)
        : defaultWidgets.titleBlock.cardStyle,
      accentColor:
        typeof rawTitle.accentColor === 'string' && rawTitle.accentColor
          ? rawTitle.accentColor
          : defaultWidgets.titleBlock.accentColor,
      scale: isFiniteNumber(rawTitle.scale)
        ? Math.min(1.6, Math.max(0.75, rawTitle.scale))
        : defaultWidgets.titleBlock.scale,
    },
    northArrow: {
      visible:
        typeof rawNorth.visible === 'boolean'
          ? rawNorth.visible
          : defaultWidgets.northArrow.visible,
      x: isFiniteNumber(rawNorth.x) ? rawNorth.x : defaultWidgets.northArrow.x,
      y: isFiniteNumber(rawNorth.y) ? rawNorth.y : defaultWidgets.northArrow.y,
      style: VALID_NORTH_ARROW_STYLES.includes(rawNorth.style as NorthArrowStyle)
        ? (rawNorth.style as NorthArrowStyle)
        : defaultWidgets.northArrow.style,
      rotation: isFiniteNumber(rawNorth.rotation)
        ? Math.min(180, Math.max(-180, rawNorth.rotation))
        : defaultWidgets.northArrow.rotation,
      showCard:
        typeof rawNorth.showCard === 'boolean'
          ? rawNorth.showCard
          : defaultWidgets.northArrow.showCard,
      scale: isFiniteNumber(rawNorth.scale)
        ? Math.min(1.6, Math.max(0.7, rawNorth.scale))
        : defaultWidgets.northArrow.scale,
    },
  };

  // 正規化地理浮水印與自由文字標註（向下相容 V1／V2A～2D 專案）
  const textAnnotations: Record<string, TextAnnotation> = {};
  if (isPlainObject(raw.textAnnotations)) {
    for (const [key, item] of Object.entries(raw.textAnnotations)) {
      if (!isPlainObject(item)) continue;
      if (!isFiniteNumber(item.x) || !isFiniteNumber(item.y)) continue;
      const id = typeof item.id === 'string' && item.id ? item.id : key;
      const layer = item.layer === 'bg' ? 'bg' : 'fg';
      const align = VALID_ANNOTATION_ALIGNS.includes(
        item.align as TextAnnotationAlign
      )
        ? (item.align as TextAnnotationAlign)
        : 'center';

      textAnnotations[id] = {
        id,
        text: typeof item.text === 'string' ? item.text : '文字標註',
        subText: typeof item.subText === 'string' ? item.subText : '',
        x: item.x,
        y: item.y,
        layer,
        rotation: isFiniteNumber(item.rotation)
          ? Math.min(180, Math.max(-180, item.rotation))
          : 0,
        fontSize: isFiniteNumber(item.fontSize)
          ? Math.min(48, Math.max(10, item.fontSize))
          : 15,
        letterSpacing: isFiniteNumber(item.letterSpacing)
          ? Math.min(18, Math.max(0, item.letterSpacing))
          : 1,
        color:
          typeof item.color === 'string' && item.color
            ? item.color
            : layer === 'bg'
              ? '#2B6CB0'
              : '#1E293B',
        opacity: isFiniteNumber(item.opacity)
          ? Math.min(1, Math.max(0.15, item.opacity))
          : layer === 'bg'
            ? 0.72
            : 0.96,
        bold: typeof item.bold === 'boolean' ? item.bold : true,
        italic: typeof item.italic === 'boolean' ? item.italic : false,
        align,
        haloEnabled:
          typeof item.haloEnabled === 'boolean'
            ? item.haloEnabled
            : layer === 'fg',
        pillEnabled:
          typeof item.pillEnabled === 'boolean' ? item.pillEnabled : false,
        pillColor:
          typeof item.pillColor === 'string' && item.pillColor
            ? item.pillColor
            : '#0F172A',
        visible: typeof item.visible === 'boolean' ? item.visible : true,
      };
    }
  }

  return {
    ok: true,
    project: {
      version: 1,
      settings,
      lines,
      paths,
      stations,
      stationGroups,
      transferFrames,
      crossingOverrides,
      backdropShapes,
      mapWidgets,
      textAnnotations,
      compositeTemplates,
    },
  };
}

/** 從 localStorage 載入自動暫存專案（若無資料或損毀則安全回傳 null） */
export function loadAutosavedProject(): ProjectData | null {
  try {
    const rawText = window.localStorage.getItem(AUTOSAVE_STORAGE_KEY);
    if (!rawText) return null;
    const parsed: unknown = JSON.parse(rawText);
    const result = validateAndNormalizeProject(parsed);
    return result.ok ? result.project : null;
  } catch {
    return null;
  }
}

/** 將目前專案寫入 localStorage 自動暫存 */
export function saveAutosavedProject(project: ProjectData): boolean {
  try {
    window.localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(project));
    return true;
  } catch {
    return false;
  }
}

/** 清理輸出檔名中的非法字元 */
export function sanitizeFilename(name: string, fallback = 'railpainter-map'): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

/** 觸發下載目前專案的 .json 檔案 */
export function downloadProjectJson(project: ProjectData): string {
  const filename = `${sanitizeFilename(project.settings.projectName)}.json`;
  const jsonText = JSON.stringify(project, null, 2);
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

/** 讀取並驗證使用者選取的 .json 專案檔 */
export async function readProjectJsonFile(
  file: File
): Promise<ProjectValidationResult> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    return { ok: false, error: '專案檔容量超過 25 MB 上限，無法讀取。' };
  }
  try {
    const text = await file.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return {
        ok: false,
        error: '無法解析 JSON 內容，請確認檔案為有效的 RailPainter .json 專案檔。',
      };
    }
    return validateAndNormalizeProject(parsed);
  } catch {
    return { ok: false, error: '讀取檔案失敗，請稍後再試。' };
  }
}
