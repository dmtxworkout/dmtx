import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Loading } from '../../../components/ui';
import { Row } from '../../../components/content';
import { api } from '../../../lib/api';
import {
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  FilterIcon,
  SearchIcon,
} from '../../../components/icons';
import { useColors } from '../../../theme';

const LEVELS = [
  { label: 'Principiante', value: 'beginner' },
  { label: 'Intermedio', value: 'intermediate' },
  { label: 'Avanzado', value: 'advanced' },
] as const;

/** A list with `v` added, or taken out if it was there. */
const toggle = (list: string[], v: string) =>
  list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

const TYPES = [
  { label: 'Rutinas', value: 'workout' },
  { label: 'Programas', value: 'program' },
  { label: 'Skills', value: 'skill' },
] as const;

export default function Explorar() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  // The kinds to show (rutinas, programs, skills); none checked is all of them.
  const [types, setTypes] = useState<string[]>([]);
  // The levels to show; none checked is any.
  const [levels, setLevels] = useState<string[]>([]);
  // What the content works (rutinas, programs and skills): whole zones, or a
  // muscle of one (Brazos → Bíceps), or «Cuerpo completo». With several, the
  // content that works them all comes first.
  const [zones, setZones] = useState<string[]>([]);
  const [muscles, setMuscles] = useState<string[]>([]);
  const [fullBody, setFullBody] = useState(false);
  // The sheet with the filters, behind the button by the search.
  const [sheet, setSheet] = useState(false);
  // Rutinas only: equipment, and how the rutina is done (a video class, guided; a rutina may be both).
  const [equipment, setEquipment] = useState<string | null>(null);
  const [video, setVideo] = useState(false);
  const [guided, setGuided] = useState(false);
  // Where it is done (a variant's id: Gym, Casa…): rutinas and programs; null is anywhere.
  const [variant, setVariant] = useState<string | null>(null);
  const showTags = types.length === 0 || types.includes('workout');
  const filters = useQuery({ queryKey: ['browse-filters'], queryFn: api.filters });
  const browse = useQuery({
    queryKey: [
      'browse',
      q,
      types,
      levels,
      zones,
      muscles,
      fullBody,
      showTags ? equipment : null,
      showTags && video,
      showTags && guided,
      variant,
    ],
    queryFn: () =>
      api.browse({
        q,
        types,
        levels,
        zones,
        muscles,
        fullBody,
        equipment: showTags ? (equipment ?? undefined) : undefined,
        video: showTags && video,
        guided: showTags && guided,
        variant: variant ?? undefined,
      }),
    // Typing or changing a filter keeps the results on screen until the new ones are in.
    placeholderData: keepPreviousData,
  });
  // The chips and the first results come in together. Filters that fail don't hold the results back.
  const loading = browse.isLoading || (filters.isLoading && filters.failureCount === 0);

  const zoneList = filters.data?.zones ?? [];
  const musclesOf = (zone: string) => zoneList.find((z) => z.zone === zone)?.muscles ?? [];
  const picked = (zone: string) => musclesOf(zone).filter((m) => muscles.includes(m.slug));
  const zoneOn = (zone: string) => zones.includes(zone) || picked(zone).length > 0;
  const clearZone = (zone: string) => {
    setZones((zs) => zs.filter((z) => z !== zone));
    setMuscles((ms) => ms.filter((m) => !musclesOf(zone).some((x) => x.slug === m)));
  };
  // A zone checked is all of it; its muscles show under it to narrow it.
  const tapZone = (zone: string) =>
    zoneOn(zone) ? clearZone(zone) : setZones((zs) => [...zs, zone]);
  // A muscle narrows its zone: the zone as a whole gives way to the muscles picked.
  const tapMuscle = (zone: string, slug: string) => {
    const next = muscles.includes(slug) ? muscles.filter((m) => m !== slug) : [...muscles, slug];
    setMuscles(next);
    const anyLeft = musclesOf(zone).some((m) => next.includes(m.slug));
    setZones((zs) =>
      anyLeft ? zs.filter((z) => z !== zone) : zs.includes(zone) ? zs : [...zs, zone],
    );
  };
  // How many filters are on, on the button.
  const count =
    types.length +
    levels.length +
    (fullBody ? 1 : 0) +
    (variant ? 1 : 0) +
    zoneList.filter((z) => zoneOn(z.zone)).length +
    (showTags ? (video ? 1 : 0) + (guided ? 1 : 0) + (equipment ? 1 : 0) : 0);
  const clearAll = () => {
    setZones([]);
    setMuscles([]);
    setFullBody(false);
    setEquipment(null);
    setVideo(false);
    setGuided(false);
    setTypes([]);
    setLevels([]);
    setVariant(null);
  };
  const variants = filters.data?.variants ?? [];

  // Opened from Inicio's magnifier: the search box takes the keyboard at once (a new value each time).
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const input = useRef<TextInput>(null);
  useEffect(() => {
    if (focus) input.current?.focus();
  }, [focus]);
  return (
    <View className="flex-1 bg-bg" style={{ paddingTop: insets.top }}>
      <View className="gap-3.5 px-5 pb-3 pt-2">
        <Text className="font-heading text-[26px] tracking-tight text-ink">Explorar</Text>
        <View className="flex-row gap-2.5">
          <View className="h-11 flex-1 flex-row items-center gap-2.5 rounded-xl bg-surface-2 px-3.5">
            <SearchIcon size={18} color={colors.ink3} />
            <TextInput
              ref={input}
              className="h-full flex-1 font-sans text-[15px] text-ink"
              placeholder="Buscar"
              placeholderTextColor={colors.ink3}
              selectionColor={colors.accent}
              value={q}
              onChangeText={setQ}
              autoCapitalize="none"
              returnKeyType="search"
            />
          </View>
          <Pressable
            onPress={() => setSheet(true)}
            accessibilityLabel="Filtros"
            className={`h-11 w-11 items-center justify-center rounded-xl ${count ? 'bg-ink' : 'bg-surface-2'}`}
          >
            <FilterIcon size={20} color={count ? colors.bg : colors.ink} />
            {count ? (
              <View className="absolute -right-1.5 -top-1.5 h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1">
                <Text className="font-mono-semibold text-[11px] text-on-accent">{count}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </View>

      {/* Where to train: a chip per variant, by the search (the filters sheet has it too). */}
      {!loading && variants.length > 1 ? (
        <View className="flex-row gap-2 px-5 pb-3">
          {[{ variant: null as string | null, name: 'Todo' }, ...variants.map((p) => ({ variant: p.id as string | null, name: p.name }))].map((p) => {
            const on = variant === p.variant;
            return (
              <Pressable
                key={p.variant ?? 'all'}
                onPress={() => setVariant(p.variant)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                className={`h-9 justify-center rounded-full px-4 ${on ? 'bg-ink' : 'bg-surface-2'}`}
              >
                <Text className={`font-semibold text-[13px] ${on ? 'text-bg' : 'text-ink'}`}>{p.name}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      <ScrollView showsVerticalScrollIndicator={false} contentContainerClassName="gap-5 pb-6 pt-1">
        {/* The screen is up at once; the chips and the first results come behind the loader. */}
        {loading ? (
          <View className="pt-24">
            <Loading />
          </View>
        ) : (browse.data?.rows ?? []).length === 0 ? (
          <Text className="px-5 pt-10 text-center font-sans text-[15px] text-ink-3">
            Sin resultados.
          </Text>
        ) : (
          browse.data?.rows.map((row) => <Row key={row.title} row={row} />)
        )}
      </ScrollView>

      <Modal
        visible={sheet}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setSheet(false)}
      >
        <View className="flex-1 bg-bg">
          <View className="flex-row items-center justify-between px-5 pb-2 pt-5">
            <Text className="font-heading text-[22px] tracking-tight text-ink">Filtros</Text>
            <Pressable
              onPress={() => setSheet(false)}
              hitSlop={10}
              className="h-9 w-9 items-center justify-center rounded-full bg-surface-2"
            >
              <CloseIcon size={18} color={colors.ink} />
            </Pressable>
          </View>
          <ScrollView contentContainerClassName="px-5 pb-8 pt-1">
            {/* What to show: three, always in view. */}
            <View className="pb-3">
              {TYPES.map((t) => (
                <Check
                  key={t.value}
                  label={t.label}
                  on={types.includes(t.value)}
                  onPress={() => setTypes((ts) => toggle(ts, t.value))}
                />
              ))}
            </View>
            <Section title="Nivel" on={levels.length}>
              {LEVELS.map((l) => (
                <Check
                  key={l.value}
                  label={l.label}
                  on={levels.includes(l.value)}
                  onPress={() => setLevels((ls) => toggle(ls, l.value))}
                />
              ))}
            </Section>
            {zoneList.length > 0 || filters.data?.fullBody ? (
              <Section
                title="Zona del cuerpo"
                on={(fullBody ? 1 : 0) + zoneList.filter((z) => zoneOn(z.zone)).length}
              >
                {filters.data?.fullBody ? (
                  <Check
                    label="Cuerpo completo"
                    on={fullBody}
                    onPress={() => setFullBody(!fullBody)}
                  />
                ) : null}
                {zoneList.map((z) => (
                  <View key={z.zone}>
                    <Check label={z.name} on={zoneOn(z.zone)} onPress={() => tapZone(z.zone)} />
                    {zoneOn(z.zone) && z.muscles.length > 1
                      ? z.muscles.map((m) => (
                          <Check
                            key={m.slug}
                            label={m.name}
                            on={muscles.includes(m.slug)}
                            onPress={() => tapMuscle(z.zone, m.slug)}
                            inset
                          />
                        ))
                      : null}
                  </View>
                ))}
              </Section>
            ) : null}
            {showTags ? (
              <Section title="Tipo de rutina" on={(video ? 1 : 0) + (guided ? 1 : 0)}>
                <Check label="Con video" on={video} onPress={() => setVideo(!video)} />
                <Check label="Guiada" on={guided} onPress={() => setGuided(!guided)} />
              </Section>
            ) : null}
            {showTags && (filters.data?.equipment ?? []).length > 0 ? (
              <Section title="Equipo" on={equipment ? 1 : 0}>
                {(filters.data?.equipment ?? []).map((e) => (
                  <Check
                    key={e.slug}
                    label={e.name}
                    on={equipment === e.slug}
                    onPress={() => setEquipment(equipment === e.slug ? null : e.slug)}
                  />
                ))}
              </Section>
            ) : null}
          </ScrollView>
          <View
            className="flex-row gap-3 border-t border-line px-5 pt-3"
            style={{ paddingBottom: insets.bottom + 12 }}
          >
            <Pressable
              onPress={clearAll}
              className="h-12 flex-1 items-center justify-center rounded-xl bg-surface-2"
            >
              <Text className="font-bold text-[15px] text-ink">Limpiar</Text>
            </Pressable>
            <Pressable
              onPress={() => setSheet(false)}
              className="h-12 flex-[2] items-center justify-center rounded-xl bg-ink"
            >
              <Text className="font-bold text-[15px] text-bg">Ver resultados</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

/**
 * A group of filters under a title that opens and closes it. It starts open
 * when something in it is on, and says how many are.
 */
function Section({ title, on, children }: { title: string; on: number; children: ReactNode }) {
  const colors = useColors();
  const [open, setOpen] = useState(on > 0);
  return (
    <View className="border-t border-line">
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        className="flex-row items-center gap-2 py-4"
      >
        <Text className="font-subheading text-[16px] text-ink">{title}</Text>
        {on ? (
          <View className="h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1">
            <Text className="font-mono-semibold text-[11px] text-on-accent">{on}</Text>
          </View>
        ) : null}
        <View className="ml-auto" style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
          <ChevronDownIcon color={colors.ink3} />
        </View>
      </Pressable>
      {open ? <View className="pb-3">{children}</View> : null}
    </View>
  );
}

/**
 * A filter in the sheet: its name and a box, checked when it is on. A muscle
 * sits in under its zone.
 */
function Check({
  label,
  on,
  onPress,
  inset = false,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  inset?: boolean;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      className={`flex-row items-center gap-3 py-2.5 ${inset ? 'pl-9' : ''}`}
    >
      <View
        className={`h-[22px] w-[22px] items-center justify-center rounded-md ${on ? 'bg-ink' : 'border-2 border-line'}`}
      >
        {on ? <CheckIcon size={14} color={colors.bg} /> : null}
      </View>
      <Text className={`flex-1 font-sans text-[15px] ${inset ? 'text-ink-2' : 'text-ink'}`}>
        {label}
      </Text>
    </Pressable>
  );
}
