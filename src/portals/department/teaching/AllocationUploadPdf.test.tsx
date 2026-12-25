import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from '@/test/renderApp'

/** The allocation upload takes the PDF of an allocation as well as the Word document. */

async function openUpload() {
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
  return { user, dialog }
}

describe('allocation upload, PDF', () => {
  it('reads a PDF allocation alongside a Word one', async () => {
    const { user, dialog } = await openUpload()
    expect(within(dialog).getByText(/Word \.docx, or PDF/)).toBeInTheDocument()
    await user.upload(within(dialog).getByLabelText('Allocation documents'), [
      new File(['a'], 'DHUMANITIES.docx'),
      new File(['%PDF-1.4'], 'Clinical medicine allocation.pdf', { type: 'application/pdf' }),
    ])
    expect(await within(dialog).findByRole('heading', { name: 'Documents (2)' })).toBeInTheDocument()
    expect(within(dialog).getByText('Clinical medicine allocation.pdf')).toBeInTheDocument()
  })
})
