import React from 'react';
import { motion, AnimatePresence, useReducedMotion, type Variants } from 'framer-motion';

interface BentoGridProps {
  children: React.ReactNode;
  className?: string;
}

const itemVariants: Variants = {
  hidden: { y: 12 },
  visible: (i: number) => ({
    y: 0,
    transition: {
      duration: 0.3,
      delay: Math.min(i, 6) * 0.025,
      ease: [0.16, 1, 0.3, 1] as [number, number, number, number],
    },
  }),
};

const BentoGrid: React.FC<BentoGridProps> = ({ children, className = '' }) => {
  const reduced = useReducedMotion();
  const childrenArray = React.Children.toArray(children);

  return (
    <div
      className={`
        grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5
        gap-4 auto-rows-auto
        ${className}
      `}
    >
      <AnimatePresence mode="popLayout">
        {childrenArray.map((child, i) => (
          <motion.div
            key={React.isValidElement(child) && child.key !== null ? child.key : i}
            variants={itemVariants}
            initial={reduced ? false : "hidden"}
            animate="visible"
            custom={i}
            exit={reduced ? undefined : { opacity: 0, scale: 0.85, y: -20, rotateX: -5 }}
            layout={!reduced}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          >
            {child}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
};

export default BentoGrid;
