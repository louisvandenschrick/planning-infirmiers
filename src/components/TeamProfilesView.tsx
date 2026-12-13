import React, { useEffect, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  FileDown,
  Lock,
  Pencil,
  Save,
  Trash2,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import {
  Cabinet,
  CabinetInvite,
  CabinetMember,
  ContractType,
  DayOverride,
  NursePrivateContact,
  NurseProfile,
  ReplacementRequest,
} from '../types/planning';
import { getNursePrivateContact } from '../services/cabinetService';
import {
  exportPersonalPeriodPDF,
  exportPersonalPlanningPDF,
  exportReplacementPeriodGeneralPDF,
} from '../utils/pdfExporter';
import {
  evaluateReplacementCandidates,
  formatDateFR,
  isUnnamedSubstitute,
  sortNursesForPlanning,
} from '../utils/planningEngine';

interface TeamProfilesViewProps {
  cabinet: Cabinet;
  selectedYear: number;
  nurses: NurseProfile[];
  overrides: DayOverride[];
  replacements: ReplacementRequest[];
  isReadOnly: boolean;
  canManageAccess: boolean;
  members: CabinetMember[];
  invites: CabinetInvite[];
  onUpdateProfile: (
    nurseId: string,
    profile: {
      firstName: string;
      lastName: string;
      initials: string;
      contractType: ContractType;
      rotationSlot: number;
      avatarColor: string;
      availabilityNote: string;
      isActive: boolean;
    },
    privateContact: NursePrivateContact
  ) => Promise<void>;
  onUpdateCabinet: (updates: {
    name: string;
    baseYear: number;
    cycleAnchorDate: string;
  }) => Promise<void>;
  onOpenReplacementModal: (nurseId: string) => void;
  onAcceptReplacement: (request: ReplacementRequest, replacementNurse: NurseProfile) => Promise<void>;
  onCancelReplacement: (requestId: string) => Promise<void>;
  onCreateInvite: (input: {
    email: string;
    memberRole: 'nurse' | 'reader';
    linkedNurseId: string;
  }) => Promise<void>;
  onRevokeInvite: (inviteId: string) => Promise<void>;
  onRemoveMember: (memberUid: string, inviteId?: string) => Promise<void>;
}

const AVATAR_COLORS = [
  '#0284C7',
  '#0D9488',
  '#4F46E5',
  '#2563EB',
  '#D97706',
  '#7C3AED',
  '#DC2626',
  '#059669',
];

export function TeamProfilesView({
  cabinet,
  selectedYear,
  nurses,
  overrides,
  replacements,
  isReadOnly,
  canManageAccess,
  members,
  invites,
  onUpdateProfile,
  onUpdateCabinet,
  onOpenReplacementModal,
  onAcceptReplacement,
  onCancelReplacement,
  onCreateInvite,
  onRevokeInvite,
  onRemoveMember,
}: TeamProfilesViewProps) {
  const sorted = sortNursesForPlanning(nurses);
  const permanents = sorted.filter((n) => n.contractType === 'permanent');
  const remplacants = sorted.filter((n) => n.contractType === 'remplacant');
  const pendingRequests = replacements.filter((r) => r.status === 'pending');

  const [editingNurse, setEditingNurse] = useState<NurseProfile | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [initials, setInitials] = useState('');
  const [contractType, setContractType] = useState<ContractType>('permanent');
  const [rotationSlot, setRotationSlot] = useState(1);
  const [avatarColor, setAvatarColor] = useState('#0284C7');
  const [availabilityNote, setAvailabilityNote] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [phone, setPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [loadingPrivate, setLoadingPrivate] = useState(false);
  const [savingNurse, setSavingNurse] = useState(false);

  // Cabinet settings form
  const [cabName, setCabName] = useState(cabinet.name);
  const [cabYear, setCabYear] = useState(cabinet.baseYear);
  const [cabAnchor, setCabAnchor] = useState(cabinet.cycleAnchorDate);
  const [savingCab, setSavingCab] = useState(false);
  const [cabSavedNotice, setCabSavedNotice] = useState(false);

  // Access invite form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'reader' | 'nurse'>('reader');
  const [inviteNurseId, setInviteNurseId] = useState<string>('nurse_remplacant_1');
  const [sendingInvite, setSendingInvite] = useState(false);
  const [inviteError, setInviteError] = useState('');

  useEffect(() => {
    setCabName(cabinet.name);
    setCabYear(cabinet.baseYear);
    setCabAnchor(cabinet.cycleAnchorDate);
  }, [cabinet]);

  const startEditing = async (nurse: NurseProfile) => {
    if (isReadOnly) return;
    setEditingNurse(nurse);
    setFirstName(nurse.firstName);
    setLastName(nurse.lastName);
    setInitials(nurse.initials);
    setContractType(nurse.contractType);
    setRotationSlot(nurse.rotationSlot || 1);
    setAvatarColor(nurse.avatarColor);
    setAvailabilityNote(nurse.availabilityNote);
    setIsActive(nurse.isActive);
    setPhone('');
    setContactEmail('');
    setLoadingPrivate(true);
    try {
      const contact = await getNursePrivateContact(cabinet.id, nurse.id);
      setPhone(contact.phone);
      setContactEmail(contact.contactEmail);
    } finally {
      setLoadingPrivate(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly || !editingNurse) return;
    setSavingNurse(true);
    try {
      await onUpdateProfile(
        editingNurse.id,
        {
          firstName,
          lastName,
          initials,
          contractType,
          rotationSlot: contractType === 'remplacant' ? 0 : rotationSlot,
          avatarColor,
          availabilityNote,
          isActive,
        },
        { phone, contactEmail }
      );
      setEditingNurse(null);
    } finally {
      setSavingNurse(false);
    }
  };

  const handleSaveCabinet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    setSavingCab(true);
    try {
      await onUpdateCabinet({
        name: cabName,
        baseYear: cabYear,
        cycleAnchorDate: cabAnchor,
      });
      setCabSavedNotice(true);
      setTimeout(() => setCabSavedNotice(false), 2500);
    } finally {
      setSavingCab(false);
    }
  };

  const handleSendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError('');
    setSendingInvite(true);
    try {
      await onCreateInvite({
        email: inviteEmail,
        memberRole: inviteRole,
        linkedNurseId: inviteRole === 'reader' ? inviteNurseId : '',
      });
      setInviteEmail('');
    } catch (err) {
      setInviteError(
        err instanceof Error ? err.message : 'Impossible d’enregistrer l’invitation.'
      );
    } finally {
      setSendingInvite(false);
    }
  };

  const renderNurseCard = (nurse: NurseProfile) => {
    const isSubstitute = nurse.contractType === 'remplacant';
    const requestedCount = replacements.filter(
      (r) => r.requesterNurseId === nurse.id && r.status !== 'cancelled'
    ).length;
    const takenReplacements = replacements.filter(
      (r) => r.replacementNurseId === nurse.id && r.status === 'accepted'
    );

    return (
      <div
        key={nurse.id}
        className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
      >
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-10 h-10 rounded-lg flex items-center justify-center text-white font-semibold text-sm shrink-0"
                style={{ backgroundColor: nurse.avatarColor }}
              >
                {nurse.initials}
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-slate-900 truncate">
                  {nurse.firstName} {nurse.lastName}
                </h3>
                <p className="text-xs text-slate-500">
                  {nurse.contractType === 'permanent'
                    ? `Permanent · Poste de roulement ${nurse.rotationSlot}`
                    : isUnnamedSubstitute(nurse)
                    ? 'Remplaçant(e) · Accès lecteur · Nom à saisir'
                    : 'Remplaçant(e) · Accès lecteur'}
                  {!nurse.isActive ? ' · Inactif' : ''}
                </p>
              </div>
            </div>

            {!isReadOnly && (
              <button
                type="button"
                onClick={() => startEditing(nurse)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
              >
                <Pencil className="w-3.5 h-3.5" />
                {isUnnamedSubstitute(nurse) ? 'Saisir le nom' : 'Modifier'}
              </button>
            )}
          </div>

          <p className="text-xs text-slate-600 leading-relaxed min-h-[2.25rem]">
            {nurse.availabilityNote || 'Aucune note de disponibilité renseignée.'}
          </p>

          <div className="flex items-center gap-3 text-xs text-slate-500 pt-2 border-t border-slate-100 tabular-nums">
            {!isSubstitute && (
              <>
                <span>{requestedCount} demande(s) émise(s)</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span>{takenReplacements.length} remplacement(s) assuré(s)</span>
          </div>
        </div>

        <div className="space-y-2 pt-2 border-t border-slate-100">
          <div className={`grid gap-2 ${!isReadOnly && !isSubstitute ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {!isReadOnly && !isSubstitute && (
              <button
                type="button"
                onClick={() => onOpenReplacementModal(nurse.id)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
              >
                <CalendarPlus className="w-3.5 h-3.5 text-sky-700" />
                Demander rempl.
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                exportPersonalPlanningPDF({
                  nurse,
                  year: selectedYear,
                  cabinetName: cabinet.name,
                  nurses,
                  overrides,
                  replacements,
                  cycleAnchorDate: cabinet.cycleAnchorDate,
                })
              }
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5 text-slate-600" />
              Planning annuel {selectedYear} (PDF)
            </button>
          </div>

          {/* For substitutes: show assigned replacement periods with direct individual & general period PDF exports */}
          {isSubstitute && takenReplacements.length > 0 && (
            <div className="pt-2">
              <p className="text-[11px] font-medium text-slate-600 mb-1.5">
                Périodes de remplacement attribuées (impressions PDF) :
              </p>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {takenReplacements.map((req) => (
                  <div
                    key={req.id}
                    className="p-2 bg-sky-50/70 border border-sky-200 rounded-md space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 text-sky-950">
                      <span className="font-medium truncate">
                        Rempl. {req.requesterName}
                      </span>
                      <span className="font-mono-tabular text-[11px] shrink-0">
                        {formatDateFR(req.startDate).slice(4, 10)} →{' '}
                        {formatDateFR(req.endDate).slice(4, 10)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          exportPersonalPeriodPDF({
                            nurse,
                            startDate: req.startDate,
                            endDate: req.endDate,
                            cabinetName: cabinet.name,
                            nurses,
                            overrides,
                            replacements,
                            cycleAnchorDate: cabinet.cycleAnchorDate,
                          })
                        }
                        className="inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-semibold text-sky-950 bg-white border border-sky-300 rounded hover:bg-sky-100 cursor-pointer"
                      >
                        <FileDown className="w-3 h-3" />
                        Individuel
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          exportReplacementPeriodGeneralPDF({
                            startDate: req.startDate,
                            endDate: req.endDate,
                            cabinetName: cabinet.name,
                            nurses,
                            overrides,
                            replacements,
                            cycleAnchorDate: cabinet.cycleAnchorDate,
                            replacementRequest: req,
                          })
                        }
                        className="inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-slate-900 rounded hover:bg-slate-800 cursor-pointer"
                      >
                        <FileDown className="w-3 h-3" />
                        Général période
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Active requests emitted by permanent nurses */}
          {!isSubstitute && (() => {
            const ownActiveRequests = replacements.filter(
              (r) => r.requesterNurseId === nurse.id && r.status !== 'cancelled'
            );
            if (ownActiveRequests.length === 0) return null;
            return (
              <div className="pt-2">
                <p className="text-[11px] font-medium text-slate-600 mb-1.5">
                  Demandes émises :
                </p>
                <div className="space-y-1.5 max-h-28 overflow-y-auto">
                  {ownActiveRequests.slice(0, 3).map((req) => (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-md text-xs"
                    >
                      <span className="truncate text-slate-700">
                        {formatDateFR(req.startDate).slice(0, 10)} ·{' '}
                        {req.status === 'pending'
                          ? 'En attente'
                          : `Par ${req.replacementName}`}
                      </span>
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => onCancelReplacement(req.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded cursor-pointer shrink-0"
                          title="Annuler cette demande de remplacement"
                        >
                          <XCircle className="w-3 h-3" />
                          Annuler
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Only permanent nurses (in editor mode) can validate/assign pending shifts */}
          {!isReadOnly && !isSubstitute && (() => {
            const eligibleForNurse = pendingRequests.filter((req) => {
              if (req.requesterNurseId === nurse.id) return false;
              const ev = evaluateReplacementCandidates({
                requesterNurseId: req.requesterNurseId,
                startDate: req.startDate,
                endDate: req.endDate,
                nurses: sorted,
                overrides,
                replacements,
                cycleAnchorDate: cabinet.cycleAnchorDate,
                ignoreRequestId: req.id,
              });
              return ev.available.some((c) => c.nurse.id === nurse.id);
            });
            if (eligibleForNurse.length === 0) return null;
            return (
              <div className="pt-2">
                <p className="text-[11px] font-medium text-amber-800 mb-1.5">
                  Demandes compatibles (en repos) :
                </p>
                <div className="space-y-1.5 max-h-28 overflow-y-auto">
                  {eligibleForNurse.slice(0, 3).map((req) => (
                    <div
                      key={req.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-amber-50 border border-amber-200 rounded-md text-xs"
                    >
                      <span className="truncate text-amber-950">
                        {req.requesterName} · {formatDateFR(req.startDate).slice(0, 10)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onAcceptReplacement(req, nurse)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded cursor-pointer shrink-0"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Assigner
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-8">
      {isReadOnly && (
        <div className="bg-sky-50/70 border border-sky-200 rounded-xl px-4 py-3 flex items-start gap-2.5 text-xs text-sky-950">
          <Lock className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
          <span>
            <strong>Accès lecteur (Remplaçant)</strong> : vous pouvez consulter l’équipe et exporter votre planning individuel ainsi que le planning général sur vos périodes de remplacement.
          </span>
        </div>
      )}

      {/* Permanents Section */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Infirmières Permanentes ({permanents.length})
            </h2>
            <p className="text-xs text-slate-500">
              Assurent les 4 lignes du roulement décalé de 28 jours et gèrent les demandes de remplacement.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {permanents.map(renderNurseCard)}
        </div>
      </section>

      {/* Remplaçants Section */}
      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Infirmières Remplaçantes ({remplacants.length}) — Accès Lecteur
          </h2>
          <p className="text-xs text-slate-500">
            Consultent les plannings et impriment leur planning individuel ainsi que le planning général sur leur période de remplacement.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {remplacants.map(renderNurseCard)}
        </div>
      </section>

      {/* Cabinet Configuration (Permanent Editor Mode Only) */}
      {!isReadOnly && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Paramètres du cabinet et du roulement
            </h2>
            <p className="text-xs text-slate-500">
              La date d’ancrage par défaut (01/01/2027) aligne le cycle de 28 jours exactement sur le planning de référence 2027.
            </p>
          </div>
          <form onSubmit={handleSaveCabinet} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nom du cabinet
              </label>
              <input
                type="text"
                value={cabName}
                maxLength={100}
                required
                onChange={(e) => setCabName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Année par défaut
              </label>
              <input
                type="number"
                min={2024}
                max={2035}
                value={cabYear}
                onChange={(e) => setCabYear(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Date d’ancrage du cycle
              </label>
              <input
                type="date"
                value={cabAnchor}
                onChange={(e) => setCabAnchor(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div className="md:col-span-4 flex items-center justify-between pt-1">
              <span className="text-xs text-emerald-700 font-medium">
                {cabSavedNotice ? 'Paramètres enregistrés.' : ''}
              </span>
              <button
                type="submit"
                disabled={savingCab}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {savingCab ? 'Enregistrement...' : 'Enregistrer les paramètres'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Shared Access / Invitations (Permanent Google Accounts Only) */}
      {canManageAccess && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Accès partagé des comptes Google (Permanents &amp; Remplaçants lecteurs)
            </h2>
            <p className="text-xs text-slate-500">
              Tout nouveau compte Google non autorisé ici reste bloqué à l’entrée de l’application. Les comptes Permanents peuvent modifier le planning et autoriser de nouveaux comptes ; les comptes Remplaçants ont un accès strictement lecteur et impression PDF.
            </p>
          </div>

          <form onSubmit={handleSendInvite} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Email du compte Google à autoriser
              </label>
              <input
                type="email"
                required
                maxLength={120}
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="remplacant@gmail.com"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Droits d’accès
              </label>
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as 'reader' | 'nurse')}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="reader">Remplaçant (Lecteur uniquement)</option>
                <option value="nurse">Permanent (Édition complète)</option>
              </select>
            </div>

            {inviteRole === 'reader' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Profil associé
                </label>
                <select
                  value={inviteNurseId}
                  onChange={(e) => setInviteNurseId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {remplacants.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.firstName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="md:col-span-4 flex items-center justify-between gap-3">
              <span className="text-xs text-red-600">{inviteError}</span>
              <button
                type="submit"
                disabled={sendingInvite}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                {sendingInvite ? 'Ajout...' : 'Autoriser cet accès'}
              </button>
            </div>
          </form>

          {(invites.length > 0 || members.filter((m) => m.memberRole !== 'owner').length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
              {invites.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-700">Invitations envoyées</p>
                  <div className="space-y-1.5">
                    {invites.map((inv) => (
                      <div
                        key={inv.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-slate-800 truncate">{inv.email}</p>
                          <p className="text-[11px] text-slate-500">
                            {inv.memberRole === 'reader' ? 'Lecteur (Remplaçant)' : 'Édition (Permanent)'}{' '}
                            · {inv.status === 'accepted' ? 'Activé' : 'En attente de connexion'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void onRevokeInvite(inv.id)}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                          title="Supprimer l’invitation"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {members.filter((m) => m.memberRole !== 'owner').length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-700">Membres connectés</p>
                  <div className="space-y-1.5">
                    {members
                      .filter((m) => m.memberRole !== 'owner')
                      .map((m) => (
                        <div
                          key={m.uid}
                          className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800 truncate">{m.displayName}</p>
                            <p className="text-[11px] text-slate-500">
                              {m.memberRole === 'reader' ? 'Lecteur (Remplaçant)' : 'Édition (Permanent)'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void onRemoveMember(m.uid, m.inviteId)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-700 bg-white border border-red-200 rounded hover:bg-red-50 cursor-pointer"
                          >
                            Révoquer
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Edit Profile Modal (Permanent Editor Mode Only) */}
      {!isReadOnly && editingNurse && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-nurse-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h3 id="edit-nurse-title" className="text-base font-semibold text-slate-900">
                Modifier le profil — {editingNurse.firstName}
              </h3>
              <button
                type="button"
                onClick={() => setEditingNurse(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prénom (planning)
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nom</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Initiales (1–4 car.)
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={4}
                    value={initials}
                    onChange={(e) => setInitials(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 text-sm font-mono-tabular uppercase bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Statut</label>
                  <select
                    value={contractType}
                    onChange={(e) => setContractType(e.target.value as ContractType)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="permanent">Permanent (titulaire)</option>
                    <option value="remplacant">Remplaçant(e) — Lecteur</option>
                  </select>
                </div>

                {contractType === 'permanent' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Poste de roulement (1–4)
                    </label>
                    <select
                      value={rotationSlot}
                      onChange={(e) => setRotationSlot(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value={1}>Poste 1 (Décalage Odile)</option>
                      <option value={2}>Poste 2 (Décalage Cécile)</option>
                      <option value={3}>Poste 3 (Décalage Charley)</option>
                      <option value={4}>Poste 4 (Décalage Richard)</option>
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Couleur d’identification
                </label>
                <div className="flex items-center gap-2">
                  {AVATAR_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setAvatarColor(hex)}
                      className={`w-7 h-7 rounded-lg cursor-pointer transition-transform ${
                        avatarColor === hex ? 'ring-2 ring-offset-2 ring-slate-900 scale-105' : ''
                      }`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Couleur ${hex}`}
                    />
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Téléphone {loadingPrivate ? '(chargement...)' : '(privé cabinet)'}
                  </label>
                  <input
                    type="tel"
                    maxLength={30}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="06 00 00 00 00"
                    className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Email de contact (privé cabinet)
                  </label>
                  <input
                    type="email"
                    maxLength={120}
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="infirmiere@cabinet.fr"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Notes &amp; disponibilités
                </label>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={availabilityNote}
                  onChange={(e) => setAvailabilityNote(e.target.value)}
                  placeholder="Disponibilités habituelles, préférences..."
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Profil actif dans le planning général
              </label>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingNurse(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={savingNurse}
                  className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {savingNurse ? 'Enregistrement...' : 'Enregistrer le profil'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
