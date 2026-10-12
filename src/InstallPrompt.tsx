import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { BRAND } from './lib/brand';

type InstallChoice = { outcome: 'accepted' | 'dismissed'; platform: string };
type DeferredInstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<InstallChoice>;
};

let retainedInstallPrompt: DeferredInstallPrompt | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    retainedInstallPrompt = event as DeferredInstallPrompt;
    window.dispatchEvent(new Event('kynspal-install-available'));
  });
}

const DISMISS_DAYS = 1;

function isDismissed(key: string) {
  try {
    return Number(localStorage.getItem(key) || 0) > Date.now();
  } catch {
    return false;
  }
}

function rememberDismissal(key: string) {
  try {
    localStorage.setItem(
      key,
      String(Date.now() + DISMISS_DAYS * 24 * 60 * 60 * 1000),
    );
  } catch {
    // The banner remains dismissible for this visit if browser storage is blocked.
  }
}

function clearDismissal(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Installation state still hides the banner in standalone mode.
  }
}

export default function InstallPrompt() {
  const [visible, setVisible] = useState(false);
  const [platform, setPlatform] = useState<'ios' | 'android' | 'other'>('other');
  const [deferredPrompt, setDeferredPrompt] = useState<DeferredInstallPrompt | null>(retainedInstallPrompt);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const adminInstall = window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/');
  const dismissalKey = adminInstall
    ? 'kynspal-admin-install-prompt-dismissed-until-v1'
    : 'kynspal-client-install-prompt-dismissed-until-v1';

  useEffect(() => {
    if (!import.meta.env.PROD) return;

    const userAgent = navigator.userAgent;
    const isIOS = /iPhone|iPad|iPod/i.test(userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(userAgent);
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;

    if (isStandalone) return;

    const detectedPlatform = isIOS ? 'ios' : isAndroid ? 'android' : 'other';
    setPlatform(detectedPlatform);

    // Show iPhone instructions and an Android fallback even if the browser
    // does not expose its native install prompt event.
    if (!isDismissed(dismissalKey) && (isIOS || isAndroid)) setVisible(true);

    const handleInstallAvailable = () => {
      if (isDismissed(dismissalKey)) return;
      setDeferredPrompt(retainedInstallPrompt);
      setVisible(true);
    };

    const handleAppInstalled = () => {
      clearDismissal(dismissalKey);
      setDeferredPrompt(null);
      setVisible(false);
    };

    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('kynspal-install-available', handleInstallAvailable);
    if (retainedInstallPrompt && !isDismissed(dismissalKey)) {
      setDeferredPrompt(retainedInstallPrompt);
      setVisible(true);
    }
    return () => {
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('kynspal-install-available', handleInstallAvailable);
    };
  }, [dismissalKey]);

  if (!visible) return null;

  const dismiss = () => {
    rememberDismissal(dismissalKey);
    setVisible(false);
  };

  const install = async () => {
    if (!deferredPrompt) {
      setShowInstallHelp(true);
      return;
    }

    const prompt = deferredPrompt;
    setDeferredPrompt(null);
    retainedInstallPrompt = null;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') {
        clearDismissal(dismissalKey);
        setVisible(false);
      } else {
        dismiss();
      }
    } catch {
      setVisible(false);
    }
  };

  return (
    <aside className="install-prompt" role="region" aria-label={adminInstall ? 'Install KSS Admin' : `Install ${BRAND.name}`}>
      <div className="install-prompt__icon" aria-hidden="true"><Download size={21}/></div>
      <div className="install-prompt__copy">
        <strong>{platform === 'ios' ? 'Add to Home Screen' : adminInstall ? 'Install KSS Admin' : `Install ${BRAND.name}`}</strong>
        <span>{platform === 'ios'
          ? 'Open this page in Safari, tap Share, then choose Add to Home Screen.'
          : platform === 'android' && deferredPrompt
            ? adminInstall ? 'Install the admin app for direct dashboard access.' : 'Add the salon app for quicker booking.'
            : platform === 'android'
              ? showInstallHelp ? 'In Chrome, open the three-dot menu and tap Install app. Other browsers may offer Add to Home screen.' : 'Add the salon app for quicker access.'
              : ''}</span>
      </div>
      {platform === 'android' && <button className="install-prompt__action" type="button" onClick={install}>
        Install app
      </button>}
      <button className="install-prompt__close" type="button" onClick={dismiss} aria-label="Dismiss install message"><X size={19}/></button>
    </aside>
  );
}
