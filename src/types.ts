export type FeatureKind =
  | 'css-property'
  | 'css-at-rule'
  | 'html-element'
  | 'html-attr'
  | 'js-api'
  | 'js-member';

export interface NormalizedFeature {
  id: string;
  title: string;
  kinds: FeatureKind[];
  baseline: {
    supported: boolean;
    year?: number;
    lowDate?: string;
    highDate?: string;
  };
  mdnUrls: string[];
  aliases: string[];
  raw?: any;
}

export interface BaselineDatabase {
  cssProps: Map<string, NormalizedFeature>;
  atRules: Map<string, NormalizedFeature>;
  htmlElements: Map<string, NormalizedFeature>;
  htmlAttrs: Map<string, NormalizedFeature>;
  jsApis: Map<string, NormalizedFeature>;
  jsMembers: Map<string, NormalizedFeature>;
  allById: Map<string, NormalizedFeature>;
  version: string;
  loadedAt: Date;
}
