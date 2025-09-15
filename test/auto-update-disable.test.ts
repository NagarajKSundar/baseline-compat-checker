import { strict as assert } from 'assert';
import { NormalizedFeature } from '../src/types';
import { _injectTestDataset } from '../src/dataset';

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace VSStubAU {
  export class Position { constructor(public line: number, public character: number) {} translate(dl: number, dc: number) { return new Position(this.line + dl, this.character + dc); } }
  export class Range { constructor(public start: Position, public end: Position) {} }
  export class Diagnostic { public code: any; public source: any; constructor(public range: any, public message: string, public severity: number) {} }
}

const openedDocs: any[] = [];
const diagnosticsMap = new Map<string, any[]>();

const configState: any = {
  enable: false, // ensure disabled before activation
  minYear: 2024,
  severity: 'warning',
  ignoreList: [] as string[],
  autoUpdateDataset: true
};

const vscodeStub: any = {
  languages: {
    createDiagnosticCollection: () => ({ set: (u: any, d: any[]) => diagnosticsMap.set(u.toString(), d), clear: () => diagnosticsMap.clear(), delete: (u: any) => diagnosticsMap.delete(u.toString()), dispose: () => {} }),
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
      }
    }),
    onDidOpenTextDocument: () => ({ dispose(){} }),
    onDidChangeTextDocument: () => ({ dispose(){} }),
    onDidCloseTextDocument: () => ({ dispose(){} }),
    onDidChangeConfiguration: () => ({ dispose(){} })
  },
  window: { showErrorMessage: () => ({ then(){} }), createStatusBarItem: () => ({ show(){}, text:'', tooltip:'', command:'' }) },
  StatusBarAlignment: { Right: 1 },
  env: { clipboard: { writeText: async () => {} } },
  DiagnosticSeverity: { Warning: 1 },
  Position: VSStubAU.Position,
  Range: VSStubAU.Range,
  Diagnostic: VSStubAU.Diagnostic
};

// Patch loader
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Module = require('module');
const originalLoad = Module._load;
Module._load = function(request: string, parent: any, isMain: boolean){ if (request === 'vscode') return vscodeStub; return originalLoad(request, parent, isMain); };

let extension: any;

describe('Auto-update suppressed while disabled', () => {
  it('does not schedule auto-update timer while disabled', async () => {
    const features: NormalizedFeature[] = [ { id: 'p', title: 'p', kinds: ['css-property'], baseline: { supported: true, year: 2024 }, mdnUrls: [], aliases: [] } ];
    _injectTestDataset(features, 'v1');
    (process as any).env.BASELINE_TEST_FORCE_DISABLED = '1';
    try { delete require.cache[require.resolve('vscode')]; } catch (e) { /* ignore */ }
    try { delete require.cache[require.resolve('../src/extension')]; } catch (e) { /* ignore */ }
    extension = require('../src/extension');
    (process as any).env.BASELINE_TEST_FORCE_DISABLED = '1';
    await extension.activate({ subscriptions: [] } as any);
    const state = extension._testGetInternalState();
    assert.equal(state.enabled, false, 'Extension should be disabled at startup for this test');
    assert.equal(state.hasAutoUpdateTimer, false, 'Auto-update timer should not be scheduled while disabled');
  });
});
