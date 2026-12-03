import React from 'react';
import {
  ArrowUpDown,
  CircleDot,
  Combine,
  Eraser,
  Frame,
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
  group: 'primary' | 'delete' | 'station-group' | 'environment';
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
  {
    id: 'backdrop',
    label: '8 方位水域、河流與地理區塊',
    shortcut: 'W',
    icon: <Waves size={18} />,
    group: 'environment',
  },
  {
    id: 'annotation',
    label: '地理浮水印與自由文字標註',
    shortcut: 'A',
    icon: <Type size={18} />,
    group: 'environment',
  },
];

export const ToolRail: React.FC = () => {
  const { state, setTool } = useEditorStore();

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
          }`}
          onClick={() => setTool(item.id)}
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
      {renderGroup('environment')}
    </aside>
  );
};
