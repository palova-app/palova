import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Garde-fou de PORTÉE : la police choisie par le club ne doit jamais toucher aux données
// denses. Ce test lit les sources — s'il casse, c'est qu'un emplacement a changé de camp.
// `fontDisplay` porte des montants en euros dans la caisse : le confondre avec `fontTitle`
// mettrait des prix en police décorative.
const ROOT = join(__dirname, '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

describe('portée de fontTitle', () => {
  const EXPECTED: [string, number][] = [
    ['components/clubhouse/SectionHeader.tsx', 1],
    ['components/clubhouse/ClubShowcase.tsx', 1],
    ['components/clubhouse/AnnouncementKiosk.tsx', 1],
    ['components/clubhouse/KioskSlide.tsx', 2],
    ['components/clubhouse/AnnouncementDetail.tsx', 1],
    ['components/clubhouse/OffersShowcase.tsx', 2],
    ['components/layout/ClubNav.tsx', 1],
    ['app/club/ClubPresentationClient.tsx', 1],  // nom du club dans le hero — même nom, même police que le Club-house
  ];

  it('est appliqué exactement aux 10 emplacements publics prévus', () => {
    for (const [file, count] of EXPECTED) {
      expect([file, (read(file).match(/th\.fontTitle/g) || []).length]).toEqual([file, count]);
    }
  });

  it('ne touche PAS les surfaces de données ni le back-office', () => {
    // Le back-office ne connaît pas la police du club.
    expect(read('app/admin/encaissement/page.tsx')).not.toContain('fontTitle');
    expect(read('app/admin/caisse/page.tsx')).not.toContain('fontTitle');
    expect(read('app/admin/comptabilite/page.tsx')).not.toContain('fontTitle');
  });
});
