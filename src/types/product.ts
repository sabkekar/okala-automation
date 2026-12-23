export type ProductSource = 'starter' | 'url' | 'csv' | 'raw' | 'sitemap' | 'okala-live' | 'manual';

export interface SupermarketProduct {
  id: string;
  sku: string;
  barcode: string;
  name: string;
  brand: string;
  weightOrVolume: string;
  category: string;
  regularPrice: number;
  salePrice?: number;
  stock: number;
  inStock: boolean;
  published?: boolean;
  shortDescription: string;
  description: string;
  imageUrl: string;
  source: ProductSource;
  sourceUrl?: string;
}

export type WorkspaceTab = 'catalog' | 'import' | 'guide';

export interface WooConnectionConfig {
  siteUrl: string;
  consumerKey: string;
  consumerSecret: string;
  wpUsername?: string;
  wpAppPassword?: string;
}
