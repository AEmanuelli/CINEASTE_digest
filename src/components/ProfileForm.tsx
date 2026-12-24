import { useState, type FormEvent } from 'react';
import { Check, ChevronDown, ChevronUp, Save } from 'lucide-react';
import {
  CINEASTE_CATEGORIES,
  LIMITS,
  profileMissingFields,
  type ActorProfileData,
  type CineasteCategory,
} from '../shared/types';

interface ProfileFormProps {
  initialProfile: ActorProfileData;
  onSave: (profile: ActorProfileData) => Promise<void>;
}

export function ProfileForm({ initialProfile, onSave }: ProfileFormProps) {
  const [form, setForm] = useState<ActorProfileData>({
    ...initialProfile,
    categories: initialProfile.categories?.length
      ? initialProfile.categories
      : ['comediens', 'techniciens'],
  });
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const missing = profileMissingFields(form);
  const wantsComediens = form.categories.includes('comediens');
  const wantsMateriel = form.categories.includes('materiel');

  const update = <K extends keyof ActorProfileData>(key: K, value: ActorProfileData[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setSavedNotice(false);
    setError(null);
  };

  const toggleCategory = (catId: CineasteCategory) => {
    setForm((prev) => {
      const exists = prev.categories.includes(catId);
      const next = exists
        ? prev.categories.filter((c) => c !== catId)
        : [...prev.categories, catId];
      return { ...prev, categories: next };
    });
    setSavedNotice(false);
    setError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (form.categories.length === 0) {
      setError('Sélectionne au moins une rubrique cineaste.org à suivre.');
      return;
    }
    setSaving(true);
    setError(null);
    setSavedNotice(false);
    try {
      await onSave(form);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’enregistrer ton profil.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-8 space-y-5">
        <div className="bg-white rounded-2xl border border-[#e8d6da] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-bold text-[#1a0d10]">Que cherches-tu sur cineaste.org ?</h3>
              <p className="text-xs text-[#5d4a4e] mt-0.5">
                Coche toutes les rubriques qui t&apos;intéressent : le tri s&apos;adapte automatiquement.
              </p>
            </div>
            <button
              type="button"
              onClick={() => update('categories', CINEASTE_CATEGORIES.map((c) => c.id))}
              className="text-xs font-semibold text-[#b3122e] underline cursor-pointer"
            >
              Tout sélectionner
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {CINEASTE_CATEGORIES.map((cat) => {
              const checked = form.categories.includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => toggleCategory(cat.id)}
                  className={`text-left p-3.5 rounded-xl border-2 transition cursor-pointer flex items-start gap-3 ${
                    checked
                      ? 'border-[#b3122e] bg-[#fde8ec]/70'
                      : 'border-[#e8d6da] bg-white hover:bg-[#fbf3f4]'
                  }`}
                >
                  <span
                    className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                      checked
                        ? 'bg-[#b3122e] border-[#b3122e] text-white'
                        : 'border-[#c4b0b4] bg-white'
                    }`}
                  >
                    {checked && <Check className="w-3.5 h-3.5" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-[#1a0d10]">{cat.label}</span>
                    <span className="block text-xs text-[#5d4a4e] leading-snug mt-0.5">
                      {cat.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#e8d6da] p-6 space-y-4">
          <h3 className="text-lg font-bold text-[#1a0d10]">Qui es-tu et que fais-tu ?</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5 sm:col-span-2">
              <span className="text-sm font-semibold">
                Prénom et nom <span className="text-[#b3122e]">*</span>
              </span>
              <input
                type="text"
                required
                maxLength={LIMITS.nom}
                value={form.nom}
                onChange={(e) => update('nom', e.target.value)}
                placeholder="Camille Martin"
                className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5 sm:col-span-2">
              <span className="text-sm font-semibold">Métiers, postes ou projets visés</span>
              <input
                type="text"
                maxLength={LIMITS.metiers}
                value={form.metiers}
                onChange={(e) => update('metiers', e.target.value)}
                placeholder="Ex. comédien, chef opérateur, monteur DaVinci, ingénieur son, assistant réal, producteur…"
                className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
              />
              <span className="text-xs text-[#5d4a4e]">
                Indique autant de rôles ou de métiers que tu veux (technique, artistique, prod…).
              </span>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Ville</span>
              <input
                type="text"
                maxLength={LIMITS.ville}
                value={form.ville}
                onChange={(e) => update('ville', e.target.value)}
                placeholder="Paris"
                className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Disponibilités</span>
              <input
                type="text"
                maxLength={LIMITS.disponibilites}
                value={form.disponibilites}
                onChange={(e) => update('disponibilites', e.target.value)}
                placeholder="Ex. soirs, week-ends, janvier–mars"
                className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
              />
            </label>

            {(wantsMateriel || form.materiel) && (
              <label className="flex flex-col gap-1.5 sm:col-span-2">
                <span className="text-sm font-semibold">Matériel possédé, proposé ou recherché</span>
                <textarea
                  rows={2}
                  maxLength={LIMITS.materiel}
                  value={form.materiel}
                  onChange={(e) => update('materiel', e.target.value)}
                  placeholder="Ex. Sony FX3, optiques vintage, kit son Zoom F6, lumières Aputure…"
                  className="p-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none resize-y"
                />
              </label>
            )}
          </div>
        </div>

        {wantsComediens && (
          <div className="bg-white rounded-2xl border border-[#e8d6da] p-6 space-y-4">
            <h3 className="text-lg font-bold text-[#1a0d10]">Détails casting (pour les rôles comédiens)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <span className="text-sm font-semibold">Rôles visés</span>
                <div className="flex flex-wrap gap-2.5">
                  {(
                    [
                      ['femme', 'Féminins'],
                      ['homme', 'Masculins'],
                      ['', 'Tous / non précisé'],
                    ] as const
                  ).map(([value, label]) => (
                    <label
                      key={label}
                      className={`inline-flex items-center gap-2 px-4 min-h-11 rounded-full border-2 cursor-pointer text-sm font-medium transition ${
                        form.genre === value
                          ? 'border-[#b3122e] bg-[#fde8ec] font-semibold'
                          : 'border-[#e8d6da] bg-white hover:bg-[#fbf3f4]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="genre"
                        value={value}
                        checked={form.genre === value}
                        onChange={() => update('genre', value)}
                        className="accent-[#b3122e]"
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </div>

              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold">Date de naissance</span>
                <input
                  type="date"
                  value={form.naissance}
                  onChange={(e) => update('naissance', e.target.value)}
                  className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
                />
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold">Taille (cm)</span>
                <input
                  type="number"
                  min={0}
                  max={260}
                  value={form.tailleCm || ''}
                  onChange={(e) => update('tailleCm', e.target.value ? parseInt(e.target.value, 10) : 0)}
                  placeholder="170"
                  className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
                />
              </label>

              <label className="flex flex-col gap-1.5 sm:col-span-2">
                <span className="text-sm font-semibold">Physique</span>
                <input
                  type="text"
                  maxLength={LIMITS.physique}
                  value={form.physique}
                  onChange={(e) => update('physique', e.target.value)}
                  placeholder="yeux verts, cheveux bruns courts"
                  className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
                />
              </label>
            </div>
          </div>
        )}

        <div className="bg-white rounded-2xl border border-[#e8d6da] p-6 space-y-4">
          <h3 className="text-lg font-bold text-[#1a0d10]">Parcours & compétences</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5 sm:col-span-2">
              <span className="text-sm font-semibold">Formation</span>
              <input
                type="text"
                maxLength={LIMITS.formation}
                value={form.formation}
                onChange={(e) => update('formation', e.target.value)}
                placeholder="École de cinéma, conservatoire, autodidacte…"
                className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5 sm:col-span-2">
              <span className="text-sm font-semibold">Expérience & références</span>
              <textarea
                rows={3}
                maxLength={LIMITS.experience}
                value={form.experience}
                onChange={(e) => update('experience', e.target.value)}
                placeholder="Tes vrais projets, films, tournages ou clients. Rien d’autre ne sera inventé."
                className="p-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none resize-y"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Langues</span>
              <input
                type="text"
                maxLength={LIMITS.langues}
                value={form.langues}
                onChange={(e) => update('langues', e.target.value)}
                placeholder="français, anglais courant"
                className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Talents / logiciels / outils</span>
              <input
                type="text"
                maxLength={LIMITS.pratiques}
                value={form.pratiques}
                onChange={(e) => update('pratiques', e.target.value)}
                placeholder="Premiere, DaVinci, Pro Tools, danse, escrime…"
                className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
              />
            </label>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#e8d6da] p-6 space-y-4">
          <h3 className="text-lg font-bold text-[#1a0d10]">Tes contacts et liens</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Téléphone</span>
              <input
                type="tel"
                maxLength={LIMITS.telephone}
                value={form.telephone}
                onChange={(e) => update('telephone', e.target.value)}
                placeholder="06 12 34 56 78"
                className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Email de contact</span>
              <input
                type="email"
                maxLength={LIMITS.email}
                value={form.email}
                onChange={(e) => update('email', e.target.value)}
                placeholder="camille@exemple.fr"
                className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5 sm:col-span-2">
              <span className="text-sm font-semibold">Portfolio, bande démo ou showreel</span>
              <input
                type="url"
                maxLength={LIMITS.portfolio}
                value={form.portfolio}
                onChange={(e) => update('portfolio', e.target.value)}
                placeholder="https://…"
                className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Lien photo (Drive ou web)</span>
              <input
                type="url"
                maxLength={LIMITS.photoUrl}
                value={form.photoUrl}
                onChange={(e) => update('photoUrl', e.target.value)}
                placeholder="https://drive.google.com/…"
                className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Lien CV</span>
              <input
                type="url"
                maxLength={LIMITS.cvUrl}
                value={form.cvUrl}
                onChange={(e) => update('cvUrl', e.target.value)}
                placeholder="https://drive.google.com/…"
                className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
              />
            </label>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#e8d6da] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="w-full px-6 py-4 flex items-center justify-between font-bold text-base text-[#1a0d10] hover:bg-[#fbf3f4] transition cursor-pointer"
          >
            <span>Plus de réglages (facultatif)</span>
            {showAdvanced ? <ChevronUp className="w-5 h-5 text-[#b3122e]" /> : <ChevronDown className="w-5 h-5 text-[#b3122e]" />}
          </button>

          {showAdvanced && (
            <div className="px-6 pb-6 pt-2 space-y-5 border-t border-[#e8d6da]">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex items-center gap-2.5 text-sm font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.benevole}
                    onChange={(e) => update('benevole', e.target.checked)}
                    className="w-5 h-5 accent-[#b3122e]"
                  />
                  J&apos;accepte les projets bénévoles
                </label>

                <label className="flex items-center gap-2.5 text-sm font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.benevoleHorsZone}
                    onChange={(e) => update('benevoleHorsZone', e.target.checked)}
                    className="w-5 h-5 accent-[#b3122e]"
                  />
                  Même loin de chez moi
                </label>

                {wantsComediens && (
                  <label className="flex items-center gap-2.5 text-sm font-medium cursor-pointer sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={form.figuration}
                      onChange={(e) => update('figuration', e.target.checked)}
                      className="w-5 h-5 accent-[#b3122e]"
                    />
                    J&apos;accepte la figuration sans texte
                  </label>
                )}

                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-semibold">Zone privilégiée</span>
                  <input
                    type="text"
                    maxLength={LIMITS.zone}
                    value={form.zone}
                    onChange={(e) => update('zone', e.target.value)}
                    placeholder="Paris / Île-de-France"
                    className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-semibold">Ce que je refuse</span>
                  <input
                    type="text"
                    maxLength={LIMITS.exclusions}
                    value={form.exclusions}
                    onChange={(e) => update('exclusions', e.target.value)}
                    placeholder="nu, pub alcool…"
                    className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1.5 sm:col-span-2">
                  <span className="text-sm font-semibold">Ce que je recherche en priorité</span>
                  <input
                    type="text"
                    maxLength={LIMITS.bonus}
                    value={form.bonus}
                    onChange={(e) => update('bonus', e.target.value)}
                    placeholder="documentaire, clip, long-métrage, anglais…"
                    className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1.5 sm:col-span-2">
                  <span className="text-sm font-semibold">Ton de tes messages</span>
                  <input
                    type="text"
                    maxLength={LIMITS.styleMails}
                    value={form.styleMails}
                    onChange={(e) => update('styleMails', e.target.value)}
                    placeholder="chaleureux et direct"
                    className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
                  />
                </label>

                <label className="flex flex-col gap-1.5 sm:col-span-2 max-w-[240px]">
                  <span className="text-sm font-semibold">Score minimal (1–100)</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={form.seuilScore}
                    onChange={(e) => update('seuilScore', parseInt(e.target.value || '35', 10))}
                    className="min-h-11 px-3.5 rounded-xl border border-[#e8d6da] bg-white focus:border-[#b3122e] outline-none"
                  />
                </label>
              </div>
            </div>
          )}
        </div>
      </div>

      <aside className="lg:col-span-4 lg:sticky lg:top-24 bg-white rounded-2xl border-2 border-[#b3122e] p-6 space-y-4">
        <h3 className="text-lg font-bold text-[#1a0d10]">Profil privé</h3>
        {missing.length === 0 ? (
          <p className="text-sm font-semibold text-[#1d7a45]">
            ✓ Prêt pour {form.categories.length} rubrique(s) cineaste.org.
          </p>
        ) : (
          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-[#1a0d10]">Pour affiner encore :</p>
            <ul className="list-disc pl-5 text-sm text-[#5d4a4e] space-y-1">
              {missing.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        <p className="text-xs text-[#5d4a4e] leading-relaxed">
          Sauvegardé dans ton compte privé — retrouvé automatiquement sur tous tes appareils.
        </p>

        {error && (
          <p className="text-xs text-[#9c1028] bg-[#fbf3f4] border border-[#e8d6da] rounded-xl p-3">{error}</p>
        )}

        <button
          type="submit"
          disabled={saving}
          className={`w-full min-h-12 rounded-full font-semibold text-sm flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60 ${
            savedNotice
              ? 'bg-[#1d7a45] text-white'
              : 'bg-[#b3122e] text-white hover:bg-[#9c1028]'
          }`}
        >
          {savedNotice ? (
            <>
              <Check className="w-4 h-4" /> Enregistré
            </>
          ) : (
            <>
              <Save className="w-4 h-4" /> {saving ? 'Enregistrement…' : 'Enregistrer mon profil'}
            </>
          )}
        </button>
      </aside>
    </form>
  );
}
