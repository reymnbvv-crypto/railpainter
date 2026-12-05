import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  createDefaultLabel,
  createInitialProject,
  createShowcasePaths,
  createShowcaseStationGroups,
  createShowcaseStations,
  createShowcaseTransferFrames,
  createStarterLines,
  MAP_THEME_PRESETS,
  TRANSIT_COLOR_SWATCHES,
} from '../data/presets';
import {
  createBlankProject,
  loadAutosavedProject,
  saveAutosavedProject,
} from '../utils/projectStorage';
import type {
  BackdropPresetId,
  BackdropShape,
  BackdropShapeKind,
  CompositeAlignmentOverride,
  CompositeSpec,
  CompositeTemplate,
  CrossingOverride,
  EditorTool,
  GridPoint,
  GridSnapStep,
  LegendWidgetConfig,
  MapCornerSlot,
  MapSettings,
  MapThemePreset,
  MapWidgetKey,
  NorthArrowConfig,
  ProjectData,
  RailLine,
  RailPath,
  SegmentOverride,
  SelectionState,
  Station,
  StationGroup,
  StationLabel,
  StationVisualStyle,
  TextAnnotation,
  TextAnnotationLayer,
  TextAnnotationPresetId,
  TitleBlockConfig,
  TransferFrame,
  TransferFrameType,
  Viewport,
} from '../types/map';
import { getTextAnnotationPreset } from '../utils/annotationGeometry';
import {
  applyDeleteBackdropVertex,
  finalizeBackdropPoints,
  getBackdropPreset,
} from '../utils/backdropGeometry';
import {
  clampCompositeLaneGap,
  clampCompositeLaneWidth,
  clampSinglePathWidth,
  createCompositeLane,
  resolvePathCompositeSpec,
} from '../utils/compositeGeometry';
import { computeCycledCrossingOrder } from '../utils/crossingGeometry';
import { clamp, createId, MAX_ZOOM, MIN_ZOOM } from '../utils/grid';
import {
  applyCreateTransferFrame,
  applyDeleteStationGroup,
  applyDeleteStationWithCleanup,
  applyDeleteTransferFrame,
  applyMergeStations,
  applyUnmergeStationGroup,
  expandStationIdsWithGroups,
} from '../utils/groupGeometry';
import { pointsEqual } from '../utils/octilinear';
import {
  applyCommitCompositeDrawnPath,
  applyCommitDrawnPath,
  applyDeletePath,
  applyDeletePathVertex,
  applyErasePathSegment,
  applyInsertPathVertex,
  findSmartAlignmentForCompositePath,
} from '../utils/pathMutations';
import {
  applyDeleteStationSpan,
  applySplitStationSpan,
  generateNextLineCodes,
  getLinesPassingThroughPoint,
  getStationStoredLineCode,
  sortStationPassingLines,
  suggestBestLabelAnchor,
  type StationSpanHit,
} from '../utils/stationGeometry';
import { computeCornerSnapPosition } from '../utils/widgetGeometry';

const MAX_HISTORY = 80;

const EMPTY_SELECTION: SelectionState = {
  pathIds: [],
  selectedSegmentIndex: null,
  stationIds: [],
  groupIds: [],
  transferFrameIds: [],
  crossingKey: null,
  backdropIds: [],
  widgetKey: null,
  annotationIds: [],
};

function pruneCrossingOverridesByPaths(
  overrides: Record<string, CrossingOverride>,
  paths: Record<string, RailPath>
): Record<string, CrossingOverride> {
  const next: Record<string, CrossingOverride> = {};
  for (const [key, ov] of Object.entries(overrides)) {
    const keyParts = key.split('|');
    const valid = keyParts.every((pid) => Boolean(paths[pid.split(':')[0]]));
    if (valid) next[key] = ov;
  }
  return next;
}

interface EditorState {
  project: ProjectData;
  past: ProjectData[];
  future: ProjectData[];
  activeTool: EditorTool;
  activeLineId: string;
  /** 放置車站工具目前選用之預設 1×1 樣式 */
  defaultStationStyle: StationVisualStyle;
  /** 轉乘框工具目前選用之預設樣式 */
  defaultTransferFrameType: TransferFrameType;
  /** 水域／地理底圖工具目前選用之幾何形態（河流帶／封閉多邊形） */
  defaultBackdropKind: BackdropShapeKind;
  /** 水域／地理底圖工具目前選用之風格色票預設 */
  defaultBackdropPreset: BackdropPresetId;
  /** 地理浮水印與文字標註工具 (A) 目前選用之樣式預設 */
  defaultAnnotationPreset: TextAnnotationPresetId;
  /** 地理浮水印與文字標註工具 (A) 目前目標圖層（bg 底層浮水印 / fg 頂層註解） */
  defaultAnnotationLayer: TextAnnotationLayer;
  /** 地理浮水印與文字標註工具 (A) 目前預置旋轉角度（度） */
  defaultAnnotationRotation: number;
  /** 工具列選擇的吸附步進（1.0 整格 或 0.5 半格） */
  snapStep: GridSnapStep;
  /** 是否正按住 Alt 鍵（暫時反向切換整格／半格） */
  altPressed: boolean;
  /** 是否正按住空白鍵（暫時切換手掌拖曳平移） */
  spacePressed: boolean;
  viewport: Viewport;
  /** 目前滑鼠於畫布上吸附後的邏輯網格座標 */
  cursorGrid: GridPoint | null;
  selection: SelectionState;
  /** 右側面板是否正展開「共線調適專屬子頁」 */
  compositePanelOpen: boolean;
  /** 共線調適子頁中目前聚焦檢視／編輯的共線模板 ID */
  activeCompositeTemplateId: string | null;
  /** 共線調適子頁中目前正在調適的實體路徑 ID（為 null 表示目前處於模板編輯模式） */
  editingCompositePathId: string | null;
  /** 拉線工具 (L) 中是否正使用某共線模板進行多軌拉線 */
  drawingCompositeTemplateId: string | null;
}

type EditorAction =
  | {
      type: 'COMMIT_PROJECT';
      updater: (prev: ProjectData) => ProjectData;
      nextActiveLineId?: string;
      nextSelection?: SelectionState;
    }
  | {
      type: 'SPLIT_SPAN_AND_OPEN_COMPOSITE';
      span: StationSpanHit;
      wholePath?: boolean;
    }
  | {
      type: 'CREATE_COMPOSITE_TEMPLATE';
      initialLineId?: string;
      openPanel?: boolean;
    }
  | {
      type: 'SAVE_PATH_AS_COMPOSITE_TEMPLATE';
      pathId: string;
      name?: string;
    }
  | {
      type: 'OPEN_COMPOSITE_TUNING';
      pathId?: string | null;
      templateId?: string | null;
    }
  | { type: 'CLOSE_COMPOSITE_TUNING' }
  | {
      type: 'SET_DRAWING_COMPOSITE_TEMPLATE';
      templateId: string | null;
      switchToDrawTool?: boolean;
    }
  | { type: 'MERGE_STATIONS'; stationIds: string[] }
  | { type: 'UNMERGE_STATION_GROUP'; groupId: string }
  | {
      type: 'CREATE_TRANSFER_FRAME';
      targetIds: string[];
      frameType?: TransferFrameType;
      sharedLabel?: boolean;
    }
  | { type: 'APPLY_THEME_PRESET'; preset: MapThemePreset }
  | { type: 'LOAD_PROJECT'; project: ProjectData }
  | { type: 'SET_PROJECT_SILENT'; updater: (prev: ProjectData) => ProjectData }
  | { type: 'PUSH_HISTORY_SNAPSHOT'; snapshot: ProjectData }
  | { type: 'UPDATE_SETTINGS'; patch: Partial<MapSettings>; recordHistory?: boolean }
  | { type: 'UPDATE_LINE_SILENT'; lineId: string; patch: Partial<RailLine> }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'SET_TOOL'; tool: EditorTool }
  | { type: 'SET_ACTIVE_LINE'; lineId: string }
  | { type: 'SET_DEFAULT_STATION_STYLE'; style: StationVisualStyle }
  | { type: 'SET_DEFAULT_TRANSFER_FRAME_TYPE'; frameType: TransferFrameType }
  | { type: 'SET_DEFAULT_BACKDROP_KIND'; kind: BackdropShapeKind }
  | { type: 'SET_DEFAULT_BACKDROP_PRESET'; preset: BackdropPresetId }
  | { type: 'SET_DEFAULT_ANNOTATION_PRESET'; preset: TextAnnotationPresetId }
  | { type: 'SET_DEFAULT_ANNOTATION_LAYER'; layer: TextAnnotationLayer }
  | { type: 'SET_DEFAULT_ANNOTATION_ROTATION'; rotation: number }
  | { type: 'SET_SNAP_STEP'; step: GridSnapStep }
  | { type: 'SET_ALT_PRESSED'; pressed: boolean }
  | { type: 'SET_SPACE_PRESSED'; pressed: boolean }
  | { type: 'SET_VIEWPORT'; viewport: Viewport }
  | { type: 'PAN_BY'; dx: number; dy: number }
  | { type: 'ZOOM_AT'; nextZoom: number; pivotX: number; pivotY: number }
  | { type: 'SET_CURSOR_GRID'; point: GridPoint | null }
  | { type: 'SET_SELECTION'; selection: SelectionState }
  | { type: 'CLEAR_SELECTION' };

function createInitialState(): EditorState {
  const project = loadAutosavedProject() ?? createInitialProject();
  const firstLineId = Object.keys(project.lines)[0] ?? '';
  const themeSpec = MAP_THEME_PRESETS.find(
    (p) => p.id === project.settings.themePreset
  );
  return {
    project,
    past: [],
    future: [],
    activeTool: 'select',
    activeLineId: firstLineId,
    defaultStationStyle: themeSpec?.defaultStationStyle ?? 'circle-line',
    defaultTransferFrameType: 'box-dashed',
    defaultBackdropKind: 'river',
    defaultBackdropPreset: 'water-light',
    defaultAnnotationPreset: 'river-label',
    defaultAnnotationLayer: 'bg',
    defaultAnnotationRotation: 0,
    snapStep: 1,
    altPressed: false,
    spacePressed: false,
    viewport: {
      offsetX: 480,
      offsetY: 320,
      zoom: 1,
    },
    cursorGrid: null,
    selection: EMPTY_SELECTION,
    compositePanelOpen: false,
    activeCompositeTemplateId: null,
    editingCompositePathId: null,
    drawingCompositeTemplateId: null,
  };
}

function sanitizeCompositeUiState(
  state: EditorState,
  project: ProjectData
): Pick<
  EditorState,
  | 'activeCompositeTemplateId'
  | 'editingCompositePathId'
  | 'drawingCompositeTemplateId'
> {
  const templates = project.compositeTemplates ?? {};
  const activeCompositeTemplateId =
    state.activeCompositeTemplateId && templates[state.activeCompositeTemplateId]
      ? state.activeCompositeTemplateId
      : Object.keys(templates)[0] ?? null;
  const editingCompositePathId =
    state.editingCompositePathId && project.paths[state.editingCompositePathId]
      ? state.editingCompositePathId
      : null;
  const drawingCompositeTemplateId =
    state.drawingCompositeTemplateId && templates[state.drawingCompositeTemplateId]
      ? state.drawingCompositeTemplateId
      : null;
  return {
    activeCompositeTemplateId,
    editingCompositePathId,
    drawingCompositeTemplateId,
  };
}

function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'LOAD_PROJECT': {
      const firstLineId = Object.keys(action.project.lines)[0] ?? '';
      const themeSpec = MAP_THEME_PRESETS.find(
        (p) => p.id === action.project.settings.themePreset
      );
      return {
        ...state,
        project: action.project,
        past: [...state.past, state.project].slice(-MAX_HISTORY),
        future: [],
        activeLineId: firstLineId,
        defaultStationStyle: themeSpec?.defaultStationStyle ?? 'circle-line',
        selection: EMPTY_SELECTION,
        compositePanelOpen: false,
        activeCompositeTemplateId:
          Object.keys(action.project.compositeTemplates ?? {})[0] ?? null,
        editingCompositePathId: null,
        drawingCompositeTemplateId: null,
      };
    }

    case 'COMMIT_PROJECT': {
      const nextProject = action.updater(state.project);
      if (nextProject === state.project) return state;
      const nextPast = [...state.past, state.project].slice(-MAX_HISTORY);
      let nextActiveLineId = action.nextActiveLineId ?? state.activeLineId;
      if (nextActiveLineId && !nextProject.lines[nextActiveLineId]) {
        nextActiveLineId = Object.keys(nextProject.lines)[0] ?? '';
      }
      return {
        ...state,
        project: nextProject,
        past: nextPast,
        future: [],
        activeLineId: nextActiveLineId,
        selection: action.nextSelection ?? state.selection,
        ...sanitizeCompositeUiState(state, nextProject),
      };
    }

    case 'SPLIT_SPAN_AND_OPEN_COMPOSITE': {
      const origPath = state.project.paths[action.span.pathId];
      if (!origPath) return state;

      let nextProject = state.project;
      let targetPathId = origPath.id;
      let nextPast = state.past;
      let nextFuture = state.future;

      if (!action.wholePath && !action.span.isFullDelete) {
        const splitRes = applySplitStationSpan(state.project, action.span);
        nextProject = splitRes.project;
        targetPathId = splitRes.targetPathId;
        if (nextProject !== state.project) {
          nextPast = [...state.past, state.project].slice(-MAX_HISTORY);
          nextFuture = [];
        }
      }

      const targetPath = nextProject.paths[targetPathId];
      const nextTplId =
        targetPath?.compositeTemplateId &&
        nextProject.compositeTemplates?.[targetPath.compositeTemplateId]
          ? targetPath.compositeTemplateId
          : state.activeCompositeTemplateId &&
              nextProject.compositeTemplates?.[state.activeCompositeTemplateId]
            ? state.activeCompositeTemplateId
            : Object.keys(nextProject.compositeTemplates ?? {})[0] ?? null;

      return {
        ...state,
        project: nextProject,
        past: nextPast,
        future: nextFuture,
        selection: {
          ...EMPTY_SELECTION,
          pathIds: [targetPathId],
        },
        compositePanelOpen: true,
        editingCompositePathId: targetPathId,
        activeCompositeTemplateId: nextTplId,
      };
    }

    case 'CREATE_COMPOSITE_TEMPLATE': {
      const orderedLines = Object.values(state.project.lines).sort(
        (a, b) => b.zIndex - a.zIndex
      );
      if (orderedLines.length === 0) return state;

      const primaryLine =
        (action.initialLineId ? state.project.lines[action.initialLineId] : null) ??
        state.project.lines[state.activeLineId] ??
        orderedLines[0];
      const secondaryLine =
        orderedLines.find((l) => l.id !== primaryLine.id) ?? primaryLine;

      const w1 = clampCompositeLaneWidth(Math.min(primaryLine.width, 0.5));
      const w2 = clampCompositeLaneWidth(Math.min(secondaryLine.width, 0.5));
      const existingCount = Object.keys(
        state.project.compositeTemplates ?? {}
      ).length;
      const baseName =
        primaryLine.id === secondaryLine.id
          ? `${primaryLine.name} 雙軌共線`
          : `${primaryLine.code || primaryLine.name}＋${secondaryLine.code || secondaryLine.name} 共線`;
      const id = createId('ctpl');
      const newTemplate: CompositeTemplate = {
        id,
        name: existingCount > 0 ? `${baseName} ${existingCount + 1}` : baseName,
        lanes: [
          createCompositeLane(primaryLine.id, w1),
          createCompositeLane(secondaryLine.id, w2),
        ],
        laneGap: primaryLine.id === secondaryLine.id ? 0.06 : 0,
        alignment: 'center',
      };

      const nextProject: ProjectData = {
        ...state.project,
        compositeTemplates: {
          ...(state.project.compositeTemplates ?? {}),
          [id]: newTemplate,
        },
      };

      return {
        ...state,
        project: nextProject,
        past: [...state.past, state.project].slice(-MAX_HISTORY),
        future: [],
        compositePanelOpen: action.openPanel ?? true,
        activeCompositeTemplateId: id,
        editingCompositePathId: null,
      };
    }

    case 'SAVE_PATH_AS_COMPOSITE_TEMPLATE': {
      const path = state.project.paths[action.pathId];
      if (!path) return state;
      const resolved = resolvePathCompositeSpec(
        path,
        state.project.compositeTemplates,
        state.project.lines
      );
      if (!resolved || resolved.lanes.length < 2) return state;

      const id = createId('ctpl');
      const autoName =
        action.name?.trim() ||
        resolved.lanes
          .map((l) => l.line.code || l.line.name)
          .join('＋') + ' 共線';
      const newTemplate: CompositeTemplate = {
        id,
        name: autoName,
        lanes: resolved.lanes.map((l) =>
          createCompositeLane(l.lineId, l.widthGrid, l.styleOverride)
        ),
        laneGap: resolved.laneGapGrid,
        alignment: resolved.alignment,
        alignmentLaneIndex:
          resolved.alignment === 'lane'
            ? resolved.alignmentLaneIndex
            : undefined,
        lateralOffset: resolved.lateralOffsetGrid || undefined,
      };

      const nextPath: RailPath = {
        ...path,
        compositeTemplateId: id,
        compositeDetached: false,
        composite: undefined,
        compositeReversed: undefined,
        compositeAlignmentOverride: undefined,
      };

      const nextProject: ProjectData = {
        ...state.project,
        compositeTemplates: {
          ...(state.project.compositeTemplates ?? {}),
          [id]: newTemplate,
        },
        paths: {
          ...state.project.paths,
          [path.id]: nextPath,
        },
      };

      return {
        ...state,
        project: nextProject,
        past: [...state.past, state.project].slice(-MAX_HISTORY),
        future: [],
        activeCompositeTemplateId: id,
      };
    }

    case 'OPEN_COMPOSITE_TUNING': {
      const pathId =
        action.pathId && state.project.paths[action.pathId]
          ? action.pathId
          : null;
      const targetPath = pathId ? state.project.paths[pathId] : null;
      const templates = state.project.compositeTemplates ?? {};
      let nextTemplateId: string | null =
        action.templateId !== undefined
          ? action.templateId && templates[action.templateId]
            ? action.templateId
            : null
          : targetPath?.compositeTemplateId &&
              templates[targetPath.compositeTemplateId]
            ? targetPath.compositeTemplateId
            : state.activeCompositeTemplateId &&
                templates[state.activeCompositeTemplateId]
              ? state.activeCompositeTemplateId
              : Object.keys(templates)[0] ?? null;

      return {
        ...state,
        compositePanelOpen: true,
        editingCompositePathId: pathId,
        activeCompositeTemplateId: nextTemplateId,
        ...(pathId
          ? {
              selection: {
                ...EMPTY_SELECTION,
                pathIds: [pathId],
              },
            }
          : {}),
      };
    }

    case 'CLOSE_COMPOSITE_TUNING':
      return {
        ...state,
        compositePanelOpen: false,
        editingCompositePathId: null,
      };

    case 'SET_DRAWING_COMPOSITE_TEMPLATE': {
      const validId =
        action.templateId &&
        state.project.compositeTemplates?.[action.templateId]
          ? action.templateId
          : null;
      return {
        ...state,
        drawingCompositeTemplateId: validId,
        ...(validId ? { activeCompositeTemplateId: validId } : {}),
        ...(validId && action.switchToDrawTool
          ? { activeTool: 'draw-line', selection: EMPTY_SELECTION }
          : {}),
      };
    }

    case 'MERGE_STATIONS': {
      const { project: nextProject, groupId } = applyMergeStations(
        state.project,
        action.stationIds
      );
      if (!groupId || nextProject === state.project) return state;
      return {
        ...state,
        project: nextProject,
        past: [...state.past, state.project].slice(-MAX_HISTORY),
        future: [],
        selection: {
          ...EMPTY_SELECTION,
          groupIds: [groupId],
        },
      };
    }

    case 'UNMERGE_STATION_GROUP': {
      const { project: nextProject, stationIds } = applyUnmergeStationGroup(
        state.project,
        action.groupId
      );
      if (nextProject === state.project) return state;
      return {
        ...state,
        project: nextProject,
        past: [...state.past, state.project].slice(-MAX_HISTORY),
        future: [],
        selection: {
          ...EMPTY_SELECTION,
          stationIds,
        },
      };
    }

    case 'CREATE_TRANSFER_FRAME': {
      const { project: nextProject, frameId } = applyCreateTransferFrame(
        state.project,
        action.targetIds,
        {
          frameType: action.frameType ?? state.defaultTransferFrameType,
          sharedLabel: action.sharedLabel,
        }
      );
      if (!frameId || nextProject === state.project) return state;
      return {
        ...state,
        project: nextProject,
        past: [...state.past, state.project].slice(-MAX_HISTORY),
        future: [],
        selection: {
          ...EMPTY_SELECTION,
          transferFrameIds: [frameId],
        },
      };
    }

    case 'APPLY_THEME_PRESET': {
      const spec = MAP_THEME_PRESETS.find((p) => p.id === action.preset);
      if (!spec) return state;

      const nextStations: Record<string, Station> = {};
      for (const [sid, st] of Object.entries(state.project.stations)) {
        nextStations[sid] = {
          ...st,
          style:
            st.style === 'minor' || st.style === 'interchange-ring'
              ? st.style
              : spec.defaultStationStyle,
          label: {
            ...st.label,
            showLineBadges: spec.showLineBadges,
            bold: spec.stationBold,
            fontSize: spec.stationFontSize,
            haloEnabled: true,
            haloWidth: spec.haloWidth,
          },
        };
      }

      const nextGroups: Record<string, StationGroup> = {};
      for (const [gid, grp] of Object.entries(state.project.stationGroups)) {
        nextGroups[gid] = {
          ...grp,
          innerStyle: spec.groupInnerStyle,
          borderColor: spec.groupBorderColor,
          fillColor: '#FFFFFF',
          label: {
            ...grp.label,
            showLineBadges: spec.showLineBadges,
            bold: spec.groupBold,
            fontSize: spec.groupFontSize,
            haloEnabled: true,
            haloWidth: spec.haloWidth,
          },
        };
      }

      const nextFrames: Record<string, TransferFrame> = {};
      for (const [fid, frame] of Object.entries(state.project.transferFrames)) {
        nextFrames[fid] = {
          ...frame,
          label: frame.label
            ? {
                ...frame.label,
                showLineBadges: spec.showLineBadges,
                bold: spec.groupBold,
                fontSize: spec.groupFontSize,
                haloEnabled: true,
                haloWidth: spec.haloWidth,
              }
            : undefined,
        };
      }

      const nextProject: ProjectData = {
        ...state.project,
        settings: {
          ...state.project.settings,
          backgroundColor: spec.backgroundColor,
          cornerRadius: spec.cornerRadius,
          showSubNames: spec.showSubNames,
          globalLineBadges: 'follow',
          globalLabelBold: 'follow',
          globalLabelHalo: 'follow',
          globalLabelFontSizeMode: 'follow',
          themePreset: spec.id,
        },
        stations: nextStations,
        stationGroups: nextGroups,
        transferFrames: nextFrames,
      };

      return {
        ...state,
        project: nextProject,
        defaultStationStyle: spec.defaultStationStyle,
        past: [...state.past, state.project].slice(-MAX_HISTORY),
        future: [],
      };
    }

    case 'SET_PROJECT_SILENT': {
      const nextProject = action.updater(state.project);
      if (nextProject === state.project) return state;
      return {
        ...state,
        project: nextProject,
      };
    }

    case 'PUSH_HISTORY_SNAPSHOT': {
      if (action.snapshot === state.project) return state;
      return {
        ...state,
        past: [...state.past, action.snapshot].slice(-MAX_HISTORY),
        future: [],
      };
    }

    case 'UPDATE_SETTINGS': {
      const nextProject: ProjectData = {
        ...state.project,
        settings: {
          ...state.project.settings,
          ...action.patch,
        },
      };
      if (action.recordHistory) {
        const nextPast = [...state.past, state.project].slice(-MAX_HISTORY);
        return {
          ...state,
          project: nextProject,
          past: nextPast,
          future: [],
        };
      }
      return {
        ...state,
        project: nextProject,
      };
    }

    case 'UPDATE_LINE_SILENT': {
      const target = state.project.lines[action.lineId];
      if (!target) return state;
      return {
        ...state,
        project: {
          ...state.project,
          lines: {
            ...state.project.lines,
            [action.lineId]: { ...target, ...action.patch },
          },
        },
      };
    }

    case 'UNDO': {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      const nextPast = state.past.slice(0, -1);
      const validLineId = previous.lines[state.activeLineId]
        ? state.activeLineId
        : Object.keys(previous.lines)[0] ?? '';
      return {
        ...state,
        project: previous,
        past: nextPast,
        future: [state.project, ...state.future].slice(0, MAX_HISTORY),
        activeLineId: validLineId,
        selection: EMPTY_SELECTION,
        ...sanitizeCompositeUiState(state, previous),
      };
    }

    case 'REDO': {
      if (state.future.length === 0) return state;
      const [next, ...restFuture] = state.future;
      const validLineId = next.lines[state.activeLineId]
        ? state.activeLineId
        : Object.keys(next.lines)[0] ?? '';
      return {
        ...state,
        project: next,
        past: [...state.past, state.project].slice(-MAX_HISTORY),
        future: restFuture,
        activeLineId: validLineId,
        selection: EMPTY_SELECTION,
        ...sanitizeCompositeUiState(state, next),
      };
    }

    case 'SET_TOOL': {
      if (action.tool === state.activeTool) return state;
      let nextSelection = state.selection;
      if (action.tool === 'merge') {
        // 切入合併車站工具時，保留既有已選車站並展開既有站群成員
        const seededIds = [
          ...state.selection.stationIds,
          ...state.selection.groupIds.flatMap(
            (gid) => state.project.stationGroups[gid]?.stationIds ?? []
          ),
        ];
        nextSelection = {
          ...EMPTY_SELECTION,
          stationIds: expandStationIdsWithGroups(seededIds, state.project),
        };
      } else if (action.tool === 'transfer-frame') {
        // 切入轉乘框工具時，將既有選中車站正規化為獨立站與合併站群目標
        const nextGroupSet = new Set(
          state.selection.groupIds.filter((gid) =>
            Boolean(state.project.stationGroups[gid])
          )
        );
        const nextStationSet = new Set<string>();
        for (const sid of state.selection.stationIds) {
          const st = state.project.stations[sid];
          if (!st) continue;
          if (st.groupId && state.project.stationGroups[st.groupId]) {
            nextGroupSet.add(st.groupId);
          } else {
            nextStationSet.add(st.id);
          }
        }
        nextSelection = {
          ...EMPTY_SELECTION,
          stationIds: Array.from(nextStationSet),
          groupIds: Array.from(nextGroupSet),
        };
      } else if (action.tool !== 'select') {
        nextSelection = EMPTY_SELECTION;
      } else if (state.selection.crossingKey) {
        nextSelection = { ...state.selection, crossingKey: null };
      }
      const keepCompositePanel =
        action.tool === 'select' ||
        action.tool === 'draw-line' ||
        action.tool === 'composite';
      return {
        ...state,
        activeTool: action.tool,
        selection: nextSelection,
        drawingCompositeTemplateId:
          action.tool === 'draw-line' ? state.drawingCompositeTemplateId : null,
        compositePanelOpen: keepCompositePanel ? state.compositePanelOpen : false,
        editingCompositePathId: keepCompositePanel
          ? state.editingCompositePathId
          : null,
      };
    }

    case 'SET_ACTIVE_LINE':
      return {
        ...state,
        activeLineId: action.lineId,
        drawingCompositeTemplateId: null,
      };

    case 'SET_DEFAULT_STATION_STYLE':
      return { ...state, defaultStationStyle: action.style };

    case 'SET_DEFAULT_TRANSFER_FRAME_TYPE':
      return { ...state, defaultTransferFrameType: action.frameType };

    case 'SET_DEFAULT_BACKDROP_KIND':
      return { ...state, defaultBackdropKind: action.kind };

    case 'SET_DEFAULT_BACKDROP_PRESET': {
      const spec = getBackdropPreset(action.preset);
      return {
        ...state,
        defaultBackdropPreset: action.preset,
        defaultBackdropKind: spec.defaultKind,
      };
    }

    case 'SET_DEFAULT_ANNOTATION_PRESET': {
      const spec = getTextAnnotationPreset(action.preset);
      return {
        ...state,
        defaultAnnotationPreset: action.preset,
        defaultAnnotationLayer: spec.defaultLayer,
      };
    }

    case 'SET_DEFAULT_ANNOTATION_LAYER':
      return { ...state, defaultAnnotationLayer: action.layer };

    case 'SET_DEFAULT_ANNOTATION_ROTATION':
      return { ...state, defaultAnnotationRotation: action.rotation };

    case 'SET_SNAP_STEP':
      return { ...state, snapStep: action.step };

    case 'SET_ALT_PRESSED':
      return state.altPressed === action.pressed
        ? state
        : { ...state, altPressed: action.pressed };

    case 'SET_SPACE_PRESSED':
      return state.spacePressed === action.pressed
        ? state
        : { ...state, spacePressed: action.pressed };

    case 'SET_VIEWPORT':
      return { ...state, viewport: action.viewport };

    case 'PAN_BY':
      return {
        ...state,
        viewport: {
          ...state.viewport,
          offsetX: state.viewport.offsetX + action.dx,
          offsetY: state.viewport.offsetY + action.dy,
        },
      };

    case 'ZOOM_AT': {
      const clampedZoom = clamp(action.nextZoom, MIN_ZOOM, MAX_ZOOM);
      const ratio = clampedZoom / state.viewport.zoom;
      return {
        ...state,
        viewport: {
          zoom: clampedZoom,
          offsetX: action.pivotX - (action.pivotX - state.viewport.offsetX) * ratio,
          offsetY: action.pivotY - (action.pivotY - state.viewport.offsetY) * ratio,
        },
      };
    }

    case 'SET_CURSOR_GRID':
      if (
        state.cursorGrid?.x === action.point?.x &&
        state.cursorGrid?.y === action.point?.y
      ) {
        return state;
      }
      return { ...state, cursorGrid: action.point };

    case 'SET_SELECTION': {
      const sel = action.selection;
      const pickedNonPath =
        sel.stationIds.length > 0 ||
        sel.groupIds.length > 0 ||
        sel.transferFrameIds.length > 0 ||
        Boolean(sel.crossingKey) ||
        (sel.backdropIds?.length ?? 0) > 0 ||
        Boolean(sel.widgetKey) ||
        (sel.annotationIds?.length ?? 0) > 0;
      const nextEditingPathId =
        state.compositePanelOpen &&
        state.editingCompositePathId !== null &&
        sel.pathIds.length === 1
          ? sel.pathIds[0]
          : state.editingCompositePathId;
      return {
        ...state,
        selection: sel,
        ...(pickedNonPath
          ? { compositePanelOpen: false, editingCompositePathId: null }
          : { editingCompositePathId: nextEditingPathId }),
      };
    }

    case 'CLEAR_SELECTION':
      return { ...state, selection: EMPTY_SELECTION };

    default:
      return state;
  }
}

export type UiThemeMode = 'light' | 'dark' | 'system';

const UI_THEME_STORAGE_KEY = 'railpainter_ui_theme_v1';

function loadStoredUiTheme(): UiThemeMode {
  try {
    const raw = window.localStorage.getItem(UI_THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    // 略過儲存權限限制
  }
  return 'light';
}

function getSystemPrefersDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export interface EditorContextValue {
  state: EditorState;
  /** 編輯器介面主題偏好（淺色／深色／跟隨系統），獨立於畫布背景色 */
  uiTheme: UiThemeMode;
  /** 實際套用於介面的深淺狀態 */
  resolvedUiTheme: 'light' | 'dark';
  setUiTheme: (mode: UiThemeMode) => void;
  toggleUiTheme: () => void;
  /** 結合工具列設定與 Alt 快捷鍵後的實際吸附步進 */
  effectiveSnapStep: GridSnapStep;
  canUndo: boolean;
  canRedo: boolean;
  commitProject: (
    updater: (prev: ProjectData) => ProjectData,
    options?: { nextActiveLineId?: string; nextSelection?: SelectionState }
  ) => void;
  setProjectSilent: (updater: (prev: ProjectData) => ProjectData) => void;
  pushHistorySnapshot: (snapshot: ProjectData) => void;
  updateSettings: (patch: Partial<MapSettings>, recordHistory?: boolean) => void;
  resetAllLabelFontSizeOverrides: () => void;
  toggleGrid: () => void;
  /** 路線管理 CRUD */
  addLine: () => void;
  updateLine: (lineId: string, patch: Partial<RailLine>, recordHistory?: boolean) => void;
  duplicateLine: (lineId: string) => void;
  deleteLine: (lineId: string) => void;
  moveLineOrder: (lineId: string, direction: 'up' | 'down') => void;
  /** 路徑拉線與局部編輯 */
  commitDrawnPath: (lineId: string, points: GridPoint[]) => void;
  commitCompositeDrawnPath: (templateId: string, points: GridPoint[]) => void;
  updatePath: (pathId: string, patch: Partial<RailPath>, recordHistory?: boolean) => void;
  setPathWidthOverride: (
    pathId: string,
    width: number | undefined,
    recordHistory?: boolean
  ) => void;
  setSegmentOverride: (
    pathId: string,
    segIndex: number,
    override: SegmentOverride | null
  ) => void;
  insertPathVertex: (pathId: string, segIndex: number, point: GridPoint) => void;
  deletePathVertex: (pathId: string, vertexIndex: number) => void;
  erasePathSegment: (pathId: string, segIndex: number) => void;
  deletePath: (pathId: string) => void;
  /** 共線調適專屬子頁、共線模板（連動／脫鉤）與站間切段轉共線 */
  openCompositeTuningForPath: (pathId: string) => void;
  openCompositeTuningForTemplate: (templateId?: string | null) => void;
  closeCompositeTuning: () => void;
  createCompositeTemplate: (initialLineId?: string, openPanel?: boolean) => void;
  updateCompositeTemplate: (
    templateId: string,
    patch: Partial<Omit<CompositeTemplate, 'id'>>,
    recordHistory?: boolean
  ) => void;
  deleteCompositeTemplate: (templateId: string) => void;
  startDrawingWithCompositeTemplate: (templateId: string) => void;
  stopDrawingWithCompositeTemplate: () => void;
  splitSpanAndOpenComposite: (span: StationSpanHit, wholePath?: boolean) => void;
  applyTemplateToPath: (pathId: string, templateId: string) => void;
  updatePathCompositeSpec: (
    pathId: string,
    updater: (spec: CompositeSpec) => CompositeSpec,
    recordHistory?: boolean
  ) => void;
  upgradeSinglePathToComposite: (pathId: string, secondLineId: string) => void;
  relinkPathToCompositeTemplate: (pathId: string, templateId?: string) => void;
  savePathAsCompositeTemplate: (pathId: string, name?: string) => void;
  togglePathCompositeReversed: (pathId: string) => void;
  setPathCompositeAlignmentOverride: (
    pathId: string,
    override: CompositeAlignmentOverride | null,
    recordHistory?: boolean
  ) => void;
  applySmartAlignmentToPath: (pathId: string) => boolean;
  revertPathToSingleLine: (pathId: string, keepLineId?: string) => void;
  /** 車站與站間線路刪除 */
  setDefaultStationStyle: (style: StationVisualStyle) => void;
  placeStation: (point: GridPoint, styleOverride?: StationVisualStyle) => void;
  updateStation: (
    stationId: string,
    patch: Partial<Station>,
    recordHistory?: boolean
  ) => void;
  updateStationLabel: (
    stationId: string,
    labelPatch: Partial<StationLabel>,
    recordHistory?: boolean
  ) => void;
  setStationLineCode: (
    stationId: string,
    lineId: string,
    code: string,
    recordHistory?: boolean
  ) => void;
  reorderStationLineCodes: (stationId: string, nextOrder: string[]) => void;
  deleteStation: (stationId: string) => void;
  deleteStations: (stationIds: string[]) => void;
  deleteStationSpan: (span: StationSpanHit) => void;
  /** 合併車站（雙連／多連站）與轉乘框 */
  mergeStations: (stationIds: string[]) => void;
  unmergeStationGroup: (groupId: string) => void;
  updateStationGroup: (
    groupId: string,
    patch: Partial<StationGroup>,
    recordHistory?: boolean
  ) => void;
  updateStationGroupLabel: (
    groupId: string,
    labelPatch: Partial<StationLabel>,
    recordHistory?: boolean
  ) => void;
  setStationGroupLineCode: (
    groupId: string,
    lineId: string,
    code: string,
    recordHistory?: boolean
  ) => void;
  deleteStationGroup: (groupId: string) => void;
  setDefaultTransferFrameType: (frameType: TransferFrameType) => void;
  createTransferFrame: (
    targetIds: string[],
    options?: { frameType?: TransferFrameType; sharedLabel?: boolean }
  ) => void;
  updateTransferFrame: (
    frameId: string,
    patch: Partial<TransferFrame>,
    recordHistory?: boolean
  ) => void;
  updateTransferFrameLabel: (
    frameId: string,
    labelPatch: Partial<StationLabel>,
    recordHistory?: boolean
  ) => void;
  deleteTransferFrame: (frameId: string) => void;
  /** 立體交叉：點擊循環翻轉交會點上下順序（2 線互換、3+ 線輪流置頂） */
  cycleCrossingOrder: (crossingKey: string, currentOrder: string[]) => void;
  /** 立體交叉：更新單一交會點之高低順序、樣式或縫隙覆寫 */
  updateCrossingOverride: (
    crossingKey: string,
    patch: Partial<Omit<CrossingOverride, 'key'>>,
    fallbackOrder: string[],
    recordHistory?: boolean
  ) => void;
  /** 立體交叉：清除單一交會點覆寫，恢復依路線 zIndex 與全域樣式 */
  resetCrossingOverride: (crossingKey: string) => void;
  /** 立體交叉：重設全圖所有自訂交會覆寫 */
  resetAllCrossingOverrides: () => void;
  /** 水域／地理底圖：設定預設繪製形態（河流帶／封閉多邊形）與色票預設 */
  setDefaultBackdropKind: (kind: BackdropShapeKind) => void;
  setDefaultBackdropPreset: (preset: BackdropPresetId) => void;
  /** 水域／地理底圖：提交 8 方位繪製完成之河流或封閉區域 */
  commitBackdropShape: (
    rawPoints: GridPoint[],
    kind: BackdropShapeKind,
    flipBend: boolean
  ) => void;
  updateBackdropShape: (
    shapeId: string,
    patch: Partial<BackdropShape>,
    recordHistory?: boolean
  ) => void;
  applyBackdropPresetToShape: (
    shapeId: string,
    preset: BackdropPresetId
  ) => void;
  duplicateBackdropShape: (shapeId: string) => void;
  deleteBackdropShape: (shapeId: string) => void;
  moveBackdropOrder: (shapeId: string, direction: 'up' | 'down') => void;
  deleteBackdropVertex: (shapeId: string, vertexIndex: number) => void;
  /** 世界座標版面元件（自動圖例、標題框、指北針）更新、開關與四角一鍵貼齊 */
  updateLegendWidget: (
    patch: Partial<LegendWidgetConfig>,
    recordHistory?: boolean
  ) => void;
  updateTitleBlock: (
    patch: Partial<TitleBlockConfig>,
    recordHistory?: boolean
  ) => void;
  updateNorthArrow: (
    patch: Partial<NorthArrowConfig>,
    recordHistory?: boolean
  ) => void;
  toggleWidgetVisible: (widgetKey: MapWidgetKey) => void;
  snapWidgetToCorner: (widgetKey: MapWidgetKey, corner: MapCornerSlot) => void;
  hideWidget: (widgetKey: MapWidgetKey) => void;
  /** 地理浮水印與自由文字標註（工具 A）預設與 CRUD */
  setDefaultAnnotationPreset: (preset: TextAnnotationPresetId) => void;
  setDefaultAnnotationLayer: (layer: TextAnnotationLayer) => void;
  setDefaultAnnotationRotation: (rotation: number) => void;
  placeTextAnnotation: (point: GridPoint) => void;
  updateTextAnnotation: (
    annotationId: string,
    patch: Partial<TextAnnotation>,
    recordHistory?: boolean
  ) => void;
  applyAnnotationPreset: (
    annotationId: string,
    preset: TextAnnotationPresetId
  ) => void;
  duplicateTextAnnotation: (annotationId: string) => void;
  deleteTextAnnotation: (annotationId: string) => void;
  /** 一鍵套用地圖風格預設集 */
  applyThemePreset: (preset: MapThemePreset) => void;
  /** 載入外部驗證後的專案資料（支援 Ctrl+Z 復原） */
  importProject: (project: ProjectData) => void;
  /** 建立空白畫布專案（保留起始路線，支援 Ctrl+Z 復原） */
  newBlankProject: () => void;
  /** 最近一次自動暫存至 localStorage 的時間戳 */
  lastSavedAt: number | null;
  loadShowcase: () => void;
  clearCanvasPaths: () => void;
  undo: () => void;
  redo: () => void;
  setTool: (tool: EditorTool) => void;
  setActiveLineId: (lineId: string) => void;
  setSnapStep: (step: GridSnapStep) => void;
  toggleSnapStep: () => void;
  setAltPressed: (pressed: boolean) => void;
  setSpacePressed: (pressed: boolean) => void;
  setViewport: (viewport: Viewport) => void;
  panBy: (dx: number, dy: number) => void;
  zoomAt: (nextZoom: number, pivotX: number, pivotY: number) => void;
  centerOrigin: (canvasWidth: number, canvasHeight: number) => void;
  setCursorGrid: (point: GridPoint | null) => void;
  setSelection: (selection: SelectionState) => void;
  clearSelection: () => void;
}

const EditorContext = createContext<EditorContextValue | null>(null);

export const EditorProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, dispatch] = useReducer(editorReducer, undefined, createInitialState);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [uiTheme, setUiThemeState] = useState<UiThemeMode>(loadStoredUiTheme);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(
    getSystemPrefersDark
  );
  const isFirstMountRef = useRef(true);
  const latestProjectRef = useRef(state.project);
  const hasPendingSaveRef = useRef(false);
  latestProjectRef.current = state.project;

  const resolvedUiTheme: 'light' | 'dark' =
    uiTheme === 'system' ? (systemPrefersDark ? 'dark' : 'light') : uiTheme;

  // 監聽作業系統深色偏好變更（當使用者選擇「跟隨系統」時即時更新）
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
      setSystemPrefersDark(e.matches);
    };
    setSystemPrefersDark(mql.matches);
    mql.addEventListener('change', handleChange);
    return () => mql.removeEventListener('change', handleChange);
  }, []);

  // 同步介面深淺模式至根節點 data-ui-theme 並持久化至 localStorage
  useEffect(() => {
    document.documentElement.dataset.uiTheme = resolvedUiTheme;
    document.documentElement.style.colorScheme = resolvedUiTheme;
  }, [resolvedUiTheme]);

  const setUiTheme = useCallback((mode: UiThemeMode) => {
    setUiThemeState(mode);
    try {
      window.localStorage.setItem(UI_THEME_STORAGE_KEY, mode);
    } catch {
      // 略過儲存權限限制
    }
  }, []);

  const toggleUiTheme = useCallback(() => {
    const next: UiThemeMode = resolvedUiTheme === 'dark' ? 'light' : 'dark';
    setUiTheme(next);
  }, [resolvedUiTheme, setUiTheme]);

  // 防抖 600ms 自動暫存至 localStorage，並於關閉頁面前補存未寫入變更
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      return;
    }
    hasPendingSaveRef.current = true;
    const timer = window.setTimeout(() => {
      if (saveAutosavedProject(state.project)) {
        hasPendingSaveRef.current = false;
        setLastSavedAt(Date.now());
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [state.project]);

  useEffect(() => {
    const handleBeforeUnload = () => {
      if (hasPendingSaveRef.current) {
        saveAutosavedProject(latestProjectRef.current);
        hasPendingSaveRef.current = false;
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  const effectiveSnapStep: GridSnapStep = state.altPressed
    ? state.snapStep === 1
      ? 0.5
      : 1
    : state.snapStep;

  const commitProject = useCallback(
    (
      updater: (prev: ProjectData) => ProjectData,
      options?: { nextActiveLineId?: string; nextSelection?: SelectionState }
    ) => {
      dispatch({
        type: 'COMMIT_PROJECT',
        updater,
        nextActiveLineId: options?.nextActiveLineId,
        nextSelection: options?.nextSelection,
      });
    },
    []
  );

  const setProjectSilent = useCallback(
    (updater: (prev: ProjectData) => ProjectData) => {
      dispatch({ type: 'SET_PROJECT_SILENT', updater });
    },
    []
  );

  const pushHistorySnapshot = useCallback((snapshot: ProjectData) => {
    dispatch({ type: 'PUSH_HISTORY_SNAPSHOT', snapshot });
  }, []);

  const updateSettings = useCallback(
    (patch: Partial<MapSettings>, recordHistory = false) => {
      dispatch({ type: 'UPDATE_SETTINGS', patch, recordHistory });
    },
    []
  );

  // 一鍵收回全圖所有車站／合併站／轉乘框之「獨立字級」解除鎖定狀態，重新跟隨全域字級（支援 Ctrl+Z 復原）
  const resetAllLabelFontSizeOverrides = useCallback(() => {
    dispatch({
      type: 'COMMIT_PROJECT',
      updater: (prev) => {
        let changed = false;

        const nextStations: Record<string, Station> = {};
        for (const [sid, st] of Object.entries(prev.stations)) {
          if (st.label.ignoreGlobalFontSize) {
            changed = true;
            const { ignoreGlobalFontSize: _removed, ...restLabel } = st.label;
            nextStations[sid] = { ...st, label: restLabel };
          } else {
            nextStations[sid] = st;
          }
        }

        const nextGroups: Record<string, StationGroup> = {};
        for (const [gid, grp] of Object.entries(prev.stationGroups)) {
          if (grp.label.ignoreGlobalFontSize) {
            changed = true;
            const { ignoreGlobalFontSize: _removed, ...restLabel } = grp.label;
            nextGroups[gid] = { ...grp, label: restLabel };
          } else {
            nextGroups[gid] = grp;
          }
        }

        const nextFrames: Record<string, TransferFrame> = {};
        for (const [fid, frame] of Object.entries(prev.transferFrames)) {
          if (frame.label?.ignoreGlobalFontSize) {
            changed = true;
            const { ignoreGlobalFontSize: _removed, ...restLabel } = frame.label;
            nextFrames[fid] = { ...frame, label: restLabel };
          } else {
            nextFrames[fid] = frame;
          }
        }

        if (!changed) return prev;
        return {
          ...prev,
          stations: nextStations,
          stationGroups: nextGroups,
          transferFrames: nextFrames,
        };
      },
    });
  }, []);

  const toggleGrid = useCallback(() => {
    dispatch({
      type: 'UPDATE_SETTINGS',
      patch: { showGrid: !state.project.settings.showGrid },
      recordHistory: false,
    });
  }, [state.project.settings.showGrid]);

  const addLine = useCallback(() => {
    const newId = createId('line');
    dispatch({
      type: 'COMMIT_PROJECT',
      nextActiveLineId: newId,
      updater: (prev) => {
        const existing = Object.values(prev.lines);
        const usedColors = new Set(existing.map((l) => l.color.toUpperCase()));
        const unusedSwatch =
          TRANSIT_COLOR_SWATCHES.find((s) => !usedColors.has(s.hex.toUpperCase())) ??
          TRANSIT_COLOR_SWATCHES[existing.length % TRANSIT_COLOR_SWATCHES.length];
        const maxZ = existing.reduce((acc, l) => Math.max(acc, l.zIndex), 0);
        const indexNum = existing.length + 1;

        const nextLine: RailLine = {
          id: newId,
          name: `新路線 ${indexNum}`,
          code: `L${indexNum}`,
          color: unusedSwatch.hex,
          secondaryColor: '#FFFFFF',
          outlineColor: '#1E293B',
          width: 1,
          style: 'solid',
          stripeLength: 1,
          zIndex: maxZ + 10,
          bridgeHalo: false,
          visible: true,
        };

        return {
          ...prev,
          lines: {
            ...prev.lines,
            [newId]: nextLine,
          },
        };
      },
    });
  }, []);

  const updateLine = useCallback(
    (lineId: string, patch: Partial<RailLine>, recordHistory = true) => {
      if (!recordHistory) {
        dispatch({ type: 'UPDATE_LINE_SILENT', lineId, patch });
        return;
      }
      dispatch({
        type: 'COMMIT_PROJECT',
        updater: (prev) => {
          const target = prev.lines[lineId];
          if (!target) return prev;
          return {
            ...prev,
            lines: {
              ...prev.lines,
              [lineId]: { ...target, ...patch },
            },
          };
        },
      });
    },
    []
  );

  const duplicateLine = useCallback((lineId: string) => {
    const newId = createId('line');
    dispatch({
      type: 'COMMIT_PROJECT',
      nextActiveLineId: newId,
      updater: (prev) => {
        const source = prev.lines[lineId];
        if (!source) return prev;
        const maxZ = Object.values(prev.lines).reduce(
          (acc, l) => Math.max(acc, l.zIndex),
          0
        );
        return {
          ...prev,
          lines: {
            ...prev.lines,
            [newId]: {
              ...source,
              id: newId,
              name: `${source.name}（複製）`,
              zIndex: maxZ + 10,
            },
          },
        };
      },
    });
  }, []);

  const deleteLine = useCallback((lineId: string) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      updater: (prev) => {
        if (!prev.lines[lineId]) return prev;
        const nextLines = { ...prev.lines };
        delete nextLines[lineId];

        const removedLaneIds = new Set<string>();
        const nextTemplates: ProjectData['compositeTemplates'] = {};
        const demotedTemplateFallbackLine = new Map<string, string>();
        let templatesChanged = false;

        const remapAlignment = (
          alignment: 'center' | 'left-edge' | 'right-edge' | 'lane',
          alignmentLaneIndex: number | undefined,
          oldLanes: { id: string }[],
          keptLanes: { id: string }[]
        ): {
          alignment: 'center' | 'left-edge' | 'right-edge' | 'lane';
          alignmentLaneIndex?: number;
        } => {
          if (alignment !== 'lane') {
            return { alignment, alignmentLaneIndex: undefined };
          }
          const idx = alignmentLaneIndex ?? 0;
          const anchorLane = oldLanes[idx];
          if (!anchorLane) {
            return { alignment: 'center', alignmentLaneIndex: undefined };
          }
          const nextIdx = keptLanes.findIndex((lane) => lane.id === anchorLane.id);
          if (nextIdx === -1) {
            return { alignment: 'center', alignmentLaneIndex: undefined };
          }
          return { alignment: 'lane', alignmentLaneIndex: nextIdx };
        };

        for (const [tid, tpl] of Object.entries(prev.compositeTemplates ?? {})) {
          const keptLanes = tpl.lanes.filter((lane) => {
            if (lane.lineId === lineId) {
              removedLaneIds.add(lane.id);
              return false;
            }
            return true;
          });
          if (keptLanes.length === tpl.lanes.length) {
            nextTemplates[tid] = tpl;
            continue;
          }
          templatesChanged = true;
          if (keptLanes.length >= 2) {
            const remapped = remapAlignment(
              tpl.alignment,
              tpl.alignmentLaneIndex,
              tpl.lanes,
              keptLanes
            );
            nextTemplates[tid] = {
              ...tpl,
              lanes: keptLanes,
              alignment: remapped.alignment,
              alignmentLaneIndex: remapped.alignmentLaneIndex,
            };
          } else if (keptLanes.length === 1 && nextLines[keptLanes[0].lineId]) {
            demotedTemplateFallbackLine.set(tid, keptLanes[0].lineId);
          }
        }

        const nextPaths: ProjectData['paths'] = {};
        for (const [pid, path] of Object.entries(prev.paths)) {
          const isLinkedTemplate =
            Boolean(path.compositeTemplateId) && !path.compositeDetached;

          if (isLinkedTemplate && path.compositeTemplateId) {
            const survivingTpl = nextTemplates[path.compositeTemplateId];
            if (survivingTpl) {
              const firstLaneLineId = survivingTpl.lanes[0]?.lineId;
              const nextLineId =
                path.lineId === lineId && firstLaneLineId
                  ? firstLaneLineId
                  : path.lineId;
              const override = path.compositeAlignmentOverride;
              const prevTpl = prev.compositeTemplates?.[path.compositeTemplateId];
              let nextOverride = override;
              if (
                override &&
                override.alignment === 'lane' &&
                prevTpl &&
                prevTpl.lanes.length !== survivingTpl.lanes.length
              ) {
                const remapped = remapAlignment(
                  override.alignment,
                  override.alignmentLaneIndex,
                  prevTpl.lanes,
                  survivingTpl.lanes
                );
                nextOverride = {
                  ...override,
                  alignment: remapped.alignment,
                  alignmentLaneIndex: remapped.alignmentLaneIndex,
                };
              }
              nextPaths[pid] = {
                ...path,
                lineId: nextLineId,
                ...(nextOverride !== override
                  ? { compositeAlignmentOverride: nextOverride }
                  : {}),
              };
            } else {
              const fallbackLineId = demotedTemplateFallbackLine.get(
                path.compositeTemplateId
              );
              if (fallbackLineId && nextLines[fallbackLineId]) {
                const {
                  compositeTemplateId: _tid,
                  compositeDetached: _det,
                  composite: _comp,
                  compositeReversed: _rev,
                  compositeAlignmentOverride: _align,
                  ...rest
                } = path;
                nextPaths[pid] = {
                  ...rest,
                  lineId: fallbackLineId,
                };
              }
            }
            continue;
          }

          if (path.composite) {
            const keptLanes = path.composite.lanes.filter((lane) => {
              if (lane.lineId === lineId) {
                removedLaneIds.add(lane.id);
                return false;
              }
              return true;
            });
            if (keptLanes.length >= 2) {
              const remappedSpec = remapAlignment(
                path.composite.alignment,
                path.composite.alignmentLaneIndex,
                path.composite.lanes,
                keptLanes
              );
              const override = path.compositeAlignmentOverride;
              const remappedOverride =
                override && override.alignment === 'lane'
                  ? {
                      ...override,
                      ...remapAlignment(
                        override.alignment,
                        override.alignmentLaneIndex,
                        path.composite.lanes,
                        keptLanes
                      ),
                    }
                  : override;
              nextPaths[pid] = {
                ...path,
                lineId:
                  path.lineId === lineId ? keptLanes[0].lineId : path.lineId,
                composite: {
                  ...path.composite,
                  lanes: keptLanes,
                  alignment: remappedSpec.alignment,
                  alignmentLaneIndex: remappedSpec.alignmentLaneIndex,
                },
                ...(remappedOverride !== override
                  ? { compositeAlignmentOverride: remappedOverride }
                  : {}),
              };
            } else if (
              keptLanes.length === 1 &&
              nextLines[keptLanes[0].lineId]
            ) {
              const {
                compositeTemplateId: _tid,
                compositeDetached: _det,
                composite: _comp,
                compositeReversed: _rev,
                compositeAlignmentOverride: _align,
                ...rest
              } = path;
              nextPaths[pid] = {
                ...rest,
                lineId: keptLanes[0].lineId,
              };
            }
            continue;
          }

          if (path.lineId !== lineId) {
            nextPaths[pid] = path;
          }
        }

        let stationsChanged = false;
        const nextStations: ProjectData['stations'] = { ...prev.stations };
        for (const [sid, st] of Object.entries(prev.stations)) {
          const hasCode =
            st.lineCodes &&
            Object.prototype.hasOwnProperty.call(st.lineCodes, lineId);
          const hasOrder = st.lineCodeOrder?.includes(lineId);
          const hasRemovedLane =
            removedLaneIds.size > 0 &&
            st.stoppedLaneIds?.some((lid) => removedLaneIds.has(lid));
          if (!hasCode && !hasOrder && !hasRemovedLane) continue;

          stationsChanged = true;
          const nextCodes = st.lineCodes ? { ...st.lineCodes } : undefined;
          if (nextCodes) delete nextCodes[lineId];
          const nextOrder = st.lineCodeOrder?.filter((lid) => lid !== lineId);
          const nextStopped = hasRemovedLane
            ? st.stoppedLaneIds?.filter((lid) => !removedLaneIds.has(lid))
            : st.stoppedLaneIds;
          nextStations[sid] = {
            ...st,
            lineCodes:
              nextCodes && Object.keys(nextCodes).length > 0
                ? nextCodes
                : undefined,
            lineCodeOrder:
              nextOrder && nextOrder.length > 0 ? nextOrder : undefined,
            stoppedLaneIds:
              nextStopped && nextStopped.length > 0 ? nextStopped : undefined,
          };
        }

        return {
          ...prev,
          lines: nextLines,
          paths: nextPaths,
          ...(templatesChanged ? { compositeTemplates: nextTemplates } : {}),
          crossingOverrides: pruneCrossingOverridesByPaths(
            prev.crossingOverrides,
            nextPaths
          ),
          ...(stationsChanged ? { stations: nextStations } : {}),
        };
      },
    });
  }, []);

  const moveLineOrder = useCallback((lineId: string, direction: 'up' | 'down') => {
    dispatch({
      type: 'COMMIT_PROJECT',
      updater: (prev) => {
        const ordered = Object.values(prev.lines).sort((a, b) => a.zIndex - b.zIndex);
        const idx = ordered.findIndex((l) => l.id === lineId);
        if (idx === -1) return prev;
        const swapIdx = direction === 'up' ? idx + 1 : idx - 1;
        if (swapIdx < 0 || swapIdx >= ordered.length) return prev;

        const nextOrder = [...ordered];
        [nextOrder[idx], nextOrder[swapIdx]] = [nextOrder[swapIdx], nextOrder[idx]];

        const nextLines: Record<string, RailLine> = {};
        nextOrder.forEach((line, i) => {
          nextLines[line.id] = { ...line, zIndex: (i + 1) * 10 };
        });

        return {
          ...prev,
          lines: nextLines,
        };
      },
    });
  }, []);

  const commitDrawnPath = useCallback((lineId: string, points: GridPoint[]) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      updater: (prev) => applyCommitDrawnPath(prev, lineId, points).project,
    });
  }, []);

  const commitCompositeDrawnPath = useCallback(
    (templateId: string, points: GridPoint[]) => {
      dispatch({
        type: 'COMMIT_PROJECT',
        updater: (prev) =>
          applyCommitCompositeDrawnPath(prev, templateId, points).project,
      });
    },
    []
  );

  const updatePath = useCallback(
    (pathId: string, patch: Partial<RailPath>, recordHistory = true) => {
      const applyPatch = (prev: ProjectData): ProjectData => {
        const target = prev.paths[pathId];
        if (!target) return prev;
        return {
          ...prev,
          paths: {
            ...prev.paths,
            [pathId]: { ...target, ...patch },
          },
        };
      };
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyPatch });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyPatch });
      }
    },
    []
  );

  const setPathWidthOverride = useCallback(
    (pathId: string, width: number | undefined, recordHistory = true) => {
      const applyWidth = (prev: ProjectData): ProjectData => {
        const target = prev.paths[pathId];
        if (!target) return prev;
        const nextWidth =
          width === undefined ? undefined : clampSinglePathWidth(width);
        if (target.widthOverride === nextWidth) return prev;
        return {
          ...prev,
          paths: {
            ...prev.paths,
            [pathId]: {
              ...target,
              widthOverride: nextWidth,
            },
          },
        };
      };
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyWidth });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyWidth });
      }
    },
    []
  );

  const openCompositeTuningForPath = useCallback((pathId: string) => {
    dispatch({ type: 'OPEN_COMPOSITE_TUNING', pathId });
  }, []);

  const openCompositeTuningForTemplate = useCallback(
    (templateId?: string | null) => {
      dispatch({ type: 'OPEN_COMPOSITE_TUNING', pathId: null, templateId });
    },
    []
  );

  const closeCompositeTuning = useCallback(() => {
    dispatch({ type: 'CLOSE_COMPOSITE_TUNING' });
  }, []);

  const createCompositeTemplate = useCallback(
    (initialLineId?: string, openPanel = true) => {
      dispatch({ type: 'CREATE_COMPOSITE_TEMPLATE', initialLineId, openPanel });
    },
    []
  );

  const updateCompositeTemplate = useCallback(
    (
      templateId: string,
      patch: Partial<Omit<CompositeTemplate, 'id'>>,
      recordHistory = true
    ) => {
      const applyUpdate = (prev: ProjectData): ProjectData => {
        const target = prev.compositeTemplates?.[templateId];
        if (!target) return prev;
        const nextLanes = patch.lanes
          ? patch.lanes.map((lane) => ({
              ...lane,
              width: clampCompositeLaneWidth(lane.width),
            }))
          : target.lanes;
        if (nextLanes.length < 2) return prev;

        const nextAlignment = patch.alignment ?? target.alignment;
        const rawIdx =
          patch.alignmentLaneIndex !== undefined
            ? patch.alignmentLaneIndex
            : target.alignmentLaneIndex ?? 0;
        const nextTpl: CompositeTemplate = {
          ...target,
          ...patch,
          id: target.id,
          name:
            patch.name !== undefined
              ? patch.name
              : target.name,
          lanes: nextLanes,
          laneGap:
            patch.laneGap !== undefined
              ? clampCompositeLaneGap(patch.laneGap)
              : target.laneGap,
          alignment: nextAlignment,
          alignmentLaneIndex:
            nextAlignment === 'lane'
              ? clamp(Math.floor(rawIdx), 0, nextLanes.length - 1)
              : undefined,
          lateralOffset:
            patch.lateralOffset !== undefined
              ? Math.round(clamp(patch.lateralOffset, -2, 2) * 100) / 100
              : target.lateralOffset,
        };
        return {
          ...prev,
          compositeTemplates: {
            ...prev.compositeTemplates,
            [templateId]: nextTpl,
          },
        };
      };
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyUpdate });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyUpdate });
      }
    },
    []
  );

  const deleteCompositeTemplate = useCallback((templateId: string) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      updater: (prev) => {
        const tpl = prev.compositeTemplates?.[templateId];
        if (!tpl) return prev;
        const nextTemplates = { ...prev.compositeTemplates };
        delete nextTemplates[templateId];

        // 刪除模板時將所有連動中的路徑轉為脫鉤獨立共線，確保畫布既有路線絕不消失
        const nextPaths: ProjectData['paths'] = {};
        for (const [pid, path] of Object.entries(prev.paths)) {
          if (path.compositeTemplateId === templateId) {
            if (!path.compositeDetached) {
              const resolved = resolvePathCompositeSpec(
                path,
                prev.compositeTemplates,
                prev.lines
              );
              if (resolved && resolved.lanes.length >= 2) {
                nextPaths[pid] = {
                  ...path,
                  compositeTemplateId: null,
                  compositeDetached: true,
                  compositeReversed: undefined,
                  compositeAlignmentOverride: undefined,
                  composite: {
                    lanes: resolved.lanes.map((l) => ({
                      id: l.id,
                      lineId: l.lineId,
                      width: l.widthGrid,
                      ...(l.styleOverride ? { styleOverride: l.styleOverride } : {}),
                    })),
                    laneGap: resolved.laneGapGrid,
                    alignment: resolved.alignment,
                    alignmentLaneIndex:
                      resolved.alignment === 'lane'
                        ? resolved.alignmentLaneIndex
                        : undefined,
                    lateralOffset: resolved.lateralOffsetGrid || undefined,
                  },
                };
              } else {
                const {
                  compositeTemplateId: _tid,
                  compositeDetached: _det,
                  composite: _comp,
                  compositeReversed: _rev,
                  compositeAlignmentOverride: _align,
                  ...rest
                } = path;
                nextPaths[pid] = rest;
              }
            } else {
              nextPaths[pid] = {
                ...path,
                compositeTemplateId: null,
              };
            }
          } else {
            nextPaths[pid] = path;
          }
        }

        return {
          ...prev,
          compositeTemplates: nextTemplates,
          paths: nextPaths,
        };
      },
    });
  }, []);

  const startDrawingWithCompositeTemplate = useCallback((templateId: string) => {
    dispatch({
      type: 'SET_DRAWING_COMPOSITE_TEMPLATE',
      templateId,
      switchToDrawTool: true,
    });
  }, []);

  const stopDrawingWithCompositeTemplate = useCallback(() => {
    dispatch({ type: 'SET_DRAWING_COMPOSITE_TEMPLATE', templateId: null });
  }, []);

  const splitSpanAndOpenComposite = useCallback(
    (span: StationSpanHit, wholePath = false) => {
      dispatch({ type: 'SPLIT_SPAN_AND_OPEN_COMPOSITE', span, wholePath });
    },
    []
  );

  const applyTemplateToPath = useCallback((pathId: string, templateId: string) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      updater: (prev) => {
        const path = prev.paths[pathId];
        const tpl = prev.compositeTemplates?.[templateId];
        if (!path || !tpl) return prev;
        const firstLineId = tpl.lanes.find((l) => Boolean(prev.lines[l.lineId]))?.lineId;
        if (!firstLineId) return prev;

        const smartAlign = !path.closed
          ? findSmartAlignmentForCompositePath(
              path.points,
              tpl,
              prev.paths,
              prev.compositeTemplates,
              prev.lines,
              pathId
            )
          : null;

        const nextPath: RailPath = {
          ...path,
          lineId: firstLineId,
          startJunction: null,
          endJunction: null,
          segmentOverrides: undefined,
          widthOverride: undefined,
          compositeTemplateId: tpl.id,
          compositeDetached: false,
          composite: undefined,
          compositeReversed: smartAlign?.reversed ? true : undefined,
          compositeAlignmentOverride: smartAlign?.alignmentOverride ?? undefined,
        };
        return {
          ...prev,
          paths: {
            ...prev.paths,
            [pathId]: nextPath,
          },
        };
      },
    });
  }, []);

  const updatePathCompositeSpec = useCallback(
    (
      pathId: string,
      updater: (spec: CompositeSpec) => CompositeSpec,
      recordHistory = true
    ) => {
      const applyUpdate = (prev: ProjectData): ProjectData => {
        const path = prev.paths[pathId];
        if (!path) return prev;
        const resolved = resolvePathCompositeSpec(
          path,
          prev.compositeTemplates,
          prev.lines
        );
        const baseSpec: CompositeSpec = resolved
          ? {
              lanes: resolved.lanes.map((l) => ({
                id: l.id,
                lineId: l.lineId,
                width: l.widthGrid,
                ...(l.styleOverride ? { styleOverride: l.styleOverride } : {}),
              })),
              laneGap: resolved.laneGapGrid,
              alignment: resolved.alignment,
              alignmentLaneIndex:
                resolved.alignment === 'lane'
                  ? resolved.alignmentLaneIndex
                  : undefined,
              lateralOffset: resolved.lateralOffsetGrid || undefined,
            }
          : {
              lanes: [
                createCompositeLane(
                  path.lineId,
                  clampCompositeLaneWidth(
                    Math.min(
                      path.widthOverride ?? prev.lines[path.lineId]?.width ?? 0.5,
                      0.5
                    )
                  )
                ),
              ],
              laneGap: 0,
              alignment: 'center',
            };

        const rawNext = updater(baseSpec);
        const validLanes = rawNext.lanes
          .filter((l) => Boolean(prev.lines[l.lineId]))
          .map((l) => ({
            ...l,
            width: clampCompositeLaneWidth(l.width),
          }));

        // 若剩餘子軌少於 2 條，自動退回單線路徑
        if (validLanes.length < 2) {
          const keepLineId = validLanes[0]?.lineId ?? path.lineId;
          const {
            compositeTemplateId: _tid,
            compositeDetached: _det,
            composite: _comp,
            compositeReversed: _rev,
            compositeAlignmentOverride: _align,
            ...rest
          } = path;
          return {
            ...prev,
            paths: {
              ...prev.paths,
              [pathId]: {
                ...rest,
                lineId: prev.lines[keepLineId] ? keepLineId : path.lineId,
              },
            },
          };
        }

        const nextAlign = rawNext.alignment ?? 'center';
        const nextSpec: CompositeSpec = {
          lanes: validLanes,
          laneGap: clampCompositeLaneGap(rawNext.laneGap),
          alignment: nextAlign,
          alignmentLaneIndex:
            nextAlign === 'lane'
              ? clamp(
                  Math.floor(rawNext.alignmentLaneIndex ?? 0),
                  0,
                  validLanes.length - 1
                )
              : undefined,
          lateralOffset:
            rawNext.lateralOffset !== undefined &&
            Math.abs(rawNext.lateralOffset) > 1e-4
              ? Math.round(clamp(rawNext.lateralOffset, -2, 2) * 100) / 100
              : undefined,
        };

        return {
          ...prev,
          paths: {
            ...prev.paths,
            [pathId]: {
              ...path,
              lineId: validLanes[0].lineId,
              startJunction: null,
              endJunction: null,
              segmentOverrides: undefined,
              widthOverride: undefined,
              // 保留原本的 compositeTemplateId 參照，讓使用者隨時可一鍵「恢復連動模板」
              compositeDetached: true,
              compositeReversed: undefined,
              compositeAlignmentOverride: undefined,
              composite: nextSpec,
            },
          },
        };
      };

      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyUpdate });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyUpdate });
      }
    },
    []
  );

  const upgradeSinglePathToComposite = useCallback(
    (pathId: string, secondLineId: string) => {
      dispatch({
        type: 'COMMIT_PROJECT',
        updater: (prev) => {
          const path = prev.paths[pathId];
          const firstLine = path ? prev.lines[path.lineId] : null;
          const secondLine = prev.lines[secondLineId];
          if (!path || !firstLine || !secondLine) return prev;

          const w1 = clampCompositeLaneWidth(
            Math.min(path.widthOverride ?? firstLine.width, 0.5)
          );
          const w2 = clampCompositeLaneWidth(Math.min(secondLine.width, 0.5));
          const initialSpec: CompositeSpec = {
            lanes: [
              createCompositeLane(firstLine.id, w1),
              createCompositeLane(secondLine.id, w2),
            ],
            laneGap: firstLine.id === secondLine.id ? 0.06 : 0,
            alignment: 'center',
          };

          const smartAlign = !path.closed
            ? findSmartAlignmentForCompositePath(
                path.points,
                initialSpec,
                prev.paths,
                prev.compositeTemplates,
                prev.lines,
                pathId
              )
            : null;

          const finalLanes = smartAlign?.reversed
            ? [...initialSpec.lanes].reverse()
            : initialSpec.lanes;
          const finalSpec: CompositeSpec = {
            ...initialSpec,
            lanes: finalLanes,
            alignment: smartAlign?.alignmentOverride.alignment ?? 'center',
            alignmentLaneIndex: smartAlign?.alignmentOverride.alignmentLaneIndex,
            lateralOffset: smartAlign?.alignmentOverride.lateralOffset,
          };

          return {
            ...prev,
            paths: {
              ...prev.paths,
              [pathId]: {
                ...path,
                startJunction: null,
                endJunction: null,
                segmentOverrides: undefined,
                widthOverride: undefined,
                compositeTemplateId: null,
                compositeDetached: true,
                compositeReversed: undefined,
                compositeAlignmentOverride: undefined,
                composite: finalSpec,
              },
            },
          };
        },
      });
    },
    []
  );

  const relinkPathToCompositeTemplate = useCallback(
    (pathId: string, templateId?: string) => {
      dispatch({
        type: 'COMMIT_PROJECT',
        updater: (prev) => {
          const path = prev.paths[pathId];
          if (!path) return prev;
          const targetTplId = templateId ?? path.compositeTemplateId;
          if (!targetTplId || !prev.compositeTemplates?.[targetTplId]) {
            return prev;
          }
          const tpl = prev.compositeTemplates[targetTplId];
          const firstLineId =
            tpl.lanes.find((l) => Boolean(prev.lines[l.lineId]))?.lineId ??
            path.lineId;
          return {
            ...prev,
            paths: {
              ...prev.paths,
              [pathId]: {
                ...path,
                lineId: firstLineId,
                compositeTemplateId: targetTplId,
                compositeDetached: false,
                composite: undefined,
              },
            },
          };
        },
      });
    },
    []
  );

  const savePathAsCompositeTemplate = useCallback(
    (pathId: string, name?: string) => {
      dispatch({ type: 'SAVE_PATH_AS_COMPOSITE_TEMPLATE', pathId, name });
    },
    []
  );

  const togglePathCompositeReversed = useCallback((pathId: string) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      updater: (prev) => {
        const path = prev.paths[pathId];
        if (!path) return prev;
        const isLinked =
          Boolean(path.compositeTemplateId) &&
          !path.compositeDetached &&
          Boolean(prev.compositeTemplates?.[path.compositeTemplateId!]);

        if (isLinked) {
          return {
            ...prev,
            paths: {
              ...prev.paths,
              [pathId]: {
                ...path,
                compositeReversed: !path.compositeReversed,
              },
            },
          };
        }

        if (path.composite && path.composite.lanes.length >= 2) {
          const n = path.composite.lanes.length;
          const nextLanes = [...path.composite.lanes].reverse();
          const nextLaneIdx =
            path.composite.alignment === 'lane'
              ? n - 1 - clamp(path.composite.alignmentLaneIndex ?? 0, 0, n - 1)
              : undefined;
          return {
            ...prev,
            paths: {
              ...prev.paths,
              [pathId]: {
                ...path,
                composite: {
                  ...path.composite,
                  lanes: nextLanes,
                  alignmentLaneIndex: nextLaneIdx,
                },
              },
            },
          };
        }

        return prev;
      },
    });
  }, []);

  const setPathCompositeAlignmentOverride = useCallback(
    (
      pathId: string,
      override: CompositeAlignmentOverride | null,
      recordHistory = true
    ) => {
      const applyAlign = (prev: ProjectData): ProjectData => {
        const path = prev.paths[pathId];
        if (!path) return prev;
        const isLinked =
          Boolean(path.compositeTemplateId) &&
          !path.compositeDetached &&
          Boolean(prev.compositeTemplates?.[path.compositeTemplateId!]);

        if (isLinked) {
          const tpl = prev.compositeTemplates[path.compositeTemplateId!];
          const normalized: CompositeAlignmentOverride | undefined = override
            ? {
                alignment: override.alignment,
                alignmentLaneIndex:
                  override.alignment === 'lane'
                    ? clamp(
                        Math.floor(override.alignmentLaneIndex ?? 0),
                        0,
                        Math.max(0, tpl.lanes.length - 1)
                      )
                    : undefined,
                lateralOffset:
                  override.lateralOffset !== undefined &&
                  Math.abs(override.lateralOffset) > 1e-4
                    ? Math.round(clamp(override.lateralOffset, -2, 2) * 100) / 100
                    : undefined,
              }
            : undefined;
          return {
            ...prev,
            paths: {
              ...prev.paths,
              [pathId]: {
                ...path,
                compositeAlignmentOverride: normalized,
              },
            },
          };
        }

        if (path.composite && override) {
          return {
            ...prev,
            paths: {
              ...prev.paths,
              [pathId]: {
                ...path,
                composite: {
                  ...path.composite,
                  alignment: override.alignment,
                  alignmentLaneIndex:
                    override.alignment === 'lane'
                      ? clamp(
                          Math.floor(override.alignmentLaneIndex ?? 0),
                          0,
                          Math.max(0, path.composite.lanes.length - 1)
                        )
                      : undefined,
                  lateralOffset:
                    override.lateralOffset !== undefined &&
                    Math.abs(override.lateralOffset) > 1e-4
                      ? Math.round(clamp(override.lateralOffset, -2, 2) * 100) / 100
                      : undefined,
                },
              },
            },
          };
        }

        return prev;
      };

      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyAlign });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyAlign });
      }
    },
    []
  );

  const applySmartAlignmentToPath = useCallback((pathId: string): boolean => {
    const cur = latestProjectRef.current;
    const path = cur.paths[pathId];
    if (!path || path.closed) return false;
    const isLinked =
      Boolean(path.compositeTemplateId) &&
      !path.compositeDetached &&
      Boolean(cur.compositeTemplates?.[path.compositeTemplateId!]);
    const spec: CompositeSpec | null = isLinked
      ? cur.compositeTemplates[path.compositeTemplateId!]
      : path.composite ?? null;
    if (!spec || spec.lanes.length < 2) return false;

    const smart = findSmartAlignmentForCompositePath(
      path.points,
      spec,
      cur.paths,
      cur.compositeTemplates,
      cur.lines,
      pathId
    );
    if (!smart) return false;

    dispatch({
      type: 'COMMIT_PROJECT',
      updater: (prev) => {
        const target = prev.paths[pathId];
        if (!target) return prev;
        if (isLinked) {
          return {
            ...prev,
            paths: {
              ...prev.paths,
              [pathId]: {
                ...target,
                compositeReversed: smart.reversed ? true : undefined,
                compositeAlignmentOverride: smart.alignmentOverride,
              },
            },
          };
        }
        if (target.composite) {
          const nextLanes = smart.reversed
            ? [...target.composite.lanes].reverse()
            : target.composite.lanes;
          return {
            ...prev,
            paths: {
              ...prev.paths,
              [pathId]: {
                ...target,
                composite: {
                  ...target.composite,
                  lanes: nextLanes,
                  alignment: smart.alignmentOverride.alignment,
                  alignmentLaneIndex: smart.alignmentOverride.alignmentLaneIndex,
                  lateralOffset: smart.alignmentOverride.lateralOffset,
                },
              },
            },
          };
        }
        return prev;
      },
    });
    return true;
  }, []);

  const revertPathToSingleLine = useCallback(
    (pathId: string, keepLineId?: string) => {
      dispatch({
        type: 'COMMIT_PROJECT',
        updater: (prev) => {
          const path = prev.paths[pathId];
          if (!path) return prev;
          const resolved = resolvePathCompositeSpec(
            path,
            prev.compositeTemplates,
            prev.lines
          );
          const fallbackLineId =
            (keepLineId && prev.lines[keepLineId] ? keepLineId : null) ??
            resolved?.lanes[0]?.lineId ??
            path.lineId;
          const {
            compositeTemplateId: _tid,
            compositeDetached: _det,
            composite: _comp,
            compositeReversed: _rev,
            compositeAlignmentOverride: _align,
            ...rest
          } = path;
          return {
            ...prev,
            paths: {
              ...prev.paths,
              [pathId]: {
                ...rest,
                lineId: fallbackLineId,
              },
            },
          };
        },
      });
    },
    []
  );

  const setSegmentOverride = useCallback(
    (pathId: string, segIndex: number, override: SegmentOverride | null) => {
      dispatch({
        type: 'COMMIT_PROJECT',
        updater: (prev) => {
          const target = prev.paths[pathId];
          if (!target) return prev;
          const nextOverrides: Record<number, SegmentOverride> = {
            ...(target.segmentOverrides ?? {}),
          };
          if (!override || Object.keys(override).length === 0) {
            delete nextOverrides[segIndex];
          } else {
            nextOverrides[segIndex] = override;
          }
          return {
            ...prev,
            paths: {
              ...prev.paths,
              [pathId]: {
                ...target,
                segmentOverrides:
                  Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
              },
            },
          };
        },
      });
    },
    []
  );

  const insertPathVertex = useCallback(
    (pathId: string, segIndex: number, point: GridPoint) => {
      dispatch({
        type: 'COMMIT_PROJECT',
        updater: (prev) => applyInsertPathVertex(prev, pathId, segIndex, point).project,
      });
    },
    []
  );

  const deletePathVertex = useCallback((pathId: string, vertexIndex: number) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      updater: (prev) => applyDeletePathVertex(prev, pathId, vertexIndex),
    });
  }, []);

  const erasePathSegment = useCallback((pathId: string, segIndex: number) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      nextSelection: EMPTY_SELECTION,
      updater: (prev) => applyErasePathSegment(prev, pathId, segIndex),
    });
  }, []);

  const deletePath = useCallback((pathId: string) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      nextSelection: EMPTY_SELECTION,
      updater: (prev) => {
        const next = applyDeletePath(prev, pathId);
        return {
          ...next,
          crossingOverrides: pruneCrossingOverridesByPaths(
            next.crossingOverrides,
            next.paths
          ),
        };
      },
    });
  }, []);

  const setDefaultStationStyle = useCallback(
    (style: StationVisualStyle) =>
      dispatch({ type: 'SET_DEFAULT_STATION_STYLE', style }),
    []
  );

  const placeStation = useCallback(
    (point: GridPoint, styleOverride?: StationVisualStyle) => {
      const existing = Object.values(state.project.stations).find((st) =>
        pointsEqual(st, point, 0.08)
      );
      if (existing) {
        dispatch({
          type: 'SET_SELECTION',
          selection: {
            pathIds: [],
            selectedSegmentIndex: null,
            stationIds: [existing.id],
            groupIds: [],
            transferFrameIds: [],
          },
        });
        return;
      }

      const newId = createId('st');
      const style = styleOverride ?? state.defaultStationStyle;
      dispatch({
        type: 'COMMIT_PROJECT',
        nextSelection: {
          pathIds: [],
          selectedSegmentIndex: null,
          stationIds: [newId],
          groupIds: [],
          transferFrameIds: [],
        },
        updater: (prev) => {
          const passingLines = getLinesPassingThroughPoint(
            point,
            prev.paths,
            prev.lines,
            0.08,
            prev.compositeTemplates
          );
          const anchor = suggestBestLabelAnchor(point, prev.paths);
          const { badgeCode, lineCodes } = generateNextLineCodes(
            passingLines,
            prev.stations
          );
          const count = Object.keys(prev.stations).length + 1;
          const themeSpec = MAP_THEME_PRESETS.find(
            (p) => p.id === prev.settings.themePreset
          );
          const nextStation: Station = {
            id: newId,
            x: point.x,
            y: point.y,
            style,
            badgeCode,
            ...(Object.keys(lineCodes).length > 0 ? { lineCodes } : {}),
            role: 'normal',
            groupId: null,
            label: {
              ...createDefaultLabel(`車站 ${count}`),
              anchor,
              showLineBadges:
                prev.settings.globalLineBadges === 'on'
                  ? true
                  : prev.settings.globalLineBadges === 'off'
                    ? false
                    : themeSpec?.showLineBadges ?? true,
              bold:
                prev.settings.globalLabelBold === 'on'
                  ? true
                  : prev.settings.globalLabelBold === 'off'
                    ? false
                    : themeSpec?.stationBold ?? true,
              haloEnabled:
                prev.settings.globalLabelHalo === 'on'
                  ? true
                  : prev.settings.globalLabelHalo === 'off'
                    ? false
                    : true,
              fontSize:
                prev.settings.globalLabelFontSizeMode === 'fixed'
                  ? prev.settings.globalLabelFontSize
                  : themeSpec?.stationFontSize ?? 13,
              haloWidth: themeSpec?.haloWidth ?? 3.5,
            },
          };
          return {
            ...prev,
            stations: {
              ...prev.stations,
              [newId]: nextStation,
            },
          };
        },
      });
    },
    [state.project.stations, state.defaultStationStyle]
  );

  const updateStation = useCallback(
    (stationId: string, patch: Partial<Station>, recordHistory = true) => {
      const applyPatch = (prev: ProjectData): ProjectData => {
        const target = prev.stations[stationId];
        if (!target) return prev;
        return {
          ...prev,
          stations: {
            ...prev.stations,
            [stationId]: { ...target, ...patch },
          },
        };
      };
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyPatch });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyPatch });
      }
    },
    []
  );

  const updateStationLabel = useCallback(
    (
      stationId: string,
      labelPatch: Partial<StationLabel>,
      recordHistory = true
    ) => {
      const applyPatch = (prev: ProjectData): ProjectData => {
        const target = prev.stations[stationId];
        if (!target) return prev;
        return {
          ...prev,
          stations: {
            ...prev.stations,
            [stationId]: {
              ...target,
              label: { ...target.label, ...labelPatch },
            },
          },
        };
      };
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyPatch });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyPatch });
      }
    },
    []
  );

  const setStationLineCode = useCallback(
    (stationId: string, lineId: string, code: string, recordHistory = false) => {
      const cleaned = code.toUpperCase().slice(0, 6);
      const applyPatch = (prev: ProjectData): ProjectData => {
        const target = prev.stations[stationId];
        if (!target) return prev;

        const passingLines = sortStationPassingLines(
          target,
          getLinesPassingThroughPoint(
            target,
            prev.paths,
            prev.lines,
            0.08,
            prev.compositeTemplates,
            target.stoppedLaneIds
          )
        );
        const nextLineCodes: Record<string, string> = { ...(target.lineCodes ?? {}) };
        // 先保留其他經過路線尚未遷移的舊版 badgeCode，避免更新單線時覆蓋他線編號
        for (const l of passingLines) {
          if (
            l.id !== lineId &&
            !Object.prototype.hasOwnProperty.call(nextLineCodes, l.id)
          ) {
            const existing = getStationStoredLineCode(target, l, passingLines);
            if (existing) nextLineCodes[l.id] = existing;
          }
        }
        nextLineCodes[lineId] = cleaned;

        const primaryCode =
          passingLines
            .map((l) => nextLineCodes[l.id]?.trim() ?? '')
            .find((val) => Boolean(val)) ?? '';

        return {
          ...prev,
          stations: {
            ...prev.stations,
            [stationId]: {
              ...target,
              badgeCode: primaryCode,
              lineCodes: nextLineCodes,
            },
          },
        };
      };
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyPatch });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyPatch });
      }
    },
    []
  );

  const reorderStationLineCodes = useCallback(
    (stationId: string, nextOrder: string[]) => {
      dispatch({
        type: 'COMMIT_PROJECT',
        updater: (prev) => {
          const target = prev.stations[stationId];
          if (!target) return prev;
          return {
            ...prev,
            stations: {
              ...prev.stations,
              [stationId]: {
                ...target,
                lineCodeOrder: nextOrder.length > 0 ? nextOrder : undefined,
              },
            },
          };
        },
      });
    },
    []
  );

  const deleteStation = useCallback((stationId: string) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      nextSelection: EMPTY_SELECTION,
      updater: (prev) => applyDeleteStationWithCleanup(prev, stationId),
    });
  }, []);

  const deleteStations = useCallback((stationIds: string[]) => {
    if (stationIds.length === 0) return;
    dispatch({
      type: 'COMMIT_PROJECT',
      nextSelection: EMPTY_SELECTION,
      updater: (prev) =>
        stationIds.reduce(
          (acc, sid) => applyDeleteStationWithCleanup(acc, sid),
          prev
        ),
    });
  }, []);

  const deleteStationSpan = useCallback((span: StationSpanHit) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      nextSelection: EMPTY_SELECTION,
      updater: (prev) => applyDeleteStationSpan(prev, span),
    });
  }, []);

  const mergeStations = useCallback((stationIds: string[]) => {
    dispatch({ type: 'MERGE_STATIONS', stationIds });
  }, []);

  const unmergeStationGroup = useCallback((groupId: string) => {
    dispatch({ type: 'UNMERGE_STATION_GROUP', groupId });
  }, []);

  const updateStationGroup = useCallback(
    (groupId: string, patch: Partial<StationGroup>, recordHistory = true) => {
      const applyPatch = (prev: ProjectData): ProjectData => {
        const target = prev.stationGroups[groupId];
        if (!target) return prev;
        return {
          ...prev,
          stationGroups: {
            ...prev.stationGroups,
            [groupId]: { ...target, ...patch },
          },
        };
      };
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyPatch });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyPatch });
      }
    },
    []
  );

  const updateStationGroupLabel = useCallback(
    (
      groupId: string,
      labelPatch: Partial<StationLabel>,
      recordHistory = true
    ) => {
      const applyPatch = (prev: ProjectData): ProjectData => {
        const target = prev.stationGroups[groupId];
        if (!target) return prev;
        return {
          ...prev,
          stationGroups: {
            ...prev.stationGroups,
            [groupId]: {
              ...target,
              label: { ...target.label, ...labelPatch },
            },
          },
        };
      };
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyPatch });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyPatch });
      }
    },
    []
  );

  const setStationGroupLineCode = useCallback(
    (groupId: string, lineId: string, code: string, recordHistory = false) => {
      const cleaned = code.toUpperCase().slice(0, 6);
      const applyPatch = (prev: ProjectData): ProjectData => {
        const group = prev.stationGroups[groupId];
        if (!group) return prev;

        const nextStations: ProjectData['stations'] = { ...prev.stations };
        let changed = false;

        for (const sid of group.stationIds) {
          const st = prev.stations[sid];
          if (!st) continue;
          const passing = sortStationPassingLines(
            st,
            getLinesPassingThroughPoint(
              st,
              prev.paths,
              prev.lines,
              0.08,
              prev.compositeTemplates,
              st.stoppedLaneIds
            )
          );
          if (!passing.some((l) => l.id === lineId)) continue;

          const nextLineCodes: Record<string, string> = { ...(st.lineCodes ?? {}) };
          for (const l of passing) {
            if (
              l.id !== lineId &&
              !Object.prototype.hasOwnProperty.call(nextLineCodes, l.id)
            ) {
              const existing = getStationStoredLineCode(st, l, passing);
              if (existing) nextLineCodes[l.id] = existing;
            }
          }
          nextLineCodes[lineId] = cleaned;

          const primaryCode =
            passing
              .map((l) => nextLineCodes[l.id]?.trim() ?? '')
              .find((val) => Boolean(val)) ?? '';

          nextStations[sid] = {
            ...st,
            badgeCode: primaryCode,
            lineCodes: nextLineCodes,
          };
          changed = true;
        }

        return changed ? { ...prev, stations: nextStations } : prev;
      };
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyPatch });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyPatch });
      }
    },
    []
  );

  const deleteStationGroup = useCallback((groupId: string) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      nextSelection: EMPTY_SELECTION,
      updater: (prev) => applyDeleteStationGroup(prev, groupId),
    });
  }, []);

  const setDefaultTransferFrameType = useCallback(
    (frameType: TransferFrameType) =>
      dispatch({ type: 'SET_DEFAULT_TRANSFER_FRAME_TYPE', frameType }),
    []
  );

  const createTransferFrame = useCallback(
    (
      targetIds: string[],
      options?: { frameType?: TransferFrameType; sharedLabel?: boolean }
    ) => {
      dispatch({
        type: 'CREATE_TRANSFER_FRAME',
        targetIds,
        frameType: options?.frameType,
        sharedLabel: options?.sharedLabel,
      });
    },
    []
  );

  const updateTransferFrame = useCallback(
    (frameId: string, patch: Partial<TransferFrame>, recordHistory = true) => {
      const applyPatch = (prev: ProjectData): ProjectData => {
        const target = prev.transferFrames[frameId];
        if (!target) return prev;
        return {
          ...prev,
          transferFrames: {
            ...prev.transferFrames,
            [frameId]: { ...target, ...patch },
          },
        };
      };
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyPatch });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyPatch });
      }
    },
    []
  );

  const updateTransferFrameLabel = useCallback(
    (
      frameId: string,
      labelPatch: Partial<StationLabel>,
      recordHistory = true
    ) => {
      const applyPatch = (prev: ProjectData): ProjectData => {
        const target = prev.transferFrames[frameId];
        if (!target) return prev;
        const baseLabel = target.label ?? createDefaultLabel('轉乘站');
        return {
          ...prev,
          transferFrames: {
            ...prev.transferFrames,
            [frameId]: {
              ...target,
              label: { ...baseLabel, ...labelPatch },
            },
          },
        };
      };
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyPatch });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyPatch });
      }
    },
    []
  );

  const deleteTransferFrame = useCallback((frameId: string) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      nextSelection: EMPTY_SELECTION,
      updater: (prev) => applyDeleteTransferFrame(prev, frameId),
    });
  }, []);

  const cycleCrossingOrder = useCallback(
    (crossingKey: string, currentOrder: string[]) => {
      if (currentOrder.length < 2) return;
      const nextOrder = computeCycledCrossingOrder(currentOrder);
      dispatch({
        type: 'COMMIT_PROJECT',
        nextSelection: {
          ...EMPTY_SELECTION,
          crossingKey,
        },
        updater: (prev) => {
          const existing = prev.crossingOverrides[crossingKey];
          return {
            ...prev,
            crossingOverrides: {
              ...prev.crossingOverrides,
              [crossingKey]: {
                ...(existing ?? { key: crossingKey, order: currentOrder }),
                key: crossingKey,
                order: nextOrder,
              },
            },
          };
        },
      });
    },
    []
  );

  const updateCrossingOverride = useCallback(
    (
      crossingKey: string,
      patch: Partial<Omit<CrossingOverride, 'key'>>,
      fallbackOrder: string[],
      recordHistory = true
    ) => {
      const applyPatch = (prev: ProjectData): ProjectData => {
        const existing = prev.crossingOverrides[crossingKey];
        const merged: CrossingOverride = {
          key: crossingKey,
          order: patch.order ?? existing?.order ?? fallbackOrder,
          ...(existing?.style ? { style: existing.style } : {}),
          ...(existing?.gap !== undefined ? { gap: existing.gap } : {}),
        };
        if ('style' in patch) {
          if (patch.style) merged.style = patch.style;
          else delete merged.style;
        }
        if ('gap' in patch) {
          if (patch.gap !== undefined) merged.gap = patch.gap;
          else delete merged.gap;
        }
        return {
          ...prev,
          crossingOverrides: {
            ...prev.crossingOverrides,
            [crossingKey]: merged,
          },
        };
      };
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyPatch });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyPatch });
      }
    },
    []
  );

  const resetCrossingOverride = useCallback((crossingKey: string) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      updater: (prev) => {
        if (!prev.crossingOverrides[crossingKey]) return prev;
        const next = { ...prev.crossingOverrides };
        delete next[crossingKey];
        return {
          ...prev,
          crossingOverrides: next,
        };
      },
    });
  }, []);

  const resetAllCrossingOverrides = useCallback(() => {
    dispatch({
      type: 'COMMIT_PROJECT',
      updater: (prev) => {
        if (Object.keys(prev.crossingOverrides).length === 0) return prev;
        return {
          ...prev,
          crossingOverrides: {},
        };
      },
    });
  }, []);

  const setDefaultBackdropKind = useCallback((kind: BackdropShapeKind) => {
    dispatch({ type: 'SET_DEFAULT_BACKDROP_KIND', kind });
  }, []);

  const setDefaultBackdropPreset = useCallback((preset: BackdropPresetId) => {
    dispatch({ type: 'SET_DEFAULT_BACKDROP_PRESET', preset });
  }, []);

  const commitBackdropShape = useCallback(
    (rawPoints: GridPoint[], kind: BackdropShapeKind, flipBend: boolean) => {
      const points = finalizeBackdropPoints(rawPoints, kind, flipBend);
      if (points.length < (kind === 'polygon' ? 3 : 2)) return;

      const spec = getBackdropPreset(state.defaultBackdropPreset);
      const newId = createId('bd');

      dispatch({
        type: 'COMMIT_PROJECT',
        nextSelection: {
          ...EMPTY_SELECTION,
          backdropIds: [newId],
        },
        updater: (prev) => {
          const existing = Object.values(prev.backdropShapes);
          const maxZ = existing.reduce((acc, s) => Math.max(acc, s.zIndex), 0);
          const count = existing.length + 1;
          const nextShape: BackdropShape = {
            id: newId,
            name: `${spec.defaultName} ${count}`,
            kind,
            points,
            fillColor: spec.fillColor,
            followCanvasBg: spec.followCanvasBg,
            opacity: spec.opacity,
            width: spec.width,
            lineCap: spec.lineCap,
            cornerRadius: spec.cornerRadius,
            borderEnabled: spec.borderEnabled,
            borderColor: spec.borderColor,
            borderWidth: spec.borderWidth,
            zIndex: maxZ + 10,
            visible: true,
          };
          return {
            ...prev,
            backdropShapes: {
              ...prev.backdropShapes,
              [newId]: nextShape,
            },
          };
        },
      });
    },
    [state.defaultBackdropPreset]
  );

  const updateBackdropShape = useCallback(
    (shapeId: string, patch: Partial<BackdropShape>, recordHistory = true) => {
      const applyPatch = (prev: ProjectData): ProjectData => {
        const target = prev.backdropShapes[shapeId];
        if (!target) return prev;
        return {
          ...prev,
          backdropShapes: {
            ...prev.backdropShapes,
            [shapeId]: { ...target, ...patch },
          },
        };
      };
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyPatch });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyPatch });
      }
    },
    []
  );

  const applyBackdropPresetToShape = useCallback(
    (shapeId: string, preset: BackdropPresetId) => {
      const spec = getBackdropPreset(preset);
      dispatch({
        type: 'COMMIT_PROJECT',
        updater: (prev) => {
          const target = prev.backdropShapes[shapeId];
          if (!target) return prev;
          return {
            ...prev,
            backdropShapes: {
              ...prev.backdropShapes,
              [shapeId]: {
                ...target,
                fillColor: spec.fillColor,
                followCanvasBg: spec.followCanvasBg,
                opacity: spec.opacity,
                borderEnabled: spec.borderEnabled,
                borderColor: spec.borderColor,
                borderWidth: spec.borderWidth,
              },
            },
          };
        },
      });
    },
    []
  );

  const duplicateBackdropShape = useCallback((shapeId: string) => {
    const newId = createId('bd');
    dispatch({
      type: 'COMMIT_PROJECT',
      nextSelection: {
        ...EMPTY_SELECTION,
        backdropIds: [newId],
      },
      updater: (prev) => {
        const src = prev.backdropShapes[shapeId];
        if (!src) return prev;
        const maxZ = Object.values(prev.backdropShapes).reduce(
          (acc, s) => Math.max(acc, s.zIndex),
          0
        );
        return {
          ...prev,
          backdropShapes: {
            ...prev.backdropShapes,
            [newId]: {
              ...src,
              id: newId,
              name: `${src.name}（複製）`,
              points: src.points.map((pt) => ({ x: pt.x + 1, y: pt.y + 1 })),
              zIndex: maxZ + 10,
            },
          },
        };
      },
    });
  }, []);

  const deleteBackdropShape = useCallback((shapeId: string) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      nextSelection: EMPTY_SELECTION,
      updater: (prev) => {
        if (!prev.backdropShapes[shapeId]) return prev;
        const next = { ...prev.backdropShapes };
        delete next[shapeId];
        return {
          ...prev,
          backdropShapes: next,
        };
      },
    });
  }, []);

  const moveBackdropOrder = useCallback(
    (shapeId: string, direction: 'up' | 'down') => {
      dispatch({
        type: 'COMMIT_PROJECT',
        updater: (prev) => {
          const ordered = Object.values(prev.backdropShapes).sort(
            (a, b) => a.zIndex - b.zIndex
          );
          const idx = ordered.findIndex((s) => s.id === shapeId);
          if (idx === -1) return prev;
          const swapIdx = direction === 'up' ? idx + 1 : idx - 1;
          if (swapIdx < 0 || swapIdx >= ordered.length) return prev;

          const nextOrder = [...ordered];
          [nextOrder[idx], nextOrder[swapIdx]] = [
            nextOrder[swapIdx],
            nextOrder[idx],
          ];
          const nextShapes: Record<string, BackdropShape> = {};
          nextOrder.forEach((s, i) => {
            nextShapes[s.id] = { ...s, zIndex: (i + 1) * 10 };
          });
          return {
            ...prev,
            backdropShapes: nextShapes,
          };
        },
      });
    },
    []
  );

  const deleteBackdropVertex = useCallback(
    (shapeId: string, vertexIndex: number) => {
      dispatch({
        type: 'COMMIT_PROJECT',
        updater: (prev) => applyDeleteBackdropVertex(prev, shapeId, vertexIndex),
      });
    },
    []
  );

  const updateLegendWidget = useCallback(
    (patch: Partial<LegendWidgetConfig>, recordHistory = true) => {
      const applyPatch = (prev: ProjectData): ProjectData => ({
        ...prev,
        mapWidgets: {
          ...prev.mapWidgets,
          legend: { ...prev.mapWidgets.legend, ...patch },
        },
      });
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyPatch });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyPatch });
      }
    },
    []
  );

  const updateTitleBlock = useCallback(
    (patch: Partial<TitleBlockConfig>, recordHistory = true) => {
      const applyPatch = (prev: ProjectData): ProjectData => ({
        ...prev,
        mapWidgets: {
          ...prev.mapWidgets,
          titleBlock: { ...prev.mapWidgets.titleBlock, ...patch },
        },
      });
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyPatch });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyPatch });
      }
    },
    []
  );

  const updateNorthArrow = useCallback(
    (patch: Partial<NorthArrowConfig>, recordHistory = true) => {
      const applyPatch = (prev: ProjectData): ProjectData => ({
        ...prev,
        mapWidgets: {
          ...prev.mapWidgets,
          northArrow: { ...prev.mapWidgets.northArrow, ...patch },
        },
      });
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyPatch });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyPatch });
      }
    },
    []
  );

  const toggleWidgetVisible = useCallback((widgetKey: MapWidgetKey) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      updater: (prev) => {
        const current = prev.mapWidgets[widgetKey];
        const nextVisible = !current.visible;
        if (widgetKey === 'titleBlock') {
          const syncedTitle =
            nextVisible &&
            prev.mapWidgets.titleBlock.title === '未命名軌道線網圖' &&
            prev.settings.projectName.trim()
              ? prev.settings.projectName.trim()
              : prev.mapWidgets.titleBlock.title;
          return {
            ...prev,
            mapWidgets: {
              ...prev.mapWidgets,
              titleBlock: {
                ...prev.mapWidgets.titleBlock,
                visible: nextVisible,
                title: syncedTitle,
              },
            },
          };
        }
        return {
          ...prev,
          mapWidgets: {
            ...prev.mapWidgets,
            [widgetKey]: {
              ...current,
              visible: nextVisible,
            },
          },
        };
      },
    });
  }, []);

  const snapWidgetToCorner = useCallback(
    (widgetKey: MapWidgetKey, corner: MapCornerSlot) => {
      dispatch({
        type: 'COMMIT_PROJECT',
        nextSelection: {
          ...EMPTY_SELECTION,
          widgetKey,
        },
        updater: (prev) => {
          const pos = computeCornerSnapPosition(prev, widgetKey, corner);
          return {
            ...prev,
            mapWidgets: {
              ...prev.mapWidgets,
              [widgetKey]: {
                ...prev.mapWidgets[widgetKey],
                visible: true,
                x: pos.x,
                y: pos.y,
              },
            },
          };
        },
      });
    },
    []
  );

  const hideWidget = useCallback((widgetKey: MapWidgetKey) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      nextSelection: EMPTY_SELECTION,
      updater: (prev) => {
        if (!prev.mapWidgets[widgetKey].visible) return prev;
        return {
          ...prev,
          mapWidgets: {
            ...prev.mapWidgets,
            [widgetKey]: {
              ...prev.mapWidgets[widgetKey],
              visible: false,
            },
          },
        };
      },
    });
  }, []);

  const setDefaultAnnotationPreset = useCallback(
    (preset: TextAnnotationPresetId) => {
      dispatch({ type: 'SET_DEFAULT_ANNOTATION_PRESET', preset });
    },
    []
  );

  const setDefaultAnnotationLayer = useCallback(
    (layer: TextAnnotationLayer) => {
      dispatch({ type: 'SET_DEFAULT_ANNOTATION_LAYER', layer });
    },
    []
  );

  const setDefaultAnnotationRotation = useCallback((rotation: number) => {
    dispatch({ type: 'SET_DEFAULT_ANNOTATION_ROTATION', rotation });
  }, []);

  const placeTextAnnotation = useCallback(
    (point: GridPoint) => {
      const spec = getTextAnnotationPreset(state.defaultAnnotationPreset);
      const newId = createId('txt');
      dispatch({
        type: 'COMMIT_PROJECT',
        nextSelection: {
          ...EMPTY_SELECTION,
          annotationIds: [newId],
        },
        updater: (prev) => {
          const nextItem: TextAnnotation = {
            id: newId,
            text: spec.defaultText,
            subText: spec.defaultSubText,
            x: point.x,
            y: point.y,
            layer: state.defaultAnnotationLayer,
            rotation: state.defaultAnnotationRotation,
            fontSize: spec.fontSize,
            letterSpacing: spec.letterSpacing,
            color: spec.color,
            opacity: spec.opacity,
            bold: spec.bold,
            italic: spec.italic,
            align: spec.align,
            haloEnabled: spec.haloEnabled,
            pillEnabled: spec.pillEnabled,
            pillColor: spec.pillColor,
            visible: true,
          };
          return {
            ...prev,
            textAnnotations: {
              ...prev.textAnnotations,
              [newId]: nextItem,
            },
          };
        },
      });
    },
    [
      state.defaultAnnotationPreset,
      state.defaultAnnotationLayer,
      state.defaultAnnotationRotation,
    ]
  );

  const updateTextAnnotation = useCallback(
    (
      annotationId: string,
      patch: Partial<TextAnnotation>,
      recordHistory = true
    ) => {
      const applyPatch = (prev: ProjectData): ProjectData => {
        const target = prev.textAnnotations[annotationId];
        if (!target) return prev;
        return {
          ...prev,
          textAnnotations: {
            ...prev.textAnnotations,
            [annotationId]: { ...target, ...patch },
          },
        };
      };
      if (recordHistory) {
        dispatch({ type: 'COMMIT_PROJECT', updater: applyPatch });
      } else {
        dispatch({ type: 'SET_PROJECT_SILENT', updater: applyPatch });
      }
    },
    []
  );

  const applyAnnotationPreset = useCallback(
    (annotationId: string, preset: TextAnnotationPresetId) => {
      const spec = getTextAnnotationPreset(preset);
      dispatch({
        type: 'COMMIT_PROJECT',
        updater: (prev) => {
          const target = prev.textAnnotations[annotationId];
          if (!target) return prev;
          return {
            ...prev,
            textAnnotations: {
              ...prev.textAnnotations,
              [annotationId]: {
                ...target,
                layer: spec.defaultLayer,
                fontSize: spec.fontSize,
                letterSpacing: spec.letterSpacing,
                color: spec.color,
                opacity: spec.opacity,
                bold: spec.bold,
                italic: spec.italic,
                align: spec.align,
                haloEnabled: spec.haloEnabled,
                pillEnabled: spec.pillEnabled,
                pillColor: spec.pillColor,
              },
            },
          };
        },
      });
    },
    []
  );

  const duplicateTextAnnotation = useCallback((annotationId: string) => {
    const newId = createId('txt');
    dispatch({
      type: 'COMMIT_PROJECT',
      nextSelection: {
        ...EMPTY_SELECTION,
        annotationIds: [newId],
      },
      updater: (prev) => {
        const src = prev.textAnnotations[annotationId];
        if (!src) return prev;
        return {
          ...prev,
          textAnnotations: {
            ...prev.textAnnotations,
            [newId]: {
              ...src,
              id: newId,
              x: src.x + 1,
              y: src.y + 1,
            },
          },
        };
      },
    });
  }, []);

  const deleteTextAnnotation = useCallback((annotationId: string) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      nextSelection: EMPTY_SELECTION,
      updater: (prev) => {
        if (!prev.textAnnotations[annotationId]) return prev;
        const next = { ...prev.textAnnotations };
        delete next[annotationId];
        return {
          ...prev,
          textAnnotations: next,
        };
      },
    });
  }, []);

  const applyThemePreset = useCallback((preset: MapThemePreset) => {
    dispatch({ type: 'APPLY_THEME_PRESET', preset });
  }, []);

  const importProject = useCallback((project: ProjectData) => {
    dispatch({ type: 'LOAD_PROJECT', project });
  }, []);

  const newBlankProject = useCallback(() => {
    dispatch({ type: 'LOAD_PROJECT', project: createBlankProject() });
  }, []);

  const loadShowcase = useCallback(() => {
    dispatch({
      type: 'COMMIT_PROJECT',
      nextActiveLineId: 'line_o',
      nextSelection: EMPTY_SELECTION,
      updater: (prev) => ({
        ...prev,
        lines: createStarterLines(),
        compositeTemplates: {},
        paths: createShowcasePaths(),
        stations: createShowcaseStations(),
        stationGroups: createShowcaseStationGroups(),
        transferFrames: createShowcaseTransferFrames(),
        crossingOverrides: {},
        backdropShapes: {},
        textAnnotations: {},
      }),
    });
  }, []);

  const clearCanvasPaths = useCallback(() => {
    dispatch({
      type: 'COMMIT_PROJECT',
      nextSelection: EMPTY_SELECTION,
      updater: (prev) => ({
        ...prev,
        paths: {},
        stations: {},
        stationGroups: {},
        transferFrames: {},
        crossingOverrides: {},
        backdropShapes: {},
        textAnnotations: {},
      }),
    });
  }, []);

  const undo = useCallback(() => dispatch({ type: 'UNDO' }), []);
  const redo = useCallback(() => dispatch({ type: 'REDO' }), []);
  const setTool = useCallback((tool: EditorTool) => dispatch({ type: 'SET_TOOL', tool }), []);
  const setActiveLineId = useCallback(
    (lineId: string) => dispatch({ type: 'SET_ACTIVE_LINE', lineId }),
    []
  );
  const setSnapStep = useCallback(
    (step: GridSnapStep) => dispatch({ type: 'SET_SNAP_STEP', step }),
    []
  );
  const toggleSnapStep = useCallback(() => {
    dispatch({ type: 'SET_SNAP_STEP', step: state.snapStep === 1 ? 0.5 : 1 });
  }, [state.snapStep]);
  const setAltPressed = useCallback(
    (pressed: boolean) => dispatch({ type: 'SET_ALT_PRESSED', pressed }),
    []
  );
  const setSpacePressed = useCallback(
    (pressed: boolean) => dispatch({ type: 'SET_SPACE_PRESSED', pressed }),
    []
  );
  const setViewport = useCallback(
    (viewport: Viewport) => dispatch({ type: 'SET_VIEWPORT', viewport }),
    []
  );
  const panBy = useCallback(
    (dx: number, dy: number) => dispatch({ type: 'PAN_BY', dx, dy }),
    []
  );
  const zoomAt = useCallback(
    (nextZoom: number, pivotX: number, pivotY: number) =>
      dispatch({ type: 'ZOOM_AT', nextZoom, pivotX, pivotY }),
    []
  );
  const centerOrigin = useCallback((canvasWidth: number, canvasHeight: number) => {
    dispatch({
      type: 'SET_VIEWPORT',
      viewport: {
        offsetX: Math.round(canvasWidth / 2),
        offsetY: Math.round(canvasHeight / 2),
        zoom: 1,
      },
    });
  }, []);
  const setCursorGrid = useCallback(
    (point: GridPoint | null) => dispatch({ type: 'SET_CURSOR_GRID', point }),
    []
  );
  const setSelection = useCallback(
    (selection: SelectionState) => dispatch({ type: 'SET_SELECTION', selection }),
    []
  );
  const clearSelection = useCallback(() => dispatch({ type: 'CLEAR_SELECTION' }), []);

  const value = useMemo<EditorContextValue>(
    () => ({
      state,
      uiTheme,
      resolvedUiTheme,
      setUiTheme,
      toggleUiTheme,
      effectiveSnapStep,
      canUndo: state.past.length > 0,
      canRedo: state.future.length > 0,
      commitProject,
      setProjectSilent,
      pushHistorySnapshot,
      updateSettings,
      resetAllLabelFontSizeOverrides,
      toggleGrid,
      addLine,
      updateLine,
      duplicateLine,
      deleteLine,
      moveLineOrder,
      commitDrawnPath,
      commitCompositeDrawnPath,
      updatePath,
      setPathWidthOverride,
      setSegmentOverride,
      insertPathVertex,
      deletePathVertex,
      erasePathSegment,
      deletePath,
      openCompositeTuningForPath,
      openCompositeTuningForTemplate,
      closeCompositeTuning,
      createCompositeTemplate,
      updateCompositeTemplate,
      deleteCompositeTemplate,
      startDrawingWithCompositeTemplate,
      stopDrawingWithCompositeTemplate,
      splitSpanAndOpenComposite,
      applyTemplateToPath,
      updatePathCompositeSpec,
      upgradeSinglePathToComposite,
      relinkPathToCompositeTemplate,
      savePathAsCompositeTemplate,
      togglePathCompositeReversed,
      setPathCompositeAlignmentOverride,
      applySmartAlignmentToPath,
      revertPathToSingleLine,
      setDefaultStationStyle,
      placeStation,
      updateStation,
      updateStationLabel,
      setStationLineCode,
      reorderStationLineCodes,
      deleteStation,
      deleteStations,
      deleteStationSpan,
      mergeStations,
      unmergeStationGroup,
      updateStationGroup,
      updateStationGroupLabel,
      setStationGroupLineCode,
      deleteStationGroup,
      setDefaultTransferFrameType,
      createTransferFrame,
      updateTransferFrame,
      updateTransferFrameLabel,
      deleteTransferFrame,
      cycleCrossingOrder,
      updateCrossingOverride,
      resetCrossingOverride,
      resetAllCrossingOverrides,
      setDefaultBackdropKind,
      setDefaultBackdropPreset,
      commitBackdropShape,
      updateBackdropShape,
      applyBackdropPresetToShape,
      duplicateBackdropShape,
      deleteBackdropShape,
      moveBackdropOrder,
      deleteBackdropVertex,
      updateLegendWidget,
      updateTitleBlock,
      updateNorthArrow,
      toggleWidgetVisible,
      snapWidgetToCorner,
      hideWidget,
      setDefaultAnnotationPreset,
      setDefaultAnnotationLayer,
      setDefaultAnnotationRotation,
      placeTextAnnotation,
      updateTextAnnotation,
      applyAnnotationPreset,
      duplicateTextAnnotation,
      deleteTextAnnotation,
      applyThemePreset,
      importProject,
      newBlankProject,
      lastSavedAt,
      loadShowcase,
      clearCanvasPaths,
      undo,
      redo,
      setTool,
      setActiveLineId,
      setSnapStep,
      toggleSnapStep,
      setAltPressed,
      setSpacePressed,
      setViewport,
      panBy,
      zoomAt,
      centerOrigin,
      setCursorGrid,
      setSelection,
      clearSelection,
    }),
    [
      state,
      uiTheme,
      resolvedUiTheme,
      setUiTheme,
      toggleUiTheme,
      effectiveSnapStep,
      commitProject,
      setProjectSilent,
      pushHistorySnapshot,
      updateSettings,
      resetAllLabelFontSizeOverrides,
      toggleGrid,
      addLine,
      updateLine,
      duplicateLine,
      deleteLine,
      moveLineOrder,
      commitDrawnPath,
      commitCompositeDrawnPath,
      updatePath,
      setPathWidthOverride,
      setSegmentOverride,
      insertPathVertex,
      deletePathVertex,
      erasePathSegment,
      deletePath,
      openCompositeTuningForPath,
      openCompositeTuningForTemplate,
      closeCompositeTuning,
      createCompositeTemplate,
      updateCompositeTemplate,
      deleteCompositeTemplate,
      startDrawingWithCompositeTemplate,
      stopDrawingWithCompositeTemplate,
      splitSpanAndOpenComposite,
      applyTemplateToPath,
      updatePathCompositeSpec,
      upgradeSinglePathToComposite,
      relinkPathToCompositeTemplate,
      savePathAsCompositeTemplate,
      togglePathCompositeReversed,
      setPathCompositeAlignmentOverride,
      applySmartAlignmentToPath,
      revertPathToSingleLine,
      setDefaultStationStyle,
      placeStation,
      updateStation,
      updateStationLabel,
      setStationLineCode,
      reorderStationLineCodes,
      deleteStation,
      deleteStations,
      deleteStationSpan,
      mergeStations,
      unmergeStationGroup,
      updateStationGroup,
      updateStationGroupLabel,
      setStationGroupLineCode,
      deleteStationGroup,
      setDefaultTransferFrameType,
      createTransferFrame,
      updateTransferFrame,
      updateTransferFrameLabel,
      deleteTransferFrame,
      cycleCrossingOrder,
      updateCrossingOverride,
      resetCrossingOverride,
      resetAllCrossingOverrides,
      setDefaultBackdropKind,
      setDefaultBackdropPreset,
      commitBackdropShape,
      updateBackdropShape,
      applyBackdropPresetToShape,
      duplicateBackdropShape,
      deleteBackdropShape,
      moveBackdropOrder,
      deleteBackdropVertex,
      updateLegendWidget,
      updateTitleBlock,
      updateNorthArrow,
      toggleWidgetVisible,
      snapWidgetToCorner,
      hideWidget,
      setDefaultAnnotationPreset,
      setDefaultAnnotationLayer,
      setDefaultAnnotationRotation,
      placeTextAnnotation,
      updateTextAnnotation,
      applyAnnotationPreset,
      duplicateTextAnnotation,
      deleteTextAnnotation,
      applyThemePreset,
      importProject,
      newBlankProject,
      lastSavedAt,
      loadShowcase,
      clearCanvasPaths,
      undo,
      redo,
      setTool,
      setActiveLineId,
      setSnapStep,
      toggleSnapStep,
      setAltPressed,
      setSpacePressed,
      setViewport,
      panBy,
      zoomAt,
      centerOrigin,
      setCursorGrid,
      setSelection,
      clearSelection,
    ]
  );

  return <EditorContext.Provider value={value}>{children}</EditorContext.Provider>;
};

export function useEditorStore(): EditorContextValue {
  const ctx = useContext(EditorContext);
  if (!ctx) {
    throw new Error('useEditorStore 必須在 EditorProvider 內部使用');
  }
  return ctx;
}
