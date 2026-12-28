import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PASSWORD_RULES, passwordIsStrong } from '@dmtx/schemas';
import { BackTitle, Button, Field } from '../../components/ui';
import { OFFLINE_MESSAGE, signUp } from '../../lib/auth';
import { CheckIcon } from '../../components/icons';
import { useColors } from '../../theme';

export default function Register() {
  const colors = useColors();
  const router = useRouter();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [terms, setTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // One name on the account, as it's written: "Jorge Francisco".
  const name = `${firstName.trim()} ${lastName.trim()}`;
  const valid =
    firstName.trim().length > 0 && lastName.trim().length > 0 && email.includes('@') && passwordIsStrong(password) && terms;

  const onSubmit = async () => {
    if (!valid) {
      setError('Completa tus datos y acepta los términos.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await signUp.email({ email: email.trim(), password, name });
      if (res.error) {
        setError(
          res.error.code?.startsWith('USER_ALREADY_EXISTS')
            ? 'Ese correo ya tiene una cuenta. Entra con tu contraseña.'
            : res.error.code === 'WEAK_PASSWORD'
              ? (res.error.message ?? 'La contraseña no cumple los requisitos.')
              : 'No se pudo crear la cuenta',
        );
      }
      // On success, the root AuthGate redirects into the app.
    } catch {
      // The request did not get through: no network (or the API is down).
      setError(OFFLINE_MESSAGE);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-bg">
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerClassName="flex-grow px-6 pb-6"
          keyboardShouldPersistTaps="handled"
        >
          <BackTitle title="Crea tu cuenta" onBack={() => router.back()} className="mb-7" />

          <View className="gap-4">
            <Field label="Nombre" value={firstName} onChangeText={setFirstName} placeholder="Tu nombre" autoCapitalize="words" autoComplete="given-name" />
            <Field label="Apellido" value={lastName} onChangeText={setLastName} placeholder="Tu apellido" autoCapitalize="words" autoComplete="family-name" />
            <Field
              label="Correo"
              value={email}
              onChangeText={setEmail}
              placeholder="tu@correo.com"
              keyboardType="email-address"
              autoComplete="email"
            />
            <View className="gap-2">
              <Field
                label="Contraseña"
                value={password}
                onChangeText={setPassword}
                placeholder="••••••••"
                toggleSecure
              />
              <View className="gap-1.5">
                {PASSWORD_RULES.map((rule) => {
                  const met = rule.test(password);
                  return (
                    <View key={rule.key} className="flex-row items-center gap-2">
                      <View className={`h-4 w-4 items-center justify-center rounded-full ${met ? 'bg-success' : 'border border-line'}`}>
                        {met ? <CheckIcon size={11} color={colors.white} /> : null}
                      </View>
                      <Text className={`font-sans text-[12.5px] ${met ? 'text-ink-2' : 'text-ink-4'}`}>{rule.label}</Text>
                    </View>
                  );
                })}
              </View>
            </View>

            <Pressable onPress={() => setTerms((t) => !t)} className="mt-1 flex-row items-center gap-3">
              <View
                className={`h-6 w-6 items-center justify-center rounded-md border ${
                  terms ? 'border-accent bg-accent' : 'border-line bg-surface'
                }`}
              >
                {terms ? <CheckIcon size={15} color={colors.onAccent} /> : null}
              </View>
              <Text className="flex-1 font-sans text-[13px] text-ink-3">
                Acepto los términos y la política de privacidad.
              </Text>
            </Pressable>

            {error ? <Text className="font-medium text-[13px] text-accent">{error}</Text> : null}

            <Button label="Continuar" onPress={onSubmit} loading={loading} disabled={!valid} className="mt-1" />
          </View>

          <View className="mt-auto flex-row items-center justify-center gap-2 pt-8">
            <Text className="font-sans text-[14px] text-ink-3">¿Ya tienes cuenta?</Text>
            <Pressable onPress={() => router.replace('/(auth)/login')} hitSlop={8}>
              <Text className="font-semibold text-[14px] text-accent">Entrar</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
