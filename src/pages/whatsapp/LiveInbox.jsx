import { useEffect, useState, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Send,
  Paperclip,
  Check,
  CheckCheck,
  Clock,
  AlertCircle,
  UserCheck,
  Tag,
  StickyNote,
  CheckCircle2,
  RotateCcw,
  FileText,
  Download,
  ExternalLink,
  Plus,
  X,
  MessageSquare,
  ShieldAlert,
  Info,
  Trash2,
  ArrowLeft,
  Sparkles,
  Image as ImageIcon,
  UserPlus,
  Briefcase,
  Receipt,
} from 'lucide-react';
import { api } from '../../api';
import { useWhatsAppSocket } from '../../hooks/useWhatsAppSocket';
import { useToast } from '../../components/ToastContext';
import AppModal from '../../components/AppModal';
import PremiumLoader from '../../components/PremiumLoader';

function formatTimeShort(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

function getWindowStatus(conv) {
  if (!conv?.window_expires_at) return { open: false, label: 'No 24h window' };
  const ms = new Date(conv.window_expires_at).getTime() - Date.now();
  if (ms <= 0) return { open: false, label: '24h window expired' };
  const hrs = Math.floor(ms / (1000 * 60 * 60));
  const mins = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60));
  return { open: true, label: hrs > 0 ? `${hrs}h ${mins}m left` : `${mins}m left` };
}

function DeliveryTicks({ status, error }) {
  if (status === 'failed') {
    return (
      <span className="wa-tick wa-tick--failed" title={error?.message || 'Failed'}>
        <AlertCircle size={12} />
      </span>
    );
  }
  if (status === 'read') {
    return (
      <span className="wa-tick wa-tick--read" title="Read">
        <CheckCheck size={13} />
      </span>
    );
  }
  if (status === 'delivered') {
    return (
      <span className="wa-tick wa-tick--delivered" title="Delivered">
        <CheckCheck size={13} />
      </span>
    );
  }
  if (status === 'sent') {
    return (
      <span className="wa-tick wa-tick--sent" title="Sent">
        <Check size={13} />
      </span>
    );
  }
  return (
    <span className="wa-tick wa-tick--queued" title="Queued">
      <Clock size={12} />
    </span>
  );
}

function SecureMediaAttachment({ msg, onOpenImage }) {
  const [blobUrl, setBlobUrl] = useState(msg.media?.url || '');
  const [loadingMedia, setLoadingMedia] = useState(false);

  const loadBlob = async () => {
    if (blobUrl) return blobUrl;
    setLoadingMedia(true);
    try {
      const url = await api.fetchWhatsAppMediaBlobUrl(msg.id);
      setBlobUrl(url);
      return url;
    } catch {
      return '';
    } finally {
      setLoadingMedia(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (msg.type === 'image' && !blobUrl && msg.media?.fetch_status === 'ready') {
      api.fetchWhatsAppMediaBlobUrl(msg.id)
        .then((url) => {
          if (!cancelled) setBlobUrl(url);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [msg.id, msg.type, msg.media?.fetch_status, blobUrl]);

  if (msg.type === 'image') {
    return (
      <div className="wa-msg-media-img">
        {blobUrl ? (
          <img
            src={blobUrl}
            alt={msg.media?.filename || 'WhatsApp image'}
            onClick={() => onOpenImage(blobUrl, msg.media?.filename || 'Image')}
          />
        ) : (
          <button type="button" className="wa-media-load-btn" onClick={loadBlob} disabled={loadingMedia}>
            <ImageIcon size={16} />
            <span>{loadingMedia ? 'Loading image…' : msg.media?.fetch_status === 'pending' ? 'Fetching media…' : 'Load Image'}</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="wa-msg-media-doc">
      <FileText size={18} />
      <div className="wa-msg-doc-info">
        <span>{msg.media?.filename || 'Document'}</span>
        {msg.media?.size > 0 && (
          <small>{(msg.media.size / 1024).toFixed(1)} KB</small>
        )}
      </div>
      <button
        type="button"
        className="wa-doc-dl-btn"
        onClick={async () => {
          const url = await loadBlob();
          if (!url) return;
          const a = document.createElement('a');
          a.href = url;
          a.download = msg.media?.filename || 'whatsapp-file';
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.click();
        }}
        title="Download / View"
      >
        <Download size={14} />
      </button>
    </div>
  );
}

export default function LiveInbox() {
  const navigate = useNavigate();
  const toast = useToast();
  const { connected, on, joinConversation, leaveConversation } = useWhatsAppSocket();

  const [conversations, setConversations] = useState([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedId, setSelectedId] = useState(null);
  const [convDetail, setConvDetail] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  const [staffUsers, setStaffUsers] = useState([]);
  const [customers, setCustomers] = useState([]);

  // Composer state
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingFile, setPendingFile] = useState(null); // { dataUrl, mimeType, filename, type }
  const fileInputRef = useRef(null);
  const messagesEndRef = useRef(null);

  // Right profile drawer toggle
  const [showProfilePane, setShowProfilePane] = useState(true);
  const [newLabel, setNewLabel] = useState('');
  const [newNote, setNewNote] = useState('');

  // Modals
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [newChatPhone, setNewChatPhone] = useState('');
  const [newChatName, setNewChatName] = useState('');
  const [newChatCustomerId, setNewChatCustomerId] = useState('');
  const [startingChat, setStartingChat] = useState(false);

  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [metaTemplates, setMetaTemplates] = useState([]);
  const [templateName, setTemplateName] = useState('');
  const [templateLang, setTemplateLang] = useState('en_US');
  const [lightboxImage, setLightboxImage] = useState(null);

  const refreshConversations = useCallback(async (opts = {}) => {
    const params = {};
    const st = opts.status ?? statusFilter;
    const sq = opts.search ?? searchQuery;
    if (st && st !== 'all') params.status = st;
    if (sq.trim()) params.search = sq.trim();
    const list = await api.getWhatsAppConversations(params);
    setConversations(list || []);
  }, [statusFilter, searchQuery]);

  // Initial load of conversations, staff users, and customers
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const params = {};
        if (statusFilter !== 'all') params.status = statusFilter;
        if (searchQuery.trim()) params.search = searchQuery.trim();
        const [convs, users, custs] = await Promise.all([
          api.getWhatsAppConversations(params),
          api.getUsers().catch(() => []),
          api.getCustomers().catch(() => []),
        ]);
        if (cancelled) return;
        setConversations(convs || []);
        setStaffUsers(users || []);
        setCustomers(custs || []);
      } catch (err) {
        if (!cancelled) toast.error('Failed to load conversations: ' + err.message);
      } finally {
        if (!cancelled) setLoadingConvs(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [statusFilter, searchQuery, toast]);

  // Load selected conversation messages & CRM context
  useEffect(() => {
    if (!selectedId) return undefined;
    let cancelled = false;
    joinConversation(selectedId);

    (async () => {
      setLoadingMsgs(true);
      try {
        const [detail, msgs] = await Promise.all([
          api.getWhatsAppConversation(selectedId),
          api.getWhatsAppMessages(selectedId, 150),
        ]);
        if (cancelled) return;
        setConvDetail(detail);
        setMessages(msgs || []);
        if ((detail?.conversation?.unread_count || 0) > 0) {
          api.markWhatsAppRead(selectedId).catch(() => {});
        }
      } catch (err) {
        if (!cancelled) toast.error('Failed to load messages: ' + err.message);
      } finally {
        if (!cancelled) setLoadingMsgs(false);
      }
    })();

    return () => {
      cancelled = true;
      leaveConversation(selectedId);
    };
  }, [selectedId, joinConversation, leaveConversation, toast]);

  // Auto-scroll chat to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedId]);

  // Socket.IO live listeners
  useEffect(() => {
    const unsubMsg = on('message:new', ({ message, conversation }) => {
      if (conversation) {
        setConversations((prev) => {
          const filtered = prev.filter((c) => c.id !== conversation.id);
          return [conversation, ...filtered];
        });
        if (conversation.id === selectedId) {
          setConvDetail((prev) => (prev ? { ...prev, conversation } : { conversation, works: [], invoices: [] }));
        }
      }
      if (message && message.conversation_id === selectedId) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === message.id)) return prev;
          return [...prev, message];
        });
        if (message.direction === 'inbound') {
          api.markWhatsAppRead(selectedId).catch(() => {});
        }
      }
    });

    const unsubMsgUpdate = on('message:updated', (updatedMsg) => {
      if (updatedMsg.conversation_id === selectedId) {
        setMessages((prev) => prev.map((m) => (m.id === updatedMsg.id ? updatedMsg : m)));
      }
    });

    const unsubStatus = on('message:status', (payload) => {
      if (payload.conversation_id === selectedId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === payload.message_id
              ? { ...m, status: payload.status, status_timestamps: payload.status_timestamps, error: payload.error }
              : m
          )
        );
      }
    });

    const unsubConv = on('conversation:updated', (updatedConv) => {
      setConversations((prev) => {
        const exists = prev.some((c) => c.id === updatedConv.id);
        if (!exists) return [updatedConv, ...prev];
        return prev.map((c) => (c.id === updatedConv.id ? updatedConv : c));
      });
      if (updatedConv.id === selectedId) {
        setConvDetail((prev) => (prev ? { ...prev, conversation: updatedConv } : null));
      }
    });

    return () => {
      unsubMsg();
      unsubMsgUpdate();
      unsubStatus();
      unsubConv();
    };
  }, [on, selectedId]);

  const activeConv = convDetail?.conversation || conversations.find((c) => c.id === selectedId) || null;
  const contact = activeConv?.contact_id || null;
  const customer = activeConv?.customer_id || null;
  const windowInfo = getWindowStatus(activeConv);
  const isOptedOut = Boolean(contact?.opt_out);

  const handleFilePick = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 16 * 1024 * 1024) {
      toast.error('File exceeds 16 MB WhatsApp media limit');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const isImg = file.type.startsWith('image/');
      setPendingFile({
        dataUrl: reader.result,
        mimeType: file.type || 'application/octet-stream',
        filename: file.name,
        type: isImg ? 'image' : 'document',
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSendReply = async (e) => {
    if (e) e.preventDefault();
    if (!selectedId || sending) return;
    if (!pendingFile && !replyText.trim()) return;

    setSending(true);
    try {
      const body = pendingFile
        ? {
            type: pendingFile.type,
            dataUrl: pendingFile.dataUrl,
            mimeType: pendingFile.mimeType,
            filename: pendingFile.filename,
            caption: replyText.trim(),
          }
        : {
            type: 'text',
            text: replyText.trim(),
          };

      const sentMsg = await api.sendWhatsAppMessage(selectedId, body);
      setMessages((prev) => (prev.some((m) => m.id === sentMsg.id) ? prev : [...prev, sentMsg]));
      setReplyText('');
      setPendingFile(null);
      refreshConversations().catch(() => {});
    } catch (err) {
      toast.error(err.message);
    }
    setSending(false);
  };

  const openTemplatePicker = async () => {
    setShowTemplateModal(true);
    try {
      const res = await api.getWhatsAppMetaTemplates();
      setMetaTemplates(res.data || []);
      if (res.data?.length && !templateName) {
        setTemplateName(res.data[0].name);
        setTemplateLang(res.data[0].language || 'en_US');
      }
    } catch {
      setMetaTemplates([]);
    }
  };

  const handleSendTemplate = async (e) => {
    e.preventDefault();
    if (!selectedId || !templateName.trim()) return;
    setSending(true);
    try {
      const sentMsg = await api.sendWhatsAppMessage(selectedId, {
        type: 'template',
        templateName: templateName.trim(),
        languageCode: templateLang.trim() || 'en_US',
      });
      setMessages((prev) => (prev.some((m) => m.id === sentMsg.id) ? prev : [...prev, sentMsg]));
      setShowTemplateModal(false);
      toast.success('Template message sent');
    } catch (err) {
      toast.error(err.message);
    }
    setSending(false);
  };

  const handleStartConversation = async (e) => {
    e.preventDefault();
    if (!newChatCustomerId && !newChatPhone.trim()) {
      toast.error('Select a CRM customer or enter a WhatsApp phone number');
      return;
    }
    setStartingChat(true);
    try {
      const conv = await api.startWhatsAppConversation({
        customer_id: newChatCustomerId || undefined,
        phone: newChatPhone.trim() || undefined,
        name: newChatName.trim() || undefined,
      });
      setShowNewChatModal(false);
      setNewChatPhone('');
      setNewChatName('');
      setNewChatCustomerId('');
      await refreshConversations();
      setSelectedId(conv.id);
    } catch (err) {
      toast.error(err.message);
    }
    setStartingChat(false);
  };

  const handleAssignStaff = async (userId) => {
    if (!selectedId) return;
    try {
      await api.assignWhatsAppConversation(selectedId, userId || null);
      toast.success('Conversation assignment updated');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleStatusChange = async (newStatus) => {
    if (!selectedId) return;
    try {
      await api.updateWhatsAppConvStatus(selectedId, newStatus);
      toast.success(`Marked as ${newStatus}`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleAddLabel = async (e) => {
    e.preventDefault();
    if (!selectedId || !newLabel.trim()) return;
    const next = [...new Set([...(activeConv?.labels || []), newLabel.trim()])];
    try {
      await api.updateWhatsAppLabels(selectedId, next);
      setNewLabel('');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleRemoveLabel = async (lbl) => {
    if (!selectedId) return;
    const next = (activeConv?.labels || []).filter((l) => l !== lbl);
    try {
      await api.updateWhatsAppLabels(selectedId, next);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!selectedId || !newNote.trim()) return;
    try {
      await api.addWhatsAppNote(selectedId, newNote.trim());
      setNewNote('');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleDeleteNote = async (noteId) => {
    if (!selectedId) return;
    try {
      await api.deleteWhatsAppNote(selectedId, noteId);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleToggleOptOut = async () => {
    if (!contact) return;
    try {
      await api.toggleWhatsAppOptOut(contact.id || contact._id, {
        opt_out: !isOptedOut,
      });
      toast.success(!isOptedOut ? 'Contact opted out' : 'Contact opted back in');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleToggleAI = async () => {
    if (!selectedId || !activeConv) return;
    const nextAI = !(activeConv.ai_enabled !== false && !activeConv.human_handoff);
    try {
      await api.toggleWhatsAppConvAI(selectedId, {
        ai_enabled: nextAI,
        human_handoff: !nextAI ? activeConv.human_handoff : false,
      });
      toast.success(nextAI ? 'Automated & AI replies resumed' : 'Switched to manual staff mode');
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className={`wa-inbox-shell glass-panel ${selectedId ? 'wa-inbox-shell--chat-open' : ''}`}>
      {/* ── LEFT PANE: CONVERSATION LIST ── */}
      <aside className="wa-conv-pane">
        <div className="wa-conv-header">
          <div className="wa-conv-title-row">
            <h4>
              Conversations
              <span className={`wa-live-dot ${connected ? 'online' : ''}`} title={connected ? 'Socket.IO Live' : 'Disconnected'} />
            </h4>
            <button className="btn btn-primary wa-new-chat-btn" onClick={() => setShowNewChatModal(true)} title="New Conversation">
              <Plus size={14} /> New
            </button>
          </div>
          <div className="wa-search-wrap">
            <Search size={14} className="wa-search-icon" />
            <input
              type="text"
              className="input-field wa-search-input"
              placeholder="Search phone, name, label..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <div className="wa-status-tabs">
            {[
              { id: 'all', label: 'All' },
              { id: 'active', label: 'Active' },
              { id: 'pending', label: 'Pending' },
              { id: 'resolved', label: 'Resolved' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                className={`wa-status-tab ${statusFilter === t.id ? 'active' : ''}`}
                onClick={() => setStatusFilter(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="wa-conv-list">
          {loadingConvs ? (
            <div className="wa-conv-empty">
              <PremiumLoader text="Loading chats…" />
            </div>
          ) : conversations.length === 0 ? (
            <div className="wa-conv-empty">
              <MessageSquare size={32} />
              <p>No conversations found</p>
              <span>Inbound WhatsApp messages and new CRM chats appear here in real time.</span>
            </div>
          ) : (
            conversations.map((conv) => {
              const displayName = conv.customer_id?.name || conv.contact_id?.profile_name || conv.contact_id?.phone_e164 || conv.wa_id;
              const isSelected = conv.id === selectedId;
              const initials = displayName.slice(0, 2).toUpperCase();
              return (
                <button
                  key={conv.id}
                  type="button"
                  className={`wa-conv-item ${isSelected ? 'active' : ''}`}
                  onClick={() => setSelectedId(conv.id)}
                >
                  <div className="wa-conv-avatar">{initials}</div>
                  <div className="wa-conv-meta">
                    <div className="wa-conv-row-top">
                      <span className="wa-conv-name">{displayName}</span>
                      <span className="wa-conv-time">{formatTimeShort(conv.last_message_at)}</span>
                    </div>
                    <div className="wa-conv-row-mid">
                      <span className="wa-conv-preview">{conv.last_message_preview || 'No messages yet'}</span>
                      {conv.unread_count > 0 && (
                        <span className="wa-unread-badge">{conv.unread_count}</span>
                      )}
                    </div>
                    <div className="wa-conv-row-tags">
                      <span className={`wa-mini-tag wa-mini-tag--${conv.status}`}>{conv.status}</span>
                      {conv.assigned_to?.name && (
                        <span className="wa-mini-tag wa-mini-tag--staff">{conv.assigned_to.name}</span>
                      )}
                      {(conv.labels || []).slice(0, 2).map((l) => (
                        <span key={l} className="wa-mini-tag">{l}</span>
                      ))}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* ── CENTER PANE: CHAT THREAD ── */}
      <section className="wa-thread-pane">
        {!selectedId || !activeConv ? (
          <div className="wa-thread-empty">
            <MessageSquare size={46} />
            <h3>Speed@Net WhatsApp Live Inbox</h3>
            <p>Select a conversation on the left or click New to message a customer via the Meta Cloud API.</p>
          </div>
        ) : (
          <>
            <div className="wa-thread-header">
              <div className="wa-thread-header-left">
                <button
                  type="button"
                  className="wa-mobile-back-btn"
                  onClick={() => setSelectedId(null)}
                  aria-label="Back to conversations"
                >
                  <ArrowLeft size={17} />
                </button>
                <div className="wa-conv-avatar">
                  {(customer?.name || contact?.profile_name || activeConv.wa_id).slice(0, 2).toUpperCase()}
                </div>
                <div className="wa-thread-title">
                  <h4>{customer?.name || contact?.profile_name || contact?.phone_e164 || activeConv.wa_id}</h4>
                  <span>
                    {contact?.phone_e164 || `+${activeConv.wa_id}`} · {activeConv.language === 'ml' ? 'Malayalam' : 'English'}
                  </span>
                </div>
              </div>

              <div className="wa-thread-header-actions">
                <span className={`wa-pill ${windowInfo.open ? 'wa-pill--success' : 'wa-pill--warn'}`}>
                  {windowInfo.open ? `24h Open (${windowInfo.label})` : windowInfo.label}
                </span>
                {activeConv.status !== 'resolved' ? (
                  <button
                    type="button"
                    className="btn btn-outline wa-btn-xs"
                    onClick={() => handleStatusChange('resolved')}
                  >
                    <CheckCircle2 size={14} /> Resolve
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-outline wa-btn-xs"
                    onClick={() => handleStatusChange('active')}
                  >
                    <RotateCcw size={14} /> Reopen
                  </button>
                )}
                <button
                  type="button"
                  className={`wa-icon-btn ${showProfilePane ? 'active' : ''}`}
                  onClick={() => setShowProfilePane((v) => !v)}
                  title="Toggle Customer & Staff Panel"
                >
                  <Info size={16} />
                </button>
              </div>
            </div>

            <div className="wa-messages-scroll">
              {loadingMsgs ? (
                <div className="wa-conv-empty">
                  <PremiumLoader text="Loading messages…" />
                </div>
              ) : messages.length === 0 ? (
                <div className="wa-conv-empty">
                  <MessageSquare size={32} />
                  <p>No messages in this conversation yet</p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isOut = msg.direction === 'outbound';
                  return (
                    <div key={msg.id} className={`wa-msg-row ${isOut ? 'wa-msg-row--out' : 'wa-msg-row--in'}`}>
                      <div className={`wa-msg-bubble ${isOut ? 'out' : 'in'}`}>
                        {msg.source && msg.source !== 'customer' && (
                          <div className="wa-msg-source">
                            {msg.source === 'whatsapp_business_app'
                              ? 'WhatsApp Business App'
                              : msg.source === 'crm_staff'
                              ? msg.sender_name || 'Staff'
                              : msg.source.toUpperCase()}
                          </div>
                        )}
                        {['image', 'document', 'audio', 'video'].includes(msg.type) && (
                          <SecureMediaAttachment
                            msg={msg}
                            onOpenImage={(url, title) => setLightboxImage({ url, title })}
                          />
                        )}
                        {msg.text && <div className="wa-msg-text">{msg.text}</div>}
                        <div className="wa-msg-footer">
                          <span>{formatTimeShort(msg.created_at)}</span>
                          {isOut && <DeliveryTicks status={msg.status} error={msg.error} />}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Composer */}
            <div className="wa-composer-wrap">
              {isOptedOut ? (
                <div className="wa-policy-banner wa-policy-banner--err">
                  <ShieldAlert size={16} />
                  <span>This customer has opted out of WhatsApp messages. Messaging is blocked unless they opt back in.</span>
                </div>
              ) : !windowInfo.open ? (
                <div className="wa-policy-banner wa-policy-banner--warn">
                  <Clock size={16} />
                  <span>24-hour customer service window is closed. Meta policy requires an approved template to message first.</span>
                  <button type="button" className="btn btn-primary wa-btn-xs" onClick={openTemplatePicker}>
                    <Sparkles size={13} /> Send Template
                  </button>
                </div>
              ) : null}

              {pendingFile && (
                <div className="wa-pending-file">
                  <Paperclip size={14} />
                  <span>{pendingFile.filename}</span>
                  <button type="button" onClick={() => setPendingFile(null)}>
                    <X size={14} />
                  </button>
                </div>
              )}

              <form className="wa-composer-form" onSubmit={handleSendReply}>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.pdf,.doc,.docx"
                  style={{ display: 'none' }}
                  onChange={handleFilePick}
                />
                <button
                  type="button"
                  className="wa-icon-btn"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isOptedOut || !windowInfo.open || sending}
                  title="Attach Image or PDF/Document"
                >
                  <Paperclip size={17} />
                </button>
                <button
                  type="button"
                  className="wa-icon-btn"
                  onClick={openTemplatePicker}
                  disabled={isOptedOut || sending}
                  title="Send Approved WhatsApp Template"
                >
                  <Sparkles size={17} />
                </button>
                <textarea
                  rows={1}
                  className="wa-composer-input"
                  placeholder={
                    isOptedOut
                      ? 'Customer opted out'
                      : !windowInfo.open
                      ? 'Use an approved template outside 24h window...'
                      : 'Type a reply (Enter to send, Shift+Enter for new line)...'
                  }
                  value={replyText}
                  disabled={isOptedOut || !windowInfo.open || sending}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendReply();
                    }
                  }}
                />
                <button
                  type="submit"
                  className="btn btn-primary wa-send-btn"
                  disabled={isOptedOut || !windowInfo.open || sending || (!replyText.trim() && !pendingFile)}
                >
                  <Send size={16} />
                </button>
              </form>
            </div>
          </>
        )}
      </section>

      {/* ── RIGHT PANE: CUSTOMER PROFILE, STAFF ASSIGNMENT & NOTES ── */}
      {selectedId && activeConv && showProfilePane && (
        <aside className="wa-profile-pane">
          <div className="wa-profile-section">
            <h5>Customer Profile</h5>
            <div className="wa-profile-card">
              <strong>{customer?.name || contact?.profile_name || 'Unlinked Contact'}</strong>
              <span>{contact?.phone_e164 || `+${activeConv.wa_id}`}</span>
              {customer?.email && <span>{customer.email}</span>}
              {customer ? (
                <button
                  type="button"
                  className="wa-link-btn"
                  onClick={() => navigate(`/admin/billing/customers/${customer.id || customer._id}`)}
                >
                  <ExternalLink size={13} /> Open CRM Profile
                </button>
              ) : (
                <span className="wa-muted-hint">CRM auto-linking activates in Phase 4 (or create manually in Customers)</span>
              )}
            </div>
          </div>

          <div className="wa-profile-section">
            <h5>
              <UserCheck size={13} /> Assign & Status
            </h5>
            <div className="wa-form-stack">
              <select
                className="input-field wa-compact-input"
                value={activeConv.assigned_to?.id || activeConv.assigned_to?._id || ''}
                onChange={(e) => handleAssignStaff(e.target.value)}
              >
                <option value="">Unassigned</option>
                {staffUsers.map((u) => (
                  <option key={u.id || u._id} value={u.id || u._id}>
                    {u.name} ({u.role || 'admin'})
                  </option>
                ))}
              </select>

              <select
                className="input-field wa-compact-input"
                value={activeConv.status}
                onChange={(e) => handleStatusChange(e.target.value)}
              >
                <option value="active">Active</option>
                <option value="pending">Pending</option>
                <option value="resolved">Resolved</option>
              </select>
            </div>
          </div>

          <div className="wa-profile-section">
            <h5>
              <Tag size={13} /> Labels
            </h5>
            <div className="wa-label-chips">
              {(activeConv.labels || []).map((lbl) => (
                <span key={lbl} className="wa-label-chip">
                  {lbl}
                  <button type="button" onClick={() => handleRemoveLabel(lbl)}>
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
            <form className="wa-inline-add" onSubmit={handleAddLabel}>
              <input
                type="text"
                className="input-field wa-compact-input"
                placeholder="Add label..."
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
              />
              <button type="submit" className="btn btn-outline wa-btn-xs">Add</button>
            </form>
          </div>

          <div className="wa-profile-section">
            <h5>
              <StickyNote size={13} /> Internal Staff Notes
            </h5>
            <form className="wa-inline-add" onSubmit={handleAddNote}>
              <input
                type="text"
                className="input-field wa-compact-input"
                placeholder="Private note..."
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
              />
              <button type="submit" className="btn btn-outline wa-btn-xs">Save</button>
            </form>
            <div className="wa-notes-list">
              {(activeConv.notes || []).length === 0 ? (
                <span className="wa-muted-hint">No internal notes yet</span>
              ) : (
                [...(activeConv.notes || [])].reverse().map((note) => (
                  <div key={note._id} className="wa-note-item">
                    <div className="wa-note-head">
                      <span>{note.author_name || 'Staff'}</span>
                      <button type="button" onClick={() => handleDeleteNote(note._id)}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <p>{note.text}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          {convDetail && (convDetail.works?.length > 0 || convDetail.invoices?.length > 0) && (
            <div className="wa-profile-section">
              <h5>CRM Activity</h5>
              {convDetail.works?.slice(0, 3).map((w) => (
                <button
                  key={w._id}
                  type="button"
                  className="wa-crm-mini-link"
                  onClick={() => navigate(`/admin/billing/works/${w._id}`)}
                >
                  <Briefcase size={13} />
                  <span>{w.work_id} · {w.title}</span>
                </button>
              ))}
              {convDetail.invoices?.slice(0, 3).map((inv) => (
                <div key={inv._id} className="wa-crm-mini-link">
                  <Receipt size={13} />
                  <span>₹{Number(inv.total_amount).toFixed(2)} · {inv.payment_method}</span>
                </div>
              ))}
            </div>
          )}

          <div className="wa-profile-section" style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            <button
              type="button"
              className="btn btn-outline wa-btn-xs"
              style={{ width: '100%' }}
              onClick={handleToggleAI}
            >
              <Sparkles size={13} />
              {activeConv.ai_enabled !== false && !activeConv.human_handoff
                ? 'Pause Bot / AI (Manual Staff Mode)'
                : 'Resume Bot / AI Assistant'}
            </button>
            <button
              type="button"
              className={`btn wa-btn-xs ${isOptedOut ? 'btn-primary' : 'btn-outline'}`}
              style={{ width: '100%' }}
              onClick={handleToggleOptOut}
            >
              <ShieldAlert size={13} />
              {isOptedOut ? 'Re-enable WhatsApp (Opt In)' : 'Mark Opted Out'}
            </button>
          </div>
        </aside>
      )}

      {/* ── NEW CONVERSATION MODAL ── */}
      {showNewChatModal && (
        <AppModal
          title="Start WhatsApp Conversation"
          onClose={() => setShowNewChatModal(false)}
          width="420px"
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setShowNewChatModal(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={handleStartConversation} disabled={startingChat}>
                <UserPlus size={14} /> {startingChat ? 'Opening…' : 'Open Chat'}
              </button>
            </>
          }
        >
          <form onSubmit={handleStartConversation} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div>
              <label className="wa-field-label">Select Existing CRM Customer (Optional)</label>
              <select
                className="input-field"
                value={newChatCustomerId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setNewChatCustomerId(cid);
                  const found = customers.find((c) => (c.id || c._id) === cid);
                  if (found) {
                    setNewChatPhone(found.phone || '');
                    setNewChatName(found.name || '');
                  }
                }}
              >
                <option value="">-- Enter phone manually --</option>
                {customers.map((c) => (
                  <option key={c.id || c._id} value={c.id || c._id}>
                    {c.name} ({c.phone})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="wa-field-label">WhatsApp Phone Number *</label>
              <input
                type="text"
                className="input-field"
                placeholder="e.g. +91 9876543210"
                value={newChatPhone}
                onChange={(e) => setNewChatPhone(e.target.value)}
              />
            </div>
            <div>
              <label className="wa-field-label">Contact Name (Optional)</label>
              <input
                type="text"
                className="input-field"
                placeholder="Customer name"
                value={newChatName}
                onChange={(e) => setNewChatName(e.target.value)}
              />
            </div>
          </form>
        </AppModal>
      )}

      {/* ── SEND TEMPLATE MODAL ── */}
      {showTemplateModal && (
        <AppModal
          title="Send Approved WhatsApp Template"
          onClose={() => setShowTemplateModal(false)}
          width="440px"
          footer={
            <>
              <button type="button" className="btn btn-secondary" onClick={() => setShowTemplateModal(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={handleSendTemplate} disabled={sending || !templateName.trim()}>
                <Send size={14} /> {sending ? 'Sending…' : 'Send Template'}
              </button>
            </>
          }
        >
          <form onSubmit={handleSendTemplate} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {metaTemplates.length > 0 ? (
              <div>
                <label className="wa-field-label">Meta Approved Templates</label>
                <select
                  className="input-field"
                  value={templateName}
                  onChange={(e) => {
                    const tpl = metaTemplates.find((t) => t.name === e.target.value);
                    setTemplateName(e.target.value);
                    if (tpl?.language) setTemplateLang(tpl.language);
                  }}
                >
                  {metaTemplates.map((t) => (
                    <option key={`${t.name}-${t.language}`} value={t.name}>
                      {t.name} ({t.language} · {t.status})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <p className="wa-muted-hint">
                Enter an approved Meta template name manually (or configure WHATSAPP_BUSINESS_ACCOUNT_ID to fetch templates automatically).
              </p>
            )}
            <div>
              <label className="wa-field-label">Template Name *</label>
              <input
                type="text"
                className="input-field"
                placeholder="e.g. hello_world"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
              />
            </div>
            <div>
              <label className="wa-field-label">Language Code</label>
              <input
                type="text"
                className="input-field"
                placeholder="en_US"
                value={templateLang}
                onChange={(e) => setTemplateLang(e.target.value)}
              />
            </div>
          </form>
        </AppModal>
      )}

      {/* ── IMAGE LIGHTBOX MODAL ── */}
      {lightboxImage && (
        <AppModal
          title={lightboxImage.title}
          onClose={() => setLightboxImage(null)}
          width="720px"
        >
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.title}
              style={{ maxWidth: '100%', maxHeight: '70vh', borderRadius: '8px' }}
            />
          </div>
        </AppModal>
      )}
    </div>
  );
}
