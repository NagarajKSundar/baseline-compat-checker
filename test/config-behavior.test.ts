import * as assert from 'assert';
import { _injectTestDataset } from '../src/dataset';
import { NormalizedFeature } from '../src/types';

// --- vscode stub (must be defined before requiring parser modules) ---
// eslint-disable-next-line @typescript-eslint/no-namespace
namespace VSStubCfg {
  export class Position {
    constructor(public line: number, public character: number) {}
    translate(lineDelta: number, charDelta: number) { return new Position(this.line + lineDelta, this.character + charDelta); }
  }
  export class Range { constructor(public start: Position, public end: Position) {} }
}
const vscodeStub: any = {
  Position: VSStubCfg.Position,
  Range: VSStubCfg.Range,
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
    })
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
// Monkey patch module loader for this test file
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Module = require('module');
const originalLoadCfg = Module._load;
Module._load = function(request: string, parent: any, isMain: boolean) {
  if (request === 'vscode') return vscodeStub;
  return originalLoadCfg(request, parent, isMain);
};

let scanCssDocument: any;
let resolveFeatureFn: any;

// Shared mutable test config accessed via injected provider
const currentConfig = { minYear: 2024, ignoreList: [] as string[], severity: 'warning' };

function makeDoc(content: string): any {
  return {
    getText: () => content,
    uri: { toString: () => 'untitled:/css/' + Math.random().toString(36).slice(2) },
    languageId: 'css',
    positionAt: (offset: number) => {
      const lines = content.split(/\r?\n/);
      let remaining = offset;
      for (let i=0;i<lines.length;i++) {
        const l = lines[i];
        if (remaining <= l.length) return new VSStubCfg.Position(i, remaining);
        remaining -= (l.length + 1);
      }
      return new VSStubCfg.Position(lines.length-1, lines[lines.length-1].length);
    }
  };
}

describe('Configuration behavior (ignore list & minYear)', () => {
  before(() => {
    const features: NormalizedFeature[] = [
      { id: 'futuristic-prop', title: 'futuristic-prop', kinds: ['css-property'], baseline: { supported: true, year: 2026 }, mdnUrls: [], aliases: [] },
      { id: 'legacy-prop', title: 'legacy-prop', kinds: ['css-property'], baseline: { supported: true, year: 2022 }, mdnUrls: [], aliases: [] }
    ];
    _injectTestDataset(features, 'test-config');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const cssMod = require('../src/parsers/css');
    scanCssDocument = cssMod.scanCssDocument;
    cssMod._setTestConfigProvider(() => ({ minYear: currentConfig.minYear, ignoreList: currentConfig.ignoreList, severity: currentConfig.severity }));
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  resolveFeatureFn = require('../src/dataset').resolveFeature;
  });

  it('flags a future-year property when minYear lower', () => {
    currentConfig.minYear = 2024;
    currentConfig.ignoreList = [];
    const meta = resolveFeatureFn('css-property','futuristic-prop');
    assert.ok(meta, 'Expected to resolve feature before scan');
    const diags = scanCssDocument(makeDoc('div { futuristic-prop: 1; }'), 'warning');
  assert.ok(diags.length === 1, 'Expected one diagnostic for futuristic-prop');
  });

  it('suppresses the property when minYear raised to feature year', () => {
    currentConfig.minYear = 2026; // equal to baseline year => should be accepted
    const meta = resolveFeatureFn('css-property','futuristic-prop');
    assert.ok(meta, 'Expected to resolve feature before scan');
    const diags = scanCssDocument(makeDoc('div { futuristic-prop: 1; }'), 'warning');
    assert.strictEqual(diags.length, 0, 'No diagnostic expected once minYear equals feature year');
  });

  it('suppresses via ignore list', () => {
    currentConfig.minYear = 2024;
    currentConfig.ignoreList = ['futuristic-prop'];
    const meta = resolveFeatureFn('css-property','futuristic-prop');
    assert.ok(meta, 'Expected to resolve feature before scan');
    const diags = scanCssDocument(makeDoc('div { futuristic-prop: 1; }'), 'warning');
    assert.strictEqual(diags.length, 0, 'No diagnostic expected due to ignore list');
  });
});
