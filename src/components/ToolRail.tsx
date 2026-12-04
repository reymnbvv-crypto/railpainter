import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpDown,
  CircleDot,
  Combine,
  Eraser,
  Frame,
  Layers,
  MoreHorizontal,
  MousePointer2,
  Scissors,
  Spline,
  Type,
  Waves,
} from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import type { EditorTool } from '../types/map';

interface ToolItem {
  id: EditorTool;
  label: string;
  shortcut: string;
  icon: React.ReactNode;
  danger?: boolean;
  accent?: 'composite';
  group: 'primary' | 'delete' | 'station-group';
}

const TOOL_ITEMS: ToolItem[] = [
  {
    id: 'select',
    label: '選取與局部修改',
    shortcut: 'V',
    icon: <MousePointer2 size={18} />,
    group: 'primary',
  },
  {
    id: 'draw-line',
    label: '拉線工具（8 方位）',
    shortcut: 'L',
    icon: <Spline size={18} />,
    group: 'primary',
  },
  {
    id: 'composite',
    label: '共線工具（點選路線站間區段展開共線調適）',
    shortcut: 'C',
    icon: <Layers size={18} />,
    accent: 'composite',
    group: 'primary',
  },
  {
    id: 'station',
    label: '放置車站（1×1）',
    shortcut: 'S',
    icon: <CircleDot size={18} />,
    group: 'primary',
  },
  {
    id: 'crossing',
    label: '無站交會立體交叉（點擊反轉高低）',
    shortcut: 'O',
    icon: <ArrowUpDown size={18} />,
    group: 'primary',
  },
  {
    id: 'delete-span',
    label: '刪除兩站間線路',
    shortcut: 'X',
    icon: <Scissors size={18} />,
    danger: true,
    group: 'delete',
  },
  {
    id: 'eraser',
    label: '局部橡皮擦',
    shortcut: 'E',
    icon: <Eraser size={18} />,
    danger: true,
    group: 'delete',
  },
  {
    id: 'merge',
    label: '合併車站（雙連／多連站）',
    shortcut: 'M',
    icon: <Combine size={18} />,
    group: 'station-group',
  },
  {
    id: 'transfer-frame',
    label: '轉乘框工具',
    shortcut: 'T',
    icon: <Frame size={18} />,
    group: 'station-group',
  },
];

interface OtherToolItem {
  id: EditorTool;
  label: string;
  desc: string;
  shortcut: string;
  icon: React.ReactNode;
}

const OTHER_TOOL_ITEMS: OtherToolItem[] = [
  {
    id: 'backdrop',
    label: '水域與地理區塊',
    desc: '8 方位河流帶、海域、公園與島嶼挖空',
    shortcut: 'W',
    icon: <Waves size={16} />,
  },
  {
    id: 'annotation',
    label: '地理浮水印與文字',
    desc: '底層河川／行政區浮水印與頂層標註',
    shortcut: 'A',
    icon: <Type size={16} />,
  },
];

export const ToolRail: React.FC = () => {
  const { state, setTool } = useEditorStore();
  const [othersOpen, setOthersOpen] = useState(false);
  const othersWrapRef = useRef<HTMLDivElement | null>(null);

  const activeOtherTool =
    OTHER_TOOL_ITEMS.find((item) => item.id === state.activeTool) ?? null;

  useEffect(() => {
    if (!othersOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (
        othersWrapRef.current &&
        !othersWrapRef.current.contains(e.target as Node)
      ) {
        setOthersOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOthersOpen(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [othersOpen]);

  const renderGroup = (group: ToolItem['group']) =>
    TOOL_ITEMS.filter((item) => item.group === group).map((item) => {
      const isActive = state.activeTool === item.id;
      return (
        <button
          key={item.id}
          id={`tool-${item.id}`}
          type="button"
          className={`tool-btn ${isActive ? 'is-active' : ''} ${
            item.danger ? 'is-danger' : ''
          } ${item.accent === 'composite' ? 'is-composite' : ''}`}
          onClick={() => {
            setOthersOpen(false);
            setTool(item.id);
          }}
          data-tooltip={`${item.label} (${item.shortcut})`}
          aria-label={item.label}
          aria-pressed={isActive}
        >
          {item.icon}
          <span className="tool-shortcut-tag">{item.shortcut}</span>
        </button>
      );
    });

  return (
    <aside className="toolrail" aria-label="繪圖工具列">
      {renderGroup('primary')}
      <div className="toolrail-group-sep" />
      {renderGroup('delete')}
      <div className="toolrail-group-sep" />
      {renderGroup('station-group')}
      <div className="toolrail-group-sep" />

      {/* 其他工具折疊入口（收合水域區塊 W 與地理浮水印 A，保留快捷鍵直接切換） */}
      <div className="tool-other-wrap" ref={othersWrapRef}>
        <button
          id="tool-others-trigger"
          type="button"
          className={`tool-btn tool-other-btn ${
            activeOtherTool ? 'is-active' : ''
          } ${othersOpen ? 'is-open' : ''}`}
          onClick={() => setOthersOpen((prev) => !prev)}
          data-tooltip={
            activeOtherTool
              ? `其他工具：${activeOtherTool.label} (${activeOtherTool.shortcut})`
              : '其他工具（水域區塊 W ／ 地理浮水印 A）'
          }
          aria-label="其他工具"
          aria-expanded={othersOpen}
          aria-haspopup="menu"
        >
          {activeOtherTool ? activeOtherTool.icon : <MoreHorizontal size={18} />}
          <span className="tool-shortcut-tag">
            {activeOtherTool ? activeOtherTool.shortcut : '…'}
          </span>
          <span className="tool-flyout-caret" aria-hidden="true" />
        </button>

        {othersOpen && (
          <div
            className="tool-flyout-menu"
            role="menu"
            aria-label="其他繪圖工具"
          >
            <div className="tool-flyout-header">其他工具</div>
            {OTHER_TOOL_ITEMS.map((item) => {
              const isActive = state.activeTool === item.id;
              return (
                <button
                  key={item.id}
                  id={`tool-${item.id}`}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isActive}
                  className={`tool-flyout-item ${isActive ? 'is-active' : ''}`}
                  onClick={() => {
                    setTool(item.id);
                    setOthersOpen(false);
                  }}
                >
                  <span className="tool-flyout-icon">{item.icon}</span>
                  <span className="tool-flyout-text">
                    <span className="tool-flyout-title">{item.label}</span>
                    <span className="tool-flyout-desc">{item.desc}</span>
                  </span>
                  <kbd className="tool-flyout-kbd">{item.shortcut}</kbd>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
