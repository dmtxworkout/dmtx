import { useState } from 'react';
import { Stack } from 'expo-router';
import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { fetchMe } from '../../lib/me';
import { useMyPrograms } from '../../lib/program';
import { Loading } from '../../components/ui';
import { EmailCode } from '../../components/email-code';
import { Onboarding } from '../../components/onboarding';
import { ResumeSessionPrompt } from '../../components/resume-session';
import { useColors } from '../../theme';

export default function AppLayout() {
  const colors = useColors();
  // `/me` only needs a session, so it still resolves (with active=false) once
  // the trial lapses: the catalog stays open and what needs a subscription
  // opens the subscription screen (`suscripcion`).
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const ready = Boolean(me.data?.user.emailVerified && me.data.profile.onboardingCompletedAt);
  // What Inicio shows, loaded under the opening gorilla: the app opens whole,
  // with one loader, instead of a second one on Inicio.
  const home = useQuery({ queryKey: ['home'], queryFn: api.home, enabled: ready });
  const myProgram = useMyPrograms();
  // The opening loader shows until `/me` answers once (or fails: offline, the
  // app still opens for what is on the phone). Never again after that: the
  // screens below also read `/me`, and a failed query fetched again on mount
  // goes back to pending, which would swap them for the loader in a loop.
  const [booted, setBooted] = useState(false);
  if (!booted && me.status !== 'pending') setBooted(true);

  if (!booted && (me.isLoading || (ready && (home.isLoading || myProgram.isLoading)))) {
    return (
      <View className="flex-1 bg-bg">
        <Loading boot />
      </View>
    );
  }
  if (me.data && !me.data.user.emailVerified) return <EmailCode email={me.data.user.email} />;
  if (me.data && !me.data.profile.onboardingCompletedAt)
    return <Onboarding profile={me.data.profile} />;

  return (
    <>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen name="suscripcion" options={{ presentation: 'modal' }} />
      </Stack>
      {/* A session left half-way (the app closed on it): pick it up, keep it, or drop it. */}
      <ResumeSessionPrompt />
    </>
  );
}
