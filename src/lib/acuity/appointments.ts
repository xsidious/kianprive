import { acuityRequest } from "@/lib/acuity/client";
import { resolveAcuityCalendarId } from "@/lib/acuity/calendars";
import { getAcuityAppointmentTypeId } from "@/lib/acuity/map";

export type AcuityAppointment = {
  id: number;
  datetime: string;
  appointmentTypeID: number;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string;
  notes?: string;
};

export async function createAcuityAppointment(input: {
  serviceSlug: string;
  datetime: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  notes?: string;
  fields?: Array<{ id: number; value: string }>;
}) {
  const appointmentTypeID = getAcuityAppointmentTypeId(input.serviceSlug);
  if (!appointmentTypeID) {
    throw new Error(`No Acuity appointment type for "${input.serviceSlug}".`);
  }

  const [firstName, ...rest] = input.firstName.trim().split(/\s+/);
  const lastNameFromFirst = rest.join(" ");
  const lastName = input.lastName.trim() || lastNameFromFirst || firstName;

  const bookAsAdmin = process.env.ACUITY_BOOK_AS_ADMIN !== "false";
  const calendarID = bookAsAdmin ? await resolveAcuityCalendarId(input.serviceSlug) : null;

  const body: Record<string, unknown> = {
    appointmentTypeID,
    datetime: input.datetime,
    firstName: firstName || input.firstName,
    lastName,
    email: input.email,
    phone: input.phone,
    notes: input.notes,
  };

  if (calendarID) body.calendarID = calendarID;
  if (input.fields?.length) body.fields = input.fields;

  return acuityRequest<AcuityAppointment>("/appointments", {
    method: "POST",
    searchParams: bookAsAdmin ? { admin: "true" } : undefined,
    body,
  });
}

export async function cancelAcuityAppointment(appointmentId: number) {
  return acuityRequest<AcuityAppointment>(`/appointments/${appointmentId}/cancel`, {
    method: "PUT",
    searchParams: { admin: "true" },
  });
}

export async function rescheduleAcuityAppointment(input: {
  appointmentId: number;
  datetime: string;
  serviceSlug?: string;
}) {
  const body: Record<string, unknown> = {
    datetime: input.datetime,
  };
  if (input.serviceSlug) {
    const appointmentTypeID = getAcuityAppointmentTypeId(input.serviceSlug);
    if (appointmentTypeID) body.appointmentTypeID = appointmentTypeID;
    const calendarID = await resolveAcuityCalendarId(input.serviceSlug);
    if (calendarID) body.calendarID = calendarID;
  }

  return acuityRequest<AcuityAppointment>(`/appointments/${input.appointmentId}/reschedule`, {
    method: "PUT",
    searchParams: { admin: "true" },
    body,
  });
}

/** Prefer the dedicated column; fall back to notes scrape for older rows. */
export function parseAcuityAppointmentId(booking: {
  acuityAppointmentId?: number | null;
  notes?: string | null;
}): number | null {
  if (booking.acuityAppointmentId && Number.isFinite(booking.acuityAppointmentId)) {
    return booking.acuityAppointmentId;
  }
  const match = booking.notes?.match(/Acuity appointment #(\d+)/i);
  if (!match?.[1]) return null;
  const id = Number(match[1]);
  return Number.isFinite(id) ? id : null;
}
