import { useRouter } from 'expo-router';
import { ConfirmDialog } from './confirm';
import { clearInProgress, useLeftover } from '../lib/in-progress';
import { saveLog } from '../lib/pending-logs';

/**
 * «Dejaste una sesión a medias»: the session kept on the phone when the app
 * closed (or the player was left without answering), offered once the app is
 * open again — pick it up where it was, keep what was done as an incomplete
 * session, or drop it. Quiet while a player has it on screen.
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
      message={`${left.title}. ¿Seguimos donde ibas?`}
      stacked
      onClose={() => undefined}
      actions={[
        { label: 'Continuar donde iba', onPress: resume },
        {
          label: 'Guardar lo que llevaba',
          onPress: () => {
            void saveLog(left.partial).catch(() => undefined);
            clearInProgress();
          },
        },
        { label: 'Descartar', style: 'destructive', onPress: () => clearInProgress() },
      ]}
    />
  );
}
