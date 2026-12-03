// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Ismaele Ballarin
/**
 * Inline SVG icon set. No emoji, no external icon font, no network requests:
 * every glyph is a hand-tuned 24x24 stroke icon using `currentColor`.
 */
import { useId } from 'react';
import type { ReactNode, SVGProps } from 'react';

export type IconName =
  | 'drive'
  | 'transfers'
  | 'sync'
  | 'settings'
  | 'logs'
  | 'about'
  | 'spark'
  | 'folder'
  | 'folderOpen'
  | 'file'
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'archive'
  | 'upload'
  | 'download'
  | 'pause'
  | 'play'
  | 'close'
  | 'refresh'
  | 'chevronRight'
  | 'chevronDown'
  | 'chevronLeft'
  | 'copy'
  | 'check'
  | 'alertTriangle'
  | 'alertCircle'
  | 'shield'
  | 'shieldOff'
  | 'lock'
  | 'unlock'
  | 'key'
  | 'eye'
  | 'eyeOff'
  | 'search'
  | 'externalLink'
  | 'trash'
  | 'clock'
  | 'wifi'
  | 'arrowUp'
  | 'arrowDown'
  | 'plus'
  | 'minus'
  | 'monitor'
  | 'globe'
  | 'book'
  | 'scale'
  | 'code'
  | 'server'
  | 'cpu'
  | 'database'
  | 'checkCircle'
  | 'info'
  | 'qr'
  | 'phone'
  | 'arrowLeft'
  | 'logOut'
  | 'user'
  | 'star'
  | 'bolt'
  | 'layers'
  | 'activity'
  | 'filter'
  | 'panelRight'
  | 'driveLetter'
  | 'cloud'
  | 'shieldCheck'
  | 'more';

const PATHS: Record<IconName, ReactNode> = {
  drive: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M3 10h18" />
      <path d="M7 14.5h.01" />
      <path d="M11 14.5h3" />
    </>
  ),
  transfers: (
    <>
      <path d="M7 20V5" />
      <path d="M3.5 8.5 7 5l3.5 3.5" />
      <path d="M17 4v15" />
      <path d="M13.5 15.5 17 19l3.5-3.5" />
    </>
  ),
  sync: (
    <>
      <path d="M20.5 12a8.5 8.5 0 1 1-2.7-6.2" />
      <path d="M20.5 4v5h-5" />
    </>
  ),
  settings: (
    <>
      <path d="M4 6h9" />
      <path d="M17 6h3" />
      <circle cx="15" cy="6" r="2" />
      <path d="M4 12h3" />
      <path d="M11 12h9" />
      <circle cx="9" cy="12" r="2" />
      <path d="M4 18h9" />
      <path d="M17 18h3" />
      <circle cx="15" cy="18" r="2" />
    </>
  ),
  logs: (
    <>
      <path d="M4 6h16" />
      <path d="M4 12h16" />
      <path d="M4 18h9" />
      <circle cx="18.5" cy="17.5" r="1.5" />
    </>
  ),
  about: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <path d="M12 7.5h.01" />
    </>
  ),
  spark: <path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z" fill="currentColor" stroke="none" />,
  folder: (
    <path d="M3 7a2 2 0 0 1 2-2h4.2l2.1 2.5H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  ),
  folderOpen: (
    <>
      <path d="M3 7a2 2 0 0 1 2-2h4.2l2.1 2.5H19a2 2 0 0 1 2 2v1.5H3z" />
      <path d="M3 11h18.4l-2.3 7.6A2 2 0 0 1 17.2 20H5a2 2 0 0 1-2-2z" />
    </>
  ),
  file: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <circle cx="8.5" cy="9" r="1.5" />
      <path d="m4 17 4.5-4.5a2 2 0 0 1 2.8 0L16 17" />
      <path d="m14 14 2-2a2 2 0 0 1 2.8 0L21 14" />
    </>
  ),
  video: (
    <>
      <rect x="3" y="5" width="13" height="14" rx="2.5" />
      <path d="m16 10 5-3.2v10.4L16 14" />
    </>
  ),
  audio: (
    <>
      <path d="M9 17V6l10-2v11" />
      <circle cx="6.5" cy="17.5" r="2.5" />
      <circle cx="16.5" cy="15.5" r="2.5" />
    </>
  ),
  document: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6" />
      <path d="M9 17h6" />
    </>
  ),
  archive: (
    <>
      <rect x="3" y="4" width="18" height="5" rx="1.5" />
      <path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9" />
      <path d="M10 13h4" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V4" />
      <path d="m8 8 4-4 4 4" />
      <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v12" />
      <path d="m7 11 5 5 5-5" />
      <path d="M4 19h16" />
    </>
  ),
  pause: (
    <>
      <rect x="6" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none" />
      <rect x="14" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  play: <path d="M8 5.2v13.6L19 12z" fill="currentColor" stroke="none" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  refresh: (
    <>
      <path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1" />
      <path d="M20.5 4v5h-5" />
    </>
  ),
  chevronRight: <path d="m9 6 6 6-6 6" />,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  chevronLeft: <path d="m15 6-6 6 6 6" />,
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7" />,
  alertTriangle: (
    <>
      <path d="M10.3 4.3 2.7 17.6a1.9 1.9 0 0 0 1.6 2.9h15.4a1.9 1.9 0 0 0 1.6-2.9L13.7 4.3a1.9 1.9 0 0 0-3.4 0Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </>
  ),
  alertCircle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v6" />
      <path d="M12 16.5h.01" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 5 5.8v6.1c0 4.4 2.9 7.5 7 9.1 4.1-1.6 7-4.7 7-9.1V5.8z" />
      <path d="m9 11.8 2 2 4-4" />
    </>
  ),
  shieldOff: (
    <>
      <path d="M12 3 5 5.8v6.1c0 4.4 2.9 7.5 7 9.1 4.1-1.6 7-4.7 7-9.1V5.8z" />
      <path d="m9.5 9.5 5 5" />
    </>
  ),
  shieldCheck: (
    <>
      <path d="M12 3 5 5.8v6.1c0 4.4 2.9 7.5 7 9.1 4.1-1.6 7-4.7 7-9.1V5.8z" />
      <path d="m9 11.8 2 2 4-4" />
    </>
  ),
  lock: (
    <>
      <rect x="4.5" y="10" width="15" height="10" rx="2.5" />
      <path d="M8 10V7.5a4 4 0 0 1 8 0V10" />
      <path d="M12 14v2.5" />
    </>
  ),
  unlock: (
    <>
      <rect x="4.5" y="10" width="15" height="10" rx="2.5" />
      <path d="M8 10V7.5a4 4 0 0 1 7.5-2" />
      <path d="M12 14v2.5" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15.5" r="4" />
      <path d="m11 12.5 9-9" />
      <path d="m17 6.5 2 2" />
      <path d="m14.5 9 2 2" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  eyeOff: (
    <>
      <path d="m3 3 18 18" />
      <path d="M10.6 6.1A9.8 9.8 0 0 1 12 6c6 0 9.5 6 9.5 6a15.6 15.6 0 0 1-3.2 3.8" />
      <path d="M6.5 7.7A15.7 15.7 0 0 0 2.5 12S6 18 12 18a9.6 9.6 0 0 0 3.6-.7" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  externalLink: (
    <>
      <path d="M13 5h6v6" />
      <path d="M19 5 11 13" />
      <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      <path d="m6 7 1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5.2l3.2 2" />
    </>
  ),
  wifi: (
    <>
      <path d="M4 9.2a12.5 12.5 0 0 1 16 0" />
      <path d="M7.2 12.7a8 8 0 0 1 9.6 0" />
      <path d="M10.2 16.2a4 4 0 0 1 3.6 0" />
      <path d="M12 19.5h.01" />
    </>
  ),
  arrowUp: (
    <>
      <path d="M12 19V5" />
      <path d="m6 11 6-6 6 6" />
    </>
  ),
  arrowDown: (
    <>
      <path d="M12 5v14" />
      <path d="m6 13 6 6 6-6" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  monitor: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8" />
      <path d="M12 16v4" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3a15 15 0 0 1 0 18" />
      <path d="M12 3a15 15 0 0 0 0 18" />
    </>
  ),
  book: (
    <>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" />
      <path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20" />
      <path d="M8.5 7.5h7" />
    </>
  ),
  scale: (
    <>
      <path d="M12 3v18" />
      <path d="M5 21h14" />
      <path d="M7 6h10" />
      <path d="m7 6-3 7a3 3 0 0 0 6 0z" />
      <path d="m17 6 3 7a3 3 0 0 1-6 0z" />
    </>
  ),
  code: (
    <>
      <path d="m9 8-5 4 5 4" />
      <path d="m15 8 5 4-5 4" />
      <path d="m13 5-2 14" />
    </>
  ),
  server: (
    <>
      <rect x="3" y="4" width="18" height="7" rx="2" />
      <rect x="3" y="13" width="18" height="7" rx="2" />
      <path d="M7 7.5h.01" />
      <path d="M7 16.5h.01" />
    </>
  ),
  cpu: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M18 9h4M2 15h4M18 15h4" />
    </>
  ),
  database: (
    <>
      <ellipse cx="12" cy="6" rx="8" ry="3" />
      <path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6" />
      <path d="M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
    </>
  ),
  checkCircle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.3 2.6 2.6L16.2 9" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <path d="M12 8h.01" />
    </>
  ),
  qr: (
    <>
      <rect x="4" y="4" width="6" height="6" rx="1" />
      <rect x="14" y="4" width="6" height="6" rx="1" />
      <rect x="4" y="14" width="6" height="6" rx="1" />
      <path d="M14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5zM14 19.5h.01M19.5 14h.01" fill="currentColor" stroke="none" />
    </>
  ),
  phone: (
    <path d="M6.5 3h3L11 7l-2.2 1.6a12.5 12.5 0 0 0 6.6 6.6L17 13l4 1.5v3a2.6 2.6 0 0 1-2.9 2.5C10.4 19 5 13.6 4 5.9A2.6 2.6 0 0 1 6.5 3Z" />
  ),
  arrowLeft: (
    <>
      <path d="M19 12H5" />
      <path d="m11 6-6 6 6 6" />
    </>
  ),
  logOut: (
    <>
      <path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3" />
      <path d="m16 8 4 4-4 4" />
      <path d="M20 12H10" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
    </>
  ),
  star: <path d="m12 3 2.7 5.7 6.3.9-4.6 4.4 1.1 6.2L12 17.3 6.5 20.2l1.1-6.2L3 9.6l6.3-.9z" />,
  bolt: <path d="M13 2 4 14h6l-1 8 9-12h-6z" />,
  layers: (
    <>
      <path d="m12 3 9 5-9 5-9-5z" />
      <path d="m3 13 9 5 9-5" />
    </>
  ),
  activity: <path d="M3 12h3.5l2.5-7 5 14 2.5-7H21" />,
  filter: <path d="M4 5h16l-6.2 7.2V18l-3.6 2v-7.8z" />,
  panelRight: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M15 4v16" />
    </>
  ),
  driveLetter: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="M7 15h2" />
      <path d="M12.5 9.5 18 15" />
      <path d="M18 9.5 12.5 15" />
    </>
  ),
  cloud: (
    <path d="M7 18a4 4 0 0 1-.8-7.9A5.5 5.5 0 0 1 17 9.5a3.75 3.75 0 0 1 .8 7.4z" />
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
};

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  title?: string;
}

/** Renders an inline SVG icon. Decorative by default (`aria-hidden`). */
export function Icon({ name, size = 20, strokeWidth = 1.7, title, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      focusable="false"
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {PATHS[name]}
    </svg>
  );
}

/** Maps a drive entry kind to the matching icon. */
export function kindIcon(kind: string): IconName {
  switch (kind) {
    case 'image':
      return 'image';
    case 'video':
      return 'video';
    case 'audio':
      return 'audio';
    case 'document':
      return 'document';
    case 'archive':
      return 'archive';
    case 'folder':
      return 'folder';
    default:
      return 'file';
  }
}

export interface SideraleMarkProps {
  size?: number;
  /** Draws the rounded square badge background. */
  badge?: boolean;
  className?: string;
  title?: string;
}

/**
 * The Siderale brand glyph: an orbit ring with a four-point ice star. Inline
 * SVG so it satisfies the CSP and stays crisp at every size.
 */
export function SideraleMark({ size = 32, badge = true, className, title }: SideraleMarkProps) {
  const rawId = useId();
  const id = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const iceId = `siderale-ice-${id}`;
  const coreId = `siderale-core-${id}`;
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {title ? <title>{title}</title> : null}
      <defs>
        <linearGradient id={iceId} x1="10" y1="8" x2="54" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#EAF9FF" />
          <stop offset="0.42" stopColor="#B8ECFF" />
          <stop offset="0.78" stopColor="#7FD3FF" />
          <stop offset="1" stopColor="#3E8FE0" />
        </linearGradient>
        <radialGradient id={coreId} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#7FD3FF" stopOpacity="0.55" />
          <stop offset="1" stopColor="#7FD3FF" stopOpacity="0" />
        </radialGradient>
      </defs>
      {badge ? <rect x="1" y="1" width="62" height="62" rx="15" fill="#0A1322" stroke="rgba(127,211,255,0.22)" /> : null}
      <circle cx="32" cy="32" r="19" fill={`url(#${coreId})`} />
      <circle cx="32" cy="32" r="15.5" fill="none" stroke={`url(#${iceId})`} strokeOpacity="0.55" strokeWidth="1.4" />
      <path
        d="M32 11.5 34.9 27l15.6 5-15.6 5L32 52.5 29.1 37l-15.6-5 15.6-5z"
        fill={`url(#${iceId})`}
      />
      <circle cx="32" cy="32" r="2.6" fill="#F4FCFF" />
    </svg>
  );
}
