/**
 * Copyright (c) JOB TODAY S.A. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import React, { ComponentType, useCallback, useRef, useEffect } from "react";
import {
  AppState,
  Animated,
  Dimensions,
  StyleSheet,
  View,
  VirtualizedList,
  ModalProps,
  Modal,
} from "react-native";

import ImageItem from "./components/ImageItem/ImageItem";
import ImageDefaultHeader from "./components/ImageDefaultHeader";
import StatusBarManager from "./components/StatusBarManager";

import useAnimatedComponents from "./hooks/useAnimatedComponents";
import useRequestClose from "./hooks/useRequestClose";
import { ImageSource } from "./@types";
import { getImageKey } from "./positionMemory/keys";
import { useAlbumPosition } from "./positionMemory/useAlbumPosition";
import { getStoreForStorage } from "./positionMemory/storeRegistry";
import {
  PositionStorage,
  ResolvedPosition,
} from "./positionMemory/types";

type Props = {
  images: ImageSource[];
  keyExtractor?: (imageSrc: ImageSource, index: number) => string;
  imageIndex: number;
  visible: boolean;
  onRequestClose: () => void;
  onLongPress?: (image: ImageSource) => void;
  onImageIndexChange?: (imageIndex: number) => void;
  /**
   * Stable identity of the album/gallery. When provided, the viewer remembers
   * the last page per album, restores it on re-entry and keeps every viewer
   * instance sharing the same id in sync (even across pages/screens).
   */
  albumId?: string;
  /**
   * Restore the remembered position when the viewer opens. Defaults to `true`
   * when `albumId` is set. Set to `false` to always start from `imageIndex`.
   */
  restorePosition?: boolean;
  /** Custom persistence backend for album positions. */
  positionStorage?: PositionStorage;
  /** Called when a remembered position is resolved/clamped for the current list. */
  onPositionRestored?: (resolved: ResolvedPosition) => void;
  presentationStyle?: ModalProps["presentationStyle"];
  animationType?: ModalProps["animationType"];
  backgroundColor?: string;
  swipeToCloseEnabled?: boolean;
  doubleTapToZoomEnabled?: boolean;
  delayLongPress?: number;
  HeaderComponent?: ComponentType<{ imageIndex: number }>;
  FooterComponent?: ComponentType<{ imageIndex: number }>;
};

const DEFAULT_ANIMATION_TYPE = "fade";
const DEFAULT_BG_COLOR = "#000";
const DEFAULT_DELAY_LONG_PRESS = 800;
const SCREEN = Dimensions.get("screen");
const SCREEN_WIDTH = SCREEN.width;

function ImageViewing({
  images,
  keyExtractor,
  imageIndex,
  visible,
  onRequestClose,
  onLongPress = () => {},
  onImageIndexChange,
  animationType = DEFAULT_ANIMATION_TYPE,
  backgroundColor = DEFAULT_BG_COLOR,
  presentationStyle,
  swipeToCloseEnabled,
  doubleTapToZoomEnabled,
  delayLongPress = DEFAULT_DELAY_LONG_PRESS,
  HeaderComponent,
  FooterComponent,
  albumId,
  restorePosition,
  positionStorage,
  onPositionRestored,
}: Props) {
  const [opacity, onRequestCloseEnhanced] = useRequestClose(onRequestClose);
  const {
    index: currentImageIndex,
    initialIndex,
    onScrollEnd,
    listRef: imageList,
    onScrollToIndexFailed,
  } = useAlbumPosition({
    albumId,
    images,
    keyExtractor,
    fallbackIndex: imageIndex,
    restorePosition,
    storage: positionStorage,
    onPositionRestored,
  });
  const [headerTransform, footerTransform, toggleBarsVisible] =
    useAnimatedComponents();

  useEffect(() => {
    if (onImageIndexChange) {
      onImageIndexChange(currentImageIndex);
    }
  }, [currentImageIndex]);

  // Persist the settled position as soon as the viewer closes so the last page
  // survives even if the debounced write has not fired yet. The shared store
  // record is never removed here, so other open instances keep their place.
  useEffect(() => {
    if (!visible || !albumId) {
      return undefined;
    }
    return () => {
      void getStoreForStorage(positionStorage)
        .flush(albumId)
        .catch(() => undefined);
    };
  }, [visible, albumId, positionStorage]);

  // Flush as soon as the app is backgrounded so the last settled page is
  // persisted even if the debounced write is still pending.
  useEffect(() => {
    if (!albumId) {
      return undefined;
    }
    const handleAppStateChange = (state: string) => {
      if (state === "background" || state === "inactive") {
        void getStoreForStorage(positionStorage)
          .flush(albumId)
          .catch(() => undefined);
      }
    };
    AppState.addEventListener("change", handleAppStateChange);
    return () => AppState.removeEventListener("change", handleAppStateChange);
  }, [albumId, positionStorage]);

  const onZoom = useCallback(
    (isScaled: boolean) => {
      // @ts-ignore
      imageList?.current?.setNativeProps({ scrollEnabled: !isScaled });
      toggleBarsVisible(!isScaled);
    },
    [imageList]
  );

  if (!visible) {
    return null;
  }

  return (
    <Modal
      transparent={presentationStyle === "overFullScreen"}
      visible={visible}
      presentationStyle={presentationStyle}
      animationType={animationType}
      onRequestClose={onRequestCloseEnhanced}
      supportedOrientations={["portrait"]}
      hardwareAccelerated
    >
      <StatusBarManager presentationStyle={presentationStyle} />
      <View style={[styles.container, { opacity, backgroundColor }]}>
        <Animated.View style={[styles.header, { transform: headerTransform }]}>
          {typeof HeaderComponent !== "undefined" ? (
            React.createElement(HeaderComponent, {
              imageIndex: currentImageIndex,
            })
          ) : (
            <ImageDefaultHeader onRequestClose={onRequestCloseEnhanced} />
          )}
        </Animated.View>
        <VirtualizedList
          ref={
            imageList as unknown as React.RefObject<
              VirtualizedList<ImageSource>
            >
          }
          data={images}
          horizontal
          pagingEnabled
          windowSize={2}
          initialNumToRender={1}
          maxToRenderPerBatch={1}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          initialScrollIndex={initialIndex}
          getItem={(_, index) => images[index]}
          getItemCount={() => images.length}
          getItemLayout={(_, index) => ({
            length: SCREEN_WIDTH,
            offset: SCREEN_WIDTH * index,
            index,
          })}
          renderItem={({ item: imageSrc }) => (
            <ImageItem
              onZoom={onZoom}
              imageSrc={imageSrc}
              onRequestClose={onRequestCloseEnhanced}
              onLongPress={onLongPress}
              delayLongPress={delayLongPress}
              swipeToCloseEnabled={swipeToCloseEnabled}
              doubleTapToZoomEnabled={doubleTapToZoomEnabled}
            />
          )}
          onMomentumScrollEnd={onScrollEnd}
          onScrollToIndexFailed={onScrollToIndexFailed}
          //@ts-ignore
          keyExtractor={(imageSrc, index) =>
            getImageKey(imageSrc, index, keyExtractor)
          }
        />
        {typeof FooterComponent !== "undefined" && (
          <Animated.View
            style={[styles.footer, { transform: footerTransform }]}
          >
            {React.createElement(FooterComponent, {
              imageIndex: currentImageIndex,
            })}
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#000",
  },
  header: {
    position: "absolute",
    width: "100%",
    zIndex: 1,
    top: 0,
  },
  footer: {
    position: "absolute",
    width: "100%",
    zIndex: 1,
    bottom: 0,
  },
});

const EnhancedImageViewing = (props: Props) => (
  <SessionImageViewing {...props} />
);

/**
 * Remount the viewer for every open session so the position hook re-resolves
 * the opening index from the latest props and the shared store on the first
 * frame (no flash at index 0). Within one session, `imageIndex` changes are
 * handled imperatively by the hook instead of remounting.
 */
const SessionImageViewing = (props: Props) => {
  const openSessionRef = useRef(0);
  const wasVisibleRef = useRef(false);
  if (props.visible && !wasVisibleRef.current) {
    openSessionRef.current += 1;
  }
  wasVisibleRef.current = props.visible;

  return (
    <ImageViewing
      key={`${props.albumId ?? "default-album"}:${openSessionRef.current}`}
      {...props}
    />
  );
};

export default EnhancedImageViewing;
