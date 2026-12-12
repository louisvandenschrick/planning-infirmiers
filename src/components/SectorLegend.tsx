import { SectorCode } from '../types/planning';
import { SECTOR_META } from '../utils/planningEngine';

const ORDERED_SECTORS: SectorCode[] = ['garde', 'marzy', 'fourchambault', 'renfort', 'repos'];

export function SectorLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 py-2.5 px-4 bg-white border border-slate-200 rounded-lg text-xs text-slate-700">
      <span className="font-semibold text-slate-900 mr-1">Légende secteurs :</span>
      {ORDERED_SECTORS.map((code) => {
        const meta = SECTOR_META[code];
        return (
          <div key={code} className="flex items-center gap-2 whitespace-nowrap shrink-0">
            <span
              className="inline-flex items-center justify-center w-5 h-4 text-[10px] font-bold rounded-[3px] border"
              style={{
                backgroundColor: meta.bgHex,
                color: meta.textHex,
                borderColor: meta.borderHex,
              }}
            >
              {code === 'repos' ? '' : meta.codeChar}
            </span>
            <span className="font-medium text-slate-800">{meta.label}</span>
          </div>
        );
      })}
      <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
        |
      </span>
      <div className="flex items-center gap-2 whitespace-nowrap shrink-0 text-slate-600">
        <span className="inline-flex items-center justify-center w-5 h-4 text-[10px] font-bold rounded-[3px] border border-dashed border-amber-600 bg-amber-50 text-amber-900">
          ?
        </span>
        <span>Remplacement en attente</span>
      </div>
      <div className="flex items-center gap-2 whitespace-nowrap shrink-0 text-slate-600">
        <span className="inline-flex items-center justify-center w-5 h-4 text-[10px] font-bold rounded-[3px] border border-slate-400 bg-slate-100 text-slate-800">
          R1
        </span>
        <span>Initiales remplaçant(e)</span>
      </div>
    </div>
  );
}
