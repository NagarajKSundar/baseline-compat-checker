import * as vscode from 'vscode';

export class BaselineCodeActionProvider implements vscode.CodeActionProvider {
  provideCodeActions(document: vscode.TextDocument, range: vscode.Range, context: vscode.CodeActionContext): vscode.CodeAction[] {
  const baselineDiagnostics = context.diagnostics.filter((d: vscode.Diagnostic) => d.code === 'baseline.missing');
    if (baselineDiagnostics.length === 0) return [];
    const actions: vscode.CodeAction[] = [];

    // Prefer the first diagnostic's mdnUrl if present.
    const mdnUrl = (baselineDiagnostics[0] as any)?.data?.mdnUrl;
    if (mdnUrl) {
      const openMdn = new vscode.CodeAction('Open MDN Docs', vscode.CodeActionKind.QuickFix);
      openMdn.command = {
        command: 'vscode.open',
        title: 'Open MDN',
        arguments: [vscode.Uri.parse(mdnUrl)]
      };
      actions.push(openMdn);
    }

  const suppress = new vscode.CodeAction('Suppress (inline comment)', vscode.CodeActionKind.QuickFix);
    suppress.edit = new vscode.WorkspaceEdit();
    suppress.edit.insert(document.uri, range.start, '/* baseline-ignore */ ');
    actions.push(suppress);

    // Add to ignore list
    const first = baselineDiagnostics[0] as any;
    const featureId = first?.data?.featureId;
    if (featureId) {
      const addIgnore = new vscode.CodeAction(`Add '${featureId}' to ignore list`, vscode.CodeActionKind.QuickFix);
      addIgnore.command = {
        command: 'baselineChecker.addToIgnore',
        title: 'Add to ignore list',
        arguments: [featureId]
      };
      actions.push(addIgnore);
    }

    // Adjust minYear suggestion (only if future-baseline)
    const reason = first?.data?.reason;
    const baselineYear = first?.data?.baselineYear;
    if (reason === 'future-baseline' && baselineYear) {
      const adjust = new vscode.CodeAction(`Adjust minYear to ${baselineYear}`, vscode.CodeActionKind.QuickFix);
      adjust.command = {
        command: 'baselineChecker.setMinYear',
        title: 'Adjust minYear',
        arguments: [baselineYear]
      };
      actions.push(adjust);
    }

    // Copy MDN URL action
    if (mdnUrl) {
      const copyMdn = new vscode.CodeAction('Copy MDN URL', vscode.CodeActionKind.QuickFix);
      copyMdn.command = {
        command: 'baselineChecker.copyMdnUrl',
        title: 'Copy MDN URL',
        arguments: [mdnUrl]
      };
      actions.push(copyMdn);
    }

    return actions;
  }
}
