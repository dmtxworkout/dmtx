import { Pressable, Text, View } from 'react-native';
import { Button } from './ui';

/**
 * «¿Salir de la sesión?»: drawn as the drawer's overlay, in its place (a second
 * modal over it misbehaves on iOS). With something done and a way to keep it, three
 * choices: go on, save what was done (a session without an end), drop it.
 */
export function QuitQuestion({ canSave, message, onStay, onSave, onDiscard }: { canSave: boolean; /** In place of «no se guarda» (a class: it can be picked up later). */ message?: string; onStay: () => void; onSave?: () => void; onDiscard: () => void }) {
  return (
    <View className="absolute inset-0 items-center justify-center bg-black/60 px-8">
      <View className="w-full max-w-[360px] gap-4 rounded-3xl bg-surface-2 p-6">
        <Text className="text-center font-bold text-[18px] text-ink">¿Salir de la sesión?</Text>
        <Text className="text-center font-sans text-[14px] leading-6 text-ink-2">
          {message ?? (canSave ? 'Puedes guardar lo que llevas: queda como sesión incompleta, con tus marcas.' : 'Lo que llevas de esta sesión no se guarda.')}
        </Text>
        {canSave && onSave ? (
          <View className="gap-2.5">
            <Button label="Seguir" variant="light" onPress={onStay} />
            <Button label="Guardar lo que llevo" variant="surface" onPress={onSave} />
            <Pressable onPress={onDiscard} className="items-center py-2">
              <Text className="font-semibold text-[14px] text-accent">Descartar</Text>
            </Pressable>
          </View>
        ) : (
          <View className="flex-row gap-3">
            <Button label="No" variant="surface" className="flex-1" onPress={onStay} />
            <Button label="Sí, salir" variant="light" className="flex-1" onPress={onDiscard} />
          </View>
        )}
      </View>
    </View>
  );
}
