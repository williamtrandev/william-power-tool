import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { monthLabel, monthOf, shiftMonth, today, type MonthKey } from '../lib/ot';
import { Button } from './ui';

/** ‹ Tháng 11/2026 › with the native month picker under the label, and a way back to this month. */
export function MonthPicker({ month, onChange, tour }: { month: MonthKey; onChange: (m: MonthKey) => void; tour?: string }) {
  return (
    <>
      <div data-tour={tour} className="inline-flex items-center rounded-lg border border-line bg-surface p-0.5">
        <Button variant="ghost" size="icon-sm" aria-label="Tháng trước" onClick={() => onChange(shiftMonth(month, -1))}>
          <ChevronLeft size={16} />
        </Button>
        <label className="relative flex h-7 min-w-[130px] cursor-pointer items-center justify-center gap-1.5 px-2 text-[13px] font-semibold tabular-nums">
          <CalendarDays size={14} className="text-muted" />
          {monthLabel(month)}
          <input type="month" aria-label="Chọn tháng" className="absolute inset-0 cursor-pointer opacity-0" value={month} onChange={(e) => e.target.value && onChange(e.target.value)} />
        </label>
        <Button variant="ghost" size="icon-sm" aria-label="Tháng sau" onClick={() => onChange(shiftMonth(month, 1))}>
          <ChevronRight size={16} />
        </Button>
      </div>
      {month !== monthOf(today()) && (
        <Button size="sm" variant="ghost" onClick={() => onChange(monthOf(today()))}>
          Về tháng này
        </Button>
      )}
    </>
  );
}
