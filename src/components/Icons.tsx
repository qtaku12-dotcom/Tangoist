import React from 'react';

interface IconProps {
  className?: string;
}

/** 発音モデル用アイコン */
export const PronunciationModelIcon: React.FC<IconProps> = ({
  className = 'w-6 h-6',
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="14 24 62 58"
    className={className}
    aria-hidden="true"
  >
    <g
      fill="none"
      stroke="currentColor"
      strokeWidth="4.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M 41.5 29.5 C 44 33, 47.5 36.5, 50.5 39.5 C 52 41, 51.5 43.5, 49.5 44.5 C 47.5 45.5, 45.5 45.5, 44.5 47 C 43.5 48.5, 45.5 50.5, 45.5 52.5 C 45.5 54.5, 42 56, 38.5 57.5 C 36 58.5, 35.5 60.5, 37.5 61.5 C 39.5 62.5, 41 64.5, 40.5 68 C 40 72, 37 74.5, 32 74.5 L 19 73.5" />
      <path d="M 58.5 50.5 A 14 14 0 0 1 58.5 68.5" />
      <path d="M 65.5 42.5 A 24 24 0 0 1 65.5 76.5" />
    </g>
  </svg>
);

/** ソース用アイコン */
export const SourceIcon: React.FC<IconProps> = ({
  className = 'w-6 h-6',
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="2 3 20 19"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M5.6 15.6 L3.4 9.2 A2.5 2.5 0 0 1 5.0 6.1 L10.6 4.2 A2.5 2.5 0 0 1 13.7 5.8 L14.1 7.0" />
    <path d="M12.5 8.5 H17.5 A3 3 0 0 1 20.5 11.5 V15.2 A1.5 1.5 0 0 1 20.0 16.3 L16.3 20.0 A1.5 1.5 0 0 1 15.2 20.5 H12.5 A3 3 0 0 1 9.5 17.5 V11.5 A3 3 0 0 1 12.5 8.5 Z" />
    <path d="M15.5 20.4 V17.0 A1.5 1.5 0 0 1 17.0 15.5 H20.4" />
  </svg>
);

/** フラッシュカード用アイコン */
export const NotebookFlashcardIcon: React.FC<IconProps> = ({
  className = 'w-[22px] h-[22px]',
}) => (
  <svg viewBox="2 2.5 20 19" fill="none" className={className} aria-hidden="true">
    <rect
      x="4.5"
      y="5.5"
      width="9"
      height="13.5"
      rx="1.8"
      stroke="currentColor"
      strokeWidth="2.2"
      transform="rotate(-20 9 12.25)"
    />
    <path d="M12.9 4.8C14.1 4.8 15.1 5.6 15.3 6.8L16.3 12.4L12.9 4.8Z" fill="currentColor" />
    <path d="M16.9 6.6C18.1 7.1 18.7 8.4 18.3 9.6L16.8 14.2L16.9 6.6Z" fill="currentColor" />
  </svg>
);

/** ストーリー用アイコン */
export const ComicStoryIcon: React.FC<IconProps> = ({
  className = 'w-[22px] h-[22px]',
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M12 7.2C10.2 5.7 8 5.2 5.2 5.2C3.9 5.2 3 6.2 3 7.6V16.4C3 17.8 3.9 18.6 5.2 18.6C7.8 18.6 10.2 19 12 20.4V7.2Z" />
    <path d="M12 7.2C13.3 5.7 14.9 4.4 16.3 3.7C17.1 3.3 17.8 3.9 17.8 4.8V13.2C17.8 14.7 17.1 15.7 15.9 16.6C14.4 17.7 13.1 18.9 12 20.4" />
    <path d="M17.8 5.2H18.8C20.1 5.2 21 6.2 21 7.6V16.4C21 17.8 20.1 18.6 18.8 18.6C16.3 18.6 14 19.1 12 20.4" />
  </svg>
);

/** ライブラリ用アイコン */
export const CustomLibraryIcon: React.FC<IconProps> = ({
  className = 'w-[22px] h-[22px]',
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="4" y="4" width="5.2" height="5.2" rx="0.8" transform="rotate(45 6.6 6.6)" />
    <path d="M17.5 3.6 L20.7 9.4 H14.3 Z" />
    <circle cx="6.6" cy="17.4" r="3.1" />
    <rect x="14.4" y="14.3" width="6.2" height="6.2" rx="1" />
  </svg>
);

/** フィルター用アイコン */
export const GeminiFilterIcon: React.FC<IconProps> = ({
  className = 'w-[22px] h-[22px]',
}) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M5.5 4.5H18.5C19.4 4.5 19.9 5.5 19.3 6.2L14 12.5V18.5C14 19.6 13.1 20.5 12 20.5C10.9 20.5 10 19.6 10 18.5V12.5L4.7 6.2C4.1 5.5 4.6 4.5 5.5 4.5Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** ノートブック用アイコン */
export const NotebookIcon: React.FC<IconProps> = ({
  className = 'w-5 h-5',
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="24 14 52 67" 
    fill="none"
    stroke="currentColor"
    strokeWidth="6.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M 65.5 30.8
         L 69.5 34.5
         L 69.5 67.5
         Q 69.5 74.5 62.5 74.5
         L 37.5 74.5
         Q 30.5 74.5 30.5 67.5
         L 30.5 35.5
         Q 30.5 29.8 35.8 27.6
         L 51.8 21.1
         Q 59.0 18.2 59.0 25.8
         L 59.0 54.8
         Q 59.0 60.5 53.7 62.6
         L 40.5 67.9"
    />
  </svg>
);

