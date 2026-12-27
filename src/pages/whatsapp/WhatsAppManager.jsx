import { useState, useEffect, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import {
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Copy,
  Check,
  Shield,
  Webhook,
  Activity,
  Server,
  Smartphone,
  Clock,
  Save,
  Sparkles,
} from 'lucide-react';
import { api } from '../../api';
import { useWhatsAppSocket } from '../../hooks/useWhatsAppSocket';
import { useToast } from '../../components/ToastContext';
import PremiumLoader from '../../components/PremiumLoader';
import OverviewDashboard from './OverviewDashboard';
import LiveInbox from './LiveInbox';
import ServiceCatalogue from './ServiceCatalogue';
import TemplatesMenus from './TemplatesMenus';
import AutomationBuilder from './AutomationBuilder';
import './WhatsAppManager.css';

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/+$/, '');

export default function WhatsAppManager() {
  const location = useLocation();
  const toast = useToast();
  const { connected: socketConnected } = useWhatsAppSocket();

  const path = location.pathname;
  const activeTab = path.includes('/inbox')
    ? 'inbox'
    : path.includes('/catalogue')
    ? 'catalogue'
    : path.includes('/templates')
    ? 'templates'
    : path.includes('/automation')
    ? 'automation'
    : path.includes('/settings')
    ? 'settings'
    : 'overview';

  const [loading, setLoading] = useState(true);
  const [statusData, setStatusData] = useState(null);
  const [webhookEvents, setWebhookEvents] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [coexistenceEnabled, setCoexistenceEnabled] = useState(true);
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(true);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiProvider, setAiProvider] = useState('gemini');
  const [aiModel, setAiModel] = useState('');
  const [aiInstructions, setAiInstructions] = useState('');
  const [aiMaxHistory, setAiMaxHistory] = useState(10);
  const [aiKeywords, setAiKeywords] = useState('staff, agent, human, help, സ്റ്റാഫ്');

  const fetchSettingsAndLogs = useCallback(async () => {
    const [status, events, logs] = await Promise.all([
      api.getWhatsAppStatus(),
      api.getWhatsAppWebhookEvents(25),
      api.getWhatsAppAuditLogs(25).catch(() => []),
    ]);
    return { status, events: events || [], logs: logs || [] };
  }, []);

  const refreshData = useCallback(async () => {
    try {
      const { status, events, logs } = await fetchSettingsAndLogs();
      setStatusData(status);
      setWebhookEvents(events);
      setAuditLogs(logs);
      setCoexistenceEnabled(Boolean(status?.settings?.coexistence_enabled));
      setAutoReplyEnabled(Boolean(status?.settings?.auto_reply_enabled));
      const ai = status?.settings?.ai_config || {};
      setAiEnabled(Boolean(ai.enabled));
      setAiProvider(ai.provider || 'gemini');
      setAiModel(ai.model || '');
      setAiInstructions(ai.system_instructions || '');
      setAiMaxHistory(ai.max_history || 10);
      setAiKeywords((ai.handoff_keywords || ['staff', 'agent', 'human', 'help']).join(', '));
    } catch (err) {
      toast.error('Failed to load WhatsApp Manager status: ' + err.message);
    }
  }, [fetchSettingsAndLogs, toast]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { status, events, logs } = await fetchSettingsAndLogs();
        if (cancelled) return;
        setStatusData(status);
        setWebhookEvents(events);
        setAuditLogs(logs);
        setCoexistenceEnabled(Boolean(status?.settings?.coexistence_enabled));
        setAutoReplyEnabled(Boolean(status?.settings?.auto_reply_enabled));
        const ai = status?.settings?.ai_config || {};
        setAiEnabled(Boolean(ai.enabled));
        setAiProvider(ai.provider || 'gemini');
        setAiModel(ai.model || '');
        setAiInstructions(ai.system_instructions || '');
        setAiMaxHistory(ai.max_history || 10);
        setAiKeywords((ai.handoff_keywords || ['staff', 'agent', 'human', 'help']).join(', '));
      } catch (err) {
        if (!cancelled) toast.error('Failed to load WhatsApp Manager status: ' + err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchSettingsAndLogs, toast]);

  const handleCopyWebhookUrl = () => {
    navigator.clipboard.writeText(`${API_BASE}/api/whatsapp/webhook`);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 1800);
  };

  const handleVerifyLive = async () => {
    setVerifying(true);
    setVerifyResult(null);
    try {
      const res = await api.verifyWhatsAppConnection();
      setVerifyResult({ ok: true, data: res });
      toast.success('Meta WhatsApp Cloud API connection verified!');
      await refreshData();
    } catch (err) {
      setVerifyResult({ ok: false, message: err.message });
      toast.error(err.message);
    }
    setVerifying(false);
  };

  const handleSaveBasicSettings = async () => {
    setSavingSettings(true);
    try {
      await api.updateWhatsAppSettings({
        coexistence_enabled: coexistenceEnabled,
        auto_reply_enabled: autoReplyEnabled,
        ai_config: {
          enabled: aiEnabled,
          provider: aiProvider,
          model: aiModel.trim(),
          system_instructions: aiInstructions,
          max_history: Math.min(30, Math.max(2, Number(aiMaxHistory) || 10)),
          handoff_keywords: aiKeywords.split(',').map((s) => s.trim()).filter(Boolean),
        },
      });
      toast.success('WhatsApp configuration saved');
      await refreshData();
    } catch (err) {
      toast.error('Failed to save settings: ' + err.message);
    }
    setSavingSettings(false);
  };

  if (loading && activeTab === 'settings') {
    return (
      <div className="wa-loader-wrap">
        <PremiumLoader text="Loading WhatsApp Manager..." />
      </div>
    );
  }

  if (activeTab === 'inbox') {
    return <LiveInbox />;
  }

  const meta = statusData?.meta || {};
  const queue = statusData?.queue || {};

  return (
    <div className="wa-page animate-fade-in">
      {activeTab === 'overview' && (
        <OverviewDashboard statusData={statusData} onRefreshStatus={refreshData} />
      )}

      {activeTab === 'settings' && (
        <>
          <div className={`wa-status-banner glass-panel ${meta.configured ? 'wa-status-banner--ok' : 'wa-status-banner--warn'}`}>
            <div className="wa-status-left">
              <div className="wa-status-icon">
                {meta.configured ? <CheckCircle2 size={22} /> : <AlertTriangle size={22} />}
              </div>
              <div>
                <h3>
                  {meta.configured
                    ? 'Meta WhatsApp Business Cloud API Ready'
                    : 'Meta WhatsApp Cloud API Configuration Pending'}
                </h3>
                <p>
                  {meta.configured
                    ? `Graph ${meta.graph_version} · Phone ID ${meta.phone_number_id_masked || '—'} · Socket.IO ${socketConnected ? 'Connected' : 'Connecting…'}`
                    : `Configure required environment variables on the backend server before live messaging: ${(meta.missing_env_vars || []).join(', ')}`}
                </p>
              </div>
            </div>
            <div className="wa-status-actions">
              <span className={`wa-pill ${socketConnected ? 'wa-pill--success' : 'wa-pill--muted'}`}>
                Socket.IO: {socketConnected ? 'Live' : 'Offline'}
              </span>
              <span className="wa-pill wa-pill--info">
                Queue: {queue.backend || 'mongodb'}
              </span>
              <button
                className="btn btn-primary wa-btn-sm"
                onClick={handleVerifyLive}
                disabled={verifying}
              >
                <RefreshCw size={14} className={verifying ? 'spin' : ''} />
                {verifying ? 'Verifying…' : 'Test Meta API'}
              </button>
            </div>
          </div>

          {verifyResult && (
            <div className={`wa-alert glass-panel ${verifyResult.ok ? 'wa-alert--ok' : 'wa-alert--err'}`}>
              {verifyResult.ok ? (
                <span>
                  Verified Business Number: <strong>{verifyResult.data?.profile?.verified_name || 'Connected'}</strong>{' '}
                  ({verifyResult.data?.profile?.display_phone_number || 'N/A'}) · Quality:{' '}
                  {verifyResult.data?.profile?.quality_rating || 'Unknown'} · Platform:{' '}
                  {verifyResult.data?.profile?.platform_type || 'CLOUD_API'}
                </span>
              ) : (
                <span>Connection test returned: {verifyResult.message}</span>
              )}
            </div>
          )}

          <div className="wa-grid-2">
            <div className="wa-card glass-panel">
              <div className="wa-card-header">
                <div className="wa-card-title">
                  <Webhook size={18} />
                  <h4>Webhook & Meta Cloud API Checklist</h4>
                </div>
              </div>

              <div className="wa-webhook-box">
                <span className="wa-field-label">Callback URL (configure in Meta Developer App)</span>
                <div className="wa-copy-row">
                  <code>{`${API_BASE}/api/whatsapp/webhook`}</code>
                  <button type="button" className="wa-copy-btn" onClick={handleCopyWebhookUrl}>
                    {copiedWebhook ? <Check size={14} /> : <Copy size={14} />}
                    {copiedWebhook ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              <div className="wa-checklist">
                {[
                  { label: 'META_APP_SECRET (HMAC-SHA256 signature verification)', ok: meta.app_secret_configured },
                  { label: 'WHATSAPP_WEBHOOK_VERIFY_TOKEN (Hub challenge token)', ok: meta.verify_token_configured },
                  { label: 'WHATSAPP_ACCESS_TOKEN (Graph API bearer token)', ok: meta.access_token_configured },
                  { label: 'WHATSAPP_PHONE_NUMBER_ID', ok: Boolean(meta.phone_number_id_masked) },
                  { label: 'WHATSAPP_BUSINESS_ACCOUNT_ID (Template sync)', ok: Boolean(meta.waba_id_masked) },
                ].map((item) => (
                  <div key={item.label} className="wa-check-row">
                    <span className={`wa-dot ${item.ok ? 'wa-dot--ok' : 'wa-dot--warn'}`} />
                    <span className="wa-check-label">{item.label}</span>
                    <span className={`wa-pill ${item.ok ? 'wa-pill--success' : 'wa-pill--warn'}`}>
                      {item.ok ? 'Configured' : 'Missing'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="wa-card glass-panel">
              <div className="wa-card-header">
                <div className="wa-card-title">
                  <Smartphone size={18} />
                  <h4>Coexistence & Delivery Infrastructure</h4>
                </div>
              </div>

              <div className="wa-toggle-list">
                <label className="wa-toggle-row">
                  <div>
                    <strong>WhatsApp Business App + Cloud API Coexistence</strong>
                    <p>Ingest `smb_message_echoes` from the mobile Business App into CRM history without triggering bot loops.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={coexistenceEnabled}
                    onChange={(e) => setCoexistenceEnabled(e.target.checked)}
                  />
                </label>

                <label className="wa-toggle-row">
                  <div>
                    <strong>Automated Welcome & Interactive Assistant</strong>
                    <p>Send Speedatnet bilingual service menu on first inbound customer message.</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={autoReplyEnabled}
                    onChange={(e) => setAutoReplyEnabled(e.target.checked)}
                  />
                </label>
              </div>

              <div className="wa-mini-stats">
                <div className="wa-mini-stat">
                  <Server size={15} />
                  <div>
                    <span>Queue Engine</span>
                    <strong>{queue.backend === 'bullmq' ? 'BullMQ (Redis)' : 'MongoDB Retry Worker'}</strong>
                  </div>
                </div>
                <div className="wa-mini-stat">
                  <Clock size={15} />
                  <div>
                    <span>Last Webhook</span>
                    <strong>
                      {statusData?.settings?.last_webhook_at
                        ? new Date(statusData.settings.last_webhook_at).toLocaleString()
                        : 'No events yet'}
                    </strong>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.75rem' }}>
                <button
                  className="btn btn-primary wa-btn-sm"
                  onClick={handleSaveBasicSettings}
                  disabled={savingSettings}
                >
                  <Save size={14} /> {savingSettings ? 'Saving…' : 'Save Settings'}
                </button>
              </div>
            </div>

            <div className="wa-card glass-panel" style={{ gridColumn: '1 / -1' }}>
              <div className="wa-card-header">
                <div className="wa-card-title">
                  <Sparkles size={18} />
                  <h4>Optional AI Assistant (Controlled Tool-Calling · English &amp; Malayalam)</h4>
                </div>
                <span className={`wa-pill ${statusData?.ai?.ready ? 'wa-pill--success' : 'wa-pill--warn'}`}>
                  {statusData?.ai?.ready
                    ? `${statusData.ai.provider.toUpperCase()} Key Configured`
                    : 'Set GEMINI_API_KEY or OPENAI_API_KEY in .env'}
                </span>
              </div>

              <label className="wa-toggle-row">
                <div>
                  <strong>Enable AI Assistant Fallback</strong>
                  <p>
                    Handles natural language Malayalam/English messages using verified CRM tools only. Never fabricates prices, document checklists, or submission confirmations.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={aiEnabled}
                  onChange={(e) => setAiEnabled(e.target.checked)}
                />
              </label>

              <div className="wa-form-2col">
                <div>
                  <label className="wa-field-label">AI Provider</label>
                  <select
                    className="input-field wa-compact-input"
                    value={aiProvider}
                    onChange={(e) => setAiProvider(e.target.value)}
                  >
                    <option value="gemini">Google Gemini (GEMINI_API_KEY)</option>
                    <option value="openai">OpenAI (OPENAI_API_KEY)</option>
                  </select>
                </div>
                <div>
                  <label className="wa-field-label">Model Name Override (Optional)</label>
                  <input
                    type="text"
                    className="input-field wa-compact-input"
                    placeholder={aiProvider === 'openai' ? 'gpt-4o-mini' : 'gemini-2.5-flash'}
                    value={aiModel}
                    onChange={(e) => setAiModel(e.target.value)}
                  />
                </div>
              </div>

              <div className="wa-form-2col">
                <div>
                  <label className="wa-field-label">Context Window (Recent Messages)</label>
                  <input
                    type="number"
                    min="2"
                    max="30"
                    className="input-field wa-compact-input"
                    value={aiMaxHistory}
                    onChange={(e) => setAiMaxHistory(e.target.value)}
                  />
                </div>
                <div>
                  <label className="wa-field-label">Human Handoff Keywords (comma-separated)</label>
                  <input
                    type="text"
                    className="input-field wa-compact-input"
                    value={aiKeywords}
                    onChange={(e) => setAiKeywords(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className="wa-field-label">Additional Admin Instructions (Optional)</label>
                <textarea
                  rows={2}
                  className="input-field wa-compact-input"
                  placeholder="e.g. Share shop opening hours Mon-Sat 9 AM to 8 PM when asked."
                  value={aiInstructions}
                  onChange={(e) => setAiInstructions(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  className="btn btn-primary wa-btn-sm"
                  onClick={handleSaveBasicSettings}
                  disabled={savingSettings}
                >
                  <Save size={14} /> {savingSettings ? 'Saving…' : 'Save AI & General Settings'}
                </button>
              </div>
            </div>

            <div className="wa-card glass-panel">
              <div className="wa-card-header">
                <div className="wa-card-title">
                  <Activity size={18} />
                  <h4>Recent Webhook Events ({webhookEvents.length})</h4>
                </div>
                <button className="wa-icon-refresh" onClick={refreshData} title="Refresh">
                  <RefreshCw size={14} />
                </button>
              </div>
              {webhookEvents.length === 0 ? (
                <div className="wa-empty-box">
                  <Webhook size={28} />
                  <p>No webhook events received yet.</p>
                  <span>Subscribe your Meta App to `messages`, `message_template_status_update`, and `smb_message_echoes`.</span>
                </div>
              ) : (
                <div className="wa-log-list">
                  {webhookEvents.map((ev) => (
                    <div key={ev.id} className="wa-log-row">
                      <span className={`wa-pill ${ev.processing_status === 'processed' ? 'wa-pill--success' : ev.processing_status === 'failed' ? 'wa-pill--err' : 'wa-pill--muted'}`}>
                        {ev.event_type} · {ev.processing_status}
                      </span>
                      <span className="wa-log-key">{ev.dedup_key}</span>
                      <span className="wa-log-time">{new Date(ev.created_at).toLocaleTimeString()}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="wa-card glass-panel">
              <div className="wa-card-header">
                <div className="wa-card-title">
                  <Shield size={18} />
                  <h4>Security & Audit Logs ({auditLogs.length})</h4>
                </div>
              </div>
              {auditLogs.length === 0 ? (
                <div className="wa-empty-box">
                  <Shield size={28} />
                  <p>No audit log entries yet.</p>
                </div>
              ) : (
                <div className="wa-log-list">
                  {auditLogs.map((log) => (
                    <div key={log.id} className="wa-log-row">
                      <span className="wa-pill wa-pill--info">{log.action}</span>
                      <span className="wa-log-key">{log.actor_name}</span>
                      <span className="wa-log-time">{new Date(log.created_at).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {activeTab === 'catalogue' && <ServiceCatalogue />}
      {activeTab === 'templates' && <TemplatesMenus />}
      {activeTab === 'automation' && <AutomationBuilder />}
    </div>
  );
}
