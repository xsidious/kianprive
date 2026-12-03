"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { suggestedTherapyUnitPrice } from "@/lib/commerce/therapy-price";

export type ClinicalProduct = {
  id: string;
  title: string;
  category?: string | null;
  subcategory?: string | null;
  featuredImage?: string | null;
  form?: string | null;
  strength?: string | null;
  isPrescription?: boolean;
  description?: string | null;
  price?: number;
  wholesalePrice?: number;
  suggestedPrice?: number | null;
  landedCost?: number | null;
  bestVendor?: { vendorName: string; unitCost: number; shippingCost: number; landedCost: number } | null;
};

type TherapyLine = {
  product: ClinicalProduct;
  quantity: number;
  unitPrice: number;
};

type PriorProposal = {
  id: string;
  status?: string;
  items?: Array<{ title?: string; quantity?: number; unitPrice?: number }>;
  total?: number;
  order?: { orderNumber?: string; paymentStatus?: string } | null;
  billingLabel?: string;
  sentAt?: string | null;
  paidAt?: string | null;
};

type Props = {
  intakeSubmissionId: string;
  allowPricing?: boolean;
  /** Start in "new plan" mode (do not preload the open proposal). */
  startFresh?: boolean;
  onSaved?: () => void;
};

function productLanded(product: ClinicalProduct) {
  if (product.landedCost != null && product.landedCost > 0) return product.landedCost;
  return product.wholesalePrice != null && product.wholesalePrice > 0 ? product.wholesalePrice : 0;
}

/** Markup-only unit price — shipping is billed separately on the order (2× vendor cost). */
function suggestedProductUnitPrice(product: ClinicalProduct) {
  const cost = productLanded(product);
  if (cost > 0) return Math.round(Math.max(0, cost) * 2 * 100) / 100;
  // Catalog "suggested sell" can still help when wholesale/landed is missing.
  if (product.suggestedPrice != null && product.suggestedPrice > 0) return product.suggestedPrice;
  return product.price && product.price > 0 ? product.price : 0;
}

/** All-in reference (markup + shipping share) for comparison with products + shipping total. */
function suggestedAllInUnitPrice(
  product: ClinicalProduct,
  shippingTotal: number,
  lineCount: number,
  quantity: number,
) {
  const cost = productLanded(product);
  if (cost > 0) {
    return suggestedTherapyUnitPrice({
      cost,
      shippingTotal,
      productCount: Math.max(1, lineCount),
      quantity,
    });
  }
  return suggestedProductUnitPrice(product);
}

function TherapyOrderSummary({
  planTotal,
  shippingTotal,
  patientTotal,
  suggestedTotal,
}: {
  planTotal: number;
  shippingTotal: number;
  patientTotal: number;
  suggestedTotal: number;
}) {
  return (
    <div className="space-y-1 rounded-lg border border-[#b78d4b50] bg-[#fffaf3] p-3 text-sm">
      <div className="flex items-center justify-between text-[#6f6251]">
        <span>Products subtotal</span>
        <span>${planTotal.toFixed(2)}</span>
      </div>
      <div className="flex items-center justify-between text-[#6f6251]">
        <span>Shipping</span>
        <span>${shippingTotal.toFixed(2)}</span>
      </div>
      <div className="flex items-center justify-between border-t border-[#efe4d4] pt-2 font-serif text-xl text-[#1f1a15]">
        <span>Patient pays</span>
        <span>${patientTotal.toFixed(2)}</span>
      </div>
      {Math.abs(suggestedTotal - patientTotal) > 0.009 ? (
        <p className="pt-1 text-right text-xs text-[#8f6f3e]">
          Suggested all-in total ${suggestedTotal.toFixed(2)}
        </p>
      ) : null}
    </div>
  );
}

export function IntakeTherapyPicker({
  intakeSubmissionId,
  allowPricing = false,
  startFresh = false,
  onSaved,
}: Props) {
  const [products, setProducts] = useState<ClinicalProduct[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [category, setCategory] = useState("All");
  const [q, setQ] = useState("");
  const [therapy, setTherapy] = useState<TherapyLine[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pickQty, setPickQty] = useState(1);
  const [pickPrice, setPickPrice] = useState("");
  const [notes, setNotes] = useState("");
  const [billingInterval, setBillingInterval] = useState("ONE_TIME");
  const [customDays, setCustomDays] = useState("28");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [shipping, setShipping] = useState("35");
  const [priceTouched, setPriceTouched] = useState<Record<string, boolean>>({});
  const [forceNew, setForceNew] = useState(startFresh);
  const [priorProposals, setPriorProposals] = useState<PriorProposal[]>([]);
  const [currentStatus, setCurrentStatus] = useState<string | null>(null);
  const [canAssignAnother, setCanAssignAnother] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      const [catalogRes, proposalRes, shippingRes] = await Promise.all([
        fetch("/api/clinical/products"),
        fetch(`/api/intake/therapy?intakeSubmissionId=${intakeSubmissionId}`),
        allowPricing ? fetch("/api/admin/commerce/shipping") : Promise.resolve(null),
      ]);
      let catalog: ClinicalProduct[] = [];
      let catalogShipping: { flatRate?: number; alwaysFree?: boolean } | null = null;
      if (catalogRes.ok) {
        const data = (await catalogRes.json()) as {
          products: ClinicalProduct[];
          categories: string[];
          shipping?: { flatRate?: number; alwaysFree?: boolean };
        };
        catalog = data.products ?? [];
        setProducts(catalog);
        setCategories(data.categories ?? []);
        catalogShipping = data.shipping ?? null;
      }
      let persistedShipping = false;
      if (proposalRes.ok) {
        const data = (await proposalRes.json()) as {
          canAssignAnother?: boolean;
          proposals?: PriorProposal[];
          proposal?: {
            notes?: string | null;
            items?: Array<{ productId: string; quantity: number; unitPrice?: number; title?: string }>;
            status?: string;
            billingInterval?: string;
            intervalDays?: number;
            shippingTotal?: number;
            order?: { id?: string } | null;
          } | null;
        };
        setPriorProposals(data.proposals ?? []);
        setCanAssignAnother(Boolean(data.canAssignAnother));
        const openIsEditable =
          data.proposal?.status === "DRAFT" || data.proposal?.status === "SENT";
        const shouldPreload = !startFresh && !forceNew && openIsEditable && data.proposal;
        if (data.proposal?.status) setCurrentStatus(data.proposal.status);
        if (shouldPreload && data.proposal) {
          setNotes(data.proposal.notes ?? "");
          setBillingInterval(data.proposal.billingInterval ?? "ONE_TIME");
          if (data.proposal.intervalDays) setCustomDays(String(data.proposal.intervalDays));
          if (allowPricing && data.proposal.order?.id && data.proposal.shippingTotal != null) {
            setShipping(String(data.proposal.shippingTotal));
            persistedShipping = true;
          }
          const byId = new Map(catalog.map((p) => [p.id, p]));
          const lines: TherapyLine[] = [];
          const touched: Record<string, boolean> = {};
          for (const item of data.proposal.items ?? []) {
            const product = byId.get(item.productId);
            if (product) {
              lines.push({
                product,
                quantity: item.quantity,
                unitPrice: item.unitPrice ?? product.price ?? 0,
              });
              if (item.unitPrice != null) touched[item.productId] = true;
            }
          }
          setTherapy(lines);
          setPriceTouched(touched);
          setStatus(`Editing open proposal: ${data.proposal.status}`);
        } else if (data.proposal && (forceNew || startFresh)) {
          setStatus(
            `Creating a new therapy plan. Prior plan stays as ${data.proposal.status}.`,
          );
        } else if (data.proposal?.status === "PAID" || data.proposal?.status === "ACCEPTED") {
          setStatus(
            `Latest therapy is ${data.proposal.status}. Use “Assign another therapy” to create a new plan.`,
          );
        }
      }
      if (allowPricing && !persistedShipping) {
        // Admin endpoint when available; physicians fall back to the shipping rate the catalog returns.
        const shipData =
          shippingRes && shippingRes.ok
            ? ((await shippingRes.json()) as { config?: { flatRate?: number; alwaysFree?: boolean } }).config
            : catalogShipping;
        if (shipData?.alwaysFree) setShipping("0");
        else if (shipData?.flatRate != null) setShipping(String(shipData.flatRate));
      }
      setLoading(false);
    })();
    // forceNew intentionally omitted — assign-another clears cart locally without full reload
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intakeSubmissionId, allowPricing, startFresh, reloadToken]);

  function startAnotherTherapy() {
    setForceNew(true);
    setTherapy([]);
    setPriceTouched({});
    setNotes("");
    setBillingInterval("ONE_TIME");
    setCustomDays("28");
    setActiveId(null);
    setStatus("New therapy plan — prior proposals are kept. Save draft or send to patient.");
  }

  function cancelNewPlan() {
    setForceNew(false);
    setReloadToken((n) => n + 1);
  }

  const filtered = useMemo(() => {
    return products.filter((p) => {
      if (category !== "All" && p.category !== category) return false;
      if (!q.trim()) return true;
      const hay = `${p.title} ${p.subcategory ?? ""} ${p.form ?? ""} ${p.strength ?? ""} ${p.description ?? ""}`.toLowerCase();
      return hay.includes(q.trim().toLowerCase());
    });
  }, [products, category, q]);

  const therapyIds = useMemo(() => new Set(therapy.map((l) => l.product.id)), [therapy]);
  const activeProduct = activeId ? products.find((p) => p.id === activeId) ?? null : null;
  const shippingTotal = Math.max(0, Number(shipping) || 0);
  const planTotal = therapy.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const patientTotal = planTotal + shippingTotal;
  const suggestedTotal = therapy.reduce(
    (sum, line) =>
      sum +
      suggestedAllInUnitPrice(line.product, shippingTotal, therapy.length, line.quantity) * line.quantity,
    0,
  );

  useEffect(() => {
    if (!allowPricing || !therapy.length) return;
    setTherapy((prev) => {
      let changed = false;
      const next = prev.map((line) => {
        if (priceTouched[line.product.id]) return line;
        const suggested = suggestedProductUnitPrice(line.product);
        if (suggested == null || suggested === line.unitPrice) return line;
        changed = true;
        return { ...line, unitPrice: suggested };
      });
      return changed ? next : prev;
    });
  }, [allowPricing, shippingTotal, priceTouched, therapy.length]);

  function selectProduct(product: ClinicalProduct) {
    setActiveId(product.id);
    const existing = therapy.find((l) => l.product.id === product.id);
    setPickQty(existing?.quantity ?? 1);
    const suggested = suggestedProductUnitPrice(product);
    setPickPrice(
      existing
        ? String(existing.unitPrice || "")
        : suggested > 0
          ? String(suggested)
          : product.price && product.price > 0
            ? String(product.price)
            : "",
    );
    setStatus("");
  }

  function addToTherapy() {
    if (!activeProduct) return;
    const qty = Math.max(1, Math.min(50, pickQty));
    const suggested = suggestedProductUnitPrice(activeProduct);
    const typed = Number(pickPrice || 0);
    const price = allowPricing ? (Number.isFinite(typed) ? typed : suggested) : activeProduct.price ?? 0;
    if (allowPricing && Math.abs(price - suggested) > 0.009) {
      setPriceTouched((prev) => ({ ...prev, [activeProduct.id]: true }));
    } else {
      setPriceTouched((prev) => {
        const next = { ...prev };
        delete next[activeProduct.id];
        return next;
      });
    }
    setTherapy((prev) => {
      const idx = prev.findIndex((l) => l.product.id === activeProduct.id);
      const nextLine = { product: activeProduct, quantity: qty, unitPrice: Number.isFinite(price) ? price : 0 };
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = nextLine;
        return next;
      }
      return [...prev, nextLine];
    });
    setStatus(`Added ${activeProduct.title} × ${qty} to therapy.`);
  }

  function addAllPrescriptions() {
    const rx = filtered.filter((p) => p.isPrescription);
    if (!rx.length) {
      setStatus("No prescription products in this filter.");
      return;
    }
    setTherapy((prev) => {
      const byId = new Map(prev.map((line) => [line.product.id, line]));
      for (const product of rx) {
        if (byId.has(product.id)) continue;
        byId.set(product.id, { product, quantity: 1, unitPrice: 0 });
      }
      const merged = [...byId.values()];
      return merged.map((line) =>
        priceTouched[line.product.id]
          ? line
          : {
              ...line,
              unitPrice: suggestedProductUnitPrice(line.product),
            },
      );
    });
    setStatus(`Added ${rx.length} prescription product${rx.length === 1 ? "" : "s"} from this view.`);
  }

  function applySuggestedPrices() {
    setPriceTouched({});
    setTherapy((prev) =>
      prev.map((line) => ({
        ...line,
        unitPrice: suggestedProductUnitPrice(line.product),
      })),
    );
    setStatus("Applied suggested product prices (2× cost). Shipping is added separately.");
  }

  function updateTherapyQty(productId: string, quantity: number) {
    setTherapy((prev) => {
      if (quantity <= 0) return prev.filter((l) => l.product.id !== productId);
      return prev.map((l) => (l.product.id === productId ? { ...l, quantity } : l));
    });
  }

  function updateTherapyPrice(productId: string, unitPrice: number) {
    setPriceTouched((prev) => ({ ...prev, [productId]: true }));
    setTherapy((prev) =>
      prev.map((l) => (l.product.id === productId ? { ...l, unitPrice: Number.isFinite(unitPrice) ? unitPrice : 0 } : l)),
    );
  }

  function removeFromTherapy(productId: string) {
    setTherapy((prev) => prev.filter((l) => l.product.id !== productId));
    if (activeId === productId) setActiveId(null);
  }

  async function save(send: boolean) {
    setSaving(true);
    setStatus("");
    if (!therapy.length) {
      setStatus("Add at least one product to the therapy plan.");
      setSaving(false);
      return;
    }
    const items = therapy.map((l) => ({
      productId: l.product.id,
      quantity: l.quantity,
      unitPrice: allowPricing ? l.unitPrice : undefined,
    }));
    const res = await fetch("/api/intake/therapy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        intakeSubmissionId,
        notes,
        items,
        send,
        forceNew,
        billingInterval,
        intervalDays: billingInterval === "CUSTOM" ? Number(customDays) : undefined,
        shippingTotal: allowPricing ? shippingTotal : 0,
      }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setStatus(data.error || "Could not save therapy.");
      return;
    }
    if (allowPricing && data.proposal?.shippingTotal != null) {
      setShipping(String(data.proposal.shippingTotal));
    }
    if (data.proposal?.status) setCurrentStatus(data.proposal.status);
    setForceNew(false);
    const payUrl =
      data.proposal?.order?.paymentUrl ??
      (data.paymentUrl as string | undefined);
    const orderNumber = data.proposal?.order?.orderNumber as string | undefined;
    setStatus(
      send
        ? payUrl
          ? `Sent. Patient emailed.${orderNumber ? ` Order ${orderNumber} is awaiting payment.` : ""} Pay link: ${payUrl}`
          : "Therapy sent to patient."
        : "Draft saved (not in Orders yet — send when ready).",
    );
    onSaved?.();
  }

  return (
    <section className="space-y-4 rounded-2xl border border-[#efe4d4] bg-[#fffaf3] p-4 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-[0.16em] text-[#8f6f3e]">Therapy plan</p>
          <h3 className="mt-1 font-serif text-xl text-[#1f1a15]">
            {forceNew ? "Assign another therapy" : "Build & send therapy"}
          </h3>
          <p className="mt-1 text-sm text-[#6f6251]">
            {forceNew
              ? "Creates a separate plan and pay link. Earlier plans stay on this intake."
              : allowPricing
                ? "Add products, set prices, then Send. That emails the patient a pay link and creates the order (drafts stay off Orders)."
                : "Add products → Save draft anytime → Send therapy to patient. They get an email + pay link; paid orders show in Orders for shipping."}
          </p>
          {currentStatus ? (
            <p className="mt-2 text-xs uppercase tracking-[0.12em] text-[#8f6f3e]">
              Open / latest status: {currentStatus}
              {forceNew ? " · new plan mode" : ""}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(canAssignAnother || priorProposals.length > 0) && !forceNew ? (
            <button
              type="button"
              onClick={startAnotherTherapy}
              className="rounded-sm border border-[#b78d4b80] bg-white px-3 py-2 text-xs uppercase tracking-[0.12em] text-[#8f6f3e]"
            >
              Assign another therapy
            </button>
          ) : null}
          {forceNew ? (
            <button
              type="button"
              onClick={cancelNewPlan}
              className="rounded-sm border border-[#b78d4b35] bg-transparent px-3 py-2 text-xs uppercase tracking-[0.12em] text-[#6f6251]"
            >
              Cancel new plan
            </button>
          ) : null}
          <p className="rounded-full bg-white px-3 py-1 text-sm text-[#8f6f3e]">
            {therapy.length} in therapy
            {allowPricing && patientTotal > 0
              ? ` · $${patientTotal.toFixed(2)}${shippingTotal > 0 ? " incl. shipping" : ""}`
              : ""}
          </p>
        </div>
      </div>

      {priorProposals.length > 1 || (priorProposals.length === 1 && forceNew) ? (
        <div className="rounded-lg border border-[#efe4d4] bg-white/70 p-3">
          <p className="text-[10px] uppercase tracking-[0.14em] text-[#8f6f3e]">Prior therapy plans</p>
          <ul className="mt-2 space-y-2 text-sm text-[#4f4335]">
            {priorProposals.map((p) => (
              <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#efe4d4] pb-2 last:border-0 last:pb-0">
                <span>
                  <span className="uppercase tracking-[0.1em] text-[#8f6f3e]">{p.status}</span>
                  {p.order?.orderNumber ? ` · ${p.order.orderNumber}` : ""}
                  {p.order?.paymentStatus ? ` · ${p.order.paymentStatus}` : ""}
                  {p.billingLabel ? ` · ${p.billingLabel}` : ""}
                </span>
                <span className="text-[#6f6251]">
                  {(p.items ?? []).slice(0, 3).map((i) => i.title).filter(Boolean).join(", ") || "—"}
                  {(p.items?.length ?? 0) > 3 ? "…" : ""}
                  {typeof p.total === "number" && p.total > 0 ? ` · $${p.total.toFixed(2)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search products…"
          className="min-w-[200px] flex-1 rounded-sm border border-[#b78d4b35] bg-white px-3 py-2 text-sm"
        />
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-sm border border-[#b78d4b35] bg-white px-3 py-2 text-sm"
        >
          <option value="All">All categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {allowPricing ? (
          <button
            type="button"
            onClick={addAllPrescriptions}
            className="rounded-sm border border-[#b78d4b80] bg-white px-3 py-2 text-xs uppercase tracking-[0.12em] text-[#8f6f3e]"
          >
            Add all prescriptions
          </button>
        ) : null}
      </div>

      {loading ? (
        <p className="text-sm text-[#6f6251]">Loading catalog…</p>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(300px,0.9fr)]">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
              <p className="text-[10px] uppercase tracking-[0.14em] text-[#8f6f3e]">Catalog</p>
              {allowPricing ? (
                <p className="text-[11px] text-[#6f6251]">
                  Suggested patient price = <span className="text-[#8f6f3e]">2× vendor cost</span> (shipping separate)
                </p>
              ) : null}
            </div>
            <div className="max-h-[32rem] overflow-auto rounded-xl border border-[#efe4d4] bg-white">
              <ul className="divide-y divide-[#efe4d4]">
                {filtered.map((product) => {
                  const isActive = activeId === product.id;
                  const inTherapy = therapyIds.has(product.id);
                  const cost = productLanded(product);
                  const suggest = suggestedProductUnitPrice(product);
                  return (
                    <li key={product.id}>
                      <button
                        type="button"
                        onClick={() => selectProduct(product)}
                        className={`flex w-full items-center gap-3 px-3 py-3 text-left transition ${
                          isActive
                            ? "bg-[#fff6e8]"
                            : inTherapy
                              ? "bg-[#fffaf3]"
                              : "hover:bg-[#faf6f0]"
                        }`}
                      >
                        <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-[#f3ebe0]">
                          {product.featuredImage ? (
                            <Image src={product.featuredImage} alt="" fill className="object-cover" unoptimized />
                          ) : (
                            <div className="flex h-full items-center justify-center px-1 text-center text-[9px] leading-tight text-[#8f6f3e]">
                              No image
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[10px] uppercase tracking-[0.1em] text-[#8f6f3e]">
                            {product.category || "Clinical"}
                            {product.isPrescription ? " · Rx" : ""}
                            {inTherapy ? " · In plan" : ""}
                          </p>
                          <p className="mt-0.5 font-serif text-base leading-snug text-[#1f1a15]">{product.title}</p>
                          {product.strength || product.form ? (
                            <p className="mt-0.5 text-xs text-[#6f6251]">
                              {[product.form, product.strength].filter(Boolean).join(" · ")}
                            </p>
                          ) : null}
                        </div>
                        {allowPricing ? (
                          <div className="shrink-0 text-right text-xs">
                            {cost > 0 ? (
                              <>
                                <p className="text-[#6f6251]">
                                  {product.bestVendor?.vendorName
                                    ? `${product.bestVendor.vendorName.slice(0, 18)}${product.bestVendor.vendorName.length > 18 ? "…" : ""}`
                                    : "Cost of goods"}{" "}
                                  ${cost.toFixed(2)}
                                </p>
                                <p className="mt-0.5 font-medium text-[#8f6f3e]">Suggested ${suggest.toFixed(2)}</p>
                              </>
                            ) : suggest > 0 ? (
                              <p className="font-medium text-[#8f6f3e]">Price ${suggest.toFixed(2)}</p>
                            ) : (
                              <p className="text-[#8a4b3c]">Add vendor cost</p>
                            )}
                          </div>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {!filtered.length ? (
                <p className="py-6 text-center text-sm text-[#6f6251]">No products match these filters.</p>
              ) : null}
            </div>

            {activeProduct ? (
              <div className="mt-4 rounded-xl border border-[#b78d4b60] bg-white p-4">
                <p className="text-[10px] uppercase tracking-[0.14em] text-[#8f6f3e]">Selected product</p>
                <p className="mt-1 font-serif text-lg text-[#1f1a15]">{activeProduct.title}</p>
                <p className="mt-1 text-xs text-[#6f6251]">
                  {[activeProduct.category, activeProduct.form, activeProduct.strength].filter(Boolean).join(" · ")}
                </p>
                <div className="mt-4 flex flex-wrap items-end gap-3">
                  <label className="text-sm text-[#6f6251]">
                    Quantity
                    <div className="mt-1 flex items-center gap-1">
                      <button
                        type="button"
                        className="h-9 w-9 rounded-sm border border-[#d8cbb5] text-base"
                        onClick={() => setPickQty((n) => Math.max(1, n - 1))}
                      >
                        −
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={pickQty}
                        onChange={(e) => setPickQty(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                        className="h-9 w-14 rounded-sm border border-[#d8cbb5] text-center text-sm"
                      />
                      <button
                        type="button"
                        className="h-9 w-9 rounded-sm border border-[#d8cbb5] text-base"
                        onClick={() => setPickQty((n) => Math.min(50, n + 1))}
                      >
                        +
                      </button>
                    </div>
                  </label>
                  {allowPricing ? (
                    <label className="text-sm text-[#6f6251]">
                      Patient price ($)
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={pickPrice}
                        onChange={(e) => setPickPrice(e.target.value)}
                        placeholder="0.00"
                        className="mt-1 h-9 w-28 rounded-sm border border-[#d8cbb5] px-2 text-sm"
                      />
                    </label>
                  ) : null}
                  <button
                    type="button"
                    onClick={addToTherapy}
                    className="rounded-sm bg-[#b78d4b] px-4 py-2.5 text-sm text-white"
                  >
                    {therapyIds.has(activeProduct.id) ? "Update in therapy" : "Add to therapy"}
                  </button>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-sm text-[#6f6251]">Click a product card to select it.</p>
            )}
          </div>

          <aside className="flex flex-col rounded-xl border border-[#efe4d4] bg-white p-4">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#8f6f3e]">Therapy cart</p>
            <h4 className="mt-1 font-serif text-lg text-[#1f1a15]">Ready to send</h4>
            {allowPricing ? (
              <div className="mt-3 space-y-2 rounded-lg border border-[#efe4d4] bg-[#fffaf3] p-3">
                <label className="block text-sm text-[#6f6251]">
                  Shipping to patient ($)
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={shipping}
                    onChange={(e) => setShipping(e.target.value)}
                    className="mt-1 h-9 w-full rounded-sm border border-[#d8cbb5] bg-white px-2 text-sm"
                  />
                </label>
                <p className="text-xs text-[#6f6251]">
                  Product prices are markup-only. Add shipping here — the patient total below updates as you type.
                </p>
                <button
                  type="button"
                  className="w-full rounded-sm border border-[#b78d4b80] bg-white px-3 py-2 text-xs uppercase tracking-[0.12em] text-[#8f6f3e] disabled:opacity-50"
                  disabled={!therapy.length}
                  onClick={applySuggestedPrices}
                >
                  Apply suggested prices
                </button>
              </div>
            ) : null}
            {allowPricing && therapy.length ? (
              <div className="sticky top-2 z-10 mt-3">
                <TherapyOrderSummary
                  planTotal={planTotal}
                  shippingTotal={shippingTotal}
                  patientTotal={patientTotal}
                  suggestedTotal={suggestedTotal}
                />
              </div>
            ) : null}

            {therapy.length === 0 ? (
              <p className="mt-4 text-sm text-[#6f6251]">No products added yet.</p>
            ) : (
              <ul className="mt-4 max-h-72 space-y-3 overflow-auto">
                {therapy.map((line) => (
                  <li key={line.product.id} className="rounded-lg border border-[#efe4d4] p-3">
                    <div className="flex gap-3">
                      <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-[#f3ebe0]">
                        {line.product.featuredImage ? (
                          <Image
                            src={line.product.featuredImage}
                            alt=""
                            fill
                            className="object-cover"
                            unoptimized
                          />
                        ) : null}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-medium leading-snug text-[#1f1a15]">{line.product.title}</p>
                          {allowPricing ? (
                            <p className="shrink-0 text-sm font-medium text-[#1f1a15]">
                              ${(line.unitPrice * line.quantity).toFixed(2)}
                            </p>
                          ) : null}
                        </div>
                        {allowPricing ? (
                          <p className="text-[11px] text-[#6f6251]">
                            Cost of goods ${productLanded(line.product).toFixed(2)}
                            {line.product.bestVendor
                              ? ` (${line.product.bestVendor.vendorName})`
                              : ""}
                            {" · Suggested $"}
                            {suggestedProductUnitPrice(line.product).toFixed(2)}
                          </p>
                        ) : null}
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              className="h-7 w-7 rounded-sm border border-[#d8cbb5] text-xs"
                              onClick={() => updateTherapyQty(line.product.id, line.quantity - 1)}
                            >
                              −
                            </button>
                            <span className="w-6 text-center text-sm">{line.quantity}</span>
                            <button
                              type="button"
                              className="h-7 w-7 rounded-sm border border-[#d8cbb5] text-xs"
                              onClick={() => updateTherapyQty(line.product.id, line.quantity + 1)}
                            >
                              +
                            </button>
                          </div>
                          {allowPricing ? (
                            <label className="flex items-center gap-1 text-xs text-[#6f6251]">
                              $
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={line.unitPrice || ""}
                                onChange={(e) => updateTherapyPrice(line.product.id, Number(e.target.value))}
                                className="h-7 w-20 rounded-sm border border-[#d8cbb5] px-1.5 text-sm"
                              />
                            </label>
                          ) : null}
                          <button
                            type="button"
                            className="text-xs text-[#7c2c2c] underline"
                            onClick={() => removeFromTherapy(line.product.id)}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <label className="mt-4 block text-sm">
              <span className="mb-1 block text-[10px] uppercase tracking-[0.14em] text-[#8f6f3e]">
                Billing
              </span>
              <select
                value={billingInterval}
                onChange={(e) => setBillingInterval(e.target.value)}
                className="w-full rounded-sm border border-[#b78d4b35] bg-[#fffaf3] px-3 py-2 text-sm"
              >
                <option value="ONE_TIME">One-time (no refill)</option>
                <option value="WEEKLY">Every week</option>
                <option value="EVERY_2_WEEKS">Every 2 weeks</option>
                <option value="EVERY_4_WEEKS">Every 4 weeks</option>
                <option value="MONTHLY">Every month (30 days)</option>
                <option value="EVERY_6_WEEKS">Every 6 weeks</option>
                <option value="EVERY_8_WEEKS">Every 8 weeks</option>
                <option value="CUSTOM">Custom interval</option>
              </select>
            </label>
            {billingInterval === "CUSTOM" ? (
              <label className="mt-2 block text-sm">
                <span className="mb-1 block text-[10px] uppercase tracking-[0.14em] text-[#8f6f3e]">
                  Charge every (days)
                </span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={customDays}
                  onChange={(e) => setCustomDays(e.target.value)}
                  className="w-full rounded-sm border border-[#b78d4b35] bg-[#fffaf3] px-3 py-2 text-sm"
                />
              </label>
            ) : null}
            {billingInterval !== "ONE_TIME" ? (
              <p className="mt-2 text-xs text-[#6f6251]">
                First payment is collected now. Later refills charge the same card on this schedule.
              </p>
            ) : null}

            <label className="mt-4 block text-sm">
              <span className="mb-1 block text-[10px] uppercase tracking-[0.14em] text-[#8f6f3e]">Note to patient</span>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                className="w-full rounded-sm border border-[#b78d4b35] bg-[#fffaf3] px-3 py-2 text-sm"
                placeholder="Dosing guidance, timing, follow-up…"
              />
            </label>

            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                disabled={saving || !therapy.length}
                onClick={() => void save(false)}
                className="rounded-sm border border-[#b78d4b80] bg-white px-4 py-2.5 text-sm disabled:opacity-50"
              >
                Save draft
              </button>
              <button
                type="button"
                disabled={saving || !therapy.length}
                onClick={() => void save(true)}
                className="rounded-sm bg-[#b78d4b] px-4 py-2.5 text-sm text-white disabled:opacity-50"
              >
                {saving ? "Sending…" : "Send therapy + pay link"}
              </button>
              <p className="text-[11px] leading-relaxed text-[#6f6251]">
                Send emails the patient, creates the KP-THERAPY order, and posts the pay link in messages. After they
                pay, fulfill from Orders.
              </p>
            </div>
          </aside>
        </div>
      )}

      {status ? <p className="text-sm text-[#1b6568]">{status}</p> : null}
    </section>
  );
}
