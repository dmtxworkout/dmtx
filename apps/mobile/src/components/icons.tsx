// Line icons drawn as SVG: text glyphs (⌕, ⌂, ▦) render at whatever size the font
// gives them, and ⌕ comes out tiny.
import type { ColorValue } from 'react-native';
import Svg, { Circle, Path, Rect, Text as SvgText } from 'react-native-svg';

type IconProps = { size?: number; color: ColorValue };

const line = (color: ColorValue) =>
  ({
    stroke: color,
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    fill: 'none',
  }) as const;

export function SearchIcon({ size = 22, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={11} cy={11} r={7} {...line(color)} />
      <Path d="M20.5 20.5l-4.6-4.6" {...line(color)} />
    </Svg>
  );
}

export function HomeIcon({ size = 22, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M3.5 10.5L12 3.5l8.5 7V20a1 1 0 0 1-1 1H15v-6h-6v6H4.5a1 1 0 0 1-1-1z"
        {...line(color)}
      />
    </Svg>
  );
}

export function CalendarIcon({ size = 22, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={3.5} y={5} width={17} height={15.5} rx={2.5} {...line(color)} />
      <Path d="M3.5 10h17M8 3v4M16 3v4" {...line(color)} />
    </Svg>
  );
}

export function ProfileIcon({ size = 22, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={8} r={4} {...line(color)} />
      <Path d="M4.5 20.5c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5" {...line(color)} />
    </Svg>
  );
}

export function BackIcon({ size = 24, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M15 5l-7 7 7 7" {...line(color)} strokeWidth={2.2} />
    </Svg>
  );
}

export function ChevronRightIcon({ size = 20, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M9 5l7 7-7 7" {...line(color)} />
    </Svg>
  );
}

export function ChevronLeftIcon({ size = 20, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M15 5l-7 7 7 7" {...line(color)} />
    </Svg>
  );
}

/** Two arrows chasing each other: swap for an alternative. */
/** A goal to reach: a target with an arrow in it. */
export function TargetIcon({ size = 20, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M13 3.06a9 9 0 1 0 7.94 7.94M12 7a5 5 0 1 0 5 5M12 12l3-3M15 9V6l3-3v3h3l-3 3z" {...line(color)} />
    </Svg>
  );
}

export function SwapIcon({ size = 20, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 9h14l-3.5-3.5M20 15H6l3.5 3.5" {...line(color)} />
    </Svg>
  );
}

export function CloseIcon({ size = 24, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M6 6l12 12M18 6L6 18" {...line(color)} strokeWidth={2.2} />
    </Svg>
  );
}

export function PlusIcon({ size = 24, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 5v14M5 12h14" {...line(color)} strokeWidth={2.2} />
    </Svg>
  );
}

export function BackspaceIcon({ size = 24, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M9 5h10.5A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5H9l-6-7z" {...line(color)} />
      <Path d="M12.5 9.5l5 5M17.5 9.5l-5 5" {...line(color)} />
    </Svg>
  );
}

export function MinusIcon({ size = 24, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M5 12h14" {...line(color)} strokeWidth={2.2} />
    </Svg>
  );
}

/** A check inside a circle, like a «done» stamp: outlined, or filled with a white check. */
export function CheckCircleIcon({
  size = 22,
  color,
  filled = false,
  checkColor = '#ffffff',
}: IconProps & { filled?: boolean; checkColor?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={9} {...line(color)} fill={filled ? color : 'none'} />
      <Path d="M8 12.3l2.8 2.8L16.2 9.5" {...line(filled ? checkColor : color)} strokeWidth={2.2} />
    </Svg>
  );
}

/** A down arrow inside a circle, the pair of CheckCircleIcon: outlined, or filled with a white arrow once on the device. */
export function DownloadCircleIcon({
  size = 22,
  color,
  filled = false,
  arrowColor = '#ffffff',
}: IconProps & { filled?: boolean; arrowColor?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={9} {...line(color)} fill={filled ? color : 'none'} />
      <Path
        d="M12 7.5v8M8.8 12.3l3.2 3.2 3.2-3.2"
        {...line(filled ? arrowColor : color)}
        strokeWidth={2.2}
      />
    </Svg>
  );
}

export function CheckIcon({ size = 16, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M5 12.5l4.5 4.5L19 7.5" {...line(color)} strokeWidth={2.6} />
    </Svg>
  );
}

export function DownloadIcon({ size = 24, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" {...line(color)} />
    </Svg>
  );
}

export function HeartIcon({ size = 24, color, filled = false }: IconProps & { filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"
        {...line(color)}
        fill={filled ? color : 'none'}
      />
    </Svg>
  );
}

/** The download arrow alone, bold: drawn white on the green button once the rutina is on this device. */
export function DownloadedIcon({ size = 24, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 4v13M6.5 11.5l5.5 5.5 5.5-5.5" {...line(color)} strokeWidth={2.4} />
    </Svg>
  );
}

/** An arrow going back around: over again. */
export function RestartIcon({ size = 20, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5L4.5 8.8" {...line(color)} />
      <Path d="M4.5 4.5v4.3h4.3" {...line(color)} />
    </Svg>
  );
}

/** Filled, nudged right so it looks centered in a round button. */
export function PlayIcon({ size = 20, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M8 4.8v14.4a1 1 0 0 0 1.5.86l11.3-7.2a1 1 0 0 0 0-1.72L9.5 3.94A1 1 0 0 0 8 4.8z"
        fill={color}
      />
    </Svg>
  );
}

export function PauseIcon({ size = 20, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={6} y={4.5} width={4} height={15} rx={1.2} fill={color} />
      <Rect x={14} y={4.5} width={4} height={15} rx={1.2} fill={color} />
    </Svg>
  );
}

/** A circular arrow around «10»: back (or, `forward`, ahead) ten seconds. */
export function Skip10Icon({
  size = 34,
  color,
  forward = false,
}: IconProps & { forward?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32">
      <Path
        d={forward ? 'M16 5.5a10.5 10.5 0 1 1-9.6 6.2' : 'M16 5.5a10.5 10.5 0 1 0 9.6 6.2'}
        {...line(color)}
        strokeWidth={1.8}
      />
      <Path
        d={forward ? 'M13 2.5l3 3-3 3' : 'M19 2.5l-3 3 3 3'}
        {...line(color)}
        strokeWidth={1.8}
      />
      <SvgText x={16} y={20.5} fontSize={10} fontWeight="700" fill={color} textAnchor="middle">
        10
      </SvgText>
    </Svg>
  );
}

export function VolumeIcon({ size = 24, color, muted = false }: IconProps & { muted?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" {...line(color)} />
      {muted ? (
        <Path d="M16 9.5l5 5M21 9.5l-5 5" {...line(color)} />
      ) : (
        <Path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" {...line(color)} />
      )}
    </Svg>
  );
}

/** Subtitles: a box with two lines, crossed through when off. */
export function SubtitlesIcon({ size = 24, color, off = false }: IconProps & { off?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={3} y={5} width={18} height={14} rx={2.5} {...line(color)} />
      <Path d="M7 12h3M12 12h5M7 15.5h6M15 15.5h2" {...line(color)} />
      {off ? <Path d="M4 4l16 16" {...line(color)} /> : null}
    </Svg>
  );
}

export function ArrowRightIcon({ size = 24, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4.5 12h15M13 5.5l6.5 6.5-6.5 6.5" {...line(color)} />
    </Svg>
  );
}

export function ArrowLeftIcon({ size = 24, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M19.5 12h-15M11 5.5L4.5 12l6.5 6.5" {...line(color)} />
    </Svg>
  );
}

export function ChevronDownIcon({ size = 20, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M5 9l7 7 7-7" {...line(color)} />
    </Svg>
  );
}

/** Three lines with dots: the rutina's list of exercises. */
export function ListIcon({ size = 24, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"
        {...line(color)}
        strokeWidth={2.4}
      />
    </Svg>
  );
}

/** A picture in a frame: back from the list to the exercise. */
export function FrameIcon({ size = 24, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={4} y={4.5} width={16} height={15} rx={2.5} {...line(color)} />
      <Rect x={7.5} y={8} width={9} height={6} rx={1} fill={color} />
    </Svg>
  );
}

export function GearIcon({ size = 24, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={3} {...line(color)} />
      <Path
        d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"
        {...line(color)}
        strokeWidth={1.8}
      />
    </Svg>
  );
}

export function TrashIcon({ size = 20, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M4 7h16M10 3.5h4M6 7l1 12.5a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5L18 7"
        {...line(color)}
      />
    </Svg>
  );
}

export function StarIcon({ size = 22, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"
        {...line(color)}
      />
    </Svg>
  );
}

export function FilterIcon({ size = 22, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 7h9M17 7h3M4 17h3M11 17h9" {...line(color)} />
      <Circle cx={15} cy={7} r={2} {...line(color)} />
      <Circle cx={9} cy={17} r={2} {...line(color)} />
    </Svg>
  );
}

/** A number pad: the way to type a mark. */
export function KeyboardIcon({ size = 22, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={3} y={6} width={18} height={12} rx={2.5} {...line(color)} />
      <Path d="M7 10h.01M11 10h.01M15 10h.01M7 14h.01M11 14h.01M15 14h.01M17 10h.01M17 14h.01M8 14h8" {...line(color)} strokeWidth={2} />
    </Svg>
  );
}

/** Wheels to pick a mark by scrolling. */
export function WheelIcon({ size = 22, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 7h16M4 12h16M4 17h16" {...line(color)} />
      <Circle cx={9} cy={7} r={2} fill={color} />
      <Circle cx={15} cy={12} r={2} fill={color} />
      <Circle cx={10} cy={17} r={2} fill={color} />
    </Svg>
  );
}
