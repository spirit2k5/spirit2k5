export const POLICY_VERSION = '2026-12-04-v1';
export const CLINICAL_CONSENT_VERSION = 'tsholofelo-consent-2026-12-04-v1';
export const CONTACT_CONSENT_VERSION = 'contact-request-2026-12-04-v1';
export const CLINICAL_CONSENT = 'I understand that counselling sessions are confidential within professional and legal limits. I consent to participate in counselling services provided by Tsholofelo Counselling Services.';
export const CONTACT_CONSENT = 'I consent to Isiyalo Wellness Centre and the selected provider using the contact details I supply to respond to this enquiry. This is a request for contact, not consent to treatment or a confirmed appointment.';
export const SERVICES = ['counselling', 'clinical-psychology', 'mediation', 'parenting-plan', 'voice-of-child', 'practicecare', 'room-hire', 'community', 'workshops'];
export const PROVIDER_SERVICES = { tsholofelo: ['counselling'], umusa: ['mediation', 'parenting-plan', 'voice-of-child'], isiyalo: ['clinical-psychology', 'practicecare', 'room-hire', 'community', 'workshops'] };
export const CHALLENGES = ['Stress', 'Anxiety', 'Relationship difficulties', 'Grief/Loss', 'Emotional overwhelm', 'Family issues', 'Self-esteem challenges', 'Spiritual concerns', 'Other'];
const LIMITS = {fullName:160,dateOfBirth:10,phone:40,email:254,address:500,emergencyContactName:160,emergencyContactPhone:40,reason:3000,previousCounsellingDetails:2000,goals:3000,emotionalWellbeing:2000,medicationDetails:2000,medicalConditions:2000,otherChallenge:500,enquiry:2000,signatureName:160,signatureDate:10,website:200};
const CLINICAL_FIELDS = ['dateOfBirth','address','emergencyContactName','emergencyContactPhone','reason','previousCounselling','previousCounsellingDetails','goals','emotionalWellbeing','medication','medicationDetails','medicalConditions','otherChallenge'];
const KEYS = new Set([...Object.keys(LIMITS),'submissionId','provider','service','preferredContact','challenges','previousCounselling','medication','consent','consentVersion','termsAccepted','policyVersion']);
export class ValidationError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const fail = (code, message) => { throw new ValidationError(code, message); };
export function zaDate(now = new Date()) { return new Date(now.getTime() + 2 * 3600000).toISOString().slice(0,10); }
function validDate(value) { return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value; }
export function validatePayload(input, now = new Date()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('invalid_input','Please check the form and try again.');
  if (Object.keys(input).some(key => !KEYS.has(key))) fail('invalid_input','The form contains an unsupported field. Please refresh it.');
  const out = {};
  for (const [key,max] of Object.entries(LIMITS)) {
    const value = input[key] ?? '';
    if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value)) fail('invalid_input','One or more fields have an invalid length or format.');
    out[key] = value.trim().replace(/\r\n/g,'\n');
  }
  if (out.website) fail('invalid_input','Please check the form and try again.');
  if (typeof input.submissionId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.submissionId)) fail('invalid_reference','Please refresh the form and try again.');
  out.submissionId = input.submissionId.toLowerCase();
  if (!Object.hasOwn(PROVIDER_SERVICES,input.provider) || !PROVIDER_SERVICES[input.provider].includes(input.service)) fail('invalid_service','Please choose an available provider and service.');
  out.provider = input.provider; out.service = input.service;
  if (!['whatsapp','call','email'].includes(input.preferredContact)) fail('invalid_contact','Please choose a preferred contact method.');
  out.preferredContact = input.preferredContact;
  if (out.fullName.length < 2) fail('name_required','Please enter your full name.');
  if (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) fail('invalid_contact','Please enter a valid email address.');
  if (out.phone && !/^\+?[0-9 ()-]{7,40}$/.test(out.phone)) fail('invalid_contact','Please enter a valid phone number.');
  if (out.preferredContact === 'email' ? !out.email : !out.phone) fail('contact_required','Please provide details for your selected contact method.');
  if (out.emergencyContactPhone && !/^\+?[0-9 ()-]{7,40}$/.test(out.emergencyContactPhone)) fail('invalid_contact','Please check the emergency contact phone number.');
  if (!!out.emergencyContactName !== !!out.emergencyContactPhone) fail('invalid_emergency_contact','Provide both emergency contact name and number, or leave both empty.');
  for (const key of ['previousCounselling','medication']) {
    if (!['yes','no',''].includes(input[key] ?? '')) fail('invalid_input','Please check the yes/no selections.');
    out[key] = input[key] ?? '';
  }
  const challenges = input.challenges ?? [];
  if (!Array.isArray(challenges) || challenges.length > CHALLENGES.length || challenges.some(v => !CHALLENGES.includes(v)) || new Set(challenges).size !== challenges.length) fail('invalid_challenges','Please check the counselling selections.');
  out.challenges = challenges;
  const clinical = out.provider === 'tsholofelo' && out.service === 'counselling';
  if (!clinical && (CLINICAL_FIELDS.some(key => !!out[key]) || challenges.length)) fail('clinical_fields_not_allowed','Please use contact details only for this enquiry.');
  if (clinical) {
    if (out.otherChallenge && !challenges.includes('Other')) fail('invalid_challenges','Select Other before adding another challenge.');
    if (!validDate(out.dateOfBirth) || out.dateOfBirth > zaDate(now) || out.dateOfBirth < '1900-01-01') fail('invalid_dob','Please enter a valid date of birth.');
    const age = Number(zaDate(now).slice(0,4)) - Number(out.dateOfBirth.slice(0,4)) - (zaDate(now).slice(5) < out.dateOfBirth.slice(5) ? 1 : 0);
    if (age < 18) fail('guardian_required','Please contact the centre to arrange the appropriate guardian consent for a client under 18.');
    if (out.medication === 'yes' && !out.medicationDetails) fail('medication_details_required','Please provide medication details or contact the centre directly.');
    if (out.medication !== 'yes' && out.medicationDetails) fail('invalid_medication','Please check the medication selection.');
    if (out.previousCounselling !== 'yes' && out.previousCounsellingDetails) fail('invalid_history','Please check the previous counselling selection.');
  }
  const consentVersion = clinical ? CLINICAL_CONSENT_VERSION : CONTACT_CONSENT_VERSION;
  if (input.consent !== true || input.termsAccepted !== true) fail('acceptance_required','Please read and accept the consent and appointment policy.');
  if (input.policyVersion !== POLICY_VERSION || input.consentVersion !== consentVersion) fail('policy_changed','The consent or policy has changed. Please refresh the form and read it again.');
  const normalName = value => value.replace(/\s+/g,' ').toLocaleLowerCase('en-ZA');
  if (normalName(out.signatureName) !== normalName(out.fullName)) fail('signature_required','Type your full name as shown above to sign.');
  if (!validDate(out.signatureDate) || out.signatureDate !== zaDate(now)) fail('invalid_signature_date','Please use today’s date for your signature.');
  out.consent = true; out.termsAccepted = true; out.policyVersion = POLICY_VERSION; out.consentVersion = consentVersion;
  out.consentText = clinical ? CLINICAL_CONSENT : CONTACT_CONSENT;
  delete out.website;
  return out;
}
