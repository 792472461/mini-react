/**
 * ReactFiberHooks.js - React Hooks 核心实现
 *
 * 本文件实现了 React Hooks 的核心机制，包括：
 * 1. Hook 链表管理（双缓冲机制）
 * 2. useState/useReducer - 状态管理
 * 3. useEffect - 副作用处理（带依赖比较和清理函数）
 * 4. useLayoutEffect - 同步副作用
 * 5. useRef - 引用保持
 * 6. useContext - Context 消费
 * 7. useCallback/useMemo - 性能优化
 *
 * 关键设计：
 * - workInProgressHook: 当前渲染中的 Hook 链表
 * - currentHook: 上一次渲染的 Hook 链表（用于复用）
 * - 环形队列：支持多次 setState 合并更新
 */

import { UpdateState } from './ReactFiberClassUpdateQueue';
import { markUpdateLaneFromFiberToRoot } from './ReactFiberConcurrentUpdates';
import { scheduleUpdateOnFiber } from './ReactWorkLoop';
import { Passive, LayoutEffect } from './ReactFiberFlags';

// ==================== 全局状态管理 ====================

// 当前正在渲染的 Fiber 节点
let currentlyRenderingFiber = null;

// 当前工作进展中的 Hook 链表指针（用于构建新链表）
let workInProgressHooks = null;

// 当前老 Hook 链表指针（用于从上次渲染复用）
let currentHook = null;

// 标记是否在渲染阶段触发了更新（用于处理渲染中的 setState）
let didScheduleRenderPhaseUpdate = false;

// ==================== Hook 类型定义 ====================

const UpdateHook = 0;
const UseStateHook = 1;
const UseEffectHook = 2;
const UseRefHook = 3;
const UseContextHook = 4;
const UseLayoutEffectHook = 5;
const UseCallbackHook = 6;
const UseMemoHook = 7;

// ==================== Hook 数据结构 ====================

/**
 * 创建一个新的 Hook 对象
 *
 * Hook 结构说明：
 * - memoizedState: 当前记忆的状态值
 *   - useState: 存储状态值
 *   - useEffect: 存储 [destroy, deps] 数组
 *   - useRef: 存储 ref 对象 { current }
 *   - useMemo/useCallback: 存储 [value, deps] 数组
 * - baseState: 基础状态（用于计算更新）
 * - baseQueue: 基础更新队列（未处理的更新）
 * - queue: 更新队列（环形链表结构）
 * - next: 指向下一个 Hook（形成链表）
 */
function createHook() {
  return {
    memoizedState: null, // 当前记忆的状态
    baseState: null, // 基础状态
    baseQueue: null, // 基础更新队列
    queue: null, // 更新队列
    next: null // 指向下一个 hook
  };
}

/**
 * 创建一个更新对象
 * @param {*} action - 更新动作（可以是值或函数）
 * @returns {Object} 更新对象
 */
function createUpdate(action) {
  const update = {
    tag: UpdateState, // 更新类型
    payload: action, // 更新内容
    next: null, // 指向下一个更新（环形链表）
    lane: null // 优先级（简化版暂不使用）
  };
  return update;
}

// ==================== 更新队列管理 ====================

/**
 * 将更新添加到队列中
 *
 * 队列采用环形链表结构：
 * - pending 指向最后一个更新的 next
 * - pending.next 指向第一个更新
 *
 * 例如：A -> B -> C -> (回到 A)
 * pending 指向 C，C.next 指向 A
 *
 * @param {Fiber} fiber - 当前 Fiber 节点
 * @param {Queue} queue - 更新队列
 * @param {Update} update - 更新对象
 */
function enqueueUpdate(fiber, queue, update) {
  const pending = queue.pending;

  if (pending === null) {
    // 队列为空，创建自环
    update.next = update;
  } else {
    // 插入到环的末尾
    update.next = pending.next; // 新更新指向第一个更新
    pending.next = update; // 原最后一个更新指向新更新
  }

  // 更新 pending 指针指向新的最后一个更新
  queue.pending = update;

  // 如果在渲染过程中触发了更新
  if (currentlyRenderingFiber !== null) {
    // 标记需要在当前渲染阶段处理
    didScheduleRenderPhaseUpdate = true;
  } else {
    // 否则调度一次新的渲染
    scheduleUpdateOnFiber(fiber);
  }
}

// ==================== Hook 链表遍历 ====================

/**
 * 获取当前的 Hook（从老链表）
 */
function getCurrentHook() {
  return currentHook;
}

/**
 * 创建或复用一个 WorkInProgress Hook
 *
 * 这是 Hooks 能够跨渲染保持状态的核心：
 * 1. 初次渲染：创建新的 Hook 链表
 * 2. 更新渲染：根据顺序复用老 Hook 的数据结构
 *
 * 注意：Hook 调用顺序必须一致，否则会出错
 */
function createWorkInProgressHook() {
  let newHook;

  if (workInProgressHooks === null) {
    // ========== 初次渲染 ==========
    // 创建第一个 Hook
    newHook = createHook();
    workInProgressHooks = newHook;

    // 将 Hook 链表挂载到 Fiber 上
    currentlyRenderingFiber.memoizedState = workInProgressHooks;
  } else {
    // ========== 更新渲染 ==========
    if (currentHook === null) {
      // 没有对应的老 Hook（理论上不应该发生，除非 Hook 调用顺序变了）
      newHook = createHook();
      workInProgressHooks.next = newHook;
      workInProgressHooks = newHook;
    } else {
      // ========== 复用老 Hook ==========
      // 移动到老链表的下一个 Hook
      currentHook = currentHook.next;

      // 创建新的 Hook，但复用老 Hook 的队列和状态
      newHook = createHook();
      newHook.baseState = currentHook.baseState;
      newHook.queue = currentHook.queue;
      newHook.baseQueue = currentHook.baseQueue;

      // 链接到新链表
      workInProgressHooks.next = newHook;
      workInProgressHooks = newHook;
    }
  }

  return workInProgressHooks;
}

// ==================== useState / useReducer ====================

/**
 * useState Hook - 状态管理
 *
 * 使用示例：
 * const [count, setCount] = useState(0);
 * setCount(count + 1);
 * setCount(prev => prev + 1); // 支持函数式更新
 *
 * @param {*} initialState - 初始状态值
 * @returns {[state, dispatch]} 状态值和更新函数
 */
function useState(initialState) {
  // useState 内部调用 useReducer，使用简单的 reducer
  return useReducer((state, action) => {
    if (typeof action === 'function') {
      // 支持函数式更新：setState(prev => prev + 1)
      return action(state);
    }
    // 直接返回值：setState(42)
    return action;
  }, initialState);
}

/**
 * useReducer Hook - 复杂状态管理
 *
 * 使用示例：
 * const [state, dispatch] = useReducer(reducer, initialState);
 *
 * @param {Function} reducer - reducer 函数 (state, action) => newState
 * @param {*} initialArg - 初始参数
 * @param {Function} init - 可选的初始化函数
 * @returns {[state, dispatch]} 状态值和 dispatch 函数
 */
function useReducer(reducer, initialArg, init) {
  // 获取或创建当前 Hook
  const hook = createWorkInProgressHook();

  let newState;

  // ========== 处理更新队列 ==========
  if (hook.queue !== null) {
    // 存在队列，说明之前已经渲染过，需要处理更新
    const queue = hook.queue;
    const pending = queue.pending;

    if (pending !== null) {
      // 有等待处理的更新
      // 获取第一个更新（环形链表的头）
      const first = pending.next;
      let update = first;

      // 从 baseState 开始，依次应用所有更新
      newState = hook.baseState;

      do {
        const action = update.payload;
        // 通过 reducer 计算新状态
        newState = reducer(newState, action);
        update = update.next;
      } while (update !== first && update !== null);

      // 处理完所有更新，清空队列
      queue.pending = null;
      // 更新 baseState 为最新状态
      hook.baseState = newState;
      hook.memoizedState = newState;
    } else {
      // 队列为空，直接使用 memoizedState
      newState = hook.memoizedState;
    }
  } else {
    // ========== 初次渲染 ==========
    // 使用初始值（如果有初始化函数则调用）
    newState =
      init !== undefined
        ? init(initialArg)
        : hook.memoizedState !== null
        ? hook.memoizedState
        : initialArg;

    hook.baseState = newState;
    hook.memoizedState = newState;

    // 创建更新队列
    hook.queue = {
      pending: null, // 环形链表指针
      dispatch: null // dispatch 函数（稍后赋值）
    };
  }

  // ========== 创建 dispatch 函数 ==========
  const dispatch = (action) => {
    const fiber = currentlyRenderingFiber;
    const update = createUpdate(action);
    enqueueUpdate(fiber, hook.queue, update);
  };

  // 将 dispatch 挂载到队列上
  hook.queue.dispatch = dispatch;

  return [hook.memoizedState, dispatch];
}

// ==================== useEffect ====================

/**
 * useEffect Hook - 异步副作用
 *
 * 特点：
 * 1. 在 DOM 更新后异步执行（不阻塞渲染）
 * 2. 支持依赖数组，仅在依赖变化时执行
 * 3. 可返回清理函数，在下次 effect 前或组件卸载时执行
 *
 * 使用示例：
 * useEffect(() => {
 *   document.title = count;
 *   return () => { console.log('cleanup'); }; // 可选清理
 * }, [count]);
 *
 * @param {Function} create - 创建副作用的函数
 * @param {Array} deps - 依赖数组（可选）
 */
function useEffect(create, deps) {
  const hook = createWorkInProgressHook();

  // ========== 依赖比较 ==========
  let shouldRunEffect = false;

  if (deps !== undefined && deps !== null) {
    // 有依赖数组，需要比较
    if (hook.memoizedState !== null) {
      // 不是初次渲染，获取上次的依赖
      const prevDeps = hook.memoizedState[1];

      if (prevDeps !== null) {
        // 逐个比较依赖项
        let depsAreEqual = true;
        for (let i = 0; i < Math.min(deps.length, prevDeps.length); i++) {
          if (!Object.is(deps[i], prevDeps[i])) {
            depsAreEqual = false;
            break;
          }
        }
        // 长度也要相同
        if (deps.length !== prevDeps.length) {
          depsAreEqual = false;
        }

        shouldRunEffect = !depsAreEqual;
      } else {
        shouldRunEffect = true;
      }
    } else {
      // 初次渲染，必须执行
      shouldRunEffect = true;
    }
  } else {
    // 没有依赖数组，每次都执行
    shouldRunEffect = true;
  }

  // ========== 执行 Effect ==========
  if (shouldRunEffect) {
    // 执行清理函数（如果存在）
    if (hook.memoizedState !== null) {
      const prevDestroy = hook.memoizedState[0];
      if (typeof prevDestroy === 'function') {
        // TODO: 存储清理函数，在 commit 阶段统一执行
        // 简化版：立即执行清理（实际 React 会延迟到下次 effect 前）
        prevDestroy();
      }
    }

    // 执行 effect 函数，获取清理函数
    const destroy = create();

    // 保存 [清理函数，依赖数组]
    hook.memoizedState = [destroy, deps];

    // 标记 Passive 副作用，在 commit 阶段执行
    // 注意：这里简化处理，实际应该在 completeWork 时标记
    currentlyRenderingFiber.flags |= Passive;
  } else {
    // 依赖没变，复用之前的状态
    // hook.memoizedState 保持不变
  }
}

// ==================== useRef ====================

/**
 * useRef Hook - 引用保持
 *
 * 特点：
 * 1. 返回一个可变的 ref 对象 { current: value }
 * 2. ref.current 的变化不会触发重新渲染
 * 3. 在组件的整个生命周期内保持同一个引用
 *
 * 使用示例：
 * const inputRef = useRef(null);
 * <input ref={inputRef} />;
 * inputRef.current.focus();
 *
 * @param {*} initialValue - 初始值
 * @returns {{ current: any }} ref 对象
 */
function useRef(initialValue) {
  const hook = createWorkInProgressHook();

  if (hook.memoizedState === null) {
    // ========== 初次渲染 ==========
    // 创建 ref 对象，保存在 memoizedState 中
    const ref = { current: initialValue };
    hook.memoizedState = ref;
    return ref;
  } else {
    // ========== 更新渲染 ==========
    // 直接返回之前保存的 ref 对象（保持不变）
    return hook.memoizedState;
  }
}

// ==================== useContext ====================

/**
 * useContext Hook - Context 消费
 *
 * 注意：简化版实现，需要 Context 系统完整支持
 *
 * 使用示例：
 * const theme = useContext(ThemeContext);
 *
 * @param {Object} Context - Context 对象
 * @returns {*} Context 的当前值
 */
function useContext(Context) {
  const hook = createWorkInProgressHook();

  if (hook.memoizedState === null) {
    // 初次渲染，读取 Context 的当前值
    hook.memoizedState = Context._currentValue;
  }

  // TODO: 完整实现需要：
  // 1. 订阅 Context 变化
  // 2. 当 Context.Provider 的值变化时触发重新渲染
  // 3. 处理多个 Context 的情况

  return hook.memoizedState;
}

// ==================== useCallback ====================

/**
 * useCallback Hook - 缓存回调函数
 *
 * 特点：
 * 1. 仅在依赖变化时返回新的函数引用
 * 2. 用于优化子组件的重复渲染（配合 React.memo）
 *
 * 使用示例：
 * const handleClick = useCallback(() => {
 *   console.log('clicked');
 * }, [dependency]);
 *
 * @param {Function} callback - 回调函数
 * @param {Array} deps - 依赖数组
 * @returns {Function} 缓存的回调函数
 */
function useCallback(callback, deps) {
  const hook = createWorkInProgressHook();

  // ========== 依赖比较 ==========
  let depsAreEqual = false;

  if (deps !== undefined && deps !== null) {
    if (hook.memoizedState !== null) {
      // 不是初次渲染，获取上次的依赖
      const prevDeps = hook.memoizedState[1];

      if (prevDeps !== null) {
        // 逐个比较依赖项
        depsAreEqual = true;
        for (let i = 0; i < Math.min(deps.length, prevDeps.length); i++) {
          if (!Object.is(deps[i], prevDeps[i])) {
            depsAreEqual = false;
            break;
          }
        }
        // 长度也要相同
        if (deps.length !== prevDeps.length) {
          depsAreEqual = false;
        }
      }
    }
  }

  // ========== 返回结果 ==========
  if (!depsAreEqual) {
    // 依赖变化或初次渲染，保存新函数
    hook.memoizedState = [callback, deps];
    return callback;
  } else {
    // 依赖没变，返回缓存的函数
    return hook.memoizedState[0];
  }
}

// ==================== useMemo ====================

/**
 * useMemo Hook - 缓存计算结果
 *
 * 特点：
 * 1. 仅在依赖变化时重新执行计算函数
 * 2. 用于优化昂贵的计算
 *
 * 使用示例：
 * const expensiveValue = useMemo(() => {
 *   return computeExpensiveValue(a, b);
 * }, [a, b]);
 *
 * @param {Function} nextCreate - 计算函数
 * @param {Array} deps - 依赖数组
 * @returns {*} 缓存的计算结果
 */
function useMemo(nextCreate, deps) {
  const hook = createWorkInProgressHook();

  // ========== 依赖比较 ==========
  let depsAreEqual = false;

  if (deps !== undefined && deps !== null) {
    if (hook.memoizedState !== null) {
      // 不是初次渲染，获取上次的依赖
      const prevDeps = hook.memoizedState[1];

      if (prevDeps !== null) {
        // 逐个比较依赖项
        depsAreEqual = true;
        for (let i = 0; i < Math.min(deps.length, prevDeps.length); i++) {
          if (!Object.is(deps[i], prevDeps[i])) {
            depsAreEqual = false;
            break;
          }
        }
        // 长度也要相同
        if (deps.length !== prevDeps.length) {
          depsAreEqual = false;
        }
      }
    }
  }

  // ========== 计算并返回结果 ==========
  if (!depsAreEqual) {
    // 依赖变化或初次渲染，执行计算函数
    const nextValue = nextCreate();
    // 保存 [计算结果，依赖数组]
    hook.memoizedState = [nextValue, deps];
    return nextValue;
  } else {
    // 依赖没变，返回缓存的结果
    return hook.memoizedState[0];
  }
}

// ==================== useLayoutEffect ====================

/**
 * useLayoutEffect Hook - 同步副作用
 *
 * 特点：
 * 1. 在 DOM 更新后同步执行（阻塞渲染）
 * 2. 适用于需要读取 DOM 布局的场景
 * 3. 执行时机比 useEffect 早
 *
 * 使用示例：
 * useLayoutEffect(() => {
 *   const rect = element.getBoundingClientRect();
 *   console.log('layout:', rect);
 * }, [element]);
 *
 * @param {Function} create - 创建副作用的函数
 * @param {Array} deps - 依赖数组（可选）
 */
function useLayoutEffect(create, deps) {
  const hook = createWorkInProgressHook();

  // ========== 依赖比较（与 useEffect 相同）==========
  let shouldRunEffect = false;

  if (deps !== undefined && deps !== null) {
    if (hook.memoizedState !== null) {
      const prevDeps = hook.memoizedState[1];
      if (prevDeps !== null) {
        let depsAreEqual = true;
        for (let i = 0; i < Math.min(deps.length, prevDeps.length); i++) {
          if (!Object.is(deps[i], prevDeps[i])) {
            depsAreEqual = false;
            break;
          }
        }
        if (deps.length !== prevDeps.length) {
          depsAreEqual = false;
        }
        shouldRunEffect = !depsAreEqual;
      } else {
        shouldRunEffect = true;
      }
    } else {
      shouldRunEffect = true;
    }
  } else {
    shouldRunEffect = true;
  }

  // ========== 执行 Layout Effect ==========
  if (shouldRunEffect) {
    // 执行清理函数（如果存在）
    if (hook.memoizedState !== null) {
      const prevDestroy = hook.memoizedState[0];
      if (typeof prevDestroy === 'function') {
        prevDestroy();
      }
    }

    // 执行 effect 函数，获取清理函数
    const destroy = create();

    // 保存 [清理函数，依赖数组]
    hook.memoizedState = [destroy, deps];

    // 标记 LayoutEffect 副作用
    // 注意：需要在 ReactFiberFlags 中定义 LayoutEffect 标志
    currentlyRenderingFiber.flags |= LayoutEffect;
  }
}

// ==================== 生命周期管理 ====================

/**
 * 重置 Hooks 全局状态
 *
 * 在每次新的渲染开始前调用，确保：
 * 1. 清除上一次渲染的 Fiber 引用
 * 2. 重置 Hook 链表指针
 * 3. 清除渲染阶段更新标记
 */
function resetHooks() {
  currentlyRenderingFiber = null;
  workInProgressHooks = null;
  currentHook = null;
  didScheduleRenderPhaseUpdate = false;
}

/**
 * 准备 Hooks 用于渲染
 *
 * 这是双缓冲机制的关键：
 * 1. 如果有老 Fiber（更新场景），复制老 Hook 链表的结构
 * 2. 创建新的 workInProgress Hook 链表
 * 3. 复用老 Hook 的队列（queue）以保留更新
 *
 * @param {Fiber} current - 老的 Fiber 节点
 * @param {Fiber} workInProgress - 新的 Fiber 节点
 */
export function prepareToUseHooks(current, workInProgress) {
  // 重置全局状态
  resetHooks();

  // 设置当前正在渲染的 Fiber
  currentlyRenderingFiber = workInProgress;

  // ========== 处理更新场景 ==========
  if (current !== null && current.memoizedState !== null) {
    // 有老 Fiber，需要复用 Hook 链表

    // 指向老 Hook 链表的头部
    currentHook = current.memoizedState;

    // 创建新链表的第一个 Hook
    workInProgressHooks = createHook();
    workInProgress.memoizedState = workInProgressHooks;

    // ========== 复制老 Hook 的结构 ==========
    let currentHookCopy = currentHook;
    let workInProgressHookCopy = workInProgressHooks;

    while (currentHookCopy !== null) {
      // 复制关键属性（保持状态和队列）
      workInProgressHookCopy.baseState = currentHookCopy.baseState;
      workInProgressHookCopy.queue = currentHookCopy.queue;
      workInProgressHookCopy.baseQueue = currentHookCopy.baseQueue;

      // 移动到下一个 Hook
      if (currentHookCopy.next !== null) {
        currentHookCopy = currentHookCopy.next;
        workInProgressHookCopy.next = createHook();
        workInProgressHookCopy = workInProgressHookCopy.next;
      } else {
        currentHookCopy = null;
      }
    }

    // 重置指针到新链表头部，准备开始使用
    workInProgressHooks = workInProgress.memoizedState;
  }
}

/**
 * 完成 Hooks 渲染
 *
 * 清理全局状态，为下一次渲染做准备
 *
 * @param {Function} Component - 组件函数
 * @param {Object} props - 组件属性
 * @param {*} children - 渲染结果
 * @param {*} refOrContext - ref 或 context（未使用）
 * @returns {*} 渲染结果
 */
export function finishHooks(Component, props, children, refOrContext) {
  // 清空全局引用，防止内存泄漏
  currentlyRenderingFiber = null;
  workInProgressHooks = null;
  currentHook = null;

  return children;
}

/**
 * 渲染函数组件并处理 Hooks
 *
 * 这是函数组件渲染的入口函数，流程：
 * 1. prepareToUseHooks: 初始化 Hook 环境
 * 2. Component(props): 执行组件函数（期间会调用各种 Hooks）
 * 3. finishHooks: 清理 Hook 环境
 *
 * @param {Fiber} current - 老 Fiber
 * @param {Fiber} workInProgress - 新 Fiber
 * @param {Function} Component - 组件函数
 * @param {Object} props - 组件属性
 * @returns {*} 组件渲染结果（ReactElement 或 null）
 */
export function renderWithHooks(current, workInProgress, Component, props) {
  // 初始化 Hook 环境
  prepareToUseHooks(current, workInProgress);

  // 执行组件函数（用户代码）
  // 在此期间，useState、useEffect 等会被调用
  const children = Component(props);

  // 清理 Hook 环境
  return finishHooks(Component, props, children);
}

// ==================== 导出公共 API ====================

export {
  useState, // 状态管理
  useEffect, // 异步副作用
  useLayoutEffect, // 同步副作用
  useRef, // 引用保持
  useContext, // Context 消费
  useCallback, // 缓存回调
  useMemo, // 缓存计算
  useReducer // 复杂状态管理
};
