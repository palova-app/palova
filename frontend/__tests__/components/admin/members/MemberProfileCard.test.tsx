import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import { MemberProfileCard } from '../../../../components/admin/members/MemberProfileCard';
import type { MemberHistory } from '../../../../lib/api';

const MEMBER: MemberHistory['member'] = {
  userId: 'u1', firstName: 'Jean', lastName: 'Dupont', pseudo: null, email: 'jean@test.fr',
  phone: null, avatarUrl: null, isSubscriber: false, membershipNo: null,
  status: 'ACTIVE', watch: false, hasActivePackage: false, since: '2026-01-01',
  membershipId: 'm1', birthDate: null, sex: null,
  address: null, postalCode: null, city: null,
  staffRole: null, isCoach: false, isReferee: false, isOrganizer: false, note: null,
};

function renderCard() {
  const onSave = jest.fn().mockResolvedValue(undefined);
  render(
    <ThemeProvider>
      <MemberProfileCard member={MEMBER} onSave={onSave} error={null} />
    </ThemeProvider>,
  );
  return { onSave };
}

// Miroir de updateMembership (backend) : un compte garde toujours un prénom et un nom, jamais
// vide. Sans ce contrôle, effacer le champ puis Enregistrer retombait sur le générique
// « Vérifiez les champs saisis. » (voir MemberHistory.test.tsx) sans dire lequel des deux.
describe('MemberProfileCard — prénom/nom ne peuvent pas être vides', () => {
  it('prénom vidé : message précis, bouton désactivé, pas d’appel', () => {
    const { onSave } = renderCard();
    fireEvent.change(screen.getByLabelText('Prénom'), { target: { value: '' } });
    expect(screen.getByText('Le prénom ne peut pas être vide.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(onSave).not.toHaveBeenCalled();
  });

  it('nom vidé : message précis', () => {
    renderCard();
    fireEvent.change(screen.getByLabelText('Nom'), { target: { value: '   ' } });
    expect(screen.getByText('Le nom ne peut pas être vide.')).toBeInTheDocument();
  });

  it('champs intacts : pas de message, l’enregistrement part', async () => {
    const { onSave } = renderCard();
    fireEvent.change(screen.getByLabelText('Téléphone'), { target: { value: '0600000000' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ firstName: 'Jean', lastName: 'Dupont', phone: '0600000000' })));
  });
});
