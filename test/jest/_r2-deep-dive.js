/**
 * @jest-environment jsdom
 *
 * R2 deep-dive: 验证 R1 后引入的中间件 + afterReducer/afterSelector 事件
 * + 边界场景(path 冲突/null reducer/复杂 paths)
 */
import { kea, resetContext, activatePlugin } from '../../src'

describe('R2 deep-dive: middleware + events', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  test('middleware beforeActions appends an action', () => {
    resetContext({
      logicMiddlewares: [
        {
          name: 'addAction',
          beforeActions: (actions) => ({
            ...actions,
            injected: () => ({ injected: true }),
          }),
        },
      ],
    })

    const logic = kea({
      path: () => ['mw', 'actions'],
      actions: {
        original: (x) => ({ x }),
      },
    })

    expect(typeof logic.actions.injected).toBe('function')
    expect(typeof logic.actions.original).toBe('function')
    const result = logic.actions.injected()
    expect(result.injected).toBe(true)
  })

  test('middleware afterReducers adds a new reducer', () => {
    resetContext({
      logicMiddlewares: [
        {
          name: 'addReducer',
          afterReducers: (reducers) => ({
            ...reducers,
            extra: () => 999,
          }),
        },
      ],
    })

    const logic = kea({
      path: () => ['mw', 'reducers'],
      reducers: {
        count: [0, { set: (_, { n }) => n }],
      },
    })

    expect(typeof logic.reducers.extra).toBe('function')
    expect(logic.reducers.extra(undefined, { type: '@@INIT' })).toBe(999)
  })

  test('middleware afterSelectors adds a new selector', () => {
    resetContext({
      logicMiddlewares: [
        {
          name: 'addSelector',
          afterSelectors: (selectors) => ({
            ...selectors,
            double: (selectors2) => (state, props) => selectors2.count(state, props) * 2,
          }),
        },
      ],
    })

    const logic = kea({
      path: () => ['mw', 'selectors'],
      reducers: {
        count: [5, {}],
      },
    })

    const unmount = logic.mount()
    expect(typeof logic.selectors.double).toBe('function')
    unmount()
  })

  test('afterReducer event fires with pathString + reducerKey + fn', () => {
    const events = []
    resetContext()

    activatePlugin({
      name: 'capture-afterReducer',
      events: {
        afterReducer(pathString, key, fn) {
          events.push({ pathString, key, type: typeof fn })
        },
      },
    })

    const logic = kea({
      path: () => ['ev', 'reducer'],
      reducers: {
        value: [0, { set: (_, { n }) => n }],
      },
    })

    expect(events).toEqual([
      { pathString: 'ev.reducer', key: 'value', type: 'function' },
    ])
  })

  test('afterSelector event fires with pathString + selectorKey + fn', () => {
    const events = []
    resetContext()

    activatePlugin({
      name: 'capture-afterSelector',
      events: {
        afterSelector(pathString, key, fn) {
          events.push({ pathString, key, type: typeof fn })
        },
      },
    })

    const logic = kea({
      path: () => ['ev', 'selector'],
      selectors: {
        doubled: [(s) => s.count * 2],
      },
    })

    expect(events.length).toBeGreaterThanOrEqual(1)
    expect(events[0].pathString).toBe('ev.selector')
    expect(events[0].key).toBe('doubled')
    expect(events[0].type).toBe('function')
  })

  test('persist: paths with wildcard prefix should NOT match unrelated paths', () => {
    resetContext({
      persist: { paths: ['keep'] },
    })

    const keepLogic = kea({
      path: () => ['keep'],
      actions: { setK: (n) => ({ n }) },
      reducers: { v: [0, { setK: (_, { n }) => n }] },
    })
    const otherLogic = kea({
      path: () => ['other'],
      actions: { setO: (n) => ({ n }) },
      reducers: { v: [0, { setO: (_, { n }) => n }] },
    })

    const u1 = keepLogic.mount()
    const u2 = otherLogic.mount()
    keepLogic.actions.setK(11)
    otherLogic.actions.setO(22)

    expect(localStorage.getItem('kea:keep.v')).toBe('11')
    expect(localStorage.getItem('kea:other.v')).toBeNull()
    u1()
    u2()
  })

  test('persist: persists custom non-string value (object) via default JSON', () => {
    resetContext({ persist: true })

    const logic = kea({
      path: () => ['obj', 'persist'],
      actions: { setObj: (o) => ({ o }) },
      reducers: {
        data: [null, { persist: true }, { setObj: (_, { o }) => o }],
      },
    })

    const u = logic.mount()
    logic.actions.setObj({ x: 1, y: [2, 3] })
    expect(localStorage.getItem('kea:obj.persist.data')).toBe(
      JSON.stringify({ x: 1, y: [2, 3] }),
    )

    resetContext({ persist: true })
    const logic2 = kea({
      path: () => ['obj', 'persist'],
      actions: { setObj: (o) => ({ o }) },
      reducers: {
        data: [null, { persist: true }, { setObj: (_, { o }) => o }],
      },
    })
    const u2 = logic2.mount()
    expect(logic2.values.data).toEqual({ x: 1, y: [2, 3] })
    u()
    u2()
  })

  test('persist: deep nested path is restored', () => {
    resetContext({ persist: true })

    const logic1 = kea({
      path: () => ['deep', 'nested', 'state'],
      actions: { set: (v) => ({ v }) },
      reducers: {
        v: ['default', { persist: true }, { set: (_, { v }) => v }],
      },
    })

    const u1 = logic1.mount()
    logic1.actions.set('restored-value')
    expect(localStorage.getItem('kea:deep.nested.state.v')).toBe(
      JSON.stringify('restored-value'),
    )
    u1()

    resetContext({ persist: true })
    const logic2 = kea({
      path: () => ['deep', 'nested', 'state'],
      actions: { set: (v) => ({ v }) },
      reducers: {
        v: ['default', { persist: true }, { set: (_, { v }) => v }],
      },
    })
    const u2 = logic2.mount()
    expect(logic2.values.v).toBe('restored-value')
    u2()
  })

  test('persist: garbage localStorage value does not crash', () => {
    localStorage.setItem('kea:bad.data', '{not-valid-json')
    resetContext({ persist: true })

    const logic = kea({
      path: () => ['bad'],
      actions: { set: (n) => ({ n }) },
      reducers: {
        data: ['fallback', { persist: true }, { set: (_, { n }) => n }],
      },
    })

    const u = logic.mount()
    expect(logic.values.data).toBe('fallback')
    u()
  })
})
