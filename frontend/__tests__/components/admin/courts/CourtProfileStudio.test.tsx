import { render, screen, fireEvent } from '@testing-library/react';
import { CourtProfileStudio } from '../../../../components/admin/courts/CourtProfileStudio';
import { ThemeProvider } from '../../../../lib/theme/ThemeProvider';
import type { AdminResource, Sponsor } from '../../../../lib/api';

jest.mock('../../../../lib/api', () => ({ ...jest.requireActual('../../../../lib/api'), assetUrl: (u: string | null) => u }));

const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

const resource: AdminResource = {
  id: 'r1', name: 'Court 1', attributes: {}, isActive: true, price: '25', offPeakPrice: null,
  openHour: 8, closeHour: 22, slotStepMin: null, weeklyHours: null, photoUrl: null, description: null, sponsorId: null,
  clubSport: { id: 'cs1', slotStepMin: null, durationsMin: [90], sport: { key: 'padel', name: 'Padel', resourceNoun: 'Court', defaultSlotStepMin: 30, defaultDurationsMin: [90], surfaces: [], hasLighting: false } },
};

const sponsors: Sponsor[] = [
  { id: 's1', name: 'Decathlon', logoUrl: '/uploads/sponsors/d.png', linkUrl: null, offerText: null, offerCode: null, offerUntil: null, pinned: false, sortOrder: 0, isActive: true, createdAt: '2026-01-01' },
];

describe('CourtProfileStudio', () => {
  it('pré-remplit description/partenaire et soumet le brouillon édité', () => {
    const onSubmit = jest.fn();
    wrap(<CourtProfileStudio resource={resource} sponsors={sponsors} busy={false} error={null}
      onClose={jest.fn()} onSubmit={onSubmit} onUploadPhoto={jest.fn()} />);

    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Notre terrain central.' } });
    fireEvent.change(screen.getByLabelText('Partenaire'), { target: { value: 's1' } });
    fireEvent.click(screen.getByText('Enregistrer'));

    expect(onSubmit).toHaveBeenCalledWith({ description: 'Notre terrain central.', sponsorId: 's1' });
  });

  it('affiche l\'aperçu joueur avec le partenaire choisi', () => {
    wrap(<CourtProfileStudio resource={resource} sponsors={sponsors} busy={false} error={null}
      onClose={jest.fn()} onSubmit={jest.fn()} onUploadPhoto={jest.fn()} />);
    fireEvent.change(screen.getByLabelText('Partenaire'), { target: { value: 's1' } });
    // 'Decathlon' apparaît aussi dans l'<option> du <select> ; on cible le <span> de l'aperçu.
    expect(screen.getByText('Decathlon', { selector: 'span' })).toBeInTheDocument();
  });

  it('affiche l\'erreur passée en prop', () => {
    wrap(<CourtProfileStudio resource={resource} sponsors={sponsors} busy={false} error="VALIDATION_ERROR"
      onClose={jest.fn()} onSubmit={jest.fn()} onUploadPhoto={jest.fn()} />);
    expect(screen.getByText('VALIDATION_ERROR')).toBeInTheDocument();
  });
});
