import { useRouter } from 'expo-router';
import { Text } from 'react-native';
import { ConfirmDialog } from './confirm';
import { acknowledgeInProgress, clearInProgress, useLeftover } from '../lib/in-progress';

/**
 * «Dejaste una sesión a medias»: the session kept on the phone when the app
 * closed mid-block (a finished block shows its summary, which saves at once and
 * keeps nothing), offered once the app is open again. «Continuar» goes to the
 * rutina's screen, where «Reanudar» picks the session up (nothing starts by
 * surprise); «Cancelar» drops it. Quiet while a player has it on screen.
 */
export function ResumeSessionPrompt() {
  const router = useRouter();
  const left = useLeftover();
  if (!left) return null;
  const open = () => {
    acknowledgeInProgress();
    router.push({
      pathname: '/(app)/rutinas/[id]',
      params: { id: left.workoutId, ...(left.variantId ? { variant: left.variantId } : {}), ...(left.programDayId ? { day: left.programDayId } : {}), ...(left.skillId ? { skill: left.skillId } : {}) },
    });
  };
  return (
    <ConfirmDialog
      visible
      title="Dejaste una sesión a medias"
      message={<Text className="font-subheading text-[20px] leading-7 text-ink">{left.title}</Text>}
      onClose={() => undefined}
      actions={[
        { label: 'Cancelar', onPress: () => clearInProgress() },
        { label: 'Continuar', style: 'primary', onPress: open },
      ]}
    />
  );
}
