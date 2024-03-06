import {
  createContainer,
  updateContainer
} from 'react-reconciler/src/ReactFiberReconciler';
import setupEventDelegation from '../event';

function ReactDOMRoot(container) {
  this._internalRoot = container;
}

ReactDOMRoot.prototype.render = function (children) {
  const root = this._internalRoot;
  updateContainer(children, root);
};

// 创建根节点
export function createRoot(container) {
  const root = createContainer(container);
  console.log(root, container);
  setupEventDelegation(container);

  return new ReactDOMRoot(root);
}
