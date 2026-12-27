import { useEffect, useState, useCallback } from 'react';
import {
  Plus,
  Search,
  Edit2,
  Database,
  CheckCircle2,
  Ban,
  FileCheck,
  X,
  Save,
} from 'lucide-react';
import { api } from '../../api';
import { useToast } from '../../components/ToastContext';
import AppModal from '../../components/AppModal';
import PremiumLoader from '../../components/PremiumLoader';

const CATEGORIES = ['All', 'University Services', 'Government Services', 'Other Services'];
const MENU_GROUPS = [
  'University Services',
  'Government Services',
  'PSC & Passport',
  'Printing & Documentation',
  'Other Services',
];

const EMPTY_FORM = {
  name: '',
  malayalam_name: '',
  category: 'University Services',
  menu_group: 'University Services',
  price: '0',
  cost_price: '0',
  description: '',
  document_checklist: [],
  is_active: true,
  whatsapp_enabled: true,
};

export default function ServiceCatalogue() {
  const toast = useToast();

  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [seeding, setSeeding] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingService, setEditingService] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [docInput, setDocInput] = useState('');
  const [saving, setSaving] = useState(false);

  const reloadServices = useCallback(async () => {
    const data = await api.getWhatsAppCatalogue();
    setServices(data || []);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await api.getWhatsAppCatalogue();
        if (!cancelled) setServices(data || []);
      } catch (err) {
        if (!cancelled) toast.error('Failed to load catalogue: ' + err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toast]);

  const handleSeedDefaults = async () => {
    setSeeding(true);
    try {
      const res = await api.seedWhatsAppCatalogue();
      setServices(res.services || []);
      toast.success(
        res.inserted > 0
          ? `Added ${res.inserted} Speedatnet services (prices initialized to ₹0 for your review)`
          : 'All 33 default Speedatnet services are already in the catalogue'
      );
    } catch (err) {
      toast.error('Failed to seed catalogue: ' + err.message);
    }
    setSeeding(false);
  };

  const openCreateModal = () => {
    setEditingService(null);
    setForm(EMPTY_FORM);
    setDocInput('');
    setModalOpen(true);
  };

  const openEditModal = (svc) => {
    setEditingService(svc);
    setForm({
      name: svc.name || '',
      malayalam_name: svc.malayalam_name || '',
      category: svc.category || 'Other Services',
      menu_group: svc.menu_group || svc.category || 'Other Services',
      price: String(svc.price ?? 0),
      cost_price: String(svc.cost_price ?? 0),
      description: svc.description || '',
      document_checklist: Array.isArray(svc.document_checklist) ? [...svc.document_checklist] : [],
      is_active: svc.is_active !== false && !svc.is_blocked,
      whatsapp_enabled: svc.whatsapp_enabled !== false,
    });
    setDocInput('');
    setModalOpen(true);
  };

  const addChecklistItem = () => {
    const val = docInput.trim();
    if (!val) return;
    if (!form.document_checklist.includes(val)) {
      setForm((f) => ({ ...f, document_checklist: [...f.document_checklist, val] }));
    }
    setDocInput('');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error('Service name is required');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        price: Math.max(0, parseFloat(form.price) || 0),
        cost_price: Math.max(0, parseFloat(form.cost_price) || 0),
      };
      if (editingService) {
        await api.updateWhatsAppService(editingService.id || editingService._id, payload);
        toast.success('Service updated');
      } else {
        await api.createWhatsAppService(payload);
        toast.success('Service added to catalogue');
      }
      setModalOpen(false);
      await reloadServices();
    } catch (err) {
      toast.error('Save failed: ' + err.message);
    }
    setSaving(false);
  };

  const handleToggleActive = async (svc) => {
    const currentActive = svc.is_active !== false && !svc.is_blocked;
    try {
      await api.updateWhatsAppService(svc.id || svc._id, { is_active: !currentActive });
      await reloadServices();
      toast.success(`${svc.name} ${!currentActive ? 'activated' : 'deactivated'}`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const filtered = services.filter((s) => {
    if (categoryFilter !== 'All' && s.category !== categoryFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return (
        (s.name || '').toLowerCase().includes(q) ||
        (s.malayalam_name || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  if (loading) {
    return (
      <div className="wa-loader-wrap">
        <PremiumLoader text="Loading Speedatnet Service Catalogue..." />
      </div>
    );
  }

  return (
    <div className="wa-page">
      <div className="wa-overview-toolbar">
        <div>
          <h3>Speedatnet Service Catalogue</h3>
          <p className="wa-sub-muted">
            Manage services, Malayalam titles, verified prices, and document checklists shared across CRM Billing &amp; WhatsApp
          </p>
        </div>
        <div className="wa-overview-actions">
          <button className="btn btn-outline wa-btn-sm" onClick={handleSeedDefaults} disabled={seeding}>
            <Database size={14} /> {seeding ? 'Syncing…' : 'Sync Default Services'}
          </button>
          <button className="btn btn-primary wa-btn-sm" onClick={openCreateModal}>
            <Plus size={14} /> Add Service
          </button>
        </div>
      </div>

      <div className="wa-card glass-panel">
        <div className="wa-cat-toolbar">
          <div className="wa-cat-pills">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`wa-cat-pill ${categoryFilter === cat ? 'active' : ''}`}
                onClick={() => setCategoryFilter(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
          <div className="wa-search-wrap" style={{ minWidth: 230 }}>
            <Search size={14} className="wa-search-icon" />
            <input
              type="text"
              className="input-field wa-search-input"
              placeholder="Search services..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="wa-empty-box">
            <Database size={30} />
            <p>No services match the current filter</p>
            <span>Click "Sync Default Services" to populate Speedatnet's 33 standard services or add a custom service.</span>
          </div>
        ) : (
          <div className="wa-cat-table-wrap">
            <table className="wa-cat-table">
              <thead>
                <tr>
                  <th>Service Name</th>
                  <th>Category / Menu</th>
                  <th>Configured Price</th>
                  <th>Document Checklist</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((svc) => {
                  const active = svc.is_active !== false && !svc.is_blocked;
                  const docs = svc.document_checklist || [];
                  return (
                    <tr key={svc.id || svc._id} className={!active ? 'wa-cat-row--inactive' : ''}>
                      <td>
                        <div className="wa-cat-name-cell">
                          <strong>{svc.name}</strong>
                          {svc.malayalam_name && <small>{svc.malayalam_name}</small>}
                        </div>
                      </td>
                      <td>
                        <div className="wa-cat-name-cell">
                          <span>{svc.category || 'General'}</span>
                          {svc.menu_group && svc.menu_group !== svc.category && (
                            <small>Menu: {svc.menu_group}</small>
                          )}
                        </div>
                      </td>
                      <td>
                        {Number(svc.price) > 0 ? (
                          <strong style={{ color: 'var(--secondary)' }}>₹{Number(svc.price).toFixed(2)}</strong>
                        ) : (
                          <span className="wa-muted-hint">Confirm with staff</span>
                        )}
                      </td>
                      <td>
                        {docs.length > 0 ? (
                          <span className="wa-pill wa-pill--info">
                            <FileCheck size={11} style={{ marginRight: 4 }} />
                            {docs.length} doc{docs.length !== 1 ? 's' : ''}
                          </span>
                        ) : (
                          <span className="wa-muted-hint">Not configured</span>
                        )}
                      </td>
                      <td>
                        <span className={`wa-pill ${active ? 'wa-pill--success' : 'wa-pill--err'}`}>
                          {active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                          <button
                            type="button"
                            className="wa-icon-btn"
                            onClick={() => openEditModal(svc)}
                            title="Edit service, price & checklist"
                          >
                            <Edit2 size={14} />
                          </button>
                          <button
                            type="button"
                            className="wa-icon-btn"
                            onClick={() => handleToggleActive(svc)}
                            title={active ? 'Deactivate service' : 'Activate service'}
                          >
                            {active ? <Ban size={14} /> : <CheckCircle2 size={14} />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <AppModal
          title={editingService ? `Edit — ${editingService.name}` : 'Add Service'}
          onClose={() => setModalOpen(false)}
          width="540px"
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving}>
                <Save size={14} /> {saving ? 'Saving…' : 'Save Service'}
              </button>
            </>
          }
        >
          <form onSubmit={handleSave} className="wa-modal-form">
            <div className="wa-form-2col">
              <div>
                <label className="wa-field-label">Service Name (English) *</label>
                <input
                  type="text"
                  className="input-field wa-compact-input"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  required
                />
              </div>
              <div>
                <label className="wa-field-label">Malayalam Name</label>
                <input
                  type="text"
                  className="input-field wa-compact-input"
                  value={form.malayalam_name}
                  onChange={(e) => setForm((f) => ({ ...f, malayalam_name: e.target.value }))}
                />
              </div>
            </div>

            <div className="wa-form-2col">
              <div>
                <label className="wa-field-label">Catalogue Category</label>
                <select
                  className="input-field wa-compact-input"
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                >
                  <option value="University Services">University Services</option>
                  <option value="Government Services">Government Services</option>
                  <option value="Other Services">Other Services</option>
                </select>
              </div>
              <div>
                <label className="wa-field-label">WhatsApp Menu Group</label>
                <select
                  className="input-field wa-compact-input"
                  value={form.menu_group}
                  onChange={(e) => setForm((f) => ({ ...f, menu_group: e.target.value }))}
                >
                  {MENU_GROUPS.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="wa-form-2col">
              <div>
                <label className="wa-field-label">Customer Price (₹, 0 = confirm with staff)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className="input-field wa-compact-input"
                  value={form.price}
                  onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
                />
              </div>
              <div>
                <label className="wa-field-label">Internal Cost / Govt Fee (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className="input-field wa-compact-input"
                  value={form.cost_price}
                  onChange={(e) => setForm((f) => ({ ...f, cost_price: e.target.value }))}
                />
              </div>
            </div>

            <div>
              <label className="wa-field-label">Description (Optional)</label>
              <textarea
                rows={2}
                className="input-field wa-compact-input"
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              />
            </div>

            <div>
              <label className="wa-field-label">Admin-Configured Document Checklist</label>
              <div className="wa-inline-add">
                <input
                  type="text"
                  className="input-field wa-compact-input"
                  placeholder="Add required document (e.g. Aadhaar Card)..."
                  value={docInput}
                  onChange={(e) => setDocInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addChecklistItem();
                    }
                  }}
                />
                <button type="button" className="btn btn-outline wa-btn-xs" onClick={addChecklistItem}>Add</button>
              </div>
              <div className="wa-label-chips" style={{ marginTop: '0.45rem' }}>
                {form.document_checklist.map((doc) => (
                  <span key={doc} className="wa-label-chip">
                    {doc}
                    <button
                      type="button"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          document_checklist: f.document_checklist.filter((d) => d !== doc),
                        }))
                      }
                    >
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
            </div>

            <div className="wa-form-2col">
              <label className="wa-toggle-row">
                <div><strong>Active in Catalogue</strong></div>
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))}
                />
              </label>
              <label className="wa-toggle-row">
                <div><strong>Show in WhatsApp Bot</strong></div>
                <input
                  type="checkbox"
                  checked={form.whatsapp_enabled}
                  onChange={(e) => setForm((f) => ({ ...f, whatsapp_enabled: e.target.checked }))}
                />
              </label>
            </div>
          </form>
        </AppModal>
      )}
    </div>
  );
}
