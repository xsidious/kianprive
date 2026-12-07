import {
  cancelAcuityAppointment,
  parseAcuityAppointmentId,
  rescheduleAcuityAppointment,
} from "@/lib/acuity/appointments";
import { isAcuitySchedulingEnabled } from "@/lib/acuity/config";
import { toAcuityDatetime } from "@/lib/acuity/datetime";

type BookingAcuityFields = {
  acuityAppointmentId?: number | null;
  notes?: string | null;
  serviceIds?: string[];
};

/** Cancel the linked Acuity appointment when scheduling is live. Best-effort; never throws. */
export async function syncAcuityCancel(booking: BookingAcuityFields) {
  if (!isAcuitySchedulingEnabled()) return { ok: true as const, skipped: true as const };
  const id = parseAcuityAppointmentId(booking);
  if (!id) return { ok: true as const, skipped: true as const };
  try {
    await cancelAcuityAppointment(id);
    return { ok: true as const, skipped: false as const };
  } catch (error) {
    console.error("[acuity] cancel failed:", error);
    return {
      ok: false as const,
      error: error instanceof Error ? error.message : "Acuity cancel failed",
    };
  }
}

/** Reschedule the linked Acuity appointment. Best-effort; never throws. */
export async function syncAcuityReschedule(
  booking: BookingAcuityFields,
  scheduledStart: Date,
) {
  if (!isAcuitySchedulingEnabled()) return { ok: true as const, skipped: true as const };
  const id = parseAcuityAppointmentId(booking);
  if (!id) return { ok: true as const, skipped: true as const };
  const serviceSlug = booking.serviceIds?.[0];
  try {
    await rescheduleAcuityAppointment({
      appointmentId: id,
      datetime: toAcuityDatetime(scheduledStart),
      serviceSlug,
    });
    return { ok: true as const, skipped: false as const };
  } catch (error) {
    console.error("[acuity] reschedule failed:", error);
    return {
      ok: false as const,
      error: error instanceof Error ? error.message : "Acuity reschedule failed",
    };
  }
}
