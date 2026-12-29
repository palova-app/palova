import { GUEST_EMAIL_DOMAIN, guestEmail, isGuestEmail } from '../guests';
import { isUndeliverable } from '../../email/mailer';

describe('invités', () => {
  it('fabrique une adresse sur un domaine réservé (RFC 2606, ne peut appartenir à personne)', () => {
    expect(GUEST_EMAIL_DOMAIN.endsWith('.invalid')).toBe(true);
    expect(guestEmail('abc123')).toBe(`invite-abc123@${GUEST_EMAIL_DOMAIN}`);
  });

  it('reconnaît ses propres adresses, casse et espaces compris', () => {
    expect(isGuestEmail(` INVITE-X@${GUEST_EMAIL_DOMAIN.toUpperCase()} `)).toBe(true);
    expect(isGuestEmail('jean@example.com')).toBe(false);
    expect(isGuestEmail(null)).toBe(false);
    expect(isGuestEmail('')).toBe(false);
  });

  it('le transport refuse ce domaine (aucun rebond possible)', () => {
    expect(isUndeliverable(guestEmail('abc123'))).toBe(true);
  });

  it('une adresse ordinaire reste délivrable', () => {
    expect(isUndeliverable('jean@example.com')).toBe(false);
  });
});
