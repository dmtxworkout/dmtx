import { File, Paths } from 'expo-file-system';

// Where a member left a class video («Terminar después»), by `<rutina id>#<section>`,
// so starting it again picks up there. Kept on disk; a finished video is forgotten.
type Positions = Record<string, number>;
let positions: Positions | null = null;
const file = () => new File(Paths.document, 'resume.json');

function load(): Positions {
  if (positions) return positions;
  try {
    const f = file();
    positions = f.exists ? (JSON.parse(f.textSync()) as Positions) : {};
  } catch {
    positions = {};
  }
  return positions;
}

function save() {
  try {
    const f = file();
    if (!f.exists) f.create({ intermediates: true });
    f.write(JSON.stringify(positions ?? {}));
  } catch {
    // Disk trouble: kept in memory for this session.
  }
}

export const resumePosition = (key: string): number | null => load()[key] ?? null;

export function setResumePosition(key: string, seconds: number | null) {
  const p = load();
  if (seconds === null) delete p[key];
  else p[key] = Math.floor(seconds);
  save();
}
