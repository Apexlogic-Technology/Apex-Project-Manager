import type { InvoiceStatus } from '../shared/types'

// One invoice row shape for the delivery workspace and the client portal, so
// both sides read the same fields (including whether it has been paid).
export interface InvoiceRow {
  id: string
  invoice_number: string
  project_id: string | null
  project_name: string | null
  service_id: string | null
  client_id: string | null
  client_name: string
  currency: string
  status: InvoiceStatus
  issue_date: string
  due_date: string | null
  tax_rate_bps: number
  subtotal_cents: string | number
  tax_cents: string | number
  total_cents: string | number
  notes: string | null
  paid_at: string | number | null
  payment_reference: string | null
  created_at: string | number
}

export const INVOICE_SELECT = `
  SELECT i.*, p.name AS project_name
  FROM invoices i
  LEFT JOIN projects p ON p.id = i.project_id AND p.owner_sub = i.owner_sub`

export const invoiceView = (row: InvoiceRow) => ({
  id: row.id,
  invoiceNumber: row.invoice_number,
  projectId: row.project_id,
  projectName: row.project_name ?? '',
  serviceId: row.service_id ?? null,
  clientName: row.client_name,
  currency: row.currency,
  status: row.status,
  issueDate: row.issue_date,
  dueDate: row.due_date,
  taxRateBps: Number(row.tax_rate_bps),
  subtotalCents: Number(row.subtotal_cents),
  taxCents: Number(row.tax_cents),
  totalCents: Number(row.total_cents),
  notes: row.notes,
  paidAt: row.paid_at === null || row.paid_at === undefined ? null : Number(row.paid_at),
  paymentReference: row.payment_reference ?? null,
  createdAt: Number(row.created_at),
})
