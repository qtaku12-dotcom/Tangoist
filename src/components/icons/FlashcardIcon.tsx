import React from 'react';

interface IconProps extends React.SVGProps<SVGSVGElement> {
  size?: number | string;
}

export const FlashcardIcon: React.FC<IconProps> = ({ size = 24, className = '', ...props }) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2" // システム全体の太さに馴染む太めの線
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`inline-block ${className}`}
      {...props}
    >
      {/* 1. 背面（奥）のカード */}
      <rect x="3" y="4" width="14" height="11" rx="2" />

      {/* 2. 前面（手前）のカード（背面を適度に隠すための塗りつぶし付き） */}
      <rect x="7" y="9" width="14" height="11" rx="2" fill="var(--color-bg, #f8fafc)" />
    </svg>
  );
};
