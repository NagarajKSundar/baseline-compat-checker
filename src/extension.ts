import * as vscode from 'vscode';

// Minimal declarations for timers (Node / VS Code host provides these at runtime)
declare function setTimeout(handler: (...args: any[]) => void, timeout?: number, ...args: any[]): any;
declare function clearTimeout(handle: any): void;
import { loadBaselineDatabase, getDatasetVersion, getDatasetLoadedAt, _getBaselineDatabaseInternal } from './dataset';
import { scanCssDocument } from './parsers/css';
import { scanHtmlDocument } from './parsers/html';
import { scanJsDocument } from './parsers/js';
import { BaselineCodeActionProvider } from './codeActions';
import { BaselineHoverProvider } from './hover';

let diagnosticCollection: vscode.DiagnosticCollection;
let enabled = true; // mirrors configuration baselineChecker.enable
// Internal mirror of diagnostics for deterministic test inspection (key: uri.toString())
const _internalDiagnostics = new Map<string, vscode.Diagnostic[]>();
// Test accessors (read-only)
export function _testIsEnabled() { return enabled; }
export function _testGetAllDiagnosticsMap() { return _internalDiagnostics; }
const debounceTimers = new Map<string, any>();
let configRescanTimer: any;
let autoUpdateTimer: any;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
let lastLoadFailed = false;
let notifiedFailure = false;
let statusBarItem: vscode.StatusBarItem | undefined;

// Test-only helpers (not documented for end users)
export function _buildKindValidationReport(db: ReturnType<typeof _getBaselineDatabaseInternal>): string[] {
  if (!db) return [];
  const reportLines: string[] = [];
  reportLines.push(`css-property: ${db.cssProps.size}`);
  reportLines.push(`css-at-rule: ${db.atRules.size}`);
  reportLines.push(`html-element: ${db.htmlElements.size}`);
  reportLines.push(`html-attr: ${db.htmlAttrs.size}`);
  reportLines.push(`js-api: ${db.jsApis.size}`);
  reportLines.push(`js-member: ${db.jsMembers.size}`);
  const unknownKinds = new Set<string>();
  for (const f of db.allById.values()) {
    for (const k of f.kinds) {
      if (!['css-property','css-at-rule','html-element','html-attr','js-api','api','js-member'].includes(k)) {
        unknownKinds.add(k);
      }
    }
  }
  if (unknownKinds.size) reportLines.push('Unmapped kinds: ' + Array.from(unknownKinds).join(', '));
  return reportLines;
}

export function _computeStatusBarState(params: { enabled: boolean; lastLoadFailed: boolean; version: string | undefined }) {
  const { enabled, lastLoadFailed, version } = params;
  if (!enabled) return { text: 'Baseline (off)', tooltip: 'Baseline checker disabled. Click to refresh dataset.' };
  if (lastLoadFailed) return { text: 'Baseline (error)', tooltip: 'Last dataset load failed. Click to retry.' };
  if (version === 'mock-fallback') return { text: 'Baseline (fallback)', tooltip: 'Using fallback dataset. Click to retry loading official dataset.' };
  return { text: `Baseline ${version || '…'}`, tooltip: 'Baseline dataset version. Click to refresh.' };
}

export async function activate(context: vscode.ExtensionContext) {
  diagnosticCollection = vscode.languages.createDiagnosticCollection('baseline');
  context.subscriptions.push(diagnosticCollection);
  // Wrap original set/delete/clear to keep mirror in sync
  const originalSet = diagnosticCollection.set.bind(diagnosticCollection);
  const originalDelete = diagnosticCollection.delete.bind(diagnosticCollection);
  const originalClear = diagnosticCollection.clear.bind(diagnosticCollection);
  (diagnosticCollection as any).set = (uri: vscode.Uri, diags: vscode.Diagnostic[]) => { _internalDiagnostics.set(uri.toString(), diags); return originalSet(uri, diags); };
  (diagnosticCollection as any).delete = (uri: vscode.Uri) => { _internalDiagnostics.delete(uri.toString()); return originalDelete(uri); };
  (diagnosticCollection as any).clear = () => { _internalDiagnostics.clear(); return originalClear(); };

  // Establish initial enabled state BEFORE any async work so tests observing state immediately are correct.
  try {
    const forceEnv = (process as any)?.env?.BASELINE_TEST_FORCE_ENABLED;
    const forceDisableEnv = (process as any)?.env?.BASELINE_TEST_FORCE_DISABLED;
    if (forceEnv === '1') {
      enabled = true;
    } else if (forceDisableEnv === '1') {
      enabled = false;
    } else {
      const wsAny: any = (vscode as any).workspace;
      const cfg = wsAny?.getConfiguration ? wsAny.getConfiguration() : { get: (_k: string, def: any) => def };
      enabled = !!cfg.get('baselineChecker.enable', true);
    }
  } catch { /* keep default */ }

  if ((process as any)?.env?.BASELINE_TEST_SKIP_DATASET_LOAD !== '1') {
    await safeLoadDataset(true);
  }
  initStatusBar(context);

  context.subscriptions.push(
    vscode.commands.registerCommand('baselineChecker.refreshDataset', async () => {
      await safeLoadDataset(true, true);
      if (!lastLoadFailed) rescanAll();
    }),
    vscode.commands.registerCommand('baselineChecker.validateKinds', async () => {
      const db = _getBaselineDatabaseInternal();
      if (!db) {
        vscode.window.showInformationMessage('Dataset not loaded yet.');
        return;
      }
      const reportLines = _buildKindValidationReport(db);
      const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: `# Baseline Feature Kind Validation\n\n${reportLines.map(l => '- ' + l).join('\n')}` });
      vscode.window.showTextDocument(doc, { preview: false });
    }),
    vscode.commands.registerCommand('baselineChecker.toggle', async () => {
      const config = vscode.workspace.getConfiguration();
      const current = config.get<boolean>('baselineChecker.enable', true);
      await config.update('baselineChecker.enable', !current, vscode.ConfigurationTarget.Workspace);
      // onDidChangeConfiguration handler will perform the actual state transition & rescan
    }),
    vscode.commands.registerCommand('baselineChecker.addToIgnore', async (featureId: string) => {
      if (!featureId) return;
      const config = vscode.workspace.getConfiguration();
      const list = config.get<string[]>('baselineChecker.ignoreList', []) || [];
      if (!list.includes(featureId)) {
        list.push(featureId);
        await config.update('baselineChecker.ignoreList', list, vscode.ConfigurationTarget.Workspace);
      }
    }),
    vscode.commands.registerCommand('baselineChecker.setMinYear', async (year: number) => {
      if (!year || typeof year !== 'number') return;
      const config = vscode.workspace.getConfiguration();
      await config.update('baselineChecker.minYear', year, vscode.ConfigurationTarget.Workspace);
    }),
    vscode.commands.registerCommand('baselineChecker.copyMdnUrl', async (url: string) => {
      if (!url) return;
      await vscode.env.clipboard.writeText(url);
      vscode.window.setStatusBarMessage('MDN URL copied to clipboard', 3000);
    })
  );

  // Register workspace listeners defensively (tests may stub a minimal workspace lacking these)
  const ws: any = (vscode as any).workspace;
  if (ws?.onDidOpenTextDocument) context.subscriptions.push(ws.onDidOpenTextDocument((doc: vscode.TextDocument) => scheduleScan(doc)));
  if (ws?.onDidChangeTextDocument) context.subscriptions.push(ws.onDidChangeTextDocument((e: vscode.TextDocumentChangeEvent) => scheduleScan(e.document)));
  if (ws?.onDidCloseTextDocument) context.subscriptions.push(ws.onDidCloseTextDocument((doc: vscode.TextDocument) => diagnosticCollection.delete(doc.uri)));

  if ((vscode.workspace as any)?.onDidChangeConfiguration) {
    context.subscriptions.push(
      vscode.workspace.onDidChangeConfiguration((e: vscode.ConfigurationChangeEvent) => {
        if (!e.affectsConfiguration('baselineChecker')) return;
        handleConfigChange();
      })
    );
  }

  if ((vscode.languages as any)?.registerCodeActionsProvider) {
    context.subscriptions.push(
      vscode.languages.registerCodeActionsProvider(
        [
          { language: 'css' }, { language: 'scss' }, { language: 'less' }, { language: 'html' },
          { language: 'javascript' }, { language: 'typescript' }, { language: 'javascriptreact' }, { language: 'typescriptreact' }
        ],
        new BaselineCodeActionProvider()
      )
    );
  }

  if ((vscode.languages as any)?.registerHoverProvider) {
    context.subscriptions.push(
      vscode.languages.registerHoverProvider(
        [
          { language: 'css' }, { language: 'scss' }, { language: 'less' }, { language: 'html' },
          { language: 'javascript' }, { language: 'typescript' }, { language: 'javascriptreact' }, { language: 'typescriptreact' }
        ],
        BaselineHoverProvider
      )
    );
  }

  // Perform initial scans if enabled
  const wsAny: any = (vscode as any).workspace;
  if (enabled && Array.isArray(wsAny?.textDocuments)) {
    try { wsAny.textDocuments.forEach((doc: vscode.TextDocument) => scheduleScan(doc)); } catch { /* ignore */ }
  }
  refreshStatusBar();
  scheduleAutoUpdate();
}

function scheduleScan(doc: vscode.TextDocument) {
  if (!enabled) return;
  if (doc.uri.scheme !== 'file') return;
  const lang = doc.languageId;
  if (!['css','scss','less','html','javascript','typescript','javascriptreact','typescriptreact'].includes(lang)) return;

  const key = doc.uri.toString();
  if (debounceTimers.has(key)) clearTimeout(debounceTimers.get(key)!);
  debounceTimers.set(key, setTimeout(() => {
    runScan(doc);
    debounceTimers.delete(key);
  }, 200));
}

function runScan(doc: vscode.TextDocument) {
  if (!enabled) return; // honor disabled state even if invoked directly by tests
  const wsAny: any = (vscode as any).workspace;
  const cfg = wsAny?.getConfiguration ? wsAny.getConfiguration() : { get: (_k: string, def: any) => def };
  const severity = (cfg.get ? cfg.get('baselineChecker.severity','warning') : 'warning') as string;
  let diags: vscode.Diagnostic[] = [];
  switch (doc.languageId) {
    case 'css':
    case 'scss':
    case 'less':
      diags = scanCssDocument(doc, severity);
      break;
    case 'html':
      diags = scanHtmlDocument(doc);
      break;
    case 'javascript':
    case 'typescript':
    case 'javascriptreact':
    case 'typescriptreact':
      diags = scanJsDocument(doc);
      break;
  }
  diagnosticCollection.set(doc.uri, diags);
}

function rescanAll() {
  if (!enabled) return;
  vscode.workspace.textDocuments.forEach(runScan);
}

// Expose selective internals for tests (non-public API)
// They are intentionally prefixed to discourage external usage.
export const _testRunScan = runScan as any;
export const _testRescanAll = rescanAll as any;
export function _testAddDiagnostic(doc: vscode.TextDocument, message: string) {
  if (!diagnosticCollection) return;
  const anyPos: any = (vscode as any).Position || function(line: number, character: number){ return { line, character }; };
  const start = new anyPos(0,0);
  let range: any;
  try { range = new (vscode as any).Range(start, start); } catch { range = { start, end: start }; }
  const Sev: any = (vscode as any).DiagnosticSeverity || { Warning: 1 };
  const VSDiagnostic: any = (vscode as any).Diagnostic;
  const diag: any = (typeof VSDiagnostic === 'function') ? new VSDiagnostic(range, message, Sev.Warning) : { range, message, severity: Sev.Warning };
  diag.code = 'baseline.test';
  diagnosticCollection.set(doc.uri, [diag]);
  // Ensure internal mirror reflects test additions even if wrapping failed in stub
  _internalDiagnostics.set(doc.uri.toString(), [diag]);
}
export function _testGetDiagnostics(uri: vscode.Uri) { return _internalDiagnostics.get(uri.toString()) || []; }
export function _testDiagnosticsSize() { return _internalDiagnostics.size; }
export function _testSetEnabled(value: boolean) {
  const was = enabled;
  enabled = value;
  if (!enabled) {
    stopAllTimers();
    diagnosticCollection?.clear();
  } else if (!was && enabled) {
    try {
      const wsAny: any = (vscode as any).workspace;
      if (wsAny && Array.isArray(wsAny.textDocuments)) rescanAll();
    } catch { /* ignore in tests */ }
  }
}

function handleConfigChange() {
  const config = vscode.workspace.getConfiguration();
  const newEnabled = config.get<boolean>('baselineChecker.enable', true);
  const autoUpdateChanged = config.get<boolean>('baselineChecker.autoUpdateDataset', true);
  const requiresRescan = (
    config.get('baselineChecker.minYear') !== undefined ||
    config.get('baselineChecker.severity') !== undefined ||
    config.get('baselineChecker.ignoreList') !== undefined
  );

  const wasEnabled = enabled;
  enabled = newEnabled;
  if (!enabled) {
    // Full quiescence: cancel timers & pending scans
    stopAllTimers();
    diagnosticCollection.clear();
    refreshStatusBar();
    return;
  }
  // Transition from disabled -> enabled: perform immediate rescan & schedule auto update
  if (!wasEnabled && enabled) {
    rescanAll();
    refreshStatusBar();
    scheduleAutoUpdate();
    return; // further debounce not necessary on explicit enable
  }
  // Debounce bulk rescans in case multiple settings changed simultaneously
  if (configRescanTimer) clearTimeout(configRescanTimer);
  configRescanTimer = setTimeout(() => {
    if (requiresRescan) rescanAll();
    refreshStatusBar();
    if (autoUpdateChanged) scheduleAutoUpdate();
  }, 100);
}

export function deactivate() {
  diagnosticCollection?.clear();
  stopAllTimers();
}

function initStatusBar(context: vscode.ExtensionContext) {
  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBarItem.command = 'baselineChecker.refreshDataset';
  context.subscriptions.push(statusBarItem);
}

function refreshStatusBar() {
  if (!statusBarItem) return;
  const version = getDatasetVersion();
  const state = _computeStatusBarState({ enabled, lastLoadFailed, version });
  statusBarItem.text = state.text;
  statusBarItem.tooltip = state.tooltip;
  statusBarItem.show();
}

async function scheduleAutoUpdate() {
  if (!enabled) return; // safety guard
  if (autoUpdateTimer) clearTimeout(autoUpdateTimer);
  const wsAny: any = (vscode as any).workspace;
  const config = wsAny?.getConfiguration ? wsAny.getConfiguration() : { get: (_k: string, def: any) => def };
  const allow = config.get ? (config.get('baselineChecker.autoUpdateDataset', true) as boolean) : true;
  if (!allow) return;
  const loadedAt = getDatasetLoadedAt();
  const now = Date.now();
  if (!loadedAt || (now - loadedAt.getTime()) > ONE_DAY_MS) {
    await safeLoadDataset(true);
    if (!lastLoadFailed) {
      rescanAll();
      refreshStatusBar();
    }
  }
  // schedule next check
  autoUpdateTimer = setTimeout(scheduleAutoUpdate, ONE_DAY_MS);
}

async function safeLoadDataset(force = false, fromUser = false) {
  try {
    await loadBaselineDatabase(force);
    lastLoadFailed = false;
    notifiedFailure = false; // reset after success
  } catch (err: any) {
    lastLoadFailed = true;
    if (fromUser || !notifiedFailure) {
  vscode.window.showErrorMessage(`Baseline dataset load failed: ${err?.message || 'Unknown error'}`, 'Retry').then((sel: string | undefined) => {
        if (sel === 'Retry') safeLoadDataset(true, true).then(() => { if (!lastLoadFailed) { rescanAll(); refreshStatusBar(); } });
      });
      notifiedFailure = true;
    }
  } finally {
    refreshStatusBar();
  }
}

// --- Graceful disable helpers (exported for tests) ---
function stopAllTimers() {
  for (const h of debounceTimers.values()) {
    try { clearTimeout(h); } catch { /* ignore */ }
  }
  debounceTimers.clear();
  if (configRescanTimer) { try { clearTimeout(configRescanTimer); } catch { /* ignore */ } configRescanTimer = undefined; }
  if (autoUpdateTimer) { try { clearTimeout(autoUpdateTimer); } catch { /* ignore */ } autoUpdateTimer = undefined; }
}

export function _testGetInternalState() {
  return {
    enabled,
    debounceSize: debounceTimers.size,
    hasConfigTimer: !!configRescanTimer,
    hasAutoUpdateTimer: !!autoUpdateTimer,
    lastLoadFailed
  };
}

export function _testStopAllTimers() { stopAllTimers(); }
