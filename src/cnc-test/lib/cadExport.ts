import { CncOrder, CncPart, DrawingElement, LAYER_META, OrderDraft } from '../types/cnc';
import { calculateDimensionStats } from './dimensionStats';

export function generateOrderNumber(): string {
  const year = new Date().getFullYear();
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `CNC-${year}-${rand}`;
}

export function calculatePartsAreaSqm(parts: CncPart[]): number {
  const totalMm2 = parts.reduce(
    (sum, part) => sum + Math.max(0, part.widthMm) * Math.max(0, part.heightMm) * Math.max(0, part.qty),
    0,
  );
  return Number((totalMm2 / 1_000_000).toFixed(3));
}

export function calculateSheetsAreaSqm(widthMm: number, heightMm: number, qty: number): number {
  return Number(((Math.max(0, widthMm) * Math.max(0, heightMm) * Math.max(0, qty)) / 1_000_000).toFixed(3));
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildBlueprintSvg(
  widthMm: number,
  heightMm: number,
  elements: DrawingElement[],
  title?: string,
): string {
  const safeW = Math.max(100, widthMm);
  const safeH = Math.max(100, heightMm);
  const pad = Math.round(Math.max(safeW, safeH) * 0.04);
  const strokeW = Math.max(2, Math.round(Math.max(safeW, safeH) / 380));
  const fontSize = Math.max(28, Math.round(Math.max(safeW, safeH) / 36));

  const body = elements
    .map((el) => {
      const color = LAYER_META[el.layer]?.color || '#1D4ED8';
      const dash = el.layer === 'note' ? ` stroke-dasharray="${strokeW * 4} ${strokeW * 3}"` : '';

      if (el.type === 'rect') {
        const x = Math.min(el.x1, el.x2);
        const y = Math.min(el.y1, el.y2);
        const w = Math.abs(el.x2 - el.x1);
        const h = Math.abs(el.y2 - el.y1);
        return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="none" stroke="${color}" stroke-width="${strokeW}"${dash} />`;
      }
      if (el.type === 'circle') {
        const r = Math.hypot(el.x2 - el.x1, el.y2 - el.y1);
        return `<circle cx="${el.x1.toFixed(1)}" cy="${el.y1.toFixed(1)}" r="${r.toFixed(1)}" fill="none" stroke="${color}" stroke-width="${strokeW}"${dash} />`;
      }
      if (el.type === 'line') {
        return `<line x1="${el.x1.toFixed(1)}" y1="${el.y1.toFixed(1)}" x2="${el.x2.toFixed(1)}" y2="${el.y2.toFixed(1)}" stroke="${color}" stroke-width="${strokeW}"${dash} />`;
      }
      if (el.type === 'arc') {
        const ctrl = el.points[0] || { x: (el.x1 + el.x2) / 2, y: (el.y1 + el.y2) / 2 };
        return `<path d="M ${el.x1.toFixed(1)} ${el.y1.toFixed(1)} Q ${ctrl.x.toFixed(1)} ${ctrl.y.toFixed(1)} ${el.x2.toFixed(1)} ${el.y2.toFixed(1)}" fill="none" stroke="${color}" stroke-width="${strokeW}" stroke-linecap="round"${dash} />`;
      }
      if (el.type === 'freehand' && el.points.length > 1) {
        const pts = el.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
        return `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round" />`;
      }
      if (el.type === 'dimension') {
        const dist = Math.round(Math.hypot(el.x2 - el.x1, el.y2 - el.y1));
        const mx = (el.x1 + el.x2) / 2;
        const my = (el.y1 + el.y2) / 2;
        const label = el.text || `${dist} mm`;
        return `<g>
  <line x1="${el.x1.toFixed(1)}" y1="${el.y1.toFixed(1)}" x2="${el.x2.toFixed(1)}" y2="${el.y2.toFixed(1)}" stroke="#475569" stroke-width="${Math.max(1.5, strokeW * 0.75)}" stroke-dasharray="${strokeW * 3} ${strokeW * 2}" />
  <circle cx="${el.x1.toFixed(1)}" cy="${el.y1.toFixed(1)}" r="${strokeW * 1.4}" fill="#475569" />
  <circle cx="${el.x2.toFixed(1)}" cy="${el.y2.toFixed(1)}" r="${strokeW * 1.4}" fill="#475569" />
  <text x="${mx.toFixed(1)}" y="${(my - strokeW * 3).toFixed(1)}" fill="#0F172A" font-family="monospace" font-size="${fontSize}" text-anchor="middle">${escapeXml(label)}</text>
</g>`;
      }
      if (el.type === 'text') {
        return `<text x="${el.x1.toFixed(1)}" y="${el.y1.toFixed(1)}" fill="${color}" font-family="sans-serif" font-size="${fontSize}">${escapeXml(el.text)}</text>`;
      }
      return '';
    })
    .join('\n  ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${safeW + pad * 2} ${safeH + pad * 2}" width="${safeW}mm" height="${safeH}mm">
  <title>${escapeXml(title || 'GeoDecor CNC Blueprint')}</title>
  <rect x="0" y="0" width="${safeW}" height="${safeH}" fill="#FFFFFF" stroke="#0F172A" stroke-width="${strokeW * 1.2}" />
  ${body}
</svg>`;
}

export function buildBlueprintDxf(
  widthMm: number,
  heightMm: number,
  elements: DrawingElement[],
): string {
  const lines: string[] = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$INSUNITS',
    '70', '4',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
  ];

  const addLine = (layer: string, x1: number, y1: number, x2: number, y2: number) => {
    // Flip Y axis so DXF matches bottom-left CNC machine origin
    lines.push(
      '0', 'LINE',
      '8', layer.toUpperCase(),
      '10', x1.toFixed(2),
      '20', (heightMm - y1).toFixed(2),
      '30', '0.0',
      '11', x2.toFixed(2),
      '21', (heightMm - y2).toFixed(2),
      '31', '0.0',
    );
  };

  // Stock sheet perimeter
  addLine('STOCK', 0, 0, widthMm, 0);
  addLine('STOCK', widthMm, 0, widthMm, heightMm);
  addLine('STOCK', widthMm, heightMm, 0, heightMm);
  addLine('STOCK', 0, heightMm, 0, 0);

  for (const el of elements) {
    const layer = el.layer.toUpperCase();
    if (el.type === 'rect') {
      const x1 = Math.min(el.x1, el.x2);
      const y1 = Math.min(el.y1, el.y2);
      const x2 = Math.max(el.x1, el.x2);
      const y2 = Math.max(el.y1, el.y2);
      addLine(layer, x1, y1, x2, y1);
      addLine(layer, x2, y1, x2, y2);
      addLine(layer, x2, y2, x1, y2);
      addLine(layer, x1, y2, x1, y1);
    } else if (el.type === 'circle') {
      const r = Math.hypot(el.x2 - el.x1, el.y2 - el.y1);
      lines.push(
        '0', 'CIRCLE',
        '8', layer,
        '10', el.x1.toFixed(2),
        '20', (heightMm - el.y1).toFixed(2),
        '30', '0.0',
        '40', r.toFixed(2),
      );
    } else if (el.type === 'line') {
      addLine(layer, el.x1, el.y1, el.x2, el.y2);
    } else if (el.type === 'arc') {
      const ctrl = el.points[0] || { x: (el.x1 + el.x2) / 2, y: (el.y1 + el.y2) / 2 };
      const steps = 16;
      let prevX = el.x1;
      let prevY = el.y1;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const mt = 1 - t;
        const px = mt * mt * el.x1 + 2 * mt * t * ctrl.x + t * t * el.x2;
        const py = mt * mt * el.y1 + 2 * mt * t * ctrl.y + t * t * el.y2;
        addLine(layer, prevX, prevY, px, py);
        prevX = px;
        prevY = py;
      }
    } else if (el.type === 'freehand' && el.points.length > 1) {
      for (let i = 0; i < el.points.length - 1; i++) {
        addLine(layer, el.points[i].x, el.points[i].y, el.points[i + 1].x, el.points[i + 1].y);
      }
    } else if (el.type === 'text' && el.text) {
      lines.push(
        '0', 'TEXT',
        '8', layer,
        '10', el.x1.toFixed(2),
        '20', (heightMm - el.y1).toFixed(2),
        '30', '0.0',
        '40', '40.0',
        '1', el.text.replace(/[\r\n]/g, ' '),
      );
    }
  }

  lines.push('0', 'ENDSEC', '0', 'EOF');
  return lines.join('\n');
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function exportOrdersToCsv(orders: CncOrder[]): string {
  const headers = [
    'orderNumber',
    'status',
    'priority',
    'customerName',
    'customerPhone',
    'customerEmail',
    'material',
    'thicknessMm',
    'sheetWidthMm',
    'sheetHeightMm',
    'sheetCount',
    'totalAreaSqm',
    'machiningType',
    'dueDate',
    'partsCount',
    'drawingElementsCount',
    'referenceFileName',
    'description',
  ];

  const escapeCsv = (val: unknown) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = orders.map((order) =>
    [
      order.orderNumber,
      order.status,
      order.priority,
      order.customerName,
      order.customerPhone,
      order.customerEmail,
      order.material,
      order.thicknessMm,
      order.sheetWidthMm,
      order.sheetHeightMm,
      order.sheetCount,
      order.totalAreaSqm,
      order.machiningType,
      order.dueDate,
      order.parts.length,
      order.drawingElements.length,
      order.referenceFileName,
      order.description,
    ]
      .map(escapeCsv)
      .join(','),
  );

  return [headers.join(','), ...rows].join('\n');
}

export function buildDraftExportPayload(draft: OrderDraft) {
  return {
    schemaVersion: '1.0',
    source: 'geodecor-cnc-intake',
    orderNumber: draft.editingOrderNumber || 'CNC-YYYY-XXXX',
    customerName: draft.customerName,
    customerPhone: draft.customerPhone,
    customerEmail: draft.customerEmail,
    material: draft.material,
    thicknessMm: draft.thicknessMm,
    sheetWidthMm: draft.sheetWidthMm,
    sheetHeightMm: draft.sheetHeightMm,
    sheetCount: draft.sheetCount,
    machiningType: draft.machiningType,
    priority: draft.priority,
    status: 'new',
    dueDate: draft.dueDate,
    cncNote: draft.cncNote,
    dimensionNotes: draft.dimensionNotes,
    description: draft.description,
    referenceFileName: draft.referenceFileName,
    totalAreaSqm: (() => {
      const dimArea = calculateDimensionStats(draft.dimensionNotes, draft.parts, 'mm').areaSqm;
      return dimArea > 0
        ? Number(dimArea.toFixed(3))
        : calculateSheetsAreaSqm(draft.sheetWidthMm, draft.sheetHeightMm, draft.sheetCount);
    })(),
    parts: draft.parts,
    profileStickers: draft.profileStickers,
    drawingElements: draft.drawingElements,
    templateId: draft.templateId,
  };
}
