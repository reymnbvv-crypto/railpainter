import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Combine,
  Copy,
  Eye,
  EyeOff,
  Frame,
  Plus,
  Sparkles,
  Trash2,
  Ungroup,
} from 'lucide-react';
import {
  RAILWAY_STRIPE_PRESETS,
  TRANSIT_COLOR_SWATCHES,
  type ColorSwatch,
} from '../data/presets';
import { useEditorStore } from '../store/useEditorStore';
import type {
  JunctionTurnMode,
  LabelAnchor,
  LineVisualStyle,
  LineWidthScale,
  RailLine,
  StationGroupInnerStyle,
  StationRole,
  StationVisualStyle,
  TransferFrameType,
} from '../types/map';
import {
  getStationGroupMembers,
  getTransferFrameTargetsData,
  isCollinearPoints,
} from '../utils/groupGeometry';
import { getLinesPassingThroughPoint } from '../utils/stationGeometry';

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
  { value: 0.7, label: '0.7', hint: '輕軌／斜貼' },
];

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

export const InspectorPanel: React.FC = () => {
  const {
    state,
    setActiveLineId,
    updateSettings,
    addLine,
    updateLine,
    duplicateLine,
    deleteLine,
    moveLineOrder,
    updatePath,
    setSegmentOverride,
    deletePath,
    setDefaultStationStyle,
    updateStation,
    updateStationLabel,
    deleteStation,
    mergeStations,
    unmergeStationGroup,
    updateStationGroup,
    updateStationGroupLabel,
    deleteStationGroup,
    setDefaultTransferFrameType,
    createTransferFrame,
    updateTransferFrame,
    updateTransferFrameLabel,
    deleteTransferFrame,
    clearSelection,
    loadShowcase,
    clearCanvasPaths,
  } = useEditorStore();

  const [activeTab, setActiveTab] = useState<'lines' | 'canvas'>('lines');
  const [swatchGroup, setSwatchGroup] = useState<'taipei' | 'tokyo' | 'rail'>('taipei');

  const { settings, lines, paths, stations, stationGroups, transferFrames } =
    state.project;
  // 圖層視角：zIndex 越大越靠上層，顯示於清單最上方
  const displayLines = Object.values(lines).sort((a, b) => b.zIndex - a.zIndex);
  const activeLine = lines[state.activeLineId] ?? displayLines[0] ?? null;

  const isMultiToolActive =
    state.activeTool === 'merge' || state.activeTool === 'transfer-frame';

  const selectedStation =
    !isMultiToolActive &&
    state.selection.stationIds.length === 1 &&
    state.selection.groupIds.length === 0
      ? stations[state.selection.stationIds[0]] ?? null
      : null;
  const selectedStationPassingLines = selectedStation
    ? getLinesPassingThroughPoint(selectedStation, paths, lines)
    : [];

  const selectedGroup =
    state.activeTool !== 'transfer-frame' &&
    state.selection.groupIds.length === 1 &&
    state.selection.stationIds.length === 0
      ? stationGroups[state.selection.groupIds[0]] ?? null
      : null;
  const selectedGroupMembers = selectedGroup
    ? getStationGroupMembers(selectedGroup, stations)
    : [];
  const selectedGroupIsPill = selectedGroup
    ? selectedGroup.shapeMode === 'auto-pill' &&
      isCollinearPoints(selectedGroupMembers)
    : false;
  const selectedGroupPassingLines = (() => {
    if (!selectedGroup) return [];
    const seen = new Map<string, RailLine>();
    for (const member of selectedGroupMembers) {
      for (const l of getLinesPassingThroughPoint(member, paths, lines)) {
        seen.set(l.id, l);
      }
    }
    return Array.from(seen.values()).sort((a, b) => b.zIndex - a.zIndex);
  })();

  const selectedTransferFrame =
    state.selection.transferFrameIds.length === 1
      ? transferFrames[state.selection.transferFrameIds[0]] ?? null
      : null;
  const selectedFrameTargets = selectedTransferFrame
    ? getTransferFrameTargetsData(selectedTransferFrame, stations, stationGroups)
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

  const pathCountByLine = Object.values(paths).reduce<Record<string, number>>(
    (acc, p) => {
      acc[p.lineId] = (acc[p.lineId] ?? 0) + 1;
      return acc;
    },
    {}
  );

  const visibleSwatches: ColorSwatch[] = TRANSIT_COLOR_SWATCHES.filter((s) =>
    swatchGroup === 'rail'
      ? s.group === 'rail' || s.group === 'general'
      : s.group === swatchGroup
  );

  return (
    <aside className="inspector" aria-label="路線與畫布設定面板">
      {/* 面板頂部分頁切換 */}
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
          id="tab-inspector-canvas"
          type="button"
          role="tab"
          aria-selected={activeTab === 'canvas'}
          className={`inspector-tab-btn ${activeTab === 'canvas' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('canvas')}
        >
          畫布與快捷鍵
        </button>
      </div>

      <div className="inspector-scroll">
        {activeTab === 'lines' ? (
          <>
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

                {/* 共名模式站名與 8 方位編輯 */}
                {selectedTransferFrame.sharedLabel && (
                  <div className="station-role-anchor-row">
                    <label className="stacked-field" style={{ flex: 1 }}>
                      <span>統一轉乘站名</span>
                      <input
                        id="input-transfer-label-name"
                        type="text"
                        className="text-input"
                        value={selectedTransferFrame.label?.name ?? ''}
                        onChange={(e) =>
                          updateTransferFrameLabel(
                            selectedTransferFrame.id,
                            { name: e.target.value },
                            false
                          )
                        }
                      />
                    </label>

                    <div className="stacked-field">
                      <span>站名方位</span>
                      <div
                        className="anchor-pad"
                        role="group"
                        aria-label="轉乘框站名 8 方位"
                      >
                        {ANCHOR_GRID.map((dir, i) =>
                          dir ? (
                            <button
                              key={`tf-dir-${dir}`}
                              type="button"
                              className={`anchor-cell ${
                                (selectedTransferFrame.label?.anchor ?? 'N') ===
                                dir
                                  ? 'is-active'
                                  : ''
                              }`}
                              title={`站名置於 ${dir}`}
                              onClick={() =>
                                updateTransferFrameLabel(
                                  selectedTransferFrame.id,
                                  { anchor: dir },
                                  true
                                )
                              }
                            >
                              {ANCHOR_ARROWS[dir]}
                            </button>
                          ) : (
                            <span
                              key={`tf-center-${i}`}
                              className="anchor-center"
                            />
                          )
                        )}
                      </div>
                    </div>
                  </div>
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
                    合併車站（{selectedGroupMembers.length} 連站 ·{' '}
                    {selectedGroupIsPill ? '平滑膠囊' : '純向量聯集'}）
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

                {/* 自動彙整經過該合併站的所有路線 */}
                <div className="chip-row">
                  {selectedGroupPassingLines.length > 0 ? (
                    selectedGroupPassingLines.map((l) => (
                      <span
                        key={l.id}
                        className="line-code-chip"
                        style={{ backgroundColor: l.color }}
                      >
                        {l.code} {l.name.split('（')[0]}
                      </span>
                    ))
                  ) : (
                    <span className="micro-tip">多連獨立站（尚未壓於路線上）</span>
                  )}
                </div>

                {/* 共用站名 */}
                <label className="stacked-field">
                  <span>共用車站名稱</span>
                  <input
                    id="input-group-name"
                    type="text"
                    className="text-input"
                    value={selectedGroup.label.name}
                    onChange={(e) =>
                      updateStationGroupLabel(
                        selectedGroup.id,
                        { name: e.target.value },
                        false
                      )
                    }
                  />
                </label>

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

                {/* 外框色／底色 ＋ 共用站名 8 方位 */}
                <div className="station-role-anchor-row">
                  <div className="dual-color-row" style={{ flex: 1 }}>
                    <label className="field-row">
                      <span className="field-label">外框色</span>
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
                      <span className="field-label">底色</span>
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

                  <div className="stacked-field">
                    <span>站名方位</span>
                    <div className="anchor-pad" role="group" aria-label="合併站名 8 方位">
                      {ANCHOR_GRID.map((dir, i) =>
                        dir ? (
                          <button
                            key={`grp-${dir}`}
                            type="button"
                            className={`anchor-cell ${
                              selectedGroup.label.anchor === dir ? 'is-active' : ''
                            }`}
                            title={`站名置於 ${dir}`}
                            onClick={() =>
                              updateStationGroupLabel(
                                selectedGroup.id,
                                { anchor: dir },
                                true
                              )
                            }
                          >
                            {ANCHOR_ARROWS[dir]}
                          </button>
                        ) : (
                          <span key={`grp-center-${i}`} className="anchor-center" />
                        )
                      )}
                    </div>
                  </div>
                </div>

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
              <section className="panel-section context-card">
                <div className="panel-heading">
                  <span>
                    編輯車站（1×1）
                    {selectedStationPassingLines.length >= 2 ? ' · 共點轉乘' : ''}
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

                {/* 自動偵測之經過路線色標 */}
                <div className="chip-row">
                  {selectedStationPassingLines.length > 0 ? (
                    selectedStationPassingLines.map((l) => (
                      <span
                        key={l.id}
                        className="line-code-chip"
                        style={{ backgroundColor: l.color }}
                      >
                        {l.code} {l.name.split('（')[0]}
                      </span>
                    ))
                  ) : (
                    <span className="micro-tip">獨立車站（尚未壓於任何路線上）</span>
                  )}
                </div>

                {/* 站名與編號 */}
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
                      maxLength={5}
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

                {/* 7 種 1×1 車站視覺樣式 */}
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
                          updateStation(selectedStation.id, { style: opt.value }, true)
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 車站角色與站名 8 方位九宮格 */}
                <div className="station-role-anchor-row">
                  <div className="stacked-field" style={{ flex: 1 }}>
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

                  <div className="stacked-field">
                    <span>站名方位</span>
                    <div className="anchor-pad" role="group" aria-label="站名 8 方位">
                      {ANCHOR_GRID.map((dir, i) =>
                        dir ? (
                          <button
                            key={dir}
                            type="button"
                            className={`anchor-cell ${
                              selectedStation.label.anchor === dir ? 'is-active' : ''
                            }`}
                            title={`站名置於 ${dir}`}
                            onClick={() =>
                              updateStationLabel(
                                selectedStation.id,
                                { anchor: dir },
                                true
                              )
                            }
                          >
                            {ANCHOR_ARROWS[dir]}
                          </button>
                        ) : (
                          <span key={`center-${i}`} className="anchor-center" />
                        )
                      )}
                    </div>
                  </div>
                </div>

                <div className="micro-tip">
                  拖曳車站會自動沿線滑動；按住 Shift 拖曳可自由脫離路線。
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

            {/* 0C. 選中單一路徑時顯示局部編輯卡片（道岔方向、單段覆寫、環線、刪除） */}
            {selectedPath && (
              <section className="panel-section context-card">
                <div className="panel-heading">
                  <span>
                    已選取路徑（{selectedPath.points.length} 頂點
                    {selectedSegIdx != null ? ` · 第 ${selectedSegIdx + 1} 段` : ''}）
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

                {selectedPath.startJunction && (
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

                {selectedPath.endJunction && (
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

                {selectedSegIdx != null && (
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

                {/* 線路寬度：1.0 / 0.85 / 0.7 */}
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
        ) : (
          <>
            {/* 畫布與網格設定分頁 */}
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
                <span>兩站間線路刪除工具</span>
                <span className="kbd">X</span>
                <span>合併車站／轉乘框工具</span>
                <span className="kbd">M / T</span>
                <span>拖曳車站脫離路線／多選</span>
                <span className="kbd">按住 Shift</span>
                <span>平移畫布</span>
                <span className="kbd">空白鍵 / 右鍵</span>
                <span>刪除選中元素</span>
                <span className="kbd">Delete</span>
                <span>復原 / 重做</span>
                <span className="kbd">Ctrl+Z / Y</span>
              </div>
            </section>

            <div className="stage-note">
              階段 5 已完成：支援合併車站工具（M，直線膠囊＋非直線純向量雙層聯集、純白／色點／編號三模式、整組拖曳與取消合併）與轉乘框工具（T，5 種外框／底色／啞鈴通道管樣式、共名／異名切換）；下一步（階段 6）將實作獨立站名顯示系統與 4 套風格預設集！
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
