'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { TaskBoard } from '@/components/admin/TaskBoard';

export default function ActionsPage() {
  const { token } = useAuth();
  const { club } = useClub();
  const { th } = useTheme();
  return <div style={{ maxWidth: 1100, color: th.text }}>
    <AdminPageHeader><h1 style={{ margin: '0 0 8px', fontSize: 30, fontFamily: th.fontUI }}>À traiter</h1></AdminPageHeader>
    <p style={{ margin: '0 0 24px', color: th.textMute }}>Répartissez les actions, notez les consignes et retrouvez ce qui attend votre équipe.</p>
    {club && token && <TaskBoard key={club.id} clubId={club.id} token={token} timezone={club.timezone} />}
  </div>;
}
