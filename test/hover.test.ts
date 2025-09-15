import * as assert from 'assert';
import { _injectTestDataset } from '../src/dataset';

// vscode hover-related stubs
const vscodeStub: any = {
  MarkdownString: class { value='' ; appendMarkdown(s: string){ this.value += s; } },
  Hover: class { constructor(public contents: any, public range: any) {} },
  Position: class { constructor(public line: number, public character: number) {} },
  Range: class { constructor(public start: any, public end: any) {} }
};

// Monkey patch before requiring hover provider
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Module = require('module');
const originalLoad = Module._load;
Module._load = function(request: string, parent: any, isMain: boolean){
  if (request === 'vscode') return vscodeStub;
  return originalLoad(request, parent, isMain);
};

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { BaselineHoverProvider } = require('../src/hover');

function makeDoc(text: string, languageId: string){
  return {
    getText: (r?: any) => r ? text.slice(0) : text,
    languageId,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    getWordRangeAtPosition: (_pos: any, _regex: RegExp) => ({ start: new vscodeStub.Position(0,0), end: new vscodeStub.Position(0, text.length) })
  };
}

describe('Hover Provider', () => {
  before(() => {
    _injectTestDataset([
      { id: 'futuristic-prop', title: 'Futuristic Prop', kinds: ['css-property'], baseline: { supported: false, year: 2027 }, mdnUrls: ['https://developer.mozilla.org/docs/Web/CSS/futuristic-prop'], aliases: [] }
    ], 'hover-test');
  });

  it('returns hover markdown with title, status, kind, dataset version, and MDN link', () => {
    const doc: any = makeDoc('futuristic-prop', 'css');
    const position = new vscodeStub.Position(0, 5);
    const hover = BaselineHoverProvider.provideHover(doc, position);
    assert.ok(hover, 'Expected hover result');
    const md = hover.contents as any;
    const value = md.value as string;
    assert.ok(value.includes('Futuristic Prop'), 'Missing title');
    assert.ok(/Not in Baseline/.test(value), 'Missing status');
    assert.ok(/css-property/.test(value), 'Missing kind');
    assert.ok(/dataset hover-test/.test(value), 'Missing dataset version');
    assert.ok(/MDN/.test(value), 'Missing MDN link');
  });
});
