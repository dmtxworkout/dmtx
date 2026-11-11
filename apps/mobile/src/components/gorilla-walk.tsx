// The logo's gorilla walking in place: the loading mark. Same pieces and stride as
// the admin's (both come from @dmtx/core); here Reanimated plays it on the UI thread.
import { useEffect, type ComponentClass } from 'react';
import Animated, {
  Easing,
  ReduceMotion,
  cancelAnimation,
  useAnimatedProps,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { ClipPath, Defs, G, Path, Rect, type GProps } from 'react-native-svg';
import {
  GORILLA_GAIT,
  GORILLA_PATHS,
  GORILLA_PIECES,
  GORILLA_VIEWBOX,
  bodyPose,
  limbPose,
  type GorillaLimb,
  type GorillaPiece,
} from '@dmtx/core';
import { useColors } from '../theme';

// The native group takes its transform as `matrix` [a, b, c, d, e, f], which is what
// animated props have to set (they skip the JS that turns `transform` into it).
const AnimatedG = Animated.createAnimatedComponent(G as unknown as ComponentClass<GProps & { matrix?: number[] }>);
const { x, y, width, height } = GORILLA_VIEWBOX;
const LIMBS: Record<string, GorillaLimb> = GORILLA_GAIT.limbs;
const JOINTED = ['hip', 'chest'] as const;

/** Skew and vertical scale about the limb's pivot, as the matrix react-native-svg takes. */
function useLimbProps(limb: GorillaLimb, t: SharedValue<number>) {
  return useAnimatedProps(() => {
    const { skew, scaleY } = limbPose(limb, t.value);
    const k = Math.tan((skew * Math.PI) / 180) * scaleY;
    const oy = limb.origin[1];
    return { matrix: [1, 0, k, scaleY, -k * oy, oy - scaleY * oy] };
  });
}

type Paint = { color: string; background: string };

/**
 * A piece over an outline in the background color: where it overlaps a piece behind
 * it, the logo's gap still shows (react-native-svg has no paint-order).
 */
function Piece({ d, clip, haloClip = clip, color, background }: Paint & { d: string; clip?: string; haloClip?: string }) {
  const url = (id?: string) => (id ? `url(#${id})` : undefined);
  return (
    <>
      <Path d={d} clipPath={url(haloClip)} fill={background} stroke={background} strokeWidth={9} strokeLinejoin="round" />
      <Path d={d} clipPath={url(clip)} fill={color} />
    </>
  );
}

function Limb({ name, t, ...paint }: Paint & { name: GorillaPiece; t: SharedValue<number> }) {
  const props = useLimbProps(LIMBS[name], t);
  const d = GORILLA_PATHS[name];
  // The near arm and leg bend at their joint: the part above it stays still.
  if (LIMBS[name].joint === undefined) {
    return (
      <AnimatedG animatedProps={props}>
        <Piece d={d} {...paint} />
      </AnimatedG>
    );
  }
  return (
    <G>
      <Piece d={d} clip={`${name}-top`} {...paint} />
      <AnimatedG animatedProps={props}>
        {/* Its outline starts below the overlap, or it would draw a line across the joint. */}
        <Piece d={d} clip={`${name}-bottom`} haloClip={`${name}-halo`} {...paint} />
      </AnimatedG>
    </G>
  );
}

export function GorillaWalk({ size = 55, color: colorProp, background: backgroundProp }: { size?: number; color?: string; background?: string }) {
  const colors = useColors();
  const color = colorProp ?? colors.ink;
  const background = backgroundProp ?? colors.bg;
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(
      withTiming(1, { duration: GORILLA_GAIT.period, easing: Easing.linear, reduceMotion: ReduceMotion.System }),
      -1,
    );
    return () => cancelAnimation(t);
  }, [t]);

  const body = useAnimatedProps(() => ({ matrix: [1, 0, 0, 1, 0, bodyPose(t.value).rise] }));
  const head = useAnimatedProps(() => {
    const a = (bodyPose(t.value).tilt * Math.PI) / 180;
    const [ox, oy] = GORILLA_GAIT.head.origin;
    const cos = Math.cos(a), sin = Math.sin(a);
    return { matrix: [cos, sin, -sin, cos, ox - cos * ox + sin * oy, oy - sin * ox - cos * oy] };
  });

  return (
    <Svg width={size} height={(size * height) / width} viewBox={`${x} ${y} ${width} ${height}`}>
      <Defs>
        {JOINTED.map((name) => (
          <G key={name}>
            {/* The two halves overlap a little so no seam shows. */}
            <ClipPath id={`${name}-top`}>
              <Rect x={x} y={y} width={width} height={(LIMBS[name].joint ?? 0) + 2 - y} />
            </ClipPath>
            <ClipPath id={`${name}-bottom`}>
              <Rect x={x} y={LIMBS[name].joint} width={width} height={height} />
            </ClipPath>
            <ClipPath id={`${name}-halo`}>
              <Rect x={x} y={(LIMBS[name].joint ?? 0) + 3} width={width} height={height} />
            </ClipPath>
          </G>
        ))}
      </Defs>
      <AnimatedG animatedProps={body}>
        {GORILLA_PIECES.map((name) =>
          name === 'head' ? (
            <AnimatedG key={name} animatedProps={head}>
              <Piece d={GORILLA_PATHS.head} color={color} background={background} />
            </AnimatedG>
          ) : (
            <Limb key={name} name={name} t={t} color={color} background={background} />
          ),
        )}
      </AnimatedG>
    </Svg>
  );
}
