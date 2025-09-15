"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
/// <reference types="mocha" />
const assert = __importStar(require("assert"));
const vscode = __importStar(require("vscode"));
const dataset_1 = require("../src/dataset");
const css_1 = require("../src/parsers/css");
const html_1 = require("../src/parsers/html");
const js_1 = require("../src/parsers/js");
function makeDoc(content, language) {
    return {
        getText: () => content,
        uri: vscode.Uri.parse(`untitled:/${language}/${Math.random().toString(36).slice(2)}`),
        fileName: 'memory',
        languageId: language,
        version: 1,
        isUntitled: true,
        lineAt: (line) => ({
            lineNumber: line,
            text: content.split(/\r?\n/)[line],
            range: new vscode.Range(line, 0, line, content.split(/\r?\n/)[line]?.length || 0),
            rangeIncludingLineBreak: new vscode.Range(line, 0, line, content.split(/\r?\n/)[line]?.length || 0),
            firstNonWhitespaceCharacterIndex: 0,
            isEmptyOrWhitespace: false
        }),
        lineCount: content.split(/\r?\n/).length,
        positionAt: (offset) => {
            const lines = content.split(/\r?\n/);
            let remaining = offset;
            for (let i = 0; i < lines.length; i++) {
                const l = lines[i];
                if (remaining <= l.length)
                    return new vscode.Position(i, remaining);
                remaining -= (l.length + 1);
            }
            return new vscode.Position(lines.length - 1, lines[lines.length - 1].length);
        },
        getWordRangeAtPosition: () => undefined,
        save: async () => true,
        eol: 1
    };
}
describe('Baseline diagnostics (core logic)', () => {
    before(() => {
        const features = [
            { id: 'scroll-timeline-name', title: 'scroll-timeline-name', kinds: ['css-property'], baseline: { supported: false, year: 2025 }, mdnUrls: [], aliases: [] },
            { id: 'container', title: '@container', kinds: ['css-at-rule'], baseline: { supported: true, year: 2025 }, mdnUrls: [], aliases: [] },
            { id: 'marquee', title: 'marquee', kinds: ['html-element'], baseline: { supported: false }, mdnUrls: [], aliases: [] },
            { id: 'resizeobserver', title: 'ResizeObserver', kinds: ['js-api'], baseline: { supported: true, year: 2023 }, mdnUrls: [], aliases: [] }
        ];
        (0, dataset_1._injectTestDataset)(features, 'test');
    });
    it('flags css property beyond minYear', () => {
        const doc = makeDoc('div { scroll-timeline-name: x; }', 'css');
        const diags = (0, css_1.scanCssDocument)(doc, 'warning');
        assert.ok(diags.some(d => d.message.includes('scroll-timeline-name')));
    });
    it('respects suppression token', () => {
        const doc = makeDoc('/* baseline-ignore */\ndiv { scroll-timeline-name: x; }', 'css');
        const diags = (0, css_1.scanCssDocument)(doc, 'warning');
        assert.strictEqual(diags.length, 0);
    });
    it('flags html element not in baseline', () => {
        const doc = makeDoc('<marquee>Text</marquee>', 'html');
        const diags = (0, html_1.scanHtmlDocument)(doc);
        assert.ok(diags.some(d => d.message.toLowerCase().includes('marquee')));
    });
    it('does not flag baseline js api within minYear', () => {
        const doc = makeDoc('new ResizeObserver(()=>{});', 'javascript');
        vscode.workspace.getConfiguration().get = (key, def) => {
            if (key === 'baselineChecker.minYear')
                return 2024; // After 2023 baseline year
            if (key === 'baselineChecker.severity')
                return 'warning';
            if (key === 'baselineChecker.ignoreList')
                return [];
            return def;
        };
        const diags = (0, js_1.scanJsDocument)(doc);
        assert.strictEqual(diags.length, 0);
    });
});
//# sourceMappingURL=diagnostics.test.js.map