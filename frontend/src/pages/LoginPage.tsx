import React, { useState, useEffect } from 'react';
import { useAccounts } from '../context/AccountContext.js';
import { api } from '../services/api.js';
import { useNavigate } from 'react-router-dom';
import { usePwaInstall } from '../hooks/usePwaInstall.js';
import {
  Sparkles,
  Shield,
  Lock,
  User,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Download,
  Share,
  PlusSquare,
  Check
} from 'lucide-react';

export const LoginPage: React.FC = () => {
  const { login } = useAccounts();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingSeconds, setLoadingSeconds] = useState(0);
  const [error, setError] = useState('');

  // Pre-warm backend immediately on login page mount to prevent cold-boot timeouts
  useEffect(() => {
    api.wakeUpBackend();
  }, []);

  // Track elapsed loading seconds to give real-time feedback during cold start
  useEffect(() => {
    if (!loading) {
      setLoadingSeconds(0);
      return;
    }
    const interval = setInterval(() => {
      setLoadingSeconds(s => s + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [loading]);

  // PWA Install state (shared hook; never auto-calls prompt() without user click)
  const {
    isInstalled,
    isIOS,
    installing,
    showFallbackGuide,
    triggerInstall
  } = usePwaInstall();

  const handleInstallClick = async () => {
    await triggerInstall();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) {
      setError('Please enter your PRN/ERP Username and Password');
      return;
    }

    try {
      setLoading(true);
      setError('');
      await login(username.trim(), password);
      navigate('/');
    } catch (err: any) {
      setError(err?.message || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-white flex flex-col items-center justify-center p-4 selection:bg-indigo-500 selection:text-white relative">
      {/* Top Banner: Install App Button (hidden completely once installed) */}
      {!isInstalled && (
        <div className="w-full max-w-md mb-4 animate-in fade-in slide-in-from-top-3">
          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 flex items-center justify-between shadow-sm">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-indigo-500 to-cyan-500 flex items-center justify-center text-white shrink-0 shadow-sm">
                <Download className="w-4 h-4 animate-bounce" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">Install DYPIU TRACK App</p>
                <p className="text-[10px] text-slate-500 truncate">Add to phone home screen (PWA)</p>
              </div>
            </div>

            <button
              onClick={handleInstallClick}
              disabled={installing}
              className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs shadow-sm flex items-center gap-1.5 transition-all shrink-0 active:scale-95 cursor-pointer disabled:opacity-75"
            >
              <Download className={`w-3.5 h-3.5 ${installing ? 'animate-spin' : ''}`} />
              {installing ? 'Opening...' : 'Install'}
            </button>
          </div>

          {/* iOS Safari / Other Browser Instructions Accordion */}
          {showFallbackGuide && (
            <div className="mt-2 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-2 animate-in fade-in">
              {isIOS ? (
                <>
                  <p className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Share className="w-3.5 h-3.5 text-indigo-600" /> Install on iPhone / Safari:
                  </p>
                  <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-600">
                    <li>Tap the <strong>Share</strong> button at bottom of Safari</li>
                    <li>Scroll down and tap <strong>"Add to Home Screen"</strong> <PlusSquare className="w-3 h-3 inline text-slate-500" /></li>
                    <li>Tap <strong>"Add"</strong> in top right corner</li>
                  </ol>
                </>
              ) : (
                <>
                  <p className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5 text-indigo-600" /> Install to Home Screen:
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Tap browser menu (3-dots ⋮) &rarr; tap <strong>"Install app"</strong> or <strong>"Add to Home screen"</strong>.
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Installed banner removed as requested */}

      <div className="w-full max-w-md">
        {/* App Branding Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-24 h-24 rounded-3xl overflow-hidden shadow-xl shadow-slate-200/80 mb-4 bg-white p-2 border border-slate-100 animate-in zoom-in-50">
            <img src="/icons/icon-192.png" alt="DYPIU TRACK" className="w-full h-full object-contain" />
          </div>
          <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">DYPIU TRACK</h1>
          <p className="text-sm text-slate-500 font-medium mt-1">
            D. Y. Patil International University (DYPIU)
          </p>
          <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold">
            <Shield className="w-3.5 h-3.5 text-emerald-600" />
            Official Juno ERP Student Portal
          </div>
        </div>

        {/* Login Card */}
        <div className="bg-white border border-slate-200/80 rounded-3xl p-6 sm:p-8 shadow-xl shadow-slate-200/50">
          <div className="mb-6">
            <h2 className="text-xl font-bold text-slate-900">Student Login</h2>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Login with your ERP credentials. This will become your <strong>Primary Account</strong>. You can link and manage your peers' accounts inside.
            </p>
          </div>

          {error && (
            <div className="mb-5 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                PRN / Juno Username
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <User className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. 26015060100 or student email"
                  required
                  autoFocus
                  className="w-full pl-10 pr-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 text-sm focus:outline-none focus:border-indigo-500 focus:bg-white focus:ring-1 focus:ring-indigo-500 transition-all"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                ERP Password
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  required
                  className="w-full pl-10 pr-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 text-sm focus:outline-none focus:border-indigo-500 focus:bg-white focus:ring-1 focus:ring-indigo-500 transition-all"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-3.5 px-4 rounded-xl bg-gradient-to-r from-indigo-600 via-indigo-700 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white font-bold text-sm shadow-lg shadow-indigo-500/20 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer active:scale-[0.99]"
            >
              {loading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>
                    {loadingSeconds < 6
                      ? 'Authenticating with Juno ERP...'
                      : loadingSeconds < 16
                      ? 'Connecting to DYPIU Juno server...'
                      : 'Waking up secure server (please wait)...'}
                  </span>
                </>
              ) : (
                <>
                  <span>Login to Student Portal</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
