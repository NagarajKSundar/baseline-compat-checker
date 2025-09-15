import * as assert from 'assert';

// Minimal vscode stubs required for code action provider
const vscodeStub: any = {
  CodeActionKind: { QuickFix: { value: 'quickfix' } },
  CodeAction: class { title: string; kind: any; command: any; edit: any; constructor(title: string, kind: any){ this.title = title; this.kind = kind; this.command = undefined; this.edit = undefined; } },
  WorkspaceEdit: class { ops: any[]; constructor(){ this.ops = []; } insert(uri: any, pos: any, text: string){ this.ops.push({uri,pos,text}); } },
  Uri: { parse: (u: string) => ({ toString: () => u }) },
  Range: class { constructor(public start: any, public end: any) {} },
  Position: class { constructor(public line: number, public character: number) {} },
};

// Monkey patch loader to supply stub BEFORE loading provider
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Module = require('module');
const originalLoad = Module._load;
Module._load = function(request: string, parent: any, isMain: boolean){
  if (request === 'vscode') return vscodeStub;
  return originalLoad(request, parent, isMain);
};

 // eslint-disable-next-line @typescript-eslint/no-var-requires
 const { BaselineCodeActionProvider } = require('../src/codeActions');

describe('Code Actions Provider', () => {
  it('provides MDN, suppression, ignore, adjustYear, copy actions for future-baseline diagnostic', () => {
    const provider = new BaselineCodeActionProvider();
    const doc: any = { uri: { toString: () => 'untitled:/css/x' } };
    const range = new vscodeStub.Range(new vscodeStub.Position(0,0), new vscodeStub.Position(0,5));
    const diag: any = { 
      code: 'baseline.missing', 
      message: 'Feature', 
      data: { featureId: 'futuristic-prop', mdnUrl: 'https://developer.mozilla.org/docs/Web/CSS/futuristic-prop', reason: 'future-baseline', baselineYear: 2026 }
    };
    const context = { diagnostics: [diag] } as any;
    const result = provider.provideCodeActions(doc, range, context);
  const titles = result.map((a: any) => a.title).sort();
    assert.ok(titles.includes('Open MDN Docs'), 'Missing MDN action');
    assert.ok(titles.includes('Suppress (inline comment)'), 'Missing suppression action');
  assert.ok(titles.some((t: any) => t.startsWith("Add 'futuristic-prop'")), 'Missing add ignore action');
    assert.ok(titles.includes('Adjust minYear to 2026'), 'Missing adjust year action');
    assert.ok(titles.includes('Copy MDN URL'), 'Missing copy MDN action');
  });

  it('omits MDN & copy when no mdnUrl; omits adjust when reason not future-baseline', () => {
    const provider = new BaselineCodeActionProvider();
    const doc: any = { uri: { toString: () => 'untitled:/css/x' } };
    const range = new vscodeStub.Range(new vscodeStub.Position(0,0), new vscodeStub.Position(0,4));
    const diag: any = { code: 'baseline.missing', message: 'Feature', data: { featureId: 'legacy-prop', reason: 'unsupported' } };
    const context = { diagnostics: [diag] } as any;
    const result = provider.provideCodeActions(doc, range, context);
  const titles = result.map((a: any) => a.title);
    assert.ok(!titles.includes('Open MDN Docs'), 'Unexpected MDN action');
    assert.ok(!titles.includes('Copy MDN URL'), 'Unexpected copy MDN action');
  assert.ok(!titles.some((t: any) => t.startsWith('Adjust minYear')), 'Unexpected adjust year action');
    assert.ok(titles.includes('Suppress (inline comment)'), 'Expected suppression action');
  });
});
