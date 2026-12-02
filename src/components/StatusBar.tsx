import React from 'react';
import { useEditorStore } from '../store/useEditorStore';
import { formatGridValue } from '../utils/grid';

function formatSavedTime(timestamp: number): string {
  const d = new Date(timestamp);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const StatusBar: React.FC = () => {
  const { state, effectiveSnapStep, lastSavedAt } = useEditorStore();
  const { cursorGrid, altPressed, project, viewport } = state;
  const { settings } = project;

  const gridLabel = !settings.showGrid
    ? '已隱藏'
    : settings.gridStyle === 'lines'
      ? '格線'
      : '圓點';

  const lineCount = Object.keys(project.lines).length;
  const pathCount = Object.keys(project.paths).length;
  const stationCount = Object.keys(project.stations).length;
  const groupCount = Object.keys(project.stationGroups).length;
  const frameCount = Object.keys(project.transferFrames).length;

  return (
    <footer className="statusbar" role="status">
      <div className="statusbar-group">
        <span className="status-item">
          座標：
          <span className="status-mono">
            {cursorGrid
              ? `(${formatGridValue(cursorGrid.x)}, ${formatGridValue(cursorGrid.y)})`
              : '(--, --)'}
          </span>
        </span>

        <span
          className={`status-snap-pill ${
            effectiveSnapStep === 0.5 ? 'is-half' : ''
          }`}
        >
          吸附 {effectiveSnapStep === 1 ? '1.0 整格' : '0.5 半格'}
          {altPressed ? ' [Alt]' : ''}
        </span>

        <span className="status-item">
          參考線：<span className="status-mono">{gridLabel}</span>
        </span>
      </div>

      <div className="statusbar-group">
        <span className="status-item">
          路線 <span className="status-mono">{lineCount}</span> · 路徑{' '}
          <span className="status-mono">{pathCount}</span> · 車站{' '}
          <span className="status-mono">{stationCount}</span>
          {groupCount > 0 && (
            <>
              {' '}
              · 合併站 <span className="status-mono">{groupCount}</span>
            </>
          )}
          {frameCount > 0 && (
            <>
              {' '}
              · 轉乘框 <span className="status-mono">{frameCount}</span>
            </>
          )}
        </span>
        <span
          className="status-item status-autosave"
          title="變更後自動暫存於瀏覽器本機 localStorage"
        >
          <span className={`autosave-dot ${lastSavedAt ? 'is-saved' : ''}`} />
          <span>
            {lastSavedAt
              ? `已暫存 ${formatSavedTime(lastSavedAt)}`
              : '自動暫存已啟用'}
          </span>
        </span>
        <span className="status-item">
          縮放 <span className="status-mono">{Math.round(viewport.zoom * 100)}%</span>
        </span>
      </div>
    </footer>
  );
};
