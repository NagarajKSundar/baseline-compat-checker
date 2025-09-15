/*
 Simple performance benchmark for scan functions.
 Generates synthetic large documents for CSS, HTML, and JS and measures scan time.
 Scale chosen to be representative but fast (< ~2s total on typical dev machines):
  - CSS: 4000 declarations (mix of known & unknown features)
  - HTML: 2500 elements
  - JS: 4000 identifiers
*/

import { performance } from 'perf_hooks';
// Monkey patch to stub 'vscode' before importing parser modules
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Module = require('module');
const originalLoad = Module._load;
const vscodeStub: any = {
  Position: class { constructor(public line: number, public character: number) {} translate(dl: number, dc: number){ return new (this.constructor as any)(this.line+dl, this.character+dc);} },
  Range: class { constructor(public start: any, public end: any) {} },
  DiagnosticSeverity: { Error:0, Warning:1, Information:2, Hint:3 },
  Diagnostic: class { constructor(public range: any, public message: string, public severity: number){ this.code=undefined; this.source=undefined; } code:any; source:any; },
  workspace: { getConfiguration: () => ({ get: (_k: string, def: any) => def }) }
};
Module._load = function(request: string, parent: any, isMain: boolean){ if (request === 'vscode') return vscodeStub; return originalLoad(request, parent, isMain); };

import { scanCssDocument } from '../parsers/css';
import { scanHtmlDocument } from '../parsers/html';
import { scanJsDocument } from '../parsers/js';
import { _injectTestDataset } from '../dataset';

// Minimal vscode-like stubs used by scanners
class Position { constructor(public line: number, public character: number) {} translate(dl: number, dc: number){ return new Position(this.line+dl, this.character+dc);} }

// Provide a very small dataset so resolver hits some and misses others
_injectTestDataset([
  { id: 'scroll-timeline-name', title: 'scroll-timeline-name', kinds: ['css-property'], baseline: { supported: false, year: 2025 }, mdnUrls: [], aliases: [] },
  { id: 'container', title: '@container', kinds: ['css-at-rule'], baseline: { supported: true, year: 2025 }, mdnUrls: [], aliases: [] },
  { id: 'marquee', title: 'marquee', kinds: ['html-element'], baseline: { supported: false }, mdnUrls: [], aliases: [] },
  { id: 'resizeobserver', title: 'ResizeObserver', kinds: ['js-api'], baseline: { supported: true, year: 2023 }, mdnUrls: [], aliases: [] }
], 'bench');

// Synthetic generators
function genCss(count: number): string {
  const parts: string[] = ['.x{'];
  for (let i=0;i<count;i++) {
    const name = (i % 7 === 0) ? 'scroll-timeline-name' : `prop${i}`;
    parts.push(`${name}:1;`);
  }
  parts.push('}');
  return parts.join('');
}
function genHtml(count: number): string {
  const parts: string[] = [];
  for (let i=0;i<count;i++) {
    const tag = (i % 11 === 0) ? 'marquee' : 'div';
    parts.push(`<${tag} data-i="${i}">x</${tag}>`);
  }
  return parts.join('\n');
}
function genJs(count: number): string {
  const parts: string[] = [];
  for (let i=0;i<count;i++) {
    const ident = (i % 9 === 0) ? 'ResizeObserver' : `Thing${i}`;
    parts.push(`const a${i} = new ${ident}();`);
  }
  return parts.join('\n');
}

interface FakeDoc { getText(r?: any): string; languageId: string; positionAt(o: number): Position; }
function makeDoc(text: string, languageId: string): FakeDoc {
  return {
    getText: () => text,
    languageId,
    positionAt(offset: number) {
      const lines = text.split(/\n/);
      let remain = offset;
      for (let i=0;i<lines.length;i++) {
        if (remain <= lines[i].length) return new Position(i, remain);
        remain -= (lines[i].length + 1);
      }
      return new Position(lines.length-1, lines[lines.length-1].length);
    }
  };
}

function runCss() {
  const css = genCss(4000);
  const doc: any = makeDoc(css, 'css');
  const t0 = performance.now();
  const diags = scanCssDocument(doc, 'warning');
  const dt = performance.now() - t0;
  return { time: dt, diagnostics: diags.length, bytes: css.length };
}
function runHtml() {
  const html = genHtml(2500);
  const doc: any = makeDoc(html, 'html');
  const t0 = performance.now();
  const diags = scanHtmlDocument(doc);
  const dt = performance.now() - t0;
  return { time: dt, diagnostics: diags.length, bytes: html.length };
}
function runJs() {
  const js = genJs(4000);
  const doc: any = makeDoc(js, 'javascript');
  const t0 = performance.now();
  const diags = scanJsDocument(doc);
  const dt = performance.now() - t0;
  return { time: dt, diagnostics: diags.length, bytes: js.length };
}

function format(r: { time: number; diagnostics: number; bytes: number }, label: string) {
  const kb = (r.bytes/1024).toFixed(1);
  const rate = (r.diagnostics ? (r.diagnostics / (r.time/1000)).toFixed(1) : '0');
  return `${label.padEnd(6)} | time: ${r.time.toFixed(1)} ms | size: ${kb} KB | diags: ${r.diagnostics} | rate: ${rate} diag/s`;
}

function main() {
  // Provide stub workspace configuration (minYear etc.)
  const g: any = globalThis as any;
  g.vscode = undefined; // ensure fallback test config paths run.

  const cssR = runCss();
  const htmlR = runHtml();
  const jsR = runJs();
  console.log('Baseline Compatibility Checker benchmark');
  console.log(format(cssR, 'CSS'));
  console.log(format(htmlR, 'HTML'));
  console.log(format(jsR, 'JS'));
}

main();
