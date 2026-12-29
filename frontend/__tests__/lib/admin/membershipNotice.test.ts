import { newClubNotice } from '../../../lib/admin/membershipNotice';

describe('newClubNotice', () => {
  it('inclut le nom du club dans le message', () => {
    expect(newClubNotice('Club Démo')).toBe('Vous rejoignez aussi le club Club Démo.');
  });
});
