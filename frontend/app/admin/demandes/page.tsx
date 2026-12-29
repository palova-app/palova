'use client';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { CSSProperties, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useAdminChrome } from '../layout';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import { AdminWaitlistOverview, WaitlistPolicy, requestIsActive, requestLabel, formatRequestDate, formatRequestTime, waitlistError } from '@/lib/booking/waitlist';
import styles from '@/components/waitlist/requests.module.css';

export default function AdminWaitlistPage() {
  const { club } = useClub(); const { token } = useAuth(); const { th } = useTheme();
  const { setCollapsed } = useAdminChrome();
  useEffect(() => {
    const screen = window.matchMedia('(max-width: 768px)');
    const fit = () => { if (screen.matches) setCollapsed(true); };
    fit(); screen.addEventListener('change', fit);
    return () => screen.removeEventListener('change', fit);
  }, [setCollapsed]);
  const [data,setData] = useState<AdminWaitlistOverview | null>(null);
  const [draft,setDraft] = useState<WaitlistPolicy | null>(null);
  const [error,setError] = useState('');const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);const [now,setNow] = useState(0);
  const load=useCallback(async()=>{
    if(!club||!token)return;
    try{const result=await api.adminWaitlist(club.id,token);setData(result);setDraft(d=>d??result.policy);setNow(Date.parse(result.serverNow));setError('');}
    catch{setError('Les listes d’attente n’ont pas pu être chargées.');}
  },[club,token]);
  useEffect(()=>{const initialLoad=setTimeout(()=>void load(),0);const poll=setInterval(()=>{if(document.visibilityState==='visible')void load();},30_000);return()=>{clearTimeout(initialLoad);clearInterval(poll);};},[load]);
  async function save(e:React.FormEvent){
    e.preventDefault();if(!club||!token||!draft||busy)return;
    setBusy(true);setMessage('');
    try{const policy=await api.saveWaitlistPolicy(club.id,draft,token);setDraft(policy);setMessage('Les règles des listes d’attente sont enregistrées.');await load();}
    catch(e){setMessage(waitlistError(e));}finally{setBusy(false);}
  }
  if(!club||!token)return null;
  const variables={'--rq-text':th.text,'--rq-muted':th.textMute,'--rq-card':th.surface,'--rq-line':th.line,
    '--rq-accent':th.accent,'--rq-accent-text':th.accentInk,'--rq-accent-ink':inkOn(th.accent),'--rq-tint':th.accent+'12','--rq-font':th.fontUI} as CSSProperties;
  const active=data?.requests.filter(requestIsActive)??[];
  const groups=new Map<string,typeof active>();
  for(const r of active){const key=r.matchId??r.sportKey+':'+r.startTime+':'+r.endTime;groups.set(key,[...(groups.get(key)??[]),r]);}
  const ordered=[...groups.values()];
  return <main className={styles.page} style={variables}>
    <div className={styles.eyebrow}>Au quotidien / Listes d’attente</div>
    <AdminPageHeader className={styles.head}><div><h1>Chaque créneau compte.</h1><p>Suivez les demandes et les propositions de {club.name}.</p></div><Link className={styles.button} href="/admin/planning">Ouvrir le planning</Link></AdminPageHeader>
    {error&&<div className={styles.error} role="alert">{error}<button className={styles.button+' '+styles.quiet} onClick={()=>void load()}>Réessayer</button></div>}
    {message&&<div className={styles.notice} role="status">{message}</div>}
    <div className={styles.row} style={{gap:32,marginBottom:28,padding:'18px 0',borderTop:'1px solid '+th.line,borderBottom:'1px solid '+th.line}}>
      <div><strong style={{fontSize:28}}>{data?.totalActive ?? active.length}</strong><div className={styles.hint} style={{marginTop:0}}>Demandes actives</div></div>
      <div><strong style={{fontSize:28}}>{active.filter(r=>r.status==='OFFERED'&&Date.parse(r.offerExpiresAt??'')>now).length}</strong><div className={styles.hint} style={{marginTop:0}}>Priorités affichées</div></div>
      <div><strong style={{fontSize:28}}>{active.filter(r=>r.status==='AVAILABLE').length}</strong><div className={styles.hint} style={{marginTop:0}}>Sans priorité affichées</div></div>
    </div>
    <div className={styles.grid}><section className={styles.stack} style={{alignContent:'start'}} aria-label="Demandes du club">
      {!data&&!error&&<p role="status">Chargement des demandes…</p>}
      {data && data.totalActive > active.length && <p className={styles.notice}>{active.length} demandes affichées sur {data.totalActive}, par ordre de créneau.</p>}
      {data&&!active.length&&<div className={styles.empty}><h2>Aucune attente en cours.</h2><p>Les demandes de vos joueurs apparaîtront ici dès leur inscription.</p></div>}
      {ordered.map(group=>{const first=group[0];return <article className={styles.card} key={first.id}>
        <span className={styles.eyebrow}>{first.matchId?'Places dans une partie':'Terrains entiers'} · {first.sportKey}</span>
        <h2 className={styles.title}>{formatRequestDate(first.startTime,club.timezone)} · {formatRequestTime(first.startTime,club.timezone)} – {formatRequestTime(first.endTime,club.timezone)}</h2>
        <p>{first.matchId?'Le terrain reste réservé ; la demande porte sur une place de joueur.':'Une demande peut accepter plusieurs terrains. Consultez le planning pour connaître les disponibilités.'}</p>
        {group.map(r=><div key={r.id} className={styles.detail}><div><strong>{r.user?.firstName} {r.user?.lastName}</strong>
          <p style={{fontSize:12}}>Inscription le {formatRequestDate(r.createdAt,club.timezone)} à {formatRequestTime(r.createdAt,club.timezone)}</p>
          {r.offerExpiresAt&&r.status==='OFFERED'&&<p style={{fontSize:12}}>Fin de la proposition : {formatRequestTime(r.offerExpiresAt,club.timezone)}</p>}
          {r.automaticUntil&&<p style={{fontSize:12}}>Automatique jusqu’au {formatRequestDate(r.automaticUntil,club.timezone)} à {formatRequestTime(r.automaticUntil,club.timezone)}</p>}
        </div><span className={styles.badge}>{requestLabel(r,now)}</span></div>)}
      </article>})}
      <p className={styles.hint}>Retrouvez les horaires concernés dans le planning. Les priorités temporaires y bloquent le terrain jusqu’à leur échéance.</p>
    </section><aside>{draft&&<form onSubmit={save} className={styles.card}>
      <span className={styles.eyebrow}>Règles du club</span><h2 style={{marginTop:12}}>Priorité au remplissage.</h2>
      <label className={styles.choice}><input type="checkbox" checked={draft.enabled} disabled={!data?.canConfigure||busy} onChange={e=>setDraft({...draft,enabled:e.target.checked})}/>Listes d’attente activées</label>
      <label className={styles.choice}><input type="checkbox" checked={draft.automaticEnabled} disabled={!data?.canConfigure||busy} onChange={e=>setDraft({...draft,automaticEnabled:e.target.checked})}/>Proposer l’automatique<small>Chaque joueur doit donner son accord. Un paiement nécessitant son intervention reste manuel.</small></label>
      {([
        ['minNoticeHours','Arrêt de l’automatique',[3,6,12,24,48],'h avant'],
        ['offerMinutes','Réponse par candidat',[1,2,3,5],'min max.'],
        ['priorityMinutes','Priorité totale',[5,10,15,20],'min max.'],
        ['lastMinuteHours','Ouverture sans priorité',[1,2,3,6],'h avant'],
      ] as const).map(([key,label,values,unit])=><label className={styles.field} key={key}>{label}<select value={draft[key]} disabled={!data?.canConfigure||busy} onChange={e=>setDraft({...draft,[key]:Number(e.target.value)})}>{values.map(n=><option key={n} value={n}>{n} {unit}</option>)}</select></label>)}
      <p className={styles.hint}>Un changement de règle ne peut jamais prolonger l’accord automatique déjà donné par un joueur. Les priorités en cours conservent leur échéance.</p>
      {data?.canConfigure?<button className={styles.button+' '+styles.primary} disabled={busy} style={{width:'100%',marginTop:18}}>{busy?'Enregistrement…':'Enregistrer les règles'}</button>:<p className={styles.hint}>Les administrateurs du club peuvent modifier ces règles.</p>}
    </form>}</aside></div>
  </main>;
}
