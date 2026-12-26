import { AxiosError } from 'axios'
import clsx from 'clsx'
import { FilePlus, FileUp, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { errorMessage } from '@/lib/api'
import {
  COURSE_MODES,
  MAX_ALLOCATION_FILES,
  readAllocation,
  useSaveAllocation,
  type AllocationReview,
  type AllocationSaved,
  type CourseMode,
} from './teachingApi'
import { TableCard, td, th } from './ui'

const MAX_ALLOCATION_BYTES = 11 * 1024 * 1024
// Word, or the PDF of it: the server rebuilds a PDF's tables from where its text sits.
const ALLOCATION_FILES = '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.pdf,application/pdf'

interface CourseDraft {
  programme: string
  year: number | null
  semester: number | null
  subClass: string
  students: number | null
  mode: CourseMode
}

/** A server's answer says what went wrong; so does a check this page makes before sending (too many files, too big). */
const readMessage = (error: unknown) =>
  error instanceof AxiosError || !(error instanceof Error) ? errorMessage(error, 'Could not read this document.') : error.message
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const memberKey = (unit: number, group: number, courseKey: string) => `${unit}|${group}|${courseKey}`

/**
 * "Upload allocation document": the department's course allocation (Word or PDF, as sent to the
 * Directorate) read on the server into its classes, lecturers, units and groups, checked here,
 * and saved in one go as the department's teaching list. Uploading again updates the list.
 * A department with several documents (regular and ODEL, one per programme…) uploads them
 * together: they are read as one allocation, so the list is all of them.
 *
 * The rules are the Directorate's: the same unit with the same lecturer under several classes is
 * one class of them all (one time, one room for all); a class's groups ("Group A1: ENGL/LITT (165)")
 * are classes of their own; an option's groups share its students evenly (type the real numbers
 * if you have them); a lecturer cell naming another department ("DECIA") leaves the lecturer to them.
 */
export function AllocationUpload({ term, onClose }: { term: string | undefined; onClose: () => void }) {
  const [files, setFiles] = useState<File[]>([])
  const [reading, setReading] = useState(false)
  const [readError, setReadError] = useState<unknown>(null)
  const [review, setReview] = useState<AllocationReview | null>(null)
  const [courses, setCourses] = useState<Record<string, CourseDraft>>({})
  const [shares, setShares] = useState<Record<string, number | null>>({})
  const [saved, setSaved] = useState<AllocationSaved | null>(null)
  const save = useSaveAllocation(term)

  /** Reads `next` (all the documents) again; on failure the documents and review read before stay. */
  const read = async (next: File[]) => {
    if (next.length === 0) return
    if (next.length > MAX_ALLOCATION_FILES) {
      setReadError(new Error(`Upload at most ${MAX_ALLOCATION_FILES} documents at once.`))
      return
    }
    // The server takes 15 MB of documents together (as sent: about 11 MB of Word files).
    const total = next.reduce((n, f) => n + f.size, 0)
    if (total > MAX_ALLOCATION_BYTES) {
      setReadError(new Error(`These documents come to ${(total / 1024 / 1024).toFixed(1)} MB; together they can be at most 11 MB.`))
      return
    }
    setReading(true)
    setReadError(null)
    try {
      const r = await readAllocation(term, next)
      setFiles(next)
      setReview(r)
      setCourses(Object.fromEntries(r.courses.map((c) => [c.key, {
        programme: c.programme, year: c.year, semester: c.semester, subClass: c.subClass, students: c.students, mode: c.mode,
      }])))
      setShares(Object.fromEntries(r.units.flatMap((u, i) => u.groups.flatMap((g, j) => g.members.map((m) => [memberKey(i, j, m.courseKey), m.students])))))
    } catch (error) {
      setReadError(error)
    } finally {
      setReading(false)
    }
  }

  const sameFile = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified
  const add = (chosen: FileList | null) => {
    const fresh = [...(chosen ?? [])].filter((f) => !files.some((g) => sameFile(f, g)))
    if (fresh.length) void read([...files, ...fresh])
  }
  const drop = (i: number) => void read(files.filter((_, j) => j !== i))
  const several = files.length > 1
  const these = several ? 'these documents no longer list' : 'the document no longer lists'

  const setCourse = (key: string, patch: Partial<CourseDraft>) => setCourses((all) => ({ ...all, [key]: { ...all[key]!, ...patch } }))
  const label = (key: string) => {
    const c = courses[key]
    if (!c) return key
    return `${c.programme || '?'} ${c.year ? `Y${c.year}S${c.semester ?? '?'}` : '(year?)'}${c.subClass ? ` (${c.subClass})` : ''}`
  }
  // Nothing here stops a save: a class without a number is saved without one, to add before publishing.
  const noNumber = useMemo(() => Object.entries(courses).filter(([, c]) => !c.students || c.students < 1).map(([k]) => k), [courses])

  // The programme a class is saved under: what's typed, else the name read from the document.
  // The server needs one of at most 64 letters; say which classes lack one rather than send them.
  const programmeOf = (key: string) => (courses[key]?.programme.trim() || review?.courses.find((c) => c.key === key)?.programmeName.trim() || '')
  const noProgramme = useMemo(
    () => (review?.courses ?? []).filter((c) => !programmeOf(c.key) || programmeOf(c.key).length > 64).map((c) => c.key),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [courses, review],
  )
  // Two classes that would be one class on the list (same programme, year, semester and group):
  // the server refuses the save. Both are marked, for the department to give one another group or year.
  const twins = useMemo(() => {
    const byClass = new Map<string, string[]>()
    for (const c of review?.courses ?? []) {
      const d = courses[c.key]
      if (!d) continue
      const name = programmeOf(c.key).split(/\s+/).join(' ').toUpperCase()
      if (!name) continue
      const k = [name, d.year || c.year || 1, d.semester || c.semester || 1, d.subClass.trim().toUpperCase()].join('|')
      byClass.set(k, [...(byClass.get(k) ?? []), c.key])
    }
    return [...byClass.values()].filter((keys) => keys.length > 1).flat()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courses, review])
  const [blocked, setBlocked] = useState(false)

  const submit = () => {
    if (!review) return
    if (noProgramme.length > 0 || twins.length > 0) {
      setBlocked(true)
      return
    }
    setBlocked(false)
    save.mutate(
      {
        courses: review.courses.map((c) => {
          const d = courses[c.key]!
          return {
            key: c.key,
            programme: d.programme.trim() || c.programmeName,
            year: d.year || c.year || 1,
            semester: d.semester || c.semester || 1,
            subClass: d.subClass.trim(),
            students: d.students && d.students > 0 ? d.students : 0,
            mode: d.mode,
          }
        }),
        lecturers: review.lecturers.map(({ key, title, fullName, employmentType, phone }) => ({ key, title, fullName, employmentType, phone })),
        units: review.units.map((u, i) => ({
          code: u.code, variant: u.variant, title: u.title, weeklyHours: u.weeklyHours, classLength: u.classLength, roomType: u.roomType,
          groups: u.groups.map((g, j) => ({
            label: g.label, lecturerKey: g.lecturerKey, lecturerNote: g.lecturerNote,
            lectureHours: g.lectureHours, practicalHours: g.practicalHours, cfHours: g.cfHours,
            members: g.members.map((m) => ({ courseKey: m.courseKey, students: shares[memberKey(i, j, m.courseKey)] ?? null, elective: m.elective ?? null })),
          })),
        })),
      },
      { onSuccess: setSaved },
    )
  }

  if (saved) {
    return (
      <Dialog title="Allocation saved" onClose={onClose}>
        <div className="space-y-3 text-sm" role="status">
          <p className="text-success">
            {plural(saved.units.created + saved.units.updated, 'unit', 'units')} with {plural(saved.groups, 'group', 'groups')},{' '}
            {plural(saved.courses.created + saved.courses.updated, 'course', 'courses')} and {plural(saved.lecturers.created + saved.lecturers.reused, 'lecturer', 'lecturers')} saved
            ({saved.units.created} new units, {saved.lecturers.created} new lecturers).
          </p>
          {saved.units.removed > 0 && <p className="text-muted">{plural(saved.units.removed, 'unit', 'units')} {these} {saved.units.removed === 1 ? 'was' : 'were'} removed.</p>}
          {saved.units.kept.length > 0 && <p className="text-warning">Kept for their exam papers or practicals, though {these} them: {saved.units.kept.join(', ')}.</p>}
          <p className="text-muted">
            Before publishing to the Director, give any class still without a number of students on the Courses tab (the page lists them).
            Lecturers' staff numbers and missing lecturers can be added later.
          </p>
          <div className="flex justify-end"><Button onClick={onClose}>Done</Button></div>
        </div>
      </Dialog>
    )
  }

  return (
    <Dialog title="Upload allocation document" onClose={onClose} wide>
      <div className="space-y-4 text-sm">
        {!review && (
          <>
            <p className="text-muted">
              Upload your course allocation for the semester as you send it to the Directorate (Word .docx, or PDF): the programmes with
              their year, semester and number of students, then each unit's code, title, L, P, CF and lecturer. You'll check what was
              read before anything is saved.
            </p>
            <p className="text-muted">
              Several documents (regular and ODEL, one per programme, servicing lists…)? Choose them all together: they are read as one
              allocation and together become your teaching list. Uploading again later replaces the list, so include every document then too.
            </p>
            <ul className="list-disc space-y-1 pl-5 text-muted">
              <li>A unit with the same lecturer under several programmes is taught to them together, at one time, in one room.</li>
              <li>Groups in a heading (“Group A1: ENGL/LITT (165)”) are classes of their own; “COSC 103 Group A” is group A's class.</li>
              <li>An option's groups (“GEOG 120 Group A–G”) share the students taking the subject evenly. Type real numbers if you have them.</li>
              <li>A lecturer cell naming a department (“DECIA”) is left for that department; attachment and teaching practice are left out.</li>
            </ul>
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-brand px-4 font-semibold text-white focus-within:ring-2 focus-within:ring-brand">
              <FileUp className="size-4" aria-hidden /> {reading ? 'Reading…' : 'Choose the documents'}
              <input type="file" accept={ALLOCATION_FILES} multiple className="sr-only" disabled={reading} aria-label="Allocation documents"
                onChange={(e) => { add(e.target.files); e.target.value = '' }} />
            </label>
            {readError != null && <p role="alert" className="text-danger">{readMessage(readError)}</p>}
          </>
        )}

        {review && (
          <>
            <p className="rounded-xl bg-surface px-3 py-2">
              Read from <b>{review.department || (several ? 'the documents' : 'the document')}</b>: {plural(review.summary.courses, 'class', 'classes')},{' '}
              {plural(review.summary.units, 'unit', 'units')} in {plural(review.summary.groups, 'group', 'groups')}
              {review.summary.mergedGroups > 0 && <> ({review.summary.mergedGroups} taught to several programmes together)</>},{' '}
              {plural(review.summary.lecturers, 'lecturer', 'lecturers')} ({review.summary.newLecturers} new to your list).
            </p>

            <div className="space-y-2">
              <h3 className="font-semibold text-ink">Documents ({files.length})</h3>
              <ul className="space-y-1">
                {files.map((f, i) => {
                  const part = review.parts?.[i]
                  return (
                    <li key={`${f.name}|${f.size}|${f.lastModified}`} className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-ink">{f.name}</span>
                      {part && (
                        <span className="text-muted">
                          · {plural(part.classes, 'class', 'classes')}, {plural(part.rows, 'unit row', 'unit rows')}
                          {several && part.lastLine >= part.firstLine && <> (lines {part.firstLine}–{part.lastLine})</>}
                        </span>
                      )}
                      {several && (
                        <button type="button" className="inline-flex items-center gap-1 text-danger underline disabled:opacity-50" disabled={reading}
                          onClick={() => drop(i)} aria-label={`Remove ${f.name}`}>
                          <X className="size-3" aria-hidden /> Remove
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
              {files.length < MAX_ALLOCATION_FILES && (
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line px-4 font-semibold text-ink focus-within:ring-2 focus-within:ring-brand">
                  <FilePlus className="size-4" aria-hidden /> {reading ? 'Reading…' : 'Add another document'}
                  <input type="file" accept={ALLOCATION_FILES} multiple className="sr-only" disabled={reading} aria-label="Add allocation documents"
                    onChange={(e) => { add(e.target.files); e.target.value = '' }} />
                </label>
              )}
              <p className="text-xs text-muted">
                Adding or removing a document reads them all again{several ? '; line numbers below count on across the documents' : ''}.
                Numbers and changes typed below are read afresh too.
              </p>
              {readError != null && <p role="alert" className="text-danger">{readMessage(readError)}</p>}
            </div>

            <Courses review={review} courses={courses} setCourse={setCourse} noNumber={noNumber} noProgramme={noProgramme} twins={twins} />
            <Units review={review} label={label} shares={shares} setShare={(k, v) => setShares((all) => ({ ...all, [k]: v }))} />

            <details>
              <summary className="cursor-pointer font-semibold text-ink">Lecturers ({review.lecturers.length})</summary>
              <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                {review.lecturers.map((l) => (
                  <li key={l.key}>
                    {l.title} {l.fullName} ({l.employmentType === 'part_time' ? 'PT' : 'FT'}) {l.phone && <span className="text-muted">· {l.phone}</span>}{' '}
                    {l.existingId ? <span className="text-muted">· on your list</span> : <span className="text-brand-ink">· new</span>}
                  </li>
                ))}
              </ul>
            </details>

            {review.warnings.filter((w) => w.code !== 'needs_students' && w.code !== 'needs_year' && w.code !== 'no_programme_match').length > 0 && (
              <details open>
                <summary className="cursor-pointer font-semibold text-warning">Worth checking in the document (doesn't stop saving)</summary>
                <ul className="mt-1 list-disc pl-5 text-warning">
                  {review.warnings.filter((w) => w.code !== 'needs_students' && w.code !== 'needs_year' && w.code !== 'no_programme_match')
                    .map((w, i) => <li key={i}>{w.message}</li>)}
                </ul>
              </details>
            )}
            {review.skipped.length > 0 && (
              <details>
                <summary className="cursor-pointer font-semibold text-ink">Left out ({review.skipped.length})</summary>
                <ul className="mt-1 list-disc pl-5 text-muted">{review.skipped.map((s) => <li key={s.line}>{s.code} {s.title}: {s.why}</li>)}</ul>
              </details>
            )}
            {review.removes.length > 0 && (
              <p className="text-warning">Saving removes your units {these}: {review.removes.join(', ')}.</p>
            )}
            {review.keeps.length > 0 && (
              <p className="text-muted">Kept for their exam papers or practicals, though {these} them: {review.keeps.join(', ')}.</p>
            )}

            {noNumber.length > 0 && (
              <p role="note" className="text-muted">
                {plural(noNumber.length, 'class has', 'classes have')} no number of students yet (marked in the table). You can save now and
                add the numbers on the Courses tab; they're needed before publishing to the Director.
              </p>
            )}
            {blocked && noProgramme.length > 0 && (
              <p role="alert" className="text-danger">
                Give a programme (at most 64 letters) for {plural(noProgramme.length, 'class', 'classes')} marked in red in the Classes table:{' '}
                {noProgramme.map((k) => review.courses.find((c) => c.key === k)?.heading.slice(0, 60)).join('; ')}.
              </p>
            )}
            {blocked && twins.length > 0 && (
              <p role="alert" className="text-danger">
                These classes would be the same class (programme, year, semester and group) and can&apos;t both be saved: give one of each pair another group (e.g. B) or year, marked in red in the Classes table:{' '}
                {twins.map((k) => review.courses.find((c) => c.key === k)?.heading.slice(0, 60)).join('; ')}.
              </p>
            )}
            {save.isError && <p role="alert" className="text-danger">{errorMessage(save.error, 'Could not save the allocation.')}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => { setReview(null); setFiles([]); setReadError(null) }}>Start again with other documents</Button>
              <Button onClick={submit} loading={save.isPending}>
                Save {plural(review.units.length, 'unit', 'units')}
              </Button>
            </div>
            {save.isPending && <p className="text-right text-xs text-muted">A long document takes up to a minute.</p>}
          </>
        )}
      </div>
    </Dialog>
  )
}

function Courses({ review, courses, setCourse, noNumber, noProgramme, twins }: {
  review: AllocationReview
  courses: Record<string, CourseDraft>
  setCourse: (key: string, patch: Partial<CourseDraft>) => void
  noNumber: string[]
  /** Classes with no programme (or one over 64 letters): they can't be saved until one is given. */
  noProgramme: string[]
  /** Classes that would be saved as one class with another of the upload. */
  twins: string[]
}) {
  const num = 'input w-16'
  const bad = new Set(noNumber)
  const unnamed = new Set(noProgramme)
  const twin = new Set(twins)
  return (
    <div className="space-y-2">
      <h3 className="font-semibold text-ink">Classes</h3>
      <p className="text-muted">
        The programme is matched to the timetable system's programmes by name; where it couldn't be, choose one or keep the name.
        Numbers marked “shared” are an even share of the class's total among its groups.
      </p>
      <datalist id="allocation-programmes">{review.programmes.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</datalist>
      <div className="max-h-96 overflow-y-auto">
        <TableCard>
          <thead className="sticky top-0 bg-surface">
            <tr>
              <th className={th}>In the document</th><th className={th}>Programme</th><th className={th}>Year</th><th className={th}>Sem.</th>
              <th className={th}>Group</th><th className={th}>Students</th><th className={th}>Mode</th>
            </tr>
          </thead>
          <tbody>
            {review.courses.map((c) => {
              const d = courses[c.key]
              if (!d) return null
              const name = `${c.programmeName || c.heading.slice(0, 60)}${c.subClass ? ` (${c.subClass})` : ''}`
              return (
                <tr key={c.key} className={clsx('border-t border-line align-top', bad.has(c.key) && 'bg-warning-soft/40')}>
                  <td className={td} title={c.heading}>
                    {c.programmeName || <span className="text-danger">{c.heading.slice(0, 60)}</span>}{c.servicing && <span className="block text-xs text-muted">for {c.servicing.replace(/^DEPARTMENT OF /i, '')}</span>}
                  </td>
                  <td className={clsx(td, unnamed.has(c.key) ? 'bg-danger-soft' : !c.programmeMatched && 'bg-warning-soft/40')}>
                    <input list="allocation-programmes" value={d.programme} maxLength={64} onChange={(e) => setCourse(c.key, { programme: e.target.value })}
                      className="input w-44" aria-label={`Programme of ${name}`} aria-invalid={unnamed.has(c.key) || undefined} />
                    {unnamed.has(c.key) && <span className="block text-xs text-danger">give the programme</span>}
                  </td>
                  <td className={clsx(td, c.yearGuessed && 'bg-warning-soft/40')} title={c.yearGuessed ? 'The heading gives no year: check it' : undefined}><input type="number" min={1} max={7} value={d.year ?? ''} onChange={(e) => setCourse(c.key, { year: e.target.value ? Number(e.target.value) : null })} className={num} aria-label={`Year of ${name}`} />{c.yearGuessed && <span className="block text-xs text-warning">check</span>}</td>
                  <td className={td}><input type="number" min={1} max={3} value={d.semester ?? ''} onChange={(e) => setCourse(c.key, { semester: e.target.value ? Number(e.target.value) : null })} className={num} aria-label={`Semester of ${name}`} /></td>
                  <td className={clsx(td, twin.has(c.key) && 'bg-danger-soft')}>
                    <input value={d.subClass} maxLength={10} onChange={(e) => setCourse(c.key, { subClass: e.target.value.toUpperCase() })} className="input w-16"
                      aria-label={`Group of ${name}`} aria-invalid={twin.has(c.key) || undefined} />
                    {twin.has(c.key) && <span className="block text-xs text-danger">same class as another</span>}
                  </td>
                  <td className={td}>
                    <input type="number" min={1} max={5000} value={d.students ?? ''} onChange={(e) => setCourse(c.key, { students: e.target.value ? Number(e.target.value) : null })}
                      className="input w-24" aria-label={`Students of ${name}`} />
                    {c.studentsFrom === 'shared' && <span className="block text-xs text-muted">shared</span>}
                  </td>
                  <td className={td}>
                    <select value={d.mode} onChange={(e) => setCourse(c.key, { mode: e.target.value as CourseMode })} className="input w-auto" aria-label={`Mode of ${name}`}>
                      {Object.entries(COURSE_MODES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                    </select>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </TableCard>
      </div>
    </div>
  )
}

function Units({ review, label, shares, setShare }: {
  review: AllocationReview
  label: (courseKey: string) => string
  shares: Record<string, number | null>
  setShare: (key: string, value: number | null) => void
}) {
  const lecturers = new Map(review.lecturers.map((l) => [l.key, `${l.title ? `${l.title} ` : ''}${l.fullName}`]))
  return (
    <div className="space-y-2">
      <h3 className="font-semibold text-ink">Units and their classes</h3>
      <div className="max-h-[28rem] space-y-1 overflow-y-auto rounded-xl border border-line p-2">
        {review.units.map((u, i) => (
          <details key={`${u.code}~${u.variant}`} className="rounded-lg px-2 py-1 hover:bg-surface" open={review.units.length <= 3}>
            <summary className="cursor-pointer">
              <b>{u.code}</b> {u.title} <span className="text-muted">· {u.weeklyHours} h a week · {plural(u.groups.length, 'class', 'classes')}</span>
              {u.groups.some((g) => g.merged) && <span className="ml-2 rounded-full bg-brand-soft px-2 text-xs text-brand-ink">programmes together</span>}
              {review.units.filter((x) => x.code === u.code).length > 1 && (
                <span className="ml-2 rounded-full bg-warning-soft px-2 text-xs text-warning">same code as another unit: kept separate</span>
              )}
            </summary>
            <ul className="mt-1 space-y-1 pl-4">
              {u.groups.map((g, j) => (
                <li key={`${g.label}${j}`}>
                  <span className="font-medium">{g.label ? `GR ${g.label}` : 'Whole class'}</span>{' · '}
                  {g.lecturerKey ? lecturers.get(g.lecturerKey) : g.lecturerNote
                    ? <span className="text-muted">lecturer from {g.lecturerNote}</span>
                    : <span className="text-warning">no lecturer</span>}
                  {g.merged && <span className="text-brand-ink"> · together, one time and room</span>}
                  <span className="block text-muted">
                    {g.members.map((m, k) => (
                      <span key={m.courseKey}>
                        {k > 0 && ', '}{label(m.courseKey)}
                        {g.shared && (
                          <input type="number" min={0} max={5000} value={shares[memberKey(i, j, m.courseKey)] ?? ''}
                            onChange={(e) => setShare(memberKey(i, j, m.courseKey), e.target.value ? Number(e.target.value) : null)}
                            className="input ml-1 inline-block h-7 w-16 py-0" aria-label={`${u.code} GR ${g.label} students of ${label(m.courseKey)}`} />
                        )}
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </div>
  )
}
