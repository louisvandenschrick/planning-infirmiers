import { jsPDF } from 'jspdf';
import {
  DayOverride,
  NurseProfile,
  ReplacementRequest,
  SectorCode,
} from '../types/planning';
import {
  formatDateFR,
  formatShortDayLabel,
  FRENCH_MONTHS,
  getDayRange,
  getDaysInMonth,
  resolveScheduleForDates,
  SECTOR_META,
  sortNursesForPlanning,
  summarizeNurseMonth,
} from './planningEngine';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function drawLegend(doc: jsPDF, x: number, y: number) {
  const sectors: SectorCode[] = ['garde', 'marzy', 'fourchambault', 'renfort', 'repos'];
  let curX = x;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);

  for (const code of sectors) {
    const meta = SECTOR_META[code];
    const [r, g, b] = hexToRgb(meta.bgHex);
    doc.setFillColor(r, g, b);
    doc.setDrawColor(80, 80, 80);
    doc.rect(curX, y - 3, 5, 3.6, 'FD');

    doc.setTextColor(30, 41, 59);
    doc.text(meta.label, curX + 6.5, y - 0.3);
    curX += 11 + doc.getTextWidth(meta.label);
  }
  doc.setTextColor(100, 116, 139);
  doc.text('·  ? = Remplacement en attente  ·  Initiales = Remplacé(e) / Remplace', curX + 2, y - 0.3);
}

/**
 * Exports the complete General Planning PDF in A4 Landscape (matching the attached 2027 PDF layout):
 * - Page 1: Title + optional late December (14-31 dec N-1) + Janvier..Juin
 * - Page 2: Juillet..Décembre
 */
export function exportGeneralPlanningPDF(params: {
  year: number;
  cabinetName: string;
  nurses: NurseProfile[];
  overrides: DayOverride[];
  replacements: ReplacementRequest[];
  cycleAnchorDate: string;
  includePrevDecTail?: boolean;
}) {
  const {
    year,
    cabinetName,
    nurses,
    overrides,
    replacements,
    cycleAnchorDate,
    includePrevDecTail = true,
  } = params;

  const sortedNurses = sortNursesForPlanning(nurses).filter((n) => n.isActive);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = 297;
  const marginX = 8;
  const nameColW = 30;
  const maxDays = 31;
  const cellW = (pageWidth - marginX * 2 - nameColW) / maxDays;
  const rowH = 4.1;

  interface MonthBlock {
    label: string;
    dates: string[];
  }

  const page1Blocks: MonthBlock[] = [];
  if (includePrevDecTail) {
    const decTail = getDaysInMonth(year - 1, 11).slice(13);
    page1Blocks.push({ label: `Décembre ${year - 1}`, dates: decTail });
  }
  for (let m = 0; m < 6; m++) {
    page1Blocks.push({
      label: `${FRENCH_MONTHS[m]} ${year}`,
      dates: getDaysInMonth(year, m),
    });
  }

  const page2Blocks: MonthBlock[] = [];
  for (let m = 6; m < 12; m++) {
    page2Blocks.push({
      label: `${FRENCH_MONTHS[m]} ${year}`,
      dates: getDaysInMonth(year, m),
    });
  }

  const allDates = [...page1Blocks, ...page2Blocks].flatMap((b) => b.dates);
  const schedule = resolveScheduleForDates(
    allDates,
    sortedNurses,
    overrides,
    replacements,
    cycleAnchorDate
  );

  const renderPage = (blocks: MonthBlock[], pageNum: number, totalPages: number) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(`Planning Général ${year} — ${cabinetName}`, marginX, 10);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Page ${pageNum}/${totalPages} · Édité le ${new Date().toLocaleDateString('fr-FR')}`,
      pageWidth - marginX,
      10,
      { align: 'right' }
    );

    drawLegend(doc, marginX, 16);

    let y = 21;

    for (const block of blocks) {
      doc.setFontSize(5.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(51, 65, 85);
      doc.text(block.label, marginX, y + 4.5);

      for (let i = 0; i < block.dates.length; i++) {
        const dateStr = block.dates[i];
        const info = formatShortDayLabel(dateStr);
        const x = marginX + nameColW + i * cellW;

        if (info.isWeekend) {
          doc.setFillColor(241, 245, 249);
          doc.rect(x, y, cellW, 5.8, 'F');
        }

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5.2);
        doc.setTextColor(71, 85, 105);
        doc.text(info.weekday, x + cellW / 2, y + 2.2, { align: 'center' });
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(5.0);
        doc.text(info.dayMonth, x + cellW / 2, y + 4.8, { align: 'center' });
      }

      y += 5.8;

      for (const nurse of sortedNurses) {
        doc.setFont('helvetica', nurse.contractType === 'permanent' ? 'bold' : 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(nurse.contractType === 'permanent' ? 15 : 100, 23, 42);
        const label =
          nurse.contractType === 'remplacant'
            ? `${nurse.firstName} (Rempl.)`
            : nurse.firstName;
        doc.text(label.slice(0, 19), marginX, y + rowH - 1.1);

        for (let i = 0; i < block.dates.length; i++) {
          const dateStr = block.dates[i];
          const x = marginX + nameColW + i * cellW;
          const cell = schedule.get(dateStr)?.get(nurse.id);
          const sector: SectorCode = cell?.sector ?? 'repos';
          const meta = SECTOR_META[sector];
          const [r, g, b] = hexToRgb(meta.bgHex);

          doc.setFillColor(r, g, b);
          doc.setDrawColor(70, 70, 70);
          doc.setLineWidth(0.15);
          doc.rect(x, y, cellW, rowH, 'FD');

          let cellNote = '';
          if (cell?.pendingReplacement) {
            cellNote = '?';
          } else if (cell?.replacedByRequest) {
            const repNurse = sortedNurses.find(
              (n) => n.id === cell.replacedByRequest?.replacementNurseId
            );
            cellNote = repNurse ? `>${repNurse.initials}` : 'R';
          } else if (cell?.replacingRequest) {
            const reqNurse = sortedNurses.find(
              (n) => n.id === cell.replacingRequest?.requesterNurseId
            );
            cellNote = reqNurse ? reqNurse.initials : '*';
          }

          if (cellNote) {
            const [tr, tg, tb] = hexToRgb(meta.textHex);
            doc.setTextColor(tr, tg, tb);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(5);
            doc.text(cellNote, x + cellW / 2, y + rowH - 1.1, { align: 'center' });
          }
        }

        y += rowH;
      }

      y += 3.2;
    }
  };

  renderPage(page1Blocks, 1, 2);
  doc.addPage('a4', 'landscape');
  renderPage(page2Blocks, 2, 2);

  doc.save(`Planning_General_${year}.pdf`);
}

/**
 * Exports the General Planning PDF strictly scoped to a replacement period (startDate -> endDate).
 * Designed for substitutes (and permanents) to print the cabinet's general schedule over their replacement dates.
 */
export function exportReplacementPeriodGeneralPDF(params: {
  startDate: string;
  endDate: string;
  cabinetName: string;
  nurses: NurseProfile[];
  overrides: DayOverride[];
  replacements: ReplacementRequest[];
  cycleAnchorDate: string;
  replacementRequest?: ReplacementRequest;
}) {
  const {
    startDate,
    endDate,
    cabinetName,
    nurses,
    overrides,
    replacements,
    cycleAnchorDate,
    replacementRequest,
  } = params;

  const dates = getDayRange(startDate, endDate);
  if (dates.length === 0) return;

  const sortedNurses = sortNursesForPlanning(nurses).filter((n) => n.isActive);
  const schedule = resolveScheduleForDates(
    dates,
    sortedNurses,
    overrides,
    replacements,
    cycleAnchorDate
  );

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = 297;
  const marginX = 10;
  const nameColW = 34;

  // Chunk into blocks of up to 31 days
  const chunks: string[][] = [];
  for (let i = 0; i < dates.length; i += 31) {
    chunks.push(dates.slice(i, i + 31));
  }

  const blocksPerPage = 3;
  const totalPages = Math.max(1, Math.ceil(chunks.length / blocksPerPage));

  for (let p = 0; p < totalPages; p++) {
    if (p > 0) doc.addPage('a4', 'landscape');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `Planning Général — Période du ${formatDateFR(startDate)} au ${formatDateFR(endDate)}`,
      marginX,
      11
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    const subtitle = replacementRequest
      ? `${cabinetName} · Remplacement de ${replacementRequest.requesterName}${
          replacementRequest.replacementName ? ` par ${replacementRequest.replacementName}` : ''
        }${replacementRequest.reason ? ` (${replacementRequest.reason})` : ''} · ${dates.length} jour(s)`
      : `${cabinetName} · Période sélectionnée : ${dates.length} jour(s)`;
    doc.text(subtitle, marginX, 16.5);

    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Page ${p + 1}/${totalPages} · Édité le ${new Date().toLocaleDateString('fr-FR')}`,
      pageWidth - marginX,
      11,
      { align: 'right' }
    );

    drawLegend(doc, marginX, 23);

    let y = 28;
    const pageChunks = chunks.slice(p * blocksPerPage, (p + 1) * blocksPerPage);
    const rowH = chunks.length === 1 ? 7.2 : 5.4;

    for (const blockDates of pageChunks) {
      const cols = Math.max(blockDates.length, 7);
      const cellW = Math.min(18, (pageWidth - marginX * 2 - nameColW) / cols);

      doc.setFontSize(6.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(51, 65, 85);
      doc.text(
        `Du ${formatDateFR(blockDates[0]).slice(4)} au ${formatDateFR(blockDates[blockDates.length - 1]).slice(4)}`,
        marginX,
        y + 4.8
      );

      for (let i = 0; i < blockDates.length; i++) {
        const dateStr = blockDates[i];
        const info = formatShortDayLabel(dateStr);
        const x = marginX + nameColW + i * cellW;

        if (info.isWeekend) {
          doc.setFillColor(241, 245, 249);
          doc.rect(x, y, cellW, 6.8, 'F');
        }

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5.5);
        doc.setTextColor(71, 85, 105);
        doc.text(info.weekday, x + cellW / 2, y + 2.5, { align: 'center' });
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(5.5);
        doc.text(info.dayMonth, x + cellW / 2, y + 5.5, { align: 'center' });
      }

      y += 6.8;

      for (const nurse of sortedNurses) {
        const isHighlighted =
          replacementRequest &&
          (nurse.id === replacementRequest.requesterNurseId ||
            nurse.id === replacementRequest.replacementNurseId);

        doc.setFont('helvetica', nurse.contractType === 'permanent' || isHighlighted ? 'bold' : 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(isHighlighted ? 2 : nurse.contractType === 'permanent' ? 15 : 80, isHighlighted ? 132 : 23, isHighlighted ? 199 : 42);
        const label =
          nurse.contractType === 'remplacant'
            ? `${nurse.firstName} (Rempl.)`
            : nurse.firstName;
        doc.text(label.slice(0, 21), marginX, y + rowH - 1.8);

        for (let i = 0; i < blockDates.length; i++) {
          const dateStr = blockDates[i];
          const x = marginX + nameColW + i * cellW;
          const cell = schedule.get(dateStr)?.get(nurse.id);
          const sector: SectorCode = cell?.sector ?? 'repos';
          const meta = SECTOR_META[sector];
          const [r, g, b] = hexToRgb(meta.bgHex);

          doc.setFillColor(r, g, b);
          doc.setDrawColor(70, 70, 70);
          doc.setLineWidth(0.18);
          doc.rect(x, y, cellW, rowH, 'FD');

          let cellNote = sector === 'repos' ? '' : meta.codeChar;
          if (cell?.pendingReplacement) {
            cellNote = `${meta.codeChar}?`;
          } else if (cell?.replacedByRequest) {
            const repNurse = sortedNurses.find(
              (n) => n.id === cell.replacedByRequest?.replacementNurseId
            );
            cellNote = repNurse ? `>${repNurse.initials}` : 'R';
          } else if (cell?.replacingRequest) {
            const reqNurse = sortedNurses.find(
              (n) => n.id === cell.replacingRequest?.requesterNurseId
            );
            cellNote = reqNurse ? `${meta.codeChar}·${reqNurse.initials}` : `${meta.codeChar}*`;
          }

          if (cellNote) {
            const [tr, tg, tb] = hexToRgb(meta.textHex);
            doc.setTextColor(tr, tg, tb);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(chunks.length === 1 ? 6 : 5.2);
            doc.text(cellNote, x + cellW / 2, y + rowH - 1.8, { align: 'center' });
          }
        }

        y += rowH;
      }

      y += 5;
    }

    // On the last page, include a period summary table if space allows
    if (p === totalPages - 1 && y + 8 + sortedNurses.length * 6 <= 198) {
      y += 2;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text('Récapitulatif sur la période', marginX, y);
      y += 4;

      doc.setFillColor(241, 245, 249);
      doc.rect(marginX, y, pageWidth - marginX * 2, 6, 'F');
      doc.setFontSize(7.5);
      doc.setTextColor(51, 65, 85);
      doc.text('Infirmière', marginX + 3, y + 4.2);
      doc.text('Garde', marginX + 90, y + 4.2, { align: 'right' });
      doc.text('Marzy', marginX + 125, y + 4.2, { align: 'right' });
      doc.text('Fourchambault', marginX + 168, y + 4.2, { align: 'right' });
      doc.text('Renfort', marginX + 205, y + 4.2, { align: 'right' });
      doc.text('Repos', marginX + 240, y + 4.2, { align: 'right' });
      doc.text('Total travaillé', marginX + 273, y + 4.2, { align: 'right' });
      y += 6;

      doc.setFont('helvetica', 'normal');
      for (const nurse of sortedNurses) {
        const s = summarizeNurseMonth(nurse.id, dates, schedule);
        doc.setDrawColor(226, 232, 240);
        doc.line(marginX, y + 5.5, pageWidth - marginX, y + 5.5);
        doc.setTextColor(15, 23, 42);
        doc.text(
          `${nurse.firstName}${nurse.contractType === 'remplacant' ? ' (Rempl.)' : ''}`,
          marginX + 3,
          y + 4
        );
        doc.text(String(s.garde), marginX + 90, y + 4, { align: 'right' });
        doc.text(String(s.marzy), marginX + 125, y + 4, { align: 'right' });
        doc.text(String(s.fourchambault), marginX + 168, y + 4, { align: 'right' });
        doc.text(String(s.renfort), marginX + 205, y + 4, { align: 'right' });
        doc.text(String(s.repos), marginX + 240, y + 4, { align: 'right' });
        doc.setFont('helvetica', 'bold');
        doc.text(`${s.totalWorked} j`, marginX + 273, y + 4, { align: 'right' });
        doc.setFont('helvetica', 'normal');
        y += 5.5;
      }
    }
  }

  doc.save(`Planning_General_Periode_${startDate}_au_${endDate}.pdf`);
}

/**
 * Exports a single nurse's Personal Planning PDF (A4 Landscape, 1 page for 12 months + summary + replacements).
 */
export function exportPersonalPlanningPDF(params: {
  nurse: NurseProfile;
  year: number;
  cabinetName: string;
  nurses: NurseProfile[];
  overrides: DayOverride[];
  replacements: ReplacementRequest[];
  cycleAnchorDate: string;
}) {
  const { nurse, year, cabinetName, nurses, overrides, replacements, cycleAnchorDate } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = 297;
  const marginX = 10;
  const monthColW = 28;
  const totalColW = 24;
  const maxDays = 31;
  const cellW = (pageWidth - marginX * 2 - monthColW - totalColW) / maxDays;
  const rowH = 7.4;

  const yearDates: string[] = [];
  const monthDatesList: string[][] = [];
  for (let m = 0; m < 12; m++) {
    const md = getDaysInMonth(year, m);
    monthDatesList.push(md);
    yearDates.push(...md);
  }

  const schedule = resolveScheduleForDates(
    yearDates,
    nurses,
    overrides,
    replacements,
    cycleAnchorDate
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  const fullName = `${nurse.firstName} ${nurse.lastName}`.trim();
  const roleLabel =
    nurse.contractType === 'permanent'
      ? `Permanent · Poste ${nurse.rotationSlot}`
      : 'Remplaçant(e) · Accès lecteur';
  doc.text(`Planning Personnel ${year} — ${fullName}`, marginX, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`${cabinetName} · ${roleLabel}`, marginX, 16);
  doc.text(`Édité le ${new Date().toLocaleDateString('fr-FR')}`, pageWidth - marginX, 11, {
    align: 'right',
  });

  drawLegend(doc, marginX, 22);

  let y = 26;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(51, 65, 85);
  doc.text('Mois', marginX, y + 3.5);
  for (let d = 1; d <= 31; d++) {
    const x = marginX + monthColW + (d - 1) * cellW;
    doc.text(String(d).padStart(2, '0'), x + cellW / 2, y + 3.5, { align: 'center' });
  }
  doc.text('Trav.', marginX + monthColW + 31 * cellW + totalColW / 2, y + 3.5, {
    align: 'center',
  });
  y += 5;

  const annualSummary: Record<SectorCode, number> & { totalWorked: number } = {
    garde: 0,
    marzy: 0,
    fourchambault: 0,
    renfort: 0,
    repos: 0,
    totalWorked: 0,
  };

  for (let m = 0; m < 12; m++) {
    const md = monthDatesList[m];
    const mSummary = summarizeNurseMonth(nurse.id, md, schedule);
    annualSummary.garde += mSummary.garde;
    annualSummary.marzy += mSummary.marzy;
    annualSummary.fourchambault += mSummary.fourchambault;
    annualSummary.renfort += mSummary.renfort;
    annualSummary.repos += mSummary.repos;
    annualSummary.totalWorked += mSummary.totalWorked;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(FRENCH_MONTHS[m], marginX, y + rowH - 2.3);

    for (let i = 0; i < md.length; i++) {
      const dateStr = md[i];
      const x = marginX + monthColW + i * cellW;
      const info = formatShortDayLabel(dateStr);
      const cell = schedule.get(dateStr)?.get(nurse.id);
      const sector: SectorCode = cell?.sector ?? 'repos';
      const meta = SECTOR_META[sector];
      const [r, g, b] = hexToRgb(meta.bgHex);

      doc.setFillColor(r, g, b);
      doc.setDrawColor(info.isWeekend ? 30 : 120, info.isWeekend ? 41 : 120, info.isWeekend ? 59 : 120);
      doc.setLineWidth(info.isWeekend ? 0.3 : 0.15);
      doc.rect(x, y, cellW, rowH, 'FD');

      const [tr, tg, tb] = hexToRgb(meta.textHex);
      doc.setTextColor(tr, tg, tb);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(4.6);
      doc.text(info.weekday.slice(0, 1).toUpperCase(), x + cellW / 2, y + 2.3, {
        align: 'center',
      });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6);
      let codeText = sector === 'repos' ? '' : meta.codeChar;
      if (cell?.pendingReplacement) codeText = `${meta.codeChar}?`;
      else if (cell?.replacedByRequest) codeText = 'R*';
      else if (cell?.replacingRequest) codeText = `${meta.codeChar}*`;
      if (codeText) {
        doc.text(codeText, x + cellW / 2, y + 5.7, { align: 'center' });
      }
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(30, 41, 59);
    doc.text(
      `${mSummary.totalWorked} j`,
      marginX + monthColW + 31 * cellW + totalColW / 2,
      y + rowH - 2.3,
      { align: 'center' }
    );

    y += rowH + 0.8;
  }

  y += 4;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(marginX, y, pageWidth - marginX * 2, 12, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Bilan annuel ${year} :`, marginX + 4, y + 7.5);

  doc.setFont('helvetica', 'normal');
  doc.text(
    `Garde : ${annualSummary.garde} j   ·   Marzy : ${annualSummary.marzy} j   ·   Fourchambault : ${annualSummary.fourchambault} j   ·   Renfort : ${annualSummary.renfort} j   ·   Repos : ${annualSummary.repos} j   ·   Total travaillé : ${annualSummary.totalWorked} jours`,
    marginX + 40,
    y + 7.5
  );

  const nurseReqs = replacements.filter(
    (r) =>
      r.status !== 'cancelled' &&
      (r.requesterNurseId === nurse.id || r.replacementNurseId === nurse.id) &&
      (r.startDate.startsWith(`${year}-`) || r.endDate.startsWith(`${year}-`))
  );

  if (nurseReqs.length > 0) {
    doc.addPage('a4', 'landscape');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(`Remplacements ${year} — ${fullName}`, marginX, 14);

    let ry = 24;
    doc.setFontSize(8.5);
    doc.setFillColor(241, 245, 249);
    doc.rect(marginX, ry, pageWidth - marginX * 2, 7, 'F');
    doc.text('Type', marginX + 3, ry + 5);
    doc.text('Du', marginX + 45, ry + 5);
    doc.text('Au', marginX + 85, ry + 5);
    doc.text('Infirmier(e) concerné(e)', marginX + 125, ry + 5);
    doc.text('Statut', marginX + 190, ry + 5);
    doc.text('Motif', marginX + 225, ry + 5);
    ry += 9;

    doc.setFont('helvetica', 'normal');
    for (const req of nurseReqs) {
      const isRequester = req.requesterNurseId === nurse.id;
      const typeTxt = isRequester ? 'Demande émise' : 'Remplacement pris';
      const otherName = isRequester
        ? req.replacementName || 'En attente'
        : req.requesterName;
      const statusTxt = req.status === 'accepted' ? 'Confirmé' : 'En attente';

      doc.text(typeTxt, marginX + 3, ry + 4);
      doc.text(formatDateFR(req.startDate), marginX + 45, ry + 4);
      doc.text(formatDateFR(req.endDate), marginX + 85, ry + 4);
      doc.text(otherName, marginX + 125, ry + 4);
      doc.text(statusTxt, marginX + 190, ry + 4);
      doc.text((req.reason || '—').slice(0, 42), marginX + 225, ry + 4);
      ry += 6.5;
      if (ry > 190) break;
    }
  }

  const safeName = fullName.replace(/[^a-zA-Z0-9_\-]/g, '_');
  doc.save(`Planning_Personnel_${safeName}_${year}.pdf`);
}

/**
 * Exports a single nurse's Individual Planning strictly for a replacement period (startDate -> endDate).
 */
export function exportPersonalPeriodPDF(params: {
  nurse: NurseProfile;
  startDate: string;
  endDate: string;
  cabinetName: string;
  nurses: NurseProfile[];
  overrides: DayOverride[];
  replacements: ReplacementRequest[];
  cycleAnchorDate: string;
}) {
  const { nurse, startDate, endDate, cabinetName, nurses, overrides, replacements, cycleAnchorDate } = params;
  const dates = getDayRange(startDate, endDate);
  if (dates.length === 0) return;

  const schedule = resolveScheduleForDates(
    dates,
    nurses,
    overrides,
    replacements,
    cycleAnchorDate
  );

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const marginX = 14;
  const fullName = `${nurse.firstName} ${nurse.lastName}`.trim();

  const renderHeader = (pageNum: number, totalPages: number) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(`Planning Individuel — ${fullName}`, marginX, 14);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `${cabinetName} · Période du ${formatDateFR(startDate)} au ${formatDateFR(endDate)}`,
      marginX,
      19.5
    );
    doc.text(
      `Page ${pageNum}/${totalPages} · Édité le ${new Date().toLocaleDateString('fr-FR')}`,
      pageWidth - marginX,
      14,
      { align: 'right' }
    );

    doc.setFillColor(241, 245, 249);
    doc.rect(marginX, 25, pageWidth - marginX * 2, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text('Date', marginX + 3, 30);
    doc.text('Secteur / Tournée', marginX + 55, 30);
    doc.text('Détail du remplacement', marginX + 115, 30);
  };

  const rowsPerPage = 34;
  const totalPages = Math.max(1, Math.ceil(dates.length / rowsPerPage));

  for (let p = 0; p < totalPages; p++) {
    if (p > 0) doc.addPage('a4', 'portrait');
    renderHeader(p + 1, totalPages);

    const slice = dates.slice(p * rowsPerPage, (p + 1) * rowsPerPage);
    let y = 35;

    for (const dateStr of slice) {
      const cell = schedule.get(dateStr)?.get(nurse.id);
      const sector: SectorCode = cell?.sector ?? 'repos';
      const meta = SECTOR_META[sector];
      const [r, g, b] = hexToRgb(meta.bgHex);
      const [tr, tg, tb] = hexToRgb(meta.textHex);

      doc.setDrawColor(226, 232, 240);
      doc.line(marginX, y + 6.2, pageWidth - marginX, y + 6.2);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text(formatDateFR(dateStr), marginX + 3, y + 4.3);

      doc.setFillColor(r, g, b);
      doc.setDrawColor(100, 116, 139);
      doc.rect(marginX + 55, y + 0.8, 52, 4.8, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(tr, tg, tb);
      doc.text(meta.label, marginX + 81, y + 4.1, { align: 'center' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      let detail = '—';
      if (cell?.replacingRequest) {
        detail = `Remplace ${cell.replacingRequest.requesterName}${
          cell.replacingRequest.reason ? ` (${cell.replacingRequest.reason})` : ''
        }`;
      } else if (cell?.replacedByRequest) {
        detail = `Remplacé(e) par ${cell.replacedByRequest.replacementName}`;
      } else if (cell?.pendingReplacement) {
        detail = 'Demande en attente';
      } else if (cell?.overrideNote) {
        detail = cell.overrideNote;
      }
      doc.text(detail.slice(0, 42), marginX + 115, y + 4.3);

      y += 6.5;
    }

    if (p === totalPages - 1) {
      const s = summarizeNurseMonth(nurse.id, dates, schedule);
      y += 4;
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.rect(marginX, y, pageWidth - marginX * 2, 12, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text(
        `Total sur la période : ${s.totalWorked} j travaillé(s) (Garde ${s.garde} · Marzy ${s.marzy} · Fourch. ${s.fourchambault} · Renfort ${s.renfort} · Repos ${s.repos})`,
        marginX + 4,
        y + 7.4
      );
    }
  }

  const safeName = fullName.replace(/[^a-zA-Z0-9_\-]/g, '_');
  doc.save(`Planning_Individuel_${safeName}_${startDate}_au_${endDate}.pdf`);
}
