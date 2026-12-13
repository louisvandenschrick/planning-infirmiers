import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FileDown,
  Printer,
  User,
  Users,
} from 'lucide-react';
import {
  Cabinet,
  DayOverride,
  NurseProfile,
  ReplacementRequest,
  ResolvedCell,
} from '../types/planning';
import {
  exportGeneralPlanningPDF,
  exportPersonalPeriodPDF,
  exportPersonalPlanningPDF,
  exportReplacementPeriodGeneralPDF,
} from '../utils/pdfExporter';
import {
  evaluateDayCoverage,
  formatDateFR,
  formatShortDayLabel,
  FRENCH_MONTHS,
  getDaysInMonth,
  getHolidayShiftInfoForSeason,
  parseDateUTC,
  resolveScheduleForDates,
  SECTOR_META,
  sortNursesForPlanning,
  summarizeNurseMonth,
} from '../utils/planningEngine';
import { SectorLegend } from './SectorLegend';

interface MonthlyScheduleViewProps {
  cabinet: Cabinet;
  selectedYear: number;
  selectedMonth: number; // 0..11
  focusedNurseId: string; // 'all' or nurse.id
  nurses: NurseProfile[];
  overrides: DayOverride[];
  replacements: ReplacementRequest[];
  isReadOnly: boolean;
  onChangeYear: (year: number) => void;
  onChangeMonth: (month0: number) => void;
  onChangeFocusedNurse: (nurseId: string) => void;
  onSelectCell: (cell: ResolvedCell, nurse: NurseProfile) => void;
}

export function MonthlyScheduleView({
  cabinet,
  selectedYear,
  selectedMonth,
  focusedNurseId,
  nurses,
  overrides,
  replacements,
  isReadOnly,
  onChangeYear,
  onChangeMonth,
  onChangeFocusedNurse,
  onSelectCell,
}: MonthlyScheduleViewProps) {
  const activeNurses = useMemo(
    () => sortNursesForPlanning(nurses).filter((n) => n.isActive),
    [nurses]
  );
  const permanents = useMemo(
    () => activeNurses.filter((n) => n.contractType === 'permanent'),
    [activeNurses]
  );
  const remplacants = useMemo(
    () => activeNurses.filter((n) => n.contractType === 'remplacant'),
    [activeNurses]
  );

  const monthDates = useMemo(
    () => getDaysInMonth(selectedYear, selectedMonth),
    [selectedYear, selectedMonth]
  );

  const schedule = useMemo(
    () =>
      resolveScheduleForDates(
        monthDates,
        activeNurses,
        overrides,
        replacements,
        cabinet.cycleAnchorDate
      ),
    [monthDates, activeNurses, overrides, replacements, cabinet.cycleAnchorDate]
  );

  const coverageReports = useMemo(() => {
    return monthDates.map((d) => {
      const dayMap = schedule.get(d) ?? new Map<string, ResolvedCell>();
      return evaluateDayCoverage(d, activeNurses, dayMap);
    });
  }, [monthDates, schedule, activeNurses]);

  const alertDays = useMemo(
    () => coverageReports.filter((r) => r.hasWarning),
    [coverageReports]
  );

  const focusedNurse = useMemo(
    () => activeNurses.find((n) => n.id === focusedNurseId) ?? null,
    [activeNurses, focusedNurseId]
  );

  const activeReplacements = useMemo(() => {
    return replacements.filter((r) => {
      if (r.status !== 'accepted') return false;
      if (focusedNurse && focusedNurse.contractType === 'remplacant') {
        return r.replacementNurseId === focusedNurse.id;
      }
      return true;
    });
  }, [replacements, focusedNurse]);

  const [selectedPeriodId, setSelectedPeriodId] = useState<string>('');
  const [customStart, setCustomStart] = useState<string>('');
  const [customEnd, setCustomEnd] = useState<string>('');

  const effectivePeriod = useMemo(() => {
    const picked = activeReplacements.find((r) => r.id === selectedPeriodId) ?? activeReplacements[0];
    if (customStart && customEnd && customEnd >= customStart) {
      return { startDate: customStart, endDate: customEnd, req: undefined };
    }
    if (picked) {
      return { startDate: picked.startDate, endDate: picked.endDate, req: picked };
    }
    return null;
  }, [activeReplacements, selectedPeriodId, customStart, customEnd]);

  const handlePrevMonth = () => {
    if (selectedMonth === 0) {
      onChangeYear(selectedYear - 1);
      onChangeMonth(11);
    } else {
      onChangeMonth(selectedMonth - 1);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth === 11) {
      onChangeYear(selectedYear + 1);
      onChangeMonth(0);
    } else {
      onChangeMonth(selectedMonth + 1);
    }
  };

  const renderNurseRow = (nurse: NurseProfile) => {
    return (
      <tr key={nurse.id} className="hover:bg-slate-50/60 transition-colors">
        <td className="sticky left-0 z-10 bg-white border-b border-r border-slate-200 px-2 sm:px-3 py-1.5 w-[112px] min-w-[112px] sm:w-[156px] sm:min-w-[156px] max-w-[168px]">
          <button
            type="button"
            onClick={() => onChangeFocusedNurse(nurse.id)}
            className="flex items-center gap-1.5 sm:gap-2 text-left w-full group cursor-pointer"
            title={`Voir le planning personnel de ${nurse.firstName}`}
          >
            <span
              className="w-2.5 h-2.5 rounded-sm shrink-0"
              style={{ backgroundColor: nurse.avatarColor }}
            />
            <span className="text-xs font-semibold text-slate-900 group-hover:text-sky-700 truncate">
              {nurse.firstName}
            </span>
            <span className="hidden sm:inline text-[10px] text-slate-400 shrink-0">
              {nurse.contractType === 'permanent' ? `P${nurse.rotationSlot}` : 'Rempl.'}
            </span>
          </button>
        </td>

        {monthDates.map((dateStr) => {
          const cell = schedule.get(dateStr)?.get(nurse.id);
          if (!cell) return <td key={dateStr} className="border-b border-r border-slate-200" />;
          const meta = SECTOR_META[cell.sector];
          const info = formatShortDayLabel(dateStr);

          let cellText = cell.sector === 'repos' ? '' : meta.codeChar;
          let extraTitle = meta.label;
          if (cell.pendingReplacement) {
            cellText = `${meta.codeChar}?`;
            extraTitle = `${meta.label} — Demande de remplacement en attente`;
          } else if (cell.replacedByRequest) {
            const rep = activeNurses.find(
              (n) => n.id === cell.replacedByRequest?.replacementNurseId
            );
            cellText = rep ? `>${rep.initials}` : 'R';
            extraTitle = `Remplacée par ${cell.replacedByRequest.replacementName}`;
          } else if (cell.replacingRequest) {
            const req = activeNurses.find(
              (n) => n.id === cell.replacingRequest?.requesterNurseId
            );
            cellText = req ? `${meta.codeChar}·${req.initials}` : `${meta.codeChar}*`;
            extraTitle = `${meta.label} — Remplace ${cell.replacingRequest.requesterName}`;
          }

          return (
            <td
              key={dateStr}
              className={`border-b border-r border-slate-300 p-0 text-center align-middle ${
                info.isWeekend && cell.sector === 'repos' ? 'bg-slate-50/70' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectCell(cell, nurse)}
                title={`${nurse.firstName} · ${dateStr} · ${extraTitle}`}
                className={`w-full h-9 flex items-center justify-center text-[11px] font-bold transition-opacity hover:opacity-85 cursor-pointer focus-visible:outline-2 focus-visible:outline-slate-900 ${
                  cell.pendingReplacement ? 'ring-2 ring-inset ring-amber-600' : ''
                } ${cell.isOverridden ? 'underline decoration-dotted' : ''}`}
                style={{
                  backgroundColor:
                    cell.sector === 'repos' && info.isWeekend ? '#F8FAFC' : meta.bgHex,
                  color: meta.textHex,
                }}
              >
                <span className="truncate px-0.5 leading-none">{cellText}</span>
              </button>
            </td>
          );
        })}
      </tr>
    );
  };

  // Personal 7-column calendar cells when focusedNurse is selected
  const personalCalendarWeeks = useMemo(() => {
    if (!focusedNurse) return [];
    const firstDow = parseDateUTC(monthDates[0]).getUTCDay(); // 0=Sun..6=Sat
    const mondayOffset = (firstDow + 6) % 7; // Mon=0..Sun=6
    const cells: Array<string | null> = Array(mondayOffset).fill(null);
    for (const d of monthDates) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);

    const weeks: Array<Array<string | null>> = [];
    for (let i = 0; i < cells.length; i += 7) {
      weeks.push(cells.slice(i, i + 7));
    }
    return weeks;
  }, [focusedNurse, monthDates]);

  return (
    <div className="space-y-5">
      {/* Workspace Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Month navigation */}
          <div className="inline-flex items-center border border-slate-200 rounded-lg bg-slate-50">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-l-lg cursor-pointer"
              aria-label="Mois précédent"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <select
              value={selectedMonth}
              onChange={(e) => onChangeMonth(Number(e.target.value))}
              className="px-2.5 py-1.5 text-sm font-semibold text-slate-900 bg-transparent focus:outline-none cursor-pointer"
            >
              {FRENCH_MONTHS.map((label, idx) => (
                <option key={label} value={idx}>
                  {label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleNextMonth}
              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-r-lg cursor-pointer"
              aria-label="Mois suivant"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Year selector */}
          <select
            value={selectedYear}
            onChange={(e) => onChangeYear(Number(e.target.value))}
            className="px-3 py-2 text-sm font-mono-tabular font-semibold bg-white border border-slate-200 rounded-lg cursor-pointer"
          >
            {[2025, 2026, 2027, 2028, 2029, 2030].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          {/* General vs Personal filter */}
          <div className="flex items-center gap-1.5 w-full sm:w-auto min-w-0 sm:pl-2">
            {focusedNurse ? (
              <User className="w-4 h-4 text-sky-700 shrink-0" />
            ) : (
              <Users className="w-4 h-4 text-slate-500 shrink-0" />
            )}
            <select
              value={focusedNurseId}
              onChange={(e) => onChangeFocusedNurse(e.target.value)}
              className="w-full sm:w-auto min-w-0 max-w-full px-3 py-2 text-sm font-medium bg-white border border-slate-200 rounded-lg cursor-pointer truncate"
            >
              <option value="all">Planning général (6 infirmières)</option>
              {activeNurses.map((n) => (
                <option key={n.id} value={n.id}>
                  Planning personnel : {n.firstName} (
                  {n.contractType === 'permanent' ? 'Permanent' : 'Remplaçant'})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* PDF Export Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {focusedNurse && (
            <button
              type="button"
              onClick={() =>
                exportPersonalPlanningPDF({
                  nurse: focusedNurse,
                  year: selectedYear,
                  cabinetName: cabinet.name,
                  nurses: activeNurses,
                  overrides,
                  replacements,
                  cycleAnchorDate: cabinet.cycleAnchorDate,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-sky-950 bg-sky-100 border border-sky-300 rounded-lg hover:bg-sky-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" />
              PDF Personnel ({focusedNurse.firstName})
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              exportGeneralPlanningPDF({
                year: selectedYear,
                cabinetName: cabinet.name,
                nurses: activeNurses,
                overrides,
                replacements,
                cycleAnchorDate: cabinet.cycleAnchorDate,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            Planning général {selectedYear} (PDF)
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap no-print"
            title="Imprimer la vue actuelle"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimer
          </button>
        </div>
      </div>

      {/* Replacement Period Print & PDF Bar */}
      {(activeReplacements.length > 0 || focusedNurse?.contractType === 'remplacant' || isReadOnly) && (
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-800">
              Impression / PDF période de remplacement :
            </span>
            {activeReplacements.length > 0 && (
              <select
                value={selectedPeriodId || activeReplacements[0]?.id || ''}
                onChange={(e) => {
                  setSelectedPeriodId(e.target.value);
                  setCustomStart('');
                  setCustomEnd('');
                }}
                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg"
              >
                {activeReplacements.map((r) => (
                  <option key={r.id} value={r.id}>
                    {formatDateFR(r.startDate).slice(4)} → {formatDateFR(r.endDate).slice(4)} ·{' '}
                    {r.replacementName} (rempl. {r.requesterName})
                  </option>
                ))}
              </select>
            )}
            <div className="inline-flex items-center gap-1.5">
              <span className="text-slate-500">ou du</span>
              <input
                type="date"
                value={customStart}
                onChange={(e) => {
                  setCustomStart(e.target.value);
                  if (!customEnd || customEnd < e.target.value) setCustomEnd(e.target.value);
                }}
                className="px-2 py-1 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
              />
              <span className="text-slate-500">au</span>
              <input
                type="date"
                value={customEnd}
                min={customStart}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2 py-1 text-xs font-mono-tabular bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {effectivePeriod && focusedNurse && (
              <button
                type="button"
                onClick={() =>
                  exportPersonalPeriodPDF({
                    nurse: focusedNurse,
                    startDate: effectivePeriod.startDate,
                    endDate: effectivePeriod.endDate,
                    cabinetName: cabinet.name,
                    nurses: activeNurses,
                    overrides,
                    replacements,
                    cycleAnchorDate: cabinet.cycleAnchorDate,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-950 bg-sky-100 border border-sky-300 rounded-lg hover:bg-sky-200 cursor-pointer whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5" />
                Individuel période ({focusedNurse.firstName})
              </button>
            )}
            {effectivePeriod ? (
              <button
                type="button"
                onClick={() =>
                  exportReplacementPeriodGeneralPDF({
                    startDate: effectivePeriod.startDate,
                    endDate: effectivePeriod.endDate,
                    cabinetName: cabinet.name,
                    nurses: activeNurses,
                    overrides,
                    replacements,
                    cycleAnchorDate: cabinet.cycleAnchorDate,
                    replacementRequest: effectivePeriod.req,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5" />
                Planning général période (PDF)
              </button>
            ) : (
              <span className="text-xs text-slate-400">
                Sélectionnez des dates pour exporter la période
              </span>
            )}
          </div>
        </div>
      )}

      <SectorLegend />

      {(selectedMonth === 11 || selectedMonth === 0) && (() => {
        const seasonYear = selectedMonth === 11 ? selectedYear : selectedYear - 1;
        const shiftInfo = getHolidayShiftInfoForSeason(seasonYear, cabinet.cycleAnchorDate);
        if (!shiftInfo) return null;
        const decNurse = permanents.find((n) => n.rotationSlot === shiftInfo.dec25Slot);
        const janNurse = permanents.find((n) => n.rotationSlot === shiftInfo.jan1Slot);
        const showSwitch = shiftInfo.seasonStartYear >= 2027;
        return (
          <div className="bg-sky-50/70 border border-sky-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-950">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-semibold">
                Gardes des fêtes {seasonYear}/{seasonYear + 1} :
              </span>
              <span>
                <strong>25 déc. {seasonYear}</strong> : {decNurse?.firstName ?? `Poste ${shiftInfo.dec25Slot}`}
              </span>
              <span>
                <strong>1er janv. {seasonYear + 1}</strong> : {janNurse?.firstName ?? `Poste ${shiftInfo.jan1Slot}`}
              </span>
            </div>
            {showSwitch && (
              <span className="text-[11px] text-sky-800">
                Glissement du cycle de 28 j opéré le {formatDateFR(shiftInfo.switchDate)}
              </span>
            )}
          </div>
        );
      })()}

      {/* Coverage Alert Strip (real validation) */}
      {alertDays.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start sm:items-center gap-2.5 text-xs text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
            <span>
              <strong>{alertDays.length} journée(s) à vérifier</strong> en {FRENCH_MONTHS[selectedMonth]}{' '}
              {selectedYear} :{' '}
              {alertDays
                .slice(0, 3)
                .map((d) => `${d.date.slice(8, 10)}/${d.date.slice(5, 7)} (${d.warningText})`)
                .join(' · ')}
              {alertDays.length > 3 ? ` · +${alertDays.length - 3} autres` : ''}
            </span>
          </div>
          <span className="text-[11px] text-amber-800 shrink-0">
            {isReadOnly
              ? 'Consultez la grille ou contactez une infirmière permanente'
              : 'Cliquez sur une cellule pour modifier ou assigner un remplaçant'}
          </span>
        </div>
      )}

      {/* Personal Calendar View OR General Horizontal Grid */}
      {focusedNurse ? (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Planning personnel — {focusedNurse.firstName} {focusedNurse.lastName}
              </h2>
              <p className="text-xs text-slate-500">
                {FRENCH_MONTHS[selectedMonth]} {selectedYear} ·{' '}
                {isReadOnly
                  ? 'Mode lecteur : cliquez sur un jour pour consulter le détail ou exporter la période.'
                  : 'Cliquez sur un jour pour demander un remplacement ou modifier l’affectation.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onChangeFocusedNurse('all')}
              className="text-xs font-medium text-sky-700 hover:underline cursor-pointer self-start sm:self-auto"
            >
              Revenir au planning général
            </button>
          </div>

          <div className="grid grid-cols-7 gap-2">
            {['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((wd) => (
              <div
                key={wd}
                className="text-center text-xs font-semibold text-slate-500 py-1"
              >
                {wd}
              </div>
            ))}

            {personalCalendarWeeks.flat().map((dateStr, idx) => {
              if (!dateStr) {
                return <div key={`empty-${idx}`} className="h-20 rounded-lg bg-slate-50/50" />;
              }
              const cell = schedule.get(dateStr)?.get(focusedNurse.id);
              const sector = cell?.sector ?? 'repos';
              const meta = SECTOR_META[sector];
              const dayNum = dateStr.slice(8, 10);

              return (
                <button
                  key={dateStr}
                  type="button"
                  onClick={() => cell && onSelectCell(cell, focusedNurse)}
                  className={`h-20 p-2 rounded-lg border text-left flex flex-col justify-between transition-transform hover:scale-[1.01] cursor-pointer ${
                    cell?.pendingReplacement ? 'ring-2 ring-amber-600' : ''
                  }`}
                  style={{
                    backgroundColor: meta.bgHex,
                    color: meta.textHex,
                    borderColor: meta.borderHex,
                  }}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-xs font-mono-tabular font-bold">{dayNum}</span>
                    {cell?.pendingReplacement && (
                      <span className="text-[10px] font-bold bg-amber-900 text-white px-1 rounded">
                        ?
                      </span>
                    )}
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold leading-tight truncate">{meta.label}</p>
                    {cell?.replacedByRequest && (
                      <p className="text-[10px] opacity-85 truncate">
                        Rempl. {cell.replacedByRequest.replacementName}
                      </p>
                    )}
                    {cell?.replacingRequest && (
                      <p className="text-[10px] opacity-90 truncate">
                        Pour {cell.replacingRequest.requesterName}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse table-fixed min-w-[1040px]">
              <thead>
                <tr className="bg-slate-50">
                  <th className="sticky left-0 z-20 bg-slate-50 border-b border-r border-slate-200 px-2 sm:px-3 py-2 text-left text-xs font-semibold text-slate-700 w-[112px] min-w-[112px] sm:w-[156px] sm:min-w-[156px]">
                    {FRENCH_MONTHS[selectedMonth]} {selectedYear}
                  </th>
                  {monthDates.map((dateStr) => {
                    const info = formatShortDayLabel(dateStr);
                    const hasWarn = coverageReports.find((r) => r.date === dateStr)?.hasWarning;
                    const mmdd = dateStr.slice(5);
                    const isHoliday = mmdd === '12-25' || mmdd === '01-01';
                    const holidayTitle =
                      mmdd === '12-25'
                        ? 'Jour férié : Noël (25 décembre)'
                        : mmdd === '01-01'
                        ? 'Jour férié : Jour de l’an (1er janvier)'
                        : undefined;
                    return (
                      <th
                        key={dateStr}
                        title={holidayTitle}
                        className={`border-b border-r border-slate-200 py-1.5 px-0.5 text-center font-normal ${
                          isHoliday
                            ? 'bg-sky-50'
                            : info.isWeekend
                            ? 'bg-slate-100/90'
                            : 'bg-slate-50'
                        }`}
                      >
                        <div className={`text-[10px] leading-tight ${isHoliday ? 'text-sky-700 font-semibold' : 'text-slate-500'}`}>
                          {isHoliday ? '★' : info.weekday}
                        </div>
                        <div
                          className={`text-[10px] font-mono-tabular font-semibold leading-tight ${
                            hasWarn
                              ? 'text-amber-700 underline decoration-amber-500'
                              : isHoliday
                              ? 'text-sky-900'
                              : 'text-slate-800'
                          }`}
                        >
                          {dateStr.slice(8, 10)}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {permanents.map(renderNurseRow)}
                <tr>
                  <td
                    colSpan={monthDates.length + 1}
                    className="bg-slate-100 border-b border-slate-200 px-3 py-1 text-[11px] font-medium text-slate-500"
                  >
                    Remplaçants
                  </td>
                </tr>
                {remplacants.map(renderNurseRow)}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Monthly Counters Summary Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Récapitulatif — {FRENCH_MONTHS[selectedMonth]} {selectedYear}
          </h3>
          <span className="text-xs text-slate-500">Décompte automatique en jours</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Infirmière</th>
                <th className="py-2.5 px-3 font-semibold text-right">Garde</th>
                <th className="py-2.5 px-3 font-semibold text-right">Marzy</th>
                <th className="py-2.5 px-3 font-semibold text-right">Fourchambault</th>
                <th className="py-2.5 px-3 font-semibold text-right">Renfort</th>
                <th className="py-2.5 px-3 font-semibold text-right">Repos</th>
                <th className="py-2.5 px-4 font-semibold text-right">Total travaillé</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeNurses.map((nurse) => {
                const s = summarizeNurseMonth(nurse.id, monthDates, schedule);
                return (
                  <tr key={nurse.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {nurse.firstName} {nurse.lastName}{' '}
                      <span className="text-slate-400 font-normal">
                        ({nurse.contractType === 'permanent' ? 'Permanent' : 'Remplaçant'})
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular">{s.garde}</td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular">{s.marzy}</td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular">{s.fourchambault}</td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular">{s.renfort}</td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular text-slate-500">
                      {s.repos}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-slate-900">
                      {s.totalWorked} j
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
