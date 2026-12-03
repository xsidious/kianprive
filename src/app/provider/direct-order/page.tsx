"use client";

import { useEffect, useMemo, useState } from "react";

type Product = {
  id: string;
  title: string;
  sku: string | null;
  category: string | null;
  form: string | null;
  strength: string | null;
  featuredImage: string | null;
  wholesalePrice: number;
  price: number;
  suggestedPrice: number;
  source: string | null;
};

type Line = { productId: string; quantity: number; unitPrice: number };

export default function ProviderDirectOrderPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState("");
  const [vendor, setVendor] = useState<"EVENTIDE" | "PRESCRIBEUSA">("EVENTIDE");
  const [lines, setLines] = useState<Line[]>([]);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [shipLine1, setShipLine1] = useState("");
  const [shipLine2, setShipLine2] = useState("");
  const [shipCity, setShipCity] = useState("");
  const [shipState, setShipState] = useState("");
  const [shipPostal, setShipPostal] = useState("");
  const [shippingTotal, setShippingTotal] = useState("35");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/provider/direct-order");
      const data = (await res.json()) as { products?: Product[]; error?: string };
      if (!res.ok) {
        setStatus(data.error || "Could not load catalog.");
        return;
      }
      setProducts(data.products || []);
    })();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const isPusa =
        p.source === "PRESCRIBEUSA" ||
        /^PrescribeUSA/i.test(String(p.category || "")) ||
        /^PUSA-/i.test(String(p.sku || ""));
      if (vendor === "PRESCRIBEUSA" ? !isPusa : isPusa) return false;
      if (!q) return true;
      return `${p.title} ${p.sku} ${p.category}`.toLowerCase().includes(q);
    });
  }, [products, search, vendor]);

  function setPharmacyVendor(next: "EVENTIDE" | "PRESCRIBEUSA") {
    setVendor(next);
    setLines([]);
  }

  function toggle(product: Product) {
    setLines((prev) => {
      if (prev.some((l) => l.productId === product.id)) {
        return prev.filter((l) => l.productId !== product.id);
      }
      return [...prev, { productId: product.id, quantity: 1, unitPrice: product.suggestedPrice || product.wholesalePrice || 0 }];
    });
  }

  async function placeOrder() {
    setSaving(true);
    setStatus("");
    const res = await fetch("/api/provider/direct-order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName,
        email,
        phone,
        notes,
        preferredVendor: vendor,
        shippingTotal: Number(shippingTotal) || 0,
        shippingAddress: {
          line1: shipLine1,
          line2: shipLine2 || null,
          city: shipCity,
          state: shipState,
          postal: shipPostal,
        },
        items: lines,
      }),
    });
    const data = (await res.json()) as {
      error?: string;
      order?: { orderNumber?: string };
      distribution?: { ok?: boolean; error?: string; eventideOrderId?: string; orderId?: string };
    };
    setSaving(false);
    if (!res.ok) {
      setStatus(data.error || "Order failed.");
      return;
    }
    const dist = data.distribution;
    setStatus(
      dist?.ok
        ? `Sent ${data.order?.orderNumber || ""}${dist.eventideOrderId ? ` · Eventide ${dist.eventideOrderId}` : dist.orderId ? ` · WT ${dist.orderId}` : ""}.`
        : `Order created but pharmacy forward failed: ${dist?.error || "unknown"}`,
    );
    setLines([]);
  }

  const selected = new Set(lines.map((l) => l.productId));
  const canSend =
    fullName.trim().length >= 2 &&
    email.includes("@") &&
    lines.length > 0 &&
    shipLine1.trim() &&
    shipCity.trim() &&
    shipState.trim() &&
    shipPostal.trim();

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div>
        <p className="text-[10px] uppercase tracking-[0.2em] text-[#8f6f3e]">Pharmacy desk</p>
        <h1 className="font-serif text-3xl text-[#1f1a15]">Direct order</h1>
        <p className="mt-2 max-w-2xl text-sm text-[#6f6251]">
          Place Eventide or PrescribeUSA lines without a full intake. Marked paid on KIAN and forwarded to Wellness Tech
          for pharmacy submission.
        </p>
      </div>

      {status ? <p className="rounded-lg border border-[#efe4d4] bg-[#fffaf3] px-4 py-3 text-sm text-[#1b6568]">{status}</p> : null}

      <section className="space-y-3 rounded-2xl border border-[#efe4d4] bg-white p-5">
        <p className="text-[10px] uppercase tracking-[0.16em] text-[#8f6f3e]">Patient</p>
        <div className="grid gap-3 md:grid-cols-3">
          <input className="rounded-lg border border-[#efe4d4] px-3 py-2" placeholder="Full name *" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          <input className="rounded-lg border border-[#efe4d4] px-3 py-2" placeholder="Email *" value={email} onChange={(e) => setEmail(e.target.value)} />
          <input className="rounded-lg border border-[#efe4d4] px-3 py-2" placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
        <textarea className="w-full rounded-lg border border-[#efe4d4] px-3 py-2" rows={2} placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </section>

      <section className="space-y-3 rounded-2xl border border-[#efe4d4] bg-white p-5">
        <p className="text-[10px] uppercase tracking-[0.16em] text-[#8f6f3e]">Ship-to</p>
        <div className="grid gap-3 md:grid-cols-2">
          <input className="rounded-lg border border-[#efe4d4] px-3 py-2" placeholder="Street *" value={shipLine1} onChange={(e) => setShipLine1(e.target.value)} />
          <input className="rounded-lg border border-[#efe4d4] px-3 py-2" placeholder="Apt / suite" value={shipLine2} onChange={(e) => setShipLine2(e.target.value)} />
          <input className="rounded-lg border border-[#efe4d4] px-3 py-2" placeholder="City *" value={shipCity} onChange={(e) => setShipCity(e.target.value)} />
          <input className="rounded-lg border border-[#efe4d4] px-3 py-2" placeholder="State *" value={shipState} onChange={(e) => setShipState(e.target.value)} />
          <input className="rounded-lg border border-[#efe4d4] px-3 py-2" placeholder="ZIP *" value={shipPostal} onChange={(e) => setShipPostal(e.target.value)} />
          <input className="rounded-lg border border-[#efe4d4] px-3 py-2" placeholder="Shipping $" value={shippingTotal} onChange={(e) => setShippingTotal(e.target.value)} />
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-[#efe4d4] bg-white p-5">
        <p className="text-[10px] uppercase tracking-[0.16em] text-[#8f6f3e]">Pharmacy vendor</p>
        <div className="flex flex-wrap gap-2">
          {(["EVENTIDE", "PRESCRIBEUSA"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setPharmacyVendor(v)}
              className={`rounded-full px-3 py-1.5 text-xs uppercase tracking-[0.14em] ${
                vendor === v ? "bg-[#1f1a15] text-white" : "border border-[#efe4d4] text-[#6f6251]"
              }`}
            >
              {v === "EVENTIDE" ? "Eventide / VitaRelay" : "PrescribeUSA"}
            </button>
          ))}
          <input
            className="min-w-[200px] flex-1 rounded-lg border border-[#efe4d4] px-3 py-2"
            placeholder="Search catalog…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <p className="text-sm text-[#6f6251]">
          Showing {vendor === "PRESCRIBEUSA" ? "PrescribeUSA" : "Eventide"} products only. Switching vendor clears the
          cart.
        </p>
        <div className="max-h-96 space-y-2 overflow-auto">
          {filtered.slice(0, 200).map((product) => {
            const on = selected.has(product.id);
            return (
              <button
                key={product.id}
                type="button"
                onClick={() => toggle(product)}
                className={`flex w-full items-start gap-3 rounded-xl border px-3 py-3 text-left ${
                  on ? "border-[#8a682e] bg-[#fff6e8]" : "border-[#efe4d4] bg-[#fffaf3]"
                }`}
              >
                {product.featuredImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={product.featuredImage} alt="" className="h-12 w-12 rounded object-cover" />
                ) : (
                  <div className="h-12 w-12 rounded bg-[#efe4d4]" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-[#1f1a15]">{product.title}</span>
                  <span className="block text-xs text-[#6f6251]">
                    {product.category} · {product.sku}
                  </span>
                  <span className="mt-0.5 block text-xs">
                    <span className="text-[#6f6251]">
                      Cost of goods {product.wholesalePrice > 0 ? `$${product.wholesalePrice.toFixed(2)}` : "not set"}
                    </span>
                    <span className="font-medium text-[#8f6f3e]"> · Suggested ${product.suggestedPrice.toFixed(2)}</span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {lines.length ? (
        <section className="space-y-3 rounded-2xl border border-[#efe4d4] bg-white p-5">
          <p className="text-[10px] uppercase tracking-[0.16em] text-[#8f6f3e]">Lines</p>
          {lines.map((line) => {
            const product = products.find((p) => p.id === line.productId);
            return (
              <div key={line.productId} className="flex flex-wrap items-center gap-3 text-sm">
                <span className="min-w-[200px] flex-1">
                  <span className="block font-medium">{product?.title}</span>
                  <span className="block text-xs text-[#6f6251]">
                    Cost of goods {product && product.wholesalePrice > 0 ? `$${product.wholesalePrice.toFixed(2)}` : "not set"}
                    {" · "}Suggested ${(product?.suggestedPrice ?? 0).toFixed(2)}
                  </span>
                </span>
                <label className="flex items-center gap-1">
                  Qty
                  <input
                    type="number"
                    min={1}
                    className="w-16 rounded border border-[#efe4d4] px-2 py-1"
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((row) =>
                          row.productId === line.productId
                            ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) }
                            : row,
                        ),
                      )
                    }
                  />
                </label>
                <label className="flex items-center gap-1">
                  $
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    className="w-24 rounded border border-[#efe4d4] px-2 py-1"
                    value={line.unitPrice}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((row) =>
                          row.productId === line.productId ? { ...row, unitPrice: Number(e.target.value || 0) } : row,
                        ),
                      )
                    }
                  />
                </label>
              </div>
            );
          })}
          <button
            type="button"
            disabled={saving || !canSend}
            onClick={() => void placeOrder()}
            className="rounded-full bg-[#1f1a15] px-5 py-3 text-xs uppercase tracking-[0.18em] text-white disabled:opacity-40"
          >
            {saving ? "Sending…" : "Place & send to pharmacy"}
          </button>
        </section>
      ) : null}
    </div>
  );
}
