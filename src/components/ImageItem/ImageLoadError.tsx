/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import React from "react";
import {
  Dimensions,
  StyleSheet,
  Text,
  TouchableWithoutFeedback,
  View,
} from "react-native";

const SCREEN = Dimensions.get("screen");
const SCREEN_WIDTH = SCREEN.width;
const SCREEN_HEIGHT = SCREEN.height;

type Props = {
  onRetry: () => void;
};

export const ImageLoadError = ({ onRetry }: Props) => (
  <View style={styles.container}>
    <TouchableWithoutFeedback
      onPress={onRetry}
      accessibilityRole="button"
      accessibilityLabel="Retry image"
    >
      <View style={styles.retryButton}>
        <Text style={styles.retryText}>Retry</Text>
      </View>
    </TouchableWithoutFeedback>
  </View>
);

const styles = StyleSheet.create({
  container: {
    width: SCREEN_WIDTH,
    height: SCREEN_HEIGHT,
    alignItems: "center",
    justifyContent: "center",
  },
  retryButton: {
    minWidth: 96,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#FFFFFF88",
    alignItems: "center",
    justifyContent: "center",
  },
  retryText: {
    color: "#FFF",
    fontSize: 15,
    fontWeight: "600",
  },
});

export default ImageLoadError;
