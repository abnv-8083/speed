import { useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import {
  LayoutDashboard,
  MessageSquare,
  Package,
  FileText,
  Workflow,
  Settings,
} from 'lucide-react';
import { useSubNav } from '../../components/SubNavContext';
import './WhatsAppManager.css';

const WHATSAPP_TABS = [
  { to: '/admin/whatsapp/overview',   icon: LayoutDashboard, label: 'Overview',   end: true },
  { to: '/admin/whatsapp/inbox',      icon: MessageSquare,   label: 'Live Inbox' },
  { to: '/admin/whatsapp/catalogue',  icon: Package,         label: 'Catalogue'  },
  { to: '/admin/whatsapp/templates',  icon: FileText,        label: 'Templates'  },
  { to: '/admin/whatsapp/automation', icon: Workflow,        label: 'Automation' },
  { to: '/admin/whatsapp/settings',   icon: Settings,        label: 'Setup & Logs' },
];

export default function WhatsAppLayout() {
  const { setTabs } = useSubNav();

  useEffect(() => {
    setTabs(WHATSAPP_TABS);
    return () => setTabs([]);
  }, [setTabs]);

  return (
    <div className="wa-module-layout">
      <div className="wa-module-content">
        <Outlet />
      </div>
    </div>
  );
}
