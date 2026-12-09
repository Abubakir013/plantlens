import AsyncStorage from '@react-native-async-storage/async-storage';
import { useState, useEffect, useCallback } from 'react';
import type { GuideTopic } from '@/hooks/useClaudeVision';
import type { PlantGuide } from '@/hooks/usePlantGuide';
import { deleteTasksForPlant } from '@/hooks/useCareSchedule';
import { toRelativeImagePath } from '@/utils/resolveImageUri';

/** Convert any absolute documentDirectory path to a portable relative path. */
function migrateUri(uri: string): string {
  return toRelativeImagePath(uri);
}

function migratePlants(raw: SavedPlant[]): { data: SavedPlant[]; changed: boolean } {
  let changed = false;
  const data = raw.map((p) => {
    const rel = migrateUri(p.imageUri);
    if (rel !== p.imageUri) { changed = true; return { ...p, imageUri: rel }; }
    return p;
  });
  return { data, changed };
}

export interface SavedPlant {
  id: string;
  name: string;
  scientificName: string;
  /** Disease/issue name when saved from a diagnosis result. */
  diagnosisName?: string;
  imageUri: string;
  dateIdentified: string;
  confidence: number;
  watering: string;
  light: string;
  temperature: string;
  toxicity: string;
  funFact: string;
  guideTopics?: GuideTopic[];
  /** Prefetched guide content keyed by topicId, persisted so detail works offline. */
  guidesCache?: Record<string, PlantGuide>;
  /** The locale these cached guides were generated in — used to skip stale translations. */
  guidesCacheLanguage?: string;
}

const STORAGE_KEY = 'plantlens_collection_v1';

export function usePlantCollection() {
  const [plants, setPlants] = useState<SavedPlant[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        const { data, changed } = migratePlants(JSON.parse(raw) as SavedPlant[]);
        setPlants(data);
        if (changed) AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(data)).catch(console.error);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const reload = useCallback(async () => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (!raw) { setPlants([]); return; }
      const { data, changed } = migratePlants(JSON.parse(raw) as SavedPlant[]);
      setPlants(data);
      if (changed) await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      console.error('usePlantCollection reload error:', e);
    }
  }, []);

  const persist = useCallback(async (updated: SavedPlant[]) => {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  }, []);

  const savePlant = useCallback(
    async (plant: SavedPlant) => {
      const updated = [plant, ...plants];
      setPlants(updated);
      await persist(updated);
    },
    [plants, persist]
  );

  const deletePlant = useCallback(
    async (id: string) => {
      await deleteTasksForPlant(id);
      const updated = plants.filter((p) => p.id !== id);
      setPlants(updated);
      await persist(updated);
    },
    [plants, persist]
  );

  return { plants, loading, savePlant, deletePlant, reload };
}
