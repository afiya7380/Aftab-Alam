import { useEffect, useState } from 'react';
import { isCustomAvatarDataUrl } from '../shared/avatar.ts';
import { AVATARS, COSMETICS } from '../shared/catalog.ts';

interface AvatarBadgeProps {
  avatarId: string;
  frameId?: string;
  username?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  showOnlineDot?: boolean;
  isOnline?: boolean;
}

export function AvatarBadge({
  avatarId,
  frameId = 'none',
  username = 'Player',
  size = 'md',
  showOnlineDot = false,
  isOnline = false,
}: AvatarBadgeProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [avatarId]);

  const customImage = isCustomAvatarDataUrl(avatarId) ? avatarId : null;
  const avatar = AVATARS.find((a) => a.id === avatarId) ?? AVATARS[0];
  const displayImage = customImage ?? avatar.image;
  const frame = COSMETICS.find((c) => c.id === frameId && c.category === 'avatar_frame');

  const sizeMap = {
    xs: 'w-7 h-7 text-[10px]',
    sm: 'w-9 h-9 text-xs',
    md: 'w-11 h-11 text-sm',
    lg: 'w-14 h-14 text-base',
    xl: 'w-20 h-20 text-xl',
  };

  return (
    <div className="relative inline-flex shrink-0">
      <div
        className={`${sizeMap[size]} rounded-full overflow-hidden flex items-center justify-center bg-gradient-to-br ${
          customImage ? 'from-slate-800 to-slate-950' : avatar.bgGradient
        } ${frame?.previewClass ?? 'ring-2 ring-slate-500/40'}`}
      >
        {displayImage && !imgError ? (
          <img
            src={displayImage}
            alt={username}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span className="font-display font-bold text-white tracking-tight">
            {avatar.monogram}
          </span>
        )}
      </div>

      {showOnlineDot && (
        <span
          title={isOnline ? 'Connected' : 'Disconnected'}
          className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-slate-950 ${
            isOnline ? 'bg-emerald-400' : 'bg-slate-500'
          }`}
        />
      )}
    </div>
  );
}
