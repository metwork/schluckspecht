// Anmeldung mit einem Passwort. Das Cookie enthält nur Ablaufzeit und Signatur,
// deshalb überstehen Anmeldungen einen Neustart ohne Datenbank. Ein neues
// Passwort meldet alle Geräte ab.
import { createHash, createHmac, scryptSync, timingSafeEqual } from 'node:crypto';

const COOKIE = 'schluckspecht';
const SESSION_LENGTH = 30 * 24 * 60 * 60_000;
const FREE_ATTEMPTS = 5;
const MAX_DELAY = 15 * 60_000;
export const MIN_PASSWORD_LENGTH = 12;

const digest = (text) => createHash('sha256').update(text).digest();

export function createAuth({ password, now = Date.now }) {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`APP_PASSWORD braucht mindestens ${MIN_PASSWORD_LENGTH} Zeichen.`);
  }
  const key = scryptSync(password, 'schluckspecht-session', 32);
  const expected = digest(password);
  const sign = (until) => createHmac('sha256', key).update(String(until)).digest('base64url');
  let failures = 0;
  let blockedUntil = 0;

  return {
    signedIn(req) {
      const value = req.headers.cookie
        ?.split('; ')
        .find((part) => part.startsWith(`${COOKIE}=`))
        ?.slice(COOKIE.length + 1);
      const [until, signature = ''] = (value ?? '').split('.');
      const given = Buffer.from(signature);
      const wanted = Buffer.from(sign(until));
      return given.length === wanted.length && timingSafeEqual(given, wanted) && Number(until) > now();
    },

    // Liefert das Cookie oder eine Fehlermeldung. Nach fünf Fehlversuchen
    // verdoppelt sich die Wartezeit mit jedem weiteren, bis 15 Minuten.
    login(given, secure) {
      if (now() < blockedUntil) {
        const minutes = Math.ceil((blockedUntil - now()) / 60_000);
        return { status: 429, error: `Zu viele Fehlversuche. Warte ${minutes === 1 ? 'eine Minute' : `${minutes} Minuten`}.` };
      }
      if (!timingSafeEqual(digest(given), expected)) {
        failures++;
        if (failures >= FREE_ATTEMPTS) blockedUntil = now() + Math.min(1000 * 2 ** (failures - FREE_ATTEMPTS), MAX_DELAY);
        return { status: 403, error: 'Das Passwort ist falsch.' };
      }
      failures = 0;
      const until = now() + SESSION_LENGTH;
      const attributes = `Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_LENGTH / 1000}${secure ? '; Secure' : ''}`;
      return { cookie: `${COOKIE}=${until}.${sign(until)}; ${attributes}` };
    },
  };
}
