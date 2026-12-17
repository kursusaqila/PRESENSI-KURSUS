import React, { useEffect, useState } from 'react';

interface StudentAvatarProps {
  src?: string;
  name: string;
  sizeClass?: string;
  priority?: boolean;
  roundedClass?: string;
}

export const StudentAvatar: React.FC<StudentAvatarProps> = React.memo(
  ({ src, name, sizeClass = 'w-10 h-10', priority = false, roundedClass = 'rounded-lg' }) => {
    const [failed, setFailed] = useState(false);

    useEffect(() => {
      setFailed(false);
    }, [src]);

    const initials = name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('');

    if (!src || failed) {
      return (
        <div
          className={`${sizeClass} ${roundedClass} bg-[#F3EBE6] border border-[#E2D4CB] text-[#62260a] font-semibold flex items-center justify-center shrink-0 select-none`}
          aria-label={`Foto ${name}`}
        >
          <span className="text-sm tracking-tight">{initials || 'KA'}</span>
        </div>
      );
    }

    return (
      <img
        src={src}
        alt={`Foto ${name}`}
        referrerPolicy="no-referrer"
        loading={priority ? 'eager' : 'lazy'}
        decoding={priority ? 'sync' : 'async'}
        onError={() => setFailed(true)}
        className={`${sizeClass} ${roundedClass} object-cover border border-[#E2D4CB] bg-[#F3EBE6] shrink-0`}
      />
    );
  },
);

StudentAvatar.displayName = 'StudentAvatar';
