import {
  AlertCircle,
  Banknote,
  Coffee,
  Headphones,
  Keyboard,
  Lamp,
  MessageSquare,
  Package,
  RefreshCw,
  Search,
  Sparkles,
  Wind,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { BackendConnectionState, ProductItem } from '../types/api';
import { formatINR } from '../lib/format';

interface CatalogViewProps {
  products: ProductItem[];
  loading: boolean;
  error: string | null;
  backendState: BackendConnectionState;
  onRefresh: () => void;
  onAskAboutProduct: (product: ProductItem) => void;
}

function getCategoryIcon(product: ProductItem) {
  const haystack = `${product.title} ${product.category ?? ''} ${product.sku}`.toLowerCase();
  if (haystack.includes('mug') || haystack.includes('kettle') || haystack.includes('coffee') || haystack.includes('espresso')) {
    return Coffee;
  }
  if (haystack.includes('key') || haystack.includes('pad') || haystack.includes('board') || haystack.includes('mouse')) {
    return Keyboard;
  }
  if (haystack.includes('headphone') || haystack.includes('audio') || haystack.includes('earbud') || haystack.includes('speaker')) {
    return Headphones;
  }
  if (haystack.includes('lamp') || haystack.includes('light')) {
    return Lamp;
  }
  if (haystack.includes('purifier') || haystack.includes('fan') || haystack.includes('air')) {
    return Wind;
  }
  if (haystack.includes('serum') || haystack.includes('care')) {
    return Sparkles;
  }
  return Package;
}

function ProductVisual({ product }: { product: ProductItem }) {
  const [imgFailed, setImgFailed] = useState(false);
  const Icon = getCategoryIcon(product);

  if (product.image_url && !imgFailed) {
    return (
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-900">
        <img
          src={product.image_url}
          alt={product.title}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </div>
    );
  }

  return (
    <div className="relative flex aspect-[4/3] w-full flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-slate-800/80 via-slate-900 to-[#0B1120] px-4">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(59,130,246,0.12),transparent_62%)]"
      />
      <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-700/80 bg-slate-900/90 text-slate-200 transition-transform duration-200 group-hover:-translate-y-0.5">
        <Icon className="h-7 w-7 stroke-[1.6]" aria-hidden="true" />
      </div>
      <span className="relative mt-3 font-mono text-[11px] tracking-wider text-slate-400">
        {product.sku}
      </span>
    </div>
  );
}

export function CatalogView({
  products,
  loading,
  error,
  backendState,
  onRefresh,
  onAskAboutProduct,
}: CatalogViewProps) {
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'in_stock' | 'cod'>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((item) => {
      if (stockFilter === 'in_stock' && !item.in_stock) return false;
      if (stockFilter === 'cod' && item.cod_eligible !== true) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        (item.category?.toLowerCase().includes(q) ?? false) ||
        (item.description?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [products, search, stockFilter]);

  const inStockCount = useMemo(
    () => products.filter((p) => p.in_stock).length,
    [products]
  );

  return (
    <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header row */}
      <div className="flex flex-col gap-5 border-b border-slate-800/80 pb-6 md:flex-row md:items-end md:justify-between">
        <div className="max-w-2xl">
          <p className="text-xs font-medium tracking-wide text-blue-400">
            Storefront Catalog
          </p>
          <h1 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-slate-50 sm:text-3xl">
            Everyday gear, live inventory
          </h1>
          <p className="mt-2 text-sm text-slate-400 leading-relaxed">
            Real-time pricing, SKU availability, and Cash on Delivery eligibility fetched directly from your FastAPI catalog.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {products.length > 0 && (
            <span className="text-xs text-slate-400 tabular-nums whitespace-nowrap">
              {inStockCount} of {products.length} in stock
            </span>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-600 hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh Catalog</span>
          </button>
        </div>
      </div>

      {/* Toolbar */}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, SKU, or category…"
            className="w-full rounded-lg border border-slate-800 bg-slate-900/90 py-2 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1 self-start sm:self-auto">
          {(
            [
              { id: 'all', label: 'All Items' },
              { id: 'in_stock', label: 'In Stock' },
              { id: 'cod', label: 'COD Eligible' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStockFilter(opt.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                stockFilter === opt.id
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Loading skeleton */}
      {loading && products.length === 0 && (
        <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="overflow-hidden rounded-xl border border-slate-800/80 bg-[#0F172A] animate-pulse"
            >
              <div className="aspect-[4/3] w-full bg-slate-800/70" />
              <div className="space-y-3 p-4">
                <div className="h-4 w-20 rounded bg-slate-800" />
                <div className="h-5 w-3/4 rounded bg-slate-800" />
                <div className="h-6 w-24 rounded bg-slate-800" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error state */}
      {!loading && error && products.length === 0 && (
        <div className="mt-8 flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-[#0F172A] px-6 py-14 text-center">
          <AlertCircle className="h-8 w-8 text-rose-400" aria-hidden="true" />
          <h2 className="mt-3 font-display text-base font-semibold text-slate-100">
            Unable to load catalog
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-slate-400">
            {error}
          </p>
          <button
            type="button"
            onClick={onRefresh}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 transition-colors cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Empty state */}
      {!loading && !error && filtered.length === 0 && (
        <div className="mt-8 flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-[#0F172A] px-6 py-14 text-center">
          <Package className="h-8 w-8 text-slate-500" aria-hidden="true" />
          <h2 className="mt-3 font-display text-base font-semibold text-slate-100">
            {products.length === 0
              ? backendState === 'waking'
                ? 'Waiting for live backend to wake up'
                : 'No products returned yet'
              : 'No products match your filter'}
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-slate-400">
            {products.length === 0
              ? 'Once GET /store/catalog responds, your live product grid will appear here.'
              : 'Try clearing your search term or switching the stock filter.'}
          </p>
          {products.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setStockFilter('all');
              }}
              className="mt-4 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-100 hover:bg-slate-700 transition-colors cursor-pointer"
            >
              Reset Filters
            </button>
          ) : (
            <button
              type="button"
              onClick={onRefresh}
              className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-100 hover:bg-slate-700 transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Fetch Catalog</span>
            </button>
          )}
        </div>
      )}

      {/* 4-column responsive product grid */}
      {filtered.length > 0 && (
        <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {filtered.map((product) => {
            const lowStock = product.in_stock && product.stock !== null && product.stock > 0 && product.stock <= 5;
            return (
              <article
                key={`${product.sku}-${product.id}`}
                className="group flex flex-col overflow-hidden rounded-xl border border-slate-800/80 bg-[#0F172A] transition-transform duration-200 hover:-translate-y-0.5 hover:border-slate-700"
              >
                <ProductVisual product={product} />

                <div className="flex flex-1 flex-col p-4">
                  {/* SKU Pill & Stock Badge */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center rounded-md border border-slate-700/80 bg-slate-800/70 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-300 truncate max-w-[130px]">
                      {product.sku}
                    </span>

                    <span
                      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 tabular-nums ${
                        !product.in_stock
                          ? 'bg-rose-500/15 text-rose-300'
                          : lowStock
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {!product.in_stock
                        ? 'Out of stock'
                        : product.stock !== null
                          ? `${product.stock} in stock`
                          : 'In stock'}
                    </span>
                  </div>

                  {/* Product title */}
                  <h2 className="mt-3 font-display text-[15px] font-semibold leading-snug text-slate-100 line-clamp-2">
                    {product.title}
                  </h2>

                  {product.description && (
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-400 line-clamp-2">
                      {product.description}
                    </p>
                  )}

                  {/* Footer pinned to bottom for uniform price baselines */}
                  <div className="mt-auto pt-4">
                    <div className="flex items-baseline justify-between gap-2 border-t border-slate-800/80 pt-3">
                      <span className="font-mono text-lg font-semibold text-slate-50 tabular-nums">
                        {formatINR(product.price_inr)}
                      </span>

                      {product.cod_eligible !== null ? (
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap ${
                            product.cod_eligible ? 'text-emerald-300' : 'text-slate-400'
                          }`}
                        >
                          <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{product.cod_eligible ? 'COD Eligible' : 'Prepaid Only'}</span>
                        </span>
                      ) : product.category ? (
                        <span className="text-[11px] text-slate-400 truncate max-w-[110px]">
                          {product.category}
                        </span>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      onClick={() => onAskAboutProduct(product)}
                      className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-300 hover:border-blue-500/40 hover:bg-blue-500/10 hover:text-blue-200 transition-colors cursor-pointer"
                    >
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Ask Support</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
