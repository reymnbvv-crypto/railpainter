import React from 'react';
import { useEditorStore } from '../store/useEditorStore';
import type { RailLine } from '../types/map';

const STYLE_LABELS: Record<RailLine['style'], string> = {
  solid: '純色實線',
  striped: '雙色鐵路',
  hollow: '空心雙線',
  dashed: '虛線',
};

function renderLinePreviewSwatch(line: RailLine) {
  if (line.style === 'striped') {
    return (
      <div
        className="line-swatch-preview"
        style={{
          border: `1.5px solid ${line.outlineColor}`,
          background: `repeating-linear-gradient(90deg, ${line.color} 0 6px, ${line.secondaryColor} 6px 12px)`,
        }}
      />
    );
  }
  if (line.style === 'hollow') {
    return (
      <div
        className="line-swatch-preview"
        style={{
          border: `2.5px solid ${line.color}`,
          background: '#FFFFFF',
        }}
      />
    );
  }
  if (line.style === 'dashed') {
    return (
      <div
        className="line-swatch-preview"
        style={{
          background: `repeating-linear-gradient(90deg, ${line.color} 0 6px, transparent 6px 10px)`,
        }}
      />
    );
  }
  return (
    <div
      className="line-swatch-preview"
      style={{ backgroundColor: line.color }}
    />
  );
}

export const InspectorPanel: React.FC = () => {
  const { state, setActiveLineId, updateSettings } = useEditorStore();
  const { settings, lines } = state.project;
  const sortedLines = Object.values(lines).sort((a, b) => a.zIndex - b.zIndex);

  return (
    <aside className="inspector" aria-label="路線與畫布設定面板">
      <div className="inspector-scroll">
        {/* 路線清單預覽 */}
        <section className="panel-section">
          <div className="panel-heading">
            <span>預設路線組</span>
            <span>{sortedLines.length} 條</span>
          </div>
          <div className="line-list">
            {sortedLines.map((line) => {
              const isSelected = state.activeLineId === line.id;
              return (
                <button
                  key={line.id}
                  type="button"
                  className={`line-row ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => setActiveLineId(line.id)}
                >
                  {renderLinePreviewSwatch(line)}
                  <div className="line-row-info">
                    <span className="line-row-name">{line.name}</span>
                    <span className="line-row-meta">
                      {STYLE_LABELS[line.style]} · 寬度 {line.width}
                    </span>
                  </div>
                  <span
                    className="line-code-chip"
                    style={{ backgroundColor: line.color }}
                  >
                    {line.code}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 畫布與網格設定 */}
        <section className="panel-section">
          <div className="panel-heading">
            <span>畫布與網格設定</span>
          </div>

          <div className="field-row">
            <span className="field-label">顯示網格參考線</span>
            <button
              id="toggle-show-grid"
              type="button"
              role="switch"
              aria-checked={settings.showGrid}
              className={`toggle-switch ${settings.showGrid ? 'is-on' : ''}`}
              onClick={() => updateSettings({ showGrid: !settings.showGrid })}
            />
          </div>

          <div className="field-row">
            <span className="field-label">畫布背景色</span>
            <label className="color-input-btn">
              <input
                id="input-bg-color"
                type="color"
                value={settings.backgroundColor}
                onChange={(e) =>
                  updateSettings({ backgroundColor: e.target.value }, true)
                }
              />
              <span>{settings.backgroundColor.toUpperCase()}</span>
            </label>
          </div>

          <div className="field-row">
            <span className="field-label">預設轉彎圓角</span>
            <div className="range-group">
              <input
                id="input-corner-radius"
                type="range"
                min={0}
                max={1.2}
                step={0.05}
                value={settings.cornerRadius}
                onChange={(e) =>
                  updateSettings(
                    { cornerRadius: parseFloat(e.target.value) },
                    false
                  )
                }
              />
              <span className="mono-val">{settings.cornerRadius.toFixed(2)}</span>
            </div>
          </div>

          <div className="field-row">
            <span className="field-label">移線自動帶動車站</span>
            <button
              id="toggle-move-stations"
              type="button"
              role="switch"
              aria-checked={settings.moveStationsWithLine}
              className={`toggle-switch ${
                settings.moveStationsWithLine ? 'is-on' : ''
              }`}
              onClick={() =>
                updateSettings({
                  moveStationsWithLine: !settings.moveStationsWithLine,
                })
              }
            />
          </div>

          <div className="field-row">
            <span className="field-label">顯示副站名（英文）</span>
            <button
              id="toggle-sub-names"
              type="button"
              role="switch"
              aria-checked={settings.showSubNames}
              className={`toggle-switch ${settings.showSubNames ? 'is-on' : ''}`}
              onClick={() =>
                updateSettings({ showSubNames: !settings.showSubNames })
              }
            />
          </div>
        </section>

        {/* 操作快捷鍵速查 */}
        <section className="panel-section">
          <div className="panel-heading">
            <span>常用快捷鍵</span>
          </div>
          <div className="shortcut-grid">
            <span>開關網格參考線</span>
            <span className="kbd">G</span>
            <span>暫時切換 0.5 半格吸附</span>
            <span className="kbd">按住 Alt</span>
            <span>平移畫布</span>
            <span className="kbd">空白鍵 / 右鍵</span>
            <span>游標中心縮放</span>
            <span className="kbd">滑鼠滾輪</span>
            <span>重置視角回原點</span>
            <span className="kbd">0</span>
            <span>復原 / 重做</span>
            <span className="kbd">Ctrl+Z / Y</span>
          </div>
        </section>

        <div className="stage-note">
          階段 1 基礎工作站與網格畫布已就緒。下一步（階段 2）將啟用完整路線編輯器與 8 方位圓角多樣式向量渲染引擎。
        </div>
      </div>
    </aside>
  );
};
