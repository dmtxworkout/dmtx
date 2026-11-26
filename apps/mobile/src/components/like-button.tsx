import { useState } from 'react';
import { Pressable } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { ContentKind } from '../lib/types';
import { HeartIcon } from './icons';
import { useColors } from '../theme';

/**
 * The heart on a rutina, program or skill. It turns at once and the API
 * follows; if that fails it goes back. «Me gusta» and «Te puede gustar» on the
 * home load again after.
 */
export function LikeButton({
  kind,
  id,
  liked,
  variant = 'square',
  size = 52,
  idle = 'bg-surface-2',
}: {
  kind: ContentKind;
  id: string;
  liked: boolean;
  variant?: 'square' | 'round';
  /** The square's side, to match the button next to it. */
  size?: number;
  /** The square's background when not liked. */
  idle?: string;
}) {
  const colors = useColors();
  const qc = useQueryClient();
  // What the member just tapped, until the screen's data catches up.
  const [mine, setMine] = useState<boolean | null>(null);
  const on = mine ?? liked;
  const save = useMutation({
    mutationFn: (next: boolean) => api.setLiked(kind, id, next),
    onError: () => setMine(null),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['likes'] });
      void qc.invalidateQueries({ queryKey: ['home'] });
      void qc.invalidateQueries({ queryKey: [kind, id] });
    },
  });
  const toggle = () => {
    setMine(!on);
    save.mutate(!on);
  };
  return (
    <Pressable
      onPress={toggle}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={on ? 'Quitar de Me gusta' : 'Me gusta'}
      className={`items-center justify-center ${variant === 'round' ? 'h-10 w-10 rounded-full bg-white shadow-sm' : 'rounded-xl'} ${
        variant === 'round' || on ? '' : idle
      }`}
      style={[
        variant === 'square' ? { width: size, height: size } : null,
        variant === 'square' && on ? { backgroundColor: colors.like } : null,
      ]}
    >
      {/* Liked: the heart fills in the accent (on the cover's dark circle) or turns white on the accent square. */}
      <HeartIcon
        size={variant === 'round' ? 21 : 24}
        color={
          variant === 'round' ? (on ? colors.accent : colors.ink) : on ? colors.white : colors.ink
        }
        filled={on}
      />
    </Pressable>
  );
}
