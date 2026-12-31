import fs from 'fs';
import path from 'path';

// Garde de montage : un composant testé mais monté nulle part est exactement le trou du
// cockpit J/A (sept semaines sans bouton). Elle lit les SOURCES des trois portes.
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('le classement FFT est monté sur ses portes', () => {
  it('profil › Niveau', () => {
    const src = read('components/profile/tabs/ProfileLevel.tsx');
    expect(src).toMatch(/import \{ MyFftRanking \} from '@\/components\/fftRanking\/MyFftRanking'/);
    expect(src).toMatch(/<MyFftRanking \/>/);
  });
  it("fin d'inscription et page d'un tournoi", () => {
    expect(read('app/register/page.tsx')).toMatch(/<MyFftRanking token=\{token\} \/>/);
    expect(read('app/tournois/[id]/TournamentDetailClient.tsx')).toMatch(/<MyFftRanking token=\{token\} hideConfirmed \/>/);
  });
  it('fiche membre › Niveau', () => {
    expect(read('app/admin/members/[userId]/page.tsx')).toMatch(/<MemberFftRanking clubId=\{clubId\} userId=\{userId\} \/>/);
  });
  it('fiche joueur publique', () => {
    expect(read('components/player/PlayerProfileClient.tsx')).toMatch(/profile\.fftRanking && <FftRankingBadge badge=\{profile\.fftRanking\} \/>/);
  });
  it("super-admin : entrée de barre vers l'écran", () => {
    expect(read('app/superadmin/layout.tsx')).toMatch(/href: '\/superadmin\/classement-fft'/);
    expect(fs.existsSync(path.join(__dirname, '..', 'app/superadmin/classement-fft/page.tsx'))).toBe(true);
  });
});
