import { useEffect, useRef, useState } from 'react';
import { animate, motion, useMotionValue, useReducedMotion } from 'motion/react';

interface AnimatedCoinCounterProps {
  value: number;
  startFrom?: number;
  duration?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
  reducedMotion?: boolean;
}

export function AnimatedCoinCounter({
  value,
  startFrom,
  duration = 1.0,
  prefix = '',
  suffix = '',
  className = '',
  reducedMotion = false,
}: AnimatedCoinCounterProps) {
  const prefersReduced = useReducedMotion();
  const skipAnimation = reducedMotion || Boolean(prefersReduced);

  const initial = startFrom !== undefined ? startFrom : value;
  const prevValueRef = useRef<number>(initial);
  const motionVal = useMotionValue(initial);
  const [display, setDisplay] = useState<number>(initial);
  const [gaining, setGaining] = useState(false);

  useEffect(() => {
    const from = prevValueRef.current;
    if (from === value) {
      setDisplay(value);
      return;
    }

    if (skipAnimation) {
      prevValueRef.current = value;
      motionVal.set(value);
      setDisplay(value);
      return;
    }

    const increased = value > from;
    if (increased) {
      setGaining(true);
    }

    motionVal.set(from);
    const controls = animate(motionVal, value, {
      duration,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => {
        setDisplay(Math.round(latest));
      },
      onComplete: () => {
        prevValueRef.current = value;
        setDisplay(value);
        if (increased) {
          setTimeout(() => setGaining(false), 260);
        }
      },
    });

    prevValueRef.current = value;
    return () => {
      controls.stop();
    };
  }, [value, duration, motionVal, skipAnimation]);

  return (
    <motion.span
      animate={
        gaining && !skipAnimation
          ? { scale: [1, 1.15, 1] }
          : { scale: 1 }
      }
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      className={`inline-block tabular-nums ${gaining ? 'text-amber-200' : ''} ${className}`}
    >
      {prefix}
      {display.toLocaleString()}
      {suffix}
    </motion.span>
  );
}
