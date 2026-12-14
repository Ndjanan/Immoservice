import { render } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthContext, type AuthValue } from "../auth/AuthProvider";
import { ToastProvider } from "../components/toast";
import type { Me } from "../lib/types";

export const baseMe = (over: Partial<Me> = {}): Me => ({
  user_id: "u1", business_role: "owner", whatsapp: null, bot: { id: "b1", welcome_message: "Bonjour", is_enabled: false, status: "draft" },
  business: { id: "m1", business_name: "Immoservice", phone: null, city: "Douala", address: null }, ...over
});

export function renderApp(ui: ReactElement, opts: { path?: string; route?: string; auth?: Partial<AuthValue>; wrap?: (children: ReactNode) => ReactNode } = {}) {
  const auth: AuthValue = { session: { user: { id: "u1" } } as never, loading: false, me: baseMe(), meError: null, refreshMe: async () => null, signOut: async () => {}, ...opts.auth };
  const body = (
    <AuthContext.Provider value={auth}><ToastProvider>
      <MemoryRouter initialEntries={[opts.path ?? "/"]}>
        <Routes><Route path={opts.route ?? "*"} element={ui} /><Route path="*" element={<div>autre page</div>} /></Routes>
      </MemoryRouter>
    </ToastProvider></AuthContext.Provider>
  );
  return render(opts.wrap ? <>{opts.wrap(body)}</> : body);
}

