import React, { createContext, useCallback, useContext, useMemo, useReducer } from 'react';
import {
  createDefaultLabel,
  createInitialProject,
  createShowcasePaths,
  createShowcaseStations,
  createStarterLines,
  TRANSIT_COLOR_SWATCHES,
} from '../data/presets';
import type {
  EditorTool,
  GridPoint,
  GridSnapStep,
  MapSettings,
  ProjectData,
  RailLine,
  RailPath,
  SegmentOverride,
  SelectionState,
  Station,
  StationLabel,
  StationVisualStyle,
  Viewport,
} from '../types/map';
import { clamp, createId, MAX_ZOOM, MIN_ZOOM } from '../utils/grid';
import { pointsEqual } from '../utils/octilinear';
import {
  applyCommitDrawnPath,
  applyDeletePath,
  applyDeletePathVertex,
  applyErasePathSegment,
  applyInsertPathVertex,
} from '../utils/pathMutations';
import {
  applyDeleteStationSpan,
  generateNextBadgeCode,
  getLinesPassingThroughPoint,
  suggestBestLabelAnchor,
  type StationSpanHit,
} from '../utils/stationGeometry';

const MAX_HISTORY = 80;

const EMPTY_SELECTION: SelectionState = {
  pathIds: [],
  selectedSegmentIndex: null,
  stationIds: [],
  groupIds: [],
  transferFrameIds: [],
};

interface EditorState {
  project: ProjectData;
  past: ProjectData[];
  future: ProjectData[];
  activeTool: EditorTool;
  activeLineId: string;
  /** 放置車站工具目前選用之預設 1×1 樣式 */
  defaultStationStyle: StationVisualStyle;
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
}

type EditorAction =
  | {
      type: 'COMMIT_PROJECT';
      updater: (prev: ProjectData) => ProjectData;
      nextActiveLineId?: string;
      nextSelection?: SelectionState;
    }
  | { type: 'SET_PROJECT_SILENT'; updater: (prev: ProjectData) => ProjectData }
  | { type: 'PUSH_HISTORY_SNAPSHOT'; snapshot: ProjectData }
  | { type: 'UPDATE_SETTINGS'; patch: Partial<MapSettings>; recordHistory?: boolean }
  | { type: 'UPDATE_LINE_SILENT'; lineId: string; patch: Partial<RailLine> }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'SET_TOOL'; tool: EditorTool }
  | { type: 'SET_ACTIVE_LINE'; lineId: string }
  | { type: 'SET_DEFAULT_STATION_STYLE'; style: StationVisualStyle }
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
  const project = createInitialProject();
  const firstLineId = Object.keys(project.lines)[0] ?? '';
  return {
    project,
    past: [],
    future: [],
    activeTool: 'select',
    activeLineId: firstLineId,
    defaultStationStyle: 'circle-line',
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
  };
}

function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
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
      };
    }

    case 'SET_TOOL':
      return { ...state, activeTool: action.tool };

    case 'SET_ACTIVE_LINE':
      return { ...state, activeLineId: action.lineId };

    case 'SET_DEFAULT_STATION_STYLE':
      return { ...state, defaultStationStyle: action.style };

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

    case 'SET_SELECTION':
      return { ...state, selection: action.selection };

    case 'CLEAR_SELECTION':
      return { ...state, selection: EMPTY_SELECTION };

    default:
      return state;
  }
}

export interface EditorContextValue {
  state: EditorState;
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
  toggleGrid: () => void;
  /** 路線管理 CRUD */
  addLine: () => void;
  updateLine: (lineId: string, patch: Partial<RailLine>, recordHistory?: boolean) => void;
  duplicateLine: (lineId: string) => void;
  deleteLine: (lineId: string) => void;
  moveLineOrder: (lineId: string, direction: 'up' | 'down') => void;
  /** 路徑拉線與局部編輯 */
  commitDrawnPath: (lineId: string, points: GridPoint[]) => void;
  updatePath: (pathId: string, patch: Partial<RailPath>, recordHistory?: boolean) => void;
  setSegmentOverride: (
    pathId: string,
    segIndex: number,
    override: SegmentOverride | null
  ) => void;
  insertPathVertex: (pathId: string, segIndex: number, point: GridPoint) => void;
  deletePathVertex: (pathId: string, vertexIndex: number) => void;
  erasePathSegment: (pathId: string, segIndex: number) => void;
  deletePath: (pathId: string) => void;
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
  deleteStation: (stationId: string) => void;
  deleteStationSpan: (span: StationSpanHit) => void;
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

        const nextPaths: ProjectData['paths'] = {};
        for (const [pid, path] of Object.entries(prev.paths)) {
          if (path.lineId !== lineId) {
            nextPaths[pid] = path;
          }
        }
        return {
          ...prev,
          lines: nextLines,
          paths: nextPaths,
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
      updater: (prev) => applyDeletePath(prev, pathId),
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
            prev.lines
          );
          const anchor = suggestBestLabelAnchor(point, prev.paths);
          const badgeCode = generateNextBadgeCode(passingLines, prev.stations);
          const count = Object.keys(prev.stations).length + 1;
          const nextStation: Station = {
            id: newId,
            x: point.x,
            y: point.y,
            style,
            badgeCode,
            role: 'normal',
            groupId: null,
            label: {
              ...createDefaultLabel(`車站 ${count}`),
              anchor,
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

  const deleteStation = useCallback((stationId: string) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      nextSelection: EMPTY_SELECTION,
      updater: (prev) => {
        if (!prev.stations[stationId]) return prev;
        const nextStations = { ...prev.stations };
        delete nextStations[stationId];
        return {
          ...prev,
          stations: nextStations,
        };
      },
    });
  }, []);

  const deleteStationSpan = useCallback((span: StationSpanHit) => {
    dispatch({
      type: 'COMMIT_PROJECT',
      nextSelection: EMPTY_SELECTION,
      updater: (prev) => applyDeleteStationSpan(prev, span),
    });
  }, []);

  const loadShowcase = useCallback(() => {
    dispatch({
      type: 'COMMIT_PROJECT',
      nextActiveLineId: 'line_o',
      nextSelection: EMPTY_SELECTION,
      updater: (prev) => ({
        ...prev,
        lines: createStarterLines(),
        paths: createShowcasePaths(),
        stations: createShowcaseStations(),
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
      effectiveSnapStep,
      canUndo: state.past.length > 0,
      canRedo: state.future.length > 0,
      commitProject,
      setProjectSilent,
      pushHistorySnapshot,
      updateSettings,
      toggleGrid,
      addLine,
      updateLine,
      duplicateLine,
      deleteLine,
      moveLineOrder,
      commitDrawnPath,
      updatePath,
      setSegmentOverride,
      insertPathVertex,
      deletePathVertex,
      erasePathSegment,
      deletePath,
      setDefaultStationStyle,
      placeStation,
      updateStation,
      updateStationLabel,
      deleteStation,
      deleteStationSpan,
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
      effectiveSnapStep,
      commitProject,
      setProjectSilent,
      pushHistorySnapshot,
      updateSettings,
      toggleGrid,
      addLine,
      updateLine,
      duplicateLine,
      deleteLine,
      moveLineOrder,
      commitDrawnPath,
      updatePath,
      setSegmentOverride,
      insertPathVertex,
      deletePathVertex,
      erasePathSegment,
      deletePath,
      setDefaultStationStyle,
      placeStation,
      updateStation,
      updateStationLabel,
      deleteStation,
      deleteStationSpan,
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
