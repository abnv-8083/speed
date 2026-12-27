import { useEffect, useState } from 'react';
import { Save, MessageSquare, ListChecks, Bell } from 'lucide-react';
import { api } from '../../api';
import { useToast } from '../../components/ToastContext';
import PremiumLoader from '../../components/PremiumLoader';

export default function TemplatesMenus() {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [welcomeEn, setWelcomeEn] = useState('');
  const [welcomeMl, setWelcomeMl] = useState('');
  const [defaultLang, setDefaultLang] = useState('en');
  const [useInteractive, setUseInteractive] = useState(true);
  const [autoCreateCustomer, setAutoCreateCustomer] = useState(true);
  const [autoSendInvoice, setAutoSendInvoice] = useState(true);
  const [autoSendStatus, setAutoSendStatus] = useState(true);
  const [menuItems, setMenuItems] = useState([]);

  const [templates, setTemplates] = useState([]);
  const [savingTplId, setSavingTplId] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [s, tpls] = await Promise.all([
          api.getWhatsAppSettings(),
          api.getWhatsAppMessageTemplates(),
        ]);
        if (cancelled) return;
        setWelcomeEn(s.welcome_message_en || '');
        setWelcomeMl(s.welcome_message_ml || '');
        setDefaultLang(s.default_language || 'en');
        setUseInteractive(s.use_interactive_menus !== false);
        setAutoCreateCustomer(s.auto_create_customer !== false);
        setAutoSendInvoice(s.auto_send_invoice !== false);
        setAutoSendStatus(s.auto_send_status !== false);
        setMenuItems(s.menu_items || []);
        setTemplates(tpls || []);
      } catch (err) {
        if (!cancelled) toast.error('Failed to load menu & template settings: ' + err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toast]);

  const handleSaveMenus = async () => {
    setSaving(true);
    try {
      await api.updateWhatsAppSettings({
        welcome_message_en: welcomeEn,
        welcome_message_ml: welcomeMl,
        default_language: defaultLang,
        use_interactive_menus: useInteractive,
        auto_create_customer: autoCreateCustomer,
        auto_send_invoice: autoSendInvoice,
        auto_send_status: autoSendStatus,
        menu_items: menuItems,
      });
      toast.success('Menu & automation toggle settings saved');
    } catch (err) {
      toast.error('Failed to save: ' + err.message);
    }
    setSaving(false);
  };

  const updateMenuItem = (idx, key, val) => {
    setMenuItems((prev) => prev.map((m, i) => (i === idx ? { ...m, [key]: val } : m)));
  };

  const updateLocalTemplate = (id, key, val) => {
    setTemplates((prev) => prev.map((t) => ((t.id || t._id) === id ? { ...t, [key]: val } : t)));
  };

  const saveTemplate = async (tpl) => {
    const tid = tpl.id || tpl._id;
    setSavingTplId(tid);
    try {
      const updated = await api.updateWhatsAppMessageTemplate(tid, {
        body_en: tpl.body_en,
        body_ml: tpl.body_ml,
        meta_template_name: tpl.meta_template_name,
        meta_language: tpl.meta_language,
        is_active: tpl.is_active,
      });
      setTemplates((prev) => prev.map((t) => ((t.id || t._id) === tid ? updated : t)));
      toast.success(`Saved template: ${tpl.label}`);
    } catch (err) {
      toast.error('Failed to save template: ' + err.message);
    }
    setSavingTplId(null);
  };

  if (loading) {
    return (
      <div className="wa-loader-wrap">
        <PremiumLoader text="Loading Menu & Template Settings..." />
      </div>
    );
  }

  return (
    <div className="wa-page">
      <div className="wa-overview-toolbar">
        <div>
          <h3>Automated Assistant Menus &amp; Templates</h3>
          <p className="wa-sub-muted">
            Configure bilingual greetings, service menus, application status updates, and billing templates
          </p>
        </div>
        <button className="btn btn-primary wa-btn-sm" onClick={handleSaveMenus} disabled={saving}>
          <Save size={14} /> {saving ? 'Saving…' : 'Save Menu & Notification Settings'}
        </button>
      </div>

      <div className="wa-grid-2">
        <div className="wa-card glass-panel">
          <div className="wa-card-header">
            <div className="wa-card-title">
              <MessageSquare size={18} />
              <h4>First-Message Greeting (English &amp; Malayalam)</h4>
            </div>
          </div>

          <div>
            <label className="wa-field-label">English Welcome Message</label>
            <textarea
              rows={7}
              className="input-field wa-compact-input"
              value={welcomeEn}
              onChange={(e) => setWelcomeEn(e.target.value)}
            />
          </div>

          <div>
            <label className="wa-field-label">Malayalam Welcome Message (മലയാളം)</label>
            <textarea
              rows={7}
              className="input-field wa-compact-input"
              value={welcomeMl}
              onChange={(e) => setWelcomeMl(e.target.value)}
            />
          </div>
        </div>

        <div className="wa-card glass-panel">
          <div className="wa-card-header">
            <div className="wa-card-title">
              <ListChecks size={18} />
              <h4>Interactive Menu Options &amp; Automation Toggles</h4>
            </div>
          </div>

          <div className="wa-form-2col">
            <div>
              <label className="wa-field-label">Default Language</label>
              <select
                className="input-field wa-compact-input"
                value={defaultLang}
                onChange={(e) => setDefaultLang(e.target.value)}
              >
                <option value="en">English</option>
                <option value="ml">Malayalam (മലയാളം)</option>
              </select>
            </div>
            <label className="wa-toggle-row">
              <div>
                <strong>Interactive Lists &amp; Buttons</strong>
                <p>Use WhatsApp interactive UI with text fallback</p>
              </div>
              <input
                type="checkbox"
                checked={useInteractive}
                onChange={(e) => setUseInteractive(e.target.checked)}
              />
            </label>
          </div>

          <div className="wa-form-2col">
            <label className="wa-toggle-row">
              <div>
                <strong>Auto-Send Invoices</strong>
                <p>Notify on invoice creation</p>
              </div>
              <input
                type="checkbox"
                checked={autoSendInvoice}
                onChange={(e) => setAutoSendInvoice(e.target.checked)}
              />
            </label>
            <label className="wa-toggle-row">
              <div>
                <strong>Auto-Send Status Updates</strong>
                <p>Notify when work status changes</p>
              </div>
              <input
                type="checkbox"
                checked={autoSendStatus}
                onChange={(e) => setAutoSendStatus(e.target.checked)}
              />
            </label>
          </div>

          <label className="wa-toggle-row">
            <div>
              <strong>Auto-Create CRM Customer on First WhatsApp Chat</strong>
              <p>Deduplicates by normalized phone before creating a new Customer record</p>
            </div>
            <input
              type="checkbox"
              checked={autoCreateCustomer}
              onChange={(e) => setAutoCreateCustomer(e.target.checked)}
            />
          </label>

          <div className="wa-menu-editor-list">
            {menuItems.map((item, idx) => (
              <div key={item.key} className="wa-menu-editor-row">
                <span className="wa-pill wa-pill--info">#{item.key}</span>
                <input
                  type="text"
                  className="input-field wa-compact-input"
                  value={item.title_en}
                  onChange={(e) => updateMenuItem(idx, 'title_en', e.target.value)}
                  placeholder="English label"
                />
                <input
                  type="text"
                  className="input-field wa-compact-input"
                  value={item.title_ml || ''}
                  onChange={(e) => updateMenuItem(idx, 'title_ml', e.target.value)}
                  placeholder="Malayalam label"
                />
                <input
                  type="checkbox"
                  checked={item.enabled !== false}
                  onChange={(e) => updateMenuItem(idx, 'enabled', e.target.checked)}
                  title="Enable menu option"
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Application Status & Billing Templates */}
      <div className="wa-card glass-panel">
        <div className="wa-card-header">
          <div className="wa-card-title">
            <Bell size={18} />
            <h4>Application Status &amp; Billing Message Templates</h4>
          </div>
          <span className="wa-sub-muted">
            Variables: {'{{customer_name}}'}, {'{{work_id}}'}, {'{{service_name}}'}, {'{{status}}'}, {'{{invoice_number}}'}, {'{{amount}}'}, {'{{invoice_link}}'}
          </span>
        </div>

        <div className="wa-template-grid">
          {templates.map((tpl) => {
            const tid = tpl.id || tpl._id;
            return (
              <div key={tid} className="wa-template-card">
                <div className="wa-template-card-head">
                  <div>
                    <strong>{tpl.label}</strong>
                    <span className="wa-pill wa-pill--muted" style={{ marginLeft: '0.45rem' }}>{tpl.category}</span>
                  </div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem' }}>
                    <input
                      type="checkbox"
                      checked={tpl.is_active !== false}
                      onChange={(e) => updateLocalTemplate(tid, 'is_active', e.target.checked)}
                    />
                    Active
                  </label>
                </div>

                <div>
                  <label className="wa-field-label">English Body</label>
                  <textarea
                    rows={3}
                    className="input-field wa-compact-input"
                    value={tpl.body_en}
                    onChange={(e) => updateLocalTemplate(tid, 'body_en', e.target.value)}
                  />
                </div>

                <div>
                  <label className="wa-field-label">Malayalam Body (മലയാളം)</label>
                  <textarea
                    rows={3}
                    className="input-field wa-compact-input"
                    value={tpl.body_ml || ''}
                    onChange={(e) => updateLocalTemplate(tid, 'body_ml', e.target.value)}
                  />
                </div>

                <div className="wa-form-2col">
                  <div>
                    <label className="wa-field-label">Meta Template Name (for &gt;24h sends)</label>
                    <input
                      type="text"
                      className="input-field wa-compact-input"
                      placeholder="Optional Meta approved template"
                      value={tpl.meta_template_name || ''}
                      onChange={(e) => updateLocalTemplate(tid, 'meta_template_name', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="wa-field-label">Meta Template Lang</label>
                    <input
                      type="text"
                      className="input-field wa-compact-input"
                      placeholder="en_US"
                      value={tpl.meta_language || 'en_US'}
                      onChange={(e) => updateLocalTemplate(tid, 'meta_language', e.target.value)}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn-primary wa-btn-xs"
                    onClick={() => saveTemplate(tpl)}
                    disabled={savingTplId === tid}
                  >
                    <Save size={13} /> {savingTplId === tid ? 'Saving…' : 'Save Template'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
