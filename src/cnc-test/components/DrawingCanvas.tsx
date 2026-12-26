import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronRight,
  Circle,
  CornerDownLeft,
  Download,
  Eraser,
  FlipHorizontal2,
  Magnet,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  Pencil,
  Ruler,
  Sparkles,
  Spline,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import {
  DrawingElement,
  DrawingLayer,
  DrawingPoint,
  DrawingTool,
  FIELD_LIMITS,
  LAYER_META,
} from '../types/cnc';
import { buildBlueprintDxf, buildBlueprintSvg, downloadTextFile } from '../lib/cadExport';
import {
  computeDrawingAutoComplete,
  SavedShapeTemplate,
} from '../lib/drawingAutoComplete';

interface DrawingCanvasProps {
  sheetWidthMm: number;
  sheetHeightMm: number;
  elements: DrawingElement[];
  onChange?: (elements: DrawingElement[]) => void;
  title?: string;
  readOnly?: boolean;
  compact?: boolean;
  customShapes?: SavedShapeTemplate[];
}

const TOOLS: { id: DrawingTool; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'select', label: 'არჩევა', icon: MousePointer2 },
  { id: 'rect', label: 'მართკუთხ.', icon: Square },
  { id: 'circle', label: 'წრე', icon: Circle },
  { id: 'line', label: 'ხაზი', icon: Minus },
  { id: 'arc', label: 'რადიუსი', icon: Spline },
  { id: 'freehand', label: 'ფანქარი', icon: Pencil },
  { id: 'dimension', label: 'ზომა', icon: Ruler },
  { id: 'text', label: 'ტექსტი', icon: Type },
];

interface CornerFilletCandidate {
  kind: 'lines' | 'rect';
  vertex: DrawingPoint;
  p1: DrawingPoint;
  p2: DrawingPoint;
  layer: DrawingLayer;
  line1Id?: string;
  line1End?: 'a' | 'b';
  line2Id?: string;
  line2End?: 'a' | 'b';
  rectId?: string;
  rectCorner?: 0 | 1 | 2 | 3;
}

function buildArcControlPoint(a: DrawingPoint, b: DrawingPoint, radiusMm: number, flip: boolean): DrawingPoint {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1) return { x: mx, y: my };
  const nx = -dy / chord;
  const ny = dx / chord;
  const sagitta = Math.max(8, Math.min(chord * 0.65, radiusMm * 0.9));
  const dir = flip ? -1 : 1;
  return {
    x: Math.round(mx + nx * sagitta * dir),
    y: Math.round(my + ny * sagitta * dir),
  };
}

function findCornerFillet(
  elements: DrawingElement[],
  cursor: DrawingPoint,
  radiusMm: number,
  hitTol: number,
): CornerFilletCandidate | null {
  let bestDist = hitTol;
  let best: CornerFilletCandidate | null = null;

  // 1) Check intersections/corners between two connected line segments
  const lines = elements.filter((el) => el.type === 'line');
  for (let i = 0; i < lines.length; i++) {
    const l1 = lines[i];
    const ends1: { pt: DrawingPoint; other: DrawingPoint; which: 'a' | 'b' }[] = [
      { pt: { x: l1.x1, y: l1.y1 }, other: { x: l1.x2, y: l1.y2 }, which: 'a' },
      { pt: { x: l1.x2, y: l1.y2 }, other: { x: l1.x1, y: l1.y1 }, which: 'b' },
    ];
    for (let j = i + 1; j < lines.length; j++) {
      const l2 = lines[j];
      const ends2: { pt: DrawingPoint; other: DrawingPoint; which: 'a' | 'b' }[] = [
        { pt: { x: l2.x1, y: l2.y1 }, other: { x: l2.x2, y: l2.y2 }, which: 'a' },
        { pt: { x: l2.x2, y: l2.y2 }, other: { x: l2.x1, y: l2.y1 }, which: 'b' },
      ];
      for (const e1 of ends1) {
        for (const e2 of ends2) {
          const joinDist = Math.hypot(e1.pt.x - e2.pt.x, e1.pt.y - e2.pt.y);
          if (joinDist > hitTol * 0.65) continue;
          const v = { x: (e1.pt.x + e2.pt.x) / 2, y: (e1.pt.y + e2.pt.y) / 2 };
          const dCursor = Math.hypot(cursor.x - v.x, cursor.y - v.y);
          if (dCursor >= bestDist) continue;

          const len1 = Math.hypot(e1.other.x - v.x, e1.other.y - v.y);
          const len2 = Math.hypot(e2.other.x - v.x, e2.other.y - v.y);
          if (len1 < 12 || len2 < 12) continue;

          const u1x = (e1.other.x - v.x) / len1;
          const u1y = (e1.other.y - v.y) / len1;
          const u2x = (e2.other.x - v.x) / len2;
          const u2y = (e2.other.y - v.y) / len2;
          const dot = Math.max(-1, Math.min(1, u1x * u2x + u1y * u2y));
          const theta = Math.acos(dot);
          if (theta < 0.18 || theta > Math.PI - 0.18) continue;

          const tanHalf = Math.tan(theta / 2);
          const desiredTrim = radiusMm / Math.max(0.15, tanHalf);
          const trim = Math.max(6, Math.min(desiredTrim, len1 * 0.48, len2 * 0.48));
          bestDist = dCursor;
          best = {
            kind: 'lines',
            vertex: { x: Math.round(v.x), y: Math.round(v.y) },
            p1: { x: Math.round(v.x + u1x * trim), y: Math.round(v.y + u1y * trim) },
            p2: { x: Math.round(v.x + u2x * trim), y: Math.round(v.y + u2y * trim) },
            layer: l1.layer,
            line1Id: l1.id,
            line1End: e1.which,
            line2Id: l2.id,
            line2End: e2.which,
          };
        }
      }
    }
  }

  // 2) Check corners of rectangles
  for (const el of elements) {
    if (el.type !== 'rect') continue;
    const x1 = Math.min(el.x1, el.x2);
    const y1 = Math.min(el.y1, el.y2);
    const x2 = Math.max(el.x1, el.x2);
    const y2 = Math.max(el.y1, el.y2);
    const w = x2 - x1;
    const h = y2 - y1;
    if (w < 20 || h < 20) continue;

    const r = Math.max(6, Math.min(radiusMm, w * 0.45, h * 0.45));
    const corners: { v: DrawingPoint; p1: DrawingPoint; p2: DrawingPoint; idx: 0 | 1 | 2 | 3 }[] = [
      { idx: 0, v: { x: x1, y: y1 }, p1: { x: x1, y: y1 + r }, p2: { x: x1 + r, y: y1 } },
      { idx: 1, v: { x: x2, y: y1 }, p1: { x: x2 - r, y: y1 }, p2: { x: x2, y: y1 + r } },
      { idx: 2, v: { x: x2, y: y2 }, p1: { x: x2, y: y2 - r }, p2: { x: x2 - r, y: y2 } },
      { idx: 3, v: { x: x1, y: y2 }, p1: { x: x1 + r, y: y2 }, p2: { x: x1, y: y2 - r } },
    ];
    for (const c of corners) {
      const d = Math.hypot(cursor.x - c.v.x, cursor.y - c.v.y);
      if (d < bestDist) {
        bestDist = d;
        best = {
          kind: 'rect',
          vertex: c.v,
          p1: { x: Math.round(c.p1.x), y: Math.round(c.p1.y) },
          p2: { x: Math.round(c.p2.x), y: Math.round(c.p2.y) },
          layer: el.layer,
          rectId: el.id,
          rectCorner: c.idx,
        };
      }
    }
  }

  return best;
}

const LAYERS: DrawingLayer[] = ['cut', 'pocket', 'engrave', 'note'];

function makeElementId(): string {
  return `el_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export const DrawingCanvas: React.FC<DrawingCanvasProps> = ({
  sheetWidthMm,
  sheetHeightMm,
  elements,
  onChange,
  title = 'CNC-ნახაზი',
  readOnly = false,
  compact = false,
  customShapes,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [activeTool, setActiveTool] = useState<DrawingTool>('rect');
  const [activeLayer, setActiveLayer] = useState<DrawingLayer>('cut');
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [autoCompleteEnabled, setAutoCompleteEnabled] = useState(true);
  const [radiusMm, setRadiusMm] = useState(35);
  const [arcFlip, setArcFlip] = useState(false);
  const [filletPreview, setFilletPreview] = useState<CornerFilletCandidate | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<DrawingElement[] | null>(null);
  const [suggestionIdx, setSuggestionIdx] = useState(0);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [lastAcceptedUndoLen, setLastAcceptedUndoLen] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cursorMm, setCursorMm] = useState<DrawingPoint | null>(null);
  const [draftEl, setDraftEl] = useState<DrawingElement | null>(null);
  const [dragState, setDragState] = useState<{
    id: string;
    startX: number;
    startY: number;
    original: DrawingElement;
  } | null>(null);
  const [pendingText, setPendingText] = useState<{ x: number; y: number } | null>(null);
  const [textInput, setTextInput] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const safeW = Math.max(100, sheetWidthMm || 2800);
  const safeH = Math.max(100, sheetHeightMm || 2070);
  const maxDim = Math.max(safeW, safeH);
  const pad = Math.round(maxDim * 0.08);
  const strokeUnit = Math.max(2, maxDim / 340);
  const fontSize = Math.max(30, Math.round(maxDim / 34));
  const rulerFontSize = Math.max(24, Math.round(maxDim / 42));
  const gridStep = safeW > 1800 ? 100 : 50;

  const elementsKey = useMemo(() => {
    if (elements.length === 0) return 'empty';
    const last = elements[elements.length - 1];
    return `${elements.length}_${last.id}_${Math.round(last.x2)}_${Math.round(last.y2)}`;
  }, [elements]);

  const suggestions = useMemo(() => {
    if (readOnly || !autoCompleteEnabled || !onChange || draftEl || dragState || pendingText) {
      return [];
    }
    return computeDrawingAutoComplete(elements, safeW, safeH, customShapes || []);
  }, [readOnly, autoCompleteEnabled, onChange, draftEl, dragState, pendingText, elements, safeW, safeH, customShapes]);

  const isDismissed = dismissedKey === elementsKey;
  const activeSuggestion =
    !isDismissed && suggestions.length > 0
      ? suggestions[suggestionIdx % suggestions.length]
      : null;

  useEffect(() => {
    setSuggestionIdx(0);
  }, [elementsKey]);

  const acceptSuggestion = useCallback(() => {
    if (!activeSuggestion || !onChange || readOnly) return;
    setLastAcceptedUndoLen(elements.length);
    const committed = activeSuggestion.elements.map((el) => ({
      ...el,
      id: makeElementId(),
      points: el.points.map((p) => ({ ...p })),
    }));
    onChange([...elements, ...committed]);
    setSelectedId(null);
    setDismissedKey(null);
  }, [activeSuggestion, onChange, readOnly, elements]);

  useEffect(() => {
    if (readOnly || !activeSuggestion || pendingText) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const active = document.activeElement as HTMLElement | null;
      const tag = (active?.tagName || '').toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        active?.isContentEditable
      ) {
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        acceptSuggestion();
      } else if (e.key === 'Tab' && suggestions.length > 1) {
        e.preventDefault();
        e.stopPropagation();
        setSuggestionIdx((prev) => (prev + 1) % suggestions.length);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setDismissedKey(elementsKey);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [readOnly, activeSuggestion, pendingText, acceptSuggestion, suggestions.length, elementsKey]);

  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pendingText || (!isDismissed && suggestions.length > 0)) return;
      const active = document.activeElement as HTMLElement | null;
      const tag = (active?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      e.preventDefault();
      setIsFullscreen(false);
    };

    window.addEventListener('keydown', onEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onEsc);
    };
  }, [isFullscreen, pendingText, isDismissed, suggestions.length]);

  const clientToMm = (clientX: number, clientY: number): DrawingPoint => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const vbX = -pad;
    const vbY = -pad;
    const vbW = safeW + pad * 2;
    const vbH = safeH + pad * 2;

    // Account for preserveAspectRatio="xMidYMid meet"
    const scale = Math.min(rect.width / vbW, rect.height / vbH);
    const renderedW = vbW * scale;
    const renderedH = vbH * scale;
    const offsetX = (rect.width - renderedW) / 2;
    const offsetY = (rect.height - renderedH) / 2;

    let x = (clientX - rect.left - offsetX) / scale + vbX;
    let y = (clientY - rect.top - offsetY) / scale + vbY;

    if (snapToGrid && activeTool !== 'freehand') {
      const step = gridStep / 2;
      x = Math.round(x / step) * step;
      y = Math.round(y / step) * step;
    } else {
      x = Math.round(x);
      y = Math.round(y);
    }

    return {
      x: Math.max(-pad, Math.min(safeW + pad, x)),
      y: Math.max(-pad, Math.min(safeH + pad, y)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (readOnly || !onChange) return;
    if (e.button !== 0) return;

    const pt = clientToMm(e.clientX, e.clientY);

    if (activeTool === 'select') {
      const target = (e.target as Element).closest('[data-el-id]');
      const elId = target?.getAttribute('data-el-id') || null;
      setSelectedId(elId);
      if (elId) {
        const found = elements.find((item) => item.id === elId);
        if (found) {
          setDragState({ id: elId, startX: pt.x, startY: pt.y, original: found });
          svgRef.current?.setPointerCapture(e.pointerId);
        }
      }
      return;
    }

    if (elements.length >= FIELD_LIMITS.maxDrawingElements) {
      return;
    }

    if (activeTool === 'text') {
      setPendingText(pt);
      setTextInput('');
      return;
    }

    if (activeTool === 'arc') {
      const hitTol = Math.max(45, maxDim * 0.055);
      const corner = findCornerFillet(elements, pt, Math.max(5, radiusMm), hitTol);
      if (corner) {
        setUndoSnapshot(elements.map((el) => ({ ...el, points: el.points.map((p) => ({ ...p })) })));
        setLastAcceptedUndoLen(null);

        if (corner.kind === 'lines' && corner.line1Id && corner.line2Id) {
          const updated = elements.map((el) => {
            if (el.id === corner.line1Id) {
              return corner.line1End === 'a'
                ? { ...el, x1: corner.p1.x, y1: corner.p1.y }
                : { ...el, x2: corner.p1.x, y2: corner.p1.y };
            }
            if (el.id === corner.line2Id) {
              return corner.line2End === 'a'
                ? { ...el, x1: corner.p2.x, y1: corner.p2.y }
                : { ...el, x2: corner.p2.x, y2: corner.p2.y };
            }
            return el;
          });
          const arcEl: DrawingElement = {
            id: makeElementId(),
            type: 'arc',
            layer: corner.layer,
            x1: corner.p1.x,
            y1: corner.p1.y,
            x2: corner.p2.x,
            y2: corner.p2.y,
            text: '',
            points: [corner.vertex],
          };
          onChange([...updated, arcEl]);
          setSelectedId(arcEl.id);
          setFilletPreview(null);
          return;
        }

        if (corner.kind === 'rect' && corner.rectId !== undefined && corner.rectCorner !== undefined) {
          const rect = elements.find((el) => el.id === corner.rectId);
          if (rect) {
            const x1 = Math.min(rect.x1, rect.x2);
            const y1 = Math.min(rect.y1, rect.y2);
            const x2 = Math.max(rect.x1, rect.x2);
            const y2 = Math.max(rect.y1, rect.y2);
            const pts = [
              { x: x1, y: y1 },
              { x: x2, y: y1 },
              { x: x2, y: y2 },
              { x: x1, y: y2 },
            ];
            const cIdx = corner.rectCorner;
            const makeSeg = (a: DrawingPoint, b: DrawingPoint): DrawingElement => ({
              id: makeElementId(),
              type: 'line',
              layer: rect.layer,
              x1: Math.round(a.x),
              y1: Math.round(a.y),
              x2: Math.round(b.x),
              y2: Math.round(b.y),
              text: '',
              points: [],
            });
            const newLines: DrawingElement[] = [];
            for (let side = 0; side < 4; side++) {
              const a = pts[side];
              const b = pts[(side + 1) % 4];
              if (side === cIdx) {
                newLines.push(makeSeg(corner.p2, b));
              } else if ((side + 1) % 4 === cIdx) {
                newLines.push(makeSeg(a, corner.p1));
              } else {
                newLines.push(makeSeg(a, b));
              }
            }
            const arcEl: DrawingElement = {
              id: makeElementId(),
              type: 'arc',
              layer: rect.layer,
              x1: corner.p1.x,
              y1: corner.p1.y,
              x2: corner.p2.x,
              y2: corner.p2.y,
              text: '',
              points: [corner.vertex],
            };
            const remaining = elements.filter((el) => el.id !== rect.id);
            onChange([...remaining, ...newLines, arcEl]);
            setSelectedId(arcEl.id);
            setFilletPreview(null);
            return;
          }
        }
      }
    }

    const layer: DrawingLayer = activeTool === 'dimension' ? 'note' : activeLayer;
    setSelectedId(null);
    setDraftEl({
      id: makeElementId(),
      type: activeTool,
      layer,
      x1: pt.x,
      y1: pt.y,
      x2: pt.x,
      y2: pt.y,
      text: '',
      points: activeTool === 'freehand' ? [pt] : activeTool === 'arc' ? [pt] : [],
    });
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToMm(e.clientX, e.clientY);
    setCursorMm(pt);

    if (readOnly || !onChange) return;

    if (activeTool === 'arc' && !draftEl && !dragState) {
      const hitTol = Math.max(45, maxDim * 0.055);
      setFilletPreview(findCornerFillet(elements, pt, Math.max(5, radiusMm), hitTol));
    } else if (filletPreview) {
      setFilletPreview(null);
    }

    if (dragState) {
      const dx = pt.x - dragState.startX;
      const dy = pt.y - dragState.startY;
      const orig = dragState.original;
      const moved: DrawingElement = {
        ...orig,
        x1: orig.x1 + dx,
        y1: orig.y1 + dy,
        x2: orig.x2 + dx,
        y2: orig.y2 + dy,
        points: orig.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
      };
      onChange(elements.map((item) => (item.id === dragState.id ? moved : item)));
      return;
    }

    if (!draftEl) return;

    if (draftEl.type === 'freehand') {
      const last = draftEl.points[draftEl.points.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= Math.max(12, maxDim / 180)) {
        if (draftEl.points.length < FIELD_LIMITS.maxFreehandPoints - 2) {
          setDraftEl({
            ...draftEl,
            x2: pt.x,
            y2: pt.y,
            points: [...draftEl.points, pt],
          });
        }
      }
    } else if (draftEl.type === 'arc') {
      const ctrl = buildArcControlPoint({ x: draftEl.x1, y: draftEl.y1 }, pt, Math.max(5, radiusMm), arcFlip);
      setDraftEl({ ...draftEl, x2: pt.x, y2: pt.y, points: [ctrl] });
    } else {
      setDraftEl({ ...draftEl, x2: pt.x, y2: pt.y });
    }
  };

  const handlePointerUp = () => {
    if (dragState) {
      setDragState(null);
      return;
    }
    if (!draftEl || !onChange) return;

    const minMove = Math.max(15, maxDim / 150);
    const dist = Math.hypot(draftEl.x2 - draftEl.x1, draftEl.y2 - draftEl.y1);
    const validFreehand = draftEl.type === 'freehand' && draftEl.points.length >= 2;
    const validShape = draftEl.type !== 'freehand' && dist >= minMove;

    if (validFreehand || validShape) {
      const finalEl: DrawingElement =
        draftEl.type === 'dimension'
          ? { ...draftEl, text: `${Math.round(dist)} მმ` }
          : draftEl;
      onChange([...elements, finalEl]);
      setUndoSnapshot(null);
      setSelectedId(finalEl.id);
    }
    setDraftEl(null);
  };

  const commitText = () => {
    if (!pendingText || !onChange) return;
    const clean = textInput.trim().slice(0, FIELD_LIMITS.maxTextAnnotation);
    if (clean) {
      const el: DrawingElement = {
        id: makeElementId(),
        type: 'text',
        layer: activeLayer,
        x1: pendingText.x,
        y1: pendingText.y,
        x2: pendingText.x,
        y2: pendingText.y,
        text: clean,
        points: [],
      };
      onChange([...elements, el]);
      setSelectedId(el.id);
    }
    setPendingText(null);
    setTextInput('');
  };

  const handleUndo = () => {
    if (!onChange || elements.length === 0) return;
    if (undoSnapshot) {
      onChange(undoSnapshot);
      setUndoSnapshot(null);
    } else if (lastAcceptedUndoLen !== null && lastAcceptedUndoLen < elements.length) {
      onChange(elements.slice(0, lastAcceptedUndoLen));
      setLastAcceptedUndoLen(null);
    } else {
      onChange(elements.slice(0, -1));
    }
    setSelectedId(null);
  };

  const handleDeleteSelected = () => {
    if (!onChange || !selectedId) return;
    setUndoSnapshot(null);
    setLastAcceptedUndoLen(null);
    onChange(elements.filter((el) => el.id !== selectedId));
    setSelectedId(null);
  };

  const handleClear = () => {
    if (!onChange || elements.length === 0) return;
    setUndoSnapshot(null);
    setLastAcceptedUndoLen(null);
    onChange([]);
    setSelectedId(null);
  };

  const handleExportSvg = () => {
    const svg = buildBlueprintSvg(safeW, safeH, elements, title);
    const safeName = title.replace(/[^a-zA-Z0-9_-]/g, '_') || 'cnc_blueprint';
    downloadTextFile(`${safeName}.svg`, svg, 'image/svg+xml;charset=utf-8');
  };

  const handleExportDxf = () => {
    const dxf = buildBlueprintDxf(safeW, safeH, elements);
    const safeName = title.replace(/[^a-zA-Z0-9_-]/g, '_') || 'cnc_blueprint';
    downloadTextFile(`${safeName}.dxf`, dxf, 'application/dxf;charset=utf-8');
  };

  const renderElement = (el: DrawingElement, isDraft = false) => {
    const meta = LAYER_META[el.layer] || LAYER_META.cut;
    const isSelected = !readOnly && !isDraft && selectedId === el.id;
    const sw = isSelected ? strokeUnit * 1.9 : strokeUnit * 1.25;
    const dash =
      el.layer === 'note' ? `${strokeUnit * 3.5} ${strokeUnit * 2.5}` : undefined;
    const commonProps = {
      'data-el-id': el.id,
      opacity: isDraft ? 0.72 : 1,
      style: { cursor: activeTool === 'select' && !readOnly ? 'move' : 'crosshair' },
    };

    if (el.type === 'rect') {
      const x = Math.min(el.x1, el.x2);
      const y = Math.min(el.y1, el.y2);
      const w = Math.abs(el.x2 - el.x1);
      const h = Math.abs(el.y2 - el.y1);
      return (
        <g key={el.id} {...commonProps}>
          <rect
            x={x}
            y={y}
            width={w}
            height={h}
            fill={isSelected ? 'rgba(29, 78, 216, 0.08)' : 'rgba(29, 78, 216, 0.025)'}
            stroke={meta.color}
            strokeWidth={sw}
            strokeDasharray={dash}
          />
          {(isDraft || isSelected) && w > maxDim * 0.08 && h > maxDim * 0.06 && (
            <text
              x={x + w / 2}
              y={y + h / 2}
              fill="#0F172A"
              fontSize={rulerFontSize}
              fontFamily="JetBrains Mono, monospace"
              textAnchor="middle"
              dominantBaseline="middle"
            >
              {Math.round(w)}×{Math.round(h)}
            </text>
          )}
        </g>
      );
    }

    if (el.type === 'circle') {
      const r = Math.hypot(el.x2 - el.x1, el.y2 - el.y1);
      return (
        <g key={el.id} {...commonProps}>
          <circle
            cx={el.x1}
            cy={el.y1}
            r={r}
            fill={isSelected ? 'rgba(29, 78, 216, 0.08)' : 'rgba(29, 78, 216, 0.025)'}
            stroke={meta.color}
            strokeWidth={sw}
            strokeDasharray={dash}
          />
          {(isDraft || isSelected) && r > maxDim * 0.04 && (
            <text
              x={el.x1}
              y={el.y1}
              fill="#0F172A"
              fontSize={rulerFontSize}
              fontFamily="JetBrains Mono, monospace"
              textAnchor="middle"
              dominantBaseline="middle"
            >
              Ø{Math.round(r * 2)}
            </text>
          )}
        </g>
      );
    }

    if (el.type === 'line') {
      return (
        <line
          key={el.id}
          {...commonProps}
          x1={el.x1}
          y1={el.y1}
          x2={el.x2}
          y2={el.y2}
          stroke={meta.color}
          strokeWidth={sw}
          strokeDasharray={dash}
          strokeLinecap="round"
        />
      );
    }

    if (el.type === 'arc') {
      const ctrl = el.points[0] || { x: (el.x1 + el.x2) / 2, y: (el.y1 + el.y2) / 2 };
      return (
        <g key={el.id} {...commonProps}>
          <path
            d={`M ${el.x1} ${el.y1} Q ${ctrl.x} ${ctrl.y} ${el.x2} ${el.y2}`}
            fill="none"
            stroke={meta.color}
            strokeWidth={sw}
            strokeDasharray={dash}
            strokeLinecap="round"
          />
          {(isDraft || isSelected) && (
            <circle cx={ctrl.x} cy={ctrl.y} r={strokeUnit * 1.8} fill={meta.color} fillOpacity={0.75} />
          )}
        </g>
      );
    }

    if (el.type === 'freehand' && el.points.length > 1) {
      const pts = el.points.map((p) => `${p.x},${p.y}`).join(' ');
      return (
        <polyline
          key={el.id}
          {...commonProps}
          points={pts}
          fill="none"
          stroke={meta.color}
          strokeWidth={sw}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    }

    if (el.type === 'dimension') {
      const dist = Math.round(Math.hypot(el.x2 - el.x1, el.y2 - el.y1));
      const mx = (el.x1 + el.x2) / 2;
      const my = (el.y1 + el.y2) / 2;
      const label = el.text || `${dist} მმ`;
      return (
        <g key={el.id} {...commonProps}>
          <line
            x1={el.x1}
            y1={el.y1}
            x2={el.x2}
            y2={el.y2}
            stroke={isSelected ? '#1D4ED8' : '#475569'}
            strokeWidth={strokeUnit}
            strokeDasharray={`${strokeUnit * 3} ${strokeUnit * 2}`}
          />
          <circle cx={el.x1} cy={el.y1} r={strokeUnit * 1.8} fill="#475569" />
          <circle cx={el.x2} cy={el.y2} r={strokeUnit * 1.8} fill="#475569" />
          <text
            x={mx}
            y={my - strokeUnit * 4}
            fill="#0F172A"
            fontSize={rulerFontSize}
            fontWeight={600}
            fontFamily="JetBrains Mono, monospace"
            textAnchor="middle"
          >
            {label}
          </text>
        </g>
      );
    }

    if (el.type === 'text') {
      return (
        <text
          key={el.id}
          {...commonProps}
          x={el.x1}
          y={el.y1}
          fill={isSelected ? '#1D4ED8' : meta.color}
          fontSize={fontSize}
          fontWeight={600}
          fontFamily="Noto Sans Georgian, sans-serif"
        >
          {el.text}
        </text>
      );
    }

    return null;
  };

  const renderGhostElement = (el: DrawingElement, idx: number) => {
    const ghostColor = '#10B981';
    const sw = strokeUnit * 1.35;
    const dash = `${strokeUnit * 4.5} ${strokeUnit * 2.5}`;

    if (el.type === 'rect') {
      const x = Math.min(el.x1, el.x2);
      const y = Math.min(el.y1, el.y2);
      const w = Math.abs(el.x2 - el.x1);
      const h = Math.abs(el.y2 - el.y1);
      return (
        <rect
          key={el.id}
          x={x}
          y={y}
          width={w}
          height={h}
          fill="rgba(16, 185, 129, 0.08)"
          stroke={ghostColor}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      );
    }

    if (el.type === 'circle') {
      const r = Math.hypot(el.x2 - el.x1, el.y2 - el.y1);
      return (
        <circle
          key={el.id}
          cx={el.x1}
          cy={el.y1}
          r={r}
          fill="rgba(16, 185, 129, 0.08)"
          stroke={ghostColor}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      );
    }

    if (el.type === 'line') {
      return (
        <g key={el.id}>
          <line
            x1={el.x1}
            y1={el.y1}
            x2={el.x2}
            y2={el.y2}
            stroke={ghostColor}
            strokeWidth={sw}
            strokeDasharray={dash}
            strokeLinecap="round"
          />
          {idx === 0 && (
            <circle
              cx={el.x1}
              cy={el.y1}
              r={strokeUnit * 2.2}
              fill={ghostColor}
              fillOpacity={0.9}
            />
          )}
        </g>
      );
    }

    if (el.type === 'arc') {
      const ctrl = el.points[0] || { x: (el.x1 + el.x2) / 2, y: (el.y1 + el.y2) / 2 };
      return (
        <path
          key={el.id}
          d={`M ${el.x1} ${el.y1} Q ${ctrl.x} ${ctrl.y} ${el.x2} ${el.y2}`}
          fill="none"
          stroke={ghostColor}
          strokeWidth={sw}
          strokeDasharray={dash}
          strokeLinecap="round"
        />
      );
    }

    if (el.type === 'freehand' && el.points.length > 1) {
      return (
        <polyline
          key={el.id}
          points={el.points.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          stroke={ghostColor}
          strokeWidth={sw}
          strokeDasharray={dash}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    }

    return null;
  };

  const canvasMarkup = (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-card flex flex-col w-screen h-screen overflow-hidden'
          : 'bg-card border border-border rounded-xl overflow-hidden flex flex-col'
      }
    >
      {!readOnly && (
        <div className="border-b border-border px-4 py-3 flex flex-col gap-3 shrink-0">
          {/* Tools Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {TOOLS.map((tool) => {
                const Icon = tool.icon;
                const active = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => {
                      setActiveTool(tool.id);
                      setPendingText(null);
                      setFilletPreview(null);
                    }}
                    title={tool.label}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{tool.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setAutoCompleteEnabled((prev) => !prev);
                  setDismissedKey(null);
                }}
                title="ავტო-დამხმარე (Enter-ით დასრულება)"
                className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  autoCompleteEnabled
                    ? 'nav-tab-active'
                    : 'text-muted-foreground hover:bg-muted'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span className="hidden md:inline">ავტო</span>
              </button>
              <button
                type="button"
                onClick={() => setSnapToGrid((prev) => !prev)}
                title="ბადეზე მიბმა"
                className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  snapToGrid
                    ? 'nav-tab-active'
                    : 'text-muted-foreground hover:bg-muted'
                }`}
              >
                <Magnet className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleUndo}
                disabled={elements.length === 0}
                title="უკან დაბრუნება"
                className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted rounded-md disabled:opacity-30 transition-colors cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              {selectedId && (
                <button
                  type="button"
                  onClick={handleDeleteSelected}
                  title="არჩეულის წაშლა"
                  className="p-1.5 text-destructive hover:bg-muted rounded-md transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={handleClear}
                disabled={elements.length === 0}
                title="გასუფთავება"
                className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-muted rounded-md disabled:opacity-30 transition-colors cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5" />
              </button>
              <span className="h-4 w-px bg-border mx-0.5" aria-hidden="true" />
              <button
                type="button"
                onClick={() => setIsFullscreen((prev) => !prev)}
                title={isFullscreen ? 'ჩვეულებრივ რეჟიმში დაბრუნება (Esc)' : 'მთელ ეკრანზე გახსნა'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isFullscreen
                    ? 'bg-primary text-primary-foreground border-primary hover:opacity-90'
                    : 'bg-card text-foreground border-border hover:bg-muted'
                }`}
              >
                {isFullscreen ? (
                  <>
                    <Minimize2 className="w-3.5 h-3.5" />
                    <span>დახურვა</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">სრული ეკრანი</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Layer Selector */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1">
              {LAYERS.map((layer) => {
                const meta = LAYER_META[layer];
                const active = activeLayer === layer;
                return (
                  <button
                    key={layer}
                    type="button"
                    onClick={() => setActiveLayer(layer)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-muted text-foreground font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: meta.color }}
                    />
                    {meta.label}
                  </button>
                );
              })}
            </div>
            <span className="font-mono tabular-nums text-muted-foreground">
              {elements.length}/{FIELD_LIMITS.maxDrawingElements} ელემენტი
            </span>
          </div>

          {/* Inline Radius Tool Controls */}
          {activeTool === 'arc' && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border text-xs">
              <span className="font-semibold text-foreground inline-flex items-center gap-1">
                <Spline className="w-3.5 h-3.5 text-primary" />
                რადიუსი (R):
              </span>
              <div className="inline-flex items-center gap-1 bg-background border border-input rounded-md px-2 py-1">
                <input
                  type="number"
                  min={5}
                  max={500}
                  step={5}
                  value={radiusMm}
                  onChange={(e) =>
                    setRadiusMm(Math.max(5, Math.min(500, Number(e.target.value) || 20)))
                  }
                  className="w-14 bg-transparent font-mono tabular-nums text-foreground focus:outline-none text-center"
                />
                <span className="text-muted-foreground">მმ</span>
              </div>
              <button
                type="button"
                onClick={() => setArcFlip((prev) => !prev)}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-muted hover:bg-muted/80 text-foreground rounded-md border border-border cursor-pointer"
                title="მოხრის მიმართულების შებრუნება (რკალის ხაზვისას)"
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" />
                მიმართულება
              </button>
              <span className="text-[11px] text-muted-foreground">
                დააჭირეთ მკვეთრ კუთხეზე მოსამრგვალებლად ან გაჭიმეთ რკალი
              </span>
            </div>
          )}

          {/* Inline Text Tool Input */}
          {pendingText && (
            <div className="flex items-center gap-2 pt-2 border-t border-border">
              <input
                type="text"
                autoFocus
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitText();
                  } else if (e.key === 'Escape') {
                    setPendingText(null);
                  }
                }}
                placeholder="შეიყვანეთ წარწერა ნახაზზე (მაგ: Ø35 ანჯამა)..."
                className="flex-1 px-3 py-1.5 text-sm bg-background text-foreground placeholder:text-muted-foreground border border-input rounded-md focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-primary"
              />
              <button
                type="button"
                onClick={commitText}
                className="px-3 py-1.5 text-xs font-medium text-primary-foreground bg-primary hover:opacity-90 rounded-md whitespace-nowrap cursor-pointer"
              >
                დამატება
              </button>
              <button
                type="button"
                onClick={() => setPendingText(null)}
                className="px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground whitespace-nowrap cursor-pointer"
              >
                გაუქმება
              </button>
            </div>
          )}
        </div>
      )}

      {/* Drafting Viewport */}
      <div
        className={`cad-grid-bg relative select-none ${
          isFullscreen
            ? 'flex-1 min-h-0'
            : compact
              ? 'h-[260px]'
              : 'h-[380px] lg:h-[460px]'
        }`}
      >
        {readOnly && (
          <button
            type="button"
            onClick={() => setIsFullscreen((prev) => !prev)}
            title={isFullscreen ? 'ჩვეულებრივ რეჟიმში დაბრუნება (Esc)' : 'მთელ ეკრანზე გახსნა'}
            className="absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-card/95 backdrop-blur border border-border text-foreground hover:bg-muted shadow-sm transition-colors cursor-pointer"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>დახურვა</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">სრული ეკრანი</span>
              </>
            )}
          </button>
        )}
        <svg
          ref={svgRef}
          viewBox={`${-pad} ${-pad} ${safeW + pad * 2} ${safeH + pad * 2}`}
          className="w-full h-full touch-none"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => setCursorMm(null)}
        >
          {/* Sheet Outer Frame */}
          <rect
            x={0}
            y={0}
            width={safeW}
            height={safeH}
            fill="#FFFFFF"
            fillOpacity={0.82}
            stroke="#0F172A"
            strokeWidth={strokeUnit * 1.6}
          />

          {/* Subtle internal drafting guide lines */}
          <line
            x1={safeW / 2}
            y1={0}
            x2={safeW / 2}
            y2={safeH}
            stroke="#CBD5E1"
            strokeWidth={strokeUnit * 0.6}
            strokeDasharray={`${strokeUnit * 4} ${strokeUnit * 4}`}
          />
          <line
            x1={0}
            y1={safeH / 2}
            x2={safeW}
            y2={safeH / 2}
            stroke="#CBD5E1"
            strokeWidth={strokeUnit * 0.6}
            strokeDasharray={`${strokeUnit * 4} ${strokeUnit * 4}`}
          />

          {/* Top Width Dimension Label */}
          <text
            x={safeW / 2}
            y={-pad * 0.36}
            fill="currentColor"
            className="text-muted-foreground"
            fontSize={rulerFontSize}
            fontFamily="JetBrains Mono, monospace"
            textAnchor="middle"
          >
            {safeW} მმ
          </text>

          {/* Left Height Dimension Label */}
          <text
            x={-pad * 0.42}
            y={safeH / 2}
            fill="currentColor"
            className="text-muted-foreground"
            fontSize={rulerFontSize}
            fontFamily="JetBrains Mono, monospace"
            textAnchor="middle"
            transform={`rotate(-90 ${-pad * 0.42} ${safeH / 2})`}
          >
            {safeH} მმ
          </text>

          {/* Rendered Shapes */}
          {elements.map((el) => renderElement(el, false))}
          {filletPreview && !readOnly && (
            <g className="pointer-events-none">
              <path
                d={`M ${filletPreview.p1.x} ${filletPreview.p1.y} Q ${filletPreview.vertex.x} ${filletPreview.vertex.y} ${filletPreview.p2.x} ${filletPreview.p2.y}`}
                fill="none"
                stroke="#10B981"
                strokeWidth={strokeUnit * 2.2}
                strokeLinecap="round"
              />
              <circle cx={filletPreview.p1.x} cy={filletPreview.p1.y} r={strokeUnit * 2.1} fill="#10B981" />
              <circle cx={filletPreview.p2.x} cy={filletPreview.p2.y} r={strokeUnit * 2.1} fill="#10B981" />
            </g>
          )}
          {activeSuggestion && (
            <g className="pointer-events-none" opacity={0.82}>
              {activeSuggestion.elements.map((el, idx) => renderGhostElement(el, idx))}
            </g>
          )}
          {draftEl && renderElement(draftEl, true)}
        </svg>

        {activeSuggestion && !readOnly && (
          <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-card/95 backdrop-blur border border-emerald-500/40 shadow-md text-[11px] max-w-[calc(100%-1.25rem)]">
            <Sparkles className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <div className="min-w-0">
              <span className="font-semibold text-foreground whitespace-nowrap">
                {activeSuggestion.label}
              </span>
              <span className="hidden sm:inline text-muted-foreground ml-1.5 whitespace-nowrap">
                {activeSuggestion.detail}
              </span>
            </div>
            {suggestions.length > 1 && (
              <button
                type="button"
                onClick={() => setSuggestionIdx((prev) => (prev + 1) % suggestions.length)}
                title="შემდეგი ვარიანტი (Tab)"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground font-mono tabular-nums text-[10px] cursor-pointer shrink-0"
              >
                <span>
                  {(suggestionIdx % suggestions.length) + 1}/{suggestions.length}
                </span>
                <ChevronRight className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              onClick={acceptSuggestion}
              title="შეთავაზების გააქტიურება (Enter)"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[10.5px] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              <CornerDownLeft className="w-3 h-3" />
              Enter
            </button>
            <button
              type="button"
              onClick={() => setDismissedKey(elementsKey)}
              title="დამალვა (Esc)"
              className="p-0.5 text-muted-foreground hover:text-foreground rounded cursor-pointer shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {elements.length === 0 && !draftEl && !readOnly && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
            <p className="text-xs sm:text-sm text-[#64748B] text-center max-w-xs">
              აირჩიეთ ინსტრუმენტი ზემოთ და დახაზეთ სასურველი ფორმა, ჭრილი ან ზომა პირდაპირ ფილაზე
            </p>
          </div>
        )}
      </div>

      {/* Footer Coordinate Bar & Export */}
      <div className="border-t border-border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground bg-muted/30 shrink-0">
        <div className="font-mono tabular-nums flex items-center gap-3">
          <span>
            ფილა: {safeW} × {safeH} მმ
          </span>
          {cursorMm && !readOnly && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                X:{Math.round(cursorMm.x)} Y:{Math.round(cursorMm.y)}
              </span>
            </>
          )}
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleExportSvg}
            className="inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-primary transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            SVG
          </button>
          <button
            type="button"
            onClick={handleExportDxf}
            className="inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-primary transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            DXF
          </button>
        </div>
      </div>
    </div>
  );

  if (isFullscreen && typeof document !== 'undefined') {
    return createPortal(canvasMarkup, document.body);
  }

  return canvasMarkup;
};
