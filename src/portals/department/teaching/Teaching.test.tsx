import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, vi } from 'vitest'
import { env } from '@/lib/env'
import { renderApp } from '@/test/renderApp'
import { server } from '@/test/setup'
import { answerConfirm } from '@/test/confirmDialog'
import { typedCodes } from './examsApi'
import { memberStudents } from './teachingApi'
import { ALLOCATION_REVIEW, savedExamLists } from '@/mocks/teaching'

/**
 * The department's Teaching page, against the in-memory teaching API
 * (src/mocks/teaching.ts): the seeded department has one course, one unit
 * as a whole class with no lecturer yet, and one lecturer on its list.
 */

const navLink = (name: RegExp) => screen.getAllByRole('link', { name })[0]!

async function openTeaching() {
  const user = userEvent.setup()
  renderApp('/oversight')
  await screen.findByRole('heading', { name: /staff sign-in/i })
  await user.type(screen.getByLabelText(/^email$/i), 'g.mutiso@university.edu')
  await user.type(screen.getByLabelText(/^password$/i), 'password')
  await user.click(screen.getByRole('button', { name: /sign in/i }))
  await screen.findByText('82.3%')
  await user.click(navLink(/^teaching$/i))
  await screen.findByText('COSC 103')
  return user
}

afterEach(() => { vi.restoreAllMocks() })

describe('department teaching', () => {
  it('replaces the old Courses page', async () => {
    renderApp('/department-courses')
    // Signed out, the redirect lands on the staff sign-in; the nav no longer has Courses.
    expect(await screen.findByRole('heading', { name: /staff sign-in/i })).toBeInTheDocument()
  })

  it('publishes with a lecturer still to add, and names it to add later', async () => {
    const user = await openTeaching()
    // A missing lecturer doesn't hold up publishing: it is listed to add later.
    expect(screen.getByText(/1 thing to add later/i)).toBeInTheDocument()
    expect(screen.getByText('COSC 103 has no lecturer.')).toBeInTheDocument()
    expect(screen.queryByText(/to finish before publishing/i)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /publish to the director/i })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: /^choose$/i }))
    const dialog = await screen.findByRole('dialog', { name: 'COSC 103' })
    await user.click(within(dialog).getByRole('button', { name: /mary wambui/i }))
    await user.click(within(dialog).getByRole('button', { name: /^save$/i }))

    expect(await screen.findByText('Dr. Mary Wambui (FT)')).toBeInTheDocument()
    const publish = screen.getByRole('button', { name: /publish to the director/i })
    expect(publish).toBeEnabled()
    await user.click(publish)
    expect(await screen.findByText(/published to the director by dept officer/i)).toBeInTheDocument()
    // While published, the lecturer can still change (it goes on the published timetable); the hours can't.
    await user.click(screen.getByRole('button', { name: /^change$/i }))
    const named = await screen.findByRole('dialog', { name: 'COSC 103' })
    expect(within(named).getByText(/goes straight onto the Director's published timetable/i)).toBeInTheDocument()
    expect(within(named).queryByLabelText(/^L$/)).not.toBeInTheDocument()
    await user.click(within(named).getByRole('button', { name: /^save$/i }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'COSC 103' })).not.toBeInTheDocument())
    // Locked until reopened.
    expect(screen.queryByRole('button', { name: /add a unit/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /reopen/i }))
    expect(await screen.findByRole('button', { name: /add a unit/i })).toBeInTheDocument()
  })

  it('selects several lecturers and removes them together, all or none', async () => {
    const user = await openTeaching()
    // Mary teaches COSC 103 first, so she can't go.
    await user.click(screen.getByRole('button', { name: /^choose$/i }))
    const group = await screen.findByRole('dialog', { name: 'COSC 103' })
    await user.click(within(group).getByRole('button', { name: /mary wambui/i }))
    await user.click(within(group).getByRole('button', { name: /^save$/i }))
    await screen.findByText('Dr. Mary Wambui (FT)')

    await user.click(screen.getByRole('tab', { name: /lecturers/i }))
    for (const [name, staff] of [['Ann Uploaded', 'STF/0901'], ['Ben Uploaded', 'STF/0902']]) {
      await user.click(screen.getByRole('button', { name: /add a lecturer/i }))
      const form = await screen.findByRole('dialog', { name: /add a lecturer/i })
      await user.type(within(form).getByLabelText(/full name/i), name!)
      await user.type(within(form).getByLabelText(/staff number/i), staff!)
      await user.click(within(form).getByRole('button', { name: /^save$/i }))
      await screen.findByText(new RegExp(name!))
    }
    expect(screen.queryByRole('button', { name: /remove selected/i })).not.toBeInTheDocument()

    // Everyone ticked: Mary blocks it, so the dialog warns and nothing is removed.
    await user.click(screen.getByRole('checkbox', { name: /select every lecturer/i }))
    expect(screen.getByText('3 selected')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /remove selected/i }))
    const refused = await answerConfirm(user, /remove 3 lecturers/i, /remove 3 lecturers/i)
    expect(within(refused).getByText(/mary wambui still teaches groups/i)).toBeInTheDocument()
    expect(await within(refused).findByText(/nothing was removed: mary wambui/i)).toBeInTheDocument()
    await user.click(within(refused).getByRole('button', { name: /cancel/i }))
    expect(screen.getByText(/ann uploaded/i)).toBeInTheDocument()

    // Untick Mary: the other two go.
    await user.click(screen.getByRole('checkbox', { name: /select mary wambui/i }))
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /remove selected/i }))
    await answerConfirm(user, /remove 2 lecturers/i, /remove 2 lecturers/i)
    await waitFor(() => expect(screen.queryByText(/ann uploaded/i)).not.toBeInTheDocument())
    expect(screen.queryByText(/ben uploaded/i)).not.toBeInTheDocument()
    expect(screen.getByText(/mary wambui/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /remove selected/i })).not.toBeInTheDocument()
  })

  it('uploads the allocation document and saves it, even with a number still to give', async () => {
    const user = await openTeaching()
    await user.click(screen.getByRole('button', { name: /upload allocation document/i }))
    const dialog = await screen.findByRole('dialog', { name: /upload allocation document/i })
    await user.upload(within(dialog).getByLabelText(/allocation document/i), new File(['x'], 'JAN-APR 2027 ALLOCATION.docx'))

    expect(await within(dialog).findByText(/1 taught to several programmes together/i)).toBeInTheDocument()
    expect(within(dialog).getByText(/together, one time and room/i)).toBeInTheDocument()
    expect(within(dialog).getByText(/lecturer from DECIA/i)).toBeInTheDocument()
    expect(within(dialog).getByText(/COSC 281 Industrial Attachment I/i)).toBeInTheDocument()
    // Procurement's number isn't in the document: that doesn't stop the save.
    expect(within(dialog).getByRole('note')).toHaveTextContent(/1 class has no number of students yet/i)
    await user.selectOptions(within(dialog).getByLabelText('Mode of BACHELOR OF PROCUREMENT'), 'evening')
    const save = within(dialog).getByRole('button', { name: /save 1 unit/i })
    expect(save).toBeEnabled()
    await user.click(save)

    const done = await screen.findByRole('dialog', { name: /allocation saved/i })
    expect(within(done).getByRole('status')).toHaveTextContent(/1 unit with 3 groups/i)
    await user.click(within(done).getByRole('button', { name: /done/i }))
    expect(await screen.findByText('COSC 104')).toBeInTheDocument()
    expect(screen.getByText('Lecturer from DECIA')).toBeInTheDocument()
    // The missing number is listed to add later, and publishing goes ahead.
    expect(screen.getByText('Give the number of students in BACHELOR OF PROCUREMENT Y1S2 on the Courses tab.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /publish to the director/i })).toBeEnabled()
  })

  it('asks for the programme of a class the document gives none, instead of sending it', async () => {
    // "YEAR 4 SEMESTER 2 CORE COURSES" under no programme heading reads with no programme.
    const nameless = { ...ALLOCATION_REVIEW.courses[1]!, heading: 'YEAR 4 SEMESTER 2 CORE COURSES', programmeName: '', programme: '', programmeMatched: false }
    server.use(http.post('*/departments/teaching/allocation/read', () =>
      HttpResponse.json({ success: true, data: { ...ALLOCATION_REVIEW, courses: ALLOCATION_REVIEW.courses.map((c) => (c.key === 'bplm' ? nameless : c)) } })))
    let saved = 0
    server.use(http.post('*/departments/teaching/allocation', () => { saved += 1; return HttpResponse.json({ success: true, data: {} }) }))
    const user = await openTeaching()
    await user.click(screen.getByRole('button', { name: /upload allocation document/i }))
    const dialog = await screen.findByRole('dialog', { name: /upload allocation document/i })
    await user.upload(within(dialog).getByLabelText(/allocation document/i), new File(['x'], 'DBSC.docx'))

    await user.click(await within(dialog).findByRole('button', { name: /save 1 unit/i }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Give a programme (at most 64 letters) for 1 class marked in red in the Classes table: YEAR 4 SEMESTER 2 CORE COURSES.')
    expect(saved).toBe(0)
    const programme = within(dialog).getByLabelText('Programme of YEAR 4 SEMESTER 2 CORE COURSES')
    expect(programme).toHaveAttribute('aria-invalid', 'true')
    await user.type(programme, 'BSC.PMC')
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('asks for another group when two classes would be saved as one', async () => {
    // Two headings of one programme with no year ("… (14 STUDENTS)" and "… (UPGRADING) (4 STUDENTS)" read alike).
    const twin = { ...ALLOCATION_REVIEW.courses[0]!, key: 'bcom-2', cohortId: 'c9', heading: 'BACHELOR OF COMMERCE (UPGRADING) (4 STUDENTS)', students: 4 }
    server.use(http.post('*/departments/teaching/allocation/read', () =>
      HttpResponse.json({ success: true, data: { ...ALLOCATION_REVIEW, courses: [...ALLOCATION_REVIEW.courses, twin] } })))
    let saved = 0
    server.use(http.post('*/departments/teaching/allocation', () => { saved += 1; return HttpResponse.json({ success: true, data: {} }) }))
    const user = await openTeaching()
    await user.click(screen.getByRole('button', { name: /upload allocation document/i }))
    const dialog = await screen.findByRole('dialog', { name: /upload allocation document/i })
    await user.upload(within(dialog).getByLabelText(/allocation document/i), new File(['x'], 'DHSC.docx'))

    await user.click(await within(dialog).findByRole('button', { name: /save 1 unit/i }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/would be the same class .*BACHELOR OF COMMERCE Y1S2 \(75 STUDENTS\); BACHELOR OF COMMERCE \(UPGRADING\) \(4 STUDENTS\)\./)
    expect(saved).toBe(0)
    const groups = within(dialog).getAllByLabelText('Group of BACHELOR OF COMMERCE')
    expect(groups.map((g) => g.getAttribute('aria-invalid'))).toEqual(['true', 'true'])
    await user.type(groups[1]!, 'U')
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('reads several allocation documents together, and lets one be added or removed', async () => {
    const user = await openTeaching()
    await user.click(screen.getByRole('button', { name: /upload allocation document/i }))
    const dialog = await screen.findByRole('dialog', { name: /upload allocation document/i })
    await user.upload(within(dialog).getByLabelText('Allocation documents'), [new File(['a'], 'REGULAR.docx'), new File(['b'], 'ODEL.docx')])

    expect(await within(dialog).findByRole('heading', { name: 'Documents (2)' })).toBeInTheDocument()
    expect(within(dialog).getByText(/lines 4–6/)).toBeInTheDocument()
    await user.upload(within(dialog).getByLabelText('Add allocation documents'), new File(['c'], 'SERVICING.docx'))
    expect(await within(dialog).findByRole('heading', { name: 'Documents (3)' })).toBeInTheDocument()
    expect(within(dialog).getByText('SERVICING.docx')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Remove ODEL.docx' }))
    expect(await within(dialog).findByRole('heading', { name: 'Documents (2)' })).toBeInTheDocument()
    expect(within(dialog).queryByText('ODEL.docx')).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /save 1 unit/i })).toBeEnabled()
  })

  it('says when the documents are too big, before sending and when a proxy refuses them', async () => {
    const user = await openTeaching()
    await user.click(screen.getByRole('button', { name: /upload allocation document/i }))
    const dialog = await screen.findByRole('dialog', { name: /upload allocation document/i })
    const huge = new File(['x'], 'HUGE.docx')
    Object.defineProperty(huge, 'size', { value: 12 * 1024 * 1024 })
    await user.upload(within(dialog).getByLabelText('Allocation documents'), huge)
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('These documents come to 12.0 MB; together they can be at most 11 MB.')

    // A proxy in front of the API answers 413 with an HTML page, not our JSON.
    server.use(http.post('*/departments/teaching/allocation/read', () =>
      new HttpResponse('<html><center>413 Request Entity Too Large</center></html>', { status: 413, headers: { 'Content-Type': 'text/html' } })))
    await user.upload(within(dialog).getByLabelText('Allocation documents'), [new File(['a'], 'A.docx'), new File(['b'], 'B.docx')])
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('What you sent is too big for the server. Try smaller or fewer files.'))
  })

  it('removes the allocation, keeping the lecturers when asked to', async () => {
    const user = await openTeaching()
    await user.click(screen.getByRole('button', { name: /remove allocation/i }))
    const dialog = await screen.findByRole('dialog', { name: /remove your allocation/i })
    expect(within(dialog).getByText(/1 unit, their groups and your classes/i)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('checkbox', { name: /also remove lecturers/i }))
    await user.click(within(dialog).getByRole('button', { name: /remove allocation/i }))
    expect(await screen.findByRole('status')).toHaveTextContent('Allocation removed: 1 unit, 1 class.')
    expect(screen.queryByText('COSC 103')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /remove allocation/i })).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: /lecturers/i }))
    expect(await screen.findByText(/mary wambui/i)).toBeInTheDocument()
  })

  it('sends a Word document picked in a Paste dialog to the allocation upload', async () => {
    const user = await openTeaching()
    await user.click(screen.getByRole('tab', { name: /lecturers/i }))
    await user.click(screen.getByRole('button', { name: /paste from excel/i }))
    const dialog = await screen.findByRole('dialog', { name: /paste lecturers/i })
    // The picker offers Excel and CSV only; a Word file chosen anyway is pointed to the right place.
    fireEvent.change(within(dialog).getByLabelText(/import document/i), { target: { files: [new File(['x'], 'allocation.docx')] } })
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/Upload allocation document/)
  })

  it('adds a course, then a unit taken by it, as one whole class', async () => {
    const user = await openTeaching()
    await user.click(screen.getByRole('tab', { name: /courses/i }))
    await user.click(screen.getByRole('button', { name: /add a course/i }))
    let dialog = await screen.findByRole('dialog', { name: /add a course/i })
    await user.type(within(dialog).getByLabelText(/programme/i), 'bsc.comp sci')
    await user.clear(within(dialog).getByLabelText(/^year$/i))
    await user.type(within(dialog).getByLabelText(/^year$/i), '2')
    await user.type(within(dialog).getByLabelText(/^students$/i), '60')
    await user.click(within(dialog).getByRole('button', { name: /^save$/i }))
    expect(await screen.findByText('BSC.COMP SCI Y2S1')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: /units/i }))
    await user.click(screen.getByRole('button', { name: /add a unit/i }))
    dialog = await screen.findByRole('dialog', { name: /add a unit/i })
    await user.type(within(dialog).getByLabelText(/^code$/i), 'cosc 201')
    await user.type(within(dialog).getByLabelText(/^title$/i), 'Data Structures')
    await user.click(within(dialog).getByRole('checkbox', { name: /BSC.COMP SCI Y2S1/ }))
    await user.click(within(dialog).getByRole('button', { name: /^save$/i }))
    expect(await screen.findByText('COSC 201')).toBeInTheDocument()
    expect(screen.getByText('COSC 201 has no lecturer.')).toBeInTheDocument()
  })

  it('offers the allocation form as PDF, Word and Excel', async () => {
    await openTeaching()
    expect(screen.getByRole('link', { name: /pdf/i })).toHaveAttribute('href', `${env.apiUrl}/departments/teaching/export/pdf`)
    expect(screen.getByRole('link', { name: /word/i })).toHaveAttribute('href', `${env.apiUrl}/departments/teaching/export/docx`)
    expect(screen.getByRole('link', { name: /excel/i })).toHaveAttribute('href', `${env.apiUrl}/departments/teaching/export/xlsx`)
  })

  it('makes papers only from an uploaded moderation letter, not from units', async () => {
    const user = await openTeaching()
    await user.click(screen.getByRole('tab', { name: /^exams$/i }))
    expect(await screen.findByText(/upload your moderation letter \(word\), or add its units one by one/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /add a paper/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /a paper for each unit/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/units on no paper/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /no written exam/i })).not.toBeInTheDocument()
  })

  it('has exam papers and invigilators on their own tabs, without the teaching publish button', async () => {
    const user = await openTeaching()
    await user.click(screen.getByRole('tab', { name: /^exams$/i }))
    expect(await screen.findByText(/upload your moderation letter \(word\)/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /publish papers/i })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /publish to the director/i })).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: /invigilators/i }))
    expect(await screen.findByText(/waiting for the director's exam draft/i)).toBeInTheDocument()
  })
})

describe('the uploaded exam list', () => {
  it('reads the Word letter, shows what to check, saves the papers and lets the numbers be corrected', async () => {
    const user = await openTeaching()
    await user.click(screen.getByRole('tab', { name: /^exams$/i }))
    await user.click((await screen.findAllByRole('button', { name: /upload exam list/i }))[0]!)
    const dialog = await screen.findByRole('dialog', { name: /upload your exam list/i })
    const file = new File(['letter'], 'drafts.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
    await user.upload(within(dialog).getByLabelText(/choose the \.docx file/i), file)

    expect(await within(dialog).findByText(/4 papers read/i)).toBeInTheDocument()
    expect(within(dialog).getByText(/on the master timetable, nobody synced yet/i)).toBeInTheDocument()
    expect(within(dialog).getByText(/not on the master timetable and nobody synced/i)).toBeInTheDocument()
    expect(within(dialog).getByText('Same as line 1')).toBeInTheDocument()
    expect(within(dialog).getByText(/smarttt doesn't know math 999/i)).toBeInTheDocument()
    expect(within(dialog).getByText('Also listed by DBSC')).toBeInTheDocument()
    // The repeated row starts left out; leave out the unknown code too.
    expect(within(dialog).getByRole('checkbox', { name: 'Include line 3' })).not.toBeChecked()
    await user.click(within(dialog).getByRole('checkbox', { name: 'Include line 4' }))
    await user.click(within(dialog).getByRole('checkbox', { name: 'Include line 5' }))
    await user.click(within(dialog).getByRole('button', { name: /save 2 papers/i }))

    expect(await screen.findByText('Linear Algebra')).toBeInTheDocument()
    expect(screen.getByText('92')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: /^numbers/i })[0]!)
    const numbers = await screen.findByRole('dialog', { name: /students sitting math 241/i })
    const counts = within(numbers).getAllByRole('spinbutton', { name: 'Students' })
    // Any class can come off the paper, one from SMARTTT too.
    expect(within(numbers).getAllByRole('button', { name: /remove the class/i })).toHaveLength(counts.length)
    await user.clear(counts[0]!)
    await user.type(counts[0]!, '95')
    await user.click(within(numbers).getByRole('button', { name: /^save$/i }))
    expect(await screen.findByText('107')).toBeInTheDocument()
  })

  it("takes a unit's second listing as its ODEL paper, and turns a regular paper the letter lists only as ODEL into it", async () => {
    const user = await openTeaching()
    await user.click(screen.getByRole('tab', { name: /^exams$/i }))
    await user.click((await screen.findAllByRole('button', { name: /upload exam list/i }))[0]!)
    const dialog = await screen.findByRole('dialog', { name: /upload your exam list/i })
    await user.upload(within(dialog).getByLabelText(/choose the \.docx file/i), new File(['odel letter'], 'odel.docx'))

    expect(await within(dialog).findByText(/1 units listed twice: the second listing is taken as the ODEL paper/i)).toBeInTheDocument()
    expect(within(dialog).getByText(/1 of your regular papers become ODEL papers/i)).toBeInTheDocument()
    expect(within(dialog).getByText('ODEL: second listing of line 1')).toBeInTheDocument()
    expect(within(dialog).getByText(/title differs from line 1/i)).toBeInTheDocument()
    expect(within(dialog).getByRole('combobox', { name: 'Sitting, line 2' })).toHaveValue('odel')
    const keep = within(dialog).getByRole('checkbox', { name: /your regular paper becomes this ODEL paper/i })
    expect(keep).toBeChecked()
    await user.click(within(dialog).getByRole('button', { name: /save 3 papers/i }))
    await waitFor(() => expect(savedExamLists()).toHaveLength(1))
    expect(savedExamLists()[0]!.map((p) => [p.sitting, p.replacesPaperId ?? null])).toEqual([
      ['regular', null], ['odel', null], ['odel', 'p-math446'],
    ])
  })

  it("takes classes and numbers from the letter's headings, and leaves out a class with no programme until one is chosen", async () => {
    const user = await openTeaching()
    await user.click(screen.getByRole('tab', { name: /^exams$/i }))
    await user.click((await screen.findAllByRole('button', { name: /upload exam list/i }))[0]!)
    const dialog = await screen.findByRole('dialog', { name: /upload your exam list/i })
    await user.upload(within(dialog).getByLabelText(/choose the \.docx file/i), new File(['nursing letter'], 'nursing.docx'))

    expect(await within(dialog).findByRole('spinbutton', { name: 'Students of BSc Nursing' })).toHaveValue(107)
    expect(within(dialog).getByRole('combobox', { name: 'Programme of BSc Nursing' })).toHaveValue('BSC.NURS')
    expect(within(dialog).getByRole('combobox', { name: 'Programme of BSc Health Records' })).toHaveValue('')
    expect(within(dialog).getByText(/1 have no programme yet/i)).toBeInTheDocument()
    await user.type(within(dialog).getByRole('combobox', { name: 'Programme of BSc Health Records' }), 'BSC.HRIM')
    expect(within(dialog).queryByText(/no programme yet/i)).not.toBeInTheDocument()
    const students = within(dialog).getByRole('spinbutton', { name: 'Students of BSc Health Records' })
    await user.clear(students)
    await user.type(students, '15')
    await user.click(within(dialog).getByRole('button', { name: /save 2 papers/i }))

    expect(await screen.findByText('Anatomy')).toBeInTheDocument()
    expect(screen.getByText('107')).toBeInTheDocument()
    expect(screen.getByText('15')).toBeInTheDocument()
  })
})

describe('adding units one by one', () => {
  it('reads codes as people type them', () => {
    expect(typedCodes('math 241')).toEqual(['MATH 241'])
    expect(typedCodes('COSC130')).toEqual(['COSC 130'])
    expect(typedCodes('COSC 0172/0170')).toEqual(['COSC 0172', 'COSC 0170'])
    expect(typedCodes('BITE 131 / cosc 130')).toEqual(['BITE 131', 'COSC 130'])
    expect(typedCodes('COSC 00101')).toEqual(['COSC 00101'])
    for (const bad of ['', 'COSC', '130', 'not a code', 'COSC 130/hello']) expect(typedCodes(bad)).toBeNull()
  })

  it('adds a typed unit, stays open for the next, and refuses bad or repeated codes', async () => {
    const user = await openTeaching()
    await user.click(screen.getByRole('tab', { name: /^exams$/i }))
    await user.click(await screen.findByRole('button', { name: /add a unit/i }))
    const dialog = await screen.findByRole('dialog', { name: /add a unit/i })
    const code = within(dialog).getByLabelText(/unit code/i)
    const title = within(dialog).getByLabelText(/^title/i)
    const add = within(dialog).getByRole('button', { name: /^add$/i })

    await user.type(code, 'nonsense')
    await user.type(title, 'Anatomy')
    await user.click(add)
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/type a unit code/i)

    await user.clear(code)
    await user.type(code, 'nurs 111')
    await user.click(add)
    expect(await within(dialog).findByRole('status')).toHaveTextContent('NURS 111 added')
    expect(code).toHaveValue('')
    expect(title).toHaveValue('')
    expect(await screen.findByRole('cell', { name: 'Anatomy' })).toBeInTheDocument()

    await user.type(code, 'NURS111')
    await user.type(title, 'Again')
    await user.click(add)
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/already on your list/i)
    expect(screen.queryByRole('cell', { name: 'Again' })).not.toBeInTheDocument()
  })
})

describe('editing an uploaded paper', () => {
  it('takes the number of students for a paper nobody synced, and removes the uploaded list as a whole', async () => {
    const user = await openTeaching()
    await user.click(screen.getByRole('tab', { name: /^exams$/i }))
    await user.click((await screen.findAllByRole('button', { name: /upload exam list/i }))[0]!)
    const dialog = await screen.findByRole('dialog', { name: /upload your exam list/i })
    await user.upload(within(dialog).getByLabelText(/choose the \.docx file/i), new File(['x'], 'list.docx'))
    await within(dialog).findByText(/4 papers read/i)
    await user.click(within(dialog).getByRole('checkbox', { name: 'Include line 5' }))
    await user.click(within(dialog).getByRole('button', { name: /save 3 papers/i }))
    expect(await screen.findByText(/nobody has synced math 999/i)).toBeInTheDocument()

    // MATH 999 is the third paper; its Edit dialog starts with a guessed class, so only the number is typed.
    await user.click(screen.getAllByRole('button', { name: /^edit$/i })[2]!)
    const edit = await screen.findByRole('dialog', { name: /edit math 999/i })
    expect(within(edit).getByRole('textbox', { name: 'Programme' })).toHaveValue('MATH')
    expect(within(edit).getByRole('spinbutton', { name: 'Year' })).toHaveValue(9)
    const students = within(edit).getByRole('spinbutton', { name: 'Students' })
    await user.clear(students)
    await user.type(students, '40')
    await user.click(within(edit).getByRole('button', { name: /^save$/i }))
    await waitFor(() => expect(screen.queryByText(/nobody has synced math 999/i)).not.toBeInTheDocument())
    expect(within(screen.getByRole('row', { name: /math 999/i })).getByText('40')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /remove uploaded list/i }))
    await answerConfirm(user, /remove the uploaded exam list\?/i, /^remove list$/i)
    expect(await screen.findByText(/no papers yet/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /remove uploaded list/i })).not.toBeInTheDocument()
  })
})

describe('student numbers at a go', () => {
  it('enters many papers\' numbers on one screen, a pasted column filling the boxes below', async () => {
    const user = await openTeaching()
    await user.click(screen.getByRole('tab', { name: /^exams$/i }))
    await user.click((await screen.findAllByRole('button', { name: /upload exam list/i }))[0]!)
    const upload = await screen.findByRole('dialog', { name: /upload your exam list/i })
    await user.upload(within(upload).getByLabelText(/choose the \.docx file/i), new File(['x'], 'list.docx'))
    await within(upload).findByText(/4 papers read/i)
    await user.click(within(upload).getByRole('checkbox', { name: 'Include line 5' }))
    await user.click(within(upload).getByRole('button', { name: /save 3 papers/i }))
    expect(await screen.findByText(/nobody has synced math 999/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /enter student numbers/i }))
    const dialog = await screen.findByRole('dialog', { name: /enter student numbers/i })
    // Starts on the papers nobody synced; show them all, then paste two numbers into the first box.
    expect(within(dialog).getAllByRole('spinbutton')).toHaveLength(1)
    await user.click(within(dialog).getByRole('checkbox', { name: /only papers with no students/i }))
    const boxes = within(dialog).getAllByRole('spinbutton')
    await user.click(boxes[0]!)
    await user.paste('70\n33')
    expect(within(dialog).getAllByRole('spinbutton').map((b) => (b as HTMLInputElement).value).slice(0, 2)).toEqual(['70', '33'])
    await user.click(within(dialog).getByRole('button', { name: /save 2 numbers/i }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /enter student numbers/i })).not.toBeInTheDocument())
    // MATH 241 has two classes (changed under its Numbers); the boxes were MATH 446's and MATH 999's.
    expect(within(screen.getByRole('row', { name: /math 446/i })).getByText('70')).toBeInTheDocument()
    expect(within(screen.getByRole('row', { name: /math 999/i })).getByText('33')).toBeInTheDocument()
    expect(screen.queryByText(/nobody has synced math 999/i)).not.toBeInTheDocument()
  })
})

describe('invigilators before the draft', () => {
  it('names a paper\'s main invigilator before the Director shares a draft, and says a paper nobody synced still goes', async () => {
    const user = await openTeaching()
    await user.click(screen.getByRole('tab', { name: /^exams$/i }))
    await user.click((await screen.findAllByRole('button', { name: /upload exam list/i }))[0]!)
    const dialog = await screen.findByRole('dialog', { name: /upload your exam list/i })
    await user.upload(within(dialog).getByLabelText(/choose the \.docx file/i), new File(['x'], 'list.docx'))
    await within(dialog).findByText(/4 papers read/i)
    // Keep MATH 999 this time: nobody synced it, and it still goes to the Director.
    await user.click(within(dialog).getByRole('checkbox', { name: 'Include line 5' }))
    await user.click(within(dialog).getByRole('button', { name: /save 3 papers/i }))
    expect(await screen.findByText(/1 paper has no students known yet/i)).toBeInTheDocument()
    expect(screen.getByText(/nobody has synced math 999/i)).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: /invigilators/i }))
    expect(await screen.findByText(/you can name each paper's main invigilator now/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /publish invigilators/i })).toBeDisabled()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Main invigilator for MATH 241' }), 'tl-1')
    expect(await screen.findByText(/1 of 3 invigilators named/i)).toBeInTheDocument()
  })
})

describe('a group member\'s students from the groups dialog', () => {
  it('keeps 0 as 0, a typed share as typed, and a course in one group as the whole course', () => {
    expect(memberStudents('0', 2, false)).toBe(0)
    expect(memberStudents('45', 2, false)).toBe(45)
    expect(memberStudents('', 2, false)).toBeNull()
    expect(memberStudents(undefined, 1, false)).toBeNull()
    // A class kept free in the group (a B.A. option class in its class's common unit) stays 0.
    expect(memberStudents(undefined, 1, true)).toBe(0)
  })
})
