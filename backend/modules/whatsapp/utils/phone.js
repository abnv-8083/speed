/**
 * Phone number normalization utilities for WhatsApp & CRM customer matching.
 * Normalizes formats such as:
 *   "9876543210", "09876543210", "+91 98765-43210", "919876543210", "00919876543210"
 * into canonical WhatsApp Cloud API digits ("919876543210") and E.164 ("+919876543210").
 */

function getDefaultCountryCode() {
  const cc = (process.env.WHATSAPP_DEFAULT_COUNTRY_CODE || '91').replace(/\D/g, '');
  return cc || '91';
}

function normalizePhone(raw) {
  if (!raw) return { digits: '', e164: '', last10: '' };
  let str = String(raw).trim();
  const hasPlus = str.startsWith('+');
  let digits = str.replace(/\D/g, '');
  if (!digits) return { digits: '', e164: '', last10: '' };

  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  const defaultCC = getDefaultCountryCode();

  // Local 11-digit number with leading 0 (e.g. 09876543210)
  if (!hasPlus && digits.length === 11 && digits.startsWith('0')) {
    digits = `${defaultCC}${digits.slice(1)}`;
  } else if (!hasPlus && digits.length === 10) {
    // 10-digit local number -> prepend default country code
    digits = `${defaultCC}${digits}`;
  }

  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
  return {
    digits,
    e164: digits ? `+${digits}` : '',
    last10,
  };
}

/**
 * Returns candidate strings/patterns to match legacy un-normalized Customer.phone values.
 */
function phoneLookupVariants(raw) {
  const { digits, e164, last10 } = normalizePhone(raw);
  const set = new Set();
  if (raw && String(raw).trim()) set.add(String(raw).trim());
  if (digits) set.add(digits);
  if (e164) set.add(e164);
  if (last10 && last10.length === 10) {
    set.add(last10);
    set.add(`0${last10}`);
    set.add(`+${getDefaultCountryCode()}${last10}`);
    set.add(`${getDefaultCountryCode()}${last10}`);
  }
  return Array.from(set);
}

module.exports = {
  getDefaultCountryCode,
  normalizePhone,
  phoneLookupVariants,
};
