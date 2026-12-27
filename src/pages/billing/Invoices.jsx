import React, { useState, useEffect, useCallback } from 'react';
import { Receipt, Search, Package, LayoutGrid, LayoutList, FileText, CheckCircle2, MessageSquare } from 'lucide-react';
import { api } from '../../api';
import { useWs } from '../../contexts/WebSocketContext';
import { useToast } from '../../components/ToastContext';
import AppModal from '../../components/AppModal';
import Pagination from '../../components/Pagination';
import PremiumLoader from '../../components/PremiumLoader';
import InvoiceTemplate from '../../components/InvoiceTemplate';
import './Invoices.css';

const Invoices = () => {
  const toast = useToast();
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [waTargetInvoice, setWaTargetInvoice] = useState(null);
  const [waPhone, setWaPhone] = useState('');
  const [waSending, setWaSending] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [viewMode, setViewMode] = useState('list'); // 'list' | 'card'
  const ITEMS_PER_PAGE = 12;

  const fetchInvoices = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getInvoices();
      setInvoices(data);
    } catch (err) {
      console.error('Failed to load invoices:', err.message);
    }
    setLoading(false);
  }, []);

  // Real-time invoice updates via WebSocket
  const { on } = useWs();
  useEffect(() => {
    const unsub = on('invoices', (event, data) => {
      // On any invoice change, refresh the full list since invoices have complex populated data
      if (['created', 'updated', 'deleted', 'items_created'].includes(event)) {
        fetchInvoices();
      }
    });
    return unsub;
  }, [on, fetchInvoices]);

  useEffect(() => {
    fetchInvoices();
  }, [fetchInvoices]);

  const filteredInvoices = invoices.filter(inv =>
    inv.id.toString().includes(searchTerm) ||
    (inv.customer_name && inv.customer_name.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  const paginatedInvoices = filteredInvoices.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE
  );

  const handleSearchChange = (e) => {
    setSearchTerm(e.target.value);
    setCurrentPage(1);
  };

  const openWhatsAppModal = (inv) => {
    setWaTargetInvoice(inv);
    setWaPhone(inv.customer_phone || '');
  };

  const handleVerifyPayment = async (inv) => {
    try {
      const res = await api.verifyInvoicePayment(inv.id, {
        customer_phone: inv.customer_phone || undefined,
      });
      setInvoices((prev) => prev.map((i) => (i.id === inv.id ? { ...i, ...res.invoice } : i)));
      const waNote = res.whatsapp?.sent
        ? 'Payment verified & WhatsApp confirmation sent'
        : `Payment verified (WhatsApp: ${res.whatsapp?.note || res.whatsapp?.status || 'skipped'})`;
      toast.success(waNote);
    } catch (err) {
      toast.error('Verify failed: ' + err.message);
    }
  };

  const handleSendWhatsApp = async (mode) => {
    if (!waTargetInvoice) return;
    if (!waPhone.trim()) {
      toast.error('Enter customer WhatsApp phone number');
      return;
    }
    setWaSending(true);
    try {
      const res = mode === 'verify'
        ? await api.verifyInvoicePayment(waTargetInvoice.id, { customer_phone: waPhone.trim() })
        : await api.sendInvoiceWhatsApp(waTargetInvoice.id, { phone: waPhone.trim(), mode });
      setInvoices((prev) => prev.map((i) => (i.id === waTargetInvoice.id ? { ...i, ...res.invoice } : i)));
      if (res.whatsapp?.sent) {
        toast.success('WhatsApp notification sent!');
      } else {
        toast.warning(`Saved, but WhatsApp not sent: ${res.whatsapp?.note || res.whatsapp?.status}`);
      }
      setWaTargetInvoice(null);
    } catch (err) {
      toast.error(err.message);
    }
    setWaSending(false);
  };

  // ── Detail / Download View ───────────────────────────────────────────────
  if (selectedInvoice) {
    return (
      <InvoiceTemplate
        invoice={selectedInvoice}
        onBack={() => setSelectedInvoice(null)}
        backLabel="Back to History"
      />
    );
  }

  // ── List View ────────────────────────────────────────────────────────────
  return (
    <div className="invoices-layout animate-fade-in">
      <div className="glass-panel invoices-container">

        {/* Header */}
        <div className="invoices-header">
          <div>
            <h2>Invoice History</h2>
            <p className="text-muted">View all past transactions and receipts.</p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
            <div className="inv-search-box">
              <Search size={16} className="inv-search-icon" />
              <input
                type="text"
                placeholder="Search by ID or Customer..."
                className="inv-search-input"
                value={searchTerm}
                onChange={handleSearchChange}
              />
            </div>
            {/* View toggle */}
            <div className="prod-view-toggle">
              <button className={`prod-view-btn ${viewMode === 'list' ? 'prod-view-btn--active' : ''}`}
                onClick={() => setViewMode('list')} title="List view">
                <LayoutList size={15} />
              </button>
              <button className={`prod-view-btn ${viewMode === 'card' ? 'prod-view-btn--active' : ''}`}
                onClick={() => setViewMode('card')} title="Card view">
                <LayoutGrid size={15} />
              </button>
            </div>
          </div>
        </div>

        {/* Column labels — list only */}
        {!loading && filteredInvoices.length > 0 && viewMode === 'list' && (
          <div className="inv-list-header">
            <span className="inv-col-id">Invoice</span>
            <span className="inv-col-items">Items</span>
            <span className="inv-col-date">Date</span>
            <span className="inv-col-amount">Amount</span>
            <span className="inv-col-action"></span>
          </div>
        )}

        {/* List / Card */}
        {loading ? (
          <div style={{ padding: '3rem 0' }}>
            <PremiumLoader text="Loading Invoices..." />
          </div>
        ) : (
          <>
            {/* ── LIST VIEW ── */}
            {viewMode === 'list' && (
              <div className="invoices-list">
                {filteredInvoices.length === 0 ? (
                  <div className="empty-invoices">
                    <Receipt size={48} className="text-muted" />
                    <p>No invoices found.</p>
                  </div>
                ) : (
                  paginatedInvoices.map(invoice => (
                    <div key={invoice.id} className="inv-row">
                      <div className="inv-col-id">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                          <span className="inv-id-badge">INV-{invoice.id.toString().padStart(6, '0')}</span>
                          <span className={`qb-pay-badge-sm ${(invoice.payment_method || '').toUpperCase() === 'UPI' ? 'qb-pay-badge--upi' : (invoice.payment_method || '') === 'UPI - Bank' ? 'qb-pay-badge--upi-bank' : (invoice.payment_method || '') === 'Cash - Bank' ? 'qb-pay-badge--cash-bank' : 'qb-pay-badge--cash'}`}>
                            {invoice.payment_method || 'Cash'}
                          </span>
                        </div>
                        <span className="inv-customer-name">{invoice.customer_name || 'Walk-in Customer'}</span>
                      </div>
                      <div className="inv-col-items">
                        <span className="inv-items-chip">
                          <Package size={13} />
                          {invoice.invoice_items?.length || 0} item{invoice.invoice_items?.length !== 1 ? 's' : ''}
                        </span>
                      </div>
                      <div className="inv-col-date">
                        <span className="inv-date">{new Date(invoice.created_at).toLocaleDateString()}</span>
                        <span className="inv-time">{new Date(invoice.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                      <div className="inv-col-amount">
                        <span className="inv-total">₹{Number(invoice.total_amount).toFixed(2)}</span>
                        {invoice.discount > 0 && <span className="inv-discount-badge">-₹{Number(invoice.discount).toFixed(2)} off</span>}
                        <span style={{ fontSize: '0.68rem', color: invoice.payment_status === 'verified' ? '#10b981' : 'var(--text-muted)' }}>
                          {invoice.payment_status === 'verified' ? '✓ Verified' : invoice.payment_status || 'paid'}
                        </span>
                      </div>
                      <div className="inv-col-action" style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {invoice.payment_status !== 'verified' && (
                          <button
                            className="inv-print-btn"
                            style={{ background: 'rgba(16,185,129,0.12)', color: '#10b981', borderColor: 'rgba(16,185,129,0.3)' }}
                            onClick={() => handleVerifyPayment(invoice)}
                            title="Verify payment & notify customer"
                          >
                            <CheckCircle2 size={14} /><span>Verify</span>
                          </button>
                        )}
                        <button
                          className="inv-print-btn"
                          style={{ background: 'rgba(6,182,212,0.12)', color: 'var(--primary)', borderColor: 'rgba(6,182,212,0.3)' }}
                          onClick={() => openWhatsAppModal(invoice)}
                          title="Send WhatsApp invoice / receipt"
                        >
                          <MessageSquare size={14} /><span>WhatsApp</span>
                        </button>
                        <button className="inv-print-btn" onClick={() => setSelectedInvoice(invoice)} title="Download PDF">
                          <Package size={15} /><span>Download</span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* ── CARD VIEW ── */}
            {viewMode === 'card' && (
              <div className="invoices-card-grid">
                {filteredInvoices.length === 0 ? (
                  <div className="empty-invoices" style={{ gridColumn: '1/-1' }}>
                    <Receipt size={48} className="text-muted" />
                    <p>No invoices found.</p>
                  </div>
                ) : (
                  paginatedInvoices.map(invoice => (
                    <div
                      key={invoice.id}
                      className="inv-card"
                      onClick={() => setSelectedInvoice(invoice)}
                      role="button" tabIndex={0}
                      onKeyDown={e => e.key === 'Enter' && setSelectedInvoice(invoice)}
                    >
                      <div className="inv-card-top-bar" />
                      <div className="inv-card-body">
                        <div className="inv-card-head">
                          <span className="inv-card-num">INV-{invoice.id.toString().padStart(6, '0')}</span>
                          <span className="inv-items-chip">
                            <Package size={11} />
                            {invoice.invoice_items?.length || 0}
                          </span>
                        </div>
                        <p className="inv-card-customer">{invoice.customer_name || 'Walk-in Customer'}</p>
                        <div className="inv-card-amount">₹{Number(invoice.total_amount).toFixed(2)}</div>
                        {invoice.discount > 0 && (
                          <span className="inv-discount-badge">-₹{Number(invoice.discount).toFixed(2)} off</span>
                        )}
                        <div className="inv-card-footer">
                          <span className="inv-card-date">
                            {new Date(invoice.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                          </span>
                          <span className="inv-card-time">
                            {new Date(invoice.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      </div>
                      <div className="inv-card-action">
                        <FileText size={14} /> Download PDF
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            <Pagination
              currentPage={currentPage}
              totalItems={filteredInvoices.length}
              itemsPerPage={ITEMS_PER_PAGE}
              onPageChange={setCurrentPage}
            />
          </>
        )}
      </div>

      {waTargetInvoice && (
        <AppModal
          title={`WhatsApp Billing Notification — ${waTargetInvoice.invoice_number || `INV-${String(waTargetInvoice.id).slice(-6)}`}`}
          onClose={() => setWaTargetInvoice(null)}
          width="440px"
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setWaTargetInvoice(null)}>Cancel</button>
              <button type="button" className="btn btn-outline" onClick={() => handleSendWhatsApp('invoice')} disabled={waSending}>
                Send Invoice
              </button>
              <button type="button" className="btn btn-primary" onClick={() => handleSendWhatsApp('verify')} disabled={waSending}>
                <CheckCircle2 size={14} /> Verify &amp; Confirm Paid
              </button>
            </>
          }
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              Customer: <strong style={{ color: 'var(--text)' }}>{waTargetInvoice.customer_name || 'Walk-in'}</strong> · Amount:{' '}
              <strong style={{ color: 'var(--secondary)' }}>₹{Number(waTargetInvoice.total_amount).toFixed(2)}</strong>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.35rem' }}>
                Customer WhatsApp Phone Number *
              </label>
              <input
                type="text"
                className="input-field"
                placeholder="e.g. +91 9876543210"
                value={waPhone}
                onChange={(e) => setWaPhone(e.target.value)}
              />
            </div>
            {(waTargetInvoice.notification_history || []).length > 0 && (
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                <strong>Notification History:</strong>
                <ul style={{ marginTop: '0.35rem', paddingLeft: '1.1rem' }}>
                  {waTargetInvoice.notification_history.slice(-4).reverse().map((n, idx) => (
                    <li key={idx}>
                      {n.type} · {n.status} ({n.note || '—'})
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </AppModal>
      )}
    </div>
  );
};

export default Invoices;
