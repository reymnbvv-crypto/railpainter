import React, { useCallback, useEffect, useRef } from 'react';
import { InspectorPanel } from './components/InspectorPanel';
import { MapCanvas } from './components/MapCanvas';
import { StatusBar } from './components/StatusBar';
import { ToolRail } from './components/ToolRail';
import { TopBar } from './components/TopBar';
import { EditorProvider, useEditorStore } from './store/useEditorStore';
import type { EditorTool } from './types/map';

const TOOL_HOTKEYS: Record<string, EditorTool> = {
  v: 'select',
  l: 'draw-line',
  s: 'station',
  x: 'delete-span',
  e: 'eraser',
  m: 'merge',
  t: 'transfer-frame',
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

const EditorWorkspace: React.FC = () => {
  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const {
    state,
    undo,
    redo,
    setTool,
    toggleGrid,
    setAltPressed,
    setSpacePressed,
    zoomAt,
    centerOrigin,
    deletePath,
    deleteStations,
    deleteStationGroup,
    deleteTransferFrame,
  } = useEditorStore();

  const handleZoomByFactor = useCallback(
    (factor: number) => {
      const el = canvasContainerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      zoomAt(state.viewport.zoom * factor, rect.width / 2, rect.height / 2);
    },
    [state.viewport.zoom, zoomAt]
  );

  const handleResetView = useCallback(() => {
    const el = canvasContainerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    centerOrigin(rect.width, rect.height);
  }, [centerOrigin]);

  // 全域快捷鍵與 Alt（半格切換）／Space（畫布平移）監聽
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        if (!isEditableElement(e.target)) {
          e.preventDefault();
        }
        setAltPressed(true);
        return;
      }

      if (isEditableElement(e.target)) return;

      // 復原／重做
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }

      // 選取模式下按 Delete 刪除目前選中之轉乘框、合併站群、車站或路徑
      if (e.key === 'Delete' && state.activeTool === 'select') {
        if (state.selection.transferFrameIds.length > 0) {
          e.preventDefault();
          state.selection.transferFrameIds.forEach((fid) =>
            deleteTransferFrame(fid)
          );
          return;
        }
        if (state.selection.groupIds.length > 0) {
          e.preventDefault();
          state.selection.groupIds.forEach((gid) => deleteStationGroup(gid));
          return;
        }
        if (state.selection.stationIds.length > 0) {
          e.preventDefault();
          deleteStations(state.selection.stationIds);
          return;
        }
        if (state.selection.pathIds.length > 0) {
          e.preventDefault();
          state.selection.pathIds.forEach((pid) => deletePath(pid));
          return;
        }
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const lower = e.key.toLowerCase();
      if (lower === 'g') {
        e.preventDefault();
        toggleGrid();
        return;
      }
      if (lower === '0') {
        e.preventDefault();
        handleResetView();
        return;
      }

      const mappedTool = TOOL_HOTKEYS[lower];
      if (mappedTool) {
        e.preventDefault();
        setTool(mappedTool);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        setAltPressed(false);
      } else if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };

    const handleWindowBlur = () => {
      setAltPressed(false);
      setSpacePressed(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [
    undo,
    redo,
    setTool,
    toggleGrid,
    setAltPressed,
    setSpacePressed,
    handleResetView,
    state.activeTool,
    state.selection.pathIds,
    state.selection.stationIds,
    state.selection.groupIds,
    state.selection.transferFrameIds,
    deletePath,
    deleteStations,
    deleteStationGroup,
    deleteTransferFrame,
  ]);

  return (
    <div className="app-shell">
      <TopBar
        onZoomIn={() => handleZoomByFactor(1.2)}
        onZoomOut={() => handleZoomByFactor(1 / 1.2)}
        onResetView={handleResetView}
      />
      <div className="workspace-body">
        <ToolRail />
        <MapCanvas
          canvasContainerRef={canvasContainerRef}
          onResetView={handleResetView}
        />
        <InspectorPanel />
      </div>
      <StatusBar />
    </div>
  );
};

export function App() {
  return (
    <EditorProvider>
      <EditorWorkspace />
    </EditorProvider>
  );
}

export default App;
