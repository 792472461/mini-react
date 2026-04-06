/**
 * ReactFiberCommitWork.js - Commit 阶段的副作用处理
 *
 * 本文件负责在 Commit 阶段执行 DOM 操作和副作用，包括：
 * 1. DOM 插入、更新、删除操作
 * 2. useEffect 回调执行
 * 3. useLayoutEffect 回调执行
 * 4. Ref 的绑定和解绑
 *
 * Commit 阶段特点：
 * - 同步执行，不可中断
 * - 会真正修改 DOM
 * - 触发用户定义的副作用（effects）
 */

import { insertBefore, appendChild } from 'react-dom-bindings';
import { getTag } from 'shared/console';
import {
  MutationMask,
  NoFlags,
  Placement,
  Update,
  Passive,
  LayoutEffect
} from './ReactFiberFlags';
import {
  FunctionComponent,
  HostComponent,
  HostPortal,
  HostRoot,
  HostText
} from './ReactWorkTags';

// ==================== Commit 突变效应 ====================

/**
 * 提交突变效应（Mutation Effects）
 *
 * 这是 Commit 阶段的第一步，负责所有 DOM 操作：
 * 1. 插入新节点（Placement）
 * 2. 更新现有节点（Update）
 * 3. 删除节点（ChildDeletion）
 *
 * @param {Fiber} finishedWork - 已完成渲染的 Fiber 树
 * @param {FiberRoot} root - Fiber 根节点
 */
export function commitMutationEffectsOnFiber(finishedWork, root) {
  switch (finishedWork.tag) {
    case FunctionComponent: {
      // 函数组件：递归处理子节点，然后执行副作用
      recursivelyTraverseMutationEffects(finishedWork, root);
      commitReconcileEffects(finishedWork, root);
      break;
    }
    case HostRoot: {
      // 根节点：递归处理子节点，然后执行副作用
      recursivelyTraverseMutationEffects(finishedWork, root);
      commitReconcileEffects(finishedWork, root);
      break;
    }
    case HostComponent: {
      // 原生 DOM 组件：递归处理子节点，然后执行副作用
      recursivelyTraverseMutationEffects(finishedWork, root);
      commitReconcileEffects(finishedWork, root);
      break;
    }
    case HostText: {
      // 文本节点：递归处理子节点，然后执行副作用
      recursivelyTraverseMutationEffects(finishedWork, root);
      commitReconcileEffects(finishedWork, root);
      break;
    }
    default:
      break;
  }
}

/**
 * 递归遍历子节点的突变效应
 *
 * 优化策略：
 * - 只有当子树包含 MutationMask 标记的副作用时才遍历
 * - 避免不必要的递归，提升性能
 *
 * @param {Fiber} finishedWork - 当前 Fiber
 * @param {FiberRoot} root - Fiber 根节点
 */
function recursivelyTraverseMutationEffects(finishedWork, root) {
  // 检查子树是否有需要处理的突变效应
  if (finishedWork.subTreeFlags & MutationMask) {
    let { child } = finishedWork;
    while (child !== null) {
      commitMutationEffectsOnFiber(child, root);
      child = child.sibling;
    }
  }
}

/**
 * 提交当前 Fiber 的协调效应
 *
 * 处理当前节点的副作用标记：
 * - Placement: 插入新节点
 * - Update: 更新现有节点
 * - ChildDeletion: 删除子节点
 *
 * @param {Fiber} finishedWork - 当前 Fiber
 * @param {FiberRoot} root - Fiber 根节点
 */
function commitReconcileEffects(finishedWork, root) {
  const { flags } = finishedWork;

  // ========== 插入操作 ==========
  if (flags & Placement) {
    commitPlacement(finishedWork);
    // 清除 Placement 标记
    finishedWork.flags &= ~Placement;
  }

  // ========== 更新操作 ==========
  if (flags & Update) {
    // TODO: 处理属性更新
    // 目前由 finalizeInitialChildren 处理初次渲染的属性设置
    finishedWork.flags &= ~Update;
  }
}

/**
 * 提交插入操作
 *
 * 找到父节点和参考节点（before），然后插入 DOM
 *
 * @param {Fiber} finishedWork - 需要插入的 Fiber
 */
function commitPlacement(finishedWork) {
  // 获取宿主父节点（Host Parent）
  const parentFiber = getHostParentFiber(finishedWork);

  switch (parentFiber.tag) {
    case HostRoot: {
      // 父节点是根节点
      const parent = parentFiber.stateNode.containerInfo;
      const before = getHostSibling(finishedWork);
      insertOrAppendPlacementNode(finishedWork, parent, before);
      break;
    }
    case HostComponent: {
      // 父节点是原生 DOM 节点
      const parent = parentFiber.stateNode;
      const before = getHostSibling(finishedWork);
      insertOrAppendPlacementNode(finishedWork, parent, before);
      break;
    }
  }
}

/**
 * 向上查找最近的宿主父节点
 *
 * 宿主父节点定义：
 * - HostComponent: 原生 DOM 组件（如 div, span）
 * - HostRoot: 根容器
 *
 * @param {Fiber} fiber - 起始 Fiber
 * @returns {Fiber|null} 最近的宿主父节点
 */
function getHostParentFiber(fiber) {
  let parent = fiber.return;
  while (parent !== null) {
    if (isHostParent(parent)) {
      return parent;
    }
    parent = parent.return;
  }
  return null;
}

/**
 * 判断是否为宿主父节点
 * @param {Fiber} fiber - Fiber 节点
 * @returns {boolean}
 */
function isHostParent(fiber) {
  return fiber.tag === HostComponent || fiber.tag === HostRoot;
}

/**
 * 获取宿主兄弟节点（用于确定插入位置）
 *
 * 寻找当前节点之前的第一个非放置（non-Placement）的原生节点
 *
 * @param {Fiber} finishedWork - 当前 Fiber
 * @returns {HTMLElement|null} 兄弟 DOM 节点
 */
function getHostSibling(finishedWork) {
  let node = finishedWork;

  siblings: while (true) {
    // 如果没有兄弟节点，向上找父节点
    while (node.sibling === null) {
      if (node.return === null || isHostParent(node.return)) {
        return null;
      }
      node = node.return;
    }

    // 移动到兄弟节点
    node.sibling.return = node.return;
    node = node.sibling;

    // 如果兄弟节点不是原生节点或文本节点，继续向下找
    while (node.tag !== HostComponent && node.tag !== HostText) {
      // 如果兄弟节点有 Placement 标记，跳过它
      if (node.flags & Placement) {
        continue siblings;
      }

      // 如果没有子节点，继续找下一个兄弟
      if (node.child === null || node.tag === HostPortal) {
        continue siblings;
      } else {
        // 否则进入子节点
        node.child.return = node;
        node = node.child;
      }
    }

    // 如果兄弟节点没有 Placement 标记，返回它的 DOM 节点
    if (!(node.flags & Placement)) {
      return node.stateNode;
    }
  }
}

/**
 * 插入或追加节点到父节点
 *
 * 如果有 before 节点，则插入到 before 之前
 * 否则追加到父节点末尾
 *
 * @param {Fiber} node - 要插入的 Fiber
 * @param {HTMLElement} parent - 父 DOM 节点
 * @param {HTMLElement|null} before - 参考节点
 */
function insertOrAppendPlacementNode(node, parent, before) {
  const { tag } = node;
  const isHost = tag === HostComponent || tag === HostText;

  if (isHost) {
    // 原生节点：直接操作 DOM
    if (before) {
      insertBefore(parent, node.stateNode, before);
    } else {
      appendChild(parent, node.stateNode);
    }
  } else {
    // 非原生节点（如函数组件）：递归处理子节点
    const { child } = node;
    if (child !== null) {
      insertOrAppendPlacementNode(child, parent, before);
      let sibling = child.sibling;
      while (sibling !== null) {
        insertOrAppendPlacementNode(sibling, parent, before);
        sibling = sibling.sibling;
      }
    }
  }
}

// ==================== Commit 布局效应 ====================

/**
 * 提交布局效应（Layout Effects）
 *
 * 在 DOM 更新后同步执行，适用于：
 * - 读取 DOM 布局信息（如 getBoundingClientRect）
 * - 需要同步执行的副作用
 *
 * @param {Fiber} finishedWork - 已完成的 Fiber 树
 */
export function commitLayoutEffects(finishedWork) {
  switch (finishedWork.tag) {
    case FunctionComponent: {
      // 函数组件：执行 useLayoutEffect
      recursivelyTraverseLayoutEffects(finishedWork);
      commitLayoutEffectOnFiber(finishedWork);
      break;
    }
    case HostComponent: {
      // 原生组件：处理 ref 等
      recursivelyTraverseLayoutEffects(finishedWork);
      commitLayoutEffectOnFiber(finishedWork);
      break;
    }
    case HostRoot: {
      recursivelyTraverseLayoutEffects(finishedWork);
      break;
    }
    default:
      break;
  }
}

/**
 * 递归遍历子节点的布局效应
 * @param {Fiber} finishedWork - 当前 Fiber
 */
function recursivelyTraverseLayoutEffects(finishedWork) {
  // 只有当子树包含布局效应时才遍历
  if (finishedWork.subTreeFlags & LayoutEffect) {
    let { child } = finishedWork;
    while (child !== null) {
      commitLayoutEffects(child);
      child = child.sibling;
    }
  }
}

/**
 * 在单个 Fiber 上提交布局效应
 * @param {Fiber} finishedWork - 当前 Fiber
 */
function commitLayoutEffectOnFiber(finishedWork) {
  const { flags, memoizedState, stateNode } = finishedWork;

  // 执行 useLayoutEffect
  if (flags & LayoutEffect) {
    if (memoizedState !== null) {
      // 遍历 Hook 链表，执行所有的 layout effect
      let hook = memoizedState;
      while (hook !== null) {
        if (hook.memoizedState !== null) {
          const [destroy, deps] = hook.memoizedState;
          // 执行清理函数（如果有）
          if (typeof destroy === 'function') {
            // 存储清理函数，供下次 effect 或卸载时调用
            // 简化版：直接执行
          }
        }
        hook = hook.next;
      }
    }
    // 清除 LayoutEffect 标记
    finishedWork.flags &= ~LayoutEffect;
  }
}

// ==================== Commit 被动效应 ====================

/**
 * 提交被动效应（Passive Effects）
 *
 * 在浏览器绘制后异步执行，适用于：
 * - 数据获取
 * - 订阅事件
 * - 大多数副作用
 *
 * @param {Fiber} finishedWork - 已完成的 Fiber 树
 */
export function commitPassiveEffects(finishedWork) {
  switch (finishedWork.tag) {
    case FunctionComponent: {
      recursivelyTraversePassiveEffects(finishedWork);
      commitPassiveEffectOnFiber(finishedWork);
      break;
    }
    default:
      break;
  }
}

/**
 * 递归遍历子节点的被动效应
 * @param {Fiber} finishedWork - 当前 Fiber
 */
function recursivelyTraversePassiveEffects(finishedWork) {
  if (finishedWork.subTreeFlags & Passive) {
    let { child } = finishedWork;
    while (child !== null) {
      commitPassiveEffects(child);
      child = child.sibling;
    }
  }
}

/**
 * 在单个 Fiber 上提交被动效应
 * @param {Fiber} finishedWork - 当前 Fiber
 */
function commitPassiveEffectOnFiber(finishedWork) {
  const { flags, memoizedState } = finishedWork;

  // 执行 useEffect
  if (flags & Passive) {
    if (memoizedState !== null) {
      // 遍历 Hook 链表，执行所有的 effect
      let hook = memoizedState;
      while (hook !== null) {
        if (hook.memoizedState !== null) {
          const [destroy, deps] = hook.memoizedState;
          // 执行清理函数（如果有）
          if (typeof destroy === 'function') {
            // 简化版：暂不处理
          }
        }
        hook = hook.next;
      }
    }
    // 清除 Passive 标记
    finishedWork.flags &= ~Passive;
  }
}
