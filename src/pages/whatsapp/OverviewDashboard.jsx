import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  MessageSquare,
  MailWarning,
  Activity,
  CheckCircle2,
  Briefcase,
  Send,
  CheckCheck,
  AlertCircle,
  Ban,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { api } from '../../api';
import { useWhatsAppSocket } from '../../hooks/useWhatsAppSocket';
import { useToast } from '../../components/ToastContext';
import PremiumLoader from '../../components/PremiumLoader';

export default function OverviewDashboard({ statusData, onRefreshStatus }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { connected, on } = useWhatsAppSocket();

  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await api.getWhatsAppOverview();
        if (!cancelled) setOverview(data);
      } catch (err) {
        if (!cancelled) toast.error('Failed to load WhatsApp overview: ' + err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    const unsubNew = on('message:new', async () => {
      try {
        const data = await api.getWhatsAppOverview();
        if (!cancelled) setOverview(data);
      } catch {
        // silent
      }
    });
    const unsubStatus = on('message:status', async () => {
      try {
        const data = await api.getWhatsAppOverview();
        if (!cancelled) setOverview(data);
      } catch {
        // silent
      }
    });
    const unsubConv = on('conversation:updated', async () => {
      try {
        const data = await api.getWhatsAppOverview();
        if (!cancelled) setOverview(data);
      } catch {
        // silent
      }
    });

    return () => {
      cancelled = true;
      unsubNew();
      unsubStatus();
      unsubConv();
    };
  }, [on, toast]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const data = await api.getWhatsAppOverview();
      setOverview(data);
      if (onRefreshStatus) await onRefreshStatus();
    } catch (err) {
      toast.error('Refresh failed: ' + err.message);
    }
    setRefreshing(false);
  };

  if (loading) {
    return (
      <div className="wa-loader-wrap">
        <PremiumLoader text="Loading WhatsApp Overview..." />
      </div>
    );
  }

  const stats = overview?.message_stats || {};
  const meta = statusData?.meta || {};

  const kpis = [
    {
      label: 'Total Conversations',
      value: overview?.total_conversations ?? 0,
      icon: MessageSquare,
      accent: 'primary',
    },
    {
      label: 'Unread Messages',
      value: overview?.unread_messages ?? 0,
      icon: MailWarning,
      accent: 'warning',
    },
    {
      label: 'Active Conversations',
      value: overview?.active_conversations ?? 0,
      icon: Activity,
      accent: 'info',
    },
    {
      label: 'Resolved Conversations',
      value: overview?.resolved_conversations ?? 0,
      icon: CheckCircle2,
      accent: 'success',
    },
    {
      label: 'Pending Enquiries',
      value: overview?.pending_enquiries ?? 0,
      icon: Briefcase,
      accent: 'purple',
    },
    {
      label: 'Opted-Out Contacts',
      value: overview?.opted_out_contacts ?? 0,
      icon: Ban,
      accent: 'danger',
    },
  ];

  const deliveryCards = [
    { label: 'Inbound Received', value: stats.inbound || 0, icon: MessageSquare, color: '#06b6d4' },
    { label: 'Sent', value: stats.sent || 0, icon: Send, color: '#8b5cf6' },
    { label: 'Delivered', value: stats.delivered || 0, icon: CheckCheck, color: '#10b981' },
    { label: 'Read', value: stats.read || 0, icon: CheckCheck, color: '#38bdf8' },
    { label: 'Failed', value: stats.failed || 0, icon: AlertCircle, color: '#f43f5e' },
  ];

  return (
    <div className="wa-overview-wrap">
      <div className="wa-overview-toolbar">
        <div>
          <h3>WhatsApp Overview</h3>
          <p className="wa-sub-muted">
            Real-time conversation metrics, customer enquiries, and Meta Cloud API delivery tracking
          </p>
        </div>
        <div className="wa-overview-actions">
          <span className={`wa-pill ${connected ? 'wa-pill--success' : 'wa-pill--muted'}`}>
            Socket.IO: {connected ? 'Live' : 'Offline'}
          </span>
          <span className={`wa-pill ${meta.configured ? 'wa-pill--success' : 'wa-pill--warn'}`}>
            Meta API: {meta.configured ? 'Ready' : 'Needs Setup'}
          </span>
          <button className="btn btn-outline wa-btn-sm" onClick={handleRefresh} disabled={refreshing}>
            <RefreshCw size={14} className={refreshing ? 'spin' : ''} /> Refresh
          </button>
          <button className="btn btn-primary wa-btn-sm" onClick={() => navigate('/admin/whatsapp/inbox')}>
            Open Live Inbox <ArrowRight size={14} />
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="wa-kpi-grid">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className={`wa-kpi-card glass-panel wa-kpi--${k.accent}`}>
              <div className="wa-kpi-icon">
                <Icon size={20} />
              </div>
              <div className="wa-kpi-meta">
                <span className="wa-kpi-label">{k.label}</span>
                <strong className="wa-kpi-value">{k.value}</strong>
              </div>
            </div>
          );
        })}
      </div>

      {/* Delivery Statistics + 7-day Volume */}
      <div className="wa-grid-2">
        <div className="wa-card glass-panel">
          <div className="wa-card-header">
            <div className="wa-card-title">
              <CheckCheck size={18} />
              <h4>Message Delivery Statistics</h4>
            </div>
            <span className="wa-pill wa-pill--info">Total Outbound: {stats.outbound || 0}</span>
          </div>
          <div className="wa-delivery-grid">
            {deliveryCards.map((d) => {
              const Icon = d.icon;
              return (
                <div key={d.label} className="wa-delivery-item">
                  <div className="wa-delivery-top">
                    <Icon size={15} style={{ color: d.color }} />
                    <span>{d.label}</span>
                  </div>
                  <strong style={{ color: d.color }}>{d.value}</strong>
                </div>
              );
            })}
          </div>
        </div>

        <div className="wa-card glass-panel">
          <div className="wa-card-header">
            <div className="wa-card-title">
              <Activity size={18} />
              <h4>7-Day Message Traffic</h4>
            </div>
          </div>
          <div style={{ height: 210 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={overview?.daily_volume || []} margin={{ top: 5, right: 10, left: -15, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: 'var(--text-muted)', fontSize: 10 }} tickFormatter={(v) => v.slice(5)} />
                <YAxis allowDecimals={false} tick={{ fill: 'var(--text-muted)', fontSize: 10 }} />
                <Tooltip
                  contentStyle={{
                    background: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="inbound" name="Inbound" fill="#06b6d4" radius={[3, 3, 0, 0]} maxBarSize={24} />
                <Bar dataKey="outbound" name="Outbound" fill="#8b5cf6" radius={[3, 3, 0, 0]} maxBarSize={24} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
