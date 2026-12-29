'use client';
import { useRef, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { AdminResource, Sponsor } from '@/lib/api';
import { CourtProfile, CourtProfileData } from '@/components/court/CourtProfile';
import { DialogShell } from '@/components/ui/DialogShell';
import { thisResource } from '@/lib/booking/resourceNoun';

export interface CourtProfileStudioResult {
  description: string | null;
  sponsorId: string | null;
}

// Modale « Fiche du terrain » sur /admin/courts : photo (upload immédiat), description,
// partenaire (sponsors existants du club), aperçu joueur en direct — pattern OfferStudio.
export function CourtProfileStudio({ resource, sponsors, busy, error, onClose, onSubmit, onUploadPhoto }: {
  resource: AdminResource;
  sponsors: Sponsor[];
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (result: CourtProfileStudioResult) => void;
  onUploadPhoto: (file: File) => void;
}) {
  const { th } = useTheme();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [description, setDescription] = useState(resource.description ?? '');
  const [sponsorId, setSponsorId] = useState(resource.sponsorId ?? '');
  const [previewFileUrl, setPreviewFileUrl] = useState<string | null>(null);
  const [pickedFileName, setPickedFileName] = useState<string | null>(null);

  const chosenSponsor = sponsors.find((s) => s.id === sponsorId) ?? null;
  const preview: CourtProfileData = {
    id: resource.id, name: resource.name, attributes: resource.attributes,
    price: resource.price, offPeakPrice: resource.offPeakPrice,
    photoUrl: previewFileUrl ?? resource.photoUrl,
    description: description.trim() || null,
    sponsor: chosenSponsor ? { name: chosenSponsor.name, logoUrl: chosenSponsor.logoUrl, linkUrl: chosenSponsor.linkUrl } : null,
    clubSport: resource.clubSport,
  };

  const onPickFile = (file: File | null) => {
    if (!file) return;
    setPreviewFileUrl(URL.createObjectURL(file));
    setPickedFileName(file.name);
    onUploadPhoto(file);
  };

  const fieldLabel = { fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute, display: 'flex', flexDirection: 'column' as const, gap: 6 };
  const fieldInput = { border: `1px solid ${th.line}`, background: th.bg, color: th.text, borderRadius: 8, padding: '8px 10px', fontFamily: th.fontUI, fontSize: 14 };

  return (
    <DialogShell
      title={`Fiche de ${resource.name}`}
      width={760}
      error={error}
      onClose={onClose}
      footer={(requestClose) => <>
        <button type="button" disabled={busy}
          onClick={() => onSubmit({ description: description.trim() || null, sponsorId: sponsorId || null })}
          style={{ border: 'none', background: th.accent, color: th.onAccent, borderRadius: 999, padding: '9px 20px', fontFamily: th.fontUI, fontWeight: 700, fontSize: 13.5, cursor: 'pointer' }}>
          {busy ? 'Enregistrement…' : 'Enregistrer'}
        </button>
        <button type="button" onClick={requestClose} disabled={busy}
          style={{ border: `1px solid ${th.line}`, background: 'transparent', color: th.text, borderRadius: 999, padding: '9px 18px', fontFamily: th.fontUI, fontWeight: 600, fontSize: 13.5, cursor: 'pointer' }}>Annuler</button>
      </>}
    >
      <div className="pl-create-grid">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <label style={fieldLabel}>
            Photo
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: 'none' }}
              onChange={(e) => onPickFile(e.target.files?.[0] ?? null)} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" onClick={() => fileRef.current?.click()}
                style={{ border: `1px solid ${th.line}`, background: 'transparent', color: th.text, borderRadius: 999, padding: '8px 16px', fontFamily: th.fontUI, fontWeight: 600, fontSize: 13, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                🖼 {resource.photoUrl || previewFileUrl ? 'Changer la photo' : 'Choisir une photo'}
              </button>
              <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint }}>
                {pickedFileName ?? (resource.photoUrl ? 'Photo actuelle conservée' : 'Aucune photo')}
              </span>
            </div>
          </label>
          <label style={fieldLabel}>
            Description
            <textarea aria-label="Description" value={description} maxLength={400} rows={4}
              onChange={(e) => setDescription(e.target.value)} style={{ ...fieldInput, resize: 'vertical' }} />
            <span style={{ alignSelf: 'flex-end', color: th.textFaint, fontSize: 11 }}>{description.length}/400</span>
          </label>
          <label style={fieldLabel}>
            Partenaire
            <select aria-label="Partenaire" value={sponsorId} onChange={(e) => setSponsorId(e.target.value)} style={fieldInput}>
              <option value="">Aucun</option>
              {sponsors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        </div>
        <div className="pl-create-recap">
          <div style={{ fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, color: th.textFaint, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>Aperçu joueur</div>
          <CourtProfile resource={preview} ctaLabel={`Réserver ${thisResource(resource.clubSport?.sport?.resourceNoun)}`} onCta={() => {}} />
        </div>
      </div>
    </DialogShell>
  );
}
