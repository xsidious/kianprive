"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  adminBtnGhost,
  adminEyebrow,
  adminMuted,
  adminPanel,
  adminTitle,
} from "@/components/admin/ui";

type HealthCard = {
  configured: boolean;
  label: string;
  livemode?: boolean | null;
  schedulingEnabled?: boolean;
  practiceApi?: boolean;
  patientCheckout?: boolean;
};

type HealthPayload = {
  acuity: HealthCard;
  eventide: HealthCard;
  wellnessTech: HealthCard;
  stripe: HealthCard;
};

function tone(configured: boolean) {
  return configured
    ? "border-[#1b656833] bg-[#eef6f3] text-[#1b6568]"
    : "border-[#d07b7b55] bg-[#fdf2f2] text-[#7c2c2c]";
}

export default function AdminOperationsPage() {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void fetch("/api/admin/integrations/health")
      .then(async (res) => {
        if (!res.ok) throw new Error("health");
        setHealth((await res.json()) as HealthPayload);
      })
      .catch(() => setError("Could not load integration status."));
  }, []);

  const cards: { key: keyof HealthPayload; title: string; hint: string }[] = [
    { key: "acuity", title: "Acuity", hint: "Scheduling / slots" },
    { key: "eventide", title: "Eventide", hint: "Catalog + MoR checkout" },
    { key: "wellnessTech", title: "Wellness Tech", hint: "Pharmacy distribution" },
    { key: "stripe", title: "Stripe", hint: "Memberships / subscriptions" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <p className={adminEyebrow}>System</p>
        <h1 className={adminTitle}>Admin Operations</h1>
        <p className={adminMuted}>
          Integration health (read-only) and shortcuts into dedicated workflows. No secrets are shown here.
        </p>
      </div>

      {error ? <p className="text-sm text-[#7c2c2c]">{error}</p> : null}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => {
          const row = health?.[card.key];
          return (
            <div key={card.key} className={`${adminPanel} p-4`}>
              <p className="text-[10px] uppercase tracking-[0.16em] text-[#8f6f3e]">{card.title}</p>
              <p className="mt-1 text-xs text-[#6f6251]">{card.hint}</p>
              {row ? (
                <p className={`mt-3 rounded-sm border px-2 py-1 text-sm ${tone(row.configured)}`}>{row.label}</p>
              ) : (
                <p className="mt-3 text-sm text-[#6f6251]">Checking…</p>
              )}
            </div>
          );
        })}
      </section>

      <section className={`${adminPanel} p-5`}>
        <h2 className="text-xl text-[#1f1a15]">Workflows</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/admin/bookings?book=1" className={adminBtnGhost}>
            Book Now
          </Link>
          <Link href="/admin/consultations" className={adminBtnGhost}>
            Consultations
          </Link>
          <Link href="/admin/invoices" className={adminBtnGhost}>
            Create invoice / order
          </Link>
          <Link href="/admin/orders" className={adminBtnGhost}>
            Orders (fulfill / track)
          </Link>
          <Link href="/admin/prescriptions" className={adminBtnGhost}>
            Prescriptions / therapy
          </Link>
          <Link href="/admin/intake" className={adminBtnGhost}>
            Clinical intake
          </Link>
          <Link href="/admin/products" className={adminBtnGhost}>
            Products
          </Link>
          <Link href="/admin/partners/commissions" className={adminBtnGhost}>
            Commissions
          </Link>
          <Link href="/admin/partners/payouts" className={adminBtnGhost}>
            Payouts
          </Link>
          <Link href="/admin/communications" className={adminBtnGhost}>
            Communications
          </Link>
        </div>
      </section>
    </div>
  );
}
