import { File, Paths } from 'expo-file-system';

/** The parts of a Zod schema used here. */
interface Shape<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

/**
 * What the API last answered, kept as a file on the phone so the app opens with
 * it. It may have been written by another version of the app: anything that isn't
 * what this one draws is ignored, and asked for again.
 */
export function kept<T>(name: string, shape: Shape<T>) {
  const file = () => new File(Paths.document, name);
  return {
    read(): T | undefined {
      try {
        const f = file();
        if (!f.exists) return undefined;
        const r = shape.safeParse(JSON.parse(f.textSync()));
        return r.success ? r.data : undefined;
      } catch {
        return undefined;
      }
    },
    write(value: T) {
      try {
        const f = file();
        if (!f.exists) f.create({ intermediates: true });
        f.write(JSON.stringify(value));
      } catch {
        // Disk trouble: it is asked for again next time.
      }
    },
  };
}
