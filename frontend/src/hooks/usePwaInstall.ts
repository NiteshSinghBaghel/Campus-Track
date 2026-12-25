import { useState, useEffect, useCallback } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => (window as any).__deferredPrompt || null
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true
    );
  });
  const [isIOS, setIsIOS] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [showFallbackGuide, setShowFallbackGuide] = useState(false);

  useEffect(() => {
    if (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true
    ) {
      setIsInstalled(true);
      return;
    }

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    if ((window as any).__deferredPrompt) {
      setDeferredPrompt((window as any).__deferredPrompt);
    }

    const onPromptReady = () => {
      if ((window as any).__deferredPrompt) {
        setDeferredPrompt((window as any).__deferredPrompt);
        setShowFallbackGuide(false);
      }
    };

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      (window as any).__deferredPrompt = e;
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setShowFallbackGuide(false);
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      (window as any).__deferredPrompt = null;
      setShowFallbackGuide(false);
    };

    window.addEventListener('pwa-prompt-ready', onPromptReady);
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    window.addEventListener('pwa-installed', onAppInstalled);

    return () => {
      window.removeEventListener('pwa-prompt-ready', onPromptReady);
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
      window.removeEventListener('pwa-installed', onAppInstalled);
    };
  }, []);

  const triggerInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'fallback'> => {
    const promptEvent: BeforeInstallPromptEvent | null =
      deferredPrompt || (window as any).__deferredPrompt || null;

    if (promptEvent) {
      try {
        setInstalling(true);
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice.outcome === 'accepted') {
          setIsInstalled(true);
          setDeferredPrompt(null);
          (window as any).__deferredPrompt = null;
          return 'accepted';
        }
        setDeferredPrompt(null);
        (window as any).__deferredPrompt = null;
        return 'dismissed';
      } catch (err) {
        console.error('PWA install prompt error:', err);
        setShowFallbackGuide(true);
        return 'fallback';
      } finally {
        setInstalling(false);
      }
    }

    if (isIOS) {
      setShowFallbackGuide(true);
      return 'fallback';
    }

    // Wait briefly in case beforeinstallprompt fires right after load
    setInstalling(true);
    return new Promise((resolve) => {
      let attempts = 0;
      const interval = setInterval(async () => {
        attempts++;
        const latePrompt: BeforeInstallPromptEvent | null = (window as any).__deferredPrompt || null;
        if (latePrompt) {
          clearInterval(interval);
          try {
            await latePrompt.prompt();
            const res = await latePrompt.userChoice;
            (window as any).__deferredPrompt = null;
            setDeferredPrompt(null);
            if (res.outcome === 'accepted') {
              setIsInstalled(true);
              resolve('accepted');
            } else {
              resolve('dismissed');
            }
          } catch {
            setShowFallbackGuide(true);
            resolve('fallback');
          } finally {
            setInstalling(false);
          }
        } else if (attempts >= 6) {
          clearInterval(interval);
          setInstalling(false);
          setShowFallbackGuide(true);
          resolve('fallback');
        }
      }, 200);
    });
  }, [deferredPrompt, isIOS]);

  return {
    isInstalled,
    isIOS,
    installing,
    hasNativePrompt: Boolean(deferredPrompt || (typeof window !== 'undefined' && (window as any).__deferredPrompt)),
    showFallbackGuide,
    setShowFallbackGuide,
    triggerInstall
  };
}
