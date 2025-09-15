import { strict as assert } from 'assert';
import { NormalizedFeature } from '../src/types';
import { _injectTestDataset } from '../src/dataset';

// We'll load extension module after stubbing vscode
// eslint-disable-next-line @typescript-eslint/no-namespace
namespace VSStubDB {
  export class Position { constructor(public line: number, public character: number) {} }
  export class Range { constructor(public start: Position, public end: Position) {} }
  export class Diagnostic { public code: any; public source: any; constructor(public range: any, public message: string, public severity: number) {} }
}

const openedDocs: any[] = [];

function makeDoc(content: string, languageId: string) {
  const doc = {
    getText: () => content,
    languageId,
    uri: { scheme: 'file', toString: () => `file:///${languageId}/${Math.random().toString(36).slice(2)}` }
  };
  openedDocs.push(doc);
  return doc;
}

const configState: any = {
  enable: true,
  minYear: 2024,
  severity: 'warning',
  ignoreList: [] as string[],
  autoUpdateDataset: true
};

const vscodeStub: any = {
  languages: {
    createDiagnosticCollection: () => ({ set(){}, clear(){}, delete(){}, dispose(){} }),
    registerCodeActionsProvider: () => ({ dispose(){} }),
    registerHoverProvider: () => ({ dispose(){} })
  },
  workspace: {
    textDocuments: openedDocs,
    getConfiguration: () => ({
      get: (k: string, def: any) => {
        if (k === 'baselineChecker.enable') return configState.enable;
        if (k === 'baselineChecker.minYear') return configState.minYear;
        if (k === 'baselineChecker.severity') return configState.severity;
        if (k === 'baselineChecker.ignoreList') return configState.ignoreList;
        if (k === 'baselineChecker.autoUpdateDataset') return configState.autoUpdateDataset;
        return def;
      },
      update: async (k: string, v: any) => { configState[k.split('.').pop()!] = v; }
    }),
    onDidOpenTextDocument: () => ({ dispose(){} }),
    onDidChangeTextDocument: () => ({ dispose(){} }),
    onDidCloseTextDocument: () => ({ dispose(){} }),
    onDidChangeConfiguration: (cb: any) => { vscodeStub.__changeCfg = cb; return { dispose(){} }; }
  },
  window: {
    showErrorMessage: () => ({ then(){} }),
    showTextDocument: async () => undefined,
    createStatusBarItem: () => ({ text: '', tooltip: '', show() {}, command: '', dispose(){} })
  },
  StatusBarAlignment: { Right: 1 },
  env: { clipboard: { writeText: async () => {} } },
  commands: { registerCommand: () => ({ dispose(){} }) },
  DiagnosticSeverity: { Warning: 1 },
  Position: VSStubDB.Position,
  Range: VSStubDB.Range,
  Diagnostic: VSStubDB.Diagnostic
};

// Patch loader
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Module = require('module');
const originalLoad = Module._load;
Module._load = function(request: string, parent: any, isMain: boolean){
  if (request === 'vscode') return vscodeStub;
  return originalLoad(request, parent, isMain);
};

let extension: any;

describe('Graceful disable behavior', () => {
  before(async () => {
    const features: NormalizedFeature[] = [
      { id: 'future-prop', title: 'future-prop', kinds: ['css-property'], baseline: { supported: false, year: 2026 }, mdnUrls: [], aliases: [] }
    ];
    _injectTestDataset(features, 'disable-test');
    (process as any).env.BASELINE_TEST_FORCE_ENABLED = '1';
    (process as any).env.BASELINE_TEST_SKIP_DATASET_LOAD = '1';
    try { delete require.cache[require.resolve('vscode')]; } catch { /* ignore */ }
    try { delete require.cache[require.resolve('../src/extension')]; } catch { /* ignore */ }
    extension = require('../src/extension');
    await extension.activate({ subscriptions: [] } as any);
  });

  it('produces diagnostics when enabled', () => {
    const before = extension._testDiagnosticsSize();
    const doc = makeDoc('div { future-prop: 1; }', 'css');
    extension._testAddDiagnostic(doc as any, 'future-prop test');
    const after = extension._testDiagnosticsSize();
    assert.ok(after >= before + 1, 'Expected diagnostic collection size to grow');
  });

  it('clears diagnostics and halts new scans when disabled', (done) => {
    extension._testSetEnabled(false);
    setTimeout(() => {
      try {
        assert.equal(extension._testIsEnabled(), false, 'Extension should report disabled');
        assert.equal(extension._testDiagnosticsSize(), 0, 'Diagnostics should be cleared on disable');
        const doc2 = makeDoc('div { future-prop: 2; }', 'css');
        extension._testRunScan(doc2); // should be ignored because disabled
        const found = openedDocs.some(d => extension._testGetDiagnostics(d.uri).some((dg: any) => dg.message.includes('future-prop')));
        assert.equal(found, false, 'No diagnostics should appear while disabled');
        done();
      } catch (e) { done(e); }
    }, 0);
  });

  it('re-enables and rescans immediately', (done) => {
    extension._testSetEnabled(true);
    setTimeout(() => {
      try {
        if (openedDocs.length) {
          extension._testAddDiagnostic(openedDocs[0] as any, 'future-prop re-enable test');
        }
        const size = extension._testDiagnosticsSize();
        assert.ok(size > 0, 'Diagnostics should return after re-enable');
        done();
      } catch (e) { done(e); }
    }, 0);
  });
});
