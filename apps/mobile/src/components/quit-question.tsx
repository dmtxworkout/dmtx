import { Text, View } from 'react-native';
import { Button } from './ui';

/**
 * «¿Salir de la sesión?»: drawn as the drawer's overlay, in its place (a second
 * modal over it misbehaves on iOS). `kept`: something was done, so it stays in
 * progress and Inicio offers it.
 */
export function QuitQuestion({ kept, message, onStay, onLeave }: { kept: boolean; /** In place of «no se guarda» (a warm-up's video). */ message?: string; onStay: () => void; onLeave: () => void }) {
  return (
    <View className="absolute inset-0 items-center justify-center bg-black/60 px-8">
      <View className="w-full max-w-[360px] gap-4 rounded-3xl bg-surface-2 p-6">
        <Text className="text-center font-subheading text-[18px] text-ink">¿Salir de la sesión?</Text>
        <Text className="text-center font-sans text-[14px] leading-6 text-ink-2">
          {kept ? 'Queda en progreso. La puedes continuar desde Inicio.' : (message ?? 'Lo que llevas de esta sesión no se guarda.')}
        </Text>
        <View className="flex-row gap-3">
          <Button label="No" variant="surface" className="flex-1" onPress={onStay} />
          <Button label="Sí, salir" className="flex-1" onPress={onLeave} />
        </View>
      </View>
    </View>
  );
}
