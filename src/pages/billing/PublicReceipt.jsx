import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../../api';
import PremiumLoader from '../../components/PremiumLoader';
import InvoiceTemplate from '../../components/InvoiceTemplate';

export default function PublicReceipt() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [invoice, setInvoice] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await api.getPublicReceipt(token);
        if (!cancelled) setInvoice(data);
      } catch (err) {
        if (!cancelled) setError(err.message || 'Receipt not found');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <PremiumLoader text="Loading Receipt..." />
      </div>
    );
  }

  if (error || !invoice) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.75rem', padding: '2rem', textAlign: 'center' }}>
        <h2>Receipt Unavailable</h2>
        <p style={{ color: 'var(--text-muted)' }}>{error || 'This receipt link is invalid or expired.'}</p>
        <button className="btn btn-primary" onClick={() => navigate('/')}>Go to Speed@Net</button>
      </div>
    );
  }

  return (
    <InvoiceTemplate
      invoice={invoice}
      onBack={() => navigate('/')}
      backLabel="Speed@Net Home"
    />
  );
}
