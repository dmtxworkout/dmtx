import { useRouter } from 'expo-router';
import { Text } from 'react-native';
import { ConfirmDialog } from './confirm';
import { clearInProgress, useLeftover } from '../lib/in-progress';

/**
 * «Dejaste una sesión a medias»: the session kept on the phone when the app
 * closed mid-block (a finished block shows its summary, which saves at once and
 * keeps nothing), offered once the app is open again: pick it up where it was,
 * or drop it. Quiet while a player has it on screen.
 */
export function ResumeSessionPrompt() {
  const router = useRouter();
  const left = useLeftover();
  if (!left) return null;
  const resume = () =>
    router.push({
      pathname: '/(app)/entrenar/[id]',
      params: { id: left.workoutId, block: left.blockId, resume: '1', ...(left.variantId ? { variant: left.variantId } : {}), ...(left.programDayId ? { day: left.programDayId } : {}) },
    });
  return (
    <ConfirmDialog
      visible
      title="Dejaste una sesión a medias"
      message={<Text className="font-bold text-[20px] leading-7 text-ink">{left.title}</Text>}
      onClose={() => undefined}
      actions={[
        { label: 'Cancelar', onPress: () => clearInProgress() },
        { label: 'Continuar', style: 'primary', onPress: resume },
      ]}
    />
  );
}
