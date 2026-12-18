/**
 * Canonicalizes Pakistani and international phone numbers so formatting variants
 * (e.g. "0300-4128901", "0300 412 8901", "00923004128901", "+92 300-4128901")
 * always map to the same unique CRM key ("+923004128901").
 */
export function normalizePhone(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D+/g, '');
  if (!digits) return '';

  // Pakistan local mobile/landline conventions
  if (digits.startsWith('0092') && digits.length >= 13) {
    return `+92${digits.slice(4)}`;
  }
  if (digits.startsWith('92') && digits.length === 12) {
    return `+${digits}`;
  }
  if (digits.startsWith('03') && digits.length === 11) {
    return `+92${digits.slice(1)}`;
  }
  if (digits.startsWith('0') && digits.length >= 10 && digits.length <= 11 && !hasPlus) {
    return `+92${digits.slice(1)}`;
  }
  return hasPlus ? `+${digits}` : digits;
}
