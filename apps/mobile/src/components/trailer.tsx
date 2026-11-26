import { useState } from 'react';
import { Modal, Pressable, View, useWindowDimensions } from 'react-native';
import { VideoPhase } from './video-phase';
import { Fade, Thumb } from './ui';
import { PlayIcon } from './icons';

/** What a program or a skill gives the top of its screen. */
export interface Trailered {
  name: string;
  thumbnailUrl: string | null;
  posterUrl: string | null;
  trailerUrl: string | null;
  trailerPosterUrl: string | null;
  trailerAspect: number | null;
  trailerCaptions: boolean;
}

/**
 * The top of the screen, edge to edge under the status bar: the vertical cover
 * cut square (like a poster on a program or skill page) or, without one, the horizontal
 * cover at its 16:9. With a trailer, a play button over it opens the trailer
 * full screen in our player (upright or sideways, whatever its shape).
 * Without a cover the trailer's own poster frame stands in.
 */
export function Trailer({ item: p }: { item: Trailered }) {
  const { width } = useWindowDimensions();
  const [playing, setPlaying] = useState(false);
  const picture = p.posterUrl ?? p.thumbnailUrl ?? p.trailerPosterUrl;
  // Taller than the picture's 16:9 (it is cut a little at the sides); a vertical cover goes square.
  const height = p.posterUrl ? width : Math.round((width * 3) / 4);
  return (
    <View className="relative w-full bg-black" style={{ height }}>
      <Thumb uri={picture} className="absolute inset-0 h-full w-full" radius={0} />
      <Fade className="absolute inset-x-0 bottom-0 h-20" />
      {p.trailerUrl ? (
        <Pressable
          onPress={() => setPlaying(true)}
          accessibilityRole="button"
          accessibilityLabel="Ver el tráiler"
          className="absolute inset-0 items-center justify-center"
        >
          <View className="h-16 w-16 items-center justify-center rounded-full bg-white/90">
            {/* Dark on the white disc in both modes. */}
            <PlayIcon size={26} color="#0d0d0f" />
          </View>
        </Pressable>
      ) : null}
      {playing && p.trailerUrl ? (
        <Modal
          visible
          animationType="fade"
          presentationStyle="fullScreen"
          supportedOrientations={['portrait', 'landscape']}
          onRequestClose={() => setPlaying(false)}
        >
          <VideoPhase
            preview
            name={p.name}
            uri={p.trailerUrl}
            offline={false}
            durationSeconds={null}
            aspect={p.trailerAspect}
            captions={p.trailerCaptions}
            onExit={() => setPlaying(false)}
          />
        </Modal>
      ) : null}
    </View>
  );
}
