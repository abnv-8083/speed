import { useEffect, useState, useCallback } from 'react';
import {
  Workflow,
  Plus,
  Edit2,
  Trash2,
  Activity,
  CheckCircle2,
  AlertCircle,
  Zap,
  Save,
  X,
} from 'lucide-react';
import { api } from '../../api';
import { useWhatsAppSocket } from '../../hooks/useWhatsAppSocket';
import { useToast } from '../../components/ToastContext';
import { useModal } from '../../components/ModalContext';
import AppModal from '../../components/AppModal';
import PremiumLoader from '../../components/PremiumLoader';

const TRIGGERS = [
  { value: 'first_message',          label: 'Customer sends first message' },
  { value: 'service_selected',       label: 'Customer selects a service' },
  { value: 'invoice_generated',      label: 'Invoice generated' },
  { value: 'payment_verified',       label: 'Payment verified' },
  { value: 'service_status_updated', label: 'Service status updated' },
  { value: 'document_uploaded',      label: 'Customer uploads a document' },
  { value: 'conversation_assigned',  label: 'Staff assigns a conversation' },
];

const ACTION_OPTIONS = [
  { value: 'send_whatsapp_message',   label: 'Send WhatsApp message' },
  { value: 'send_approved_template',  label: 'Send approved Meta template' },
  { value: 'create_customer_enquiry', label: 'Create customer enquiry (Work)' },
  { value: 'update_customer_record',  label: 'Update customer / add label' },
  { value: 'assign_employee',         label: 'Assign employee' },
  { value: 'notify_administrator',    label: 'Notify administrator' },
];

export default function AutomationBuilder() {
  const toast = useToast();
  const modal = useModal();
  const { on } = useWhatsAppSocket();

  const [rules, setRules] = useState([]);
  const [analytics, setAnalytics] = useState({});
  const [executions, setExecutions] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '',
    description: '',
    trigger: 'first_message',
    conditions: { status_equals: '', service_category: '', keyword_contains: '', language: '' },
    actions: [{ type: 'notify_administrator', config: { message: '' } }],
    is_active: true,
  });

  const reloadAll = useCallback(async () => {
    const [autoRes, execList] = await Promise.all([
      api.getWhatsAppAutomations(),
      api.getWhatsAppExecutions(40),
    ]);
    setRules(autoRes.rules || []);
    setAnalytics(autoRes.analytics || {});
    setExecutions(execList || []);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [autoRes, execList, staffList] = await Promise.all([
          api.getWhatsAppAutomations(),
          api.getWhatsAppExecutions(40),
          api.getUsers().catch(() => []),
        ]);
        if (cancelled) return;
        setRules(autoRes.rules || []);
        setAnalytics(autoRes.analytics || {});
        setExecutions(execList || []);
        setUsers(staffList || []);
      } catch (err) {
        if (!cancelled) toast.error('Failed to load automations: ' + err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    const unsubExec = on('automation:executed', (execDoc) => {
      if (!cancelled && execDoc) {
        setExecutions((prev) => [execDoc, ...prev.slice(0, 39)]);
      }
    });

    return () => {
      cancelled = true;
      unsubExec();
    };
  }, [on, toast]);

  const openCreateModal = () => {
    setEditingRule(null);
    setForm({
      name: '',
      description: '',
      trigger: 'first_message',
      conditions: { status_equals: '', service_category: '', keyword_contains: '', language: '' },
      actions: [{ type: 'notify_administrator', config: { message: '' } }],
      is_active: true,
    });
    setModalOpen(true);
  };

  const openEditModal = (rule) => {
    setEditingRule(rule);
    setForm({
      name: rule.name || '',
      description: rule.description || '',
      trigger: rule.trigger || 'first_message',
      conditions: {
        status_equals: rule.conditions?.status_equals || '',
        service_category: rule.conditions?.service_category || '',
        keyword_contains: rule.conditions?.keyword_contains || '',
        language: rule.conditions?.language || '',
      },
      actions: (rule.actions || []).length > 0
        ? rule.actions.map((a) => ({ type: a.type, config: { ...(a.config || {}) } }))
        : [{ type: 'notify_administrator', config: { message: '' } }],
      is_active: rule.is_active !== false,
    });
    setModalOpen(true);
  };

  const addActionRow = () => {
    setForm((f) => ({
      ...f,
      actions: [...f.actions, { type: 'send_whatsapp_message', config: { message: '' } }],
    }));
  };

  const updateActionRow = (idx, field, val) => {
    setForm((f) => ({
      ...f,
      actions: f.actions.map((a, i) => {
        if (i !== idx) return a;
        if (field === 'type') return { type: val, config: {} };
        return { ...a, config: { ...(a.config || {}), [field]: val } };
      }),
    }));
  };

  const removeActionRow = (idx) => {
    setForm((f) => ({
      ...f,
      actions: f.actions.filter((_, i) => i !== idx),
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error('Rule name is required');
      return;
    }
    if (form.actions.length === 0) {
      toast.error('Add at least one action');
      return;
    }
    setSaving(true);
    try {
      if (editingRule) {
        await api.updateWhatsAppAutomation(editingRule.id || editingRule._id, form);
        toast.success('Automation rule updated');
      } else {
        await api.createWhatsAppAutomation(form);
        toast.success('Automation rule created');
      }
      setModalOpen(false);
      await reloadAll();
    } catch (err) {
      toast.error('Save failed: ' + err.message);
    }
    setSaving(false);
  };

  const handleToggleRule = async (rule) => {
    try {
      await api.updateWhatsAppAutomation(rule.id || rule._id, { is_active: !rule.is_active });
      await reloadAll();
      toast.success(`Rule ${!rule.is_active ? 'activated' : 'paused'}`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeleteRule = async (rule) => {
    if (!await modal.confirm('Delete Automation Rule', `Delete "${rule.name}"?`)) return;
    try {
      await api.deleteWhatsAppAutomation(rule.id || rule._id);
      await reloadAll();
      toast.success('Rule deleted');
    } catch (err) {
      toast.error(err.message);
    }
  };

  if (loading) {
    return (
      <div className="wa-loader-wrap">
        <PremiumLoader text="Loading Automation Rules..." />
      </div>
    );
  }

  return (
    <div className="wa-page">
      <div className="wa-overview-toolbar">
        <div>
          <h3>Automation Rules Builder</h3>
          <p className="wa-sub-muted">
            Configure trigger-action workflows across WhatsApp chats, CRM enquiries, billing, and application statuses
          </p>
        </div>
        <button className="btn btn-primary wa-btn-sm" onClick={openCreateModal}>
          <Plus size={14} /> New Automation Rule
        </button>
      </div>

      {/* Analytics strip */}
      <div className="wa-kpi-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        <div className="wa-kpi-card glass-panel">
          <div className="wa-kpi-icon"><Workflow size={20} /></div>
          <div className="wa-kpi-meta">
            <span className="wa-kpi-label">Total Rules</span>
            <strong className="wa-kpi-value">{analytics.total_rules ?? rules.length}</strong>
          </div>
        </div>
        <div className="wa-kpi-card glass-panel wa-kpi--success">
          <div className="wa-kpi-icon"><CheckCircle2 size={20} /></div>
          <div className="wa-kpi-meta">
            <span className="wa-kpi-label">Active Rules</span>
            <strong className="wa-kpi-value">{analytics.active_rules ?? 0}</strong>
          </div>
        </div>
        <div className="wa-kpi-card glass-panel wa-kpi--info">
          <div className="wa-kpi-icon"><Zap size={20} /></div>
          <div className="wa-kpi-meta">
            <span className="wa-kpi-label">Total Executions</span>
            <strong className="wa-kpi-value">{analytics.total_executions ?? 0}</strong>
          </div>
        </div>
        <div className="wa-kpi-card glass-panel wa-kpi--danger">
          <div className="wa-kpi-icon"><AlertCircle size={20} /></div>
          <div className="wa-kpi-meta">
            <span className="wa-kpi-label">Failed Executions</span>
            <strong className="wa-kpi-value">{analytics.failed_executions ?? 0}</strong>
          </div>
        </div>
      </div>

      <div className="wa-grid-2">
        {/* Rules List */}
        <div className="wa-card glass-panel">
          <div className="wa-card-header">
            <div className="wa-card-title">
              <Workflow size={18} />
              <h4>Configured Rules ({rules.length})</h4>
            </div>
          </div>

          {rules.length === 0 ? (
            <div className="wa-empty-box">
              <Workflow size={30} />
              <p>No automation rules configured yet</p>
              <span>Create a rule to auto-assign staff, notify admins, or trigger template messages on CRM events.</span>
            </div>
          ) : (
            <div className="wa-rules-list">
              {rules.map((rule) => {
                const triggerLabel = TRIGGERS.find((t) => t.value === rule.trigger)?.label || rule.trigger;
                return (
                  <div key={rule.id || rule._id} className={`wa-rule-card ${!rule.is_active ? 'inactive' : ''}`}>
                    <div className="wa-rule-head">
                      <div>
                        <strong>{rule.name}</strong>
                        <span className="wa-pill wa-pill--info" style={{ marginLeft: '0.45rem' }}>{triggerLabel}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <input
                          type="checkbox"
                          checked={rule.is_active}
                          onChange={() => handleToggleRule(rule)}
                          title={rule.is_active ? 'Deactivate' : 'Activate'}
                        />
                        <button type="button" className="wa-icon-btn" onClick={() => openEditModal(rule)}>
                          <Edit2 size={13} />
                        </button>
                        <button type="button" className="wa-icon-btn" onClick={() => handleDeleteRule(rule)}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                    {rule.description && <p className="wa-sub-muted">{rule.description}</p>}
                    <div className="wa-label-chips">
                      {(rule.actions || []).map((a, idx) => (
                        <span key={idx} className="wa-label-chip">
                          {ACTION_OPTIONS.find((o) => o.value === a.type)?.label || a.type}
                        </span>
                      ))}
                    </div>
                    <div className="wa-rule-foot">
                      <span>Runs: {rule.execution_count || 0}</span>
                      <span>
                        {rule.last_executed_at
                          ? `Last run: ${new Date(rule.last_executed_at).toLocaleString()}`
                          : 'Never run'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Execution Logs */}
        <div className="wa-card glass-panel">
          <div className="wa-card-header">
            <div className="wa-card-title">
              <Activity size={18} />
              <h4>Execution Logs ({executions.length})</h4>
            </div>
          </div>

          {executions.length === 0 ? (
            <div className="wa-empty-box">
              <Activity size={30} />
              <p>No executions recorded yet</p>
            </div>
          ) : (
            <div className="wa-log-list" style={{ maxHeight: 420 }}>
              {executions.map((ex) => (
                <div key={ex.id || ex._id} className="wa-log-row">
                  <span
                    className={`wa-pill ${
                      ex.status === 'success'
                        ? 'wa-pill--success'
                        : ex.status === 'failed'
                        ? 'wa-pill--err'
                        : 'wa-pill--warn'
                    }`}
                  >
                    {ex.status}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, color: 'var(--text)' }}>
                      {ex.rule_name} · <span style={{ color: 'var(--primary)' }}>{ex.trigger}</span>
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      {(ex.actions_run || []).map((a) => `${a.type}: ${a.status}`).join(' | ')}
                    </div>
                  </div>
                  <span className="wa-log-time">{new Date(ex.created_at).toLocaleTimeString()}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {modalOpen && (
        <AppModal
          title={editingRule ? `Edit Rule — ${editingRule.name}` : 'Create Automation Rule'}
          onClose={() => setModalOpen(false)}
          width="600px"
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving}>
                <Save size={14} /> {saving ? 'Saving…' : 'Save Rule'}
              </button>
            </>
          }
        >
          <form onSubmit={handleSave} className="wa-modal-form">
            <div className="wa-form-2col">
              <div>
                <label className="wa-field-label">Rule Name *</label>
                <input
                  type="text"
                  className="input-field wa-compact-input"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Notify admin on document upload"
                  required
                />
              </div>
              <div>
                <label className="wa-field-label">Trigger Event *</label>
                <select
                  className="input-field wa-compact-input"
                  value={form.trigger}
                  onChange={(e) => setForm((f) => ({ ...f, trigger: e.target.value }))}
                >
                  {TRIGGERS.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="wa-field-label">Description (Optional)</label>
              <input
                type="text"
                className="input-field wa-compact-input"
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              />
            </div>

            <div className="wa-form-2col">
              <div>
                <label className="wa-field-label">Condition: Status Equals (Optional)</label>
                <input
                  type="text"
                  className="input-field wa-compact-input"
                  placeholder="e.g. Pending Documents"
                  value={form.conditions.status_equals}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, conditions: { ...f.conditions, status_equals: e.target.value } }))
                  }
                />
              </div>
              <div>
                <label className="wa-field-label">Condition: Keyword Contains (Optional)</label>
                <input
                  type="text"
                  className="input-field wa-compact-input"
                  placeholder="e.g. urgent"
                  value={form.conditions.keyword_contains}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, conditions: { ...f.conditions, keyword_contains: e.target.value } }))
                  }
                />
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                <label className="wa-field-label">Actions ({form.actions.length})</label>
                <button type="button" className="btn btn-outline wa-btn-xs" onClick={addActionRow}>
                  <Plus size={12} /> Add Action
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                {form.actions.map((act, idx) => (
                  <div key={idx} className="wa-action-builder-row">
                    <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
                      <select
                        className="input-field wa-compact-input"
                        value={act.type}
                        onChange={(e) => updateActionRow(idx, 'type', e.target.value)}
                      >
                        {ACTION_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                      {form.actions.length > 1 && (
                        <button type="button" className="wa-icon-btn" onClick={() => removeActionRow(idx)}>
                          <X size={13} />
                        </button>
                      )}
                    </div>

                    {act.type === 'send_whatsapp_message' && (
                      <input
                        type="text"
                        className="input-field wa-compact-input"
                        placeholder="Message text (supports {{customer_name}}, {{status}}, {{service_name}})..."
                        value={act.config?.message || ''}
                        onChange={(e) => updateActionRow(idx, 'message', e.target.value)}
                      />
                    )}
                    {act.type === 'send_approved_template' && (
                      <div className="wa-form-2col">
                        <input
                          type="text"
                          className="input-field wa-compact-input"
                          placeholder="Meta template name"
                          value={act.config?.template_name || ''}
                          onChange={(e) => updateActionRow(idx, 'template_name', e.target.value)}
                        />
                        <input
                          type="text"
                          className="input-field wa-compact-input"
                          placeholder="Language (e.g. en_US)"
                          value={act.config?.language_code || 'en_US'}
                          onChange={(e) => updateActionRow(idx, 'language_code', e.target.value)}
                        />
                      </div>
                    )}
                    {act.type === 'create_customer_enquiry' && (
                      <input
                        type="text"
                        className="input-field wa-compact-input"
                        placeholder="Enquiry title (e.g. {{service_name}})"
                        value={act.config?.title || ''}
                        onChange={(e) => updateActionRow(idx, 'title', e.target.value)}
                      />
                    )}
                    {act.type === 'update_customer_record' && (
                      <input
                        type="text"
                        className="input-field wa-compact-input"
                        placeholder="Add label (e.g. Document Received)"
                        value={act.config?.add_label || ''}
                        onChange={(e) => updateActionRow(idx, 'add_label', e.target.value)}
                      />
                    )}
                    {act.type === 'assign_employee' && (
                      <select
                        className="input-field wa-compact-input"
                        value={act.config?.employee_id || ''}
                        onChange={(e) => updateActionRow(idx, 'employee_id', e.target.value)}
                      >
                        <option value="">Select staff member...</option>
                        {users.map((u) => (
                          <option key={u.id || u._id} value={u.id || u._id}>
                            {u.name} ({u.role || 'admin'})
                          </option>
                        ))}
                      </select>
                    )}
                    {act.type === 'notify_administrator' && (
                      <input
                        type="text"
                        className="input-field wa-compact-input"
                        placeholder="Admin notification message..."
                        value={act.config?.message || ''}
                        onChange={(e) => updateActionRow(idx, 'message', e.target.value)}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          </form>
        </AppModal>
      )}
    </div>
  );
}
