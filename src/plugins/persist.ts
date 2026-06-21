import { BuiltLogic, KeaPlugin, PersistOptions } from '../types'
import { getPluginContext, setPluginContext } from '../kea/context'

export interface PersistPluginContext {
  options: PersistOptions
  persistPaths: Set<string>
  pathToLogic: Map<string, BuiltLogic>
}

const defaultOptions: PersistOptions = {
  keyPrefix: 'kea',
  serialize: JSON.stringify,
  deserialize: JSON.parse,
}

export function persistPlugin(userOptions: PersistOptions = {}): KeaPlugin {
  const options = { ...defaultOptions, ...userOptions }

  return {
    name: 'persist',

    events: {
      afterPlugin(): void {
        setPluginContext<PersistPluginContext>('persist', {
          options,
          persistPaths: new Set<string>(),
          pathToLogic: new Map<string, BuiltLogic>(),
        })
      },

      afterBuild(logic: BuiltLogic): void {
        const { persistPaths, pathToLogic } = getPluginContext<PersistPluginContext>('persist')
        const { options } = getPluginContext<PersistPluginContext>('persist')

        pathToLogic.set(logic.pathString, logic)

        for (const key of Object.keys(logic.reducers)) {
          const fullPath = `${logic.pathString}.${key}`
          const reducerOptions = logic.reducerOptions?.[key]

          let shouldPersist = false

          if (options.paths && options.paths.length > 0) {
            shouldPersist = options.paths.some((p) => fullPath.startsWith(p) || p === fullPath)
          } else if (reducerOptions?.persist === true) {
            shouldPersist = true
          }

          if (shouldPersist) {
            persistPaths.add(fullPath)
          }
        }
      },

      beforeReduxStore(storeOptions): void {
        const { options, persistPaths } = getPluginContext<PersistPluginContext>('persist')

        let preloadedState = storeOptions.preloadedState || {}

        if (typeof window !== 'undefined' && window.localStorage) {
          const prefix = options.keyPrefix || 'kea'
          const deserialize = options.deserialize || JSON.parse

          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i)
            if (key && key.startsWith(`${prefix}:`)) {
              const pathStr = key.slice(prefix.length + 1)
              try {
                const value = deserialize(localStorage.getItem(key) || '')
                const pathParts = pathStr.split('.')
                let statePart: any = preloadedState
                for (let j = 0; j < pathParts.length - 1; j++) {
                  if (!statePart[pathParts[j]]) {
                    statePart[pathParts[j]] = {}
                  }
                  statePart = statePart[pathParts[j]]
                }
                statePart[pathParts[pathParts.length - 1]] = value
              } catch (e) {
                console.error(`[KEA persist] Failed to deserialize ${key}`, e)
              }
            }
          }
        }

        storeOptions.preloadedState = preloadedState

        storeOptions.middleware.push((store) => (next) => (action) => {
          const result = next(action)
          const state = store.getState()
          const { options, persistPaths } = getPluginContext<PersistPluginContext>('persist')

          if (typeof window !== 'undefined' && window.localStorage) {
            const prefix = options.keyPrefix || 'kea'
            const serialize = options.serialize || JSON.stringify

            for (const fullPath of persistPaths) {
              const pathParts = fullPath.split('.')
              let value: any = state
              let found = true
              for (const part of pathParts) {
                if (value && typeof value === 'object' && part in value) {
                  value = value[part]
                } else {
                  found = false
                  break
                }
              }

              if (found) {
                try {
                  const key = `${prefix}:${fullPath}`
                  localStorage.setItem(key, serialize(value))
                } catch (e) {
                  console.error(`[KEA persist] Failed to serialize ${fullPath}`, e)
                }
              }
            }
          }

          return result
        })
      },
    },
  }
}

export default persistPlugin
