// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PhotoGallery, postPhotos } from './photo-gallery';

type LayoutCallback = (event: { nativeEvent: { layout: { width: number } } }) => void;
let onLayout: LayoutCallback | undefined;

vi.mock('react-native', () => ({
  Image: ({ accessibilityLabel }: { accessibilityLabel: string }) =>
    createElement('img', { alt: accessibilityLabel }),
  Pressable: ({
    accessibilityLabel,
    children,
  }: {
    accessibilityLabel: string;
    children: ReactNode;
  }) => createElement('button', { 'aria-label': accessibilityLabel }, children),
  ScrollView: ({ children }: { children: ReactNode }) => createElement('div', null, children),
  View: (props: {
    children: ReactNode;
    onLayout?: LayoutCallback;
    style?: { borderWidth?: number }[];
  }) => {
    if (props.onLayout) onLayout = props.onLayout;
    const borderWidth = Array.isArray(props.style) ? props.style[0]?.borderWidth : undefined;
    return createElement('div', { style: { borderWidth } }, props.children);
  },
  StyleSheet: { hairlineWidth: 0.5 },
}));

vi.mock('@/hooks/useImageSource', () => ({
  useImageSource: (url: string) => ({ source: { uri: url } }),
}));
vi.mock('@/ui', () => ({
  gradient: () => ({}),
  LitEdge: () => null,
  makeStyles: (styles: (theme: object) => object) => () =>
    styles({
      stage: { tile: '', shade: '' },
      text: { secondary: '' },
    }),
  useReducedMotion: () => false,
  useTheme: () => ({ stage: { shade: '' } }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  onLayout = undefined;
});

describe('postPhotos', () => {
  it('falls back to the legacy image URL when images is absent', () => {
    const legacy = { imageUrl: 'https://storage.test/legacy.jpg' };
    expect(postPhotos(legacy)).toEqual([{ url: legacy.imageUrl }]);
  });

  it('keeps the API’s image order', () => {
    const images = [{ url: 'https://storage.test/b.jpg' }, { url: 'https://storage.test/a.jpg' }];
    expect(postPhotos({ images, imageUrl: 'https://storage.test/legacy.jpg' })).toEqual(images);
  });
});

it('renders both pages and both dots without duplicate React keys when URLs match', () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const photo = { url: 'https://storage.test/shared.jpg' };
  render(createElement(PhotoGallery, { photos: [photo, photo] }));
  act(() => onLayout?.({ nativeEvent: { layout: { width: 320 } } }));

  expect(screen.getAllByRole('img')).toHaveLength(2);
  expect(screen.getAllByRole('button')).toHaveLength(2);
  expect(errors.mock.calls.filter(([message]) => String(message).includes('same key'))).toEqual([]);
});

it('uses the platform hairline width for the dots', () => {
  const photos = [{ url: 'https://storage.test/a.jpg' }, { url: 'https://storage.test/b.jpg' }];
  render(createElement(PhotoGallery, { photos }));

  const dot = screen.getByRole('button', { name: 'Show photo 1 of 2' }).firstElementChild;
  expect(dot).toHaveProperty('style.borderWidth', `${StyleSheet.hairlineWidth}px`);
});
