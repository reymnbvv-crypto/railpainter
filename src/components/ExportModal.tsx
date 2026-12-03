import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  FileCode2,
  Grid3x3,
  ImageDown,
  X,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import {
  buildCleanExportSvg,
  computeExportContentBounds,
  computeExportMetrics,
  downloadExportSvg,
  exportSvgToPng,
  type ExportOptions,
  type ExportPngScale,
} from '../utils/exportMap';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  onNotify: (message: string, kind: 'info' | 'success' | 'error') => void;
}

const PNG_SCALES: { value: ExportPngScale; label: string; hint: string }[] = [
  { value: 1, label: '1x', hint: '標準預覽' },
  { value: 2, label: '2x', hint: '高解析推薦' },
  { value: 3, label: '3x', hint: '簡報印刷' },
  { value: 4, label: '4x', hint: '超高解析' },
];

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  onClose,
  onNotify,
}) => {
  const { state } = useEditorStore();
  const { project } = state;
  const { settings } = project;

  const [paddingGrids, setPaddingGrids] = useState<number>(2);
  const [includeBackground, setIncludeBackground] = useState<boolean>(true);
  const [includeGrid, setIncludeGrid] = useState<boolean>(false);
  const [gridStyle, setGridStyle] = useState<'lines' | 'dots'>(settings.gridStyle);
  const [pngScale, setPngScale] = useState<ExportPngScale>(2);
  const [isExportingPng, setIsExportingPng] = useState<boolean>(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // 開啟時同步目前畫布的參考格線樣式偏好
  useEffect(() => {
    if (open) {
      setGridStyle(settings.gridStyle);
    }
  }, [open, settings.gridStyle]);

  // 支援按 Esc 關閉彈窗
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const exportOptions: ExportOptions = useMemo(
    () => ({
      paddingGrids,
      includeBackground,
      includeGrid,
      gridStyle,
    }),
    [paddingGrids, includeBackground, includeGrid, gridStyle]
  );

  // 讀取畫布 DOM 並建立即時預覽用乾淨 SVG
  const builtResult = useMemo(() => {
    if (!open) return null;
    const svgEl = document.getElementById('railpainter-svg');
    if (svgEl instanceof SVGSVGElement) {
      return buildCleanExportSvg(svgEl, project, exportOptions);
    }
    const fallbackBounds = computeExportContentBounds(null, project);
    return {
      svgString: '',
      metrics: computeExportMetrics(fallbackBounds, paddingGrids),
    };
  }, [open, project, exportOptions, paddingGrids]);

  useEffect(() => {
    if (!open || !builtResult?.svgString) {
      setPreviewUrl(null);
      return;
    }
    const blob = new Blob([builtResult.svgString], {
      type: 'image/svg+xml;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [open, builtResult?.svgString]);

  if (!open || !builtResult) return null;

  const { metrics, svgString } = builtResult;
  const pngWidth = Math.round(metrics.widthPx * pngScale);
  const pngHeight = Math.round(metrics.heightPx * pngScale);

  const handleExportSvg = () => {
    if (!svgString) {
      onNotify('找不到畫布向量元素，請稍後再試。', 'error');
      return;
    }
    try {
      const filename = downloadExportSvg(svgString, settings.projectName);
      onNotify(`已匯出無損向量檔：${filename}`, 'success');
    } catch {
      onNotify('匯出 SVG 檔案失敗，請稍後再試。', 'error');
    }
  };

  const handleExportPng = async () => {
    if (!svgString) {
      onNotify('找不到畫布向量元素，請稍後再試。', 'error');
      return;
    }
    setIsExportingPng(true);
    try {
      const filename = await exportSvgToPng(
        svgString,
        metrics.widthPx,
        metrics.heightPx,
        pngScale,
        settings.projectName
      );
      onNotify(
        `已匯出 ${pngScale}x 高解析 PNG（${pngWidth} × ${pngHeight} px）：${filename}`,
        'success'
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : '匯出 PNG 圖片失敗，請稍後再試。';
      onNotify(msg, 'error');
    } finally {
      setIsExportingPng(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card export-modal-card">
        <div className="modal-header">
          <div className="modal-title-group">
            <Download size={17} className="modal-title-icon" />
            <div>
              <h2 id="export-modal-title" className="modal-title">
                匯出線網圖（SVG 向量／高解析 PNG）
              </h2>
              <p className="modal-subtitle">
                自動計算正式內容邊界，排除編輯選取框與原點標記
              </p>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="關閉匯出視窗"
            title="關閉 (Esc)"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body export-modal-body">
          {/* 左側：所見即所得預覽區（透明棋盤格底紋清楚辨識透明底） */}
          <div className="export-preview-pane">
            <div className="export-preview-stage">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="匯出結果即時預覽"
                  className="export-preview-img"
                />
              ) : (
                <div className="export-preview-empty">無預覽內容</div>
              )}
            </div>
            <div className="export-dim-bar">
              <div className="export-dim-item">
                <span className="export-dim-label">SVG 向量基準</span>
                <span className="export-dim-val">
                  {metrics.widthPx} × {metrics.heightPx} px
                </span>
              </div>
              <div className="export-dim-divider" />
              <div className="export-dim-item">
                <span className="export-dim-label">
                  PNG 預估輸出（{pngScale}x）
                </span>
                <span className="export-dim-val is-highlight">
                  {pngWidth.toLocaleString()} × {pngHeight.toLocaleString()} px
                </span>
              </div>
            </div>
            {metrics.isEmpty && (
              <div className="export-empty-warn">
                目前畫布尚未繪製路線或車站，將匯出預設尺寸空白圖框。
              </div>
            )}
          </div>

          {/* 右側：匯出參數控制區 */}
          <div className="export-controls-pane">
            {/* 1. 背景模式：純色底 vs 透明底 */}
            <div className="export-field">
              <span className="export-field-label">背景設定</span>
              <div className="export-choice-grid">
                <button
                  id="btn-export-bg-solid"
                  type="button"
                  className={`export-choice-btn ${
                    includeBackground ? 'is-active' : ''
                  }`}
                  onClick={() => setIncludeBackground(true)}
                >
                  <span
                    className="export-bg-swatch"
                    style={{ backgroundColor: settings.backgroundColor }}
                  />
                  <span>純色底</span>
                  {includeBackground && <Check size={13} />}
                </button>
                <button
                  id="btn-export-bg-transparent"
                  type="button"
                  className={`export-choice-btn ${
                    !includeBackground ? 'is-active' : ''
                  }`}
                  onClick={() => setIncludeBackground(false)}
                >
                  <span className="export-bg-swatch is-checker" />
                  <span>透明底</span>
                  {!includeBackground && <Check size={13} />}
                </button>
              </div>
            </div>

            {/* 2. 四周留白（格數） */}
            <div className="export-field">
              <div className="field-row">
                <span className="export-field-label">四周留白（網格數）</span>
                <span className="mono-val">{paddingGrids.toFixed(1)} 格</span>
              </div>
              <input
                id="input-export-padding"
                type="range"
                min={0.5}
                max={6}
                step={0.5}
                value={paddingGrids}
                onChange={(e) => setPaddingGrids(parseFloat(e.target.value))}
              />
            </div>

            {/* 3. 是否包含參考網格 */}
            <div className="export-field">
              <div className="field-row">
                <span className="export-field-label">
                  <Grid3x3 size={13} />
                  <span>包含參考網格</span>
                </span>
                <button
                  id="toggle-export-grid"
                  type="button"
                  role="switch"
                  aria-checked={includeGrid}
                  className={`toggle-switch ${includeGrid ? 'is-on' : ''}`}
                  onClick={() => setIncludeGrid((v) => !v)}
                />
              </div>
              {includeGrid && (
                <div className="chip-row">
                  <button
                    type="button"
                    className={`mini-chip ${gridStyle === 'lines' ? 'is-active' : ''}`}
                    onClick={() => setGridStyle('lines')}
                  >
                    細格線＋主格線
                  </button>
                  <button
                    type="button"
                    className={`mini-chip ${gridStyle === 'dots' ? 'is-active' : ''}`}
                    onClick={() => setGridStyle('dots')}
                  >
                    格點圓點
                  </button>
                </div>
              )}
            </div>

            {/* 4. PNG 解析度倍率 */}
            <div className="export-field">
              <span className="export-field-label">PNG 解析度倍率</span>
              <div className="export-scale-grid">
                {PNG_SCALES.map((item) => (
                  <button
                    key={item.value}
                    id={`btn-export-scale-${item.value}x`}
                    type="button"
                    className={`export-scale-btn ${
                      pngScale === item.value ? 'is-active' : ''
                    }`}
                    onClick={() => setPngScale(item.value)}
                  >
                    <span className="export-scale-num">{item.label}</span>
                    <span className="export-scale-hint">{item.hint}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* 下載動作按鈕 */}
            <div className="export-action-stack">
              <button
                id="btn-download-png"
                type="button"
                className="primary-full-btn export-cta-btn"
                onClick={handleExportPng}
                disabled={isExportingPng}
              >
                <ImageDown size={15} />
                <span>
                  {isExportingPng
                    ? '正在繪製高解析 PNG...'
                    : `下載 .PNG 圖檔（${pngScale}x）`}
                </span>
              </button>
              <button
                id="btn-download-svg"
                type="button"
                className="secondary-btn export-cta-btn"
                onClick={handleExportSvg}
              >
                <FileCode2 size={15} />
                <span>下載 .SVG 無損向量檔（Illustrator / Inkscape）</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
