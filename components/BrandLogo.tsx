'use client';

import React from 'react';
import Image from 'next/image';

interface BrandLogoProps {
  variant?: 'navbar' | 'drawer';
  className?: string;
}

export function BrandLogo({ variant = 'navbar', className = '' }: BrandLogoProps) {
  const isNavbar = variant === 'navbar';

  return (
    <span className={`inline-flex items-center gap-2 min-w-0 select-none ${className}`}>
      <span
        className={`relative shrink-0 overflow-hidden transition-transform duration-200 group-hover:scale-[1.04] ${
          isNavbar ? 'h-7 w-7 sm:h-8 sm:w-8' : 'h-7 w-7'
        }`}
      >
        <Image
          src="/assets/aistudio/YT_Content_2_a5ce7e5b.png"
          alt="YouTube Content Kit"
          width={40}
          height={40}
          referrerPolicy="no-referrer"
          priority
          className="h-full w-full object-contain"
        />
      </span>
      <span
        className={`font-bold tracking-tight text-[#0F0F0F] dark:text-[#FFFFFF] font-heading leading-none truncate ${
          isNavbar
            ? 'text-[14px] sm:text-[16px] lg:text-[17px]'
            : 'text-[15px]'
        }`}
      >
        YouTube Content Kit
      </span>
    </span>
  );
}
