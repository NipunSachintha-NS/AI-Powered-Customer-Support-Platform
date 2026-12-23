/**
 * The rule every model instruction ends its rules with. Without it the model
 * sometimes slips words of another language into English text, even when
 * everyone wrote in English.
 */
export const ENGLISH_ONLY =
  '- Write only in English, even when the customer or an article uses another language, and never mix in words from other languages. Keep names, order numbers and error codes exactly as written.';
