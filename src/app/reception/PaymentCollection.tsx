import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Printer, ReceiptText, WalletCards } from 'lucide-react'
import { getSupabaseError, supabase } from '../../lib/supabase'
import { Drawer } from '../../components/Drawer'
import { EmptyState } from '../../components/EmptyState'
import { SelectField, SubmitButton, TextField } from '../../components/FormField'
import { Kpi } from '../../components/Kpi'
import { SkeletonKpiRow, SkeletonTable } from '../../components/Skeleton'
import { shortId } from '../../lib/format'
import {
  bookedValueOf, collectionError, formatWholeTzs, PAYMENT_METHODS, reuseOrStartAttempt, stayBalances,
  type PaymentAttempt
} from '../../lib/payments'

type StayRow = { id: string; room_id: string; guest_id: string; rate: number; nights: number; check_in: string; check_out: string | null }
type RoomRow = { id: string; number: string }
type GuestRow = { id: string; full_name: string }
type PaymentRow = { id: string; stay_id: string; amount: number; method: string; received_at: string }
type ReceiptRow = { id: string; payment_id: string; receipt_code: string; created_at: string }

type ReceiptData = {
  lodgeName: string
  code: string
  issuedAt: string
  guestName: string
  roomNumber: string
  bookedValue: number
  paidToDate: number
  balance: number
  amount: number
  method: string
}

/** Loads the stays, payments, receipts and names needed for balances and receipts. Keys are separate from other pages so cached shapes never clash. */
function useReceptionLedger(lodgeId: string) {
  const staysQuery = useQuery({
    queryKey: ['reception-stays', lodgeId],
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('stays')
        .select('id,room_id,guest_id,rate,nights,check_in,check_out')
        .eq('lodge_id', lodgeId).order('check_in', { ascending: false })
      if (error) throw error
      return data as StayRow[]
    }
  })
  const roomsQuery = useQuery({
    queryKey: ['reception-rooms', lodgeId],
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('rooms').select('id,number').eq('lodge_id', lodgeId)
      if (error) throw error
      return data as RoomRow[]
    }
  })
  const paymentsQuery = useQuery({
    queryKey: ['reception-payments', lodgeId],
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('payments')
        .select('id,stay_id,amount,method,received_at')
        .eq('lodge_id', lodgeId).order('received_at', { ascending: false })
      if (error) throw error
      return data as PaymentRow[]
    }
  })
  const receiptsQuery = useQuery({
    queryKey: ['reception-receipts', lodgeId],
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('receipts').select('id,payment_id,receipt_code,created_at').eq('lodge_id', lodgeId)
      if (error) throw error
      return data as ReceiptRow[]
    }
  })
  const guestIds = [...new Set((staysQuery.data ?? []).map((stay) => stay.guest_id))].sort()
  const guestsQuery = useQuery({
    queryKey: ['reception-guests', lodgeId, guestIds.join(',')],
    enabled: guestIds.length > 0,
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.from('guests').select('id,full_name').in('id', guestIds)
      if (error) throw error
      return data as GuestRow[]
    }
  })
  const lodgeQuery = useQuery({
    queryKey: ['reception-lodge', lodgeId],
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data } = await supabase.from('lodges').select('id,name').eq('id', lodgeId).maybeSingle()
      return (data as { id: string; name: string } | null)?.name ?? 'Lodge'
    }
  })
  return { staysQuery, roomsQuery, paymentsQuery, receiptsQuery, guestsQuery, lodgeQuery }
}

function useInvalidateLedger(lodgeId: string) {
  const queryClient = useQueryClient()
  return () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['reception-stays', lodgeId] }),
    queryClient.invalidateQueries({ queryKey: ['reception-payments', lodgeId] }),
    queryClient.invalidateQueries({ queryKey: ['reception-receipts', lodgeId] }),
    queryClient.invalidateQueries({ queryKey: ['supabase-payments', lodgeId] }),
    queryClient.invalidateQueries({ queryKey: ['supabase-dashboard'] })
  ])
}

function buildReceipt(input: {
  lodgeName: string
  receipt: { receipt_code: string; created_at: string }
  payment: PaymentRow
  stay: StayRow
  guestName: string
  roomNumber: string
  payments: PaymentRow[]
}): ReceiptData {
  const bookedValue = bookedValueOf(input.stay)
  // Balance as at this payment: everything received up to and including it, each payment counted once.
  const known = new Map(input.payments.map((item) => [item.id, item]))
  known.set(input.payment.id, input.payment)
  const paidToDate = [...known.values()]
    .filter((item) => item.stay_id === input.stay.id && item.received_at <= input.payment.received_at)
    .reduce((sum, item) => sum + Number(item.amount), 0)
  return {
    lodgeName: input.lodgeName,
    code: input.receipt.receipt_code,
    issuedAt: input.receipt.created_at,
    guestName: input.guestName,
    roomNumber: input.roomNumber,
    bookedValue,
    paidToDate,
    balance: Math.max(0, bookedValue - paidToDate),
    amount: Number(input.payment.amount),
    method: input.payment.method
  }
}

function ReceiptSheet({ receipt }: { receipt: ReceiptData }) {
  return (
    <article className="receipt-print-area" aria-label={`Receipt ${receipt.code}`}>
      <header className="receipt-head">
        <p className="receipt-lodge">{receipt.lodgeName}</p>
        <p className="receipt-title">Payment receipt</p>
        <p className="receipt-code">{receipt.code}</p>
      </header>
      <dl className="receipt-lines">
        <div><dt>Date</dt><dd>{new Date(receipt.issuedAt).toLocaleString()}</dd></div>
        <div><dt>Guest</dt><dd>{receipt.guestName}</dd></div>
        <div><dt>Room</dt><dd>{receipt.roomNumber}</dd></div>
        <div><dt>Booked value</dt><dd>{formatWholeTzs(receipt.bookedValue)}</dd></div>
        <div><dt>Paid to date</dt><dd>{formatWholeTzs(receipt.paidToDate)}</dd></div>
        <div><dt>Balance</dt><dd>{formatWholeTzs(receipt.balance)}</dd></div>
      </dl>
      <div className="receipt-amount">
        <span>Received · {receipt.method}</span>
        <strong>{formatWholeTzs(receipt.amount)}</strong>
      </div>
      <footer className="receipt-foot">Internal payment receipt. This is not an official fiscal receipt.</footer>
    </article>
  )
}

type CollectRow = { stayId: string; guestName: string; roomNumber: string; bookedValue: number; paid: number; balance: number }

export function ReceptionPaymentsPage({ lodgeId }: { lodgeId: string }) {
  const ledger = useReceptionLedger(lodgeId)
  const [collectingStayId, setCollectingStayId] = useState<string | null>(null)
  const invalidate = useInvalidateLedger(lodgeId)

  const stays = useMemo(() => ledger.staysQuery.data ?? [], [ledger.staysQuery.data])
  const payments = useMemo(() => ledger.paymentsQuery.data ?? [], [ledger.paymentsQuery.data])
  const balances = useMemo(() => stayBalances(stays, payments), [stays, payments])
  const roomNumbers = new Map((ledger.roomsQuery.data ?? []).map((room) => [room.id, room.number]))
  const guestNames = new Map((ledger.guestsQuery.data ?? []).map((guest) => [guest.id, guest.full_name]))
  const rows: CollectRow[] = stays.map((stay, index) => ({
    stayId: stay.id,
    guestName: guestNames.get(stay.guest_id) ?? 'Guest record',
    roomNumber: roomNumbers.get(stay.room_id) ?? shortId(stay.room_id),
    bookedValue: balances[index].bookedValue,
    paid: balances[index].paid,
    balance: balances[index].balance
  }))
  const collecting = rows.find((row) => row.stayId === collectingStayId) ?? null
  const outstanding = rows.filter((row) => row.balance > 0).sort((a, b) => b.balance - a.balance)
  const outstandingTotal = outstanding.reduce((sum, row) => sum + row.balance, 0)
  const collectedTotal = payments.reduce((sum, payment) => sum + Number(payment.amount), 0)
  const loadError = ledger.staysQuery.error ?? ledger.paymentsQuery.error ?? ledger.roomsQuery.error ?? ledger.guestsQuery.error
  const pending = ledger.staysQuery.isPending || ledger.paymentsQuery.isPending
  // A disabled query reports pending, so only wait on guests when there are guests to load.
  const guestsPending = stays.length > 0 && ledger.guestsQuery.isPending

  return <>
    <div className="section-heading"><div><p className="eyebrow">Authorized lodge</p><h2>Payments and balances</h2></div></div>
    {loadError && <p className="form-error" role="alert">{getSupabaseError(loadError)}</p>}
    {pending ? <SkeletonKpiRow count={3} /> : <div className="kpi-grid">
      <Kpi label="Outstanding balances" value={formatWholeTzs(outstandingTotal)} tone={outstandingTotal > 0 ? 'warning' : 'positive'} />
      <Kpi label="Stays with a balance" value={String(outstanding.length)} />
      <Kpi label="Collected to date" value={formatWholeTzs(collectedTotal)} note="All recorded payments" />
    </div>}
    <article className="panel">
      <div className="panel-head"><h3>Outstanding balances</h3><span className="access-note">Largest first</span></div>
      {pending || guestsPending ? <SkeletonTable columns={6} /> : outstanding.length === 0 ? (
        <EmptyState title="No outstanding balances" description="Every stay at this lodge is fully paid." />
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Guest</th><th>Room</th><th>Booked</th><th>Paid</th><th>Balance</th><th><span className="sr-only">Action</span></th></tr></thead>
          <tbody>{outstanding.map((row) => (
            <tr key={row.stayId}>
              <td><b>{row.guestName}</b></td>
              <td>{row.roomNumber}</td>
              <td>{formatWholeTzs(row.bookedValue)}</td>
              <td>{formatWholeTzs(row.paid)}</td>
              <td><strong>{formatWholeTzs(row.balance)}</strong></td>
              <td><button type="button" className="secondary" onClick={() => setCollectingStayId(row.stayId)}><WalletCards size={16} aria-hidden="true" /> Collect payment</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </article>
    {collecting && <CollectPaymentDrawer
      key={collecting.stayId}
      row={collecting}
      onClose={() => setCollectingStayId(null)}
      onChanged={invalidate}
      buildReceiptFor={(payment, receipt) => {
        const stay = stays.find((item) => item.id === payment.stay_id)
        if (!stay) return null
        return buildReceipt({
          lodgeName: ledger.lodgeQuery.data ?? 'Lodge',
          receipt, payment, stay,
          guestName: collecting.guestName, roomNumber: collecting.roomNumber,
          payments
        })
      }}
    />}
  </>
}

function CollectPaymentDrawer({ row, onClose, onChanged, buildReceiptFor }: {
  row: CollectRow
  onClose: () => void
  onChanged: () => Promise<unknown>
  buildReceiptFor: (payment: PaymentRow, receipt: ReceiptRow) => ReceiptData | null
}) {
  const [amountText, setAmountText] = useState(String(row.balance))
  const [method, setMethod] = useState<string>(PAYMENT_METHODS[0])
  const [attempt, setAttempt] = useState<PaymentAttempt | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [paymentId, setPaymentId] = useState<string | null>(null)
  const [receiptAttempt, setReceiptAttempt] = useState<{ id: string; paymentId: string } | null>(null)
  const [receipt, setReceipt] = useState<ReceiptData | null>(null)
  const [amountPaid, setAmountPaid] = useState(0)

  const receiptPending = paymentId !== null && receipt === null
  // While a payment attempt is unresolved, its amount and method stay fixed so the retry is the same payment.
  const locked = attempt !== null || busy

  const createReceipt = async (payment: string) => {
    if (!supabase) throw new Error('Supabase is not configured.')
    const request = receiptAttempt?.paymentId === payment ? receiptAttempt : { id: crypto.randomUUID(), paymentId: payment }
    setReceiptAttempt(request)
    const { data, error: receiptError } = await supabase.rpc('create_internal_receipt', { p_payment: payment, p_request: request.id })
    if (receiptError) throw receiptError
    const { data: receiptRow, error: rowError } = await supabase.from('receipts').select('id,payment_id,receipt_code,created_at').eq('id', data as string).single()
    if (rowError) throw rowError
    const { data: paymentRow, error: paymentError } = await supabase.from('payments').select('id,stay_id,amount,method,received_at').eq('id', payment).single()
    if (paymentError) throw paymentError
    const built = buildReceiptFor(paymentRow as PaymentRow, receiptRow as ReceiptRow)
    if (!built) throw new Error('The stay for this payment could not be found.')
    setReceipt(built)
    await onChanged()
  }

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) { setError('Supabase is not configured.'); return }
    setError(null)
    if (paymentId) {
      // The payment is already recorded; only its receipt is outstanding. Balance checks no longer apply.
      setBusy(true)
      try {
        await createReceipt(paymentId)
      } catch (requestError) {
        setError(getSupabaseError(requestError))
      } finally {
        setBusy(false)
      }
      return
    }
    const amount = Number(amountText)
    const validation = collectionError(amount, row.balance)
    if (validation) { setError(validation); return }
    const next = reuseOrStartAttempt(attempt, { stayId: row.stayId, amount, method })
    setAttempt(next)
    setBusy(true)
    try {
      const { data, error: paymentError } = await supabase.rpc('record_partial_payment', {
        p_stay: next.stayId, p_amount: next.amount, p_method: next.method, p_request: next.id
      })
      if (paymentError) throw paymentError
      if (!data) throw new Error('The payment was not recorded. Check the balance and try again.')
      setPaymentId(data as string)
      setAmountPaid(amount)
      setAttempt(null)
      await onChanged()
      await createReceipt(data as string)
    } catch (requestError) {
      setError(getSupabaseError(requestError))
    } finally {
      setBusy(false)
    }
  }

  if (receipt) {
    return (
      <Drawer eyebrow={`Room ${row.roomNumber}`} title="Payment recorded" onClose={onClose} footer={<>
        <button type="button" className="secondary" onClick={() => window.print()}><Printer size={16} aria-hidden="true" /> Print receipt</button>
        <button type="button" className="primary" onClick={onClose}>Done</button>
      </>}>
        <p className="drawer-note">Payment of {formatWholeTzs(amountPaid)} recorded. The balance has been updated.</p>
        <ReceiptSheet receipt={receipt} />
      </Drawer>
    )
  }

  return (
    <Drawer
      eyebrow={`Room ${row.roomNumber} · ${row.guestName}`}
      title="Collect payment"
      onClose={onClose}
      footer={<>
        <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        <SubmitButton busy={busy} form="collect-form" className="primary" idle={receiptPending ? 'Create receipt' : 'Record payment'} pending="Saving…" />
      </>}
    >
      <div className="drawer-total"><span>Outstanding balance</span><strong>{formatWholeTzs(row.balance)}</strong></div>
      <form id="collect-form" className="form-grid" onSubmit={(event) => void submit(event)}>
        <TextField
          name="amount" type="number" inputMode="numeric" min={1} max={row.balance} step={1}
          label="Amount received (TZS)" value={amountText} disabled={locked || receiptPending}
          onChange={(event) => setAmountText(event.target.value)}
          hint={`Up to ${formatWholeTzs(row.balance)}`}
        />
        <SelectField
          name="method" label="Payment method" options={[...PAYMENT_METHODS]} value={method}
          disabled={locked || receiptPending} onChange={(event) => setMethod(event.target.value)}
        />
      </form>
      {receiptPending && <p className="field-hint" role="status">The payment is recorded. Create its receipt to finish.</p>}
      {attempt && !receiptPending && <p className="field-hint" role="status">This payment is unconfirmed. Retrying sends the same payment. Use Refresh if you want to start again.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {attempt && !busy && <button type="button" className="secondary" onClick={() => { setAttempt(null); setError(null); void onChanged() }}>Refresh and start again</button>}
    </Drawer>
  )
}

export function ReceiptsPage({ lodgeId }: { lodgeId: string }) {
  const ledger = useReceptionLedger(lodgeId)
  const invalidate = useInvalidateLedger(lodgeId)
  const [viewing, setViewing] = useState<ReceiptData | null>(null)
  const [creatingFor, setCreatingFor] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const stays = ledger.staysQuery.data ?? []
  const payments = ledger.paymentsQuery.data ?? []
  const receipts = ledger.receiptsQuery.data ?? []
  const roomNumbers = new Map((ledger.roomsQuery.data ?? []).map((room) => [room.id, room.number]))
  const guestNames = new Map((ledger.guestsQuery.data ?? []).map((guest) => [guest.id, guest.full_name]))
  const receiptByPayment = new Map(receipts.map((receipt) => [receipt.payment_id, receipt]))
  const loadError = ledger.paymentsQuery.error ?? ledger.receiptsQuery.error ?? ledger.staysQuery.error
  const lodgeName = ledger.lodgeQuery.data ?? 'Lodge'

  const openReceipt = (payment: PaymentRow, receipt: ReceiptRow) => {
    const stay = stays.find((item) => item.id === payment.stay_id)
    if (!stay) { setActionError('The stay for this payment could not be found.'); return }
    setViewing(buildReceipt({
      lodgeName, receipt, payment, stay,
      guestName: guestNames.get(stay.guest_id) ?? 'Guest record',
      roomNumber: roomNumbers.get(stay.room_id) ?? shortId(stay.room_id),
      payments
    }))
  }

  const createReceipt = async (payment: PaymentRow) => {
    if (!supabase) return
    setCreatingFor(payment.id)
    setActionError(null)
    try {
      const { data, error } = await supabase.rpc('create_internal_receipt', { p_payment: payment.id, p_request: crypto.randomUUID() })
      if (error) throw error
      const { data: receiptRow, error: rowError } = await supabase.from('receipts').select('id,payment_id,receipt_code,created_at').eq('id', data as string).single()
      if (rowError) throw rowError
      await invalidate()
      openReceipt(payment, receiptRow as ReceiptRow)
    } catch (requestError) {
      setActionError(getSupabaseError(requestError))
    } finally {
      setCreatingFor(null)
    }
  }

  return <>
    <div className="section-heading"><div><p className="eyebrow">Authorized lodge</p><h2>Receipts</h2></div></div>
    {loadError && <p className="form-error" role="alert">{getSupabaseError(loadError)}</p>}
    {actionError && <p className="form-error" role="alert">{actionError}</p>}
    <article className="panel">
      <div className="panel-head"><h3>Payments</h3><span className="access-note">Newest first · internal receipts only</span></div>
      {ledger.paymentsQuery.isPending || ledger.receiptsQuery.isPending || ledger.staysQuery.isPending ? <SkeletonTable columns={6} /> : payments.length === 0 ? (
        <EmptyState title="No payments yet" description="Payments collected at check-in or from the payments page appear here." />
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Date</th><th>Guest</th><th>Room</th><th>Method</th><th>Amount</th><th>Receipt</th><th><span className="sr-only">Action</span></th></tr></thead>
          <tbody>{payments.map((payment) => {
            const stay = stays.find((item) => item.id === payment.stay_id)
            const receipt = receiptByPayment.get(payment.id)
            return <tr key={payment.id}>
              <td>{new Date(payment.received_at).toLocaleString()}</td>
              <td>{stay ? guestNames.get(stay.guest_id) ?? 'Guest record' : 'Guest record'}</td>
              <td>{stay ? roomNumbers.get(stay.room_id) ?? shortId(stay.room_id) : '—'}</td>
              <td>{payment.method}</td>
              <td>{formatWholeTzs(Number(payment.amount))}</td>
              <td>{receipt ? <code>{receipt.receipt_code}</code> : <span className="access-note">Not created</span>}</td>
              <td>{receipt
                ? <button type="button" className="secondary" onClick={() => openReceipt(payment, receipt)}><ReceiptText size={16} aria-hidden="true" /> View and print</button>
                : <button type="button" className="secondary" disabled={creatingFor === payment.id} onClick={() => void createReceipt(payment)}>{creatingFor === payment.id ? 'Creating…' : 'Create receipt'}</button>}
              </td>
            </tr>
          })}</tbody>
        </table></div>
      )}
    </article>
    {viewing && <Drawer eyebrow="Internal receipt" title={viewing.code} onClose={() => setViewing(null)} footer={<>
      <button type="button" className="secondary" onClick={() => setViewing(null)}>Close</button>
      <button type="button" className="primary" onClick={() => window.print()}><Printer size={16} aria-hidden="true" /> Print receipt</button>
    </>}>
      <ReceiptSheet receipt={viewing} />
    </Drawer>}
  </>
}
