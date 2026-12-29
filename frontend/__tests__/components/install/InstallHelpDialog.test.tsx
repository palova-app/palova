import { render, screen, fireEvent } from '@testing-library/react';
import { InstallHelpDialog } from '../../../components/install/InstallHelpDialog';
import { ThemeProvider } from '../../../lib/theme/ThemeProvider';

const wrap = (ui: React.ReactNode) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('InstallHelpDialog', () => {
  it('explique le geste Safari sur iOS', () => {
    wrap(<InstallHelpDialog state="ios-manual" onClose={() => {}} />);
    expect(screen.getByText(/Partager/)).toBeInTheDocument();
    expect(screen.getByText(/Sur l’écran d’accueil|Sur l'écran d'accueil/)).toBeInTheDocument();
  });

  it('explique le menu de Chrome sur Android', () => {
    wrap(<InstallHelpDialog state="android-manual" onClose={() => {}} />);
    expect(screen.getByText(/menu de Chrome/)).toBeInTheDocument();
  });

  it('se ferme sur « Compris »', () => {
    const onClose = jest.fn();
    wrap(<InstallHelpDialog state="ios-manual" onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Compris' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
