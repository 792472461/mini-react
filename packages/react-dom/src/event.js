// 定义事件类型方法
const eventTypeMethod = {
  click: {
    capture: 'onClickCapture',
    bubble: 'onClick'
  }
};

// 事件传播的第二阶段
const phases = ['capture', 'bubble'];

/**
 * 根据原生事件来创建合成事件对象
 * @param {*} nativeEvent
 */
function createSyntheticEvent(nativeEvent) {
  // 标记当前事件是否已经阻止传播了
  let isPropagationStopped = false;
  // 标记当前事件是否已经阻止默认行为了
  let isDefaultPrvented = false;
  const handler = {
    get(target, key) {
      // 如果该属性是target自己定义的属性，则返回重写后的方法
      if (Object.prototype.hasOwnProperty.call(target, key)) {
        // 直接返回即可
        return Reflect.get(target, key);
      } else {
        const value = Reflect.get(nativeEvent, key);
        // 函数绑定一下this，保证函数在调用时this是nativeEvent
        return typeof value === 'function' ? value.bind(nativeEvent) : value;
      }
    }
  };
  const target = {
    nativeEvent,
    preventDefault() {
      if (nativeEvent.preventDefault) {
        nativeEvent.preventDefault();
      } else {
        nativeEvent.returnValue = false; // IE
      }
      isDefaultPrvented = true;
    },
    stopPropagation() {
      console.log('stopPropagation');
      if (nativeEvent.stopPropagation) {
        nativeEvent.stopPropagation();
      } else {
        nativeEvent.cancelBubble = true;
      }
      isPropagationStopped = true;
    },
    isDefaultPrvented() {
      return isDefaultPrvented;
    },
    isPropagationStopped() {
      return isPropagationStopped;
    }
  };
  const syntheticEvent = new Proxy(target, handler);
  return syntheticEvent;
}

/**
 * 设置事件委托，把事件都代理到根容器上
 * @param {HTMLElement} container
 */
function setupEventDelegation(container) {
  // 遍历所有的事件对象
  Reflect.ownKeys(eventTypeMethod).forEach((eventType) => {
    // 遍历第二阶段，是冒泡阶段还是补货阶段
    phases.forEach((phase) => {
      // 给容器绑定事件
      container.addEventListener(
        eventType,
        (nativeEvent) => {
          // 创建合成事件
          const syntheticEvent = createSyntheticEvent(nativeEvent);
          // 模拟事件传播顺序，事件传递路径上的所有DOM元素上绑定的React元素事件取出来执行
          const composedPath = nativeEvent.composedPath();
          // 判断是否是捕获阶段，需要倒序
          const domElements =
            phase === 'capture' ? composedPath.reverse() : composedPath;
          // 遍历所有的dom元素，执行他身上绑定的react函数
          // element.reactEvents[onClick] = 对应函数
          const methodName = eventTypeMethod[eventType][phase];
          for (const domElement of domElements) {
            // 如果某个方法中执行了阻止事件传播，则跳出
            if (syntheticEvent.isPropagationStopped()) {
              break;
            }
            domElement.reactEvents?.[methodName]?.(syntheticEvent);
          }
        },
        phase === 'capture'
      );
    });
  });
}

export default setupEventDelegation;
