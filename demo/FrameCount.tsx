import { useEffect, useState } from 'react';

/** Counts the frames the page asks for. At rest it stands still. */
export function FrameCount() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const original = window.requestAnimationFrame;
    window.requestAnimationFrame = (callback) =>
      original.call(window, (time) => {
        setCount((old) => old + 1);
        callback(time);
      });
    return () => {
      window.requestAnimationFrame = original;
    };
  }, []);
  return <span id="frames" style={{ background: '#000', padding: '2px 6px' }}>Frames: {count}</span>;
}
