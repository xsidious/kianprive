import { NextResponse } from "next/server";
import { bookingServiceOptions } from "@/lib/services/booking-options";
import { bookingIncludesLabWork } from "@/lib/bookings/lab-services";

/** Public list of bookable services (ids + titles) for portal booking forms. */
export async function GET() {
  const services = bookingServiceOptions
    .filter((s) => !bookingIncludesLabWork([s.id]))
    .map((s) => ({
      id: s.id,
      title: s.title,
      durationMinutes: s.durationMinutes,
      guestPrice: s.guestPrice,
      memberPrice: s.memberPrice,
    }));
  return NextResponse.json({ services });
}
