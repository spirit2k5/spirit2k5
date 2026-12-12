import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BRAND, EMAIL_CATEGORIES, TEMPLATE_VERSION, renderEmail, validateActionUrl } from '../../templates.mjs';

test('all 25 categories produce branded HTML, plain text and one of the four fixed sender roles', () => {
  assert.equal(TEMPLATE_VERSION, '1');
  assert.equal(EMAIL_CATEGORIES.length, 25);
  for (const category of EMAIL_CATEGORIES) {
    const email = renderEmail(category, { reference: 'REF-123', recipientName: 'Recipient', startsAt: '2027-01-14T08:00:00Z', practitionerName: 'Practitioner' });
    assert.match(email.from, /^Isiyalo Wellness Centre <(?:noreply|bookings|notifications|admin)@isiyalowellness\.co\.za>$/);
    assert.match(email.html, /role="presentation"/);
    assert.ok(email.html.includes(BRAND.logoUrl));
    assert.ok(email.html.includes(BRAND.phoneUrl));
    assert.ok(email.text.includes('REF-123'));
    assert.ok(email.text.includes('10:00 (SAST, UTC+02:00)'));
    assert.ok(!email.text.includes('<table'));
    assert.ok(!email.html.includes('View the update'));
    assert.ok(!/[\r\n]/u.test(email.subject));
  }
});

test('unknown categories, unapproved fields and header/control injection are rejected', () => {
  for (const category of ['unknown', '__proto__', 'constructor']) assert.throws(() => renderEmail(category), TypeError);
  for (const data of [null, [], { diagnosis: 'private' }, { message: 'private' }, { recipientName: 'A\r\nBcc: attacker' }, { reference: 'A\nB' }, { practitionerName: '\u0000private' }, { reference: 'a'.repeat(121) }]) assert.throws(() => renderEmail('test', data), TypeError);
});

test('recipient and metadata are escaped in HTML and cannot alter fixed subjects', () => {
  const email = renderEmail('booking_requested', { recipientName: '<img src=x onerror=alert(1)>', reference: 'A&B"\'<>', practitionerName: '<script>bad()</script>' });
  assert.ok(!email.html.includes('<script>'));
  assert.ok(!email.html.includes('<img src=x'));
  assert.ok(email.html.includes('&lt;script&gt;bad()&lt;/script&gt;'));
  assert.ok(email.html.includes('A&amp;B&quot;&#39;&lt;&gt;'));
  assert.equal(email.subject, renderEmail('booking_requested').subject);
  assert.ok(email.text.includes('<script>bad()</script>'));
});

test('action URLs accept only HTTPS exact allowed domains with safe paths', () => {
  for (const url of ['https://isiyalowellness.co.za/', 'https://isiyalowellness.co.za/account', 'https://spirit2k5.co.za/previews/isiyalo/client.html']) {
    assert.equal(validateActionUrl(url), url);
    const email = renderEmail('test', { actionUrl: url });
    assert.ok(email.html.includes(`href="${url}"`));
    assert.ok(email.text.includes(url));
  }
  for (const url of ['javascript:alert(1)', 'http://isiyalowellness.co.za/', 'https://isiyalowellness.co.za.evil.example/', 'https://isiyalowellness.co.za@evil.example/', 'https://evil@isiyalowellness.co.za/', 'https://isiyalowellness.co.za:444/', 'https://spirit2k5.co.za/elsewhere/', 'https://spirit2k5.co.za/previews/isiyalo-evil/', 'https://spirit2k5.co.za/previews/isiyalo/../elsewhere/', 'https://isiyalowellness.co.za/redirect?next=https://evil.example/', 'https://isiyalowellness.co.za/%2f%2fevil.example', 'https://isiyalowellness.co.za/\\evil.example', 'https://isiyalowellness.co.za/#https://evil.example/', 'https://isiyalowellness.co.za//evil.example/', ' https://isiyalowellness.co.za/', 'https://isiyalowellness.co.za/\n']) assert.throws(() => validateActionUrl(url), TypeError, url);
});

test('timestamps require an explicit timezone and show South African local time', () => {
  for (const startsAt of ['tomorrow', '2027-01-14T08:00:00', 'not-a-date', '2027-99-99T88:00:00Z', '2027-02-29T10:00:00Z', '2027-02-30T10:00:00Z', '2027-01-14T24:00:00Z']) assert.throws(() => renderEmail('test', { startsAt }), TypeError);
  assert.match(renderEmail('test', { startsAt: '2027-01-14T10:00:00+02:00' }).text, /10:00 \(SAST, UTC\+02:00\)/);
});

test('pending and approval messages do not declare appointment confirmation', () => {
  assert.match(renderEmail('booking_requested').text, /appointment is not confirmed/);
  assert.match(renderEmail('booking_approved').text, /wait for a separate appointment confirmation/);
  assert.match(renderEmail('practitioner_assigned').text, /does not confirm an appointment time/);
  assert.match(renderEmail('practitioner_booking_requested').text, /waiting for your response/);
  assert.match(renderEmail('appointment_confirmed').text, /appointment has been confirmed by the centre/);
});

test('eight auth templates preserve provider Go links, fixed subjects, and separate plain text sources', async () => {
  const manifest = JSON.parse(await readFile(new URL('../auth/config.json', import.meta.url), 'utf8'));
  assert.equal(Object.keys(manifest.templates).length, 8);
  assert.equal(manifest.replyTo, null);
  assert.match(manifest.deploymentBlocker, /no verified account\/callback routes/);
  for (const [key, config] of Object.entries(manifest.templates)) {
    const html = await readFile(new URL(`../${config.htmlFile}`, import.meta.url), 'utf8');
    const text = await readFile(new URL(`../${config.plainTextSourceFile}`, import.meta.url), 'utf8');
    assert.ok(!/[\r\n]/u.test(config.subject));
    assert.ok(html.includes(BRAND.logoUrl));
    assert.ok(!html.includes('/auth/callback'));
    assert.ok(!html.includes('.RedirectTo'));
    assert.ok(!html.includes('.Data'));
    assert.ok(!text.includes('<table'));
    if (['confirmation', 'invite', 'magic_link', 'recovery', 'email_change'].includes(key)) {
      assert.ok(html.includes('href="{{ .ConfirmationURL }}"'));
      assert.ok(text.includes('{{ .ConfirmationURL }}'));
    }
    if (key === 'reauthentication') assert.ok(html.includes('{{ .Token }}'));
  }
});
