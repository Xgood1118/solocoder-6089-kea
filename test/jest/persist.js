/**
 * @jest-environment jsdom
 */
import { resetContext, kea } from '../../src'

describe('persist plugin', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  test('persist: true on reducer - roundtrip through resetContext', () => {
    // Step 1: First context, mount logic, dispatch action
    resetContext({
      persist: true,
    })

    const logic1 = kea({
      path: ['test', 'counter1'],
      actions: {
        set: (n) => ({ n }),
      },
      reducers: {
        count: [
          0,
          { persist: true },
          {
            set: (_, { n }) => n,
          },
        ],
      },
    })

    const unmount1 = logic1.mount()
    expect(logic1.values.count).toBe(0)

    // Dispatch action to change count
    logic1.actions.set(123)
    expect(logic1.values.count).toBe(123)

    // Verify it's in localStorage
    expect(localStorage.getItem('kea:test.counter1.count')).toBe('123')

    unmount1()

    // Step 2: Reset context (simulating page reload)
    resetContext({
      persist: true,
    })

    const logic2 = kea({
      path: ['test', 'counter1'],
      actions: {
        set: (n) => ({ n }),
      },
      reducers: {
        count: [
          0,
          { persist: true },
          {
            set: (_, { n }) => n,
          },
        ],
      },
    })

    const unmount2 = logic2.mount()

    // This is the critical assertion - value should be restored
    expect(logic2.values.count).toBe(123)

    unmount2()
  })

  test('paths option - roundtrip through resetContext', () => {
    // Step 1
    resetContext({
      persist: {
        paths: ['test.persisted'],
      },
    })

    const logic1 = kea({
      path: ['test', 'persisted'],
      actions: {
        set: (n) => ({ n }),
      },
      reducers: {
        value: [
          0,
          {
            set: (_, { n }) => n,
          },
        ],
      },
    })

    const unmount1 = logic1.mount()
    logic1.actions.set(999)
    expect(logic1.values.value).toBe(999)
    expect(localStorage.getItem('kea:test.persisted.value')).toBe('999')
    unmount1()

    // Step 2
    resetContext({
      persist: {
        paths: ['test.persisted'],
      },
    })

    const logic2 = kea({
      path: ['test', 'persisted'],
      actions: {
        set: (n) => ({ n }),
      },
      reducers: {
        value: [
          0,
          {
            set: (_, { n }) => n,
          },
        ],
      },
    })

    const unmount2 = logic2.mount()
    expect(logic2.values.value).toBe(999)
    unmount2()
  })

  test('paths and persist:true are union, not exclusive', () => {
    resetContext({
      persist: {
        paths: ['test.viaPaths'],
      },
    })

    const logic = kea({
      path: ['test'],
      actions: {
        setA: (n) => ({ n }),
        setB: (n) => ({ n }),
      },
      reducers: {
        viaPaths: [
          0,
          {
            setA: (_, { n }) => n,
          },
        ],
        viaFlag: [
          0,
          { persist: true },
          {
            setB: (_, { n }) => n,
          },
        ],
        noPersist: [
          0,
          {
            setA: () => 42,
          },
        ],
      },
    })

    const unmount = logic.mount()
    logic.actions.setA(10)
    logic.actions.setB(20)

    expect(logic.values.viaPaths).toBe(10)
    expect(logic.values.viaFlag).toBe(20)
    expect(logic.values.noPersist).toBe(42)

    // Both viaPaths (in paths) and viaFlag (persist:true) should be persisted
    expect(localStorage.getItem('kea:test.viaPaths')).toBe('10')
    expect(localStorage.getItem('kea:test.viaFlag')).toBe('20')
    // noPersist should NOT be persisted
    expect(localStorage.getItem('kea:test.noPersist')).toBeNull()

    unmount()
  })

  test('custom keyPrefix and serialize/deserialize', () => {
    const customPrefix = 'myApp-v1'

    resetContext({
      persist: {
        keyPrefix: customPrefix,
        serialize: (v) => JSON.stringify({ wrapped: v }),
        deserialize: (s) => JSON.parse(s).wrapped,
      },
    })

    const logic1 = kea({
      path: ['app', 'data'],
      actions: {
        set: (v) => ({ v }),
      },
      reducers: {
        token: [
          null,
          { persist: true },
          {
            set: (_, { v }) => v,
          },
        ],
      },
    })

    const unmount1 = logic1.mount()
    logic1.actions.set('abc123')
    expect(localStorage.getItem(`${customPrefix}:app.data.token`)).toBe(
      JSON.stringify({ wrapped: 'abc123' }),
    )
    unmount1()

    // Reload
    resetContext({
      persist: {
        keyPrefix: customPrefix,
        serialize: (v) => JSON.stringify({ wrapped: v }),
        deserialize: (s) => JSON.parse(s).wrapped,
      },
    })

    const logic2 = kea({
      path: ['app', 'data'],
      actions: {
        set: (v) => ({ v }),
      },
      reducers: {
        token: [
          null,
          { persist: true },
          {
            set: (_, { v }) => v,
          },
        ],
      },
    })

    const unmount2 = logic2.mount()
    expect(logic2.values.token).toBe('abc123')
    unmount2()
  })
})
