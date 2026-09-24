import '@testing-library/jest-dom/vitest'

// jsdom implements no geometry APIs, and CodeMirror 6 measures itself through
// Range.getClientRects/getBoundingClientRect on every update. Without stubs
// each measurement throws "getClientRects is not a function" as an unhandled
// error. Fake zero-size rects keep the editor measurable without a layout engine.
if (typeof Range !== 'undefined' && typeof Range.prototype.getClientRects !== 'function') {
  const fakeRect = () => ({
    bottom: 0,
    height: 0,
    left: 0,
    right: 0,
    top: 0,
    width: 0,
    x: 0,
    y: 0,
  })
  Object.defineProperties(Range.prototype, {
    getClientRects: {
      value: () => {
        const rects = [fakeRect()] as unknown as {
          item: (index: number) => unknown
          length: number
        } & ReturnType<typeof fakeRect>[]
        rects.length = 1
        rects.item = (index) => rects[index] ?? null
        return rects
      },
      writable: true,
    },
    getBoundingClientRect: {
      value: () => fakeRect(),
      writable: true,
    },
  })
}
