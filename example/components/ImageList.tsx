/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import React from "react";
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

type Props = {
  images: string[];
  onPress: (index: number) => void;
  shift?: number;
  title?: string;
  onResume?: () => void;
};

const IMAGE_WIDTH = 120;
const IMAGE_HEIGH = 120;

const ImageList = ({ images, shift = 0, onPress, title, onResume }: Props) => (
  <View style={styles.wrapper}>
    {title ? (
      <View style={styles.headerRow}>
        <Text style={styles.title}>{title}</Text>
        {onResume ? (
          <TouchableOpacity
            style={styles.resumeButton}
            activeOpacity={0.7}
            onPress={onResume}
            hitSlop={{ top: 8, left: 8, bottom: 8, right: 8 }}
          >
            <Text style={styles.resumeText}>继续浏览 ›</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    ) : null}
    <ScrollView
      horizontal
      style={styles.root}
      contentOffset={{ x: shift * IMAGE_WIDTH, y: 0 }}
      contentContainerStyle={styles.container}
    >
      {images.map((imageUrl, index) => (
        <TouchableOpacity
          style={styles.button}
          key={`${imageUrl}_${index}`}
          activeOpacity={0.8}
          onPress={() => onPress(index)}
        >
          <Image source={{ uri: imageUrl }} style={styles.image} />
        </TouchableOpacity>
      ))}
    </ScrollView>
  </View>
);

const styles = StyleSheet.create({
  wrapper: {
    flexGrow: 0,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    marginBottom: 8,
  },
  title: {
    color: "#FFFFFFEE",
    fontSize: 15,
    fontWeight: "600",
  },
  resumeButton: {
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12,
    backgroundColor: "#FFFFFF22",
  },
  resumeText: {
    color: "#FFFFFF",
    fontSize: 12,
  },
  root: { flexGrow: 0 },
  container: {
    flex: 0,
    paddingLeft: 10,
    marginBottom: 10
  },
  button: {
    marginRight: 10
  },
  image: {
    width: IMAGE_WIDTH,
    height: IMAGE_HEIGH,
    borderRadius: 10
  }
});

export default ImageList;
