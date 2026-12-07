import { buildWelcomeEmail } from "@/lib/email-templates";

type SendEmailInput = {  to: string | string[];
  subject: string;
  text?: string;
  html?: string;
  replyTo?: string;
  attachments?: {
    filename: string;
    content: Buffer | Uint8Array | string;
    contentType?: string;
  }[];
};

function normalizeRecipients(to: string | string[]) {
  const list = Array.isArray(to) ? to : [to];
  return [...new Set(list.map((item) => item.trim()).filter(Boolean))];
}

export async function sendTransactionalEmail(input: SendEmailInput) {
  const from = process.env.EMAIL_FROM ?? process.env.RESEND_FROM_EMAIL ?? "KIAN Prive <no-reply@kianprive.com>";
  const resendKey = process.env.RESEND_API_KEY;
  const recipients = normalizeRecipients(input.to);

  if (!recipients.length) {
    throw new Error("At least one email recipient is required.");
  }

  if (!resendKey) {
    console.error(
      "[email] RESEND_API_KEY is not configured on KIAN. Order/payment emails are logged only and will not appear in Resend (including the Wellness Tech Resend account).",
      {
        from,
        toCount: recipients.length,
        subject: input.subject,
        attachmentCount: input.attachments?.length ?? 0,
      },
    );
    // Not a real delivery — callers must treat provider "log" as emailSent: false.
    return { ok: false, provider: "log" as const };
  }

  if (/@resend\.dev\b/i.test(from)) {
    console.error(
      "[email] EMAIL_FROM / RESEND_FROM_EMAIL uses resend.dev. Verify kianprive.com (or your sending domain) in Resend before expecting customer delivery.",
    );
  }

  const attachments = input.attachments?.map((file) => {
    const bytes =
      typeof file.content === "string"
        ? Buffer.from(file.content, file.content.startsWith("data:") ? "utf8" : "base64")
        : Buffer.from(file.content);
    return {
      filename: file.filename,
      content: bytes.toString("base64"),
      content_type: file.contentType ?? "application/pdf",
    };
  });

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: recipients,
      subject: input.subject,
      text: input.text,
      html: input.html,
      ...(input.replyTo ? { reply_to: input.replyTo } : {}),
      ...(attachments?.length ? { attachments } : {}),
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Resend request failed: ${errorText}`);
  }

  return { ok: true, provider: "resend" as const };
}

export function emailWasDelivered(result: { ok: boolean; provider: "resend" | "log" } | null | undefined) {
  return Boolean(result && result.ok && result.provider === "resend");
}

export async function sendWelcomeEmail(email: string) {
  const content = buildWelcomeEmail({ email });
  return sendTransactionalEmail({
    to: email,
    subject: content.subject,
    text: content.text,
    html: content.html,
  });
}
