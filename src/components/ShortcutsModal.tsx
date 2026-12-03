import React, { useEffect } from 'react';
import { HelpCircle, Keyboard, Layers, Sparkles, X } from 'lucide-react';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const TOOL_ROWS = [
  {
    key: 'V',
    name: '選取與局部修改',
    desc: '拖曳頂點、菱形中點插點、整段直線平移、沿線滑動車站、拖曳站名微調偏移，或在空白處拖曳框選多站。',
  },
  {
    key: 'L',
    name: '拉線工具（8 方位）',
    desc: '支援逐點點擊與按住拖曳塗畫；點擊同線端點可延伸、點擊中段自動建立平滑純線路道岔。',
  },
  {
    key: 'S',
    name: '放置車站（1×1）',
    desc: '移近既有線路自動磁吸線上格點放站，不切斷底層路線並自動避讓站名方位與遞增編號。',
  },
  {
    key: 'O',
    name: '無站交會立體交叉',
    desc: '自動標示所有無車站之路線交叉點；左鍵點一下即反轉上下高低（右鍵僅選取），右側可切換斷開縫隙、高架橋翼線或平交。',
  },
  {
    key: 'X',
    name: '兩站間線路刪除',
    desc: '懸停任意兩座相鄰車站之間的軌道區段即可高亮整段，點擊一次精準移除並保留兩端車站。',
  },
  {
    key: 'E',
    name: '橡皮擦',
    desc: '點擊單段軌道、車站（含合併站單一成員）或轉乘框直接刪除，自動維持路徑與站群完整。',
  },
  {
    key: 'M',
    name: '合併車站（雙連／多連站）',
    desc: '連續點選或框選 2 座以上車站後建立平滑膠囊或非直線向量聯集外框；合併後可整組拖曳。',
  },
  {
    key: 'T',
    name: '轉乘框工具',
    desc: '框選或點選 2 個以上車站／合併站建立實線框、虛線框、底色區、啞鈴通道管或虛線轉乘連接。',
  },
  {
    key: 'W',
    name: '8 方位水域、河流與地理區塊',
    desc: '以純 8 方位＋真實圓角繪製開放河流帶或閉合海域／綠地／島嶼挖空，支援頂點編輯、圖層排序與防誤觸鎖定。',
  },
  {
    key: 'A',
    name: '地理浮水印與自由文字標註',
    desc: '點擊畫布放置底層地理浮水印（水域上・路線下）或頂層註解（路線上），支援 Tab 切換 8 方位旋轉貼合河道、字距與膠囊底框。',
  },
];

const SHORTCUT_GROUPS: {
  title: string;
  items: { keys: string; label: string }[];
}[] = [
  {
    title: '網格與畫布操作',
    items: [
      { keys: 'G', label: '開關網格參考線（格線／隱藏）' },
      { keys: '按住 Alt', label: '暫時反向切換 1.0 整格 / 0.5 半格吸附' },
      { keys: '空白鍵 + 拖曳', label: '平移畫布（亦支援右鍵或中鍵拖曳）' },
      { keys: '滑鼠滾輪', label: '以游標為中心無段縮放畫布' },
      { keys: '0', label: '重置畫布視角並置中於原點 (0,0)' },
    ],
  },
  {
    title: '拉線與編輯微調',
    items: [
      { keys: 'Tab / F', label: '拉線翻轉 8 方位折彎／文字工具循環旋轉角度' },
      { keys: 'Enter / 雙擊', label: '完成目前折線或地理區塊路徑' },
      { keys: 'Backspace', label: '拉線或繪製底圖時撤銷上一個點' },
      { keys: 'Esc', label: '取消草稿／清除選取／關閉彈窗' },
      { keys: '按住 Shift', label: '拖曳車站脫離路線，或加選多個車站' },
      { keys: '雙擊頂點', label: '選取模式下直接刪除該折線或底圖頂點' },
    ],
  },
  {
    title: '專案與常用系統鍵',
    items: [
      { keys: 'Ctrl + Z', label: '復原上一步（最高 80 步）' },
      { keys: 'Ctrl + Y / Shift+Z', label: '重做下一步' },
      { keys: 'Ctrl + S', label: '立即下載 .json 專案檔' },
      { keys: 'Delete', label: '刪除選中之線路／車站／底圖／文字或隱藏版面元件' },
      { keys: '?', label: '開啟或關閉本工具與快捷鍵說明' },
    ],
  },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({
  open,
  onClose,
}) => {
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

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card shortcuts-modal-card">
        <div className="modal-header">
          <div className="modal-title-group">
            <HelpCircle size={17} className="modal-title-icon" />
            <div>
              <h2 id="shortcuts-modal-title" className="modal-title">
                RailPainter 工具與快捷鍵一覽
              </h2>
              <p className="modal-subtitle">
                公共軌道交通線網圖網格向量繪製工具 · V2 完整指南
              </p>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="關閉說明視窗"
            title="關閉 (Esc)"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal-body shortcuts-modal-body">
          {/* 10 大核心製圖工具 */}
          <section className="help-section">
            <h3 className="help-section-title">
              <Layers size={14} />
              <span>10 大核心製圖工具</span>
            </h3>
            <div className="help-tools-grid">
              {TOOL_ROWS.map((tool) => (
                <div key={tool.key} className="help-tool-card">
                  <div className="help-tool-head">
                    <span className="kbd help-tool-kbd">{tool.key}</span>
                    <span className="help-tool-name">{tool.name}</span>
                  </div>
                  <p className="help-tool-desc">{tool.desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/* 快捷鍵分類表 */}
          <section className="help-section">
            <h3 className="help-section-title">
              <Keyboard size={14} />
              <span>快捷鍵速查</span>
            </h3>
            <div className="help-shortcut-columns">
              {SHORTCUT_GROUPS.map((group) => (
                <div key={group.title} className="help-shortcut-box">
                  <div className="help-shortcut-box-title">{group.title}</div>
                  <div className="help-shortcut-list">
                    {group.items.map((item) => (
                      <div key={item.keys} className="help-shortcut-row">
                        <span>{item.label}</span>
                        <span className="kbd">{item.keys}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 實用提示 */}
          <div className="help-tips-banner">
            <Sparkles size={14} className="help-tips-icon" />
            <span>
              <strong>自動暫存與無損匯出：</strong>
              所有修改均於 0.6 秒後自動暫存於瀏覽器本機；點擊右上角「匯出」可輸出可二次編輯的無損
              .SVG（含完整圖層與字體宣告）或 1x～4x 高解析／透明底 .PNG。
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
