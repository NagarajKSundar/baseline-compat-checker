import * as vscode from 'vscode';
import { NormalizedFeature } from './types';

export function createDiagnostic(
  doc: vscode.TextDocument,
  range: vscode.Range,
  featureName: string,
  meta: NormalizedFeature | undefined,
  severitySetting: string
): vscode.Diagnostic {
  const inBaseline = meta?.baseline.supported;
  const year = meta?.baseline.year;
  let reason: 'unsupported' | 'future-baseline' | 'baseline' = 'unsupported';
  if (inBaseline) reason = 'baseline';
  else if (!inBaseline && year && year > new Date().getFullYear()) reason = 'future-baseline';
  const message = reason === 'baseline'
    ? `Feature '${featureName}' is in Baseline${year ? ' (' + year + ')' : ''}.`
    : reason === 'future-baseline'
      ? `Feature '${featureName}' is in a future Baseline year (${year}). Adjust minYear to silence.`
      : `Feature '${featureName}' is NOT in Baseline${year ? ' (projected year ' + year + ')' : ''}.`;

  // Some test stubs may provide a partial vscode implementation; guard accesses.
  const Sev: any = (vscode as any).DiagnosticSeverity || { Error: 0, Warning: 1, Information: 2, Hint: 3 };
  const severityMap: Record<string, number> = {
    error: Sev.Error,
    warning: Sev.Warning,
    information: Sev.Information,
    hint: Sev.Hint
  };
  const effectiveSeverity = inBaseline ? Sev.Hint : (severityMap[severitySetting] ?? Sev.Warning);
  const VSDiagnostic: any = (vscode as any).Diagnostic;
  const diag: any = (typeof VSDiagnostic === 'function')
    ? new VSDiagnostic(range, message, effectiveSeverity)
    : { range, message, severity: effectiveSeverity };
  // Attach structured metadata so code actions & hovers can retrieve MDN and feature id.
  const primaryMdn = meta?.mdnUrls?.[0];
  (diag as any).data = {
    featureId: meta?.id,
    mdnUrl: primaryMdn,
    reason,
    baselineYear: year
  };
  diag.code = 'baseline.missing';
  if (primaryMdn) diag.source = 'baseline';
  return diag;
}
