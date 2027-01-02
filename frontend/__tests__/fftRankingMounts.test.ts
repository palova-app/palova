import fs from 'fs';
import path from 'path';

// Garde de montage : un composant testé mais monté nulle part est exactement le trou du
// cockpit J/A (sept semaines sans bouton). Elle lit les SOURCES des trois portes.
const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('le classement FFT est monté sur ses portes', () => {
  it('page Niveau : ma fiche, et le tableau national directement dessous', () => {
    const src = read('components/playerRank/LevelPage.tsx');
    expect(src).toMatch(/<MyFftRanking withList=\{false\} /);
    expect(src).toMatch(/<FftRankingTable token=\{token\} \/>/);
  });
  it.each(['components/platform/PalovaHome.tsx', 'components/clubhouse/ClubHouse.tsx', 'components/match/OpenMatches.tsx',
    'app/classement/ClassementClient.tsx', 'components/playerRank/LevelPage.tsx',
  ])('le terrain (niveau et rang FFT) est sur %s', (file) => {
    expect(read(file)).toMatch(/<RankCourt [^>]*token=\{token\}/);
  });
  it('« Mon niveau » : menu du profil', () => {
    expect(read('components/layout/ProfileMenu.tsx')).toMatch(/go\('\/me\/niveau'\)/);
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
