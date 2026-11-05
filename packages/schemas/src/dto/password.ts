// What a new password must have. The sign-up screen ticks each rule off as it's
// met; the auth server rejects one that misses any.

export const PASSWORD_RULES = [
  { key: 'length', label: 'Al menos 8 caracteres', test: (pw: string) => [...pw].length >= 8 },
  { key: 'upper', label: 'Una letra mayúscula', test: (pw: string) => /\p{Lu}/u.test(pw) },
  { key: 'number', label: 'Un número', test: (pw: string) => /\d/.test(pw) },
  // Anything that is not a letter, a digit or a space: ! ? # $ % - _ . …
  { key: 'special', label: 'Un carácter especial (!?#$…)', test: (pw: string) => /[^\p{L}\p{N}\s]/u.test(pw) },
] as const;

export const passwordIsStrong = (pw: string) => PASSWORD_RULES.every((r) => r.test(pw));

export const WEAK_PASSWORD_MESSAGE =
  'La contraseña necesita al menos 8 caracteres, una mayúscula, un número y un carácter especial.';
