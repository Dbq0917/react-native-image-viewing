/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import React, { useState } from "react";
import {
  Alert,
  Platform,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import get from "lodash/get";
import memoize from "lodash/memoize";

import ImageViewing from "../src/ImageViewing";
import ImageList from "./components/ImageList";
import ImageHeader from "./components/ImageHeader";
import ImageFooter from "./components/ImageFooter";
import { rememberAlbumPosition } from "../src/positionMemory";

import { architecture } from "./data/architecture";
import { travel } from "./data/travel";
import { city } from "./data/city";
import { food } from "./data/food";

import { ImageSource } from "../src/@types";

type AlbumData = ReadonlyArray<{
  title?: string;
  thumbnail: string;
  original: string | number;
}>;

const ALBUM_IDS = {
  travel: "album-travel",
  architecture: "album-architecture",
  food: "album-food",
  city: "album-city",
} as const;

export default function App() {
  const [currentImageIndex, setImageIndex] = useState(0);
  const [images, setImages] = useState<AlbumData>(architecture);
  const [activeAlbumId, setActiveAlbumId] = useState<string>(
    ALBUM_IDS.architecture
  );
  const [isVisible, setIsVisible] = useState(false);

  const openAlbumAt = (albumId: string, album: AlbumData, index: number) => {
    const sources = getImageSource(album);
    const source = sources[index];
    // An explicit thumbnail tap is the user's chosen page: seed the shared
    // position store so the viewer opens exactly there (and survives re-entry).
    rememberAlbumPosition(albumId, {
      index,
      itemKey:
        typeof source === "number"
          ? `${source}`
          : source && typeof source.uri === "string"
          ? source.uri
          : undefined,
    });
    setImageIndex(index);
    setImages(images);
    setActiveAlbumId(albumId);
    setIsVisible(true);
  };

  const resumeAlbum = (albumId: string, album: AlbumData) => {
    // No explicit target: the viewer resolves the remembered position
    // (stable key -> clamped index) for this album id.
    setImageIndex(0);
    setImages(album);
    setActiveAlbumId(albumId);
    setIsVisible(true);
  };

  const onRequestClose = () => setIsVisible(false);
  const getImageSource = memoize((images): ImageSource[] =>
    images.map((image) =>
      typeof image.original === "number"
        ? image.original
        : { uri: image.original as string }
    )
  );
  const onLongPress = (image) => {
    Alert.alert("Long Pressed", image.uri);
  };

  return (
    <SafeAreaView style={styles.root}>
      <ImageList
        images={travel.map((image) => image.thumbnail)}
        title="旅行 Travel"
        onPress={(index) => openAlbumAt(ALBUM_IDS.travel, travel, index)}
        onResume={() => resumeAlbum(ALBUM_IDS.travel, travel)}
        shift={0.25}
      />
      <ImageList
        images={architecture.map((image) => image.thumbnail)}
        title="建筑 Architecture"
        onPress={(index) =>
          openAlbumAt(ALBUM_IDS.architecture, architecture, index)
        }
        onResume={() => resumeAlbum(ALBUM_IDS.architecture, architecture)}
        shift={0.75}
      />
      <View style={styles.about}>
        <Text style={styles.name}>[ react-native-image-viewing ]</Text>
      </View>
      <ImageViewing
        images={getImageSource(images)}
        imageIndex={currentImageIndex}
        albumId={activeAlbumId}
        presentationStyle="overFullScreen"
        visible={isVisible}
        onRequestClose={onRequestClose}
        onLongPress={onLongPress}
        onImageIndexChange={setImageIndex}
        HeaderComponent={
          images === travel
            ? ({ imageIndex }) => {
                const title = get(images, `${imageIndex}.title`);
                return (
                  <ImageHeader title={title} onRequestClose={onRequestClose} />
                );
              }
            : undefined
        }
        FooterComponent={({ imageIndex }) => (
          <ImageFooter imageIndex={imageIndex} imagesCount={images.length} />
        )}
      />
      <ImageList
        images={food.map((image) => image.thumbnail)}
        title="美食 Food"
        onPress={(index) => openAlbumAt(ALBUM_IDS.food, food, index)}
        onResume={() => resumeAlbum(ALBUM_IDS.food, food)}
        shift={0.5}
      />
      <ImageList
        images={city.map((image) => image.thumbnail)}
        title="城市 City"
        onPress={(index) => openAlbumAt(ALBUM_IDS.city, city, index)}
        onResume={() => resumeAlbum(ALBUM_IDS.city, city)}
        shift={0.75}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#000",
    ...Platform.select({
      android: { paddingTop: StatusBar.currentHeight },
      default: null,
    }),
  },
  about: {
    flex: 1,
    marginTop: -12,
    alignItems: "center",
    justifyContent: "center",
  },
  name: {
    textAlign: "center",
    fontSize: 24,
    fontWeight: "200",
    color: "#FFFFFFEE",
  },
});
