import { BuiltLogic, KeaPlugin, PersistOptions } from '../types'
import { getContext, getPluginContext, setPluginContext } from '../kea/context'

export interface PersistPluginContext {
  options: PersistOptions
  persistPaths: Set<string>
  restoredDefaults: Record<string, any>
}

const defaultOptions: PersistOptions = {
  keyPrefix: 'kea',
  serialize: JSON.stringify,
  deserialize: JSON.parse,
}

function mergeDeep(target: Record<string, any>, source: Record<string, any>): Record<string, any> {
  const output = { ...target }
  for (const key of Object.keys(source)) {
    if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
      output[key] = mergeDeep(output[key] || {}, source[key])
    } else {
      output[key] = source[key]
    }
  }
  return output
}

function setNestedValue(obj: Record<string, any>, pathParts: string[], value: any): void {
  let current = obj
  for (let i = 0; i < pathParts.length - 1; i++) {
    if (!current[pathParts[i]] || typeof current[pathParts[i]] !== 'object') {
      current[pathParts[i]] = {}
    }
    current = current[pathParts[i]]
  }
  current[pathParts[pathParts.length - 1]] = value
}

export function persistPlugin(userOptions: PersistOptions = {}): KeaPlugin {
  const options = { ...defaultOptions, ...userOptions }
  const restoredDefaults: Record<string, any> = {}

  if (typeof window !== 'undefined' && window.localStorage) {
    const prefix = options.keyPrefix || 'kea'
    const deserialize = options.deserialize || JSON.parse

    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key && key.startsWith(`${prefix}:`)) {
        const pathStr = key.slice(prefix.length + 1)
        try {
          const value = deserialize(localStorage.getItem(key) || '')
          setNestedValue(restoredDefaults, pathStr.split('.'), value)
        } catch (e) {
          console.error(`[KEA persist] Failed to deserialize ${key}`, e)
        }
      }
    }
  }

  return {
    name: 'persist',

    events: {
      afterPlugin(): void {
        setPluginContext<PersistPluginContext>('persist', {
          options,
          persistPaths: new Set<string>(),
          restoredDefaults,
        })

        const ctx = getContext()
        if (ctx.reducerDefaults) {
          ctx.reducerDefaults = mergeDeep(ctx.reducerDefaults, restoredDefaults)
        } else {
          ctx.reducerDefaults = restoredDefaults
        }
      },

      afterBuild(logic: BuiltLogic): void {
        const { persistPaths } = getPluginContext<PersistPluginContext>('persist')
        const { options } = getPluginContext<PersistPluginContext>('persist')

        for (const key of Object.keys(logic.reducers)) {
          const fullPath = `${logic.pathString}.${key}`
          const reducerOptions = logic.reducerOptions?.[key]

          const pathMatch = options.paths && options.paths.length > 0
            ? options.paths.some((p) => fullPath.startsWith(p) || p === fullPath)
            : false

          const persistFlag = reducerOptions?.persist === true

          if (pathMatch || persistFlag) {
            persistPaths.add(fullPath)
          }
        }
      },

      beforeReduxStore(storeOptions): void {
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
