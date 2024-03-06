// import React from 'react';
// import App from './App';
// import './index.css';
import ReactDOM from 'react-dom/client';

const App = () => {
  // 父组件点击事件
  const parentClick = (e) => {
    console.log('parentClick');
  };
  // 子组件点击事件
  const click = (e) => {
    console.log('click', e);
    e.stopPropagation();
  };
  return (
    <div id="container" onClick={parentClick}>
      <h1 id="h1">
        hello<span style={{ color: 'red' }}>world</span>
      </h1>
      <h2 id="h2">
        hello2<span style={{ color: 'green' }}>world2</span>
      </h2>
      <button onClick={click}>测试</button>
    </div>
  );
};
const element = <App />;
// console.log(element, ReactDOM);

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(element);
