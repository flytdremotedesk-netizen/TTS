import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';

interface CoverArtworkProps {
  src: string;
  alt: string;
  title?: string;
  className?: string;
}

export function CoverArtwork({ src, alt, title, className = '' }: CoverArtworkProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed || !src) {
    return (
      <div
        className={`relative flex flex-col items-center justify-center bg-gradient-to-br from-slate-800 to-slate-950 text-white p-3 text-center select-none ${className}`}
      >
        <BookOpen className="w-5 h-5 text-slate-300 mb-1.5" aria-hidden="true" />
        {title && (
          <span className="font-serif text-xs leading-snug line-clamp-2 text-slate-100">
            {title}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}
