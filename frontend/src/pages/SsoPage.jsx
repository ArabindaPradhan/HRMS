import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Loader2 } from 'lucide-react';

// Deduplicate exchange calls per code across React StrictMode double-mounts
const inFlightExchanges = new Map();

export default function SsoPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { completeSso } = useAuth();
  const [error, setError] = useState('');

  useEffect(() => {
    const code = searchParams.get('code');
    const next = searchParams.get('next');
    const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';

    if (!code) {
      setError('Missing desktop handoff code.');
      return;
    }

    let promise = inFlightExchanges.get(code);
    if (!promise) {
      promise = completeSso(code);
      inFlightExchanges.set(code, promise);
    }

    let cancelled = false;
    promise
      .then(() => {
        if (!cancelled) navigate(safeNext, { replace: true });
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.response?.data?.error || 'Desktop sign-in link expired or invalid. Please sign in manually.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [searchParams, completeSso, navigate]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 px-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-sm border border-slate-200 p-8 text-center">
        <h2 className="text-xl font-bold text-slate-900">Signing you in from Desktop App</h2>
        {error ? (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-rose-600">{error}</p>
            <button
              onClick={() => navigate('/login', { replace: true })}
              className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium cursor-pointer"
            >
              Go to Login
            </button>
          </div>
        ) : (
          <p className="mt-3 inline-flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
            Verifying one-time handoff code...
          </p>
        )}
      </div>
    </div>
  );
}
