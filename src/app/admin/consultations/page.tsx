"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  intakeOpenHref,
  invoicePatientHref,
  therapyIntakeHref,
} from "@/lib/admin/patient-deep-links";
import {
  adminBtnGhost,
  adminBtnPrimary,
  adminEyebrow,
  adminMuted,
  adminPanel,
  adminSelect,
  adminStat,
  adminTitle,
  statusTone,
} from "@/components/admin/ui";

type ProviderOption = { id: string; displayName: string; partnerCode: string; status: string };

type Consultation = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  serviceIds: string[];
  serviceTitles: string[];
  preferredLocation: string | null;
  scheduledStart: string | null;
  status: string;
  guestTotal: number | string | null;
  memberTotal: number | string | null;
  notes: string | null;
  partnerId: string | null;
  createdAt: string;
  matchedIntakeId?: string | null;
  matchedUserId?: string | null;
  partner: {
    id: string;
    displayName: string;
    partnerCode: string;
    specialty: string | null;
    user: { email: string };
  } | null;
};

function money(value: number | string | null | undefined) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(value ?? 0));
}

export default function AdminConsultationsPage() {
  const searchParams = useSearchParams();
  const [bookings, setBookings] = useState<Consultation[]>([]);
  const [providers, setProviders] = useState<ProviderOption[]>([]);
  const [stats, setStats] = useState({
    total: 0,
    pending: 0,
    confirmed: 0,
    completed: 0,
    telemedicine: 0,
    unassigned: 0,
    completedMtd: 0,
  });
  const [providerId, setProviderId] = useState("");
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("all");
  const [focusId, setFocusId] = useState("");
  const [message, setMessage] = useState("");
  const [assigningId, setAssigningId] = useState<string | null>(null);
  const [hydratedFromUrl, setHydratedFromUrl] = useState(false);

  useEffect(() => {
    const nextKind = searchParams.get("kind");
    const nextId = searchParams.get("id") ?? "";
    if (nextKind === "telemedicine" || nextKind === "consultation" || nextKind === "all") {
      setKind(nextKind);
    }
    setFocusId(nextId);
    setHydratedFromUrl(true);
  }, [searchParams]);

  async function load() {
    const qs = new URLSearchParams();
    if (providerId) qs.set("providerId", providerId);
    if (status) qs.set("status", status);
    if (focusId) qs.set("id", focusId);
    else if (kind) qs.set("kind", kind);
    const res = await fetch(`/api/admin/consultations?${qs.toString()}`);
    if (!res.ok) {
      setMessage("Could not load consultations.");
      return;
    }
    const payload = (await res.json()) as {
      bookings: Consultation[];
      providers: ProviderOption[];
      stats: typeof stats;
    };
    setBookings(payload.bookings ?? []);
    setProviders(payload.providers ?? []);
    setStats(payload.stats);
  }

  useEffect(() => {
    if (!hydratedFromUrl) return;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload on filter changes only
  }, [providerId, status, kind, focusId, hydratedFromUrl]);

  async function assignProvider(bookingId: string, nextProviderId: string) {
    setMessage("");
    const res = await fetch(`/api/admin/bookings/${bookingId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ partnerId: nextProviderId || null }),
    });
    setMessage(res.ok ? "Practitioner assigned." : "Failed to assign practitioner.");
    setAssigningId(null);
    if (res.ok) await load();
  }

  async function setBookingStatus(bookingId: string, nextStatus: string) {
    const res = await fetch(`/api/admin/bookings/${bookingId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    setMessage(res.ok ? "Status updated." : "Failed to update status.");
    if (res.ok) await load();
  }

  async function deleteBooking(id: string, name: string) {
    if (!window.confirm(`Delete consultation for ${name}? This cannot be undone.`)) return;
    const res = await fetch(`/api/admin/bookings/${id}`, { method: "DELETE" });
    setMessage(res.ok ? "Consultation deleted." : "Failed to delete consultation.");
    if (res.ok) await load();
  }

  const title = useMemo(() => {
    if (focusId) return "Consultation detail";
    if (kind === "telemedicine") return "Telemedicine";
    if (kind === "consultation") return "Consultations";
    return "Consultations & telemedicine";
  }, [kind, focusId]);

  const match = (booking: Consultation) => ({
    matchedIntakeId: booking.matchedIntakeId ?? null,
    matchedUserId: booking.matchedUserId ?? null,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className={adminEyebrow}>Clinical operations</p>
          <h1 className={adminTitle}>{title}</h1>
          <p className={adminMuted}>
            All practitioner consultations and telemedicine visits. Assign practitioners, complete visits, and track who
            is owed visit pay. Prescription pathways are excluded from practitioner commission.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/bookings?book=1&service=telemedicine" className={adminBtnPrimary}>
            Book telemedicine
          </Link>
          <Link href="/admin/bookings?book=1&service=physician-visit" className={adminBtnGhost}>
            Physician visit
          </Link>
          <Link href="/admin/bookings?book=1&service=nutrition" className={adminBtnGhost}>
            Nutrition
          </Link>
        </div>
      </div>

      {message ? <p className="text-sm text-[#1b6568]">{message}</p> : null}
      {focusId ? (
        <div className="flex flex-wrap items-center gap-2 rounded-sm border border-[#d7b67666] bg-[#fffaf4] px-4 py-3 text-sm text-[#4f4335]">
          Showing consultation <span className="font-medium text-[#8f6f3e]">{focusId}</span>
          <button type="button" className={adminBtnGhost} onClick={() => setFocusId("")}>
            Clear focus
          </button>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className={adminStat}>
          <p className="text-[10px] uppercase tracking-[0.18em] text-[#8f6f3e]">Total</p>
          <p className="mt-2 font-serif text-3xl">{stats.total}</p>
        </div>
        <div className={adminStat}>
          <p className="text-[10px] uppercase tracking-[0.18em] text-[#8f6f3e]">Telemedicine</p>
          <p className="mt-2 font-serif text-3xl">{stats.telemedicine}</p>
        </div>
        <div className={adminStat}>
          <p className="text-[10px] uppercase tracking-[0.18em] text-[#8f6f3e]">Completed MTD</p>
          <p className="mt-2 font-serif text-3xl">{stats.completedMtd}</p>
        </div>
        <div className={adminStat}>
          <p className="text-[10px] uppercase tracking-[0.18em] text-[#8f6f3e]">Unassigned</p>
          <p className="mt-2 font-serif text-3xl">{stats.unassigned}</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <select
          className={adminSelect}
          value={kind}
          onChange={(e) => {
            setFocusId("");
            setKind(e.target.value);
          }}
        >
          <option value="all">All consults + provider visits</option>
          <option value="telemedicine">Telemedicine only</option>
          <option value="consultation">Consultations only</option>
        </select>
        <select className={adminSelect} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="PENDING">PENDING</option>
          <option value="CONFIRMED">CONFIRMED</option>
          <option value="COMPLETED">COMPLETED</option>
          <option value="CANCELED">CANCELED</option>
        </select>
        <select className={adminSelect} value={providerId} onChange={(e) => setProviderId(e.target.value)}>
          <option value="">All practitioners</option>
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.displayName} ({p.partnerCode})
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-3">
        {bookings.map((booking) => {
          const gross =
            Number(booking.memberTotal ?? 0) > 0 ? Number(booking.memberTotal) : Number(booking.guestTotal ?? 0);
          const patient = match(booking);
          return (
            <article
              key={booking.id}
              id={`consult-${booking.id}`}
              className={`${adminPanel} p-5 ${focusId === booking.id ? "ring-1 ring-[#8a682e66]" : ""}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] ${statusTone(booking.status)}`}>
                      {booking.status}
                    </span>
                    {booking.serviceIds.includes("telemedicine") ? (
                      <span className="rounded-full bg-[#eef6f3] px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-[#1b6568]">
                        Telemedicine
                      </span>
                    ) : null}
                  </div>
                  <h2 className="mt-2 font-serif text-2xl text-[#1f1a15]">{booking.fullName}</h2>
                  <p className="text-sm text-[#6f6251]">
                    {booking.email} · {booking.phone}
                  </p>
                  <p className="mt-2 text-sm text-[#4f4335]">{booking.serviceTitles.join(", ")}</p>
                  <p className="mt-1 text-sm text-[#6f6251]">
                    {booking.scheduledStart
                      ? new Date(booking.scheduledStart).toLocaleString()
                      : "Unscheduled"}{" "}
                    · {booking.preferredLocation || "Location TBD"}
                    {gross > 0 ? ` · ${money(gross)}` : ""}
                  </p>
                  <p className="mt-2 text-sm text-[#8f6f3e]">
                    Practitioner:{" "}
                    {booking.partner
                      ? `${booking.partner.displayName} (${booking.partner.partnerCode})`
                      : "Unassigned"}
                  </p>
                  {!patient.matchedIntakeId ? (
                    <p className="mt-2 text-xs text-[#6f6251]">
                      No intake matched — Therapy opens prescriptions search for this email.
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={adminBtnGhost} onClick={() => setAssigningId(booking.id)}>
                    Assign
                  </button>
                  <button
                    type="button"
                    className={adminBtnGhost}
                    disabled={booking.status === "COMPLETED" || booking.status === "CANCELED"}
                    onClick={() => void setBookingStatus(booking.id, "COMPLETED")}
                  >
                    Complete
                  </button>
                  <button
                    type="button"
                    className={adminBtnPrimary}
                    disabled={booking.status !== "PENDING"}
                    onClick={() => void setBookingStatus(booking.id, "CONFIRMED")}
                  >
                    Confirm
                  </button>
                  <Link href={invoicePatientHref(patient, booking.email)} className={adminBtnGhost}>
                    Invoice
                  </Link>
                  <Link href={therapyIntakeHref(patient, booking.email)} className={adminBtnGhost}>
                    Therapy / Rx
                  </Link>
                  <Link href={intakeOpenHref(patient, booking.email)} className={adminBtnGhost}>
                    Intake
                  </Link>
                  <button
                    type="button"
                    className="rounded-sm border border-[#d07b7b80] px-4 py-2 text-sm text-[#7c2c2c] hover:bg-[#fdeeee]"
                    onClick={() => void deleteBooking(booking.id, booking.fullName)}
                  >
                    Delete
                  </button>
                </div>
              </div>

              {assigningId === booking.id ? (
                <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-[#efe6d8] pt-4">
                  <select
                    className={adminSelect}
                    defaultValue={booking.partnerId ?? ""}
                    id={`assign-${booking.id}`}
                  >
                    <option value="">Unassigned</option>
                    {providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.displayName}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={adminBtnPrimary}
                    onClick={() => {
                      const el = document.getElementById(`assign-${booking.id}`) as HTMLSelectElement | null;
                      void assignProvider(booking.id, el?.value ?? "");
                    }}
                  >
                    Save assignment
                  </button>
                  <button type="button" className={adminBtnGhost} onClick={() => setAssigningId(null)}>
                    Cancel
                  </button>
                </div>
              ) : null}
            </article>
          );
        })}
        {!bookings.length ? (
          <p className={`${adminPanel} p-6 text-sm text-[#6f6251]`}>No consultations match these filters.</p>
        ) : null}
      </div>
    </div>
  );
}
