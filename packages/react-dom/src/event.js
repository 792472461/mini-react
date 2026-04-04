/**
 * event.js - React 事件系统核心实现
 *
 * 本文件实现了 React 的事件委托机制，包括：
 * 1. 合成事件（SyntheticEvent）- 跨浏览器兼容的事件对象
 * 2. 事件委托 - 所有事件绑定到根容器，减少内存占用
 * 3. 两阶段传播 - 模拟捕获和冒泡两个阶段
 * 4. 事件池化 - 复用事件对象，提升性能（简化版未实现）
 *
 * 关键设计：
 * - 所有事件监听器绑定到 root 容器
 * - 通过 composedPath() 获取事件路径
 * - 根据 phase 决定遍历顺序（捕获倒序，冒泡正序）
 * - 支持 stopPropagation 和 preventDefault
 */

// ==================== 事件类型映射 ====================

/**
 * 事件类型与方法名映射
 *
 * 格式：原生事件名 -> { capture: 捕获阶段方法名，bubble: 冒泡阶段方法名 }
 *
 * React 事件命名规范：
 * - 捕获阶段：onXxxCapture (如 onClickCapture)
 * - 冒泡阶段：onXxx (如 onClick)
 */
const eventTypeMethod = {
  // 鼠标事件
  click: {
    capture: 'onClickCapture',
    bubble: 'onClick'
  },
  mousedown: {
    capture: 'onMouseDownCapture',
    bubble: 'onMouseDown'
  },
  mouseup: {
    capture: 'onMouseUpCapture',
    bubble: 'onMouseUp'
  },
  mousemove: {
    capture: 'onMouseMoveCapture',
    bubble: 'onMouseMove'
  },
  mouseenter: {
    capture: 'onMouseEnterCapture',
    bubble: 'onMouseEnter'
  },
  mouseleave: {
    capture: 'onMouseLeaveCapture',
    bubble: 'onMouseLeave'
  },

  // 键盘事件
  keydown: {
    capture: 'onKeyDownCapture',
    bubble: 'onKeyDown'
  },
  keyup: {
    capture: 'onKeyUpCapture',
    bubble: 'onKeyUp'
  },
  keypress: {
    capture: 'onKeyPressCapture',
    bubble: 'onKeyPress'
  },

  // 表单事件
  input: {
    capture: 'onInputCapture',
    bubble: 'onInput'
  },
  change: {
    capture: 'onChangeCapture',
    bubble: 'onChange'
  },
  submit: {
    capture: 'onSubmitCapture',
    bubble: 'onSubmit'
  },
  focus: {
    capture: 'onFocusCapture',
    bubble: 'onFocus'
  },
  blur: {
    capture: 'onBlurCapture',
    bubble: 'onBlur'
  },

  // 拖拽事件
  drag: {
    capture: 'onDragCapture',
    bubble: 'onDrag'
  },
  dragstart: {
    capture: 'onDragStartCapture',
    bubble: 'onDragStart'
  },
  dragend: {
    capture: 'onDragEndCapture',
    bubble: 'onDragEnd'
  },

  // 触摸事件
  touchstart: {
    capture: 'onTouchStartCapture',
    bubble: 'onTouchStart'
  },
  touchmove: {
    capture: 'onTouchMoveCapture',
    bubble: 'onTouchMove'
  },
  touchend: {
    capture: 'onTouchEndCapture',
    bubble: 'onTouchEnd'
  }
};

// ==================== 事件传播阶段 ====================

/**
 * 事件传播的两个阶段
 *
 * React 事件传播顺序：
 * 1. 捕获阶段 (capture): 从 window 向下到目标元素
 *    - 遍历顺序：window -> document -> body -> ... -> target
 *    - 对应 onXxxCapture 事件处理器
 *
 * 2. 冒泡阶段 (bubble): 从目标元素向上到 window
 *    - 遍历顺序：target -> ... -> body -> document -> window
 *    - 对应 onXxx 事件处理器
 */
const phases = ['capture', 'bubble'];

// ==================== 合成事件创建 ====================

/**
 * 根据原生事件创建合成事件对象
 *
 * 合成事件的优势：
 * 1. 跨浏览器兼容 - 统一不同浏览器的事件行为
 * 2. 性能优化 - 事件池化复用（简化版未实现）
 * 3. 统一接口 - 提供 stopPropagation 和 preventDefault
 *
 * @param {Event} nativeEvent - 浏览器原生事件对象
 * @returns {Proxy} 合成事件对象（使用 Proxy 包装）
 */
function createSyntheticEvent(nativeEvent) {
  // 标记当前事件是否已经阻止传播了
  let isPropagationStopped = false;
  // 标记当前事件是否已经阻止默认行为了
  let isDefaultPrevented = false;

  // Proxy 处理器：拦截属性访问
  const handler = {
    get(target, key) {
      // 如果该属性是 target 自己定义的属性，则返回重写后的方法
      if (Object.prototype.hasOwnProperty.call(target, key)) {
        return Reflect.get(target, key);
      } else {
        // 否则从原生事件对象获取
        const value = Reflect.get(nativeEvent, key);
        // 函数绑定一下 this，保证函数在调用时 this 是 nativeEvent
        return typeof value === 'function' ? value.bind(nativeEvent) : value;
      }
    }
  };

  // 合成事件的目标对象
  const target = {
    // 引用原生事件
    nativeEvent,

    /**
     * 阻止默认行为
     *
     * 例如：
     * - 阻止表单提交
     * - 阻止链接跳转
     * - 阻止右键菜单
     */
    preventDefault() {
      if (nativeEvent.preventDefault) {
        nativeEvent.preventDefault();
      } else {
        // IE 兼容
        nativeEvent.returnValue = false;
      }
      isDefaultPrevented = true;
    },

    /**
     * 阻止事件传播
     *
     * 注意：只阻止 React 事件系统的传播，不影响原生事件
     * （实际 React 会同时阻止原生事件传播）
     */
    stopPropagation() {
      if (nativeEvent.stopPropagation) {
        nativeEvent.stopPropagation();
      } else {
        // IE 兼容
        nativeEvent.cancelBubble = true;
      }
      isPropagationStopped = true;
    },

    /**
     * 检查是否已阻止默认行为
     * @returns {boolean}
     */
    isDefaultPrevented() {
      return isDefaultPrevented;
    },

    /**
     * 检查是否已阻止传播
     * @returns {boolean}
     */
    isPropagationStopped() {
      return isPropagationStopped;
    }
  };

  // 使用 Proxy 创建合成事件
  const syntheticEvent = new Proxy(target, handler);
  return syntheticEvent;
}

// ==================== 事件委托设置 ====================

/**
 * 设置事件委托，把所有事件代理到根容器上
 *
 * 为什么使用事件委托？
 * 1. 减少内存占用 - 不需要给每个 DOM 节点绑定事件
 * 2. 简化管理 - 统一处理事件的添加和移除
 * 3. 动态元素支持 - 新添加的元素自动拥有事件处理能力
 *
 * @param {HTMLElement} container - React 应用的根容器
 */
function setupEventDelegation(container) {
  // 遍历所有支持的事件类型
  Reflect.ownKeys(eventTypeMethod).forEach((eventType) => {
    // 遍历两个阶段：捕获阶段和冒泡阶段
    phases.forEach((phase) => {
      // 给容器绑定事件监听器
      container.addEventListener(
        eventType,
        (nativeEvent) => {
          // ========== 创建合成事件 ==========
          const syntheticEvent = createSyntheticEvent(nativeEvent);

          // ========== 获取事件传播路径 ==========
          // composedPath() 返回事件经过的所有 DOM 元素
          // 例如：[target, parent, ..., body, html, document, window]
          const composedPath = nativeEvent.composedPath?.() || [];

          // ========== 确定遍历顺序 ==========
          // 捕获阶段：从外向内（需要倒序）
          // 冒泡阶段：从内向外（保持正序）
          const domElements =
            phase === 'capture' ? composedPath.slice().reverse() : composedPath;

          // 获取对应阶段的方法名（onClick 或 onClickCapture）
          const methodName = eventTypeMethod[eventType][phase];

          // ========== 遍历 DOM 路径，执行事件处理器 ==========
          for (const domElement of domElements) {
            // 如果某个处理器中执行了阻止事件传播，则跳出循环
            if (syntheticEvent.isPropagationStopped()) {
              break;
            }

            // 执行 React 事件处理器
            // domElement.reactEvents 在 ReactDOMComponent.js 中设置
            // 格式：{ onClick: function, onChange: function, ... }
            domElement.reactEvents?.[methodName]?.(syntheticEvent);
          }
        },
        // 第三个参数：true 表示捕获阶段，false/undefined 表示冒泡阶段
        phase === 'capture'
      );
    });
  });
}

export default setupEventDelegation;
