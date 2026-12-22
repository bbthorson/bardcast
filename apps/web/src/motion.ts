import { useEffect, useState } from "react";

/** Whether this person has asked their device for less motion. */
export function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(() => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduce(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduce;
}

/** The window, held still while a phone's address bar comes and goes. */
export function useViewport(): { vw: number; vh: number } {
  const [size, setSize] = useState(() => ({ vw: innerWidth, vh: innerHeight }));
  useEffect(() => {
    const onResize = () => setSize((s) => (s.vw === innerWidth && Math.abs(s.vh - innerHeight) < 120 ? s : { vw: innerWidth, vh: innerHeight }));
    addEventListener("resize", onResize);
    return () => removeEventListener("resize", onResize);
  }, []);
  return size;
}
