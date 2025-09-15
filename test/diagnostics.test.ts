/// <reference types="mocha" />
import * as assert from 'assert';
import { _injectTestDataset } from '../src/dataset';
import { NormalizedFeature } from '../src/types';
// We will dynamically require parser modules after stubbing 'vscode'.
let scanCssDocument: any;
let scanHtmlDocument: any;
let scanJsDocument: any;

// Minimal vscode stubs required by parser functions.
// We only implement the subset we touch.
// eslint-disable-next-line @typescript-eslint/no-namespace
namespace VSStub {
  export class Position {
    constructor(public line: number, public character: number) {}
    translate(lineDelta: number, charDelta: number) { return new Position(this.line + lineDelta, this.character + charDelta); }
  }
  export class Range {
    constructor(public start: Position, public end: Position) {}
  }
  export interface TextDocument {
    getText(): string;
    uri: { toString(): string };
    languageId: string;
    positionAt(offset: number): Position;
  }
}

// Create stub that will be returned whenever modules request 'vscode'
const vscodeStub: any = {
  Position: VSStub.Position,
  Range: VSStub.Range,
  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
  Diagnostic: class { constructor(public range: any, public message: string, public severity: number) { this.code = undefined; this.source = undefined; } code: any; source: any; },
  workspace: {
    getConfiguration: () => ({
      get: (k: string, def: any) => {
        if (k === 'baselineChecker.minYear') return 2024;
        if (k === 'baselineChecker.ignoreList') return [];
        if (k === 'baselineChecker.severity') return 'warning';
        return def;
      }
    }),
    onDidChangeConfiguration: () => ({ dispose() {} })
  },
  languages: {
    createDiagnosticCollection: () => ({ set(){}, clear(){}, delete(){}, dispose(){} }),
    registerCodeActionsProvider: () => ({ dispose(){} }),
    registerHoverProvider: () => ({ dispose(){} })
  },
  commands: { registerCommand: () => ({ dispose(){} }) },
  StatusBarAlignment: { Right: 1 },
  window: { showErrorMessage: () => ({ then: () => undefined }), createStatusBarItem: () => ({ show(){}, text:'', tooltip:'', dispose(){}, command:'' }) },
  env: { clipboard: { writeText: async () => {} } }
};

// Monkey patch Node module loader for 'vscode'
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Module = require('module');
const originalLoad = Module._load;
Module._load = function(request: string, parent: any, isMain: boolean) {
  if (request === 'vscode') return vscodeStub;
  return originalLoad(request, parent, isMain);
};

function makeDoc(content: string, language: string): any {
  return {
    getText: () => content,
    uri: { toString: () => `untitled:/${language}/${Math.random().toString(36).slice(2)}` },
    fileName: 'memory',
    languageId: language,
    version: 1,
    isUntitled: true,
    lineAt: () => ({}),
    lineCount: content.split(/\r?\n/).length,
    positionAt: (offset: number) => {
      const lines = content.split(/\r?\n/);
      let remaining = offset;
      for (let i=0;i<lines.length;i++){ const l = lines[i]; if (remaining <= l.length) return new VSStub.Position(i, remaining); remaining -= (l.length + 1); }
      return new VSStub.Position(lines.length-1, lines[lines.length-1].length);
    },
    getWordRangeAtPosition: () => undefined,
    save: async () => true,
    eol: 1
  };
}

describe('Baseline diagnostics (core logic)', () => {
  before(() => {
    const features: NormalizedFeature[] = [
      { id: 'scroll-timeline-name', title: 'scroll-timeline-name', kinds: ['css-property'], baseline: { supported: false, year: 2025 }, mdnUrls: [], aliases: [] },
      { id: 'container', title: '@container', kinds: ['css-at-rule'], baseline: { supported: true, year: 2025 }, mdnUrls: [], aliases: [] },
      { id: 'marquee', title: 'marquee', kinds: ['html-element'], baseline: { supported: false }, mdnUrls: [], aliases: [] },
      { id: 'resizeobserver', title: 'ResizeObserver', kinds: ['js-api'], baseline: { supported: true, year: 2023 }, mdnUrls: [], aliases: [] }
    ];
    _injectTestDataset(features, 'test');
    // Now require parsers after stubbing
    // eslint-disable-next-line @typescript-eslint/no-var-requires
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  scanCssDocument = require('../src/parsers/css').scanCssDocument;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const htmlMod = require('../src/parsers/html');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const jsMod = require('../src/parsers/js');
    scanHtmlDocument = htmlMod.scanHtmlDocument;
    scanJsDocument = jsMod.scanJsDocument;
    // Inject config providers so tests don't rely on workspace.getConfiguration presence
    htmlMod._setTestConfigProvider(() => ({ minYear: 2024, ignoreList: [], severity: 'warning' }));
    jsMod._setTestConfigProvider(() => ({ minYear: 2024, ignoreList: [], severity: 'warning' }));
  });

  it('flags css property beyond minYear', () => {
    const doc = makeDoc('div { scroll-timeline-name: x; }', 'css');
    const diags = scanCssDocument(doc, 'warning');
  assert.ok(diags.some((d: any) => d.message.includes('scroll-timeline-name')));
  });

  it('respects suppression token', () => {
    const doc = makeDoc('div { /* baseline-ignore */ scroll-timeline-name: x; }', 'css');
    const diags = scanCssDocument(doc, 'warning');
    assert.strictEqual(diags.length, 0);
  });

  it('flags html element not in baseline', () => {
    const doc = makeDoc('<marquee>Text</marquee>', 'html');
    const diags = scanHtmlDocument(doc);
  assert.ok(diags.some((d: any) => d.message.toLowerCase().includes('marquee')));
  });

  it('does not flag baseline js api within minYear', () => {
    const doc = makeDoc('new ResizeObserver(()=>{});', 'javascript');
    const diags = scanJsDocument(doc);
    assert.strictEqual(diags.length, 0);
  });
});
