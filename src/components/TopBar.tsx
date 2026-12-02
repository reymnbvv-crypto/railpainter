import React from 'react';
import {
  Crosshair,
  EyeOff,
  Grid3x3,
  Grip,
  Magnet,
  Redo2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import type { GridDisplayMode } from '../types/map';

interface TopBarProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetView: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  onZoomIn,
  onZoomOut,
  onResetView,
}) => {
  const {
    state,
    effectiveSnapStep,
    canUndo,
    canRedo,
    updateSettings,
    undo,
    redo,
    setSnapStep,
  } = useEditorStore();

  const { settings } = state.project;
  const activeGridMode: GridDisplayMode = settings.showGrid
    ? settings.gridStyle
    : 'none';

  const handleGridModeChange = (mode: GridDisplayMode) => {
    if (mode === 'none') {
      updateSettings({ showGrid: false });
    } else {
      updateSettings({ showGrid: true, gridStyle: mode });
    }
  };

  return (
    <header className="topbar" role="banner">
      {/* 左側：品牌與專案名稱 */}
      <div className="topbar-section">
        <div className="brand-mark">
          <div className="brand-emblem" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <path
                d="M3 16H11C13 16 14.5 14.5 16 12L21 6"
                stroke="#38BDF8"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path
                d="M11 16H21"
                stroke="#F59E0B"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <circle cx="8" cy="16" r="2.6" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.6" />
              <circle cx="19" cy="8.4" r="2.3" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.5" />
            </svg>
          </div>
          <div>
            <h1 className="brand-title">RailPainter</h1>
          </div>
          <span className="brand-badge">V1</span>
        </div>

        <input
          id="project-name-input"
          type="text"
          className="project-name-input"
          value={settings.projectName}
          onChange={(e) => updateSettings({ projectName: e.target.value })}
          aria-label="專案名稱"
          title="編輯專案名稱"
        />

        <div className="toolbar-divider" />

        {/* Undo / Redo */}
        <button
          id="btn-undo"
          type="button"
          className="icon-btn"
          onClick={undo}
          disabled={!canUndo}
          title="復原 (Ctrl+Z)"
          aria-label="復原"
        >
          <Undo2 size={16} />
        </button>
        <button
          id="btn-redo"
          type="button"
          className="icon-btn"
          onClick={redo}
          disabled={!canRedo}
          title="重做 (Ctrl+Y)"
          aria-label="重做"
        >
          <Redo2 size={16} />
        </button>
      </div>

      {/* 中央：網格參考線開關＋吸附精度 */}
      <div className="topbar-section">
        <div
          className="segmented-control"
          role="group"
          aria-label="網格參考線顯示模式"
          title="切換網格參考線顯示（快捷鍵 G）"
        >
          <button
            id="btn-grid-lines"
            type="button"
            className={`segmented-btn ${activeGridMode === 'lines' ? 'is-active' : ''}`}
            onClick={() => handleGridModeChange('lines')}
          >
            <Grid3x3 size={14} />
            <span>格線</span>
          </button>
          <button
            id="btn-grid-dots"
            type="button"
            className={`segmented-btn ${activeGridMode === 'dots' ? 'is-active' : ''}`}
            onClick={() => handleGridModeChange('dots')}
          >
            <Grip size={14} />
            <span>圓點</span>
          </button>
          <button
            id="btn-grid-none"
            type="button"
            className={`segmented-btn ${activeGridMode === 'none' ? 'is-active' : ''}`}
            onClick={() => handleGridModeChange('none')}
          >
            <EyeOff size={14} />
            <span>隱藏</span>
          </button>
        </div>

        <div className="toolbar-divider" />

        <div
          className="segmented-control"
          role="group"
          aria-label="網格吸附步進"
          title="切換整格 1.0 或半格 0.5 吸附（按住 Alt 可暫時反向切換）"
        >
          <button
            id="btn-snap-full"
            type="button"
            className={`segmented-btn ${
              effectiveSnapStep === 1 ? 'is-active' : ''
            }`}
            onClick={() => setSnapStep(1)}
          >
            <Magnet size={13} />
            <span>1.0 格</span>
          </button>
          <button
            id="btn-snap-half"
            type="button"
            className={`segmented-btn ${
              effectiveSnapStep === 0.5 ? 'is-amber' : ''
            }`}
            onClick={() => setSnapStep(0.5)}
          >
            <span>0.5 半格</span>
          </button>
        </div>
      </div>

      {/* 右側：畫布縮放與置中 */}
      <div className="topbar-section">
        <button
          id="btn-zoom-out"
          type="button"
          className="icon-btn"
          onClick={onZoomOut}
          title="縮小畫布"
          aria-label="縮小畫布"
        >
          <ZoomOut size={16} />
        </button>
        <span className="zoom-readout" aria-live="polite">
          {Math.round(state.viewport.zoom * 100)}%
        </span>
        <button
          id="btn-zoom-in"
          type="button"
          className="icon-btn"
          onClick={onZoomIn}
          title="放大畫布"
          aria-label="放大畫布"
        >
          <ZoomIn size={16} />
        </button>
        <button
          id="btn-reset-view"
          type="button"
          className="icon-btn"
          onClick={onResetView}
          title="重置視角至原點 (0)"
          aria-label="重置視角至原點"
        >
          <Crosshair size={15} />
          <span>置中</span>
        </button>
      </div>
    </header>
  );
};
