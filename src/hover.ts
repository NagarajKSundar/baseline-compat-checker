import * as vscode from 'vscode';
import { resolveFeature, getDatasetVersion } from './dataset';

// Simple in-memory snippet cache (future: fetch MDN excerpt via API if allowed)
const snippetCache = new Map<string, string>();

function pickKind(word: string, languageId: string): string[] {
  const kinds: string[] = [];
  if (languageId.startsWith('css') || languageId === 'scss' || languageId === 'less') {
    kinds.push('css-property', 'css-at-rule');
  }
  if (languageId === 'html' || languageId === 'vue' || languageId === 'svelte') {
    kinds.push('html-element', 'html-attr');
  }
  if (languageId.startsWith('javascript') || languageId.startsWith('typescript')) {
    kinds.push('js-api');
  }
  // Fallback: try all common kinds
  if (kinds.length === 0) kinds.push('css-property', 'html-element', 'js-api');
  return kinds;
}

function formatStatus(supported: boolean, year?: number): string {
  if (supported) return year ? `Baseline (year ${year})` : 'Baseline';
  return year ? `Not in Baseline (projected ${year})` : 'Not in Baseline';
}

export const BaselineHoverProvider: vscode.HoverProvider = {
  provideHover(doc: vscode.TextDocument, position: vscode.Position) {
    const range = doc.getWordRangeAtPosition(position, /[a-zA-Z-@][a-zA-Z0-9-_]*/);
    if (!range) return;
  const docRaw = doc.getText(range);

    // If it starts with '@' consider at-rule
    const tries: { kind: string; lookup: string }[] = [];
    if (docRaw.startsWith('@')) {
      tries.push({ kind: 'css-at-rule', lookup: docRaw.slice(1) });
    } else {
      for (const kind of pickKind(docRaw, doc.languageId)) {
        const lookup = kind === 'css-at-rule' ? docRaw.replace(/^@/, '') : docRaw;
        tries.push({ kind, lookup });
      }
    }

    let foundMeta: any;
    let foundKind: string | undefined;
    for (const t of tries) {
      const meta = resolveFeature(t.kind, t.lookup.toLowerCase());
      if (meta) { foundMeta = meta; foundKind = t.kind; break; }
    }
    if (!foundMeta) return;

    const mdn = foundMeta.mdnUrls?.[0];
    const status = formatStatus(foundMeta.baseline.supported, foundMeta.baseline.year);
    const version = getDatasetVersion();
    const ms = new vscode.MarkdownString();
    ms.appendMarkdown(`**${foundMeta.title}**  \n`);
    ms.appendMarkdown(`${status}`);
    if (foundKind) ms.appendMarkdown(` · *${foundKind}*`);
    if (version) ms.appendMarkdown(` · dataset ${version}`);
    ms.appendMarkdown('\n\n');
    if (mdn) {
      ms.appendMarkdown(`[MDN](${mdn})`);
    }
    // Derive a short description / syntax if available from raw dataset fields.
  const metaRaw: any = (foundMeta as any).raw || {};
  const description: string | undefined = metaRaw.description || metaRaw.short_description || metaRaw.summary;
  // Some web-features records include a 'syntax' array or string; attempt common keys.
  const syntax: string | string[] | undefined = metaRaw.syntax || metaRaw.syntaxes || metaRaw.mdn?.syntax;
    if (description) {
      ms.appendMarkdown('\n\n');
      ms.appendMarkdown(description.trim());
    }
    if (syntax) {
      const synBlock = Array.isArray(syntax) ? syntax.join('\n') : String(syntax);
      if (synBlock.trim()) {
        ms.appendMarkdown('\n\n');
        ms.appendCodeblock(synBlock.trim(), 'css');
      }
    }
    // Lightweight caching in case multiple hovers for same feature.
    if (!snippetCache.has(foundMeta.id)) snippetCache.set(foundMeta.id, '');
    ms.supportHtml = false;
    ms.isTrusted = true;
    return new vscode.Hover(ms, range);
  }
};
