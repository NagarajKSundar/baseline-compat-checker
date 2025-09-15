import * as vscode from 'vscode';
import { resolveFeature } from '../dataset';
import { createDiagnostic } from '../diagnostics';

// Very lightweight regex-based HTML tokenizer (not a full parser):
// - Matches opening tags <tag ...>
// - Extracts attribute names within tags
// This will not handle edge cases like scripts, malformed HTML, or angle brackets in text.

const TAG_REGEX = /<([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g; // group1=tag, group2=inside
const ATTR_REGEX = /\s+([a-zA-Z_:][-a-zA-Z0-9_:.]*)/g; // group1=attr name
const SUPPRESS_TOKEN_HTML = 'baseline-ignore';
const SUPPRESS_TOKEN_LINE = 'baseline-ignore-line';
const SUPPRESS_TOKEN_NEXT = 'baseline-ignore-next-line';

type ConfigShape = { minYear: number; ignoreList: string[]; severity: string };
let testConfigProvider: (() => ConfigShape) | null = null;
export function _setTestConfigProvider(fn: (() => ConfigShape) | null) { testConfigProvider = fn; }

export function scanHtmlDocument(doc: vscode.TextDocument): vscode.Diagnostic[] {
  const text = doc.getText();
  const hasTranslate = (p: any) => typeof p?.translate === 'function';
  const safePosition = (line: number, character: number) => {
    try { return new (vscode as any).Position(line, character); } catch { return { line, character, translate: (dl: number, dc: number) => safePosition(line + dl, character + dc) } as any; }
  };
  const safeRange = (start: any, end: any) => { try { return new (vscode as any).Range(start, end); } catch { return { start, end }; } };
  const mkRange = (start: vscode.Position, length: number) => safeRange(start, hasTranslate(start) ? (start as any).translate(0, length) : safePosition(start.line, start.character + length)) as vscode.Range;
  let minYear: number;
  let severity: string;
  let ignoreList: string[];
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

  const diags: vscode.Diagnostic[] = [];

  const lines = text.split(/\r?\n/);
  const suppressedLines = new Set<number>();
  lines.forEach((line: string, idx: number) => {
    const l = line;
    if (l.includes(SUPPRESS_TOKEN_HTML) || l.includes(SUPPRESS_TOKEN_LINE) || l.includes('<!-- baseline-ignore -->')) {
      suppressedLines.add(idx);
    }
    if (l.includes(SUPPRESS_TOKEN_NEXT)) {
      suppressedLines.add(idx + 1);
    }
  });

  let match: RegExpExecArray | null;
  while ((match = TAG_REGEX.exec(text))) {
    const tag = match[1];
    const fullMatchIndex = match.index;
  const startPos = doc.positionAt(fullMatchIndex + 1) as any; // +1 to land on tag name
    if (suppressedLines.has(startPos.line)) continue;

    // Element processing
    processFeature('html-element', tag, startPos, tag.length);

    // Attributes
    const attrBlock = match[2] || '';
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = ATTR_REGEX.exec(attrBlock))) {
      const attr = attrMatch[1];
      const attrRelativeIndex = attrMatch.index + match[0].indexOf(attrBlock); // position inside full text
  const attrStart = doc.positionAt(fullMatchIndex + attrRelativeIndex + attrBlock.indexOf(attr)) as any;
      if (suppressedLines.has(attrStart.line)) continue;
      processFeature('html-attr', attr, attrStart, attr.length);
    }
  }

  return diags;

  function processFeature(kind: string, name: string, start: vscode.Position, length: number) {
    const lower = name.toLowerCase();
    if (ignoreList.includes(lower)) return;
    const meta = resolveFeature(kind, lower);
    if (meta && meta.baseline.supported) {
      if (!meta.baseline.year || meta.baseline.year <= minYear) return; // acceptable
    }
    const range = mkRange(start, length);
    diags.push(createDiagnostic(doc, range, name, meta, severity));
  }
}
