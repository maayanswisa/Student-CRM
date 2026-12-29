"use client";

import { isBillable, isUnpaid } from "@/lib/billing";
import { useState } from "react";
import { ChevronDown, X } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AllLessonsTable, type LessonRow } from "./all-lessons-table";
import { addDays, startOfMonth } from "@/lib/dates";
import { useEntityLabel } from "@/components/providers/entity-label-provider";
import { useReceipts } from "@/components/providers/receipts-provider";
import { useSessionLabel } from "@/components/providers/session-label-provider";
import type { Receipt } from "@/types/database";

type StatusFilter = "all" | "unpaid" | "paid" | "no_receipt" | "receipt" | "scheduled" | "cancelled";

const STATUS_FILTERS: Record<StatusFilter, { label: string; test: (l: LessonRow) => boolean }> = {
  all: { label: "כל הסטטוסים", test: () => true },
  unpaid: { label: "לא שולם", test: (l) => isUnpaid(l) },
  paid: { label: "שולם", test: (l) => l.is_paid },
  no_receipt: {
    label: "שולם, בלי קבלה",
    test: (l) => isBillable(l) && l.is_paid && !l.receipt_id,
  },
  receipt: { label: "יצאה קבלה", test: (l) => !!l.receipt_id },
  scheduled: { label: "מתוכנן", test: (l) => l.status === "scheduled" },
  cancelled: { label: "בוטל", test: (l) => l.status.startsWith("cancelled") },
};

// YYYY-MM-DD in the viewer's timezone, as date inputs use.
function dayKey(date: Date) {
  return date.toLocaleDateString("en-CA");
}

export function LessonsBoard({
  upcoming,
  history,
  students,
  receipts,
}: {
  upcoming: LessonRow[];
  history: LessonRow[];
  students: { id: string; student_name: string }[];
  receipts: Receipt[];
}) {
  const sessionLabel = useSessionLabel();
  const { connected } = useReceipts();
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");

  const filtering = studentIds.length > 0 || !!from || !!to || status !== "all";
  const matches = (l: LessonRow) => {
    if (studentIds.length > 0 && !studentIds.includes(l.student.id)) return false;
    if (from || to) {
      const day = dayKey(new Date(l.date_time));
      if ((from && day < from) || (to && day > to)) return false;
    }
    return STATUS_FILTERS[status].test(l);
  };
  const filteredUpcoming = upcoming.filter(matches);
  const filteredHistory = history.filter(matches);
  const count = filteredUpcoming.length + filteredHistory.length;

  function setRange(start: Date, end: Date) {
    setFrom(dayKey(start));
    setTo(dayKey(end));
  }

  const now = () => new Date();
  const presets: { label: string; apply: () => void }[] = [
    { label: "שבועיים אחרונים", apply: () => setRange(addDays(now(), -13), now()) },
    { label: "החודש", apply: () => setRange(startOfMonth(now()), now()) },
    {
      label: "חודש קודם",
      apply: () => {
        const end = addDays(startOfMonth(now()), -1);
        setRange(startOfMonth(end), end);
      },
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-lg border p-3">
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <StudentPicker students={students} selected={studentIds} onChange={setStudentIds} />
          <Select value={status} onValueChange={(v) => setStatus((v as StatusFilter) ?? "all")}>
            <SelectTrigger className="w-full sm:w-44" aria-label="סינון לפי סטטוס">
              <SelectValue>{(v: StatusFilter) => STATUS_FILTERS[v].label}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(STATUS_FILTERS) as StatusFilter[])
                .filter((key) => connected || (key !== "no_receipt" && key !== "receipt"))
                .map((key) => (
                  <SelectItem key={key} value={key}>
                    {STATUS_FILTERS[key].label}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          {(
            [
              ["מתאריך", from, setFrom],
              ["עד תאריך", to, setTo],
            ] as const
          ).map(([label, value, set]) => (
            <label key={label} className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
              {label}
              <Input
                type="date"
                className="text-foreground sm:w-40"
                value={value}
                onChange={(e) => set(e.target.value)}
              />
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {presets.map((preset) => (
            <Button key={preset.label} variant="outline" size="sm" onClick={preset.apply}>
              {preset.label}
            </Button>
          ))}
          {filtering && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setStudentIds([]);
                setFrom("");
                setTo("");
                setStatus("all");
              }}
            >
              <X className="size-4" />
              ניקוי הסינון
            </Button>
          )}
        </div>
      </div>

      <AllLessonsTable
        title={`${sessionLabel.plural} מתוכננים`}
        lessons={filteredUpcoming}
        receipts={receipts}
      />
      <AllLessonsTable title="היסטוריה" lessons={filteredHistory} receipts={receipts} />

      {count === 0 && (
        <p className="text-sm text-muted-foreground">
          {filtering
            ? `אין ${sessionLabel.plural} שמתאימים לסינון`
            : `אין עדיין ${sessionLabel.plural} במערכת`}
        </p>
      )}
    </div>
  );
}

function StudentPicker({
  students,
  selected,
  onChange,
}: {
  students: { id: string; student_name: string }[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const entityLabel = useEntityLabel();
  const [search, setSearch] = useState("");
  const names = students.filter((s) => selected.includes(s.id)).map((s) => s.student_name);
  const visible = students.filter((s) =>
    s.student_name.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <Popover onOpenChange={(open) => !open && setSearch("")}>
      <PopoverTrigger
        render={
          <Button variant="outline" className="min-w-0 justify-between font-normal sm:w-56">
            <span className="truncate">
              {names.length > 0 ? names.join(", ") : `כל ${entityLabel.pluralDefinite}`}
            </span>
            <ChevronDown className="size-4 text-muted-foreground" />
          </Button>
        }
      />
      <PopoverContent align="start">
        <Input
          placeholder="חיפוש לפי שם"
          aria-label="חיפוש לפי שם"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="flex max-h-64 flex-col overflow-y-auto">
          {visible.map((s) => (
            <label
              key={s.id}
              className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 hover:bg-muted"
            >
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-primary"
                checked={selected.includes(s.id)}
                onChange={(e) =>
                  onChange(
                    e.target.checked ? [...selected, s.id] : selected.filter((id) => id !== s.id)
                  )
                }
              />
              {s.student_name}
            </label>
          ))}
          {visible.length === 0 && <p className="p-2 text-muted-foreground">לא נמצא</p>}
        </div>
        {selected.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => onChange([])}>
            ניקוי הבחירה
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
