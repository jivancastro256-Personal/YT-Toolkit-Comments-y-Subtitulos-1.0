import React from 'react';
import { ExternalLink } from 'lucide-react';
import { parseTimestampToSeconds, tokenizeYouTubeText } from '@/lib/youtube-text';

interface FormattedYouTubeTextProps {
  text: string;
  detectTimestamps?: boolean;
  onTimestampClick?: (seconds: number, label: string) => void;
  showExternalIcon?: boolean;
  linkClassName?: string;
  timestampClassName?: string;
}

export function FormattedYouTubeText({
  text,
  detectTimestamps = false,
  onTimestampClick,
  showExternalIcon = false,
  linkClassName = 'text-[#065FD4] dark:text-[#3EA6FF] font-normal hover:underline break-all cursor-pointer',
  timestampClassName = 'text-[#065FD4] dark:text-[#3EA6FF] font-mono font-medium mx-0.5',
}: FormattedYouTubeTextProps) {
  if (!text) return null;

  const segments = tokenizeYouTubeText(text, { detectTimestamps });

  return (
    <>
      {segments.map((seg, idx) => {
        if (seg.type === 'link' && seg.href) {
          return (
            <a
              key={idx}
              href={seg.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className={
                showExternalIcon
                  ? `${linkClassName} inline items-center gap-0.5`
                  : linkClassName
              }
            >
              <span>{seg.value}</span>
              {showExternalIcon && (
                <ExternalLink className="h-2.5 w-2.5 inline-block ml-0.5 -mt-0.5 opacity-75" />
              )}
            </a>
          );
        }

        if (seg.type === 'timestamp') {
          const seconds = parseTimestampToSeconds(seg.value);
          if (onTimestampClick && seconds !== null) {
            return (
              <button
                key={idx}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onTimestampClick(seconds, seg.value);
                }}
                title={`Ir al minuto ${seg.value}`}
                className={`${timestampClassName} hover:underline cursor-pointer`}
              >
                {seg.value}
              </button>
            );
          }

          return (
            <span key={idx} className={timestampClassName}>
              {seg.value}
            </span>
          );
        }

        return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
      })}
    </>
  );
}
