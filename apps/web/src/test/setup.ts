import "@testing-library/jest-dom/vitest"
import { cleanup } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, beforeEach } from "vitest"
import { createMockServer } from "@/mocks/node"

export const mock = createMockServer()

beforeAll(() => mock.server.listen({ onUnhandledFrame: "error" }))
beforeEach(() => mock.reset("u_owner"))
afterEach(() => {
  cleanup()
  localStorage.clear()
})
afterAll(() => mock.server.close())

// jsdom no trae estas APIs que usan Base UI y los gráficos.
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList
}
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}
