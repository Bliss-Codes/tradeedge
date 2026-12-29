"use client";

import { ReactNode, useLayoutEffect, useRef } from "react";

/** Columns that give way when there is no room, least important first. Cells carry a matching `c-…` class. */
const DROP_ORDER = ["tags", "levels", "prices", "result", "grade", "account", "setup", "plan"];

/**
 * A full-length table that scrolls with the page and keeps its header in view.
 * It drops columns until it fits, so the page never needs sideways scrolling.
 */
export function FitTable({ children, watch }: { children: ReactNode; watch: unknown }) {
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = box.current;
    const table = el?.querySelector("table");
    if (!el || !table) return;
    const fits = () => table.offsetWidth <= el.clientWidth;
    const fit = () => {
      if (!el.clientWidth) return; // hidden on phones
      let n = 0;
      el.dataset.drop = "";
      while (!fits() && n < DROP_ORDER.length) el.dataset.drop = DROP_ORDER.slice(0, ++n).join(" ");
      el.dataset.fits = String(fits());
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    document.fonts?.ready.then(fit);
    return () => ro.disconnect();
  }, [watch]);

  return <div ref={box} className="fit-table relative rounded-[20px]">{children}</div>;
}
