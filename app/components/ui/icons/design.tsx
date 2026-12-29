import { IconWrapper, type IconProps } from './icon-wrapper'

export const DiagramView = (props: IconProps) => (
  <IconWrapper {...props}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round">
      <rect x="8" y="2" width="8" height="6" rx="2" />
      <path d="M12 8v4M5 16v-2q0-2 2-2h10q2 0 2 2v2" />
      <rect x="2" y="16" width="6" height="6" rx="1.5" />
      <rect x="16" y="16" width="6" height="6" rx="1.5" />
    </svg>
  </IconWrapper>
)

export const Rectangle = (props: IconProps) => (
  <IconWrapper {...props}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
      <rect x="4" y="6" width="16" height="12" rx="2" />
    </svg>
  </IconWrapper>
)

export const Triangle = (props: IconProps) => (
  <IconWrapper {...props}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
      <path d="M12 4 21 20H3Z" />
    </svg>
  </IconWrapper>
)

export const Polygon = (props: IconProps) => (
  <IconWrapper {...props}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
      <path d="M12 3 20 7.5v9L12 21l-8-4.5v-9Z" />
    </svg>
  </IconWrapper>
)

export const Keyframe = (props: IconProps) => (
  <IconWrapper {...props}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
      <path d="m12 4 8 8-8 8-8-8Z" />
    </svg>
  </IconWrapper>
)