'use client';
import { CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, MatchAlert, SlotAlert } from '@/lib/api';
import { useAuth } from '@/lib/hooks/useAuth';
import { useClub } from '@/lib/club/ClubProvider';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { clubStripeActive } from '@/lib/caisse/payments';
import { subscribeNotifications } from '@/lib/notifications/notificationsStream';
import { alertRowLabel, todayInTz, alertWindowForSlot, alertHourBounds } from '@/lib/match/matchAlerts';
import { slotAlertRowLabel } from '@/lib/booking/slotAlerts';
import { WaitlistRequest, WaitlistOverview, WaitlistCheckout, requestIsActive, requestLabel, formatRequestDate, formatRequestTime, waitlistError } from '@/lib/booking/waitlist';
import { Screen } from '@/components/ui/Screen';
import { ClubNav } from '@/components/layout/ClubNav';
import { Icon } from '@/components/ui/Icon';
import { SheetShell } from '@/components/ui/SheetShell';
import { MatchAlertSheet } from '@/components/match/MatchAlertSheet';
import { SlotAlertSheet } from '@/components/booking/SlotAlertSheet';
import { WaitlistCreateSheet, WaitlistInitial } from '@/components/waitlist/WaitlistCreateSheet';
import BookingModal from '@/components/booking/BookingModal';
import styles from '@/components/waitlist/requests.module.css';

type View = 'active' | 'wait' | 'alerts' | 'history';
export default function RequestsPage() {
  const { club } = useClub();
  const { token } = useAuth();
  return <RequestsContent key={(club?.id ?? '') + ':' + (token ?? '')}/>;
}
function RequestsContent() {
  const { club, loading: clubLoading } = useClub();
  const { token, ready } = useAuth();
  const { th } = useTheme();
  const router = useRouter();
  const [overview,setOverview] = useState<WaitlistOverview | null>(null);
  const [matches,setMatches] = useState<MatchAlert[]>([]);
  const [slots,setSlots] = useState<SlotAlert[]>([]);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  const [filter,setFilter] = useState<View>('active');
  const [sheet,setSheet] = useState<'choice' | 'wait' | 'slot-alert' | 'match-alert' | null>(null);
  const [initial,setInitial] = useState<WaitlistInitial>({});
  const [detail,setDetail] = useState<string | null>(null);
  const [busy,setBusy] = useState('');
  const [checkout,setCheckout] = useState<WaitlistCheckout | null>(null);
  const [benefits,setBenefits] = useState<{ packages: Awaited<ReturnType<typeof api.getMyClubPackages>>; subscriptions: Awaited<ReturnType<typeof api.getMyClubSubscriptions>>; hasCardOnFile: boolean } | null>(null);
  const [now,setNow] = useState(0);
  const clockOffset = useRef(0);
  const alive = useRef(true);
  const generation = useRef(0);
  const initialRead = useRef(false);
  const [highlight,setHighlight] = useState('');
  const load = useCallback(async () => {
    if (!club || !token) return;
    const currentGeneration = generation.current;
    const results = await Promise.allSettled([
      api.getWaitlist(club.slug,token), api.listMySlotAlerts(club.slug,token), api.listMyMatchAlerts(club.slug,token),
    ]);
    if (!alive.current || currentGeneration !== generation.current) return;
    if (results[0].status === 'fulfilled') {
      setOverview(results[0].value); clockOffset.current = Date.parse(results[0].value.serverNow) - Date.now();
      setNow(Date.now() + clockOffset.current);
    }
    if (results[1].status === 'fulfilled') setSlots(results[1].value);
    if (results[2].status === 'fulfilled') setMatches(results[2].value);
    setError(results.some(r => r.status === 'rejected') ? 'Certaines demandes n’ont pas pu être actualisées. Réessayez pour obtenir leur état actuel.' : '');
    setLoading(false);
  },[club,token]);
  useEffect(() => { if (ready && !token) router.replace('/login?next=' + encodeURIComponent('/me/demandes' + window.location.search)); },[ready,token,router]);
  useEffect(() => {
    alive.current = true;
    generation.current++;
    if (!token || !club) return;
    const initialLoad=window.setTimeout(()=>void load(),0);
    const unsubscribe = subscribeNotifications(token, () => { void load(); });
    const poll = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); },30_000);
    const tick = window.setInterval(() => setNow(Date.now() + clockOffset.current),1000);
    const focus = () => { void load(); };
    window.addEventListener('focus',focus);
    return () => { alive.current=false; window.clearTimeout(initialLoad); unsubscribe(); clearInterval(poll); clearInterval(tick); window.removeEventListener('focus',focus); };
  },[club,token,load]);
  useEffect(() => {
    if (!overview || initialRead.current) return;
    const readQuery=window.setTimeout(()=>{
    initialRead.current=true;
    const p=new URLSearchParams(window.location.search);
    setHighlight(p.get('focus') ?? '');
    if (p.has('new') || p.has('match')) {
      const start=p.get('start'), end=p.get('end');
      setInitial({ startTime: start && Number.isFinite(Date.parse(start)) ? start : undefined,
        endTime: end && Number.isFinite(Date.parse(end)) ? end : undefined,
        sportKey: p.get('sport') ?? undefined, matchId: p.get('match') ?? undefined });
      setSheet(p.has('match') ? 'wait' : 'choice');
    }
    },0);
    return()=>window.clearTimeout(readQuery);
  },[overview]);
  useEffect(() => { if (highlight && !loading) document.getElementById('request-'+highlight)?.scrollIntoView({ block:'center',behavior:'auto' }); },[highlight,loading]);
  async function act(id:string,action:'withdraw'|'manual'|'checkout') {
    if (!club || !token || busy) return;
    setBusy(id);setMessage('');
    try {
      if (action==='withdraw') { await api.withdrawWaitlist(club.slug,id,token);setDetail(null);setMessage('Votre demande a été retirée.'); }
      if (action==='manual') { await api.manualWaitlist(club.slug,id,token);setMessage('Vous devrez désormais confirmer chaque proposition.'); }
      if (action==='checkout') {
        const [held, packages, subscriptions, card] = await Promise.all([
          api.checkoutWaitlist(club.slug,id,token), api.getMyClubPackages(club.slug,token),
          api.getMyClubSubscriptions(club.slug,token), api.getMyCardStatus(club.slug,token),
        ]);
        setBenefits({packages,subscriptions,hasCardOnFile:card.hasCardOnFile}); setCheckout(held);setDetail(null);
      }
      await load();
    } catch(e) { setMessage(waitlistError(e)); await load(); } finally { setBusy(''); }
  }
  async function removeAlert(kind:'slot'|'match',id:string) {
    if (!club || !token || busy) return;
    setBusy(id);
    try {
      if(kind==='slot') await api.deleteSlotAlert(club.slug,id,token);else await api.deleteMatchAlert(club.slug,id,token);
      setMessage('Alerte supprimée.');await load();
    } catch { setMessage('L’alerte n’a pas pu être supprimée. Réessayez.'); } finally {setBusy('');}
  }
  if (!ready || clubLoading) return <Screen><p style={{padding:24,color:th.textMute}}>Chargement de vos demandes…</p></Screen>;
  if (!club) return <Screen><div style={{padding:24,color:th.text}}><h1>Mes demandes</h1><p>Choisissez un club pour retrouver ses alertes et vos listes d’attente.</p><Link href="/">Choisir un club</Link></div></Screen>;
  if (!token) return null;
  const tz=club.timezone;
  const dt=(s:string) => formatRequestDate(s,tz);
  const tm=(s:string) => formatRequestTime(s,tz);
  const requests=overview?.requests ?? [];
  const selected=requests.find(r=>r.id===detail);
  const offerLive=(r:WaitlistRequest) => r.status==='OFFERED' && !!r.offerExpiresAt && Date.parse(r.offerExpiresAt)>now;
  const offers=requests.filter(r=>offerLive(r)||r.status==='AVAILABLE' && Date.parse(r.startTime)>now);
  const visible=requests.filter(r=>!offers.includes(r)&&(filter==='history'?!requestIsActive(r):filter!=='alerts'&&requestIsActive(r)))
    .sort((a,b)=>filter==='history'?Date.parse(b.updatedAt)-Date.parse(a.updatedAt):Date.parse(a.startTime)-Date.parse(b.startTime));
  const showAlerts=filter==='active'||filter==='alerts';
  const alertCount=showAlerts?slots.length+matches.length:0;
  const variables={
    '--rq-text':th.text,'--rq-muted':th.textMute,'--rq-card':th.surface,'--rq-line':th.line,
    '--rq-display':th.fontDisplay,'--rq-surface':th.surface,'--rq-surface2':th.surface2,'--rq-elev':th.bgElev,'--rq-strong-line':th.lineStrong,
    '--rq-accent':th.accent,'--rq-accent-text':th.accentInk,'--rq-accent-ink':th.onAccent,'--rq-tint':th.accent+'14','--rq-font':th.fontUI,
  } as CSSProperties;
  const created=()=>{setSheet(null);setFilter('active');setMessage('Votre demande est enregistrée.');void load();};
  const initialAlert=initial.startTime ? alertWindowForSlot(initial.startTime,tz,alertHourBounds(club.alertHours)) : {date:todayInTz(tz),from:'18:00',to:'21:00'};
  return <Screen><ClubNav club={club}/><main className={styles.page} style={variables}>
    <div className={styles.eyebrow}><Link href="/me/reservations" style={{color:'inherit'}}>Mon agenda</Link> / Mes demandes</div>
    <header className={styles.head}><div><h1>Votre prochaine partie<br/>commence ici.</h1><p>Vos listes d’attente et vos alertes chez {club.name}.</p></div>
      <button className={styles.button+' '+styles.primary} onClick={()=>{setInitial({});setSheet('choice');}} disabled={!overview}><Icon name="plus" size={17}/>Nouvelle demande</button></header>
    {error && <div className={styles.error} role="alert">{error} <button className={styles.button+' '+styles.quiet} onClick={()=>void load()}>Réessayer</button></div>}
    {message && <div className={styles.notice} role="status">{message}</div>}
    <div className={styles.grid}><section aria-label="Vos demandes">
      {offers.length>0 && <><span className={styles.eyebrow}>Votre réponse est attendue · {offers.length}</span>{offers.map(r=><article key={r.id} id={'request-'+r.id} className={styles.offer}>
        <div className={styles.row+' '+styles.between}><span className={styles.badge}>{offerLive(r)?'Une priorité pour vous':'Disponible, sans priorité'}</span>
          {offerLive(r)&&<time dateTime={r.offerExpiresAt!}>Jusqu’à {tm(r.offerExpiresAt!)} · {Math.max(1,Math.ceil((Date.parse(r.offerExpiresAt!)-now)/60_000))} min</time>}</div>
        <h2>{dt(r.startTime)} · {tm(r.startTime)} – {tm(r.endTime)}</h2>
        <p>{r.matchId?'Une place dans une partie':'Un terrain entier'} · {r.offeredResourceName??r.sportKey}
          {r.heldReservation?.totalPrice ? ' · '+Number(r.heldReservation.totalPrice).toFixed(2)+' € pour le terrain' : ''}</p>
        <div className={styles.row}>
          {r.matchId?<Link className={styles.button} href={'/parties/'+r.matchId}>Voir et confirmer <Icon name="arrowR" size={16}/></Link>
            :<button className={styles.button} disabled={!!busy} onClick={()=>void act(r.id,'checkout')}>Voir et confirmer <Icon name="arrowR" size={16}/></button>}
          <button className={styles.button+' '+styles.quiet} disabled={!!busy} onClick={()=>void act(r.id,'withdraw')}>Passer mon tour</button>
        </div><p style={{marginBottom:0,fontSize:12}}>{offerLive(r)?'Sans réponse dans le délai, la priorité passe au joueur suivant.':'Le premier qui confirme obtient la disponibilité. Vous devez confirmer vous-même.'}</p>
      </article>)}</>}
      <div className={styles.filters} role="group" aria-label="Filtrer les demandes">{([['active','En cours'],['wait','En attente'],['alerts','Alertes'],['history','Historique']] as const).map(([key,label])=><button key={key} aria-pressed={filter===key} onClick={()=>setFilter(key)}>{label}</button>)}</div>
      {loading?<p role="status" className={styles.hint}>Chargement de vos demandes…</p>:<>
      <div className={styles.stack}>{visible.map(r=><article key={r.id} id={'request-'+r.id} className={styles.card+(highlight===r.id?' '+styles.highlight:'')}>
        <div className={styles.row+' '+styles.between}><span className={styles.eyebrow}>{r.matchId?'Place dans une partie':'Terrain entier'}</span><span className={styles.badge}>{requestLabel(r,now)}</span></div>
        <h2 className={styles.title}>{dt(r.startTime)} · {tm(r.startTime)} – {tm(r.endTime)}</h2>
        <p>{r.sportKey} · {r.match?.resource.name ?? (r.resourceNames?.length?r.resourceNames.join(', '):'Tous les terrains compatibles')}</p>
        {requestIsActive(r)&&r.automaticUntil&&<div className={styles.auto}><strong>Automatique {Date.parse(r.automaticUntil)>now?'jusqu’au':'arrêté depuis le'} {dt(r.automaticUntil)} à {tm(r.automaticUntil)}</strong>{(r.maxPriceCents??0)/100} € maximum pour le terrain · Ensuite, vous confirmez.</div>}
        {r.lastError&&<p>{r.lastError==='ALTERNATIVE_CONFIRMED'?'Une autre demande a été confirmée pour cet horaire.':waitlistError(new Error(r.lastError))}</p>}
        <div className={styles.foot}><span>{r.status==='CONFIRMED'?'À retrouver dans votre agenda':requestIsActive(r)?'Priorité selon l’ordre d’inscription':'Demande terminée'}</span><button className={styles.button+' '+styles.quiet} onClick={()=>setDetail(r.id)} aria-label={'Détails de la demande du '+dt(r.startTime)+' à '+tm(r.startTime)}>Détails <Icon name="arrowR" size={15}/></button></div>
      </article>)}
      {showAlerts && slots.map(a=>{const label=slotAlertRowLabel(a,tz);return <article className={styles.card} key={'slot-'+a.id}><div className={styles.row+' '+styles.between}><span className={styles.eyebrow}>Alerte de terrain</span><span className={styles.badge}>Sans priorité</span></div><h2 className={styles.title}>{label.main}</h2><p>{label.sub || (a.recurring?'Recherche récurrente':'Recherche ponctuelle')}</p><div className={styles.foot}><span>Vous serez prévenu si un créneau correspond.</span><button className={styles.button+' '+styles.quiet} disabled={!!busy} onClick={()=>void removeAlert('slot',a.id)} aria-label={'Supprimer l’alerte de terrain '+label.main}>Supprimer</button></div></article>})}
      {showAlerts && matches.map(a=>{const label=alertRowLabel(a,tz,club.levelSystemEnabled);return <article className={styles.card} key={'match-'+a.id}><div className={styles.row+' '+styles.between}><span className={styles.eyebrow}>Alerte de partie</span><span className={styles.badge}>Sans priorité</span></div><h2 className={styles.title}>{label.main}</h2><p>{label.sub || (a.recurring?'Recherche récurrente':'Recherche ponctuelle')}</p><div className={styles.foot}><span>Vous serez prévenu si une partie correspond.</span><button className={styles.button+' '+styles.quiet} disabled={!!busy} onClick={()=>void removeAlert('match',a.id)} aria-label={'Supprimer l’alerte de partie '+label.main}>Supprimer</button></div></article>})}
      </div>{visible.length+alertCount===0&&!error&&<div className={styles.empty}><h2>{filter==='history'?'Tout commence ici.':'Aucune demande dans cette vue.'}</h2><p>{filter==='history'?'Vos demandes terminées restent consultables ici pendant 30 jours.':'Créez une alerte ou inscrivez-vous sur une liste pour votre prochain créneau.'}</p>{filter!=='history'&&<button className={styles.button} onClick={()=>setSheet('choice')}>Créer une demande</button>}</div>}
      </>}
      <p className={styles.hint}>Une demande confirmée rejoint votre agenda. Une alerte seule ne réserve aucune place.</p>
    </section><aside className={styles.aside}><div className={styles.card}><div className={styles.row}><Icon name="lock" size={18}/><span className={styles.eyebrow}>Vous gardez la main</span></div><h2 style={{marginTop:15}}>Pas de surprise<br/>à la dernière minute.</h2>
      <div className={styles.rule}><Icon name="clock" size={18}/><div><strong>Au moins {overview?.policy.minNoticeHours??3} h avant</strong><p>L’automatique s’arrête à votre heure limite. Vous pouvez choisir davantage de préavis.</p></div></div>
      <div className={styles.rule}><Icon name="check" size={18}/><div><strong>Ensuite, vous confirmez</strong><p>Après cette limite, aucune attribution automatique ne peut vous engager.</p></div></div>
    </div><div className={styles.card}><h2>Une demande, un engagement clair.</h2><p><strong>Alerte :</strong> être prévenu sans priorité.</p><p><strong>Liste d’attente :</strong> une proposition selon votre rang et vos critères.</p><p><strong>Automatique :</strong> uniquement avec votre accord, dans les limites acceptées.</p></div><p className={styles.hint}>Heures du club · {tz}<br/><Link href="/me/notifications/settings">Gérer mes notifications</Link></p></aside></div>
    {sheet==='choice'&&<SheetShell appearance="reservation" label="Choisir une demande" onClose={()=>setSheet(null)}><div className={styles.sheet}><div className={styles.row+' '+styles.between}><span className={styles.eyebrow}>Votre prochaine disponibilité</span><button className={styles.button+' '+styles.quiet} onClick={()=>setSheet(null)} aria-label="Fermer">✕</button></div><h2>Que souhaitez-vous retrouver ?</h2>
      <button className={styles.choice} style={{width:'100%',textAlign:'left',color:'var(--rq-text)'}} disabled={!overview?.policy.enabled} onClick={()=>setSheet('wait')}><strong>Attendre un terrain</strong><small>Un horaire précis, avec une priorité temporaire.</small></button>
      <button className={styles.choice} style={{width:'100%',textAlign:'left',color:'var(--rq-text)'}} onClick={()=>setSheet('slot-alert')}><strong>Être alerté pour un terrain</strong><small>Une recherche ponctuelle ou récurrente, sans priorité.</small></button>
      <button className={styles.choice} style={{width:'100%',textAlign:'left',color:'var(--rq-text)'}} onClick={()=>setSheet('match-alert')}><strong>Être alerté pour une partie</strong><small>Retrouver des joueurs sur vos disponibilités.</small></button>
      <p className={styles.hint}>Pour attendre une place dans une partie précise, ouvrez sa fiche dans <Link href="/parties">Parties</Link>.</p>
    </div></SheetShell>}
    {sheet==='wait'&&overview&&<WaitlistCreateSheet club={club} token={token} overview={overview} initial={initial} onClose={()=>setSheet(null)} onCreated={created}/>}
    {sheet==='slot-alert'&&<SlotAlertSheet club={club} token={token} initial={initialAlert} onClose={()=>setSheet(null)} onCreated={created}/>}
    {sheet==='match-alert'&&<MatchAlertSheet club={club} token={token} initial={initialAlert} onClose={()=>setSheet(null)} onCreated={created}/>}
    {selected&&<SheetShell appearance="reservation" label="Détails de votre demande" onClose={()=>setDetail(null)}><div className={styles.sheet}>
      <div className={styles.row+' '+styles.between}><span className={styles.eyebrow}>{requestLabel(selected,now)}</span><button className={styles.button+' '+styles.quiet} onClick={()=>setDetail(null)} aria-label="Fermer les détails">✕</button></div><h2>{dt(selected.startTime)}<br/>{tm(selected.startTime)} – {tm(selected.endTime)}</h2>
      <div className={styles.detail}><span>Demande</span><strong>{selected.matchId?'Une place dans cette partie':'Un terrain entier'}</strong></div>
      <div className={styles.detail}><span>Inscription</span><strong>{dt(selected.createdAt)} à {tm(selected.createdAt)}</strong></div>
      {selected.automaticUntil&&<><div className={styles.detail}><span>Limite automatique</span><strong>{dt(selected.automaticUntil)} à {tm(selected.automaticUntil)}</strong></div><div className={styles.detail}><span>Budget total maximum</span><strong>{(selected.maxPriceCents??0)/100} €</strong></div></>}
      <p className={styles.notice}>Les demandes sont traitées dans l’ordre d’inscription, parmi les joueurs encore éligibles et les terrains acceptés. Le temps total de priorité est plafonné à {overview?.policy.priorityMinutes??20} minutes.</p>
      <div className={styles.actions}>{selected.status==='CONFIRMED'?<Link className={styles.button+' '+styles.primary} href="/me/reservations">Mon agenda</Link>:requestIsActive(selected)&&<>
        {selected.automaticUntil&&<button className={styles.button} disabled={!!busy} onClick={()=>void act(selected.id,'manual')}>Désactiver l’automatique</button>}
        <button className={styles.button+' '+styles.quiet} disabled={!!busy} onClick={()=>void act(selected.id,'withdraw')}>Quitter la liste</button></>}</div>
    </div></SheetShell>}
    {checkout&&<BookingModal slot={{startTime:checkout.reservation.startTime,endTime:checkout.reservation.endTime,available:true,price:checkout.reservation.totalPrice,offPeak:checkout.offPeak}}
      initialReservation={checkout.reservation} initialExpiresAt={checkout.expiresAt}
      packages={benefits?.packages} subscriptions={benefits?.subscriptions} hasCardOnFile={benefits?.hasCardOnFile}
      resourceId={checkout.resource.id} resourceName={checkout.resource.name} price={checkout.reservation.totalPrice}
      duration={(Date.parse(checkout.reservation.endTime)-Date.parse(checkout.reservation.startTime))/60_000}
      sportKey={checkout.resource.clubSport.sport.key} soldWhole={checkout.resource.clubSport.sport.soldWhole}
      format={checkout.resource.attributes?.format} token={token} timezone={tz} slug={club.slug} clubId={club.id}
      requireOnlinePayment={club.requireOnlinePayment} requireCardFingerprint={club.requireCardFingerprint}
      stripeActive={clubStripeActive(club)} cancellationCutoffHours={club.cancellationCutoffHours} refundOnCancelWithinCutoff={club.refundOnCancelWithinCutoff}
      onClose={()=>{setCheckout(null);void load();}} onConfirmed={()=>{setCheckout(null);setMessage('Votre réservation est confirmée. Retrouvez-la dans votre agenda.');void load();}}/>}
  </main></Screen>;
}
