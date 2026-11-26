import { View, type ViewProps } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

/**
 * A ring that fills clockwise with `fraction` (0–1). Drawn at icon size it
 * takes an icon's place while something loads; anything passed as children
 * sits in the middle.
 */
export function ProgressRing({
  size,
  fraction,
  color,
  trackColor,
  stroke = 2.5,
  children,
  ...rest
}: ViewProps & {
  size: number;
  fraction: number;
  color: string;
  trackColor: string;
  stroke?: number;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const done = Math.max(0, Math.min(1, fraction));
  return (
    <View style={{ width: size, height: size }} className="items-center justify-center" {...rest}>
      <Svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}
      >
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={trackColor}
          strokeWidth={stroke}
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${c} ${c}`}
          strokeDashoffset={c * (1 - done)}
        />
      </Svg>
      {children}
    </View>
  );
}
