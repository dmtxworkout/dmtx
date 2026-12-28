// What a rutina works, on a drawn body: front and back, primary muscles in the
// accent and secondary ones fainter. The figure (man or woman) is the member's,
// set in Perfil.
import { Text, View, useColorScheme } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import Svg, { G, Path } from 'react-native-svg';
import { BODY_FIGURES, type BodyView } from '@dmtx/core/body-map';
import { BODY_PART, mixHex, type BodyPart } from '@dmtx/schemas';
import { fetchMe } from '../lib/me';
import { figureOf } from '../lib/profile';
import { useColors } from '../theme';

// The figure stands out from the page: light on the dark app, dark on the light one. `faint`: how much white the secondary muscles have over the accent.
const FIGURE = {
  dark: { base: '#9d9da6', muscle: '#e4e4e9', faint: 0.47, line: '#6d6d75' },
  light: { base: '#55555e', muscle: '#33333b', faint: 0.38, line: '#33333b' },
};
const VIEWS: { view: BodyView; label: string }[] = [
  { view: 'front', label: 'Frente' },
  { view: 'back', label: 'Espalda' },
];

export function BodyMap({
  primary,
  secondary,
  compact = false,
  height = 64,
}: {
  primary: BodyPart[];
  secondary: BodyPart[];
  compact?: boolean;
  /** The compact figures' height. */
  height?: number;
}) {
  const colors = useColors();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const figure = figureOf(me.data?.profile);
  const tone = FIGURE[useColorScheme() === 'light' ? 'light' : 'dark'];
  const faint = mixHex(colors.accent, '#ffffff', tone.faint);
  const fillOf = (part: BodyPart) => (primary.includes(part) ? colors.accent : secondary.includes(part) ? faint : tone.muscle);

  // Small, front and back side by side, nothing else: for a row of facts.
  if (compact) {
    return (
      <View className="flex-row gap-2" accessibilityLabel="Qué trabaja">
        {VIEWS.map(({ view }) => {
          const f = BODY_FIGURES[figure][view];
          return (
            <Svg key={view} width={Math.round(height * 0.47)} height={height} viewBox={f.viewBox}>
              {f.base.map((d, i) => (
                <Path key={i} d={d} fill={tone.base} />
              ))}
              {BODY_PART.map((part) => (
                <G key={part} fill={fillOf(part)}>
                  {f.parts[part]?.map((d, i) => <Path key={i} d={d} />)}
                </G>
              ))}
            </Svg>
          );
        })}
      </View>
    );
  }

  return (
    <View className="gap-3">
      <Text className="font-mono-semibold text-[10px] uppercase tracking-widest text-ink-3">Qué trabaja</Text>

      <View className="flex-row gap-2">
        {VIEWS.map(({ view, label }) => {
          const f = BODY_FIGURES[figure][view];
          return (
            <View key={view} className="flex-1 items-center gap-1.5">
              <Svg width="100%" height={300} viewBox={f.viewBox} accessibilityLabel={label}>
                <Path d={f.border} fill="none" stroke={tone.line} strokeWidth={2} />
                {f.base.map((d, i) => (
                  <Path key={i} d={d} fill={tone.base} stroke={tone.line} strokeWidth={2} />
                ))}
                {BODY_PART.map((part) => (
                  <G key={part} fill={fillOf(part)}>
                    {f.parts[part]?.map((d, i) => <Path key={i} d={d} />)}
                  </G>
                ))}
              </Svg>
              <Text className="font-mono-medium text-[9px] uppercase tracking-widest text-ink-3">{label}</Text>
            </View>
          );
        })}
      </View>

      <View className="flex-row justify-center gap-4">
        <Legend color={colors.accent} label="Principal" />
        {secondary.length ? <Legend color={faint} label="Secundario" /> : null}
      </View>
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <View className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: color }} />
      <Text className="font-sans text-[12px] text-ink-3">{label}</Text>
    </View>
  );
}
