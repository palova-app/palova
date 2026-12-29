'use client';
import { Children, type CSSProperties, type ReactNode } from 'react';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { CounterSearch } from './CounterSearch';
import styles from './AdminPageHeader.module.css';

/** Shared title, centered counter search and page actions. */
export function AdminPageHeader({ children, style, className }: {
  children: ReactNode; style?: CSSProperties; className?: string;
}) {
  const { token } = useAuth();
  const { club } = useClub();
  const [title, ...actions] = Children.toArray(children);
  return <div className={[styles.header, className].filter(Boolean).join(' ')} style={style} data-admin-page-header>
    <div className={styles.row}>
      <div className={styles.title}>{title}</div>
      <div className={styles.search}>
        {club?.id && token && <CounterSearch key={club.id} clubId={club.id} token={token} compact />}
      </div>
      <div className={styles.actions}>{actions}</div>
    </div>
  </div>;
}
