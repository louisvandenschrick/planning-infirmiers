import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { DayOverride, NurseProfile, ReplacementRequest } from '../types/planning';
import {
  evaluateReplacementCandidates,
  formatDateFR,
  isUnnamedSubstitute,
  SECTOR_META,
  sortNursesForPlanning,
} from '../utils/planningEngine';

interface ReplacementModalProps {
  isOpen: boolean;
  onClose: () => void;
  nurses: NurseProfile[];
  overrides: DayOverride[];
  replacements: ReplacementRequest[];
  cycleAnchorDate: string;
  initialRequesterId?: string;
  initialStartDate?: string;
  initialEndDate?: string;
  onSubmit: (payload: {
    requesterNurseId: string;
    requesterName: string;
    startDate: string;
    endDate: string;
    reason: string;
    replacementNurseId?: string;
    replacementName?: string;
    customReplacementName?: string;
  }) => Promise<void>;
}

export function ReplacementModal({
  isOpen,
  onClose,
  nurses,
  overrides,
  replacements,
  cycleAnchorDate,
  initialRequesterId,
  initialStartDate,
  initialEndDate,
  onSubmit,
}: ReplacementModalProps) {
  const sorted = useMemo(() => sortNursesForPlanning(nurses).filter((n) => n.isActive), [nurses]);
  const permanentNurses = useMemo(
    () => sorted.filter((n) => n.contractType === 'permanent'),
    [sorted]
  );
  const validInitialRequester =
    initialRequesterId && permanentNurses.some((n) => n.id === initialRequesterId)
      ? initialRequesterId
      : undefined;
  const defaultRequester =
    validInitialRequester ||
    permanentNurses[0]?.id ||
    '';

  const [requesterId, setRequesterId] = useState(defaultRequester);
  const [startDate, setStartDate] = useState(initialStartDate || '2027-01-05');
  const [endDate, setEndDate] = useState(initialEndDate || initialStartDate || '2027-01-05');
  const [reason, setReason] = useState('Congés');
  const [replacementId, setReplacementId] = useState('');
  const [customReplacementName, setCustomReplacementName] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  React.useEffect(() => {
    if (isOpen) {
      setRequesterId(defaultRequester);
      const sd = initialStartDate || '2027-01-05';
      setStartDate(sd);
      setEndDate(initialEndDate || sd);
      setReason('Congés');
      setReplacementId('');
      setCustomReplacementName('');
      setErrorMsg('');
    }
  }, [isOpen, defaultRequester, initialStartDate, initialEndDate]);

  const candidateEval = useMemo(() => {
    return evaluateReplacementCandidates({
      requesterNurseId: requesterId,
      startDate,
      endDate,
      nurses: sorted,
      overrides,
      replacements,
      cycleAnchorDate,
    });
  }, [requesterId, startDate, endDate, sorted, overrides, replacements, cycleAnchorDate]);

  const affectedShifts = candidateEval.workingDates;

  React.useEffect(() => {
    if (replacementId && !candidateEval.available.some((c) => c.nurse.id === replacementId)) {
      setReplacementId('');
    }
  }, [replacementId, candidateEval.available]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!requesterId || !startDate || !endDate) {
      setErrorMsg('Veuillez renseigner l’infirmière et les dates.');
      return;
    }
    if (endDate < startDate) {
      setErrorMsg('La date de fin doit être postérieure ou égale à la date de début.');
      return;
    }
    const requester = permanentNurses.find((n) => n.id === requesterId);
    if (!requester) {
      setErrorMsg('Seule une infirmière permanente peut effectuer une demande de remplacement.');
      return;
    }
    const eligibleRep = candidateEval.available.find((c) => c.nurse.id === replacementId)?.nurse;
    if (replacementId && !eligibleRep) {
      setErrorMsg('Seule une infirmière disponible sur toute la période peut être assignée.');
      return;
    }

    setSaving(true);
    try {
      await onSubmit({
        requesterNurseId: requester.id,
        requesterName: requester.firstName,
        startDate,
        endDate,
        reason,
        replacementNurseId: eligibleRep?.id,
        replacementName: eligibleRep?.firstName,
        customReplacementName:
          eligibleRep && isUnnamedSubstitute(eligibleRep)
            ? customReplacementName.trim() || undefined
            : undefined,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible d’enregistrer la demande.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="replacement-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <h2 id="replacement-modal-title" className="text-base font-semibold text-slate-900">
            Déclarer un remplacement (permanents)
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Infirmière permanente à remplacer
              </label>
              <select
                value={requesterId}
                onChange={(e) => setRequesterId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {permanentNurses.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.firstName} {n.lastName} (Permanent · Poste {n.rotationSlot})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date de début</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  const v = e.target.value;
                  setStartDate(v);
                  if (endDate < v) setEndDate(v);
                }}
                required
                className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date de fin</label>
              <input
                type="date"
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm font-mono-tabular bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>

          {/* Preview of affected working shifts */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700">
                Postes travaillés à couvrir sur la période :
              </span>
              <span className="font-mono-tabular font-semibold text-slate-900">
                {affectedShifts.length} jour{affectedShifts.length > 1 ? 's' : ''}
              </span>
            </div>
            {affectedShifts.length === 0 ? (
              <p className="text-xs text-slate-500">
                Aucun poste travaillé sur ces dates (jours de repos uniquement).
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {affectedShifts.map((s) => {
                  const meta = SECTOR_META[s.sector];
                  return (
                    <span
                      key={s.date}
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium rounded border"
                      style={{
                        backgroundColor: meta.bgHex,
                        color: meta.textHex,
                        borderColor: meta.borderHex,
                      }}
                    >
                      <span className="font-mono-tabular">{formatDateFR(s.date).slice(0, 10)}</span>
                      <span>· {meta.shortLabel}</span>
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Motif (optionnel)
              </label>
              <input
                type="text"
                value={reason}
                maxLength={160}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ex. Congés, Formation, Indisponibilité..."
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Assigner un remplaçant disponible (optionnel)
              </label>
              <select
                value={replacementId}
                onChange={(e) => {
                  setReplacementId(e.target.value);
                  setCustomReplacementName('');
                }}
                disabled={affectedShifts.length === 0}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:bg-slate-100"
              >
                <option value="">Laisser en attente (à pourvoir)</option>
                {candidateEval.available.map(({ nurse }) => (
                  <option key={nurse.id} value={nurse.id}>
                    {nurse.firstName} (
                    {nurse.contractType === 'remplacant' ? 'Remplaçant' : 'Permanent · Repos'})
                  </option>
                ))}
              </select>
              {(() => {
                const chosen = candidateEval.available.find((c) => c.nurse.id === replacementId)?.nurse;
                if (!chosen || !isUnnamedSubstitute(chosen)) return null;
                return (
                  <input
                    type="text"
                    maxLength={60}
                    value={customReplacementName}
                    onChange={(e) => setCustomReplacementName(e.target.value)}
                    placeholder={`Saisir le nom pour ${chosen.firstName} (optionnel)`}
                    className="mt-2 w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                );
              })()}
              {affectedShifts.length > 0 && candidateEval.unavailable.length > 0 && (
                <p className="text-[11px] text-slate-500 mt-1">
                  Indisponibles :{' '}
                  {candidateEval.unavailable
                    .map((u) => u.nurse.firstName)
                    .join(', ')}
                </p>
              )}
            </div>
          </div>

          {errorMsg && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {saving
                ? 'Enregistrement...'
                : replacementId
                ? 'Valider le remplacement'
                : 'Publier la demande'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
