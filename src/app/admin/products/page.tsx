"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AdminModal } from "@/components/admin/AdminModal";
import { PricingCalculatorDrawer } from "@/components/admin/PricingCalculatorDrawer";
import { ProductPricingHint, type VendorOffer } from "@/components/admin/ProductPricingHint";
import {
  adminBtnGhost,
  adminBtnPrimary,
  adminBtnSoft,
  adminEyebrow,
  adminInput,
  adminMuted,
  adminPanel,
  adminSelect,
  adminTextarea,
  adminTitle,
  money,
  statusTone,
} from "@/components/admin/ui";

type Variant = {
  id?: string;
  title: string;
  sku?: string | null;
  price: number;
  inventoryQty: number;
  image?: string | null;
  options?: Record<string, string> | null;
};

type Product = {
  id: string;
  title: string;
  slug: string;
  description?: string | null;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  price: number | string;
  wholesalePrice?: number | string | null;
  catalogKind?: "RETAIL" | "CLINICAL";
  vendorId?: string | null;
  vendor?: { id: string; name: string } | null;
  category?: string | null;
  subcategory?: string | null;
  form?: string | null;
  strength?: string | null;
  isPrescription?: boolean;
  inventoryQty?: number | null;
  featuredImage?: string | null;
  galleryImages?: string[];
  hasVariants?: boolean;
  sku?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  variants?: Variant[];
  vendorOffers?: VendorOffer[];
  bestVendor?: VendorOffer | null;
  suggestedPrice?: number | null;
  landedCost?: number | null;
  profitPerUnit?: number | null;
};

type ShippingDefaults = { flatRate: number; freeThreshold: number; alwaysFree: boolean };
type PricingDefaults = { marginPercent: number; extraDollars: number; includeStoreShipping: boolean };

const productStatuses = ["DRAFT", "ACTIVE", "ARCHIVED"] as const;

const emptyVariant = (): Variant => ({
  title: "",
  sku: "",
  price: 0,
  inventoryQty: 0,
  image: "",
  options: { Size: "", Color: "" },
});

export default function AdminProductsPage() {
  const [allProducts, setProducts] = useState<Product[]>([]);
  const [view, setView] = useState<"CATALOG" | "UNUSABLE">("CATALOG");
  const [status, setStatus] = useState("");
  const [catalogFilter, setCatalogFilter] = useState<"ALL" | "RETAIL" | "CLINICAL">("ALL");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [vendors, setVendors] = useState<Array<{ id: string; name: string }>>([]);
  const [shipping, setShipping] = useState<ShippingDefaults | null>(null);
  const [pricing, setPricing] = useState<PricingDefaults | null>(null);
  const [calcProductId, setCalcProductId] = useState<string | null>(null);
  const [eventideSyncing, setEventideSyncing] = useState(false);
  const [prescribeUsaSyncing, setPrescribeUsaSyncing] = useState(false);
  const [vendorFilter, setVendorFilter] = useState<"ALL" | "EVENTIDE" | "PRESCRIBEUSA">("ALL");
  const [draft, setDraft] = useState({
    title: "",
    slug: "",
    description: "",
    price: "",
    wholesalePrice: "",
    vendorId: "",
    status: "ACTIVE",
    category: "General",
    isPrescription: false,
    featuredImage: "/images/beauty.avif",
    galleryImages: "",
    inventoryQty: "0",
    sku: "",
    hasVariants: false,
    seoTitle: "",
    seoDescription: "",
    variants: [emptyVariant()] as Variant[],
  });

  async function loadProducts() {
    const [response, vendorsRes, pricingRes, shippingRes] = await Promise.all([
      fetch("/api/admin/commerce/products"),
      fetch("/api/admin/vendors"),
      fetch("/api/admin/commerce/pricing"),
      fetch("/api/admin/commerce/shipping"),
    ]);
    if (response.ok) {
      const payload = (await response.json()) as { products: Product[] };
      setProducts(payload.products);
    }
    if (vendorsRes.ok) {
      const payload = (await vendorsRes.json()) as { vendors: Array<{ id: string; name: string }> };
      setVendors(payload.vendors ?? []);
    }
    if (pricingRes.ok) {
      const payload = (await pricingRes.json()) as { pricing?: PricingDefaults };
      setPricing(payload.pricing ?? null);
    }
    if (shippingRes.ok) {
      const payload = (await shippingRes.json()) as { config?: ShippingDefaults };
      setShipping(payload.config ?? null);
    }
  }

  useEffect(() => {
    void loadProducts();
  }, []);

  function openCreate() {
    setEditing(null);
    setDraft({
      title: "",
      slug: "",
      description: "",
      price: "",
      wholesalePrice: "",
      vendorId: "",
      status: "ACTIVE",
      category: "General",
      isPrescription: false,
      featuredImage: "/images/beauty.avif",
      galleryImages: "",
      inventoryQty: "0",
      sku: "",
      hasVariants: false,
      seoTitle: "",
      seoDescription: "",
      variants: [emptyVariant()],
    });
    setEditorOpen(true);
  }

  function openEdit(product: Product) {
    setEditing(product);
    setDraft({
      title: product.title,
      slug: product.slug,
      description: product.description ?? "",
      price: String(product.price),
      wholesalePrice: product.wholesalePrice != null ? String(product.wholesalePrice) : "",
      vendorId: product.vendorId ?? "",
      status: product.status,
      category: product.category ?? "General",
      isPrescription: Boolean(product.isPrescription),
      featuredImage: product.featuredImage ?? "",
      galleryImages: (product.galleryImages ?? []).join("\n"),
      inventoryQty: String(product.inventoryQty ?? 0),
      sku: product.sku ?? "",
      hasVariants: Boolean(product.hasVariants),
      seoTitle: product.seoTitle ?? "",
      seoDescription: product.seoDescription ?? "",
      variants: product.variants?.length
        ? product.variants.map((v) => ({
            id: v.id,
            title: v.title,
            sku: v.sku ?? "",
            price: Number(v.price),
            inventoryQty: v.inventoryQty,
            image: v.image ?? "",
            options: (v.options as Record<string, string>) ?? { Size: "", Color: "" },
          }))
        : [emptyVariant()],
    });
    setEditorOpen(true);
  }

  async function saveProduct() {
    setStatus("");
    const body = {
      title: draft.title,
      slug: draft.slug,
      description: draft.description,
      price: Number(draft.price || 0),
      wholesalePrice: draft.wholesalePrice === "" ? null : Number(draft.wholesalePrice),
      vendorId: draft.vendorId || null,
      status: draft.status,
      category: draft.category,
      isPrescription: draft.isPrescription,
      featuredImage: draft.featuredImage,
      galleryImages: draft.galleryImages,
      inventoryQty: Number(draft.inventoryQty || 0),
      sku: draft.sku,
      hasVariants: draft.hasVariants,
      seoTitle: draft.seoTitle,
      seoDescription: draft.seoDescription,
      variants: draft.hasVariants
        ? draft.variants
            .filter((v) => v.title.trim())
            .map((v) => ({
              id: v.id,
              title: v.title,
              sku: v.sku || null,
              price: Number(v.price || 0),
              inventoryQty: Number(v.inventoryQty || 0),
              image: v.image || null,
              options: v.options,
            }))
        : [],
    };

    const response = await fetch(editing ? `/api/admin/commerce/products/${editing.id}` : "/api/admin/commerce/products", {
      method: editing ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    setStatus(
      response.ok
        ? editing
          ? "Product updated."
          : "Product created."
        : payload.error || "Could not save product.",
    );
    if (response.ok) {
      setEditorOpen(false);
      await loadProducts();
    }
  }

  async function deleteProduct(id: string) {
    if (!window.confirm("Delete this product?")) return;
    const response = await fetch(`/api/admin/commerce/products/${id}`, { method: "DELETE" });
    setStatus(response.ok ? "Product deleted." : "Failed to delete product.");
    if (response.ok) await loadProducts();
  }

  async function syncEventideCatalog() {
    if (
      !window.confirm(
        "Pull the live Eventide/VitaRelay formulary into KIAN clinical products? Existing Eventide items will be updated; new ones will be added under Eventide · categories.",
      )
    ) {
      return;
    }
    setEventideSyncing(true);
    setStatus("Syncing Eventide catalog…");
    try {
      const response = await fetch("/api/admin/eventide/sync-catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendor: "eventide" }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        created?: number;
        updated?: number;
        totalRemote?: number;
        priced?: number;
      };
      if (!response.ok || !data.ok) {
        setStatus(data.error || "Eventide catalog sync failed. Check VITARELAY_API_KEY / EVENTIDE_API_KEY.");
        return;
      }
      setStatus(
        `Eventide sync complete · ${data.totalRemote ?? 0} remote · ${data.created ?? 0} new · ${data.updated ?? 0} updated · ${data.priced ?? 0} with prices.`,
      );
      await loadProducts();
    } finally {
      setEventideSyncing(false);
    }
  }

  async function syncPrescribeUsa() {
    if (!window.confirm("Sync PrescribeUSA pens into KIAN under PrescribeUSA categories?")) return;
    setPrescribeUsaSyncing(true);
    setStatus("Syncing PrescribeUSA catalog…");
    try {
      const response = await fetch("/api/admin/eventide/sync-catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendor: "prescribeusa" }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        created?: number;
        updated?: number;
        totalRemote?: number;
      };
      if (!response.ok || !data.ok) {
        setStatus(data.error || "PrescribeUSA sync failed.");
        return;
      }
      setStatus(
        `PrescribeUSA sync complete · ${data.totalRemote ?? 0} pens · ${data.created ?? 0} new · ${data.updated ?? 0} updated.`,
      );
      await loadProducts();
    } finally {
      setPrescribeUsaSyncing(false);
    }
  }

  // "Unusable" = archived (e.g. no vendor cost). Kept fully separate from the working catalog.
  const unusableProducts = useMemo(() => allProducts.filter((p) => p.status === "ARCHIVED"), [allProducts]);
  const products = useMemo(
    () => (view === "UNUSABLE" ? unusableProducts : allProducts.filter((p) => p.status !== "ARCHIVED")),
    [allProducts, unusableProducts, view],
  );
  const activeCount = useMemo(() => products.filter((p) => p.status === "ACTIVE").length, [products]);
  const clinicalCount = useMemo(
    () => products.filter((p) => p.catalogKind === "CLINICAL").length,
    [products],
  );
  const unpricedClinical = useMemo(
    () => products.filter((p) => p.catalogKind === "CLINICAL" && Number(p.price) <= 0).length,
    [products],
  );
  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (catalogFilter !== "ALL" && (p.catalogKind || "RETAIL") !== catalogFilter) continue;
      if (p.category) set.add(p.category);
    }
    return Array.from(set).sort();
  }, [products, catalogFilter]);

  const visible = useMemo(() => {
    return products.filter((p) => {
      const kind = p.catalogKind || "RETAIL";
      if (catalogFilter !== "ALL" && kind !== catalogFilter) return false;
      if (vendorFilter === "EVENTIDE" && !String(p.category || "").startsWith("Eventide")) return false;
      if (vendorFilter === "PRESCRIBEUSA" && !String(p.category || "").startsWith("PrescribeUSA")) return false;
      if (categoryFilter !== "All" && p.category !== categoryFilter) return false;
      if (!search.trim()) return true;
      const hay = `${p.title} ${p.slug} ${p.sku ?? ""} ${p.category ?? ""}`.toLowerCase();
      return hay.includes(search.trim().toLowerCase());
    });
  }, [products, catalogFilter, categoryFilter, vendorFilter, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className={adminEyebrow}>Catalog</p>
          <h1 className={adminTitle}>{view === "UNUSABLE" ? "Unusable products" : "Products"}</h1>
          <p className={adminMuted}>
            {view === "UNUSABLE"
              ? "Archived products (for example, no vendor cost or price). They are hidden from the shop, invoices, partners and providers. To bring one back, add its price and set status to Active."
              : "Retail shop products and clinical therapeutics. Set retail prices on clinical items before providers can send therapy proposals."}
          </p>
          <div className="mt-3 flex gap-2">
            {(
              [
                ["CATALOG", `Catalog (${allProducts.length - unusableProducts.length})`],
                ["UNUSABLE", `Unusable (${unusableProducts.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setView(key);
                  setCatalogFilter("ALL");
                  setVendorFilter("ALL");
                  setCategoryFilter("All");
                }}
                className={`rounded-full border px-3 py-1.5 text-xs uppercase tracking-[0.12em] ${
                  view === key
                    ? "border-[#1f1a15] bg-[#1f1a15] text-white"
                    : "border-[#d8cbb5] text-[#6f6251]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={adminBtnSoft}
            disabled={eventideSyncing || prescribeUsaSyncing}
            onClick={() => void syncEventideCatalog()}
          >
            {eventideSyncing ? "Syncing Eventide…" : "Sync Eventide catalog"}
          </button>
          <button
            type="button"
            className={adminBtnSoft}
            disabled={eventideSyncing || prescribeUsaSyncing}
            onClick={() => void syncPrescribeUsa()}
          >
            {prescribeUsaSyncing ? "Syncing PrescribeUSA…" : "Sync PrescribeUSA"}
          </button>
          <Link href="/shop" className={adminBtnGhost}>
            Preview shop
          </Link>
          <button type="button" className={adminBtnPrimary} onClick={openCreate}>
            Add product
          </button>
        </div>
      </div>

      {status ? <p className="text-sm text-[#1b6568]">{status}</p> : null}

      <div className="grid gap-3 sm:grid-cols-4">
        <div className={`${adminPanel} p-5`}>
          <p className="text-[10px] uppercase tracking-[0.18em] text-[#8f6f3e]">Products</p>
          <p className="mt-2 font-serif text-3xl">{products.length}</p>
        </div>
        <div className={`${adminPanel} p-5`}>
          <p className="text-[10px] uppercase tracking-[0.18em] text-[#8f6f3e]">Active</p>
          <p className="mt-2 font-serif text-3xl">{activeCount}</p>
        </div>
        <div className={`${adminPanel} p-5`}>
          <p className="text-[10px] uppercase tracking-[0.18em] text-[#8f6f3e]">Clinical</p>
          <p className="mt-2 font-serif text-3xl">{clinicalCount}</p>
        </div>
        <div className={`${adminPanel} p-5`}>
          <p className="text-[10px] uppercase tracking-[0.18em] text-[#8f6f3e]">Unpriced clinical</p>
          <p className="mt-2 font-serif text-3xl">{unpricedClinical}</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {(["ALL", "RETAIL", "CLINICAL"] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => {
              setCatalogFilter(kind);
              setCategoryFilter("All");
            }}
            className={`rounded-full border px-3 py-1.5 text-xs uppercase tracking-[0.12em] ${
              catalogFilter === kind
                ? "border-[#8f6f3e] bg-[#8f6f3e] text-white"
                : "border-[#d8cbb5] text-[#6f6251]"
            }`}
          >
            {kind === "ALL" ? "All" : kind === "RETAIL" ? "Retail shop" : "Clinical"}
          </button>
        ))}
        {(["ALL", "EVENTIDE", "PRESCRIBEUSA"] as const).map((vendor) => (
          <button
            key={vendor}
            type="button"
            onClick={() => {
              setVendorFilter(vendor);
              setCategoryFilter("All");
            }}
            className={`rounded-full border px-3 py-1.5 text-xs uppercase tracking-[0.12em] ${
              vendorFilter === vendor
                ? "border-[#5c6b4a] bg-[#5c6b4a] text-white"
                : "border-[#d8cbb5] text-[#6f6251]"
            }`}
          >
            {vendor === "ALL" ? "All vendors" : vendor === "EVENTIDE" ? "Eventide" : "PrescribeUSA"}
          </button>
        ))}
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search…"
          className={`${adminInput} min-w-[180px] flex-1`}
        />
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className={adminSelect}
        >
          <option value="All">All categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {visible.map((product) => (
          <article key={product.id} className={`${adminPanel} overflow-hidden`}>
            <div className="relative aspect-[4/3] bg-[#f5eee4]">
              {product.featuredImage ? (
                <Image src={product.featuredImage} alt={product.title} fill className="object-cover" unoptimized />
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-[#8f6f3e]">No image</div>
              )}
            </div>
            <div className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-serif text-xl text-[#1f1a15]">{product.title}</h2>
                  <p className="text-xs text-[#6f6251]">/{product.slug}</p>
                </div>
                <span className={`rounded-full px-2 py-1 text-[10px] uppercase tracking-[0.12em] ${statusTone(product.status)}`}>
                  {product.status}
                </span>
              </div>
              <p className="text-sm text-[#2b2218]">
                Retail {money(product.price)}
                {product.catalogKind === "CLINICAL" && product.wholesalePrice != null ? (
                  <span className="text-[#6f6251]"> · Best cost {money(product.wholesalePrice)}</span>
                ) : null}
                {product.catalogKind === "CLINICAL" && Number(product.price) <= 0 ? (
                  <span className="ml-2 text-[#7c2c2c]">Needs price</span>
                ) : null}
              </p>
              {product.catalogKind === "CLINICAL" ? (
                <ProductPricingHint
                  bestVendor={product.bestVendor}
                  landedCost={product.landedCost}
                  price={Number(product.price)}
                  suggestedPrice={product.suggestedPrice}
                  compact
                />
              ) : null}
              <div className="flex flex-wrap gap-2 text-[10px] uppercase tracking-[0.12em] text-[#8f6f3e]">
                <span className={adminBtnSoft}>{product.catalogKind === "CLINICAL" ? "Clinical" : "Retail"}</span>
                <span className={adminBtnSoft}>{product.category || "General"}</span>
                {product.isPrescription ? <span className={adminBtnSoft}>Rx</span> : null}
                {product.hasVariants ? <span className={adminBtnSoft}>Variable · {product.variants?.length ?? 0}</span> : null}
                {product.catalogKind === "CLINICAL" && (product.vendorOffers?.length ?? 0) > 0 ? (
                  <span className={adminBtnSoft}>{product.vendorOffers!.length} vendor quote{product.vendorOffers!.length === 1 ? "" : "s"}</span>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={adminBtnPrimary} onClick={() => openEdit(product)}>
                  {product.catalogKind === "CLINICAL" ? "Set price" : "Edit"}
                </button>
                {product.catalogKind === "CLINICAL" ? (
                  <button type="button" className={adminBtnGhost} onClick={() => setCalcProductId(product.id)}>
                    Vendor quotes
                  </button>
                ) : null}
                <button type="button" className={adminBtnGhost} onClick={() => void deleteProduct(product.id)}>
                  Delete
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
      {!visible.length ? <div className={`${adminPanel} p-8 text-sm text-[#6f6251]`}>No products in this filter.</div> : null}

      <AdminModal
        open={editorOpen}
        title={editing ? "Edit product" : "Add product"}
        eyebrow="Commerce"
        wide
        onClose={() => setEditorOpen(false)}
      >
        <div className="space-y-5">
          <div className="grid gap-3 md:grid-cols-2">
            <input className={adminInput} placeholder="Title" value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} />
            <input className={adminInput} placeholder="Slug" value={draft.slug} onChange={(e) => setDraft((d) => ({ ...d, slug: e.target.value }))} />
            <input
              className={adminInput}
              placeholder={editing?.catalogKind === "CLINICAL" ? "Retail price (required for therapy pay)" : "Price"}
              type="number"
              step="0.01"
              value={draft.price}
              onChange={(e) => setDraft((d) => ({ ...d, price: e.target.value }))}
            />
            <input
              className={adminInput}
              placeholder="Wholesale / vendor cost"
              type="number"
              step="0.01"
              value={draft.wholesalePrice}
              onChange={(e) => setDraft((d) => ({ ...d, wholesalePrice: e.target.value }))}
            />
            <select className={adminSelect} value={draft.vendorId} onChange={(e) => setDraft((d) => ({ ...d, vendorId: e.target.value }))}>
              <option value="">No vendor</option>
              {vendors.map((vendor) => (
                <option key={vendor.id} value={vendor.id}>
                  {vendor.name}
                </option>
              ))}
            </select>
            <select className={adminSelect} value={draft.status} onChange={(e) => setDraft((d) => ({ ...d, status: e.target.value }))}>
              {productStatuses.map((entry) => (
                <option key={entry} value={entry}>
                  {entry}
                </option>
              ))}
            </select>
            <input className={adminInput} placeholder="Category" value={draft.category} onChange={(e) => setDraft((d) => ({ ...d, category: e.target.value }))} />
            <label className="flex items-center gap-2 rounded-sm border border-[#efe6d8] px-3 text-sm text-[#4f4335]">
              <input
                type="checkbox"
                checked={Boolean(draft.isPrescription)}
                onChange={(e) => setDraft((d) => ({ ...d, isPrescription: e.target.checked }))}
              />
              Prescription product (no practitioner commission)
            </label>
            <input className={adminInput} placeholder="SKU" value={draft.sku} onChange={(e) => setDraft((d) => ({ ...d, sku: e.target.value }))} />
            <input className={adminInput} placeholder="Inventory" type="number" value={draft.inventoryQty} onChange={(e) => setDraft((d) => ({ ...d, inventoryQty: e.target.value }))} />
            <input className={adminInput} placeholder="Featured image URL or /images/..." value={draft.featuredImage} onChange={(e) => setDraft((d) => ({ ...d, featuredImage: e.target.value }))} />
          </div>

          {draft.featuredImage ? (
            <div className="relative h-40 overflow-hidden rounded-2xl border border-[#efe4d4] bg-[#f7f1e8]">
              <Image src={draft.featuredImage} alt="Preview" fill className="object-cover" unoptimized />
            </div>
          ) : null}

          <textarea
            className={adminTextarea}
            placeholder="Description"
            value={draft.description}
            onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
          />
          <textarea
            className={adminTextarea}
            placeholder="Gallery image URLs (one per line)"
            value={draft.galleryImages}
            onChange={(e) => setDraft((d) => ({ ...d, galleryImages: e.target.value }))}
          />

          <div className="grid gap-3 md:grid-cols-2">
            <input className={adminInput} placeholder="SEO title" value={draft.seoTitle} onChange={(e) => setDraft((d) => ({ ...d, seoTitle: e.target.value }))} />
            <input className={adminInput} placeholder="SEO description" value={draft.seoDescription} onChange={(e) => setDraft((d) => ({ ...d, seoDescription: e.target.value }))} />
          </div>

          <label className="flex items-center gap-3 rounded-2xl border border-[#efe4d4] bg-[#fffaf3] px-4 py-3 text-sm text-[#2b2218]">
            <input
              type="checkbox"
              checked={draft.hasVariants}
              onChange={(e) => setDraft((d) => ({ ...d, hasVariants: e.target.checked }))}
            />
            This is a variable product (size, color, etc.)
          </label>

          {draft.hasVariants ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-serif text-lg text-[#1f1a15]">Variations</h3>
                <button
                  type="button"
                  className={adminBtnGhost}
                  onClick={() => setDraft((d) => ({ ...d, variants: [...d.variants, emptyVariant()] }))}
                >
                  Add variation
                </button>
              </div>
              {draft.variants.map((variant, index) => (
                <div key={variant.id ?? index} className="grid gap-2 rounded-2xl border border-[#efe4d4] bg-white p-3 md:grid-cols-2">
                  <input
                    className={adminInput}
                    placeholder="Variation title (e.g. Medium / Gold)"
                    value={variant.title}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        variants: d.variants.map((row, i) => (i === index ? { ...row, title: e.target.value } : row)),
                      }))
                    }
                  />
                  <input
                    className={adminInput}
                    placeholder="SKU"
                    value={variant.sku ?? ""}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        variants: d.variants.map((row, i) => (i === index ? { ...row, sku: e.target.value } : row)),
                      }))
                    }
                  />
                  <input
                    className={adminInput}
                    type="number"
                    step="0.01"
                    placeholder="Price"
                    value={variant.price}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        variants: d.variants.map((row, i) => (i === index ? { ...row, price: Number(e.target.value) } : row)),
                      }))
                    }
                  />
                  <input
                    className={adminInput}
                    type="number"
                    placeholder="Stock"
                    value={variant.inventoryQty}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        variants: d.variants.map((row, i) =>
                          i === index ? { ...row, inventoryQty: Number(e.target.value) } : row,
                        ),
                      }))
                    }
                  />
                  <input
                    className={`${adminInput} md:col-span-2`}
                    placeholder="Variation image URL"
                    value={variant.image ?? ""}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        variants: d.variants.map((row, i) => (i === index ? { ...row, image: e.target.value } : row)),
                      }))
                    }
                  />
                  <input
                    className={adminInput}
                    placeholder="Size"
                    value={variant.options?.Size ?? ""}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        variants: d.variants.map((row, i) =>
                          i === index ? { ...row, options: { ...row.options, Size: e.target.value } } : row,
                        ),
                      }))
                    }
                  />
                  <input
                    className={adminInput}
                    placeholder="Color"
                    value={variant.options?.Color ?? ""}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        variants: d.variants.map((row, i) =>
                          i === index ? { ...row, options: { ...row.options, Color: e.target.value } } : row,
                        ),
                      }))
                    }
                  />
                  <button
                    type="button"
                    className={`${adminBtnGhost} md:col-span-2`}
                    onClick={() => setDraft((d) => ({ ...d, variants: d.variants.filter((_, i) => i !== index) }))}
                  >
                    Remove variation
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <button type="button" className={adminBtnPrimary} onClick={() => void saveProduct()}>
              {editing ? "Save changes" : "Create product"}
            </button>
            <button type="button" className={adminBtnGhost} onClick={() => setEditorOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      </AdminModal>

      <PricingCalculatorDrawer
        catalog={products.map((p) => ({
          id: p.id,
          title: p.title,
          wholesalePrice: p.wholesalePrice != null ? Number(p.wholesalePrice) : null,
          price: Number(p.price),
          vendorOffers: p.vendorOffers,
          bestVendor: p.bestVendor,
          suggestedPrice: p.suggestedPrice,
        }))}
        vendors={vendors}
        shipping={shipping}
        pricing={pricing}
        selectedProductId={calcProductId}
        onCloseSelect={() => setCalcProductId(null)}
        onChanged={() => void loadProducts()}
      />
    </div>
  );
}
