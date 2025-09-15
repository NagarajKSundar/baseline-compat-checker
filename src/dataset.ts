import { NormalizedFeature, BaselineDatabase } from './types';

// Dynamic import signature for web-features (kept loose to avoid hard coupling if schema shifts)
type WebFeaturesModule = any; // We normalize below.

let cached: BaselineDatabase | null = null;

// Simple LRU cache for feature lookups to speed up repeated scans (esp. JS identifiers & HTML tags)
type CacheEntry = { key: string; kind: string; value: NormalizedFeature | undefined };
const POSITIVE_CAP = 512; // reasonable small size; typical project repeats far fewer unique feature names per session
const NEGATIVE_CAP = 256; // separate cap for misses
const positiveCache: CacheEntry[] = [];
const negativeCache: CacheEntry[] = [];

function touch(list: CacheEntry[], idx: number) {
  if (idx <= 0) return;
  const e = list[idx];
  for (let i = idx; i > 0; i--) list[i] = list[i-1];
  list[0] = e;
}
function recordHit(kind: string, key: string, value: NormalizedFeature | undefined) {
  const list = value ? positiveCache : negativeCache;
  const cap = value ? POSITIVE_CAP : NEGATIVE_CAP;
  const existingIdx = list.findIndex(e => e.kind === kind && e.key === key);
  if (existingIdx >= 0) {
    touch(list, existingIdx);
    return;
  }
  list.unshift({ kind, key, value });
  if (list.length > cap) list.pop();
}

// Test hooks to introspect cache sizes / reset (not exported in extension activation path)
export function _cacheStats() { return { positive: positiveCache.length, negative: negativeCache.length }; }
export function _resetCaches() { positiveCache.length = 0; negativeCache.length = 0; }

export async function loadBaselineDatabase(force = false): Promise<BaselineDatabase> {
  if (cached && !force) return cached;

  try {
    const mod: WebFeaturesModule = await import('web-features');
    // Module may export a default object whose keys are feature ids.
    // Prefer explicit array if present; otherwise derive from default export keys.
    const root: any = (mod && mod.default) ? mod.default : mod;
    let features: any[] = [];
    if (Array.isArray(root?.features)) {
      features = root.features;
    } else if (root && typeof root === 'object') {
      // Collect object values that look like feature records (have status or kinds etc.)
      features = Object.keys(root)
        .filter(k => typeof root[k] === 'object' && root[k])
        .map(k => ({ id: k, ...(root[k] || {}) }));
    }
    const version: string = root?.version || mod?.version || 'unknown';

    const cssProps = new Map<string, NormalizedFeature>();
    const atRules = new Map<string, NormalizedFeature>();
    const htmlElements = new Map<string, NormalizedFeature>();
    const htmlAttrs = new Map<string, NormalizedFeature>();
    const jsApis = new Map<string, NormalizedFeature>();
    const jsMembers = new Map<string, NormalizedFeature>();
    const allById = new Map<string, NormalizedFeature>();

    for (const f of features) {
      // Derive kinds if absent. Use compat_features patterns typical to web-features dataset.
  const kinds: string[] = Array.isArray(f?.kinds) ? f.kinds : [];
      const compat: string[] = Array.isArray(f?.compat_features) ? f.compat_features : [];
      if (!kinds.length && compat.length) {
        if (compat.some(c => c.startsWith('css.properties.'))) kinds.push('css-property');
        if (compat.some(c => c.startsWith('css.at-rules.'))) kinds.push('css-at-rule');
        if (compat.some(c => c.startsWith('html.elements.'))) kinds.push('html-element');
        if (compat.some(c => c.startsWith('html.global_attributes.') || c.startsWith('html.attributes.'))) kinds.push('html-attr');
        if (compat.some(c => c.startsWith('api.'))) kinds.push('js-api');
      }
      // Heuristic: property-like names with hyphen and lower-case likely css property.
      if (!kinds.includes('css-property') && typeof f?.name === 'string' && /[-]/.test(f.name) && !(kinds.length)) {
        kinds.push('css-property');
      }
      const aliases: string[] = Array.isArray(f?.aliases) ? f.aliases : [];
      const mdnUrls: string[] = Array.isArray(f?.mdn?.paths)
        ? f.mdn.paths.map((p: string) => `https://developer.mozilla.org${p}`)
        : (Array.isArray(f?.mdnUrls) ? f.mdnUrls : []);

      // Baseline info shape differs; status.baseline may be 'high' | 'low' | false.
      const baselineRaw = f?.status?.baseline ?? f?.baseline;
      let supported = false;
      let year: number | undefined = undefined;
      if (typeof baselineRaw === 'object') {
        supported = !!baselineRaw?.status || baselineRaw?.supported === true;
        year = baselineRaw?.year ?? baselineRaw?.since?.year;
      } else if (baselineRaw === 'high' || baselineRaw === 'low') {
        // Both 'high' and 'low' mean the feature IS in Baseline (different breadth tiers).
        supported = true;
        // Derive year from date string if available (baseline_high_date / baseline_low_date)
        const dateStr: string | undefined = f?.status?.baseline_high_date || f?.status?.baseline_low_date;
        if (dateStr && /^(\d{4})-/.test(dateStr)) {
          year = parseInt(dateStr.slice(0,4), 10);
        }
      }

      const normalized: NormalizedFeature = {
        id: f.id || f.name || aliases[0] || 'unknown-id',
        title: f.name || f.title || f.id || 'Unknown Feature',
        kinds: kinds as any,
        baseline: { supported, year },
        mdnUrls,
        aliases,
        raw: f
      };
      allById.set(normalized.id, normalized);

      const index = (map: Map<string, NormalizedFeature>, keys: string[]) => {
        for (const k of keys) {
          const lower = k.toLowerCase();
            if (!map.has(lower)) map.set(lower, normalized);
        }
      };

      if (kinds.includes('css-property')) {
        index(cssProps, [normalized.id, ...aliases]);
      } else if (kinds.includes('css-at-rule')) {
        index(atRules, [normalized.id, ...aliases]);
      } else if (kinds.includes('html-element')) {
        index(htmlElements, [normalized.id, ...aliases]);
      } else if (kinds.includes('html-attr')) {
        index(htmlAttrs, [normalized.id, ...aliases]);
      } else if (kinds.includes('api') || kinds.includes('js-api')) {
        index(jsApis, [normalized.id, ...aliases]);
      }
      // js-member mapping can be added later when dataset shape clarified.
    }

    _resetCaches();
    cached = {
      cssProps, atRules, htmlElements, htmlAttrs, jsApis, jsMembers,
      allById,
      version,
      loadedAt: new Date()
    };
    return cached;
  } catch (err) {
    // Fallback to mock minimal dataset.
    const mock: NormalizedFeature = {
      id: 'css-subgrid',
      title: 'CSS Subgrid',
      kinds: ['css-property'],
      baseline: { supported: false, year: 2025 },
      mdnUrls: ['https://developer.mozilla.org/docs/Web/CSS/CSS_Grid_Layout/Subgrid'],
      aliases: ['subgrid']
    };
    _resetCaches();
    cached = {
      cssProps: new Map([[ 'subgrid', mock ]]),
      atRules: new Map(),
      htmlElements: new Map(),
      htmlAttrs: new Map(),
      jsApis: new Map(),
      jsMembers: new Map(),
      allById: new Map([[mock.id, mock]]),
      version: 'mock-fallback',
      loadedAt: new Date()
    };
    return cached;
  }
}

export function resolveFeature(kind: string, name: string): NormalizedFeature | undefined {
  if (!cached) return;
  const key = name.toLowerCase();
  // Check caches first
  const posIdx = positiveCache.findIndex(e => e.kind === kind && e.key === key);
  if (posIdx >= 0) { touch(positiveCache, posIdx); return positiveCache[0].value; }
  const negIdx = negativeCache.findIndex(e => e.kind === kind && e.key === key);
  if (negIdx >= 0) { touch(negativeCache, negIdx); return undefined; }
  let result: NormalizedFeature | undefined;
  switch (kind) {
    case 'css-property': result = cached.cssProps.get(key); break;
    case 'css-at-rule': result = cached.atRules.get(key); break;
    case 'html-element': result = cached.htmlElements.get(key); break;
    case 'html-attr': result = cached.htmlAttrs.get(key); break;
    case 'js-api': result = cached.jsApis.get(key); break;
    default: result = undefined; break;
  }
  recordHit(kind, key, result);
  return result;
}

export function getDatasetVersion(): string | undefined {
  return cached?.version;
}

export function getDatasetLoadedAt(): Date | undefined {
  return cached?.loadedAt;
}

// Expose database for internal validation/reporting (not part of public API surface for consumers).
export function _getBaselineDatabaseInternal(): BaselineDatabase | null {
  return cached;
}

// Test-only injection (used by mocha tests). Not documented for end users.
export function _injectTestDataset(features: NormalizedFeature[], version = 'test') {
  _resetCaches();
  const cssProps = new Map<string, NormalizedFeature>();
  const atRules = new Map<string, NormalizedFeature>();
  const htmlElements = new Map<string, NormalizedFeature>();
  const htmlAttrs = new Map<string, NormalizedFeature>();
  const jsApis = new Map<string, NormalizedFeature>();
  const jsMembers = new Map<string, NormalizedFeature>();
  const allById = new Map<string, NormalizedFeature>();
  const index = (map: Map<string, NormalizedFeature>, key: string, f: NormalizedFeature) => {
    const lower = key.toLowerCase();
    if (!map.has(lower)) map.set(lower, f);
  };
  for (const f of features) {
    allById.set(f.id, f);
    for (const k of f.kinds) {
      if (k === 'css-property') index(cssProps, f.id, f);
      else if (k === 'css-at-rule') index(atRules, f.id, f);
      else if (k === 'html-element') index(htmlElements, f.id, f);
      else if (k === 'html-attr') index(htmlAttrs, f.id, f);
      else if (k === 'js-api') index(jsApis, f.id, f);
      else if (k === 'js-member') index(jsMembers, f.id, f);
    }
    for (const a of f.aliases || []) {
      for (const k of f.kinds) {
        if (k === 'css-property') index(cssProps, a, f);
        else if (k === 'css-at-rule') index(atRules, a, f);
        else if (k === 'html-element') index(htmlElements, a, f);
        else if (k === 'html-attr') index(htmlAttrs, a, f);
        else if (k === 'js-api') index(jsApis, a, f);
        else if (k === 'js-member') index(jsMembers, a, f);
      }
    }
  }
  cached = {
    cssProps, atRules, htmlElements, htmlAttrs, jsApis, jsMembers,
    allById,
    version,
    loadedAt: new Date()
  };
}
