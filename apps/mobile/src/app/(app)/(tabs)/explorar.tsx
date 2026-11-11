import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { Loading } from '../../../components/ui';
import { Row } from '../../../components/content';
import { api } from '../../../lib/api';
import { CloseIcon, FilterIcon, SearchIcon } from '../../../components/icons';
import { useColors } from '../../../theme';

const CHIPS = [
  { label: 'Todo', value: 'all' },
  { label: 'Rutinas', value: 'workout' },
  { label: 'Programas', value: 'program' },
  { label: 'Habilidades', value: 'skill' },
] as const;

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      className={`rounded-full px-3.5 py-2 ${active ? 'bg-ink' : 'bg-surface-2'}`}
    >
      <Text className={`font-semibold text-[13px] ${active ? 'text-bg' : 'text-ink-2'}`}>
        {label}
      </Text>
    </Pressable>
  );
}

export default function Explorar() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const [type, setType] = useState<string>('all');
  // What the content works (rutinas, programs and skills): whole zones, or a
  // muscle of one (Brazos → Bíceps), or «Cuerpo completo». With several, the
  // content that works them all comes first.
  const [zones, setZones] = useState<string[]>([]);
  const [muscles, setMuscles] = useState<string[]>([]);
  const [fullBody, setFullBody] = useState(false);
  // The sheet with the filters below the type chips.
  const [sheet, setSheet] = useState(false);
  // The zone whose muscles show under it in the sheet, to narrow it to one.
  const [open, setOpen] = useState<string | null>(null);
  // Rutinas only: equipment, and how the rutina is done (a video class, guided; a rutina may be both).
  const [equipment, setEquipment] = useState<string | null>(null);
  const [video, setVideo] = useState(false);
  const [guided, setGuided] = useState(false);
  const showTags = type === 'all' || type === 'workout';
  const filters = useQuery({ queryKey: ['browse-filters'], queryFn: api.filters });
  const browse = useQuery({
    queryKey: [
      'browse',
      q,
      type,
      zones,
      muscles,
      fullBody,
      showTags ? equipment : null,
      showTags && video,
      showTags && guided,
    ],
    queryFn: () =>
      api.browse({
        q,
        type,
        zones,
        muscles,
        fullBody,
        equipment: showTags ? (equipment ?? undefined) : undefined,
        video: showTags && video,
        guided: showTags && guided,
      }),
  });

  const zoneList = filters.data?.zones ?? [];
  const musclesOf = (zone: string) => zoneList.find((z) => z.zone === zone)?.muscles ?? [];
  const picked = (zone: string) => musclesOf(zone).filter((m) => muscles.includes(m.slug));
  const zoneOn = (zone: string) => zones.includes(zone) || picked(zone).length > 0;
  const clearZone = (zone: string) => {
    setZones((zs) => zs.filter((z) => z !== zone));
    setMuscles((ms) => ms.filter((m) => !musclesOf(zone).some((x) => x.slug === m)));
  };
  // A zone: on (and open, to narrow it); tapped again while open, off.
  const tapZone = (zone: string) => {
    if (!zoneOn(zone)) {
      setZones((zs) => [...zs, zone]);
      setOpen(musclesOf(zone).length > 1 ? zone : null);
    } else if (open !== zone && musclesOf(zone).length > 1) setOpen(zone);
    else {
      clearZone(zone);
      setOpen(null);
    }
  };
  // A muscle narrows its zone: the zone as a whole gives way to the muscles picked.
  const tapMuscle = (zone: string, slug: string) => {
    const next = muscles.includes(slug) ? muscles.filter((m) => m !== slug) : [...muscles, slug];
    setMuscles(next);
    const anyLeft = musclesOf(zone).some((m) => next.includes(m.slug));
    setZones((zs) =>
      anyLeft ? zs.filter((z) => z !== zone) : zs.includes(zone) ? zs : [...zs, zone],
    );
  };
  const bodyChips = [
    ...(filters.data?.fullBody
      ? [
          {
            key: 'b:full',
            label: 'Cuerpo completo',
            active: fullBody,
            onPress: () => setFullBody(!fullBody),
          },
        ]
      : []),
    ...zoneList.map((z) => {
      const narrowed = picked(z.zone);
      return {
        key: `z:${z.zone}`,
        label: narrowed.length ? `${z.name} · ${narrowed.map((m) => m.name).join(', ')}` : z.name,
        active: zoneOn(z.zone),
        onPress: () => tapZone(z.zone),
      };
    }),
  ];
  const openZone = open ? zoneList.find((z) => z.zone === open) : undefined;
  const muscleChips = openZone
    ? [
        {
          key: 'm:all',
          label: `Todo ${openZone.name.toLowerCase()}`,
          active: zones.includes(openZone.zone),
          onPress: () => {
            setMuscles((ms) => ms.filter((m) => !openZone.muscles.some((x) => x.slug === m)));
            setZones((zs) => (zs.includes(openZone.zone) ? zs : [...zs, openZone.zone]));
          },
        },
        ...openZone.muscles.map((m) => ({
          key: `m:${m.slug}`,
          label: m.name,
          active: muscles.includes(m.slug),
          onPress: () => tapMuscle(openZone.zone, m.slug),
        })),
      ]
    : [];

  // What is on, as pills under the type chips: a tap takes one off.
  const active = [
    ...(fullBody
      ? [{ key: 'b:full', label: 'Cuerpo completo', off: () => setFullBody(false) }]
      : []),
    ...zoneList.flatMap((z) => [
      ...(zones.includes(z.zone)
        ? [{ key: `z:${z.zone}`, label: z.name, off: () => clearZone(z.zone) }]
        : []),
      ...picked(z.zone).map((m) => ({
        key: `m:${m.slug}`,
        label: m.name,
        off: () => tapMuscle(z.zone, m.slug),
      })),
    ]),
    ...(showTags && video
      ? [{ key: 'k:video', label: 'Con video', off: () => setVideo(false) }]
      : []),
    ...(showTags && guided
      ? [{ key: 'k:guided', label: 'Guiada', off: () => setGuided(false) }]
      : []),
    ...(showTags && equipment
      ? [
          {
            key: `e:${equipment}`,
            label: filters.data?.equipment.find((e) => e.slug === equipment)?.name ?? equipment,
            off: () => setEquipment(null),
          },
        ]
      : []),
  ];
  const clearAll = () => {
    setZones([]);
    setMuscles([]);
    setFullBody(false);
    setOpen(null);
    setEquipment(null);
    setVideo(false);
    setGuided(false);
  };

  return (
    <View className="flex-1 bg-bg" style={{ paddingTop: insets.top }}>
      <View className="gap-3.5 px-5 pb-3 pt-2">
        <Text className="font-extrabold text-[26px] tracking-tight text-ink">Explorar</Text>
        <View className="flex-row gap-2.5">
          <View className="h-11 flex-1 flex-row items-center gap-2.5 rounded-xl bg-surface-2 px-3.5">
            <SearchIcon size={18} color={colors.ink3} />
            <TextInput
              className="h-full flex-1 font-sans text-[15px] text-ink"
              placeholder="Rutinas, programas, habilidades"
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
            className={`h-11 w-11 items-center justify-center rounded-xl ${active.length ? 'bg-ink' : 'bg-surface-2'}`}
          >
            <FilterIcon size={20} color={active.length ? colors.bg : colors.ink} />
            {active.length ? (
              <View className="absolute -right-1.5 -top-1.5 h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1">
                <Text className="font-mono-semibold text-[11px] text-white">{active.length}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-2"
        >
          {CHIPS.map((c) => (
            <Chip
              key={c.value}
              label={c.label}
              active={c.value === type}
              onPress={() => setType(c.value)}
            />
          ))}
        </ScrollView>
        {active.length ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerClassName="items-center gap-2"
          >
            {active.map((a) => (
              <Pressable
                key={a.key}
                onPress={a.off}
                className="flex-row items-center gap-1.5 rounded-full border border-line py-1.5 pl-3 pr-2"
              >
                <Text className="font-semibold text-[13px] text-ink">{a.label}</Text>
                <CloseIcon size={14} color={colors.ink3} />
              </Pressable>
            ))}
            <Pressable onPress={clearAll} hitSlop={8} className="px-1">
              <Text className="font-semibold text-[13px] text-accent">Limpiar</Text>
            </Pressable>
          </ScrollView>
        ) : null}
      </View>

      {browse.isLoading ? (
        <Loading />
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerClassName="gap-5 pb-6 pt-1"
        >
          {(browse.data?.rows ?? []).length === 0 ? (
            <Text className="px-5 pt-10 text-center font-sans text-[15px] text-ink-3">
              Sin resultados.
            </Text>
          ) : (
            browse.data?.rows.map((row) => <Row key={row.title} row={row} />)
          )}
        </ScrollView>
      )}

      <Modal
        visible={sheet}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setSheet(false)}
      >
        <View className="flex-1 bg-bg">
          <View className="flex-row items-center justify-between px-5 pb-2 pt-5">
            <Text className="font-extrabold text-[22px] tracking-tight text-ink">Filtros</Text>
            <Pressable
              onPress={() => setSheet(false)}
              hitSlop={10}
              className="h-9 w-9 items-center justify-center rounded-full bg-surface-2"
            >
              <CloseIcon size={18} color={colors.ink} />
            </Pressable>
          </View>
          <ScrollView contentContainerClassName="gap-7 px-5 pb-8 pt-3">
            {bodyChips.length > 0 ? (
              <Section title="Zona del cuerpo">
                {bodyChips.map((c) => (
                  <Chip key={c.key} label={c.label} active={c.active} onPress={c.onPress} />
                ))}
                {muscleChips.length > 0 ? (
                  <View className="w-full flex-row flex-wrap gap-2 rounded-2xl bg-surface p-3">
                    {muscleChips.map((c) => (
                      <Chip key={c.key} label={c.label} active={c.active} onPress={c.onPress} />
                    ))}
                  </View>
                ) : null}
              </Section>
            ) : null}
            {showTags ? (
              <Section title="Tipo de rutina">
                <Chip label="Con video" active={video} onPress={() => setVideo(!video)} />
                <Chip label="Guiada" active={guided} onPress={() => setGuided(!guided)} />
              </Section>
            ) : null}
            {showTags && (filters.data?.equipment ?? []).length > 0 ? (
              <Section title="Equipo">
                {(filters.data?.equipment ?? []).map((e) => (
                  <Chip
                    key={e.slug}
                    label={e.name}
                    active={equipment === e.slug}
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
              className="h-[52px] flex-1 items-center justify-center rounded-xl bg-surface-2"
            >
              <Text className="font-bold text-[16px] text-ink">Limpiar</Text>
            </Pressable>
            <Pressable
              onPress={() => setSheet(false)}
              className="h-[52px] flex-[2] items-center justify-center rounded-xl bg-ink"
            >
              <Text className="font-bold text-[16px] text-bg">Ver resultados</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-3">
      <Text className="font-bold text-[16px] text-ink">{title}</Text>
      <View className="flex-row flex-wrap gap-2">{children}</View>
    </View>
  );
}
