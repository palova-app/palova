import { render, screen, fireEvent } from '@testing-library/react';
import { SettingsCollect } from '../../../../components/admin/settings/SettingsCollect';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import type { ClubAdminDetail } from '../../../../lib/api';

const club = (over: Partial<ClubAdminDetail> = {}) => ({
  quickPaymentMethods: ['CARD', 'VOUCHER', 'CASH'],
  customPaymentMethods: [],
  payAtClubOnly: false,
  ...over,
// eslint-disable-next-line @typescript-eslint/no-explicit-any
}) as any as ClubAdminDetail;

const renderTab = (over: Partial<ClubAdminDetail> = {}) => {
  const set = jest.fn();
  render(<ThemeProvider><SettingsCollect club={club(over)} set={set} /></ThemeProvider>);
  return set;
};

it('la carte s\'appelle « Moyens d\'encaissement » — plus « rapides », plus « Autres moyens »', () => {
  renderTab();
  expect(screen.getByRole('heading', { name: "Moyens d'encaissement" })).toBeInTheDocument();
  expect(screen.queryByText(/rapides/i)).toBeNull();
  expect(screen.queryByText(/Autres moyens/i)).toBeNull();
});

it('ajoute un moyen nommé par le club', () => {
  const set = renderTab();
  fireEvent.change(screen.getByLabelText(/Nom du moyen/i), { target: { value: '  Chèque vacances  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
  expect(set).toHaveBeenCalledWith('customPaymentMethods', ['Chèque vacances']);
});

it('la touche Entrée ajoute aussi (on ne tape pas 6 moyens à la souris)', () => {
  const set = renderTab();
  const input = screen.getByLabelText(/Nom du moyen/i);
  fireEvent.change(input, { target: { value: 'Lydia' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(set).toHaveBeenCalledWith('customPaymentMethods', ['Lydia']);
});

it('refuse un doublon même écrit autrement (casse/accents) — deux boutons identiques au comptoir seraient indépartageables', () => {
  const set = renderTab({ customPaymentMethods: ['Chèque vacances'] });
  fireEvent.change(screen.getByLabelText(/Nom du moyen/i), { target: { value: 'CHEQUE VACANCES' } });
  expect(screen.getByRole('button', { name: 'Ajouter' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
  expect(set).not.toHaveBeenCalled();
});

it('plafonne à 6 moyens nommés', () => {
  renderTab({ customPaymentMethods: ['a', 'b', 'c', 'd', 'e', 'f'] });
  expect(screen.getByLabelText(/Nom du moyen/i)).toBeDisabled();
});

it('retire un moyen nommé', () => {
  const set = renderTab({ customPaymentMethods: ['Chèque vacances', 'Carte cadeau'] });
  fireEvent.click(screen.getByRole('button', { name: 'Retirer Carte cadeau' }));
  expect(set).toHaveBeenCalledWith('customPaymentMethods', ['Chèque vacances']);
});

it('« Paiement au club » masque toute la liste (un seul bouton « Encaissé » au comptoir)', () => {
  renderTab({ payAtClubOnly: true, customPaymentMethods: ['Chèque vacances'] });
  expect(screen.queryByLabelText(/Nom du moyen/i)).toBeNull();
  expect(screen.queryByText('Chèque vacances')).toBeNull();
});
