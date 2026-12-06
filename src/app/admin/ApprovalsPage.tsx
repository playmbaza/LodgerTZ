import { useMemo, useState } from 'react'
import { Kpi } from '../../components/Kpi'
import { Drawer } from '../../components/Drawer'
import { EmptyState } from '../../components/EmptyState'
import { StatusPill } from '../../components/StatusPill'
import { SkeletonKpiRow, SkeletonTable } from '../../components/Skeleton'
import { humanize } from '../../lib/format'

export type ApplicationRow = {
  id: string
  owner_name: string | null
  email: string | null
  phone: string | null
  lodge_name: string | null
  region: string | null
  district: string | null
  council: string | null
  ward: string | null
  street: string | null
  tin: string | null
  license_no: string | null
  status: string
  submitted_at: string | null
  review_reason: string | null
  created_at: string | null
}

export type DocumentRow = {
  id: string
  application_id: string
  document_kind: string
  object_name: string
  verification_status: string
}

export type Decision = 'APPROVE' | 'REJECT' | 'NEEDS_CORRECTION'

const decisionCopy: Record<Decision, { label: string; noun: string }> = {
  APPROVE: { label: 'Approve application', noun: 'approval' },
  NEEDS_CORRECTION: { label: 'Request correction', noun: 'correction request' },
  REJECT: { label: 'Reject application', noun: 'rejection' }
}

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString() : '—'
}

export function ApprovalsPage({ applications, documents, pending, error, busy, onDecide, onReviewDocument, onOpenDocument }: {
  applications: ApplicationRow[] | undefined
  documents: DocumentRow[] | undefined
  pending: boolean
  error: string | null
  busy: boolean
  onDecide: (applicationId: string, decision: Decision, reason: string) => Promise<boolean>
  onReviewDocument: (documentId: string, status: 'VERIFIED' | 'REJECTED', reason: string) => Promise<boolean>
  onOpenDocument: (objectName: string) => Promise<void>
}) {
  const all = useMemo(() => applications ?? [], [applications])
  const docs = useMemo(() => documents ?? [], [documents])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [decision, setDecision] = useState<Decision | null>(null)
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [docReview, setDocReview] = useState<{ id: string; status: 'VERIFIED' | 'REJECTED' } | null>(null)
  const [docReason, setDocReason] = useState('')

  const selected = all.find((application) => application.id === selectedId) ?? null
  const selectedDocs = docs.filter((document) => document.application_id === selectedId)
  const pendingDocs = (applicationId: string) => docs.filter((document) => document.application_id === applicationId && document.verification_status === 'PENDING').length
  const countStatus = (status: string) => all.filter((application) => application.status === status).length

  const close = () => {
    setSelectedId(null)
    setDecision(null)
    setReason('')
    setConfirmed(false)
    setDocReview(null)
    setDocReason('')
  }

  const submitDecision = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selected || !decision || !confirmed || reason.trim().length < 3) return
    const saved = await onDecide(selected.id, decision, reason.trim())
    if (saved) close()
  }

  const submitDocReview = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!docReview || docReason.trim().length < 3) return
    const saved = await onReviewDocument(docReview.id, docReview.status, docReason.trim())
    if (saved) {
      setDocReview(null)
      setDocReason('')
    }
  }

  return <>
    {pending
      ? <SkeletonKpiRow count={3} />
      : <div className="kpi-grid">
        <Kpi label="Awaiting verification" value={String(countStatus('PENDING_VERIFICATION'))} tone="warning" />
        <Kpi label="Awaiting approval" value={String(countStatus('PENDING_APPROVAL'))} tone="warning" />
        <Kpi label="Needs correction" value={String(countStatus('NEEDS_CORRECTION'))} />
      </div>}

    {error && <p className="form-error" role="alert">{error}</p>}

    <section className="panel">
      <h2 className="panel-title">Owner applications</h2>
      {pending
        ? <SkeletonTable columns={3} />
        : all.length === 0
          ? <EmptyState title="No applications waiting" description="New lodge owner applications appear here when they are submitted." />
          : <div className="application-list">
            {all.map((application) => <button key={application.id} type="button" className="application-card" onClick={() => { close(); setSelectedId(application.id) }}>
              <span className="application-main">
                <b>{application.lodge_name ?? 'Unnamed lodge'}</b>
                <small>{application.owner_name ?? 'Unknown owner'} · {[application.region, application.district].filter(Boolean).join(' · ') || 'No location'}</small>
                <small>Submitted {formatDate(application.submitted_at ?? application.created_at)}</small>
              </span>
              <span className="application-side">
                <StatusPill value={application.status} />
                <small>{pendingDocs(application.id)} documents to review</small>
              </span>
            </button>)}
          </div>}
    </section>

    {selected && <Drawer eyebrow="Owner application" title={selected.lodge_name ?? 'Application'} onClose={close}>
      <div className="drawer-section">
        <StatusPill value={selected.status} />
        <dl className="detail-list">
          <div><dt>Owner</dt><dd>{selected.owner_name ?? 'Not recorded'}</dd></div>
          <div><dt>Email</dt><dd>{selected.email ?? 'Not recorded'}</dd></div>
          <div><dt>Phone</dt><dd>{selected.phone ?? 'Not recorded'}</dd></div>
          <div><dt>TIN</dt><dd>{selected.tin ?? 'Not recorded'}</dd></div>
          <div><dt>Licence number</dt><dd>{selected.license_no ?? 'Not recorded'}</dd></div>
          <div><dt>Location</dt><dd>{[selected.region, selected.district, selected.council, selected.ward, selected.street].filter(Boolean).join(' · ') || 'Not recorded'}</dd></div>
          <div><dt>Submitted</dt><dd>{formatDate(selected.submitted_at ?? selected.created_at)}</dd></div>
          {selected.review_reason && <div><dt>Last review note</dt><dd>{selected.review_reason}</dd></div>}
        </dl>
      </div>

      <div className="drawer-section">
        <h3 className="section-title">Documents</h3>
        {selectedDocs.length === 0
          ? <p className="muted-text">No documents were uploaded with this application.</p>
          : <ul className="doc-list">
            {selectedDocs.map((document) => <li key={document.id} className="doc-row">
              <div>
                <b>{humanize(document.document_kind)}</b>
                <div><StatusPill value={document.verification_status} /></div>
              </div>
              <div className="doc-actions">
                <button type="button" className="secondary" disabled={busy} onClick={() => void onOpenDocument(document.object_name)}>Open</button>
                {document.verification_status === 'PENDING' && <>
                  <button type="button" className="secondary" disabled={busy} onClick={() => { setDocReview({ id: document.id, status: 'VERIFIED' }); setDocReason('') }}>Verify</button>
                  <button type="button" className="secondary" disabled={busy} onClick={() => { setDocReview({ id: document.id, status: 'REJECTED' }); setDocReason('') }}>Reject</button>
                </>}
              </div>
            </li>)}
          </ul>}

        {docReview && <form className="form-stack doc-review" onSubmit={(event) => void submitDocReview(event)} noValidate>
          <label>{docReview.status === 'VERIFIED' ? 'Reason for verifying this document' : 'Reason for rejecting this document'}
            <textarea value={docReason} onChange={(event) => setDocReason(event.target.value)} minLength={3} maxLength={500} required />
          </label>
          <div className="doc-actions">
            <button type="submit" className="primary" disabled={busy || docReason.trim().length < 3}>{busy ? 'Saving…' : 'Confirm'}</button>
            <button type="button" className="secondary" onClick={() => setDocReview(null)}>Cancel</button>
          </div>
        </form>}
      </div>

      <div className="drawer-section">
        <h3 className="section-title">Decision</h3>
        {!decision && <div className="decision-buttons">
          <button type="button" className="primary" disabled={busy} onClick={() => setDecision('APPROVE')}>Approve</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => setDecision('NEEDS_CORRECTION')}>Request correction</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => setDecision('REJECT')}>Reject</button>
        </div>}
        {decision && <form className="form-stack" onSubmit={(event) => void submitDecision(event)} noValidate>
          <p className="decision-title">{decisionCopy[decision].label}</p>
          <label>Decision reason
            <textarea value={reason} onChange={(event) => setReason(event.target.value)} minLength={3} maxLength={500} required placeholder="Explain the decision so the owner understands next steps" />
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            I reviewed the application and its documents, and I confirm this {decisionCopy[decision].noun}.
          </label>
          <div className="doc-actions">
            <button type="submit" className="primary" disabled={busy || !confirmed || reason.trim().length < 3}>{busy ? 'Saving…' : 'Confirm decision'}</button>
            <button type="button" className="secondary" onClick={() => { setDecision(null); setConfirmed(false); setReason('') }}>Cancel</button>
          </div>
        </form>}
      </div>
    </Drawer>}
  </>
}
