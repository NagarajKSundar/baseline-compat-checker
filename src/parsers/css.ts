import * as vscode from 'vscode';
import { resolveFeature } from '../dataset';
import { createDiagnostic } from '../diagnostics';
import postcss, { AtRule, Declaration, Root } from 'postcss';

const SUPPRESS_TOKEN = 'baseline-ignore';
const SUPPRESS_TOKEN_LINE = 'baseline-ignore-line';
const SUPPRESS_TOKEN_NEXT = 'baseline-ignore-next-line';

// Test hook: override configuration retrieval (not exposed publicly)
type ConfigShape = { minYear: number; ignoreList: string[] };
let testConfigProvider: (() => ConfigShape) | null = null;
export function _setTestConfigProvider(fn: (() => ConfigShape) | null) { testConfigProvider = fn; }

export function scanCssDocument(doc: vscode.TextDocument, severity: string): vscode.Diagnostic[] {
  const text = doc.getText();
  const diags: vscode.Diagnostic[] = [];
  const hasTranslate = (pos: any) => typeof pos?.translate === 'function';
  const safePosition = (line: number, character: number) => {
    try { return new (vscode as any).Position(line, character); } catch { return { line, character, translate: (dl: number, dc: number) => safePosition(line + dl, character + dc) } as any; }
  };
  const safeRange = (start: any, end: any) => {
    try { return new (vscode as any).Range(start, end); } catch { return { start, end }; }
  };
  const makeRange = (start: vscode.Position, length: number) => {
    const end = hasTranslate(start) ? start.translate(0, length) : new vscode.Position(start.line, start.character + length);
    return safeRange(start, end) as vscode.Range;
  };
  let minYear: number;
  let ignoreList: string[];
  if (testConfigProvider) {
    const cfg = testConfigProvider();
    minYear = cfg.minYear;
    ignoreList = (cfg.ignoreList || []).map(s => s.toLowerCase());
  } else {
    const config = vscode.workspace.getConfiguration();
    minYear = config.get<number>('baselineChecker.minYear', 2024);
    ignoreList = (config.get<string[]>('baselineChecker.ignoreList', []) || []).map((s: string) => s.toLowerCase());
  }

  const lines = text.split(/\r?\n/);
  const suppressedLines = new Set<number>();
  lines.forEach((line: string, idx: number) => {
    if (line.includes(SUPPRESS_TOKEN) || line.includes(SUPPRESS_TOKEN_LINE)) {
      suppressedLines.add(idx);
    }
    if (line.includes(SUPPRESS_TOKEN_NEXT)) {
      suppressedLines.add(idx + 1);
    }
  });

  let root: Root | undefined;
  try {
    root = postcss.parse(text);
  } catch (_err) {
    // Fallback: if parse fails, return empty (avoid noisy false positives on broken CSS)
    return diags;
  }

  root.walk((node: any) => {
    if (node.type === 'decl') {
      const decl = node as Declaration;
      const prop = decl.prop;
      if (!prop || prop.startsWith('--')) return;
      addFeatureDiagnostic('css-property', prop, decl.source?.start?.line, decl.source?.start?.column, prop.length);
    } else if (node.type === 'atrule') {
      const at = node as AtRule;
      const name = at.name;
      addFeatureDiagnostic('css-at-rule', name, at.source?.start?.line, (at.source?.start?.column || 1) + 1, name.length); // +1 column to skip '@'
    }
  });

  // Fallback: if no diagnostics produced and simple properties present, use a lightweight regex scan.
  if (diags.length === 0) {
    const propRegex = /([a-zA-Z_-][a-zA-Z0-9_-]*)\s*:/g;
    let m: RegExpExecArray | null;
    const linesArr = text.split(/\n/);
    for (let lineIdx = 0; lineIdx < linesArr.length; lineIdx++) {
      const lineText = linesArr[lineIdx];
      propRegex.lastIndex = 0;
      while ((m = propRegex.exec(lineText))) {
        const name = m[1];
        addFeatureDiagnostic('css-property', name, lineIdx + 1, m.index + 1, name.length);
      }
    }
  }

  return diags;

  function addFeatureDiagnostic(kind: string, rawName: string, line?: number, column?: number, length?: number) {
    if (line == null || column == null || length == null) return;
    const zeroLine = line - 1; // postcss is 1-based
    const zeroCol = column - 1;
    if (suppressedLines.has(zeroLine)) return;
    const lower = rawName.toLowerCase();
    if (ignoreList.includes(lower)) return;
    const meta = resolveFeature(kind, lower);
    // If feature unknown in dataset, skip (avoid false positives on ubiquitous properties or parser mismatches)
    if (!meta) return;
    // If in baseline and year within threshold (or no year info), skip
    if (meta.baseline.supported && (!meta.baseline.year || meta.baseline.year <= minYear)) return;
    const start = safePosition(zeroLine, zeroCol) as vscode.Position;
  const range = makeRange(start, length);
    const displayName = kind === 'css-at-rule' ? '@' + rawName : rawName;
    diags.push(createDiagnostic(doc, range, displayName, meta, severity));
  }
}
