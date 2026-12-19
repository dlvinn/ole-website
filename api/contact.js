// Vercel Serverless Function: POST /api/contact
// Sends owner contact form submissions to the configured email address(es) via Resend REST API.
// Zero external dependencies (uses Node.js built-in fetch).

const DEFAULT_RECIPIENTS = ["Burgaibaaa@gmail.com", "olexgemini@gmail.com"];
const DEFAULT_FROM = "OLÉ Owner App <onboarding@resend.dev>";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseRecipients() {
  const raw = process.env.CONTACT_TO_EMAIL;
  if (!raw || !raw.trim()) return DEFAULT_RECIPIENTS;
  const list = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => EMAIL_REGEX.test(entry));
  return list.length > 0 ? list : DEFAULT_RECIPIENTS;
}

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Allow", "POST, OPTIONS");
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ ok: false, error: "Invalid JSON payload" });
    }
  }
  if (!body || typeof body !== "object") {
    return res.status(400).json({ ok: false, error: "Invalid request body" });
  }

  // Honeypot anti-spam check
  if (cleanText(body.website, 200)) {
    return res.status(200).json({ ok: true });
  }

  const name = cleanText(body.name, 120);
  const phone = cleanText(body.phone, 40);
  const email = cleanText(body.email, 160);
  const note = cleanText(body.note, 2000);
  const lang = body.lang === "ar" ? "ar" : "en";

  // Require at least one of phone or email; name and note are optional.
  if (!phone && !email) {
    return res.status(400).json({
      ok: false,
      code: "MISSING_CONTACT",
      error: "Please provide at least an email address or a phone number.",
    });
  }

  if (email && !EMAIL_REGEX.test(email)) {
    return res.status(400).json({
      ok: false,
      code: "INVALID_EMAIL",
      error: "Please enter a valid email address.",
    });
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error("Missing RESEND_API_KEY environment variable");
    return res.status(500).json({
      ok: false,
      code: "EMAIL_NOT_CONFIGURED",
      error: "Email service is not configured yet.",
    });
  }

  const to = parseRecipients();
  const from = (process.env.RESEND_FROM_EMAIL || DEFAULT_FROM).trim();
  const submittedAt = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Dubai",
  }).format(new Date());

  const subject = name
    ? `OLÉ Owner Inquiry — ${name}`
    : `OLÉ Owner Inquiry — ${phone || email}`;

  const safeName = name ? escapeHtml(name) : "Not provided";
  const safePhone = phone
    ? `<a href="tel:${escapeHtml(phone.replace(/[^\d+]/g, ""))}" style="color:#0E5A36;text-decoration:none;">${escapeHtml(phone)}</a>`
    : "Not provided";
  const safeEmail = email
    ? `<a href="mailto:${escapeHtml(email)}" style="color:#0E5A36;text-decoration:none;">${escapeHtml(email)}</a>`
    : "Not provided";
  const safeNote = note
    ? escapeHtml(note).replace(/\r?\n/g, "<br />")
    : "No note added.";

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#f8fafc;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
      <div style="background:linear-gradient(90deg,#10B981,#0B132B,#D90429);height:6px;"></div>
      <div style="padding:24px 28px;background:#0B132B;color:#ffffff;">
        <h2 style="margin:0;font-size:20px;">New Owner Contact Request</h2>
        <p style="margin:6px 0 0;font-size:13px;color:#cbd5e1;">Submitted from OLÉ Owners Page (${escapeHtml(lang.toUpperCase())}) • ${escapeHtml(submittedAt)} UAE</p>
      </div>
      <div style="padding:24px 28px;background:#ffffff;color:#0f172a;font-size:14px;line-height:1.6;">
        <table style="width:100%;border-collapse:collapse;">
          <tr>
            <td style="padding:8px 0;color:#64748b;width:110px;vertical-align:top;"><strong>Name</strong></td>
            <td style="padding:8px 0;">${safeName}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;color:#64748b;vertical-align:top;"><strong>Phone</strong></td>
            <td style="padding:8px 0;">${safePhone}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;color:#64748b;vertical-align:top;"><strong>Email</strong></td>
            <td style="padding:8px 0;">${safeEmail}</td>
          </tr>
          <tr>
            <td style="padding:8px 0;color:#64748b;vertical-align:top;"><strong>Note</strong></td>
            <td style="padding:8px 0;">${safeNote}</td>
          </tr>
        </table>
      </div>
      <div style="padding:14px 28px;background:#f1f5f9;color:#64748b;font-size:12px;">
        OLÉ Sports • ole.ae
      </div>
    </div>
  `.trim();

  const text = [
    "New Owner Contact Request (OLÉ Owners Page)",
    `Submitted: ${submittedAt} UAE (${lang.toUpperCase()})`,
    "",
    `Name: ${name || "Not provided"}`,
    `Phone: ${phone || "Not provided"}`,
    `Email: ${email || "Not provided"}`,
    `Note: ${note || "No note added."}`,
  ].join("\n");

  const payload = {
    from,
    to,
    subject,
    html,
    text,
  };
  if (email) {
    payload.reply_to = email;
  }

  try {
    const resendResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!resendResponse.ok) {
      const errorDetails = await resendResponse.text();
      console.error("Resend API error:", resendResponse.status, errorDetails);
      return res.status(502).json({
        ok: false,
        code: "EMAIL_SEND_FAILED",
        error: "Failed to send message. Please try again later.",
      });
    }

    const data = await resendResponse.json();
    return res.status(200).json({ ok: true, id: data.id });
  } catch (err) {
    console.error("Contact API unexpected error:", err);
    return res.status(500).json({
      ok: false,
      code: "EMAIL_SEND_FAILED",
      error: "Failed to send message. Please try again later.",
    });
  }
};
