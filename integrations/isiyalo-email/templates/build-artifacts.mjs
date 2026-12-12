import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { BRAND, escapeHtml, renderAuthShell, renderEmail } from '../templates.mjs';

const base = new URL('./', import.meta.url);
const authTemplates = [
  { key: 'confirmation', title: 'Confirm your email address', paragraphs: ['Confirm this email address to continue setting up your Isiyalo account. Email confirmation does not approve practitioner access or confirm an appointment.'], action: 'Confirm email address', caution: 'If you did not create an account, you can ignore this email.' },
  { key: 'invite', title: 'You are invited to Isiyalo', paragraphs: ['You have been invited to set up an Isiyalo account. Follow the secure invitation link to continue. Any practitioner approval is handled separately by the centre.'], action: 'Accept invitation', caution: 'If you were not expecting this invitation, call the centre before continuing.' },
  { key: 'magic_link', title: 'Your secure sign-in link', paragraphs: ['Use the link below to sign in to your Isiyalo account. Keep this link private and use it only if you requested it.'], action: 'Sign in securely', caution: 'If you did not request this email, you can ignore it. Never forward this sign-in link.' },
  { key: 'recovery', title: 'Reset your password', paragraphs: ['We received a request to reset the password for your Isiyalo account. Use the secure link below to continue.'], action: 'Reset password', caution: 'If you did not request a password reset, do not use this link. Call the centre if you are concerned about your account.' },
  { key: 'email_change', title: 'Confirm your email change', paragraphs: ['A change to your Isiyalo account email address has been requested. Use this secure link to confirm the email change.'], action: 'Confirm email change', caution: 'If you did not request this change, do not use this link. Call the centre as soon as possible.' },
  { key: 'reauthentication', title: 'Your account verification code', paragraphs: ['Use this one-time code to verify your identity for the account action you requested.'], token: true, caution: 'If you did not request this code, do not share it or use it. The centre will never ask you to disclose a one-time code.' },
  { key: 'password_changed_notification', title: 'Your password was changed', paragraphs: ['The password for your Isiyalo account has been changed.'], caution: 'If you did not make this change, contact the centre immediately and reset your password through your usual secure account access.', enabledSetting: 'mailer_notifications_password_changed_enabled' },
  { key: 'email_changed_notification', title: 'Your account email address was changed', paragraphs: ['The email address for your Isiyalo account has been changed.'], caution: 'If you did not make this change, contact the centre immediately. Do not share passwords or one-time codes.', enabledSetting: 'mailer_notifications_email_changed_enabled' },
];

await mkdir(new URL('auth/', base), { recursive: true });
await mkdir(new URL('previews/', base), { recursive: true });
const manifest = {
  schemaVersion: 1,
  purpose: 'Review manifest only. File references are not a Supabase API payload. No settings are applied by this build.',
  senderName: BRAND.name,
  senderEmail: 'noreply@isiyalowellness.co.za',
  replyTo: null,
  deploymentBlocker: 'Production still serves a different older website and has no verified account/callback routes. Verify the deployed auth flow, Site URL and exact redirect allow-list before enabling these templates.',
  plainTextLimitation: 'The provider template settings expose HTML content. Companion .txt files are review sources and are not automatically installed. Verify received MIME or use a separately reviewed Send Email Hook for guaranteed custom multipart plain text.',
  templates: {},
};
for (const template of authTemplates) {
  const subject = `${template.title} | Isiyalo`;
  const paragraphs = template.paragraphs.map(paragraph => `<p style="margin:0 0 18px">${escapeHtml(paragraph)}</p>`).join('');
  const action = template.action ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0"><tr><td bgcolor="#242424" style="background-color:#242424;border-radius:5px"><a href="{{ .ConfirmationURL }}" style="display:inline-block;padding:13px 22px;font-size:15px;line-height:22px;font-weight:bold;color:#ffffff;text-decoration:none">${escapeHtml(template.action)}</a></td></tr></table><p style="font-size:12px;line-height:19px;overflow-wrap:anywhere;word-break:break-word">If the button does not open, copy this secure link into your browser:<br><a href="{{ .ConfirmationURL }}" style="color:#34492b">{{ .ConfirmationURL }}</a></p>` : '';
  const token = template.token ? '<p style="padding:18px;background-color:#f5f6f2;border:1px solid #dfe4d8;font-size:30px;line-height:38px;letter-spacing:5px;font-weight:bold;text-align:center">{{ .Token }}</p>' : '';
  const caution = `<p style="margin:20px 0 0;font-size:14px;line-height:22px;color:#555b51">${escapeHtml(template.caution)}</p>`;
  const html = renderAuthShell(template.title, `${paragraphs}${action}${token}${caution}`);
  const text = [BRAND.name, template.title, '', ...template.paragraphs, ...(template.action ? ['', `${template.action}: {{ .ConfirmationURL }}`] : []), ...(template.token ? ['', 'Verification code: {{ .Token }}'] : []), '', template.caution, '', 'With care,', 'The Isiyalo team', '', `Call ${BRAND.phone}`, '36204 Copper Street, Protea Glen, Johannesburg', '', 'Please keep medical, counselling and other sensitive information out of email.'].join('\n');
  await writeFile(new URL(`auth/${template.key}.html`, base), `${html}\n`);
  await writeFile(new URL(`auth/${template.key}.txt`, base), `${text}\n`);
  manifest.templates[template.key] = {
    subject,
    subjectSetting: `mailer_subjects_${template.key}`,
    htmlFile: `auth/${template.key}.html`,
    htmlSetting: `mailer_templates_${template.key}_content`,
    plainTextSourceFile: `auth/${template.key}.txt`,
    ...(template.enabledSetting ? { enabledSetting: template.enabledSetting, enabledByThisManifest: false } : {}),
  };
}
await writeFile(new URL('auth/config.json', base), `${JSON.stringify(manifest, null, 2)}\n`);
const samples = ['test', 'booking_requested', 'appointment_confirmed', 'practitioner_booking_requested', 'admin_booking_requested'];
for (const category of samples) {
  const email = renderEmail(category, { reference: 'PREVIEW-ONLY', startsAt: '2027-01-14T08:00:00Z' });
  await writeFile(new URL(`previews/${category}.html`, base), `${email.html}\n`);
  await writeFile(new URL(`previews/${category}.txt`, base), `${email.subject}\nFrom: ${email.from}\n\n${email.text}\n`);
}
const rows = samples.map(category => `<li><a href="${category}.html">${escapeHtml(category)}</a> · <a href="${category}.txt">plain text</a></li>`).join('');
await writeFile(new URL('previews/index.html', base), `<!doctype html><html lang="en-ZA"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Isiyalo email previews</title></head><body style="max-width:800px;margin:40px auto;padding:0 20px;font:16px/1.7 Arial,sans-serif"><h1>Isiyalo email previews</h1><p>Local review only. PREVIEW-ONLY is sample administrative data. These files do not send mail or establish appointment/account state.</p><ul>${rows}</ul><p>Eight Supabase auth templates and their plain-text review sources are listed in <a href="../auth/config.json">the auth manifest</a>.</p></body></html>\n`);
console.log(`Built 8 auth templates and ${samples.length} application previews in ${fileURLToPath(base)}`);
