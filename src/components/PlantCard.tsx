import * as FileSystem from 'expo-file-system/legacy';
import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Colors } from '@/constants/colors';
import { useLocale } from '@/hooks/useLocale';
import { formatDate } from '@/utils/formatDate';
import { resolveImageUri } from '@/utils/resolveImageUri';
import { InfoChip } from './InfoChip';

interface Props {
  name: string;
  scientificName?: string;
  diagnosisName?: string;
  imageUri: string;
  confidence?: number;
  dateIdentified?: string;
  onPress?: () => void;
  onLongPress?: () => void;
}

function LeafPlaceholder() {
  return (
    <View style={styles.placeholder}>
      <Svg width={64} height={64} viewBox="0 0 28 28">
        <Path
          d="M14 3 C10 5 6 9 6 13 C6 17 9 20 13 21 C13 19 11 15 12 12 C14 16 17 19 20 19 C22 17 23 14 23 11 C23 8 21 5 14 3 Z"
          fill={Colors.primaryGreen}
          opacity={0.7}
        />
        <Path
          d="M13 21 C13.5 17 14.5 13 16 10"
          stroke={Colors.darkGreen}
          strokeWidth={1.5}
          fill="none"
          strokeLinecap="round"
          opacity={0.6}
        />
      </Svg>
    </View>
  );
}

export function PlantCard({
  name,
  scientificName,
  diagnosisName,
  imageUri,
  confidence,
  dateIdentified,
  onPress,
  onLongPress,
}: Props) {
  const { t, locale } = useLocale();
  const resolved = resolveImageUri(imageUri);
  const [imgMissing, setImgMissing] = useState(false);

  useEffect(() => {
    if (!resolved) { setImgMissing(true); return; }
    FileSystem.getInfoAsync(resolved)
      .then((info) => { if (!info.exists) setImgMissing(true); })
      .catch(() => {});
  }, [resolved]);

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={onPress}
      onLongPress={onLongPress}
      activeOpacity={0.87}
    >
      {imgMissing ? (
        <LeafPlaceholder />
      ) : (
        <Image
          source={{ uri: resolved }}
          style={styles.image}
          resizeMode="cover"
          onError={() => setImgMissing(true)}
        />
      )}
      <View style={styles.content}>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        {scientificName ? (
          <Text style={styles.scientific} numberOfLines={1}>
            {scientificName}
          </Text>
        ) : null}
        {diagnosisName ? (
          <View style={styles.diagnosisBadge}>
            <Text style={styles.diagnosisText} numberOfLines={1}>
              {diagnosisName}
            </Text>
          </View>
        ) : null}
        <View style={styles.footer}>
          {confidence !== undefined && (
            <InfoChip label={`${confidence}${t('result.match')}`} color={Colors.darkGreen} />
          )}
          {dateIdentified ? (
            <Text style={styles.date}>{formatDate(dateIdentified, locale)}</Text>
          ) : null}
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.white,
    borderRadius: 18,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.09,
    shadowRadius: 10,
    elevation: 4,
    marginBottom: 14,
  },
  image: {
    width: '100%',
    height: 140,
    backgroundColor: Colors.lightMintBg,
  },
  placeholder: {
    width: '100%',
    height: 140,
    backgroundColor: '#C8EDDA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: 12,
    gap: 4,
  },
  name: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  scientific: {
    fontSize: 12,
    fontStyle: 'italic',
    color: Colors.textMuted,
  },
  diagnosisBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FEF3C7',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    marginTop: 2,
  },
  diagnosisText: {
    fontSize: 11,
    color: '#B45309',
    fontWeight: '600',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 6,
  },
  date: {
    fontSize: 11,
    color: Colors.textMuted,
  },
});
