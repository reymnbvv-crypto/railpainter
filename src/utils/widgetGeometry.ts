import type {
  GridPoint,
  LegendWidgetConfig,
  MapCornerSlot,
  MapWidgetKey,
  MapWidgetsConfig,
  NorthArrowConfig,
  ProjectData,
  RailLine,
  TitleBlockConfig,
} from '../types/map';
import { getPathConstituentLineIds } from './compositeGeometry';
import { GRID_UNIT } from './grid';

/** 估算中英混排文字在 SVG 中的安全寬度（世界像素） */
export function estimateTextWidthPx(text: string, fontSize: number): number {
  if (!text) return 0;
  let units = 0;
  for (const ch of text) {
    if (/[\u2E80-\u9FFF\u3000-\u303F\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch)) {
      units += 1.02;
    } else if (/[A-Z0-9]/.test(ch)) {
      units += 0.64;
    } else if (/\s/.test(ch)) {
      units += 0.32;
    } else {
      units += 0.55;
    }
  }
  return Math.ceil(units * fontSize * 1.04);
}

/** 建立預設之世界座標版面元件組態（預設關閉，開啟或一鍵貼齊即可呈現） */
export function createDefaultMapWidgets(
  projectName = 'RailPainter 示範路網'
): MapWidgetsConfig {
  return {
    legend: {
      visible: false,
      x: 5.5,
      y: 4.5,
      title: '路線圖例',
      subTitle: 'LINE LEGEND',
      layout: '2-col',
      lineWidthMode: 'proportional',
      onlyUsedLines: true,
      showSubNames: true,
      showLineCodes: true,
      showSymbolKey: true,
      cardStyle: 'card',
      scale: 1,
    },
    titleBlock: {
      visible: false,
      x: -11,
      y: -9.5,
      title: projectName || '軌道交通路網圖',
      subtitle: 'Transit Network Map',
      metaNote: 'RailPainter Vector Edition',
      cardStyle: 'card',
      accentColor: '#0070BD',
      scale: 1,
    },
    northArrow: {
      visible: false,
      x: 11.5,
      y: -9.5,
      style: 'classic',
      rotation: 0,
      showCard: true,
      scale: 1,
    },
  };
}

/** 取得目前應顯示於自動圖例中的路線清單（自動拆解共線統計組成原線、絕不列出共線模板，依 zIndex 由上而下排序） */
export function resolveLegendLines(
  project: ProjectData,
  config: LegendWidgetConfig
): RailLine[] {
  const visibleLines = Object.values(project.lines)
    .filter((l) => l.visible)
    .sort((a, b) => b.zIndex - a.zIndex);

  if (!config.onlyUsedLines) return visibleLines;

  const usedLineIds = new Set<string>();
  for (const p of Object.values(project.paths)) {
    const constituentIds = getPathConstituentLineIds(
      p,
      project.compositeTemplates,
      project.lines,
      true
    );
    for (const lid of constituentIds) {
      usedLineIds.add(lid);
    }
  }
  const usedVisible = visibleLines.filter((l) => usedLineIds.has(l.id));
  // 若畫布尚無路徑，退回列出全部可見路線以免圖例為空
  return usedVisible.length > 0 ? usedVisible : visibleLines;
}

export interface LegendItemLayout {
  line: RailLine;
  col: number;
  row: number;
  x: number;
  y: number;
  badgeText: string;
  badgeW: number;
  subText: string;
}

export interface SymbolKeyItemLayout {
  id: 'normal' | 'interchange' | 'group' | 'transfer' | 'crossing';
  label: string;
  x: number;
  y: number;
  width: number;
}

export interface LegendLayoutMetrics {
  /** 未縮放之內部基準寬度（px） */
  baseWidth: number;
  /** 未縮放之內部基準高度（px） */
  baseHeight: number;
  /** 套用 scale 後的世界像素寬度 */
  widthPx: number;
  /** 套用 scale 後的世界像素高度 */
  heightPx: number;
  padX: number;
  padY: number;
  headerHeight: number;
  swatchWidth: number;
  rowHeight: number;
  colWidth: number;
  itemsStartY: number;
  items: LegendItemLayout[];
  symbolDividerY: number | null;
  symbolItems: SymbolKeyItemLayout[];
}

/** 計算自動圖例之確定性 SVG 排版幾何（渲染與四角貼齊共用，保證零裁切） */
export function computeLegendLayout(
  project: ProjectData,
  config: LegendWidgetConfig
): LegendLayoutMetrics {
  const lines = resolveLegendLines(project, config);
  const padX = config.cardStyle === 'minimal' ? 8 : 16;
  const padY = config.cardStyle === 'minimal' ? 8 : 14;
  const swatchWidth = 34;
  const colGap = 18;
  const rowGap = 6;

  const hasTitle = Boolean(config.title.trim());
  const hasSubTitle = Boolean(config.subTitle.trim());
  const headerTextW = Math.max(
    estimateTextWidthPx(config.title.trim(), 13.5),
    estimateTextWidthPx(config.subTitle.trim(), 9.5) + 4
  );

  let headerHeight = 0;
  if (hasTitle || hasSubTitle) {
    if (config.cardStyle === 'accent') {
      headerHeight = hasTitle && hasSubTitle ? 44 : 34;
    } else {
      headerHeight = hasTitle && hasSubTitle ? 36 : 24;
    }
  }

  const hasAnySub =
    config.showSubNames && lines.some((l) => Boolean(l.subName?.trim()));
  const rowHeight = hasAnySub ? 32 : 22;

  const itemWidths = lines.map((line) => {
    const badgeText = config.showLineCodes ? line.code.trim() : '';
    const badgeW = badgeText
      ? Math.max(22, estimateTextWidthPx(badgeText, 9) + 10)
      : 0;
    const subText = config.showSubNames ? (line.subName?.trim() ?? '') : '';
    const nameW = estimateTextWidthPx(line.name, 12);
    const subW = subText ? estimateTextWidthPx(subText, 9.5) : 0;
    const textW = Math.max(nameW, subW);
    return swatchWidth + 10 + (badgeW > 0 ? badgeW + 6 : 0) + textW + 4;
  });

  const maxItemW = Math.max(
    118,
    itemWidths.reduce((acc, w) => Math.max(acc, w), 118)
  );

  let cols = 1;
  if (config.layout === '2-col') {
    cols = Math.min(2, Math.max(1, lines.length));
  } else if (config.layout === '3-col') {
    cols = Math.min(3, Math.max(1, lines.length));
  } else if (config.layout === 'horizontal') {
    cols = Math.min(5, Math.max(1, lines.length));
  }

  const rows = Math.max(1, Math.ceil(lines.length / cols));
  const gridContentW = cols * maxItemW + Math.max(0, cols - 1) * colGap;
  const innerMinW = Math.max(
    gridContentW,
    headerTextW + 8,
    config.showSymbolKey ? 220 : 140
  );

  const itemsStartY =
    config.cardStyle === 'accent' && headerHeight > 0
      ? headerHeight + 12
      : padY + (headerHeight > 0 ? headerHeight + 10 : 0);

  const items: LegendItemLayout[] = lines.map((line, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const badgeText = config.showLineCodes ? line.code.trim() : '';
    const badgeW = badgeText
      ? Math.max(22, estimateTextWidthPx(badgeText, 9) + 10)
      : 0;
    const subText = config.showSubNames ? (line.subName?.trim() ?? '') : '';
    return {
      line,
      col,
      row,
      x: padX + col * (maxItemW + colGap),
      y: itemsStartY + row * (rowHeight + rowGap),
      badgeText,
      badgeW,
      subText,
    };
  });

  const itemsBottomY =
    lines.length > 0
      ? itemsStartY + rows * rowHeight + Math.max(0, rows - 1) * rowGap
      : itemsStartY + 20;

  // 符號說明區（Symbol Key）自動折行排版
  let symbolDividerY: number | null = null;
  const symbolItems: SymbolKeyItemLayout[] = [];
  let contentBottomY = itemsBottomY;

  if (config.showSymbolKey) {
    symbolDividerY = itemsBottomY + 10;
    const rawSymbols: {
      id: SymbolKeyItemLayout['id'];
      label: string;
    }[] = [
      { id: 'normal', label: '普通站' },
      { id: 'interchange', label: '轉乘站' },
      { id: 'group', label: '多連站' },
      { id: 'transfer', label: '站外轉乘' },
    ];
    if (project.settings.showCrossings) {
      rawSymbols.push({ id: 'crossing', label: '立體交叉' });
    }

    const symStartY = symbolDividerY + 14;
    const symRowH = 22;
    const symGapX = 12;
    let curX = padX;
    let curY = symStartY;
    const maxRight = padX + innerMinW;

    for (const sym of rawSymbols) {
      const iconW = 24;
      const itemW = iconW + estimateTextWidthPx(sym.label, 10.5) + 4;
      if (curX > padX && curX + itemW > maxRight + 2) {
        curX = padX;
        curY += symRowH;
      }
      symbolItems.push({
        id: sym.id,
        label: sym.label,
        x: curX,
        y: curY,
        width: itemW,
      });
      curX += itemW + symGapX;
    }
    contentBottomY = curY + 16;
  }

  const baseWidth = Math.ceil(innerMinW + padX * 2);
  const baseHeight = Math.ceil(contentBottomY + padY);
  const scale = Math.min(1.5, Math.max(0.75, config.scale));

  return {
    baseWidth,
    baseHeight,
    widthPx: baseWidth * scale,
    heightPx: baseHeight * scale,
    padX,
    padY,
    headerHeight,
    swatchWidth,
    rowHeight,
    colWidth: maxItemW,
    itemsStartY,
    items,
    symbolDividerY,
    symbolItems,
  };
}

export interface TitleBlockMetrics {
  baseWidth: number;
  baseHeight: number;
  widthPx: number;
  heightPx: number;
  padX: number;
  padY: number;
  titleY: number;
  subtitleY: number | null;
  metaY: number | null;
}

/** 計算線網標題框之確定性 SVG 尺寸 */
export function computeTitleBlockLayout(
  config: TitleBlockConfig
): TitleBlockMetrics {
  const title = config.title.trim() || '軌道交通路網圖';
  const subtitle = config.subtitle.trim();
  const metaNote = config.metaNote.trim();

  const padX = config.cardStyle === 'minimal' ? 12 : 18;
  const padY = config.cardStyle === 'minimal' ? 8 : 14;
  const accentStrip = config.cardStyle === 'accent' ? 0 : 8;

  const titleW = estimateTextWidthPx(title, 20);
  const subW = subtitle ? estimateTextWidthPx(subtitle, 11.5) : 0;
  const metaW = metaNote ? estimateTextWidthPx(metaNote, 10) : 0;

  const contentW = Math.max(180, titleW, subW, metaW);
  const baseWidth = Math.ceil(padX * 2 + accentStrip + contentW);

  let curY = config.cardStyle === 'accent' ? 18 : padY;
  const titleY = curY + 18;
  curY = titleY + 6;

  let subtitleY: number | null = null;
  if (subtitle) {
    subtitleY = curY + 11;
    curY = subtitleY + 6;
  }

  let metaY: number | null = null;
  if (metaNote) {
    metaY = curY + 11;
    curY = metaY + 4;
  }

  const baseHeight = Math.ceil(curY + padY);
  const scale = Math.min(1.6, Math.max(0.75, config.scale));

  return {
    baseWidth,
    baseHeight,
    widthPx: baseWidth * scale,
    heightPx: baseHeight * scale,
    padX,
    padY,
    titleY,
    subtitleY,
    metaY,
  };
}

export interface NorthArrowMetrics {
  baseSize: number;
  widthPx: number;
  heightPx: number;
}

/** 計算指北針之確定性 SVG 尺寸 */
export function computeNorthArrowLayout(
  config: NorthArrowConfig
): NorthArrowMetrics {
  const baseSize = config.showCard ? 64 : 52;
  const scale = Math.min(1.6, Math.max(0.7, config.scale));
  return {
    baseSize,
    widthPx: baseSize * scale,
    heightPx: baseSize * scale,
  };
}

/** 計算目前畫布主內容（不含版面元件本身）之世界網格邊界，供四角一鍵貼齊使用 */
export function computeMapNetworkGridBounds(project: ProjectData): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let hasAny = false;

  const include = (x: number, y: number, padX = 0, padY = 0) => {
    minX = Math.min(minX, x - padX);
    minY = Math.min(minY, y - padY);
    maxX = Math.max(maxX, x + padX);
    maxY = Math.max(maxY, y + padY);
    hasAny = true;
  };

  for (const shape of Object.values(project.backdropShapes ?? {})) {
    if (!shape.visible) continue;
    const pad = shape.kind === 'river' ? shape.width / 2 + 0.3 : 0.3;
    for (const pt of shape.points) {
      include(pt.x, pt.y, pad, pad);
    }
  }

  for (const path of Object.values(project.paths)) {
    const line = project.lines[path.lineId];
    if (!line?.visible) continue;
    for (const pt of path.points) {
      include(pt.x, pt.y, 0.75, 0.75);
    }
  }

  for (const st of Object.values(project.stations)) {
    include(st.x, st.y, 1.5, 1.25);
  }

  if (!hasAny) {
    return { minX: -10, minY: -6, maxX: 10, maxY: 6 };
  }

  return { minX, minY, maxX, maxY };
}

function snapToHalfGrid(v: number): number {
  return Math.round(v * 2) / 2;
}

/**
 * 計算指定版面元件一鍵貼齊至目前線網四角（↖ TL / ↗ TR / ↙ BL / ↘ BR）的世界網格座標。
 * - 左上／右上：下緣與線網頂端保持 1.5 格安全間距，避免覆蓋路線與站名
 * - 左下／右下：上緣與線網底端保持 1.5 格安全間距，左右齊平線網外緣
 */
export function computeCornerSnapPosition(
  project: ProjectData,
  widgetKey: MapWidgetKey,
  corner: MapCornerSlot
): GridPoint {
  const bounds = computeMapNetworkGridBounds(project);
  const gap = 1.5;

  let widthPx = 64;
  let heightPx = 64;
  if (widgetKey === 'legend') {
    const m = computeLegendLayout(project, project.mapWidgets.legend);
    widthPx = m.widthPx;
    heightPx = m.heightPx;
  } else if (widgetKey === 'titleBlock') {
    const m = computeTitleBlockLayout(project.mapWidgets.titleBlock);
    widthPx = m.widthPx;
    heightPx = m.heightPx;
  } else {
    const m = computeNorthArrowLayout(project.mapWidgets.northArrow);
    widthPx = m.widthPx;
    heightPx = m.heightPx;
  }

  const wGrids = widthPx / GRID_UNIT;
  const hGrids = heightPx / GRID_UNIT;

  if (corner === 'TL') {
    return {
      x: snapToHalfGrid(bounds.minX),
      y: snapToHalfGrid(bounds.minY - hGrids - gap),
    };
  }
  if (corner === 'TR') {
    return {
      x: snapToHalfGrid(bounds.maxX - wGrids),
      y: snapToHalfGrid(bounds.minY - hGrids - gap),
    };
  }
  if (corner === 'BL') {
    return {
      x: snapToHalfGrid(bounds.minX),
      y: snapToHalfGrid(bounds.maxY + gap),
    };
  }
  // BR
  return {
    x: snapToHalfGrid(bounds.maxX - wGrids),
    y: snapToHalfGrid(bounds.maxY + gap),
  };
}
