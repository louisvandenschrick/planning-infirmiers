import { useMemo, useState } from 'react';
import { FileDown, Printer } from 'lucide-react';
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
  formatDateFR,
  formatShortDayLabel,
  FRENCH_MONTHS,
  getDaysInMonth,
  getHolidayShiftInfoForSeason,
  resolveScheduleForDates,
  SECTOR_META,
  sortNursesForPlanning,
} from '../utils/planningEngine';
import { SectorLegend } from './SectorLegend';

interface AnnualScheduleViewProps {
  cabinet: Cabinet;
  selectedYear: number;
  nurses: NurseProfile[];
  overrides: DayOverride[];
  replacements: ReplacementRequest[];
  onChangeYear: (year: number) => void;
  onJumpToMonth: (month0: number) => void;
  onSelectCell: (cell: ResolvedCell, nurse: NurseProfile) => void;
}

export function AnnualScheduleView({
  cabinet,
  selectedYear,
  nurses,
  overrides,
  replacements,
  onChangeYear,
  onJumpToMonth,
  onSelectCell,
}: AnnualScheduleViewProps) {
  const [includePrevDec, setIncludePrevDec] = useState(true);
  const [selectedNurseFilter, setSelectedNurseFilter] = useState<string>('all');

  const activeNurses = useMemo(
    () => sortNursesForPlanning(nurses).filter((n) => n.isActive),
    [nurses]
  );

  const visibleNurses = useMemo(() => {
    if (selectedNurseFilter === 'all') return activeNurses;
    return activeNurses.filter((n) => n.id === selectedNurseFilter);
  }, [activeNurses, selectedNurseFilter]);

  const monthBlocks = useMemo(() => {
    const blocks: Array<{ label: string; month0: number | null; dates: string[] }> = [];
    if (includePrevDec) {
      blocks.push({
        label: `Décembre ${selectedYear - 1} (14–31 déc)`,
        month0: null,
        dates: getDaysInMonth(selectedYear - 1, 11).slice(13),
      });
    }
    for (let m = 0; m < 12; m++) {
      blocks.push({
        label: `${FRENCH_MONTHS[m]} ${selectedYear}`,
        month0: m,
        dates: getDaysInMonth(selectedYear, m),
      });
    }
    return blocks;
  }, [selectedYear, includePrevDec]);

  const allDates = useMemo(() => monthBlocks.flatMap((b) => b.dates), [monthBlocks]);

  const schedule = useMemo(
    () =>
      resolveScheduleForDates(
        allDates,
        activeNurses,
        overrides,
        replacements,
        cabinet.cycleAnchorDate
      ),
    [allDates, activeNurses, overrides, replacements, cabinet.cycleAnchorDate]
  );

  const focusedNurse = activeNurses.find((n) => n.id === selectedNurseFilter) ?? null;

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedYear}
            onChange={(e) => onChangeYear(Number(e.target.value))}
            className="px-3 py-2 text-sm font-mono-tabular font-semibold bg-white border border-slate-200 rounded-lg cursor-pointer"
          >
            {[2025, 2026, 2027, 2028, 2029, 2030].map((y) => (
              <option key={y} value={y}>
                Année {y}
              </option>
            ))}
          </select>

          <select
            value={selectedNurseFilter}
            onChange={(e) => setSelectedNurseFilter(e.target.value)}
            className="w-full sm:w-auto min-w-0 max-w-full px-3 py-2 text-sm font-medium bg-white border border-slate-200 rounded-lg cursor-pointer truncate"
          >
            <option value="all">Planning général (toute l’équipe)</option>
            {activeNurses.map((n) => (
              <option key={n.id} value={n.id}>
                Personnel : {n.firstName} (
                {n.contractType === 'permanent' ? 'Permanent' : 'Remplaçant'})
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={includePrevDec}
              onChange={(e) => setIncludePrevDec(e.target.checked)}
              className="rounded border-slate-300"
            />
            Inclure 14–31 déc {selectedYear - 1}
          </label>
        </div>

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
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-sky-950 bg-sky-100 border border-sky-300 rounded-lg hover:bg-sky-200 cursor-pointer whitespace-nowrap"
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
                includePrevDecTail: includePrevDec,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            Exporter Planning Général {selectedYear} (PDF)
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer whitespace-nowrap no-print"
            title="Imprimer la vue annuelle"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimer
          </button>
        </div>
      </div>

      {(() => {
        const acceptedList = replacements.filter((r) => {
          if (r.status !== 'accepted') return false;
          if (focusedNurse && focusedNurse.contractType === 'remplacant') {
            return r.replacementNurseId === focusedNurse.id;
          }
          return true;
        });
        if (acceptedList.length === 0) return null;
        return (
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs no-print">
            <span className="font-semibold text-slate-800">
              Exports PDF par période de remplacement :
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {acceptedList.slice(0, 6).map((req) => {
                const repNurse = activeNurses.find((n) => n.id === req.replacementNurseId);
                return (
                  <div
                    key={req.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    <span className="text-slate-700 font-mono-tabular">
                      {formatDateFR(req.startDate).slice(4, 10)} →{' '}
                      {formatDateFR(req.endDate).slice(4, 10)}
                    </span>
                    <span className="text-slate-500">({req.replacementName})</span>
                    {repNurse && (
                      <button
                        type="button"
                        onClick={() =>
                          exportPersonalPeriodPDF({
                            nurse: repNurse,
                            startDate: req.startDate,
                            endDate: req.endDate,
                            cabinetName: cabinet.name,
                            nurses: activeNurses,
                            overrides,
                            replacements,
                            cycleAnchorDate: cabinet.cycleAnchorDate,
                          })
                        }
                        className="px-1.5 py-0.5 text-[11px] font-semibold text-sky-900 bg-sky-100 hover:bg-sky-200 rounded cursor-pointer"
                        title="Télécharger le planning individuel de cette période"
                      >
                        Indiv.
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        exportReplacementPeriodGeneralPDF({
                          startDate: req.startDate,
                          endDate: req.endDate,
                          cabinetName: cabinet.name,
                          nurses: activeNurses,
                          overrides,
                          replacements,
                          cycleAnchorDate: cabinet.cycleAnchorDate,
                          replacementRequest: req,
                        })
                      }
                      className="px-1.5 py-0.5 text-[11px] font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded cursor-pointer"
                      title="Télécharger le planning général sur cette période"
                    >
                      Général
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      <SectorLegend />

      {(() => {
        const permanents = activeNurses.filter((n) => n.contractType === 'permanent');
        const janSeason = getHolidayShiftInfoForSeason(selectedYear - 1, cabinet.cycleAnchorDate);
        const decSeason = getHolidayShiftInfoForSeason(selectedYear, cabinet.cycleAnchorDate);
        if (!janSeason || !decSeason) return null;
        const jan1Nurse = permanents.find((n) => n.rotationSlot === janSeason.jan1Slot);
        const dec25Nurse = permanents.find((n) => n.rotationSlot === decSeason.dec25Slot);
        const nextJan1Nurse = permanents.find((n) => n.rotationSlot === decSeason.jan1Slot);
        return (
          <div className="bg-sky-50/70 border border-sky-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-950">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              <span className="font-semibold">Fêtes &amp; jours fériés ({selectedYear}) :</span>
              <span>
                <strong>1er janv. {selectedYear}</strong> : {jan1Nurse?.firstName ?? `Poste ${janSeason.jan1Slot}`} (garde)
              </span>
              <span>
                <strong>25 déc. {selectedYear}</strong> : {dec25Nurse?.firstName ?? `Poste ${decSeason.dec25Slot}`} (garde)
              </span>
              <span className="text-sky-800">
                → <strong>1er janv. {selectedYear + 1}</strong> : {nextJan1Nurse?.firstName ?? `Poste ${decSeason.jan1Slot}`}
              </span>
            </div>
            {decSeason.seasonStartYear >= 2027 && (
              <span className="text-[11px] text-sky-800">
                Glissement mi-décembre : {formatDateFR(decSeason.switchDate)}
              </span>
            )}
          </div>
        );
      })()}

      {/* 12 Monthly Strips */}
      <div className="space-y-4">
        {monthBlocks.map((block) => (
          <div
            key={block.label}
            className="bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900">{block.label}</span>
              {block.month0 !== null && (
                <button
                  type="button"
                  onClick={() => onJumpToMonth(block.month0!)}
                  className="text-[11px] font-medium text-sky-700 hover:underline cursor-pointer"
                >
                  Ouvrir le détail mensuel →
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse table-fixed min-w-[960px]">
                <thead>
                  <tr>
                    <th className="sticky left-0 z-10 bg-white border-b border-r border-slate-200 px-2.5 py-1 text-left text-[10px] font-medium text-slate-500 w-[132px]">
                      Infirmière
                    </th>
                    {block.dates.map((dateStr) => {
                      const info = formatShortDayLabel(dateStr);
                      const mmdd = dateStr.slice(5);
                      const isHoliday = mmdd === '12-25' || mmdd === '01-01';
                      return (
                        <th
                          key={dateStr}
                          title={isHoliday ? `Jour férié (${dateStr})` : undefined}
                          className={`border-b border-r border-slate-200 py-0.5 text-center font-normal ${
                            isHoliday
                              ? 'bg-sky-50'
                              : info.isWeekend
                              ? 'bg-slate-100'
                              : 'bg-white'
                          }`}
                        >
                          <div className={`text-[9px] leading-none ${isHoliday ? 'text-sky-700 font-bold' : 'text-slate-400'}`}>
                            {isHoliday ? '★' : info.weekday}
                          </div>
                          <div className={`text-[9px] font-mono-tabular font-semibold leading-tight mt-0.5 ${isHoliday ? 'text-sky-900' : 'text-slate-700'}`}>
                            {dateStr.slice(8, 10)}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {visibleNurses.map((nurse) => (
                    <tr key={nurse.id}>
                      <td className="sticky left-0 z-10 bg-white border-b border-r border-slate-200 px-2.5 py-0.5 text-[11px] font-medium text-slate-800 truncate">
                        {nurse.firstName}
                        {nurse.contractType === 'remplacant' ? (
                          <span className="text-[9px] text-slate-400 ml-1">(R)</span>
                        ) : null}
                      </td>
                      {block.dates.map((dateStr) => {
                        const cell = schedule.get(dateStr)?.get(nurse.id);
                        if (!cell) {
                          return <td key={dateStr} className="border-b border-r border-slate-200" />;
                        }
                        const meta = SECTOR_META[cell.sector];
                        let marker = '';
                        if (cell.pendingReplacement) marker = '?';
                        else if (cell.replacedByRequest) marker = 'R';
                        else if (cell.replacingRequest) marker = '*';

                        return (
                          <td
                            key={dateStr}
                            className="border-b border-r border-slate-300 p-0 text-center"
                          >
                            <button
                              type="button"
                              onClick={() => onSelectCell(cell, nurse)}
                              title={`${nurse.firstName} · ${dateStr} · ${meta.label}`}
                              className={`w-full h-5 flex items-center justify-center text-[9px] font-bold hover:opacity-80 cursor-pointer ${
                                cell.pendingReplacement ? 'ring-1 ring-inset ring-amber-600' : ''
                              }`}
                              style={{
                                backgroundColor: meta.bgHex,
                                color: meta.textHex,
                              }}
                            >
                              {marker}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
