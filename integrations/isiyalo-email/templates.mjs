/** Minimal administrative email only. Clinical/intake data must never be passed here. */
export const TEMPLATE_VERSION = '1';
export const BRAND = Object.freeze({
  name: 'Isiyalo Wellness Centre',
  logoUrl: 'https://spirit2k5.co.za/previews/isiyalo/assets/isiyalo-logo.png',
  phone: '081 346 8914',
  phoneUrl: 'tel:+27813468914',
});

const definitions = {
  test: ['noreply', 'Email delivery test', 'Your email delivery test', 'This is a delivery test from Isiyalo Wellness Centre. No appointment or account change has been made.'],
  welcome: ['noreply', 'Welcome to Isiyalo Wellness Centre', 'A warm welcome', 'Welcome to Isiyalo Wellness Centre. Our team is here to help you understand the next steps. Creating an account does not confirm an appointment.'],
  booking_requested: ['bookings', 'We received your booking request', 'Your request is with our team', 'We have received your booking request for review. Your appointment is not confirmed. Our team will contact you about availability and the next steps.'],
  booking_approved: ['bookings', 'An update on your booking request', 'Your request has been approved', 'Your booking request has been approved for the next stage. Our team will arrange the appointment details with you. Please wait for a separate appointment confirmation.'],
  booking_declined: ['bookings', 'An update on your booking request', 'Please contact our team', 'We are unable to proceed with this booking request. Please call the centre to discuss available options. No appointment has been confirmed through this request.'],
  practitioner_assigned: ['bookings', 'Your practitioner assignment', 'The next step in arranging your care', 'A practitioner has been assigned to your request. Our team will contact you to arrange the next steps. This assignment does not confirm an appointment time.'],
  appointment_confirmed: ['bookings', 'Your appointment is confirmed', 'Your appointment is confirmed', 'Your appointment has been confirmed by the centre. Please check the details below and call us if anything needs attention.'],
  rescheduled: ['bookings', 'Your appointment has been rescheduled', 'Your updated appointment', 'The centre has rescheduled your appointment. The updated details are below. Please call us if you need help with this change.'],
  cancelled: ['bookings', 'Your appointment has been cancelled', 'Your appointment cancellation', 'Your appointment has been cancelled. If you would like to arrange another appointment, please call the centre.'],
  reminder: ['bookings', 'A reminder about your appointment', 'Your appointment reminder', 'This is a reminder about your upcoming appointment. Please check the details below and call the centre if you need assistance.'],
  completed: ['bookings', 'An update on your appointment', 'Your appointment record has been updated', 'The centre has marked your appointment as completed. If this does not match your experience, please contact our team.'],
  follow_up: ['bookings', 'A follow-up from Isiyalo Wellness Centre', 'Here when you need the next step', 'If you would like help arranging a follow-up appointment, please contact the centre. A follow-up appointment has not been booked by this email.'],
  practitioner_invited: ['notifications', 'An invitation from Isiyalo Wellness Centre', 'Your practitioner invitation', 'You have been invited to join Isiyalo Wellness Centre as a practitioner. Contact the administration team about the next steps. Account access and approval are handled separately.'],
  practitioner_approved: ['notifications', 'Your practitioner application has been approved', 'Welcome to our practitioner network', 'Your practitioner application has been approved by the centre. Please contact the administration team if you need help with the next steps.'],
  client_assigned: ['notifications', 'A client assignment needs your attention', 'A new client assignment', 'A client has been assigned to you by the centre. Review the assignment through your usual secure staff access. This email does not contain client intake or clinical information.'],
  appointment_assigned: ['notifications', 'An appointment has been assigned to you', 'Your appointment assignment', 'The centre has assigned an appointment to you. Check the administrative details below and review the record through your usual secure staff access.'],
  practitioner_booking_requested: ['notifications', 'A booking request needs your response', 'A booking request is waiting for your response', 'A booking request is waiting for your response. Review it through your usual secure staff access before accepting or declining. A request does not confirm an appointment.'],
  practitioner_appointment_cancelled: ['notifications', 'An assigned appointment has been cancelled', 'An appointment cancellation', 'An appointment assigned to you has been cancelled. Review the updated record through your usual secure staff access.'],
  admin_announcement: ['notifications', 'An administration update from Isiyalo', 'An update for our team', 'A centre administration update is available. Please review it through your usual secure staff access or contact the administration team.'],
  admin_booking_accepted: ['admin', 'A booking request has been accepted', 'Booking request accepted', 'The practitioner has accepted the booking request. Review the confirmed room appointment through your secure staff access.'],
  admin_booking_declined: ['admin', 'A booking request has been declined', 'Booking request declined', 'The practitioner has declined the booking request. Review it through your secure staff access and arrange the next steps.'],
  admin_booking_requested: ['admin', 'A booking request needs review', 'New booking request', 'A booking request has been received. Review the record through your usual secure staff access and arrange the next steps. A request is not a confirmed appointment.'],
  admin_contact_enquiry: ['admin', 'A contact enquiry needs review', 'New contact enquiry', 'A contact enquiry has been received. Review the record through your usual secure staff access. Do not forward enquiry content through email.'],
  admin_client_registered: ['admin', 'A client registration needs review', 'New client registration', 'A client registration has been received. Review the record through your usual secure staff access. Registration does not confirm an appointment.'],
  admin_practitioner_registered: ['admin', 'A practitioner registration needs review', 'New practitioner registration', 'A practitioner registration has been received. Review the application through your usual secure staff access. Registration does not grant practitioner approval.'],
  admin_delivery_failed: ['admin', 'An email delivery needs attention', 'Email delivery needs attention', 'An email delivery could not be completed. Review the delivery record through your usual secure staff access before taking further action.'],
  security_notification: ['noreply', 'A security update for your Isiyalo account', 'Please review your account security', 'A security event affecting your account needs your attention. Review your account through your usual secure access. If you do not recognise the activity, call the centre. Never share your password or one-time codes.'],
};

// Explicit lifecycle names used by client delivery history; retain earlier preview keys.
definitions.appointment_rescheduled=definitions.rescheduled;
definitions.appointment_cancelled=definitions.cancelled;
definitions.appointment_reminder=definitions.reminder;
definitions.practitioner_appointment_reminder=['notifications','A reminder about your assigned appointment','Your assigned appointment reminder','An appointment assigned to you starts within the next 24 hours. Review the administrative details through your secure staff access.'];

export const EMAIL_CATEGORIES = Object.freeze(Object.keys(definitions));
const allowedKeys = new Set(['reference', 'recipientName', 'startsAt', 'practitionerName', 'actionUrl']);

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function safeText(value, key, maxLength) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || value.length > maxLength || /[\u0000-\u001f\u007f\u2028\u2029]/u.test(value)) {
    throw new TypeError(`Invalid ${key}`);
  }
  return value.trim();
}

/** No query/fragment, encoded paths or credential URLs: an email must not carry a redirect destination. */
export function validateActionUrl(value) {
  if (value === undefined || value === null || value === '') return '';
  const raw = safeText(value, 'actionUrl', 500);
  if (raw !== value || !raw.startsWith('https://') || /[\\%?#]/u.test(raw)) throw new TypeError('Invalid actionUrl');
  let url;
  try { url = new URL(raw); } catch { throw new TypeError('Invalid actionUrl'); }
  if (url.username || url.password || url.port || !/^\/[A-Za-z0-9_./-]*$/u.test(url.pathname) || url.pathname.includes('//')) throw new TypeError('Invalid actionUrl');
  const allowed = url.origin === 'https://isiyalowellness.co.za'
    || (url.origin === 'https://spirit2k5.co.za' && url.pathname.startsWith('/previews/isiyalo/'));
  // URL parsing normalises dot segments, so reject them in the original input as well.
  if (!allowed || /(?:^|\/)\.{1,2}(?:\/|$)/u.test(raw.slice('https://'.length))) throw new TypeError('Invalid actionUrl');
  return url.href;
}

function formatStartsAt(value) {
  if (value === undefined || value === null || value === '') return '';
  const raw = safeText(value, 'startsAt', 40);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/u.test(raw)) throw new TypeError('Invalid startsAt');
  const [year, month, day] = raw.slice(0, 10).split('-').map(Number);
  const calendarDate = new Date(0);
  calendarDate.setUTCFullYear(year, month - 1, day);
  if (calendarDate.getUTCFullYear() !== year || calendarDate.getUTCMonth() !== month - 1 || calendarDate.getUTCDate() !== day || Number(raw.slice(11, 13)) > 23 || Number(raw.slice(14, 16)) > 59 || Number(raw.slice(17, 19)) > 59) throw new TypeError('Invalid startsAt');
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) throw new TypeError('Invalid startsAt');
  return `${new Intl.DateTimeFormat('en-ZA', { timeZone: 'Africa/Johannesburg', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date)} (SAST, UTC+02:00)`;
}

function emailShell(title, preheader, contentHtml) {
  return `<!doctype html>
<html lang="en-ZA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(title)}</title>
<style>body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}table{border-collapse:collapse}img{border:0;outline:none;text-decoration:none}@media(max-width:620px){.email-shell{width:100%!important}.email-content{padding:26px 22px!important}.email-heading{font-size:26px!important;line-height:34px!important}.email-outer{padding:16px 8px!important}}</style></head>
<body style="margin:0;padding:0;background-color:#efefed;color:#242424;font-family:Arial,Helvetica,sans-serif">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#efefed"><tr><td class="email-outer" align="center" style="padding:32px 12px">
<table role="presentation" width="600" class="email-shell" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid #dcded8">
<tr><td align="center" bgcolor="#171717" style="padding:20px 24px 23px;background-color:#171717;color:#ffffff"><img src="${BRAND.logoUrl}" alt="Isiyalo Wellness Centre" width="110" height="115" style="display:block;width:110px;height:115px;margin:0 auto"><p style="margin:8px 0 0;color:#c9deb0;font-size:12px;line-height:18px;letter-spacing:1px">ROOTED IN COMMUNITY. GUIDED BY CARE.</p></td></tr>
<tr><td class="email-content" style="padding:32px 36px;font-size:16px;line-height:25px;overflow-wrap:anywhere;word-break:break-word">${contentHtml}</td></tr>
<tr><td style="padding:22px 28px;border-top:1px solid #e2e5dd;background-color:#f5f6f2;text-align:center;color:#555b51;font-size:12px;line-height:19px"><strong style="color:#242424">Isiyalo Wellness Centre</strong><br>36204 Copper Street, Protea Glen, Johannesburg<br><a href="${BRAND.phoneUrl}" style="color:#34492b;text-decoration:underline">Call ${BRAND.phone}</a><p style="margin:12px 0 0">Please keep medical, counselling and other sensitive information out of email. Contact the centre for the appropriate secure process.</p></td></tr>
</table></td></tr></table></body></html>`;
}

/** Rendering never authorises delivery or proves a booking/account transition. The backend must gate both. */
export function renderEmail(category, data = {}) {
  if (!Object.hasOwn(definitions, category)) throw new TypeError('Unknown email category');
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new TypeError('Invalid email data');
  for (const key of Object.keys(data)) if (!allowedKeys.has(key)) throw new TypeError(`Unsupported email data field: ${key}`);
  const reference = safeText(data.reference, 'reference', 120);
  const recipientName = safeText(data.recipientName, 'recipientName', 100);
  const practitionerName = safeText(data.practitionerName, 'practitionerName', 100);
  const startsAt = formatStartsAt(data.startsAt);
  const actionUrl = validateActionUrl(data.actionUrl);
  const [role, subject, title, body] = definitions[category];
  // Fixed subjects prevent metadata and CRLF from reaching message headers.
  const subjectLine = `${subject} | Isiyalo`;
  const greeting = recipientName ? `Hello ${recipientName},` : 'Hello,';
  const details = [['Reference', reference], ['Date and time', startsAt], ['Practitioner', practitionerName]].filter(([, value]) => value);
  const detailsHtml = details.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0;border-top:1px solid #dfe4d8;border-bottom:1px solid #dfe4d8;background-color:#f5f6f2">${details.map(([label, value]) => `<tr><td width="110" valign="top" style="padding:9px 12px;font-size:13px;line-height:21px;color:#58624f">${label}</td><td valign="top" style="padding:9px 12px 9px 0;font-size:14px;line-height:21px;color:#242424;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(value)}</td></tr>`).join('')}</table>` : '';
  const actionHtml = actionUrl ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0"><tr><td bgcolor="#242424" style="background-color:#242424;border-radius:5px"><a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:13px 22px;color:#ffffff;font-weight:bold;text-decoration:none;font-size:15px;line-height:22px">View the update</a></td></tr></table><p style="margin:0 0 20px;font-size:12px;line-height:18px;overflow-wrap:anywhere;word-break:break-word">If the button does not open, copy this address into your browser:<br><a href="${escapeHtml(actionUrl)}" style="color:#34492b">${escapeHtml(actionUrl)}</a></p>` : '';
  const content = `<p style="margin:0 0 16px;color:#556548;font-size:12px;line-height:18px;letter-spacing:1px">ISIYALO WELLNESS CENTRE</p><h1 class="email-heading" style="margin:0 0 22px;font-size:30px;line-height:38px;font-weight:500;color:#202020">${escapeHtml(title)}</h1><p style="margin:0 0 16px">${escapeHtml(greeting)}</p><p style="margin:0 0 18px">${escapeHtml(body)}</p>${detailsHtml}${actionHtml}<p style="margin:22px 0 0">With care,<br><strong>The Isiyalo team</strong></p>`;
  const text = [BRAND.name, title, '', greeting, '', body, ...(details.length ? ['', ...details.map(([label, value]) => `${label}: ${value}`)] : []), ...(actionUrl ? ['', `View the update: ${actionUrl}`] : []), '', 'With care,', 'The Isiyalo team', '', '36204 Copper Street, Protea Glen, Johannesburg', `Call ${BRAND.phone}`, '', 'Please keep medical, counselling and other sensitive information out of email. Contact the centre for the appropriate secure process.'].join('\n');
  return { subject: subjectLine, html: emailShell(subjectLine, body, content), text, from: `${BRAND.name} <${role}@isiyalowellness.co.za>` };
}

// Used only by the local auth template builder. Auth links are supplied by Supabase Go templates.
export function renderAuthShell(title, bodyHtml) {
  return emailShell(title, title, `<p style="margin:0 0 16px;color:#556548;font-size:12px;line-height:18px;letter-spacing:1px">ACCOUNT SECURITY</p><h1 class="email-heading" style="margin:0 0 22px;font-size:30px;line-height:38px;font-weight:500;color:#202020">${escapeHtml(title)}</h1>${bodyHtml}<p style="margin:22px 0 0">With care,<br><strong>The Isiyalo team</strong></p>`);
}
