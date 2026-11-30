import { useState } from "react";
import { format } from "date-fns";
import { CalendarDays } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const SLOTS = ["08:30", "09:00", "12:00", "13:15", "17:30", "18:45"];

// Value is a local "yyyy-MM-ddTHH:mm" string, same as a datetime-local input.
export function DateTimePicker({ value, onChange, testId, inline = false }) {
  const [open, setOpen] = useState(false);
  const date = new Date(value);
  const [day, time] = value.split("T");
  const setDay = (d) => d && onChange(`${format(d, "yyyy-MM-dd")}T${time}`);
  const setTime = (t) => t && onChange(`${day}T${t}`);

  const panel = (
    <div className="space-y-3">
      <Calendar mode="single" selected={date} onSelect={setDay} disabled={{ before: new Date(new Date().setHours(0, 0, 0, 0)) }} weekStartsOn={1} />
      <div className="flex items-center gap-2 border-t border-[#F0EAE3] px-3 pb-1 pt-3">
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="field w-28 py-1 font-mono text-xs" data-testid={`${testId}-time`} />
        <div className="flex flex-wrap gap-1">
          {SLOTS.map((s) => <button key={s} type="button" className="chip px-2 py-0.5 font-mono" data-active={time === s} onClick={() => setTime(s)}>{s}</button>)}
        </div>
      </div>
      {date < new Date() && <p className="px-3 pb-1 text-[11px] text-[#B4412F]" data-testid={`${testId}-past-warning`}>This time has already passed — pick a later time.</p>}
    </div>
  );
  if (inline) return panel;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={cn("field flex w-60 items-center gap-2 text-left")} data-testid={testId}>
          <CalendarDays className="h-3.5 w-3.5 text-[#7A2430]" />
          <span className="font-mono text-xs">{format(date, "EEE, MMM d · HH:mm")}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto border-[#EBE3DA] bg-[#FFFDFB] p-2">{panel}</PopoverContent>
    </Popover>
  );
}
