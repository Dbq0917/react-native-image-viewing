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
| `HeaderComponent`        | Header component, gets current `imageIndex` as a prop                                               | component, function                                         | false    |
| `FooterComponent`        | Footer component, gets current `imageIndex` as a prop                                               | component, function                                         | false    |
| `albumId`                | Stable identity of the album/gallery. Enables per-album position memory and live sync between every viewer instance sharing the same id | string                                                      | false    |
| `restorePosition`        | Restore the remembered page on open. Defaults to `true` when `albumId` is set; use `false` to always start from `imageIndex`          | boolean                                                     | false    |
| `positionStorage`        | Custom async key/value storage for positions (defaults to React Native `AsyncStorage`/`localStorage` with an in-memory fallback)       | `PositionStorage`                                           | false    |
| `onPositionRestored`     | Called with `{ index, match }` after a remembered position is resolved (`key`, `index`, `clamped` or `default`)                       | `(resolved: ResolvedPosition) => void`                     | false    |

- type ImageSource = ImageURISource | ImageRequireSource

## Remembering the last viewed image

Pass a stable `albumId` (for example the backend album id) and the viewer
remembers the settled page for that album:

```jsx
<ImageView
  images={images}
  imageIndex={0}
  albumId="album-123"
  visible={visible}
  onRequestClose={() => setVisible(false)}
/>
```

The position layer is built to survive the failure modes of a real album page:

- **Re-entry** — the last page is restored when the same album is opened again.
  The in-memory coordinator is synchronous, so the correct page is used on the
  first frame; a persisted record from a cold start is applied immediately
  after the async read.
- **Multiple pages / instances** — every `ImageView` with the same `albumId`
  shares one runtime `PositionStore` and subscribes to updates. Flipping in
  one page scrolls the other instances too; closing one instance never clears
  the shared position, so the remaining viewers keep their place.
- **Shorter backend indexes** — a stored position is first relocated by the
  image's stable key (`keyExtractor` / image `uri`). If the item is gone, the
  numeric index is used while still in range; otherwise it is clamped to the
  nearest valid page. The list never receives an out-of-range
  `initialScrollIndex`, and a late correction scrolls the list, so a shortened
  gallery can never leave a blank screen.
- **Blocked / cleared storage** — all storage reads and writes are guarded.
  The in-memory record is authoritative for the running session, writes are
  coalesced to the latest position and retried with exponential backoff after
  a rejection (a failed first write never disables later remembers). Corrupt
  payloads and cleared storage are treated as misses and repaired.

An explicit thumbnail tap can seed the exact page before opening, so a direct
selection is never overridden by the remembered position:

```jsx
import ImageView, { rememberAlbumPosition } from "react-native-image-viewing";

const openAt = (albumId, index, image) => {
  rememberAlbumPosition(albumId, { index, itemKey: image.uri });
  setImageIndex(index);
  setAlbumId(albumId);
  setVisible(true);
};
```

On React Native versions without core `AsyncStorage`, inject any storage
implementing `getItem` / `setItem` (for example
[`@react-native-async-storage/async-storage`](https://github.com/react-native-async-storage/async-storage)
or MMKV):

```jsx
import AsyncStorage from "@react-native-async-storage/async-storage";

const positionStorage = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
};

<ImageView albumId="album-123" positionStorage={positionStorage} {/* ... */} />;
```

The framework-agnostic core (`PositionStore`, `resolvePosition`,
`MemoryStorage`, ...) is exported from the package root and covered by a
zero-dependency Node suite:

```bash
yarn test:memory
```

## Contributing

To start contributing clone this repo and then run inside `react-native-image-viewing` folder:

```bash
yarn
```

Then go inside `example` folder and run:

```bash
yarn & yarn start
```

This will start packager for expo so you can change `/src/ImageViewing` and see changes in expo example app.

## License

[MIT](LICENSE)
