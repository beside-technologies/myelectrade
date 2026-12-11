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
        'Use the top-right menu button to switch pages, and tap numbered steps in each preview to inspect details.',
      uploadHint:
        'Take a photo directly with your phone camera or select files from your gallery when uploading receipts, CAC documents, or videos.',
    };
  }
  if (kind === 'tablet') {
    return {
      deviceLabel: 'Tablet',
      navHint:
        'Use the sidebar in landscape or the top menu in portrait. Tap any numbered step to read how each control works.',
      uploadHint:
        'Upload documents, photos, or walkaround clips directly from your tablet Photos or Files app.',
    };
  }
  return {
    deviceLabel: 'Desktop PC',
    navHint:
      'Use the left sidebar (which scrolls independently) to move between sections, and click numbered steps in any screen preview.',
    uploadHint:
      'Upload PDFs, images, or up to 50 MB MP4/MOV videos directly from your computer.',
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
