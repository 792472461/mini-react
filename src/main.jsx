// import React from 'react';
// import App from './App';
// import './index.css';
import ReactDOM from 'react-dom/client';
import { useState, useEffect, useRef } from 'react';

const App = () => {
  // 使用 useState hook
  const [count, setCount] = useState(0);
  const [text, setText] = useState('Hello');

  // 使用 useRef hook
  const inputRef = useRef(null);

  // 使用 useEffect hook
  useEffect(() => {
    console.log('Component mounted or count changed:', count);
    return () => {
      console.log('Cleanup before next effect or unmount');
    };
  }, [count]);

  // 父组件点击事件
  const parentClick = (e) => {
    console.log('parentClick');
  };

  // 子组件点击事件
  const click = (e) => {
    console.log('click', e);
    e.stopPropagation();
  };

  // 计数按钮点击
  const handleIncrement = () => {
    setCount((prev) => prev + 1);
  };

  // 文本输入变化
  const handleTextChange = (e) => {
    setText(e.target.value);
  };

  // 聚焦输入框
  const handleFocus = () => {
    inputRef.current?.focus();
  };

  return (
    <div id="container" onClick={parentClick}>
      <h1 id="h1">
        {text}
        <span style={{ color: 'red' }}>world</span>
      </h1>
      <h2 id="h2">Count: {count}</h2>
      <button onClick={handleIncrement}>增加计数</button>
      <input
        ref={inputRef}
        value={text}
        onChange={handleTextChange}
        placeholder="输入文本"
      />
      <button onClick={handleFocus}>聚焦输入框</button>
      <button onClick={click}>测试事件冒泡</button>
    </div>
  );
};

const element = <App />;
// console.log(element, ReactDOM);

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(element);
