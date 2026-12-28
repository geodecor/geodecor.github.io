/**
 * Safe A4 Landscape printing helper for /cnc-test.
 * 1) Attempts native window.print() (works immediately in normal browser tabs / PWA).
 * 2) If the browser/iframe sandbox silently suppresses window.print() (beforeprint never fires),
 *    automatically downloads a self-contained A4 Landscape HTML file with all live form values,
 *    stickers, and embedded CSS so the user can open and print/save-PDF cleanly.
 */

function collectInlineStyles(): string {
  const chunks: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const rules = sheet.cssRules;
      if (!rules) continue;
      for (const rule of Array.from(rules)) {
        chunks.push(rule.cssText);
      }
    } catch {
      // Cross-origin stylesheet (e.g. Google Fonts) cannot be read; linked separately below.
    }
  }
  return chunks
    .join('\n')
    .replace(/@page\s*\{[^}]*\}/gi, '')
    .replace(/@page\s+[a-zA-Z0-9_-]+\s*\{[^}]*\}/gi, '');
}

function sanitizeFileBase(raw: string): string {
  const clean = String(raw || 'geodecor-cnc-order')
    .trim()
    .replace(/[^a-zA-Z0-9\u10A0-\u10FF_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return clean || 'geodecor-cnc-order';
}

function cloneSheetWithLiveValues(sheetEl: HTMLElement): HTMLElement {
  const clone = sheetEl.cloneNode(true) as HTMLElement;

  const origInputs = Array.from(sheetEl.querySelectorAll('input, textarea, select'));
  const cloneInputs = Array.from(clone.querySelectorAll('input, textarea, select'));

  origInputs.forEach((origEl, idx) => {
    const cloneEl = cloneInputs[idx];
    if (!cloneEl || !cloneEl.parentNode) return;

    // Remove print-hidden controls cleanly
    if (
      cloneEl.classList.contains('print:hidden') ||
      cloneEl.classList.contains('no-print')
    ) {
      cloneEl.parentNode.removeChild(cloneEl);
      return;
    }

    const span = document.createElement('span');
    span.className = cloneEl.className
      .replace(/\bfocus:[^\s]+/g, '')
      .replace(/\bappearance-[^\s]+/g, '')
      .replace(/\bbg-transparent\b/g, '')
      .trim();
    if (origEl instanceof HTMLTextAreaElement) {
      span.style.display = 'block';
      span.style.width = '100%';
      span.style.whiteSpace = 'pre-wrap';
      span.style.overflowWrap = 'anywhere';
    } else {
      span.style.display = 'inline-block';
      span.style.whiteSpace = 'nowrap';
    }

    if (origEl instanceof HTMLSelectElement) {
      const opt = origEl.options[origEl.selectedIndex];
      span.textContent = opt && opt.value ? opt.textContent || '' : '';
    } else if (origEl instanceof HTMLTextAreaElement) {
      span.textContent = origEl.value || '';
    } else if (origEl instanceof HTMLInputElement) {
      if (origEl.type === 'checkbox' || origEl.type === 'radio') {
        return;
      }
      span.textContent = origEl.value || '';
    }

    cloneEl.parentNode.replaceChild(span, cloneEl);
  });

  // Remove interactive/no-print elements from the exported sheet
  clone.querySelectorAll('.no-print').forEach((el) => el.remove());

  // Make hidden print-only fallback paragraphs visible
  clone.querySelectorAll('.hidden.print\\:block').forEach((el) => {
    el.classList.remove('hidden');
  });

  // Stamp current live timestamp into the footer readout
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  const tsText = `${dd}/${mm}/${yyyy}, ${hh}:${min}`;
  clone.querySelectorAll('.print-meta-timestamp').forEach((el) => {
    el.textContent = tsText;
  });

  return clone;
}

export function downloadPrintableOrderHtml(
  sheetEl: HTMLElement | null,
  fileBaseName = 'geodecor-cnc-order',
): boolean {
  if (!sheetEl) return false;

  const clone = cloneSheetWithLiveValues(sheetEl);
  const inlineCss = collectInlineStyles();
  const safeBase = sanitizeFileBase(fileBaseName);

  const html = `<!doctype html>
<html lang="ka">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>GEODECOR CNC</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Georgian:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
${inlineCss}
  </style>
  <style>
    @page {
      size: A4 landscape;
      margin: 11mm 10mm;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #f4f6f8;
      color: #0f172a;
      font-family: "Noto Sans Georgian", system-ui, -apple-system, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .export-toolbar {
      max-width: 285mm;
      margin: 12px auto 0;
      padding: 10px 14px;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 13px;
    }
    .export-tip {
      font-size: 11px;
      color: #64748b;
    }
    .export-btn {
      background: #1d4ed8;
      color: #ffffff;
      border: 0;
      border-radius: 6px;
      padding: 8px 14px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }
    .export-btn:hover {
      background: #1e40af;
    }
    .export-stage {
      padding: 16px;
      display: flex;
      justify-content: center;
    }
    .export-stage .print-sheet {
      width: 277mm;
      height: 187mm;
      border: 1.5px solid #000000;
      background: #ffffff;
      overflow: hidden;
      box-sizing: border-box;
    }
    .export-stage .print-sheet-inner {
      height: 100%;
      box-sizing: border-box;
    }
    .export-stage .print-underline {
      border-bottom: 1px solid #000000;
    }
    @media print {
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        width: 100% !important;
        height: auto !important;
        background: #ffffff !important;
        overflow: visible !important;
      }
      .export-toolbar {
        display: none !important;
      }
      .export-stage {
        padding: 0 !important;
        margin: 0 !important;
        width: 100% !important;
        height: auto !important;
        display: block !important;
      }
      .export-stage .print-sheet {
        width: 100% !important;
        max-width: 100% !important;
        height: 187mm !important;
        max-height: 187mm !important;
        margin: 0 auto !important;
        border: 1.5px solid #000000 !important;
        box-sizing: border-box !important;
        overflow: hidden !important;
        background: #ffffff !important;
        page-break-inside: avoid !important;
        break-inside: avoid !important;
        page-break-after: avoid !important;
        break-after: avoid !important;
      }
      .export-stage .print-sheet-inner {
        height: 100% !important;
        box-sizing: border-box !important;
      }
    }
  </style>
</head>
<body class="cnc-test-root">
  <div class="export-toolbar">
    <div>
      <div><strong>${safeBase}</strong> — A4 ჰორიზონტალური ბლანკი</div>
      <div class="export-tip">თარიღისა და ლინკის გასაქრობად ბეჭდვის ფანჯარაში: <strong>More settings → Headers and footers</strong> გამორთეთ.</div>
    </div>
    <button type="button" class="export-btn" onclick="window.print()">ამობეჭდვა / PDF-ად შენახვა</button>
  </div>
  <div class="export-stage">
    ${clone.outerHTML}
  </div>
  <script>
    (function () {
      function pad(n) { return String(n).padStart(2, '0'); }
      function refreshPrintTimestamp() {
        var now = new Date();
        var ts = pad(now.getDate()) + '/' + pad(now.getMonth() + 1) + '/' + now.getFullYear() + ', ' + pad(now.getHours()) + ':' + pad(now.getMinutes());
        document.querySelectorAll('.print-meta-timestamp').forEach(function (el) { el.textContent = ts; });
      }
      refreshPrintTimestamp();
      window.addEventListener('beforeprint', refreshPrintTimestamp);
    })();
  </script>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeBase}-A4.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

export function triggerOrderPrint(
  sheetEl: HTMLElement | null,
  fileBaseName = 'geodecor-cnc-order',
  onFeedback?: (kind: 'info' | 'warning', message: string) => void,
): void {
  if (!sheetEl) {
    onFeedback?.('warning', 'ამოსაბეჭდი ბლანკი ვერ მოიძებნა.');
    return;
  }

  let beforePrintFired = false;
  const onBeforePrint = () => {
    beforePrintFired = true;
  };
  window.addEventListener('beforeprint', onBeforePrint, { once: true });

  try {
    window.print();
  } catch {
    window.removeEventListener('beforeprint', onBeforePrint);
    const ok = downloadPrintableOrderHtml(sheetEl, fileBaseName);
    if (ok) {
      onFeedback?.(
        'info',
        'ბრაუზერის ბეჭდვა შეზღუდულია — ჩამოიტვირთა მზა A4 ფაილი. გახსენით და დააჭირეთ „ამობეჭდვა“.',
      );
    }
    return;
  }

  window.setTimeout(() => {
    window.removeEventListener('beforeprint', onBeforePrint);
    if (!beforePrintFired) {
      const ok = downloadPrintableOrderHtml(sheetEl, fileBaseName);
      if (ok) {
        onFeedback?.(
          'info',
          'პრევიუს ფანჯარა ბლოკავს ბეჭდვას — ჩამოიტვირთა მზა A4 ფაილი. გახსენით იგი და დააჭირეთ „ამობეჭდვა“.',
        );
      }
    }
  }, 450);
}
