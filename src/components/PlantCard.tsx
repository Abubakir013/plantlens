import * as FileSystem from 'expo-file-system/legacy';
import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { Colors } from '@/constants/colors';
import { useLocale } from '@/hooks/useLocale';
import { formatDate } from '@/utils/formatDate';
import { resolveImageUri } from '@/utils/resolveImageUri';
import { InfoChip } from './InfoChip';

// Cycle through plant illustrations for the placeholder so cards look varied
const PLACEHOLDER_IMAGES = [
  require('../../assets/images/flower-lily-pink.png'),
  require('../../assets/images/flower-orchid.png'),
  require('../../assets/images/flower-gerbera.png'),
  require('../../assets/images/flower-tulip.png'),
];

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

function PlantIllustrationPlaceholder({ name }: { name: string }) {
  // Pick illustration deterministically from the plant name so it stays stable
  const idx = name.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0) % PLACEHOLDER_IMAGES.length;
  return (
    <View style={styles.placeholder}>
      <Image
        source={PLACEHOLDER_IMAGES[idx]}
        style={styles.placeholderImg}
        resizeMode="contain"
      />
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
    if (!resolved) {
      if (__DEV__) console.log('[PlantCard] no resolved URI for', name, '| stored:', imageUri);
      setImgMissing(true);
      return;
    }
    FileSystem.getInfoAsync(resolved)
      .then((info) => {
        if (__DEV__) {
          console.log('[PlantCard]', name, {
            stored: imageUri,
            resolved,
            exists: info.exists,
          });
        }
        if (!info.exists) setImgMissing(true);
      })
      .catch((err) => {
        if (__DEV__) {
          console.log('[PlantCard] getInfoAsync error for', name, {
            stored: imageUri,
            resolved,
            error: String(err),
          });
        }
        // Let Image try; onError will set imgMissing if it fails
      });
  }, [resolved]);

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={onPress}
      onLongPress={onLongPress}
      activeOpacity={0.87}
    >
      {imgMissing ? (
        <PlantIllustrationPlaceholder name={name} />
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
    backgroundColor: '#E0F2E9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholderImg: {
    width: 96,
    height: 96,
    opacity: 0.7,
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
