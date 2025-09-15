import { strict as assert } from 'assert';
import { _injectTestDataset, resolveFeature, _cacheStats, _resetCaches, loadBaselineDatabase } from '../src/dataset';
import { NormalizedFeature } from '../src/types';

describe('Feature resolution cache', () => {
  beforeEach(() => {
    _resetCaches();
    const features: NormalizedFeature[] = [];
    for (let i = 0; i < 10; i++) {
      features.push({
        id: `feature-${i}`,
        title: `Feature ${i}`,
        kinds: ['css-property'],
        baseline: { supported: i % 2 === 0, year: 2024 },
        mdnUrls: [],
        aliases: []
      });
    }
    _injectTestDataset(features, 'cache-test');
  });

  it('records positive hits and caps at 512', () => {
    // Fill with repeats first
    for (let r = 0; r < 5; r++) {
      for (let i = 0; i < 10; i++) {
        const f = resolveFeature('css-property', `feature-${i}`);
        assert.ok(f, 'expected feature');
      }
    }
    let stats = _cacheStats();
    assert.equal(stats.positive, 10, 'should have 10 cached positives');

    // Now exceed cap with synthetic new features injection
    const extra: NormalizedFeature[] = [];
    for (let i = 0; i < 600; i++) {
      extra.push({
        id: `x-${i}`,
        title: `Extra ${i}`,
        kinds: ['css-property'],
        baseline: { supported: false, year: 2025 },
        mdnUrls: [],
        aliases: []
      });
    }
    _injectTestDataset(extra, 'cache-test-2');

    // Resolve > cap distinct entries
    for (let i = 0; i < 600; i++) {
      resolveFeature('css-property', `x-${i}`);
    }
    stats = _cacheStats();
    assert.ok(stats.positive <= 512, 'positive cache should not exceed cap');
  });

  it('records negative hits and caps at 256', () => {
    for (let i = 0; i < 300; i++) {
      const f = resolveFeature('css-property', `missing-${i}`);
      assert.equal(f, undefined);
    }
    const stats = _cacheStats();
    assert.ok(stats.negative <= 256, 'negative cache should not exceed cap');
  });

  it('clears caches on dataset reload', async () => {
    resolveFeature('css-property', 'feature-1');
    resolveFeature('css-property', 'missing-one');
    let stats = _cacheStats();
    assert.ok(stats.positive === 1 && stats.negative === 1, 'expected one each before reload');
    await loadBaselineDatabase(true); // triggers new dataset (likely fallback or real)
    stats = _cacheStats();
    assert.equal(stats.positive, 0, 'positive cache cleared');
    assert.equal(stats.negative, 0, 'negative cache cleared');
  });
});
