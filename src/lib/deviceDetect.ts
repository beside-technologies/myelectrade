import { useEffect, useState } from 'react';

export type DeviceKind = 'mobile' | 'tablet' | 'desktop';

export interface DeviceProfile {
  detectedDevice: DeviceKind;
  viewportWidth: number;
  isTouch: boolean;
  deviceLabel: string;
  navHint: string;
  uploadHint: string;
}

export function detectDeviceKind(input: {
  width: number;
  isCoarsePointer: boolean;
  maxTouchPoints: number;
  userAgent?: string;
}): DeviceKind {
  const ua = (input.userAgent ?? '').toLowerCase();
  const isMobileUa = /iphone|ipod|android.*mobile|windows phone/.test(ua);
  const isTabletUa = /ipad|tablet|playbook|silk|(android(?!.*mobile))/.test(ua);

  if (input.width < 768 || (isMobileUa && input.width < 900)) {
    return 'mobile';
  }
  if (
    (input.width >= 768 && input.width < 1024) ||
    isTabletUa ||
    (input.isCoarsePointer && input.maxTouchPoints > 1 && input.width < 1280)
  ) {
    return 'tablet';
  }
  return 'desktop';
}

export function getDeviceMetadata(kind: DeviceKind): Pick<
  DeviceProfile,
  'deviceLabel' | 'navHint' | 'uploadHint'
> {
  if (kind === 'mobile') {
    return {
      deviceLabel: 'Mobile Phone',
      navHint:
        'Tap the menu button in the top corner to switch pages. Swipe left or right on tab bars and tap numbered pins below each preview to explore.',
      uploadHint:
        'Use your phone camera directly when uploading transfer receipts, CAC certificates, or 50 MB unboxing videos.',
    };
  }
  if (kind === 'tablet') {
    return {
      deviceLabel: 'Tablet',
      navHint:
        'Tap sidebar tabs or use the compact drawer in portrait mode. Tap any numbered pin inside a screen to see step details side by side.',
      uploadHint:
        'Upload files from Photos, Files, or your tablet camera for receipts, CAC documents, and product walkaround videos.',
    };
  }
  return {
    deviceLabel: 'Desktop PC',
    navHint:
      'Use the persistent left sidebar and top search bar for fast switching. Click numbered pins inside each screen or step through with Previous / Next.',
    uploadHint:
      'Drag and drop PDFs, images, or 50 MB MP4/MOV clips directly from your computer. Warehouse clerks can also plug in a USB barcode scanner.',
  };
}

function readCurrentProfile(): DeviceProfile {
  if (typeof window === 'undefined') {
    return {
      detectedDevice: 'desktop',
      viewportWidth: 1280,
      isTouch: false,
      ...getDeviceMetadata('desktop'),
    };
  }

  const width = window.innerWidth;
  const isCoarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0;
  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const detectedDevice = detectDeviceKind({ width, isCoarsePointer, maxTouchPoints, userAgent });

  return {
    detectedDevice,
    viewportWidth: width,
    isTouch: isCoarsePointer || maxTouchPoints > 0,
    ...getDeviceMetadata(detectedDevice),
  };
}

export function useDeviceProfile(): DeviceProfile {
  const [profile, setProfile] = useState<DeviceProfile>(() => readCurrentProfile());

  useEffect(() => {
    const update = () => setProfile(readCurrentProfile());
    window.addEventListener('resize', update, { passive: true });
    window.addEventListener('orientationchange', update, { passive: true });
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return profile;
}
