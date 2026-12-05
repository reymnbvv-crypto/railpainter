import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpDown,
  Combine,
  Compass,
  Copy,
  Eye,
  EyeOff,
  Frame,
  Layers,
  Link2,
  Link2Off,
  List,
  Lock,
  Monitor,
  Moon,
  Plus,
  RotateCcw,
  Sparkles,
  Spline,
  Sun,
  Trash2,
  Type,
  Ungroup,
  Unlock,
  Wand2,
  Waves,
} from 'lucide-react';
import {
  createDefaultLabel,
  MAP_THEME_PRESETS,
  RAILWAY_STRIPE_PRESETS,
  TRANSIT_COLOR_SWATCHES,
  type ColorSwatch,
} from '../data/presets';
import { useEditorStore, type UiThemeMode } from '../store/useEditorStore';
import type {
  CompositeAlignmentMode,
  CompositeAlignmentOverride,
  CompositeLane,
  CompositeSpec,
  CompositeTemplate,
  CrossingVisualStyle,
  GlobalLabelFontSizeMode,
  GlobalTriState,
  JunctionTurnMode,
  LabelAnchor,
  LabelAuxIcon,
  LabelOrientation,
  LegendLayoutMode,
  LegendLineWidthMode,
  LegendWidgetConfig,
  LineVisualStyle,
  LineWidthScale,
  MapCornerSlot,
  MapSettings,
  MapWidgetCardStyle,
  MapWidgetKey,
  MapWidgetsConfig,
  NorthArrowConfig,
  NorthArrowStyle,
  RailLine,
  RailPath,
  StationGroupInnerStyle,
  StationLabel,
  StationRole,
  StationVisualStyle,
  TextAnnotationAlign,
  TitleBlockConfig,
  TransferFrameType,
} from '../types/map';
import {
  OCTILINEAR_ROTATIONS,
  TEXT_ANNOTATION_PRESETS,
} from '../utils/annotationGeometry';
import { BACKDROP_STYLE_PRESETS } from '../utils/backdropGeometry';
import {
  COMPOSITE_LANE_WIDTH_PRESETS,
  createCompositeLane,
  getPathConstituentLineIds,
  MAX_COMPOSITE_LANE_GAP,
  MAX_COMPOSITE_LANE_WIDTH,
  MAX_SINGLE_PATH_WIDTH,
  MIN_COMPOSITE_LANE_WIDTH,
  MIN_SINGLE_PATH_WIDTH,
  resolveCompositeSpecMetrics,
  resolvePathCompositeSpec,
  SINGLE_PATH_WIDTH_PRESETS,
} from '../utils/compositeGeometry';
import { detectNonStationCrossings } from '../utils/crossingGeometry';
import {
  CANVAS_BG_DARK,
  CANVAS_BG_LIGHT,
  isDarkBackground,
} from '../utils/grid';
import {
  getContrastTextColor,
  getStationGroupMembers,
  getTransferFrameTargetsData,
  resolveStationGroupGeometry,
  suggestBestBoxLabelAnchor,
} from '../utils/groupGeometry';
import {
  getLinesPassingThroughPoint,
  getStationStoredLineCode,
  resolveCompositeStationLayout,
  sortStationPassingLines,
  suggestBestLabelAnchor,
} from '../utils/stationGeometry';
import { resolveEffectiveLabelFontSize } from './LabelsLayer';

const LABEL_ORIENTATION_OPTIONS: { value: LabelOrientation; label: string }[] = [
  { value: 'horizontal', label: '橫排' },
  { value: 'vertical', label: '直排' },
  { value: 'diag-45', label: '+45° 斜' },
  { value: 'diag-neg45', label: '-45° 斜' },
];

const AUX_ICON_OPTIONS: { value: LabelAuxIcon; label: string; color: string }[] = [
  { value: 'airport', label: '機場', color: '#0284C7' },
  { value: 'hsr', label: '高鐵', color: '#EA580C' },
  { value: 'rail', label: '台鐵', color: '#334155' },
  { value: 'ferry', label: '渡輪', color: '#0D9488' },
];

const GROUP_INNER_STYLE_OPTIONS: {
  value: StationGroupInnerStyle;
  label: string;
}[] = [
  { value: 'clean-white', label: '純白大膠囊' },
  { value: 'show-dots', label: '路線色點' },
  { value: 'show-badges', label: '編號徽章' },
];

const TRANSFER_FRAME_TYPE_OPTIONS: {
  value: TransferFrameType;
  label: string;
  desc: string;
}[] = [
  { value: 'box-solid', label: '實線外框', desc: '站內轉乘區' },
  { value: 'box-dashed', label: '虛線外框', desc: '站外轉乘' },
  { value: 'tinted-zone', label: '底色區塊', desc: '淺色區域' },
  { value: 'connector-tube', label: '啞鈴通道管', desc: '白底黑框管' },
  { value: 'connector-dashed', label: '虛線連接', desc: '通道虛線' },
];

const STATION_STYLE_OPTIONS: { value: StationVisualStyle; label: string }[] = [
  { value: 'circle-line', label: '白底線色框' },
  { value: 'circle-black', label: '白底黑框' },
  { value: 'interchange-ring', label: '黑白雙環轉乘' },
  { value: 'solid', label: '實心圓點' },
  { value: 'rounded-square', label: '圓角方形' },
  { value: 'badge', label: '編號徽章' },
  { value: 'express-hollow', label: '雙環快車站' },
  { value: 'minor', label: '精巧小站' },
];

const STATION_ROLE_OPTIONS: { value: StationRole; label: string }[] = [
  { value: 'normal', label: '普通站' },
  { value: 'terminus', label: '終點站' },
  { value: 'express', label: '快車站' },
];

const ANCHOR_GRID: (LabelAnchor | null)[] = [
  'NW',
  'N',
  'NE',
  'W',
  null,
  'E',
  'SW',
  'S',
  'SE',
];

const ANCHOR_ARROWS: Record<LabelAnchor, string> = {
  NW: '↖',
  N: '↑',
  NE: '↗',
  W: '←',
  E: '→',
  SW: '↙',
  S: '↓',
  SE: '↘',
};

const JUNCTION_MODE_OPTIONS: { value: JunctionTurnMode; label: string }[] = [
  { value: 'auto', label: '自動順向' },
  { value: 'left', label: '左切' },
  { value: 'right', label: '右切' },
  { value: 'both', label: '雙側對稱' },
  { value: 'sharp', label: '直角硬接' },
];

const STYLE_OPTIONS: { value: LineVisualStyle; label: string; desc: string }[] = [
  { value: 'solid', label: '純色實線', desc: '捷運／地鐵' },
  { value: 'striped', label: '雙色鐵路', desc: '黑白／紅白相間' },
  { value: 'hollow', label: '空心雙線', desc: '輕軌／高架／興建' },
  { value: 'dashed', label: '虛線', desc: '規劃中／渡輪' },
];

const WIDTH_OPTIONS: { value: LineWidthScale; label: string; hint: string }[] = [
  { value: 1, label: '1.0', hint: '緊貼共線' },
  { value: 0.85, label: '0.85', hint: '次幹細縫' },
  { value: 0.7, label: '0.7', hint: '輕軌斜貼' },
  { value: 0.5, label: '0.5', hint: '支線纜車' },
];

const GLOBAL_TRI_STATE_OPTIONS: { value: GlobalTriState; label: string }[] = [
  { value: 'follow', label: '依各站' },
  { value: 'on', label: '全開' },
  { value: 'off', label: '全關' },
];

const GLOBAL_FONT_SIZE_MODE_OPTIONS: {
  value: GlobalLabelFontSizeMode;
  label: string;
}[] = [
  { value: 'follow', label: '依各站' },
  { value: 'scale', label: '等比縮放' },
  { value: 'fixed', label: '統一字級' },
];

const GLOBAL_FONT_SCALE_PRESETS = [0.75, 1, 1.25, 1.5, 2];
const GLOBAL_FONT_SIZE_PRESETS = [10, 13, 16, 22, 30];

const SWATCH_GROUPS: { id: 'taipei' | 'tokyo' | 'rail'; label: string }[] = [
  { id: 'taipei', label: '北捷色' },
  { id: 'tokyo', label: '東京色' },
  { id: 'rail', label: '鐵路與通用' },
];

const STYLE_LABELS: Record<LineVisualStyle, string> = {
  solid: '純色',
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
          background: `repeating-linear-gradient(90deg, ${line.color} 0 11px, ${line.secondaryColor} 11px 22px)`,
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
          background: `repeating-linear-gradient(90deg, ${line.color} 0 8px, transparent 8px 13px)`,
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

/** 共用專業站名排版控制區塊（套用於獨立單站、合併站群與共名轉乘框） */
const LabelEditorControls: React.FC<{
  label: StationLabel;
  settings: MapSettings;
  idPrefix: string;
  showMainNameInput?: boolean;
  mainNameTitle?: string;
  onPatch: (patch: Partial<StationLabel>, recordHistory?: boolean) => void;
  onAutoAnchor: () => void;
}> = ({
  label,
  settings,
  idPrefix,
  showMainNameInput = true,
  mainNameTitle = '站名文字',
  onPatch,
  onAutoAnchor,
}) => {
  const hasOffset = label.offsetX !== 0 || label.offsetY !== 0;
  const isGlobalFontFixed = settings.globalLabelFontSizeMode === 'fixed';
  const isGlobalFontScale = settings.globalLabelFontSizeMode === 'scale';
  const isGlobalFontActive = isGlobalFontFixed || isGlobalFontScale;
  const isFontUnlocked = Boolean(label.ignoreGlobalFontSize);
  const isFontLockedByFixed = isGlobalFontFixed && !isFontUnlocked;
  const effectiveFontSize = resolveEffectiveLabelFontSize(label, settings);

  const activeGlobalNotes: string[] = [];
  if (!settings.showStationNames) activeGlobalNotes.push('站名全域隱藏');
  if (settings.globalLineBadges !== 'follow') {
    activeGlobalNotes.push(
      `徽章${settings.globalLineBadges === 'on' ? '全開' : '全關'}`
    );
  }
  if (settings.globalLabelBold !== 'follow') {
    activeGlobalNotes.push(
      `粗體${settings.globalLabelBold === 'on' ? '全開' : '全關'}`
    );
  }
  if (settings.globalLabelHalo !== 'follow') {
    activeGlobalNotes.push(
      `描邊${settings.globalLabelHalo === 'on' ? '全開' : '全關'}`
    );
  }
  if (isGlobalFontScale && !isFontUnlocked) {
    activeGlobalNotes.push(
      `字級 ${Math.round(settings.globalLabelFontScale * 100)}%`
    );
  } else if (isGlobalFontFixed && !isFontUnlocked) {
    activeGlobalNotes.push(`字級統一 ${settings.globalLabelFontSize.toFixed(1)}`);
  }

  const toggleAuxIcon = (icon: LabelAuxIcon) => {
    const exists = label.icons.includes(icon);
    const nextIcons = exists
      ? label.icons.filter((i) => i !== icon)
      : [...label.icons, icon];
    onPatch({ icons: nextIcons }, true);
  };

  return (
    <div className="label-subpanel">
      <div className="subcard-title">站名排版、雙語與徽章</div>

      {activeGlobalNotes.length > 0 && (
        <div className="global-override-banner">
          全域覆寫生效中：{activeGlobalNotes.join(' · ')}（可至「畫布與全局」調整）
        </div>
      )}

      {showMainNameInput && (
        <label className="stacked-field">
          <span>{mainNameTitle}</span>
          <input
            id={`input-${idPrefix}-name`}
            type="text"
            className="text-input"
            value={label.name}
            onChange={(e) => onPatch({ name: e.target.value }, false)}
          />
        </label>
      )}

      {/* 副站名（英文／日文假名） */}
      <label className="stacked-field">
        <span>副站名（英文／日文假名）</span>
        <input
          id={`input-${idPrefix}-subname`}
          type="text"
          className="text-input"
          placeholder="例如 Taipei Main Station"
          value={label.subName}
          onChange={(e) => onPatch({ subName: e.target.value }, false)}
        />
      </label>

      {/* 四種排佈方向（橫排／逐字直排／±45° 斜排） */}
      <div className="stacked-field">
        <span>文字排佈方向</span>
        <div className="chip-row">
          {LABEL_ORIENTATION_OPTIONS.map((opt) => (
            <button
              key={`${idPrefix}-ori-${opt.value}`}
              type="button"
              className={`mini-chip ${
                label.orientation === opt.value ? 'is-active' : ''
              }`}
              onClick={() => onPatch({ orientation: opt.value }, true)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 8 方位九宮格 ＋ 自動避讓方向 ＋ 重置拖曳偏移 */}
      <div className="station-role-anchor-row">
        <div className="stacked-field">
          <span>站名方位</span>
          <div className="anchor-pad" role="group" aria-label="站名 8 方位">
            {ANCHOR_GRID.map((dir, i) =>
              dir ? (
                <button
                  key={`${idPrefix}-dir-${dir}`}
                  type="button"
                  className={`anchor-cell ${label.anchor === dir ? 'is-active' : ''}`}
                  title={`站名置於 ${dir}`}
                  onClick={() => onPatch({ anchor: dir }, true)}
                >
                  {ANCHOR_ARROWS[dir]}
                </button>
              ) : (
                <span key={`${idPrefix}-c-${i}`} className="anchor-center" />
              )
            )}
          </div>
        </div>

        <div className="label-actions-col">
          <button
            type="button"
            className="mini-action-btn"
            style={{ width: '100%', justifyContent: 'center' }}
            title="自動偵測周圍軌道並挑選最空曠方位"
            onClick={onAutoAnchor}
          >
            <Compass size={12} />
            <span>自動避讓方向</span>
          </button>
          <button
            type="button"
            className="mini-action-btn"
            style={{ width: '100%', justifyContent: 'center' }}
            disabled={!hasOffset}
            title="將手動拖曳偏移歸零 (0, 0)"
            onClick={() => onPatch({ offsetX: 0, offsetY: 0 }, true)}
          >
            <RotateCcw size={12} />
            <span>
              {hasOffset
                ? `重置偏移 (${label.offsetX},${label.offsetY})`
                : '重置偏移 (0,0)'}
            </span>
          </button>
          <div className="micro-tip">畫布可直接拖曳站名微調位置</div>
        </div>
      </div>

      {/* 四款純向量附屬轉乘圖示 */}
      <div className="stacked-field">
        <span>附屬轉乘圖示（純向量）</span>
        <div className="chip-row">
          {AUX_ICON_OPTIONS.map((opt) => {
            const active = label.icons.includes(opt.value);
            return (
              <button
                key={`${idPrefix}-icon-${opt.value}`}
                type="button"
                className={`mini-chip aux-chip ${active ? 'is-active' : ''}`}
                style={
                  active
                    ? { backgroundColor: opt.color, borderColor: opt.color }
                    : undefined
                }
                onClick={() => toggleAuxIcon(opt.value)}
              >
                <span
                  className="aux-chip-dot"
                  style={{ backgroundColor: active ? '#FFFFFF' : opt.color }}
                />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 快速切換：編號徽章／粗體／顯示／白色描邊 Halo */}
      <div className="compact-toggle-grid">
        <button
          type="button"
          className={`mini-chip ${label.showLineBadges ? 'is-active' : ''}`}
          onClick={() =>
            onPatch({ showLineBadges: !label.showLineBadges }, true)
          }
        >
          路線編號徽章：{label.showLineBadges ? '開' : '關'}
        </button>
        <button
          type="button"
          className={`mini-chip ${label.bold ? 'is-active' : ''}`}
          onClick={() => onPatch({ bold: !label.bold }, true)}
        >
          粗體：{label.bold ? '開' : '關'}
        </button>
        <button
          type="button"
          className={`mini-chip ${label.haloEnabled ? 'is-active' : ''}`}
          onClick={() => onPatch({ haloEnabled: !label.haloEnabled }, true)}
        >
          外描邊 Halo：{label.haloEnabled ? '開' : '關'}
        </button>
        <button
          type="button"
          className={`mini-chip ${label.visible ? 'is-active' : ''}`}
          onClick={() => onPatch({ visible: !label.visible }, true)}
        >
          顯示站名：{label.visible ? '開' : '關'}
        </button>
      </div>

      {/* 字級滑桿（全域字級啟用時附解除鎖定／獨立字級切換鈕，解鎖瞬間同步當前顯示字級無跳動） */}
      {isGlobalFontActive ? (
        <>
          <div className="field-row">
            <span className="field-label">站名字級</span>
            <button
              id={`btn-${idPrefix}-toggle-font-lock`}
              type="button"
              className={`font-lock-btn ${isFontUnlocked ? 'is-unlocked' : ''}`}
              onClick={() => {
                if (isFontUnlocked) {
                  onPatch({ ignoreGlobalFontSize: false }, true);
                } else {
                  const snapped =
                    Math.round(Math.min(36, Math.max(8, effectiveFontSize)) * 2) /
                    2;
                  onPatch(
                    { ignoreGlobalFontSize: true, fontSize: snapped },
                    true
                  );
                }
              }}
              title={
                isFontUnlocked
                  ? '本站目前使用獨立字級（正常調整全域字級時不受影響），點擊重新跟隨全域'
                  : isGlobalFontFixed
                    ? '目前跟隨全域統一字級，點擊解除鎖定即可單獨調整本站字級'
                    : '目前跟隨全域等比縮放倍率，點擊解除跟隨可固定本站獨立字級'
              }
            >
              {isFontUnlocked ? <Unlock size={11} /> : <Lock size={11} />}
              <span>
                {isFontUnlocked
                  ? '獨立字級'
                  : isGlobalFontFixed
                    ? '解除鎖定'
                    : '跟隨倍率'}
              </span>
            </button>
          </div>
          <div className="field-row">
            <div
              className={`range-group range-group-full ${
                isFontLockedByFixed ? 'is-locked' : ''
              }`}
              title={
                isFontLockedByFixed
                  ? '目前受全域統一字級鎖定，請點擊上方「解除鎖定」以單獨修改本站字級'
                  : undefined
              }
            >
              <input
                id={`input-${idPrefix}-font-size`}
                type="range"
                min={8}
                max={36}
                step={0.5}
                disabled={isFontLockedByFixed}
                value={
                  isFontLockedByFixed
                    ? settings.globalLabelFontSize
                    : label.fontSize
                }
                onChange={(e) =>
                  onPatch({ fontSize: parseFloat(e.target.value) }, false)
                }
              />
              <span
                className="mono-val"
                title={
                  isGlobalFontScale && !isFontUnlocked
                    ? `基準 ${label.fontSize.toFixed(1)} × ${Math.round(
                        settings.globalLabelFontScale * 100
                      )}% = 實際 ${effectiveFontSize.toFixed(1)}`
                    : undefined
                }
              >
                {isFontLockedByFixed
                  ? settings.globalLabelFontSize.toFixed(1)
                  : isGlobalFontScale && !isFontUnlocked
                    ? `${label.fontSize.toFixed(1)}→${effectiveFontSize.toFixed(1)}`
                    : label.fontSize.toFixed(1)}
              </span>
            </div>
          </div>
        </>
      ) : (
        <div className="field-row">
          <span className="field-label">站名字級</span>
          <div className="range-group">
            <input
              id={`input-${idPrefix}-font-size`}
              type="range"
              min={8}
              max={36}
              step={0.5}
              value={label.fontSize}
              onChange={(e) =>
                onPatch({ fontSize: parseFloat(e.target.value) }, false)
              }
            />
            <span className="mono-val">{label.fontSize.toFixed(1)}</span>
          </div>
        </div>
      )}

      {label.haloEnabled && (
        <div className="field-row">
          <span className="field-label">外描邊寬度</span>
          <div className="range-group">
            <input
              type="range"
              min={1.5}
              max={6}
              step={0.5}
              value={label.haloWidth}
              onChange={(e) =>
                onPatch({ haloWidth: parseFloat(e.target.value) }, false)
              }
            />
            <span className="mono-val">{label.haloWidth.toFixed(1)}</span>
          </div>
        </div>
      )}
    </div>
  );
};

const CROSSING_STYLE_OPTIONS: {
  value: CrossingVisualStyle;
  label: string;
}[] = [
  { value: 'gap', label: '斷開縫隙' },
  { value: 'wings', label: '高架橋翼線' },
  { value: 'flat', label: '平交融合' },
];

const CORNER_SNAP_OPTIONS: { value: MapCornerSlot; label: string }[] = [
  { value: 'TL', label: '↖ 左上' },
  { value: 'TR', label: '↗ 右上' },
  { value: 'BL', label: '↙ 左下' },
  { value: 'BR', label: '↘ 右下' },
];

const LEGEND_LAYOUT_OPTIONS: { value: LegendLayoutMode; label: string }[] = [
  { value: '1-col', label: '單欄' },
  { value: '2-col', label: '雙欄' },
  { value: '3-col', label: '三欄' },
  { value: 'horizontal', label: '橫排' },
];

const LEGEND_LINE_WIDTH_OPTIONS: {
  value: LegendLineWidthMode;
  label: string;
}[] = [
  { value: 'uniform', label: '等寬線條' },
  { value: 'proportional', label: '真實線寬比例' },
];

const WIDGET_CARD_STYLE_OPTIONS: {
  value: MapWidgetCardStyle;
  label: string;
}[] = [
  { value: 'card', label: '白底卡片' },
  { value: 'minimal', label: '極簡無框' },
  { value: 'accent', label: '強調色標' },
];

const NORTH_ARROW_STYLE_OPTIONS: {
  value: NorthArrowStyle;
  label: string;
}[] = [
  { value: 'classic', label: '經典雙色' },
  { value: 'minimal', label: '現代極簡' },
  { value: 'compass', label: '羅盤玫瑰' },
];

const WIDGET_DISPLAY_NAMES: Record<MapWidgetKey, string> = {
  legend: '自動圖例',
  titleBlock: '線網標題框',
  northArrow: '指北針',
};

/** 共用世界座標版面元件編輯面板（於「底圖與圖例」分頁及畫布選取卡片共用） */
const WidgetPropertyControls: React.FC<{
  widgetKey: MapWidgetKey;
  mapWidgets: MapWidgetsConfig;
  projectName: string;
  onSnapCorner: (corner: MapCornerSlot) => void;
  onUpdateLegend: (
    patch: Partial<LegendWidgetConfig>,
    recordHistory?: boolean
  ) => void;
  onUpdateTitle: (
    patch: Partial<TitleBlockConfig>,
    recordHistory?: boolean
  ) => void;
  onUpdateNorth: (
    patch: Partial<NorthArrowConfig>,
    recordHistory?: boolean
  ) => void;
}> = ({
  widgetKey,
  mapWidgets,
  projectName,
  onSnapCorner,
  onUpdateLegend,
  onUpdateTitle,
  onUpdateNorth,
}) => {
  const pos = mapWidgets[widgetKey];

  return (
    <div className="label-subpanel">
      {/* 四角一鍵貼齊列 */}
      <div className="stacked-field">
        <div className="field-row">
          <span className="field-label">一鍵貼齊目前線網四角</span>
          <span className="mono-val">
            ({pos.x.toFixed(1)}, {pos.y.toFixed(1)})
          </span>
        </div>
        <div className="corner-snap-bar">
          {CORNER_SNAP_OPTIONS.map((opt) => (
            <button
              key={`snap-${widgetKey}-${opt.value}`}
              id={`btn-snap-${widgetKey}-${opt.value}`}
              type="button"
              className="corner-snap-btn"
              title={`將「${WIDGET_DISPLAY_NAMES[widgetKey]}」自動對齊線網${opt.label.slice(2)}角並開啟顯示`}
              onClick={() => onSnapCorner(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {widgetKey === 'legend' && (() => {
        const lg = mapWidgets.legend;
        return (
          <>
            <label className="stacked-field">
              <span>圖例主標題</span>
              <input
                id="input-legend-title"
                type="text"
                className="text-input"
                value={lg.title}
                onChange={(e) => onUpdateLegend({ title: e.target.value }, false)}
              />
            </label>

            <label className="stacked-field">
              <span>圖例副標題（英文／外語）</span>
              <input
                id="input-legend-subtitle"
                type="text"
                className="text-input"
                placeholder="LINE LEGEND"
                value={lg.subTitle}
                onChange={(e) =>
                  onUpdateLegend({ subTitle: e.target.value }, false)
                }
              />
            </label>

            <div className="stacked-field">
              <span>欄數與排版模式</span>
              <div className="chip-row">
                {LEGEND_LAYOUT_OPTIONS.map((opt) => (
                  <button
                    key={`lg-lay-${opt.value}`}
                    type="button"
                    className={`mini-chip ${
                      lg.layout === opt.value ? 'is-active' : ''
                    }`}
                    onClick={() => onUpdateLegend({ layout: opt.value }, true)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="stacked-field">
              <span>路線線條寬度呈現</span>
              <div className="chip-row">
                {LEGEND_LINE_WIDTH_OPTIONS.map((opt) => (
                  <button
                    key={`lg-lw-${opt.value}`}
                    type="button"
                    className={`mini-chip ${
                      lg.lineWidthMode === opt.value ? 'is-active' : ''
                    }`}
                    onClick={() =>
                      onUpdateLegend({ lineWidthMode: opt.value }, true)
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="stacked-field">
              <span>卡片外觀風格</span>
              <div className="chip-row">
                {WIDGET_CARD_STYLE_OPTIONS.map((opt) => (
                  <button
                    key={`lg-cs-${opt.value}`}
                    type="button"
                    className={`mini-chip ${
                      lg.cardStyle === opt.value ? 'is-active' : ''
                    }`}
                    onClick={() =>
                      onUpdateLegend({ cardStyle: opt.value }, true)
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="compact-toggle-grid">
              <button
                type="button"
                className={`mini-chip ${lg.onlyUsedLines ? 'is-active' : ''}`}
                title="只顯示畫布上已有繪製線段的可見路線"
                onClick={() =>
                  onUpdateLegend({ onlyUsedLines: !lg.onlyUsedLines }, true)
                }
              >
                僅已繪製線：{lg.onlyUsedLines ? '開' : '關'}
              </button>
              <button
                type="button"
                className={`mini-chip ${lg.showSubNames ? 'is-active' : ''}`}
                onClick={() =>
                  onUpdateLegend({ showSubNames: !lg.showSubNames }, true)
                }
              >
                雙語副名：{lg.showSubNames ? '開' : '關'}
              </button>
              <button
                type="button"
                className={`mini-chip ${lg.showLineCodes ? 'is-active' : ''}`}
                onClick={() =>
                  onUpdateLegend({ showLineCodes: !lg.showLineCodes }, true)
                }
              >
                路線徽章：{lg.showLineCodes ? '開' : '關'}
              </button>
              <button
                type="button"
                className={`mini-chip ${lg.showSymbolKey ? 'is-active' : ''}`}
                onClick={() =>
                  onUpdateLegend({ showSymbolKey: !lg.showSymbolKey }, true)
                }
              >
                符號說明：{lg.showSymbolKey ? '開' : '關'}
              </button>
            </div>

            <div className="field-row">
              <span className="field-label">整體縮放</span>
              <div className="range-group">
                <input
                  type="range"
                  min={0.75}
                  max={1.5}
                  step={0.05}
                  value={lg.scale}
                  onChange={(e) =>
                    onUpdateLegend({ scale: parseFloat(e.target.value) }, false)
                  }
                />
                <span className="mono-val">{Math.round(lg.scale * 100)}%</span>
              </div>
            </div>
          </>
        );
      })()}

      {widgetKey === 'titleBlock' && (() => {
        const tb = mapWidgets.titleBlock;
        return (
          <>
            <label className="stacked-field">
              <div className="field-row">
                <span>主標題</span>
                <button
                  type="button"
                  className="link-reset-btn"
                  onClick={() =>
                    onUpdateTitle({ title: projectName || '軌道交通路網圖' }, true)
                  }
                >
                  同步專案名稱
                </button>
              </div>
              <input
                id="input-titleblock-title"
                type="text"
                className="text-input"
                value={tb.title}
                onChange={(e) => onUpdateTitle({ title: e.target.value }, false)}
              />
            </label>

            <label className="stacked-field">
              <span>副標題（英文／外語）</span>
              <input
                id="input-titleblock-subtitle"
                type="text"
                className="text-input"
                placeholder="Transit Network Map"
                value={tb.subtitle}
                onChange={(e) =>
                  onUpdateTitle({ subtitle: e.target.value }, false)
                }
              />
            </label>

            <label className="stacked-field">
              <span>版本／日期說明（選填）</span>
              <input
                id="input-titleblock-meta"
                type="text"
                className="text-input"
                placeholder="例如 2026 Edition · RailPainter"
                value={tb.metaNote}
                onChange={(e) =>
                  onUpdateTitle({ metaNote: e.target.value }, false)
                }
              />
            </label>

            <div className="stacked-field">
              <span>卡片外觀風格</span>
              <div className="chip-row">
                {WIDGET_CARD_STYLE_OPTIONS.map((opt) => (
                  <button
                    key={`tb-cs-${opt.value}`}
                    type="button"
                    className={`mini-chip ${
                      tb.cardStyle === opt.value ? 'is-active' : ''
                    }`}
                    onClick={() =>
                      onUpdateTitle({ cardStyle: opt.value }, true)
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="field-row">
              <span className="field-label">強調色條／底色</span>
              <span className="color-input-btn">
                <input
                  type="color"
                  value={tb.accentColor}
                  onChange={(e) =>
                    onUpdateTitle({ accentColor: e.target.value }, false)
                  }
                />
                <span>{tb.accentColor.toUpperCase()}</span>
              </span>
            </label>

            <div className="field-row">
              <span className="field-label">整體縮放</span>
              <div className="range-group">
                <input
                  type="range"
                  min={0.75}
                  max={1.6}
                  step={0.05}
                  value={tb.scale}
                  onChange={(e) =>
                    onUpdateTitle({ scale: parseFloat(e.target.value) }, false)
                  }
                />
                <span className="mono-val">{Math.round(tb.scale * 100)}%</span>
              </div>
            </div>
          </>
        );
      })()}

      {widgetKey === 'northArrow' && (() => {
        const na = mapWidgets.northArrow;
        return (
          <>
            <div className="stacked-field">
              <span>指北針樣式</span>
              <div className="chip-row">
                {NORTH_ARROW_STYLE_OPTIONS.map((opt) => (
                  <button
                    key={`na-st-${opt.value}`}
                    type="button"
                    className={`mini-chip ${
                      na.style === opt.value ? 'is-active' : ''
                    }`}
                    onClick={() => onUpdateNorth({ style: opt.value }, true)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="field-row">
              <span className="field-label">指北角度（°）</span>
              <div className="range-group">
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={5}
                  value={na.rotation}
                  onChange={(e) =>
                    onUpdateNorth(
                      { rotation: parseInt(e.target.value, 10) },
                      false
                    )
                  }
                />
                <span className="mono-val">{na.rotation}°</span>
              </div>
            </div>

            <div className="chip-row">
              {[0, -45, 45, 90].map((deg) => (
                <button
                  key={`na-deg-${deg}`}
                  type="button"
                  className={`mini-chip ${na.rotation === deg ? 'is-active' : ''}`}
                  onClick={() => onUpdateNorth({ rotation: deg }, true)}
                >
                  {deg === 0 ? '0° 正北' : `${deg > 0 ? '+' : ''}${deg}°`}
                </button>
              ))}
            </div>

            <div className="field-row">
              <span className="field-label">顯示底盤卡片</span>
              <button
                type="button"
                role="switch"
                aria-checked={na.showCard}
                className={`toggle-switch ${na.showCard ? 'is-on' : ''}`}
                onClick={() =>
                  onUpdateNorth({ showCard: !na.showCard }, true)
                }
              />
            </div>

            <div className="field-row">
              <span className="field-label">整體縮放</span>
              <div className="range-group">
                <input
                  type="range"
                  min={0.7}
                  max={1.6}
                  step={0.05}
                  value={na.scale}
                  onChange={(e) =>
                    onUpdateNorth({ scale: parseFloat(e.target.value) }, false)
                  }
                />
                <span className="mono-val">{Math.round(na.scale * 100)}%</span>
              </div>
            </div>
          </>
        );
      })()}

      <div className="micro-tip">
        選取模式 (V) 下可直接於畫布自由拖曳此元件並自動吸附網格，或按 Delete 隱藏（支援 Ctrl+Z 復原）。
      </div>
    </div>
  );
};

const COMPOSITE_ALIGN_OPTIONS: {
  value: CompositeAlignmentMode;
  label: string;
}[] = [
  { value: 'center', label: '置中' },
  { value: 'left-edge', label: '靠左緣' },
  { value: 'right-edge', label: '靠右緣' },
  { value: 'lane', label: '鎖定軌心' },
];

interface CompositeTuningViewProps {
  lines: Record<string, RailLine>;
  displayLines: RailLine[];
  paths: Record<string, RailPath>;
  compositeTemplates: Record<string, CompositeTemplate>;
  editingPathId: string | null;
  activeTemplateId: string | null;
  drawingTemplateId: string | null;
  onClose: () => void;
  onFocusTemplate: (templateId: string | null) => void;
  onCreateTemplate: (initialLineId?: string) => void;
  onUpdateTemplate: (
    templateId: string,
    patch: Partial<Omit<CompositeTemplate, 'id'>>,
    recordHistory?: boolean
  ) => void;
  onDeleteTemplate: (templateId: string) => void;
  onStartDrawTemplate: (templateId: string) => void;
  onStopDrawTemplate: () => void;
  onApplyTemplateToPath: (pathId: string, templateId: string) => void;
  onUpdatePathSpec: (
    pathId: string,
    updater: (spec: CompositeSpec) => CompositeSpec,
    recordHistory?: boolean
  ) => void;
  onUpgradeSinglePath: (pathId: string, secondLineId: string) => void;
  onRelinkPathToTemplate: (pathId: string, templateId?: string) => void;
  onSavePathAsTemplate: (pathId: string, name?: string) => void;
  onTogglePathReversed: (pathId: string) => void;
  onSetPathAlignmentOverride: (
    pathId: string,
    override: CompositeAlignmentOverride | null,
    recordHistory?: boolean
  ) => void;
  onSmartAlignPath: (pathId: string) => boolean;
  onRevertPathToSingle: (pathId: string, keepLineId?: string) => void;
}

const CompositeTuningView: React.FC<CompositeTuningViewProps> = ({
  lines,
  displayLines,
  paths,
  compositeTemplates,
  editingPathId,
  activeTemplateId,
  drawingTemplateId,
  onClose,
  onFocusTemplate,
  onCreateTemplate,
  onUpdateTemplate,
  onDeleteTemplate,
  onStartDrawTemplate,
  onStopDrawTemplate,
  onApplyTemplateToPath,
  onUpdatePathSpec,
  onUpgradeSinglePath,
  onRelinkPathToTemplate,
  onSavePathAsTemplate,
  onTogglePathReversed,
  onSetPathAlignmentOverride,
  onSmartAlignPath,
  onRevertPathToSingle,
}) => {
  const [subTab, setSubTab] = useState<'path' | 'templates'>(
    editingPathId ? 'path' : 'templates'
  );
  const [smartAlignFeedback, setSmartAlignFeedback] = useState<string | null>(
    null
  );

  useEffect(() => {
    setSubTab(editingPathId ? 'path' : 'templates');
    setSmartAlignFeedback(null);
  }, [editingPathId]);

  const editingPath = editingPathId ? paths[editingPathId] ?? null : null;
  const effectiveTab: 'path' | 'templates' = editingPath ? subTab : 'templates';

  const templateList = Object.values(compositeTemplates);
  const activeTemplate =
    (activeTemplateId ? compositeTemplates[activeTemplateId] : null) ??
    templateList[0] ??
    null;

  // 統計每個模板目前被幾段連動中的共線路徑使用
  const linkedCountByTemplate = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of Object.values(paths)) {
      if (p.compositeTemplateId && !p.compositeDetached) {
        counts[p.compositeTemplateId] =
          (counts[p.compositeTemplateId] ?? 0) + 1;
      }
    }
    return counts;
  }, [paths]);

  const resolvedPathSpec = editingPath
    ? resolvePathCompositeSpec(editingPath, compositeTemplates, lines)
    : null;
  const resolvedActiveTpl = activeTemplate
    ? resolveCompositeSpecMetrics(activeTemplate, lines)
    : null;

  const renderRibbonPreview = (
    spec: ReturnType<typeof resolveCompositeSpecMetrics>
  ) => {
    if (!spec) return null;
    const total = Math.max(0.01, spec.totalWidthGrid);
    const anchorPct = Math.max(
      0,
      Math.min(100, (-spec.minEdgeGrid / total) * 100)
    );
    const scalePxPerGrid = Math.min(72, 210 / Math.max(1.2, total));

    return (
      <div className="composite-ribbon-preview">
        <div className="composite-ribbon-track">
          <div
            className="composite-ribbon-bars"
            style={{ gap: `${Math.max(0, spec.laneGapGrid * scalePxPerGrid)}px` }}
          >
            {spec.lanes.map((lane) => (
              <div
                key={`prev-${lane.id}`}
                className="composite-ribbon-bar"
                style={{
                  width: `${Math.max(18, lane.widthGrid * scalePxPerGrid)}px`,
                  backgroundColor: lane.line.color,
                  opacity: lane.visible ? 1 : 0.35,
                }}
                title={`${lane.line.name} · ${lane.widthGrid.toFixed(2)} 格`}
              >
                {lane.line.code || lane.index + 1}
              </div>
            ))}
            <span
              className="composite-ribbon-anchor"
              style={{ left: `${anchorPct}%` }}
              title="網格中心線對齊基準（▲）"
            />
          </div>
        </div>
        <div className="composite-ribbon-meta">
          <span>左 → 右（依行進方向）</span>
          <span className="mono-val">
            總寬 {spec.totalWidthGrid.toFixed(2)} 格 · {spec.lanes.length} 軌
          </span>
        </div>
      </div>
    );
  };

  const renderLaneEditorList = (
    lanes: CompositeLane[],
    canRemoveToSingle: boolean,
    onMutateLanes: (
      updater: (prevLanes: CompositeLane[]) => CompositeLane[],
      recordHistory?: boolean
    ) => void
  ) => (
    <div className="stacked-field">
      <div className="field-row">
        <span>子軌道設定（下限 {MIN_COMPOSITE_LANE_WIDTH} 格）</span>
        <span className="mono-val">{lanes.length} 軌</span>
      </div>

      <div className="composite-lane-list">
        {lanes.map((lane, idx) => {
          const line = lines[lane.lineId];
          const canDelete = canRemoveToSingle ? lanes.length >= 2 : lanes.length > 2;
          return (
            <div key={lane.id} className="composite-lane-card">
              <div className="composite-lane-head">
                <span
                  className="composite-lane-swatch"
                  style={{ backgroundColor: line?.color ?? '#64748B' }}
                />
                <select
                  className="composite-lane-select"
                  value={lane.lineId}
                  aria-label={`第 ${idx + 1} 條子軌所屬路線`}
                  onChange={(e) => {
                    const nextLineId = e.target.value;
                    onMutateLanes(
                      (prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, lineId: nextLineId } : item
                        ),
                      true
                    );
                  }}
                >
                  {displayLines.map((optLine) => (
                    <option key={optLine.id} value={optLine.id}>
                      {optLine.code ? `[${optLine.code}] ` : ''}
                      {optLine.name}
                    </option>
                  ))}
                </select>
                <div className="line-row-actions">
                  <button
                    type="button"
                    className="row-icon-btn"
                    title="往左側移動一軌"
                    disabled={idx === 0}
                    onClick={() =>
                      onMutateLanes((prev) => {
                        if (idx <= 0) return prev;
                        const next = [...prev];
                        [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                        return next;
                      }, true)
                    }
                  >
                    <ArrowUp size={12} />
                  </button>
                  <button
                    type="button"
                    className="row-icon-btn"
                    title="往右側移動一軌"
                    disabled={idx === lanes.length - 1}
                    onClick={() =>
                      onMutateLanes((prev) => {
                        if (idx >= prev.length - 1) return prev;
                        const next = [...prev];
                        [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                        return next;
                      }, true)
                    }
                  >
                    <ArrowDown size={12} />
                  </button>
                  <button
                    type="button"
                    className="row-icon-btn is-danger"
                    title={
                      lanes.length === 2 && canRemoveToSingle
                        ? '移除此軌並退回單線'
                        : '移除此子軌'
                    }
                    disabled={!canDelete}
                    onClick={() =>
                      onMutateLanes(
                        (prev) => prev.filter((_, i) => i !== idx),
                        true
                      )
                    }
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>

              {/* 寬度滑桿（0.40 ~ 1.50 格，下限保護圓點膠囊車站） */}
              <div className="field-row">
                <span className="field-label">所占寬度</span>
                <div className="range-group">
                  <input
                    type="range"
                    min={MIN_COMPOSITE_LANE_WIDTH}
                    max={MAX_COMPOSITE_LANE_WIDTH}
                    step={0.05}
                    value={lane.width}
                    onChange={(e) => {
                      const nextW = parseFloat(e.target.value);
                      onMutateLanes(
                        (prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, width: nextW } : item
                          ),
                        false
                      );
                    }}
                  />
                  <span className="mono-val">{lane.width.toFixed(2)} 格</span>
                </div>
              </div>

              <div className="chip-row">
                {COMPOSITE_LANE_WIDTH_PRESETS.map((presetW) => (
                  <button
                    key={`${lane.id}-w-${presetW}`}
                    type="button"
                    className={`mini-chip ${
                      Math.abs(lane.width - presetW) < 0.01 ? 'is-active' : ''
                    }`}
                    onClick={() =>
                      onMutateLanes(
                        (prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, width: presetW } : item
                          ),
                        true
                      )
                    }
                  >
                    {presetW}
                  </button>
                ))}
              </div>

              {/* 單軌線型覆寫 */}
              <div className="chip-row">
                <button
                  type="button"
                  className={`mini-chip ${!lane.styleOverride ? 'is-active' : ''}`}
                  onClick={() =>
                    onMutateLanes(
                      (prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, styleOverride: undefined }
                            : item
                        ),
                      true
                    )
                  }
                >
                  跟隨原線
                </button>
                {STYLE_OPTIONS.map((opt) => (
                  <button
                    key={`${lane.id}-st-${opt.value}`}
                    type="button"
                    className={`mini-chip ${
                      lane.styleOverride === opt.value ? 'is-active' : ''
                    }`}
                    onClick={() =>
                      onMutateLanes(
                        (prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, styleOverride: opt.value }
                              : item
                          ),
                        true
                      )
                    }
                  >
                    {STYLE_LABELS[opt.value]}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* 快速新增子軌道（支援加入不同線或同線自組合） */}
      <div className="stacked-field">
        <span className="field-label">＋ 加入子軌道（可選同線自組合）</span>
        <div className="chip-row">
          {displayLines.map((line) => (
            <button
              key={`add-lane-${line.id}`}
              type="button"
              className="composite-line-chip"
              onClick={() =>
                onMutateLanes(
                  (prev) => [
                    ...prev,
                    createCompositeLane(
                      line.id,
                      Math.max(MIN_COMPOSITE_LANE_WIDTH, Math.min(line.width, 0.5))
                    ),
                  ],
                  true
                )
              }
            >
              <span
                className="composite-line-dot"
                style={{ backgroundColor: line.color }}
              />
              <span>{line.code || line.name}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  const renderAlignmentControls = (
    alignment: CompositeAlignmentMode,
    alignmentLaneIndex: number,
    lateralOffset: number,
    laneCount: number,
    lanesForLabel: { id: string; line: RailLine }[],
    onChangeAlign: (
      next: CompositeAlignmentOverride,
      recordHistory: boolean
    ) => void
  ) => (
    <div className="stacked-field">
      <span>橫向對齊基準（解決共三線縮共兩線位移）</span>
      <div className="chip-row">
        {COMPOSITE_ALIGN_OPTIONS.map((opt) => (
          <button
            key={`align-${opt.value}`}
            type="button"
            className={`mini-chip ${alignment === opt.value ? 'is-active' : ''}`}
            onClick={() =>
              onChangeAlign(
                {
                  alignment: opt.value,
                  alignmentLaneIndex:
                    opt.value === 'lane'
                      ? Math.min(alignmentLaneIndex, Math.max(0, laneCount - 1))
                      : undefined,
                  lateralOffset,
                },
                true
              )
            }
          >
            {opt.label}
          </button>
        ))}
      </div>

      {alignment === 'lane' && (
        <div className="chip-row">
          {lanesForLabel.map((item, idx) => (
            <button
              key={`align-lane-${item.id}`}
              type="button"
              className={`mini-chip ${alignmentLaneIndex === idx ? 'is-active' : ''}`}
              onClick={() =>
                onChangeAlign(
                  {
                    alignment: 'lane',
                    alignmentLaneIndex: idx,
                    lateralOffset,
                  },
                  true
                )
              }
            >
              鎖第 {idx + 1} 軌 ({item.line.code || item.line.name})
            </button>
          ))}
        </div>
      )}

      <div className="field-row">
        <span className="field-label">橫向微調偏移</span>
        <div className="range-group">
          <input
            type="range"
            min={-1.5}
            max={1.5}
            step={0.05}
            value={lateralOffset}
            onChange={(e) =>
              onChangeAlign(
                {
                  alignment,
                  alignmentLaneIndex:
                    alignment === 'lane' ? alignmentLaneIndex : undefined,
                  lateralOffset: parseFloat(e.target.value),
                },
                false
              )
            }
          />
          <span className="mono-val">
            {lateralOffset > 0 ? `+${lateralOffset.toFixed(2)}` : lateralOffset.toFixed(2)}
          </span>
          {Math.abs(lateralOffset) > 0.005 && (
            <button
              type="button"
              className="link-reset-btn"
              onClick={() =>
                onChangeAlign(
                  {
                    alignment,
                    alignmentLaneIndex:
                      alignment === 'lane' ? alignmentLaneIndex : undefined,
                    lateralOffset: 0,
                  },
                  true
                )
              }
            >
              歸零
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <aside className="inspector" aria-label="共線調適專屬子頁">
      {/* 專屬子頁頂部導覽列（附 ← 返回，絕不遮擋中央畫布） */}
      <div className="composite-subview-header">
        <button
          id="btn-composite-back"
          type="button"
          className="composite-back-btn"
          onClick={onClose}
        >
          <ArrowLeft size={14} />
          <span>返回</span>
        </button>
        <span className="composite-subview-title">
          <Layers size={14} />
          <span>共線調適</span>
        </span>
      </div>

      {/* 若同時有正在調適的路徑，提供「此段路徑」與「共線模板庫」雙視角快切 */}
      {editingPath && (
        <div className="composite-mode-tabs">
          <button
            id="tab-composite-path"
            type="button"
            className={`composite-mode-tab ${effectiveTab === 'path' ? 'is-active' : ''}`}
            onClick={() => setSubTab('path')}
          >
            此段路徑調適
          </button>
          <button
            id="tab-composite-templates"
            type="button"
            className={`composite-mode-tab ${
              effectiveTab === 'templates' ? 'is-active' : ''
            }`}
            onClick={() => setSubTab('templates')}
          >
            共線模板（{templateList.length}）
          </button>
        </div>
      )}

      <div className="inspector-scroll">
        {effectiveTab === 'path' && editingPath ? (
          <>
            {!resolvedPathSpec ? (
              /* A1. 單線路徑準備升級為共線 */
              <section className="panel-section">
                <div className="panel-heading">
                  <span>將此段升級為組合共線</span>
                </div>
                <div className="composite-status-banner">
                  <div className="composite-status-top">
                    <span className="composite-status-pill">
                      目前單線：{lines[editingPath.lineId]?.name ?? '路線'}
                    </span>
                    <span className="mono-val">
                      {editingPath.points.length} 頂點
                    </span>
                  </div>
                  <div className="composite-status-desc">
                    選擇第二條路線（或選同一條線自組合），或直接套用既有共線模板，立即將本段轉為精準同心並排共線。
                  </div>
                </div>

                <div className="stacked-field">
                  <span>加入共線夥伴路線（點一下立即組合）</span>
                  <div className="chip-row">
                    {displayLines.map((line) => (
                      <button
                        key={`upgrade-${line.id}`}
                        type="button"
                        className="composite-line-chip"
                        onClick={() =>
                          onUpgradeSinglePath(editingPath.id, line.id)
                        }
                      >
                        <span
                          className="composite-line-dot"
                          style={{ backgroundColor: line.color }}
                        />
                        <span>
                          {line.name}
                          {line.id === editingPath.lineId ? '（同線自組）' : ''}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {templateList.length > 0 && (
                  <div className="stacked-field">
                    <span>或直接套用現有共線模板（連動更新）</span>
                    <div className="composite-tpl-list">
                      {templateList.map((tpl) => {
                        const metrics = resolveCompositeSpecMetrics(tpl, lines);
                        return (
                          <div key={`apply-${tpl.id}`} className="composite-tpl-card">
                            <div className="composite-tpl-top">
                              <div className="composite-tpl-swatches">
                                {tpl.lanes.map((l) => (
                                  <span
                                    key={l.id}
                                    className="composite-tpl-swatch-seg"
                                    style={{
                                      backgroundColor:
                                        lines[l.lineId]?.color ?? '#64748B',
                                      width: `${Math.max(7, l.width * 14)}px`,
                                    }}
                                  />
                                ))}
                              </div>
                              <div className="composite-tpl-info">
                                <span className="composite-tpl-name">{tpl.name}</span>
                                <span className="composite-tpl-meta">
                                  {tpl.lanes.length} 軌 · 總寬{' '}
                                  {(metrics?.totalWidthGrid ?? 0).toFixed(2)} 格
                                </span>
                              </div>
                              <button
                                type="button"
                                className="mini-action-btn is-primary"
                                onClick={() =>
                                  onApplyTemplateToPath(editingPath.id, tpl.id)
                                }
                              >
                                套用
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>
            ) : (
              /* A2. 已經是共線路徑：顯示連動／脫鉤狀態、斷面預覽、子軌與對齊調適 */
              <>
                <section className="panel-section">
                  <div
                    className={`composite-status-banner ${
                      resolvedPathSpec.isLinkedToTemplate ? '' : 'is-detached'
                    }`}
                  >
                    <div className="composite-status-top">
                      <span className="composite-status-pill">
                        {resolvedPathSpec.isLinkedToTemplate ? (
                          <>
                            <Link2 size={12} />
                            <span>連動模板：{resolvedPathSpec.templateName}</span>
                          </>
                        ) : (
                          <>
                            <Link2Off size={12} />
                            <span>本段獨立共線（已脫鉤）</span>
                          </>
                        )}
                      </span>
                    </div>
                    <div className="composite-status-desc">
                      {resolvedPathSpec.isLinkedToTemplate
                        ? '左右反轉與橫向對齊可獨立微調不脫鉤；修改下方軌道組成或寬度時將自動轉為本段獨立設定。'
                        : '本段已獨立調整，不受模板變動影響；可隨時恢復連動或存成新的共用模板。'}
                    </div>
                    <div className="composite-status-actions">
                      {resolvedPathSpec.isLinkedToTemplate &&
                        resolvedPathSpec.templateId && (
                          <button
                            type="button"
                            className="mini-action-btn is-primary"
                            onClick={() => {
                              onFocusTemplate(resolvedPathSpec.templateId);
                              setSubTab('templates');
                            }}
                          >
                            編輯模板（全圖同步）
                          </button>
                        )}
                      {!resolvedPathSpec.isLinkedToTemplate &&
                        editingPath.compositeTemplateId &&
                        compositeTemplates[editingPath.compositeTemplateId] && (
                          <button
                            type="button"
                            className="mini-action-btn is-primary"
                            onClick={() =>
                              onRelinkPathToTemplate(editingPath.id)
                            }
                          >
                            <RotateCcw size={11} />
                            <span>恢復連動模板</span>
                          </button>
                        )}
                      {!resolvedPathSpec.isLinkedToTemplate && (
                        <button
                          type="button"
                          className="mini-action-btn"
                          onClick={() => onSavePathAsTemplate(editingPath.id)}
                        >
                          <Plus size={11} />
                          <span>存為模板</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="mini-action-btn"
                        onClick={() => onRevertPathToSingle(editingPath.id)}
                      >
                        退回單線
                      </button>
                    </div>
                  </div>

                  {renderRibbonPreview(resolvedPathSpec)}

                  {renderLaneEditorList(
                    resolvedPathSpec.lanes.map((l) => ({
                      id: l.id,
                      lineId: l.lineId,
                      width: l.widthGrid,
                      styleOverride: l.styleOverride,
                    })),
                    true,
                    (updater, recordHistory = true) =>
                      onUpdatePathSpec(
                        editingPath.id,
                        (prevSpec) => ({
                          ...prevSpec,
                          lanes: updater(prevSpec.lanes),
                        }),
                        recordHistory
                      )
                  )}
                </section>

                <section className="panel-section">
                  <div className="panel-heading">
                    <span>排列方向、軌間細縫與對齊</span>
                  </div>

                  <div className="chip-row">
                    <button
                      id="btn-composite-flip-path"
                      type="button"
                      className="mini-action-btn"
                      onClick={() => onTogglePathReversed(editingPath.id)}
                    >
                      <ArrowLeftRight size={12} />
                      <span>左右反轉排列</span>
                    </button>
                    <button
                      id="btn-composite-smart-align"
                      type="button"
                      className="mini-action-btn is-primary"
                      onClick={() => {
                        const ok = onSmartAlignPath(editingPath.id);
                        setSmartAlignFeedback(
                          ok
                            ? '已自動對齊相鄰端點之共同軌道！'
                            : '端點未偵測到可承接的相鄰共線或共軸單線'
                        );
                      }}
                    >
                      <Wand2 size={12} />
                      <span>智慧貼齊相鄰端點</span>
                    </button>
                  </div>
                  {smartAlignFeedback && (
                    <div className="composite-feedback-note">
                      {smartAlignFeedback}
                    </div>
                  )}

                  <div className="field-row">
                    <span className="field-label">軌間細縫（同線推薦 0.06）</span>
                    <div className="range-group">
                      <input
                        type="range"
                        min={0}
                        max={MAX_COMPOSITE_LANE_GAP}
                        step={0.01}
                        value={resolvedPathSpec.laneGapGrid}
                        onChange={(e) => {
                          const nextGap = parseFloat(e.target.value);
                          onUpdatePathSpec(
                            editingPath.id,
                            (prevSpec) => ({ ...prevSpec, laneGap: nextGap }),
                            false
                          );
                        }}
                      />
                      <span className="mono-val">
                        {resolvedPathSpec.laneGapGrid.toFixed(2)} 格
                      </span>
                    </div>
                  </div>

                  {renderAlignmentControls(
                    resolvedPathSpec.alignment,
                    resolvedPathSpec.alignmentLaneIndex,
                    resolvedPathSpec.lateralOffsetGrid,
                    resolvedPathSpec.lanes.length,
                    resolvedPathSpec.lanes,
                    (nextAlign, recordHistory) =>
                      onSetPathAlignmentOverride(
                        editingPath.id,
                        nextAlign,
                        recordHistory
                      )
                  )}
                </section>
              </>
            )}
          </>
        ) : (
          /* B. 共線模板庫與模板編輯器（僅存於調適頁，不進主路線清單與自動圖例） */
          <>
            <section className="panel-section">
              <div className="panel-heading">
                <span>共線模板庫（不進自動圖例）</span>
                <button
                  id="btn-create-composite-template"
                  type="button"
                  className="mini-action-btn is-primary"
                  onClick={() => onCreateTemplate()}
                >
                  <Plus size={12} />
                  <span>新增模板</span>
                </button>
              </div>

              {templateList.length === 0 ? (
                <div className="micro-tip">
                  尚未建立任何共線模板。可點擊上方「新增模板」，或於主路線清單點擊任一路線旁的共線圖示快速建立。
                </div>
              ) : (
                <div className="composite-tpl-list">
                  {templateList.map((tpl) => {
                    const isSelected = activeTemplate?.id === tpl.id;
                    const isDrawing = drawingTemplateId === tpl.id;
                    const metrics = resolveCompositeSpecMetrics(tpl, lines);
                    const linkedCount = linkedCountByTemplate[tpl.id] ?? 0;

                    return (
                      <div
                        key={tpl.id}
                        className={`composite-tpl-card ${
                          isSelected ? 'is-selected' : ''
                        } ${isDrawing ? 'is-drawing' : ''}`}
                      >
                        <div
                          className="composite-tpl-top"
                          onClick={() => onFocusTemplate(tpl.id)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onFocusTemplate(tpl.id);
                            }
                          }}
                        >
                          <div className="composite-tpl-swatches">
                            {tpl.lanes.map((l) => (
                              <span
                                key={l.id}
                                className="composite-tpl-swatch-seg"
                                style={{
                                  backgroundColor:
                                    lines[l.lineId]?.color ?? '#64748B',
                                  width: `${Math.max(7, l.width * 14)}px`,
                                }}
                              />
                            ))}
                          </div>
                          <div className="composite-tpl-info">
                            <span className="composite-tpl-name">{tpl.name}</span>
                            <span className="composite-tpl-meta">
                              {tpl.lanes.length} 軌 ·{' '}
                              {(metrics?.totalWidthGrid ?? 0).toFixed(2)} 格
                              {linkedCount > 0 ? ` · 連動 ${linkedCount} 段` : ''}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="row-icon-btn is-danger"
                            title="刪除此模板（已繪製路徑會自動轉為獨立共線，不會消失）"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteTemplate(tpl.id);
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>

                        <div className="composite-tpl-actions">
                          <button
                            type="button"
                            className={`mini-action-btn ${
                              isDrawing ? 'is-primary' : ''
                            }`}
                            onClick={() =>
                              isDrawing
                                ? onStopDrawTemplate()
                                : onStartDrawTemplate(tpl.id)
                            }
                          >
                            <Spline size={12} />
                            <span>
                              {isDrawing ? '拉線中（點擊退回單線）' : '用此模板拉線'}
                            </span>
                          </button>
                          {editingPath && (
                            <button
                              type="button"
                              className="mini-action-btn"
                              onClick={() => {
                                onApplyTemplateToPath(editingPath.id, tpl.id);
                                setSubTab('path');
                              }}
                            >
                              套用至本段
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {activeTemplate && resolvedActiveTpl && (
              <section className="panel-section">
                <div className="panel-heading">
                  <span>編輯共線模板</span>
                  <span className="mono-val">
                    連動 {linkedCountByTemplate[activeTemplate.id] ?? 0} 段
                  </span>
                </div>

                <label className="stacked-field">
                  <span>模板名稱（僅供調適頁辨識，不顯示於圖例）</span>
                  <input
                    id="input-composite-template-name"
                    type="text"
                    className="text-input"
                    value={activeTemplate.name}
                    onChange={(e) =>
                      onUpdateTemplate(
                        activeTemplate.id,
                        { name: e.target.value },
                        false
                      )
                    }
                  />
                </label>

                <button
                  id="btn-draw-active-composite-template"
                  type="button"
                  className={`composite-entry-btn ${
                    drawingTemplateId === activeTemplate.id ? '' : 'is-solid'
                  }`}
                  onClick={() =>
                    drawingTemplateId === activeTemplate.id
                      ? onStopDrawTemplate()
                      : onStartDrawTemplate(activeTemplate.id)
                  }
                >
                  <Spline size={14} />
                  <span>
                    {drawingTemplateId === activeTemplate.id
                      ? '正在使用此模板拉線（點擊退回單線）'
                      : '使用此共線模板拉線 (L)'}
                  </span>
                </button>

                {renderRibbonPreview(resolvedActiveTpl)}

                {renderLaneEditorList(
                  activeTemplate.lanes,
                  false,
                  (updater, recordHistory = true) =>
                    onUpdateTemplate(
                      activeTemplate.id,
                      { lanes: updater(activeTemplate.lanes) },
                      recordHistory
                    )
                )}

                <div className="field-row">
                  <span className="field-label">軌間細縫（同線推薦 0.06）</span>
                  <div className="range-group">
                    <input
                      type="range"
                      min={0}
                      max={MAX_COMPOSITE_LANE_GAP}
                      step={0.01}
                      value={activeTemplate.laneGap}
                      onChange={(e) =>
                        onUpdateTemplate(
                          activeTemplate.id,
                          { laneGap: parseFloat(e.target.value) },
                          false
                        )
                      }
                    />
                    <span className="mono-val">
                      {activeTemplate.laneGap.toFixed(2)} 格
                    </span>
                  </div>
                </div>

                {renderAlignmentControls(
                  resolvedActiveTpl.alignment,
                  resolvedActiveTpl.alignmentLaneIndex,
                  resolvedActiveTpl.lateralOffsetGrid,
                  resolvedActiveTpl.lanes.length,
                  resolvedActiveTpl.lanes,
                  (nextAlign, recordHistory) =>
                    onUpdateTemplate(
                      activeTemplate.id,
                      {
                        alignment: nextAlign.alignment,
                        alignmentLaneIndex: nextAlign.alignmentLaneIndex,
                        lateralOffset: nextAlign.lateralOffset,
                      },
                      recordHistory
                    )
                )}

                <div className="micro-tip">
                  修改模板的軌道組成或寬度時，畫布上所有連動中的共線路徑皆會即時同步更新。
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </aside>
  );
};

export const InspectorPanel: React.FC = () => {
  const {
    state,
    uiTheme,
    setUiTheme,
    setTool,
    setActiveLineId,
    setSelection,
    updateSettings,
    resetAllLabelFontSizeOverrides,
    addLine,
    updateLine,
    duplicateLine,
    deleteLine,
    moveLineOrder,
    updatePath,
    setPathWidthOverride,
    setSegmentOverride,
    deletePath,
    openCompositeTuningForPath,
    openCompositeTuningForTemplate,
    closeCompositeTuning,
    createCompositeTemplate,
    updateCompositeTemplate,
    deleteCompositeTemplate,
    startDrawingWithCompositeTemplate,
    stopDrawingWithCompositeTemplate,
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
    updateStation,
    updateStationLabel,
    setStationLineCode,
    reorderStationLineCodes,
    deleteStation,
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
    updateBackdropShape,
    applyBackdropPresetToShape,
    duplicateBackdropShape,
    deleteBackdropShape,
    moveBackdropOrder,
    updateLegendWidget,
    updateTitleBlock,
    updateNorthArrow,
    toggleWidgetVisible,
    snapWidgetToCorner,
    hideWidget,
    setDefaultAnnotationPreset,
    setDefaultAnnotationLayer,
    setDefaultAnnotationRotation,
    updateTextAnnotation,
    applyAnnotationPreset,
    duplicateTextAnnotation,
    deleteTextAnnotation,
    applyThemePreset,
    clearSelection,
    loadShowcase,
    clearCanvasPaths,
  } = useEditorStore();

  const [activeTab, setActiveTab] = useState<'lines' | 'layout' | 'canvas'>('lines');
  const [swatchGroup, setSwatchGroup] = useState<'taipei' | 'tokyo' | 'rail'>('taipei');
  const [focusedWidgetKey, setFocusedWidgetKey] = useState<MapWidgetKey>('legend');

  const {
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
  } = state.project;
  // 圖層視角：zIndex 越大越靠上層，顯示於清單最上方
  const displayLines = Object.values(lines).sort((a, b) => b.zIndex - a.zIndex);
  const displayBackdrops = Object.values(backdropShapes).sort(
    (a, b) => b.zIndex - a.zIndex
  );
  const displayAnnotations = Object.values(textAnnotations).sort((a, b) => {
    if (a.layer !== b.layer) return a.layer === 'fg' ? -1 : 1;
    return a.text.localeCompare(b.text, 'zh-Hant');
  });
  const activeLine = lines[state.activeLineId] ?? displayLines[0] ?? null;

  const selectedBackdrop =
    (state.selection.backdropIds?.length ?? 0) === 1
      ? backdropShapes[state.selection.backdropIds![0]] ?? null
      : null;

  const selectedAnnotation =
    (state.selection.annotationIds?.length ?? 0) === 1
      ? textAnnotations[state.selection.annotationIds![0]] ?? null
      : null;

  const selectedWidgetKey: MapWidgetKey | null =
    state.selection.widgetKey && mapWidgets[state.selection.widgetKey]?.visible
      ? state.selection.widgetKey
      : null;

  const enabledWidgetCount =
    (mapWidgets.legend.visible ? 1 : 0) +
    (mapWidgets.titleBlock.visible ? 1 : 0) +
    (mapWidgets.northArrow.visible ? 1 : 0);

  const unlockedFontLabelCount = useMemo(() => {
    let count = 0;
    for (const st of Object.values(stations)) {
      if (st.label.ignoreGlobalFontSize) count += 1;
    }
    for (const grp of Object.values(stationGroups)) {
      if (grp.label.ignoreGlobalFontSize) count += 1;
    }
    for (const tf of Object.values(transferFrames)) {
      if (tf.label?.ignoreGlobalFontSize) count += 1;
    }
    return count;
  }, [stations, stationGroups, transferFrames]);

  const detectedCrossings = useMemo(
    () =>
      detectNonStationCrossings(
        lines,
        paths,
        stations,
        settings,
        crossingOverrides,
        compositeTemplates
      ),
    [lines, paths, stations, settings, crossingOverrides, compositeTemplates]
  );

  const selectedCrossing = useMemo(
    () =>
      state.selection.crossingKey
        ? detectedCrossings.find((c) => c.key === state.selection.crossingKey) ??
          null
        : null,
    [detectedCrossings, state.selection.crossingKey]
  );

  const customCrossingCount = useMemo(
    () => detectedCrossings.filter((c) => c.hasCustomOverride).length,
    [detectedCrossings]
  );

  const isMultiToolActive =
    state.activeTool === 'merge' || state.activeTool === 'transfer-frame';

  const selectedStation =
    !isMultiToolActive &&
    state.selection.stationIds.length === 1 &&
    state.selection.groupIds.length === 0
      ? stations[state.selection.stationIds[0]] ?? null
      : null;
  const selectedStationPassingLines = selectedStation
    ? sortStationPassingLines(
        selectedStation,
        getLinesPassingThroughPoint(
          selectedStation,
          paths,
          lines,
          0.08,
          compositeTemplates,
          selectedStation.stoppedLaneIds
        )
      )
    : [];
  const selectedStationCompositeLayout = selectedStation
    ? resolveCompositeStationLayout(
        selectedStation,
        paths,
        lines,
        compositeTemplates
      )
    : null;

  const selectedGroup =
    state.activeTool !== 'transfer-frame' &&
    state.selection.groupIds.length === 1 &&
    state.selection.stationIds.length === 0
      ? stationGroups[state.selection.groupIds[0]] ?? null
      : null;
  const selectedGroupMembers = selectedGroup
    ? getStationGroupMembers(selectedGroup, stations)
    : [];
  const selectedGroupGeometry = selectedGroup
    ? resolveStationGroupGeometry(
        selectedGroup,
        stations,
        paths,
        lines,
        compositeTemplates
      )
    : null;
  const selectedGroupIsPill = Boolean(selectedGroupGeometry?.pill);
  const selectedGroupCompositeMembers = selectedGroup
    ? selectedGroupMembers
        .map((member) => ({
          station: member,
          layout: resolveCompositeStationLayout(
            member,
            paths,
            lines,
            compositeTemplates
          ),
        }))
        .filter(
          (
            item
          ): item is {
            station: (typeof selectedGroupMembers)[number];
            layout: NonNullable<ReturnType<typeof resolveCompositeStationLayout>>;
          } => Boolean(item.layout)
        )
    : [];
  const selectedGroupMemberPassingMap = (() => {
    const map = new Map<string, RailLine[]>();
    if (!selectedGroup) return map;
    for (const member of selectedGroupMembers) {
      map.set(
        member.id,
        sortStationPassingLines(
          member,
          getLinesPassingThroughPoint(
            member,
            paths,
            lines,
            0.08,
            compositeTemplates,
            member.stoppedLaneIds
          )
        )
      );
    }
    return map;
  })();
  const selectedGroupPassingLines = (() => {
    if (!selectedGroup) return [];
    const seen = new Map<string, RailLine>();
    for (const member of selectedGroupMembers) {
      for (const l of selectedGroupMemberPassingMap.get(member.id) ?? []) {
        seen.set(l.id, l);
      }
    }
    return Array.from(seen.values()).sort((a, b) => b.zIndex - a.zIndex);
  })();
  const getGroupLineCodeInputValue = (line: RailLine): string => {
    for (const member of selectedGroupMembers) {
      const passing = selectedGroupMemberPassingMap.get(member.id) ?? [];
      if (!passing.some((l) => l.id === line.id)) continue;
      const val = getStationStoredLineCode(member, line, passing);
      if (val) return val;
    }
    return '';
  };

  const selectedTransferFrame =
    state.selection.transferFrameIds.length === 1
      ? transferFrames[state.selection.transferFrameIds[0]] ?? null
      : null;
  const selectedFrameTargets = selectedTransferFrame
    ? getTransferFrameTargetsData(
        selectedTransferFrame,
        stations,
        stationGroups,
        paths,
        lines,
        compositeTemplates
      )
    : [];

  // 轉乘框工具 (T) 候選對象 ID（合併站群優先）
  const transferCandidateIds = [
    ...state.selection.groupIds,
    ...state.selection.stationIds,
  ];

  // 選取模式 (V) 下多選車站／站群時，計算可供合併與建立轉乘框的目標清單
  const multiSelectEntityIds =
    state.activeTool === 'select' &&
    state.selection.stationIds.length + state.selection.groupIds.length >= 2
      ? [...state.selection.groupIds, ...state.selection.stationIds]
      : [];
  const multiSelectStationIds = (() => {
    if (multiSelectEntityIds.length < 2) return [];
    return [
      ...state.selection.stationIds,
      ...state.selection.groupIds.flatMap(
        (gid) => stationGroups[gid]?.stationIds ?? []
      ),
    ];
  })();

  const selectedPath =
    state.selection.pathIds.length === 1
      ? paths[state.selection.pathIds[0]] ?? null
      : null;
  const selectedSegIdx =
    selectedPath && state.selection.selectedSegmentIndex != null
      ? state.selection.selectedSegmentIndex
      : null;
  const activeSegmentOverride =
    selectedPath && selectedSegIdx != null
      ? selectedPath.segmentOverrides?.[selectedSegIdx]
      : undefined;

  const selectedPathCompositeSpec = selectedPath
    ? resolvePathCompositeSpec(selectedPath, compositeTemplates, lines)
    : null;

  const pathCountByLine = Object.values(paths).reduce<Record<string, number>>(
    (acc, p) => {
      const constituentIds = getPathConstituentLineIds(
        p,
        compositeTemplates,
        lines,
        false
      );
      for (const lid of constituentIds) {
        acc[lid] = (acc[lid] ?? 0) + 1;
      }
      return acc;
    },
    {}
  );

  const visibleSwatches: ColorSwatch[] = TRANSIT_COLOR_SWATCHES.filter((s) =>
    swatchGroup === 'rail'
      ? s.group === 'rail' || s.group === 'general'
      : s.group === swatchGroup
  );

  if (state.compositePanelOpen) {
    return (
      <CompositeTuningView
        lines={lines}
        displayLines={displayLines}
        paths={paths}
        compositeTemplates={compositeTemplates ?? {}}
        editingPathId={state.editingCompositePathId}
        activeTemplateId={state.activeCompositeTemplateId}
        drawingTemplateId={state.drawingCompositeTemplateId}
        onClose={closeCompositeTuning}
        onFocusTemplate={(tplId) => openCompositeTuningForTemplate(tplId)}
        onCreateTemplate={(initialLineId) =>
          createCompositeTemplate(initialLineId, true)
        }
        onUpdateTemplate={updateCompositeTemplate}
        onDeleteTemplate={deleteCompositeTemplate}
        onStartDrawTemplate={startDrawingWithCompositeTemplate}
        onStopDrawTemplate={stopDrawingWithCompositeTemplate}
        onApplyTemplateToPath={applyTemplateToPath}
        onUpdatePathSpec={updatePathCompositeSpec}
        onUpgradeSinglePath={upgradeSinglePathToComposite}
        onRelinkPathToTemplate={relinkPathToCompositeTemplate}
        onSavePathAsTemplate={savePathAsCompositeTemplate}
        onTogglePathReversed={togglePathCompositeReversed}
        onSetPathAlignmentOverride={setPathCompositeAlignmentOverride}
        onSmartAlignPath={applySmartAlignmentToPath}
        onRevertPathToSingle={revertPathToSingleLine}
      />
    );
  }

  return (
    <aside className="inspector" aria-label="路線與畫布設定面板">
      {/* 面板頂部分頁切換（路線與元素｜底圖與圖例｜畫布與全局） */}
      <div className="inspector-tabs" role="tablist">
        <button
          id="tab-inspector-lines"
          type="button"
          role="tab"
          aria-selected={activeTab === 'lines'}
          className={`inspector-tab-btn ${activeTab === 'lines' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('lines')}
        >
          路線與元素
          <span className="tab-count">{displayLines.length}</span>
        </button>
        <button
          id="tab-inspector-layout"
          type="button"
          role="tab"
          aria-selected={activeTab === 'layout'}
          className={`inspector-tab-btn ${activeTab === 'layout' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('layout')}
        >
          底圖與圖例
          {displayBackdrops.length +
            enabledWidgetCount +
            displayAnnotations.length >
            0 && (
            <span className="tab-count">
              {displayBackdrops.length +
                enabledWidgetCount +
                displayAnnotations.length}
            </span>
          )}
        </button>
        <button
          id="tab-inspector-canvas"
          type="button"
          role="tab"
          aria-selected={activeTab === 'canvas'}
          className={`inspector-tab-btn ${activeTab === 'canvas' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('canvas')}
        >
          畫布與全局
        </button>
      </div>

      <div className="inspector-scroll">
        {activeTab === 'lines' ? (
          <>
            {/* 0WG. 畫布選取之世界座標版面元件（自動圖例／線網標題框／指北針）編輯卡片 */}
            {selectedWidgetKey && (
              <section className="panel-section context-card is-indigo-card">
                <div className="panel-heading">
                  <span>編輯{WIDGET_DISPLAY_NAMES[selectedWidgetKey]}</span>
                  <button
                    type="button"
                    className="row-icon-btn"
                    title="隱藏此版面元件（保留設定，可按 Ctrl+Z 復原）"
                    onClick={() => hideWidget(selectedWidgetKey)}
                  >
                    <EyeOff size={13} />
                  </button>
                </div>
                <WidgetPropertyControls
                  widgetKey={selectedWidgetKey}
                  mapWidgets={mapWidgets}
                  projectName={settings.projectName}
                  onSnapCorner={(corner) =>
                    snapWidgetToCorner(selectedWidgetKey, corner)
                  }
                  onUpdateLegend={updateLegendWidget}
                  onUpdateTitle={updateTitleBlock}
                  onUpdateNorth={updateNorthArrow}
                />
              </section>
            )}

            {/* 0A. 地理浮水印與自由文字標註工具 (A) 筆刷設定卡片 */}
            {state.activeTool === 'annotation' && (
              <section className="panel-section context-card is-emerald-card">
                <div className="panel-heading">
                  <span>地理浮水印與文字標註工具（A）</span>
                </div>

                <div className="stacked-field">
                  <span>目標圖層位置</span>
                  <div className="chip-row">
                    <button
                      id="btn-ann-brush-bg"
                      type="button"
                      className={`mini-chip ${
                        state.defaultAnnotationLayer === 'bg' ? 'is-active' : ''
                      }`}
                      onClick={() => setDefaultAnnotationLayer('bg')}
                    >
                      底層浮水印（水域上・路線下）
                    </button>
                    <button
                      id="btn-ann-brush-fg"
                      type="button"
                      className={`mini-chip ${
                        state.defaultAnnotationLayer === 'fg' ? 'is-active' : ''
                      }`}
                      onClick={() => setDefaultAnnotationLayer('fg')}
                    >
                      頂層註解（路線之上）
                    </button>
                  </div>
                </div>

                <div className="stacked-field">
                  <span>快速樣式預設</span>
                  <div className="backdrop-preset-grid">
                    {TEXT_ANNOTATION_PRESETS.map((preset) => {
                      const isActive = state.defaultAnnotationPreset === preset.id;
                      return (
                        <button
                          key={`ann-brush-${preset.id}`}
                          id={`btn-ann-preset-${preset.id}`}
                          type="button"
                          className={`backdrop-preset-btn ${
                            isActive ? 'is-active' : ''
                          }`}
                          title={`${preset.label} · ${preset.shortDesc}`}
                          onClick={() => setDefaultAnnotationPreset(preset.id)}
                        >
                          <span
                            className="backdrop-swatch-chip"
                            style={{
                              backgroundColor: preset.pillEnabled
                                ? preset.pillColor
                                : preset.color,
                              borderColor: 'rgba(15, 23, 42, 0.2)',
                            }}
                          />
                          <span className="backdrop-preset-label">
                            {preset.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="stacked-field">
                  <span>8 方位預置角度（按 Tab / F 循環旋轉）</span>
                  <div className="chip-row">
                    {OCTILINEAR_ROTATIONS.map((rot) => (
                      <button
                        key={`ann-rot-brush-${rot.deg}`}
                        type="button"
                        className={`mini-chip ${
                          state.defaultAnnotationRotation === rot.deg
                            ? 'is-active'
                            : ''
                        }`}
                        onClick={() => setDefaultAnnotationRotation(rot.deg)}
                      >
                        {rot.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="micro-tip">
                  點擊畫布任意位置即可放置文字並立即編輯；河川／海域浮水印建議選「底層」並按 Tab 旋轉 ±45° 貼合河道。
                </div>
              </section>
            )}

            {/* 0AN. 選中單一地理浮水印／自由文字標註編輯卡片 */}
            {selectedAnnotation && (
              <section className="panel-section context-card is-emerald-card">
                <div className="panel-heading">
                  <span>
                    編輯
                    {selectedAnnotation.layer === 'bg'
                      ? '底層地理浮水印'
                      : '頂層自由文字'}
                  </span>
                  <div className="line-row-actions">
                    <button
                      type="button"
                      className="row-icon-btn"
                      title="複製此文字標註"
                      onClick={() =>
                        duplicateTextAnnotation(selectedAnnotation.id)
                      }
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      className="row-icon-btn is-danger"
                      title="刪除此文字標註 (Delete)"
                      onClick={() =>
                        deleteTextAnnotation(selectedAnnotation.id)
                      }
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {selectedAnnotation.layer === 'bg' && settings.lockBackdrop && (
                  <div className="global-override-banner">
                    底圖已鎖定（畫布上無法直接拖曳底層浮水印）。
                    <button
                      type="button"
                      className="link-reset-btn"
                      style={{ marginLeft: 6 }}
                      onClick={() =>
                        updateSettings({ lockBackdrop: false }, false)
                      }
                    >
                      解鎖底圖
                    </button>
                  </div>
                )}

                <label className="stacked-field">
                  <span>主文字內容（支援 Enter 換行）</span>
                  <textarea
                    id="input-annotation-text"
                    className="text-input annotation-textarea"
                    rows={2}
                    value={selectedAnnotation.text}
                    onChange={(e) =>
                      updateTextAnnotation(
                        selectedAnnotation.id,
                        { text: e.target.value },
                        false
                      )
                    }
                  />
                </label>

                <label className="stacked-field">
                  <span>副文字（英文／羅馬拼音，選填）</span>
                  <input
                    id="input-annotation-subtext"
                    type="text"
                    className="text-input"
                    placeholder="例如 Tamsui River / Xinyi Dist."
                    value={selectedAnnotation.subText}
                    onChange={(e) =>
                      updateTextAnnotation(
                        selectedAnnotation.id,
                        { subText: e.target.value },
                        false
                      )
                    }
                  />
                </label>

                <div className="stacked-field">
                  <span>套用快速樣式</span>
                  <div className="backdrop-preset-grid">
                    {TEXT_ANNOTATION_PRESETS.map((preset) => (
                      <button
                        key={`ann-apply-${preset.id}`}
                        type="button"
                        className="backdrop-preset-btn"
                        title={`套用「${preset.label}」字體與圖層樣式`}
                        onClick={() =>
                          applyAnnotationPreset(
                            selectedAnnotation.id,
                            preset.id
                          )
                        }
                      >
                        <span
                          className="backdrop-swatch-chip"
                          style={{
                            backgroundColor: preset.pillEnabled
                              ? preset.pillColor
                              : preset.color,
                            borderColor: 'rgba(15, 23, 42, 0.2)',
                          }}
                        />
                        <span className="backdrop-preset-label">
                          {preset.label}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="stacked-field">
                  <span>所在圖層</span>
                  <div className="chip-row">
                    <button
                      type="button"
                      className={`mini-chip ${
                        selectedAnnotation.layer === 'bg' ? 'is-active' : ''
                      }`}
                      onClick={() =>
                        updateTextAnnotation(
                          selectedAnnotation.id,
                          { layer: 'bg' },
                          true
                        )
                      }
                    >
                      底層（水域上・路線下）
                    </button>
                    <button
                      type="button"
                      className={`mini-chip ${
                        selectedAnnotation.layer === 'fg' ? 'is-active' : ''
                      }`}
                      onClick={() =>
                        updateTextAnnotation(
                          selectedAnnotation.id,
                          { layer: 'fg' },
                          true
                        )
                      }
                    >
                      頂層（路線與車站上）
                    </button>
                  </div>
                </div>

                <div className="stacked-field">
                  <span>8 方位快捷角度</span>
                  <div className="chip-row">
                    {OCTILINEAR_ROTATIONS.map((rot) => (
                      <button
                        key={`ann-rot-sel-${rot.deg}`}
                        type="button"
                        className={`mini-chip ${
                          selectedAnnotation.rotation === rot.deg
                            ? 'is-active'
                            : ''
                        }`}
                        onClick={() =>
                          updateTextAnnotation(
                            selectedAnnotation.id,
                            { rotation: rot.deg },
                            true
                          )
                        }
                      >
                        {rot.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field-row">
                  <span className="field-label">旋轉角度（°）</span>
                  <div className="range-group">
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={5}
                      value={selectedAnnotation.rotation}
                      onChange={(e) =>
                        updateTextAnnotation(
                          selectedAnnotation.id,
                          { rotation: parseInt(e.target.value, 10) },
                          false
                        )
                      }
                    />
                    <span className="mono-val">
                      {selectedAnnotation.rotation}°
                    </span>
                  </div>
                </div>

                <div className="field-row">
                  <span className="field-label">字級（px）</span>
                  <div className="range-group">
                    <input
                      type="range"
                      min={10}
                      max={48}
                      step={1}
                      value={selectedAnnotation.fontSize}
                      onChange={(e) =>
                        updateTextAnnotation(
                          selectedAnnotation.id,
                          { fontSize: parseFloat(e.target.value) },
                          false
                        )
                      }
                    />
                    <span className="mono-val">
                      {selectedAnnotation.fontSize.toFixed(0)}
                    </span>
                  </div>
                </div>

                <div className="field-row">
                  <span className="field-label">字距（px）</span>
                  <div className="range-group">
                    <input
                      type="range"
                      min={0}
                      max={18}
                      step={0.5}
                      value={selectedAnnotation.letterSpacing}
                      onChange={(e) =>
                        updateTextAnnotation(
                          selectedAnnotation.id,
                          { letterSpacing: parseFloat(e.target.value) },
                          false
                        )
                      }
                    />
                    <span className="mono-val">
                      {selectedAnnotation.letterSpacing.toFixed(1)}
                    </span>
                  </div>
                </div>

                <div className="field-row">
                  <span className="field-label">不透明度</span>
                  <div className="range-group">
                    <input
                      type="range"
                      min={0.15}
                      max={1}
                      step={0.05}
                      value={selectedAnnotation.opacity}
                      onChange={(e) =>
                        updateTextAnnotation(
                          selectedAnnotation.id,
                          { opacity: parseFloat(e.target.value) },
                          false
                        )
                      }
                    />
                    <span className="mono-val">
                      {Math.round(selectedAnnotation.opacity * 100)}%
                    </span>
                  </div>
                </div>

                <label className="field-row">
                  <span className="field-label">文字顏色</span>
                  <span className="color-input-btn">
                    <input
                      type="color"
                      value={selectedAnnotation.color}
                      onChange={(e) =>
                        updateTextAnnotation(
                          selectedAnnotation.id,
                          { color: e.target.value },
                          false
                        )
                      }
                    />
                    <span>{selectedAnnotation.color.toUpperCase()}</span>
                  </span>
                </label>

                <div className="stacked-field">
                  <span>文字對齊與字體樣式</span>
                  <div className="chip-row">
                    {(
                      [
                        { v: 'left' as TextAnnotationAlign, l: '靠左' },
                        { v: 'center' as TextAnnotationAlign, l: '置中' },
                        { v: 'right' as TextAnnotationAlign, l: '靠右' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={`ann-al-${opt.v}`}
                        type="button"
                        className={`mini-chip ${
                          selectedAnnotation.align === opt.v ? 'is-active' : ''
                        }`}
                        onClick={() =>
                          updateTextAnnotation(
                            selectedAnnotation.id,
                            { align: opt.v },
                            true
                          )
                        }
                      >
                        {opt.l}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={`mini-chip ${
                        selectedAnnotation.bold ? 'is-active' : ''
                      }`}
                      onClick={() =>
                        updateTextAnnotation(
                          selectedAnnotation.id,
                          { bold: !selectedAnnotation.bold },
                          true
                        )
                      }
                    >
                      粗體
                    </button>
                    <button
                      type="button"
                      className={`mini-chip ${
                        selectedAnnotation.italic ? 'is-active' : ''
                      }`}
                      onClick={() =>
                        updateTextAnnotation(
                          selectedAnnotation.id,
                          { italic: !selectedAnnotation.italic },
                          true
                        )
                      }
                    >
                      斜體
                    </button>
                  </div>
                </div>

                <div className="compact-toggle-grid">
                  <button
                    type="button"
                    className={`mini-chip ${
                      selectedAnnotation.haloEnabled ? 'is-active' : ''
                    }`}
                    onClick={() =>
                      updateTextAnnotation(
                        selectedAnnotation.id,
                        { haloEnabled: !selectedAnnotation.haloEnabled },
                        true
                      )
                    }
                  >
                    外描邊 Halo：{selectedAnnotation.haloEnabled ? '開' : '關'}
                  </button>
                  <button
                    type="button"
                    className={`mini-chip ${
                      selectedAnnotation.pillEnabled ? 'is-active' : ''
                    }`}
                    onClick={() =>
                      updateTextAnnotation(
                        selectedAnnotation.id,
                        { pillEnabled: !selectedAnnotation.pillEnabled },
                        true
                      )
                    }
                  >
                    膠囊底框：{selectedAnnotation.pillEnabled ? '開' : '關'}
                  </button>
                </div>

                {selectedAnnotation.pillEnabled && (
                  <label className="field-row">
                    <span className="field-label">膠囊底框顏色</span>
                    <span className="color-input-btn">
                      <input
                        type="color"
                        value={selectedAnnotation.pillColor}
                        onChange={(e) =>
                          updateTextAnnotation(
                            selectedAnnotation.id,
                            { pillColor: e.target.value },
                            false
                          )
                        }
                      />
                      <span>{selectedAnnotation.pillColor.toUpperCase()}</span>
                    </span>
                  </label>
                )}
              </section>
            )}

            {/* 0W. 水域與地理底圖繪製工具 (W) 筆刷設定卡片 */}
            {state.activeTool === 'backdrop' && (
              <section className="panel-section context-card is-sky-card">
                <div className="panel-heading">
                  <span>水域與地理底圖工具（W）</span>
                  <button
                    id="btn-panel-lock-backdrop-quick"
                    type="button"
                    className="mini-action-btn"
                    title="開啟後選取工具將略過所有底圖，專心編輯車站與線路"
                    onClick={() =>
                      updateSettings({ lockBackdrop: !settings.lockBackdrop }, false)
                    }
                  >
                    {settings.lockBackdrop ? <Lock size={11} /> : <Unlock size={11} />}
                    <span>{settings.lockBackdrop ? '已鎖定' : '未鎖定'}</span>
                  </button>
                </div>

                <div className="stacked-field">
                  <span>形狀類型（純 8 方位＋圓角）</span>
                  <div className="chip-row">
                    <button
                      id="btn-backdrop-kind-river"
                      type="button"
                      className={`mini-chip ${
                        state.defaultBackdropKind === 'river' ? 'is-active' : ''
                      }`}
                      onClick={() => setDefaultBackdropKind('river')}
                    >
                      河流帶（開放帶狀）
                    </button>
                    <button
                      id="btn-backdrop-kind-polygon"
                      type="button"
                      className={`mini-chip ${
                        state.defaultBackdropKind === 'polygon' ? 'is-active' : ''
                      }`}
                      onClick={() => setDefaultBackdropKind('polygon')}
                    >
                      封閉多邊形（海域／公園／島嶼）
                    </button>
                  </div>
                </div>

                <div className="stacked-field">
                  <span>快速地理預設樣式</span>
                  <div className="backdrop-preset-grid">
                    {BACKDROP_STYLE_PRESETS.map((preset) => {
                      const isActive = state.defaultBackdropPreset === preset.id;
                      const swatchFill = preset.followCanvasBg
                        ? settings.backgroundColor
                        : preset.fillColor;
                      return (
                        <button
                          key={`bd-brush-${preset.id}`}
                          id={`btn-backdrop-preset-${preset.id}`}
                          type="button"
                          className={`backdrop-preset-btn ${isActive ? 'is-active' : ''}`}
                          title={`${preset.label} · ${preset.shortDesc}`}
                          onClick={() => setDefaultBackdropPreset(preset.id)}
                        >
                          <span
                            className={`backdrop-swatch-chip ${
                              preset.followCanvasBg ? 'is-island' : ''
                            }`}
                            style={{
                              backgroundColor: swatchFill,
                              borderColor: preset.borderColor,
                            }}
                          />
                          <span className="backdrop-preset-label">{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="micro-tip">
                  {state.defaultBackdropKind === 'river'
                    ? '河流帶支援「按住拖曳塗畫」或「逐點點擊」；Tab 翻轉折彎，右鍵／Enter 完成。'
                    : '多邊形請逐點點擊 8 方位邊界，點回起點或右鍵／Enter 即自動閉合圓角；「陸地／島嶼」可壓在海域上方挖空河中島。'}
                </div>
              </section>
            )}

            {/* 0BD. 選中單一水域／地理底圖編輯卡片 */}
            {selectedBackdrop && (
              <section className="panel-section context-card is-sky-card">
                <div className="panel-heading">
                  <span>
                    編輯地理底圖（
                    {selectedBackdrop.kind === 'river' ? '河流帶' : '封閉區域'} ·{' '}
                    {selectedBackdrop.points.length} 點）
                  </span>
                  <div className="line-row-actions">
                    <button
                      type="button"
                      className="row-icon-btn"
                      title="複製此底圖形狀"
                      onClick={() => duplicateBackdropShape(selectedBackdrop.id)}
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      className="row-icon-btn is-danger"
                      title="刪除此底圖形狀 (Delete)"
                      onClick={() => deleteBackdropShape(selectedBackdrop.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {settings.lockBackdrop && (
                  <div className="global-override-banner">
                    底圖目前已鎖定（畫布頂點把手暫時隱藏）。
                    <button
                      type="button"
                      className="link-reset-btn"
                      style={{ marginLeft: 6 }}
                      onClick={() => updateSettings({ lockBackdrop: false }, false)}
                    >
                      立即解鎖編輯
                    </button>
                  </div>
                )}

                <label className="stacked-field">
                  <span>底圖名稱</span>
                  <input
                    id="input-backdrop-name"
                    type="text"
                    className="text-input"
                    value={selectedBackdrop.name}
                    onChange={(e) =>
                      updateBackdropShape(
                        selectedBackdrop.id,
                        { name: e.target.value },
                        false
                      )
                    }
                  />
                </label>

                <div className="stacked-field">
                  <span>形狀模式</span>
                  <div className="chip-row">
                    <button
                      type="button"
                      className={`mini-chip ${
                        selectedBackdrop.kind === 'river' ? 'is-active' : ''
                      }`}
                      onClick={() =>
                        updateBackdropShape(
                          selectedBackdrop.id,
                          { kind: 'river' },
                          true
                        )
                      }
                    >
                      河流帶
                    </button>
                    <button
                      type="button"
                      className={`mini-chip ${
                        selectedBackdrop.kind === 'polygon' ? 'is-active' : ''
                      }`}
                      disabled={selectedBackdrop.points.length < 3}
                      title={
                        selectedBackdrop.points.length < 3
                          ? '需至少 3 個頂點才能轉為封閉多邊形'
                          : '切換為封閉圓角多邊形'
                      }
                      onClick={() =>
                        updateBackdropShape(
                          selectedBackdrop.id,
                          { kind: 'polygon' },
                          true
                        )
                      }
                    >
                      封閉多邊形
                    </button>
                  </div>
                </div>

                <div className="stacked-field">
                  <span>套用預設色票</span>
                  <div className="backdrop-preset-grid">
                    {BACKDROP_STYLE_PRESETS.map((preset) => {
                      const swatchFill = preset.followCanvasBg
                        ? settings.backgroundColor
                        : preset.fillColor;
                      return (
                        <button
                          key={`bd-apply-${preset.id}`}
                          type="button"
                          className="backdrop-preset-btn"
                          title={`套用「${preset.label}」樣式`}
                          onClick={() =>
                            applyBackdropPresetToShape(selectedBackdrop.id, preset.id)
                          }
                        >
                          <span
                            className={`backdrop-swatch-chip ${
                              preset.followCanvasBg ? 'is-island' : ''
                            }`}
                            style={{
                              backgroundColor: swatchFill,
                              borderColor: preset.borderColor,
                            }}
                          />
                          <span className="backdrop-preset-label">{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="field-row">
                  <span
                    className="field-label"
                    title="開啟時自動同步畫布背景色，疊加於海域或河流上方即可挖出河中島／陸地"
                  >
                    跟隨畫布底色（島嶼挖空）
                  </span>
                  <button
                    id="toggle-backdrop-follow-bg"
                    type="button"
                    role="switch"
                    aria-checked={selectedBackdrop.followCanvasBg}
                    className={`toggle-switch ${
                      selectedBackdrop.followCanvasBg ? 'is-on' : ''
                    }`}
                    onClick={() =>
                      updateBackdropShape(
                        selectedBackdrop.id,
                        { followCanvasBg: !selectedBackdrop.followCanvasBg },
                        true
                      )
                    }
                  />
                </div>

                {!selectedBackdrop.followCanvasBg && (
                  <label className="field-row">
                    <span className="field-label">填色／水色</span>
                    <span className="color-input-btn">
                      <input
                        id="input-backdrop-fill"
                        type="color"
                        value={selectedBackdrop.fillColor}
                        onChange={(e) =>
                          updateBackdropShape(
                            selectedBackdrop.id,
                            { fillColor: e.target.value },
                            false
                          )
                        }
                      />
                      <span>{selectedBackdrop.fillColor.toUpperCase()}</span>
                    </span>
                  </label>
                )}

                <div className="field-row">
                  <span className="field-label">不透明度</span>
                  <div className="range-group">
                    <input
                      id="input-backdrop-opacity"
                      type="range"
                      min={0.15}
                      max={1}
                      step={0.05}
                      value={selectedBackdrop.opacity}
                      onChange={(e) =>
                        updateBackdropShape(
                          selectedBackdrop.id,
                          { opacity: parseFloat(e.target.value) },
                          false
                        )
                      }
                    />
                    <span className="mono-val">
                      {Math.round(selectedBackdrop.opacity * 100)}%
                    </span>
                  </div>
                </div>

                {selectedBackdrop.kind === 'river' && (
                  <>
                    <div className="field-row">
                      <span className="field-label">河流寬度（格）</span>
                      <div className="range-group">
                        <input
                          id="input-backdrop-width"
                          type="range"
                          min={0.5}
                          max={8}
                          step={0.25}
                          value={selectedBackdrop.width}
                          onChange={(e) =>
                            updateBackdropShape(
                              selectedBackdrop.id,
                              { width: parseFloat(e.target.value) },
                              false
                            )
                          }
                        />
                        <span className="mono-val">
                          {selectedBackdrop.width.toFixed(2)}
                        </span>
                      </div>
                    </div>

                    <div className="field-row">
                      <span className="field-label">河道端點</span>
                      <div className="chip-row">
                        <button
                          type="button"
                          className={`mini-chip ${
                            selectedBackdrop.lineCap === 'butt' ? 'is-active' : ''
                          }`}
                          onClick={() =>
                            updateBackdropShape(
                              selectedBackdrop.id,
                              { lineCap: 'butt' },
                              true
                            )
                          }
                        >
                          平切端點
                        </button>
                        <button
                          type="button"
                          className={`mini-chip ${
                            selectedBackdrop.lineCap === 'round' ? 'is-active' : ''
                          }`}
                          onClick={() =>
                            updateBackdropShape(
                              selectedBackdrop.id,
                              { lineCap: 'round' },
                              true
                            )
                          }
                        >
                          圓頭端點
                        </button>
                      </div>
                    </div>
                  </>
                )}

                <div className="field-row">
                  <span className="field-label">轉彎圓角（格）</span>
                  <div className="range-group">
                    <input
                      id="input-backdrop-corner-radius"
                      type="range"
                      min={0}
                      max={4}
                      step={0.1}
                      value={selectedBackdrop.cornerRadius}
                      onChange={(e) =>
                        updateBackdropShape(
                          selectedBackdrop.id,
                          { cornerRadius: parseFloat(e.target.value) },
                          false
                        )
                      }
                    />
                    <span className="mono-val">
                      {selectedBackdrop.cornerRadius.toFixed(1)}
                    </span>
                  </div>
                </div>

                <div className="field-row">
                  <span className="field-label">顯示岸線／邊框</span>
                  <button
                    id="toggle-backdrop-border"
                    type="button"
                    role="switch"
                    aria-checked={selectedBackdrop.borderEnabled}
                    className={`toggle-switch ${
                      selectedBackdrop.borderEnabled ? 'is-on' : ''
                    }`}
                    onClick={() =>
                      updateBackdropShape(
                        selectedBackdrop.id,
                        { borderEnabled: !selectedBackdrop.borderEnabled },
                        true
                      )
                    }
                  />
                </div>

                {selectedBackdrop.borderEnabled && (
                  <>
                    <label className="field-row">
                      <span className="field-label">岸線顏色</span>
                      <span className="color-input-btn">
                        <input
                          type="color"
                          value={selectedBackdrop.borderColor}
                          onChange={(e) =>
                            updateBackdropShape(
                              selectedBackdrop.id,
                              { borderColor: e.target.value },
                              false
                            )
                          }
                        />
                        <span>{selectedBackdrop.borderColor.toUpperCase()}</span>
                      </span>
                    </label>
                    <div className="field-row">
                      <span className="field-label">岸線粗細（px）</span>
                      <div className="range-group">
                        <input
                          type="range"
                          min={0.5}
                          max={4}
                          step={0.25}
                          value={selectedBackdrop.borderWidth}
                          onChange={(e) =>
                            updateBackdropShape(
                              selectedBackdrop.id,
                              { borderWidth: parseFloat(e.target.value) },
                              false
                            )
                          }
                        />
                        <span className="mono-val">
                          {selectedBackdrop.borderWidth.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </>
                )}

                <div className="demo-actions-row">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => moveBackdropOrder(selectedBackdrop.id, 'up')}
                  >
                    <ArrowUp size={12} />
                    <span>底圖上移一層</span>
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => moveBackdropOrder(selectedBackdrop.id, 'down')}
                  >
                    <ArrowDown size={12} />
                    <span>底圖下移一層</span>
                  </button>
                </div>

                <div className="micro-tip">
                  選取模式 (V) 下可拖曳整塊移動、拖曳藍色圓點調整頂點、拖曳菱形中點插入新頂點，雙擊／右鍵頂點即可刪除。
                </div>
              </section>
            )}

            {/* 0O. 無站交會立體交叉工具 (O) 專屬操作卡片 */}
            {(state.activeTool === 'crossing' || selectedCrossing) && (
              <section className="panel-section context-card is-amber-card">
                <div className="panel-heading">
                  <span>
                    立體交叉高低（O）· {detectedCrossings.length} 處無站交會
                  </span>
                  {selectedCrossing?.hasCustomOverride && (
                    <button
                      type="button"
                      className="link-reset-btn"
                      onClick={() => resetCrossingOverride(selectedCrossing.key)}
                    >
                      恢復預設
                    </button>
                  )}
                </div>

                {!settings.showCrossings && (
                  <div className="global-override-banner">
                    全域「無站交會立體交叉」目前已關閉。
                    <button
                      type="button"
                      className="link-reset-btn"
                      style={{ marginLeft: 6 }}
                      onClick={() => updateSettings({ showCrossings: true }, true)}
                    >
                      立即開啟
                    </button>
                  </div>
                )}

                {selectedCrossing ? (
                  <>
                    <div className="field-row">
                      <span className="field-label">
                        交會座標 ({selectedCrossing.gridPos.x},{' '}
                        {selectedCrossing.gridPos.y})
                      </span>
                      <button
                        id="btn-flip-selected-crossing"
                        type="button"
                        className="mini-action-btn"
                        onClick={() =>
                          cycleCrossingOrder(
                            selectedCrossing.key,
                            selectedCrossing.order
                          )
                        }
                      >
                        <ArrowUpDown size={12} />
                        <span>
                          {selectedCrossing.participants.length === 2
                            ? '上下互換'
                            : '輪流置頂'}
                        </span>
                      </button>
                    </div>

                    {/* 由上到下層級清單（支援 2 線與 3+ 線任意排定高低） */}
                    <div className="stacked-field">
                      <span>交會高度順序（由上層到下層）</span>
                      <div className="crossing-order-list">
                        {[...selectedCrossing.participants]
                          .reverse()
                          .map((part, displayIdx, dispArr) => {
                            const line = lines[part.lineId];
                            const isTop = displayIdx === 0;
                            const isBottom = displayIdx === dispArr.length - 1;
                            const movePart = (dir: 'up' | 'down') => {
                              const swapIdx =
                                dir === 'up' ? displayIdx - 1 : displayIdx + 1;
                              if (swapIdx < 0 || swapIdx >= dispArr.length) return;
                              const nextDisp = [...dispArr];
                              [nextDisp[displayIdx], nextDisp[swapIdx]] = [
                                nextDisp[swapIdx],
                                nextDisp[displayIdx],
                              ];
                              const nextOrder = nextDisp
                                .reverse()
                                .map((p) => p.participantId);
                              updateCrossingOverride(
                                selectedCrossing.key,
                                { order: nextOrder },
                                selectedCrossing.order,
                                true
                              );
                            };
                            return (
                              <div
                                key={part.participantId}
                                className="crossing-order-row"
                              >
                                <div className="crossing-order-info">
                                  <span
                                    className="crossing-dot"
                                    style={{
                                      backgroundColor: line?.color ?? '#64748B',
                                    }}
                                  />
                                  <span
                                    style={{
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    {line?.name ?? part.lineId}
                                  </span>
                                  <span
                                    className={`crossing-layer-tag ${
                                      isTop ? 'is-top' : ''
                                    }`}
                                  >
                                    {isTop ? '最上層' : isBottom ? '最下層' : '中層'}
                                  </span>
                                </div>
                                <div className="line-row-actions">
                                  <button
                                    type="button"
                                    className="row-icon-btn"
                                    title="移至較上層"
                                    disabled={isTop}
                                    onClick={() => movePart('up')}
                                  >
                                    <ArrowUp size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    className="row-icon-btn"
                                    title="移至較下層"
                                    disabled={isBottom}
                                    onClick={() => movePart('down')}
                                  >
                                    <ArrowDown size={12} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    </div>

                    {/* 單點視覺樣式覆寫 */}
                    <div className="stacked-field">
                      <span>此交會點表現樣式</span>
                      <div className="chip-row">
                        <button
                          type="button"
                          className={`mini-chip ${
                            !selectedCrossing.override?.style ? 'is-active' : ''
                          }`}
                          onClick={() =>
                            updateCrossingOverride(
                              selectedCrossing.key,
                              { style: undefined },
                              selectedCrossing.order,
                              true
                            )
                          }
                        >
                          跟隨全域
                        </button>
                        {CROSSING_STYLE_OPTIONS.map((opt) => (
                          <button
                            key={`xing-st-${opt.value}`}
                            type="button"
                            className={`mini-chip ${
                              selectedCrossing.override?.style === opt.value
                                ? 'is-active'
                                : ''
                            }`}
                            onClick={() =>
                              updateCrossingOverride(
                                selectedCrossing.key,
                                { style: opt.value },
                                selectedCrossing.order,
                                true
                              )
                            }
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 單點縫隙寬度微調（非平交模式時顯示） */}
                    {selectedCrossing.effectiveStyle !== 'flat' && (
                      <div className="field-row">
                        <span className="field-label">
                          斷開縫隙（格）
                          {selectedCrossing.override?.gap !== undefined && (
                            <button
                              type="button"
                              className="link-reset-btn"
                              style={{ marginLeft: 5 }}
                              onClick={() =>
                                updateCrossingOverride(
                                  selectedCrossing.key,
                                  { gap: undefined },
                                  selectedCrossing.order,
                                  true
                                )
                              }
                            >
                              預設
                            </button>
                          )}
                        </span>
                        <div className="range-group">
                          <input
                            type="range"
                            min={0.08}
                            max={0.45}
                            step={0.02}
                            value={selectedCrossing.effectiveGap}
                            onChange={(e) =>
                              updateCrossingOverride(
                                selectedCrossing.key,
                                { gap: parseFloat(e.target.value) },
                                selectedCrossing.order,
                                false
                              )
                            }
                          />
                          <span className="mono-val">
                            {selectedCrossing.effectiveGap.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="micro-tip">
                    點選畫布上的 ⇅ 交會標記可立即反轉上下層（右鍵僅選取），或從下方清單點選交會點微調：
                  </div>
                )}

                {detectedCrossings.length > 0 && (
                  <div className="crossing-list">
                    {detectedCrossings.map((c) => {
                      const isActive = selectedCrossing?.key === c.key;
                      const topPart = c.participants[c.participants.length - 1];
                      const bottomPart = c.participants[0];
                      const topLine = lines[topPart.lineId];
                      const bottomLine = lines[bottomPart.lineId];
                      return (
                        <button
                          key={`list-${c.key}`}
                          type="button"
                          className={`crossing-list-item ${
                            isActive ? 'is-active' : ''
                          }`}
                          onClick={() =>
                            setSelection({
                              pathIds: [],
                              selectedSegmentIndex: null,
                              stationIds: [],
                              groupIds: [],
                              transferFrameIds: [],
                              crossingKey: c.key,
                            })
                          }
                        >
                          <div className="crossing-order-info">
                            <span className="crossing-dots">
                              <span
                                className="crossing-dot"
                                style={{
                                  backgroundColor: topLine?.color ?? '#64748B',
                                }}
                              />
                              <span
                                className="crossing-dot"
                                style={{
                                  backgroundColor: bottomLine?.color ?? '#64748B',
                                }}
                              />
                            </span>
                            <span
                              style={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {topLine?.code || topLine?.name} 上 ✕{' '}
                              {bottomLine?.code || bottomLine?.name} 下
                              {c.participants.length > 2
                                ? ` (+${c.participants.length - 2})`
                                : ''}
                            </span>
                          </div>
                          <span className="mono-val">
                            {c.hasCustomOverride ? '自訂' : '預設'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* 0M. 合併車站工具 (M) 專屬操作卡片 */}
            {state.activeTool === 'merge' && (
              <section className="panel-section context-card is-teal-card">
                <div className="panel-heading">
                  <span>
                    合併車站工具（M）· 已選 {state.selection.stationIds.length} 站
                  </span>
                </div>

                {state.selection.stationIds.length > 0 ? (
                  <div className="chip-row">
                    {state.selection.stationIds.map((sid) => {
                      const st = stations[sid];
                      if (!st) return null;
                      return (
                        <span key={sid} className="mini-chip is-active">
                          {st.label.name || st.badgeCode || '車站'}
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <div className="micro-tip">
                    在畫布上逐一點選或拖曳拉出矩形框選 2 座以上車站（含既有合併站群），即可合併為平滑膠囊或純向量聯集多連站。
                  </div>
                )}

                <div className="demo-actions-row">
                  <button
                    id="btn-panel-confirm-merge"
                    type="button"
                    className="primary-full-btn is-teal"
                    disabled={state.selection.stationIds.length < 2}
                    onClick={() => mergeStations(state.selection.stationIds)}
                  >
                    <Combine size={13} />
                    <span>確認合併 (Enter)</span>
                  </button>
                  <button
                    id="btn-panel-clear-merge"
                    type="button"
                    className="secondary-btn"
                    disabled={state.selection.stationIds.length === 0}
                    onClick={clearSelection}
                  >
                    <span>清除選取 (Esc)</span>
                  </button>
                </div>
              </section>
            )}

            {/* 0T. 轉乘框工具 (T) 專屬操作卡片 */}
            {state.activeTool === 'transfer-frame' && (
              <section className="panel-section context-card is-violet-card">
                <div className="panel-heading">
                  <span>
                    轉乘框工具（T）· 已選 {transferCandidateIds.length} 個對象
                  </span>
                </div>

                <div className="stacked-field">
                  <span>預設轉乘框樣式</span>
                  <div className="chip-row">
                    {TRANSFER_FRAME_TYPE_OPTIONS.map((opt) => (
                      <button
                        key={`def-tf-${opt.value}`}
                        type="button"
                        className={`mini-chip ${
                          state.defaultTransferFrameType === opt.value
                            ? 'is-active'
                            : ''
                        }`}
                        title={opt.desc}
                        onClick={() => setDefaultTransferFrameType(opt.value)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {transferCandidateIds.length > 0 ? (
                  <div className="chip-row">
                    {state.selection.groupIds.map((gid) => {
                      const grp = stationGroups[gid];
                      if (!grp) return null;
                      return (
                        <span key={gid} className="mini-chip is-active">
                          {grp.label.name || '合併站'}（{grp.stationIds.length}連）
                        </span>
                      );
                    })}
                    {state.selection.stationIds.map((sid) => {
                      const st = stations[sid];
                      if (!st) return null;
                      return (
                        <span key={sid} className="mini-chip is-active">
                          {st.label.name || st.badgeCode || '車站'}
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <div className="micro-tip">
                    點選或拖曳框選 2 個以上車站或合併站群，即可建立實線／虛線外框、底色轉乘區或啞鈴連接通道管。
                  </div>
                )}

                <div className="demo-actions-row">
                  <button
                    id="btn-panel-confirm-transfer"
                    type="button"
                    className="primary-full-btn is-violet"
                    disabled={transferCandidateIds.length < 2}
                    onClick={() => createTransferFrame(transferCandidateIds)}
                  >
                    <Frame size={13} />
                    <span>建立轉乘框 (Enter)</span>
                  </button>
                  <button
                    id="btn-panel-clear-transfer"
                    type="button"
                    className="secondary-btn"
                    disabled={transferCandidateIds.length === 0}
                    onClick={clearSelection}
                  >
                    <span>清除選取 (Esc)</span>
                  </button>
                </div>
              </section>
            )}

            {/* 0TF. 選中單一轉乘框（TransferFrame）編輯卡片 */}
            {selectedTransferFrame && (
              <section className="panel-section context-card is-violet-card">
                <div className="panel-heading">
                  <span>
                    編輯轉乘框（{selectedFrameTargets.length} 個對象）
                  </span>
                  <button
                    type="button"
                    className="row-icon-btn is-danger"
                    title="刪除此轉乘框（保留內部車站）(Delete)"
                    onClick={() => deleteTransferFrame(selectedTransferFrame.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>

                {/* 涵蓋對象清單 */}
                <div className="chip-row">
                  {selectedFrameTargets.map((t) => (
                    <span key={t.id} className="mini-chip">
                      {t.labelName}
                      {t.kind === 'group' ? `（${t.memberStations.length}連）` : ''}
                    </span>
                  ))}
                </div>

                {/* 5 種轉乘框視覺類型 */}
                <div className="stacked-field">
                  <span>轉乘顯示樣式</span>
                  <div className="chip-row">
                    {TRANSFER_FRAME_TYPE_OPTIONS.map((opt) => (
                      <button
                        key={`tf-${opt.value}`}
                        type="button"
                        className={`mini-chip ${
                          selectedTransferFrame.frameType === opt.value
                            ? 'is-active'
                            : ''
                        }`}
                        title={opt.desc}
                        onClick={() =>
                          updateTransferFrame(
                            selectedTransferFrame.id,
                            { frameType: opt.value },
                            true
                          )
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 外距 Padding 調整（框線與底色區塊樣式適用） */}
                {(selectedTransferFrame.frameType === 'box-solid' ||
                  selectedTransferFrame.frameType === 'box-dashed' ||
                  selectedTransferFrame.frameType === 'tinted-zone') && (
                  <div className="field-row">
                    <span className="field-label">外框留白（格）</span>
                    <div className="range-group">
                      <input
                        id="input-transfer-padding"
                        type="range"
                        min={0.55}
                        max={1.4}
                        step={0.05}
                        value={selectedTransferFrame.padding}
                        onChange={(e) =>
                          updateTransferFrame(
                            selectedTransferFrame.id,
                            { padding: parseFloat(e.target.value) },
                            false
                          )
                        }
                      />
                      <span className="mono-val">
                        {selectedTransferFrame.padding.toFixed(2)}
                      </span>
                    </div>
                  </div>
                )}

                {/* 框線色與區域底色 */}
                <div className="dual-color-row">
                  <label className="field-row">
                    <span className="field-label">
                      {selectedTransferFrame.frameType === 'connector-tube'
                        ? '通道外框色'
                        : selectedTransferFrame.frameType === 'connector-dashed'
                          ? '虛線顏色'
                          : '框線顏色'}
                    </span>
                    <span className="color-input-btn">
                      <input
                        type="color"
                        value={selectedTransferFrame.strokeColor}
                        onChange={(e) =>
                          updateTransferFrame(
                            selectedTransferFrame.id,
                            { strokeColor: e.target.value },
                            false
                          )
                        }
                      />
                      <span>
                        {selectedTransferFrame.strokeColor.toUpperCase()}
                      </span>
                    </span>
                  </label>

                  {selectedTransferFrame.frameType === 'tinted-zone' && (
                    <label className="field-row">
                      <span className="field-label">區域底色</span>
                      <span className="color-input-btn">
                        <input
                          type="color"
                          value={selectedTransferFrame.fillColor}
                          onChange={(e) =>
                            updateTransferFrame(
                              selectedTransferFrame.id,
                              { fillColor: e.target.value },
                              false
                            )
                          }
                        />
                        <span>
                          {selectedTransferFrame.fillColor.toUpperCase()}
                        </span>
                      </span>
                    </label>
                  )}
                </div>

                {/* 共名 vs 異名切換 */}
                <div className="field-row">
                  <span
                    className="field-label"
                    title="開啟時隱藏框內各成員站原站名，改於轉乘框外側顯示單一統一站名（如三鐵共構同名轉乘）"
                  >
                    共名模式（統一顯示單一站名）
                  </span>
                  <button
                    id="toggle-transfer-shared-label"
                    type="button"
                    role="switch"
                    aria-checked={selectedTransferFrame.sharedLabel}
                    className={`toggle-switch ${
                      selectedTransferFrame.sharedLabel ? 'is-on' : ''
                    }`}
                    onClick={() =>
                      updateTransferFrame(
                        selectedTransferFrame.id,
                        { sharedLabel: !selectedTransferFrame.sharedLabel },
                        true
                      )
                    }
                  />
                </div>

                {/* 共名模式站名完整排版控制 */}
                {selectedTransferFrame.sharedLabel && (
                  <LabelEditorControls
                    label={
                      selectedTransferFrame.label ??
                      createDefaultLabel(
                        selectedFrameTargets[0]?.labelName || '轉乘站'
                      )
                    }
                    settings={settings}
                    idPrefix="transfer"
                    mainNameTitle="統一轉乘站名"
                    onPatch={(patch, recordHistory) =>
                      updateTransferFrameLabel(
                        selectedTransferFrame.id,
                        patch,
                        recordHistory
                      )
                    }
                    onAutoAnchor={() => {
                      const allMembers = selectedFrameTargets.flatMap(
                        (t) => t.memberStations
                      );
                      const bestAnchor = suggestBestBoxLabelAnchor(
                        allMembers,
                        paths
                      );
                      updateTransferFrameLabel(
                        selectedTransferFrame.id,
                        { anchor: bestAnchor, offsetX: 0, offsetY: 0 },
                        true
                      );
                    }}
                  />
                )}

                <div className="micro-tip">
                  關閉共名時各站保留獨立名稱（如異名站外轉乘）；使用橡皮擦 (E) 點擊框線或通道可直接移除此轉乘框。
                </div>
              </section>
            )}

            {/* 0V-Multi. 選取模式下多選車站／站群（Shift 點選或框選）快捷合併與建立轉乘框卡片 */}
            {multiSelectEntityIds.length >= 2 && (
              <section className="panel-section context-card is-teal-card">
                <div className="panel-heading">
                  <span>
                    已多選 {multiSelectEntityIds.length} 個車站項目
                  </span>
                </div>
                <div className="demo-actions-row">
                  <button
                    id="btn-multiselect-merge"
                    type="button"
                    className="primary-full-btn is-teal"
                    onClick={() => mergeStations(multiSelectStationIds)}
                  >
                    <Combine size={13} />
                    <span>合併多連站</span>
                  </button>
                  <button
                    id="btn-multiselect-transfer"
                    type="button"
                    className="primary-full-btn is-violet"
                    onClick={() => createTransferFrame(multiSelectEntityIds)}
                  >
                    <Frame size={13} />
                    <span>建立轉乘框</span>
                  </button>
                </div>
                <div className="micro-tip">
                  按住 Shift 點選或拖曳空白區框選多個車站即可快速合併或建立轉乘框；按 Delete 可刪除。
                </div>
              </section>
            )}

            {/* 0G. 選中單一合併車站（StationGroup）編輯卡片 */}
            {selectedGroup && (
              <section className="panel-section context-card">
                <div className="panel-heading">
                  <span>
                    合併車站（{selectedGroupMembers.length} 連站
                    {selectedGroupGeometry &&
                    selectedGroupGeometry.anchors.length >
                      selectedGroupMembers.length
                      ? ` · ${selectedGroupGeometry.anchors.length} 軌`
                      : ''}{' '}
                    · {selectedGroupIsPill ? '平滑膠囊' : '純向量聯集'}）
                  </span>
                  <button
                    type="button"
                    className="row-icon-btn is-danger"
                    title="刪除此合併站群與其成員車站 (Delete)"
                    onClick={() => deleteStationGroup(selectedGroup.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>

                {/* 自動彙整經過該合併站的所有路線與各自車站編號 */}
                {selectedGroupPassingLines.length > 0 ? (
                  <div className="station-line-codes-box">
                    <div className="station-line-codes-header">
                      <span>各路線車站編號</span>
                      <span className="station-line-codes-hint">留空顯示路線代號</span>
                    </div>
                    <div className="station-line-codes-list">
                      {selectedGroupPassingLines.map((l) => {
                        const fallbackPlaceholder = (
                          l.code.trim() || l.name.slice(0, 2)
                        ).toUpperCase();
                        return (
                          <div key={l.id} className="station-line-code-row">
                            <span
                              className="line-code-chip"
                              style={{
                                backgroundColor: l.color,
                                color: getContrastTextColor(l.color),
                              }}
                            >
                              {l.code || '—'}
                            </span>
                            <span className="station-line-code-name">
                              {l.name.split('（')[0]}
                            </span>
                            <input
                              type="text"
                              className="text-input mono-input station-line-code-input"
                              maxLength={6}
                              placeholder={fallbackPlaceholder}
                              value={getGroupLineCodeInputValue(l)}
                              onChange={(e) =>
                                setStationGroupLineCode(
                                  selectedGroup.id,
                                  l.id,
                                  e.target.value,
                                  false
                                )
                              }
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <span className="micro-tip">多連獨立站（尚未壓於路線上）</span>
                )}

                {/* 若合併站群內含共線成員站，直接提供各共線成員之停靠軌道快速切換（免解散重併） */}
                {selectedGroupCompositeMembers.length > 0 && (
                  <div className="composite-station-box">
                    {selectedGroupCompositeMembers.map(
                      ({ station: memberSt, layout: compLayout }, mIdx) => {
                        const activeSet = new Set(
                          compLayout.stoppedLanes.map((sl) => sl.id)
                        );
                        return (
                          <div
                            key={`grp-comp-${memberSt.id}`}
                            className="stacked-field"
                          >
                            <div className="field-row">
                              <span>
                                共線成員
                                {selectedGroupCompositeMembers.length > 1
                                  ? ` #${mIdx + 1}`
                                  : ''}
                                停靠軌道
                              </span>
                              {compLayout.hasBypassLanes && (
                                <button
                                  type="button"
                                  className="link-reset-btn"
                                  onClick={() =>
                                    updateStation(
                                      memberSt.id,
                                      { stoppedLaneIds: undefined },
                                      true
                                    )
                                  }
                                >
                                  全軌停靠
                                </button>
                              )}
                            </div>
                            <div className="chip-row">
                              {compLayout.allVisibleLanes.map((lane, idx) => {
                                const isStopped = activeSet.has(lane.id);
                                const isLastStopped =
                                  isStopped && activeSet.size <= 1;

                                const handleToggleLane = () => {
                                  if (isLastStopped) return;
                                  const nextSet = new Set(activeSet);
                                  if (isStopped) nextSet.delete(lane.id);
                                  else nextSet.add(lane.id);

                                  const allChecked =
                                    compLayout.allVisibleLanes.every((l) =>
                                      nextSet.has(l.id)
                                    );
                                  updateStation(
                                    memberSt.id,
                                    {
                                      stoppedLaneIds: allChecked
                                        ? undefined
                                        : Array.from(nextSet),
                                    },
                                    true
                                  );
                                };

                                return (
                                  <button
                                    key={`grp-stop-lane-${memberSt.id}-${lane.id}`}
                                    type="button"
                                    className={`composite-stop-chip ${
                                      isStopped ? 'is-stopped' : 'is-bypass'
                                    }`}
                                    disabled={isLastStopped}
                                    title={
                                      isLastStopped
                                        ? '至少須保留一條停靠軌道'
                                        : isStopped
                                          ? '點擊設為過站不停（合併膠囊將自動排除此軌）'
                                          : '點擊恢復於此站停靠'
                                    }
                                    onClick={handleToggleLane}
                                  >
                                    <span
                                      className="composite-line-dot"
                                      style={{ backgroundColor: lane.line.color }}
                                    />
                                    <span>
                                      #{idx + 1} {lane.line.code || lane.line.name}
                                    </span>
                                    <span className="composite-stop-flag">
                                      {isStopped ? '停' : '過'}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      }
                    )}
                  </div>
                )}

                {/* 內部呈現三樣式 */}
                <div className="stacked-field">
                  <span>膠囊內部樣式</span>
                  <div className="chip-row">
                    {GROUP_INNER_STYLE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`mini-chip ${
                          selectedGroup.innerStyle === opt.value ? 'is-active' : ''
                        }`}
                        onClick={() =>
                          updateStationGroup(
                            selectedGroup.id,
                            { innerStyle: opt.value },
                            true
                          )
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 外框色／底色 */}
                <div className="dual-color-row">
                  <label className="field-row">
                    <span className="field-label">膠囊外框色</span>
                    <span className="color-input-btn">
                      <input
                        type="color"
                        value={selectedGroup.borderColor}
                        onChange={(e) =>
                          updateStationGroup(
                            selectedGroup.id,
                            { borderColor: e.target.value },
                            false
                          )
                        }
                      />
                      <span>{selectedGroup.borderColor.toUpperCase()}</span>
                    </span>
                  </label>
                  <label className="field-row">
                    <span className="field-label">膠囊底色</span>
                    <span className="color-input-btn">
                      <input
                        type="color"
                        value={selectedGroup.fillColor}
                        onChange={(e) =>
                          updateStationGroup(
                            selectedGroup.id,
                            { fillColor: e.target.value },
                            false
                          )
                        }
                      />
                      <span>{selectedGroup.fillColor.toUpperCase()}</span>
                    </span>
                  </label>
                </div>

                {/* 共用站名完整排版控制 */}
                <LabelEditorControls
                  label={selectedGroup.label}
                  settings={settings}
                  idPrefix="group"
                  mainNameTitle="共用車站名稱"
                  onPatch={(patch, recordHistory) =>
                    updateStationGroupLabel(selectedGroup.id, patch, recordHistory)
                  }
                  onAutoAnchor={() => {
                    const bestAnchor = suggestBestBoxLabelAnchor(
                      selectedGroupGeometry
                        ? selectedGroupGeometry.anchors
                        : selectedGroupMembers,
                      paths
                    );
                    updateStationGroupLabel(
                      selectedGroup.id,
                      { anchor: bestAnchor, offsetX: 0, offsetY: 0 },
                      true
                    );
                  }}
                />

                <button
                  id="btn-unmerge-group"
                  type="button"
                  className="secondary-btn"
                  style={{ width: '100%' }}
                  onClick={() => unmergeStationGroup(selectedGroup.id)}
                >
                  <Ungroup size={13} />
                  <span>取消合併（拆回 {selectedGroupMembers.length} 座單站）</span>
                </button>

                <div className="micro-tip">
                  在選取模式下可直接拖曳整組膠囊平移；若用橡皮擦點擊內部單站，剩餘少於 2 站時會自動拆回單站。
                </div>
              </section>
            )}

            {/* 0A. 選中單一車站時顯示車站編輯卡片 */}
            {selectedStation && (
              <section
                className={`panel-section context-card ${
                  selectedStationCompositeLayout &&
                  !selectedStationCompositeLayout.isSingleStoppedLane &&
                  selectedStationCompositeLayout.mode !== 'single'
                    ? 'is-indigo-card'
                    : ''
                }`}
              >
                <div className="panel-heading">
                  <span>
                    {selectedStationCompositeLayout
                      ? selectedStationCompositeLayout.isSingleStoppedLane
                        ? '編輯共線車站（單軌停靠）'
                        : selectedStationCompositeLayout.mode !== 'single'
                          ? `編輯共線車站（${
                              selectedStationCompositeLayout.mode === 'dotted-pill'
                                ? '圓點膠囊'
                                : '無圓點膠囊'
                            }）`
                          : '編輯車站（1×1）'
                      : '編輯車站（1×1）'}
                    {!selectedStationCompositeLayout &&
                    selectedStationPassingLines.length >= 2
                      ? ' · 共點轉乘'
                      : ''}
                  </span>
                  <button
                    type="button"
                    className="row-icon-btn is-danger"
                    title="刪除此車站 (Delete)"
                    onClick={() => deleteStation(selectedStation.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>

                {/* 站名與各經過路線車站編號 */}
                {selectedStationPassingLines.length > 0 ? (
                  <>
                    <label className="stacked-field">
                      <span>車站名稱</span>
                      <input
                        id="input-station-name"
                        type="text"
                        className="text-input"
                        value={selectedStation.label.name}
                        onChange={(e) =>
                          updateStationLabel(
                            selectedStation.id,
                            { name: e.target.value },
                            false
                          )
                        }
                      />
                    </label>

                    <div className="station-line-codes-box">
                      <div className="station-line-codes-header">
                        <span>各路線車站編號</span>
                        <span className="station-line-codes-hint">
                          {selectedStationPassingLines.length >= 2
                            ? '可調整顯示順序 · 留空顯示路線代號'
                            : '留空顯示路線代號'}
                        </span>
                      </div>
                      <div className="station-line-codes-list">
                        {selectedStationPassingLines.map((l, idx) => {
                          const fallbackPlaceholder = (
                            l.code.trim() || l.name.slice(0, 2)
                          ).toUpperCase();
                          const storedVal = getStationStoredLineCode(
                            selectedStation,
                            l,
                            selectedStationPassingLines
                          );
                          const moveOrder = (targetIdx: number) => {
                            if (
                              targetIdx < 0 ||
                              targetIdx >= selectedStationPassingLines.length
                            ) {
                              return;
                            }
                            const nextOrder = selectedStationPassingLines.map(
                              (item) => item.id
                            );
                            [nextOrder[idx], nextOrder[targetIdx]] = [
                              nextOrder[targetIdx],
                              nextOrder[idx],
                            ];
                            reorderStationLineCodes(selectedStation.id, nextOrder);
                          };

                          return (
                            <div key={l.id} className="station-line-code-row">
                              <span
                                className="line-code-chip"
                                style={{
                                  backgroundColor: l.color,
                                  color: getContrastTextColor(l.color),
                                }}
                              >
                                {l.code || '—'}
                              </span>
                              <span className="station-line-code-name">
                                {l.name.split('（')[0]}
                              </span>
                              <input
                                id={
                                  idx === 0
                                    ? 'input-station-code'
                                    : `input-station-code-${l.id}`
                                }
                                type="text"
                                className="text-input mono-input station-line-code-input"
                                maxLength={6}
                                placeholder={fallbackPlaceholder}
                                value={storedVal}
                                onChange={(e) =>
                                  setStationLineCode(
                                    selectedStation.id,
                                    l.id,
                                    e.target.value,
                                    false
                                  )
                                }
                              />
                              {selectedStationPassingLines.length >= 2 && (
                                <div className="station-line-code-order">
                                  <button
                                    type="button"
                                    className="row-icon-btn is-compact"
                                    title="移至前一位（方格上方／徽章左側）"
                                    disabled={idx === 0}
                                    onClick={() => moveOrder(idx - 1)}
                                  >
                                    <ArrowUp size={11} />
                                  </button>
                                  <button
                                    type="button"
                                    className="row-icon-btn is-compact"
                                    title="移至後一位（方格下方／徽章右側）"
                                    disabled={
                                      idx === selectedStationPassingLines.length - 1
                                    }
                                    onClick={() => moveOrder(idx + 1)}
                                  >
                                    <ArrowDown size={11} />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="micro-tip">
                      獨立車站（尚未壓於任何路線上）
                    </span>
                    <div className="name-code-grid">
                      <label className="stacked-field">
                        <span>車站名稱</span>
                        <input
                          id="input-station-name"
                          type="text"
                          className="text-input"
                          value={selectedStation.label.name}
                          onChange={(e) =>
                            updateStationLabel(
                              selectedStation.id,
                              { name: e.target.value },
                              false
                            )
                          }
                        />
                      </label>
                      <label className="stacked-field">
                        <span>編號</span>
                        <input
                          id="input-station-code"
                          type="text"
                          className="text-input mono-input"
                          maxLength={6}
                          value={selectedStation.badgeCode}
                          onChange={(e) =>
                            updateStation(
                              selectedStation.id,
                              { badgeCode: e.target.value.toUpperCase() },
                              false
                            )
                          }
                        />
                      </label>
                    </div>
                  </>
                )}

                {/* 共線車站專屬外觀與停靠軌道設定（當車站位於多軌共線上時顯示） */}
                {selectedStationCompositeLayout && (
                  <div className="composite-station-box">
                    {!selectedStationCompositeLayout.isSingleStoppedLane && (
                      <div className="stacked-field">
                        <span>共線膠囊外觀</span>
                        <div className="chip-row">
                          {(
                            [
                              { value: 'dotted-pill', label: '圓點膠囊（預設）' },
                              { value: 'clean-pill', label: '無圓點膠囊' },
                              { value: 'single', label: '退回單點' },
                            ] as const
                          ).map((opt) => {
                            const curMode =
                              selectedStation.compositeMode ?? 'dotted-pill';
                            return (
                              <button
                                key={`comp-st-mode-${opt.value}`}
                                id={`btn-station-comp-mode-${opt.value}`}
                                type="button"
                                className={`mini-chip ${
                                  curMode === opt.value ? 'is-active' : ''
                                }`}
                                onClick={() =>
                                  updateStation(
                                    selectedStation.id,
                                    {
                                      compositeMode:
                                        opt.value === 'dotted-pill'
                                          ? undefined
                                          : opt.value,
                                    },
                                    true
                                  )
                                }
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="stacked-field">
                      <div className="field-row">
                        <span>停靠軌道（支援快慢車過站不停）</span>
                        {selectedStationCompositeLayout.hasBypassLanes && (
                          <button
                            type="button"
                            className="link-reset-btn"
                            onClick={() =>
                              updateStation(
                                selectedStation.id,
                                { stoppedLaneIds: undefined },
                                true
                              )
                            }
                          >
                            全軌停靠
                          </button>
                        )}
                      </div>
                      <div className="chip-row">
                        {selectedStationCompositeLayout.allVisibleLanes.map(
                          (lane, idx) => {
                            const activeSet = new Set(
                              selectedStationCompositeLayout.stoppedLanes.map(
                                (sl) => sl.id
                              )
                            );
                            const isStopped = activeSet.has(lane.id);
                            const isLastStopped =
                              isStopped && activeSet.size <= 1;

                            const handleToggleLane = () => {
                              if (isLastStopped) return;
                              const nextSet = new Set(activeSet);
                              if (isStopped) nextSet.delete(lane.id);
                              else nextSet.add(lane.id);

                              const allChecked =
                                selectedStationCompositeLayout.allVisibleLanes.every(
                                  (l) => nextSet.has(l.id)
                                );
                              updateStation(
                                selectedStation.id,
                                {
                                  stoppedLaneIds: allChecked
                                    ? undefined
                                    : Array.from(nextSet),
                                },
                                true
                              );
                            };

                            return (
                              <button
                                key={`stop-lane-${lane.id}`}
                                type="button"
                                className={`composite-stop-chip ${
                                  isStopped ? 'is-stopped' : 'is-bypass'
                                }`}
                                disabled={isLastStopped}
                                title={
                                  isLastStopped
                                    ? '至少須保留一條停靠軌道'
                                    : isStopped
                                      ? '點擊設為過站不停（不繪製停靠圓點）'
                                      : '點擊恢復於此站停靠'
                                }
                                onClick={handleToggleLane}
                              >
                                <span
                                  className="composite-line-dot"
                                  style={{ backgroundColor: lane.line.color }}
                                />
                                <span>
                                  #{idx + 1} {lane.line.code || lane.line.name}
                                </span>
                                <span className="composite-stop-flag">
                                  {isStopped ? '停' : '過'}
                                </span>
                              </button>
                            );
                          }
                        )}
                      </div>
                      {selectedStationCompositeLayout.isSingleStoppedLane && (
                        <div className="micro-tip">
                          目前僅停靠單一軌道，自動偏移至該軌中心並以單站樣式依軌寬縮放；勾選第 2 條軌道即恢復共線膠囊。
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 8 種 1×1 車站視覺樣式（非共線站、單軌停靠或切換至「退回單點」時顯示） */}
                {(!selectedStationCompositeLayout ||
                  selectedStationCompositeLayout.mode === 'single' ||
                  selectedStationCompositeLayout.isSingleStoppedLane) && (
                  <div className="stacked-field">
                    <span>車站外觀樣式</span>
                    <div className="chip-row">
                      {STATION_STYLE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          className={`mini-chip ${
                            selectedStation.style === opt.value ? 'is-active' : ''
                          }`}
                          onClick={() =>
                            updateStation(
                              selectedStation.id,
                              { style: opt.value },
                              true
                            )
                          }
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* 車站層級角色 */}
                <div className="stacked-field">
                  <span>站點層級</span>
                  <div className="chip-row">
                    {STATION_ROLE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`mini-chip ${
                          selectedStation.role === opt.value ? 'is-active' : ''
                        }`}
                        onClick={() =>
                          updateStation(
                            selectedStation.id,
                            { role: opt.value },
                            true
                          )
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 單站完整站名排版控制 */}
                <LabelEditorControls
                  label={selectedStation.label}
                  settings={settings}
                  idPrefix="station"
                  showMainNameInput={false}
                  onPatch={(patch, recordHistory) =>
                    updateStationLabel(selectedStation.id, patch, recordHistory)
                  }
                  onAutoAnchor={() => {
                    const bestAnchor = suggestBestLabelAnchor(
                      selectedStation,
                      paths
                    );
                    updateStationLabel(
                      selectedStation.id,
                      { anchor: bestAnchor, offsetX: 0, offsetY: 0 },
                      true
                    );
                  }}
                />

                <div className="micro-tip">
                  拖曳車站會自動沿線滑動（按住 Shift 脫離路線）；按住站名文字可直接微調站名位置。
                </div>
              </section>
            )}

            {/* 0B. 啟用放置車站工具 (S) 時顯示預設樣式筆刷 */}
            {state.activeTool === 'station' && (
              <section className="panel-section context-card">
                <div className="panel-heading">
                  <span>放站工具（S）預設樣式</span>
                </div>
                <div className="chip-row">
                  {STATION_STYLE_OPTIONS.map((opt) => (
                    <button
                      key={`def-${opt.value}`}
                      type="button"
                      className={`mini-chip ${
                        state.defaultStationStyle === opt.value ? 'is-active' : ''
                      }`}
                      onClick={() => setDefaultStationStyle(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div className="micro-tip">
                  移近既有線路即自動吸附線上格點放站，不切斷底層路線並自動避讓站名方向。
                </div>
              </section>
            )}

            {/* 0C. 選中單一路徑時顯示局部編輯卡片（共線調適、單線自由寬度、道岔方向、單段覆寫、環線、刪除） */}
            {selectedPath && (
              <section
                className={`panel-section context-card ${
                  selectedPathCompositeSpec ? 'is-indigo-card' : ''
                }`}
              >
                <div className="panel-heading">
                  <span>
                    {selectedPathCompositeSpec ? '已選取共線路徑' : '已選取路徑'}（
                    {selectedPath.points.length} 頂點
                    {!selectedPathCompositeSpec && selectedSegIdx != null
                      ? ` · 第 ${selectedSegIdx + 1} 段`
                      : ''}
                    ）
                  </span>
                  <button
                    type="button"
                    className="row-icon-btn is-danger"
                    title="刪除此段路徑 (Delete)"
                    onClick={() => deletePath(selectedPath.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>

                {/* 共線摘要列或進入共線調適入口鍵 */}
                {selectedPathCompositeSpec ? (
                  <>
                    <div className="composite-path-summary">
                      <div className="composite-tpl-swatches">
                        {selectedPathCompositeSpec.lanes.map((lane) => (
                          <span
                            key={`sum-${lane.id}`}
                            className="composite-tpl-swatch-seg"
                            style={{
                              backgroundColor: lane.line.color,
                              width: `${Math.max(7, lane.widthGrid * 14)}px`,
                            }}
                          />
                        ))}
                      </div>
                      <div className="composite-tpl-info">
                        <span className="composite-tpl-name">
                          {selectedPathCompositeSpec.lanes
                            .map((l) => l.line.code || l.line.name)
                            .join(' ＋ ')}
                        </span>
                        <span className="composite-tpl-meta">
                          總寬 {selectedPathCompositeSpec.totalWidthGrid.toFixed(2)} 格 ·{' '}
                          {selectedPathCompositeSpec.isLinkedToTemplate
                            ? `連動：${selectedPathCompositeSpec.templateName}`
                            : '獨立共線'}
                        </span>
                      </div>
                    </div>
                    <button
                      id="btn-selected-path-composite"
                      type="button"
                      className="composite-entry-btn is-solid"
                      onClick={() => openCompositeTuningForPath(selectedPath.id)}
                    >
                      <Layers size={14} />
                      <span>展開共線調適</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      id="btn-selected-path-composite"
                      type="button"
                      className="composite-entry-btn"
                      onClick={() => openCompositeTuningForPath(selectedPath.id)}
                    >
                      <Layers size={14} />
                      <span>共線調適（組合多線／同線雙軌）</span>
                    </button>

                    {/* 單線個別路徑自由寬度調整（讓同線不同路段可自由寬窄變化） */}
                    <div className="stacked-field">
                      <div className="field-row">
                        <span>本段單線自由寬度</span>
                        {selectedPath.widthOverride !== undefined && (
                          <button
                            type="button"
                            className="link-reset-btn"
                            onClick={() =>
                              setPathWidthOverride(selectedPath.id, undefined, true)
                            }
                          >
                            恢復路線預設
                          </button>
                        )}
                      </div>
                      <div className="range-group">
                        <input
                          type="range"
                          min={MIN_SINGLE_PATH_WIDTH}
                          max={MAX_SINGLE_PATH_WIDTH}
                          step={0.05}
                          value={
                            selectedPath.widthOverride ??
                            lines[selectedPath.lineId]?.width ??
                            1
                          }
                          onChange={(e) =>
                            setPathWidthOverride(
                              selectedPath.id,
                              parseFloat(e.target.value),
                              false
                            )
                          }
                        />
                        <span className="mono-val">
                          {(
                            selectedPath.widthOverride ??
                            lines[selectedPath.lineId]?.width ??
                            1
                          ).toFixed(2)}{' '}
                          格
                        </span>
                      </div>
                      <div className="chip-row">
                        {SINGLE_PATH_WIDTH_PRESETS.map((presetW) => {
                          const curW =
                            selectedPath.widthOverride ??
                            lines[selectedPath.lineId]?.width ??
                            1;
                          return (
                            <button
                              key={`path-w-${presetW}`}
                              type="button"
                              className={`mini-chip ${
                                selectedPath.widthOverride !== undefined &&
                                Math.abs(curW - presetW) < 0.01
                                  ? 'is-active'
                                  : ''
                              }`}
                              onClick={() =>
                                setPathWidthOverride(selectedPath.id, presetW, true)
                              }
                            >
                              {presetW}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}

                {selectedPath.points.length >= 3 && (
                  <div className="field-row">
                    <span className="field-label">閉合為環狀線</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(selectedPath.closed)}
                      className={`toggle-switch ${selectedPath.closed ? 'is-on' : ''}`}
                      onClick={() =>
                        updatePath(
                          selectedPath.id,
                          { closed: !selectedPath.closed },
                          true
                        )
                      }
                    />
                  </div>
                )}

                {!selectedPathCompositeSpec && selectedPath.startJunction && (
                  <div className="stacked-field">
                    <span>起點純線路道岔方向</span>
                    <div className="chip-row">
                      {JUNCTION_MODE_OPTIONS.map((opt) => (
                        <button
                          key={`sj-${opt.value}`}
                          type="button"
                          className={`mini-chip ${
                            selectedPath.startJunction?.turnMode === opt.value
                              ? 'is-active'
                              : ''
                          }`}
                          onClick={() =>
                            updatePath(
                              selectedPath.id,
                              {
                                startJunction: {
                                  ...selectedPath.startJunction!,
                                  turnMode: opt.value,
                                },
                              },
                              true
                            )
                          }
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {!selectedPathCompositeSpec && selectedPath.endJunction && (
                  <div className="stacked-field">
                    <span>終點純線路道岔方向</span>
                    <div className="chip-row">
                      {JUNCTION_MODE_OPTIONS.map((opt) => (
                        <button
                          key={`ej-${opt.value}`}
                          type="button"
                          className={`mini-chip ${
                            selectedPath.endJunction?.turnMode === opt.value
                              ? 'is-active'
                              : ''
                          }`}
                          onClick={() =>
                            updatePath(
                              selectedPath.id,
                              {
                                endJunction: {
                                  ...selectedPath.endJunction!,
                                  turnMode: opt.value,
                                },
                              },
                              true
                            )
                          }
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {!selectedPathCompositeSpec && selectedSegIdx != null && (
                  <div className="stacked-field">
                    <div className="field-row">
                      <span>第 {selectedSegIdx + 1} 段局部樣式覆寫</span>
                      {activeSegmentOverride && (
                        <button
                          type="button"
                          className="link-reset-btn"
                          onClick={() =>
                            setSegmentOverride(selectedPath.id, selectedSegIdx, null)
                          }
                        >
                          恢復預設
                        </button>
                      )}
                    </div>
                    <div className="chip-row">
                      <button
                        type="button"
                        className={`mini-chip ${!activeSegmentOverride?.style ? 'is-active' : ''}`}
                        onClick={() =>
                          setSegmentOverride(selectedPath.id, selectedSegIdx, {
                            ...(activeSegmentOverride ?? {}),
                            style: undefined,
                          })
                        }
                      >
                        跟隨路線
                      </button>
                      {STYLE_OPTIONS.map((opt) => (
                        <button
                          key={`seg-st-${opt.value}`}
                          type="button"
                          className={`mini-chip ${
                            activeSegmentOverride?.style === opt.value ? 'is-active' : ''
                          }`}
                          onClick={() =>
                            setSegmentOverride(selectedPath.id, selectedSegIdx, {
                              ...(activeSegmentOverride ?? {}),
                              style: opt.value,
                            })
                          }
                        >
                          {STYLE_LABELS[opt.value]}
                        </button>
                      ))}
                    </div>

                    <div className="chip-row">
                      <button
                        type="button"
                        className={`mini-chip ${!activeSegmentOverride?.width ? 'is-active' : ''}`}
                        onClick={() =>
                          setSegmentOverride(selectedPath.id, selectedSegIdx, {
                            ...(activeSegmentOverride ?? {}),
                            width: undefined,
                          })
                        }
                      >
                        原寬度
                      </button>
                      {WIDTH_OPTIONS.map((opt) => (
                        <button
                          key={`seg-w-${opt.value}`}
                          type="button"
                          className={`mini-chip ${
                            activeSegmentOverride?.width === opt.value ? 'is-active' : ''
                          }`}
                          onClick={() =>
                            setSegmentOverride(selectedPath.id, selectedSegIdx, {
                              ...(activeSegmentOverride ?? {}),
                              width: opt.value,
                            })
                          }
                        >
                          {opt.label} 格
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="micro-tip">
                  拖曳頂點改位置 · 雙擊頂點刪除 · 拖曳菱形中點拉出新彎 · 按住直線段整段平移
                </div>
              </section>
            )}

            {/* 1. 路線圖層清單（上層在上、下層在下） */}
            <section className="panel-section">
              <div className="panel-heading">
                <span>路線圖層（上 → 下）</span>
                <button
                  id="btn-add-line"
                  type="button"
                  className="mini-action-btn is-primary"
                  onClick={addLine}
                  title="新增一條路線"
                >
                  <Plus size={13} />
                  <span>新增路線</span>
                </button>
              </div>

              <div className="line-list">
                {displayLines.map((line, idx) => {
                  const isSelected = activeLine?.id === line.id;
                  const count = pathCountByLine[line.id] ?? 0;
                  return (
                    <div
                      key={line.id}
                      className={`line-row ${isSelected ? 'is-selected' : ''} ${
                        !line.visible ? 'is-hidden' : ''
                      }`}
                      onClick={() => setActiveLineId(line.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setActiveLineId(line.id);
                        }
                      }}
                    >
                      {renderLinePreviewSwatch(line)}

                      <div className="line-row-info">
                        <span className="line-row-name">{line.name}</span>
                        <span className="line-row-meta">
                          {STYLE_LABELS[line.style]} · {line.width}格
                          {count > 0 ? ` · ${count}段` : ''}
                        </span>
                      </div>

                      <span
                        className="line-code-chip"
                        style={{ backgroundColor: line.color }}
                      >
                        {line.code || '—'}
                      </span>

                      <div
                        className="line-row-actions"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className="row-icon-btn"
                          title="以此路線創建共線模板"
                          onClick={() => createCompositeTemplate(line.id, true)}
                        >
                          <Layers size={13} />
                        </button>
                        <button
                          type="button"
                          className="row-icon-btn"
                          title={line.visible ? '隱藏此路線' : '顯示此路線'}
                          onClick={() =>
                            updateLine(line.id, { visible: !line.visible }, false)
                          }
                        >
                          {line.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                        </button>
                        <button
                          type="button"
                          className="row-icon-btn"
                          title="移至上一層（較上方繪製）"
                          disabled={idx === 0}
                          onClick={() => moveLineOrder(line.id, 'up')}
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          className="row-icon-btn"
                          title="移至下一層（較下方繪製）"
                          disabled={idx === displayLines.length - 1}
                          onClick={() => moveLineOrder(line.id, 'down')}
                        >
                          <ArrowDown size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 2. 選中路線樣式編輯器 */}
            {activeLine ? (
              <section className="panel-section">
                <div className="panel-heading">
                  <span>編輯路線屬性</span>
                  <div className="inline-actions">
                    <button
                      id="btn-duplicate-line"
                      type="button"
                      className="row-icon-btn"
                      title="複製此路線設定"
                      onClick={() => duplicateLine(activeLine.id)}
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      id="btn-delete-line"
                      type="button"
                      className="row-icon-btn is-danger"
                      title="刪除此路線與其全部路徑"
                      disabled={displayLines.length <= 1}
                      onClick={() => deleteLine(activeLine.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {/* 名稱與代號 */}
                <div className="name-code-grid">
                  <label className="stacked-field">
                    <span>路線名稱</span>
                    <input
                      id="input-line-name"
                      type="text"
                      className="text-input"
                      value={activeLine.name}
                      onChange={(e) =>
                        updateLine(activeLine.id, { name: e.target.value }, false)
                      }
                    />
                  </label>
                  <label className="stacked-field">
                    <span>代號</span>
                    <input
                      id="input-line-code"
                      type="text"
                      className="text-input mono-input"
                      maxLength={6}
                      value={activeLine.code}
                      onChange={(e) =>
                        updateLine(
                          activeLine.id,
                          { code: e.target.value.toUpperCase() },
                          false
                        )
                      }
                    />
                  </label>
                </div>

                {/* 路線副名稱（英文／外語，供圖例雙語顯示） */}
                <label className="stacked-field">
                  <span>路線副名稱（英文／外語，供圖例雙語顯示）</span>
                  <input
                    id="input-line-subname"
                    type="text"
                    className="text-input"
                    placeholder="例如 Bannan Line（選填）"
                    value={activeLine.subName ?? ''}
                    onChange={(e) =>
                      updateLine(activeLine.id, { subName: e.target.value }, false)
                    }
                  />
                </label>

                {/* 線路寬度：1.0 / 0.85 / 0.7 / 0.5 */}
                <div className="stacked-field">
                  <span>線路寬度（以 1 格網格為基準）</span>
                  <div className="width-selector-grid">
                    {WIDTH_OPTIONS.map((opt) => {
                      const isActive = activeLine.width === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          className={`width-option-btn ${isActive ? 'is-active' : ''}`}
                          onClick={() =>
                            updateLine(activeLine.id, { width: opt.value }, true)
                          }
                        >
                          <span
                            className="width-bar-sample"
                            style={{
                              height: `${Math.round(opt.value * 10)}px`,
                              backgroundColor: activeLine.color,
                            }}
                          />
                          <span className="width-option-num">{opt.label}</span>
                          <span className="width-option-hint">{opt.hint}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 線路樣式：純色 / 雙色鐵路 / 空心雙線 / 虛線 */}
                <div className="stacked-field">
                  <span>線路樣式</span>
                  <div className="style-selector-grid">
                    {STYLE_OPTIONS.map((opt) => {
                      const isActive = activeLine.style === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          className={`style-option-btn ${isActive ? 'is-active' : ''}`}
                          onClick={() =>
                            updateLine(activeLine.id, { style: opt.value }, true)
                          }
                        >
                          <span className="style-option-title">{opt.label}</span>
                          <span className="style-option-desc">{opt.desc}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 雙色相間鐵路專屬設定 */}
                {activeLine.style === 'striped' && (
                  <div className="subcard">
                    <div className="subcard-title">鐵路雙色相間快速預設</div>
                    <div className="railway-preset-row">
                      {RAILWAY_STRIPE_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          className="railway-preset-chip"
                          title={preset.label}
                          onClick={() =>
                            updateLine(
                              activeLine.id,
                              {
                                color: preset.color,
                                secondaryColor: preset.secondaryColor,
                                outlineColor: preset.outlineColor,
                              },
                              true
                            )
                          }
                        >
                          <span
                            className="railway-preset-bar"
                            style={{
                              borderColor: preset.outlineColor,
                              background: `repeating-linear-gradient(90deg, ${preset.color} 0 9px, ${preset.secondaryColor} 9px 18px)`,
                            }}
                          />
                          <span>{preset.label.split('（')[0]}</span>
                        </button>
                      ))}
                    </div>

                    <div className="dual-color-row">
                      <label className="field-row">
                        <span className="field-label">相間副色</span>
                        <span className="color-input-btn">
                          <input
                            type="color"
                            value={activeLine.secondaryColor}
                            onChange={(e) =>
                              updateLine(
                                activeLine.id,
                                { secondaryColor: e.target.value },
                                false
                              )
                            }
                          />
                          <span>{activeLine.secondaryColor.toUpperCase()}</span>
                        </span>
                      </label>

                      <label className="field-row">
                        <span className="field-label">鐵軌外框</span>
                        <span className="color-input-btn">
                          <input
                            type="color"
                            value={activeLine.outlineColor}
                            onChange={(e) =>
                              updateLine(
                                activeLine.id,
                                { outlineColor: e.target.value },
                                false
                              )
                            }
                          />
                          <span>{activeLine.outlineColor.toUpperCase()}</span>
                        </span>
                      </label>
                    </div>
                  </div>
                )}

                {/* 相間或虛線節距調整 */}
                {(activeLine.style === 'striped' ||
                  activeLine.style === 'dashed') && (
                  <div className="field-row">
                    <span className="field-label">
                      {activeLine.style === 'striped' ? '單色區間長度（格）' : '虛線節距'}
                    </span>
                    <div className="range-group">
                      <input
                        type="range"
                        min={0.3}
                        max={2.5}
                        step={0.1}
                        value={activeLine.stripeLength}
                        onChange={(e) =>
                          updateLine(
                            activeLine.id,
                            { stripeLength: parseFloat(e.target.value) },
                            false
                          )
                        }
                      />
                      <span className="mono-val">
                        {activeLine.stripeLength.toFixed(1)}
                      </span>
                    </div>
                  </div>
                )}

                {/* 主色取色與經典軌道色票 */}
                <div className="stacked-field">
                  <div className="field-row">
                    <span className="field-label">路線主色</span>
                    <label className="color-input-btn">
                      <input
                        id="input-line-color"
                        type="color"
                        value={activeLine.color}
                        onChange={(e) =>
                          updateLine(
                            activeLine.id,
                            { color: e.target.value },
                            false
                          )
                        }
                      />
                      <span>{activeLine.color.toUpperCase()}</span>
                    </label>
                  </div>

                  <div className="swatch-group-tabs">
                    {SWATCH_GROUPS.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        className={`swatch-tab ${swatchGroup === g.id ? 'is-active' : ''}`}
                        onClick={() => setSwatchGroup(g.id)}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>

                  <div className="swatch-grid">
                    {visibleSwatches.map((swatch) => {
                      const isMatch =
                        activeLine.color.toUpperCase() ===
                        swatch.hex.toUpperCase();
                      return (
                        <button
                          key={swatch.hex}
                          type="button"
                          className={`swatch-dot ${isMatch ? 'is-active' : ''}`}
                          style={{ backgroundColor: swatch.hex }}
                          title={`${swatch.name} (${swatch.hex})`}
                          aria-label={swatch.name}
                          onClick={() =>
                            updateLine(activeLine.id, { color: swatch.hex }, true)
                          }
                        />
                      );
                    })}
                  </div>
                </div>

                {/* 跨線立體交叉白色描邊 */}
                <div className="field-row">
                  <span
                    className="field-label"
                    title="交叉時於本路線外側加上背景色外描邊，清楚呈現上下立體跨越效果"
                  >
                    立體跨線外描邊（過橋）
                  </span>
                  <button
                    id="toggle-bridge-halo"
                    type="button"
                    role="switch"
                    aria-checked={activeLine.bridgeHalo}
                    className={`toggle-switch ${activeLine.bridgeHalo ? 'is-on' : ''}`}
                    onClick={() =>
                      updateLine(
                        activeLine.id,
                        { bridgeHalo: !activeLine.bridgeHalo },
                        true
                      )
                    }
                  />
                </div>
              </section>
            ) : null}

            {/* 快速圓角調整與示範重置 */}
            <section className="panel-section">
              <div className="field-row">
                <span className="field-label">全域轉彎圓角</span>
                <div className="range-group">
                  <input
                    id="input-corner-radius-quick"
                    type="range"
                    min={0}
                    max={1.4}
                    step={0.05}
                    value={settings.cornerRadius}
                    onChange={(e) =>
                      updateSettings(
                        { cornerRadius: parseFloat(e.target.value) },
                        false
                      )
                    }
                  />
                  <span className="mono-val">
                    {settings.cornerRadius.toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="demo-actions-row">
                <button
                  id="btn-load-showcase"
                  type="button"
                  className="secondary-btn"
                  onClick={loadShowcase}
                >
                  <Sparkles size={13} />
                  <span>重載樣式示範</span>
                </button>
                <button
                  id="btn-clear-canvas"
                  type="button"
                  className="secondary-btn"
                  onClick={clearCanvasPaths}
                >
                  <span>清空畫布</span>
                </button>
              </div>
            </section>
          </>
        ) : activeTab === 'layout' ? (
          <>
            {/* 無站交會立體交叉全域控制卡片（Phase 2B） */}
            <section className="panel-section">
              <div className="panel-heading">
                <span>無站交會立體交叉（高低關係）</span>
                <span className="tab-count">{detectedCrossings.length}</span>
              </div>

              <div className="field-row">
                <span className="field-label">自動顯示立體交叉斷開</span>
                <button
                  id="toggle-show-crossings"
                  type="button"
                  role="switch"
                  aria-checked={settings.showCrossings}
                  className={`toggle-switch ${
                    settings.showCrossings ? 'is-on' : ''
                  }`}
                  onClick={() =>
                    updateSettings(
                      { showCrossings: !settings.showCrossings },
                      true
                    )
                  }
                />
              </div>

              <div className="stacked-field">
                <span>預設交叉視覺樣式</span>
                <div className="chip-row">
                  <button
                    id="btn-crossing-default-gap"
                    type="button"
                    className={`mini-chip ${
                      settings.defaultCrossingStyle === 'gap' ? 'is-active' : ''
                    }`}
                    onClick={() =>
                      updateSettings({ defaultCrossingStyle: 'gap' }, true)
                    }
                  >
                    乾淨斷開縫隙
                  </button>
                  <button
                    id="btn-crossing-default-wings"
                    type="button"
                    className={`mini-chip ${
                      settings.defaultCrossingStyle === 'wings' ? 'is-active' : ''
                    }`}
                    onClick={() =>
                      updateSettings({ defaultCrossingStyle: 'wings' }, true)
                    }
                  >
                    高架橋翼線
                  </button>
                </div>
              </div>

              <div className="field-row">
                <span className="field-label">預設斷開縫隙（格）</span>
                <div className="range-group">
                  <input
                    id="input-crossing-gap"
                    type="range"
                    min={0.08}
                    max={0.45}
                    step={0.02}
                    value={settings.crossingGap}
                    onChange={(e) =>
                      updateSettings(
                        { crossingGap: parseFloat(e.target.value) },
                        false
                      )
                    }
                  />
                  <span className="mono-val">
                    {settings.crossingGap.toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="demo-actions-row">
                <button
                  id="btn-open-crossing-tool"
                  type="button"
                  className="secondary-btn"
                  onClick={() => {
                    setTool('crossing');
                    setActiveTab('lines');
                  }}
                >
                  <ArrowUpDown size={13} />
                  <span>切換立體交叉工具 (O)</span>
                </button>
                {customCrossingCount > 0 && (
                  <button
                    id="btn-reset-all-crossings"
                    type="button"
                    className="secondary-btn"
                    onClick={resetAllCrossingOverrides}
                  >
                    <span>重設 {customCrossingCount} 處自訂</span>
                  </button>
                )}
              </div>

              <div className="micro-tip">
                凡兩條路線交叉且無車站處自動顯示高低斷開（置站即自動消失）；按 O 點一下交會點 ⇅ 標記即可個別反轉誰上誰下，完全透出底圖與網格。
              </div>
            </section>

            {/* 8 方位水域與地理底圖圖層管理（Phase 2C） */}
            <section className="panel-section">
              <div className="panel-heading">
                <span>8 方位水域與地理底圖（工具 W）</span>
                <span className="tab-count">{displayBackdrops.length}</span>
              </div>

              <div className="field-row">
                <span
                  className="field-label"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  title="鎖定後在選取／框選／橡皮擦模式下完全穿透底圖，避免編輯車站時誤拖水域"
                >
                  {settings.lockBackdrop ? <Lock size={12} /> : <Unlock size={12} />}
                  <span>鎖定底圖（防誤觸）</span>
                </span>
                <button
                  id="toggle-lock-backdrop"
                  type="button"
                  role="switch"
                  aria-checked={settings.lockBackdrop}
                  className={`toggle-switch ${
                    settings.lockBackdrop ? 'is-on' : ''
                  }`}
                  onClick={() =>
                    updateSettings(
                      { lockBackdrop: !settings.lockBackdrop },
                      false
                    )
                  }
                />
              </div>

              <button
                id="btn-open-backdrop-tool"
                type="button"
                className="secondary-btn"
                style={{ width: '100%' }}
                onClick={() => {
                  setTool('backdrop');
                  setActiveTab('lines');
                }}
              >
                <Waves size={13} />
                <span>繪製水域／河流／地理區塊 (W)</span>
              </button>

              {displayBackdrops.length > 0 ? (
                <div className="backdrop-layer-list">
                  {displayBackdrops.map((shape, idx) => {
                    const isSelected = selectedBackdrop?.id === shape.id;
                    const swatchFill = shape.followCanvasBg
                      ? settings.backgroundColor
                      : shape.fillColor;
                    const kindLabel = shape.followCanvasBg
                      ? '島嶼'
                      : shape.kind === 'river'
                        ? '河流'
                        : '區域';
                    return (
                      <div
                        key={shape.id}
                        className={`backdrop-layer-row ${
                          isSelected ? 'is-active' : ''
                        } ${!shape.visible ? 'is-hidden' : ''}`}
                        onClick={() => {
                          setTool('select');
                          setSelection({
                            pathIds: [],
                            selectedSegmentIndex: null,
                            stationIds: [],
                            groupIds: [],
                            transferFrameIds: [],
                            crossingKey: null,
                            backdropIds: [shape.id],
                          });
                          setActiveTab('lines');
                        }}
                      >
                        <div className="backdrop-layer-info">
                          <span
                            className={`backdrop-swatch-chip ${
                              shape.followCanvasBg ? 'is-island' : ''
                            }`}
                            style={{
                              backgroundColor: swatchFill,
                              borderColor: shape.borderEnabled
                                ? shape.borderColor
                                : 'rgba(100,116,139,0.45)',
                            }}
                          />
                          <span className="backdrop-layer-name">{shape.name}</span>
                          <span className="backdrop-layer-tag">{kindLabel}</span>
                        </div>
                        <div
                          className="line-row-actions"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className="row-icon-btn"
                            title={shape.visible ? '隱藏此底圖' : '顯示此底圖'}
                            onClick={() =>
                              updateBackdropShape(
                                shape.id,
                                { visible: !shape.visible },
                                true
                              )
                            }
                          >
                            {shape.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                          </button>
                          <button
                            type="button"
                            className="row-icon-btn"
                            title="上移一層（壓在下方水域之上，適合河中島）"
                            disabled={idx === 0}
                            onClick={() => moveBackdropOrder(shape.id, 'up')}
                          >
                            <ArrowUp size={12} />
                          </button>
                          <button
                            type="button"
                            className="row-icon-btn"
                            title="下移一層"
                            disabled={idx === displayBackdrops.length - 1}
                            onClick={() => moveBackdropOrder(shape.id, 'down')}
                          >
                            <ArrowDown size={12} />
                          </button>
                          <button
                            type="button"
                            className="row-icon-btn is-danger"
                            title="刪除此底圖"
                            onClick={() => deleteBackdropShape(shape.id)}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="micro-tip">
                  尚未繪製任何地理底圖。按 W 可繪製 8 方位圓角河流、海域、公園綠地與畫布底色島嶼，繪畢後可開啟上方「鎖定底圖」防誤觸。
                </div>
              )}
            </section>

            {/* 自動圖例、線網標題框與指北針（Phase 2D） */}
            <section className="panel-section">
              <div className="panel-heading">
                <span>自動圖例、標題框與指北針</span>
                <span className="tab-count">{enabledWidgetCount}/3</span>
              </div>

              <div className="widget-toggle-list">
                {(
                  [
                    {
                      key: 'legend' as MapWidgetKey,
                      label: '自動圖例',
                      sub: '自動同步可見路線 · 雙語／線寬切換',
                      icon: <List size={13} />,
                    },
                    {
                      key: 'titleBlock' as MapWidgetKey,
                      label: '線網標題框',
                      sub: '主副標題與版本說明卡',
                      icon: <Type size={13} />,
                    },
                    {
                      key: 'northArrow' as MapWidgetKey,
                      label: '指北針',
                      sub: '經典／極簡／羅盤 · 可旋轉角度',
                      icon: <Compass size={13} />,
                    },
                  ] as const
                ).map((item) => {
                  const isVisible = mapWidgets[item.key].visible;
                  const isFocused = focusedWidgetKey === item.key;
                  return (
                    <div
                      key={`w-row-${item.key}`}
                      className={`widget-toggle-row ${
                        isFocused ? 'is-active' : ''
                      }`}
                      onClick={() => {
                        setFocusedWidgetKey(item.key);
                        if (isVisible) {
                          setSelection({
                            pathIds: [],
                            selectedSegmentIndex: null,
                            stationIds: [],
                            groupIds: [],
                            transferFrameIds: [],
                            crossingKey: null,
                            backdropIds: [],
                            widgetKey: item.key,
                          });
                        }
                      }}
                    >
                      <div className="widget-toggle-main">
                        <span
                          className={`widget-toggle-icon ${
                            isVisible ? 'is-on' : ''
                          }`}
                        >
                          {item.icon}
                        </span>
                        <div className="widget-toggle-text">
                          <span className="widget-toggle-title">{item.label}</span>
                          <span className="widget-toggle-sub">{item.sub}</span>
                        </div>
                      </div>
                      <button
                        id={`toggle-widget-${item.key}`}
                        type="button"
                        role="switch"
                        aria-checked={isVisible}
                        className={`toggle-switch ${isVisible ? 'is-on' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setFocusedWidgetKey(item.key);
                          toggleWidgetVisible(item.key);
                        }}
                      />
                    </div>
                  );
                })}
              </div>

              <WidgetPropertyControls
                widgetKey={focusedWidgetKey}
                mapWidgets={mapWidgets}
                projectName={settings.projectName}
                onSnapCorner={(corner) =>
                  snapWidgetToCorner(focusedWidgetKey, corner)
                }
                onUpdateLegend={updateLegendWidget}
                onUpdateTitle={updateTitleBlock}
                onUpdateNorth={updateNorthArrow}
              />
            </section>

            {/* 地理浮水印與自由文字標註圖層管理（Phase 2E） */}
            <section className="panel-section">
              <div className="panel-heading">
                <span>地理浮水印與自由文字（工具 A）</span>
                <span className="tab-count">{displayAnnotations.length}</span>
              </div>

              <button
                id="btn-open-annotation-tool"
                type="button"
                className="secondary-btn"
                style={{ width: '100%' }}
                onClick={() => {
                  setTool('annotation');
                  setActiveTab('lines');
                }}
              >
                <Type size={13} />
                <span>放置地理浮水印／自由文字 (A)</span>
              </button>

              {displayAnnotations.length > 0 ? (
                <div className="backdrop-layer-list">
                  {displayAnnotations.map((ann) => {
                    const isSelected = selectedAnnotation?.id === ann.id;
                    const displayTitle =
                      ann.text.split('\n')[0].trim() || '文字標註';
                    return (
                      <div
                        key={ann.id}
                        className={`backdrop-layer-row ${
                          isSelected ? 'is-active' : ''
                        } ${!ann.visible ? 'is-hidden' : ''}`}
                        onClick={() => {
                          setTool('select');
                          setSelection({
                            pathIds: [],
                            selectedSegmentIndex: null,
                            stationIds: [],
                            groupIds: [],
                            transferFrameIds: [],
                            crossingKey: null,
                            backdropIds: [],
                            widgetKey: null,
                            annotationIds: [ann.id],
                          });
                          setActiveTab('lines');
                        }}
                      >
                        <div className="backdrop-layer-info">
                          <span
                            className="backdrop-swatch-chip"
                            style={{
                              backgroundColor: ann.pillEnabled
                                ? ann.pillColor
                                : ann.color,
                              borderColor: 'rgba(15, 23, 42, 0.22)',
                            }}
                          />
                          <span className="backdrop-layer-name">
                            {displayTitle}
                          </span>
                          <span className="backdrop-layer-tag">
                            {ann.layer === 'bg' ? '底層' : '頂層'}
                          </span>
                        </div>
                        <div
                          className="line-row-actions"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            className="row-icon-btn"
                            title={ann.visible ? '隱藏此文字' : '顯示此文字'}
                            onClick={() =>
                              updateTextAnnotation(
                                ann.id,
                                { visible: !ann.visible },
                                true
                              )
                            }
                          >
                            {ann.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                          </button>
                          <button
                            type="button"
                            className="row-icon-btn is-danger"
                            title="刪除此文字標註"
                            onClick={() => deleteTextAnnotation(ann.id)}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="micro-tip">
                  尚未放置任何地理浮水印或自由文字。按 A 可於畫布放置底層河川／行政區浮水印（水域上・路線下）或頂層自由註解，並支援 8 方位旋轉與寬字距調整。
                </div>
              )}
            </section>
          </>
        ) : (
          <>
            {/* 一鍵地圖風格預設集（保留路線結構與顏色，統一畫布、圓角、車站與排版風格） */}
            <section className="panel-section">
              <div className="panel-heading">
                <span>一鍵地圖風格預設集</span>
              </div>
              <div className="theme-preset-grid">
                {MAP_THEME_PRESETS.map((preset) => {
                  const isActive = settings.themePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      id={`btn-theme-${preset.id}`}
                      type="button"
                      className={`theme-preset-card ${isActive ? 'is-active' : ''}`}
                      onClick={() => applyThemePreset(preset.id)}
                    >
                      <div className="theme-preset-top">
                        <span
                          className="theme-swatch-badge"
                          style={{ backgroundColor: preset.backgroundColor }}
                        >
                          <span
                            className="theme-swatch-dot"
                            style={{ backgroundColor: preset.previewAccent }}
                          />
                        </span>
                        <span className="theme-preset-name">{preset.name}</span>
                      </div>
                      <span className="theme-preset-sub">{preset.subtitle}</span>
                    </button>
                  );
                })}
              </div>
              <div className="micro-tip">
                切換風格僅統一畫布底色、圓角、車站與站名排版，完整保留你的路線走向與顏色（支援 Ctrl+Z 復原）。
              </div>
            </section>

            {/* 全域站名與車站視覺開關（非破壞性覆寫，保留個別車站設定） */}
            <section className="panel-section">
              <div className="panel-heading">
                <span>全域站名與視覺開關</span>
                {(settings.globalLineBadges !== 'follow' ||
                  settings.globalLabelBold !== 'follow' ||
                  settings.globalLabelHalo !== 'follow' ||
                  settings.globalLabelFontSizeMode !== 'follow' ||
                  !settings.showStationNames) && (
                  <button
                    type="button"
                    className="link-reset-btn"
                    onClick={() =>
                      updateSettings(
                        {
                          showStationNames: true,
                          globalLineBadges: 'follow',
                          globalLabelBold: 'follow',
                          globalLabelHalo: 'follow',
                          globalLabelFontSizeMode: 'follow',
                          globalLabelFontScale: 1,
                          globalLabelFontSize: 13,
                        },
                        true
                      )
                    }
                  >
                    全部恢復預設
                  </button>
                )}
              </div>

              <div className="field-row">
                <span className="field-label">顯示站名</span>
                <button
                  id="toggle-show-station-names"
                  type="button"
                  role="switch"
                  aria-checked={settings.showStationNames}
                  className={`toggle-switch ${
                    settings.showStationNames ? 'is-on' : ''
                  }`}
                  onClick={() =>
                    updateSettings(
                      { showStationNames: !settings.showStationNames },
                      true
                    )
                  }
                />
              </div>

              <div className="field-row">
                <span className="field-label">顯示副站名（英文／外語）</span>
                <button
                  id="toggle-sub-names"
                  type="button"
                  role="switch"
                  aria-checked={settings.showSubNames}
                  className={`toggle-switch ${settings.showSubNames ? 'is-on' : ''}`}
                  onClick={() =>
                    updateSettings({ showSubNames: !settings.showSubNames }, true)
                  }
                />
              </div>

              <div className="field-row">
                <span className="field-label">站名字級</span>
                <div
                  className="tri-state-control"
                  role="group"
                  aria-label="全域站名字級模式"
                >
                  {GLOBAL_FONT_SIZE_MODE_OPTIONS.map((opt) => (
                    <button
                      key={`g-fontsize-mode-${opt.value}`}
                      id={`btn-global-fontsize-${opt.value}`}
                      type="button"
                      className={`tri-state-btn ${
                        settings.globalLabelFontSizeMode === opt.value
                          ? 'is-active'
                          : ''
                      }`}
                      onClick={() =>
                        updateSettings(
                          { globalLabelFontSizeMode: opt.value },
                          true
                        )
                      }
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {settings.globalLabelFontSizeMode === 'scale' && (
                <>
                  <div className="field-row">
                    <span className="field-label">等比縮放倍率</span>
                    <div className="range-group">
                      <input
                        id="input-global-label-font-scale"
                        type="range"
                        min={0.5}
                        max={2.5}
                        step={0.05}
                        value={settings.globalLabelFontScale}
                        onChange={(e) =>
                          updateSettings(
                            {
                              globalLabelFontScale: Math.round(
                                parseFloat(e.target.value) * 100
                              ) / 100,
                            },
                            false
                          )
                        }
                      />
                      <span className="mono-val">
                        {Math.round(settings.globalLabelFontScale * 100)}%
                      </span>
                    </div>
                  </div>
                  <div className="chip-row">
                    {GLOBAL_FONT_SCALE_PRESETS.map((sc) => (
                      <button
                        key={`g-scale-${sc}`}
                        type="button"
                        className={`mini-chip ${
                          Math.abs(settings.globalLabelFontScale - sc) < 0.01
                            ? 'is-active'
                            : ''
                        }`}
                        onClick={() =>
                          updateSettings({ globalLabelFontScale: sc }, true)
                        }
                      >
                        {Math.round(sc * 100)}%
                      </button>
                    ))}
                  </div>
                </>
              )}

              {settings.globalLabelFontSizeMode === 'fixed' && (
                <>
                  <div className="field-row">
                    <span className="field-label">統一字級</span>
                    <div className="range-group">
                      <input
                        id="input-global-label-font-size"
                        type="range"
                        min={8}
                        max={36}
                        step={0.5}
                        value={settings.globalLabelFontSize}
                        onChange={(e) =>
                          updateSettings(
                            {
                              globalLabelFontSize: parseFloat(e.target.value),
                            },
                            false
                          )
                        }
                      />
                      <span className="mono-val">
                        {settings.globalLabelFontSize.toFixed(1)}
                      </span>
                    </div>
                  </div>
                  <div className="chip-row">
                    {GLOBAL_FONT_SIZE_PRESETS.map((sz) => (
                      <button
                        key={`g-size-${sz}`}
                        type="button"
                        className={`mini-chip ${
                          Math.abs(settings.globalLabelFontSize - sz) < 0.05
                            ? 'is-active'
                            : ''
                        }`}
                        onClick={() =>
                          updateSettings({ globalLabelFontSize: sz }, true)
                        }
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </>
              )}

              {unlockedFontLabelCount > 0 && (
                <div className="global-unlocked-bar">
                  <span className="global-unlocked-text">
                    <Unlock size={11} />
                    <span>
                      另有 <strong>{unlockedFontLabelCount}</strong> 處站名使用獨立字級
                    </span>
                  </span>
                  <button
                    id="btn-global-reattach-font-size"
                    type="button"
                    className="link-reset-btn"
                    onClick={resetAllLabelFontSizeOverrides}
                    title="將所有已解除鎖定的站名重新改回跟隨全域字級（支援 Ctrl+Z 復原）"
                  >
                    全部重新跟隨
                  </button>
                </div>
              )}

              <div className="field-row">
                <span className="field-label">路線編號徽章</span>
                <div
                  className="tri-state-control"
                  role="group"
                  aria-label="全域路線編號徽章開關"
                >
                  {GLOBAL_TRI_STATE_OPTIONS.map((opt) => (
                    <button
                      key={`g-badge-${opt.value}`}
                      id={`btn-global-badges-${opt.value}`}
                      type="button"
                      className={`tri-state-btn ${
                        settings.globalLineBadges === opt.value ? 'is-active' : ''
                      } ${opt.value === 'off' ? 'is-off' : ''}`}
                      onClick={() =>
                        updateSettings({ globalLineBadges: opt.value }, true)
                      }
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field-row">
                <span className="field-label">站名粗體</span>
                <div
                  className="tri-state-control"
                  role="group"
                  aria-label="全域站名粗體開關"
                >
                  {GLOBAL_TRI_STATE_OPTIONS.map((opt) => (
                    <button
                      key={`g-bold-${opt.value}`}
                      id={`btn-global-bold-${opt.value}`}
                      type="button"
                      className={`tri-state-btn ${
                        settings.globalLabelBold === opt.value ? 'is-active' : ''
                      } ${opt.value === 'off' ? 'is-off' : ''}`}
                      onClick={() =>
                        updateSettings({ globalLabelBold: opt.value }, true)
                      }
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field-row">
                <span className="field-label">外描邊 Halo</span>
                <div
                  className="tri-state-control"
                  role="group"
                  aria-label="全域外描邊 Halo 開關"
                >
                  {GLOBAL_TRI_STATE_OPTIONS.map((opt) => (
                    <button
                      key={`g-halo-${opt.value}`}
                      id={`btn-global-halo-${opt.value}`}
                      type="button"
                      className={`tri-state-btn ${
                        settings.globalLabelHalo === opt.value ? 'is-active' : ''
                      } ${opt.value === 'off' ? 'is-off' : ''}`}
                      onClick={() =>
                        updateSettings({ globalLabelHalo: opt.value }, true)
                      }
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="micro-tip">
                全域覆寫會即時套用於全部站名（含之後新建的車站，副站名、徽章與圖示亦隨字級等比聯動），切回「依各站」立即還原原有微調。
              </div>
            </section>

            {/* 畫布與網格設定分頁 */}
            <section className="panel-section">
              <div className="panel-heading">
                <span>介面外觀（獨立於畫布底色）</span>
              </div>

              <div className="field-row">
                <span className="field-label">編輯器介面</span>
                <div className="tri-state-group" role="group" aria-label="編輯器介面外觀">
                  {(
                    [
                      { value: 'light', label: '淺色', Icon: Sun },
                      { value: 'dark', label: '深色', Icon: Moon },
                      { value: 'system', label: '系統', Icon: Monitor },
                    ] as { value: UiThemeMode; label: string; Icon: typeof Sun }[]
                  ).map(({ value, label, Icon }) => (
                    <button
                      key={`ui-theme-${value}`}
                      id={`btn-ui-theme-${value}`}
                      type="button"
                      className={`tri-state-btn ui-theme-opt-btn ${
                        uiTheme === value ? 'is-active' : ''
                      }`}
                      onClick={() => setUiTheme(value)}
                    >
                      <Icon size={11} />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="micro-tip">
                切換編輯器深淺色不會改變地圖畫布與匯出成品的底色。
              </div>
            </section>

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

              {(() => {
                const presetLightBg =
                  MAP_THEME_PRESETS.find((p) => p.id === settings.themePreset)
                    ?.backgroundColor ?? CANVAS_BG_LIGHT;
                const canvasIsDark = isDarkBackground(settings.backgroundColor);
                return (
                  <div className="stacked-field">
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
                    <div className="bg-quick-toggle" role="group" aria-label="畫布底色快速切換">
                      <button
                        id="btn-canvas-bg-original"
                        type="button"
                        className={`bg-quick-btn ${!canvasIsDark ? 'is-active' : ''}`}
                        onClick={() =>
                          updateSettings({ backgroundColor: presetLightBg }, true)
                        }
                        title={`切換為風格原色（${presetLightBg}）`}
                      >
                        <span
                          className="bg-quick-dot"
                          style={{ backgroundColor: presetLightBg }}
                        />
                        <span>原色（淺）</span>
                      </button>
                      <button
                        id="btn-canvas-bg-dark"
                        type="button"
                        className={`bg-quick-btn ${canvasIsDark ? 'is-active' : ''}`}
                        onClick={() =>
                          updateSettings({ backgroundColor: CANVAS_BG_DARK }, true)
                        }
                        title={`切換為深色畫布（${CANVAS_BG_DARK}）`}
                      >
                        <span
                          className="bg-quick-dot"
                          style={{ backgroundColor: CANVAS_BG_DARK }}
                        />
                        <span>深色畫布</span>
                      </button>
                    </div>
                    <div className="micro-tip">
                      深色畫布將自動調整站名、網格、圖例與空心線對比色（匯出同步套用）。
                    </div>
                  </div>
                );
              })()}

              <div className="field-row">
                <span className="field-label">預設轉彎圓角</span>
                <div className="range-group">
                  <input
                    id="input-corner-radius"
                    type="range"
                    min={0}
                    max={1.4}
                    step={0.05}
                    value={settings.cornerRadius}
                    onChange={(e) =>
                      updateSettings(
                        { cornerRadius: parseFloat(e.target.value) },
                        false
                      )
                    }
                  />
                  <span className="mono-val">
                    {settings.cornerRadius.toFixed(2)}
                  </span>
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
            </section>

            {/* 常用快捷鍵速查 */}
            <section className="panel-section">
              <div className="panel-heading">
                <span>常用快捷鍵</span>
              </div>
              <div className="shortcut-grid">
                <span>開關網格參考線</span>
                <span className="kbd">G</span>
                <span>暫時切換 0.5 半格吸附</span>
                <span className="kbd">按住 Alt</span>
                <span>拉線翻轉 8 方位折彎</span>
                <span className="kbd">Tab / F</span>
                <span>共線調適與站間切段工具</span>
                <span className="kbd">C</span>
                <span>立體交叉高低工具</span>
                <span className="kbd">O</span>
                <span>水域與地理底圖工具（其他工具）</span>
                <span className="kbd">W</span>
                <span>地理浮水印與自由文字（其他工具）</span>
                <span className="kbd">A</span>
                <span>兩站間線路刪除工具</span>
                <span className="kbd">X</span>
                <span>合併車站／轉乘框工具</span>
                <span className="kbd">M / T</span>
                <span>拖曳車站脫離路線／多選</span>
                <span className="kbd">按住 Shift</span>
                <span>微調站名偏移位置</span>
                <span className="kbd">選取模式拖曳站名</span>
                <span>平移畫布</span>
                <span className="kbd">空白鍵 / 右鍵</span>
                <span>刪除選中元素</span>
                <span className="kbd">Delete</span>
                <span>儲存專案檔 (.json)</span>
                <span className="kbd">Ctrl+S</span>
                <span>復原 / 重做</span>
                <span className="kbd">Ctrl+Z / Y</span>
                <span>完整工具與快捷鍵說明</span>
                <span className="kbd">?</span>
              </div>
            </section>

            <div className="stage-note">
              RailPainter V3 完整就緒：雙軌深色模式（獨立介面深色＋畫布原色／深色自適配）、精準多軌同心共線與連動模板（C）、單線自由寬度、旋轉圓點／無圓點共線膠囊車站與快慢車過站不停、自動圖例拆解，並完整保留 8 方位底圖（W）、雙層浮水印（A）、立體交叉（O）與無損 SVG／PNG 匯出。按 ? 查閱完整指南。
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
