import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { QuitQuestion } from './quit-question';
import { BottomSheet } from './bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoAirPlayButton, VideoView, type VideoPlayer } from 'expo-video';
import * as ScreenOrientation from 'expo-screen-orientation';
import { StatusBar } from 'expo-status-bar';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Button } from './ui';
import { mmss } from '../lib/format';
import { CLASS_BEGUN_SECONDS } from '../lib/in-progress';
import { resumePosition, setResumePosition } from '../lib/resume';
import { cueAt, useCaptions } from '../lib/captions';
import { CloseIcon, PauseIcon, PlayIcon, Skip10Icon, SubtitlesIcon, VolumeIcon } from './icons';
import { useColors } from '../theme';

// The player is a native object: its settings are set through these, outside render.
const setTime = (p: VideoPlayer, s: number) => {
  p.currentTime = s;
};
const setMuted = (p: VideoPlayer, m: boolean) => {
  p.muted = m;
};

const COUNTDOWN = 3;
const HIDE_AFTER_MS = 3500;

/**
 * One section of a rutina played as a video (the warm-up, the class itself or
 * the stretch), in our own player: a 3-2-1 countdown, then the video with
 * controls that hide while it plays (tap to bring them back) — close, time,
 * AirPlay, subtitles (ours, drawn line by line: on by default when the video has them), sound, ±10 s,
 * play/pause and a seek bar. The phone may turn sideways while it plays. The
 * close button pauses and asks: resume, finish later (it picks up there next
 * time), mark it done, or quit. Plays the offline copy when there is one.
 * `preview` (a program's trailer): no countdown, the close button just closes,
 * and at the end it offers to watch it again.
 */
export function VideoPhase({
  name,
  uri,
  offline,
  durationSeconds,
  aspect,
  captions = false,
  resumeKey,
  onPlace,
  preview = false,
  doneLabel = 'Continuar',
  onDone,
  onExit,
}: {
  name: string;
  uri: string;
  offline: boolean;
  durationSeconds: number | null;
  /** Width over height, when known. */
  aspect: number | null;
  /** The video's subtitles are turned on (in the library): the player offers them. */
  captions?: boolean;
  /** Where «Terminar después» keeps the position (`<rutina id>#<section>`). */
  resumeKey?: string;
  /** The class is a session of its own, in progress until it ends: told where it is every few seconds, and on leaving, which keeps the place. */
  onPlace?: (seconds: number) => void;
  preview?: boolean;
  doneLabel?: string;
  onDone?: () => void;
  onExit: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const player = useVideoPlayer({ uri, contentType: 'hls' }, (p) => {
    p.timeUpdateEventInterval = 0.25;
  });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const { muted } = useEvent(player, 'mutedChange', { muted: player.muted, oldMuted: undefined });
  const time = useEvent(player, 'timeUpdate', {
    currentTime: 0,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });
  const cues = useCaptions(uri, captions);

  const [count, setCount] = useState(preview ? 0 : COUNTDOWN);
  const [ended, setEnded] = useState(false);
  const [controls, setControls] = useState(true);
  // Bumped on every touch of the controls, so they stay up a while after it.
  const [touched, setTouched] = useState(0);
  const poke = () => {
    setControls(true);
    setTouched((n) => n + 1);
  };
  const [menu, setMenu] = useState<null | 'paused' | 'quit'>(null);
  const [hint, setHint] = useState(false);
  const [subtitles, setSubtitlesOn] = useState(true);
  const duration = player.duration || durationSeconds || 0;
  const current = time.currentTime;

  // While it plays the phone may turn; the app goes back upright after.
  useEffect(() => {
    void ScreenOrientation.unlockAsync().catch(() => undefined);
    return () => {
      void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(
        () => undefined,
      );
    };
  }, []);

  // 3, 2, 1… then play (from where «Terminar después» left it, if it did).
  useEffect(() => {
    if (count <= 0) return;
    const t = setTimeout(() => {
      if (count > 1) return setCount(count - 1);
      setCount(0);
      const at = resumeKey ? resumePosition(resumeKey) : null;
      if (at) setTime(player, at);
      player.play();
      // A horizontal video reads better sideways: say so for a moment.
      if (aspect !== null && aspect > 1.05) setHint(true);
    }, 1000);
    return () => clearTimeout(t);
  }, [count, player, resumeKey, aspect]);

  // A trailer starts on its own: play() before the stream has loaded can be
  // dropped, so it is asked again once the player says it is ready.
  useEffect(() => {
    if (!preview) return;
    player.play();
    const sub = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay') {
        player.play();
        sub.remove();
      }
    });
    return () => sub.remove();
  }, [player, preview]);

  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(false), 3000);
    return () => clearTimeout(t);
  }, [hint]);

  useEffect(() => {
    const sub = player.addListener('playToEnd', () => {
      setEnded(true);
      setControls(true);
      if (resumeKey) setResumePosition(resumeKey, null);
    });
    return () => sub.remove();
  }, [player, resumeKey]);

  // Every five seconds, and as it is left.
  const keepPlace = (seconds: number) => {
    if (!onPlace || ended || seconds <= 0) return;
    if (resumeKey) setResumePosition(resumeKey, seconds);
    onPlace(seconds);
  };
  const keepRef = useRef(keepPlace);
  useEffect(() => {
    keepRef.current = keepPlace;
  });
  const fifth = Math.floor(current / 5);
  useEffect(() => {
    if (count === 0) keepRef.current(fifth * 5);
  }, [fifth, count]);

  // The controls step aside while it plays.
  useEffect(() => {
    if (!controls || !isPlaying || menu) return;
    const t = setTimeout(() => setControls(false), HIDE_AFTER_MS);
    return () => clearTimeout(t);
  }, [controls, isPlaying, menu, touched]);

  const seekTo = (s: number) => {
    setTime(player, Math.max(0, Math.min(duration || s, s)));
    poke();
  };
  const toggleSubtitles = () => {
    setSubtitlesOn(!subtitles);
    poke();
  };
  const cue = subtitles && count === 0 ? cueAt(cues, current) : null;
  // The captions sit at the bottom of the picture (it is letterboxed to fit the screen).
  const pictureHeight = aspect ? Math.min(height, width / aspect) : height;
  const captionBottom = (height - pictureHeight) / 2 + (landscape ? 18 : 12);
  const openMenu = () => {
    if (preview) return onExit();
    player.pause();
    setMenu('paused');
  };
  const resume = () => {
    setMenu(null);
    player.play();
  };

  const tap = Gesture.Tap()
    .onEnd(() => setControls((c) => !c))
    .runOnJS(true);

  return (
    <View className="flex-1 bg-black">
      {/* Over the video the status bar is light, whatever the phone's mode. */}
      <StatusBar style="light" />
      <GestureDetector gesture={tap}>
        <View className="flex-1">
          <VideoView
            player={player}
            style={{ flex: 1 }}
            contentFit="contain"
            nativeControls={false}
            allowsPictureInPicture
          />
        </View>
      </GestureDetector>

      {cue ? (
        <View
          pointerEvents="none"
          className="absolute inset-x-0 items-center gap-1 px-6"
          style={{ bottom: captionBottom }}
        >
          {cue.lines.map((l, i) => (
            <View key={i} className="rounded-md bg-black/75 px-2 py-0.5">
              <Text className="text-center font-semibold text-[15px] leading-[21px] text-white">
                {l}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {count > 0 ? (
        <View className="absolute inset-0 items-center justify-center bg-black/70">
          <View className="h-40 w-40 items-center justify-center rounded-full border-2 border-white/30">
            <Text className="font-sans text-[72px] text-white">{count}</Text>
          </View>
          <Text className="mt-6 font-semibold text-[15px] text-ink-2">{name}</Text>
        </View>
      ) : null}

      {hint && !landscape && !controls ? (
        <View pointerEvents="none" className="absolute inset-0 items-center justify-center">
          <View className="items-center gap-2 rounded-2xl bg-black/70 px-5 py-4">
            <View className="h-10 w-16 rotate-90 rounded-lg border-2 border-white/80" />
            <Text className="font-semibold text-[14px] text-white">Gira tu celular</Text>
            <Text className="font-sans text-[12px] text-ink-2">Para verlo mejor</Text>
          </View>
        </View>
      ) : null}

      {count === 0 && controls ? (
        <View pointerEvents="box-none" className="absolute inset-0 bg-black/35">
          {/* Top: close, time, AirPlay, subtitles, sound */}
          <View
            className="flex-row items-center gap-1"
            style={{
              paddingTop: landscape ? 14 : insets.top + 6,
              paddingLeft: Math.max(insets.left, 12),
              paddingRight: Math.max(insets.right, 12),
            }}
          >
            <IconButton label="Cerrar" onPress={openMenu}>
              <CloseIcon size={26} color={colors.white} />
            </IconButton>
            <View className="flex-1 items-center">
              <Text className="font-mono-semibold text-[16px] text-white">{mmss(current)}</Text>
              {offline ? (
                <Text className="font-mono text-[10px] uppercase tracking-wider text-white/60">
                  Sin conexión
                </Text>
              ) : null}
            </View>
            {Platform.OS === 'ios' ? (
              <View className="h-11 w-11 items-center justify-center">
                <VideoAirPlayButton
                  tint={colors.white}
                  activeTint={colors.accent}
                  style={{ width: 30, height: 30 }}
                />
              </View>
            ) : null}
            {cues.length ? (
              <IconButton
                label={subtitles ? 'Quitar subtítulos' : 'Poner subtítulos'}
                onPress={toggleSubtitles}
              >
                <SubtitlesIcon color={colors.white} off={!subtitles} />
              </IconButton>
            ) : null}
            <IconButton
              label={muted ? 'Activar sonido' : 'Silenciar'}
              onPress={() => {
                setMuted(player, !muted);
                poke();
              }}
            >
              <VolumeIcon color={colors.white} muted={muted} />
            </IconButton>
          </View>

          {/* Middle: −10, play/pause, +10 — or, at the end, move on */}
          <View
            pointerEvents="box-none"
            className="flex-1 flex-row items-center justify-center gap-12"
          >
            {ended ? (
              <View className="w-64">
                {preview ? (
                  <Button
                    label="Ver de nuevo"
                    variant="surface"
                    onPress={() => {
                      setEnded(false);
                      setTime(player, 0);
                      player.play();
                      poke();
                    }}
                  />
                ) : (
                  <Button label={doneLabel} onPress={() => onDone?.()} />
                )}
              </View>
            ) : (
              <>
                <IconButton label="Atrás 10 segundos" onPress={() => seekTo(current - 10)}>
                  <Skip10Icon color={colors.white} />
                </IconButton>
                <Pressable
                  onPress={() => {
                    if (isPlaying) player.pause();
                    else player.play();
                    poke();
                  }}
                  accessibilityLabel={isPlaying ? 'Pausa' : 'Reproducir'}
                  className="h-20 w-20 items-center justify-center"
                >
                  {isPlaying ? (
                    <PauseIcon size={52} color={colors.white} />
                  ) : (
                    <PlayIcon size={52} color={colors.white} />
                  )}
                </Pressable>
                <IconButton label="Adelante 10 segundos" onPress={() => seekTo(current + 10)}>
                  <Skip10Icon color={colors.white} forward />
                </IconButton>
              </>
            )}
          </View>

          {/* Bottom: elapsed, seek bar, length */}
          <View
            className="flex-row items-center gap-3"
            style={{
              paddingBottom: landscape ? 16 : insets.bottom + 14,
              paddingLeft: Math.max(insets.left, 20),
              paddingRight: Math.max(insets.right, 20),
            }}
          >
            <Text className="w-12 font-mono text-[12px] text-white">{mmss(current)}</Text>
            <SeekBar value={current} max={duration} onSeek={seekTo} />
            <Text className="w-12 text-right font-mono text-[12px] text-white">
              {mmss(duration)}
            </Text>
          </View>
        </View>
      ) : null}

      {/* Paused: what next */}
      <BottomSheet
        visible={menu !== null}
        onClose={resume}
        backdropClassName="bg-transparent"
        supportedOrientations={['portrait', 'landscape']}
        overlay={
          menu === 'quit' ? (
            <QuitQuestion
              kept={!!onPlace && current >= CLASS_BEGUN_SECONDS}
              message="Puedes tomar un descanso y seguir cuando quieras. ¿Igual quieres salir?"
              onStay={() => setMenu('paused')}
              onLeave={() => {
                keepPlace(current);
                setMenu(null);
                onExit();
              }}
            />
          ) : null
        }
      >
        <View className="gap-3">
          <Text className="pb-2 text-center font-subheading text-[18px] text-ink">Sesión en pausa</Text>
          <Button label="Reanudar" onPress={resume} />
          {resumeKey && !onPlace ? (
            <Button
              label="Terminar después"
              variant="surface"
              onPress={() => {
                setResumePosition(resumeKey, current);
                setMenu(null);
                onExit();
              }}
            />
          ) : null}
          <Button
            label="Marcar como completada"
            variant="surface"
            onPress={() => {
              if (resumeKey) setResumePosition(resumeKey, null);
              setMenu(null);
              onDone?.();
            }}
          />
          <Button label="Salir" variant="surface" onPress={() => setMenu('quit')} />
        </View>
      </BottomSheet>
    </View>
  );
}

function IconButton({
  label,
  onPress,
  children,
}: {
  label: string;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      className="h-11 w-11 items-center justify-center"
    >
      {children}
    </Pressable>
  );
}

/** A seek bar: tap or drag anywhere on it; it follows the finger and seeks on release. */
function SeekBar({
  value,
  max,
  onSeek,
}: {
  value: number;
  max: number;
  onSeek: (s: number) => void;
}) {
  const [w, setW] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const at = (x: number) => (w > 0 && max > 0 ? Math.max(0, Math.min(1, x / w)) * max : 0);
  const pan = Gesture.Pan()
    .minDistance(0)
    .onBegin((e) => setDrag(at(e.x)))
    .onUpdate((e) => setDrag(at(e.x)))
    // On release, whether it was a drag or a quick tap: a tap that never moves
    // doesn't activate the pan, so it never reaches onEnd.
    .onFinalize((e) => {
      onSeek(at(e.x));
      setDrag(null);
    })
    .runOnJS(true);
  const pct = max > 0 ? Math.min(1, (drag ?? value) / max) : 0;
  return (
    <GestureDetector gesture={pan}>
      <View
        className="h-8 flex-1 justify-center"
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
      >
        <View className="h-1 rounded-full bg-white/25">
          <View className="h-1 rounded-full bg-white" style={{ width: `${pct * 100}%` }} />
        </View>
        <View
          className="absolute h-5 w-5 rounded-full bg-white"
          style={{ left: Math.max(0, pct * w - 10) }}
        />
      </View>
    </GestureDetector>
  );
}
