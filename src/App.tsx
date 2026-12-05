import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ExportModal } from './components/ExportModal';
import { InspectorPanel } from './components/InspectorPanel';
import { MapCanvas } from './components/MapCanvas';
import { ShortcutsModal } from './components/ShortcutsModal';
import { StatusBar } from './components/StatusBar';
import { ToolRail } from './components/ToolRail';
import { TopBar } from './components/TopBar';
import { EditorProvider, useEditorStore } from './store/useEditorStore';
import type { EditorTool } from './types/map';
import {
  downloadProjectJson,
  readProjectJsonFile,
} from './utils/projectStorage';

const TOOL_HOTKEYS: Record<string, EditorTool> = {
  v: 'select',
  l: 'draw-line',
  c: 'composite',
  s: 'station',
  o: 'crossing',
  x: 'delete-span',
  e: 'eraser',
  m: 'merge',
  t: 'transfer-frame',
  w: 'backdrop',
  a: 'annotation',
};

export interface ToastNotice {
  id: number;
  message: string;
  kind: 'info' | 'success' | 'error';
}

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
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);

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
    deleteBackdropShape,
    hideWidget,
    deleteTextAnnotation,
    importProject,
    newBlankProject,
  } = useEditorStore();

  const showToast = useCallback(
    (message: string, kind: ToastNotice['kind'] = 'info') => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      setToast({ id: Date.now(), message, kind });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, kind === 'error' ? 5200 : 3400);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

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

  const handleNewBlank = useCallback(() => {
    newBlankProject();
    showToast('已建立空白畫布專案（可按 Ctrl+Z 復原）', 'info');
  }, [newBlankProject, showToast]);

  const handleSaveJson = useCallback(() => {
    try {
      const filename = downloadProjectJson(state.project);
      showToast(`已儲存專案檔：${filename}`, 'success');
    } catch {
      showToast('儲存專案檔時發生錯誤，請稍後再試。', 'error');
    }
  }, [state.project, showToast]);

  const handleTriggerOpenJson = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleJsonFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;

      const result = await readProjectJsonFile(file);
      if (!result.ok) {
        showToast(result.error, 'error');
        return;
      }
      importProject(result.project);
      showToast(
        `已載入專案「${result.project.settings.projectName}」`,
        'success'
      );
    },
    [importProject, showToast]
  );

  const anyModalOpen = exportModalOpen || helpModalOpen;

  // 全域快捷鍵與 Alt（半格切換）／Space（畫布平移）監聽
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        if (!isEditableElement(e.target) && !anyModalOpen) {
          e.preventDefault();
        }
        setAltPressed(true);
        return;
      }

      // Ctrl+S 隨時可儲存專案 .json（包含焦點於輸入框時）
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveJson();
        return;
      }

      if (isEditableElement(e.target)) return;

      // ? 快捷鍵：切換工具與快捷鍵說明彈窗
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setExportModalOpen(false);
        setHelpModalOpen((prev) => !prev);
        return;
      }

      // 彈窗開啟時暫停其餘畫布編輯快捷鍵
      if (anyModalOpen) return;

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

      // 選取模式下按 Delete 刪除目前選中之元素或隱藏版面元件
      if (e.key === 'Delete' && state.activeTool === 'select') {
        if (state.selection.widgetKey) {
          e.preventDefault();
          hideWidget(state.selection.widgetKey);
          return;
        }
        if ((state.selection.annotationIds?.length ?? 0) > 0) {
          e.preventDefault();
          state.selection.annotationIds?.forEach((aid) =>
            deleteTextAnnotation(aid)
          );
          return;
        }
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
        if ((state.selection.backdropIds?.length ?? 0) > 0) {
          e.preventDefault();
          state.selection.backdropIds?.forEach((bid) =>
            deleteBackdropShape(bid)
          );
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
    anyModalOpen,
    undo,
    redo,
    setTool,
    toggleGrid,
    setAltPressed,
    setSpacePressed,
    handleResetView,
    handleSaveJson,
    state.activeTool,
    state.selection.pathIds,
    state.selection.stationIds,
    state.selection.groupIds,
    state.selection.transferFrameIds,
    state.selection.backdropIds,
    state.selection.widgetKey,
    state.selection.annotationIds,
    deletePath,
    deleteStations,
    deleteStationGroup,
    deleteTransferFrame,
    deleteBackdropShape,
    hideWidget,
    deleteTextAnnotation,
  ]);

  return (
    <div className="app-shell">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="sr-only-input"
        onChange={handleJsonFileChange}
        aria-hidden="true"
        tabIndex={-1}
      />

      <TopBar
        onZoomIn={() => handleZoomByFactor(1.2)}
        onZoomOut={() => handleZoomByFactor(1 / 1.2)}
        onResetView={handleResetView}
        onNewBlank={handleNewBlank}
        onOpenJson={handleTriggerOpenJson}
        onSaveJson={handleSaveJson}
        onOpenExport={() => {
          setHelpModalOpen(false);
          setExportModalOpen(true);
        }}
        onOpenHelp={() => {
          setExportModalOpen(false);
          setHelpModalOpen(true);
        }}
      />
      <div className="workspace-body">
        <ToolRail />
        <MapCanvas
          canvasContainerRef={canvasContainerRef}
          onResetView={handleResetView}
          disableKeyboardPan={anyModalOpen}
        />
        <InspectorPanel />
      </div>
      <StatusBar />

      <ExportModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        onNotify={showToast}
      />
      <ShortcutsModal
        open={helpModalOpen}
        onClose={() => setHelpModalOpen(false)}
      />

      {toast && (
        <div
          key={toast.id}
          className={`app-toast is-${toast.kind}`}
          role="alert"
          onClick={() => setToast(null)}
          title="點擊關閉提示"
        >
          <span>{toast.message}</span>
        </div>
      )}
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
