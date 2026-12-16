"use client";

import { Label } from "@/components/ui/label";
import Link from "next/link";
import { useMemo, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, CalendarRange, Check, ChevronDown, ChevronRight, CircleAlert, Eye, Info, Pencil, Plus, Send, Trash2, Undo2, X } from "lucide-react";
import { toast } from "sonner";

import { saveExamRun, changeExamRun } from "@/app/data-tes/daftar/[id]/actions";
import { QuestionBankNotice } from "@/app/data-tes/daftar/question-bank-notice";
import { useQuestionBank } from "@/app/data-tes/daftar/use-question-bank";
import { QuestionPreview } from "@/app/data-tes/daftar/exam-test-manager";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PendingLink } from "@/components/pending-link";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { ExamRun, ExamRunKind, SessionPlanPage, SessionStudent } from "@/lib/exam-session-types";
import type { ExamTest, ExamTimeZone } from "@/lib/exam-test-types";
import { checkExamDateAgainstPeriod, EXAM_TEST_MAX_DURATION, validateExamStart } from "@/lib/exam-test-validation.mjs";
import { matchesMultiKeyword } from "@/lib/topic-validation.mjs";
import { FormSelect } from "@/components/form-select";
import { FormCheckbox } from "@/components/form-checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

const selectClass="h-10 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50";
const PAGE_SIZE=20;
const RUN_KINDS: ExamRunKind[] = ["regular", "makeup", "remedial"];
const kindLabel:Record<ExamRunKind,string>={regular:"Reguler",makeup:"Susulan",remedial:"Remidi"};
const kindHint:Record<ExamRunKind,string>={
  regular:"Mengikuti kelompok sesi periode.",
  makeup:"Untuk peserta yang belum mengikuti reguler.",
  remedial:"Dapat memakai durasi dan soal khusus.",
};
const kindColors: Record<ExamRunKind, {
  section: string;
  header: string;
  dot: string;
  badge: string;
  thead: string;
  divider: string;
}> = {
  regular: {
    section: "border-emerald-300 bg-emerald-50/45 dark:border-emerald-800 dark:bg-emerald-950/25",
    header: "border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/75 dark:text-emerald-100",
    dot: "bg-emerald-600 dark:bg-emerald-400",
    badge: "border-emerald-300 bg-emerald-100 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-900/70 dark:text-emerald-100",
    thead: "border-emerald-200 bg-emerald-100/60 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200",
    divider: "divide-emerald-200/70 dark:divide-emerald-800/60",
  },
  makeup: {
    section: "border-blue-300 bg-blue-50/45 dark:border-blue-800 dark:bg-blue-950/25",
    header: "border-blue-200 bg-blue-50 text-blue-950 dark:border-blue-800 dark:bg-blue-950/75 dark:text-blue-100",
    dot: "bg-blue-600 dark:bg-blue-400",
    badge: "border-blue-300 bg-blue-100 text-blue-900 dark:border-blue-700 dark:bg-blue-900/70 dark:text-blue-100",
    thead: "border-blue-200 bg-blue-100/60 text-blue-900 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200",
    divider: "divide-blue-200/70 dark:divide-blue-800/60",
  },
  remedial: {
    section: "border-amber-300 bg-amber-50/45 dark:border-amber-800 dark:bg-amber-950/25",
    header: "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/75 dark:text-amber-100",
    dot: "bg-amber-600 dark:bg-amber-400",
    badge: "border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-700 dark:bg-amber-900/70 dark:text-amber-100",
    thead: "border-amber-200 bg-amber-100/60 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
    divider: "divide-amber-200/70 dark:divide-amber-800/60",
  },
};
const local=(v:string)=>`${v.slice(8,10)}/${v.slice(5,7)}/${v.slice(0,4)} ${v.slice(11,16)}`;
type Notice={message:string;reload?:boolean}|null;
function ErrorNotice({error,onReload}:{error:NonNullable<Notice>;onReload:()=>void}) { return <Alert variant="destructive" role="alert"><CircleAlert className="size-4" /><AlertDescription>{error.message}{error.reload && <Button type="button" size="sm" variant="outline" className="mt-3 block" onClick={onReload}>Muat ulang</Button>}</AlertDescription></Alert>; }

function RunEditor({
  test,
  plan,
  run,
  initialKind = "regular",
  lockKind = false,
  defaultTimeZone = "WIB",
  onClose,
}:{
  test:ExamTest;
  plan:SessionPlanPage;
  run:ExamRun|null;
  initialKind?:ExamRunKind;
  lockKind?:boolean;
  defaultTimeZone?:ExamTimeZone;
  onClose:()=>void;
}) {
  const router=useRouter(); const [pending,startSaving]=useTransition(); const [error,setError]=useState<Notice>(null);
  const isKindLocked = Boolean(run) || lockKind;
  const [kind,setKind]=useState<ExamRunKind>(run?.kind ?? initialKind);
  const [label,setLabel]=useState(run?.label ?? ((run?.kind ?? initialKind)==="regular" ? "Sesi 1" : kindLabel[run?.kind ?? initialKind]));
  const [sessionNumber,setSessionNumber]=useState<number | null>(run?.sessionNumber ?? plan.groups[0]?.sessionNumber ?? null);
  const [startLocal,setStartLocal]=useState(run?.startLocal ?? test.startLocal);
  const zone: ExamTimeZone = defaultTimeZone;
  const [duration,setDuration]=useState(String(run?.durationMinutes ?? test.durationMinutes));
  const [mode,setMode]=useState<"inherit"|"custom">(run?.questionMode ?? "inherit");
  const [selected,setSelected]=useState<Set<string>>(()=>new Set(run?.participantIds ?? []));
  const [chosenQuestions,setChosenQuestions]=useState<string[]>(run?.customQuestionIds ?? []);
   const [query,setQuery]=useState(""); const [collapsedClasses,setCollapsedClasses]=useState<Set<string>>(()=>new Set());
  const [questionQuery,setQuestionQuery]=useState(""); const [questionPage,setQuestionPage]=useState(0); const [previewQuestion,setPreviewQuestion]=useState<string|null>(null);
  // Bank hanya dimuat saat pelaksanaan remidi memilih soal lain.
  const bank=useQuestionBank(kind==="remedial" && mode==="custom");
  const questions=bank.questions;
  const byQuestion=useMemo(()=>new Map(questions.map((q)=>[q.id,q])),[questions]);
  const eligible=(row:SessionStudent)=>row.active && (kind!=="regular" || (sessionNumber!==null && row.sessionNumber===sessionNumber));
  const classMap=new Map<string,string>(); for (const row of plan.students) if (eligible(row)) classMap.set(row.classId,row.classLabel);
  const classes=[...classMap].map(([id,name])=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name));
  const classButtons=classes.map((c)=>({id:c.id,name:c.name,rows:plan.students.filter((row)=>row.classId===c.id && eligible(row))}));
  const filtered=plan.students.filter((row)=>(eligible(row)||selected.has(row.studentId)) && matchesMultiKeyword(query, [row.studentName, row.nisn, row.classLabel]));
  const classGroupMap=new Map<string,{id:string;label:string;rows:SessionStudent[]}>();
  for(const row of filtered){const group=classGroupMap.get(row.classId)??{id:row.classId,label:row.classLabel,rows:[]};group.rows.push(row);classGroupMap.set(row.classId,group);}
  const groups=[...classGroupMap.values()].sort((a,b)=>a.label.localeCompare(b.label,"id"));
  const selectedRows=plan.students.filter((row)=>selected.has(row.studentId));
  const invalidSelection=selectedRows.length!==selected.size || selectedRows.some((row)=>!eligible(row));
  const matchedQuestions=questions.filter((q)=>matchesMultiKeyword(questionQuery, [q.id, q.topicName, ...(q.topicTags ?? []), q.prompt, ...q.options.map((o)=>o.text)]));
  const questionPages=Math.max(1,Math.ceil(matchedQuestions.length/PAGE_SIZE)), qPage=Math.min(questionPage,questionPages-1), visibleQuestions=matchedQuestions.slice(qPage*PAGE_SIZE,(qPage+1)*PAGE_SIZE);
  const selectedQuestionSet=new Set(chosenQuestions); const selectedGroup=plan.groups.find((g)=>g.sessionNumber===sessionNumber);
  const groupSize=plan.students.filter((row)=>row.sessionNumber===sessionNumber).length;

  const effectiveMinutes = kind === "remedial" ? (/^[1-9]\d{0,4}$/.test(duration) ? Number(duration) : 0) : test.durationMinutes;
  const startCheck = validateExamStart(startLocal, zone);
  const calculatedEndLocal = startCheck.ok && effectiveMinutes > 0 && effectiveMinutes <= EXAM_TEST_MAX_DURATION
    ? new Date(Date.parse(`${startLocal}:00Z`) + effectiveMinutes * 60_000).toISOString().slice(0, 16)
    : null;
  const periodDateWarning = startLocal ? checkExamDateAgainstPeriod(startLocal, calculatedEndLocal, test.periodStartDate, test.periodEndDate) : null;

  function close(){if(!pending) onClose();}
  function changeKind(next:ExamRunKind){ setKind(next);setLabel(next==="regular" ? `Sesi ${plan.groups[0]?.sessionNumber ?? 1}` : kindLabel[next]);setSelected(new Set());setMode("inherit");setChosenQuestions([]);setError(null); }
  function changeGroup(value:string){const n=value ? Number(value) : null;setSessionNumber(n);if(!run)setLabel(`Sesi ${n ?? 1}`);setError(null);}
  function selectStudent(id:string,checked:boolean){const next=new Set(selected);if(checked)next.add(id);else next.delete(id);setSelected(next);setError(null);}
  function clearAll(){setSelected(new Set());setError(null);}
  function toggleClass(rows:SessionStudent[],checked:boolean){const next=new Set(selected);for(const row of rows){if(!checked)next.delete(row.studentId);else if(eligible(row))next.add(row.studentId);}setSelected(next);setError(null);}
  function toggleCollapsed(id:string){setCollapsedClasses((current)=>{const next=new Set(current);if(next.has(id))next.delete(id);else next.add(id);return next;});}
  function addAll(){const next=new Set(selected);for(const row of plan.students)if(eligible(row))next.add(row.studentId);setSelected(next);setError(null);}
  function toggleQuestion(id:string){setChosenQuestions((current)=>current.includes(id)?current.filter((v)=>v!==id):[...current,id]);setError(null);}
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(invalidSelection){setError({message:"Ada peserta yang tidak aktif atau tidak berada di kelompok sesi yang dipilih. Hapus dari pilihan atau perbaiki pembagiannya.",reload:true});return;}
    if(kind==="regular" && !selectedGroup){setError({message:"Pilih kelompok sesi yang sudah disimpan."});return;}
    if(mode==="custom" && chosenQuestions.length>test.questionIds.length){setError({message:"Jumlah soal remidi tidak boleh melebihi soal reguler."});return;}
    const selectedQuestionRows=chosenQuestions.map((id)=>byQuestion.get(id));
    if(selectedQuestionRows.some((q)=>!q)){setError({message:"Ada soal yang tidak ditemukan. Muat ulang halaman.",reload:true});return;}
    const payload={testId:test.id,testRevision:test.revision,planRevision:plan.revision,runId:run?.id ?? null,runRevision:run?.revision ?? null,kind,label,
      sessionNumber:kind==="regular" ? sessionNumber : null,startLocal,timeZone:zone,
      durationMinutes:kind==="remedial" ? Number(duration) : test.durationMinutes,questionMode:kind==="remedial" ? mode : "inherit",
      participants:selectedRows.map((r)=>({studentId:r.studentId,placementId:r.placementId})),
      questions:kind==="remedial" && mode==="custom" ? selectedQuestionRows.map((q)=>({id:q!.id,revision:q!.revision})) : []};
    const form=new FormData();form.set("data",JSON.stringify(payload));setError(null);
    startSaving(async()=>{try{const result=await saveExamRun(form);if(!result.ok){setError({message:result.error,reload:result.reload});return;}onClose();toast.success(result.message);router.refresh();}catch{setError({message:"Hasil penyimpanan belum dapat dipastikan. Muat ulang sebelum mencoba lagi.",reload:true});}});
  }
  return <Dialog open onOpenChange={(open)=>{if(!open)close();}}><DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl sm:max-w-4xl" showCloseButton={!pending} onEscapeKeyDown={(e)=>{if(pending)e.preventDefault();}} onInteractOutside={(e)=>{if(pending)e.preventDefault();}}>
    <DialogHeader><DialogTitle>{run ? "Ubah draf pelaksanaan" : "Tambah pelaksanaan"}</DialogTitle><DialogDescription>Rancangan {test.name} · {test.periodName}. Draf tidak terlihat peserta sampai dirilis.</DialogDescription></DialogHeader>
    <form onSubmit={submit} className="space-y-5 pt-1">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="run-kind" className="text-xs font-semibold">Jenis pelaksanaan</Label>
          <FormSelect id="run-kind" value={kind} disabled={pending||isKindLocked} onChange={(e)=>changeKind(e.target.value as ExamRunKind)} className={selectClass}>
            <option value="regular">Reguler</option>
            <option value="makeup">Susulan</option>
            <option value="remedial">Remidi</option>
          </FormSelect>
          {lockKind && !run && (
            <p className="text-[11px] text-muted-foreground">Jenis pelaksanaan terkunci mengikuti kategori {kindLabel[kind]} yang dipilih.</p>
          )}
        </div>
        <div className="space-y-1.5"><Label htmlFor="run-label" className="text-xs font-semibold">Nama pelaksanaan</Label><Input id="run-label" value={label} maxLength={200} required disabled={pending} onChange={(e)=>setLabel(e.target.value)} placeholder="Contoh: Sesi 1" className="h-10" /></div>
        {kind==="regular" && <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="run-session" className="text-xs font-semibold">Kelompok sesi periode</Label><FormSelect id="run-session" value={String(sessionNumber ?? "")} disabled={pending} onChange={(e)=>changeGroup(e.target.value)} className={selectClass}><option value="">Pilih kelompok sesi</option>{plan.groups.map((g)=><option key={g.sessionNumber} value={g.sessionNumber}>Sesi {g.sessionNumber} · kapasitas {g.capacity}</option>)}</FormSelect>{!plan.groups.length && <p className="text-xs text-destructive">Belum ada kelompok. Tutup dialog dan <Link href={`/data-tes/daftar/sesi?periode=${test.periodId}`} className="font-semibold underline">atur kelompok sesi</Link> terlebih dahulu.</p>}</div>}
        <div className="space-y-1.5"><Label htmlFor="run-start" className="text-xs font-semibold">Tanggal dan waktu mulai</Label><Input id="run-start" type="datetime-local" min="2000-01-01T00:00" max="2100-12-31T23:59" step={60} value={startLocal} required disabled={pending} onChange={(e)=>setStartLocal(e.target.value)} className="h-10" /></div>
        <div className="space-y-1.5"><span className="block text-xs font-semibold">Zona waktu</span><div className="flex h-10 items-center rounded-xl border border-input bg-muted/40 px-3 text-sm font-medium text-muted-foreground">{zone} · mengikuti Pengaturan Aplikasi</div></div>
        <div className="space-y-1.5"><Label htmlFor="run-duration" className="text-xs font-semibold">Durasi (menit)</Label><Input id="run-duration" type="number" min={1} max={10080} step={1} value={kind==="remedial" ? duration : String(test.durationMinutes)} disabled={pending||kind!=="remedial"} onChange={(e)=>setDuration(e.target.value)} className="h-10" /><p className="text-xs text-muted-foreground">{kind==="remedial" ? "Remidi boleh memakai durasi berbeda." : "Reguler dan susulan mengikuti durasi rancangan tes."}</p></div>
      </div>
      {periodDateWarning && (
        <Alert role="status" className="rounded-xl border-amber-300 bg-amber-50/80 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          <AlertTriangle className="size-4 text-amber-700 dark:text-amber-300" />
          <AlertTitle className="text-xs font-bold">Tanggal di luar rentang periode (peringatan)</AlertTitle>
          <AlertDescription className="text-xs leading-5">{periodDateWarning}</AlertDescription>
        </Alert>
      )}
      <fieldset disabled={pending} className="space-y-3 rounded-xl border p-4"><legend className="px-1 text-sm font-bold">Peserta pelaksanaan</legend><p className="text-xs leading-5 text-muted-foreground">{kind==="regular" ? "Hanya siswa dalam kelompok sesi periode ini yang dapat dipilih. Lalu hilangkan centang untuk pengecualian." : "Lalu hilangkan centang untuk pengecualian. Susulan dan remidi tidak otomatis mengubah sesi reguler."}</p>
        <div className="space-y-2">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="space-y-0.5">
              <p className="text-sm font-bold">Pilih per kelas</p>
              <p className="text-xs text-muted-foreground">Klik kelas untuk memilih semua siswanya. Klik lagi untuk melepas.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" disabled={kind==="regular" && !selectedGroup} onClick={addAll}>Pilih semua yang tersedia</Button>
              <Button type="button" variant="ghost" size="sm" disabled={!selected.size} onClick={clearAll}><X aria-hidden="true" className="size-3.5" />Batal pilih semua</Button>
            </div>
          </div>
          {!classButtons.length ? <p className="text-xs text-muted-foreground">Tidak ada kelas yang tersedia untuk pilihan ini.</p> : <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{classButtons.map((c)=>{const full=c.rows.length>0&&c.rows.every((row)=>selected.has(row.studentId));const picked=c.rows.filter((row)=>selected.has(row.studentId)).length;return <Button key={c.id} type="button" variant={full?"default":"outline"} aria-pressed={full} onClick={()=>toggleClass(c.rows,!full)} className={`h-auto w-full justify-between whitespace-normal px-3 py-2.5 text-left ${full?"":"border-dashed text-foreground"}`}><span className="flex min-w-0 items-center gap-2 font-semibold">{full?<Check aria-hidden="true" className="size-4 shrink-0"/>:<Plus aria-hidden="true" className="size-4 shrink-0 text-muted-foreground"/>}<span className="truncate">{c.name}</span></span><span className={`shrink-0 text-xs ${full?"opacity-90":"text-muted-foreground"}`}>{picked}/{c.rows.length} dipilih</span></Button>;})}</div>}
        </div>
        <div className="flex flex-wrap items-end justify-between gap-2"><div className="w-full max-w-sm space-y-1"><Label htmlFor="run-student-search" className="block text-xs font-semibold">Cari peserta</Label><Input id="run-student-search" value={query} onChange={(e)=>setQuery(e.target.value)} placeholder="Nama, NISN, atau kelas" className="h-10" /></div><Badge variant="secondary">{selected.size} dipilih{kind==="regular" && selectedGroup ? ` / ${selectedGroup.capacity} tempat` : ""}</Badge></div>
        {kind==="regular" && selectedGroup && <p className="text-xs leading-5 text-muted-foreground">Kelompok ini berisi {groupSize} siswa. {Math.max(0,groupSize-selectedRows.filter((row)=>row.sessionNumber===sessionNumber).length)} siswa kelompok belum dipilih dan tidak akan menerima jadwal pelaksanaan ini.</p>}
        {invalidSelection && <p role="alert" className="text-xs text-destructive">Ada peserta yang tidak aktif atau sudah berpindah kelompok. Perbaiki pilihan sebelum menyimpan.</p>}
        {!groups.length ? <p className="rounded-xl bg-muted/50 p-3 text-xs">Tidak ada siswa yang tersedia untuk pilihan ini.</p> : <ul aria-label="Pilih peserta pelaksanaan" className="space-y-2">{groups.map((group)=>{const eligibleRows=group.rows.filter(eligible);const selectedInClass=group.rows.filter((row)=>selected.has(row.studentId)).length;const allChecked=eligibleRows.length>0&&eligibleRows.every((row)=>selected.has(row.studentId));const someChecked=!allChecked&&eligibleRows.some((row)=>selected.has(row.studentId));const open=!collapsedClasses.has(group.id);return <li key={group.id} className="rounded-xl border"><div className="flex flex-wrap items-center justify-between gap-2 rounded-t-xl bg-muted/40 p-3"><div className="flex min-w-0 items-center gap-1.5"><Button type="button" variant="ghost" size="icon-sm" aria-expanded={open} aria-label={`${open?"Tutup":"Buka"} daftar siswa kelas ${group.label}`} onClick={()=>toggleCollapsed(group.id)}>{open?<ChevronDown className="size-4" />:<ChevronRight className="size-4" />}</Button><Label className="flex min-w-0 items-center gap-2 text-sm font-bold"><FormCheckbox aria-label={`Pilih semua siswa kelas ${group.label}`} checked={allChecked ? true : someChecked ? "indeterminate" : false} disabled={!eligibleRows.length} onChange={(e)=>toggleClass(group.rows,e.target.checked)} className="size-4 shrink-0 accent-primary" /><span className="break-words">Kelas {group.label}</span></Label></div><span className="text-xs text-muted-foreground">{selectedInClass} dari {group.rows.length} siswa dipilih</span></div>{open && <ul aria-label={`Siswa kelas ${group.label}`} className="divide-y">{group.rows.map((row)=><li key={row.studentId} className="p-3"><Label className="flex items-start gap-2"><FormCheckbox aria-label={`Peserta ${row.studentName} ${row.nisn}`} checked={selected.has(row.studentId)} disabled={!eligible(row)&&!selected.has(row.studentId)} onChange={(e)=>selectStudent(row.studentId,e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-primary" /><span className="min-w-0 break-words text-xs leading-5"><strong>{row.studentName}</strong> · {row.nisn} · {row.classLabel}{row.sessionNumber!==null && <> · Sesi {row.sessionNumber}</>}{!eligible(row) && <span className="text-destructive"> · tidak lagi sesuai</span>}</span></Label></li>)}</ul>}</li>;})}</ul>}
      </fieldset>
      <fieldset disabled={pending} className="space-y-3 rounded-xl border p-4"><legend className="px-1 text-sm font-bold">Soal dan aturan</legend><p className="text-xs leading-5 text-muted-foreground">Reguler dan susulan memakai {test.questionIds.length} soal serta pengaturan acak dari rancangan tes. Rancangan mengikuti bank terkini; snapshot disimpan saat peserta mulai.</p>
        {kind==="remedial" && <RadioGroup asChild value={mode} onValueChange={(next)=>setMode(next==="custom"?"custom":"inherit")}><div className="space-y-2"><Label className="flex items-center gap-2 text-sm"><RadioGroupItem value="inherit" /> Gunakan soal reguler</Label><Label className="flex items-center gap-2 text-sm"><RadioGroupItem value="custom" /> Pilih soal lain dari bank</Label></div></RadioGroup>}
        {kind==="remedial" && mode==="custom" && <div className="space-y-3"><p className="text-xs text-muted-foreground">Pilih maksimal {test.questionIds.length} soal. Draf boleh kosong, tetapi tidak dapat dirilis sebelum diisi.</p><Label htmlFor="run-question-search" className="block text-xs font-semibold">Cari soal</Label><Input id="run-question-search" value={questionQuery} onChange={(e)=>{setQuestionQuery(e.target.value);setQuestionPage(0);setPreviewQuestion(null);}} placeholder="Cari nama, tag, isi, pilihan, atau ID (multi kata)" className="h-10" /><p className="text-xs">{chosenQuestions.length} soal dipilih</p>
          {bank.status!=="ready" ? <QuestionBankNotice status={bank.status} error={bank.error} onRetry={bank.retry} /> : <><ul aria-label="Pilih soal remidi" className="divide-y rounded-xl border">{visibleQuestions.map((q, idx)=><li key={q.id} className="min-w-0 p-3"><div className="flex items-start gap-2"><Label className="flex min-w-0 flex-1 items-start gap-2"><FormCheckbox aria-label={`Pilih soal remidi ${q.id}`} checked={selectedQuestionSet.has(q.id)} onChange={()=>toggleQuestion(q.id)} className="mt-0.5 size-4 shrink-0 accent-primary" /><span className="min-w-0 break-words text-xs leading-5"><strong>{qPage * PAGE_SIZE + idx + 1}. {q.topicName}</strong>{(q.topicTags ?? []).length>0 && <span className="ml-1.5 inline-flex flex-wrap gap-1 align-middle">{(q.topicTags ?? []).map((tag)=><Badge key={tag} variant="outline" className="px-1.5 py-0 text-[10px] font-medium">{tag}</Badge>)}</span>}<span className="block text-muted-foreground">{q.prompt.slice(0,150) || (q.hasPromptImage ? "[Gambar soal]" : "[Isi soal]")}</span></span></Label><Button type="button" size="sm" variant="ghost" aria-label={`Lihat soal remidi ${q.id}`} onClick={()=>setPreviewQuestion(previewQuestion===q.id?null:q.id)}><Eye className="size-4" /> Lihat</Button></div>{previewQuestion===q.id && <QuestionPreview question={q} />}</li>)}</ul>
          {questionPages>1 && <div className="flex items-center justify-between gap-2 text-xs"><span>Soal: halaman {qPage+1} dari {questionPages}</span><div className="flex gap-2"><Button type="button" size="sm" variant="outline" disabled={qPage===0} onClick={()=>setQuestionPage(qPage-1)}>Sebelumnya</Button><Button type="button" size="sm" variant="outline" disabled={qPage+1>=questionPages} onClick={()=>setQuestionPage(qPage+1)}>Berikutnya</Button></div></div>}</>}
        </div>}
      </fieldset>
      {error && <ErrorNotice error={error} onReload={()=>{close();router.refresh();}} />}
      <DialogFooter><p className="mr-auto self-center text-[11px] text-muted-foreground">{kindLabel[kind]} · {test.name}{test.tags?.length ? ` · [${test.tags.join(", ")}]` : ""}</p><Button type="button" variant="outline" disabled={pending} onClick={close}>Batal</Button><Button type="submit" disabled={pending || (kind==="remedial" && mode==="custom" && bank.status!=="ready")}>{pending ? <><Spinner aria-hidden="true" /> Menyimpan...</> : "Simpan draf"}</Button></DialogFooter>
    </form>
  </DialogContent></Dialog>;
}

function RunActionDialog({test,run,students,planRevision,operation,onClose}:{test:ExamTest;run:ExamRun;students:SessionStudent[];planRevision:string|null;operation:"publish"|"unpublish"|"delete";onClose:()=>void}) {
  const router=useRouter(); const [pending,startTransition]=useTransition(); const [error,setError]=useState<Notice>(null);
  const names=new Map(students.map((s)=>[s.studentId,s]));
  const selectedIds=new Set(run.participantIds);
  const omitted=run.kind==="regular" ? students.filter((s)=>s.sessionNumber===run.sessionNumber && !selectedIds.has(s.studentId)).length : 0;
  const title=operation==="publish" ? "Rilis jadwal pelaksanaan?" : operation==="unpublish" ? "Tarik rilis jadwal?" : "Hapus draf pelaksanaan?";
  function perform(){const form=new FormData();form.set("data",JSON.stringify({testId:test.id,testRevision:test.revision,planRevision,runId:run.id,runRevision:run.revision,operation}));setError(null);startTransition(async()=>{try{const result=await changeExamRun(form);if(!result.ok){setError({message:result.error,reload:result.reload});return;}onClose();toast.success(result.message);if(result.warning)toast.warning(result.warning);router.refresh();}catch{setError({message:"Hasil tindakan belum dapat dipastikan. Muat ulang sebelum mencoba lagi.",reload:true});}});}
  return <Dialog open onOpenChange={(open)=>{if(!open&&!pending)onClose();}}><DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl sm:max-w-lg" showCloseButton={!pending} onEscapeKeyDown={(e)=>{if(pending)e.preventDefault();}} onInteractOutside={(e)=>{if(pending)e.preventDefault();}}><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription><strong className="text-foreground">{test.name} · {run.label}</strong> · {local(run.startLocal)} {run.timeZone} · {run.participantIds.length} peserta.</DialogDescription></DialogHeader>
    <p className="text-xs leading-5 text-muted-foreground">{operation==="publish" ? "Jadwal hanya tampil kepada peserta dalam daftar ini. Server memeriksa kelas aktif, soal, dan kelompok sebelum merilis. Jika jadwal peserta bertabrakan, rilis tetap berjalan dan peringatannya ditampilkan; akun login tetap perlu disiapkan." : operation==="unpublish" ? "Jadwal tidak lagi tampil kepada peserta pada permintaan berikutnya. Peserta yang sudah mulai tetap menyelesaikan pengerjaannya dan riwayat tetap tersimpan." : "Draf dan daftar peserta pelaksanaan ini dihapus, bukan soal bank atau rancangan tes."}</p>
    {operation==="publish" && run.kind==="regular" && <p className="rounded-xl border bg-muted/40 p-3 text-xs leading-5">{omitted ? `${omitted} siswa lain dalam kelompok sesi ini tidak dipilih dan tidak akan menerima jadwal ini. Periksa apakah pengecualian tersebut disengaja.` : "Semua siswa dalam kelompok sesi ini tercantum pada daftar pelaksanaan."}</p>}
    {operation==="publish" && <ul aria-label="Peserta yang akan menerima jadwal" className="max-h-48 divide-y overflow-y-auto rounded-xl border">{run.participantIds.map((id)=><li key={id} className="break-words p-2 text-xs">{names.get(id)?.studentName ?? `Siswa #${id}`} · {names.get(id)?.nisn ?? "—"}</li>)}</ul>}
    {error && <ErrorNotice error={error} onReload={()=>{onClose();router.refresh();}} />}
    <DialogFooter><Button type="button" variant="outline" disabled={pending} onClick={onClose}>Batal</Button><Button type="button" variant={operation==="delete" ? "destructive" : "default"} disabled={pending} onClick={perform}>{pending ? <><Spinner aria-hidden="true" /> Memproses...</> : operation==="publish" ? "Ya, rilis jadwal" : operation==="unpublish" ? "Ya, tarik rilis" : "Ya, hapus draf"}</Button></DialogFooter>
  </DialogContent></Dialog>;
}

function RunStatusBadge({ published }: { published: boolean }) {
  return <Badge variant="outline" data-status={published ? "published" : "draft"} className={published
    ? "border-emerald-400 bg-emerald-100 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-200"
    : "border-amber-400 bg-amber-100 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200"}>
    <span aria-hidden="true" className="relative inline-flex size-1.5 shrink-0">
      {!published && <span className="absolute inline-flex size-full rounded-full bg-amber-500 opacity-60 motion-safe:animate-ping motion-safe:[animation-iteration-count:3]" />}
      <span className={`relative inline-flex size-1.5 rounded-full ${published ? "bg-emerald-600 dark:bg-emerald-400" : "bg-amber-600 dark:bg-amber-400"}`} />
    </span>
    {published ? "Dirilis" : "Draf"}
  </Badge>;
}

export function ExamRunManager({
  test,
  plan,
  runs,
  initialRunId,
  defaultTimeZone = "WIB",
}:{
  test:ExamTest;
  plan:SessionPlanPage;
  runs:ExamRun[];
  initialRunId:string|null;
  defaultTimeZone?:ExamTimeZone;
}) {
  // Draf yang dipilih dari timeline langsung dibuka. Jadwal dirilis hanya
  // ditunjukkan pada daftarnya; pengubahan tetap mengikuti aturan rilis.
  const [editorState,setEditorState]=useState<{ run: ExamRun | null; initialKind?: ExamRunKind; lockKind?: boolean } | undefined>(() => {
    const initialDraft = runs.find((run) => run.id === initialRunId && !run.publishedAt);
    return initialDraft ? { run: initialDraft } : undefined;
  });
  const [action,setAction]=useState<{run:ExamRun;operation:"publish"|"unpublish"|"delete"}|null>(null);
  const names=new Map(plan.students.map((s)=>[s.studentId,s]));
  const runsByKind = useMemo(() => {
    const grouped: Record<ExamRunKind, ExamRun[]> = { regular: [], makeup: [], remedial: [] };
    for (const run of runs) grouped[run.kind].push(run);
    return grouped;
  }, [runs]);

  return <div className="space-y-5"><div className="flex flex-wrap gap-2"><Button asChild variant="ghost" size="sm"><PendingLink href="/data-tes/daftar"><ArrowLeft className="size-4" /> Daftar Tes</PendingLink></Button><Button asChild variant="outline" size="sm"><Link href={`/data-tes/daftar/sesi?periode=${test.periodId}`}><CalendarRange className="size-4" /> Atur kelompok sesi periode</Link></Button></div>
    <Alert className="rounded-2xl border-[#e3e6fa] bg-[#f2f3ff] text-[#4b5893] dark:border-border dark:bg-accent/40 dark:text-accent-foreground"><Info className="size-4" /><AlertTitle>Sesi tetap, jadwal per tes</AlertTitle><AlertDescription className="text-xs leading-5">Siswa memakai kelompok sesi reguler yang sama sepanjang periode. Atur waktu tiap sesi untuk tes ini, lalu rilis satu per satu. Susulan dan remidi dapat memilih peserta berbeda. Setelah peserta mulai, pelaksanaan tidak dapat ditarik untuk melindungi riwayat pengerjaan.</AlertDescription></Alert>
    <Card className="gap-0 rounded-2xl p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-bold">Daftar pelaksanaan</h2>
            <Badge variant="secondary" className="rounded-full text-xs">{runs.length} pelaksanaan</Badge>
          </div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">Dikelompokkan menyamping per kategori. Draf tidak ditampilkan peserta. Rilis memberi peringatan jika jadwal peserta bertabrakan, tanpa memblokir rilis.</p>
        </div>
        <Button type="button" onClick={()=>setEditorState({ run: null, initialKind: "regular" })}><Plus className="size-4" /> Tambah pelaksanaan</Button>
      </div>
      <div aria-label="Daftar pelaksanaan tes" className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        {RUN_KINDS.map((kind) => {
          const categoryRuns = runsByKind[kind];
          const palette = kindColors[kind];
          return (
            <section key={kind} aria-label={`Kategori ${kindLabel[kind]}`} className={`flex min-w-0 flex-col overflow-hidden rounded-xl border ${palette.section}`}>
              <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 ${palette.header}`}>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <i aria-hidden="true" className={`size-2 shrink-0 rounded-full ${palette.dot}`} />
                    <h3 className="text-sm font-bold">{kindLabel[kind]}</h3>
                    <Badge variant="outline" className={`rounded-full text-[10px] font-semibold ${palette.badge}`}>{categoryRuns.length}</Badge>
                  </div>
                  <p className="text-[11px] opacity-80">{kindHint[kind]}</p>
                </div>
                <Button type="button" size="sm" variant="outline" aria-label={`Tambah ${kindLabel[kind]}`} onClick={()=>setEditorState({ run: null, initialKind: kind, lockKind: true })} className="bg-background/80 hover:bg-background">
                  <Plus className="size-3.5" /> Tambah
                </Button>
              </div>
              {!categoryRuns.length ? (
                <p className="p-4 text-xs text-muted-foreground">Belum ada pelaksanaan {kindLabel[kind].toLowerCase()}.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table aria-label={`Tabel pelaksanaan ${kindLabel[kind]}`} className="w-full text-left text-xs">
                    <thead className={`border-b text-[11px] font-semibold ${palette.thead}`}>
                      <tr>
                        <th className="px-3.5 py-2.5">Pelaksanaan &amp; jadwal</th>
                        <th className="px-3.5 py-2.5 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${palette.divider}`}>
                      {categoryRuns.map((run) => {
                        const outOfPeriod = checkExamDateAgainstPeriod(run.startLocal, run.endLocal, test.periodStartDate, test.periodEndDate);
                        return (
                          <tr key={run.id} id={`pelaksanaan-${run.id}`} className="scroll-mt-24 align-top">
                            <td className="px-3.5 py-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <h4 className="break-words text-xs font-bold">{kindLabel[run.kind]} · {run.label}</h4>
                                <RunStatusBadge published={Boolean(run.publishedAt)} />
                              </div>
                              <p className="mt-1 leading-5 text-muted-foreground">
                                {local(run.startLocal)}–{local(run.endLocal)} {defaultTimeZone}
                              </p>
                              <p className="leading-5 text-muted-foreground">
                                {run.durationMinutes} mnt · {run.participantIds.length} peserta{run.sessionNumber!==null ? ` · sesi ${run.sessionNumber}` : ""}
                              </p>
                              <p className="leading-5 text-muted-foreground">
                                Soal: {run.questionMode==="inherit" ? `reguler (${test.questionIds.length})` : `remidi (${run.customQuestionIds.length})`}
                              </p>
                              {run.publishedAt && (
                                <p className="text-[11px] text-muted-foreground">Dirilis {run.publishedBy} · {run.publishedAt}</p>
                              )}
                              {outOfPeriod && (
                                <p role="status" className="mt-1.5 inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                                  <AlertTriangle className="size-3 shrink-0" /> {outOfPeriod}
                                </p>
                              )}
                              <details className="mt-2">
                                <summary className="cursor-pointer font-semibold text-primary">Lihat {run.participantIds.length} peserta</summary>
                                <ul className="mt-1.5 max-h-40 divide-y overflow-y-auto rounded-lg border">
                                  {run.participantIds.map((id)=><li key={id} className="break-words p-1.5 text-[11px]">{names.get(id)?.studentName ?? `Siswa #${id}`} · {names.get(id)?.nisn ?? "—"} · {names.get(id)?.classLabel ?? "—"}</li>)}
                                </ul>
                              </details>
                            </td>
                            <td className="px-3.5 py-3 text-right">
                              <div className="flex flex-col items-end gap-1.5">
                                {!run.publishedAt ? (
                                  <>
                                    <Button type="button" size="sm" aria-label={`Rilis ${run.label}`} onClick={()=>setAction({run,operation:"publish"})} className="h-7 px-2.5 text-[11px]"><Send className="size-3" /> Rilis</Button>
                                    <Button type="button" size="sm" variant="outline" aria-label={`Ubah pelaksanaan ${run.label}`} onClick={()=>setEditorState({ run })} className="h-7 px-2.5 text-[11px]"><Pencil className="size-3" /> Ubah</Button>
                                    <Button type="button" size="sm" variant="outline" aria-label={`Hapus pelaksanaan ${run.label}`} onClick={()=>setAction({run,operation:"delete"})} className="h-7 px-2.5 text-[11px] text-destructive hover:text-destructive"><Trash2 className="size-3" /> Hapus</Button>
                                  </>
                                ) : (
                                  <Button type="button" size="sm" variant="outline" aria-label={`Tarik rilis ${run.label}`} onClick={()=>setAction({run,operation:"unpublish"})} className="h-7 px-2.5 text-[11px]"><Undo2 className="size-3" /> Tarik rilis</Button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </Card>
    {editorState!==undefined && <RunEditor key={editorState.run?.id ?? `new-${editorState.initialKind ?? "regular"}-${editorState.lockKind ? "locked" : "open"}`} test={test} plan={plan} run={editorState.run} initialKind={editorState.initialKind} lockKind={editorState.lockKind} defaultTimeZone={defaultTimeZone} onClose={()=>setEditorState(undefined)} />}
    {action && <RunActionDialog test={test} run={action.run} students={plan.students} planRevision={plan.revision} operation={action.operation} onClose={()=>setAction(null)} />}
  </div>;
}
