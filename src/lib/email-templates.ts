import { publicAppBaseUrl } from "@/lib/intake/tracking";
import { INTAKE_REVIEW_FEE_USD } from "@/lib/intake/review-fee";
import { APPOINTMENT_AFTERCARE } from "@/lib/booking-aftercare";

/** KIAN Privé brand palette for email clients. */
const BRAND = {
  gold: "#b78d4b",
  goldDark: "#8f6f3e",
  ink: "#1f1a15",
  body: "#2b2218",
  muted: "#6f6251",
  cream: "#fffaf3",
  panel: "#fcfaf6",
  border: "#efe4d4",
  borderSoft: "#e7dcc8",
  white: "#ffffff",
  success: "#2f6b3a",
  successBg: "#f3fbf4",
} as const;

export function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function nl2br(value: string) {
  return escapeHtml(value).replace(/\n/g, "<br/>");
}

export function brandLogoUrl() {
  return `${publicAppBaseUrl()}/images/kian-prive-logo.png`;
}

export function brandSiteUrl() {
  return publicAppBaseUrl();
}

type EmailButton = {
  href: string;
  label: string;
  /** secondary = outlined gold button */
  variant?: "primary" | "secondary";
};

type EmailLayoutInput = {
  /** Inbox preview line (hidden in body). */
  preheader?: string;
  /** Main headline under the logo. */
  title?: string;
  /** HTML body fragments (already escaped where needed). */
  bodyHtml: string;
  buttons?: EmailButton[];
  footerNote?: string;
};

function emailButton({ href, label, variant = "primary" }: EmailButton) {
  const safeHref = escapeHtml(href);
  const safeLabel = escapeHtml(label);
  if (variant === "secondary") {
    return `<a href="${safeHref}" style="display:inline-block;margin:8px 8px 8px 0;padding:13px 26px;border:1px solid ${BRAND.gold};border-radius:4px;color:${BRAND.goldDark};font-family:Georgia,'Times New Roman',serif;font-size:14px;font-weight:600;letter-spacing:0.06em;text-decoration:none;text-transform:uppercase;">${safeLabel}</a>`;
  }
  return `<a href="${safeHref}" style="display:inline-block;margin:8px 8px 8px 0;padding:14px 28px;background:${BRAND.gold};border-radius:4px;color:${BRAND.white};font-family:Georgia,'Times New Roman',serif;font-size:14px;font-weight:600;letter-spacing:0.08em;text-decoration:none;text-transform:uppercase;">${safeLabel}</a>`;
}

/** Table-based wrapper — works in Gmail, Apple Mail, Outlook. */
export function emailLayout(input: EmailLayoutInput) {
  const preheader = input.preheader ? escapeHtml(input.preheader) : "";
  const title = input.title ? escapeHtml(input.title) : "";
  const footer = input.footerNote
    ? `<p style="margin:24px 0 0;font-size:12px;line-height:1.6;color:${BRAND.muted};">${nl2br(input.footerNote)}</p>`
    : "";
  const buttons = input.buttons?.length
    ? `<div style="margin:28px 0 8px;text-align:center;">${input.buttons.map((btn) => emailButton(btn)).join("")}</div>`
    : "";
  const site = brandSiteUrl();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <meta name="color-scheme" content="light"/>
  <meta name="supported-color-schemes" content="light"/>
  <title>${title || "KIAN Privé"}</title>
  <!--[if mso]><style>body,table,td{font-family:Georgia,serif!important;}</style><![endif]-->
</head>
<body style="margin:0;padding:0;background-color:#f5eee4;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${preheader}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f5eee4;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:${BRAND.white};border:1px solid ${BRAND.borderSoft};border-radius:8px;overflow:hidden;box-shadow:0 4px 24px rgba(31,26,21,0.06);">
          <!-- Gold accent bar -->
          <tr>
            <td style="height:4px;background:linear-gradient(90deg,${BRAND.goldDark},${BRAND.gold},${BRAND.goldDark});font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <!-- Logo -->
          <tr>
            <td align="center" style="padding:32px 32px 20px;background-color:${BRAND.cream};">
              <a href="${escapeHtml(site)}" style="text-decoration:none;">
                <img src="${escapeHtml(brandLogoUrl())}" alt="KIAN Privé" width="180" style="display:block;width:180px;max-width:100%;height:auto;border:0;outline:none;"/>
              </a>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding:8px 36px 36px;font-family:Georgia,'Times New Roman',Times,serif;color:${BRAND.body};">
              ${
                title
                  ? `<h1 style="margin:0 0 20px;font-size:26px;line-height:1.25;font-weight:400;color:${BRAND.ink};letter-spacing:0.01em;">${title}</h1>`
                  : ""
              }
              <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.65;color:${BRAND.body};">
                ${input.bodyHtml}
              </div>
              ${buttons}
              ${footer}
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="padding:24px 36px 28px;background-color:${BRAND.panel};border-top:1px solid ${BRAND.border};text-align:center;">
              <p style="margin:0 0 6px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:${BRAND.goldDark};">Physician-led luxury wellness</p>
              <p style="margin:0 0 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.5;color:${BRAND.muted};">
                KIAN Privé · North Miami Beach, Florida<br/>
                <a href="${escapeHtml(site)}" style="color:${BRAND.goldDark};text-decoration:none;">kianprive.com</a>
              </p>
              <p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:11px;line-height:1.5;color:#9a8b78;">
                This is a transactional message from KIAN Privé. Please do not reply directly unless instructed.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function emailQuoteBlock(content: string) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0;">
    <tr>
      <td style="padding:16px 20px;background-color:${BRAND.panel};border-left:3px solid ${BRAND.gold};border-radius:0 6px 6px 0;font-size:15px;line-height:1.65;color:${BRAND.body};">
        ${nl2br(content)}
      </td>
    </tr>
  </table>`;
}

export function emailDetailCard(rows: Array<{ label: string; value: string; highlight?: boolean }>) {
  const cells = rows
    .map(
      (row) => `<tr>
        <td style="padding:10px 0;border-bottom:1px solid ${BRAND.border};font-size:13px;color:${BRAND.muted};vertical-align:top;width:42%;">${escapeHtml(row.label)}</td>
        <td style="padding:10px 0;border-bottom:1px solid ${BRAND.border};font-size:14px;color:${row.highlight ? BRAND.goldDark : BRAND.ink};font-weight:${row.highlight ? "600" : "400"};text-align:right;vertical-align:top;">${escapeHtml(row.value)}</td>
      </tr>`,
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0;background-color:${BRAND.cream};border:1px solid ${BRAND.border};border-radius:6px;">
    <tr><td style="padding:16px 20px;">${cells}</td></tr>
  </table>`;
}

export function emailAmountDue(amount: number, label = "Amount due") {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;text-align:center;">
    <tr>
      <td style="padding:20px;background-color:${BRAND.cream};border:1px solid ${BRAND.border};border-radius:6px;">
        <p style="margin:0 0 4px;font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:${BRAND.goldDark};">${escapeHtml(label)}</p>
        <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:36px;line-height:1.1;color:${BRAND.ink};">$${amount.toFixed(2)}</p>
      </td>
    </tr>
  </table>`;
}

export function emailSuccessBanner(message: string) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0;">
    <tr>
      <td style="padding:14px 18px;background-color:${BRAND.successBg};border:1px solid #cfe6d3;border-radius:6px;font-size:14px;line-height:1.55;color:${BRAND.success};">
        ${escapeHtml(message)}
      </td>
    </tr>
  </table>`;
}

// ─── Branded email builders ───────────────────────────────────────────────

export function buildInvoiceEmail(input: {
  fullName: string;
  orderNumber: string;
  total: number;
  paymentUrl: string;
  notes?: string | null;
  recurringLabel?: string | null;
  subtotal?: number;
  shippingTotal?: number;
  lineItems?: Array<{ title: string; quantity: number; lineTotal: number }>;
}) {
  const recurring = input.recurringLabel
    ? `After this payment, your therapy will be billed ${input.recurringLabel} on the card you use (products only — shipping is included on the first order).`
    : null;

  const lineItems = input.lineItems ?? [];
  const subtotal =
    input.subtotal ??
    lineItems.reduce((sum, item) => sum + item.lineTotal, 0);
  const shippingTotal =
    input.shippingTotal ??
    (input.total > subtotal + 0.009 ? input.total - subtotal : 0);

  const linesHtml =
    lineItems.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0 0;">
          ${lineItems
            .map(
              (item) => `<tr>
                <td style="padding:0 0 10px;font-size:14px;color:${BRAND.body};">${escapeHtml(item.title)} × ${item.quantity}</td>
                <td style="padding:0 0 10px;font-size:14px;color:${BRAND.ink};text-align:right;white-space:nowrap;">$${item.lineTotal.toFixed(2)}</td>
              </tr>`,
            )
            .join("")}
          <tr><td style="padding:8px 0 4px;font-size:13px;color:${BRAND.muted};">Products subtotal</td><td style="padding:8px 0 4px;font-size:13px;color:${BRAND.muted};text-align:right;">$${subtotal.toFixed(2)}</td></tr>
          ${
            shippingTotal > 0.009
              ? `<tr><td style="padding:0 0 4px;font-size:13px;color:${BRAND.muted};">Shipping</td><td style="padding:0 0 4px;font-size:13px;color:${BRAND.muted};text-align:right;">$${shippingTotal.toFixed(2)}</td></tr>`
              : ""
          }
        </table>`
      : "";

  const bodyHtml = [
    `<p style="margin:0 0 16px;">Hello ${escapeHtml(input.fullName)},</p>`,
    `<p style="margin:0 0 8px;">Your invoice is ready. Review the details below and pay securely — no account required.</p>`,
    emailDetailCard([
      { label: "Invoice", value: input.orderNumber },
      { label: "Status", value: "Payment due" },
    ]),
    linesHtml,
    emailAmountDue(input.total),
    recurring ? `<p style="margin:0 0 12px;font-size:14px;color:${BRAND.muted};">${escapeHtml(recurring)}</p>` : "",
    input.notes ? emailQuoteBlock(`Note from your care team:\n${input.notes}`) : "",
    `<p style="margin:16px 0 0;font-size:13px;color:${BRAND.muted};">Questions? Reply to your care team through your intake tracker or contact concierge.</p>`,
  ].join("");

  return {
    subject: `Invoice ${input.orderNumber} — KIAN Privé`,
    text: [
      `Hello ${input.fullName},`,
      "",
      `Your KIAN Privé invoice ${input.orderNumber} is ready.`,
      `Amount due: $${input.total.toFixed(2)}`,
      lineItems.length
        ? [
            "",
            ...lineItems.flatMap((item) => [`${item.title} × ${item.quantity}: $${item.lineTotal.toFixed(2)}`]),
            `Products subtotal: $${subtotal.toFixed(2)}`,
            ...(shippingTotal > 0.009 ? [`Shipping: $${shippingTotal.toFixed(2)}`] : []),
            `Total due: $${input.total.toFixed(2)}`,
          ].join("\n")
        : "",
      recurring,
      "",
      "Pay securely (no account required):",
      input.paymentUrl,
      input.notes ? `\nNote from your care team:\n${input.notes}` : "",
      "",
      "— KIAN Privé",
    ]
      .filter((line) => line != null)
      .join("\n"),
    html: emailLayout({
      preheader: `Invoice ${input.orderNumber} — $${input.total.toFixed(2)} due`,
      title: "Your invoice is ready",
      bodyHtml,
      buttons: [{ href: input.paymentUrl, label: "Pay invoice" }],
      footerNote: "Secure payment powered by KIAN Privé. Link expires in 30 days.",
    }),
  };
}

export function buildIntakeUpdateEmail(input: {
  fullName: string;
  body: string;
  statusLabel: string;
  referenceCode: string;
  trackUrl: string;
  paymentUrl?: string | null;
}) {
  const bodyHtml = [
    `<p style="margin:0 0 16px;">Hi ${escapeHtml(input.fullName)},</p>`,
    `<p style="margin:0 0 12px;">Your clinical team sent an update about your intake request:</p>`,
    emailQuoteBlock(input.body),
    emailDetailCard([
      { label: "Status", value: input.statusLabel },
      { label: "Request code", value: input.referenceCode, highlight: true },
    ]),
    input.paymentUrl
      ? `<p style="margin:16px 0 0;font-size:14px;color:${BRAND.muted};">Your therapy plan is ready. Pay below — no sign-in required.</p>`
      : `<p style="margin:16px 0 0;font-size:14px;color:${BRAND.muted};">You can view your full intake status and reply to your care team anytime.</p>`,
  ].join("");

  const buttons: EmailButton[] = input.paymentUrl
    ? [
        { href: input.paymentUrl, label: "Pay therapy invoice" },
        { href: input.trackUrl, label: "Track intake", variant: "secondary" },
      ]
    : [{ href: input.trackUrl, label: "View & reply" }];

  return {
    subject: input.paymentUrl
      ? `Your therapy plan is ready (${input.referenceCode})`
      : `Update on your intake (${input.referenceCode})`,
    text: [
      `Hi ${input.fullName},`,
      "",
      "Your clinical team sent a message about your intake request:",
      "",
      input.body,
      input.paymentUrl ? `\nPay your therapy invoice:\n${input.paymentUrl}` : "",
      "",
      `Status: ${input.statusLabel}`,
      `Request code: ${input.referenceCode}`,
      `Track and reply: ${input.trackUrl}`,
      "",
      "— KIAN Privé Concierge",
    ].join("\n"),
    html: emailLayout({
      preheader: input.paymentUrl ? "Your therapy plan is ready — pay securely" : `Status: ${input.statusLabel}`,
      title: input.paymentUrl ? "Your therapy plan is ready" : "Update on your intake",
      bodyHtml,
      buttons,
    }),
  };
}

export function buildIntakeConfirmationEmail(input: {
  fullName: string;
  referenceId: string;
  trackUrl?: string;
}) {
  const trackUrl = input.trackUrl;
  const bodyHtml = [
    `<p style="margin:0 0 16px;">Dear ${escapeHtml(input.fullName)},</p>`,
    `<p style="margin:0 0 12px;">Thank you for submitting your <strong>Comprehensive Therapeutics Intake</strong>. We received your physician review fee and your form is now in queue for clinical review.</p>`,
    emailDetailCard([
      { label: "Reference", value: input.referenceId, highlight: true },
      { label: "Review fee", value: `$${INTAKE_REVIEW_FEE_USD.toFixed(2)} paid` },
      { label: "Next step", value: "Physician review" },
    ]),
    emailSuccessBanner("This confirms receipt only — not medical approval or a prescription."),
    `<p style="margin:16px 0 0;font-size:14px;color:${BRAND.muted};">A KIAN Privé clinician will review your information and contact you regarding next steps.</p>`,
  ].join("");

  return {
    subject: "We received your therapeutics intake",
    text: [
      `Dear ${input.fullName},`,
      "",
      "Thank you for submitting your KIAN Privé Comprehensive Therapeutics Intake Form.",
      "",
      `Reference ID: ${input.referenceId}`,
      `We received your $${INTAKE_REVIEW_FEE_USD} medical review fee. A KIAN Privé clinician will review your information and contact you regarding next steps.`,
      "",
      "This message confirms receipt only and does not constitute medical approval or a prescription.",
      trackUrl ? `\nTrack your request: ${trackUrl}` : "",
      "",
      "KIAN Privé — Physician-Led Luxury Wellness Concierge",
      "North Miami Beach, Florida",
    ]
      .filter(Boolean)
      .join("\n"),
    html: emailLayout({
      preheader: `Intake received — reference ${input.referenceId}`,
      title: "Intake received",
      bodyHtml,
      buttons: trackUrl ? [{ href: trackUrl, label: "Track my request" }] : undefined,
    }),
  };
}

export function buildPaymentConfirmationEmail(input: {
  orderNumber: string;
  total: number;
  refillNote?: string | null;
  /** Prefill track-intake with ref + email when known. */
  trackUrl?: string | null;
  /** Member portal orders link. */
  ordersUrl?: string | null;
}) {
  const trackHref = input.trackUrl?.trim() || `${brandSiteUrl()}/track-intake`;
  const ordersHref = input.ordersUrl?.trim() || `${brandSiteUrl()}/dashboard/orders`;
  const bodyHtml = [
    `<p style="margin:0 0 16px;">Thank you — your payment was received.</p>`,
    emailDetailCard([
      { label: "Order", value: input.orderNumber, highlight: true },
      { label: "Amount paid", value: `$${input.total.toFixed(2)}` },
      { label: "Status", value: "Paid — preparing to ship" },
    ]),
    emailSuccessBanner("Your order is in our fulfillment queue. You'll get shipping updates as therapy ships."),
    input.refillNote
      ? `<p style="margin:16px 0 0;font-size:14px;color:${BRAND.muted};">${escapeHtml(input.refillNote.trim())}</p>`
      : "",
  ].join("");

  return {
    subject: `Payment received — ${input.orderNumber}`,
    text: [
      `Thank you. We received payment for ${input.orderNumber} ($${input.total.toFixed(2)}).`,
      "Your order is preparing to ship.",
      input.refillNote ? input.refillNote.trim() : "",
      `Track: ${trackHref}`,
      `Orders: ${ordersHref}`,
    ]
      .filter(Boolean)
      .join("\n"),
    html: emailLayout({
      preheader: `Payment confirmed — ${input.orderNumber}`,
      title: "Payment received",
      bodyHtml,
      buttons: [
        { href: ordersHref, label: "View your order" },
        { href: trackHref, label: "Track intake", variant: "secondary" },
      ],
    }),
  };
}

export function buildShippingUpdateEmail(input: {
  orderNumber: string;
  fullName?: string | null;
  carrier?: string | null;
  trackingNumber: string;
  trackingUrl?: string | null;
  ordersUrl?: string | null;
}) {
  const greeting = input.fullName?.trim() ? `Hi ${input.fullName.trim()},` : "Hi,";
  const trackHref = input.trackingUrl?.trim() || null;
  const ordersHref = input.ordersUrl?.trim() || `${brandSiteUrl()}/dashboard/orders`;
  const carrier = input.carrier?.trim() || "Carrier";
  const bodyHtml = [
    `<p style="margin:0 0 16px;">${escapeHtml(greeting)}</p>`,
    `<p style="margin:0 0 16px;">Your order <strong>${escapeHtml(input.orderNumber)}</strong> is on the way.</p>`,
    emailDetailCard([
      { label: "Carrier", value: carrier },
      { label: "Tracking", value: input.trackingNumber, highlight: true },
    ]),
  ].join("");

  return {
    subject: `Shipped — ${input.orderNumber}`,
    text: [
      greeting,
      `Your order ${input.orderNumber} has shipped.`,
      `Carrier: ${carrier}`,
      `Tracking: ${input.trackingNumber}`,
      trackHref ? `Track: ${trackHref}` : "",
      `Orders: ${ordersHref}`,
    ]
      .filter(Boolean)
      .join("\n"),
    html: emailLayout({
      preheader: `Tracking available for ${input.orderNumber}`,
      title: "Your order shipped",
      bodyHtml,
      buttons: [
        ...(trackHref ? [{ href: trackHref, label: "Track package" } as EmailButton] : []),
        { href: ordersHref, label: "View order", variant: trackHref ? "secondary" : "primary" },
      ],
    }),
  };
}

export function buildPartnerIntakePatientConfirmation(input: {
  siteLabel: string;
  fullName?: string | null;
  referenceCode: string;
  trackUrl: string;
  type?: string | null;
}) {
  const greeting = input.fullName?.trim() ? `Hi ${input.fullName.trim()},` : "Hi,";
  const typeLabel = input.type?.trim() || "intake";
  const bodyHtml = [
    `<p style="margin:0 0 16px;">${escapeHtml(greeting)}</p>`,
    `<p style="margin:0 0 16px;">We received your ${escapeHtml(typeLabel)} submission for <strong>${escapeHtml(input.siteLabel)}</strong> (via KIAN Privé).</p>`,
    emailDetailCard([
      { label: "Reference", value: input.referenceCode, highlight: true },
      { label: "Clinic", value: input.siteLabel },
    ]),
    `<p style="margin:16px 0 0;font-size:14px;color:${BRAND.muted};">Our care team will follow up. You can check status anytime with your reference code.</p>`,
  ].join("");

  return {
    subject: `We received your ${typeLabel} — ${input.referenceCode}`,
    text: [
      greeting,
      `We received your ${typeLabel} for ${input.siteLabel}.`,
      `Reference: ${input.referenceCode}`,
      `Track: ${input.trackUrl}`,
    ].join("\n"),
    html: emailLayout({
      preheader: `Submission received — ${input.referenceCode}`,
      title: "Submission received",
      bodyHtml,
      buttons: [{ href: input.trackUrl, label: "Track status" }],
    }),
  };
}

export function buildPasswordResetEmail(input: { setupUrl: string }) {
  const bodyHtml = [
    `<p style="margin:0 0 12px;">We received a request to reset your KIAN Privé password.</p>`,
    `<p style="margin:0 0 12px;font-size:14px;color:${BRAND.muted};">Use the button below to choose a new password. This link expires in 24 hours.</p>`,
    `<p style="margin:16px 0 0;font-size:13px;color:${BRAND.muted};">If you didn't request this, you can safely ignore this email.</p>`,
  ].join("");

  return {
    subject: "Reset your KIAN Privé password",
    text: `Use this link to choose a new password:\n${input.setupUrl}\n\nThis link expires in 24 hours.`,
    html: emailLayout({
      preheader: "Reset your KIAN Privé password",
      title: "Password reset",
      bodyHtml,
      buttons: [{ href: input.setupUrl, label: "Choose new password" }],
    }),
  };
}

export function buildTherapyRefillEmail(input: {
  orderNumber: string;
  amount: number;
  billingLabel: string;
}) {
  const bodyHtml = [
    `<p style="margin:0 0 12px;">Your therapy refill has been processed.</p>`,
    emailDetailCard([
      { label: "Order", value: input.orderNumber, highlight: true },
      { label: "Amount", value: `$${input.amount.toFixed(2)}` },
      { label: "Billing", value: input.billingLabel },
    ]),
  ].join("");

  return {
    subject: `Therapy refill charged — ${input.orderNumber}`,
    text: `We charged $${input.amount.toFixed(2)} for your therapy refill (${input.orderNumber}). This plan bills ${input.billingLabel}.`,
    html: emailLayout({
      preheader: `Refill charged — ${input.orderNumber}`,
      title: "Therapy refill processed",
      bodyHtml,
    }),
  };
}

export function buildWelcomeEmail(input: { email: string }) {
  const bodyHtml = [
    `<p style="margin:0 0 12px;">Welcome to KIAN Privé — your account is ready.</p>`,
    `<p style="margin:0;font-size:14px;color:${BRAND.muted};">Explore physician-led wellness, clinical therapeutics, and concierge care tailored to you.</p>`,
  ].join("");

  return {
    subject: "Welcome to KIAN Privé",
    text: "Welcome to KIAN Privé. Your account is ready.",
    html: emailLayout({
      preheader: "Welcome to KIAN Privé",
      title: "Welcome",
      bodyHtml,
      buttons: [
        { href: `${brandSiteUrl()}/dashboard`, label: "Go to dashboard" },
        { href: `${brandSiteUrl()}/services`, label: "Explore services", variant: "secondary" },
      ],
    }),
  };
}

export function buildAccountSetupEmail(input: { name?: string | null; setupUrl: string }) {
  const greeting = input.name?.trim() ? escapeHtml(input.name.trim()) : "there";
  const bodyHtml = [
    `<p style="margin:0 0 12px;">Hi ${greeting},</p>`,
    `<p style="margin:0 0 12px;">Use the button below to create your password and finish your member profile.</p>`,
    `<p style="margin:0;font-size:13px;color:${BRAND.muted};">This link expires in 24 hours. If you didn't request this, you can ignore this email.</p>`,
  ].join("");

  return {
    subject: "Set up your KIAN Privé account",
    text: `Hi ${input.name || "there"},\n\nUse this link to create your password and finish your member profile:\n${input.setupUrl}\n\nThis link expires in 24 hours.`,
    html: emailLayout({
      preheader: "Finish setting up your KIAN Privé account",
      title: "Complete your account",
      bodyHtml,
      buttons: [{ href: input.setupUrl, label: "Set up account" }],
    }),
  };
}

export function buildIntakeStatusEmail(input: {
  fullName: string;
  statusLabel: string;
  note?: string | null;
  referenceCode: string;
  trackUrl: string;
  orderNumber?: string | null;
  nextStep?: string | null;
}) {
  const bodyHtml = [
    `<p style="margin:0 0 16px;">Hi ${escapeHtml(input.fullName)},</p>`,
    `<p style="margin:0 0 12px;">Your clinical intake status has been updated.</p>`,
    emailDetailCard([
      { label: "Status", value: input.statusLabel, highlight: true },
      { label: "Request code", value: input.referenceCode },
      ...(input.orderNumber ? [{ label: "Order", value: input.orderNumber }] : []),
    ]),
    input.note ? emailQuoteBlock(`Note from your provider:\n${input.note}`) : "",
    input.nextStep ? `<p style="margin:16px 0 0;font-size:14px;color:${BRAND.muted};">${escapeHtml(input.nextStep)}</p>` : "",
  ].join("");

  return {
    subject: `Intake update: ${input.statusLabel}`,
    text: [
      `Hi ${input.fullName},`,
      "",
      `Your clinical intake status is now: ${input.statusLabel}.`,
      input.note ? `\nNote from your provider:\n${input.note}` : "",
      `Request code: ${input.referenceCode}`,
      `Track and reply: ${input.trackUrl}`,
      input.orderNumber ? `\nOrder: ${input.orderNumber}` : "",
      input.nextStep ? `\n${input.nextStep}` : "",
      "",
      "— KIAN Privé Clinical Team",
    ]
      .filter(Boolean)
      .join("\n"),
    html: emailLayout({
      preheader: `Status: ${input.statusLabel}`,
      title: "Intake status update",
      bodyHtml,
      buttons: [{ href: input.trackUrl, label: "View & reply" }],
    }),
  };
}

/** Simple branded wrapper for one-off staff or system emails. */
export function buildSimpleEmail(input: {
  title: string;
  preheader?: string;
  paragraphs: string[];
  button?: EmailButton;
}) {
  const bodyHtml = input.paragraphs
    .map((p) => `<p style="margin:0 0 14px;">${nl2br(p)}</p>`)
    .join("");

  return emailLayout({
    preheader: input.preheader ?? input.title,
    title: input.title,
    bodyHtml,
    buttons: input.button ? [input.button] : undefined,
  });
}

function aftercareBlocksHtml() {
  return APPOINTMENT_AFTERCARE.map(
    (item) => `
      <tr>
        <td style="padding:0 0 22px;">
          <p style="margin:0 0 8px;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:${BRAND.gold};">${escapeHtml(item.label.toUpperCase())}</p>
          <p style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:18px;line-height:1.45;color:${BRAND.ink};">${escapeHtml(item.text)}</p>
        </td>
      </tr>`,
  ).join("");
}

export function buildBookingConfirmationEmail(input: {
  fullName?: string | null;
  serviceTitles: string[];
  scheduledLabel: string;
  location: string;
  includeAftercare?: boolean;
  dashboardUrl: string;
}) {
  const greeting = input.fullName?.trim() ? `Dear ${input.fullName.trim()},` : "Dear guest,";
  const services = input.serviceTitles.filter(Boolean).join(", ") || "your appointment";
  const aftercareNote = input.includeAftercare
    ? `<p style="margin:18px 0 0;font-size:14px;color:${BRAND.muted};">Save this email — below is what to expect after your Icoone® session.</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0 0;">${aftercareBlocksHtml()}</table>`
    : "";

  const html = emailLayout({
    preheader: `Your KIAN Privé appointment is confirmed — ${services}`,
    title: "Appointment confirmed",
    bodyHtml: `
      <p style="margin:0 0 14px;">${escapeHtml(greeting)}</p>
      <p style="margin:0 0 18px;">Thank you for booking with KIAN Privé. We look forward to seeing you.</p>
      ${emailDetailCard([
        { label: "Services", value: services },
        { label: "When", value: input.scheduledLabel, highlight: true },
        { label: "Location", value: input.location },
      ])}
      ${aftercareNote}
    `,
    buttons: [{ href: input.dashboardUrl, label: "View my bookings" }],
    footerNote: "Need to adjust your visit? Reply to this email or WhatsApp our concierge team.",
  });

  const textLines = [
    greeting,
    "",
    "Your KIAN Privé appointment is confirmed.",
    "",
    `Services: ${services}`,
    `When: ${input.scheduledLabel}`,
    `Location: ${input.location}`,
    "",
  ];
  if (input.includeAftercare) {
    textLines.push("What to expect after your session:", "");
    for (const item of APPOINTMENT_AFTERCARE) {
      textLines.push(item.label.toUpperCase(), item.text, "");
    }
  }
  textLines.push(`View my bookings: ${input.dashboardUrl}`);

  return {
    subject: "Your KIAN Privé appointment is confirmed",
    html,
    text: textLines.join("\n"),
  };
}

export function buildAppointmentAftercareEmail(input: {
  fullName?: string | null;
  serviceTitles: string[];
  dashboardUrl: string;
}) {
  const greeting = input.fullName?.trim() ? `Dear ${input.fullName.trim()},` : "Dear guest,";
  const services = input.serviceTitles.filter(Boolean).join(", ") || "your recent visit";

  const html = emailLayout({
    preheader: "Your visit is complete — here is your aftercare guidance.",
    title: "Your visit is complete",
    bodyHtml: `
      <p style="margin:0 0 14px;">${escapeHtml(greeting)}</p>
      <p style="margin:0 0 18px;">Thank you for trusting KIAN Privé with <strong>${escapeHtml(services)}</strong>. Below is your aftercare guidance as your body continues to respond.</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 0;">${aftercareBlocksHtml()}</table>
    `,
    buttons: [{ href: input.dashboardUrl, label: "View in my services" }],
    footerNote: "Questions about recovery? Reply to this email or WhatsApp our concierge team.",
  });

  const text = [
    greeting,
    "",
    `Thank you for trusting KIAN Privé with ${services}.`,
    "",
    ...APPOINTMENT_AFTERCARE.flatMap((item) => [item.label.toUpperCase(), item.text, ""]),
    `View in my services: ${input.dashboardUrl}`,
  ].join("\n");

  return {
    subject: "Aftercare guidance from your KIAN Privé visit",
    text,
    html,
  };
}
