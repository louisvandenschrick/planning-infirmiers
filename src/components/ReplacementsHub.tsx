import { useMemo, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  FileDown,
  Lock,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  DayOverride,
  NurseProfile,
  ReplacementRequest,
  ReplacementStatus,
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

interface ReplacementsHubProps {
  cabinetName: string;
  nurses: NurseProfile[];
  overrides: DayOverride[];
  replacements: ReplacementRequest[];
  cycleAnchorDate: string;
  isReadOnly: boolean;
  onNewRequest: () => void;
  onAcceptReplacement: (
    request: ReplacementRequest,
    replacementNurse: NurseProfile,
    customName?: string
  ) => Promise<void>;
  onReopenReplacement: (requestId: string) => Promise<void>;
  onCancelReplacement: (requestId: string) => Promise<void>;
  onDeleteReplacement: (requestId: string) => Promise<void>;
}

type FilterTab = 'all' | ReplacementStatus;

export function ReplacementsHub({
  cabinetName,
  nurses,
  overrides,
  replacements,
  cycleAnchorDate,
  isReadOnly,
  onNewRequest,
  onAcceptReplacement,
  onReopenReplacement,
  onCancelReplacement,
  onDeleteReplacement,
}: ReplacementsHubProps) {
  const [filter, setFilter] = useState<FilterTab>(isReadOnly ? 'accepted' : 'pending');
  const [selectedRepByReq, setSelectedRepByReq] = useState<Record<string, string>>({});
  const [customNameByReq, setCustomNameByReq] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const sortedNurses = useMemo(
    () => sortNursesForPlanning(nurses).filter((n) => n.isActive),
    [nurses]
  );

  const counts = useMemo(() => {
    return {
      all: replacements.length,
      pending: replacements.filter((r) => r.status === 'pending').length,
      accepted: replacements.filter((r) => r.status === 'accepted').length,
      cancelled: replacements.filter((r) => r.status === 'cancelled').length,
    };
  }, [replacements]);

  const visible = useMemo(() => {
    if (filter === 'all') return replacements;
    return replacements.filter((r) => r.status === filter);
  }, [replacements, filter]);

  return (
    <div className="space-y-5">
      {isReadOnly && (
        <div className="bg-sky-50/70 border border-sky-200 rounded-xl px-4 py-3 flex items-start gap-2.5 text-xs text-sky-950">
          <Lock className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
          <span>
            <strong>Accès lecteur (Remplaçant)</strong> : vous ne pouvez pas créer ni accepter de demande de remplacement. Consultez les périodes ci-dessous et téléchargez votre planning individuel ou le planning général sur la période de remplacement.
          </span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          {(
            [
              { id: 'pending', label: `En attente (${counts.pending})` },
              { id: 'accepted', label: `Confirmés (${counts.accepted})` },
              { id: 'cancelled', label: `Annulés (${counts.cancelled})` },
              { id: 'all', label: `Tous (${counts.all})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {!isReadOnly && (
          <button
            type="button"
            onClick={onNewRequest}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <CalendarPlus className="w-4 h-4" />
            Déclarer un remplacement
          </button>
        )}
      </div>

      {visible.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm font-medium text-slate-900">
            Aucun remplacement dans cette catégorie
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {isReadOnly
              ? 'Les remplacements confirmés par les infirmières permanentes apparaîtront ici avec leurs exports PDF.'
              : 'Seules les infirmières permanentes déclarent et valident les remplacements, ce qui met automatiquement à jour le planning général.'}
          </p>
          {!isReadOnly && (
            <button
              type="button"
              onClick={onNewRequest}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              Créer un remplacement
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((req) => {
            const candidateEval = evaluateReplacementCandidates({
              requesterNurseId: req.requesterNurseId,
              startDate: req.startDate,
              endDate: req.endDate,
              nurses: sortedNurses,
              overrides,
              replacements,
              cycleAnchorDate,
              ignoreRequestId: req.id,
            });
            const shiftsToCover = candidateEval.workingDates;
            const availableNurses = candidateEval.available;
            const chosenRepId =
              selectedRepByReq[req.id] &&
              availableNurses.some((c) => c.nurse.id === selectedRepByReq[req.id])
                ? selectedRepByReq[req.id]
                : availableNurses[0]?.nurse.id || '';
            const assignedRepNurse = req.replacementNurseId
              ? sortedNurses.find((n) => n.id === req.replacementNurseId) ?? null
              : null;

            return (
              <div
                key={req.id}
                className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-2 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-slate-900">{req.requesterName}</span>
                    <span className="text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono-tabular text-xs text-slate-700">
                      {formatDateFR(req.startDate)}
                      {req.endDate !== req.startDate ? ` → ${formatDateFR(req.endDate)}` : ''}
                    </span>
                    <span className="text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span
                      className={`text-xs font-semibold ${
                        req.status === 'pending'
                          ? 'text-amber-700'
                          : req.status === 'accepted'
                          ? 'text-emerald-700'
                          : 'text-slate-400'
                      }`}
                    >
                      {req.status === 'pending'
                        ? 'En attente d’affectation'
                        : req.status === 'accepted'
                        ? `Remplacé(e) par ${req.replacementName}`
                        : 'Annulée'}
                    </span>
                  </div>

                  {req.reason && (
                    <p className="text-xs text-slate-600">Motif : {req.reason}</p>
                  )}

                  <div className="flex flex-wrap gap-1.5">
                    {shiftsToCover.length === 0 ? (
                      <span className="text-xs text-slate-400">
                        Période uniquement sur des jours de repos
                      </span>
                    ) : (
                      shiftsToCover.map((s) => {
                        const meta = SECTOR_META[s.sector];
                        return (
                          <span
                            key={s.date}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border"
                            style={{
                              backgroundColor: meta.bgHex,
                              color: meta.textHex,
                              borderColor: meta.borderHex,
                            }}
                          >
                            <span className="font-mono-tabular">
                              {s.date.slice(8, 10)}/{s.date.slice(5, 7)}
                            </span>
                            <span>{meta.shortLabel}</span>
                          </span>
                        );
                      })
                    )}
                  </div>

                  {!isReadOnly && req.status === 'pending' && candidateEval.unavailable.length > 0 && (
                    <p className="text-[11px] text-slate-500">
                      Disponibles :{' '}
                      {availableNurses.length > 0
                        ? availableNurses.map((c) => c.nurse.firstName).join(', ')
                        : 'aucune'}
                      {' · '}Indisponibles :{' '}
                      {candidateEval.unavailable.map((u) => u.nurse.firstName).join(', ')}
                    </p>
                  )}
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {req.status !== 'cancelled' && (
                    <button
                      type="button"
                      onClick={() =>
                        exportReplacementPeriodGeneralPDF({
                          startDate: req.startDate,
                          endDate: req.endDate,
                          cabinetName,
                          nurses: sortedNurses,
                          overrides,
                          replacements,
                          cycleAnchorDate,
                          replacementRequest: req,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                    >
                      <FileDown className="w-3.5 h-3.5 text-slate-600" />
                      Planning général (période)
                    </button>
                  )}

                  {req.status === 'accepted' && assignedRepNurse && (
                    <button
                      type="button"
                      onClick={() =>
                        exportPersonalPeriodPDF({
                          nurse: assignedRepNurse,
                          startDate: req.startDate,
                          endDate: req.endDate,
                          cabinetName,
                          nurses: sortedNurses,
                          overrides,
                          replacements,
                          cycleAnchorDate,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-sky-950 bg-sky-100 border border-sky-300 rounded-lg hover:bg-sky-200 cursor-pointer whitespace-nowrap"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      Planning individuel ({assignedRepNurse.firstName})
                    </button>
                  )}

                  {!isReadOnly && req.status === 'pending' && (
                    <>
                      {availableNurses.length === 0 ? (
                        <span className="text-xs font-medium text-amber-800 px-2.5 py-2 bg-amber-50 border border-amber-200 rounded-lg">
                          Aucune infirmière disponible
                        </span>
                      ) : (
                        <>
                          <select
                            value={chosenRepId}
                            onChange={(e) =>
                              setSelectedRepByReq((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            className="px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                          >
                            {availableNurses.map(({ nurse }) => (
                              <option key={nurse.id} value={nurse.id}>
                                {nurse.firstName} (
                                {nurse.contractType === 'remplacant'
                                  ? 'Remplaçant'
                                  : 'Permanent · Repos'}
                                )
                              </option>
                            ))}
                          </select>
                          {(() => {
                            const chosen = availableNurses.find(
                              (c) => c.nurse.id === chosenRepId
                            )?.nurse;
                            if (!chosen || !isUnnamedSubstitute(chosen)) return null;
                            return (
                              <input
                                type="text"
                                maxLength={60}
                                value={customNameByReq[req.id] || ''}
                                onChange={(e) =>
                                  setCustomNameByReq((prev) => ({
                                    ...prev,
                                    [req.id]: e.target.value,
                                  }))
                                }
                                placeholder={`Nom de ${chosen.firstName} (opt.)`}
                                className="px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-lg w-40"
                              />
                            );
                          })()}
                          <button
                            type="button"
                            disabled={busyId === req.id || !chosenRepId}
                            onClick={async () => {
                              const nurse = availableNurses.find(
                                (c) => c.nurse.id === chosenRepId
                              )?.nurse;
                              if (!nurse) return;
                              setBusyId(req.id);
                              try {
                                const typed = customNameByReq[req.id]?.trim();
                                await onAcceptReplacement(
                                  req,
                                  nurse,
                                  isUnnamedSubstitute(nurse) && typed ? typed : undefined
                                );
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Assigner &amp; valider
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={async () => {
                          setBusyId(req.id);
                          try {
                            await onCancelReplacement(req.id);
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer whitespace-nowrap"
                        title="Annuler cette demande"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Annuler
                      </button>
                    </>
                  )}

                  {!isReadOnly && req.status === 'accepted' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={async () => {
                          setBusyId(req.id);
                          try {
                            await onReopenReplacement(req.id);
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Remettre en attente
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={async () => {
                          setBusyId(req.id);
                          try {
                            await onCancelReplacement(req.id);
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer whitespace-nowrap"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Annuler
                      </button>
                    </>
                  )}

                  {!isReadOnly && req.status === 'cancelled' && (
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={async () => {
                        setBusyId(req.id);
                        try {
                          await onDeleteReplacement(req.id);
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-red-600 bg-white border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Supprimer
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
