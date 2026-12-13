import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  FileDown,
  Lock,
  RotateCcw,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import {
  DayOverride,
  NurseProfile,
  ReplacementRequest,
  ResolvedCell,
  SectorCode,
} from '../types/planning';
import {
  exportPersonalPeriodPDF,
  exportReplacementPeriodGeneralPDF,
} from '../utils/pdfExporter';
import {
  evaluateReplacementCandidates,
  formatDateFR,
  isUnnamedSubstitute,
  SECTOR_META,
  sortNursesForPlanning,
} from '../utils/planningEngine';

interface CellInspectorDrawerProps {
  cell: ResolvedCell | null;
  nurse: NurseProfile | null;
  dayCells: Map<string, ResolvedCell> | null;
  allNurses: NurseProfile[];
  overrides: DayOverride[];
  replacements: ReplacementRequest[];
  cycleAnchorDate: string;
  cabinetName: string;
  isReadOnly: boolean;
  onClose: () => void;
  onRequestReplacement: (nurseId: string, date: string) => void;
  onAcceptReplacement: (
    request: ReplacementRequest,
    replacementNurse: NurseProfile,
    customName?: string
  ) => Promise<void>;
  onReopenReplacement: (requestId: string) => Promise<void>;
  onCancelReplacement: (requestId: string) => Promise<void>;
  onOverrideSector: (date: string, nurseId: string, sector: SectorCode, note: string) => Promise<void>;
  onResetOverride: (date: string, nurseId: string) => Promise<void>;
  onSwapWithNurse: (
    date: string,
    nurseAId: string,
    sectorA: SectorCode,
    nurseBId: string,
    sectorB: SectorCode
  ) => Promise<void>;
}

const SECTORS: SectorCode[] = ['garde', 'marzy', 'fourchambault', 'renfort', 'repos'];

export function CellInspectorDrawer({
  cell,
  nurse,
  dayCells,
  allNurses,
  overrides,
  replacements,
  cycleAnchorDate,
  cabinetName,
  isReadOnly,
  onClose,
  onRequestReplacement,
  onAcceptReplacement,
  onReopenReplacement,
  onCancelReplacement,
  onOverrideSector,
  onResetOverride,
  onSwapWithNurse,
}: CellInspectorDrawerProps) {
  const [selectedSector, setSelectedSector] = useState<SectorCode>('repos');
  const [note, setNote] = useState('');
  const [selectedRepId, setSelectedRepId] = useState('');
  const [customRepName, setCustomRepName] = useState('');
  const [swapNurseId, setSwapNurseId] = useState('');
  const [busy, setBusy] = useState(false);

  const pendingEval = useMemo(() => {
    if (!cell?.pendingReplacement) {
      return { workingDates: [], available: [], unavailable: [] };
    }
    return evaluateReplacementCandidates({
      requesterNurseId: cell.pendingReplacement.requesterNurseId,
      startDate: cell.pendingReplacement.startDate,
      endDate: cell.pendingReplacement.endDate,
      nurses: allNurses,
      overrides,
      replacements,
      cycleAnchorDate,
      ignoreRequestId: cell.pendingReplacement.id,
    });
  }, [cell, allNurses, overrides, replacements, cycleAnchorDate]);

  useEffect(() => {
    if (cell) {
      setSelectedSector(cell.sector);
      setNote(cell.overrideNote || '');
      setSelectedRepId(pendingEval.available[0]?.nurse.id || '');
      setCustomRepName('');
      setSwapNurseId('');
    }
  }, [cell, pendingEval.available]);

  if (!cell || !nurse) return null;

  const sorted = sortNursesForPlanning(allNurses).filter((n) => n.isActive);
  const meta = SECTOR_META[cell.sector];
  const baseMeta = SECTOR_META[cell.baseSector];
  const activePeriodReq =
    cell.replacingRequest ?? cell.replacedByRequest ?? cell.pendingReplacement;

  const handleSaveOverride = async () => {
    if (isReadOnly) return;
    setBusy(true);
    try {
      await onOverrideSector(cell.date, cell.nurseId, selectedSector, note);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    if (isReadOnly) return;
    setBusy(true);
    try {
      await onResetOverride(cell.date, cell.nurseId);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleClaim = async () => {
    if (isReadOnly || !cell.pendingReplacement) return;
    const rep = sorted.find((n) => n.id === selectedRepId);
    if (!rep) return;
    setBusy(true);
    try {
      await onAcceptReplacement(
        cell.pendingReplacement,
        rep,
        isUnnamedSubstitute(rep) ? customRepName.trim() || undefined : undefined
      );
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleSwap = async () => {
    if (isReadOnly || !swapNurseId || !dayCells) return;
    const otherCell = dayCells.get(swapNurseId);
    if (!otherCell) return;
    setBusy(true);
    try {
      await onSwapWithNurse(
        cell.date,
        cell.nurseId,
        cell.sector,
        swapNurseId,
        otherCell.sector
      );
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/30 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={isReadOnly ? 'Consultation du créneau' : 'Modification du créneau'}
    >
      <div className="w-full max-w-md bg-white h-full border-l border-slate-200 flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <p className="text-xs text-slate-500 font-mono-tabular">{formatDateFR(cell.date)}</p>
            <h3 className="text-base font-semibold text-slate-900">
              {nurse.firstName} {nurse.lastName}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
            aria-label="Fermer le panneau"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {isReadOnly && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-slate-100 border border-slate-200 text-xs text-slate-700">
              <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
              <span>
                <strong>Accès lecteur</strong> : consultation et impression PDF uniquement. Seules les infirmières permanentes peuvent saisir ou modifier un remplacement.
              </span>
            </div>
          )}

          {/* Current assignment summary */}
          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-600">Affectation actuelle</span>
              <span
                className="px-2.5 py-0.5 text-xs font-semibold rounded border"
                style={{
                  backgroundColor: meta.bgHex,
                  color: meta.textHex,
                  borderColor: meta.borderHex,
                }}
              >
                {meta.label}
              </span>
            </div>
            <div className="text-xs text-slate-500 flex items-center justify-between">
              <span>Roulement théorique :</span>
              <span className="font-medium text-slate-700">{baseMeta.label}</span>
            </div>

            {cell.replacedByRequest && (
              <div className="text-xs text-sky-900 bg-sky-50 border border-sky-200 rounded-lg px-3 py-2.5 space-y-2">
                <p>
                  Remplacée par <strong>{cell.replacedByRequest.replacementName}</strong>{' '}
                  ({cell.replacedByRequest.reason || 'Remplacement'}) ·{' '}
                  <span className="font-mono-tabular">
                    {formatDateFR(cell.replacedByRequest.startDate)} →{' '}
                    {formatDateFR(cell.replacedByRequest.endDate)}
                  </span>
                </p>
                {!isReadOnly && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        if (!cell.replacedByRequest) return;
                        setBusy(true);
                        try {
                          await onReopenReplacement(cell.replacedByRequest.id);
                          onClose();
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Remettre en attente
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        if (!cell.replacedByRequest) return;
                        setBusy(true);
                        try {
                          await onCancelReplacement(cell.replacedByRequest.id);
                          onClose();
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 cursor-pointer"
                    >
                      <XCircle className="w-3 h-3" />
                      Annuler la demande
                    </button>
                  </div>
                )}
              </div>
            )}

            {cell.replacingRequest && (
              <div className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2.5 space-y-2">
                <p>
                  En remplacement de <strong>{cell.replacingRequest.requesterName}</strong> ·{' '}
                  <span className="font-mono-tabular">
                    {formatDateFR(cell.replacingRequest.startDate)} →{' '}
                    {formatDateFR(cell.replacingRequest.endDate)}
                  </span>
                </p>
                {!isReadOnly && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        if (!cell.replacingRequest) return;
                        setBusy(true);
                        try {
                          await onReopenReplacement(cell.replacingRequest.id);
                          onClose();
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Libérer ce remplacement
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        if (!cell.replacingRequest) return;
                        setBusy(true);
                        try {
                          await onCancelReplacement(cell.replacingRequest.id);
                          onClose();
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 cursor-pointer"
                    >
                      <XCircle className="w-3 h-3" />
                      Annuler la demande
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Direct PDF exports when inspecting a replacement period */}
          {activePeriodReq && (
            <div className="p-4 rounded-lg border border-sky-200 bg-sky-50/70 space-y-2.5">
              <p className="text-xs font-semibold text-sky-950">
                Imprimer / Exporter cette période de remplacement
              </p>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportPersonalPeriodPDF({
                      nurse,
                      startDate: activePeriodReq.startDate,
                      endDate: activePeriodReq.endDate,
                      cabinetName,
                      nurses: sorted,
                      overrides,
                      replacements,
                      cycleAnchorDate,
                    })
                  }
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-sky-950 bg-white border border-sky-300 rounded-lg hover:bg-sky-100 cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  Planning individuel ({nurse.firstName}) sur la période
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportReplacementPeriodGeneralPDF({
                      startDate: activePeriodReq.startDate,
                      endDate: activePeriodReq.endDate,
                      cabinetName,
                      nurses: sorted,
                      overrides,
                      replacements,
                      cycleAnchorDate,
                      replacementRequest: activePeriodReq,
                    })
                  }
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  Planning général sur la période (PDF)
                </button>
              </div>
            </div>
          )}

          {/* Pending replacement info / action (write controls only for permanents) */}
          {cell.pendingReplacement && (
            <div className="p-4 rounded-lg border border-amber-300 bg-amber-50 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-amber-950">
                  Demande de remplacement en attente
                </h4>
              </div>
              <p className="text-xs text-amber-900">
                Période : {formatDateFR(cell.pendingReplacement.startDate)} →{' '}
                {formatDateFR(cell.pendingReplacement.endDate)}
                {cell.pendingReplacement.reason ? ` · ${cell.pendingReplacement.reason}` : ''}
              </p>

              {!isReadOnly && (
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-amber-950">
                    Assigner une infirmière disponible :
                  </label>
                  {pendingEval.available.length === 0 ? (
                    <p className="text-xs text-amber-900 bg-white/80 border border-amber-200 rounded-lg px-3 py-2">
                      Aucune infirmière n’est disponible sur l’ensemble de cette période.
                    </p>
                  ) : (
                    <select
                      value={selectedRepId}
                      onChange={(e) => {
                        setSelectedRepId(e.target.value);
                        setCustomRepName('');
                      }}
                      className="w-full px-3 py-2 text-sm bg-white border border-amber-300 rounded-lg"
                    >
                      {pendingEval.available.map(({ nurse: candidate }) => (
                        <option key={candidate.id} value={candidate.id}>
                          {candidate.firstName} (
                          {candidate.contractType === 'remplacant' ? 'Remplaçant' : 'Permanent · Repos'})
                        </option>
                      ))}
                    </select>
                  )}
                  {(() => {
                    const chosen = pendingEval.available.find(
                      (c) => c.nurse.id === selectedRepId
                    )?.nurse;
                    if (!chosen || !isUnnamedSubstitute(chosen)) return null;
                    return (
                      <input
                        type="text"
                        maxLength={60}
                        value={customRepName}
                        onChange={(e) => setCustomRepName(e.target.value)}
                        placeholder={`Saisir le nom pour ${chosen.firstName} (optionnel)`}
                        className="w-full px-3 py-2 text-xs bg-white border border-amber-300 rounded-lg"
                      />
                    );
                  })()}
                  {pendingEval.unavailable.length > 0 && (
                    <p className="text-[11px] text-amber-900/80">
                      Indisponibles :{' '}
                      {pendingEval.unavailable
                        .map((u) => {
                          const firstConflict = u.conflicts[0];
                          return firstConflict
                            ? `${u.nurse.firstName} (${SECTOR_META[firstConflict.sector].shortLabel})`
                            : u.nurse.firstName;
                        })
                        .join(', ')}
                    </p>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy || !selectedRepId || pendingEval.available.length === 0}
                      onClick={handleClaim}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Valider le remplacement
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        if (!cell.pendingReplacement) return;
                        setBusy(true);
                        try {
                          await onCancelReplacement(cell.pendingReplacement.id);
                          onClose();
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer whitespace-nowrap"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Annuler
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Request replacement quick button (only for permanent nurses in editor mode) */}
          {!isReadOnly &&
            nurse.contractType === 'permanent' &&
            cell.sector !== 'repos' &&
            !cell.pendingReplacement && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequestReplacement(cell.nurseId, cell.date);
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <UserPlus className="w-4 h-4 text-sky-700" />
                Demander un remplacement à partir de ce jour
              </button>
            )}

          {/* Direct sector override (permanent editor mode only) */}
          {!isReadOnly && (
            <div className="space-y-3 pt-2 border-t border-slate-200">
              <h4 className="text-sm font-semibold text-slate-900">
                Modification directe du secteur
              </h4>
              <div className="grid grid-cols-2 gap-2">
                {SECTORS.map((code) => {
                  const sm = SECTOR_META[code];
                  const active = selectedSector === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setSelectedSector(code)}
                      className={`flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border transition-all cursor-pointer ${
                        active
                          ? 'ring-2 ring-slate-900 border-slate-900 bg-slate-50'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className="w-4 h-4 rounded-[3px] border shrink-0"
                        style={{ backgroundColor: sm.bgHex, borderColor: sm.borderHex }}
                      />
                      <span className="truncate">{sm.label}</span>
                    </button>
                  );
                })}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Note de modification (optionnel)
                </label>
                <input
                  type="text"
                  value={note}
                  maxLength={140}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ex. Ajustement exceptionnel"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSaveOverride}
                  className="flex-1 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  Appliquer en direct
                </button>
                {cell.isOverridden && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleReset}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                    title="Rétablir le roulement automatique"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Rétablir
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Shift swap with colleague (permanent editor mode only) */}
          {!isReadOnly && (
            <div className="space-y-3 pt-4 border-t border-slate-200">
              <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-slate-500" />
                Échanger le poste du jour avec une collègue
              </h4>
              <div className="flex items-center gap-2">
                <select
                  value={swapNurseId}
                  onChange={(e) => setSwapNurseId(e.target.value)}
                  className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="">Choisir une infirmière...</option>
                  {sorted
                    .filter((n) => n.id !== cell.nurseId)
                    .map((n) => {
                      const other = dayCells?.get(n.id);
                      const sLabel = other ? SECTOR_META[other.sector].shortLabel : 'Repos';
                      return (
                        <option key={n.id} value={n.id}>
                          {n.firstName} ({sLabel})
                        </option>
                      );
                    })}
                </select>
                <button
                  type="button"
                  disabled={busy || !swapNurseId}
                  onClick={handleSwap}
                  className="px-3.5 py-2 text-sm font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  Échanger
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
