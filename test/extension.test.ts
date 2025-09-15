import * as assert from 'assert';
import { loadBaselineDatabase, resolveFeature } from '../src/dataset';

describe('Baseline Checker', () => {
  it('loads dataset and resolves at least one css property', async () => {
    const db = await loadBaselineDatabase(true);
    // Fallback dataset guarantees at least one entry; real dataset should have many.
    assert.ok(db.cssProps.size > 0, 'Expected CSS properties in dataset');
    const firstKey = db.cssProps.keys().next().value;
    assert.ok(firstKey, 'No CSS property key found');
    const resolved = resolveFeature('css-property', firstKey);
    assert.ok(resolved, `Could not resolve css property for key: ${firstKey}`);
  });
});
