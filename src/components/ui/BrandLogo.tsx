import React from 'react';
import { useTheme } from '../../context/ThemeContext.tsx';

interface BrandLogoProps {
  variant?: 'full' | 'mark';
  tone?: 'auto' | 'light' | 'dark' | 'mono';
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'full',
  tone = 'auto',
  className = 'h-7 w-auto',
}) => {
  const { resolvedTheme } = useTheme();
  const effectiveTone = tone === 'auto' ? resolvedTheme : tone;

  let src = '/brand/myelectrade-logo-light.svg';
  if (variant === 'mark') {
    src =
      effectiveTone === 'dark'
        ? '/brand/myelectrade-mark-dark.svg'
        : '/brand/myelectrade-mark-light.svg';
  } else if (effectiveTone === 'dark') {
    src = '/brand/myelectrade-logo-dark.svg';
  } else if (effectiveTone === 'mono') {
    src = '/brand/myelectrade-logo-mono-black.svg';
  }

  return (
    <img
      src={src}
      alt="MyElectrade"
      className={className}
      decoding="async"
    />
  );
};
