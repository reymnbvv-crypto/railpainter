import type { ProjectData } from '../types/map';
import { computeAnnotationLocalBox } from './annotationGeometry';
import {
  getPathEffectiveWidthGrid,
  resolvePathCompositeSpec,
} from './compositeGeometry';
import { getCanvasPalette, GRID_UNIT } from './grid';
import { resolveStationGroupGeometry } from './groupGeometry';
import { sanitizeFilename } from './projectStorage';
import { resolveCompositeStationLayout } from './stationGeometry';
import {
  computeLegendLayout,
  computeNorthArrowLayout,
  computeTitleBlockLayout,
} from './widgetGeometry';

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

/** 正式匯出之內容圖層順序（嚴格排除原點標記與編輯互動覆蓋層） */
export const EXPORT_LAYER_IDS = [
  'layer-backdrop',
  'layer-annotations-bg',
  'layer-transfer-bg',
  'layer-lines',
  'layer-transfer-connectors',
  'layer-stations',
  'layer-transfer-fg',
  'layer-labels',
  'layer-annotations-fg',
  'layer-widgets',
] as const;

export type ExportPngScale = 1 | 2 | 3 | 4;

export interface ExportOptions {
  /** 四周留白（單位：格） */
  paddingGrids: number;
  /** 是否包含畫布背景底色（false 為透明底） */
  includeBackground: boolean;
  /** 是否包含參考網格 */
  includeGrid: boolean;
  /** 參考網格樣式 */
  gridStyle: 'lines' | 'dots';
}

export interface WorldContentBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  isEmpty: boolean;
}

export interface ExportMetrics {
  viewBoxX: number;
  viewBoxY: number;
  widthPx: number;
  heightPx: number;
  isEmpty: boolean;
}

/**
 * 計算畫布中正式內容層（不含 #layer-overlay 與 #origin-marker）之世界座標聯合外接框。
 * 優先讀取瀏覽器 SVG DOM 的精確 getBBox()（含站名文字與附屬圖示實際佔寬），
 * 並補上路線與河流筆畫半寬緩衝，確保邊緣不裁切。
 */
export function computeExportContentBounds(
  svgEl: SVGSVGElement | null,
  project: ProjectData
): WorldContentBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let hasAny = false;

  // 計算底圖河流最大半寬（SVG getBBox() 不計入 stroke-width）
  const maxRiverHalfStrokePx = Object.values(project.backdropShapes ?? {}).reduce(
    (maxPx, shape) => {
      if (!shape.visible) return maxPx;
      const borderPad = shape.borderEnabled ? shape.borderWidth : 0;
      const half =
        shape.kind === 'river'
          ? (shape.width * GRID_UNIT) / 2 + borderPad
          : borderPad;
      return Math.max(maxPx, half);
    },
    6
  );

  // 計算路線與多軌共線最大半寬緩衝（含對齊偏移與自由線寬，確保寬共線絕不裁切）
  const maxLineHalfStrokePx = Object.values(project.paths).reduce(
    (maxPx, path) => {
      const compSpec = resolvePathCompositeSpec(
        path,
        project.compositeTemplates,
        project.lines
      );
      if (compSpec) {
        if (!compSpec.hasVisibleLane) return maxPx;
        const maxReach = Math.max(
          Math.abs(compSpec.minEdgeGrid),
          Math.abs(compSpec.maxEdgeGrid)
        );
        return Math.max(maxPx, maxReach * GRID_UNIT + 6);
      }
      const line = project.lines[path.lineId];
      if (!line?.visible) return maxPx;
      const wGrid = getPathEffectiveWidthGrid(
        path,
        project.compositeTemplates,
        project.lines
      );
      return Math.max(maxPx, (wGrid * GRID_UNIT) / 2 + 6);
    },
    GRID_UNIT * 0.72
  );

  if (svgEl) {
    for (const layerId of EXPORT_LAYER_IDS) {
      const layer = svgEl.querySelector(`#${layerId}`);
      if (!(layer instanceof SVGGraphicsElement)) continue;
      if (layer.childElementCount === 0) continue;

      try {
        const bbox = layer.getBBox();
        if (
          !Number.isFinite(bbox.x) ||
          !Number.isFinite(bbox.y) ||
          (bbox.width === 0 && bbox.height === 0)
        ) {
          continue;
        }
        // SVG getBBox() 不計入 stroke-width，路線與河流層需加上筆畫半寬緩衝
        const strokeBuffer =
          layerId === 'layer-backdrop'
            ? Math.ceil(maxRiverHalfStrokePx + 2)
            : layerId === 'layer-lines'
              ? Math.ceil(maxLineHalfStrokePx)
              : layerId === 'layer-labels' ||
                  layerId === 'layer-annotations-bg' ||
                  layerId === 'layer-annotations-fg'
                ? 8
                : layerId === 'layer-widgets'
                  ? 6
                  : 10;

        minX = Math.min(minX, bbox.x - strokeBuffer);
        minY = Math.min(minY, bbox.y - strokeBuffer);
        maxX = Math.max(maxX, bbox.x + bbox.width + strokeBuffer);
        maxY = Math.max(maxY, bbox.y + bbox.height + strokeBuffer);
        hasAny = true;
      } catch {
        // 忽略不可量測之空圖層
      }
    }
  }

  // 若 DOM 不可用，改以純數學座標估算保底
  if (!hasAny) {
    for (const shape of Object.values(project.backdropShapes ?? {})) {
      if (!shape.visible) continue;
      const pad =
        shape.kind === 'river' ? (shape.width * GRID_UNIT) / 2 + 4 : 6;
      for (const pt of shape.points) {
        const wx = pt.x * GRID_UNIT;
        const wy = pt.y * GRID_UNIT;
        minX = Math.min(minX, wx - pad);
        minY = Math.min(minY, wy - pad);
        maxX = Math.max(maxX, wx + pad);
        maxY = Math.max(maxY, wy + pad);
        hasAny = true;
      }
    }
    for (const path of Object.values(project.paths)) {
      const compSpec = resolvePathCompositeSpec(
        path,
        project.compositeTemplates,
        project.lines
      );
      if (compSpec && !compSpec.hasVisibleLane) continue;
      if (!compSpec && !project.lines[path.lineId]?.visible) continue;
      const pad = compSpec
        ? Math.max(Math.abs(compSpec.minEdgeGrid), Math.abs(compSpec.maxEdgeGrid)) *
            GRID_UNIT +
          6
        : (getPathEffectiveWidthGrid(
            path,
            project.compositeTemplates,
            project.lines
          ) *
            GRID_UNIT) /
            2 +
          6;
      for (const pt of path.points) {
        const wx = pt.x * GRID_UNIT;
        const wy = pt.y * GRID_UNIT;
        minX = Math.min(minX, wx - pad);
        minY = Math.min(minY, wy - pad);
        maxX = Math.max(maxX, wx + pad);
        maxY = Math.max(maxY, wy + pad);
        hasAny = true;
      }
    }
    for (const st of Object.values(project.stations)) {
      const wx = st.x * GRID_UNIT;
      const wy = st.y * GRID_UNIT;
      const compLayout = resolveCompositeStationLayout(
        st,
        project.paths,
        project.lines,
        project.compositeTemplates
      );
      if (
        compLayout &&
        (compLayout.mode !== 'single' || compLayout.isSingleStoppedLane)
      ) {
        minX = Math.min(minX, compLayout.worldBox.minX - 6, wx - GRID_UNIT * 2);
        minY = Math.min(minY, compLayout.worldBox.minY - 6, wy - GRID_UNIT * 1.5);
        maxX = Math.max(maxX, compLayout.worldBox.maxX + 6, wx + GRID_UNIT * 2);
        maxY = Math.max(maxY, compLayout.worldBox.maxY + 6, wy + GRID_UNIT * 1.5);
      } else {
        minX = Math.min(minX, wx - GRID_UNIT * 2);
        minY = Math.min(minY, wy - GRID_UNIT * 1.5);
        maxX = Math.max(maxX, wx + GRID_UNIT * 2);
        maxY = Math.max(maxY, wy + GRID_UNIT * 1.5);
      }
      hasAny = true;
    }
    for (const group of Object.values(project.stationGroups ?? {})) {
      const resolvedGroup = resolveStationGroupGeometry(
        group,
        project.stations,
        project.paths,
        project.lines,
        project.compositeTemplates
      );
      if (!resolvedGroup) continue;
      minX = Math.min(minX, resolvedGroup.worldBox.minX - 6);
      minY = Math.min(minY, resolvedGroup.worldBox.minY - 6);
      maxX = Math.max(maxX, resolvedGroup.worldBox.maxX + 6);
      maxY = Math.max(maxY, resolvedGroup.worldBox.maxY + 6);
      hasAny = true;
    }
    for (const ann of Object.values(project.textAnnotations ?? {})) {
      if (!ann.visible) continue;
      const box = computeAnnotationLocalBox(ann);
      const r = Math.hypot(box.width, box.height) / 2 + 6;
      const wx = ann.x * GRID_UNIT;
      const wy = ann.y * GRID_UNIT;
      minX = Math.min(minX, wx - r);
      minY = Math.min(minY, wy - r);
      maxX = Math.max(maxX, wx + r);
      maxY = Math.max(maxY, wy + r);
      hasAny = true;
    }
    const widgets = project.mapWidgets;
    if (widgets) {
      if (widgets.legend.visible) {
        const lm = computeLegendLayout(project, widgets.legend);
        const wx = widgets.legend.x * GRID_UNIT;
        const wy = widgets.legend.y * GRID_UNIT;
        minX = Math.min(minX, wx - 4);
        minY = Math.min(minY, wy - 4);
        maxX = Math.max(maxX, wx + lm.widthPx + 4);
        maxY = Math.max(maxY, wy + lm.heightPx + 4);
        hasAny = true;
      }
      if (widgets.titleBlock.visible) {
        const tm = computeTitleBlockLayout(widgets.titleBlock);
        const wx = widgets.titleBlock.x * GRID_UNIT;
        const wy = widgets.titleBlock.y * GRID_UNIT;
        minX = Math.min(minX, wx - 4);
        minY = Math.min(minY, wy - 4);
        maxX = Math.max(maxX, wx + tm.widthPx + 4);
        maxY = Math.max(maxY, wy + tm.heightPx + 4);
        hasAny = true;
      }
      if (widgets.northArrow.visible) {
        const nm = computeNorthArrowLayout(widgets.northArrow);
        const wx = widgets.northArrow.x * GRID_UNIT;
        const wy = widgets.northArrow.y * GRID_UNIT;
        minX = Math.min(minX, wx - 4);
        minY = Math.min(minY, wy - 4);
        maxX = Math.max(maxX, wx + nm.widthPx + 4);
        maxY = Math.max(maxY, wy + nm.heightPx + 4);
        hasAny = true;
      }
    }
  }

  if (!hasAny) {
    return {
      minX: -10 * GRID_UNIT,
      minY: -6 * GRID_UNIT,
      maxX: 10 * GRID_UNIT,
      maxY: 6 * GRID_UNIT,
      isEmpty: true,
    };
  }

  return { minX, minY, maxX, maxY, isEmpty: false };
}

/** 依內容邊界與留白格數計算輸出 SVG 的 viewBox 與基準像素尺寸 */
export function computeExportMetrics(
  bounds: WorldContentBounds,
  paddingGrids: number
): ExportMetrics {
  const safePadding = Math.max(0, Math.min(12, paddingGrids));
  const padPx = safePadding * GRID_UNIT;
  const viewBoxX = Math.floor(bounds.minX - padPx);
  const viewBoxY = Math.floor(bounds.minY - padPx);
  const right = Math.ceil(bounds.maxX + padPx);
  const bottom = Math.ceil(bounds.maxY + padPx);

  return {
    viewBoxX,
    viewBoxY,
    widthPx: Math.max(64, right - viewBoxX),
    heightPx: Math.max(64, bottom - viewBoxY),
    isEmpty: bounds.isEmpty,
  };
}

/** 清理複製圖層內之純互動 UI 殘留屬性與排除標記 */
function sanitizeClonedLayer(layerClone: Element): void {
  const excluded = layerClone.querySelectorAll('[data-export-exclude="true"]');
  excluded.forEach((node) => node.remove());

  const cleanNode = (el: Element) => {
    if (el instanceof SVGElement) {
      if (el.style.cursor) el.style.cursor = '';
      if (el.style.userSelect) el.style.userSelect = '';
      if (el.style.pointerEvents) el.style.pointerEvents = '';
      if (el.getAttribute('style') === '') {
        el.removeAttribute('style');
      }
    }
    el.removeAttribute('pointer-events');
  };

  cleanNode(layerClone);
  layerClone.querySelectorAll('*').forEach(cleanNode);
}

/** 於獨立匯出 SVG 中建立世界座標對齊之純向量參考網格 */
function appendExportGrid(
  exportSvg: SVGSVGElement,
  defsEl: SVGDefsElement,
  metrics: ExportMetrics,
  gridStyle: 'lines' | 'dots',
  backgroundColor: string
): void {
  const { viewBoxX, viewBoxY, widthPx, heightPx } = metrics;
  const maxX = viewBoxX + widthPx;
  const maxY = viewBoxY + heightPx;
  const palette = getCanvasPalette(backgroundColor);
  const gridGroup = document.createElementNS(SVG_NS, 'g');
  gridGroup.setAttribute('id', 'export-grid');

  if (gridStyle === 'dots') {
    const pattern = document.createElementNS(SVG_NS, 'pattern');
    pattern.setAttribute('id', 'rp-export-grid-dots');
    pattern.setAttribute('width', String(GRID_UNIT));
    pattern.setAttribute('height', String(GRID_UNIT));
    pattern.setAttribute('patternUnits', 'userSpaceOnUse');

    const corners = [
      [0, 0],
      [GRID_UNIT, 0],
      [0, GRID_UNIT],
      [GRID_UNIT, GRID_UNIT],
    ];
    for (const [cx, cy] of corners) {
      const dot = document.createElementNS(SVG_NS, 'circle');
      dot.setAttribute('cx', String(cx));
      dot.setAttribute('cy', String(cy));
      dot.setAttribute('r', '1.35');
      dot.setAttribute('fill', palette.exportGridDot);
      pattern.appendChild(dot);
    }
    defsEl.appendChild(pattern);

    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(viewBoxX));
    rect.setAttribute('y', String(viewBoxY));
    rect.setAttribute('width', String(widthPx));
    rect.setAttribute('height', String(heightPx));
    rect.setAttribute('fill', 'url(#rp-export-grid-dots)');
    gridGroup.appendChild(rect);
    exportSvg.appendChild(gridGroup);
    return;
  }

  // 細格線＋每 5 格主格線，合併為 2 條簡潔 <path> 確保大圖檔案精簡且 Illustrator 相容
  const startCol = Math.ceil(viewBoxX / GRID_UNIT);
  const endCol = Math.floor(maxX / GRID_UNIT);
  const startRow = Math.ceil(viewBoxY / GRID_UNIT);
  const endRow = Math.floor(maxY / GRID_UNIT);

  const minorParts: string[] = [];
  const majorParts: string[] = [];

  for (let col = startCol; col <= endCol; col++) {
    const x = col * GRID_UNIT;
    const cmd = `M${x} ${viewBoxY}V${maxY}`;
    if (col % 5 === 0) majorParts.push(cmd);
    else minorParts.push(cmd);
  }

  for (let row = startRow; row <= endRow; row++) {
    const y = row * GRID_UNIT;
    const cmd = `M${viewBoxX} ${y}H${maxX}`;
    if (row % 5 === 0) majorParts.push(cmd);
    else minorParts.push(cmd);
  }

  if (minorParts.length > 0) {
    const minorPath = document.createElementNS(SVG_NS, 'path');
    minorPath.setAttribute('d', minorParts.join(' '));
    minorPath.setAttribute('fill', 'none');
    minorPath.setAttribute('stroke', palette.exportGridMinorLine);
    minorPath.setAttribute('stroke-width', '1');
    gridGroup.appendChild(minorPath);
  }

  if (majorParts.length > 0) {
    const majorPath = document.createElementNS(SVG_NS, 'path');
    majorPath.setAttribute('d', majorParts.join(' '));
    majorPath.setAttribute('fill', 'none');
    majorPath.setAttribute('stroke', palette.exportGridMajorLine);
    majorPath.setAttribute('stroke-width', '1');
    gridGroup.appendChild(majorPath);
  }

  exportSvg.appendChild(gridGroup);
}

/**
 * 組裝可獨立開啟之乾淨 SVG 字串（相容瀏覽器、Adobe Illustrator、Inkscape、Figma）。
 */
export function buildCleanExportSvg(
  svgEl: SVGSVGElement,
  project: ProjectData,
  options: ExportOptions
): { svgString: string; metrics: ExportMetrics } {
  const bounds = computeExportContentBounds(svgEl, project);
  const metrics = computeExportMetrics(bounds, options.paddingGrids);
  const { viewBoxX, viewBoxY, widthPx, heightPx } = metrics;

  const exportSvg = document.createElementNS(SVG_NS, 'svg');
  exportSvg.setAttribute('xmlns', SVG_NS);
  exportSvg.setAttribute('xmlns:xlink', XLINK_NS);
  exportSvg.setAttribute('width', String(widthPx));
  exportSvg.setAttribute('height', String(heightPx));
  exportSvg.setAttribute(
    'viewBox',
    `${viewBoxX} ${viewBoxY} ${widthPx} ${heightPx}`
  );

  // 文件標題
  const titleEl = document.createElementNS(SVG_NS, 'title');
  titleEl.textContent = project.settings.projectName || 'RailPainter Map';
  exportSvg.appendChild(titleEl);

  // 字型與繪製順序聲明（避免匯入設計軟體跑版）
  const defsEl = document.createElementNS(SVG_NS, 'defs');
  const styleEl = document.createElementNS(SVG_NS, 'style');
  styleEl.textContent = [
    `text { font-family: 'Noto Sans TC', 'PingFang TC', 'Microsoft JhengHei', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif; }`,
  ].join('\n');
  defsEl.appendChild(styleEl);
  exportSvg.appendChild(defsEl);

  // 1) 可選背景底色
  if (options.includeBackground) {
    const bgRect = document.createElementNS(SVG_NS, 'rect');
    bgRect.setAttribute('id', 'export-background');
    bgRect.setAttribute('x', String(viewBoxX));
    bgRect.setAttribute('y', String(viewBoxY));
    bgRect.setAttribute('width', String(widthPx));
    bgRect.setAttribute('height', String(heightPx));
    bgRect.setAttribute('fill', project.settings.backgroundColor);
    exportSvg.appendChild(bgRect);
  }

  // 2) 可選參考網格
  if (options.includeGrid) {
    appendExportGrid(
      exportSvg,
      defsEl,
      metrics,
      options.gridStyle,
      project.settings.backgroundColor
    );
  }

  // 3) 依正式順序複製 10 個內容圖層並清除選取框／命中熱區
  for (const layerId of EXPORT_LAYER_IDS) {
    const srcLayer = svgEl.querySelector(`#${layerId}`);
    if (!srcLayer || srcLayer.childElementCount === 0) continue;
    const cloned = srcLayer.cloneNode(true) as Element;
    sanitizeClonedLayer(cloned);
    if (cloned.childElementCount > 0) {
      exportSvg.appendChild(cloned);
    }
  }

  const serialized = new XMLSerializer().serializeToString(exportSvg);
  const svgString = `<?xml version="1.0" encoding="UTF-8"?>\n${serialized}`;
  return { svgString, metrics };
}

/** 觸發下載乾淨 .svg 向量檔案 */
export function downloadExportSvg(
  svgString: string,
  projectName: string
): string {
  const filename = `${sanitizeFilename(projectName)}.svg`;
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

const MAX_CANVAS_EDGE = 16384;
const MAX_CANVAS_AREA = 180_000_000;

/**
 * 將乾淨 SVG 光柵化繪製於離屏 Canvas 並下載高解析度 PNG（支援 1x～4x 與透明底）。
 */
export async function exportSvgToPng(
  svgString: string,
  widthPx: number,
  heightPx: number,
  scale: ExportPngScale,
  projectName: string
): Promise<string> {
  const targetWidth = Math.round(widthPx * scale);
  const targetHeight = Math.round(heightPx * scale);

  if (
    targetWidth > MAX_CANVAS_EDGE ||
    targetHeight > MAX_CANVAS_EDGE ||
    targetWidth * targetHeight > MAX_CANVAS_AREA
  ) {
    throw new Error(
      `輸出尺寸 ${targetWidth} × ${targetHeight} px 超過瀏覽器單張畫布上限，請改選較低倍率或改用無損 SVG 向量匯出。`
    );
  }

  const svgBlob = new Blob([svgString], {
    type: 'image/svg+xml;charset=utf-8',
  });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => resolve(image);
      image.onerror = () =>
        reject(new Error('無法將 SVG 向量圖載入為影像，請稍後再試。'));
      image.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('瀏覽器無法建立 2D 繪圖環境，無法匯出 PNG。');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('無法產生 PNG 圖檔（可能超出記憶體限制）。'));
        },
        'image/png'
      );
    });

    const suffix = scale > 1 ? `@${scale}x` : '';
    const filename = `${sanitizeFilename(projectName)}${suffix}.png`;
    const pngUrl = URL.createObjectURL(pngBlob);
    const link = document.createElement('a');
    link.href = pngUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
    return filename;
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}
