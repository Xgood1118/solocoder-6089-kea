import { ActionDefinitions, KeaAction, KeaReduxAction, Logic, LogicBuilder, PayloadCreatorDefinition } from '../types'
import { getContext, getPluginContext } from '../kea/context'
import { runLogicMiddlewares } from '../kea/plugins'
import type { ListenersPluginContext } from './listeners'
import { isBreakpoint } from './listeners'

let asyncCounter = 0
const nextDispatchId = () => String(++asyncCounter)

/** Logic builder: actions({ actionWithParams: (id) => ({ id }), actionNoParams: true }) */
export function actions<L extends Logic = Logic>(
  input: ActionDefinitions<L> | ((logic: L) => ActionDefinitions<L>),
): LogicBuilder<L> {
  return (logic) => {
    let actions = typeof input === 'function' ? input(logic) : input
    actions = runLogicMiddlewares('beforeActions', actions as any, logic as any) as any
    for (const [key, payloadCreator] of Object.entries(actions)) {
      const actionCreator: KeaAction =
        typeof payloadCreator === 'function' && '_isKeaAction' in payloadCreator
          ? (payloadCreator as KeaAction)
          : createActionCreator(createActionType(key, logic.pathString), payloadCreator ?? true)
      const type = actionCreator.toString()

      const {
        options: { disableAsyncActions },
      } = getContext()

      logic.actionCreators[key] = actionCreator
      logic.actions[key] = (...inp: any[]) => {
        const builtAction = actionCreator(...inp)
        getContext().store.dispatch(
          disableAsyncActions ? builtAction : { ...builtAction, dispatchId: nextDispatchId() },
        )
      }
      logic.actions[key].toString = () => type
      if (!disableAsyncActions) {
        logic.asyncActions[key] = async (...inp: any[]) => {
          const builtAction = actionCreator(...inp)
          let dispatchId = nextDispatchId()
          getContext().store.dispatch({ ...builtAction, dispatchId })
          const { pendingDispatches } = getPluginContext<ListenersPluginContext>('listeners')
          while (true) {
            const promises = pendingDispatches.get(dispatchId)
            if (!promises) {
              return
            }
            try {
              const responses = await Promise.all(promises)
              return responses[0]
            } catch (e: any) {
              if (isBreakpoint(e)) {
                if ('__keaDispatchId' in e) {
                  dispatchId = e.__keaDispatchId
                  // loop again
                }
              } else {
                throw e
              }
            }
          }
        }
        logic.asyncActions[key].toString = () => type
      }
      logic.actionKeys[type] = key
      logic.actionTypes[key] = type
    }
    const afterActionsResult = runLogicMiddlewares('afterActions', logic.actions, logic as any)
    Object.assign(logic.actions, afterActionsResult)
  }
}

export function createActionCreator(type: string, payloadCreator: PayloadCreatorDefinition): KeaAction {
  const action = <KeaAction>(...payloadArgs: any[]): KeaReduxAction => ({
    type: type,
    payload: typeof payloadCreator === 'function' ? payloadCreator(...payloadArgs) : { value: true },
  })
  action.toString = () => type
  action._isKeaAction = true

  return action
}

export function createActionType(key: string, pathString: string): string {
  const toSpaces = (key: string) => key.replace(/(?:^|\.?)([A-Z])/g, (x, y) => ' ' + y.toLowerCase()).replace(/^ /, '')
  return `${toSpaces(key)} (${pathString})`
}
