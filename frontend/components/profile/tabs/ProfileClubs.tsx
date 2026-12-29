'use client';
import { useMemo, useState } from 'react';
import { api, ManagedClub, PlayerMembership } from '@/lib/api';
import { CardKicker } from '@/components/profile/CardKicker';
import { useProfileStyles } from '@/components/profile/shared';
import { Chip } from '@/components/ui/atoms';
import { FavoriteStar } from '@/components/ui/FavoriteStar';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { platformUrl } from '@/lib/access/clubUrl';
import { useClub } from '@/lib/club/ClubProvider';
import { showsPlatformDoors } from '@/lib/access/platformDoors';

interface Props {
  memberships: PlayerMembership[];
  managedClubs: ManagedClub[];
  token: string;
  onLeft: (clubId: string) => void;
}

const STAFF_HINT = 'Vous êtes gérant de ce club · retirez votre rôle avant de le quitter.';
const LEAVE_ERR_FR: Record<string, string> = {
  MEMBER_IS_STAFF: STAFF_HINT,
  MEMBERSHIP_BLOCKED: 'Ce club a suspendu votre accès · adressez-vous à lui.',
  MEMBERSHIP_NOT_FOUND: 'Vous n’êtes déjà plus membre de ce club.',
};

/**
 * Fichier membres du joueur : un club par ligne, favori + quitter. Lecture hors brouillon
 * (comme ProfileWallet/ProfileSecurity) — les listes viennent de la page, les actions
 * (quitter, favori) vivent ici et appellent l'API directement.
 */
export function ProfileClubs({ memberships, managedClubs, token, onLeft }: Props) {
  const { th, card } = useProfileStyles();
  // « Trouver un club » mène à l'annuaire de la plateforme : c'est une PORTE, pas une donnée du
  // joueur. Le reste de cet écran — la liste de ses clubs, « Quitter » — n'est JAMAIS muré :
  // c'est la seule surface du produit qui porte « Quitter un club ».
  const { club } = useClub();
  const doors = showsPlatformDoors(club);
  const [confirmClub, setConfirmClub] = useState<PlayerMembership | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorByClub, setErrorByClub] = useState<Record<string, string>>({});
  const staffClubIds = useMemo(() => new Set(managedClubs.map((c) => c.clubId)), [managedClubs]);
  // Adhésions BLOCKED écartées, comme dans toutes les autres surfaces qui listent les clubs du
  // joueur (splitClubsForMenu). Ce n'est pas qu'une question de cohérence : la ligne supprimée,
  // la prochaine réservation en recrée une ACTIVE — offrir « Quitter » sur un club qui vous a
  // bloqué serait offrir d'effacer son propre blocage. Le serveur le refuse aussi (leaveClub).
  const rows = useMemo(() => memberships.filter((m) => m.status === 'ACTIVE'), [memberships]);

  const confirmLeave = async () => {
    if (!confirmClub) return;
    const clubId = confirmClub.clubId;
    setBusy(true);
    try {
      await api.leaveClub(clubId, token);
      setConfirmClub(null);
      onLeft(clubId);
    } catch (e) {
      const msg = (e as Error).message;
      setErrorByClub((prev) => ({ ...prev, [clubId]: LEAVE_ERR_FR[msg] ?? 'Une erreur est survenue.' }));
      setConfirmClub(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={card} aria-label="Mes clubs">
      <CardKicker>Mes clubs</CardKicker>
      {rows.length === 0 ? (
        /* L'état vide donne une issue : on y arrive presque toujours en venant de quitter son
           dernier club, et sans ce lien la page est un cul-de-sac (la rangée « Mes clubs » de
           l'ancien accueil offrait toujours « Trouver un club »). L'annuaire vit sur l'hôte
           plateforme : navigation dure, comme l'entrée « Palova » du menu profil. */
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start' }}>
          <p style={{ margin: 0, fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute }}>
            Vous n’êtes membre d’aucun club pour l’instant.
          </p>
          {doors && (
            <a href={platformUrl('/#clubs')}
              style={{
                textDecoration: 'none', border: `1px solid ${th.line}`, borderRadius: 10,
                padding: '8px 14px', fontFamily: th.fontUI, fontWeight: 700, fontSize: 12.5, color: th.accentInk,
              }}>
              Trouver un club
            </a>
          )}
        </div>
      ) : (
        rows.map((m) => {
          const isStaff = staffClubIds.has(m.clubId);
          const rowError = errorByClub[m.clubId];
          return (
            <div key={m.clubId} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '10px 0', borderBottom: `1px solid ${th.line}` }}>
              <div className="pc-row" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: m.club.accentColor, flexShrink: 0 }} />
                <div className="pc-id" style={{ flex: 1, minWidth: 0 }}>
                  <div className="pc-name" style={{ fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 700, color: th.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {m.club.name}
                  </div>
                  {m.club.city && (
                    <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint }}>{m.club.city}</div>
                  )}
                </div>
                {/* Les trois contrôles font bloc : sur téléphone ils passent à la ligne ENSEMBLE,
                    et le nom récupère la largeur entière. */}
                <div className="pc-actions" style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                  {m.isSubscriber && <Chip tone="accent" icon="check">Abonné</Chip>}
                  <FavoriteStar clubId={m.clubId} clubName={m.club.name} token={token} initial={m.isFavorite} />
                  <button type="button" aria-label={`Quitter ${m.club.name}`} disabled={isStaff}
                    onClick={() => setConfirmClub(m)}
                    style={{
                      flexShrink: 0, cursor: isStaff ? 'default' : 'pointer', border: `1px solid ${th.line}`,
                      background: 'transparent', color: isStaff ? th.textFaint : th.accentInk, borderRadius: 10,
                      padding: '7px 14px', fontFamily: th.fontUI, fontWeight: 700, fontSize: 12.5, opacity: isStaff ? 0.6 : 1,
                    }}>
                    Quitter
                  </button>
                </div>
              </div>
              {isStaff && (
                <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textFaint, paddingLeft: 18 }}>{STAFF_HINT}</div>
              )}
              {rowError && (
                <div style={{ fontFamily: th.fontUI, fontSize: 12, fontWeight: 600, color: th.accentInk, paddingLeft: 18 }}>{rowError}</div>
              )}
            </div>
          );
        })
      )}

      {/* Le départ efface la ligne d'adhésion entière : le dire, sinon l'étoile de favori et le
          numéro de licence disparaissent sans un mot. Un abonnement payé, lui, vit dans sa propre
          table et continue de couvrir — ne pas laisser croire qu'il s'arrête. */}
      {confirmClub && (
        <ConfirmDialog
          title={`Quitter ${confirmClub.club.name} ?`}
          message="Vous ne serez plus dans le fichier membres de ce club, et votre étoile de favori comme votre numéro de licence y seront effacés. Vos réservations, parties et abonnements en cours restent valables. Si vous réservez à nouveau dans ce club, votre adhésion sera recréée automatiquement."
          confirmLabel="Quitter le club"
          cancelLabel="Annuler"
          busy={busy}
          onConfirm={confirmLeave}
          onCancel={() => setConfirmClub(null)}
        />
      )}

      {/* Sur téléphone, « Abonné » + l'étoile + « Quitter » mangeaient ~220px des ~320px de la
          carte : il ne restait qu'« Padel A… » là où le nom du club EST le sujet de la ligne. Les
          actions passent donc sur leur propre ligne, et le nom prend toute la largeur — sans
          ellipsis, un nom long se lit sur deux lignes plutôt que d'être coupé. La base de `.pc-id`
          vaut 100% MOINS la pastille et son gap (8+10) : c'est ce qui pousse le bloc d'actions à
          la ligne suivante au lieu de le laisser se serrer à côté du nom. */}
      <style>{`@media (max-width: 620px) {
        .pc-row { flex-wrap: wrap !important; }
        .pc-id { flex: 1 1 calc(100% - 18px) !important; }
        .pc-name { white-space: normal !important; overflow: visible !important; overflow-wrap: anywhere; }
        .pc-actions { width: 100%; justify-content: flex-end; }
      }`}</style>
    </section>
  );
}
