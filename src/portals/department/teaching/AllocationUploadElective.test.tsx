import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { renderApp } from '@/test/renderApp'
import { server } from '@/test/setup'
import { ALLOCATION_REVIEW } from '@/mocks/teaching'

/**
 * A unit the document lists under "ELECTIVES: CHOOSE ONE" comes back from the read with its classes'
 * elective list; the upload sends it back when saving, so the Generator may teach the list's units
 * at one time for those classes.
 */
describe('allocation upload, electives', () => {
  it("sends each class's elective list back when saving", async () => {
    const [unit, ...rest] = ALLOCATION_REVIEW.units
    const tagged = { ...unit!, groups: unit!.groups.map((g, i) => (i === 0 ? { ...g, members: g.members.map((m) => ({ ...m, elective: 'c1|option|PHYS|1' })) } : g)) }
    server.use(http.post('*/departments/teaching/allocation/read', () =>
      HttpResponse.json({ success: true, data: { ...ALLOCATION_REVIEW, units: [tagged, ...rest] } })))
    let sent: { units: Array<{ groups: Array<{ members: Array<{ elective?: string | null }> }> }> } | null = null
    server.use(http.post('*/departments/teaching/allocation', async ({ request }) => {
      sent = (await request.json()) as typeof sent
      return HttpResponse.json({ success: true, data: { courses: { created: 0, updated: 0, removed: 0 }, lecturers: { created: 0, reused: 0 }, units: { created: 0, updated: 0, removed: 0, kept: [] }, groups: 0 } })
    }))

    const user = userEvent.setup()
    renderApp('/oversight')
    await screen.findByRole('heading', { name: /staff sign-in/i })
    await user.type(screen.getByLabelText(/^email$/i), 'g.mutiso@university.edu')
    await user.type(screen.getByLabelText(/^password$/i), 'password')
    await user.click(screen.getByRole('button', { name: /sign in/i }))
    await screen.findByText('82.3%')
    await user.click(screen.getAllByRole('link', { name: /^teaching$/i })[0]!)
    await screen.findByText('COSC 103')
    await user.click(screen.getByRole('button', { name: /upload allocation document/i }))
    const dialog = await screen.findByRole('dialog', { name: /upload allocation document/i })
    await user.upload(within(dialog).getByLabelText('Allocation documents'), new File(['x'], 'DBSC.docx'))
    await user.click(await within(dialog).findByRole('button', { name: /save 1 unit/i }))

    await waitFor(() => expect(sent).not.toBeNull())
    const groups = sent!.units[0]!.groups
    expect(groups[0]!.members.every((m) => m.elective === 'c1|option|PHYS|1')).toBe(true)
    expect(groups.slice(1).flatMap((g) => g.members).every((m) => m.elective === null)).toBe(true)
  })
})
