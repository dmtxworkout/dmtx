// The programs whose rutinas the member chose to train on their own («Solo esta
// rutina»), kept on the phone so they are not asked again to join each time.
// Cleared on sign-out.
import { File, Paths } from 'expo-file-system';

const file = () => new File(Paths.document, 'solo-programs.json');

let ids: Set<string> | null = null;

function load(): Set<string> {
  if (ids) return ids;
  try {
    const f = file();
    ids = new Set(f.exists ? (JSON.parse(f.textSync()) as string[]) : []);
  } catch {
    ids = new Set();
  }
  return ids;
}

/** Whether the member already said they train this program's rutinas without joining it. */
export const isSoloProgram = (programId: string) => load().has(programId);

export function rememberSoloProgram(programId: string) {
  load().add(programId);
  try {
    const f = file();
    if (!f.exists) f.create({ intermediates: true });
    f.write(JSON.stringify([...load()]));
  } catch {
    // Disk trouble: remembered for this run only.
  }
}

export function clearSoloPrograms() {
  ids = new Set();
  try {
    const f = file();
    if (f.exists) f.delete();
  } catch {
    // Nothing to do: it is empty for this run.
  }
}
