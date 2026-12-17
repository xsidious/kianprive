"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  BOOKING_STATUS_LABELS,
  bookingStatusTone,
  formatBookingDateTime,
  formatMoney,
  parseAcuityAppointmentId,
  splitBookingNotes,
} from "@/lib/admin/booking-display";
import {
  intakeOpenHref,
  invoicePatientHref,
  therapyIntakeHref,
} from "@/lib/admin/patient-deep-links";
import { bookingIncludesLabWork } from "@/lib/bookings/lab-services";
import { bookingHasConsultation } from "@/lib/consultations";
import { AdminModal } from "@/components/admin/AdminModal";
import { adminBtnGhost, adminBtnPrimary, adminInput } from "@/components/admin/ui";
import { fromDatetimeLocal, toDatetimeLocal } from "@/components/partner/ui";
import { DEFAULT_TIMEZONE } from "@/lib/scheduling/config";

type Booking = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  serviceIds: string[];
  serviceTitles: string[];
  preferredDate: string;
  preferredLocation: string;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  timezone: string | null;
  notes: string | null;
  guestTotal: string;
  memberTotal: string;
  patientDateOfBirth?: string | null;
  labPrescriptionSentAt?: string | null;
  medicalReviewPaidAt?: string | null;
  medicalReviewTransId?: string | null;
  medicalReviewAmount?: string | null;
  status: "PENDING" | "CONFIRMED" | "COMPLETED" | "CANCELED";
  createdAt: string;
  matchedIntakeId?: string | null;
  matchedUserId?: string | null;
};

type ServiceOption = { id: string; title: string; durationMinutes: number };
type Slot = { id: string; label: string; start?: string };
type ProviderOption = { id: string; displayName: string };

const statuses = ["PENDING", "CONFIRMED", "COMPLETED", "CANCELED"] as const;
type Filter = "all" | "upcoming" | "past" | (typeof statuses)[number];

const LOCATION_OPTIONS = [
  { value: "In-Clinic", label: "At the clinic" },
  { value: "In-Home", label: "At home" },
  { value: "Virtual Consultation", label: "Video call" },
] as const;

const emptyForm = {
  fullName: "",
  email: "",
  phone: "",
  patientDateOfBirth: "",
  preferredLocation: "In-Clinic",
  serviceId: "",
  appointmentAt: "",
  slotId: "",
  partnerId: "",
  timezone: DEFAULT_TIMEZONE,
  notes: "",
  partnerNotes: "",
};

export default function AdminBookingsPage() {
  const searchParams = useSearchParams();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [filter, setFilter] = useState<Filter>("upcoming");
  const [statusMessage, setStatusMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [bookOpen, setBookOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState("");
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [providers, setProviders] = useState<ProviderOption[]>([]);
  const [form, setForm] = useState(emptyForm);

  useEffect(() => {
    const shouldOpen = searchParams.get("book") === "1";
    const serviceId = searchParams.get("service") ?? "";
    if (!shouldOpen && !serviceId) return;
    setForm((prev) => ({
      ...prev,
      ...(serviceId ? { serviceId } : {}),
    }));
    if (shouldOpen) setBookOpen(true);
  }, [searchParams]);

  async function loadBookings() {
    setLoading(true);
    const response = await fetch("/api/admin/bookings");
    if (!response.ok) {
      setStatusMessage("Could not load bookings. Check that you are signed in as an admin.");
      setLoading(false);
      return;
    }
    const payload = (await response.json()) as { bookings: Booking[] };
    setBookings(payload.bookings);
    setLoading(false);
  }

  useEffect(() => {
    void loadBookings();
  }, []);

  useEffect(() => {
    void fetch("/api/booking-services")
      .then(async (res) => {
        if (!res.ok) throw new Error("services");
        const data = (await res.json()) as { services?: ServiceOption[] };
        setServices(data.services ?? []);
      })
      .catch(() => {
        setServices([
          { id: "telemedicine", title: "Telemedicine", durationMinutes: 45 },
          { id: "physician-visit", title: "Physician visit", durationMinutes: 45 },
          { id: "nutrition", title: "Nutrition", durationMinutes: 45 },
          { id: "facial-aesthetics", title: "Facial aesthetics", durationMinutes: 60 },
          { id: "iv-therapy", title: "IV therapy", durationMinutes: 60 },
        ]);
      });

    void fetch("/api/admin/providers")
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as {
          providers?: Array<{ id: string; displayName?: string | null; user?: { name?: string | null } }>;
        };
        setProviders(
          (data.providers ?? []).map((p) => ({
            id: p.id,
            displayName: p.displayName || p.user?.name || "Provider",
          })),
        );
      })
      .catch(() => setProviders([]));
  }, []);

  useEffect(() => {
    if (!bookOpen || !form.serviceId) {
      setSlots([]);
      return;
    }
    void fetch(`/api/scheduling/slots?serviceId=${encodeURIComponent(form.serviceId)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("slots");
        const data = (await res.json()) as {
          slots?: Array<{ id: string; label?: string; startLabel?: string; start?: string }>;
        };
        setSlots(
          (data.slots ?? []).map((s) => ({
            id: s.id,
            label: s.label || s.startLabel || s.id,
            start: s.start || s.id,
          })),
        );
      })
      .catch(() => setSlots([]));
  }, [bookOpen, form.serviceId]);

  function openBookModal() {
    setFormError("");
    setForm(emptyForm);
    setSlots([]);
    setBookOpen(true);
  }

  function closeBookModal() {
    if (creating) return;
    setBookOpen(false);
    setFormError("");
  }

  function applySlot(slotId: string) {
    const slot = slots.find((s) => s.id === slotId);
    setForm((prev) => ({
      ...prev,
      slotId,
      appointmentAt: toDatetimeLocal(slot?.start || slotId),
    }));
  }

  async function createBooking() {
    setCreating(true);
    setFormError("");
    try {
      const scheduledSlotId = form.slotId || fromDatetimeLocal(form.appointmentAt);
      if (!scheduledSlotId) throw new Error("Pick a date and time for the appointment.");

      const response = await fetch("/api/admin/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: form.fullName,
          email: form.email,
          phone: form.phone,
          preferredLocation: form.preferredLocation || "In-Clinic",
          serviceIds: [form.serviceId],
          scheduledSlotId,
          timezone: form.timezone || DEFAULT_TIMEZONE,
          notes: form.notes || undefined,
          partnerNotes: form.partnerNotes || undefined,
          patientDateOfBirth: form.patientDateOfBirth || undefined,
          partnerId: form.partnerId || null,
        }),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) throw new Error(data?.error || "Could not create booking.");
      setStatusMessage("Booking created.");
      setBookOpen(false);
      setForm(emptyForm);
      await loadBookings();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Create failed.");
    } finally {
      setCreating(false);
    }
  }

  const canSubmit =
    Boolean(form.fullName.trim()) &&
    Boolean(form.email.trim()) &&
    Boolean(form.phone.trim()) &&
    Boolean(form.serviceId) &&
    Boolean(form.appointmentAt || form.slotId) &&
    !creating;

  const filtered = useMemo(() => {
    const now = Date.now();
    return bookings.filter((booking) => {
      const start = booking.scheduledStart
        ? new Date(booking.scheduledStart).getTime()
        : new Date(booking.preferredDate).getTime();
      if (filter === "all") return true;
      if (filter === "upcoming") return start >= now && booking.status !== "CANCELED";
      if (filter === "past") return start < now || booking.status === "COMPLETED";
      return booking.status === filter;
    });
  }, [bookings, filter]);

  const counts = useMemo(() => {
    const now = Date.now();
    return {
      all: bookings.length,
      upcoming: bookings.filter(
        (b) =>
          (b.scheduledStart ? new Date(b.scheduledStart).getTime() : new Date(b.preferredDate).getTime()) >=
            now && b.status !== "CANCELED",
      ).length,
      confirmed: bookings.filter((b) => b.status === "CONFIRMED").length,
      pending: bookings.filter((b) => b.status === "PENDING").length,
    };
  }, [bookings]);

  async function saveBooking(booking: Booking) {
    const response = await fetch(`/api/admin/bookings/${booking.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: booking.status,
        preferredLocation: booking.preferredLocation,
        notes: booking.notes,
      }),
    });
    setStatusMessage(response.ok ? "Booking updated." : "Failed to update booking.");
    if (response.ok) await loadBookings();
  }

  async function deleteBooking(id: string) {
    if (!window.confirm("Delete this booking record? This does not cancel the Acuity appointment.")) return;
    const response = await fetch(`/api/admin/bookings/${id}`, { method: "DELETE" });
    setStatusMessage(response.ok ? "Booking deleted." : "Failed to delete booking.");
    if (response.ok) await loadBookings();
  }

  async function sendLabPrescription(id: string) {
    const response = await fetch(`/api/admin/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "sendLabPrescription" }),
    });
    const data = (await response.json()) as { error?: string };
    setStatusMessage(
      response.ok ? "Lab requisition emailed to the lab partner." : data.error || "Could not send lab requisition.",
    );
    if (response.ok) await loadBookings();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl text-[#1f1a15]">Service Bookings</h1>
          <p className="mt-2 max-w-2xl text-[#6f6251]">
            Book visits for clients here, or manage appointments that came in from the online wizard. Acuity IDs appear
            when scheduling is connected.
          </p>
        </div>
        <button type="button" className={adminBtnPrimary} onClick={openBookModal}>
          Book Now
        </button>
      </div>

      <AdminModal
        open={bookOpen}
        title="Book Now"
        eyebrow="New appointment"
        description="Enter the patient details, pick date & time, and confirm the visit."
        wide
        onClose={closeBookModal}
        footer={
          <>
            <p className="text-xs text-[#6f6251]">Lab services still use the public booking flow.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={adminBtnGhost} disabled={creating} onClick={closeBookModal}>
                Cancel
              </button>
              <button type="button" className={adminBtnPrimary} disabled={!canSubmit} onClick={() => void createBooking()}>
                {creating ? "Booking…" : "Confirm booking"}
              </button>
            </div>
          </>
        }
      >
        <div className="space-y-6">
          <section className="space-y-3">
            <p className="text-[10px] uppercase tracking-[0.18em] text-[#8f6f3e]">Patient</p>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="text-sm text-[#4f4335]">
                Full name
                <input
                  className={`${adminInput} mt-1`}
                  value={form.fullName}
                  autoComplete="name"
                  onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))}
                />
              </label>
              <label className="text-sm text-[#4f4335]">
                Date of birth
                <input
                  type="date"
                  className={`${adminInput} mt-1`}
                  value={form.patientDateOfBirth}
                  onChange={(e) => setForm((p) => ({ ...p, patientDateOfBirth: e.target.value }))}
                />
              </label>
              <label className="text-sm text-[#4f4335]">
                Email
                <input
                  type="email"
                  className={`${adminInput} mt-1`}
                  value={form.email}
                  autoComplete="email"
                  onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                />
              </label>
              <label className="text-sm text-[#4f4335]">
                Phone
                <input
                  type="tel"
                  className={`${adminInput} mt-1`}
                  value={form.phone}
                  autoComplete="tel"
                  onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                />
              </label>
            </div>
          </section>

          <section className="space-y-3">
            <p className="text-[10px] uppercase tracking-[0.18em] text-[#8f6f3e]">Visit</p>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="text-sm text-[#4f4335]">
                Location
                <select
                  className={`${adminInput} mt-1`}
                  value={form.preferredLocation}
                  onChange={(e) => setForm((p) => ({ ...p, preferredLocation: e.target.value }))}
                >
                  {LOCATION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm text-[#4f4335]">
                Service
                <select
                  className={`${adminInput} mt-1`}
                  value={form.serviceId}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, serviceId: e.target.value, slotId: "", appointmentAt: p.appointmentAt }))
                  }
                >
                  <option value="">Select service</option>
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm text-[#4f4335]">
                Date &amp; time
                <input
                  type="datetime-local"
                  className={`${adminInput} mt-1`}
                  value={form.appointmentAt}
                  onChange={(e) => setForm((p) => ({ ...p, appointmentAt: e.target.value, slotId: "" }))}
                />
              </label>
              <label className="text-sm text-[#4f4335]">
                Or pick an open slot
                <select
                  className={`${adminInput} mt-1`}
                  value={form.slotId}
                  onChange={(e) => applySlot(e.target.value)}
                  disabled={!form.serviceId || !slots.length}
                >
                  <option value="">
                    {!form.serviceId ? "Select a service first" : slots.length ? "Choose a slot" : "No open slots"}
                  </option>
                  {slots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm text-[#4f4335]">
                Timezone
                <input
                  className={`${adminInput} mt-1`}
                  value={form.timezone}
                  onChange={(e) => setForm((p) => ({ ...p, timezone: e.target.value }))}
                />
              </label>
              <label className="text-sm text-[#4f4335]">
                Assign provider (optional)
                <select
                  className={`${adminInput} mt-1`}
                  value={form.partnerId}
                  onChange={(e) => setForm((p) => ({ ...p, partnerId: e.target.value }))}
                >
                  <option value="">Unassigned</option>
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.displayName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm text-[#4f4335] md:col-span-2">
                Notes for the visit
                <textarea
                  className={`${adminInput} mt-1`}
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                />
              </label>
              <label className="text-sm text-[#4f4335] md:col-span-2">
                Internal staff notes
                <textarea
                  className={`${adminInput} mt-1`}
                  rows={2}
                  value={form.partnerNotes}
                  onChange={(e) => setForm((p) => ({ ...p, partnerNotes: e.target.value }))}
                />
              </label>
            </div>
          </section>

          {formError ? <p className="rounded-xl bg-[#f8e8e8] px-3 py-2 text-sm text-[#8a3a3a]">{formError}</p> : null}
        </div>
      </AdminModal>

      <div className="flex flex-wrap gap-2 text-sm">
        {(
          [
            ["upcoming", `Upcoming (${counts.upcoming})`],
            ["all", `All (${counts.all})`],
            ["CONFIRMED", `Confirmed (${counts.confirmed})`],
            ["PENDING", `Pending (${counts.pending})`],
            ["past", "Past"],
            ["COMPLETED", "Completed"],
            ["CANCELED", "Canceled"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`rounded-sm border px-4 py-2 transition ${
              filter === key
                ? "border-[#b78d4b] bg-[#fff6e8] text-[#8f6f3e]"
                : "border-[#b78d4b40] bg-white text-[#4f4335] hover:bg-[#fffaf4]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-sm text-[#6f6251]">Loading bookings…</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-sm border border-dashed border-[#d7b67666] bg-white/80 p-10 text-center">
          <p className="text-lg text-[#1f1a15]">No bookings in this view</p>
          <p className="mt-2 text-sm text-[#6f6251]">
            Use <span className="text-[#8f6f3e]">Book Now</span> above, or wait for appointments from{" "}
            <span className="text-[#8f6f3e]">/book-online</span>.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((booking) => {
            const tz = booking.timezone ?? "America/New_York";
            const acuityId = parseAcuityAppointmentId(booking.notes);
            const when = formatBookingDateTime(booking.scheduledStart ?? booking.preferredDate, tz);
            const endWhen = booking.scheduledEnd
              ? formatBookingDateTime(booking.scheduledEnd, tz).split(", ").slice(-1).join(", ")
              : null;

            return (
              <article
                key={booking.id}
                className="rounded-sm border border-[#b78d4b2d] bg-white p-5 shadow-sm shadow-[#b78d4b12]"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xl text-[#1f1a15]">{booking.fullName}</p>
                    <p className="mt-1 text-sm text-[#6f6251]">
                      Booked {formatBookingDateTime(booking.createdAt, tz)}
                    </p>
                  </div>
                  <span
                    className={`rounded-sm border px-3 py-1 text-xs font-medium tracking-wide ${bookingStatusTone(booking.status)}`}
                  >
                    {BOOKING_STATUS_LABELS[booking.status] ?? booking.status}
                  </span>
                </div>

                <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  <div className="rounded-sm bg-[#fffaf4] p-4">
                    <p className="text-xs tracking-[0.14em] text-[#8f6f3e]">APPOINTMENT</p>
                    <p className="mt-2 text-base text-[#1f1a15]">{when}</p>
                    {endWhen ? <p className="mt-1 text-sm text-[#6f6251]">Ends {endWhen}</p> : null}
                    <p className="mt-1 text-xs text-[#6f6251]">{tz.replace(/_/g, " ")}</p>
                  </div>

                  <div className="rounded-sm bg-[#fffaf4] p-4">
                    <p className="text-xs tracking-[0.14em] text-[#8f6f3e]">CONTACT</p>
                    <p className="mt-2">
                      <a href={`mailto:${booking.email}`} className="text-[#3b3024] hover:text-[#8f6f3e]">
                        {booking.email}
                      </a>
                    </p>
                    <p className="mt-1">
                      <a href={`tel:${booking.phone}`} className="text-sm text-[#3b3024] hover:text-[#8f6f3e]">
                        {booking.phone}
                      </a>
                    </p>
                  </div>

                  <div className="rounded-sm bg-[#fffaf4] p-4">
                    <p className="text-xs tracking-[0.14em] text-[#8f6f3e]">PRICING</p>
                    <p className="mt-2 text-base text-[#1f1a15]">Guest {formatMoney(booking.guestTotal)}</p>
                    <p className="text-sm text-[#6f6251]">Member {formatMoney(booking.memberTotal)}</p>
                  </div>
                </div>

                <div className="mt-4">
                  <p className="text-xs tracking-[0.14em] text-[#8f6f3e]">SERVICES</p>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {booking.serviceTitles.map((title, index) => (
                      <li
                        key={`${booking.id}-${title}-${index}`}
                        className="rounded-sm border border-[#d7b67666] bg-[#fff6e8] px-3 py-1 text-sm text-[#3b3024]"
                      >
                        {title}
                      </li>
                    ))}
                  </ul>
                </div>

                {bookingIncludesLabWork(booking.serviceIds) ? (
                  <div className="mt-4 rounded-sm border border-[#d7e8f5] bg-[#f5fbff] p-4">
                    <p className="text-xs tracking-[0.14em] text-[#1b6568]">LAB PRESCRIPTION</p>
                    <p className="mt-2 text-sm text-[#28585a]">
                      {booking.medicalReviewPaidAt
                        ? `Medical review paid ${formatMoney(booking.medicalReviewAmount ?? "75")}${booking.medicalReviewTransId ? ` · AuthNet ${booking.medicalReviewTransId}` : ""}`
                        : "Medical review fee not paid — lab prescription should not be sent until payment is collected."}
                      {booking.labPrescriptionSentAt
                        ? ` · Requisition emailed ${formatBookingDateTime(booking.labPrescriptionSentAt, tz)}`
                        : booking.medicalReviewPaidAt
                          ? " · Requisition not emailed yet — check LAB_PRESCRIPTION_EMAIL in env."
                          : null}
                      {booking.patientDateOfBirth ? (
                        <>
                          {" "}
                          · DOB {booking.patientDateOfBirth}
                        </>
                      ) : null}
                    </p>
                    <button
                      type="button"
                      onClick={() => void sendLabPrescription(booking.id)}
                      disabled={!booking.medicalReviewPaidAt}
                      className="mt-3 rounded-sm border border-[#1b6568] px-3 py-2 text-xs tracking-[0.12em] text-[#1b6568] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {booking.labPrescriptionSentAt ? "Resend lab requisition" : "Email lab requisition"}
                    </button>
                  </div>
                ) : null}

                {acuityId ? (
                  <p className="mt-3 text-sm text-[#6f6251]">
                    Acuity appointment{" "}
                    <span className="font-medium text-[#8f6f3e]">#{acuityId}</span>
                    {" · "}
                    <a
                      href="https://secure.acuityscheduling.com/appointments.php"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#8f6f3e] underline-offset-2 hover:underline"
                    >
                      Open Acuity schedule
                    </a>
                  </p>
                ) : null}

                {booking.notes ? (
                  <BookingNotes notes={booking.notes} />
                ) : null}

                <div className="mt-4 flex flex-wrap gap-2 border-t border-[#d7b67633] pt-4">
                  <p className="w-full text-xs tracking-[0.14em] text-[#8f6f3e]">NEXT ACTIONS</p>
                  {bookingHasConsultation(booking.serviceIds) ? (
                    <Link href={`/admin/consultations?id=${booking.id}`} className={adminBtnGhost}>
                      Consultations
                    </Link>
                  ) : null}
                  <Link
                    href={invoicePatientHref(
                      {
                        matchedIntakeId: booking.matchedIntakeId ?? null,
                        matchedUserId: booking.matchedUserId ?? null,
                      },
                      booking.email,
                    )}
                    className={adminBtnGhost}
                  >
                    Create invoice
                  </Link>
                  <Link
                    href={therapyIntakeHref(
                      {
                        matchedIntakeId: booking.matchedIntakeId ?? null,
                        matchedUserId: booking.matchedUserId ?? null,
                      },
                      booking.email,
                    )}
                    className={adminBtnGhost}
                  >
                    Therapy / Rx
                  </Link>
                  <Link
                    href={intakeOpenHref(
                      {
                        matchedIntakeId: booking.matchedIntakeId ?? null,
                        matchedUserId: booking.matchedUserId ?? null,
                      },
                      booking.email,
                    )}
                    className={adminBtnGhost}
                  >
                    Clinical intake
                  </Link>
                  <a href={`mailto:${booking.email}`} className={adminBtnGhost}>
                    Email patient
                  </a>
                  {!booking.matchedIntakeId ? (
                    <p className="w-full text-xs text-[#6f6251]">
                      No intake matched for {booking.email} — Therapy/Intake will open search with this email.
                    </p>
                  ) : null}
                </div>

                <div className="mt-5 grid gap-3 border-t border-[#d7b67633] pt-5 md:grid-cols-3">
                  <label className="block text-sm text-[#4f4335]">
                    Location
                    <input
                      value={booking.preferredLocation}
                      onChange={(event) =>
                        setBookings((prev) =>
                          prev.map((row) =>
                            row.id === booking.id ? { ...row, preferredLocation: event.target.value } : row,
                          ),
                        )
                      }
                      className="mt-1 w-full rounded-sm border border-[#b78d4b35] bg-[#fffaf4] p-2"
                    />
                  </label>
                  <label className="block text-sm text-[#4f4335]">
                    Status
                    <select
                      value={booking.status}
                      onChange={(event) =>
                        setBookings((prev) =>
                          prev.map((row) =>
                            row.id === booking.id
                              ? { ...row, status: event.target.value as Booking["status"] }
                              : row,
                          ),
                        )
                      }
                      className="mt-1 w-full rounded-sm border border-[#b78d4b35] bg-[#fffaf4] p-2"
                    >
                      {statuses.map((entry) => (
                        <option key={entry} value={entry}>
                          {BOOKING_STATUS_LABELS[entry]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="flex items-end gap-2">
                    <button
                      type="button"
                      onClick={() => void saveBooking(booking)}
                      className="rounded-sm border border-[#b78d4b80] bg-[#fff6e8] px-4 py-2 text-sm text-[#3b3024] hover:bg-[#fffaf4]"
                    >
                      Save changes
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteBooking(booking.id)}
                      className="rounded-sm border border-[#d07b7b80] px-4 py-2 text-sm text-[#7c2c2c] hover:bg-[#fdeeee]"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {statusMessage ? <p className="text-sm text-[#8f6f3e]">{statusMessage}</p> : null}
    </div>
  );
}

function BookingNotes({ notes }: { notes: string }) {
  const { text, signatures } = splitBookingNotes(notes);
  return (
    <div className="mt-4 rounded-sm border border-[#d7b67644] bg-[#fffaf4] p-3">
      <p className="text-xs tracking-[0.14em] text-[#8f6f3e]">NOTES</p>
      {text ? <p className="mt-2 whitespace-pre-wrap text-sm text-[#3b3024]">{text}</p> : null}
      {signatures.map((signature) => (
        <div key={signature.label} className="mt-3">
          <p className="text-xs text-[#8f6f3e]">{signature.label} signature</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={signature.src} alt={`${signature.label} signature`} className="mt-1 h-24 rounded-sm border border-[#e4d9c8] bg-white" />
        </div>
      ))}
    </div>
  );
}
