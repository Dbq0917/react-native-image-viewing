# react-native-image-viewing

> React Native modal component for viewing images as a sliding gallery.

[![npm version](https://badge.fury.io/js/react-native-image-viewing.svg)](https://badge.fury.io/js/react-native-image-viewing)
[![styled with prettier](https://img.shields.io/badge/styled_with-prettier-ff69b4.svg)](https://github.com/prettier/prettier)

- 🔥Pinch zoom for both iOS and Android
- 🔥Double tap to zoom for both iOS and Android
- 🔥Supports swipe-to-close animation
- 🔥Custom header and footer components
- 🔥Uses VirtualizedList to optimize image loading and rendering

Try with Expo: https://expo.io/@antonkalinin/react-native-image-viewing

<p align="center">
  <img src="https://github.com/jobtoday/react-native-image-viewing/blob/master/demo.gif?raw=true" height="480" />
</p>

## Installation

```bash
yarn add react-native-image-viewing
```

or

```bash
npm install --save react-native-image-viewing
```

## Usage

```jsx
import ImageView from "react-native-image-viewing";

const images = [
  {
    uri: "https://images.unsplash.com/photo-1571501679680-de32f1e7aad4",
  },
  {
    uri: "https://images.unsplash.com/photo-1573273787173-0eb81a833b34",
  },
  {
    uri: "https://images.unsplash.com/photo-1569569970363-df7b6160d111",
  },
];

const [visible, setIsVisible] = useState(false);

<ImageView
  images={images}
  imageIndex={0}
  visible={visible}
  onRequestClose={() => setIsVisible(false)}
/>
```

#### [See Example](https://github.com/jobtoday/react-native-image-viewing/blob/master/example/App.tsx#L62-L80)

## Props

| Prop name                | Description                                                                                         | Type                                                        | Required |
| ------------------------ | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | -------- |
| `images`                 | Array of images to display                                                                          | ImageSource[]                                               | true     |
| `keyExtractor`           | Uniqely identifying each image    | (imageSrc: ImageSource, index: number) => string | false |
| `imageIndex`             | Current index of image to display                                                                   | number                                                      | true     |
| `visible`                | Is modal shown or not                                                                               | boolean                                                     | true     |
| `onRequestClose`         | Function called to close the modal                                                                  | function                                                    | true     |
| `onImageIndexChange`     | Function called when image index has been changed                                                   | function                                                    | false    |
| `onLongPress`            | Function called when image long pressed                                                             | function (event: GestureResponderEvent, image: ImageSource) | false    |
| `delayLongPress`         | Delay in ms, before onLongPress is called: default `800`                                            | number                                                      | false    |
| `animationType`          | Animation modal presented with: default `fade`                                                      | `none`, `fade`, `slide`                                     | false    |
| `presentationStyle`      | Modal presentation style: default: `fullScreen` **Android:** Use `overFullScreen` to hide StatusBar | `fullScreen`, `pageSheet`, `formSheet`, `overFullScreen`    | false    |
| `backgroundColor`        | Background color of the modal in HEX (#000000EE)                                                    | string                                                      | false    |
| `swipeToCloseEnabled`    | Close modal with swipe up or down: default `true`                                                   | boolean                                                     | false    |
| `doubleTapToZoomEnabled` | Zoom image by double tap on it: default `true`                                                      | boolean                                                     | false    |
| `albumId`                | Stable album identity for shared fetched-set persistence and legacy position migration; derived from image keys when omitted | string | false |
| `preloadEnabled`         | Enable bounded nearby-image prefetching: default `true`                                             | boolean                                                     | false    |
| `preloadRadius`          | Images on each side of the current page to prefetch: default `2`                                    | number                                                      | false    |
| `preloadConcurrency`     | Maximum shared prefetch requests at once: default `3`, capped at `8`                                 | number                                                      | false    |
| `preloadRetryBaseMs`      | Initial backoff for failed prefetch requests: default `1000`                                        | number                                                      | false    |
| `preloadRetryMaxMs`       | Maximum retry backoff: default `30000`                                                              | number                                                      | false    |
| `preloadStorage`          | Custom async key/value storage for the fetched set                                                  | `PreloadStorage`                                            | false    |
| `preloadExecutor`         | Custom prefetch function for tests or non-RN image loaders                                         | `PreloadExecutor`                                           | false    |
| `HeaderComponent`        | Header component, gets current `imageIndex` as a prop                                               | component, function                                         | false    |
| `FooterComponent`        | Footer component, gets current `imageIndex` as a prop                                               | component, function                                         | false    |

- type ImageSource = ImageURISource | ImageRequireSource

## Image Preloading

The viewer includes a runtime-wide prefetch queue instead of requesting every
image in an album at once.

- Only the current image and `preloadRadius` images on each side are scheduled;
  priorities put the active page and immediate neighbors first.
- All viewer windows in the same JavaScript runtime share one queue and one
  deduplication map, so the same image key is never fetched twice concurrently
  or after it has succeeded.
- Successful keys are persisted best-effort. A cold start skips keys restored
  from the new snapshot and can read the old plain position list
  (`"0,1,2"`), JSON arrays, and common `fetched`/`positions` object shapes.
- Failed requests retry with exponential backoff instead of restarting on every
  page change. Storage corruption, missing storage, or `ENOSPC` are caught and
  never block rendering or paging.
- The built-in adapter uses React Native `AsyncStorage` when available, then
  `localStorage`, then an in-memory fallback. Pass `preloadStorage` to use
  `@react-native-async-storage/async-storage`, MMKV, or another store.

The queue and storage helpers are exported from the package entry point as
`ImagePreloadQueue`, `getSharedPreloadQueue`, `parseLegacyFetchedValue`, and
related types.

## Contributing

To start contributing clone this repo and then run inside `react-native-image-viewing` folder:

```bash
yarn
```

Run the behavioral and render-component tests with:

```bash
yarn test
```

Then go inside `example` folder and run:

```bash
yarn & yarn start
```

This will start packager for expo so you can change `/src/ImageViewing` and see changes in expo example app.

## License

[MIT](LICENSE)
