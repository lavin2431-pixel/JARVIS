import React, { useEffect, useState } from 'react';
import { Download, Smartphone, WifiOff, Check } from 'lucide-react';
import { audioManager } from '../utils/audio';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true
    );
  });
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [showTip, setShowTip] = useState(false);

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const handleInstallClick = async () => {
    audioManager.playHudChirp('engage');
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
      return;
    }
    setShowTip((v) => !v);
  };

  return (
    <div className="relative inline-flex items-center gap-1.5">
      {!isOnline && (
        <span
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#FF3B30]/15 border border-[#FF3B30]/45 text-[#FF8A80] text-[10px] font-semibold"
          title="Offline — cached HUD active"
        >
          <WifiOff className="w-3 h-3" />
          <span className="hidden sm:inline">Offline</span>
        </span>
      )}

      {isInstalled ? (
        !compact ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-[11px] font-semibold">
            <Check className="w-3.5 h-3.5" />
            <span>App Installed</span>
          </span>
        ) : null
      ) : (
        <button
          type="button"
          onClick={handleInstallClick}
          className={`${
            compact
              ? 'px-2 py-1.5 rounded-xl text-[11px]'
              : 'px-3 py-2 rounded-xl text-xs min-h-[44px]'
          } hud-glass-button text-[#FFD54F] hover:border-[#FFD54F] font-semibold inline-flex items-center gap-1.5 cursor-pointer touch-manipulation`}
          title="Install J.A.R.V.I.S. app on Android Phone, Tablet, or Desktop"
        >
          {deferredPrompt ? (
            <Download className="w-3.5 h-3.5 text-[#FFB000]" />
          ) : (
            <Smartphone className="w-3.5 h-3.5 text-[#FFB000]" />
          )}
          <span className={compact ? 'hidden sm:inline' : ''}>Install App</span>
        </button>
      )}

      {showTip && !deferredPrompt && !isInstalled && (
        <div className="absolute right-0 top-full mt-2 w-64 p-3 rounded-2xl hud-glass-modal border border-[#FFB000]/35 text-[11px] text-[#F5F2EB] z-50 shadow-2xl space-y-1.5">
          <div className="font-bold text-[#FFD54F]">Install on Phone / Tablet</div>
          <p className="text-[#9CA3AF] leading-relaxed">
            In Chrome Android: tap the <strong className="text-[#F5F2EB]">⋮ Menu</strong> and select{' '}
            <strong className="text-[#FFD54F]">Add to Home screen / Install app</strong>. On iPad/iPhone: tap Share → Add to Home Screen.
          </p>
          <button
            type="button"
            onClick={() => setShowTip(false)}
            className="text-[10px] text-[#FFD54F] underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
};
