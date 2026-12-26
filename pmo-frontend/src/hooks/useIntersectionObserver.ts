import { useEffect, useRef, useState } from 'react';

/** Fica `true` na primeira vez que o elemento aparece na tela. */
export const useIntersectionObserver = (threshold = 0) => {
  const [isIntersecting, setIsIntersecting] = useState(false);
  const elementRef = useRef<any>(null);

  useEffect(() => {
    const elemento = elementRef.current;
    if (!elemento) return;

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setIsIntersecting(true);
        observer.disconnect();
      }
    }, { threshold });
    observer.observe(elemento);

    return () => observer.disconnect();
  }, [threshold]);

  return [elementRef, isIntersecting];
};
