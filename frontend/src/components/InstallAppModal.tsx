import React, { useEffect, useState } from 'react';
import { Download, X, Share, PlusSquare, Sparkles, CheckCircle2 } from 'lucide-react';
import { usePwaInstall } from '../hooks/usePwaInstall.js';

const FIRST_VISIT_KEY = 'pwa_first_visit_prompted';

export const InstallAppModal: React.FC = () => {
  const {
    isInstalled,
    isIOS,
    installing,
    showFallbackGuide,
    triggerInstall
  } = usePwaInstall();

  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (isInstalled) {
      setVisible(false);
      return;
    }

    try {
      const alreadyShown = localStorage.getItem(FIRST_VISIT_KEY);
      if (alreadyShown) return;
    } catch {
      return;
    }

    const timer = setTimeout(() => {
      setVisible(true);
    }, 700);

    return () => clearTimeout(timer);
  }, [isInstalled]);

  const dismissModal = () => {
    try {
      localStorage.setItem(FIRST_VISIT_KEY, 'true');
    } catch {}
    setVisible(false);
  };

  const handleInstallNow = async () => {
    const result = await triggerInstall();
    try {
      localStorage.setItem(FIRST_VISIT_KEY, 'true');
    } catch {}
    if (result === 'accepted' || result === 'dismissed') {
      setVisible(false);
    }
  };

  if (!visible || isInstalled) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in">
      <div className="w-full max-w-sm bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden animate-in slide-in-from-bottom-4">
        <div className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-slate-900 p-1.5 shadow-md shrink-0">
                <img
                  src="/icons/icon-192.png"
                  alt="DYPIU TRACK"
                  className="w-full h-full object-contain rounded-xl"
                />
              </div>
              <div>
                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-extrabold uppercase tracking-wider mb-1">
                  <Sparkles className="w-3 h-3" /> App Ready
                </div>
                <h3 className="text-base font-extrabold text-slate-900 leading-tight">
                  Install DYPIU TRACK
                </h3>
              </div>
            </div>

            <button
              onClick={dismissModal}
              aria-label="Close install popup"
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs text-slate-600 mt-3 leading-relaxed">
            Install the app directly on your phone for instant QR attendance, live Juno ERP sync, and 0ms offline access.
          </p>

          <div className="mt-3 space-y-1.5 text-[11px] text-slate-600">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>Instant launch from home screen</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>Faster camera QR scanner</span>
            </div>
          </div>

          {showFallbackGuide && (
            <div className="mt-4 p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1.5">
              {isIOS ? (
                <>
                  <p className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Share className="w-3.5 h-3.5 text-indigo-600" /> Safari Install Steps:
                  </p>
                  <ol className="list-decimal list-inside space-y-1 text-[11px]">
                    <li>Tap <strong>Share</strong> at the bottom of Safari</li>
                    <li>Tap <strong>Add to Home Screen</strong> <PlusSquare className="w-3 h-3 inline text-slate-500" /></li>
                    <li>Tap <strong>Add</strong></li>
                  </ol>
                </>
              ) : (
                <p className="text-[11px]">
                  If the browser install prompt didn&apos;t open automatically, tap your browser menu (<strong>⋮</strong>) and select <strong>Install app</strong>.
                </p>
              )}
            </div>
          )}

          <div className="mt-5 flex items-center gap-2.5">
            <button
              onClick={dismissModal}
              className="flex-1 py-2.5 px-3 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold transition-colors cursor-pointer"
            >
              Not Now
            </button>
            <button
              onClick={handleInstallNow}
              disabled={installing}
              className="flex-[1.5] py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold shadow-sm flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer disabled:opacity-70"
            >
              <Download className={`w-4 h-4 ${installing ? 'animate-spin' : ''}`} />
              {installing ? 'Installing...' : 'Install App'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
