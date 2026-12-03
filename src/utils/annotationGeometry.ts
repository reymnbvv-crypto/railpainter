import type {
  ProjectData,
  TextAnnotation,
  TextAnnotationAlign,
  TextAnnotationLayer,
  TextAnnotationPresetId,
} from '../types/map';
import { estimateTextWidthPx } from './widgetGeometry';

export interface TextAnnotationPreset {
  id: TextAnnotationPresetId;
  label: string;
  shortDesc: string;
  defaultLayer: TextAnnotationLayer;
  defaultText: string;
  defaultSubText: string;
  fontSize: number;
  letterSpacing: number;
  color: string;
  opacity: number;
  bold: boolean;
  italic: boolean;
  align: TextAnnotationAlign;
  haloEnabled: boolean;
  pillEnabled: boolean;
  pillColor: string;
}

/** 四款軌道交通地圖專用地理浮水印與自由文字標註預設 */
export const TEXT_ANNOTATION_PRESETS: TextAnnotationPreset[] = [
  {
    id: 'river-label',
    label: '河川／海域水名',
    shortDesc: '底層斜體藍字・寬字距貼河道',
    defaultLayer: 'bg',
    defaultText: '淡水河',
    defaultSubText: 'Tamsui River',
    fontSize: 16,
    letterSpacing: 5,
    color: '#2B6CB0',
    opacity: 0.72,
    bold: true,
    italic: true,
    align: 'center',
    haloEnabled: false,
    pillEnabled: false,
    pillColor: '#0F172A',
  },
  {
    id: 'district-watermark',
    label: '行政區浮水印',
    shortDesc: '底層大字淺灰・不干擾線路',
    defaultLayer: 'bg',
    defaultText: '中正區',
    defaultSubText: 'ZHONGZHENG DIST.',
    fontSize: 26,
    letterSpacing: 8,
    color: '#64748B',
    opacity: 0.34,
    bold: true,
    italic: false,
    align: 'center',
    haloEnabled: false,
    pillEnabled: false,
    pillColor: '#0F172A',
  },
  {
    id: 'landmark-note',
    label: '地標／自由註解',
    shortDesc: '頂層清晰白描邊・跨線易讀',
    defaultLayer: 'fg',
    defaultText: '重要地標註解',
    defaultSubText: 'Landmark Note',
    fontSize: 13.5,
    letterSpacing: 0.5,
    color: '#1E293B',
    opacity: 0.96,
    bold: true,
    italic: false,
    align: 'center',
    haloEnabled: true,
    pillEnabled: false,
    pillColor: '#0F172A',
  },
  {
    id: 'callout-badge',
    label: '膠囊標註框',
    shortDesc: '頂層色塊膠囊・施工／費率提示',
    defaultLayer: 'fg',
    defaultText: '興建中 · 預計通車',
    defaultSubText: '',
    fontSize: 12,
    letterSpacing: 0.5,
    color: '#FFFFFF',
    opacity: 1,
    bold: true,
    italic: false,
    align: 'center',
    haloEnabled: false,
    pillEnabled: true,
    pillColor: '#0F172A',
  },
];

/** 8 方位快捷旋轉角度（方便貼合水平、垂直與 ±45° 斜向河道／線路） */
export const OCTILINEAR_ROTATIONS: { deg: number; label: string }[] = [
  { deg: 0, label: '0° →' },
  { deg: -45, label: '-45° ↗' },
  { deg: 45, label: '+45° ↘' },
  { deg: -90, label: '-90° ↑' },
  { deg: 90, label: '+90° ↓' },
];

export function getTextAnnotationPreset(
  id: TextAnnotationPresetId
): TextAnnotationPreset {
  return (
    TEXT_ANNOTATION_PRESETS.find((p) => p.id === id) ??
    TEXT_ANNOTATION_PRESETS[0]
  );
}

/** 循環切換下一個 8 方位旋轉角度（供工具 A 按 Tab / F 快速貼合斜向河道） */
export function cycleOctilinearRotation(currentDeg: number): number {
  const idx = OCTILINEAR_ROTATIONS.findIndex((r) => r.deg === currentDeg);
  return OCTILINEAR_ROTATIONS[(idx + 1) % OCTILINEAR_ROTATIONS.length].deg;
}

export interface AnnotationLocalBox {
  x: number;
  y: number;
  width: number;
  height: number;
  lines: string[];
  lineHeight: number;
  subFontSize: number;
  firstLineY: number;
  subY: number | null;
}

/** 計算單一自由文字標註在未旋轉本地座標系中的外接框與行高（供膠囊底框、選取框與匯出共用） */
export function computeAnnotationLocalBox(
  ann: TextAnnotation
): AnnotationLocalBox {
  const rawLines = (ann.text || '文字標註').split('\n');
  const lines = rawLines.length > 0 ? rawLines : ['文字標註'];
  const lineHeight = Math.round(ann.fontSize * 1.32);

  const measureTracked = (str: string, size: number, spacing: number) => {
    if (!str) return 0;
    const baseW = estimateTextWidthPx(str, size);
    const extraTrack = Math.max(0, Array.from(str).length - 1) * spacing;
    return baseW + extraTrack;
  };

  let maxLineW = 0;
  for (const line of lines) {
    maxLineW = Math.max(
      maxLineW,
      measureTracked(line, ann.fontSize, ann.letterSpacing)
    );
  }

  const subText = ann.subText.trim();
  const subFontSize = Math.max(9.5, Math.round(ann.fontSize * 0.62 * 10) / 10);
  const subSpacing = Math.min(ann.letterSpacing * 0.45, 4);
  if (subText) {
    maxLineW = Math.max(
      maxLineW,
      measureTracked(subText, subFontSize, subSpacing)
    );
  }

  const mainHeight = lines.length * lineHeight;
  const subGap = subText ? Math.round(subFontSize * 0.45) : 0;
  const subHeight = subText ? Math.round(subFontSize * 1.2) : 0;
  const totalTextH = mainHeight + subGap + subHeight;

  const padX = ann.pillEnabled ? Math.max(10, ann.fontSize * 0.72) : 6;
  const padY = ann.pillEnabled ? Math.max(6, ann.fontSize * 0.42) : 4;

  const width = Math.max(28, Math.ceil(maxLineW + padX * 2));
  const height = Math.max(20, Math.ceil(totalTextH + padY * 2));

  // 以錨點 (0, 0) 為垂直中心；水平依 align 決定左／中／右對齊
  const boxX =
    ann.align === 'left'
      ? -padX
      : ann.align === 'right'
        ? -width + padX
        : -width / 2;
  const boxY = -height / 2;

  const firstLineY = boxY + padY + ann.fontSize * 0.88;
  const subY = subText
    ? boxY + padY + mainHeight + subGap + subFontSize * 0.82
    : null;

  return {
    x: boxX,
    y: boxY,
    width,
    height,
    lines,
    lineHeight,
    subFontSize,
    firstLineY,
    subY,
  };
}

/** 整組平移單一文字標註座標 */
export function applyTranslateAnnotation(
  project: ProjectData,
  annotationId: string,
  dx: number,
  dy: number
): ProjectData {
  if (dx === 0 && dy === 0) return project;
  const target = project.textAnnotations[annotationId];
  if (!target) return project;
  return {
    ...project,
    textAnnotations: {
      ...project.textAnnotations,
      [annotationId]: {
        ...target,
        x: Math.round((target.x + dx) * 100) / 100,
        y: Math.round((target.y + dy) * 100) / 100,
      },
    },
  };
}
