'use client';
import { useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import type { CreateMemberBody, Member } from '@/lib/api';
import { PlayerPicker } from '@/components/admin/PlayerPicker';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { blend } from '@/lib/theme/theme';
import { colorForSeed } from '@/lib/theme/playerColors';
import { isGuestEmail } from '@/lib/booking/guests';

/** Un occupant de place : toujours un compte existant (l'invité est créé avant d'être posé). */
export interface SeatValue {
  userId: string;
  firstName: string;
  lastName: string;
  email?: string;
}

export interface CreatePlayersBlockProps {
  /** Places du terrain : 4 pour un padel double, 2 pour un simple. */
  capacity: number;
  seats: Array<SeatValue | null>;
  onSeats: (next: Array<SeatValue | null>) => void;
  members: Member[];
  onCreate: (body: CreateMemberBody) => Promise<{ tempPassword: string | null; existed: boolean; member?: Member }>;
  busy?: boolean;
}

/**
 * Les joueurs du créneau, à la création — jusqu'ici le comptoir ne pouvait en poser qu'UN sur un
 * terrain qui en tient quatre.
 *
 * ⚠️ Aucun calcul de côté gauche/droite ici : le placement est une affaire de SERVEUR
 * (`sidePlacement`), la lecture reste `effectiveTeams` / `lib/match/matchSlots.ts`. Les toucher en
 * ferait des calculs jumeaux divergents.
 * ⚠️ La place 0 est le TITULAIRE (le payeur par défaut) : pas un champ à part.
 */
export function CreatePlayersBlock({
  capacity, seats, onSeats, members, onCreate, busy = false,
}: CreatePlayersBlockProps) {
  const { th } = useTheme();
  const [picking, setPicking] = useState<number | null>(null);

  const put = (index: number, v: SeatValue | null) => {
    const next = Array.from({ length: capacity }, (_, i) => seats[i] ?? null);
    next[index] = v;
    onSeats(next);
    setPicking(null);
  };

  const alreadyIn = (userId: string) => seats.some((s) => s?.userId === userId);

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {Array.from({ length: capacity }, (_, i) => {
          const seat = seats[i] ?? null;

          if (!seat) {
            // ⚠️ Le nom accessible garde « Place libre » : c'est par lui que la grille se
            // compte (`getAllByRole('button', { name: /Place libre/ })`).
            const active = picking === i;
            return (
              <button key={i} type="button" onClick={() => setPicking(i)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 9, textAlign: 'left',
                  border: `1.5px dashed ${active ? th.accent : th.lineStrong}`,
                  background: active ? blend(th.accent, th.surface, 0.08) : th.surface,
                  color: active ? th.accentInk : th.textMute,
                  borderRadius: 12, padding: '7px 9px', minHeight: 48, cursor: 'pointer',
                  fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600,
                  transition: 'border-color .12s, background .12s',
                }}>
                <span aria-hidden style={{
                  width: 30, height: 30, flex: '0 0 auto', borderRadius: '50%',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: active ? th.accent : th.surface2,
                }}>
                  <Icon name="plus" size={15} color={active ? th.onAccent : th.textFaint} />
                </span>
                Place libre
              </button>
            );
          }

          const guest = isGuestEmail(seat.email);
          return (
            // La place occupée est PLEINE (fond `surface2`) là où la place libre est en pointillé
            // sur le vide : les deux états se distinguent d'un coup d'œil, sans lire le texte.
            <div key={i} style={{
              display: 'flex', alignItems: 'center', gap: 9, minHeight: 48,
              border: `1px solid ${th.line}`, background: th.surface2, borderRadius: 12, padding: '7px 9px',
              boxShadow: i === 0 ? `inset 3px 0 0 ${th.accent}` : undefined,
            }}>
              <Avatar firstName={seat.firstName} lastName={seat.lastName} avatarUrl={null} size={30}
                color={colorForSeed(seat.userId)} />
              <span style={{ minWidth: 0, flex: 1 }}>
                <span style={{
                  display: 'block', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.text,
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>{seat.firstName} {seat.lastName}</span>
                <span style={{ display: 'block', fontFamily: th.fontUI, fontSize: 10.5, color: th.textMute }}>
                  {i === 0 ? 'Titulaire' : 'Partenaire'}{guest ? ' · invité' : ''}
                </span>
              </span>
              <button type="button" aria-label={`Retirer ${seat.firstName} ${seat.lastName}`}
                onClick={() => put(i, null)}
                style={{
                  border: 'none', background: th.surface, cursor: 'pointer', flex: '0 0 auto',
                  width: 24, height: 24, borderRadius: 999,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                <Icon name="x" size={12} color={th.textMute} />
              </button>
            </div>
          );
        })}
      </div>

      {picking !== null && (
        <div style={{ marginTop: 8 }}>
          <PlayerPicker
            members={members.filter((m) => !alreadyIn(m.userId))}
            value={null}
            busy={busy}
            onSelect={(m) => put(picking, {
              userId: m.userId, firstName: m.firstName, lastName: m.lastName, email: m.email,
            })}
            onClear={() => setPicking(null)}
            onCreate={async (body) => {
              // Le compte est créé tout de suite (le serveur ne connaît que des userId) et la
              // place le porte. Un invité arrive ici SANS email — PlayerPicker le permet.
              const r = await onCreate(body);
              if (r.member) {
                put(picking, {
                  userId: r.member.userId, firstName: r.member.firstName,
                  lastName: r.member.lastName, email: r.member.email,
                });
              }
              return r;
            }}
            placeholder="Chercher un membre, un téléphone, ou créer un invité…"
            // ⚠️ `inline` : ce bloc vit DANS la modale de création du planning, qui est un
            // `DialogShell` — Échap y écoute déjà `window`, donc une feuille empilée par-dessus
            // fermerait les DEUX calques d'un seul Échap (décision du 2026-09-01). Partout
            // ailleurs, hors dialogue, `PlayerPicker` vit en feuille.
            inline
          />
        </div>
      )}
    </div>
  );
}
