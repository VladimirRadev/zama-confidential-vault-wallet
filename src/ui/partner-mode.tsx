import { createContext, useContext, useState, type ReactNode } from "react";

const Ctx = createContext<{ on: boolean; set: (v: boolean) => void }>({ on: false, set: () => {} });

/** "Explain for the partner session": reveals the technical layer under the user-facing copy. */
export function PartnerModeProvider({ children }: { children: ReactNode }) {
  const [on, set] = useState(() => localStorage.getItem("larkspur:partner-mode") !== "off");
  const update = (v: boolean) => {
    localStorage.setItem("larkspur:partner-mode", v ? "on" : "off");
    set(v);
  };
  return <Ctx.Provider value={{ on, set: update }}>{children}</Ctx.Provider>;
}

export function usePartnerMode() {
  return useContext(Ctx).on;
}

export function PartnerToggle() {
  const { on, set } = useContext(Ctx);
  return (
    <label className="toggle" title="Show the technical layer for the partner's PMs and engineers">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      <span>Explain for the partner session</span>
    </label>
  );
}
