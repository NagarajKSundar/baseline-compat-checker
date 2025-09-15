import * as assert from 'assert';
import { _injectTestDataset } from '../src/dataset';

// Provide vscode stub BEFORE requiring extension to ensure cached module has languages
const vscodeStub: any = {
  languages: { createDiagnosticCollection: () => ({ set(){}, clear(){}, delete(){}, dispose(){} }) },
  window: { createStatusBarItem: () => ({ text:'', tooltip:'', show(){}, dispose(){}, command:'' }) },
  commands: { registerCommand: () => ({ dispose(){} }) },
  StatusBarAlignment: { Right: 1 }
};
// Patch loader if not already
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Module = require('module');
const originalLoadVal = Module._load;
Module._load = function(request: string, parent: any, isMain: boolean) {
  if (request === 'vscode') return vscodeStub;
  return originalLoadVal(request, parent, isMain);
};

// Now require extension exports
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { _buildKindValidationReport, _computeStatusBarState } = require('../src/extension');

describe('Validation & Status Bar helpers', () => {
  it('produces report lines with kind counts and unmapped kinds', () => {
    _injectTestDataset([
      { id: 'a-prop', title: 'a-prop', kinds: ['css-property'], baseline: { supported: true, year: 2022 }, mdnUrls: [], aliases: [] },
      { id: 'b-custom', title: 'b-custom', kinds: ['weird-kind' as any], baseline: { supported: false, year: 2025 }, mdnUrls: [], aliases: [] }
    ], 'report-test');
    // Access internal db via dataset module private getter (not exported) not needed: we re-inject so it's current
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const db = (require('../src/dataset')._getBaselineDatabaseInternal()) as any;
    const lines = _buildKindValidationReport(db);
    assert.ok(lines.some((l: string) => l.startsWith('css-property:')), 'Missing css-property count');
    assert.ok(lines.some((l: string) => l.includes('Unmapped kinds')), 'Missing unmapped kinds line');
  });

  it('computes status bar states for various conditions', () => {
    const off = _computeStatusBarState({ enabled: false, lastLoadFailed: false, version: '1.0.0' });
    assert.strictEqual(off.text, 'Baseline (off)');
    const error = _computeStatusBarState({ enabled: true, lastLoadFailed: true, version: '1.0.0' });
    assert.strictEqual(error.text, 'Baseline (error)');
    const fallback = _computeStatusBarState({ enabled: true, lastLoadFailed: false, version: 'mock-fallback' });
    assert.strictEqual(fallback.text, 'Baseline (fallback)');
    const normal = _computeStatusBarState({ enabled: true, lastLoadFailed: false, version: '2.3.4' });
    assert.strictEqual(normal.text, 'Baseline 2.3.4');
  });
});
