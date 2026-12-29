import { readFileSync } from 'fs';
import { join } from 'path';
import { GUEST_EMAIL_DOMAIN, isGuestEmail } from '@/lib/booking/guests';

it('le domaine des invités est le même que côté backend', () => {
  const backend = readFileSync(
    join(process.cwd(), '..', 'backend', 'src', 'utils', 'guests.ts'), 'utf8',
  );
  expect(backend).toContain(`'${GUEST_EMAIL_DOMAIN}'`);
});

it('reconnaît un invité, et seulement un invité', () => {
  expect(isGuestEmail(`invite-a@${GUEST_EMAIL_DOMAIN}`)).toBe(true);
  expect(isGuestEmail(`INVITE-A@${GUEST_EMAIL_DOMAIN.toUpperCase()}`)).toBe(true);
  expect(isGuestEmail('jean@example.com')).toBe(false);
  expect(isGuestEmail(null)).toBe(false);
});
