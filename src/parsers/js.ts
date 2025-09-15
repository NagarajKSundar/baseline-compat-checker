import * as vscode from 'vscode';
import { resolveFeature } from '../dataset';
import { createDiagnostic } from '../diagnostics';

// Naive global/API identifier detection.
// Future improvement: integrate TypeScript language service for scope-aware resolution.
const IDENT_REGEX = /\b([A-Z][A-Za-z0-9]+|[a-z][A-Za-z0-9]+)\b/g; // simplistic identifiers
const SUPPRESS_TOKEN = 'baseline-ignore';
const SUPPRESS_TOKEN_LINE = 'baseline-ignore-line';
const SUPPRESS_TOKEN_NEXT = 'baseline-ignore-next-line';

type ConfigShape = { minYear: number; ignoreList: string[]; severity: string };
let testConfigProvider: (() => ConfigShape) | null = null;
export function _setTestConfigProvider(fn: (() => ConfigShape) | null) { testConfigProvider = fn; }

export function scanJsDocument(doc: vscode.TextDocument): vscode.Diagnostic[] {
  let minYear: number;
  let severity: string;
  let ignoreList: string[];
  const hasTranslate = (p: any) => typeof p?.translate === 'function';
  const mkRange = (start: vscode.Position, length: number) => new vscode.Range(start, hasTranslate(start) ? start.translate(0, length) : new vscode.Position(start.line, start.character + length));
  if (testConfigProvider) {
    const cfg = testConfigProvider();
    minYear = cfg.minYear;
    severity = cfg.severity;
    ignoreList = (cfg.ignoreList || []).map(s => s.toLowerCase());
  } else {
    const config = vscode.workspace.getConfiguration();
    minYear = config.get<number>('baselineChecker.minYear', 2024);
    severity = config.get<string>('baselineChecker.severity', 'warning');
    ignoreList = (config.get<string[]>('baselineChecker.ignoreList', []) || []).map((s: string) => s.toLowerCase());
  }
  const text = doc.getText();
  const diags: vscode.Diagnostic[] = [];

  const suppressedLines = new Set<number>();
  const lines = text.split(/\r?\n/);
  lines.forEach((line: string, idx: number) => {
    if (line.includes(SUPPRESS_TOKEN) || line.includes(SUPPRESS_TOKEN_LINE)) {
      suppressedLines.add(idx);
    }
    if (line.includes(SUPPRESS_TOKEN_NEXT)) {
      suppressedLines.add(idx + 1);
    }
  });

  let match: RegExpExecArray | null;
  while ((match = IDENT_REGEX.exec(text))) {
    const ident = match[1];
    const start = doc.positionAt(match.index);
    if (suppressedLines.has(start.line)) continue;
    const lower = ident.toLowerCase();
    if (ignoreList.includes(lower)) continue;

    // First try as a js-api. (Members would require parsing property access chains; deferred.)
    const meta = resolveFeature('js-api', lower);
    if (!meta) continue; // skip noise
    if (meta.baseline.supported && (!meta.baseline.year || meta.baseline.year <= minYear)) continue; // acceptable

    const range = mkRange(start, ident.length);
    diags.push(createDiagnostic(doc, range, ident, meta, severity));
  }
  return diags;
}
